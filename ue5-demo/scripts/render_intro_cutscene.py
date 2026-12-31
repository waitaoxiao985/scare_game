#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
《幸福里 404：夜间抄表守则》UE 5.9 实机 Lumen 过场入场动画离线渲染与合成管线（方案 B）
================================================================================
灵感参考：《生化危机 7》(RE7) 湿冷实景第一人称推进 + 《消逝的光芒》(Dying Light) 氛围叙事独白 +
《千禧梦》全楷体梦核美学。彻底替换旧版僵硬 102 秒视频。

产出：
  1. ue5-demo/Content/Movies/opening_cinema_1999.mp4  (26s @ 24fps, 1280x720 H.264 + AAC 48kHz)
  2. ue5-demo/Content/Movies/boot_rain_1999.mp4       (最长 56s @ 24fps, 引擎原生 MoviePlayer 启动雨景缓冲)

架构两阶段（可分步或一键运行）：
  - 阶段 A（UE 5.9 RTX 4060 GPU 渲染）：
      在真实 L_1F_PTDemo 与 L_6F_Prologue 关卡中驱动 CineCameraActor 做平滑 S 曲线推轨 +
      真实手持呼吸微晃 + 物理双闪楼道灯闪烁，通过 SlatePostTick + AutomationLibrary.take_high_res_screenshot
      输出 4 个镜头共 624 帧高画质 Lumen PNG 序列到 Saved/IntroCutscene/frames/。
  - 阶段 B（系统 Python + Pillow + FFmpeg 后期合成与多轨混音）：
      * 使用 ui_theme.py 全楷体生成透明 RGBA 字幕与片名定格层（零豆腐块）
      * 仅使用 ue5-demo/SourceAudio/ 中真实 Flow Music 与写实拟音素材（绝不手写合成音频）
      * 叠加微弱 1999 胶片暗角、自然过渡切镜与全楷体字幕，编码为 UE5 MediaPlayer /
        MoviePlayer 100% 兼容的 yuv420p + faststart MP4，并自动抽样 4 张关键帧到
        Saved/IntroCutscene/preview_keyframes/ 供人工目视验收。

用法：
  - UE5 内渲染帧序列：
      UnrealEditor.exe Xingfuli404Demo.uproject -ResX=1280 -ResY=720 -Windowed -NoSound -NoSplash
        -LocalDataCachePath=E:\UE_DDC -ExecutePythonScript="d:/scare_game/ue5-demo/scripts/render_intro_cutscene.py"
  - 系统 Python 合成 MP4（含字幕与真实多轨音效）：
      python d:\scare_game\ue5-demo\scripts\render_intro_cutscene.py --compose
  - 仅生成字幕叠加层预览：
      python d:\scare_game\ue5-demo\scripts\render_intro_cutscene.py --overlays-only
"""
from __future__ import annotations

import argparse
import math
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    import unreal  # type: ignore

    IN_UNREAL = True
except ImportError:
    unreal = None  # type: ignore
    IN_UNREAL = False

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_DIR = SCRIPT_DIR.parent
SAVED_WORK_DIR = PROJECT_DIR / "Saved" / "IntroCutscene"
FRAMES_DIR = SAVED_WORK_DIR / "frames"
OVERLAYS_DIR = SAVED_WORK_DIR / "overlays"
PREVIEW_DIR = SAVED_WORK_DIR / "preview_keyframes"
MOVIES_DIR = PROJECT_DIR / "Content" / "Movies"
SOURCE_AUDIO_DIR = PROJECT_DIR / "SourceAudio"

OUT_CINEMA_MP4 = MOVIES_DIR / "opening_cinema_1999.mp4"
OUT_BOOT_MP4 = MOVIES_DIR / "boot_rain_1999.mp4"

FPS = 24
WIDTH = 1280
HEIGHT = 720

# ---------------------------------------------------------------------------
# 4-Shot 26.0s Real-Time 3D UE 5.9 Lumen Cinema Sequence Specification
# Verified coordinates strictly inside open corridors/rooms of L_1F_PTDemo & L_6F_Prologue!
# ---------------------------------------------------------------------------
SHOTS: List[Dict[str, Any]] = [
    {
        "id": "shot01_1f_rain_corridor",
        "map": "/Game/Maps/L_1F_PTDemo",
        "duration_s": 6.5,
        "frames": 156,  # 0.0s .. 6.5s
        "start_loc": (-108.0, 485.0, 146.0),
        "end_loc": (-64.0, 130.0, 149.0),
        "start_target": (28.0, -1420.0, 120.0),
        "end_target": (22.0, -1420.0, 118.0),
        "focal_start_mm": 18.0,
        "focal_end_mm": 21.5,
        "sway_amp": (0.8, 1.1, 0.35),  # subtle handheld breathing (locZ, yaw, roll)
        "flicker_events": [(4.25, 4.40, 0.08), (4.52, 4.66, 0.05)],  # physics double-flash!
    },
    {
        "id": "shot02_1f_duty_office",
        "map": "/Game/Maps/L_1F_PTDemo",
        "duration_s": 6.5,
        "frames": 156,  # 6.5s .. 13.0s
        "start_loc": (390.0, -505.0, 148.0),
        "end_loc": (318.0, -640.0, 136.0),
        "start_target": (215.0, -960.0, 96.0),
        "end_target": (210.0, -955.0, 88.0),
        "focal_start_mm": 21.0,
        "focal_end_mm": 25.0,
        "sway_amp": (0.6, 0.85, 0.25),
        "flicker_events": [(2.80, 2.90, 0.22)],
    },
    {
        "id": "shot03_6f_404_corridor",
        "map": "/Game/Maps/L_6F_Prologue",
        "duration_s": 7.0,
        "frames": 168,  # 13.0s .. 20.0s
        "start_loc": (560.0, -610.0, 147.0),
        "end_loc": (625.0, -240.0, 142.0),
        "start_target": (755.0, 120.0, 126.0),
        "end_target": (745.0, 180.0, 118.0),
        "focal_start_mm": 18.0,
        "focal_end_mm": 23.0,
        "sway_amp": (1.0, 1.35, 0.45),
        # Dramatic double-flash before blackout cut at 5.75s into Shot 3 (= 18.75s global)
        "flicker_events": [(5.20, 5.34, 0.04), (5.46, 5.62, 0.02), (5.88, 6.12, 0.14)],
    },
    {
        "id": "shot04_6f_rain_window_title",
        "map": "/Game/Maps/L_6F_Prologue",
        "duration_s": 6.0,
        "frames": 144,  # 20.0s .. 26.0s
        "start_loc": (-1275.0, 285.0, 150.0),
        "end_loc": (-1278.0, -50.0, 148.0),
        "start_target": (-1280.0, -1380.0, 128.0),
        "end_target": (-1280.0, -1380.0, 126.0),
        "focal_start_mm": 18.5,
        "focal_end_mm": 22.0,
        "sway_amp": (0.5, 0.65, 0.20),
        "flicker_events": [],
    },
]


def _smoothstep(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _lerp3(a: Tuple[float, float, float], b: Tuple[float, float, float], t: float) -> Tuple[float, float, float]:
    return (_lerp(a[0], b[0], t), _lerp(a[1], b[1], t), _lerp(a[2], b[2], t))


def _look_at_pyr(loc: Tuple[float, float, float], target: Tuple[float, float, float]) -> Tuple[float, float, float]:
    dx = target[0] - loc[0]
    dy = target[1] - loc[1]
    dz = target[2] - loc[2]
    horiz = max(1e-4, math.hypot(dx, dy))
    yaw = math.degrees(math.atan2(dy, dx))
    pitch = math.degrees(math.atan2(dz, horiz))
    return (pitch, yaw, 0.0)


def _flicker_multiplier(shot: Dict[str, Any], local_t: float) -> float:
    for t0, t1, mult in shot.get("flicker_events", []):
        if t0 <= local_t <= t1:
            return float(mult)
    return 1.0


# ===========================================================================
# STAGE A: UE 5.9 Real-Time RTX 4060 Lumen Frame Capture
# ===========================================================================
_STATE: Dict[str, Any] = {}


def run_unreal_capture() -> None:
    if not IN_UNREAL:
        raise RuntimeError("run_unreal_capture must run inside Unreal Editor Python.")

    FRAMES_DIR.mkdir(parents=True, exist_ok=True)
    ue_default_dir = PROJECT_DIR / "Saved" / "Screenshots" / "WindowsEditor"
    level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    u_sub = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)

    # Disable motion blur / force crisp 1280x720 high-res Lumen capture
    total_frames = sum(int(s["frames"]) for s in SHOTS)
    unreal.log(f"[IntroCutscene] Starting RTX 4060 Lumen capture: {len(SHOTS)} shots, {total_frames} frames @ {FPS}fps")

    # Build flat frame schedule
    schedule: List[Dict[str, Any]] = []
    g_idx = 0
    for s_idx, shot in enumerate(SHOTS):
        n_frames = int(shot["frames"])
        dur = float(shot["duration_s"])
        for f_idx in range(n_frames):
            t_norm = f_idx / max(1, n_frames - 1)
            local_t = f_idx / float(FPS)
            schedule.append({
                "global_idx": g_idx,
                "shot_idx": s_idx,
                "frame_in_shot": f_idx,
                "is_shot_start": (f_idx == 0),
                "t_norm": t_norm,
                "local_t": local_t,
                "shot": shot,
                "out_file": str((FRAMES_DIR / f"frame_{g_idx:04d}.png").resolve()),
            })
            g_idx += 1

    # Resume support: skip already rendered valid frames if re-invoked (unless FORCE_RERENDER=1)
    force_rerender = os.environ.get("INTRO_FORCE_RERENDER", "1").strip() == "1"
    if force_rerender:
        for old in FRAMES_DIR.glob("frame_*.png"):
            try:
                old.unlink()
            except Exception:
                pass

    _STATE.clear()
    _STATE.update({
        "schedule": schedule,
        "cursor": 0,
        "loaded_map": "",
        "cam_actor": None,
        "light_baselines": [],
        "phase": "setup_shot",
        "ticks": 0,
        "task": None,
        "pre_existing_alt": set(),
        "t_start": time.perf_counter(),
        "handle": None,
        "level_sub": level_sub,
        "actor_sub": actor_sub,
        "u_sub": u_sub,
        "ue_default_dir": ue_default_dir,
    })

    def _collect_scene_lights() -> List[Tuple[Any, float]]:
        out = []
        for a in list(actor_sub.get_all_level_actors() or []):
            try:
                lbl = a.get_actor_label()
            except Exception:
                lbl = ""
            # Only flicker interior corridor ceiling lamps (never exterior moonlight!)
            if any(k in lbl for k in ("Ceil", "Corridor", "Lamp", "Bulb", "Bay", "Flicker", "6F_Light", "Light_6F", "RoomLight")):
                if any(k in lbl for k in ("Moon", "Exterior", "Window", "Sky")):
                    continue
                for lc in a.get_components_by_class(unreal.LightComponent):
                    try:
                        base_i = float(lc.get_editor_property("intensity"))
                        if base_i > 1.0:
                            out.append((lc, base_i))
                    except Exception:
                        pass
        return out

    def _ensure_camera_for_map(map_path: str) -> None:
        if _STATE["loaded_map"] != map_path:
            cur_w = u_sub.get_editor_world() if u_sub and hasattr(u_sub, "get_editor_world") else None
            cur_name = cur_w.get_name() if cur_w is not None else ""
            want_name = map_path.rstrip("/").split("/")[-1]
            if cur_name != want_name:
                unreal.log(f"[IntroCutscene] Loading map {map_path}...")
                if hasattr(level_sub, "eject_pilot_level_actor"):
                    try:
                        level_sub.eject_pilot_level_actor()
                    except Exception:
                        pass
                level_sub.load_level(map_path)
            else:
                unreal.log(f"[IntroCutscene] Map {want_name} already loaded.")
            _STATE["loaded_map"] = map_path
            _STATE["cam_actor"] = None
            _STATE["just_loaded_map"] = True
            # Flush any async shader / texture compilation so frame 0 has ZERO checkerboards!
            try:
                acm = getattr(unreal, "AssetCompilingManager", None)
                if acm is not None and hasattr(acm, "get_asset_compiling_manager"):
                    acm.get_asset_compiling_manager().finish_all_compilation()
            except Exception:
                pass

            # Hide any editor capture viewmodel rigs so cinema camera is pure clean architecture
            for a in list(actor_sub.get_all_level_actors() or []):
                try:
                    lbl = a.get_actor_label()
                    if lbl == "Hero_FP_CaptureViewmodelRig" or lbl == "IntroCinema_Cam":
                        if lbl == "IntroCinema_Cam":
                            actor_sub.destroy_actor(a)
                        else:
                            a.set_actor_hidden_in_game(True)
                            if hasattr(a, "set_is_temporarily_hidden_in_editor"):
                                a.set_is_temporarily_hidden_in_editor(True)
                except Exception:
                    pass

            cam = actor_sub.spawn_actor_from_class(
                unreal.CineCameraActor, unreal.Vector(0.0, 0.0, 150.0), unreal.Rotator(0.0, 0.0, 0.0)
            )
            cam.set_actor_label("IntroCinema_Cam")
            cc = cam.get_editor_property("camera_component")
            if cc is not None:
                try:
                    cc.set_editor_property("filmback", unreal.CameraFilmbackSettings(sensor_width=23.76, sensor_height=13.365))
                    cc.set_editor_property("aspect_ratio", 16.0 / 9.0)
                    cc.set_editor_property("constrain_aspect_ratio", True)
                    cc.set_editor_property("current_aperture", 8.0)
                    focus = cc.get_editor_property("focus_settings")
                    if focus is not None:
                        focus.set_editor_property("focus_method", unreal.CameraFocusMethod.DISABLE)
                        cc.set_editor_property("focus_settings", focus)
                    pp = cc.get_editor_property("post_process_settings")
                    if pp is not None:
                        pp.set_editor_property("override_motion_blur_amount", True)
                        pp.set_editor_property("motion_blur_amount", 0.0)
                        cc.set_editor_property("post_process_settings", pp)
                        cc.set_editor_property("post_process_blend_weight", 1.0)
                except Exception as exc:
                    unreal.log_warning(f"[IntroCutscene] CineCamera config warn: {exc}")
            _STATE["cam_actor"] = cam
            _STATE["light_baselines"] = _collect_scene_lights()
            if hasattr(level_sub, "pilot_level_actor"):
                try:
                    level_sub.pilot_level_actor(cam)
                except Exception:
                    pass
            if hasattr(level_sub, "editor_set_game_view"):
                try:
                    level_sub.editor_set_game_view(True)
                except Exception:
                    pass

    def _pose_camera_and_lights(item: Dict[str, Any]) -> None:
        shot = item["shot"]
        t = _smoothstep(float(item["t_norm"]))
        lt = float(item["local_t"])
        loc = list(_lerp3(shot["start_loc"], shot["end_loc"], t))
        tgt = _lerp3(shot["start_target"], shot["end_target"], t)
        pitch, yaw, roll = _look_at_pyr((loc[0], loc[1], loc[2]), tgt)

        # Organic handheld breathing micro-motion (zero stiff robot rails!)
        az, ay, ar = shot["sway_amp"]
        loc[2] += math.sin(lt * 1.85) * az + math.sin(lt * 3.9) * (az * 0.25)
        yaw += math.sin(lt * 1.15 + 0.4) * ay
        pitch += math.cos(lt * 1.65) * (ay * 0.42)
        roll += math.sin(lt * 0.95 + 1.2) * ar

        cam = _STATE["cam_actor"]
        if cam is not None:
            cam_loc = unreal.Vector(loc[0], loc[1], loc[2])
            cam_rot = unreal.Rotator(roll=roll, pitch=pitch, yaw=yaw)
            cam.set_actor_location_and_rotation(cam_loc, cam_rot, False, True)
            cc = cam.get_editor_property("camera_component")
            if cc is not None:
                fl = _lerp(float(shot["focal_start_mm"]), float(shot["focal_end_mm"]), t)
                try:
                    cc.set_editor_property("current_focal_length", fl)
                except Exception:
                    pass
            if u_sub is not None and hasattr(u_sub, "set_level_viewport_camera_info"):
                try:
                    u_sub.set_level_viewport_camera_info(cam_loc, cam_rot)
                except Exception:
                    pass

        # Dynamic physical double-flash corridor lamp flicker
        mult = _flicker_multiplier(shot, lt)
        for lc, base_i in _STATE.get("light_baselines", []):
            try:
                lc.set_intensity(base_i * mult)
            except Exception:
                pass

    def _find_written(out_file: str) -> Optional[Path]:
        op = Path(out_file)
        if op.is_file() and op.stat().st_size > 2048:
            return op
        alt_dir = _STATE["ue_default_dir"]
        if alt_dir.is_dir():
            stem = op.stem.lower()
            for p in sorted(alt_dir.glob("*.png"), key=lambda x: x.stat().st_mtime, reverse=True):
                if p.stat().st_size > 2048 and (stem in p.name.lower() or str(p) not in _STATE["pre_existing_alt"]):
                    return p
        return None

    def _finish() -> None:
        # Restore light baselines & unregister callback without saving dirty levels
        for lc, base_i in _STATE.get("light_baselines", []):
            try:
                lc.set_intensity(base_i)
            except Exception:
                pass
        h = _STATE.get("handle")
        if h is not None and hasattr(unreal, "unregister_slate_post_tick_callback"):
            try:
                unreal.unregister_slate_post_tick_callback(h)
            except Exception:
                pass
            _STATE["handle"] = None
        if hasattr(level_sub, "eject_pilot_level_actor"):
            try:
                level_sub.eject_pilot_level_actor()
            except Exception:
                pass
        elapsed = time.perf_counter() - _STATE["t_start"]
        unreal.log(f"[IntroCutscene] ALL {len(schedule)} FRAMES CAPTURED in {elapsed:.1f}s -> {FRAMES_DIR}")
        if hasattr(unreal, "SystemLibrary") and hasattr(unreal.SystemLibrary, "quit_editor"):
            unreal.SystemLibrary.quit_editor()

    def on_tick(_dt: float) -> None:
        st = _STATE
        cur = st["cursor"]
        if cur >= len(st["schedule"]):
            _finish()
            return
        item = st["schedule"][cur]

        # Skip if already rendered (resume mode)
        if not force_rerender and Path(item["out_file"]).is_file() and Path(item["out_file"]).stat().st_size > 2048:
            st["cursor"] += 1
            return

        st["ticks"] += 1
        phase = st["phase"]

        if phase == "setup_shot":
            _ensure_camera_for_map(item["shot"]["map"])
            _pose_camera_and_lights(item)
            st["phase"] = "warmup"
            st["ticks"] = 0
            return

        if phase == "warmup":
            # Full Lumen/TSR + texture streaming settle on map/shot cuts; 1-tick settle on consecutive glide frames!
            if item["is_shot_start"]:
                need = 85 if st.get("just_loaded_map", False) else 32
            else:
                need = 1
            if st["ticks"] == 1 and not item["is_shot_start"]:
                _pose_camera_and_lights(item)
            if st["ticks"] >= need:
                st["just_loaded_map"] = False
                alt_dir = st["ue_default_dir"]
                st["pre_existing_alt"] = {str(p) for p in alt_dir.glob("*.png")} if alt_dir.is_dir() else set()
                st["task"] = unreal.AutomationLibrary.take_high_res_screenshot(
                    WIDTH,
                    HEIGHT,
                    item["out_file"],
                    camera=st["cam_actor"],
                    force_game_view=True,
                )
                st["phase"] = "wait_write"
                st["ticks"] = 0
            return

        if phase == "wait_write":
            task_done = True
            if st["task"] is not None and hasattr(st["task"], "is_task_done"):
                try:
                    task_done = bool(st["task"].is_task_done())
                except Exception:
                    task_done = True
            found = _find_written(item["out_file"])
            out_p = Path(item["out_file"])
            if found is not None and found.resolve() != out_p.resolve():
                try:
                    shutil.copy2(str(found), str(out_p))
                except Exception:
                    pass
            has_file = out_p.is_file() and out_p.stat().st_size > 2048
            if (has_file and task_done) or st["ticks"] >= 90:
                if not has_file:
                    unreal.log_warning(f"[IntroCutscene] Frame {cur} timeout after {st['ticks']} ticks")
                elif cur % 24 == 0 or cur == len(st["schedule"]) - 1:
                    dt_all = time.perf_counter() - st["t_start"]
                    fps_eff = (cur + 1) / max(0.1, dt_all)
                    rem = (len(st["schedule"]) - cur - 1) / max(0.05, fps_eff)
                    unreal.log(
                        f"[IntroCutscene] Progress {cur + 1}/{len(st['schedule'])} "
                        f"({item['shot']['id']} f{item['frame_in_shot']}) | "
                        f"{fps_eff:.2f} fr/s | ETA {rem:.0f}s"
                    )
                st["cursor"] += 1
                next_is_new_shot = (
                    st["cursor"] < len(st["schedule"]) and st["schedule"][st["cursor"]]["is_shot_start"]
                )
                st["phase"] = "setup_shot" if next_is_new_shot else "warmup"
                st["ticks"] = 0

    _STATE["handle"] = unreal.register_slate_post_tick_callback(on_tick)


# ===========================================================================
# STAGE B: Pure Kaiti Pillow Overlays + Multi-Track Authentic Audio + FFmpeg
# ===========================================================================
def generate_kaiti_overlays() -> Dict[str, Path]:
    """Generate crisp 1280x720 RGBA Millennium Dream pure-Kaiti cinema overlays via Pillow."""
    sys.path.insert(0, str(SCRIPT_DIR))
    from PIL import Image, ImageDraw  # type: ignore
    import ui_theme as T  # type: ignore

    OVERLAYS_DIR.mkdir(parents=True, exist_ok=True)
    out: Dict[str, Path] = {}

    def _bottom_scrim(img: Any, y_top: int = 530, max_alpha: int = 165) -> None:
        d = ImageDraw.Draw(img)
        for y in range(y_top, HEIGHT):
            t = (y - y_top) / max(1, HEIGHT - y_top)
            a = int(max_alpha * (t ** 1.35))
            d.line([(0, y), (WIDTH, y)], fill=(7, 8, 7, a))

    def _letterbox_soft(img: Any, bar_h: int = 44) -> None:
        d = ImageDraw.Draw(img)
        for y in range(bar_h):
            t = 1.0 - y / float(bar_h)
            a = int(175 * (t ** 1.5))
            d.line([(0, y), (WIDTH, y)], fill=(6, 7, 6, a))
            d.line([(0, HEIGHT - 1 - y), (WIDTH, HEIGHT - 1 - y)], fill=(6, 7, 6, a))

    # 1) Subtle archival timestamp (Shot 1 top-left)
    im = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    T.text_tracked(
        d, (56, 48), "一九九九年十一月二十七日  ·  零点零五分",
        T.serif(19), (232, 212, 166, 224), anchor="la", tracking=3.2, shadow=(1, 2, (3, 2, 1, 195)),
    )
    T.gold_rule(im, 56, 412, 78, (224, 198, 138, 124), fade="right")
    d = ImageDraw.Draw(im)
    T.text_tracked(
        d, (56, 86), "幸福里四号楼 · 夜间抄表外勤记录",
        T.kai(16), (196, 188, 170, 206), anchor="la", tracking=2.6, shadow=(1, 1, (3, 2, 1, 180)),
    )
    p = OVERLAYS_DIR / "ov_timestamp.png"
    T.save_if_changed(im, p)
    out["timestamp"] = p

    # 2) Cinema subtitles (positioned at y=558..610 — cleanly ABOVE the bottom loading bar zone y=640..700!)
    sub_specs = [
        (
            "sub1",
            "幸福里四号楼　火灾遇难者登记",
            "八月　　四〇四室　　林素秋",
            (246, 240, 224, 248),
            (232, 206, 148, 244),
        ),
        (
            "sub2",
            "何所长（对讲机）",
            "「小陈，天亮前把四〇四销了。你转正那张表，我签好了。」",
            (226, 198, 142, 232),
            (248, 242, 228, 250),
        ),
        (
            "sub3",
            "城南供电所　销户申请",
            "十一月二十六日　　申请人亲签　林素秋",
            (222, 108, 92, 238),
            (248, 238, 222, 252),
        ),
    ]
    for key, line1, line2, c1, c2 in sub_specs:
        im = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
        # Top subtle cinematic feather + continuous smooth bottom scrim (no seam band!)
        d_sc = ImageDraw.Draw(im)
        for y in range(44):
            t = 1.0 - y / 44.0
            d_sc.line([(0, y), (WIDTH, y)], fill=(6, 7, 6, int(155 * (t ** 1.5))))
        _bottom_scrim(im, y_top=475, max_alpha=185)
        d = ImageDraw.Draw(im)
        cx = WIDTH // 2
        T.text_tracked(
            d, (cx, 518), line1, T.kai(19), c1, anchor="ma", tracking=3.2, shadow=(1, 2, (3, 2, 1, 215)),
        )
        T.glow_text(
            im, (cx, 550), line2, T.serif(25), c2, anchor="ma", tracking=3.4,
            glow_color=(226, 198, 140, 42), glow_radius=3.5, shadow=(1, 2, (3, 2, 1, 225)),
        )
        p = OVERLAYS_DIR / f"ov_{key}.png"
        T.save_if_changed(im, p)
        out[key] = p

    # 3) Shot 4 Title Lock Overlay (《千禧梦》 luminous Kaiti center title + signature seal)
    im = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    _letterbox_soft(im, bar_h=42)
    # Soft central radial mist behind title for cinematic legibility without blocking the rainy window
    d = ImageDraw.Draw(im)
    cx, cy = WIDTH // 2, 315
    T.text_tracked(
        d, (cx, cy - 86), "一九九九 · 档案启封",
        T.serif(18), (228, 202, 146, 224), anchor="ma", tracking=5.4, shadow=(1, 2, (3, 2, 1, 210)),
    )
    T.glow_text(
        im, (cx, cy - 52), "幸福里 404",
        T.serif(72), (254, 249, 236, 255), anchor="ma", tracking=15.0,
        glow_color=(232, 206, 148, 92), glow_radius=7.0, shadow=(2, 4, (3, 2, 1, 225)),
    )
    T.gold_rule(im, cx - 154, cx + 154, cy + 44, (228, 202, 142, 190), fade="both", diamond_x=cx)
    d = ImageDraw.Draw(im)
    T.text_tracked(
        d, (cx, cy + 62), "夜 间 抄 表 守 则",
        T.serif(24), (242, 232, 208, 246), anchor="ma", tracking=7.0, shadow=(1, 2, (3, 2, 1, 215)),
    )
    # Centered creator credit + cinnabar seal
    sig_txt = "小外套  倾力之作"
    sig_f = T.kai(19)
    sig_w = int(T.measure_tracked(d, sig_txt, sig_f, 2.8))
    seal = T.vermilion_seal(26, ("作",), font_size=13, angle=4.0, hollow=False, seed_str="intro_seal_zuo")
    total_w = sig_w + 12 + seal.width
    x_start = cx - total_w // 2
    T.text_tracked(
        d, (x_start, cy + 116), sig_txt,
        sig_f, (224, 212, 188, 228), anchor="lm", tracking=2.8, shadow=(1, 1, (3, 2, 1, 195)),
    )
    im.alpha_composite(seal, (x_start + sig_w + 12, cy + 116 - seal.height // 2))
    p = OVERLAYS_DIR / "ov_title_card.png"
    T.save_if_changed(im, p)
    out["title_card"] = p

    # 4) Boot bumper subtle crest (StartupMovie)
    im = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    _letterbox_soft(im, bar_h=48)
    d = ImageDraw.Draw(im)
    T.glow_text(
        im, (WIDTH // 2, 316), "幸福里 404",
        T.serif(52), (248, 242, 228, 245), anchor="ma", tracking=12.0,
        glow_color=(226, 200, 140, 68), glow_radius=5.0, shadow=(2, 3, (3, 2, 1, 210)),
    )
    T.gold_rule(im, WIDTH // 2 - 110, WIDTH // 2 + 110, 386, (224, 198, 138, 152), fade="both", diamond_x=WIDTH // 2)
    d = ImageDraw.Draw(im)
    T.text_tracked(
        d, (WIDTH // 2, 404), "一九九九年 · 正在载入",
        T.kai(18), (206, 198, 180, 220), anchor="ma", tracking=3.5, shadow=(1, 2, (3, 2, 1, 200)),
    )
    p = OVERLAYS_DIR / "ov_boot_crest.png"
    T.save_if_changed(im, p)
    out["boot_crest"] = p

    print(f"[IntroCutscene] Generated {len(out)} pure-Kaiti RGBA overlays in {OVERLAYS_DIR}")
    return out


def compose_startup_movie(crest: Path) -> None:
    """Keep the native loading screen visible until UE hands off to the first map.

    MoviePlayer collapses the movie viewport once its playlist is exhausted.
    The old 3.5 s fade-out left an empty window during slow engine startup.
    UE cancels this longer clip as soon as loading completes (DefaultGame.ini).
    """
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg not found in PATH.")
    MOVIES_DIR.mkdir(parents=True, exist_ok=True)
    pending = OUT_BOOT_MP4.with_suffix(".pending.mp4")
    seconds = 56  # eight passes through the existing 84 frames, forward and back
    # Keep the crest visible on both ends. Reuse the project's rain recording.
    graph = (
        "[0:v]trim=end_frame=84,format=yuv420p,vignette=angle=PI/4.4,split[fwd][rev];"
        "[rev]reverse[back];[fwd][back]concat=n=2:v=1:a=0,"
        f"loop=loop=-1:size=168:start=0,setpts=N/({FPS}*TB)[rain];"
        "[rain][1:v]overlay=0:0:eof_action=repeat,format=yuv420p[video];"
        "[2:a]volume=0.72,afade=t=in:st=0:d=0.4[audio]"
    )
    subprocess.run([
        ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
        "-framerate", str(FPS), "-start_number", "480", "-i", str(FRAMES_DIR / "frame_%04d.png"),
        "-i", str(crest), "-stream_loop", "-1", "-i", str(SOURCE_AUDIO_DIR / "f3_courtyard_rain_loop.ogg"),
        "-filter_complex", graph, "-map", "[video]", "-map", "[audio]",
        "-c:v", "libx264", "-threads", "4", "-profile:v", "high", "-crf", "23",
        "-pix_fmt", "yuv420p", "-r", str(FPS), "-c:a", "aac", "-b:a", "128k",
        "-ar", "48000", "-movflags", "+faststart", "-t", str(seconds), str(pending),
    ], check=True, timeout=240)
    # The native Windows splash is visible before the movie player initializes.
    splash = PROJECT_DIR / "Content" / "Splash" / "Splash.bmp"
    splash.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([
        ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", str(pending),
        "-frames:v", "1", "-vf", "scale=800:450", "-pix_fmt", "bgr24", str(splash),
    ], check=True, timeout=30)
    pending.replace(OUT_BOOT_MP4)


def mix_cinema_audio(ffmpeg: str) -> Path:
    # Verify all authentic audio assets exist (NEVER synthesize audio!)
    a_rain = SOURCE_AUDIO_DIR / "f3_courtyard_rain_loop.ogg"
    a_bgm = SOURCE_AUDIO_DIR / "title_bgm_404.mp3"
    a_opera = SOURCE_AUDIO_DIR / "f6_404_radio_opera_loop.ogg"
    a_hum = SOURCE_AUDIO_DIR / "sfx" / "corridor_hum_loop.ogg"
    a_step = SOURCE_AUDIO_DIR / "sfx" / "footstep_damp.ogg"
    a_click = SOURCE_AUDIO_DIR / "sfx" / "flashlight_click.ogg"
    a_spark = SOURCE_AUDIO_DIR / "sfx" / "meter_arc_jolt.ogg"
    a_sq = SOURCE_AUDIO_DIR / "sfx" / "walkie_squelch.ogg"
    a_paper = SOURCE_AUDIO_DIR / "sfx" / "paper_flip.ogg"
    a_cut = SOURCE_AUDIO_DIR / "sfx" / "radio_cutoff.ogg"
    a_lub = SOURCE_AUDIO_DIR / "sfx" / "heartbeat_lub.ogg"
    a_dub = SOURCE_AUDIO_DIR / "sfx" / "heartbeat_dub.ogg"
    a_rattle = SOURCE_AUDIO_DIR / "sfx" / "locked_iron_rattle.ogg"
    a_sub = SOURCE_AUDIO_DIR / "sfx" / "horror_sub_impact.ogg"
    a_hinge = SOURCE_AUDIO_DIR / "sfx" / "fire_door_hinge.ogg"
    for fp in (a_rain, a_bgm, a_opera, a_hum, a_step, a_click, a_spark, a_sq, a_paper, a_cut, a_lub, a_dub, a_rattle, a_sub, a_hinge):
        if not fp.is_file():
            raise RuntimeError(f"Missing authentic audio asset: {fp}")

    # Step 1: Mix rich multi-track 26.0s cinema soundtrack (48kHz stereo WAV)
    mix_wav = SAVED_WORK_DIR / "intro_soundtrack_26s.wav"
    audio_cmd = [
        ffmpeg, "-y",
        "-stream_loop", "-1", "-i", str(a_rain),   # 0: rain loop
        "-i", str(a_bgm),                          # 1: Flow Music title BGM
        "-stream_loop", "-1", "-i", str(a_hum),    # 2: corridor fluorescent hum
        "-stream_loop", "-1", "-i", str(a_opera),  # 3: distant 404 radio opera
        "-i", str(a_step),                         # 4: damp footstep
        "-i", str(a_click),                        # 5: flashlight click
        "-i", str(a_spark),                        # 6: lamp flicker spark
        "-i", str(a_sq),                           # 7: walkie squelch
        "-i", str(a_paper),                        # 8: paper flip
        "-i", str(a_cut),                          # 9: radio cutoff
        "-i", str(a_lub),                          # 10: heartbeat lub
        "-i", str(a_dub),                          # 11: heartbeat dub
        "-i", str(a_rattle),                       # 12: iron door rattle
        "-i", str(a_sub),                          # 13: horror sub impact
        "-i", str(a_hinge),                        # 14: distant hinge creak
        "-filter_complex",
        (
            "[0:a]atrim=0:26,asetpts=PTS-STARTPTS,volume=0.34,afade=t=in:st=0:d=1.2,afade=t=out:st=24.3:d=1.7[rain];"
            "[1:a]atrim=0:26,asetpts=PTS-STARTPTS,volume=0.46,afade=t=in:st=0.4:d=2.8,afade=t=out:st=24.0:d=2.0[bgm];"
            "[2:a]atrim=0:20,asetpts=PTS-STARTPTS,volume=0.14,afade=t=in:st=0:d=1.0,afade=t=out:st=18.6:d=1.4[hum];"
            "[3:a]atrim=0:6.8,asetpts=PTS-STARTPTS,highpass=f=380,lowpass=f=2400,volume=0.22,"
            "afade=t=in:st=0:d=1.4,afade=t=out:st=5.2:d=1.6,adelay=13200|13200[opera];"
            "[4:a]asplit=4[st1][st2][st3][st4];"
            "[st1]volume=0.36,adelay=1100|1100[s1];"
            "[st2]volume=0.34,adelay=2450|2450[s2];"
            "[st3]volume=0.35,adelay=3800|3800[s3];"
            "[st4]volume=0.32,adelay=5200|5200[s4];"
            "[5:a]volume=0.62,adelay=2050|2050[fl];"
            "[6:a]asplit=2[sp1][sp2];"
            "[sp1]volume=0.38,adelay=4250|4250[spk1];"
            "[sp2]volume=0.48,adelay=18200|18200[spk2];"
            "[7:a]volume=0.58,adelay=6900|6900[sq];"
            "[8:a]volume=0.42,adelay=9400|9400[pap];"
            "[9:a]volume=0.55,adelay=12650|12650[cut];"
            "[10:a]asplit=3[hl1][hl2][hl3];"
            "[11:a]asplit=3[hd1][hd2][hd3];"
            "[hl1]volume=0.48,adelay=15200|15200[hb1a];[hd1]volume=0.44,adelay=15440|15440[hb1b];"
            "[hl2]volume=0.56,adelay=16400|16400[hb2a];[hd2]volume=0.50,adelay=16630|16630[hb2b];"
            "[hl3]volume=0.64,adelay=17500|17500[hb3a];[hd3]volume=0.56,adelay=17720|17720[hb3b];"
            "[12:a]volume=0.46,adelay=16900|16900[rat];"
            "[13:a]volume=0.82,adelay=18850|18850[imp];"
            "[14:a]volume=0.36,adelay=20150|20150[hng];"
            "[rain][bgm][hum][opera][s1][s2][s3][s4][fl][spk1][spk2][sq][pap][cut]"
            "[hb1a][hb1b][hb2a][hb2b][hb3a][hb3b][rat][imp][hng]"
            "amix=inputs=23:duration=first:dropout_transition=2:normalize=0,"
            "alimiter=limit=0.92,aresample=48000[aout]"
        ),
        "-map", "[aout]",
        "-t", "26.0",
        "-c:a", "pcm_s16le",
        "-ar", "48000",
        "-ac", "2",
        str(mix_wav),
    ]
    print("[IntroCutscene] Mixing authentic 23-layer cinema soundtrack...")
    r_aud = subprocess.run(audio_cmd, capture_output=True, text=True, timeout=180)
    if r_aud.returncode != 0:
        raise RuntimeError(f"Audio mix failed:\n{r_aud.stderr[-800:]}")
    return mix_wav


def compose_cinema_and_boot_mp4(*, retitle=False) -> None:
    """Mux UE5 Lumen PNG sequence + pure Kaiti overlays + authentic SourceAudio into MP4s."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg not found in PATH.")

    total_frames = sum(int(s["frames"]) for s in SHOTS)
    existing = sorted(FRAMES_DIR.glob("frame_*.png"))
    if len(existing) < total_frames:
        raise RuntimeError(
            f"Expected {total_frames} rendered PNG frames in {FRAMES_DIR}, found only {len(existing)}."
        )

    overlays = generate_kaiti_overlays()
    MOVIES_DIR.mkdir(parents=True, exist_ok=True)
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)

    # A text revision must preserve the accepted audio stream and the separate boot movie.
    if retitle:
        mix_wav = OUT_CINEMA_MP4
        if not mix_wav.is_file():
            raise FileNotFoundError(mix_wav)
    else:
        mix_wav = mix_cinema_audio(ffmpeg)

    # Step 2: Compose 26.0s video with smooth dark dip transitions, subtle 1999 film grain, and pure Kaiti overlays
    # Shot boundaries: 0..6.5, 6.5..13.0, 13.0..20.0, 20.0..26.0
    target = SAVED_WORK_DIR / "opening_retitle.mp4" if retitle else OUT_CINEMA_MP4
    video_cmd = [
        ffmpeg, "-y",
        "-framerate", str(FPS),
        "-i", str(FRAMES_DIR / "frame_%04d.png"),        # 0: 624 UE5 Lumen frames
        "-loop", "1", "-t", "26", "-i", str(overlays["timestamp"]),  # 1
        "-loop", "1", "-t", "26", "-i", str(overlays["sub1"]),       # 2
        "-loop", "1", "-t", "26", "-i", str(overlays["sub2"]),       # 3
        "-loop", "1", "-t", "26", "-i", str(overlays["sub3"]),       # 4
        "-loop", "1", "-t", "26", "-i", str(overlays["title_card"]), # 5
        "-i", str(mix_wav),                                          # 6: mixed soundtrack
        "-filter_complex",
        (
            # Split the 624 frames into 4 clean shot segments so per-shot fade-in/out NEVER overlap!
            "[0:v]format=rgba,split=4[raw1][raw2][raw3][raw4];"
            "[raw1]trim=start_frame=0:end_frame=156,setpts=PTS-STARTPTS,"
            "fade=t=in:st=0.0:d=0.85,fade=t=out:st=6.15:d=0.35[s1];"
            "[raw2]trim=start_frame=156:end_frame=312,setpts=PTS-STARTPTS,"
            "fade=t=in:st=0.0:d=0.38,fade=t=out:st=6.15:d=0.35[s2];"
            "[raw3]trim=start_frame=312:end_frame=480,setpts=PTS-STARTPTS,"
            "fade=t=in:st=0.0:d=0.40,fade=t=out:st=6.60:d=0.40[s3];"
            "[raw4]trim=start_frame=480:end_frame=624,setpts=PTS-STARTPTS,"
            "fade=t=in:st=0.0:d=0.55,fade=t=out:st=4.80:d=1.20[s4];"
            "[s1][s2][s3][s4]concat=n=4:v=1:a=0,"
            "noise=alls=4:allf=t+u,"
            "vignette=angle=PI/4.8[vbase];"
            # Timed alpha fades on pure-Kaiti RGBA overlays
            "[1:v]format=rgba,fade=t=in:st=0.7:d=0.7:alpha=1,fade=t=out:st=5.6:d=0.6:alpha=1[ov_ts];"
            "[2:v]format=rgba,fade=t=in:st=1.4:d=0.5:alpha=1,fade=t=out:st=5.6:d=0.5:alpha=1[ov_s1];"
            "[3:v]format=rgba,fade=t=in:st=7.2:d=0.5:alpha=1,fade=t=out:st=12.1:d=0.5:alpha=1[ov_s2];"
            "[4:v]format=rgba,fade=t=in:st=13.8:d=0.5:alpha=1,fade=t=out:st=19.1:d=0.5:alpha=1[ov_s3];"
            "[5:v]format=rgba,fade=t=in:st=21.2:d=0.9:alpha=1,fade=t=out:st=24.7:d=0.9:alpha=1[ov_tt];"
            "[vbase][ov_ts]overlay=0:0:shortest=1[v1];"
            "[v1][ov_s1]overlay=0:0:shortest=1[v2];"
            "[v2][ov_s2]overlay=0:0:shortest=1[v3];"
            "[v3][ov_s3]overlay=0:0:shortest=1[v4];"
            "[v4][ov_tt]overlay=0:0:shortest=1,format=yuv420p[vout]"
        ),
        "-map", "[vout]",
        "-map", "6:a",
        "-c:v", "libx264",
        "-profile:v", "high",
        "-level", "4.1",
        "-pix_fmt", "yuv420p",
        "-crf", "18",
        "-preset", "medium",
        "-r", str(FPS),
        "-c:a", "aac",
        "-b:a", "192k",
        "-ar", "48000",
        "-movflags", "+faststart",
        "-t", "26.0",
        str(target),
    ]
    print(f"[IntroCutscene] Encoding {OUT_CINEMA_MP4} (1280x720 @ {FPS}fps H.264 + AAC)...")
    if retitle:
        audio = video_cmd.index("-c:a")
        video_cmd[audio:video_cmd.index("-movflags")] = ["-c:a", "copy"]
    r_vid = subprocess.run(video_cmd, capture_output=True, text=True, timeout=300)
    if r_vid.returncode != 0:
        raise RuntimeError(f"Video encode failed:\n{r_vid.stderr[-1000:]}")

    if retitle:
        target.replace(OUT_CINEMA_MP4)
    else:
        compose_startup_movie(overlays["boot_crest"])

    # Step 4: Extract 4 acceptance keyframe PNGs from the final encoded MP4 for visual inspection
    for ts, name in (
        ("00:00:03.0", "kf_01_1f_rain_corridor.png"),
        ("00:00:09.5", "kf_02_1f_duty_office.png"),
        ("00:00:16.5", "kf_03_6f_404_corridor.png"),
        ("00:00:23.2", "kf_04_6f_title_reveal.png"),
    ):
        subprocess.run(
            [ffmpeg, "-y", "-ss", ts, "-i", str(OUT_CINEMA_MP4), "-frames:v", "1", str(PREVIEW_DIR / name)],
            capture_output=True,
            timeout=30,
        )

    sz_main = OUT_CINEMA_MP4.stat().st_size / (1024 * 1024)
    print(f"[OK] Opening cinema ready: {OUT_CINEMA_MP4} ({sz_main:.2f} MB, 26.0s @ 24fps)")
    if not retitle:
        print(f"[OK] Startup boot movie : {OUT_BOOT_MP4}")
    print(f"[OK] Keyframes saved to : {PREVIEW_DIR}")


def main() -> int:
    if IN_UNREAL:
        run_unreal_capture()
        return 0
    ap = argparse.ArgumentParser(description="Xingfuli 404 UE5 Intro Cutscene Pipeline (Plan B)")
    ap.add_argument("--overlays-only", action="store_true", help="Only generate Kaiti RGBA overlays")
    ap.add_argument("--compose", action="store_true", help="Compose rendered frames + audio -> MP4")
    ap.add_argument("--retitle", action="store_true", help="Refresh opening text with the original audio, leaving boot intact")
    ap.add_argument("--boot-only", action="store_true", help="Rebuild only the engine splash and startup movie")
    args = ap.parse_args()
    if args.boot_only:
        compose_startup_movie(generate_kaiti_overlays()["boot_crest"])
        return 0
    if args.overlays_only:
        generate_kaiti_overlays()
        return 0
    if args.compose or args.retitle:
        compose_cinema_and_boot_mp4(retitle=args.retitle)
        return 0
    ap.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

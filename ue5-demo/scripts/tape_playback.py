"""Real-time 3D darkroom TapeDesk geometry contract, 3D cursor raycast, and non-clipping insert math."""
from __future__ import annotations

import math
from typing import Any, Dict, Tuple

from flow_nodes import Graph

# Shared optical & spatial contract for the real-time 3D UE5 darkroom TapeDesk.
CAMERA_LOC: Tuple[float, float, float] = (-104.0, 0.0, 176.0)
CAMERA_TGT: Tuple[float, float, float] = (58.0, 0.0, 98.0)
CAMERA_FOCAL_MM = 17.4
CAMERA_SENSOR_W = 23.76
CAMERA_SENSOR_H = 13.365
# Exact resting look-at pitch from CAMERA_LOC -> CAMERA_TGT: atan2(-78, 162) = -25.710 deg.
CAMERA_BASE_PITCH = math.degrees(math.atan2(CAMERA_TGT[2] - CAMERA_LOC[2], CAMERA_TGT[0] - CAMERA_LOC[0]))

# 8 VHS cassettes on the darkroom desk (Z=74.5 tabletop). Index is tape number 00..07.
# 00 Prologue sits front-center; 01..04 back row; 05..07 middle row.
TAPE_POSITIONS: Tuple[Tuple[float, float, float], ...] = (
    (11.0, -4.0, 74.5),    # 00 Prologue (6F)
    (52.0, -56.0, 74.5),   # 01 1F Patrol
    (52.0, -20.0, 74.5),   # 02 2F Bean Mill
    (52.0, 16.0, 74.5),    # 03 3F Sealed
    (52.0, 52.0, 74.5),    # 04 4F Sealed
    (31.5, -40.0, 74.5),   # 05 5F Sealed
    (31.5, -4.0, 74.5),    # 06 6F Sealed
    (31.5, 32.0, 74.5),    # 07 7F Sealed
)
TAPE_HALF_SIZE: Tuple[float, float, float] = (6.3, 11.0, 1.5)  # 12.6 x 22.0 x 3.0 cm

# VCR deck & non-clipping 3-stage tape insertion trajectory (total 3.0s = 72 frames @ 24fps).
VCR_FRONT_X = 84.0
VCR_SLOT_PRE: Tuple[float, float, float] = (74.0, -2.0, 82.5)
VCR_SLOT_IN: Tuple[float, float, float] = (102.0, -2.0, 82.5)
LIFT_HEIGHT_CM = 22.0
ARC_EXTRA_Z_CM = 6.0
PHASE_LIFT_END = 0.55
PHASE_ARC_END = 1.25
PHASE_SLIDE_END = 1.80
HIDE_IN_VCR_TIME = 1.76

# Exact 1920x1080 projected screen bounds of TAPE_POSITIONS under CAMERA_LOC -> CAMERA_TGT.
SLOTS: Tuple[Tuple[int, int, int, int], ...] = (
    (810, 1030, 874, 979),
    (430, 627, 676, 748),
    (715, 893, 676, 748),
    (997, 1174, 676, 748),
    (1263, 1459, 676, 748),
    (509, 723, 765, 850),
    (827, 1022, 765, 850),
    (1132, 1340, 765, 850),
)

# Normalized viewport rect (x0, x1, y0, y1) for the clickable bottom-left "返回菜单" button.
BACK_MENU_RECT: Tuple[float, float, float, float] = (0.030, 0.178, 0.833, 0.894)

# Keep 3.0s playback timeline (72/24) compatible with verify_tape_flow.py and audio cues.
FPS = 24
SHEETS = 6

# Real-time 3D TapeDesk textures imported into /Game/Textures/HUD_TapeDesk (zero 3840x2880 full-screen JPGs!).
NAMES = [
    "CRT_Standby",
    "CRT_Feed0",
    "CRT_Feed1",
    "CRT_Feed2",
    "VCR_Front",
    "TrayPlaque",
    "RainWindow_Bg",
    "BackMenu",
    "BackMenuHover",
]
_UI_ONLY_NAMES = {"BackMenu", "BackMenuHover"}


def import_plates(ctx: Any, ue: Any, dest: str, texs: Dict[str, Any]) -> None:
    """Import real-time 3D darkroom screen/prop/button PNGs generated into Saved/TapeDesk_Src."""
    src_dir = ctx.PROJECT_DIR / "Saved" / "TapeDesk_Src"
    for name in NAMES:
        key = "T_TD_" + name
        src = src_dir / (key + ".png")
        path = dest + "/" + key
        old = ctx.PROJECT_DIR / "Content" / path[6:]
        if not src.is_file() and not ctx.asset_exists(path):
            raise RuntimeError("Missing TapeDesk texture: " + str(src))
        if (
            ctx.asset_exists(path)
            and old.with_suffix(".uasset").is_file()
            and (not src.exists() or old.with_suffix(".uasset").stat().st_mtime >= src.stat().st_mtime)
        ):
            tex = ctx.asset_load(path)
        else:
            tex = ctx.run_import_task(src, dest, key)
            if tex is None:
                raise RuntimeError("Cannot import " + key)
            ctx.safe_set_prop(tex, "srgb", True)
            ctx.safe_set_prop(tex, "never_stream", True)
            if name in _UI_ONLY_NAMES:
                ctx.safe_set_prop(tex, "mip_gen_settings", ue.TextureMipGenSettings.TMGS_NO_MIPMAPS)
                ctx.safe_set_prop(
                    tex,
                    "compression_settings",
                    getattr(ue.TextureCompressionSettings, "TC_EDITOR_ICON", ue.TextureCompressionSettings.TC_DEFAULT),
                )
                ctx.safe_set_prop(tex, "lod_group", ue.TextureGroup.TEXTUREGROUP_UI)
            else:
                ctx.safe_set_prop(tex, "compression_settings", ue.TextureCompressionSettings.TC_DEFAULT)
            ctx.asset_save_loaded(tex, only_if_is_dirty=False)
        texs[key] = tex


def hover(ctx: Any, bg: Any, ed: Any, bel: Any, prev: Any) -> Any:
    """Update bHoverBackMenu + 3D raycast HoverTape (with exact projected SLOTS fallback)."""
    g = Graph(ctx, ed, bel)
    valid, x, y = bg._add_norm_mouse_nodes(ed, bel, "TD.Mouse", ctx)
    p = g.assign(prev, "HoverTape", -1)
    p = g.assign(p, "bHoverBackMenu", "false")
    p_valid, p_invalid = g.test(p, valid)

    # 1) Check bottom-left clickable "返回菜单" button first so it always takes priority.
    bx0, bx1, by0, by1 = BACK_MENU_RECT
    hit_back = bg._add_in_rect(ed, bel, x, y, bx0, bx1, by0, by1, "TD.BackMenuHit", ctx)
    yes_back, p_desk = g.test(p_valid, hit_back)
    back_done = g.assign(yes_back, "bHoverBackMenu", "true")

    # 2) Genuine 3D cursor raycast through the live seated CineCamera (tracks breathing & parallax!).
    # Both GetMousePosition and DeprojectScreenPositionToWorld are pure const UFUNCTIONs (no exec pins!).
    n_mp = ed.add_call_function_node("/Script/Engine.PlayerController.GetMousePosition")
    deproj = g.node(
        "PlayerController.DeprojectScreenPositionToWorld",
        ScreenX=bel.find_output_pin(n_mp, "LocationX"),
        ScreenY=bel.find_output_pin(n_mp, "LocationY"),
    )
    dp_ok, dp_fail = g.test(p_desk, bel.find_output_pin(deproj, "ReturnValue"))

    w_loc = bel.find_output_pin(deproj, "WorldLocation")
    w_dir = bel.find_output_pin(deproj, "WorldDirection")
    b_loc = g.node("KismetMathLibrary.BreakVector", InVec=w_loc)
    b_dir = g.node("KismetMathLibrary.BreakVector", InVec=w_dir)
    end_axes = {}
    for axis in "XYZ":
        step = g.calc("Multiply_DoubleDouble", A=bel.find_output_pin(b_dir, axis), B=600.0)
        end_axes[axis] = g.calc("Add_DoubleDouble", A=bel.find_output_pin(b_loc, axis), B=step)
    end_vec = g.calc("MakeVector", **end_axes)

    trace = g.node(
        "KismetSystemLibrary.LineTraceSingle",
        Start=w_loc,
        End=end_vec,
        TraceChannel="TraceTypeQuery1",
        bTraceComplex="false",
        bIgnoreSelf="true",
        DrawDebugType="None",
    )
    p_tr = g.chain(dp_ok, trace)
    hit_yes, hit_no = g.test(p_tr, bel.find_output_pin(trace, "ReturnValue"))
    b_hit = g.node("GameplayStatics.BreakHitResult", Hit=bel.find_output_pin(trace, "OutHit"))
    hit_actor = bel.find_output_pin(b_hit, "HitActor")

    cur_tag = hit_yes
    ray_found = []
    for i in range(len(SLOTS)):
        has_tag = g.node("Actor.ActorHasTag", Tag=f"TapeIdx{i}")
        ctx._bp_wire(hit_actor, bel.find_self_pin(has_tag), f"TD.RayTag{i}")
        yes_i, cur_tag = g.test(cur_tag, bel.find_result_pin(has_tag))
        ray_found.append(g.assign(yes_i, "HoverTape", i))

    # 3) Fallback to exact idle camera-projected SLOTS if the 3D ray missed (edge graze / first frame).
    fb_p: Any = [cur_tag, hit_no, dp_fail]
    fb_done = []
    for i, (a, b, c, d) in enumerate(SLOTS):
        hit_r = bg._add_in_rect(ed, bel, x, y, a / 1920.0, b / 1920.0, c / 1080.0, d / 1080.0, f"TD.Hit{i}", ctx)
        yes_r, fb_p = g.test(fb_p, hit_r)
        fb_done.append(g.assign(yes_r, "HoverTape", i))
    return [*ray_found, *fb_done, fb_p, back_done, p_invalid]


def draw(ctx: Any, hed: Any, bel: Any, prev: Any, read: Any, w: Any, h: Any) -> Any:
    """Real-time 3D darkroom renders directly underneath; never cover viewport with static 2D plates."""
    return [prev]


def _smoothstep(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def sample_insert_pose(idx: int, t: float) -> Tuple[Tuple[float, float, float], Tuple[float, float, float]]:
    """Reference 3-stage non-clipping insert trajectory matching BP_TapeDeskTape::ReceiveTick."""
    x0, y0, z0 = TAPE_POSITIONS[idx]
    px, py, pz = VCR_SLOT_PRE
    ix, _, _ = VCR_SLOT_IN
    lift_z = z0 + LIFT_HEIGHT_CM
    if t <= PHASE_LIFT_END:
        u = _smoothstep(t / PHASE_LIFT_END)
        return (x0, y0, z0 + LIFT_HEIGHT_CM * u), (0.0, -14.0 * math.sin(math.pi * u), 0.0)
    if t <= PHASE_ARC_END:
        u = _smoothstep((t - PHASE_LIFT_END) / (PHASE_ARC_END - PHASE_LIFT_END))
        x = x0 + (px - x0) * u
        y = y0 + (py - y0) * u
        z = lift_z + (pz - lift_z) * (u * u * u) + ARC_EXTRA_Z_CM * math.sin(math.pi * u)
        return (x, y, z), (0.0, 0.0, 0.0)
    u = _smoothstep((t - PHASE_ARC_END) / (PHASE_SLIDE_END - PHASE_ARC_END))
    x = px + (ix - px) * u
    return (x, py, pz), (0.0, 0.0, 0.0)


def verify_no_clipping() -> Dict[int, float]:
    """Assert zero AABB clipping for Tapes 00, 01, 02 against every neighbor & VCR front lip."""
    hx, hy, hz = TAPE_HALF_SIZE
    clearances: Dict[int, float] = {}
    for idx in (0, 1, 2):
        min_gap = 999.0
        for step in range(int(PHASE_SLIDE_END * 100) + 1):
            t = step * 0.01
            (mx, my, mz), _ = sample_insert_pose(idx, t)
            for j, (ox, oy, oz) in enumerate(TAPE_POSITIONS):
                if j == idx:
                    continue
                if (mx + hx > ox - hx and mx - hx < ox + hx) and (my + hy > oy - hy and my - hy < oy + hy):
                    gap = mz - (oz + hz * 2.0)
                    if gap < min_gap:
                        min_gap = gap
        pre_pos, _ = sample_insert_pose(idx, PHASE_ARC_END)
        assert pre_pos[0] + hx < VCR_FRONT_X, f"Tape {idx:02d} clips VCR front face before horizontal slide!"
        assert min_gap >= 12.0, f"Tape {idx:02d} clearance too low: {min_gap:.2f}cm"
        clearances[idx] = min_gap
    return clearances


if __name__ == "__main__":
    res = verify_no_clipping()
    print("TapeDesk 3D non-clipping audit OK:", {f"{k:02d}": f"+{v:.2f}cm" for k, v in res.items()})

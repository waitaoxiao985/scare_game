#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""1F-only physical ceiling-light double-flicker & true-random event system wired into BP_TabooDirector_1F.

Replaces the legacy deterministic 38s cycle with:
  1. Physics-accurate fluorescent/tungsten failure curves (never an abrupt cut to black):
     - Double-flicker pre-dropout (dip -> flash -> deeper dip -> brief over-voltage surge)
     - 100-120ms phosphor/filament ember tail (0.015-0.018x) into full blackout + ballast/switch click SFX
     - Realistic bi-metallic starter re-ignition stutter (0.65 -> 0.12 -> recovery -> 1.0)
  2. True runtime randomness via UE5 KismetMathLibrary:
     - Initial wait: RandomFloatInRange(12.0, 24.0)s on first PIE tick
     - Post-event wait: RandomFloatInRange(18.0, 48.0)s after every completed/yielded event
     - Variant selection: RandomIntegerInRange(0, 2):
       * Variant 0 (Event A): Classic corridor double-flicker -> 3.22s blackout -> starter re-ignition (4.20s)
       * Variant 1 (Event B): Oppressive long blackout (5.50s) -> 60% brownout hold (~1.0s) -> full restore (7.60s)
       * Variant 2 (Event C): Nervous quick double-flicker -> 35% brownout dip -> quick recover (1.26s, meter-safe)
  3. Zero-conflict Taboo / Blackout yielding:
     - Automatically pauses countdown (and silently aborts/restores intensity + rolls fresh cooldown if mid-event)
       whenever director flags (bRedPhase1, bBlackoutRunning, bOperaRunning) or BP_PTPlayerPawn flags
       (bRedLampActive [Stages 1 & 2], bBlackoutActive, bOperaActive, bRuleFailed, bPatrolComplete) are active.
  4. Edge-triggered stage updates:
     - Only updates LightComponent intensities and triggers one-shot SFX when CeilLastStage changes (zero per-frame spam).
  5. Complete exec convergence:
     - Every execution path converges into the returned tail exec list so downstream BP_TabooDirector_1F tick logic
       never gets skipped.
"""
from __future__ import annotations

from typing import Any, List, Optional, Sequence, Tuple

try:
    import unreal  # type: ignore
except ImportError:
    unreal = None  # type: ignore


# Random cooldown windows (seconds)
INITIAL_COOLDOWN_RANGE: Tuple[float, float] = (12.0, 24.0)
EVENT_COOLDOWN_RANGE: Tuple[float, float] = (18.0, 48.0)
MAX_EVENT_DT: float = 0.05  # Clamp per-frame dt inside active flicker so hitches never skip double-flicker beats
MAX_WAIT_DT: float = 0.10   # Clamp per-frame dt during idle cooldown so load hitches never instant-trigger flicker
IDLE_POLL_INTERVAL: float = 0.25  # Poll idle cooldown at 4 Hz (skips >93% of idle ticks: 0 casts, 0 MPC/light writes)
MAX_IDLE_STEP: float = 0.50       # Upper clamp on accumulated idle step after hitches
DIRTY_MULT_EPS: float = 0.0005    # Dirty-gate epsilon for CeilApplyAllMult (skip redundant MPC + SetIntensity)
# Keep valid corridor lights above 0.0 cd during blackout (0.001 cd = 0.002% of 46 cd -> pure 0/255 black)
# so UE 5.9 stays on ULightComponent::UpdateLightColorAndBrightness fast path without MarkRenderStateDirty()
# VSM shadow cache invalidation & re-ignition frame-time spikes!
VSM_MIN_ACTIVE_INTENSITY_CD: float = 0.001
CORRIDOR_LIGHTING_MPC_PATH: str = "/Game/Materials/Master/MPC_CorridorLighting"
CORRIDOR_LIGHTING_MPC_ALT_PATH: str = "/Game/Materials/MPC_CorridorLighting"

# Lin Suqiu Proximity Corridor Bulb Flicker constants (1F & 6F shared single-writer)
PROX_FLICKER_INTERVAL: float = 0.06       # ~16.6 Hz proximity evaluation throttle
PROX_MAX_DT: float = 0.10                 # Hitch clamp on proximity accumulator
PROX_DIRTY_EPS: float = 0.015             # Per-slot dirty-gate epsilon for SetIntensity
PROX_CORRIDOR_RADIUS_CM: float = 420.0    # Corridor bulb proximity radius (hits 1F & 6F corridor loops)
PROX_ROOM_RADIUS_CM: float = 240.0        # Room bulb proximity radius (prevents 101 wall-bleed at 315cm)
PROX_SFX_RADIUS_CM: float = 320.0         # Nearest bulb ballast click trigger distance
PROX_SFX_COOLDOWN_SEC: float = 3.2        # Minimum interval between proximity ballast clicks
PROX_MPC_PARAM_NAME: str = "GhostProxFlicker"
PROX_ATT_PATH: str = "/Game/Audio/Mix/ATT_Point_Tight"
PROX_CONC_PATH: str = "/Game/Audio/Mix/CONC_Hum_Limit"

# Stage tuple: (stage_id, upper_time_sec, brightness_mult, sfx_kind, sfx_vol, sfx_pitch)
#   sfx_kind: -1 = silent, 0 = crisp fluorescent starter click, 1 = heavy ballast/breaker drop + subtle arc
StageSpec = Tuple[int, float, float, int, float, float]

# Event A (Variant 0): Classic double-flicker -> 3.22s blackout (0.58-3.80s) -> starter re-ignition (3.80-4.20s)
VARIANT_A_STAGES: Tuple[StageSpec, ...] = (
    (1, 0.14, 0.06,  0, 0.30, 1.58),  # 1st sharp dip + starter click
    (2, 0.26, 0.92, -1, 0.00, 1.00),  # 1st recovery flash
    (3, 0.44, 0.04,  0, 0.34, 1.42),  # 2nd deeper dip + starter click
    (4, 0.58, 1.05, -1, 0.00, 1.00),  # 2nd brief over-voltage surge
    (5, 0.68, 0.018, 1, 0.48, 1.36),  # Dying phosphor/filament ember (100ms) + ballast drop/arc SFX
    (6, 3.80, 0.00, -1, 0.00, 1.00),  # Full blackout (0.58-3.80s = 3.22s dark)
    (7, 3.96, 0.65,  0, 0.34, 1.74),  # Re-ignition flash #1 + starter click
    (8, 4.10, 0.12, -1, 0.00, 1.00),  # Brief re-ignition stutter drop
    (9, 4.20, 0.85, -1, 0.00, 1.00),  # Climb toward full voltage before locking to 1.0
)

# Event B (Variant 1): Oppressive long blackout (0.58-6.08s = 5.50s) -> 60% voltage brownout hold -> full restore
VARIANT_B_STAGES: Tuple[StageSpec, ...] = (
    (1,  0.14, 0.06,  0, 0.32, 1.52),  # 1st sharp dip + starter click
    (2,  0.26, 0.92, -1, 0.00, 1.00),  # 1st recovery flash
    (3,  0.44, 0.04,  0, 0.36, 1.35),  # 2nd deeper dip + starter click
    (4,  0.58, 1.05, -1, 0.00, 1.00),  # 2nd brief over-voltage surge
    (5,  0.70, 0.015, 1, 0.54, 1.26),  # Dying ember tail (120ms) + heavier ballast drop/arc SFX
    (6,  6.08, 0.00, -1, 0.00, 1.00),  # Oppressive 5.50s blackout (0.58-6.08s)
    (7,  6.26, 0.65,  0, 0.34, 1.66),  # Re-ignition flash #1 + starter click
    (8,  6.42, 0.12, -1, 0.00, 1.00),  # Re-ignition stutter drop
    (9,  7.45, 0.60, -1, 0.00, 1.00),  # Under-voltage 60% brownout hold (~1.03s)
    (10, 7.60, 0.86,  0, 0.24, 1.88),  # Voltage surge back toward full + crisp relay click
)

# Event C (Variant 2): Nervous quick double-flicker -> 35% brownout dip -> quick recover (meter-reading friendly)
VARIANT_C_STAGES: Tuple[StageSpec, ...] = (
    (1, 0.11, 0.24,  0, 0.24, 1.78),  # Quick 1st dip + light starter click
    (2, 0.21, 0.94, -1, 0.00, 1.00),  # Quick recovery flash
    (3, 0.34, 0.16,  0, 0.28, 1.64),  # Quick 2nd dip + starter click
    (4, 0.44, 1.04, -1, 0.00, 1.00),  # Brief over-voltage flash
    (5, 0.94, 0.35,  0, 0.22, 1.48),  # 35% brownout sag (~0.50s; eerie yet keeps corridor/meters legible)
    (6, 1.08, 0.76, -1, 0.00, 1.00),  # Partial bounce back
    (7, 1.18, 0.36, -1, 0.00, 1.00),  # Final nervous tremor
    (8, 1.26, 0.90, -1, 0.00, 1.00),  # Settle back into steady 1.0
)

VARIANT_CURVES: Tuple[Tuple[str, Tuple[StageSpec, ...]], ...] = (
    ("A", VARIANT_A_STAGES),
    ("B", VARIANT_B_STAGES),
    ("C", VARIANT_C_STAGES),
)


def add_ceiling_flicker_vars(ed: Any, bel: Any, bp: Any) -> None:
    t_lc = bel.get_object_reference_type(unreal.LightComponent)
    t_ac_cls = bel.get_class_reference_type(unreal.ActorComponent)
    t_actor = bel.get_object_reference_type(unreal.Actor)
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    t_att = bel.get_object_reference_type(unreal.SoundAttenuation)
    t_conc = bel.get_object_reference_type(unreal.SoundConcurrency)
    t_mpc = bel.get_object_reference_type(unreal.MaterialParameterCollection)
    t_vec = bel.get_struct_type(unreal.Vector.static_struct())
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_float = bel.get_basic_type_by_name("float")

    # Preserved elapsed timer + 16 instance-editable corridor light slots (strictly ABI-compatible)
    ed.add_member_variable("CeilElapsed", t_float, "0.0")
    for i in range(16):
        ed.add_member_variable(f"CeilLight_{i}", t_lc, "")
        bel.set_blueprint_variable_instance_editable(bp, f"CeilLight_{i}", True)
        ed.add_member_variable(f"CeilBase_{i}", t_float, "0.0")
        bel.set_blueprint_variable_instance_editable(bp, f"CeilBase_{i}", True)
        ed.add_member_variable(f"CeilLoc_{i}", t_vec, "(X=0.0,Y=0.0,Z=0.0)")
        bel.set_blueprint_variable_instance_editable(bp, f"CeilLoc_{i}", True)
        ed.add_member_variable(f"CeilIsRoom_{i}", t_bool, "false")
        bel.set_blueprint_variable_instance_editable(bp, f"CeilIsRoom_{i}", True)
        ed.add_member_variable(f"CeilAppliedSlotMult_{i}", t_float, "1.0")

    # Proximity bulb flicker actor link & QA telemetry (1F & 6F shared)
    ed.add_member_variable("LinSuqiuActorRef", t_actor, "")
    bel.set_blueprint_variable_instance_editable(bp, "LinSuqiuActorRef", True)
    ed.add_member_variable("ActiveProxFlickerCount", t_int, "0")
    bel.set_blueprint_variable_instance_editable(bp, "ActiveProxFlickerCount", True)

    # True-random flicker event director state, proximity flicker state, MPC sync & spatial audio params
    for vn, vt, vd in (
        ("CeilWaitTimer", t_float, "0.0"),
        ("CeilIdlePollAccum", t_float, "0.0"),
        ("CeilIdleStep", t_float, "0.0"),
        ("CeilNextWait", t_float, "-1.0"),
        ("bCeilEventActive", t_bool, "false"),
        ("CeilVariant", t_int, "0"),
        ("CeilPrevVariant", t_int, "-1"),
        ("CeilLastStage", t_int, "0"),
        ("CeilTargetMult", t_float, "1.0"),
        ("CeilAppliedMult", t_float, "1.0"),
        ("CeilSoundKind", t_int, "0"),
        ("CeilSoundVol", t_float, "0.35"),
        ("CeilSoundPitch", t_float, "1.5"),
        ("CeilStarterClickSound", t_sound, ""),
        ("CeilBallastArcSound", t_sound, ""),
        ("CeilLightingMPC", t_mpc, ""),
        ("ProxFlickerAccum", t_float, "0.0"),
        ("ProxSfxCooldown", t_float, "0.0"),
        ("LastGhostProxA", t_float, "0.0"),
        ("bProxSlotsDirty", t_bool, "false"),
        ("ProxStepTmp", t_float, "0.0"),
        ("ProxCountTmp", t_int, "0"),
        ("ProxMultTmp", t_float, "1.0"),
        ("ProxNearestDist", t_float, "99999.0"),
        ("ProxNearestLoc", t_vec, "(X=0.0,Y=0.0,Z=0.0)"),
        ("ProxAttenuation", t_att, ""),
        ("ProxConcurrency", t_conc, ""),
        ("CeilLightCompClassRef", t_ac_cls, ""),
    ):
        ed.add_member_variable(vn, vt, vd)


def wire_begin_play_resolve_lights(
    eg: Any,
    ed: Any,
    bel: Any,
    ctx: Any,
    bp: Any,
    in_execs: Sequence[Any],
    tag: str = "CFD.ResL",
) -> List[Any]:
    """
    On BeginPlay, resolve live LightComponent references from CorridorLight_0..15 via
    Actor.GetComponentByClass(LightComponent) -> Cast LightComponent -> CeilLight_0..15.
    Eliminates UE5 cross-actor SCS component TRASH pointers on Blueprint lights (e.g. BP_FlickerLamp)
    on both 1F and 6F while keeping native PointLight/SpotLight slots 100% live.
    """
    if bp is not None and hasattr(bp, "generated_class") and bp.generated_class() is not None:
        cdo = unreal.get_default_object(bp.generated_class())
        if cdo is not None:
            ctx.safe_set_prop(cdo, "CeilLightCompClassRef", unreal.LightComponent)

    cur: List[Any] = list(in_execs)
    for i in range(16):
        ng_act = ed.add_get_member_variable_node(f"CorridorLight_{i}")
        nv_act = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        nb_act = ed.add_branch_node()
        ctx._bp_wire_all(cur, bel.find_execute_pin(nb_act), f"{tag}.Br{i}")
        ctx._bp_wire(bel.find_result_pin(ng_act), bel.find_input_pin(nv_act, "Object"), f"{tag}.V{i}")
        ctx._bp_wire(bel.find_result_pin(nv_act), bel.find_condition_pin(nb_act), f"{tag}.C{i}")

        # Pure Actor.GetComponentByClass(CeilLightCompClassRef) -> Cast LightComponent -> Set CeilLight_i
        n_gbc = ed.add_call_function_node("/Script/Engine.Actor.GetComponentByClass")
        ctx._bp_wire(bel.find_result_pin(ng_act), bel.find_self_pin(n_gbc), f"{tag}.Self{i}")
        ctx._bp_wire(
            bel.find_result_pin(ed.add_get_member_variable_node("CeilLightCompClassRef")),
            bel.find_input_pin(n_gbc, "ComponentClass"),
            f"{tag}.Cls{i}",
        )
        n_clc = bel.create_node_from_reference(eg, "cast LightComponent", unreal.Vector2D(0, 0))
        ctx._bp_wire(bel.find_then_pin(nb_act), bel.find_execute_pin(n_clc), f"{tag}.Cast{i}")
        ctx._bp_wire(bel.find_result_pin(n_gbc), bel.find_input_pin(n_clc, "Object"), f"{tag}.Obj{i}")
        ns_lc = ed.add_set_member_variable_node(f"CeilLight_{i}")
        ctx._bp_wire(bel.find_then_pin(n_clc), bel.find_execute_pin(ns_lc), f"{tag}.Set{i}")
        ctx._bp_wire(ctx._bp_cast_obj_pin(n_clc), bel.find_input_pin(ns_lc, f"CeilLight_{i}"), f"{tag}.Val{i}")

        next_cur: List[Any] = [bel.find_then_pin(ns_lc), bel.find_else_pin(nb_act)]
        cf_pin = bel.find_output_pin(n_clc, "CastFailed")
        if cf_pin is not None:
            next_cur.append(cf_pin)
        cur = next_cur
    return cur


def wire_ceiling_flicker(
    eg: Any,
    ed: Any,
    bel: Any,
    ctx: Any,
    bp: Any,
    in_exec: Any,
    dt_pin: Any,
    tag: str = "CFD",
    as_pawn_pin: Any = None,
    pawn_cls_path: Optional[str] = None,
    ai_cls_path: Optional[str] = None,
) -> Any:
    """Append global physical double-flicker + Lin Suqiu proximity bulb flicker; return converged tail exec pins."""

    def _get(var_name: str, owner_cls: Optional[str] = None) -> Any:
        n = (
            ed.add_get_member_variable_node(var_name, owner_cls)
            if owner_cls is not None
            else ed.add_get_member_variable_node(var_name)
        )
        return n

    def _math2(fn: str, a_pin: Any, b_val: Any, t: str) -> Any:
        n = ed.add_call_function_node(f"/Script/Engine.KismetMathLibrary.{fn}")
        if not isinstance(a_pin, str):
            ctx._bp_wire(a_pin, bel.find_input_pin(n, "A"), f"{t}.A")
        if not isinstance(b_val, str):
            ctx._bp_wire(b_val, bel.find_input_pin(n, "B"), f"{t}.B")
        if isinstance(a_pin, str):
            ctx._bp_set_pin(n, "A", a_pin)
        if isinstance(b_val, str):
            ctx._bp_set_pin(n, "B", b_val)
        return bel.find_result_pin(n)

    def _not_b(pin: Any, t: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        ctx._bp_wire(pin, bel.find_input_pin(n, "A"), f"{t}.Not")
        return bel.find_result_pin(n)

    def _abs_f(pin: Any, t: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
        ctx._bp_wire(pin, bel.find_input_pin(n, "A"), f"{t}.Abs")
        return bel.find_result_pin(n)

    def _sin_f(pin: Any, t: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
        ctx._bp_wire(pin, bel.find_input_pin(n, "A"), f"{t}.Sin")
        return bel.find_result_pin(n)

    def _clamp_f(val_pin: Any, lo: str, hi: str, t: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
        ctx._bp_wire(val_pin, bel.find_input_pin(n, "Value"), f"{t}.V")
        ctx._bp_set_pin(n, "Min", lo)
        ctx._bp_set_pin(n, "Max", hi)
        return bel.find_result_pin(n)

    def _lerp_f(a_val: Any, b_val: Any, alpha_pin: Any, t: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Lerp")
        if isinstance(a_val, str):
            ctx._bp_set_pin(n, "A", a_val)
        else:
            ctx._bp_wire(a_val, bel.find_input_pin(n, "A"), f"{t}.A")
        if isinstance(b_val, str):
            ctx._bp_set_pin(n, "B", b_val)
        else:
            ctx._bp_wire(b_val, bel.find_input_pin(n, "B"), f"{t}.B")
        if isinstance(alpha_pin, str):
            ctx._bp_set_pin(n, "Alpha", alpha_pin)
        else:
            ctx._bp_wire(alpha_pin, bel.find_input_pin(n, "Alpha"), f"{t}.Al")
        return bel.find_result_pin(n)

    def _select_f(a_val: Any, b_val: Any, pick_a_pin: Any, t: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
        if isinstance(a_val, str):
            ctx._bp_set_pin(n, "A", a_val)
        else:
            ctx._bp_wire(a_val, bel.find_input_pin(n, "A"), f"{t}.A")
        if isinstance(b_val, str):
            ctx._bp_set_pin(n, "B", b_val)
        else:
            ctx._bp_wire(b_val, bel.find_input_pin(n, "B"), f"{t}.B")
        ctx._bp_wire(pick_a_pin, bel.find_input_pin(n, "bPickA"), f"{t}.P")
        return bel.find_result_pin(n)

    def _rnd_float(lo: float, hi: float, t: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.RandomFloatInRange")
        ctx._bp_set_pin(n, "Min", f"{lo:.2f}")
        ctx._bp_set_pin(n, "Max", f"{hi:.2f}")
        return bel.find_result_pin(n)

    def _rnd_int(lo: int, hi: int, t: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.RandomIntegerInRange")
        ctx._bp_set_pin(n, "Min", str(lo))
        ctx._bp_set_pin(n, "Max", str(hi))
        return bel.find_result_pin(n)

    def _set_var(in_execs: Sequence[Any], var_name: str, val_or_pin: Any, t: str) -> Any:
        ns = ed.add_set_member_variable_node(var_name)
        ctx._bp_wire_all(list(in_execs), bel.find_execute_pin(ns), f"{t}.Ex")
        if isinstance(val_or_pin, str):
            ctx._bp_set_pin(ns, var_name, val_or_pin)
        else:
            ctx._bp_wire(val_or_pin, bel.find_input_pin(ns, var_name), f"{t}.Val")
        return bel.find_then_pin(ns)

    def _write_mpc_ghost_prox(in_execs: Sequence[Any], r_val: Any, g_val: Any, b_val: Any, a_val: Any, t: str) -> List[Any]:
        ng_m = _get("CeilLightingMPC")
        nv_m = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        nb_m = ed.add_branch_node()
        n_col = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeColor")
        for pin_name, val in (("R", r_val), ("G", g_val), ("B", b_val), ("A", a_val)):
            if isinstance(val, str):
                ctx._bp_set_pin(n_col, pin_name, val)
            else:
                ctx._bp_wire(val, bel.find_input_pin(n_col, pin_name), f"{t}.Col{pin_name}")
        ns_v = ed.add_call_function_node("/Script/Engine.KismetMaterialLibrary.SetVectorParameterValue")
        ctx._bp_wire_all(list(in_execs), bel.find_execute_pin(nb_m), f"{t}.Br")
        ctx._bp_wire(bel.find_result_pin(ng_m), bel.find_input_pin(nv_m, "Object"), f"{t}.V")
        ctx._bp_wire(bel.find_result_pin(nv_m), bel.find_condition_pin(nb_m), f"{t}.C")
        ctx._bp_wire(bel.find_then_pin(nb_m), bel.find_execute_pin(ns_v), f"{t}.Set")
        ctx._bp_wire(bel.find_result_pin(ng_m), bel.find_input_pin(ns_v, "Collection"), f"{t}.Col")
        ctx._bp_set_pin(ns_v, "ParameterName", PROX_MPC_PARAM_NAME)
        ctx._bp_wire(bel.find_result_pin(n_col), bel.find_input_pin(ns_v, "ParameterValue"), f"{t}.Val")
        return [bel.find_then_pin(ns_v), bel.find_else_pin(nb_m)]

    def _play_sound_if_valid(
        in_execs: Sequence[Any],
        sound_var: str,
        vol_pin: Any,
        pitch_pin_or_str: Any,
        t: str,
        loc_pin: Optional[Any] = None,
    ) -> Tuple[Any, Any]:
        """Branch on IsValid(sound_var); play spatially via PlaySoundAtLocation when loc_pin provided (attenuation is bound on SoundWave), else PlaySound2D."""
        ng = _get(sound_var)
        nv = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        nb = ed.add_branch_node()
        use_3d = loc_pin is not None
        npl = ed.add_call_function_node(
            "/Script/Engine.GameplayStatics.PlaySoundAtLocation"
            if use_3d
            else "/Script/Engine.GameplayStatics.PlaySound2D"
        )
        ctx._bp_wire_all(list(in_execs), bel.find_execute_pin(nb), f"{t}.Br")
        ctx._bp_wire(bel.find_result_pin(ng), bel.find_input_pin(nv, "Object"), f"{t}.V")
        ctx._bp_wire(bel.find_result_pin(nv), bel.find_condition_pin(nb), f"{t}.C")
        ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(npl), f"{t}.Pl")
        ctx._bp_wire(bel.find_result_pin(ng), bel.find_input_pin(npl, "Sound"), f"{t}.Snd")
        if use_3d:
            ctx._bp_wire(loc_pin, bel.find_input_pin(npl, "Location"), f"{t}.Loc")
        if isinstance(vol_pin, str):
            ctx._bp_set_pin(npl, "VolumeMultiplier", vol_pin)
        else:
            ctx._bp_wire(vol_pin, bel.find_input_pin(npl, "VolumeMultiplier"), f"{t}.Vol")
        if isinstance(pitch_pin_or_str, str):
            ctx._bp_set_pin(npl, "PitchMultiplier", pitch_pin_or_str)
        else:
            ctx._bp_wire(pitch_pin_or_str, bel.find_input_pin(npl, "PitchMultiplier"), f"{t}.Pit")
        return bel.find_then_pin(npl), bel.find_else_pin(nb)

    # ------------------------------------------------------------------
    # 1) Custom Event: CeilApplyAllMult
    #    Sole-writer 16-light intensity applier combining global CeilTargetMult AND per-slot CeilAppliedSlotMult_i:
    #      FinalIntensity_i = FMax(0.001, CeilBase_i * CeilTargetMult * CeilAppliedSlotMult_i)
    #    AND syncing MPC_CorridorLighting.CeilingEmissiveMult so physical bulb meshes darken in sync.
    #    - Zero MPC writes & zero SetIntensity calls whenever |CeilTargetMult - CeilAppliedMult| <= eps.
    #    - Skips zero-base / unpopulated light slots (CeilBase_i <= 0.001).
    #    - Floors active light intensity at VSM_MIN_ACTIVE_INTENSITY_CD (0.001 cd) and NEVER toggles CastShadows/Visibility!
    # ------------------------------------------------------------------
    ce_apply = ed.add_custom_event_node("CeilApplyAllMult")
    diff_m = _math2(
        "Subtract_DoubleDouble",
        bel.find_result_pin(_get("CeilTargetMult")),
        bel.find_result_pin(_get("CeilAppliedMult")),
        f"{tag}.Apply.Diff",
    )
    is_dirty = _math2(
        "Greater_DoubleDouble",
        _abs_f(diff_m, f"{tag}.Apply.Abs"),
        f"{DIRTY_MULT_EPS:.5f}",
        f"{tag}.Apply.GtEps",
    )
    nb_dirty = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(ce_apply), bel.find_execute_pin(nb_dirty), f"{tag}.Apply.BrDirty")
    ctx._bp_wire(is_dirty, bel.find_condition_pin(nb_dirty), f"{tag}.Apply.CDirty")

    p_rec = _set_var(
        [bel.find_then_pin(nb_dirty)],
        "CeilAppliedMult",
        bel.find_result_pin(_get("CeilTargetMult")),
        f"{tag}.Apply.Rec",
    )
    # Sync physical ceiling bulb emissive meshes via MPC_CorridorLighting.CeilingEmissiveMult (exact 0.0 in blackout!)
    ng_mpc = _get("CeilLightingMPC")
    nv_mpc = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    nb_mpc = ed.add_branch_node()
    ns_mpc = ed.add_call_function_node("/Script/Engine.KismetMaterialLibrary.SetScalarParameterValue")
    ctx._bp_wire(p_rec, bel.find_execute_pin(nb_mpc), f"{tag}.Apply.MpcBr")
    ctx._bp_wire(bel.find_result_pin(ng_mpc), bel.find_input_pin(nv_mpc, "Object"), f"{tag}.Apply.MpcV")
    ctx._bp_wire(bel.find_result_pin(nv_mpc), bel.find_condition_pin(nb_mpc), f"{tag}.Apply.MpcC")
    ctx._bp_wire(bel.find_then_pin(nb_mpc), bel.find_execute_pin(ns_mpc), f"{tag}.Apply.MpcSet")
    ctx._bp_wire(bel.find_result_pin(ng_mpc), bel.find_input_pin(ns_mpc, "Collection"), f"{tag}.Apply.MpcCol")
    ctx._bp_set_pin(ns_mpc, "ParameterName", "CeilingEmissiveMult")
    ctx._bp_wire(bel.find_result_pin(_get("CeilTargetMult")), bel.find_input_pin(ns_mpc, "ParameterValue"), f"{tag}.Apply.MpcVal")

    cur_a: List[Any] = [bel.find_then_pin(ns_mpc), bel.find_else_pin(nb_mpc)]
    mult_pin = bel.find_result_pin(_get("CeilTargetMult"))
    for i in range(16):
        ng = _get(f"CeilLight_{i}")
        base_pin = bel.find_result_pin(_get(f"CeilBase_{i}"))
        slot_m_pin = bel.find_result_pin(_get(f"CeilAppliedSlotMult_{i}"))
        nv = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        ctx._bp_wire(bel.find_result_pin(ng), bel.find_input_pin(nv, "Object"), f"{tag}.Apply.V{i}")
        has_base = _math2("Greater_DoubleDouble", base_pin, f"{VSM_MIN_ACTIVE_INTENSITY_CD:.4f}", f"{tag}.Apply.HB{i}")
        can_set = _math2("BooleanAND", bel.find_result_pin(nv), has_base, f"{tag}.Apply.And{i}")
        nb = ed.add_branch_node()
        ns = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        ctx._bp_wire_all(cur_a, bel.find_execute_pin(nb), f"{tag}.Apply.Br{i}")
        ctx._bp_wire(can_set, bel.find_condition_pin(nb), f"{tag}.Apply.C{i}")
        ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(ns), f"{tag}.Apply.S{i}")
        ctx._bp_wire(bel.find_result_pin(ng), bel.find_self_pin(ns), f"{tag}.Apply.Self{i}")
        scaled_g = _math2("Multiply_DoubleDouble", base_pin, mult_pin, f"{tag}.Apply.MG{i}")
        scaled_c = _math2("Multiply_DoubleDouble", scaled_g, slot_m_pin, f"{tag}.Apply.MC{i}")
        vsm_safe_int = _math2("FMax", scaled_c, f"{VSM_MIN_ACTIVE_INTENSITY_CD:.4f}", f"{tag}.Apply.FMax{i}")
        ctx._bp_wire(vsm_safe_int, bel.find_input_pin(ns, "NewIntensity"), f"{tag}.Apply.I{i}")
        cur_a = [bel.find_then_pin(ns), bel.find_else_pin(nb)]

    # ------------------------------------------------------------------
    # 2) Custom Event: CeilPlayBallastSfx
    #    Authentic Flow Music audio cues only (zero synthesis), played spatially overhead
    #    via PlaySoundAtLocation (player_loc + (0, 0, 125) ceiling ballast height; ATT_Point_Tight bound on Wave!):
    #      Kind 0 -> crisp fluorescent starter click (SFX_Fluorescent_Starter, fallback SFX_Flashlight_Click / BreakerSound)
    #      Kind 1 -> heavy ballast/breaker drop (BreakerSound) + subtle arc buzz (SFX_Meter_ArcJolt)
    # ------------------------------------------------------------------
    ce_sfx = ed.add_custom_event_node("CeilPlayBallastSfx")
    # Compute spatial overhead ceiling-fixture world location above player (fallback to director actor if pawn absent)
    n_sgp = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
    ctx._bp_set_pin(n_sgp, "PlayerIndex", "0")
    n_sploc = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
    ctx._bp_wire(bel.find_result_pin(n_sgp), bel.find_self_pin(n_sploc), f"{tag}.Sfx.PLoc")
    n_ceil_off = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_VectorVector")
    ctx._bp_wire(bel.find_result_pin(n_sploc), bel.find_input_pin(n_ceil_off, "A"), f"{tag}.Sfx.OffA")
    ctx._bp_set_pin(n_ceil_off, "B", "(X=0.0,Y=0.0,Z=125.0)")
    sfx_loc_pin = bel.find_result_pin(n_ceil_off)

    nb_kind = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(ce_sfx), bel.find_execute_pin(nb_kind), f"{tag}.Sfx.BrKind")
    ctx._bp_wire(
        _math2("EqualEqual_IntInt", bel.find_result_pin(_get("CeilSoundKind")), "1", f"{tag}.Sfx.IsK1"),
        bel.find_condition_pin(nb_kind),
        f"{tag}.Sfx.CK1",
    )
    # Kind 1: BreakerSound drop + optional subtle arc jolt layer (overhead spatialized!)
    k1_pl, k1_no = _play_sound_if_valid(
        [bel.find_then_pin(nb_kind)],
        "BreakerSound",
        bel.find_result_pin(_get("CeilSoundVol")),
        bel.find_result_pin(_get("CeilSoundPitch")),
        f"{tag}.Sfx.Drop",
        loc_pin=sfx_loc_pin,
    )
    arc_vol = _math2("Multiply_DoubleDouble", bel.find_result_pin(_get("CeilSoundVol")), "0.42", f"{tag}.Sfx.ArcVol")
    _play_sound_if_valid(
        [k1_pl, k1_no],
        "CeilBallastArcSound",
        arc_vol,
        "1.28",
        f"{tag}.Sfx.Arc",
        loc_pin=sfx_loc_pin,
    )
    # Kind 0: Crisp fluorescent starter click (spatialized overhead; fallback to attenuated BreakerSound)
    _k0_pl, k0_no = _play_sound_if_valid(
        [bel.find_else_pin(nb_kind)],
        "CeilStarterClickSound",
        bel.find_result_pin(_get("CeilSoundVol")),
        bel.find_result_pin(_get("CeilSoundPitch")),
        f"{tag}.Sfx.Clk",
        loc_pin=sfx_loc_pin,
    )
    fb_vol = _math2("Multiply_DoubleDouble", bel.find_result_pin(_get("CeilSoundVol")), "0.55", f"{tag}.Sfx.FbVol")
    _play_sound_if_valid(
        [k0_no],
        "BreakerSound",
        fb_vol,
        bel.find_result_pin(_get("CeilSoundPitch")),
        f"{tag}.Sfx.ClkFb",
        loc_pin=sfx_loc_pin,
    )

    # ------------------------------------------------------------------
    # 2b) Custom Event: CeilProxCleanIfDirty
    #     Dirty-gated clean restore whenever proximity gate is inactive (dormant/redlamp/blackout/dead):
    #     restores any modified CeilAppliedSlotMult_i back to 1.0, sets ActiveProxFlickerCount=0,
    #     and writes MPC GhostProxFlicker=(0,0,-99999,0) ONCE. Zero work when already clean!
    # ------------------------------------------------------------------
    ce_pclean = ed.add_custom_event_node("CeilProxCleanIfDirty")
    need_pclean = _math2(
        "BooleanOR",
        _math2(
            "BooleanOR",
            bel.find_result_pin(_get("bProxSlotsDirty")),
            _math2("Greater_DoubleDouble", bel.find_result_pin(_get("LastGhostProxA")), "0.0", f"{tag}.PC.LA"),
            f"{tag}.PC.Or1",
        ),
        _math2("Greater_IntInt", bel.find_result_pin(_get("ActiveProxFlickerCount")), "0", f"{tag}.PC.Cnt"),
        f"{tag}.PC.Need",
    )
    nb_pclean = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(ce_pclean), bel.find_execute_pin(nb_pclean), f"{tag}.PC.Br")
    ctx._bp_wire(need_pclean, bel.find_condition_pin(nb_pclean), f"{tag}.PC.C")

    p_cl = _set_var([bel.find_then_pin(nb_pclean)], "bProxSlotsDirty", "false", f"{tag}.PC.ClrD")
    p_cl = _set_var([p_cl], "ActiveProxFlickerCount", "0", f"{tag}.PC.ClrC")
    p_cl = _set_var([p_cl], "LastGhostProxA", "0.0", f"{tag}.PC.ClrA")
    p_cl = _set_var([p_cl], "ProxFlickerAccum", "0.0", f"{tag}.PC.ClrAcc")
    cur_cl = _write_mpc_ghost_prox([p_cl], "0.0", "0.0", "-99999.0", "0.0", f"{tag}.PC.Mpc")
    cl_gmult = bel.find_result_pin(_get("CeilTargetMult"))
    for i in range(16):
        ng = _get(f"CeilLight_{i}")
        base_pin = bel.find_result_pin(_get(f"CeilBase_{i}"))
        sm_pin = bel.find_result_pin(_get(f"CeilAppliedSlotMult_{i}"))
        nv = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        ctx._bp_wire(bel.find_result_pin(ng), bel.find_input_pin(nv, "Object"), f"{tag}.PC.V{i}")
        sm_diff = _abs_f(_math2("Subtract_DoubleDouble", sm_pin, "1.0", f"{tag}.PC.Sub{i}"), f"{tag}.PC.Abs{i}")
        slot_dirty = _math2("Greater_DoubleDouble", sm_diff, "0.001", f"{tag}.PC.Gt{i}")
        has_b = _math2("Greater_DoubleDouble", base_pin, f"{VSM_MIN_ACTIVE_INTENSITY_CD:.4f}", f"{tag}.PC.HB{i}")
        do_rst = _math2("BooleanAND", _math2("BooleanAND", bel.find_result_pin(nv), has_b, f"{tag}.PC.A1_{i}"), slot_dirty, f"{tag}.PC.A2_{i}")
        nb_s = ed.add_branch_node()
        ctx._bp_wire_all(cur_cl, bel.find_execute_pin(nb_s), f"{tag}.PC.Br{i}")
        ctx._bp_wire(do_rst, bel.find_condition_pin(nb_s), f"{tag}.PC.C{i}")
        p_sm1 = _set_var([bel.find_then_pin(nb_s)], f"CeilAppliedSlotMult_{i}", "1.0", f"{tag}.PC.SM1_{i}")
        ns_i = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        ctx._bp_wire(p_sm1, bel.find_execute_pin(ns_i), f"{tag}.PC.SI{i}")
        ctx._bp_wire(bel.find_result_pin(ng), bel.find_self_pin(ns_i), f"{tag}.PC.Self{i}")
        rest_i = _math2("FMax", _math2("Multiply_DoubleDouble", base_pin, cl_gmult, f"{tag}.PC.Mul{i}"), f"{VSM_MIN_ACTIVE_INTENSITY_CD:.4f}", f"{tag}.PC.FMx{i}")
        ctx._bp_wire(rest_i, bel.find_input_pin(ns_i, "NewIntensity"), f"{tag}.PC.Val{i}")
        cur_cl = [bel.find_then_pin(ns_i), bel.find_else_pin(nb_s)]

    # Compile once so CallFunction nodes can target CeilApplyAllMult, CeilPlayBallastSfx & CeilProxCleanIfDirty
    bel.compile_blueprint(bp)
    bp_cls_path = bp.generated_class().get_path_name()

    # ------------------------------------------------------------------
    # 2c) Custom Event: CeilProxReset (called on FloorResetSeq / RetryCurrentFloorInPlace!)
    #     Cleanly resets BOTH global flicker & proximity flicker, writes GhostProxFlicker=(0,0,-99999,0),
    #     and forces CeilApplyAllMult to restore 1.0x intensity + CeilingEmissiveMult=1.0!
    # ------------------------------------------------------------------
    ce_prst = ed.add_custom_event_node("CeilProxReset")
    p_r = bel.find_then_pin(ce_prst)
    for rvn, rvv in (
        ("bCeilEventActive", "false"),
        ("CeilElapsed", "0.0"),
        ("CeilLastStage", "0"),
        ("CeilWaitTimer", "0.0"),
        ("CeilIdlePollAccum", "0.0"),
        ("CeilTargetMult", "1.0"),
        ("CeilAppliedMult", "-1.0"),
        ("ProxFlickerAccum", "0.0"),
        ("ProxSfxCooldown", "0.0"),
        ("ActiveProxFlickerCount", "0"),
        ("LastGhostProxA", "0.0"),
        ("bProxSlotsDirty", "false"),
    ):
        p_r = _set_var([p_r], rvn, rvv, f"{tag}.Rst.{rvn}")
    for i in range(16):
        p_r = _set_var([p_r], f"CeilAppliedSlotMult_{i}", "1.0", f"{tag}.Rst.SM{i}")
    r_mpc_out = _write_mpc_ghost_prox([p_r], "0.0", "0.0", "-99999.0", "0.0", f"{tag}.Rst.Mpc")
    nc_rap = ed.add_call_function_node(f"{bp_cls_path}.CeilApplyAllMult")
    ctx._bp_wire_all(r_mpc_out, bel.find_execute_pin(nc_rap), f"{tag}.Rst.CallAp")

    # Compile again so BP_TabooDirector_1F's FloorResetSeq block can call CeilProxReset!
    bel.compile_blueprint(bp)
    bp_cls_path = bp.generated_class().get_path_name()

    # Populate CDO ballast/starter SFX + spatial attenuation/concurrency + LightComponent class ref + MPC (zero synthesis!)
    cdo = unreal.get_default_object(bp.generated_class())
    if cdo is not None:
        ctx.safe_set_prop(cdo, "CeilLightCompClassRef", unreal.LightComponent)
    audio_dir = getattr(ctx, "AUDIO_DEST_DIR", "/Game/Audio")
    asset_load_fn = getattr(ctx, "asset_load", None)
    if cdo is not None and callable(asset_load_fn):
        clk_snd = (
            asset_load_fn(f"{audio_dir}/SFX_Fluorescent_Starter")
            or asset_load_fn(f"{audio_dir}/SFX_Flashlight_Click")
            or asset_load_fn(f"{audio_dir}/SFX_Breaker_Throw")
        )
        if clk_snd is not None:
            ctx.safe_set_prop(cdo, "CeilStarterClickSound", clk_snd)
        arc_snd = asset_load_fn(f"{audio_dir}/SFX_Meter_ArcJolt")
        if arc_snd is not None:
            ctx.safe_set_prop(cdo, "CeilBallastArcSound", arc_snd)
        att_obj = asset_load_fn(PROX_ATT_PATH)
        if att_obj is not None:
            ctx.safe_set_prop(cdo, "ProxAttenuation", att_obj)
        conc_obj = asset_load_fn(PROX_CONC_PATH)
        if conc_obj is not None:
            ctx.safe_set_prop(cdo, "ProxConcurrency", conc_obj)
        mpc_obj = asset_load_fn(CORRIDOR_LIGHTING_MPC_PATH) or asset_load_fn(CORRIDOR_LIGHTING_MPC_ALT_PATH)
        if mpc_obj is None and hasattr(ctx, "ensure_corridor_lighting_mpc"):
            try:
                mpc_obj = ctx.ensure_corridor_lighting_mpc()
            except Exception:
                mpc_obj = None
        if mpc_obj is not None:
            ctx.safe_set_prop(cdo, "CeilLightingMPC", mpc_obj)

    def _call_apply(in_execs: Sequence[Any], t: str) -> Any:
        nc = ed.add_call_function_node(f"{bp_cls_path}.CeilApplyAllMult")
        ctx._bp_wire_all(list(in_execs), bel.find_execute_pin(nc), f"{t}.CallApply")
        return bel.find_then_pin(nc)

    def _call_pclean(in_execs: Sequence[Any], t: str) -> Any:
        nc = ed.add_call_function_node(f"{bp_cls_path}.CeilProxCleanIfDirty")
        ctx._bp_wire_all(list(in_execs), bel.find_execute_pin(nc), f"{t}.CallPClean")
        return bel.find_then_pin(nc)

    def _call_sfx(in_execs: Sequence[Any], kind: int, vol: float, pitch: float, t: str) -> Any:
        p = _set_var(in_execs, "CeilSoundKind", str(kind), f"{t}.SK")
        p = _set_var([p], "CeilSoundVol", f"{vol:.3f}", f"{t}.SV")
        p = _set_var([p], "CeilSoundPitch", f"{pitch:.3f}", f"{t}.SP")
        nc = ed.add_call_function_node(f"{bp_cls_path}.CeilPlayBallastSfx")
        ctx._bp_wire(p, bel.find_execute_pin(nc), f"{t}.CallSfx")
        return bel.find_then_pin(nc)

    out_execs: List[Any] = []
    finish_execs: List[Any] = []

    # ------------------------------------------------------------------
    # 3) Idle Cooldown 4Hz Fast-Path Gate
    #    During the 18-48s silent cooldown (>90% of play time), accumulate dt and exit
    #    immediately on ~93% of frames with ZERO GetPlayerPawn, ZERO Cast, ZERO MPC/light writes.
    #    Active flicker curves & frame-0 init bypass this gate for full frame-rate precision.
    # ------------------------------------------------------------------
    has_wait_init = _math2("GreaterEqual_DoubleDouble", bel.find_result_pin(_get("CeilNextWait")), "0.0", f"{tag}.HasInit")
    can_idle_throttle = _math2("BooleanAND", _not_b(bel.find_result_pin(_get("bCeilEventActive")), f"{tag}.IdleNotAct"), has_wait_init, f"{tag}.CanThrottle")
    nb_throttle = ed.add_branch_node()
    ctx._bp_wire(in_exec, bel.find_execute_pin(nb_throttle), f"{tag}.BrThrottle")
    ctx._bp_wire(can_idle_throttle, bel.find_condition_pin(nb_throttle), f"{tag}.CThrottle")

    clamped_idle_dt = _math2("FMin", dt_pin, f"{MAX_WAIT_DT:.3f}", f"{tag}.IdleDtClp")
    p_acc = _set_var(
        [bel.find_then_pin(nb_throttle)],
        "CeilIdlePollAccum",
        _math2("Add_DoubleDouble", bel.find_result_pin(_get("CeilIdlePollAccum")), clamped_idle_dt, f"{tag}.IdleAdd"),
        f"{tag}.IdleAccSet",
    )
    nb_due = ed.add_branch_node()
    ctx._bp_wire(p_acc, bel.find_execute_pin(nb_due), f"{tag}.BrIdleDue")
    ctx._bp_wire(
        _math2(
            "GreaterEqual_DoubleDouble",
            bel.find_result_pin(_get("CeilIdlePollAccum")),
            f"{IDLE_POLL_INTERVAL:.3f}",
            f"{tag}.IdleDueGE",
        ),
        bel.find_condition_pin(nb_due),
        f"{tag}.CIdleDue",
    )
    # Fast-path silent exit from global flicker stage (still enters proximity stage below!)
    out_execs.append(bel.find_else_pin(nb_due))

    p_step_due = _set_var(
        [bel.find_then_pin(nb_due)],
        "CeilIdleStep",
        _math2("FMin", bel.find_result_pin(_get("CeilIdlePollAccum")), f"{MAX_IDLE_STEP:.3f}", f"{tag}.IdleStepClp"),
        f"{tag}.IdleStepSet",
    )
    p_step_due = _set_var([p_step_due], "CeilIdlePollAccum", "0.0", f"{tag}.IdleAccClr")
    p_step_now = _set_var([bel.find_else_pin(nb_throttle)], "CeilIdleStep", clamped_idle_dt, f"{tag}.IdleStepNow")

    # ------------------------------------------------------------------
    # 3b) Taboo / Blackout Conflict Guard (null-safe & covers Red-Lamp Stage 1+2, Blackout, Opera, Death/End!)
    #     Yields immediately whenever director flags OR BP_PTPlayerPawn taboo/end flags are active.
    # ------------------------------------------------------------------
    taboo_flag_01 = _math2(
        "BooleanOR",
        bel.find_result_pin(_get("bRedPhase1")),
        bel.find_result_pin(_get("bBlackoutRunning")),
        f"{tag}.Busy01",
    )
    taboo_flag_all = _math2(
        "BooleanOR",
        taboo_flag_01,
        bel.find_result_pin(_get("bOperaRunning")),
        f"{tag}.BusyAll",
    )
    nb_busy1 = ed.add_branch_node()
    ctx._bp_wire_all([p_step_due, p_step_now], bel.find_execute_pin(nb_busy1), f"{tag}.BrBusy1")
    ctx._bp_wire(taboo_flag_all, bel.find_condition_pin(nb_busy1), f"{tag}.CBusy1")

    busy_execs: List[Any] = [bel.find_then_pin(nb_busy1)]
    not_busy_execs: List[Any] = []

    # Resolve BP_PTPlayerPawn class path if not passed by caller
    bp_dir = getattr(ctx, "BP_DEST_DIR", "/Game/Blueprints")
    if pawn_cls_path is None and callable(asset_load_fn):
        pawn_bp = asset_load_fn(f"{bp_dir}/BP_PTPlayerPawn")
        if pawn_bp is not None and hasattr(pawn_bp, "generated_class") and pawn_bp.generated_class() is not None:
            pawn_cls_path = pawn_bp.generated_class().get_path_name()

    if pawn_cls_path and (as_pawn_pin is not None or hasattr(ctx, "_bp_cast_obj_pin")):
        if as_pawn_pin is not None:
            as_p = as_pawn_pin
            p_check_in = bel.find_else_pin(nb_busy1)
            cast_fail_pin = None
        else:
            n_gp = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
            ctx._bp_set_pin(n_gp, "PlayerIndex", "0")
            n_cp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
            ctx._bp_wire(bel.find_else_pin(nb_busy1), bel.find_execute_pin(n_cp), f"{tag}.CastP")
            ctx._bp_wire(bel.find_result_pin(n_gp), bel.find_input_pin(n_cp, "Object"), f"{tag}.PObj")
            as_p = ctx._bp_cast_obj_pin(n_cp)
            p_check_in = bel.find_then_pin(n_cp)
            cast_fail_pin = bel.find_output_pin(n_cp, "CastFailed")

        def _get_pawn_bool(prop_name: str, t_p: str) -> Any:
            ng_p = _get(prop_name, pawn_cls_path)
            ctx._bp_wire(as_p, bel.find_self_pin(ng_p), t_p)
            return bel.find_result_pin(ng_p)

        p_b1 = _math2(
            "BooleanOR",
            _get_pawn_bool("bRedLampActive", f"{tag}.PRL"),
            _get_pawn_bool("bBlackoutActive", f"{tag}.PBO"),
            f"{tag}.PB01",
        )
        p_b2 = _math2(
            "BooleanOR",
            p_b1,
            _get_pawn_bool("bOperaActive", f"{tag}.POP"),
            f"{tag}.PB02",
        )
        p_b3 = _math2(
            "BooleanOR",
            _get_pawn_bool("bRuleFailed", f"{tag}.PRF"),
            _get_pawn_bool("bPatrolComplete", f"{tag}.PPC"),
            f"{tag}.PB03",
        )
        # Also yield during Tutorial Mode so new players never get hit by a 5.5s pitch-blackout mid-onboarding!
        p_b4 = _math2(
            "BooleanOR",
            p_b3,
            _get_pawn_bool("bTutorialActive", f"{tag}.PTut"),
            f"{tag}.PB04",
        )
        p_busy_all = _math2("BooleanOR", p_b2, p_b4, f"{tag}.PBAll")

        nb_pbusy = ed.add_branch_node()
        ctx._bp_wire(p_check_in, bel.find_execute_pin(nb_pbusy), f"{tag}.BrPBusy")
        ctx._bp_wire(p_busy_all, bel.find_condition_pin(nb_pbusy), f"{tag}.CPBusy")
        busy_execs.append(bel.find_then_pin(nb_pbusy))
        not_busy_execs.append(bel.find_else_pin(nb_pbusy))
        if cast_fail_pin is not None:
            not_busy_execs.append(cast_fail_pin)
    else:
        not_busy_execs.append(bel.find_else_pin(nb_busy1))

    # Busy path -> if a flicker event was mid-flight, silently abort & restore 1.0x + roll fresh cooldown;
    # otherwise pause countdown cleanly and exit.
    nb_busy_act = ed.add_branch_node()
    ctx._bp_wire_all(busy_execs, bel.find_execute_pin(nb_busy_act), f"{tag}.BrBusyAct")
    ctx._bp_wire(bel.find_result_pin(_get("bCeilEventActive")), bel.find_condition_pin(nb_busy_act), f"{tag}.CBusyAct")
    finish_execs.append(bel.find_then_pin(nb_busy_act))
    out_execs.append(bel.find_else_pin(nb_busy_act))

    # ------------------------------------------------------------------
    # 4) Main State Branch: bCeilEventActive ? ActiveCurve : IdleCountdown
    # ------------------------------------------------------------------
    nb_act = ed.add_branch_node()
    ctx._bp_wire_all(not_busy_execs, bel.find_execute_pin(nb_act), f"{tag}.BrAct")
    ctx._bp_wire(bel.find_result_pin(_get("bCeilEventActive")), bel.find_condition_pin(nb_act), f"{tag}.CAct")

    # --- 4A) IDLE COUNTDOWN PATH (bCeilEventActive == false) ---
    # First-frame lazy init: if CeilNextWait < 0.0 -> roll initial random wait (12.0-24.0s)
    nb_init = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(nb_act), bel.find_execute_pin(nb_init), f"{tag}.BrInit")
    ctx._bp_wire(
        _math2("Less_DoubleDouble", bel.find_result_pin(_get("CeilNextWait")), "0.0", f"{tag}.NeedInit"),
        bel.find_condition_pin(nb_init),
        f"{tag}.CInit",
    )
    p_init = _set_var(
        [bel.find_then_pin(nb_init)],
        "CeilNextWait",
        _rnd_float(INITIAL_COOLDOWN_RANGE[0], INITIAL_COOLDOWN_RANGE[1], f"{tag}.InitRnd"),
        f"{tag}.InitSet",
    )
    p_init = _set_var([p_init], "CeilIdlePollAccum", "0.0", f"{tag}.InitAcc0")
    out_execs.append(p_init)

    # Advance CeilWaitTimer += CeilIdleStep (accumulated at 4 Hz with hitch clamping)
    p_winc = _set_var(
        [bel.find_else_pin(nb_init)],
        "CeilWaitTimer",
        _math2(
            "Add_DoubleDouble",
            bel.find_result_pin(_get("CeilWaitTimer")),
            bel.find_result_pin(_get("CeilIdleStep")),
            f"{tag}.WAdd",
        ),
        f"{tag}.WSet",
    )
    nb_trig = ed.add_branch_node()
    ctx._bp_wire(p_winc, bel.find_execute_pin(nb_trig), f"{tag}.BrTrig")
    ctx._bp_wire(
        _math2(
            "GreaterEqual_DoubleDouble",
            bel.find_result_pin(_get("CeilWaitTimer")),
            bel.find_result_pin(_get("CeilNextWait")),
            f"{tag}.TrigGE",
        ),
        bel.find_condition_pin(nb_trig),
        f"{tag}.CTrig",
    )
    out_execs.append(bel.find_else_pin(nb_trig))

    # Countdown expired -> trigger random event variant (0 = A, 1 = B, 2 = C)
    # Anti-repeat guard: never roll oppressive 5.5s Variant B (1) twice in a row -> downgrade repeat to Variant C (2)!
    p_tr = _set_var([bel.find_then_pin(nb_trig)], "bCeilEventActive", "true", f"{tag}.TrAct")
    p_tr = _set_var([p_tr], "CeilWaitTimer", "0.0", f"{tag}.TrW0")
    p_tr = _set_var([p_tr], "CeilElapsed", "0.0", f"{tag}.TrE0")
    p_tr = _set_var([p_tr], "CeilLastStage", "0", f"{tag}.TrS0")
    p_tr = _set_var([p_tr], "CeilVariant", _rnd_int(0, len(VARIANT_CURVES) - 1, f"{tag}.TrVRnd"), f"{tag}.TrVar")
    is_rep_b = _math2(
        "BooleanAND",
        _math2("EqualEqual_IntInt", bel.find_result_pin(_get("CeilVariant")), "1", f"{tag}.IsB"),
        _math2("EqualEqual_IntInt", bel.find_result_pin(_get("CeilPrevVariant")), "1", f"{tag}.WasB"),
        f"{tag}.RepB",
    )
    nb_repb = ed.add_branch_node()
    ctx._bp_wire(p_tr, bel.find_execute_pin(nb_repb), f"{tag}.BrRepB")
    ctx._bp_wire(is_rep_b, bel.find_condition_pin(nb_repb), f"{tag}.CRepB")
    p_downg = _set_var([bel.find_then_pin(nb_repb)], "CeilVariant", "2", f"{tag}.RepB2C")
    p_rec_prev = _set_var(
        [p_downg, bel.find_else_pin(nb_repb)],
        "CeilPrevVariant",
        bel.find_result_pin(_get("CeilVariant")),
        f"{tag}.RecPrevV",
    )
    out_execs.append(p_rec_prev)

    # --- 4B) ACTIVE EVENT CURVE PATH (bCeilEventActive == true) ---
    # Clamp dt to MAX_EVENT_DT so frame hitches never skip over the double-flicker pre-dropout beats
    clamped_dt = _math2("FMin", dt_pin, f"{MAX_EVENT_DT:.3f}", f"{tag}.DtClp")
    p_einc = _set_var(
        [bel.find_then_pin(nb_act)],
        "CeilElapsed",
        _math2("Add_DoubleDouble", bel.find_result_pin(_get("CeilElapsed")), clamped_dt, f"{tag}.EAdd"),
        f"{tag}.ESet",
    )

    def _wire_variant_curve(
        entry_exec: Any,
        v_name: str,
        stages: Tuple[StageSpec, ...],
    ) -> None:
        cur_v: List[Any] = [entry_exec]
        for stage_id, hi_sec, mult, sfx_kind, sfx_vol, sfx_pitch in stages:
            st_tag = f"{tag}.V{v_name}.S{stage_id}"
            nb_win = ed.add_branch_node()
            ctx._bp_wire_all(cur_v, bel.find_execute_pin(nb_win), f"{st_tag}.BrW")
            ctx._bp_wire(
                _math2("Less_DoubleDouble", bel.find_result_pin(_get("CeilElapsed")), f"{hi_sec:.3f}", f"{st_tag}.LT"),
                bel.find_condition_pin(nb_win),
                f"{st_tag}.CW",
            )
            # Edge-trigger: only apply lights & play SFX once when entering this stage
            nb_chg = ed.add_branch_node()
            ctx._bp_wire(bel.find_then_pin(nb_win), bel.find_execute_pin(nb_chg), f"{st_tag}.BrChg")
            ctx._bp_wire(
                _math2("NotEqual_IntInt", bel.find_result_pin(_get("CeilLastStage")), str(stage_id), f"{st_tag}.Neq"),
                bel.find_condition_pin(nb_chg),
                f"{st_tag}.CChg",
            )
            out_execs.append(bel.find_else_pin(nb_chg))

            p_st = _set_var([bel.find_then_pin(nb_chg)], "CeilLastStage", str(stage_id), f"{st_tag}.SetSt")
            p_st = _set_var([p_st], "CeilTargetMult", f"{mult:.4f}", f"{st_tag}.SetM")
            p_st = _call_apply([p_st], f"{st_tag}.Ap")
            if sfx_kind >= 0:
                p_st = _call_sfx([p_st], sfx_kind, sfx_vol, sfx_pitch, f"{st_tag}.Sfx")
            out_execs.append(p_st)
            cur_v = [bel.find_else_pin(nb_win)]

        # Past final stage -> merge into shared FinishAndRoll block
        finish_execs.extend(cur_v)

    # Dispatch by CeilVariant: 0 -> A, 1 -> B, else (2) -> C
    nb_v0 = ed.add_branch_node()
    ctx._bp_wire(p_einc, bel.find_execute_pin(nb_v0), f"{tag}.BrV0")
    ctx._bp_wire(
        _math2("EqualEqual_IntInt", bel.find_result_pin(_get("CeilVariant")), "0", f"{tag}.EqV0"),
        bel.find_condition_pin(nb_v0),
        f"{tag}.CV0",
    )
    _wire_variant_curve(bel.find_then_pin(nb_v0), "A", VARIANT_A_STAGES)

    nb_v1 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(nb_v0), bel.find_execute_pin(nb_v1), f"{tag}.BrV1")
    ctx._bp_wire(
        _math2("EqualEqual_IntInt", bel.find_result_pin(_get("CeilVariant")), "1", f"{tag}.EqV1"),
        bel.find_condition_pin(nb_v1),
        f"{tag}.CV1",
    )
    _wire_variant_curve(bel.find_then_pin(nb_v1), "B", VARIANT_B_STAGES)
    _wire_variant_curve(bel.find_else_pin(nb_v1), "C", VARIANT_C_STAGES)

    # ------------------------------------------------------------------
    # 5) Shared FinishAndRoll Block (handles both normal event end & taboo abort)
    #    Restores full 1.0x intensity and rolls next random cooldown (18.0-48.0s).
    # ------------------------------------------------------------------
    p_fin = _set_var(finish_execs, "bCeilEventActive", "false", f"{tag}.Fin.Act0")
    p_fin = _set_var([p_fin], "CeilElapsed", "0.0", f"{tag}.Fin.El0")
    p_fin = _set_var([p_fin], "CeilLastStage", "0", f"{tag}.Fin.St0")
    p_fin = _set_var([p_fin], "CeilWaitTimer", "0.0", f"{tag}.Fin.W0")
    p_fin = _set_var([p_fin], "CeilIdlePollAccum", "0.0", f"{tag}.Fin.Acc0")
    p_fin = _set_var(
        [p_fin],
        "CeilNextWait",
        _rnd_float(EVENT_COOLDOWN_RANGE[0], EVENT_COOLDOWN_RANGE[1], f"{tag}.Fin.Rnd"),
        f"{tag}.Fin.Next",
    )
    p_fin = _set_var([p_fin], "CeilTargetMult", "1.0", f"{tag}.Fin.M1")
    p_fin = _call_apply([p_fin], f"{tag}.Fin.Ap")
    out_execs.append(p_fin)

    # ------------------------------------------------------------------
    # 6) Lin Suqiu Proximity Corridor Bulb Flicker (1F & 6F Shared Single-Writer, ~16 Hz!)
    #    - Active ONLY when (Pawn.bLinSuqiuActive || Pawn.bTutorialStep5GhostActive)
    #      && !bRedLampActive && !bBlackoutActive && !bRuleFailed && !bPatrolComplete
    #      && IsValid(LinSuqiuActorRef) && LinSuqiuAI.AIState >= 1.
    #    - Writes MPC_CorridorLighting.GhostProxFlicker = (GhostLoc.XYZ, 1.0/0.75) for HISM/6F bulb sync.
    #    - Per-slot dirty-gated SetIntensity (eps=0.015), corridor radius 420cm / room radius 240cm,
    #      non-harmonic asynchronous prime-phase wave, VSM floor >= 0.001cd, never toggles shadows/visibility.
    #    - Restrained spatial ballast click (<320cm, 3.2s cooldown, ATT_Point_Tight + CONC_Hum_Limit).
    # ------------------------------------------------------------------
    if ai_cls_path is None and callable(asset_load_fn):
        ai_bp = asset_load_fn(f"{bp_dir}/BP_LinSuqiuAI")
        if ai_bp is not None and hasattr(ai_bp, "generated_class") and ai_bp.generated_class() is not None:
            ai_cls_path = ai_bp.generated_class().get_path_name()

    if not (pawn_cls_path and ai_cls_path and hasattr(ctx, "_bp_cast_obj_pin")):
        return out_execs

    final_out: List[Any] = []
    if as_pawn_pin is not None:
        prox_as_p = as_pawn_pin
        prox_entry: List[Any] = list(out_execs)
    else:
        n_pgp = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
        ctx._bp_set_pin(n_pgp, "PlayerIndex", "0")
        n_pcp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
        ctx._bp_wire_all(out_execs, bel.find_execute_pin(n_pcp), f"{tag}.Prox.CastP")
        ctx._bp_wire(bel.find_result_pin(n_pgp), bel.find_input_pin(n_pcp, "Object"), f"{tag}.Prox.PObj")
        prox_as_p = ctx._bp_cast_obj_pin(n_pcp)
        prox_entry = [bel.find_then_pin(n_pcp)]
        p_cf = bel.find_output_pin(n_pcp, "CastFailed")
        if p_cf is not None:
            final_out.append(_call_pclean([p_cf], f"{tag}.Prox.PCF"))

    def _p_prop(prop_name: str, t_p: str) -> Any:
        ng_p = _get(prop_name, pawn_cls_path)
        ctx._bp_wire(prox_as_p, bel.find_self_pin(ng_p), t_p)
        return bel.find_result_pin(ng_p)

    # Gate 1 (zero AI cast when dormant / redlamp / blackout / end!)
    ghost_want = _math2(
        "BooleanOR",
        _p_prop("bLinSuqiuActive", f"{tag}.Prox.Act"),
        _p_prop("bTutorialStep5GhostActive", f"{tag}.Prox.T5"),
        f"{tag}.Prox.Want",
    )
    prox_block_1 = _math2(
        "BooleanOR",
        _math2("BooleanOR", _p_prop("bRedLampActive", f"{tag}.Prox.RL"), _p_prop("bBlackoutActive", f"{tag}.Prox.BO"), f"{tag}.Prox.B1"),
        _math2("BooleanOR", bel.find_result_pin(_get("bRedPhase1")), bel.find_result_pin(_get("bBlackoutRunning")), f"{tag}.Prox.B2"),
        f"{tag}.Prox.B12",
    )
    prox_block_all = _math2(
        "BooleanOR",
        prox_block_1,
        _math2("BooleanOR", _p_prop("bRuleFailed", f"{tag}.Prox.RF"), _p_prop("bPatrolComplete", f"{tag}.Prox.PC"), f"{tag}.Prox.B3"),
        f"{tag}.Prox.BAll",
    )
    ng_lin = _get("LinSuqiuActorRef")
    nv_lin = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    ctx._bp_wire(bel.find_result_pin(ng_lin), bel.find_input_pin(nv_lin, "Object"), f"{tag}.Prox.VLin")
    prox_gate_1 = _math2(
        "BooleanAND",
        _math2("BooleanAND", ghost_want, _not_b(prox_block_all, f"{tag}.Prox.NB"), f"{tag}.Prox.G1"),
        bel.find_result_pin(nv_lin),
        f"{tag}.Prox.GAll",
    )
    nb_pg1 = ed.add_branch_node()
    ctx._bp_wire_all(prox_entry, bel.find_execute_pin(nb_pg1), f"{tag}.Prox.BrG1")
    ctx._bp_wire(prox_gate_1, bel.find_condition_pin(nb_pg1), f"{tag}.Prox.CG1")
    final_out.append(_call_pclean([bel.find_else_pin(nb_pg1)], f"{tag}.Prox.Off1"))

    # ~16 Hz proximity evaluation throttle (ProxFlickerAccum >= 0.06s)
    prox_dt = _math2("FMin", dt_pin, f"{PROX_MAX_DT:.3f}", f"{tag}.Prox.DtClp")
    p_pacc = _set_var(
        [bel.find_then_pin(nb_pg1)],
        "ProxFlickerAccum",
        _math2("Add_DoubleDouble", bel.find_result_pin(_get("ProxFlickerAccum")), prox_dt, f"{tag}.Prox.AccAdd"),
        f"{tag}.Prox.AccSet",
    )
    nb_pdue = ed.add_branch_node()
    ctx._bp_wire(p_pacc, bel.find_execute_pin(nb_pdue), f"{tag}.Prox.BrDue")
    ctx._bp_wire(
        _math2("GreaterEqual_DoubleDouble", bel.find_result_pin(_get("ProxFlickerAccum")), f"{PROX_FLICKER_INTERVAL:.3f}", f"{tag}.Prox.DueGE"),
        bel.find_condition_pin(nb_pdue),
        f"{tag}.Prox.CDue",
    )
    final_out.append(bel.find_else_pin(nb_pdue))

    p_ps = _set_var([bel.find_then_pin(nb_pdue)], "ProxStepTmp", bel.find_result_pin(_get("ProxFlickerAccum")), f"{tag}.Prox.Step")
    p_ps = _set_var([p_ps], "ProxFlickerAccum", "0.0", f"{tag}.Prox.Acc0")
    p_ps = _set_var(
        [p_ps],
        "ProxSfxCooldown",
        _math2(
            "FMax",
            _math2("Subtract_DoubleDouble", bel.find_result_pin(_get("ProxSfxCooldown")), bel.find_result_pin(_get("ProxStepTmp")), f"{tag}.Prox.CdSub"),
            "0.0",
            f"{tag}.Prox.CdMx",
        ),
        f"{tag}.Prox.CdSet",
    )

    # Gate 2: Cast LinSuqiuActorRef -> BP_LinSuqiuAI and require AIState >= 1 (not Dormant!)
    n_cai = bel.create_node_from_reference(eg, f"cast {ai_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(p_ps, bel.find_execute_pin(n_cai), f"{tag}.Prox.CastAI")
    ctx._bp_wire(bel.find_result_pin(_get("LinSuqiuActorRef")), bel.find_input_pin(n_cai, "Object"), f"{tag}.Prox.AIObj")
    as_ai = ctx._bp_cast_obj_pin(n_cai)
    ai_cf = bel.find_output_pin(n_cai, "CastFailed")
    if ai_cf is not None:
        final_out.append(_call_pclean([ai_cf], f"{tag}.Prox.AICF"))

    ng_aist = _get("AIState", ai_cls_path)
    ctx._bp_wire(as_ai, bel.find_self_pin(ng_aist), f"{tag}.Prox.AISt")
    nb_aist = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cai), bel.find_execute_pin(nb_aist), f"{tag}.Prox.BrSt")
    ctx._bp_wire(
        _math2("GreaterEqual_IntInt", bel.find_result_pin(ng_aist), "1", f"{tag}.Prox.StGE1"),
        bel.find_condition_pin(nb_aist),
        f"{tag}.Prox.CSt",
    )
    final_out.append(_call_pclean([bel.find_else_pin(nb_aist)], f"{tag}.Prox.Dorm"))

    # Active 16 Hz proximity pass: read GhostLoc & GhostAlertLevel -> sync MPC GhostProxFlicker!
    n_gloc = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
    ctx._bp_wire(as_ai, bel.find_self_pin(n_gloc), f"{tag}.Prox.GLoc")
    ghost_loc_p = bel.find_result_pin(n_gloc)
    n_brk_gl = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakVector")
    ctx._bp_wire(ghost_loc_p, bel.find_input_pin(n_brk_gl, "InVec"), f"{tag}.Prox.BrkGL")

    is_intense_p = _math2("GreaterEqual_IntInt", _p_prop("GhostAlertLevel", f"{tag}.Prox.GAL"), "2", f"{tag}.Prox.Intense")
    prox_a_p = _select_f("1.0", "0.75", is_intense_p, f"{tag}.Prox.SelA")

    p_ev = _set_var([bel.find_then_pin(nb_aist)], "LastGhostProxA", prox_a_p, f"{tag}.Prox.SetLA")
    mpc_ev_out = _write_mpc_ghost_prox(
        [p_ev],
        bel.find_output_pin(n_brk_gl, "X"),
        bel.find_output_pin(n_brk_gl, "Y"),
        bel.find_output_pin(n_brk_gl, "Z"),
        prox_a_p,
        f"{tag}.Prox.MpcW",
    )
    p_ev = _set_var(mpc_ev_out, "ProxCountTmp", "0", f"{tag}.Prox.Cnt0")
    p_ev = _set_var([p_ev], "ProxNearestDist", "99999.0", f"{tag}.Prox.ND0")

    t_prox = bel.find_result_pin(ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds"))
    min_m_p = _select_f("0.08", "0.25", is_intense_p, f"{tag}.Prox.MinM")
    max_m_p = _select_f("1.12", "1.05", is_intense_p, f"{tag}.Prox.MaxM")
    gmult_prox = bel.find_result_pin(_get("CeilTargetMult"))

    # Unrolled O(16) per-slot proximity evaluation with dirty-gate (only updates 1-3 nearby bulbs!)
    cur_p: List[Any] = [p_ev]
    for i in range(16):
        st = f"{tag}.P{i}"
        ng_l = _get(f"CeilLight_{i}")
        base_p = bel.find_result_pin(_get(f"CeilBase_{i}"))
        nv_l = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        ctx._bp_wire(bel.find_result_pin(ng_l), bel.find_input_pin(nv_l, "Object"), f"{st}.V")
        slot_ok = _math2(
            "BooleanAND",
            bel.find_result_pin(nv_l),
            _math2("Greater_DoubleDouble", base_p, f"{VSM_MIN_ACTIVE_INTENSITY_CD:.4f}", f"{st}.HB"),
            f"{st}.Ok",
        )
        nb_ok = ed.add_branch_node()
        ctx._bp_wire_all(cur_p, bel.find_execute_pin(nb_ok), f"{st}.BrOk")
        ctx._bp_wire(slot_ok, bel.find_condition_pin(nb_ok), f"{st}.COk")

        loc_i = bel.find_result_pin(_get(f"CeilLoc_{i}"))
        rad_i = _select_f(
            f"{PROX_ROOM_RADIUS_CM:.1f}",
            f"{PROX_CORRIDOR_RADIUS_CM:.1f}",
            bel.find_result_pin(_get(f"CeilIsRoom_{i}")),
            f"{st}.Rad",
        )
        n_d2d = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
        ctx._bp_wire(ghost_loc_p, bel.find_input_pin(n_d2d, "V1"), f"{st}.D1")
        ctx._bp_wire(loc_i, bel.find_input_pin(n_d2d, "V2"), f"{st}.D2")
        d_i = bel.find_result_pin(n_d2d)

        nb_in = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(nb_ok), bel.find_execute_pin(nb_in), f"{st}.BrIn")
        ctx._bp_wire(_math2("Less_DoubleDouble", d_i, rad_i, f"{st}.InR"), bel.find_condition_pin(nb_in), f"{st}.CIn")

        # --- In proximity (d < radius) ---
        p_in = _set_var(
            [bel.find_then_pin(nb_in)],
            "ProxCountTmp",
            _math2("Add_IntInt", bel.find_result_pin(_get("ProxCountTmp")), "1", f"{st}.CntAdd"),
            f"{st}.CntInc",
        )
        nb_near = ed.add_branch_node()
        ctx._bp_wire(p_in, bel.find_execute_pin(nb_near), f"{st}.BrNr")
        ctx._bp_wire(
            _math2("Less_DoubleDouble", d_i, bel.find_result_pin(_get("ProxNearestDist")), f"{st}.NrLT"),
            bel.find_condition_pin(nb_near),
            f"{st}.CNr",
        )
        p_nr = _set_var([bel.find_then_pin(nb_near)], "ProxNearestDist", d_i, f"{st}.NrD")
        p_nr = _set_var([p_nr], "ProxNearestLoc", loc_i, f"{st}.NrL")

        # Non-harmonic asynchronous irregular flicker waveform with slot-unique prime phase
        ph = i * 2.37 + 0.71
        w1 = _sin_f(_math2("Add_DoubleDouble", _math2("Multiply_DoubleDouble", t_prox, "17.3", f"{st}.T1"), f"{ph:.4f}", f"{st}.P1"), f"{st}.W1")
        w2 = _sin_f(_math2("Add_DoubleDouble", _math2("Multiply_DoubleDouble", t_prox, "37.1", f"{st}.T2"), f"{ph * 1.73:.4f}", f"{st}.P2"), f"{st}.W2")
        w3 = _sin_f(_math2("Add_DoubleDouble", _math2("Multiply_DoubleDouble", t_prox, "7.9", f"{st}.T3"), f"{ph * 0.61:.4f}", f"{st}.P3"), f"{st}.W3")
        raw_w = _math2(
            "Add_DoubleDouble",
            _math2("Multiply_DoubleDouble", _math2("Multiply_DoubleDouble", w1, w2, f"{st}.W12"), "0.55", f"{st}.W12S"),
            _math2("Multiply_DoubleDouble", w3, "0.45", f"{st}.W3S"),
            f"{st}.Raw",
        )
        u_w = _clamp_f(_math2("Multiply_DoubleDouble", _math2("Add_DoubleDouble", raw_w, "1.0", f"{st}.U1"), "0.5", f"{st}.U2"), "0.0", "1.0", f"{st}.UClp")
        wave_m = _lerp_f(min_m_p, max_m_p, u_w, f"{st}.WM")
        falloff = _clamp_f(
            _math2(
                "Multiply_DoubleDouble",
                _math2("Subtract_DoubleDouble", "1.0", _math2("Divide_DoubleDouble", d_i, rad_i, f"{st}.DR"), f"{st}.F1"),
                "1.35",
                f"{st}.F2",
            ),
            "0.0",
            "1.0",
            f"{st}.FClp",
        )
        pm_calc = _lerp_f("1.0", wave_m, falloff, f"{st}.PM")

        p_pm = _set_var([p_nr, bel.find_else_pin(nb_near)], "ProxMultTmp", pm_calc, f"{st}.SetPM")
        p_pm = _set_var([p_pm], "bProxSlotsDirty", "true", f"{st}.MarkD")
        pm_val = bel.find_result_pin(_get("ProxMultTmp"))
        cur_sm = bel.find_result_pin(_get(f"CeilAppliedSlotMult_{i}"))
        nb_dty = ed.add_branch_node()
        ctx._bp_wire(p_pm, bel.find_execute_pin(nb_dty), f"{st}.BrDty")
        ctx._bp_wire(
            _math2(
                "Greater_DoubleDouble",
                _abs_f(_math2("Subtract_DoubleDouble", pm_val, cur_sm, f"{st}.DS"), f"{st}.DA"),
                f"{PROX_DIRTY_EPS:.4f}",
                f"{st}.DGt",
            ),
            bel.find_condition_pin(nb_dty),
            f"{st}.CDty",
        )
        p_ap = _set_var([bel.find_then_pin(nb_dty)], f"CeilAppliedSlotMult_{i}", pm_val, f"{st}.SetSM")
        ns_in = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        ctx._bp_wire(p_ap, bel.find_execute_pin(ns_in), f"{st}.SI")
        ctx._bp_wire(bel.find_result_pin(ng_l), bel.find_self_pin(ns_in), f"{st}.SIS")
        comb_in = _math2(
            "FMax",
            _math2("Multiply_DoubleDouble", _math2("Multiply_DoubleDouble", base_p, gmult_prox, f"{st}.BG"), pm_val, f"{st}.BGP"),
            f"{VSM_MIN_ACTIVE_INTENSITY_CD:.4f}",
            f"{st}.FMx",
        )
        ctx._bp_wire(comb_in, bel.find_input_pin(ns_in, "NewIntensity"), f"{st}.SIV")

        # --- Out of proximity (d >= radius): dirty-gated restore to 1.0 ---
        cur_sm_out = bel.find_result_pin(_get(f"CeilAppliedSlotMult_{i}"))
        nb_orst = ed.add_branch_node()
        ctx._bp_wire(bel.find_else_pin(nb_in), bel.find_execute_pin(nb_orst), f"{st}.BrOR")
        ctx._bp_wire(
            _math2(
                "Greater_DoubleDouble",
                _abs_f(_math2("Subtract_DoubleDouble", "1.0", cur_sm_out, f"{st}.OS"), f"{st}.OA"),
                f"{PROX_DIRTY_EPS:.4f}",
                f"{st}.OGt",
            ),
            bel.find_condition_pin(nb_orst),
            f"{st}.COR",
        )
        p_or = _set_var([bel.find_then_pin(nb_orst)], f"CeilAppliedSlotMult_{i}", "1.0", f"{st}.OR1")
        ns_out = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        ctx._bp_wire(p_or, bel.find_execute_pin(ns_out), f"{st}.OSI")
        ctx._bp_wire(bel.find_result_pin(ng_l), bel.find_self_pin(ns_out), f"{st}.OSIS")
        comb_out = _math2(
            "FMax",
            _math2("Multiply_DoubleDouble", base_p, gmult_prox, f"{st}.OBG"),
            f"{VSM_MIN_ACTIVE_INTENSITY_CD:.4f}",
            f"{st}.OFMx",
        )
        ctx._bp_wire(comb_out, bel.find_input_pin(ns_out, "NewIntensity"), f"{st}.OSIV")

        cur_p = [
            bel.find_else_pin(nb_ok),
            bel.find_then_pin(ns_in),
            bel.find_else_pin(nb_dty),
            bel.find_then_pin(ns_out),
            bel.find_else_pin(nb_orst),
        ]

    # Store QA telemetry count + clear bProxSlotsDirty when 0 bulbs affected
    p_tail = _set_var(cur_p, "ActiveProxFlickerCount", bel.find_result_pin(_get("ProxCountTmp")), f"{tag}.Prox.SetCnt")
    nb_zcnt = ed.add_branch_node()
    ctx._bp_wire(p_tail, bel.find_execute_pin(nb_zcnt), f"{tag}.Prox.BrZC")
    ctx._bp_wire(
        _math2("EqualEqual_IntInt", bel.find_result_pin(_get("ProxCountTmp")), "0", f"{tag}.Prox.ZCEq"),
        bel.find_condition_pin(nb_zcnt),
        f"{tag}.Prox.CZC",
    )
    p_zclr = _set_var([bel.find_then_pin(nb_zcnt)], "bProxSlotsDirty", "false", f"{tag}.Prox.ZClr")

    # Restrained spatial ballast click on nearest affected bulb (<320cm, 3.2s cooldown, ATT_Point_Tight + CONC_Hum_Limit)
    ng_psnd = _get("CeilStarterClickSound")
    nv_psnd = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    ctx._bp_wire(bel.find_result_pin(ng_psnd), bel.find_input_pin(nv_psnd, "Object"), f"{tag}.Prox.VSnd")
    can_psfx = _math2(
        "BooleanAND",
        _math2(
            "BooleanAND",
            _math2("Less_DoubleDouble", bel.find_result_pin(_get("ProxNearestDist")), f"{PROX_SFX_RADIUS_CM:.1f}", f"{tag}.Prox.SfxD"),
            _math2("LessEqual_DoubleDouble", bel.find_result_pin(_get("ProxSfxCooldown")), "0.0", f"{tag}.Prox.SfxCd"),
            f"{tag}.Prox.SfxA1",
        ),
        bel.find_result_pin(nv_psnd),
        f"{tag}.Prox.SfxOk",
    )
    nb_psfx = ed.add_branch_node()
    ctx._bp_wire_all([p_zclr, bel.find_else_pin(nb_zcnt)], bel.find_execute_pin(nb_psfx), f"{tag}.Prox.BrSfx")
    ctx._bp_wire(can_psfx, bel.find_condition_pin(nb_psfx), f"{tag}.Prox.CSfx")
    p_scd = _set_var([bel.find_then_pin(nb_psfx)], "ProxSfxCooldown", f"{PROX_SFX_COOLDOWN_SEC:.2f}", f"{tag}.Prox.SfxCdSet")
    n_pspl = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySoundAtLocation")
    ctx._bp_wire(p_scd, bel.find_execute_pin(n_pspl), f"{tag}.Prox.SfxPl")
    ctx._bp_wire(bel.find_result_pin(ng_psnd), bel.find_input_pin(n_pspl, "Sound"), f"{tag}.Prox.SfxSnd")
    ctx._bp_wire(bel.find_result_pin(_get("ProxNearestLoc")), bel.find_input_pin(n_pspl, "Location"), f"{tag}.Prox.SfxLoc")
    ctx._bp_set_pin(n_pspl, "VolumeMultiplier", "0.24")
    ctx._bp_wire(_rnd_float(0.92, 1.08, f"{tag}.Prox.SfxPitR"), bel.find_input_pin(n_pspl, "PitchMultiplier"), f"{tag}.Prox.SfxPit")
    ctx._bp_wire(bel.find_result_pin(_get("ProxAttenuation")), bel.find_input_pin(n_pspl, "AttenuationSettings"), f"{tag}.Prox.SfxAtt")
    ctx._bp_wire(bel.find_result_pin(_get("ProxConcurrency")), bel.find_input_pin(n_pspl, "ConcurrencySettings"), f"{tag}.Prox.SfxConc")

    final_out.extend([bel.find_then_pin(n_pspl), bel.find_else_pin(nb_psfx)])
    return final_out


def optimize_flicker_lamp_actor(
    ctx: Any,
    actor: Any,
    *,
    cast_shadows: bool = False,
    max_draw_distance: float = 1800.0,
    max_distance_fade_range: float = 350.0,
    tick_interval: float = 0.0,
    volumetric_scattering_intensity: Optional[float] = None,
) -> bool:
    """
    Tune a spawned BP_FlickerLamp instance for zero VSM cache churn & minimal GameThread cost.
    BP_FlickerLamp drives its dying-fluorescent flicker via GPU LightFunction (M_LightFunction_Flicker),
    so disabling Actor Tick + configuring shadow/draw-distance culling keeps flicker crisp at zero CPU cost.
    """
    if actor is None or unreal is None:
        return False

    def _set(obj: Any, prop: str, val: Any) -> bool:
        if ctx is not None and hasattr(ctx, "safe_set_prop"):
            return bool(ctx.safe_set_prop(obj, prop, val))
        try:
            obj.set_editor_property(prop, val)
            return True
        except Exception:
            return False

    try:
        if tick_interval > 0.0:
            if hasattr(actor, "set_actor_tick_interval"):
                actor.set_actor_tick_interval(float(tick_interval))
        else:
            if hasattr(actor, "set_actor_tick_enabled"):
                actor.set_actor_tick_enabled(False)
            pat = actor.get_editor_property("primary_actor_tick")
            if pat is not None:
                _set(pat, "start_with_tick_enabled", False)
                _set(pat, "can_ever_tick", False)
                _set(actor, "primary_actor_tick", pat)
    except Exception:
        pass

    touched = False
    try:
        lights = list(actor.get_components_by_class(unreal.LightComponent) or [])
        for lc in lights:
            _set(lc, "cast_shadows", bool(cast_shadows))
            _set(lc, "max_draw_distance", float(max_draw_distance))
            _set(lc, "max_distance_fade_range", float(max_distance_fade_range))
            if volumetric_scattering_intensity is not None:
                _set(lc, "volumetric_scattering_intensity", float(volumetric_scattering_intensity))
            touched = True
    except Exception:
        pass
    return touched

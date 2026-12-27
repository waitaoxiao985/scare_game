#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""1F-only ceiling-light flicker & timed blackout logic wired into BP_TabooDirector_1F.

Deterministic 38s cycle (no random tick spam, zero extra Actor / Blueprint assets):
  6.0-9.2s   : all 1F lights off (3.2s blackout)
  9.2-10.2s  : dim recovery surge
  20.0-22.0s : 2 quick flickers
  28.0-29.6s : single dying tube (CeilLight_2) rapid stutter
  otherwise  : normal base intensity
"""
from __future__ import annotations

from typing import Any, List

try:
    import unreal  # type: ignore
except ImportError:
    unreal = None  # type: ignore


def add_ceiling_flicker_vars(ed: Any, bel: Any, bp: Any) -> None:
    t_lc = bel.get_object_reference_type(unreal.LightComponent)
    t_float = bel.get_basic_type_by_name("float")
    ed.add_member_variable("CeilElapsed", t_float, "0.0")
    for i in range(16):
        ed.add_member_variable(f"CeilLight_{i}", t_lc, "")
        bel.set_blueprint_variable_instance_editable(bp, f"CeilLight_{i}", True)
        ed.add_member_variable(f"CeilBase_{i}", t_float, "0.0")
        bel.set_blueprint_variable_instance_editable(bp, f"CeilBase_{i}", True)


def wire_ceiling_flicker(
    eg: Any,
    ed: Any,
    bel: Any,
    ctx: Any,
    bp: Any,
    in_exec: Any,
    dt_pin: Any,
    tag: str = "CFD",
) -> Any:
    """Append one frame of ceiling flicker logic to an existing exec chain; return its tail exec pin."""
    def _mul(a_pin: Any, lit: str, t: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        ctx._bp_wire(a_pin, bel.find_input_pin(n, "A"), f"{t}.A")
        ctx._bp_set_pin(n, "B", lit)
        return bel.find_result_pin(n)

    def _wire_all(ev_name: str, lit: str) -> Any:
        ce = ed.add_custom_event_node(ev_name)
        cur = [bel.find_then_pin(ce)]
        for i in range(16):
            ng = ed.add_get_member_variable_node(f"CeilLight_{i}")
            nv = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
            nb = ed.add_branch_node()
            ns = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
            ctx._bp_wire_all(cur, bel.find_execute_pin(nb), f"{tag}.{ev_name}.Br{i}")
            ctx._bp_wire(bel.find_result_pin(ng), bel.find_input_pin(nv, "Object"), f"{tag}.{ev_name}.V{i}")
            ctx._bp_wire(bel.find_result_pin(nv), bel.find_condition_pin(nb), f"{tag}.{ev_name}.C{i}")
            ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(ns), f"{tag}.{ev_name}.S{i}")
            ctx._bp_wire(bel.find_result_pin(ng), bel.find_self_pin(ns), f"{tag}.{ev_name}.Self{i}")
            if lit == "0.0":
                ctx._bp_set_pin(ns, "NewIntensity", "0.0")
            else:
                ctx._bp_wire(
                    _mul(bel.find_result_pin(ed.add_get_member_variable_node(f"CeilBase_{i}")), lit, f"{tag}.{ev_name}.M{i}"),
                    bel.find_input_pin(ns, "NewIntensity"), f"{tag}.{ev_name}.I{i}",
                )
            cur = [bel.find_then_pin(ns), bel.find_else_pin(nb)]
        return ce

    ce_off = _wire_all("CeilFlickerAllOff", "0.0")
    ce_dim = _wire_all("CeilFlickerAllDim", "0.22")
    ce_on = _wire_all("CeilFlickerAllOn", "1.0")

    ce_one = ed.add_custom_event_node("CeilFlickerSingleDim")
    n_go2 = ed.add_get_member_variable_node("CeilLight_2")
    n_v2 = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    n_b2 = ed.add_branch_node()
    n_s2 = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    ctx._bp_wire(bel.find_then_pin(ce_one), bel.find_execute_pin(n_b2), f"{tag}.One.Br")
    ctx._bp_wire(bel.find_result_pin(n_go2), bel.find_input_pin(n_v2, "Object"), f"{tag}.One.V")
    ctx._bp_wire(bel.find_result_pin(n_v2), bel.find_condition_pin(n_b2), f"{tag}.One.C")
    ctx._bp_wire(bel.find_then_pin(n_b2), bel.find_execute_pin(n_s2), f"{tag}.One.S")
    ctx._bp_wire(bel.find_result_pin(n_go2), bel.find_self_pin(n_s2), f"{tag}.One.Self")
    ctx._bp_wire(
        _mul(bel.find_result_pin(ed.add_get_member_variable_node("CeilBase_2")), "0.06", f"{tag}.One.M"),
        bel.find_input_pin(n_s2, "NewIntensity"), f"{tag}.One.I",
    )

    # Custom events must exist in the generated class before CallFunction nodes can target them
    bel.compile_blueprint(bp)
    bp_cls_path = bp.generated_class().get_path_name()

    # Elapsed += dt; reset at 38s
    n_add = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("CeilElapsed")), bel.find_input_pin(n_add, "A"), f"{tag}.Tk.A")
    ctx._bp_wire(dt_pin, bel.find_input_pin(n_add, "B"), f"{tag}.Tk.B")
    n_set_el = ed.add_set_member_variable_node("CeilElapsed")
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_set_el), f"{tag}.Tk.Set")
    ctx._bp_wire(bel.find_result_pin(n_add), bel.find_input_pin(n_set_el, "CeilElapsed"), f"{tag}.Tk.V")
    n_ge_cyc = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_DoubleDouble")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("CeilElapsed")), bel.find_input_pin(n_ge_cyc, "A"), f"{tag}.Cyc.A")
    ctx._bp_set_pin(n_ge_cyc, "B", "38.0")
    n_bcyc = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_set_el), bel.find_execute_pin(n_bcyc), f"{tag}.Cyc.Br")
    ctx._bp_wire(bel.find_result_pin(n_ge_cyc), bel.find_condition_pin(n_bcyc), f"{tag}.Cyc.C")
    n_rst = ed.add_set_member_variable_node("CeilElapsed")
    ctx._bp_set_pin(n_rst, "CeilElapsed", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_bcyc), bel.find_execute_pin(n_rst), f"{tag}.Cyc.Rst")
    el_p = bel.find_result_pin(ed.add_get_member_variable_node("CeilElapsed"))
    cur = [bel.find_then_pin(n_rst), bel.find_else_pin(n_bcyc)]

    def _in_window(lo: float, hi: float, t: str) -> Any:
        n_ge = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_DoubleDouble")
        ctx._bp_wire(el_p, bel.find_input_pin(n_ge, "A"), f"{t}.GE.A")
        ctx._bp_set_pin(n_ge, "B", str(lo))
        n_le = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Less_DoubleDouble")
        ctx._bp_wire(el_p, bel.find_input_pin(n_le, "A"), f"{t}.LT.A")
        ctx._bp_set_pin(n_le, "B", str(hi))
        n_and = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        ctx._bp_wire(bel.find_result_pin(n_ge), bel.find_input_pin(n_and, "A"), f"{t}.A")
        ctx._bp_wire(bel.find_result_pin(n_le), bel.find_input_pin(n_and, "B"), f"{t}.B")
        return bel.find_result_pin(n_and)

    out_else: List[Any] = []
    windows = [
        (6.0, 9.2, "CeilFlickerAllOff", "Blackout"),
        (9.2, 10.2, "CeilFlickerAllDim", "Recovery"),
        (20.0, 20.3, "CeilFlickerAllDim", "Flick1"),
        (20.6, 21.2, "CeilFlickerAllOn", "Flick2"),
        (21.2, 21.5, "CeilFlickerAllDim", "Flick3"),
        (21.5, 22.0, "CeilFlickerAllOn", "Flick4"),
        (28.0, 28.3, "CeilFlickerSingleDim", "Tube1"),
        (28.6, 28.9, "CeilFlickerSingleDim", "Tube2"),
        (29.2, 29.5, "CeilFlickerSingleDim", "Tube3"),
    ]
    for lo, hi, ev_name, t in windows:
        nb = ed.add_branch_node()
        ctx._bp_wire_all(cur, bel.find_execute_pin(nb), f"{tag}.W{t}.Br")
        ctx._bp_wire(_in_window(lo, hi, f"{tag}.W{t}"), bel.find_condition_pin(nb), f"{tag}.W{t}.C")
        n_call = ed.add_call_function_node(f"{bp_cls_path}.{ev_name}")
        ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(n_call), f"{tag}.W{t}.Call")
        out_else = [bel.find_else_pin(nb)]
        cur = out_else
    n_call_on = ed.add_call_function_node(f"{bp_cls_path}.CeilFlickerAllOn")
    ctx._bp_wire_all(out_else, bel.find_execute_pin(n_call_on), f"{tag}.Normal")
    return [bel.find_then_pin(n_call_on)]

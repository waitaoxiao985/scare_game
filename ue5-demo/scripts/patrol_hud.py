"""Build the contextual patrol overlay in BP_PTHorrorHUD. Does not mutate the pawn."""
import build_game_framework as ui
from ui_layout import (
    BATTERY_EARLY_WARN_PCT,
    BATTERY_HOLD_SECONDS,
    CALL_BOX,
    CLIPBOARD_BATTERY_BOX,
    KNOCK_BOX,
    PROGRESS_HOLD_SECONDS,
    PROMPT_BOX,
    TOAST_IDS,
    DISC_SLOT,
    METER_BOX,
    WALKIE_BAR_REL,
    WARDROBE_BATTERY_BOX,
    WARDROBE_BREATH_BOX,
    WARDROBE_PLATE_BOX,
)


# Match the pawn's actual floor flag. Each id refers to a slot in the HUD's texture map.
PROLOGUE = {
    "ReverseTex": "Reverse6FTex", "NoteTex": "Note6FTex", "CompleteCardTex": "CompleteCard6FTex",
    "BannerBlackoutTex": "BannerBlackout6FTex", "WalkieCallTex_1": "WalkieCall6FTex_1",
    **{f"ProgTex_{i}": f"ProgTex_6F_{i}" for i in range(5)},
    **{f"MeterTex_{i}": f"MeterTex_6F_{i}" for i in range(4)},
}


def draw(hed, bel, ctx, pawn, math2, fx, fy, pins):
    """All artwork uses a common 1280x720 drawing grid. Keep modal and live HUD paths exclusive."""
    white = "(R=1.0,G=1.0,B=1.0,A=1.0)"
    shadow = "(R=0.002,G=0.003,B=0.002,A=0.83)"

    def op(name, a, b, tag):
        return math2(hed, bel, name, a, b, "UI."+tag, ctx)

    def branch(prev, cond, tag):
        node = hed.add_branch_node()
        ctx._bp_wire_all(prev, bel.find_execute_pin(node), "UI.Br."+tag)
        ctx._bp_wire(cond, bel.find_condition_pin(node), "UI.Cond."+tag)
        return bel.find_then_pin(node), bel.find_else_pin(node)

    def rect_px_all(prev, x, y, w, h, color, tag):
        n_dr = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
        ctx._bp_wire_all(prev, bel.find_execute_pin(n_dr), "UI."+tag+".Exec")
        ctx._bp_wire(op("Multiply_DoubleDouble", fx, f"{x/1280:.5f}", tag+".X"), bel.find_input_pin(n_dr, "ScreenX"), "UI."+tag+".SX")
        ctx._bp_wire(op("Multiply_DoubleDouble", fy, f"{y/720:.5f}", tag+".Y"), bel.find_input_pin(n_dr, "ScreenY"), "UI."+tag+".SY")
        ctx._bp_wire(op("Multiply_DoubleDouble", fx, f"{w/1280:.5f}", tag+".W"), bel.find_input_pin(n_dr, "ScreenW"), "UI."+tag+".SW")
        ctx._bp_wire(op("Multiply_DoubleDouble", fy, f"{h/720:.5f}", tag+".H"), bel.find_input_pin(n_dr, "ScreenH"), "UI."+tag+".SH")
        ctx._bp_set_pin(n_dr, "RectColor", color)
        return [bel.find_then_pin(n_dr)]

    def draw_gauge(prev, box, value_pin, low_thresh, fill_ok, fill_low, tag, with_ticks=True):
        gx, gy, gw, gh = box
        # Clean inner trough keeps empty slot readable in total darkness.
        cur_p = rect_px_all(prev, gx, gy, gw, gh, "(R=0.11,G=0.105,B=0.095,A=0.98)", tag+"Bg")
        bar_w = op("Multiply_DoubleDouble",
                   op("Multiply_DoubleDouble", fx, f"{gw/1280:.5f}", tag+"WMax"),
                   op("Divide_DoubleDouble", value_pin, "100.0", tag+"Pct"),
                   tag+"W")
        low_p, ok_p = branch(cur_p, op("Less_DoubleDouble", value_pin, low_thresh, tag+"Lo"), tag+"Lo")
        bar_outs = []
        for in_p, color, sub in ((low_p, fill_low, "L"), (ok_p, fill_ok, "N")):
            n_dr = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
            ctx._bp_wire(in_p, bel.find_execute_pin(n_dr), "UI."+tag+sub+".Exec")
            ctx._bp_wire(op("Multiply_DoubleDouble", fx, f"{gx/1280:.5f}", tag+sub+".X"), bel.find_input_pin(n_dr, "ScreenX"), "UI."+tag+sub+".SX")
            ctx._bp_wire(op("Multiply_DoubleDouble", fy, f"{gy/720:.5f}", tag+sub+".Y"), bel.find_input_pin(n_dr, "ScreenY"), "UI."+tag+sub+".SY")
            ctx._bp_wire(bar_w, bel.find_input_pin(n_dr, "ScreenW"), "UI."+tag+sub+".SW")
            ctx._bp_wire(op("Multiply_DoubleDouble", fy, f"{gh/720:.5f}", tag+sub+".H"), bel.find_input_pin(n_dr, "ScreenH"), "UI."+tag+sub+".SH")
            ctx._bp_set_pin(n_dr, "RectColor", color)
            bar_outs.append(bel.find_then_pin(n_dr))
        if not with_ticks:
            return bar_outs
        # Subtle dark quarter dividers over the live fill so remaining 25%/50%/75% are readable in the dark.
        ticks = bar_outs
        for idx, frac in enumerate((0.25, 0.50, 0.75), 1):
            ticks = rect_px_all(ticks, gx + gw * frac - 0.75, gy, 1.5, gh,
                                "(R=0.05,G=0.045,B=0.04,A=0.88)", f"{tag}T{idx}")
        return ticks

    def draw_walkie_bar(prev, origin_x, origin_y, tag):
        dx, dy, bw, bh = WALKIE_BAR_REL
        gx, gy = origin_x + dx, origin_y + dy
        rem = pawn("WalkieActiveTimer", "WkRem")
        dur = op("FMax", pawn("WalkieMaxDuration", "WkDur"), "1.0", tag+"DurSafe")
        ratio = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
        ctx._bp_wire(op("Divide_DoubleDouble", rem, dur, tag+"Rat"), bel.find_input_pin(ratio, "Value"), "UI."+tag+".ClV")
        ctx._bp_set_pin(ratio, "Min", "0.0")
        ctx._bp_set_pin(ratio, "Max", "1.0")
        bar_w = op("Multiply_DoubleDouble",
                   op("Multiply_DoubleDouble", fx, f"{bw/1280:.5f}", tag+"WMax"),
                   bel.find_result_pin(ratio),
                   tag+"W")
        low_p, ok_p = branch(prev, op("Less_DoubleDouble", rem, "8.0", tag+"Lo"), tag+"Lo")
        outs = []
        for in_p, color, sub in (
            (low_p, "(R=0.91,G=0.38,B=0.30,A=0.96)", "L"),
            (ok_p, "(R=0.90,G=0.75,B=0.40,A=0.92)", "N"),
        ):
            n_dr = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
            ctx._bp_wire(in_p, bel.find_execute_pin(n_dr), "UI."+tag+sub+".Exec")
            ctx._bp_wire(op("Multiply_DoubleDouble", fx, f"{gx/1280:.5f}", tag+sub+".X"), bel.find_input_pin(n_dr, "ScreenX"), "UI."+tag+sub+".SX")
            ctx._bp_wire(op("Multiply_DoubleDouble", fy, f"{gy/720:.5f}", tag+sub+".Y"), bel.find_input_pin(n_dr, "ScreenY"), "UI."+tag+sub+".SY")
            ctx._bp_wire(bar_w, bel.find_input_pin(n_dr, "ScreenW"), "UI."+tag+sub+".SW")
            ctx._bp_wire(op("Multiply_DoubleDouble", fy, f"{bh/720:.5f}", tag+sub+".H"), bel.find_input_pin(n_dr, "ScreenH"), "UI."+tag+sub+".SH")
            ctx._bp_set_pin(n_dr, "RectColor", color)
            outs.append(bel.find_then_pin(n_dr))
        return outs

    is_six = pawn("bIs6FPrologue", "Prologue")

    def tex(p, var, x, y, w, h):
        if var in PROLOGUE:
            yes, no = branch([p], is_six, "Floor"+var)
            return [tex_pin(yes, PROLOGUE[var], x, y, w, h), tex_pin(no, var, x, y, w, h)]
        return [tex_pin(p, var, x, y, w, h)]

    def tex_pin(p, var, x, y, w, h):
        return ui._hud_draw_tex_norm(hed, bel, p, var, fx, fy, x/1280, y/720, w/1280, h/720,
                                     white, "UI."+var, ctx)

    def tex_uv_crop(prev, var, x, y, w, h, tag):
        """Draw only a sub-rectangle of a 1280x720 texture (used for bottom-only wardrobe gauge plate)."""
        n_gt = hed.add_get_member_variable_node(var)
        n_dt = hed.add_call_function_node("/Script/Engine.HUD.DrawTexture")
        ctx._bp_wire_all(prev if isinstance(prev, list) else [prev], bel.find_execute_pin(n_dt), f"UI.{tag}.Exec")
        ctx._bp_wire(bel.find_result_pin(n_gt), bel.find_input_pin(n_dt, "Texture"), f"UI.{tag}.Tex")
        ctx._bp_wire(op("Multiply_DoubleDouble", fx, f"{x/1280:.5f}", f"{tag}.X"), bel.find_input_pin(n_dt, "ScreenX"), f"UI.{tag}.SX")
        ctx._bp_wire(op("Multiply_DoubleDouble", fy, f"{y/720:.5f}", f"{tag}.Y"), bel.find_input_pin(n_dt, "ScreenY"), f"UI.{tag}.SY")
        ctx._bp_wire(op("Multiply_DoubleDouble", fx, f"{w/1280:.5f}", f"{tag}.W"), bel.find_input_pin(n_dt, "ScreenW"), f"UI.{tag}.SW")
        ctx._bp_wire(op("Multiply_DoubleDouble", fy, f"{h/720:.5f}", f"{tag}.H"), bel.find_input_pin(n_dt, "ScreenH"), f"UI.{tag}.SH")
        ctx._bp_set_pin(n_dt, "TextureU", f"{x/1280:.5f}")
        ctx._bp_set_pin(n_dt, "TextureV", f"{y/720:.5f}")
        ctx._bp_set_pin(n_dt, "TextureUWidth", f"{w/1280:.5f}")
        ctx._bp_set_pin(n_dt, "TextureVHeight", f"{h/720:.5f}")
        ctx._bp_set_pin(n_dt, "TintColor", white)
        return [bel.find_then_pin(n_dt)]

    def ids(prev, value, names, x, y, w, h, tag):
        def group(pins, pairs, label):
            return ui._hud_draw_tag_by_int(hed, bel, pins, value, pairs, fx, fy,
                                           x/1280, y/720, w/1280, h/720, "UI."+label, ctx)
        if any(var in PROLOGUE for _, var in names):
            yes, no = branch(prev, is_six, "Floor"+tag)
            alternate = [(i, PROLOGUE.get(var, var)) for i, var in names]
            return group([yes], alternate, tag+"6F") + group([no], names, tag)
        return group(prev, names, tag)

    def backdrop(p, tag, color=shadow):
        return ui._hud_draw_rect_norm(hed, bel, p, fx, fy, 0., 0., 1., 1., color, "UI."+tag, ctx)

    def optional(prev, cond, var, *box):
        yes, no = branch(prev, cond, var)
        return tex(yes, var, *box) + [no]

    # Sync HUD transient timers cleanly whenever an in-place floor retry occurs.
    rst_seq = pawn("FloorResetSeq", "RstSeq")
    last_rst = bel.find_result_pin(hed.add_get_member_variable_node("LastFloorResetSeq"))
    rst_yes, rst_no = branch(pins, op("NotEqual_IntInt", rst_seq, last_rst, "RstNeq"), "FloorRst")
    p_rst = rst_yes
    for name, val in (
        ("LastFloorResetSeq", rst_seq),
        ("LastMeterCount", "0"),
        ("ShowCountUntil", "0.0"),
        ("LastBatterySnapshot", "100.0"),
        ("ShowBatteryUntil", "0.0"),
    ):
        s_node = hed.add_set_member_variable_node(name)
        ctx._bp_wire(p_rst, bel.find_execute_pin(s_node), "UI.Rst."+name)
        if isinstance(val, str):
            ctx._bp_set_pin(s_node, name, val)
        else:
            ctx._bp_wire(val, bel.find_input_pin(s_node, name), "UI.RstV."+name)
        p_rst = bel.find_then_pin(s_node)
    pins = [p_rst, rst_no]

    count = pawn("MetersChecked", "MC")
    battery_val = pawn("FlashlightBattery", "Bat")
    progress = [(i, f"ProgTex_{i}") for i in range(5)]
    # Navigation screens remain readable even while a radio message or interaction is active.
    out = []
    failed, nxt = branch(pins, pawn("bRuleFailed", "Failed"), "Fail")
    red = "(R=0.038,G=0.003,B=0.002,A=0.88)"
    out.extend(ids([backdrop(failed, "DeathBg", red)], pawn("DeathCauseId", "Cause"),
                   [(i, f"DeathTex_{i}") for i in range(1, 7)], 275, 152, 730, 416, "Death"))
    done, nxt = branch([nxt], pawn("bPatrolComplete", "Done"), "Done")
    out.extend(tex(backdrop(done, "EndBg"), "CompleteCardTex", 275, 152, 730, 416))
    key, nxt = branch([nxt], pawn("bInspectingKey", "Key"), "Key")
    out.extend(tex(key, "ExamineKeyTex", 160, 638, 960, 56))
    note, nxt = branch([nxt], pawn("bInspectingNote", "Note"), "Note")
    read, physical = branch([note], pawn("bReadingSheet", "Reading"), "FlatCopy")
    out.extend(tex(physical, "ExaminePageTex", 160, 638, 960, 56))
    reverse, front = branch([backdrop(read, "NoteBg")], pawn("bExamineBack", "Side"), "ReadSide")
    sheets = tex(reverse, "ReverseTex", 220, 52, 840, 557) + tex(front, "NoteTex", 220, 52, 840, 557)
    for sheet in sheets:
        out.extend(tex(sheet, "ExamineReadTex", 444, 620, 392, 48))
    rules, nxt = branch([nxt], pawn("bShowRules", "Rules"), "Rules")
    board = tex(backdrop(rules, "RulesBg"), "ClipboardTex", 128, 29, 1024, 648)
    slots = ids(board, count, progress, 148, 610, 228, 42, "LedgerCount")
    for field, base, x in (("bHasToolRoomKey", "Key", 436), ("bCollectedNote1F", "Note", 612)):
        slots = ui._hud_draw_tag_by_bool(hed, bel, slots, pawn(field, "CB"+base),
                                        f"Badge{base}YesTex", f"Badge{base}NoTex", fx, fy,
                                        x/1280, 618/720, 116/1280, 26/720, "UI.CB"+base, ctx)
    slots = draw_gauge(
        slots, CLIPBOARD_BATTERY_BOX, battery_val, "15.0",
        "(R=0.88,G=0.76,B=0.45,A=0.98)", "(R=0.92,G=0.31,B=0.23,A=0.99)", "CbBat",
    )
    out.extend(slots)

    # Remember the last displayed count; keep progress visible for 4.5s after change and during meter inspection.
    now = bel.find_result_pin(hed.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds"))
    last = bel.find_result_pin(hed.add_get_member_variable_node("LastMeterCount"))
    changed, same = branch([nxt], op("NotEqual_IntInt", count, last, "Compare"), "Changed")
    hold_lit = f"{PROGRESS_HOLD_SECONDS:.1f}"
    for name, value in (("LastMeterCount", count), ("ShowCountUntil", op("Add_DoubleDouble", now, hold_lit, "Until"))):
        save = hed.add_set_member_variable_node(name)
        ctx._bp_wire(changed, bel.find_execute_pin(save), "UI.Set."+name)
        ctx._bp_wire(value, bel.find_input_pin(save, name), "UI.Val."+name)
        changed = bel.find_then_pin(save)
    until = bel.find_result_pin(hed.add_get_member_variable_node("ShowCountUntil"))
    show_prog = op("BooleanOR",
                   op("Less_DoubleDouble", now, until, "Recent"),
                   pawn("bInspectingMeter", "Inspect"),
                   "ShowProg")
    show, hide = branch([changed, same], show_prog, "Recent")
    cur = ids([show], count, progress, 24, 24, 260, 46, "Progress") + [hide]

    # Show battery readout briefly on [F] toggle or battery pickup (+35%), continuously below 35%,
    # and escalate to critical red alert below 15%.
    fl_on = pawn("bFlashlightOn", "FlOn")
    last_fl = bel.find_result_pin(hed.add_get_member_variable_node("LastFlashlightOn"))
    last_bat = bel.find_result_pin(hed.add_get_member_variable_node("LastBatterySnapshot"))
    bat_recharged = op("Greater_DoubleDouble", battery_val, op("Add_DoubleDouble", last_bat, "2.0", "BatUp"), "BatUpC")
    bat_reveal = op("BooleanOR", op("NotEqual_BoolBool", fl_on, last_fl, "FlChg"), bat_recharged, "BatRev")
    br_yes, br_no = branch(cur, bat_reveal, "BatRev")
    s_bu = hed.add_set_member_variable_node("ShowBatteryUntil")
    ctx._bp_wire(br_yes, bel.find_execute_pin(s_bu), "UI.Set.ShowBatUntil")
    ctx._bp_wire(op("Add_DoubleDouble", now, f"{BATTERY_HOLD_SECONDS:.1f}", "BatUntil"), bel.find_input_pin(s_bu, "ShowBatteryUntil"), "UI.Val.ShowBatUntil")
    s_lfl = hed.add_set_member_variable_node("LastFlashlightOn")
    s_lbt = hed.add_set_member_variable_node("LastBatterySnapshot")
    ctx._bp_wire_all([bel.find_then_pin(s_bu), br_no], bel.find_execute_pin(s_lfl), "UI.Set.LastFl")
    ctx._bp_wire(fl_on, bel.find_input_pin(s_lfl, "LastFlashlightOn"), "UI.Val.LastFl")
    ctx._bp_wire(bel.find_then_pin(s_lfl), bel.find_execute_pin(s_lbt), "UI.Set.LastBat")
    ctx._bp_wire(battery_val, bel.find_input_pin(s_lbt, "LastBatterySnapshot"), "UI.Val.LastBat")
    cur = [bel.find_then_pin(s_lbt)]

    bat_crit_y, bat_crit_n = branch(cur, op("Less_DoubleDouble", battery_val, "15.0", "Crit"), "BatCrit")
    bat_crit_draw = draw_gauge(
        tex(bat_crit_y, "LowBatteryTex", 1051, 22, 200, 40),
        (1068, 59, 166, 5), battery_val, "15.0",
        "(R=0.88,G=0.72,B=0.38,A=0.92)", "(R=0.92,G=0.30,B=0.22,A=0.96)", "TopBatC", with_ticks=False,
    )
    bat_until = bel.find_result_pin(hed.add_get_member_variable_node("ShowBatteryUntil"))
    bat_soft = op("BooleanOR",
                  op("Less_DoubleDouble", battery_val, f"{BATTERY_EARLY_WARN_PCT:.1f}", "BatEarly"),
                  op("Less_DoubleDouble", now, bat_until, "BatRecent"),
                  "BatSoft")
    bat_soft_y, bat_soft_n = branch([bat_crit_n], bat_soft, "BatSoft")
    bat_soft_draw = draw_gauge(
        tex(bat_soft_y, "BatteryStatusTex", 1051, 22, 200, 40),
        (1068, 59, 166, 5), battery_val, "15.0",
        "(R=0.88,G=0.76,B=0.45,A=0.92)", "(R=0.92,G=0.30,B=0.22,A=0.96)", "TopBatS", with_ticks=False,
    )
    cur = bat_crit_draw + bat_soft_draw + [bat_soft_n]

    cur = optional(cur, pawn("bStaminaExhausted", "Stam"), "LowStaminaTex", 1051, 69, 200, 40)
    toast = pawn("ActiveToastId", "Toast")
    yes, no = branch(cur, op("Greater_IntInt", toast, "0", "HasToast"), "Toast")
    cur = ids([yes], toast, [(i, f"ToastTex_{i}") for i in TOAST_IDS],
              320, 14, 640, 58, "Toast") + [no]
    # Single-writer top alert strip: active taboo > active chase/sniff danger > proximity warning > tutorial.
    stage = pawn("RedLampStage", "Red")
    gal = pawn("GhostAlertLevel", "GhostAlert")
    banners = []
    for cond, var in ((op("EqualEqual_IntInt", stage, "1", "Red"), "BannerRedTex"),
                      (op("EqualEqual_IntInt", stage, "2", "Stomp"), "BannerStompTex"),
                      (pawn("bOperaActive", "Opera"), "BannerOperaTex"),
                      (pawn("bBlackoutActive", "Blackout"), "BannerBlackoutTex"),
                      (op("EqualEqual_IntInt", gal, "3", "Sniff"), "BannerGhostSniffTex"),
                      (op("EqualEqual_IntInt", gal, "2", "Chase"), "BannerGhostDangerTex"),
                      (op("EqualEqual_IntInt", gal, "1", "Warn"), "BannerGhostWarnTex")):
        yes, no = branch(cur, cond, var)
        banners.extend(tex(yes, var, 320, 78, 640, 76))
        cur = [no]
    # Suppress tutorial banner during 6F wake-up opening so the low-floor eye-opening stays uncluttered.
    wake_hi, wake_lo = branch(cur, pawn("bWakeupActive", "Wake"), "WakeTut")
    tut_drawn = ids([wake_lo], pawn("TutorialStep", "Tutorial"),
                    [(i, f"TutStepTex_{i}") for i in range(1, 6)] + [(6, "TutCompleteTex")],
                    270, 79, 740, 64, "Tutorial")
    cur = banners + [wake_hi] + tut_drawn

    meter, nxt = branch(cur, pawn("bInspectingMeter", "Inspect"), "Meter")
    panel = ids([meter], pawn("CurrentMeterIndex", "MeterIndex"),
                [(i, f"MeterTex_{i}") for i in range(4)], *METER_BOX, "Meter")

    # Only evaluated on the meter branch. One painted stripe traverses the aluminium
    # slot, reversing on a forged slip. Game time freezes the stripe with the game.
    def stripe(prev, rate, backwards, tag):
        left, top, width, height = DISC_SLOT
        cycle = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Fraction")
        ctx._bp_wire(op("Multiply_DoubleDouble", now, str(rate), tag+"Rate"),
                     bel.find_input_pin(cycle, "A"), tag+"Phase")
        phase = bel.find_result_pin(cycle)
        if backwards:
            phase = op("Subtract_DoubleDouble", "1.0", phase, tag+"Back")
        dx = op("Multiply_DoubleDouble", phase, str((width-12)/1280), tag+"Travel")
        x = op("Add_DoubleDouble", dx, str((METER_BOX[0]+left)/1280), tag+"X")
        draw = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
        ctx._bp_wire_all(prev, bel.find_execute_pin(draw), tag+"Exec")
        for name, size, value in (("ScreenX", fx, x), ("ScreenY", fy, str((METER_BOX[1]+top)/720)),
                                  ("ScreenW", fx, str(12/1280)), ("ScreenH", fy, str(height/720))):
            ctx._bp_wire(op("Multiply_DoubleDouble", size, value, tag+name),
                         bel.find_input_pin(draw, name), tag+"."+name)
        ctx._bp_set_pin(draw, "RectColor", "(R=0.009,G=0.008,B=0.006,A=1.0)")
        return bel.find_then_pin(draw)

    fault, ordinary = branch(panel, pawn("CurrentMeterIsAnomaly", "Fault"), "Fault")
    reverse, fast = branch([fault], pawn("bCurrentMeterReverse", "Reverse"), "Reverse")
    inspected = [stripe([ordinary], .27, False, "Steady"), stripe([reverse], .49, True, "Reverse"),
                 stripe([fast], 1.65, False, "Fast")]
    # Only the call about the slip belongs alongside the open instrument.
    stage = pawn("WalkieStage", "CarbonStage")
    carbon, rest = branch(inspected, op("EqualEqual_IntInt", stage, "4", "Carbon"), "SlipCall")
    carbon_drawn = tex(carbon, "WalkieCallTex_4", 553, 505, 680, 182)
    out.extend(draw_walkie_bar(carbon_drawn, 553, 505, "SlipBar"))
    reply = pawn("WalkieReplyId", "CarbonReply")
    out.extend(ids([rest], reply, [(i, f"WalkieReplyTex_{i}") for i in range(10, 13)],
                   553, 610, 680, 76, "SlipReply"))
    hiding, nxt = branch([nxt], pawn("bInWardrobe", "Hidden"), "Hidden")
    # Real 3D interior wardrobe view: draw ONLY the bottom dark-field instrument plate (ZERO 2D slit overlay!).
    wd = tex_uv_crop([hiding], "WardrobeSlitsTex", *WARDROBE_PLATE_BOX, "WdPlate")
    wd = draw_gauge(
        wd, WARDROBE_BREATH_BOX, pawn("BreathRemaining", "Breath"), "25.0",
        "(R=0.94,G=0.80,B=0.46,A=0.99)", "(R=0.92,G=0.32,B=0.24,A=0.99)", "WdBr",
    )
    wd = draw_gauge(
        wd, WARDROBE_BATTERY_BOX, battery_val, "15.0",
        "(R=0.82,G=0.77,B=0.60,A=0.96)", "(R=0.92,G=0.31,B=0.23,A=0.98)", "WdBat",
    )
    out.extend(wd)
    cur = ids([nxt], pawn("ActivePromptId", "Prompt"), [(i, f"PromptTex_{i}") for i in range(1, 9)],
              *PROMPT_BOX, "Prompt")
    cur = optional(cur, pawn("bKnockPromptActive", "Knock"), "KnockPromptTex", *KNOCK_BOX)
    call = pawn("WalkieStage", "Call")
    yes, no = branch(cur, op("Greater_IntInt", call, "0", "HasCall"), "Call")
    call_drawn = ids([yes], call, [(i, f"WalkieCallTex_{i}") for i in range(1, 5)],
                     *CALL_BOX, "Call")
    out.extend(draw_walkie_bar(call_drawn, CALL_BOX[0], CALL_BOX[1], "CallBar"))
    reply = pawn("WalkieReplyId", "Reply")
    yes, no = branch([no], op("Greater_IntInt", reply, "0", "HasReply"), "Reply")
    out.extend(ids([yes], reply, [(i, f"WalkieReplyTex_{i}") for i in range(1, 13)],
                   CALL_BOX[0], 610, CALL_BOX[2], 76, "Reply"))
    return out + [no]

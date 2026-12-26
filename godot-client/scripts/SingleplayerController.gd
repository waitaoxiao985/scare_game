class_name SingleplayerController
extends Node

## 《幸福里 404：夜间抄表守则》Godot 4.8 单机 1F–7F 原版全量玩法引擎 & 极简恐怖 HUD
## 包含：真实 3D 视线射线聚焦、Grid BFS 无穿墙林素秋状态机 AI（巡逻/探头/推门追捕/衣柜嗅探/手电闪退/0.75s 3D 扑杀）、
## 原版 [Tab] 1999 木夹板（6 条铅印守则+红蓝手写批注 / 当班本层台账 / 6 页老周笔记重读）、
## 原版 [E] 1999 铁皮电表箱特写（4 户实时铝盘/电弧/焦纸灰/箱门内红字/7F 总表二次确认/图鉴解锁）、
## 原版 6 页泛黄作业纸老周笔记阅读弹窗、原版三结局完整长文案结算（侥幸下班/404 结案/顶替）、
## 原版何所长 CH-04 17 段全量对讲机（立场追踪/7F 顶嘴分支/沉默超时/6F 咳嗽前奏/1-2-3 实时分支回复）、
## 原版随机恐怖事件、暗处幻觉低语、58–196 BPM 心率过载 6.5s 猝死倒计时、低电应急电池补给、
## 4F 先副后主双总闸断电惩罚、守则 3/4/5/6 精准判定与异常图鉴解锁、死亡复盘弹窗、Esc 暂停菜单联动 ArchiveStore，
## 以及 100% 保留 1F 5 步沉浸式教程、1F 阻挡与外窗 [E] 观察交互和极简 1999 局内 HUD 构图。

signal return_to_title_requested
signal shader_state_changed(red_panic: float, darkness_vignette: float, flash_white: float)
signal floor_changed(floor_num: int)
signal open_archive_requested
signal open_settings_requested

# 极简 5 格手电电池微图标（电量 >50% 柔和淡化，低电量琥珀/血红闪烁）
class MinimalBatteryIcon extends Control:
	var pct: float = 100.0
	var pulse_t: float = 0.0

	func _init() -> void:
		custom_minimum_size = Vector2(36.0, 14.0)
		mouse_filter = Control.MOUSE_FILTER_IGNORE

	func _draw() -> void:
		var col: Color
		var outline_col: Color
		if pct > 50.0:
			col = Color(0.88, 0.85, 0.75, 0.44)
			outline_col = Color(0.88, 0.85, 0.75, 0.40)
		elif pct > 22.0:
			col = Color(0.96, 0.72, 0.24, 0.90)
			outline_col = Color(0.96, 0.76, 0.34, 0.78)
		else:
			var a := 0.52 + 0.46 * absf(sin(pulse_t * 5.2))
			col = Color(0.98, 0.24, 0.20, a)
			outline_col = Color(0.98, 0.34, 0.28, a)

		draw_rect(Rect2(1.0, 2.0, 30.0, 11.0), Color(0.0, 0.0, 0.0, 0.45), true)
		draw_rect(Rect2(0.5, 1.5, 30.0, 11.0), outline_col, false, 1.2)
		draw_rect(Rect2(31.0, 4.5, 3.0, 5.0), outline_col, true)

		var bars: int = clampi(int(ceil(pct / 20.0)), 0, 5)
		if pct <= 0.5:
			bars = 0
		for i in range(bars):
			draw_rect(Rect2(3.0 + float(i) * 5.2, 3.5, 3.8, 7.0), col, true)

# 支持 ArchiveStore 设置的极简准星绘制控件（圆点 / 圆环 / 十字 + 颜色/大小/透明度/聚焦暖金）
class CustomCrosshairControl extends Control:
	var style_name: String = "dot" # dot | ring | cross
	var color_id: String = "bone"  # bone | ash | crimson | amber
	var base_size: float = 4.0
	var base_opacity: float = 0.65
	var focused: bool = false

	func _init() -> void:
		custom_minimum_size = Vector2(44.0, 44.0)
		mouse_filter = Control.MOUSE_FILTER_IGNORE

	func _resolve_color() -> Color:
		var c: Color
		if focused:
			c = Color(1.0, 0.84, 0.38, 1.0)
		else:
			match color_id:
				"ash":
					c = Color(0.663, 0.714, 0.659, base_opacity)
				"crimson":
					c = Color(0.851, 0.255, 0.212, base_opacity)
				"amber":
					c = Color(0.886, 0.722, 0.341, base_opacity)
				_:
					c = Color(0.910, 0.882, 0.784, base_opacity)
		return c

	func _draw() -> void:
		var center: Vector2 = size * 0.5
		var s: float = clampf(base_size, 2.0, 12.0) * (1.35 if focused else 1.0)
		var col: Color = _resolve_color()
		var sh := Color(0.0, 0.0, 0.0, minf(0.85, col.a * 0.9))

		if style_name == "ring":
			var radius: float = maxf(3.0, s * 1.1)
			draw_arc(center, radius + 0.8, 0.0, TAU, 24, sh, 2.0, true)
			draw_arc(center, radius, 0.0, TAU, 24, col, 1.3, true)
			draw_circle(center, 1.3, col)
		elif style_name == "cross":
			var arm: float = maxf(3.0, s)
			var gap: float = 2.5
			for seg in [
				[Vector2(0.0, -gap - arm), Vector2(0.0, -gap)],
				[Vector2(0.0, gap), Vector2(0.0, gap + arm)],
				[Vector2(-gap - arm, 0.0), Vector2(-gap, 0.0)],
				[Vector2(gap, 0.0), Vector2(gap + arm, 0.0)],
			]:
				draw_line(center + seg[0], center + seg[1], sh, 3.0)
				draw_line(center + seg[0], center + seg[1], col, 1.4)
		else:
			var r: float = maxf(1.5, s * 0.5)
			draw_circle(center, r + 1.0, sh)
			draw_circle(center, r, col)

# 1999 DD28 单相表铝盘水平旋转槽控件
class MeterDiscTrackControl extends Control:
	var disc_speed: float = 1.0
	var sparking: bool = false
	var ash_stained: bool = false
	var anim_time: float = 0.0

	func _init() -> void:
		custom_minimum_size = Vector2(180.0, 18.0)
		mouse_filter = Control.MOUSE_FILTER_IGNORE

	func _draw() -> void:
		var w: float = size.x
		var h: float = size.y
		if w < 10.0 or h < 6.0:
			return
		# 金属窗口外槽
		draw_rect(Rect2(0.0, 0.0, w, h), Color(0.10, 0.13, 0.11, 1.0), true)
		draw_rect(Rect2(0.5, 0.5, w - 1.0, h - 1.0), Color(0.24, 0.30, 0.25, 1.0), false, 1.0)
		# 拉丝铝盘横边
		var disc_col := Color(0.72, 0.76, 0.72, 0.52 if ash_stained else 0.90)
		draw_rect(Rect2(4.0, 4.0, w - 8.0, h - 8.0), disc_col, true)
		draw_rect(Rect2(4.0, 4.0, (w - 8.0) * 0.22, h - 8.0), Color(0.32, 0.36, 0.33, 0.45), true)
		draw_rect(Rect2(w - 4.0 - (w - 8.0) * 0.22, 4.0, (w - 8.0) * 0.22, h - 8.0), Color(0.32, 0.36, 0.33, 0.45), true)

		# 铝盘转动红/黑/电弧刻线
		if absf(disc_speed) > 0.01:
			var raw_phase: float = fposmod(anim_time * disc_speed * 0.55, 1.0)
			var mx: float = 8.0 + raw_phase * (w - 20.0)
			var mark_col := Color(0.10, 0.11, 0.10, 1.0)
			if disc_speed < 0.0:
				mark_col = Color(0.86, 0.16, 0.13, 1.0)
			elif sparking:
				mark_col = Color(0.36, 0.85, 1.0, 1.0)
			draw_rect(Rect2(mx, 2.0, 5.0, h - 4.0), mark_col, true)
			if sparking and (int(floor(anim_time * 18.0)) % 3 == 0):
				draw_rect(Rect2(mx - 4.0, 1.0, 13.0, h - 2.0), Color(0.62, 0.92, 1.0, 0.42), true)

		# 焦纸灰斑点（reverse_ash）
		if ash_stained:
			for pt in [
				[0.18, 0.45, 2.6],
				[0.37, 0.62, 2.0],
				[0.58, 0.38, 3.0],
				[0.76, 0.58, 2.4],
				[0.88, 0.42, 1.9],
			]:
				draw_circle(Vector2(w * float(pt[0]), h * float(pt[1])), float(pt[2]), Color(0.11, 0.07, 0.06, 0.84))

# 1999 集中电表箱内单户分表卡片（4 户 2×2 网格）
class MeterDialCardControl extends PanelContainer:
	var unit_lbl: Label
	var led_dot: ColorRect
	var led_lbl: Label
	var kwh_lbl: Label
	var disc_track: MeterDiscTrackControl
	var state_lbl: Label
	var spark_lbl: Label
	var _dial: Dictionary = {}
	var _normal_style: StyleBoxFlat
	var _spark_style: StyleBoxFlat

	func _init() -> void:
		size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var vb := VBoxContainer.new()
		vb.add_theme_constant_override("separation", 6)
		add_child(vb)

		var top_row := HBoxContainer.new()
		vb.add_child(top_row)
		unit_lbl = Label.new()
		unit_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		unit_lbl.add_theme_font_size_override("font_size", 13)
		unit_lbl.add_theme_color_override("font_color", Color(0.94, 0.91, 0.82))
		top_row.add_child(unit_lbl)

		var led_box := HBoxContainer.new()
		led_box.add_theme_constant_override("separation", 5)
		led_box.alignment = BoxContainer.ALIGNMENT_CENTER
		top_row.add_child(led_box)
		led_dot = ColorRect.new()
		led_dot.custom_minimum_size = Vector2(9.0, 9.0)
		led_box.add_child(led_dot)
		led_lbl = Label.new()
		led_lbl.add_theme_font_size_override("font_size", 11)
		led_lbl.add_theme_color_override("font_color", Color(0.56, 0.63, 0.54))
		led_box.add_child(led_lbl)

		var drum_box := PanelContainer.new()
		var drum_sb := StyleBoxFlat.new()
		drum_sb.bg_color = Color(0.025, 0.036, 0.028, 1.0)
		drum_sb.border_color = Color(0.18, 0.23, 0.19, 1.0)
		drum_sb.set_border_width_all(1)
		drum_sb.content_margin_left = 8
		drum_sb.content_margin_right = 8
		drum_sb.content_margin_top = 4
		drum_sb.content_margin_bottom = 4
		drum_box.add_theme_stylebox_override("panel", drum_sb)
		vb.add_child(drum_box)

		var drum_v := VBoxContainer.new()
		drum_v.add_theme_constant_override("separation", 1)
		drum_box.add_child(drum_v)
		kwh_lbl = Label.new()
		kwh_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		kwh_lbl.add_theme_font_size_override("font_size", 17)
		drum_v.add_child(kwh_lbl)
		var sub_lbl := Label.new()
		sub_lbl.text = "kWh · DD28 单相表"
		sub_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		sub_lbl.add_theme_font_size_override("font_size", 10)
		sub_lbl.add_theme_color_override("font_color", Color(0.43, 0.49, 0.42))
		drum_v.add_child(sub_lbl)

		disc_track = MeterDiscTrackControl.new()
		vb.add_child(disc_track)

		var foot := HBoxContainer.new()
		vb.add_child(foot)
		state_lbl = Label.new()
		state_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		state_lbl.add_theme_font_size_override("font_size", 11)
		foot.add_child(state_lbl)
		spark_lbl = Label.new()
		spark_lbl.text = "⚡ 电弧"
		spark_lbl.add_theme_font_size_override("font_size", 11)
		spark_lbl.add_theme_color_override("font_color", Color(0.56, 0.88, 1.0))
		spark_lbl.visible = false
		foot.add_child(spark_lbl)

		_normal_style = _mk_card_sb(Color(0.047, 0.075, 0.059, 1.0), Color(0.29, 0.38, 0.31, 0.55))
		_spark_style = _mk_card_sb(Color(0.065, 0.135, 0.165, 1.0), Color(0.56, 0.88, 1.0, 0.95))
		add_theme_stylebox_override("panel", _normal_style)

	func _mk_card_sb(bg: Color, bd: Color) -> StyleBoxFlat:
		var sb := StyleBoxFlat.new()
		sb.bg_color = bg
		sb.border_color = bd
		sb.set_border_width_all(1)
		sb.content_margin_left = 10
		sb.content_margin_right = 10
		sb.content_margin_top = 8
		sb.content_margin_bottom = 8
		return sb

	func set_dial(dial: Dictionary) -> void:
		_dial = dial
		var ucode: String = String(dial.get("unitCode", "404"))
		var reading: String = String(dial.get("kwhReading", "0000.0"))
		var spd: float = float(dial.get("discSpeed", 1.0))
		var led: String = String(dial.get("ledState", "normal"))
		var sparking: bool = bool(dial.get("sparking", false))
		var ash: bool = bool(dial.get("ashStained", false))

		unit_lbl.text = "%s 户" % ucode
		kwh_lbl.text = reading
		if sparking:
			kwh_lbl.add_theme_color_override("font_color", Color(0.61, 0.91, 1.0))
		elif reading.begins_with("0404"):
			kwh_lbl.add_theme_color_override("font_color", Color(1.0, 0.42, 0.37))
		elif led == "off":
			kwh_lbl.add_theme_color_override("font_color", Color(0.36, 0.40, 0.37))
		else:
			kwh_lbl.add_theme_color_override("font_color", Color(0.91, 0.89, 0.80))

		if led == "red_alert":
			led_dot.color = Color(1.0, 0.20, 0.16, 1.0)
			led_lbl.text = "红灯"
			led_lbl.add_theme_color_override("font_color", Color(1.0, 0.42, 0.36))
		elif led == "normal":
			led_dot.color = Color(0.31, 0.83, 0.48, 1.0)
			led_lbl.text = "通电"
			led_lbl.add_theme_color_override("font_color", Color(0.56, 0.63, 0.54))
		else:
			led_dot.color = Color(0.15, 0.17, 0.15, 1.0)
			led_lbl.text = "灭"
			led_lbl.add_theme_color_override("font_color", Color(0.45, 0.48, 0.45))

		disc_track.disc_speed = spd
		disc_track.sparking = sparking
		disc_track.ash_stained = ash
		spark_lbl.visible = sparking

		if absf(spd) < 0.01:
			state_lbl.text = "铝盘：停转"
			state_lbl.add_theme_color_override("font_color", Color(0.52, 0.56, 0.52))
		elif spd < 0.0:
			state_lbl.text = "铝盘：逆时针倒转" + (" · 渗灰" if ash else "")
			state_lbl.add_theme_color_override("font_color", Color(1.0, 0.38, 0.33))
		elif sparking or spd > 5.0:
			state_lbl.text = "铝盘：狂转打火"
			state_lbl.add_theme_color_override("font_color", Color(0.56, 0.88, 1.0))
		else:
			state_lbl.text = "铝盘：缓慢正转"
			state_lbl.add_theme_color_override("font_color", Color(0.61, 0.83, 0.64))

		if ash:
			_normal_style = _mk_card_sb(Color(0.082, 0.063, 0.059, 1.0), Color(0.48, 0.29, 0.27, 0.68))
		elif led == "red_alert":
			_normal_style = _mk_card_sb(Color(0.106, 0.043, 0.039, 1.0), Color(0.85, 0.25, 0.21, 0.80))
		else:
			_normal_style = _mk_card_sb(Color(0.047, 0.075, 0.059, 1.0), Color(0.29, 0.38, 0.31, 0.55))
		add_theme_stylebox_override("panel", _normal_style)
		disc_track.queue_redraw()

	func tick_anim(t: float) -> void:
		disc_track.anim_time = t
		disc_track.queue_redraw()
		if bool(_dial.get("sparking", false)):
			var flash_on: bool = (int(floor(t * 14.0)) % 4 == 0)
			add_theme_stylebox_override("panel", _spark_style if flash_on else _normal_style)
		elif String(_dial.get("ledState", "")) == "red_alert":
			var pulse: float = 0.68 + 0.32 * absf(sin(t * 5.2))
			led_dot.color = Color(1.0, 0.18, 0.14, pulse)

var floor_builder: SingleplayerFloorBuilder
var player: PlayerController
var ui_layer: CanvasLayer
var ui_font: SystemFont

var active: bool = false
var current_floor: int = 1
var floor_data: Dictionary = {}
var dataset: Dictionary = {}

# 运行状态
var safety_period_active: bool = true
var battery_pct: float = 100.0
var _low_bat_warned: bool = false
var _bat_depleted_warned: bool = false
var collected_keys: Dictionary = {}
var unlocked_doors: Dictionary = {}
var collected_note_floors: Dictionary = {}
var hiding_wardrobe_id: String = ""
var pre_hide_pos: Vector3 = Vector3.ZERO
var modal_open: String = "" # "" | "meter" | "note" | "rules" | "pause" | "external" | "jumpscare" | "floor_collapse" | "death" | "ending" | "floor_clear"
var active_meter_id: String = ""
var _meter_confirming_sign: bool = false
var _floor_elapsed_sec: float = 0.0
var _run_elapsed_sec: float = 0.0
var _last_timer_sec_shown: int = -1
var _blackout_verified: bool = false
var _encounter_count: int = 0
var _peak_bpm: int = 68

# 1F 沉浸式零说教新手教程状态机（同步写入 ArchiveStore + 兼容旧 sp_progress.cfg）
var tutorial_active: bool = false
var tutorial_step: int = 0
var tutorial_completed: bool = false
var _tutorial_spawn_pos: Vector3 = Vector3.ZERO
var _tutorial_red_delay: float = -1.0
var _tutorial_signoff_timer: float = 0.0
const PROGRESS_CFG_PATH := "user://sp_progress.cfg"

# 35 骨林素秋单机实体 & 智能无穿墙 AI
var ghost_node: Node3D = null
var ghost_anim: AnimationPlayer = null
var ghost_anchor_idx: int = 0
var ghost_state: String = "patrol" # "patrol" | "corner_peek" | "pursuing" | "wardrobe_stalk"
var ghost_speed: float = 2.65
var _ghost_path: Array = []
var _ghost_path_recalc: float = 0.0
var _ghost_peek_timer: float = 0.0
var _ghost_lose_sight_timer: float = 0.0
var _ghost_stalk_wardrobe_id: String = ""
var _ghost_sniff_timer: float = 0.0
var _ghost_sniff_started: bool = false
var _ghost_beam_exposure: float = 0.0
var _ghost_blink_relocations: int = 0
var _ghost_blink_timer: float = 0.0
var _ghost_stun_timer: float = 0.0
var _ghost_stun_cooldown: float = 0.0

# Grid BFS / 无穿墙导航图
var _nav_nodes: Array = []
var _nav_adj: Array = []
var _nav_wall_segs: Array = []
var _nav_grid_valid: bool = false
var _nav_cell_size: float = 3.2
var _nav_cols: int = 11
var _nav_rows: int = 11
var _nav_center0_x: float = -16.0
var _nav_center0_z: float = -16.0
var _nav_cell_to_idx: Dictionary = {}

# 屏息与衣柜躲藏
var breath_pct: float = 100.0
var _breath_exhausted: bool = false
var _wardrobe_unsafe_accum: float = 0.0

# 守则 3（红灯禁令）& 守则 4（戏腔禁令）
var _red_taboo_cooldown: float = 24.0
var _red_taboo_timer: float = 0.0
var _red_taboo_elapsed: float = 0.0
var _red_taboo_still_sec: float = 0.0
var _red_taboo_await_stomp: bool = false
var _red_taboo_visual: float = 0.0
var _red_taboo_violated_once: bool = false
var _red_taboo_violation_sec: float = 0.0

var _opera_taboo_cooldown: float = 32.0
var _opera_taboo_timer: float = 0.0
var _opera_grace_sec: float = 0.0
var _opera_hold_sec: float = 0.0
var _opera_violation_sec: float = 0.0
var _opera_violated_once: bool = false

# 敲门计数与延迟回调（规则 5 多样化原版响应）
var _knock_counts: Dictionary = {}
var _linked_resident_door_ids: Dictionary = {}
var _pending_knock_reactions: Array = [] # [{timer, kind, pos, msg, stress, shake, anomaly_id, verified}]

# 心率 (58..196 BPM) / 急性压力 / 心率过载 6.5s 猝死倒计时 / 暗处暴露 / 胶片着色素状态
var heart_rate_bpm: float = 68.0
var _acute_stress: float = 0.0
var _cardiac_overload_sec: float = 0.0
var _trigger_timestamps_sec: Array[float] = []
var _darkness_exposure: float = 0.0
var _darkness_sec: float = 0.0
var _flash_white_pulse: float = 0.0
var _red_panic_cur: float = 0.0

# 随机恐怖事件引擎 (horrorTriggers)
var _horror_next_delay: float = 7.5
var _horror_last_id: String = ""
var _horror_active_timer: float = 0.0
var _horror_active_dur: float = 1.0
var _horror_active_flash_col: Color = Color(0.74, 0.09, 0.07, 0.0)

# 暗处幻觉引擎 (hallucinationEngine)
var _halluc_next_delay: float = 3.2
var _halluc_last_id: String = ""
var _halluc_active_timer: float = 0.0
var _halluc_active_dur: float = 1.0
var _halluc_active_label: String = ""
var _halluc_active_tint: Color = Color(0.14, 0.50, 0.32, 0.0)

# 低电量应急电池补给引擎 (batteryRespawnEngine)
var _bat_respawn_cooldown: float = 0.0
var _bat_respawn_seq: int = 0

# 4F 错序拉闸短暂断电惩罚闪烁计时
var _breaker_blackout_timer: float = 0.0
var _breaker_saved_lamp_energies: Array = []

# 0.75s 扑杀 & 1.6s 过层晕眩演出
var _jumpscare_timer: float = 0.0
var _jumpscare_reason: String = ""
var _jumpscare_cause: String = "ghost_caught" # ghost_caught | wardrobe_breach | rule_violation | cardiac_arrest
var _jumpscare_detail: String = ""
var _collapse_timer: float = 0.0
var _jumpscare_start_pos: Vector3 = Vector3.ZERO
var _jumpscare_end_pos: Vector3 = Vector3.ZERO

# 何所长 CH-04 全量 17 段非阻塞字幕对讲机（立场追踪 + 7F 顶嘴分支 + 沉默回应 + 逐字打出）
var _played_walkie_ids: Dictionary = {}
var _walkie_queue: Array = []          # [{beat_id, delay, custom_beat}]
var _walkie_current: Dictionary = {}
var _walkie_lines: Array = []
var _walkie_line_idx: int = 0
var _walkie_phase: String = "idle"     # idle | speaking | awaiting | responding
var _walkie_timer: float = 0.0
var _walkie_gap_timer: float = 0.0
var _walkie_full_text: String = ""
var _walkie_type_elapsed: float = 0.0
var _walkie_type_dur: float = 0.8
var _walkie_stance_counts: Dictionary = {"probe": 0, "comply": 0, "defy": 0, "silent": 0}
var _walkie_enter_delay: float = -1.0

# 真实 .ogg 音效播放器（零合成）
var _sfx: AudioStreamPlayer
var _sfx_taboo: AudioStreamPlayer
var _sfx_walkie: AudioStreamPlayer
var _sfx_horror: AudioStreamPlayer
var _sfx_streams: Dictionary = {}

# 设置订阅与实时偏好
var _settings_cb: Callable = Callable()
var _user_settings: Dictionary = {}
var _show_fps: bool = false
var _fps_update_accum: float = 0.0

# HUD 控件（极简 1999 恐怖风格）
var hud_root: Control
var horror_tint_rect: ColorRect
var collapse_fade_rect: ColorRect

var lbl_floor: Label
var bat_icon: MinimalBatteryIcon
var lbl_notes: Label
var lbl_darkness_whisper: Label
var lbl_fps: Label
var lbl_objective: Label
var lbl_tutorial_whisper: Label
var _obj_bright_timer: float = 5.0
var lbl_toast: Label
var toast_timer: float = 0.0
var toast_duration: float = 2.8

var crosshair_ctrl: CustomCrosshairControl
var lbl_prompt: Label
var lbl_lock_hint: Label

# 心率过载猝死警告横幅
var overload_banner: PanelContainer
var overload_lbl: Label
var overload_bar: ProgressBar

# 守则 3 / 守则 4 禁忌进度横幅
var taboo_banner: PanelContainer
var taboo_lbl: Label
var taboo_bar: ProgressBar
var taboo_sub_lbl: Label

var breath_box: VBoxContainer
var breath_lbl: Label
var breath_bar: ProgressBar

var walkie_box: VBoxContainer
var walkie_panel: PanelContainer
var walkie_speaker_lbl: Label
var walkie_line_lbl: Label
var walkie_choices_row: HBoxContainer

# 弹窗 1：1999 铁皮电表箱特写核验
var meter_modal: PanelContainer
var meter_eyebrow_lbl: Label
var meter_title_lbl: Label
var meter_dials_grid: GridContainer
var meter_dial_cards: Array[MeterDialCardControl] = []
var meter_door_note_box: PanelContainer
var meter_door_note_lbl: Label
var meter_hint_lbl: Label
var meter_action_normal_box: HBoxContainer
var meter_action_confirm_box: VBoxContainer
var meter_confirm_warn_lbl: Label
var meter_action_resolved_box: HBoxContainer
var meter_resolved_lbl: Label
var _meter_anim_time: float = 0.0

# 弹窗 2：泛黄作业纸老周笔记
var note_modal: PanelContainer
var note_meta_lbl: Label
var note_title_lbl: Label
var note_body_lbl: RichTextLabel
var note_margin_lbl: Label
var note_footer_lbl: Label
var _last_opened_note_title: String = ""

# 弹窗 3：1999 木夹板（铅印守则 / 本层台账 / 老周笔记 三页签）
var rules_modal: PanelContainer
var rules_header_sub_lbl: Label
var rules_header_warn_lbl: Label
var rules_tab_btns: Array[Button] = []
var rules_tab_idx: int = 0
var rules_page_rules: RichTextLabel
var rules_page_ledger: RichTextLabel
var rules_page_notes_box: VBoxContainer
var rules_notes_btn_row: HBoxContainer
var rules_notes_reader: RichTextLabel
var rules_footer_lbl: Label
var _selected_clipboard_note_floor: int = 1

# 弹窗 4：Esc 暂停菜单（接入异常档案、系统设置、快捷音画、选层调试与新手引导开关）
var pause_modal: PanelContainer
var pause_title_lbl: Label
var pause_sub_lbl: Label
var pause_flash_btn: Button
var pause_amb_btn: Button
var pause_mute_btn: Button
var pause_pixel_btn: Button
var pause_tutorial_btn: Button

# 弹窗 5：死亡复盘 / 三结局结算 / 过层封存
var overlay_modal: PanelContainer
var overlay_badge_lbl: Label
var overlay_title_lbl: Label
var overlay_body_lbl: RichTextLabel
var overlay_extra_box: PanelContainer
var overlay_extra_lbl: RichTextLabel
var overlay_stats_lbl: Label
var overlay_btn_primary: Button
var overlay_btn_mid: Button
var overlay_btn_secondary: Button

var _current_focus: Dictionary = {} # {kind, id, label, dist, data}

const AUDIO_ROOT := "res://assets/audio/"
const SFX_ROOT := "res://assets/audio/sfx/"

func _ready() -> void:
	ui_font = SystemFont.new()
	ui_font.font_names = PackedStringArray(["Microsoft YaHei", "SimHei", "PingFang SC", "Noto Sans CJK SC"])
	_load_tutorial_progress()
	_load_sfx_bank()
	_build_ui()
	_settings_cb = Callable(self, "apply_user_settings")
	apply_user_settings(ArchiveStore.get_settings())
	ArchiveStore.subscribe_settings(_settings_cb)
	set_active(false)

func _exit_tree() -> void:
	if _settings_cb.is_valid():
		ArchiveStore.unsubscribe_settings(_settings_cb)

func _load_tutorial_progress() -> void:
	tutorial_completed = ArchiveStore.is_tutorial_completed()
	if not tutorial_completed:
		var cfg := ConfigFile.new()
		if cfg.load(PROGRESS_CFG_PATH) == OK and bool(cfg.get_value("tutorial", "completed", false)):
			tutorial_completed = true
			ArchiveStore.set_tutorial_completed(true)

func _save_tutorial_progress() -> void:
	ArchiveStore.set_tutorial_completed(tutorial_completed)
	var cfg := ConfigFile.new()
	cfg.load(PROGRESS_CFG_PATH)
	cfg.set_value("tutorial", "completed", tutorial_completed)
	cfg.save(PROGRESS_CFG_PATH)

func bind_systems(builder: SingleplayerFloorBuilder, ctrl: PlayerController) -> void:
	floor_builder = builder
	player = ctrl
	if player != null and player.has_signal("stomp_pressed"):
		if not player.stomp_pressed.is_connected(_on_player_stomp):
			player.stomp_pressed.connect(_on_player_stomp)
	if player != null and player.has_signal("flashlight_toggled"):
		if not player.flashlight_toggled.is_connected(_on_player_flashlight_toggled):
			player.flashlight_toggled.connect(_on_player_flashlight_toggled)
	dataset = floor_builder.load_dataset()
	_populate_rules_text()
	_apply_meta_to_clipboard_header()

func apply_user_settings(s: Dictionary) -> void:
	if s.is_empty():
		return
	_user_settings = s.duplicate(true)
	_show_fps = bool(s.get("show_fps", false))
	if lbl_fps != null:
		lbl_fps.visible = _show_fps and active
		if _show_fps:
			lbl_fps.text = "%d FPS" % Engine.get_frames_per_second()
	if crosshair_ctrl != null:
		crosshair_ctrl.style_name = String(s.get("crosshair_style", "dot"))
		crosshair_ctrl.color_id = String(s.get("crosshair_color", "bone"))
		crosshair_ctrl.base_size = float(s.get("crosshair_size", 4))
		crosshair_ctrl.base_opacity = float(s.get("crosshair_opacity", 0.65))
		crosshair_ctrl.queue_redraw()
	_apply_ambient_setting(bool(s.get("ambient_enabled", true)))
	_apply_hud_text_scale(String(s.get("hud_text_size", "standard")))
	_update_pause_quick_buttons()

func _apply_ambient_setting(enabled: bool) -> void:
	if floor_builder != null and floor_builder.amb_player != null and is_instance_valid(floor_builder.amb_player):
		floor_builder.amb_player.stream_paused = not enabled

func _apply_hud_text_scale(sz_id: String) -> void:
	var mult: float = 1.0
	if sz_id == "small":
		mult = 0.90
	elif sz_id == "large":
		mult = 1.15
	if lbl_floor != null:
		lbl_floor.add_theme_font_size_override("font_size", int(round(15.0 * mult)))
	if lbl_objective != null:
		lbl_objective.add_theme_font_size_override("font_size", int(round(13.0 * mult)))
	if lbl_prompt != null:
		lbl_prompt.add_theme_font_size_override("font_size", int(round(14.0 * mult)))
	if lbl_toast != null:
		lbl_toast.add_theme_font_size_override("font_size", int(round(14.0 * mult)))
	if walkie_line_lbl != null:
		walkie_line_lbl.add_theme_font_size_override("font_size", int(round(15.0 * mult)))

func _load_sfx_bank() -> void:
	_sfx = AudioStreamPlayer.new()
	_sfx.volume_db = -3.0
	add_child(_sfx)

	_sfx_taboo = AudioStreamPlayer.new()
	_sfx_taboo.volume_db = -12.0
	add_child(_sfx_taboo)

	_sfx_walkie = AudioStreamPlayer.new()
	_sfx_walkie.volume_db = -6.0
	add_child(_sfx_walkie)

	_sfx_horror = AudioStreamPlayer.new()
	_sfx_horror.volume_db = -5.0
	add_child(_sfx_horror)

	for pair in [
		["door", "door_creak.ogg"],
		["fire_door", "fire_door_hinge.ogg"],
		["locked", "locked_wood_rattle.ogg"],
		["locked_iron", "locked_iron_rattle.ogg"],
		["unlock", "unlock_padlock.ogg"],
		["key", "key_pickup.ogg"],
		["bat", "battery_pickup.ogg"],
		["low_bat", "low_battery_warn.ogg"],
		["bat_empty", "battery_depleted.ogg"],
		["paper", "paper_flip.ogg"],
		["sign", "sign_check.ogg"],
		["red_pen", "red_pen_scratch.ogg"],
		["breaker", "breaker_throw.ogg"],
		["knock", "knock_wood.ogg"],
		["cough", "cough_behind_door.ogg"],
		["scratch", "scratch_behind_door.ogg"],
		["deadbolt", "deadbolt_click.ogg"],
		["thud", "door_thud_behind.ogg"],
		["radio_cut", "radio_cutoff.ogg"],
		["wardrobe", "wardrobe_toggle.ogg"],
		["sniff", "wardrobe_sniff.ogg"],
		["shriek", "opera_shriek_stinger.ogg"],
		["whisper", "ghost_whisper.ogg"],
		["sub_impact", "horror_sub_impact.ogg"],
		["meter_arc", "meter_arc_jolt.ogg"],
		["buzz", "rule_violation_buzz.ogg"],
		["walkie", "walkie_squelch.ogg"],
		["flatline", "cardiac_flatline.ogg"],
		["stair_ascend", "stair_ascend.ogg"],
		["footstep_retreat", "footstep_damp.ogg"],
		["vcr_eject", "vcr_eject.ogg"],
		["vcr_insert", "vcr_insert.ogg"],
		["vcr_rewind", "vcr_rewind.ogg"],
	]:
		var full: String = SFX_ROOT + String(pair[1])
		if ResourceLoader.exists(full):
			var st: Resource = load(full)
			if st is AudioStream:
				_sfx_streams[String(pair[0])] = st

func _play_sfx(key: String, vol_db: float = -3.0) -> void:
	if _sfx_streams.has(key):
		_sfx.volume_db = vol_db
		_sfx.stream = _sfx_streams[key] as AudioStream
		_sfx.play()

func _play_taboo_sfx(key: String, vol_db: float = -12.0) -> void:
	if _sfx_streams.has(key):
		_sfx_taboo.volume_db = vol_db
		_sfx_taboo.stream = _sfx_streams[key] as AudioStream
		_sfx_taboo.play()

func _play_horror_sfx(key: String, vol_db: float = -4.5) -> void:
	if _sfx_streams.has(key):
		_sfx_horror.volume_db = vol_db
		_sfx_horror.stream = _sfx_streams[key] as AudioStream
		_sfx_horror.play()

func _play_3d_sfx(ogg_rel_path: String, world_pos: Vector3, vol_db: float = -4.0) -> void:
	if floor_builder != null and floor_builder.has_method("play_3d_sfx"):
		floor_builder.call("play_3d_sfx", ogg_rel_path, world_pos, vol_db)
		return
	var full: String = AUDIO_ROOT + ogg_rel_path
	if ResourceLoader.exists(full):
		var st: Resource = load(full)
		if st is AudioStream:
			_sfx.volume_db = vol_db
			_sfx.stream = st as AudioStream
			_sfx.play()

func set_active(flag: bool) -> void:
	active = flag
	if ui_layer != null:
		ui_layer.visible = flag
	if lbl_fps != null:
		lbl_fps.visible = flag and _show_fps
		if flag and _show_fps:
			lbl_fps.text = "%d FPS" % Engine.get_frames_per_second()
	if floor_builder != null:
		floor_builder.visible = flag
		if not flag and floor_builder.has_method("set_red_taboo_intensity"):
			floor_builder.call("set_red_taboo_intensity", 0.0)
		if not flag and floor_builder.has_method("set_tutorial_beacon_room"):
			floor_builder.call("set_tutorial_beacon_room", false)
	if ghost_node != null:
		ghost_node.visible = flag and (not safety_period_active)
	if player != null:
		player.singleplayer_mode = flag
		if not flag:
			player.set_flashlight_battery_ratio(1.0)
	if not flag:
		_hide_all_modals()
		if _sfx_taboo != null and _sfx_taboo.playing:
			_sfx_taboo.stop()
		if horror_tint_rect != null:
			horror_tint_rect.color = Color(0.0, 0.0, 0.0, 0.0)
		shader_state_changed.emit(0.0, 0.0, 0.0)

func start_tutorial() -> void:
	# 标题页「新手教程」与右下角「老周留档·重温新手教程」统一入口：完整启动 1F 5 步沉浸式教程
	start_floor(1, false, false)
	tutorial_active = true
	tutorial_step = 0
	_tutorial_red_delay = -1.0
	_tutorial_signoff_timer = 0.0
	safety_period_active = true
	if ghost_node != null:
		ghost_node.visible = false
	_walkie_enter_delay = -1.0
	_walkie_queue.clear()
	_walkie_current.clear()
	_walkie_phase = "idle"
	_apply_tutorial_beacon()
	_refresh_tutorial_whisper()
	_enqueue_tutorial_walkie(
		"tut_f1_welcome",
		["小陈，刚进 1F 先把传达室钥匙拿到手，表箱都在门厅和走廊边上。"],
		true
	)

func on_external_modal_closed() -> void:
	if not active:
		return
	apply_user_settings(ArchiveStore.get_settings())
	if modal_open == "external":
		modal_open = "pause"
		pause_title_lbl.text = "巡楼暂停 · %dF" % current_floor
		_update_pause_quick_buttons()
		pause_modal.visible = true
		if player != null:
			player.input_enabled = false
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func start_floor(floor_num: int, keep_notes: bool = true, skip_tutorial: bool = false) -> void:
	current_floor = clampi(floor_num, 1, 7)
	tutorial_completed = ArchiveStore.is_tutorial_completed()
	if not keep_notes:
		collected_note_floors.clear()
		_run_elapsed_sec = 0.0
		_encounter_count = 0
		_peak_bpm = 68
		_played_walkie_ids.clear()
		_walkie_stance_counts = {"probe": 0, "comply": 0, "defy": 0, "silent": 0}
	elif current_floor > 1 and collected_note_floors.is_empty():
		# 从检查点续玩时自动恢复检查点带出的本周目笔记
		for nf in ArchiveStore.get_checkpoint_note_floors():
			collected_note_floors[int(nf)] = true

	collected_keys.clear()
	unlocked_doors.clear()
	_knock_counts.clear()
	_linked_resident_door_ids.clear()
	_pending_knock_reactions.clear()
	hiding_wardrobe_id = ""
	modal_open = ""
	active_meter_id = ""
	_meter_confirming_sign = false
	safety_period_active = true
	battery_pct = 100.0
	_low_bat_warned = false
	_bat_depleted_warned = false
	_floor_elapsed_sec = 0.0
	_last_timer_sec_shown = -1
	_blackout_verified = false
	_breaker_blackout_timer = 0.0
	_breaker_saved_lamp_energies.clear()

	tutorial_active = (current_floor == 1) and (not skip_tutorial) and (not tutorial_completed)
	tutorial_step = 0
	_tutorial_red_delay = -1.0
	_tutorial_signoff_timer = 0.0

	# 重置 AI / 禁忌 / 恐怖触发 / 视幻 / 应急电池 / 演出 / 对讲状态
	ghost_state = "patrol"
	_ghost_path.clear()
	_ghost_path_recalc = 0.0
	_ghost_peek_timer = 0.0
	_ghost_lose_sight_timer = 0.0
	_ghost_stalk_wardrobe_id = ""
	_ghost_sniff_timer = 0.0
	_ghost_sniff_started = false
	_ghost_beam_exposure = 0.0
	_ghost_blink_relocations = 0
	_ghost_blink_timer = 0.0
	_ghost_stun_timer = 0.0
	_ghost_stun_cooldown = 0.0

	breath_pct = 100.0
	_breath_exhausted = false
	_wardrobe_unsafe_accum = 0.0

	_red_taboo_cooldown = randf_range(22.0, 30.0)
	_red_taboo_timer = 0.0
	_red_taboo_elapsed = 0.0
	_red_taboo_still_sec = 0.0
	_red_taboo_await_stomp = false
	_red_taboo_visual = 0.0
	_red_taboo_violated_once = false
	_red_taboo_violation_sec = 0.0

	_opera_taboo_cooldown = randf_range(28.0, 40.0)
	_opera_taboo_timer = 0.0
	_opera_grace_sec = 0.0
	_opera_hold_sec = 0.0
	_opera_violation_sec = 0.0
	_opera_violated_once = false

	heart_rate_bpm = 64.0
	_acute_stress = 0.0
	_cardiac_overload_sec = 0.0
	_trigger_timestamps_sec.clear()
	_darkness_exposure = 0.0
	_darkness_sec = 0.0
	_flash_white_pulse = 0.0
	_red_panic_cur = 0.0
	_jumpscare_timer = 0.0
	_collapse_timer = 0.0

	var ht_int: Dictionary = (dataset.get("horrorTriggers", {}) as Dictionary).get("interval", {})
	var ht_min: float = float(ht_int.get("initialMinMs", 5500)) * 0.001
	var ht_max: float = float(ht_int.get("initialMaxMs", 9500)) * 0.001
	_horror_next_delay = randf_range(ht_min, maxf(ht_min + 1.0, ht_max))
	_horror_active_timer = 0.0
	_halluc_next_delay = randf_range(2.4, 5.0)
	_halluc_active_timer = 0.0
	_halluc_active_label = ""
	_bat_respawn_cooldown = 0.0

	_walkie_queue.clear()
	_walkie_current.clear()
	_walkie_lines.clear()
	_walkie_line_idx = 0
	_walkie_phase = "idle"
	_walkie_timer = 0.0
	_walkie_gap_timer = 0.0
	_walkie_enter_delay = 2.4

	_hide_all_modals()
	if collapse_fade_rect != null:
		collapse_fade_rect.color = Color(0.0, 0.0, 0.0, 0.0)
	if horror_tint_rect != null:
		horror_tint_rect.color = Color(0.0, 0.0, 0.0, 0.0)
	if taboo_banner != null:
		taboo_banner.visible = false
	if overload_banner != null:
		overload_banner.visible = false
	if breath_box != null:
		breath_box.visible = false
	if walkie_box != null:
		walkie_box.visible = false
	if lbl_darkness_whisper != null:
		lbl_darkness_whisper.visible = false

	floor_data = floor_builder.build_floor(current_floor)
	set_active(true)
	ArchiveStore.record_floor_reached(current_floor)
	_apply_ambient_setting(bool(_user_settings.get("ambient_enabled", true)))

	# 精准关闭室内干燥楼层的雨声（消除户外雨声泄漏）
	var is_outdoor_rain: bool = false
	if floor_builder.has_method("is_floor_outdoor_rain"):
		is_outdoor_rain = bool(floor_builder.call("is_floor_outdoor_rain"))
	else:
		var th: Dictionary = floor_data.get("theme", {})
		is_outdoor_rain = bool(floor_data.get("openSky", false)) or float(th.get("rainIntensity", 0.0)) > 0.05
	if player.has_method("set_outdoor_rain_enabled"):
		player.set_outdoor_rain_enabled(is_outdoor_rain)
	if floor_builder.has_method("set_red_taboo_intensity"):
		floor_builder.call("set_red_taboo_intensity", 0.0)

	var sp: Dictionary = floor_data.get("spawn", {})
	player.global_position = Vector3(float(sp.get("x", 0.0)), 0.05, float(sp.get("z", 0.0)))
	player.set_look_angles(float(sp.get("yaw", 0.0)), float(sp.get("pitch", -0.02)))
	player.flashlight_on = true
	if player.has_method("reset_movement_state"):
		player.reset_movement_state()
	player.set_flashlight_battery_ratio(1.0)
	player.set_role_visuals(false, false)
	player.input_enabled = true

	_build_nav_graph()
	for rd in floor_data.get("residentDoors", []):
		var lid: String = String(rd.get("linkedDoorId", ""))
		if lid != "":
			_linked_resident_door_ids[lid] = rd
	if current_floor == 1:
		_align_1f_duty_office_key()
	_spawn_floor_ghost()
	_update_top_left_osd(true)
	_refresh_objective_text(true)
	_play_sfx("vcr_insert", -8.0)

	_tutorial_spawn_pos = player.global_position
	if tutorial_active:
		_walkie_enter_delay = -1.0
		_apply_tutorial_beacon()
		_refresh_tutorial_whisper()
		_enqueue_tutorial_walkie(
			"tut_f1_welcome",
			["小陈，刚进 1F 先把传达室钥匙拿到手，表箱都在门厅和走廊边上。"],
			true
		)
	else:
		_apply_tutorial_beacon()
		_refresh_tutorial_whisper()
		var theme: Dictionary = floor_data.get("theme", {})
		var tagline: String = String(theme.get("tagline", ""))
		if bool(floor_data.get("hasForgedNotice", false)):
			show_toast("%dF %s · 墙上贴着盖黑章的红纸补充通知，切勿轻信。" % [current_floor, String(theme.get("name", ""))], 4.2)
		elif tagline != "":
			show_toast("%dF %s · %s" % [current_floor, String(theme.get("name", "")), tagline], 3.6)

	floor_changed.emit(current_floor)
	shader_state_changed.emit(0.0, 0.0, 0.0)

func _align_1f_duty_office_key() -> void:
	if floor_builder == null or not floor_builder.keys_by_id.has("key-1f-tool"):
		return
	var rec: Dictionary = floor_builder.keys_by_id["key-1f-tool"]
	var desk_key_pos := Vector3(-2.35, 0.798, 5.92)
	var root_n: Variant = rec.get("root", null)
	if root_n is Node3D and is_instance_valid(root_n):
		var kn := root_n as Node3D
		kn.position = desk_key_pos
		kn.rotation.y = 0.62
		kn.scale = Vector3(1.55, 1.55, 1.55)
		for child in kn.get_children():
			if child is OmniLight3D:
				(child as OmniLight3D).light_energy = 0.95
				(child as OmniLight3D).omni_range = 2.0
	var d_copy: Dictionary = (rec["data"] as Dictionary).duplicate()
	d_copy["x"] = desk_key_pos.x
	d_copy["y"] = desk_key_pos.y
	d_copy["z"] = desk_key_pos.z
	rec["data"] = d_copy

func _apply_tutorial_beacon() -> void:
	if floor_builder != null and floor_builder.has_method("set_tutorial_beacon_room"):
		floor_builder.call("set_tutorial_beacon_room", tutorial_active and current_floor == 1 and tutorial_step <= 1)

func _get_tutorial_whisper_text(step_idx: int) -> String:
	match step_idx:
		0:
			return "按 [F] 开关手电，照向前方亮暖灯的走廊"
		1:
			return "循着暖光推开前方传达室门 [E]，桌边找铜钥匙"
		2:
			return "走到走廊电表箱按 [E] 核对（正常按 E 签字，异常按 Q 拒签）"
		3:
			return "红灯骤亮！立刻按 [F] 关手电静立，随后按 [Space] 跺脚驱散"
		4:
			return "演练完成 · 遇林素秋追击可按 [E] 躲衣柜并按住 [Space] 屏息 · 查完本层电表后拉闸"
		_:
			return ""

func _refresh_tutorial_whisper() -> void:
	if lbl_tutorial_whisper == null or lbl_objective == null:
		return
	if tutorial_active:
		lbl_objective.visible = false
		lbl_tutorial_whisper.visible = true
		lbl_tutorial_whisper.text = _get_tutorial_whisper_text(tutorial_step)
		if tutorial_step == 3:
			lbl_tutorial_whisper.add_theme_color_override("font_color", Color(1.0, 0.82, 0.68, 0.98))
		elif tutorial_step == 4:
			lbl_tutorial_whisper.add_theme_color_override("font_color", Color(0.76, 0.94, 0.80, 0.94))
		else:
			lbl_tutorial_whisper.add_theme_color_override("font_color", Color(0.98, 0.92, 0.76, 0.95))
	else:
		lbl_tutorial_whisper.visible = false
		lbl_objective.visible = true

func _enqueue_tutorial_walkie(bid: String, lines: Array, interrupt_current: bool = false) -> void:
	if interrupt_current:
		_walkie_queue.clear()
		_walkie_current.clear()
		_walkie_lines.clear()
		_walkie_phase = "idle"
		_walkie_gap_timer = 0.0
	_walkie_queue.append({
		"beat_id": bid,
		"delay": 0.0,
		"custom_beat": {
			"id": bid,
			"speaker": "何所长 · CH-04",
			"lines": lines,
			"choices": [],
			"silenceResponse": "",
			"coughBefore": false,
		},
	})

func _advance_tutorial_step(next_step: int) -> void:
	if not tutorial_active or next_step <= tutorial_step:
		return
	tutorial_step = clampi(next_step, 0, 4)
	_apply_tutorial_beacon()
	_refresh_tutorial_whisper()

func _begin_tutorial_red_drill() -> void:
	if not tutorial_active:
		return
	tutorial_step = 3
	_tutorial_red_delay = -1.0
	_red_taboo_timer = 12.0
	_red_taboo_still_sec = 0.0
	_red_taboo_violated_once = false
	_red_taboo_violation_sec = 0.0
	_red_taboo_visual = maxf(_red_taboo_visual, 0.35)
	if floor_builder != null and floor_builder.has_method("set_red_taboo_intensity"):
		floor_builder.call("set_red_taboo_intensity", 0.88)
	_play_taboo_sfx("sub_impact", -4.0)
	if player != null:
		player.trigger_shake(0.10)
	_apply_tutorial_beacon()
	_refresh_tutorial_whisper()

func _advance_tutorial_to_step_4() -> void:
	if not tutorial_active or tutorial_step >= 4:
		return
	tutorial_step = 4
	_tutorial_signoff_timer = 5.5
	_red_taboo_timer = 0.0
	_red_taboo_still_sec = 0.0
	_red_taboo_violation_sec = 0.0
	_red_taboo_visual = 0.0
	if floor_builder != null and floor_builder.has_method("set_red_taboo_intensity"):
		floor_builder.call("set_red_taboo_intensity", 0.0)
	if taboo_banner != null:
		taboo_banner.visible = false
	_apply_tutorial_beacon()
	_refresh_tutorial_whisper()
	_enqueue_tutorial_walkie(
		"tut_f1_signoff",
		["反应够快。剩下的表箱和门道自己留神，天亮前把七层查完。"],
		true
	)

func _complete_tutorial_seamlessly(skipped: bool = false) -> void:
	tutorial_active = false
	tutorial_completed = true
	_tutorial_red_delay = -1.0
	_tutorial_signoff_timer = 0.0
	_red_taboo_timer = 0.0
	_red_taboo_await_stomp = false
	_red_taboo_visual = 0.0
	_save_tutorial_progress()
	if floor_builder != null and floor_builder.has_method("set_red_taboo_intensity"):
		floor_builder.call("set_red_taboo_intensity", 0.0)
	_apply_tutorial_beacon()
	_refresh_tutorial_whisper()
	_refresh_objective_text(true)
	var any_checked: bool = false
	if floor_builder != null:
		for mr in floor_builder.meters_by_id.values():
			if bool(mr["checked"]):
				any_checked = true
				break
	if any_checked:
		safety_period_active = false
		if ghost_node != null:
			ghost_node.global_position = _pick_distant_anchor_pos(12.5)
			ghost_node.visible = true
			ghost_state = "patrol"
			_ghost_path.clear()
	_red_taboo_cooldown = randf_range(28.0, 38.0)
	_opera_taboo_cooldown = randf_range(34.0, 44.0)
	if skipped:
		show_toast("已跳过新手引导，正式开始 1F 巡楼。", 2.6)
		_queue_walkie_beat("start", 1.8)

func _on_player_flashlight_toggled(_is_on: bool) -> void:
	if not active or not tutorial_active or modal_open != "":
		return
	if tutorial_step == 0:
		_advance_tutorial_step(1)

func debug_set_tutorial_state(active_flag: bool, step_idx: int) -> void:
	tutorial_active = active_flag
	tutorial_step = clampi(step_idx, 0, 4)
	_tutorial_red_delay = -1.0
	if player != null:
		_tutorial_spawn_pos = player.global_position
	if active_flag:
		safety_period_active = true
	if lbl_lock_hint != null:
		lbl_lock_hint.visible = false
	if lbl_toast != null:
		lbl_toast.visible = false
	if walkie_box != null:
		walkie_box.visible = false
	_walkie_enter_delay = -1.0
	_walkie_queue.clear()
	_walkie_current.clear()
	_walkie_lines.clear()
	_walkie_phase = "idle"
	_apply_tutorial_beacon()
	_refresh_tutorial_whisper()

func debug_set_red_taboo(intensity: float) -> void:
	var clamped: float = clampf(intensity, 0.0, 1.0)
	_red_taboo_visual = clamped
	_red_taboo_timer = 12.0 if clamped > 0.05 else 0.0
	_red_taboo_still_sec = 0.0
	_red_taboo_violation_sec = 0.0
	_red_taboo_await_stomp = false
	if floor_builder != null and floor_builder.has_method("set_red_taboo_intensity"):
		floor_builder.call("set_red_taboo_intensity", clamped)
	_red_panic_cur = clampf(clamped * 0.56, 0.0, 1.0)
	shader_state_changed.emit(_red_panic_cur, clampf(clamped * 0.16, 0.0, 0.92), 0.0)

# 自动化验收与调试探针接口（不影响正常实机流程）
func debug_open_modal(kind: String, arg: Variant = null) -> void:
	_hide_all_modals()
	match kind:
		"rules":
			_open_clipboard_modal(int(arg) if typeof(arg) == TYPE_INT else 0)
		"meter":
			var mid: String = String(arg) if arg != null else ""
			if mid == "" and floor_builder != null and not floor_builder.meters_by_id.is_empty():
				mid = String(floor_builder.meters_by_id.keys()[0])
			if mid != "" and floor_builder != null and floor_builder.meters_by_id.has(mid):
				_open_meter_modal(mid)
		"note":
			var f_idx: int = clampi(int(arg) if arg != null else current_floor, 1, 6)
			var nspec: Dictionary = _get_story_note_by_floor(f_idx)
			if not nspec.is_empty():
				_open_note_modal(nspec)
		"death":
			var cause: String = String(arg) if arg != null and String(arg) != "" else "rule_violation"
			_jumpscare_cause = cause
			_jumpscare_detail = "2F 二〇三电表箱" if cause == "rule_violation" else ""
			_show_death_modal(_format_death_desc(cause, _jumpscare_detail))
		"ending":
			var ek: String = String(arg) if arg != null and String(arg) != "" else "true"
			if ek == "true":
				for f in range(1, 7):
					collected_note_floors[f] = true
			elif ek == "normal":
				collected_note_floors = {1: true, 2: true}
			_show_ending(ek)
		"pause":
			_open_pause_modal()

func debug_trigger_walkie(beat_id: String) -> void:
	_played_walkie_ids.erase(beat_id)
	_walkie_queue.clear()
	_walkie_current.clear()
	_walkie_lines.clear()
	_walkie_phase = "idle"
	_walkie_gap_timer = 0.0
	_queue_walkie_beat(beat_id, 0.0)
	_step_walkie(0.05)

func debug_trigger_horror(event_id: String = "") -> void:
	_fire_horror_trigger(event_id)

func debug_trigger_hallucination(effect_id: String = "") -> void:
	_fire_hallucination(effect_id)

func debug_set_cardiac_overload(bpm_val: float, overload_sec: float) -> void:
	heart_rate_bpm = clampf(bpm_val, 58.0, 196.0)
	_peak_bpm = maxi(_peak_bpm, int(round(heart_rate_bpm)))
	_cardiac_overload_sec = clampf(overload_sec, 0.0, 6.4)
	_update_overload_banner()

func debug_trigger_battery_respawn() -> bool:
	return _try_spawn_emergency_battery()

# ==============================================================================
# Grid BFS / 无穿墙导航图构建与寻路
# ==============================================================================

func _anchor_pos(a: Dictionary) -> Vector3:
	if a.has("peekX") and a.has("peekZ"):
		return Vector3(float(a["peekX"]), 0.0, float(a["peekZ"]))
	if a.has("hideX") and a.has("hideZ"):
		return Vector3(float(a["hideX"]), 0.0, float(a["hideZ"]))
	return Vector3(float(a.get("x", 0.0)), 0.0, float(a.get("z", -10.0)))

func _segments_intersect_2d(ax: float, az: float, bx: float, bz: float, cx: float, cz: float, dx: float, dz: float) -> bool:
	var abx: float = bx - ax
	var abz: float = bz - az
	var cdx: float = dx - cx
	var cdz: float = dz - cz
	var denom: float = abx * cdz - abz * cdx
	if absf(denom) < 0.00001:
		return false
	var acx: float = cx - ax
	var acz: float = cz - az
	var t: float = (acx * cdz - acz * cdx) / denom
	var u: float = (acx * abz - acz * abx) / denom
	return t > 0.02 and t < 0.98 and u >= -0.04 and u <= 1.04

func _segment_hits_any_wall(p1: Vector3, p2: Vector3) -> bool:
	for w in _nav_wall_segs:
		if _segments_intersect_2d(p1.x, p1.z, p2.x, p2.z, float(w["x1"]), float(w["z1"]), float(w["x2"]), float(w["z2"])):
			return true
	return false

func _find_door_near(mx: float, mz: float, max_dist: float = 1.05) -> String:
	for d in floor_data.get("doors", []):
		var dd := Vector2(mx - float(d["x"]), mz - float(d["z"])).length()
		if dd <= max_dist:
			return String(d["id"])
	return ""

func _build_nav_graph() -> void:
	_nav_nodes.clear()
	_nav_adj.clear()
	_nav_wall_segs.clear()
	_nav_cell_to_idx.clear()
	_nav_grid_valid = false

	for w in floor_data.get("walls", []):
		if bool(w.get("isLintel", false)):
			continue
		if float(w.get("yOffset", 0.0)) >= 1.5 or float(w.get("height", 3.2)) < 1.1:
			continue
		_nav_wall_segs.append({
			"x1": float(w["x1"]),
			"z1": float(w["z1"]),
			"x2": float(w["x2"]),
			"z2": float(w["z2"]),
		})

	var grid_v: Variant = floor_data.get("grid", null)
	if typeof(grid_v) == TYPE_DICTIONARY:
		var grid: Dictionary = grid_v
		var walkable_v: Variant = grid.get("walkable", null)
		if typeof(walkable_v) == TYPE_ARRAY and not (walkable_v as Array).is_empty():
			var walkable: Array = walkable_v
			_nav_cell_size = maxf(0.5, float(grid.get("cellSize", 3.2)))
			_nav_rows = int(grid.get("gridRows", walkable.size()))
			_nav_cols = int(grid.get("gridCols", (walkable[0] as Array).size() if typeof(walkable[0]) == TYPE_ARRAY else 11))
			var default_center0_x: float = -((float(_nav_cols) - 1.0) * 0.5) * _nav_cell_size
			var default_center0_z: float = -((float(_nav_rows) - 1.0) * 0.5) * _nav_cell_size
			var raw_ox: float = float(grid.get("originX", default_center0_x))
			var raw_oz: float = float(grid.get("originZ", default_center0_z))
			var corner_ox: float = -(float(_nav_cols) * 0.5) * _nav_cell_size
			var corner_oz: float = -(float(_nav_rows) * 0.5) * _nav_cell_size
			_nav_center0_x = raw_ox + _nav_cell_size * 0.5 if absf(raw_ox - corner_ox) < 0.25 else raw_ox
			_nav_center0_z = raw_oz + _nav_cell_size * 0.5 if absf(raw_oz - corner_oz) < 0.25 else raw_oz

			for r in range(mini(_nav_rows, walkable.size())):
				var row_arr: Variant = walkable[r]
				if typeof(row_arr) != TYPE_ARRAY:
					continue
				var ra: Array = row_arr
				for c in range(mini(_nav_cols, ra.size())):
					if int(ra[c]) != 0:
						var wx: float = _nav_center0_x + float(c) * _nav_cell_size
						var wz: float = _nav_center0_z + float(r) * _nav_cell_size
						var idx: int = _nav_nodes.size()
						_nav_nodes.append(Vector3(wx, 0.0, wz))
						_nav_adj.append([])
						_nav_cell_to_idx[r * _nav_cols + c] = idx

			for r in range(_nav_rows):
				for c in range(_nav_cols):
					var k1: int = r * _nav_cols + c
					if not _nav_cell_to_idx.has(k1):
						continue
					var i1: int = int(_nav_cell_to_idx[k1])
					var p1: Vector3 = _nav_nodes[i1]
					for dir in [Vector2i(1, 0), Vector2i(0, 1)]:
						var nc: int = c + dir.x
						var nr: int = r + dir.y
						if nc >= _nav_cols or nr >= _nav_rows:
							continue
						var k2: int = nr * _nav_cols + nc
						if not _nav_cell_to_idx.has(k2):
							continue
						var i2: int = int(_nav_cell_to_idx[k2])
						var p2: Vector3 = _nav_nodes[i2]
						var mx: float = (p1.x + p2.x) * 0.5
						var mz: float = (p1.z + p2.z) * 0.5
						var door_id: String = _find_door_near(mx, mz, 1.05)
						if door_id != "" or not _segment_hits_any_wall(p1, p2):
							(_nav_adj[i1] as Array).append({"to": i2, "door_id": door_id})
							(_nav_adj[i2] as Array).append({"to": i1, "door_id": door_id})

			if _nav_nodes.size() > 0:
				_nav_grid_valid = true
				return

	var pts: Array = []
	for a in floor_data.get("ghostAnchors", []):
		pts.append(_anchor_pos(a))
	for d in floor_data.get("doors", []):
		var dx: float = float(d["x"])
		var dz: float = float(d["z"])
		var ry: float = float(d.get("rotY", 0.0))
		var fwd := Vector3(sin(ry), 0.0, cos(ry))
		pts.append(Vector3(dx, 0.0, dz) + fwd * 1.1)
		pts.append(Vector3(dx, 0.0, dz) - fwd * 1.1)
	var sp: Dictionary = floor_data.get("spawn", {})
	pts.append(Vector3(float(sp.get("x", 0.0)), 0.0, float(sp.get("z", 0.0))))

	for p in pts:
		var v: Vector3 = p
		var dup := false
		for ex in _nav_nodes:
			if (ex as Vector3).distance_to(v) < 0.85:
				dup = true
				break
		if not dup:
			_nav_nodes.append(v)
			_nav_adj.append([])

	var n: int = _nav_nodes.size()
	for i in range(n):
		for j in range(i + 1, n):
			var p1: Vector3 = _nav_nodes[i]
			var p2: Vector3 = _nav_nodes[j]
			if p1.distance_to(p2) > 9.0:
				continue
			var door_id: String = _find_door_near((p1.x + p2.x) * 0.5, (p1.z + p2.z) * 0.5, 1.35)
			if door_id != "" or not _segment_hits_any_wall(p1, p2):
				(_nav_adj[i] as Array).append({"to": j, "door_id": door_id})
				(_nav_adj[j] as Array).append({"to": i, "door_id": door_id})

func _nearest_nav_node(pos: Vector3) -> int:
	if _nav_nodes.is_empty():
		return -1
	if _nav_grid_valid:
		var c: int = clampi(int(round((pos.x - _nav_center0_x) / _nav_cell_size)), 0, _nav_cols - 1)
		var r: int = clampi(int(round((pos.z - _nav_center0_z) / _nav_cell_size)), 0, _nav_rows - 1)
		var k: int = r * _nav_cols + c
		if _nav_cell_to_idx.has(k):
			return int(_nav_cell_to_idx[k])

	var best_idx: int = -1
	var best_d: float = 99999.0
	var pos_flat := Vector3(pos.x, 0.0, pos.z)
	for i in range(_nav_nodes.size()):
		var np: Vector3 = _nav_nodes[i]
		var d: float = pos_flat.distance_to(np)
		if d < best_d:
			var penalty: float = 6.0 if _segment_hits_any_wall(pos_flat, np) else 0.0
			if d + penalty < best_d:
				best_d = d + penalty
				best_idx = i
	return best_idx

func _is_door_passable_for_ghost(door_id: String) -> bool:
	if door_id == "" or not floor_builder.doors_by_id.has(door_id):
		return true
	var rec: Dictionary = floor_builder.doors_by_id[door_id]
	if bool(rec.get("is_open", false)):
		return true
	var req_key: Variant = rec["data"].get("lockedByKeyId", null)
	if req_key != null and String(req_key) != "" and not collected_keys.has(String(req_key)):
		return false
	return true

func _find_nav_path(from_pos: Vector3, to_pos: Vector3) -> Array:
	var start_idx: int = _nearest_nav_node(from_pos)
	var goal_idx: int = _nearest_nav_node(to_pos)
	if start_idx < 0 or goal_idx < 0:
		return []
	if start_idx == goal_idx:
		return [_nav_nodes[goal_idx]]

	var queue: Array = [start_idx]
	var head: int = 0
	var parent: Dictionary = {start_idx: -1}
	var found: bool = false

	while head < queue.size():
		var cur: int = int(queue[head])
		head += 1
		if cur == goal_idx:
			found = true
			break
		for edge in _nav_adj[cur]:
			var nxt: int = int(edge["to"])
			if parent.has(nxt):
				continue
			var did: String = String(edge["door_id"])
			if not _is_door_passable_for_ghost(did):
				continue
			parent[nxt] = cur
			queue.append(nxt)

	if not found:
		return []

	var rev: Array = []
	var step: int = goal_idx
	while step != -1 and step != start_idx:
		rev.append(_nav_nodes[step])
		step = int(parent.get(step, -1))
	rev.reverse()
	return rev

func _spawn_floor_ghost() -> void:
	if ghost_node != null:
		ghost_node.queue_free()
		ghost_node = null
		ghost_anim = null

	var anchors: Array = floor_data.get("ghostAnchors", [])
	var spawn_pos: Vector3 = player.global_position
	var chosen_pos: Vector3 = Vector3(0.0, 0.0, -10.0)
	if not anchors.is_empty():
		var best_dist: float = -1.0
		var best_idx: int = anchors.size() - 1
		for i in range(anchors.size()):
			var ap := _anchor_pos(anchors[i])
			var d := ap.distance_to(spawn_pos)
			if d > best_dist:
				best_dist = d
				best_idx = i
				chosen_pos = ap
		ghost_anchor_idx = best_idx
	elif not _nav_nodes.is_empty():
		chosen_pos = _nav_nodes[_nav_nodes.size() - 1]

	ghost_node = Node3D.new()
	ghost_node.name = "LinSuQiuGhost"
	ghost_node.position = chosen_pos
	floor_builder.add_child(ghost_node)

	var path := "res://assets/models/lin_suqiu.glb"
	if ResourceLoader.exists(path):
		var res: Resource = load(path)
		if res is PackedScene:
			var inst: Node = (res as PackedScene).instantiate()
			ghost_node.add_child(inst)
			ghost_anim = _find_anim(inst)
			if ghost_anim != null:
				for loop_clip in ["idle_peek", "glide_pursuit", "wardrobe_sniff"]:
					if ghost_anim.has_animation(loop_clip):
						var a_res: Animation = ghost_anim.get_animation(loop_clip)
						if a_res != null:
							a_res.loop_mode = Animation.LOOP_LINEAR
			_play_ghost_anim("glide_pursuit", 0.55)

	var aura := OmniLight3D.new()
	aura.light_color = Color(0.95, 0.12, 0.12)
	aura.light_energy = 1.6
	aura.omni_range = 5.5
	aura.light_volumetric_fog_energy = 2.0
	aura.position = Vector3(0.0, 1.45, 0.0)
	ghost_node.add_child(aura)
	ghost_node.visible = false

func _play_ghost_anim(clip_name: String, speed_scale: float = 1.0) -> void:
	if ghost_anim == null:
		return
	var chosen: String = clip_name
	if not ghost_anim.has_animation(chosen):
		var list: PackedStringArray = ghost_anim.get_animation_list()
		if list.is_empty():
			return
		chosen = list[0]
	ghost_anim.speed_scale = speed_scale
	if ghost_anim.current_animation != chosen or not ghost_anim.is_playing():
		ghost_anim.play(chosen, 0.14)

func _find_anim(n: Node) -> AnimationPlayer:
	if n is AnimationPlayer:
		return n as AnimationPlayer
	for c in n.get_children():
		var f := _find_anim(c)
		if f != null:
			return f
	return null

# ==============================================================================
# 极简 1999 恐怖 HUD & 原版全量弹窗 UI 构建
# ==============================================================================

func _style_shadow_label(lbl: Label, font_sz: int, col: Color) -> void:
	lbl.add_theme_font_size_override("font_size", font_sz)
	lbl.add_theme_color_override("font_color", col)
	lbl.add_theme_color_override("font_shadow_color", Color(0.0, 0.0, 0.0, 0.88))
	lbl.add_theme_color_override("font_outline_color", Color(0.0, 0.0, 0.0, 0.65))
	lbl.add_theme_constant_override("shadow_offset_x", 1)
	lbl.add_theme_constant_override("shadow_offset_y", 1)
	lbl.add_theme_constant_override("outline_size", 2)

func _make_style(bg: Color, bd: Color, bw: int = 1, pad_h: int = 14, pad_v: int = 10) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = bd
	sb.set_border_width_all(bw)
	sb.content_margin_left = pad_h
	sb.content_margin_right = pad_h
	sb.content_margin_top = pad_v
	sb.content_margin_bottom = pad_v
	return sb

func _make_accent_style(bg: Color, accent: Color, left_w: int = 3) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = accent
	sb.border_width_left = left_w
	sb.border_width_top = 0
	sb.border_width_right = 0
	sb.border_width_bottom = 0
	sb.content_margin_left = 14
	sb.content_margin_right = 14
	sb.content_margin_top = 8
	sb.content_margin_bottom = 8
	return sb

func _sync_toast_vertical_offset() -> void:
	if lbl_toast == null:
		return
	var has_top_banner: bool = (overload_banner != null and overload_banner.visible) or (taboo_banner != null and taboo_banner.visible)
	if has_top_banner:
		lbl_toast.offset_top = 144.0
		lbl_toast.offset_bottom = 176.0
	else:
		lbl_toast.offset_top = 46.0
		lbl_toast.offset_bottom = 76.0

func show_toast(text: String, sec: float = 2.8, danger: bool = false) -> void:
	lbl_toast.text = text
	lbl_toast.modulate.a = 1.0
	lbl_toast.add_theme_color_override("font_color", Color(1.0, 0.48, 0.42, 0.98) if danger else Color(0.98, 0.90, 0.64, 0.94))
	_sync_toast_vertical_offset()
	lbl_toast.visible = true
	toast_timer = sec
	toast_duration = maxf(0.5, sec)

func _build_ui() -> void:
	ui_layer = CanvasLayer.new()
	ui_layer.layer = 12
	add_child(ui_layer)

	var t := Theme.new()
	t.default_font = ui_font
	t.default_font_size = 14

	hud_root = Control.new()
	hud_root.theme = t
	hud_root.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ui_layer.add_child(hud_root)

	# 突发恐怖/暗处幻觉极轻瞬时色罩（默认完全透明，不干扰 Forward+ 暗部）
	horror_tint_rect = ColorRect.new()
	horror_tint_rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	horror_tint_rect.color = Color(0.0, 0.0, 0.0, 0.0)
	horror_tint_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud_root.add_child(horror_tint_rect)

	# 过层晕眩全屏淡黑遮罩
	collapse_fade_rect = ColorRect.new()
	collapse_fade_rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	collapse_fade_rect.color = Color(0.0, 0.0, 0.0, 0.0)
	collapse_fade_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud_root.add_child(collapse_fade_rect)

	# 1. 屏幕中心自定义准星（响应 ArchiveStore 样式/颜色/大小/透明度，聚焦时暖金放大）
	crosshair_ctrl = CustomCrosshairControl.new()
	crosshair_ctrl.set_anchors_preset(Control.PRESET_CENTER)
	crosshair_ctrl.offset_left = -22
	crosshair_ctrl.offset_right = 22
	crosshair_ctrl.offset_top = -22
	crosshair_ctrl.offset_bottom = 22
	hud_root.add_child(crosshair_ctrl)

	# 准星正下方单行无框交互提示（无聚焦时彻底隐藏）
	lbl_prompt = Label.new()
	lbl_prompt.set_anchors_preset(Control.PRESET_CENTER)
	lbl_prompt.offset_left = -280
	lbl_prompt.offset_right = 280
	lbl_prompt.offset_top = 18
	lbl_prompt.offset_bottom = 44
	lbl_prompt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl_prompt.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_style_shadow_label(lbl_prompt, 14, Color(0.98, 0.90, 0.68, 0.95))
	lbl_prompt.visible = false
	hud_root.add_child(lbl_prompt)

	# 鼠标未锁定时极淡提醒
	lbl_lock_hint = Label.new()
	lbl_lock_hint.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	lbl_lock_hint.offset_left = -180
	lbl_lock_hint.offset_right = 180
	lbl_lock_hint.offset_top = -36
	lbl_lock_hint.offset_bottom = -14
	lbl_lock_hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl_lock_hint.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lbl_lock_hint.text = "点击画面锁定视角"
	_style_shadow_label(lbl_lock_hint, 12, Color(0.86, 0.84, 0.76, 0.45))
	lbl_lock_hint.visible = false
	hud_root.add_child(lbl_lock_hint)

	# 2. 左上角：彻底无边框的极简 OSD（1F · 00:00 + 5格微电池 + 笔记 X/6 + 暗处视幻极淡紫低语）
	var top_left_box := VBoxContainer.new()
	top_left_box.position = Vector2(22, 18)
	top_left_box.add_theme_constant_override("separation", 4)
	top_left_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud_root.add_child(top_left_box)

	var tl_row := HBoxContainer.new()
	tl_row.add_theme_constant_override("separation", 12)
	tl_row.alignment = BoxContainer.ALIGNMENT_CENTER
	tl_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top_left_box.add_child(tl_row)

	lbl_floor = Label.new()
	lbl_floor.text = "1F · 00:00"
	_style_shadow_label(lbl_floor, 15, Color(0.94, 0.90, 0.78, 0.88))
	tl_row.add_child(lbl_floor)

	bat_icon = MinimalBatteryIcon.new()
	tl_row.add_child(bat_icon)

	lbl_notes = Label.new()
	lbl_notes.text = "笔记 0/6"
	_style_shadow_label(lbl_notes, 12, Color(0.86, 0.78, 0.56, 0.74))
	lbl_notes.visible = false
	top_left_box.add_child(lbl_notes)

	# HudDarknessStatus 还原：仅在暗处幻觉触发瞬间浮现的淡紫低语
	lbl_darkness_whisper = Label.new()
	lbl_darkness_whisper.text = ""
	_style_shadow_label(lbl_darkness_whisper, 11, Color(0.79, 0.62, 0.95, 0.82))
	lbl_darkness_whisper.visible = false
	top_left_box.add_child(lbl_darkness_whisper)

	# 右上角可选极简 FPS 读数（仅设置 show_fps=true 显示）
	lbl_fps = Label.new()
	lbl_fps.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	lbl_fps.offset_left = -120
	lbl_fps.offset_right = -20
	lbl_fps.offset_top = 18
	lbl_fps.offset_bottom = 38
	lbl_fps.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	lbl_fps.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_style_shadow_label(lbl_fps, 11, Color(0.76, 0.84, 0.74, 0.72))
	lbl_fps.visible = false
	hud_root.add_child(lbl_fps)

	# 3. 顶部居中：无边框 1 行极简目标低语 & 1F 沉浸式引导轻语
	lbl_objective = Label.new()
	lbl_objective.set_anchors_preset(Control.PRESET_CENTER_TOP)
	lbl_objective.offset_left = -280
	lbl_objective.offset_right = 280
	lbl_objective.offset_top = 18
	lbl_objective.offset_bottom = 42
	lbl_objective.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl_objective.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_style_shadow_label(lbl_objective, 13, Color(0.92, 0.88, 0.74, 0.86))
	hud_root.add_child(lbl_objective)

	lbl_tutorial_whisper = Label.new()
	lbl_tutorial_whisper.set_anchors_preset(Control.PRESET_CENTER_TOP)
	lbl_tutorial_whisper.offset_left = -460
	lbl_tutorial_whisper.offset_right = 460
	lbl_tutorial_whisper.offset_top = 18
	lbl_tutorial_whisper.offset_bottom = 44
	lbl_tutorial_whisper.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl_tutorial_whisper.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_style_shadow_label(lbl_tutorial_whisper, 14, Color(0.98, 0.92, 0.76, 0.95))
	lbl_tutorial_whisper.visible = false
	hud_root.add_child(lbl_tutorial_whisper)

	# 顶部无框轻飘字
	lbl_toast = Label.new()
	lbl_toast.set_anchors_preset(Control.PRESET_CENTER_TOP)
	lbl_toast.offset_left = -420
	lbl_toast.offset_right = 420
	lbl_toast.offset_top = 46
	lbl_toast.offset_bottom = 76
	lbl_toast.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl_toast.autowrap_mode = TextServer.AUTOWRAP_WORD
	lbl_toast.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_style_shadow_label(lbl_toast, 14, Color(0.98, 0.90, 0.64, 0.94))
	lbl_toast.visible = false
	hud_root.add_child(lbl_toast)

	# 4A. 原版心率过载猝死倒计时横幅（>= 180 BPM 时显示）
	overload_banner = PanelContainer.new()
	overload_banner.add_theme_stylebox_override("panel", _make_style(Color(0.14, 0.02, 0.02, 0.93), Color(1.0, 0.26, 0.21, 0.95), 2, 18, 10))
	overload_banner.set_anchors_preset(Control.PRESET_CENTER_TOP)
	overload_banner.offset_left = -280
	overload_banner.offset_right = 280
	overload_banner.offset_top = 56
	overload_banner.offset_bottom = 132
	overload_banner.mouse_filter = Control.MOUSE_FILTER_IGNORE
	overload_banner.visible = false
	hud_root.add_child(overload_banner)

	var ov_box := VBoxContainer.new()
	ov_box.add_theme_constant_override("separation", 5)
	overload_banner.add_child(ov_box)
	overload_lbl = Label.new()
	overload_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_style_shadow_label(overload_lbl, 14, Color(1.0, 0.83, 0.80))
	ov_box.add_child(overload_lbl)
	overload_bar = ProgressBar.new()
	overload_bar.min_value = 0.0
	overload_bar.max_value = 100.0
	overload_bar.show_percentage = false
	overload_bar.custom_minimum_size = Vector2(0, 6)
	var ob_bg := StyleBoxFlat.new()
	ob_bg.bg_color = Color(0.23, 0.05, 0.04, 0.9)
	var ob_fg := StyleBoxFlat.new()
	ob_fg.bg_color = Color(1.0, 0.20, 0.16, 1.0)
	overload_bar.add_theme_stylebox_override("background", ob_bg)
	overload_bar.add_theme_stylebox_override("fill", ob_fg)
	ov_box.add_child(overload_bar)
	var ov_sub := Label.new()
	ov_sub.text = "移开视线并停步缓气，或立即拾取电池平复心率！"
	ov_sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_style_shadow_label(ov_sub, 12, Color(1.0, 0.70, 0.66))
	ov_box.add_child(ov_sub)

	# 4B. 原版守则 3（红灯屏息）/ 守则 4（非礼勿视）禁忌进度横幅
	taboo_banner = PanelContainer.new()
	taboo_banner.add_theme_stylebox_override("panel", _make_style(Color(0.11, 0.03, 0.03, 0.92), Color(0.88, 0.29, 0.23, 0.94), 2, 18, 10))
	taboo_banner.set_anchors_preset(Control.PRESET_CENTER_TOP)
	taboo_banner.offset_left = -310
	taboo_banner.offset_right = 310
	taboo_banner.offset_top = 58
	taboo_banner.offset_bottom = 136
	taboo_banner.mouse_filter = Control.MOUSE_FILTER_IGNORE
	taboo_banner.visible = false
	hud_root.add_child(taboo_banner)

	var tb_box := VBoxContainer.new()
	tb_box.add_theme_constant_override("separation", 5)
	taboo_banner.add_child(tb_box)
	taboo_lbl = Label.new()
	taboo_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_style_shadow_label(taboo_lbl, 14, Color(1.0, 0.87, 0.83))
	tb_box.add_child(taboo_lbl)
	taboo_bar = ProgressBar.new()
	taboo_bar.min_value = 0.0
	taboo_bar.max_value = 100.0
	taboo_bar.show_percentage = false
	taboo_bar.custom_minimum_size = Vector2(0, 6)
	var t_bg := StyleBoxFlat.new()
	t_bg.bg_color = Color(0.17, 0.06, 0.06, 0.9)
	var t_fg := StyleBoxFlat.new()
	t_fg.bg_color = Color(0.48, 0.79, 0.55, 1.0)
	taboo_bar.add_theme_stylebox_override("background", t_bg)
	taboo_bar.add_theme_stylebox_override("fill", t_fg)
	tb_box.add_child(taboo_bar)
	taboo_sub_lbl = Label.new()
	taboo_sub_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_style_shadow_label(taboo_sub_lbl, 12, Color(0.95, 0.87, 0.69))
	tb_box.add_child(taboo_sub_lbl)

	# 5. 衣柜屏息细条（仅藏身衣柜时显现）
	breath_box = VBoxContainer.new()
	breath_box.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	breath_box.offset_left = -140
	breath_box.offset_right = 140
	breath_box.offset_top = -126
	breath_box.offset_bottom = -86
	breath_box.add_theme_constant_override("separation", 6)
	breath_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	breath_box.visible = false
	hud_root.add_child(breath_box)

	breath_lbl = Label.new()
	breath_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	breath_lbl.text = "按住 [Space] 屏息 · [E] 离开衣柜"
	_style_shadow_label(breath_lbl, 12, Color(0.90, 0.88, 0.80, 0.88))
	breath_box.add_child(breath_lbl)

	breath_bar = ProgressBar.new()
	breath_bar.min_value = 0.0
	breath_bar.max_value = 100.0
	breath_bar.value = 100.0
	breath_bar.show_percentage = false
	breath_bar.custom_minimum_size = Vector2(280, 6)
	var b_bg := StyleBoxFlat.new()
	b_bg.bg_color = Color(0.06, 0.07, 0.06, 0.65)
	var b_fg := StyleBoxFlat.new()
	b_fg.bg_color = Color(0.86, 0.84, 0.72, 0.88)
	breath_bar.add_theme_stylebox_override("background", b_bg)
	breath_bar.add_theme_stylebox_override("fill", b_fg)
	breath_box.add_child(breath_bar)

	# 6. 何所长 CH-04 电影字幕对讲机（非阻塞底部字幕 + 可按键/可点击 [1][2][3] 选项）
	walkie_box = VBoxContainer.new()
	walkie_box.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	walkie_box.offset_left = -360
	walkie_box.offset_right = 360
	walkie_box.offset_top = -132
	walkie_box.offset_bottom = -20
	walkie_box.alignment = BoxContainer.ALIGNMENT_END
	walkie_box.add_theme_constant_override("separation", 6)
	walkie_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	walkie_box.visible = false
	hud_root.add_child(walkie_box)

	walkie_panel = PanelContainer.new()
	var w_sb := StyleBoxFlat.new()
	w_sb.bg_color = Color(0.02, 0.03, 0.025, 0.64)
	w_sb.border_color = Color(0.62, 0.85, 0.69, 0.25)
	w_sb.set_border_width_all(1)
	w_sb.content_margin_left = 18
	w_sb.content_margin_right = 18
	w_sb.content_margin_top = 8
	w_sb.content_margin_bottom = 8
	walkie_panel.add_theme_stylebox_override("panel", w_sb)
	walkie_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	walkie_box.add_child(walkie_panel)

	var wp_v := VBoxContainer.new()
	wp_v.add_theme_constant_override("separation", 5)
	wp_v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	walkie_panel.add_child(wp_v)

	walkie_speaker_lbl = Label.new()
	walkie_speaker_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_style_shadow_label(walkie_speaker_lbl, 11, Color(0.62, 0.85, 0.69, 0.92))
	wp_v.add_child(walkie_speaker_lbl)

	walkie_line_lbl = Label.new()
	walkie_line_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	walkie_line_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD
	_style_shadow_label(walkie_line_lbl, 15, Color(0.95, 0.94, 0.89, 0.98))
	wp_v.add_child(walkie_line_lbl)

	walkie_choices_row = HBoxContainer.new()
	walkie_choices_row.alignment = BoxContainer.ALIGNMENT_CENTER
	walkie_choices_row.add_theme_constant_override("separation", 10)
	walkie_choices_row.visible = false
	wp_v.add_child(walkie_choices_row)

	# ---- 弹窗 1：原版 1999 铁皮电表箱特写核验（MeterInspectModal 还原） ----
	_build_meter_modal()

	# ---- 弹窗 2：原版 1999 泛黄旧作业纸老周笔记（StoryNoteModal 还原） ----
	_build_note_modal()

	# ---- 弹窗 3：原版 1999 木夹板（铅印守则 / 本层台账 / 老周笔记 三页签） ----
	_build_clipboard_modal()

	# ---- 弹窗 4：Esc 暂停菜单（接入异常档案/系统设置/音画快捷与选层调试） ----
	_build_pause_modal()

	# ---- 弹窗 5：死亡复盘 / 三结局结算 / 过层封存 ----
	_build_overlay_modal()

func _build_meter_modal() -> void:
	meter_modal = PanelContainer.new()
	meter_modal.add_theme_stylebox_override("panel", _make_style(Color(0.039, 0.067, 0.051, 0.97), Color(0.302, 0.380, 0.325, 0.95), 2, 0, 0))
	meter_modal.set_anchors_preset(Control.PRESET_CENTER)
	meter_modal.offset_left = -340
	meter_modal.offset_right = 340
	meter_modal.offset_top = -270
	meter_modal.offset_bottom = 270
	meter_modal.visible = false
	hud_root.add_child(meter_modal)

	var root_v := VBoxContainer.new()
	root_v.add_theme_constant_override("separation", 0)
	meter_modal.add_child(root_v)

	# 铁皮箱顶栏
	var hdr := PanelContainer.new()
	hdr.add_theme_stylebox_override("panel", _make_style(Color(0.067, 0.110, 0.082, 1.0), Color(0.302, 0.380, 0.325, 0.50), 1, 18, 12))
	root_v.add_child(hdr)
	var hdr_row := HBoxContainer.new()
	hdr.add_child(hdr_row)
	var hdr_l := VBoxContainer.new()
	hdr_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hdr_l.add_theme_constant_override("separation", 2)
	hdr_row.add_child(hdr_l)
	meter_eyebrow_lbl = Label.new()
	meter_eyebrow_lbl.text = "城南供电所 · 1F 集中铁皮电表箱"
	meter_eyebrow_lbl.add_theme_font_size_override("font_size", 11)
	meter_eyebrow_lbl.add_theme_color_override("font_color", Color(0.886, 0.722, 0.341))
	hdr_l.add_child(meter_eyebrow_lbl)
	meter_title_lbl = Label.new()
	meter_title_lbl.text = "电表箱核对"
	meter_title_lbl.add_theme_font_size_override("font_size", 18)
	meter_title_lbl.add_theme_color_override("font_color", Color(0.95, 0.92, 0.83))
	hdr_l.add_child(meter_title_lbl)
	var btn_x := Button.new()
	btn_x.text = "✕ [Esc]"
	btn_x.focus_mode = Control.FOCUS_NONE
	btn_x.add_theme_stylebox_override("normal", _make_style(Color(0.043, 0.075, 0.055, 1.0), Color(0.345, 0.502, 0.376, 0.55), 1, 10, 6))
	btn_x.pressed.connect(_close_modal)
	hdr_row.add_child(btn_x)

	# 主体区
	var body_pad := MarginContainer.new()
	body_pad.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body_pad.add_theme_constant_override("margin_left", 18)
	body_pad.add_theme_constant_override("margin_right", 18)
	body_pad.add_theme_constant_override("margin_top", 14)
	body_pad.add_theme_constant_override("margin_bottom", 14)
	root_v.add_child(body_pad)

	var bv := VBoxContainer.new()
	bv.add_theme_constant_override("separation", 10)
	body_pad.add_child(bv)

	# 2×2 四户机械电表盘
	meter_dials_grid = GridContainer.new()
	meter_dials_grid.columns = 2
	meter_dials_grid.add_theme_constant_override("h_separation", 10)
	meter_dials_grid.add_theme_constant_override("v_separation", 10)
	bv.add_child(meter_dials_grid)
	meter_dial_cards.clear()
	for _i in range(4):
		var card := MeterDialCardControl.new()
		meter_dials_grid.add_child(card)
		meter_dial_cards.append(card)

	# 箱门内侧红笔字/第五条提示红框
	meter_door_note_box = PanelContainer.new()
	meter_door_note_box.add_theme_stylebox_override("panel", _make_style(Color(0.118, 0.039, 0.035, 1.0), Color(0.710, 0.165, 0.141, 0.82), 1, 12, 8))
	meter_door_note_box.visible = false
	bv.add_child(meter_door_note_box)
	meter_door_note_lbl = Label.new()
	meter_door_note_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD
	meter_door_note_lbl.add_theme_font_size_override("font_size", 12)
	meter_door_note_lbl.add_theme_color_override("font_color", Color(0.953, 0.710, 0.675))
	meter_door_note_box.add_child(meter_door_note_lbl)

	# 现场观察线索
	meter_hint_lbl = Label.new()
	meter_hint_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD
	meter_hint_lbl.add_theme_font_size_override("font_size", 12)
	meter_hint_lbl.add_theme_color_override("font_color", Color(0.714, 0.769, 0.686))
	bv.add_child(meter_hint_lbl)

	# 底部操作区：待判定态
	meter_action_normal_box = HBoxContainer.new()
	meter_action_normal_box.add_theme_constant_override("separation", 10)
	bv.add_child(meter_action_normal_box)
	var btn_sign := Button.new()
	btn_sign.text = "[E] 正常 · 签字画勾"
	btn_sign.focus_mode = Control.FOCUS_NONE
	btn_sign.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	btn_sign.add_theme_stylebox_override("normal", _make_style(Color(0.102, 0.200, 0.133), Color(0.424, 0.659, 0.475), 1, 12, 10))
	btn_sign.add_theme_stylebox_override("hover", _make_style(Color(0.141, 0.286, 0.188), Color(0.55, 0.82, 0.60), 1, 12, 10))
	btn_sign.add_theme_color_override("font_color", Color(0.93, 0.97, 0.92))
	btn_sign.pressed.connect(func() -> void: _on_meter_sign_pressed())
	meter_action_normal_box.add_child(btn_sign)
	var btn_flag := Button.new()
	btn_flag.text = "[Q] 发现异常 · 拒绝签字"
	btn_flag.focus_mode = Control.FOCUS_NONE
	btn_flag.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	btn_flag.add_theme_stylebox_override("normal", _make_style(Color(0.349, 0.082, 0.071), Color(0.851, 0.255, 0.212), 1, 12, 10))
	btn_flag.add_theme_stylebox_override("hover", _make_style(Color(0.478, 0.110, 0.094), Color(0.98, 0.36, 0.30), 1, 12, 10))
	btn_flag.add_theme_color_override("font_color", Color(1.0, 0.93, 0.91))
	btn_flag.pressed.connect(func() -> void: _submit_meter_decision("flag"))
	meter_action_normal_box.add_child(btn_flag)

	# 底部操作区：7F 全楼总表签字二次确认态
	meter_action_confirm_box = VBoxContainer.new()
	meter_action_confirm_box.add_theme_constant_override("separation", 8)
	meter_action_confirm_box.visible = false
	bv.add_child(meter_action_confirm_box)
	var cf_warn := PanelContainer.new()
	cf_warn.add_theme_stylebox_override("panel", _make_style(Color(0.141, 0.035, 0.031, 1.0), Color(0.851, 0.255, 0.212, 0.92), 1, 12, 8))
	meter_action_confirm_box.add_child(cf_warn)
	meter_confirm_warn_lbl = Label.new()
	meter_confirm_warn_lbl.text = "⚠ 这是四〇四的销户签字。落笔就收不回了。"
	meter_confirm_warn_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD
	meter_confirm_warn_lbl.add_theme_font_size_override("font_size", 12)
	meter_confirm_warn_lbl.add_theme_color_override("font_color", Color(1.0, 0.85, 0.83))
	cf_warn.add_child(meter_confirm_warn_lbl)
	var cf_row := HBoxContainer.new()
	cf_row.add_theme_constant_override("separation", 10)
	meter_action_confirm_box.add_child(cf_row)
	var btn_cf_yes := Button.new()
	btn_cf_yes.text = "[E] 落笔签字（无法收回）"
	btn_cf_yes.focus_mode = Control.FOCUS_NONE
	btn_cf_yes.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	btn_cf_yes.add_theme_stylebox_override("normal", _make_style(Color(0.561, 0.094, 0.071), Color(0.937, 0.290, 0.247), 1, 12, 10))
	btn_cf_yes.add_theme_color_override("font_color", Color(1.0, 0.95, 0.94))
	btn_cf_yes.pressed.connect(func() -> void: _submit_meter_decision("sign"))
	cf_row.add_child(btn_cf_yes)
	var btn_cf_no := Button.new()
	btn_cf_no.text = "[Q] 放下笔"
	btn_cf_no.focus_mode = Control.FOCUS_NONE
	btn_cf_no.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	btn_cf_no.add_theme_stylebox_override("normal", _make_style(Color(0.075, 0.141, 0.098), Color(0.424, 0.659, 0.475), 1, 12, 10))
	btn_cf_no.add_theme_color_override("font_color", Color(0.90, 0.95, 0.89))
	btn_cf_no.pressed.connect(func() -> void:
		_meter_confirming_sign = false
		_sync_meter_action_boxes()
	)
	cf_row.add_child(btn_cf_no)

	# 底部操作区：已核验态（允许回看）
	meter_action_resolved_box = HBoxContainer.new()
	meter_action_resolved_box.add_theme_constant_override("separation", 10)
	meter_action_resolved_box.visible = false
	bv.add_child(meter_action_resolved_box)
	meter_resolved_lbl = Label.new()
	meter_resolved_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	meter_resolved_lbl.add_theme_font_size_override("font_size", 12)
	meter_resolved_lbl.add_theme_color_override("font_color", Color(0.620, 0.831, 0.651))
	meter_action_resolved_box.add_child(meter_resolved_lbl)
	var btn_res_close := Button.new()
	btn_res_close.text = "合上箱门 [Esc]"
	btn_res_close.focus_mode = Control.FOCUS_NONE
	btn_res_close.add_theme_stylebox_override("normal", _make_style(Color(0.08, 0.14, 0.10), Color(0.886, 0.722, 0.341, 0.75), 1, 14, 8))
	btn_res_close.pressed.connect(_close_modal)
	meter_action_resolved_box.add_child(btn_res_close)

func _build_note_modal() -> void:
	note_modal = PanelContainer.new()
	note_modal.add_theme_stylebox_override("panel", _make_style(Color(0.855, 0.808, 0.667, 0.98), Color(0.231, 0.176, 0.110, 1.0), 3, 24, 16))
	note_modal.set_anchors_preset(Control.PRESET_CENTER)
	note_modal.offset_left = -332
	note_modal.offset_right = 332
	note_modal.offset_top = -282
	note_modal.offset_bottom = 282
	note_modal.visible = false
	hud_root.add_child(note_modal)

	var nv := VBoxContainer.new()
	nv.add_theme_constant_override("separation", 7)
	note_modal.add_child(nv)

	var top_row := HBoxContainer.new()
	nv.add_child(top_row)
	note_meta_lbl = Label.new()
	note_meta_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	note_meta_lbl.add_theme_font_size_override("font_size", 12)
	note_meta_lbl.add_theme_color_override("font_color", Color(0.427, 0.361, 0.231))
	top_row.add_child(note_meta_lbl)
	var n_x := Button.new()
	n_x.text = "✕"
	n_x.focus_mode = Control.FOCUS_NONE
	n_x.add_theme_stylebox_override("normal", _make_style(Color(0.79, 0.74, 0.58), Color(0.43, 0.36, 0.23, 0.65), 1, 10, 4))
	n_x.add_theme_color_override("font_color", Color(0.17, 0.14, 0.08))
	n_x.pressed.connect(_close_note_modal)
	top_row.add_child(n_x)

	note_title_lbl = Label.new()
	note_title_lbl.add_theme_font_size_override("font_size", 20)
	note_title_lbl.add_theme_color_override("font_color", Color(0.133, 0.098, 0.055))
	nv.add_child(note_title_lbl)

	var sep1 := ColorRect.new()
	sep1.custom_minimum_size = Vector2(0, 1)
	sep1.color = Color(0.235, 0.196, 0.118, 0.38)
	nv.add_child(sep1)

	note_body_lbl = RichTextLabel.new()
	note_body_lbl.bbcode_enabled = true
	note_body_lbl.size_flags_vertical = Control.SIZE_EXPAND_FILL
	note_body_lbl.add_theme_font_size_override("normal_font_size", 14)
	note_body_lbl.add_theme_color_override("default_color", Color(0.176, 0.141, 0.090))
	nv.add_child(note_body_lbl)

	var sep2 := ColorRect.new()
	sep2.custom_minimum_size = Vector2(0, 1)
	sep2.color = Color(0.361, 0.306, 0.196, 0.42)
	nv.add_child(sep2)

	note_margin_lbl = Label.new()
	note_margin_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD
	note_margin_lbl.add_theme_font_size_override("font_size", 13)
	note_margin_lbl.add_theme_color_override("font_color", Color(0.659, 0.153, 0.122))
	nv.add_child(note_margin_lbl)

	var foot := HBoxContainer.new()
	nv.add_child(foot)
	note_footer_lbl = Label.new()
	note_footer_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	note_footer_lbl.add_theme_font_size_override("font_size", 12)
	note_footer_lbl.add_theme_color_override("font_color", Color(0.369, 0.314, 0.204))
	foot.add_child(note_footer_lbl)
	var btn_close_n := Button.new()
	btn_close_n.text = "收入档案 [E / Esc]"
	btn_close_n.focus_mode = Control.FOCUS_NONE
	btn_close_n.add_theme_stylebox_override("normal", _make_style(Color(0.76, 0.70, 0.54), Color(0.42, 0.34, 0.22), 1, 16, 7))
	btn_close_n.add_theme_stylebox_override("hover", _make_style(Color(0.72, 0.62, 0.48), Color(0.66, 0.15, 0.12), 1, 16, 7))
	btn_close_n.add_theme_color_override("font_color", Color(0.16, 0.12, 0.08))
	btn_close_n.pressed.connect(_close_note_modal)
	foot.add_child(btn_close_n)

func _build_clipboard_modal() -> void:
	# 外层胡桃木夹板框
	rules_modal = PanelContainer.new()
	rules_modal.add_theme_stylebox_override("panel", _make_style(Color(0.282, 0.216, 0.129, 0.98), Color(0.145, 0.106, 0.063, 1.0), 3, 14, 12))
	rules_modal.set_anchors_preset(Control.PRESET_CENTER)
	rules_modal.offset_left = -400
	rules_modal.offset_right = 400
	rules_modal.offset_top = -310
	rules_modal.offset_bottom = 310
	rules_modal.visible = false
	hud_root.add_child(rules_modal)

	var board_v := VBoxContainer.new()
	board_v.add_theme_constant_override("separation", 6)
	rules_modal.add_child(board_v)

	# 顶部拉丝冷钢弹簧夹装饰条
	var clip_center := HBoxContainer.new()
	clip_center.alignment = BoxContainer.ALIGNMENT_CENTER
	board_v.add_child(clip_center)
	var clip_bar := PanelContainer.new()
	clip_bar.custom_minimum_size = Vector2(150.0, 14.0)
	clip_bar.add_theme_stylebox_override("panel", _make_style(Color(0.55, 0.58, 0.59, 1.0), Color(0.18, 0.20, 0.21, 1.0), 1, 0, 0))
	clip_center.add_child(clip_bar)

	# 内层 1999 泛黄铅印纸张
	var paper := PanelContainer.new()
	paper.size_flags_vertical = Control.SIZE_EXPAND_FILL
	paper.add_theme_stylebox_override("panel", _make_style(Color(0.847, 0.800, 0.659, 1.0), Color(0.431, 0.361, 0.231, 0.78), 1, 22, 16))
	board_v.add_child(paper)

	var rv := VBoxContainer.new()
	rv.add_theme_constant_override("separation", 8)
	paper.add_child(rv)

	# 顶眉标题与关闭按钮
	var top_r := HBoxContainer.new()
	rv.add_child(top_r)
	var hdr_c := VBoxContainer.new()
	hdr_c.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hdr_c.add_theme_constant_override("separation", 2)
	top_r.add_child(hdr_c)

	var rt := Label.new()
	rt.text = "供电所夜间抄表与巡楼守则"
	rt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	rt.add_theme_font_size_override("font_size", 20)
	rt.add_theme_color_override("font_color", Color(0.141, 0.110, 0.067))
	hdr_c.add_child(rt)

	rules_header_sub_lbl = Label.new()
	rules_header_sub_lbl.text = "城南供电所 · 一九九九年十一月铅印本 · 供南字第 044 号"
	rules_header_sub_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	rules_header_sub_lbl.add_theme_font_size_override("font_size", 11)
	rules_header_sub_lbl.add_theme_color_override("font_color", Color(0.361, 0.314, 0.212))
	hdr_c.add_child(rules_header_sub_lbl)

	rules_header_warn_lbl = Label.new()
	rules_header_warn_lbl.text = "本楼于一九九九年中元节后封闭待拆，住户已迁空。夜间作业务必遵守铅印守则。天亮前，于销户单上签字。"
	rules_header_warn_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	rules_header_warn_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD
	rules_header_warn_lbl.add_theme_font_size_override("font_size", 11)
	rules_header_warn_lbl.add_theme_color_override("font_color", Color(0.659, 0.153, 0.122))
	hdr_c.add_child(rules_header_warn_lbl)

	# 三页签切换条（铅印守则 / 本层抄表台账 / 已拾老周笔记）
	var tab_row := HBoxContainer.new()
	tab_row.add_theme_constant_override("separation", 8)
	rv.add_child(tab_row)
	rules_tab_btns.clear()
	var tab_titles := ["铅印守则（6条）", "本层抄表台账", "已拾老周笔记"]
	for i in range(tab_titles.size()):
		var tb := Button.new()
		tb.text = tab_titles[i]
		tb.focus_mode = Control.FOCUS_NONE
		tb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var idx_i: int = i
		tb.pressed.connect(func() -> void: _switch_clipboard_tab(idx_i))
		tab_row.add_child(tb)
		rules_tab_btns.append(tb)

	# 页 0：铅印守则 + 老周红笔 / 小蒋蓝笔批注
	rules_page_rules = RichTextLabel.new()
	rules_page_rules.bbcode_enabled = true
	rules_page_rules.size_flags_vertical = Control.SIZE_EXPAND_FILL
	rules_page_rules.add_theme_font_size_override("normal_font_size", 13)
	rules_page_rules.add_theme_color_override("default_color", Color(0.18, 0.14, 0.09))
	rv.add_child(rules_page_rules)

	# 页 1：当班本层台账
	rules_page_ledger = RichTextLabel.new()
	rules_page_ledger.bbcode_enabled = true
	rules_page_ledger.size_flags_vertical = Control.SIZE_EXPAND_FILL
	rules_page_ledger.add_theme_font_size_override("normal_font_size", 13)
	rules_page_ledger.add_theme_color_override("default_color", Color(0.18, 0.14, 0.09))
	rules_page_ledger.visible = false
	rv.add_child(rules_page_ledger)

	# 页 2：已拾取老周笔记重读
	rules_page_notes_box = VBoxContainer.new()
	rules_page_notes_box.size_flags_vertical = Control.SIZE_EXPAND_FILL
	rules_page_notes_box.add_theme_constant_override("separation", 8)
	rules_page_notes_box.visible = false
	rv.add_child(rules_page_notes_box)

	rules_notes_btn_row = HBoxContainer.new()
	rules_notes_btn_row.add_theme_constant_override("separation", 6)
	rules_page_notes_box.add_child(rules_notes_btn_row)

	rules_notes_reader = RichTextLabel.new()
	rules_notes_reader.bbcode_enabled = true
	rules_notes_reader.size_flags_vertical = Control.SIZE_EXPAND_FILL
	rules_notes_reader.add_theme_font_size_override("normal_font_size", 13)
	rules_notes_reader.add_theme_color_override("default_color", Color(0.18, 0.14, 0.09))
	rules_page_notes_box.add_child(rules_notes_reader)

	# 底栏：老周夹板注记 + 操作速查 + 关闭钮
	var sep_f := ColorRect.new()
	sep_f.custom_minimum_size = Vector2(0, 1)
	sep_f.color = Color(0.235, 0.196, 0.118, 0.30)
	rv.add_child(sep_f)

	var foot_row := HBoxContainer.new()
	foot_row.add_theme_constant_override("separation", 10)
	rv.add_child(foot_row)

	rules_footer_lbl = Label.new()
	rules_footer_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	rules_footer_lbl.text = "夹板是昨天清晨在供电所台阶上捡到的，上面多了老周的红字。何所长说：照着上面写的做，别自己拿主意。"
	rules_footer_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD
	rules_footer_lbl.add_theme_font_size_override("font_size", 11)
	rules_footer_lbl.add_theme_color_override("font_color", Color(0.365, 0.318, 0.212))
	foot_row.add_child(rules_footer_lbl)

	var btn_close_r := Button.new()
	btn_close_r.text = "放下夹板 [Tab / Esc]"
	btn_close_r.focus_mode = Control.FOCUS_NONE
	btn_close_r.add_theme_stylebox_override("normal", _make_style(Color(0.75, 0.69, 0.53), Color(0.42, 0.34, 0.22), 1, 14, 7))
	btn_close_r.add_theme_stylebox_override("hover", _make_style(Color(0.70, 0.60, 0.46), Color(0.66, 0.15, 0.12), 1, 14, 7))
	btn_close_r.add_theme_color_override("font_color", Color(0.16, 0.12, 0.08))
	btn_close_r.pressed.connect(_close_modal)
	foot_row.add_child(btn_close_r)

func _build_pause_modal() -> void:
	pause_modal = PanelContainer.new()
	pause_modal.add_theme_stylebox_override("panel", _make_style(Color(0.035, 0.059, 0.043, 0.96), Color(0.345, 0.502, 0.376, 0.55), 2, 22, 18))
	pause_modal.set_anchors_preset(Control.PRESET_CENTER)
	pause_modal.offset_left = -225
	pause_modal.offset_right = 225
	pause_modal.offset_top = -275
	pause_modal.offset_bottom = 275
	pause_modal.visible = false
	hud_root.add_child(pause_modal)

	var pv := VBoxContainer.new()
	pv.add_theme_constant_override("separation", 8)
	pause_modal.add_child(pv)

	pause_title_lbl = Label.new()
	pause_title_lbl.text = "巡楼暂停 · 1F"
	pause_title_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	pause_title_lbl.add_theme_font_size_override("font_size", 20)
	pause_title_lbl.add_theme_color_override("font_color", Color(0.941, 0.910, 0.816))
	pv.add_child(pause_title_lbl)

	pause_sub_lbl = Label.new()
	pause_sub_lbl.text = "1F · 查表 0/4"
	pause_sub_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	pause_sub_lbl.add_theme_font_size_override("font_size", 11)
	pause_sub_lbl.add_theme_color_override("font_color", Color(0.553, 0.616, 0.533))
	pv.add_child(pause_sub_lbl)

	# 快捷音画开关行
	var q_row := HBoxContainer.new()
	q_row.add_theme_constant_override("separation", 6)
	pv.add_child(q_row)
	pause_flash_btn = Button.new()
	pause_flash_btn.text = "手电开"
	pause_flash_btn.focus_mode = Control.FOCUS_NONE
	pause_flash_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pause_flash_btn.pressed.connect(func() -> void:
		if player != null and battery_pct > 0.5:
			player.flashlight_on = not player.flashlight_on
			player.set_role_visuals(false, false)
			_update_pause_quick_buttons()
	)
	q_row.add_child(pause_flash_btn)

	pause_amb_btn = Button.new()
	pause_amb_btn.text = "环境音开"
	pause_amb_btn.focus_mode = Control.FOCUS_NONE
	pause_amb_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pause_amb_btn.pressed.connect(func() -> void:
		var s: Dictionary = ArchiveStore.get_settings()
		s["ambient_enabled"] = not bool(s.get("ambient_enabled", true))
		ArchiveStore.save_settings(s)
		_update_pause_quick_buttons()
	)
	q_row.add_child(pause_amb_btn)

	pause_mute_btn = Button.new()
	pause_mute_btn.text = "音效开"
	pause_mute_btn.focus_mode = Control.FOCUS_NONE
	pause_mute_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pause_mute_btn.pressed.connect(func() -> void:
		var s: Dictionary = ArchiveStore.get_settings()
		s["muted"] = not bool(s.get("muted", false))
		ArchiveStore.save_settings(s)
		_update_pause_quick_buttons()
	)
	q_row.add_child(pause_mute_btn)

	var btn_resume := Button.new()
	btn_resume.text = "继续巡楼  [Esc]"
	btn_resume.focus_mode = Control.FOCUS_NONE
	btn_resume.add_theme_stylebox_override("normal", _make_style(Color(0.55, 0.14, 0.12, 0.92), Color(0.85, 0.25, 0.21), 1, 12, 9))
	btn_resume.add_theme_stylebox_override("hover", _make_style(Color(0.70, 0.17, 0.14, 0.96), Color(0.98, 0.34, 0.28), 1, 12, 9))
	btn_resume.add_theme_color_override("font_color", Color(1.0, 0.95, 0.92))
	btn_resume.pressed.connect(func() -> void:
		_close_modal()
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	)
	pv.add_child(btn_resume)

	var btn_rules := Button.new()
	btn_rules.text = "抄表守则夹板  [Tab]"
	btn_rules.focus_mode = Control.FOCUS_NONE
	btn_rules.add_theme_stylebox_override("normal", _make_style(Color(0.082, 0.110, 0.071), Color(0.886, 0.722, 0.341, 0.55), 1, 12, 8))
	btn_rules.pressed.connect(func() -> void:
		_open_clipboard_modal(0)
	)
	pv.add_child(btn_rules)

	var btn_archive := Button.new()
	btn_archive.text = "异常档案"
	btn_archive.focus_mode = Control.FOCUS_NONE
	btn_archive.add_theme_stylebox_override("normal", _make_style(Color(0.071, 0.118, 0.086), Color(0.345, 0.502, 0.376, 0.52), 1, 12, 8))
	btn_archive.pressed.connect(func() -> void:
		pause_modal.visible = false
		modal_open = "external"
		open_archive_requested.emit()
	)
	pv.add_child(btn_archive)

	var btn_settings := Button.new()
	btn_settings.text = "系统设置"
	btn_settings.focus_mode = Control.FOCUS_NONE
	btn_settings.add_theme_stylebox_override("normal", _make_style(Color(0.071, 0.118, 0.086), Color(0.345, 0.502, 0.376, 0.52), 1, 12, 8))
	btn_settings.pressed.connect(func() -> void:
		pause_modal.visible = false
		modal_open = "external"
		open_settings_requested.emit()
	)
	pv.add_child(btn_settings)

	pause_pixel_btn = Button.new()
	pause_pixel_btn.text = "切换画质  [F2] · Forward+ 高清"
	pause_pixel_btn.focus_mode = Control.FOCUS_NONE
	pause_pixel_btn.pressed.connect(func() -> void:
		if player != null:
			player.pixel_mode = not player.pixel_mode
			var s: Dictionary = ArchiveStore.get_settings()
			s["pixel_mode"] = player.pixel_mode
			ArchiveStore.save_settings(s)
			player.pixel_mode_toggled.emit(player.pixel_mode)
			_update_pause_quick_buttons()
	)
	pv.add_child(pause_pixel_btn)

	pause_tutorial_btn = Button.new()
	pause_tutorial_btn.text = "跳过新手引导"
	pause_tutorial_btn.focus_mode = Control.FOCUS_NONE
	pause_tutorial_btn.pressed.connect(func() -> void:
		if tutorial_active:
			_close_modal()
			_complete_tutorial_seamlessly(true)
			Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
		else:
			start_tutorial()
			Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	)
	pv.add_child(pause_tutorial_btn)

	var dbg_lbl := Label.new()
	dbg_lbl.text = "录像带选层调试 (1F–7F)"
	dbg_lbl.add_theme_font_size_override("font_size", 11)
	dbg_lbl.add_theme_color_override("font_color", Color(0.62, 0.65, 0.58))
	pv.add_child(dbg_lbl)

	var floor_row := HBoxContainer.new()
	floor_row.add_theme_constant_override("separation", 4)
	pv.add_child(floor_row)
	for f in range(1, 8):
		var fb := Button.new()
		fb.text = "%dF" % f
		fb.focus_mode = Control.FOCUS_NONE
		fb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var floor_i: int = f
		fb.pressed.connect(func() -> void: start_floor(floor_i, true, true))
		floor_row.add_child(fb)

	var btn_home := Button.new()
	btn_home.text = "返回标题封面"
	btn_home.focus_mode = Control.FOCUS_NONE
	btn_home.add_theme_stylebox_override("normal", _make_accent_style(Color(0.14, 0.05, 0.05, 0.92), Color(0.84, 0.22, 0.18), 2))
	btn_home.pressed.connect(func() -> void:
		set_active(false)
		return_to_title_requested.emit()
	)
	pv.add_child(btn_home)

	var hint_kb := Label.new()
	hint_kb.text = "WASD 移动 · Shift 跑 · E 交互 · R 敲门 · F 手电 · Space 跺脚/屏息 · 1/2/3 对讲 · Tab 夹板"
	hint_kb.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hint_kb.autowrap_mode = TextServer.AUTOWRAP_WORD
	hint_kb.add_theme_font_size_override("font_size", 10)
	hint_kb.add_theme_color_override("font_color", Color(0.55, 0.62, 0.53))
	pv.add_child(hint_kb)

func _build_overlay_modal() -> void:
	overlay_modal = PanelContainer.new()
	overlay_modal.add_theme_stylebox_override("panel", _make_style(Color(0.051, 0.016, 0.016, 0.97), Color(0.851, 0.220, 0.180, 0.88), 2, 24, 20))
	overlay_modal.set_anchors_preset(Control.PRESET_CENTER)
	overlay_modal.offset_left = -310
	overlay_modal.offset_right = 310
	overlay_modal.offset_top = -285
	overlay_modal.offset_bottom = 285
	overlay_modal.visible = false
	hud_root.add_child(overlay_modal)

	var ov := VBoxContainer.new()
	ov.add_theme_constant_override("separation", 10)
	overlay_modal.add_child(ov)

	overlay_badge_lbl = Label.new()
	overlay_badge_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	overlay_badge_lbl.add_theme_font_size_override("font_size", 11)
	ov.add_child(overlay_badge_lbl)

	overlay_title_lbl = Label.new()
	overlay_title_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	overlay_title_lbl.add_theme_font_size_override("font_size", 26)
	ov.add_child(overlay_title_lbl)

	overlay_body_lbl = RichTextLabel.new()
	overlay_body_lbl.bbcode_enabled = true
	overlay_body_lbl.size_flags_vertical = Control.SIZE_EXPAND_FILL
	overlay_body_lbl.add_theme_font_size_override("normal_font_size", 13)
	ov.add_child(overlay_body_lbl)

	# 守则复盘盒（死亡弹窗） / NORMAL_ENDING_HINT 线索盒（普通结局）
	overlay_extra_box = PanelContainer.new()
	overlay_extra_box.visible = false
	ov.add_child(overlay_extra_box)
	overlay_extra_lbl = RichTextLabel.new()
	overlay_extra_lbl.bbcode_enabled = true
	overlay_extra_lbl.fit_content = true
	overlay_extra_lbl.scroll_active = false
	overlay_extra_lbl.add_theme_font_size_override("normal_font_size", 12)
	overlay_extra_box.add_child(overlay_extra_lbl)

	overlay_stats_lbl = Label.new()
	overlay_stats_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	overlay_stats_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD
	overlay_stats_lbl.add_theme_font_size_override("font_size", 12)
	overlay_stats_lbl.visible = false
	ov.add_child(overlay_stats_lbl)

	var ob := HBoxContainer.new()
	ob.add_theme_constant_override("separation", 8)
	ov.add_child(ob)
	overlay_btn_primary = Button.new()
	overlay_btn_primary.focus_mode = Control.FOCUS_NONE
	overlay_btn_primary.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ob.add_child(overlay_btn_primary)

	overlay_btn_mid = Button.new()
	overlay_btn_mid.focus_mode = Control.FOCUS_NONE
	overlay_btn_mid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	overlay_btn_mid.visible = false
	ob.add_child(overlay_btn_mid)

	overlay_btn_secondary = Button.new()
	overlay_btn_secondary.focus_mode = Control.FOCUS_NONE
	overlay_btn_secondary.text = "返回标题"
	overlay_btn_secondary.pressed.connect(func() -> void:
		set_active(false)
		return_to_title_requested.emit()
	)
	ob.add_child(overlay_btn_secondary)

func _update_pause_quick_buttons() -> void:
	if pause_pixel_btn != null and player != null:
		pause_pixel_btn.text = "切换画质  [F2] · 540p 复古像素" if player.pixel_mode else "切换画质  [F2] · Forward+ 高清"
	if pause_tutorial_btn != null:
		pause_tutorial_btn.text = "跳过新手引导" if tutorial_active else "重温 1F 新手引导"
	if pause_flash_btn != null and player != null:
		pause_flash_btn.text = "手电开" if player.flashlight_on else "手电关"
	var s: Dictionary = ArchiveStore.get_settings()
	if pause_amb_btn != null:
		pause_amb_btn.text = "环境音开" if bool(s.get("ambient_enabled", true)) else "环境音关"
	if pause_mute_btn != null:
		pause_mute_btn.text = "已静音" if bool(s.get("muted", false)) else "音效开"
	if pause_sub_lbl != null and floor_builder != null:
		var m_done: int = 0
		for rec in floor_builder.meters_by_id.values():
			if bool(rec["checked"]):
				m_done += 1
		var zone_name: String = String(floor_data.get("topologyTitle", "%dF" % current_floor))
		pause_sub_lbl.text = "%dF · %s · 查表 %d/%d" % [current_floor, zone_name, m_done, floor_builder.meters_by_id.size()]

func _apply_meta_to_clipboard_header() -> void:
	var meta: Dictionary = dataset.get("meta", {}) if typeof(dataset.get("meta", null)) == TYPE_DICTIONARY else {}
	if rules_header_sub_lbl != null:
		var ed: String = String(meta.get("edition", "城南供电所 · 一九九九年十一月铅印本"))
		var dn: String = String(meta.get("docNo", "供南字第 044 号"))
		rules_header_sub_lbl.text = "%s · %s" % [ed, dn]
	if rules_header_warn_lbl != null:
		rules_header_warn_lbl.text = String(meta.get("warning", "本楼于一九九九年中元节后封闭待拆，住户已迁空。夜间作业务必遵守铅印守则。天亮前，于销户单上签字。"))

func _open_clipboard_modal(tab_idx: int = 0) -> void:
	_hide_all_modals()
	_play_sfx("paper")
	modal_open = "rules"
	_populate_rules_text()
	_populate_ledger_text()
	_populate_clipboard_notes_tab()
	_switch_clipboard_tab(tab_idx)
	rules_modal.visible = true
	_obj_bright_timer = 5.0
	if player != null:
		player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func _switch_clipboard_tab(idx: int) -> void:
	rules_tab_idx = clampi(idx, 0, 2)
	rules_page_rules.visible = (rules_tab_idx == 0)
	rules_page_ledger.visible = (rules_tab_idx == 1)
	rules_page_notes_box.visible = (rules_tab_idx == 2)
	for i in range(rules_tab_btns.size()):
		var active_tab: bool = (i == rules_tab_idx)
		var bg := Color(0.28, 0.21, 0.13) if active_tab else Color(0.75, 0.69, 0.54)
		var bd := Color(0.66, 0.15, 0.12) if active_tab else Color(0.45, 0.37, 0.24, 0.7)
		var fg := Color(0.98, 0.93, 0.80) if active_tab else Color(0.22, 0.17, 0.10)
		rules_tab_btns[i].add_theme_stylebox_override("normal", _make_style(bg, bd, 1, 10, 6))
		rules_tab_btns[i].add_theme_stylebox_override("hover", _make_style(bg.lightened(0.06), Color(0.66, 0.15, 0.12), 1, 10, 6))
		rules_tab_btns[i].add_theme_color_override("font_color", fg)
		rules_tab_btns[i].add_theme_color_override("font_hover_color", fg)

func _populate_rules_text() -> void:
	if rules_page_rules == null:
		return
	rules_page_rules.clear()
	var has_hidden: bool = ArchiveStore.is_ending_unlocked("hidden")
	var hidden_line: String = String(dataset.get("hiddenEndingRule6Annotation", "（你的笔迹）别签。不管是谁让你签。"))

	for r in dataset.get("rules", []):
		var rid: int = int(r.get("id", 0))
		var tag: String = String(r.get("tag", "第%d条" % rid))
		var title: String = String(r.get("title", ""))
		var body: String = String(r.get("body", ""))
		var keys_txt: String = String(r.get("keys", ""))

		rules_page_rules.append_text("[color=#1d150b][b]%s【%s】[/b][/color]\n" % [tag, title])
		rules_page_rules.append_text("[color=#2d2417]　　%s[/color]\n" % body)
		if keys_txt != "":
			rules_page_rules.append_text("[color=#66583a]操作：%s[/color]\n" % keys_txt)
		var hw: Variant = r.get("handwrittenNote", null)
		if typeof(hw) == TYPE_DICTIONARY:
			var hwd: Dictionary = hw
			var is_red: bool = String(hwd.get("color", "red")) == "red"
			var c_hex: String = "#a8271f" if is_red else "#224488"
			var prefix: String = "【朱红手写】" if is_red else "【小蒋蓝笔】"
			var htext: String = String(hwd.get("text", ""))
			if is_red and htext.begins_with("老周红笔："):
				prefix = ""
			rules_page_rules.append_text("[color=%s][i]▎ %s%s[/i][/color]\n" % [c_hex, prefix, htext])
		if rid == 6 and has_hidden:
			rules_page_rules.append_text("[color=#a8271f][b][i]▎ %s[/i][/b][/color]\n" % hidden_line)
		rules_page_rules.append_text("[color=#7a6a4b]────────────────────────────────────────────────────────────[/color]\n")

func _populate_ledger_text() -> void:
	if rules_page_ledger == null or floor_builder == null:
		return
	rules_page_ledger.clear()

	var m_total: int = floor_builder.meters_by_id.size()
	var m_done: int = 0
	var m_flagged: int = 0
	for rec in floor_builder.meters_by_id.values():
		if bool(rec["checked"]):
			m_done += 1
			if String(rec.get("decision", "")) == "flag":
				m_flagged += 1

	var b_total: int = floor_builder.breakers_by_id.size()
	var b_done: int = 0
	for rec in floor_builder.breakers_by_id.values():
		if bool(rec["pulled"]):
			b_done += 1

	var topo: String = String(floor_data.get("topologyTitle", "%dF" % current_floor))
	var sec_i: int = int(floor(_floor_elapsed_sec))
	var clock_str: String = "%02d:%02d" % [sec_i / 60, sec_i % 60]
	var unlocked_cnt: int = ArchiveStore.get_unlocked_anomaly_ids().size()
	var total_arch_notes: int = ArchiveStore.get_collected_note_floors().size()

	rules_page_ledger.append_text("[color=#1e160c][b]当班抄表登记单 · %dF / 7F（%s）[/b][/color]   [color=#5c4e32]已巡 %s[/color]\n" % [current_floor, topo, clock_str])
	rules_page_ledger.append_text("[color=#6e5d3d]本周目笔记 %d/6 · 历史笔记 %d/6 · 异常档案 %d/12[/color]\n\n" % [collected_note_floors.size(), total_arch_notes, unlocked_cnt])

	var sec_nums := ["一", "二", "三", "四", "五"]
	var sec_idx: int = 0

	rules_page_ledger.append_text("[color=#1e160c][b]%s、本层电表箱核验进度（%d/%d%s）[/b][/color]\n" % [sec_nums[sec_idx], m_done, m_total, ("，已标异常 %d" % m_flagged) if m_flagged > 0 else ""])
	sec_idx += 1
	for mid in floor_builder.meters_by_id.keys():
		var rec: Dictionary = floor_builder.meters_by_id[mid]
		var md: Dictionary = rec["data"]
		var lbl: String = String(md.get("label", mid))
		if bool(rec["checked"]):
			if String(rec.get("decision", "")) == "flag":
				rules_page_ledger.append_text("  [color=#a8271f]✕ %s  ——  已红笔标记异常拒签[/color]\n" % lbl)
			else:
				rules_page_ledger.append_text("  [color=#235d32]✓ %s  ——  已核验签字画勾[/color]\n" % lbl)
		else:
			rules_page_ledger.append_text("  [color=#3b301d]□ %s  ——  待开箱核验[/color]\n" % lbl)

	if not floor_builder.keys_by_id.is_empty():
		rules_page_ledger.append_text("\n[color=#1e160c][b]%s、本层钥匙清单[/b][/color]\n" % sec_nums[sec_idx])
		sec_idx += 1
		for kid in floor_builder.keys_by_id.keys():
			var rec: Dictionary = floor_builder.keys_by_id[kid]
			var klbl: String = String(rec["data"].get("label", kid))
			if bool(rec["collected"]):
				rules_page_ledger.append_text("  [color=#235d32]✓ %s（已携身）[/color]\n" % klbl)
			else:
				rules_page_ledger.append_text("  [color=#4a3c24]□ %s（未寻获）[/color]\n" % klbl)

	if b_total > 0:
		rules_page_ledger.append_text("\n[color=#1e160c][b]%s、配电闸状态（%d/%d）[/b][/color]\n" % [sec_nums[sec_idx], b_done, b_total])
		sec_idx += 1
		var chain_d: Dictionary = floor_data.get("breakerChain", {}) if typeof(floor_data.get("breakerChain", null)) == TYPE_DICTIONARY else {}
		if bool(chain_d.get("isMultiBreaker", false)):
			rules_page_ledger.append_text("  [color=#a8271f]注意：本层双闸须按「先副后主」顺序拉合，错序将致跳闸断电！[/color]\n")
		for bid in floor_builder.breakers_by_id.keys():
			var rec: Dictionary = floor_builder.breakers_by_id[bid]
			var bd: Dictionary = rec["data"]
			var blbl: String = String(bd.get("label", bid))
			if bool(rec["pulled"]):
				rules_page_ledger.append_text("  [color=#235d32]✓ %s（已合闸）[/color]\n" % blbl)
			else:
				rules_page_ledger.append_text("  [color=#a8271f]□ %s（待拉闸）[/color]\n" % blbl)

	rules_page_ledger.append_text("\n[color=#1e160c][b]%s、本层线索与特殊核验[/b][/color]\n" % sec_nums[sec_idx])
	if not floor_builder.note_pickup.is_empty():
		var nd: Dictionary = floor_builder.note_pickup.get("data", {})
		if bool(floor_builder.note_pickup.get("collected", false)):
			rules_page_ledger.append_text("  [color=#235d32]✓ 老周笔记：%s（已收录）[/color]\n" % String(nd.get("title", "老周笔记")))
		else:
			rules_page_ledger.append_text("  [color=#4a3c24]□ 老周笔记：尚未拾取（线索位置：%s）[/color]\n" % String(nd.get("shortLabel", "本层屋内")))

	var b_unit: Variant = floor_data.get("blackoutTargetUnit", null)
	if b_unit != null and String(b_unit) != "":
		var u_lbl: String = _format_unit_label(String(b_unit), current_floor)
		if _blackout_verified:
			rules_page_ledger.append_text("  [color=#235d32]✓ 第五条停电核验：%s 已敲门应声通过[/color]\n" % u_lbl)
		else:
			rules_page_ledger.append_text("  [color=#a8271f]□ 第五条停电核验：开箱辨认红灯户号后前去 [R] 敲门三下[/color]\n")

	if bool(floor_data.get("hasForgedNotice", false)):
		rules_page_ledger.append_text("  [color=#a8271f]⚠ 第六条警示：本层墙面贴有盖黑色方印的伪造《补充通知》，切勿照办！[/color]\n")

	if m_done >= m_total and b_done >= b_total:
		var next_txt: String = "完成巡楼。" if current_floor >= 7 else ("进入 %dF。" % (current_floor + 1))
		rules_page_ledger.append_text("\n[color=#235d32][b]✓ 本层已清：全部任务已完成，准备%s[/b][/color]\n" % next_txt)

func _populate_clipboard_notes_tab() -> void:
	if rules_notes_btn_row == null or rules_notes_reader == null:
		return
	for ch in rules_notes_btn_row.get_children():
		ch.queue_free()

	var all_notes: Array = dataset.get("storyNotes", [])
	var first_available: int = -1
	for f in range(1, 7):
		var in_run: bool = collected_note_floors.has(f)
		var in_arch: bool = ArchiveStore.is_note_collected(f)
		var unlocked: bool = in_run or in_arch
		if unlocked and first_available < 0:
			first_available = f
		var nb := Button.new()
		nb.text = "%dF %s" % [f, "✓" if in_run else ("录" if in_arch else "—")]
		nb.focus_mode = Control.FOCUS_NONE
		nb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var bg := Color(0.68, 0.62, 0.46) if unlocked else Color(0.78, 0.74, 0.62, 0.6)
		nb.add_theme_stylebox_override("normal", _make_style(bg, Color(0.42, 0.34, 0.22), 1, 6, 5))
		nb.add_theme_color_override("font_color", Color(0.16, 0.12, 0.07) if unlocked else Color(0.48, 0.44, 0.35))
		var floor_i: int = f
		nb.pressed.connect(func() -> void:
			_selected_clipboard_note_floor = floor_i
			_render_clipboard_note_reader(floor_i)
		)
		rules_notes_btn_row.add_child(nb)

	if not (collected_note_floors.has(_selected_clipboard_note_floor) or ArchiveStore.is_note_collected(_selected_clipboard_note_floor)):
		if first_available > 0:
			_selected_clipboard_note_floor = first_available
		elif not all_notes.is_empty():
			_selected_clipboard_note_floor = 1
	_render_clipboard_note_reader(_selected_clipboard_note_floor)

func _render_clipboard_note_reader(floor_num: int) -> void:
	if rules_notes_reader == null:
		return
	rules_notes_reader.clear()
	var nspec: Dictionary = _get_story_note_by_floor(floor_num)
	var unlocked: bool = collected_note_floors.has(floor_num) or ArchiveStore.is_note_collected(floor_num)
	if nspec.is_empty():
		rules_notes_reader.append_text("[color=#5c4e32]未找到 %dF 笔记档案。[/color]" % floor_num)
		return
	if not unlocked:
		rules_notes_reader.append_text("[color=#4a3d27][b]%dF 老周笔记 · 尚未拾取[/b][/color]\n\n" % floor_num)
		rules_notes_reader.append_text("[color=#6e5d3e]线索位置提示：%s\n在 %dF 房间桌面细心搜寻泛黄作业纸即可收入档案。[/color]" % [String(nspec.get("shortLabel", "屋内桌边")), floor_num])
		return

	var run_badge: String = "（本周目已携身）" if collected_note_floors.has(floor_num) else "（仅历史档案留存，本周目尚未拾取）"
	rules_notes_reader.append_text("[color=#1d150b][b]%s[/b][/color]  [color=#6e5d3d]%s · %s[/color]\n" % [
		String(nspec.get("title", "老周笔记")),
		String(nspec.get("dateStamp", "")),
		run_badge
	])
	rules_notes_reader.append_text("[color=#7a6a4b]────────────────────────────────────────────────────────────[/color]\n")
	for p in nspec.get("paragraphs", []):
		rules_notes_reader.append_text("[color=#2b2114]　　%s[/color]\n\n" % String(p))
	var mn: String = String(nspec.get("marginNote", ""))
	if mn != "":
		rules_notes_reader.append_text("[color=#a8271f][i]%s[/i][/color]\n" % mn)

func _get_story_note_by_floor(floor_num: int) -> Dictionary:
	for n in dataset.get("storyNotes", []):
		if typeof(n) == TYPE_DICTIONARY and int((n as Dictionary).get("floor", 0)) == floor_num:
			return n as Dictionary
	var floors: Array = dataset.get("floors", [])
	if floor_num >= 1 and floor_num <= floors.size():
		var fd: Dictionary = floors[floor_num - 1]
		var sn: Variant = fd.get("storyNote", null)
		if typeof(sn) == TYPE_DICTIONARY:
			return sn as Dictionary
	return {}

func _get_rule_by_id(rule_id: int) -> Dictionary:
	for r in dataset.get("rules", []):
		if typeof(r) == TYPE_DICTIONARY and int((r as Dictionary).get("id", 0)) == rule_id:
			return r as Dictionary
	return {}

func _get_anomaly_by_id(anomaly_id: int) -> Dictionary:
	for a in dataset.get("anomalies", []):
		if typeof(a) == TYPE_DICTIONARY and int((a as Dictionary).get("id", 0)) == anomaly_id:
			return a as Dictionary
	return {}

func _format_unit_label(unit_suffix: String, floor_num: int) -> String:
	if unit_suffix == "404":
		return "404 室"
	return "%d%s 户" % [floor_num, unit_suffix]

func _hide_all_modals() -> void:
	if active_meter_id != "" and floor_builder != null and floor_builder.has_method("set_meter_door_open"):
		floor_builder.call("set_meter_door_open", active_meter_id, false)
	active_meter_id = ""
	_meter_confirming_sign = false
	modal_open = ""
	if meter_modal != null:
		meter_modal.visible = false
	if note_modal != null:
		note_modal.visible = false
	if rules_modal != null:
		rules_modal.visible = false
	if pause_modal != null:
		pause_modal.visible = false
	if overlay_modal != null:
		overlay_modal.visible = false

func _close_modal() -> void:
	_hide_all_modals()
	if player != null and active:
		player.input_enabled = (hiding_wardrobe_id == "")

func _close_note_modal() -> void:
	var closed_title: String = _last_opened_note_title
	_last_opened_note_title = ""
	_close_modal()
	if closed_title != "":
		var arch_cnt: int = ArchiveStore.get_collected_note_floors().size()
		show_toast("已收录「%s」（老周笔记 %d/6）。" % [closed_title, arch_cnt], 3.2)
		if not tutorial_active and current_floor >= 1 and current_floor <= 6:
			_queue_walkie_beat("note_%d" % current_floor, 0.8)

func _open_pause_modal() -> void:
	_hide_all_modals()
	modal_open = "pause"
	pause_title_lbl.text = "巡楼暂停 · %dF" % current_floor
	_update_pause_quick_buttons()
	pause_modal.visible = true
	if player != null:
		player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func _unhandled_input(event: InputEvent) -> void:
	if not active or not (event is InputEventKey) or not event.pressed or event.echo:
		return
	var kc: int = int(event.keycode)

	if modal_open == "jumpscare" or modal_open == "floor_collapse" or modal_open == "external":
		return

	if kc == KEY_TAB:
		if modal_open == "rules":
			_close_modal()
			get_viewport().set_input_as_handled()
		elif modal_open == "" or modal_open == "pause":
			_open_clipboard_modal(0)
			get_viewport().set_input_as_handled()
		return

	if modal_open == "pause":
		if kc == KEY_ESCAPE:
			_close_modal()
			get_viewport().set_input_as_handled()
		return

	if modal_open == "meter":
		if kc == KEY_E:
			_on_meter_sign_pressed()
			get_viewport().set_input_as_handled()
		elif kc == KEY_Q:
			if _meter_confirming_sign:
				_meter_confirming_sign = false
				_sync_meter_action_boxes()
			else:
				_submit_meter_decision("flag")
			get_viewport().set_input_as_handled()
		elif kc == KEY_ESCAPE:
			_close_modal()
			get_viewport().set_input_as_handled()
		return

	if modal_open == "note":
		if kc == KEY_E or kc == KEY_ESCAPE or kc == KEY_ENTER:
			_close_note_modal()
			get_viewport().set_input_as_handled()
		return

	if modal_open == "rules":
		if kc == KEY_ESCAPE:
			_close_modal()
			get_viewport().set_input_as_handled()
		elif kc == KEY_1:
			_switch_clipboard_tab(0)
			get_viewport().set_input_as_handled()
		elif kc == KEY_2:
			_switch_clipboard_tab(1)
			get_viewport().set_input_as_handled()
		elif kc == KEY_3:
			_switch_clipboard_tab(2)
			get_viewport().set_input_as_handled()
		return

	if modal_open != "":
		return

	if kc == KEY_ESCAPE:
		_open_pause_modal()
		get_viewport().set_input_as_handled()
		return

	# 非阻塞对讲机 [1][2][3] 回复（在末句播放中或等待期皆可即时按键）
	if _has_active_walkie_choices() and (kc == KEY_1 or kc == KEY_2 or kc == KEY_3):
		var chosen_key: String = str(kc - int(KEY_1) + 1)
		_select_walkie_choice(chosen_key)
		get_viewport().set_input_as_handled()
		return

	if kc == KEY_E:
		if hiding_wardrobe_id != "":
			_exit_wardrobe()
		else:
			_trigger_focused_interact()
	elif kc == KEY_R and hiding_wardrobe_id == "":
		_trigger_door_knock()

func _on_player_stomp() -> void:
	if not active or modal_open != "" or hiding_wardrobe_id != "":
		return
	# 1F 新手教程 Step 3 红灯禁令安全实战演练
	if tutorial_active and tutorial_step == 3 and _red_taboo_timer > 0.0:
		if (not player.flashlight_on) and _red_taboo_still_sec >= 0.6:
			_flash_white_pulse = maxf(_flash_white_pulse, 0.72)
			_play_sfx("sign", -5.0)
			show_toast("重跺震散了走廊红雾！", 2.4)
			_advance_tutorial_to_step_4()
		elif player.flashlight_on:
			_play_sfx("buzz", -5.0)
			show_toast("红灯还在！必须先按 [F] 关手电静立！", 2.2)
		else:
			show_toast("再站定片刻（%.1fs）再重跺！" % maxf(0.1, 0.6 - _red_taboo_still_sec), 1.6)
		return

	# 守则 3【红灯屏息】两阶段：红灯已灭进入 await_stomp 后按 Space 重跺立即破除并解锁 #10 图鉴！
	if _red_taboo_timer > 0.0:
		var rl_cfg: Dictionary = (dataset.get("ruleTabooConfig", {}) as Dictionary).get("redLight", {})
		var req_hold: float = float(rl_cfg.get("requiredHoldSec", 3.6))
		if _red_taboo_await_stomp or ((not player.flashlight_on) and _red_taboo_still_sec >= req_hold):
			_red_taboo_timer = 0.0
			_red_taboo_still_sec = 0.0
			_red_taboo_await_stomp = false
			_red_taboo_violation_sec = 0.0
			_red_taboo_cooldown = randf_range(36.0, 50.0)
			_acute_stress = maxf(0.0, _acute_stress - 0.22)
			_flash_white_pulse = maxf(_flash_white_pulse, 0.72)
			_play_sfx("sign", -5.0)
			var unlock_id: int = int(rl_cfg.get("unlockAnomalyId", 10))
			ArchiveStore.unlock_anomaly(unlock_id)
			var msg: String = String(rl_cfg.get("resolvedMessage", "跺脚声震亮昏黄声控灯！第三条【红灯屏息】安然度过，已记入异常档案簿。"))
			show_toast(msg, 3.6)
		elif player.flashlight_on:
			_play_sfx("buzz", -5.0)
			show_toast("手电仍亮着——必须先按 [F] 关手电并原地站定！", 2.4, true)
		else:
			show_toast("红灯尚未退去，继续站定屏息（还差 %.1fs）！" % maxf(0.1, req_hold - _red_taboo_still_sec), 1.8)

# ==============================================================================
# 规则 5 敲门核验（原版 404 鬼手 / 01 猫眼反窥 / 停电户咳嗽 / 6 种假门延迟回应）
# ==============================================================================

func _trigger_door_knock() -> void:
	if player.has_method("play_fp_action"):
		player.play_fp_action("knock")
	_play_sfx("knock", -2.5)

	var target_unit: Variant = floor_data.get("blackoutTargetUnit", null)
	var matched_rd: Dictionary = {}
	var matched_pos := Vector3.ZERO
	var matched_key: String = ""

	if not _current_focus.is_empty() and String(_current_focus.get("kind", "")) == "resident_door":
		var fdata: Variant = _current_focus.get("data", null)
		if typeof(fdata) == TYPE_DICTIONARY:
			matched_rd = fdata as Dictionary
			matched_pos = Vector3(float(matched_rd.get("wallX", matched_rd.get("x", player.global_position.x))), 1.35, float(matched_rd.get("wallZ", matched_rd.get("z", player.global_position.z))))
			matched_key = String(_current_focus.get("id", ""))
	elif not _current_focus.is_empty() and String(_current_focus.get("kind", "")) == "door":
		var did: String = String(_current_focus.get("id", ""))
		if _linked_resident_door_ids.has(did):
			matched_rd = _linked_resident_door_ids[did]
			matched_pos = Vector3(float(matched_rd.get("wallX", matched_rd.get("x", player.global_position.x))), 1.35, float(matched_rd.get("wallZ", matched_rd.get("z", player.global_position.z))))
			matched_key = did
	else:
		var doors: Array = floor_data.get("residentDoors", [])
		var px: float = player.global_position.x
		var pz: float = player.global_position.z
		var best_d: float = 3.2
		for idx in range(doors.size()):
			var rd: Dictionary = doors[idx]
			var wx: float = float(rd.get("wallX", rd.get("x", 0.0)))
			var wz: float = float(rd.get("wallZ", rd.get("z", 0.0)))
			var dist := minf(
				Vector2(px - wx, pz - wz).length(),
				Vector2(px - float(rd.get("x", wx)), pz - float(rd.get("z", wz))).length()
			)
			if dist <= best_d:
				best_d = dist
				matched_rd = rd
				matched_pos = Vector3(wx, 1.35, wz)
				matched_key = String(rd.get("id", "rd_%d_%s" % [idx, String(rd.get("unitSuffix", ""))]))

	if matched_rd.is_empty():
		show_toast("咚、咚、咚……楼道空荡回响。", 1.8)
		return

	var suf: String = String(matched_rd.get("unitSuffix", ""))
	var door_lbl: String = _format_unit_label(suf, current_floor)
	var fdr: Dictionary = dataset.get("fakeDoorReactions", {}) if typeof(dataset.get("fakeDoorReactions", null)) == TYPE_DICTIONARY else {}
	var specials: Dictionary = fdr.get("specialKnocks", {}) if typeof(fdr.get("specialKnocks", null)) == TYPE_DICTIONARY else {}

	# 1. 敲 404 铁门：门缝震响 + 苍白手指 + 解锁 #4 异常
	if suf == "404":
		var sp404: Dictionary = specials.get("slam_404", {})
		var msg404: String = String(sp404.get("messageTemplate", "你敲响了 404 铁门——门缝骤然剧烈震响，几根青灰手指死死扣住了铁框！快退开！")).replace("{door}", door_lbl)
		_play_3d_sfx("sfx/door_thud_behind.ogg", matched_pos, -1.0)
		_play_horror_sfx("sub_impact", -3.0)
		player.trigger_shake(0.24)
		_acute_stress = minf(1.0, _acute_stress + float(sp404.get("stressDelta", 0.34)))
		_encounter_count += 1
		_trigger_timestamps_sec.append(_run_elapsed_sec)
		ArchiveStore.unlock_anomaly(int(sp404.get("anomalyIdToUnlock", 4)))
		show_toast(msg404, 3.8, true)
		return

	# 2. 第五条停电红灯户敲门核验
	if target_unit != null and String(target_unit) != "" and suf == String(target_unit) and not _blackout_verified:
		var sp_c: Dictionary = specials.get("cough_verified", {})
		var msg_c: String = String(sp_c.get("messageTemplate", "叩门三声。{door} 门里静了很久，才传出两声苍老的干咳——像是憋了一整夜，终于敢咳出来。第五条【断电核验】通过。别应声，走。")).replace("{door}", door_lbl)
		show_toast("你轻叩了三下 %s 木门……" % door_lbl, 1.4)
		_pending_knock_reactions.append({
			"timer": float(sp_c.get("delayMs", 360)) * 0.001,
			"kind": "cough_verified",
			"pos": matched_pos,
			"msg": msg_c,
			"stress": float(sp_c.get("stressDelta", -0.18)),
			"shake": 0.0,
			"anomaly_id": int(sp_c.get("anomalyIdToUnlock", 12)),
			"verified": true,
		})
		return

	# 3. 2F+ 的 X01 门：黄铜猫眼反窥 + 解锁 #3 异常
	var is_fake: bool = String(matched_rd.get("linkedDoorId", "")) == ""
	if (not is_fake or suf == "01") and suf == "01" and current_floor >= 2:
		var sp_p: Dictionary = specials.get("peephole_stare", {})
		var msg_p: String = String(sp_p.get("messageTemplate", "敲门声落，{door} 黄铜猫眼骤然泛白——一只不眨眼的瞳孔正隔着门板盯着你。那晚，也是这么看的。")).replace("{door}", door_lbl)
		_play_3d_sfx("sfx/ghost_whisper.ogg", matched_pos, -2.5)
		_acute_stress = minf(1.0, _acute_stress + float(sp_p.get("stressDelta", 0.22)))
		_encounter_count += 1
		ArchiveStore.unlock_anomaly(int(sp_p.get("anomalyIdToUnlock", 3)))
		show_toast(msg_p, 3.8, true)
		return

	# 4. 非进入住户假门：原版 6 种延迟真实 .ogg 反应池
	var reactions: Array = fdr.get("reactions", [])
	var cnt: int = int(_knock_counts.get(matched_key, 0))
	_knock_counts[matched_key] = cnt + 1
	if not reactions.is_empty():
		var unit_num: int = int(suf) if suf.is_valid_int() else 3
		var ridx: int = (maxi(0, unit_num - 3) + current_floor - 1 + cnt) % reactions.size()
		var rspec: Dictionary = reactions[ridx]
		var rkind: String = String(rspec.get("kind", "scratching"))
		var rmsg: String = String(rspec.get("messageTemplate", "{door} 门后死寂无声。")).replace("{door}", door_lbl)
		show_toast("你轻叩了三下 %s 木门……" % door_lbl, 1.4)
		_pending_knock_reactions.append({
			"timer": clampf(float(rspec.get("delayMs", 580)) * 0.001, 0.25, 1.5),
			"kind": rkind,
			"pos": matched_pos,
			"msg": rmsg,
			"stress": float(rspec.get("stressDelta", 0.08)),
			"shake": float(rspec.get("cameraShake", 0.0)) * 0.32,
			"anomaly_id": 0,
			"verified": false,
		})
		return

	show_toast("你轻叩了三下 %s 木门，门板回响空洞，门内死寂无声。" % door_lbl, 2.2)

func _step_pending_knock_reactions(delta: float) -> void:
	if _pending_knock_reactions.is_empty():
		return
	var remain: Array = []
	for item in _pending_knock_reactions:
		var t: float = float(item["timer"]) - delta
		if t > 0.0:
			item["timer"] = t
			remain.append(item)
			continue
		var kind: String = String(item["kind"])
		var pos: Vector3 = item["pos"] as Vector3
		match kind:
			"cough_verified":
				_play_3d_sfx("sfx/cough_behind_door.ogg", pos, -2.0)
			"knock_back":
				_play_3d_sfx("sfx/knock_wood.ogg", pos, -2.5)
			"footsteps_retreat":
				_play_3d_sfx("sfx/footstep_damp.ogg", pos, -3.5)
			"radio_cutoff":
				_play_3d_sfx("sfx/radio_cutoff.ogg", pos, -3.0)
			"door_thud":
				_play_3d_sfx("sfx/door_thud_behind.ogg", pos, -1.8)
			"scratching":
				_play_3d_sfx("sfx/scratch_behind_door.ogg", pos, -2.8)
			"deadbolt_lock":
				_play_3d_sfx("sfx/deadbolt_click.ogg", pos, -2.8)
		var shk: float = float(item["shake"])
		if shk > 0.005 and player != null:
			player.trigger_shake(shk)
		_acute_stress = clampf(_acute_stress + float(item["stress"]), 0.0, 1.0)
		var aid: int = int(item["anomaly_id"])
		if aid >= 2:
			ArchiveStore.unlock_anomaly(aid)
		if bool(item["verified"]):
			_blackout_verified = true
			_queue_walkie_beat("blackout_ok", 1.4)
		show_toast(String(item["msg"]), 3.8, kind == "door_thud")
	_pending_knock_reactions = remain

func _trigger_focused_interact() -> void:
	if _current_focus.is_empty():
		return
	var kind: String = String(_current_focus["kind"])
	var id: String = String(_current_focus["id"])

	match kind:
		"resident_door":
			_trigger_door_knock()
		"door":
			var rec: Dictionary = floor_builder.doors_by_id[id]
			var d: Dictionary = rec["data"]
			var req_key: Variant = d.get("lockedByKeyId", null)
			var is_iron: bool = bool(d.get("isIron", false))
			if req_key != null and String(req_key) != "" and not collected_keys.has(String(req_key)):
				_play_sfx("locked_iron" if is_iron else "locked")
				if player.has_method("play_fp_action"):
					player.play_fp_action("knock")
				show_toast("「%s」挂着生锈大铁锁——需先在同层房间搜寻「%s」。" % [String(d.get("label", "房门")), String(d.get("requiredKeyLabel", "钥匙"))], 3.0)
				return
			if req_key != null and String(req_key) != "" and not unlocked_doors.has(id):
				unlocked_doors[id] = true
				if floor_builder.has_method("unlock_door_visual"):
					floor_builder.call("unlock_door_visual", id)
				_play_sfx("unlock", -2.5)
				show_toast("用「%s」拧开了锈蚀挂锁，推开「%s」。" % [String(d.get("requiredKeyLabel", "铜钥匙")), String(d.get("label", "房门"))], 2.4)
			floor_builder.toggle_door(id, player.global_position)
			_play_sfx("fire_door" if is_iron else "door")
		"key":
			var rec: Dictionary = floor_builder.keys_by_id[id]
			rec["collected"] = true
			(rec["root"] as Node3D).visible = false
			collected_keys[id] = true
			_play_sfx("key")
			show_toast("已拾取：%s" % String(rec["data"].get("label", "铜钥匙")), 2.4)
			if tutorial_active and tutorial_step <= 1 and id.begins_with("key-1f-"):
				_advance_tutorial_step(2)
		"battery":
			var rec: Dictionary = floor_builder.batteries_by_id[id]
			rec["collected"] = true
			(rec["root"] as Node3D).visible = false
			var rep_cfg: Dictionary = dataset.get("batteryReplenishConfig", {})
			var restore_val: float = float(rep_cfg.get("restorePercent", 40.0)) if id.begins_with("bat-respawn-") else 45.0
			battery_pct = minf(100.0, battery_pct + restore_val)
			_low_bat_warned = battery_pct < 22.0
			_bat_depleted_warned = false
			# 拾取干电池立即平复心率压力（原版 applyBatteryCalmRelief = -0.28）
			var hb_cfg: Dictionary = dataset.get("heartbeatConfig", {})
			var calm_drop: float = float(hb_cfg.get("batteryCalmDrop", 0.28))
			_acute_stress = maxf(0.0, _acute_stress - calm_drop)
			player.set_flashlight_battery_ratio(battery_pct / 100.0)
			if not player.flashlight_on:
				player.flashlight_on = true
				player.set_role_visuals(false, false)
			_play_sfx("bat")
			show_toast("更换干电池 · 手电恢复至 %d%%，呼吸也平复了些许。" % int(round(battery_pct)), 2.6)
		"note":
			var np: Dictionary = floor_builder.note_pickup
			np["collected"] = true
			(np["root"] as Node3D).visible = false
			collected_note_floors[current_floor] = true
			ArchiveStore.collect_note(current_floor)
			_update_top_left_osd(true)
			_play_sfx("paper")
			_open_note_modal(np["data"])
		"wardrobe":
			var rec: Dictionary = floor_builder.wardrobes_by_id[id]
			_enter_wardrobe(id, rec["data"])
		"breaker":
			_pull_breaker(id)
		"meter":
			_open_meter_modal(id)
		"barrier_inspect":
			var bdata: Dictionary = _current_focus.get("data", {})
			var is_silent: bool = bool(bdata.get("silent_look", false))
			if not is_silent:
				var sfx_key: String = String(bdata.get("sfx", "locked_iron"))
				if sfx_key != "":
					_play_sfx(sfx_key, -3.0)
				if player.has_method("play_fp_action"):
					player.play_fp_action("knock")
				var shk: float = float(bdata.get("shake", 0.025))
				if shk > 0.001 and player.has_method("trigger_shake"):
					player.trigger_shake(shk)
			show_toast(String(bdata.get("toast", "这里被彻底封死了，过不去。")), 3.4)

func _enter_wardrobe(wid: String, wdata: Dictionary) -> void:
	hiding_wardrobe_id = wid
	pre_hide_pos = player.global_position
	player.global_position = Vector3(float(wdata["insideX"]), 0.05, float(wdata["insideZ"]))
	player.set_look_angles(float(wdata.get("peekYaw", 0.0)), 0.0)
	player.flashlight_on = false
	player.set_role_visuals(false, false)
	player.input_enabled = false
	_wardrobe_unsafe_accum = 0.0
	_play_sfx("wardrobe")
	if breath_box != null:
		breath_box.visible = true
	if ghost_node != null and (not safety_period_active):
		var gdist: float = ghost_node.global_position.distance_to(pre_hide_pos)
		if ghost_state == "pursuing" or gdist < 12.0:
			ghost_state = "wardrobe_stalk"
			_ghost_stalk_wardrobe_id = wid
			_ghost_sniff_timer = 4.5
			_ghost_sniff_started = false
			_ghost_path.clear()

func _exit_wardrobe() -> void:
	hiding_wardrobe_id = ""
	player.global_position = pre_hide_pos
	player.input_enabled = true
	_wardrobe_unsafe_accum = 0.0
	if breath_box != null:
		breath_box.visible = false
	_play_sfx("wardrobe")
	if ghost_state == "wardrobe_stalk":
		ghost_state = "pursuing"

# ==============================================================================
# 4F 先副后主双总闸链（breakerChain 完整原版判定与断电跳闸惩罚）
# ==============================================================================

func _trigger_breaker_blackout_penalty(duration_sec: float = 3.2) -> void:
	_breaker_blackout_timer = maxf(_breaker_blackout_timer, duration_sec)
	if _breaker_saved_lamp_energies.is_empty() and floor_builder != null:
		for fl in floor_builder.flicker_lamps:
			var lt: Variant = fl.get("light", null)
			if lt is Light3D and is_instance_valid(lt):
				_breaker_saved_lamp_energies.append({"entry": fl, "orig_energy": float(fl.get("base_energy", 1.2))})
				fl["base_energy"] = 0.04
				(lt as Light3D).light_energy = 0.04

func _step_breaker_blackout_penalty(delta: float) -> void:
	if _breaker_blackout_timer <= 0.0:
		return
	_breaker_blackout_timer -= delta
	if _breaker_blackout_timer <= 0.0:
		for rec in _breaker_saved_lamp_energies:
			var fl: Dictionary = rec["entry"]
			fl["base_energy"] = float(rec["orig_energy"])
		_breaker_saved_lamp_energies.clear()

func _pull_breaker(bid: String) -> void:
	var rec: Dictionary = floor_builder.breakers_by_id[bid]
	if bool(rec["pulled"]):
		show_toast("该电闸已拉合完毕", 1.8)
		return
	var bdata: Dictionary = rec["data"]
	var target_label: String = String(bdata.get("label", "配电总闸"))
	var bc_copy: Dictionary = dataset.get("breakerChainCopy", {}) if typeof(dataset.get("breakerChainCopy", null)) == TYPE_DICTIONARY else {}
	var req: Variant = bdata.get("requiresBreakerId", null)

	if req != null and String(req) != "":
		var req_id: String = String(req)
		var req_rec: Dictionary = floor_builder.breakers_by_id.get(req_id, {})
		if not bool(req_rec.get("pulled", false)):
			var missing_label: String = String((req_rec.get("data", {}) as Dictionary).get("label", "副闸"))
			if player.has_method("play_fp_action"):
				player.play_fp_action("pull_breaker")
			_play_sfx("breaker", -4.0)
			_play_horror_sfx("buzz", -2.5)
			player.trigger_shake(0.16)
			_acute_stress = minf(1.0, _acute_stress + float(bc_copy.get("outOfOrderStressDelta", 0.12)))
			_trigger_breaker_blackout_penalty(3.2)
			var tmpl: String = String(bc_copy.get("outOfOrderTemplate", "「{target}」刚合上就「啪」地跳回——整层断电，楼梯间门禁纹丝不动。先副后主：得先去拉「{missing}」，再来合这把主闸。"))
			show_toast(tmpl.replace("{target}", target_label).replace("{missing}", missing_label), 4.6, true)
			return

	_end_safety_period()
	rec["pulled"] = true
	(rec["light"] as OmniLight3D).light_color = Color(0.28, 0.92, 0.54)
	if player.has_method("play_fp_action"):
		player.play_fp_action("pull_breaker")
	_play_sfx("breaker")

	# 判定是否还有下一把未拉的闸
	var next_label: String = ""
	for other_id in floor_builder.breakers_by_id.keys():
		var orec: Dictionary = floor_builder.breakers_by_id[other_id]
		if not bool(orec["pulled"]):
			next_label = String((orec.get("data", {}) as Dictionary).get("label", "主闸"))
			break

	if next_label != "":
		var p_tmpl: String = String(bc_copy.get("partialTemplate", "「{target}」已拉合。本层还有「{next}」待拉——先副后主，两把都合上才能解除楼梯间门禁。"))
		show_toast(p_tmpl.replace("{target}", target_label).replace("{next}", next_label), 4.0)
	else:
		var c_tmpl: String = String(bc_copy.get("completeTemplate", "「{target}」已拉合！走廊应急绿灯亮起，安全出口铁门电磁锁已解除。"))
		show_toast(c_tmpl.replace("{target}", target_label), 3.4)

	_refresh_objective_text(true)
	_check_floor_complete()

# ==============================================================================
# 原版 1999 铁皮电表箱特写核验弹窗（MeterInspectModal 还原）
# ==============================================================================

func _open_meter_modal(mid: String) -> void:
	var rec: Dictionary = floor_builder.meters_by_id[mid]
	if not bool(rec["checked"]):
		_end_safety_period()
	active_meter_id = mid
	_meter_confirming_sign = false
	modal_open = "meter"
	_meter_anim_time = 0.0
	player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

	if floor_builder.has_method("set_meter_door_open"):
		floor_builder.call("set_meter_door_open", mid, true)
	_play_sfx("door", -6.0)

	var m: Dictionary = rec["data"]
	var man: Dictionary = m.get("manifest", {}) if typeof(m.get("manifest", null)) == TYPE_DICTIONARY else {}
	var fnum: int = int(man.get("floorNumber", current_floor))
	meter_eyebrow_lbl.text = "城南供电所 · %dF 集中铁皮电表箱" % fnum
	meter_title_lbl.text = String(man.get("label", m.get("label", "电表箱核对")))

	var dials: Array = man.get("dials", [])
	for i in range(meter_dial_cards.size()):
		if i < dials.size() and typeof(dials[i]) == TYPE_DICTIONARY:
			meter_dial_cards[i].visible = true
			meter_dial_cards[i].set_dial(dials[i] as Dictionary)
		else:
			meter_dial_cards[i].visible = false

	var dn: Variant = man.get("doorNote", null)
	if dn != null and String(dn) != "":
		meter_door_note_lbl.text = "⚠ " + String(dn)
		meter_door_note_box.visible = true
	else:
		meter_door_note_box.visible = false

	meter_hint_lbl.text = "现场观察：%s" % String(man.get("inspectorHint", "请核对表盘读数与铝盘转向。"))
	var cf_label: String = String(dataset.get("masterConfirmSignLabel", "这是四〇四的销户签字。落笔就收不回了。"))
	meter_confirm_warn_lbl.text = "⚠ " + cf_label
	_sync_meter_action_boxes()
	meter_modal.visible = true

func _sync_meter_action_boxes() -> void:
	if active_meter_id == "" or not floor_builder.meters_by_id.has(active_meter_id):
		return
	var rec: Dictionary = floor_builder.meters_by_id[active_meter_id]
	var already_checked: bool = bool(rec["checked"])
	if already_checked:
		meter_action_normal_box.visible = false
		meter_action_confirm_box.visible = false
		meter_action_resolved_box.visible = true
		var is_flag: bool = String(rec.get("decision", "")) == "flag"
		meter_resolved_lbl.text = "本电表箱已标记为异常并拒签入档。" if is_flag else "本电表箱已核对签字画勾。"
	elif _meter_confirming_sign:
		meter_action_normal_box.visible = false
		meter_action_confirm_box.visible = true
		meter_action_resolved_box.visible = false
	else:
		meter_action_normal_box.visible = true
		meter_action_confirm_box.visible = false
		meter_action_resolved_box.visible = false

func _on_meter_sign_pressed() -> void:
	if active_meter_id == "" or not floor_builder.meters_by_id.has(active_meter_id):
		return
	var rec: Dictionary = floor_builder.meters_by_id[active_meter_id]
	if bool(rec["checked"]):
		return
	var man: Dictionary = rec["data"].get("manifest", {})
	if bool(man.get("isMasterMeter", false)) and not _meter_confirming_sign:
		_meter_confirming_sign = true
		_play_sfx("buzz", -8.0)
		_sync_meter_action_boxes()
		return
	_submit_meter_decision("sign")

func _submit_meter_decision(decision: String) -> void:
	if active_meter_id == "" or not floor_builder.meters_by_id.has(active_meter_id):
		return
	var mid: String = active_meter_id
	var rec: Dictionary = floor_builder.meters_by_id[mid]
	if bool(rec["checked"]):
		return
	var man: Dictionary = rec["data"].get("manifest", {})
	var m_label: String = String(man.get("label", rec["data"].get("label", "电表箱")))
	var is_anom: bool = bool(man.get("isAnomalous", false))
	var is_master: bool = bool(man.get("isMasterMeter", false))
	var anom_id_v: Variant = man.get("anomalyId", null)
	var anom_id: int = int(anom_id_v) if anom_id_v != null else -1

	var checked_before: int = 0
	for mr in floor_builder.meters_by_id.values():
		if bool(mr["checked"]):
			checked_before += 1

	_hide_all_modals()

	# 7F「四〇四 · 全楼总表」签字（已过二次确认）→ 隐藏结局「顶替」
	if is_master and decision == "sign":
		if anom_id >= 2:
			ArchiveStore.unlock_anomaly(anom_id)
		_show_ending("hidden")
		return

	# 签错异常表立即触发 0.75s 3D 林素秋必死扑杀！（1F 教程 Step 2 提供安全网保护）
	if is_anom and decision == "sign":
		if tutorial_active and tutorial_step <= 2:
			_play_sfx("buzz", -2.0)
			if player != null:
				player.trigger_shake(0.18)
			_enqueue_tutorial_walkie(
				"tut_anom_warn_%d" % Time.get_ticks_msec(),
				["停手！那块表不对劲，异常表必须按 [Q] 红笔拒签！"],
				true
			)
			show_toast("异常表必须按 [Q] 红笔拒签！请重新核对。", 3.2, true)
			player.input_enabled = true
			return
		if anom_id >= 2:
			ArchiveStore.unlock_anomaly(anom_id)
		_begin_jumpscare_sequence(
			"rule_violation",
			m_label,
			"违背第二条【退避原则】！你在「%s」落了笔——签字即认账，认账即留人。" % m_label
		)
		return

	# 正常表误报拒签
	if not is_anom and decision == "flag":
		_play_sfx("buzz")
		_acute_stress = minf(1.0, _acute_stress + 0.12)
		show_toast("误判！「%s」铝盘缓慢正转属正常表计，请按第一条守则签字画勾。" % m_label, 3.2, true)
		player.input_enabled = true
		return

	# 正确处置！
	rec["checked"] = true
	rec["decision"] = decision
	(rec["light"] as OmniLight3D).light_color = Color(0.28, 0.94, 0.56)
	if rec.has("label") and rec["label"] is Label3D:
		(rec["label"] as Label3D).text = "%s ✓" % String(rec["data"].get("label", "电表"))

	if player.has_method("play_fp_action"):
		player.play_fp_action("sign")

	if decision == "flag":
		_play_sfx("red_pen", -2.0)
		_acute_stress = maxf(0.0, _acute_stress - 0.04)
		var note_comment: String = ""
		if anom_id >= 2:
			var is_new: bool = ArchiveStore.unlock_anomaly(anom_id)
			var a_entry: Dictionary = _get_anomaly_by_id(anom_id)
			if not a_entry.is_empty():
				note_comment = "「%s」——%s" % [String(a_entry.get("name", "")), String(a_entry.get("note", ""))]
				if is_new:
					note_comment = "已收录档案：" + note_comment
		# 5F/6F 存在黑印假通知时识破拒签额外解锁 #9 异常！
		if bool(floor_data.get("hasForgedNotice", false)):
			var forged_new: bool = ArchiveStore.unlock_anomaly(9)
			if forged_new:
				note_comment += "（同步识破黑印假通知！）"
		var b_unit: Variant = man.get("blackoutTargetUnit", null)
		var extra_knock: String = ""
		if String(man.get("mode", "")) == "blackout_red" and b_unit != null and String(b_unit) != "":
			extra_knock = " 请前往 %s 敲门三下 [R] 核验。" % _format_unit_label(String(b_unit), current_floor)
		var toast_msg: String = "处置正确！已识破「%s」异常并拒签。%s%s" % [m_label, extra_knock, (" " + note_comment) if note_comment != "" else ""]
		show_toast(toast_msg, 4.2)

		if not tutorial_active:
			_queue_walkie_beat("master_flag" if is_master else "first_flag", 0.6 if is_master else 0.9)
	else:
		_play_sfx("sign", -2.5)
		_acute_stress = maxf(0.0, _acute_stress - 0.06)
		show_toast("已签字核对「%s」——四表慢转正常，记录入账。" % m_label, 2.8)
		if not tutorial_active and checked_before == 0:
			_queue_walkie_beat("first_meter", 0.9)

	player.input_enabled = true

	# 7F 总表标记异常且本周目全表清零或直接结算三结局
	if is_master:
		var req_notes: int = int(dataset.get("trueEndingRequiredNotes", 6))
		if collected_note_floors.size() >= req_notes:
			_show_ending("true")
		else:
			_show_ending("normal")
		return

	if tutorial_active and tutorial_step <= 2:
		tutorial_step = 2
		_tutorial_red_delay = 1.2
		_apply_tutorial_beacon()
	_refresh_objective_text(true)
	_check_floor_complete()

func _open_note_modal(note_spec: Dictionary) -> void:
	modal_open = "note"
	player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	var fl: int = int(note_spec.get("floor", current_floor))
	var arch_cnt: int = ArchiveStore.get_collected_note_floors().size()
	_last_opened_note_title = String(note_spec.get("title", "老周笔记"))
	note_meta_lbl.text = "404 火灾线索 · %dF · 已收集 %d/6" % [fl, arch_cnt]
	note_title_lbl.text = _last_opened_note_title
	note_body_lbl.clear()
	var paras: Array = note_spec.get("paragraphs", [])
	for pi in range(paras.size()):
		note_body_lbl.append_text("[color=#2d2417]　　%s[/color]" % String(paras[pi]))
		if pi < paras.size() - 1:
			note_body_lbl.append_text("\n[font_size=6] [/font_size]\n")
	note_margin_lbl.text = String(note_spec.get("marginNote", ""))
	note_footer_lbl.text = "%s · %s" % [String(note_spec.get("author", "前任抄表员 · 老周")), String(note_spec.get("dateStamp", ""))]
	note_modal.visible = true

func _end_safety_period() -> void:
	if tutorial_active:
		return
	if not safety_period_active:
		return
	safety_period_active = false
	if ghost_node != null:
		ghost_node.visible = true
	_play_sfx("whisper", -4.0)
	show_toast("楼道里的温度骤降……她听见表箱声了。", 3.0)

# ==============================================================================
# 0.75s 3D 扑杀演出 & 死亡复盘弹窗 & 1.6s 晕眩淡出过层 & 完整原版三结局
# ==============================================================================

func _begin_jumpscare_sequence(cause: String, detail: String, fallback_reason: String) -> void:
	_hide_all_modals()
	modal_open = "jumpscare"
	_jumpscare_timer = 0.75
	_jumpscare_cause = cause
	_jumpscare_detail = detail
	_jumpscare_reason = fallback_reason
	hiding_wardrobe_id = ""
	if breath_box != null:
		breath_box.visible = false
	if taboo_banner != null:
		taboo_banner.visible = false
	if overload_banner != null:
		overload_banner.visible = false
	if walkie_box != null:
		walkie_box.visible = false

	player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	_play_sfx("shriek", 0.0)
	_play_taboo_sfx("sub_impact", -1.0)
	player.trigger_shake(0.32)
	_flash_white_pulse = 0.85

	if ghost_node != null:
		ghost_node.visible = true
		var fwd := Vector3(-sin(player.yaw), 0.0, -cos(player.yaw))
		_jumpscare_start_pos = player.global_position + fwd * 1.48
		_jumpscare_end_pos = player.global_position + fwd * 0.66
		ghost_node.global_position = _jumpscare_start_pos
		ghost_node.look_at(Vector3(player.global_position.x, ghost_node.global_position.y, player.global_position.z), Vector3.UP, true)
		_play_ghost_anim("lunge_jumpscare", 1.35)

func _format_death_desc(cause: String, detail: String) -> String:
	var dc_all: Dictionary = dataset.get("deathCopy", {}) if typeof(dataset.get("deathCopy", null)) == TYPE_DICTIONARY else {}
	var dc: Dictionary = dc_all.get(cause, {}) if typeof(dc_all.get(cause, null)) == TYPE_DICTIONARY else {}
	var zone_name: String = String(floor_data.get("topologyTitle", "%dF 走廊" % current_floor))
	var d_txt: String = detail if detail != "" else zone_name
	var tmpl: String = String(dc.get("descTemplate", _jumpscare_reason))
	return tmpl.replace("{zone}", zone_name).replace("{detail}", d_txt)

func _clear_button_connections(btn: Button) -> void:
	for c in btn.pressed.get_connections():
		btn.pressed.disconnect(c["callable"])

func _show_death_modal(reason: String) -> void:
	modal_open = "death"
	player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	_play_sfx("flatline", -4.0)
	ArchiveStore.record_death(current_floor)

	var dc_all: Dictionary = dataset.get("deathCopy", {}) if typeof(dataset.get("deathCopy", null)) == TYPE_DICTIONARY else {}
	var dc: Dictionary = dc_all.get(_jumpscare_cause, {}) if typeof(dc_all.get(_jumpscare_cause, null)) == TYPE_DICTIONARY else {}
	var tag_txt: String = String(dc.get("tag", "GAME OVER"))
	var title_txt: String = String(dc.get("title", "失联 · %dF" % current_floor))
	var desc_txt: String = _format_death_desc(_jumpscare_cause, _jumpscare_detail)
	if desc_txt == "":
		desc_txt = reason
	var rule_id: int = int(dc.get("ruleId", 2))

	overlay_modal.add_theme_stylebox_override("panel", _make_style(Color(0.051, 0.016, 0.016, 0.97), Color(0.851, 0.220, 0.180, 0.90), 2, 24, 20))
	overlay_badge_lbl.text = tag_txt
	overlay_badge_lbl.add_theme_color_override("font_color", Color(0.937, 0.353, 0.310))
	overlay_title_lbl.text = title_txt
	overlay_title_lbl.add_theme_color_override("font_color", Color(1.0, 0.918, 0.902))

	overlay_body_lbl.clear()
	overlay_body_lbl.append_text("[color=#dfb8b2]%s[/color]\n" % desc_txt)

	# 对应铅印守则条文 + 老周红笔提醒复盘盒
	var rule_entry: Dictionary = _get_rule_by_id(rule_id)
	if not rule_entry.is_empty():
		overlay_extra_box.add_theme_stylebox_override("panel", _make_style(Color(0.11, 0.04, 0.035, 0.95), Color(0.68, 0.20, 0.17, 0.72), 1, 14, 10))
		overlay_extra_lbl.clear()
		overlay_extra_lbl.append_text("[color=#f2cf7c][b]守则复盘 · %s【%s】[/b][/color]\n" % [
			String(rule_entry.get("tag", "第%d条" % rule_id)),
			String(rule_entry.get("title", ""))
		])
		overlay_extra_lbl.append_text("[color=#d9c8be]%s[/color]\n" % String(rule_entry.get("body", "")))
		var hw: Variant = rule_entry.get("handwrittenNote", null)
		if typeof(hw) == TYPE_DICTIONARY:
			overlay_extra_lbl.append_text("[color=#ff7266][i]%s[/i][/color]" % String((hw as Dictionary).get("text", "")))
		overlay_extra_box.visible = true
	else:
		overlay_extra_box.visible = false

	var m_done: int = 0
	var m_total: int = floor_builder.meters_by_id.size() if floor_builder != null else 0
	if floor_builder != null:
		for mr in floor_builder.meters_by_id.values():
			if bool(mr["checked"]):
				m_done += 1
	overlay_stats_lbl.text = "巡楼时长 %ds  ·  峰值心率 %d BPM  ·  本层查表 %d/%d  ·  笔记 %d/6  ·  异象 %d 次" % [
		int(round(_run_elapsed_sec)), _peak_bpm, m_done, m_total, collected_note_floors.size(), _encounter_count
	]
	overlay_stats_lbl.add_theme_color_override("font_color", Color(0.75, 0.58, 0.55))
	overlay_stats_lbl.visible = true

	_clear_button_connections(overlay_btn_primary)
	overlay_btn_primary.text = "倒带重试 %dF" % current_floor
	overlay_btn_primary.add_theme_stylebox_override("normal", _make_style(Color(0.086, 0.200, 0.125), Color(0.424, 0.659, 0.475), 1, 12, 9))
	overlay_btn_primary.pressed.connect(func() -> void:
		_play_sfx("vcr_rewind", -4.0)
		start_floor(current_floor, true, true)
	)

	_clear_button_connections(overlay_btn_mid)
	overlay_btn_mid.visible = true
	overlay_btn_mid.text = "从 1F 重新巡楼"
	overlay_btn_mid.add_theme_stylebox_override("normal", _make_style(Color(0.48, 0.10, 0.08), Color(0.90, 0.28, 0.24), 1, 12, 9))
	overlay_btn_mid.pressed.connect(func() -> void:
		_play_sfx("vcr_rewind", -4.0)
		start_floor(1, false, true)
	)

	overlay_btn_secondary.text = "返回标题"
	overlay_modal.visible = true

func _show_ending(kind: String) -> void:
	modal_open = "ending"
	player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

	var endings: Dictionary = dataset.get("endings", {}) if typeof(dataset.get("endings", null)) == TYPE_DICTIONARY else {}
	var ed: Dictionary = endings.get(kind, {}) if typeof(endings.get(kind, null)) == TYPE_DICTIONARY else {}
	var toast_txt: String = String(ed.get("toast", ""))
	if toast_txt != "":
		show_toast(toast_txt, 4.5, kind == "hidden")

	ArchiveStore.unlock_ending(kind, current_floor)
	ArchiveStore.clear_checkpoint()

	var tone: String = String(ed.get("tone", "gold" if kind == "true" else ("dark" if kind == "hidden" else "blue")))
	var bg_col := Color(0.063, 0.051, 0.027, 0.97)
	var bd_col := Color(0.886, 0.722, 0.341, 0.92)
	var badge_col := Color(0.886, 0.722, 0.341)
	var title_col := Color(0.984, 0.945, 0.831)
	var body_hex := "#d9cbb0"
	var primary_bg := Color(0.290, 0.216, 0.078)
	var stats_col := Color(0.722, 0.655, 0.518)

	if tone == "blue":
		bg_col = Color(0.031, 0.051, 0.071, 0.97)
		bd_col = Color(0.561, 0.706, 0.824, 0.88)
		badge_col = Color(0.561, 0.706, 0.824)
		title_col = Color(0.918, 0.949, 0.973)
		body_hex = "#a9bcc9"
		primary_bg = Color(0.114, 0.200, 0.271)
		stats_col = Color(0.561, 0.639, 0.690)
	elif tone == "dark":
		bg_col = Color(0.051, 0.016, 0.016, 0.97)
		bd_col = Color(0.659, 0.153, 0.122, 0.92)
		badge_col = Color(0.937, 0.353, 0.310)
		title_col = Color(1.0, 0.890, 0.867)
		body_hex = "#d6b3ad"
		primary_bg = Color(0.639, 0.114, 0.090)
		stats_col = Color(0.722, 0.565, 0.541)

	overlay_modal.add_theme_stylebox_override("panel", _make_style(bg_col, bd_col, 2, 26, 20))
	overlay_badge_lbl.text = String(ed.get("badge", "ENDING"))
	overlay_badge_lbl.add_theme_color_override("font_color", badge_col)
	overlay_title_lbl.text = String(ed.get("title", "结局"))
	overlay_title_lbl.add_theme_color_override("font_color", title_col)

	var run_notes: int = collected_note_floors.size()
	var paragraphs: Array = []
	if kind == "normal":
		if run_notes <= 0 and ed.has("paragraphsZero"):
			paragraphs = ed["paragraphsZero"]
		elif run_notes > 0 and ed.has("paragraphsWithCountTemplate"):
			for p in ed["paragraphsWithCountTemplate"]:
				paragraphs.append(String(p).replace("{n}", str(run_notes)))
		else:
			paragraphs = ed.get("paragraphs", [])
	else:
		paragraphs = ed.get("paragraphs", [])

	var emphasis_txt: String = String(ed.get("emphasis", ""))
	var inserted_emphasis: bool = false

	overlay_body_lbl.clear()
	for p_v in paragraphs:
		var ps: String = String(p_v)
		overlay_body_lbl.append_text("[color=%s]　　%s[/color]\n\n" % [body_hex, ps])
		if emphasis_txt != "" and ps.ends_with("："):
			overlay_body_lbl.append_text("[center][bgcolor=#dfd3ae][color=#a8271f][b][i]　%s　[/i][/b][/color][/bgcolor][/center]\n\n" % emphasis_txt)
			inserted_emphasis = true
	if emphasis_txt != "" and not inserted_emphasis:
		overlay_body_lbl.append_text("[center][bgcolor=#dfd3ae][color=#a8271f][b][i]　%s　[/i][/b][/color][/bgcolor][/center]\n\n" % emphasis_txt)

	if kind == "normal" and run_notes < 6:
		var hint_txt: String = String(dataset.get("normalEndingHint", "线索提示：本周目收齐六页老周笔记，并在天台把「四〇四 · 全楼总表」标记为异常（切勿签字），即可揭开真结局《404 结案》。"))
		overlay_extra_box.add_theme_stylebox_override("panel", _make_style(Color(0.047, 0.086, 0.122, 0.95), Color(0.239, 0.333, 0.400, 0.78), 1, 14, 9))
		overlay_extra_lbl.clear()
		overlay_extra_lbl.append_text("[color=#9dc0d8]%s[/color]" % hint_txt)
		overlay_extra_box.visible = true
	else:
		overlay_extra_box.visible = false

	var arch_anom: int = ArchiveStore.get_unlocked_anomaly_ids().size()
	overlay_stats_lbl.text = "巡楼时长 %ds  ·  峰值心率 %d BPM  ·  本周目笔记 %d/6  ·  异常档案 %d/12 项" % [
		int(round(_run_elapsed_sec)), _peak_bpm, run_notes, arch_anom
	]
	overlay_stats_lbl.add_theme_color_override("font_color", stats_col)
	overlay_stats_lbl.visible = true

	_clear_button_connections(overlay_btn_primary)
	overlay_btn_primary.text = "再巡一夜（从 1F 开始）"
	overlay_btn_primary.add_theme_stylebox_override("normal", _make_style(primary_bg, bd_col, 1, 14, 10))
	overlay_btn_primary.pressed.connect(func() -> void: start_floor(1, false, true))

	overlay_btn_mid.visible = false
	overlay_btn_secondary.text = "返回封面"
	overlay_modal.visible = true

func _check_floor_complete() -> void:
	for rec in floor_builder.meters_by_id.values():
		if not bool(rec["checked"]):
			return
	for rec in floor_builder.breakers_by_id.values():
		if not bool(rec["pulled"]):
			return
	if current_floor >= 7:
		var master_id: String = String(dataset.get("masterMeterId", "meter-7f-master"))
		var master_rec: Dictionary = floor_builder.meters_by_id.get(master_id, {})
		var master_flagged: bool = String(master_rec.get("decision", "")) == "flag"
		var req_notes: int = int(dataset.get("trueEndingRequiredNotes", 6))
		if master_flagged and collected_note_floors.size() >= req_notes:
			_show_ending("true")
		else:
			_show_ending("normal")
		return

	# 启动 1.6s 晕眩淡出，随后弹出 END OF TAPE，并提前持久化下一层检查点！
	var next_f: int = current_floor + 1
	var note_list: Array = []
	for nf in collected_note_floors.keys():
		note_list.append(int(nf))
	ArchiveStore.set_checkpoint_floor(next_f, note_list)

	modal_open = "floor_collapse"
	_collapse_timer = 1.6
	_red_taboo_timer = 0.0
	_red_taboo_await_stomp = false
	_opera_taboo_timer = 0.0
	if floor_builder.has_method("set_red_taboo_intensity"):
		floor_builder.call("set_red_taboo_intensity", 0.0)
	if taboo_banner != null:
		taboo_banner.visible = false
	if overload_banner != null:
		overload_banner.visible = false
	if walkie_box != null:
		walkie_box.visible = false
	player.input_enabled = false
	_play_sfx("vcr_eject", -4.0)

func _show_floor_clear_modal() -> void:
	modal_open = "floor_clear"
	player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

	overlay_modal.add_theme_stylebox_override("panel", _make_style(Color(0.039, 0.067, 0.051, 0.96), Color(0.424, 0.659, 0.475, 0.88), 2, 24, 20))
	overlay_badge_lbl.text = "END OF TAPE · CH-04"
	overlay_badge_lbl.add_theme_color_override("font_color", Color(0.58, 0.94, 0.68))
	overlay_title_lbl.text = "%dF 巡查封存" % current_floor
	overlay_title_lbl.add_theme_color_override("font_color", Color(0.92, 0.97, 0.91))
	overlay_body_lbl.clear()
	overlay_body_lbl.append_text("[color=#e5ddc0]本层电表与配电闸已全部处理完毕，检查点已自动存档。\n录像带已退仓封存，准备插入下一盘磁带进入 %dF。[/color]" % (current_floor + 1))
	overlay_extra_box.visible = false
	overlay_stats_lbl.text = "本周目笔记 %d/6  ·  异常档案 %d/12 项" % [collected_note_floors.size(), ArchiveStore.get_unlocked_anomaly_ids().size()]
	overlay_stats_lbl.add_theme_color_override("font_color", Color(0.66, 0.78, 0.68))
	overlay_stats_lbl.visible = true

	_clear_button_connections(overlay_btn_primary)
	overlay_btn_primary.text = "插入下一盘带 · 前往 %dF" % (current_floor + 1)
	overlay_btn_primary.add_theme_stylebox_override("normal", _make_style(Color(0.10, 0.24, 0.15), Color(0.42, 0.82, 0.54), 1, 14, 10))
	var next_f: int = current_floor + 1
	overlay_btn_primary.pressed.connect(func() -> void:
		_play_sfx("stair_ascend", -4.0)
		start_floor(next_f, true, true)
	)
	overlay_btn_mid.visible = false
	overlay_btn_secondary.text = "返回标题"
	overlay_modal.visible = true

# ==============================================================================
# HUD 极简更新与 3D 射线视线聚焦
# ==============================================================================

func _update_top_left_osd(force: bool = false) -> void:
	var sec_i: int = int(floor(_floor_elapsed_sec))
	if force or sec_i != _last_timer_sec_shown:
		_last_timer_sec_shown = sec_i
		var mins: int = sec_i / 60
		var secs: int = sec_i % 60
		lbl_floor.text = "%dF · %02d:%02d" % [current_floor, mins, secs]
	var note_cnt: int = collected_note_floors.size()
	lbl_notes.visible = note_cnt > 0
	if note_cnt > 0:
		lbl_notes.text = "笔记 %d/6" % note_cnt

func _refresh_objective_text(brighten: bool = false) -> void:
	var m_total: int = floor_builder.meters_by_id.size()
	var m_done: int = 0
	for rec in floor_builder.meters_by_id.values():
		if bool(rec["checked"]):
			m_done += 1
	var b_total: int = floor_builder.breakers_by_id.size()
	var b_done: int = 0
	for rec in floor_builder.breakers_by_id.values():
		if bool(rec["pulled"]):
			b_done += 1
	var b_txt: String = " · 拉闸 %d/%d" % [b_done, b_total] if b_total > 0 else ""
	lbl_objective.text = "查表 %d/%d%s" % [m_done, m_total, b_txt]
	if brighten:
		_obj_bright_timer = 4.6

func _compute_progression_stage() -> int:
	if safety_period_active:
		return 0
	var total: int = floor_builder.meters_by_id.size() + floor_builder.breakers_by_id.size()
	if total <= 0:
		return 1
	var done: int = 0
	for rec in floor_builder.meters_by_id.values():
		if bool(rec["checked"]):
			done += 1
	for rec in floor_builder.breakers_by_id.values():
		if bool(rec["pulled"]):
			done += 1
	var ratio: float = float(done) / float(total)
	if ratio >= 0.75:
		return 3
	if ratio >= 0.40:
		return 2
	return 1

func _has_line_of_sight_3d(origin: Vector3, target_pos: Vector3, extra_exclude_rid: RID = RID(), tolerance: float = 0.36) -> bool:
	if player == null or player.get_world_3d() == null:
		return true
	var space: PhysicsDirectSpaceState3D = player.get_world_3d().direct_space_state
	if space == null:
		return true
	var total_dist: float = origin.distance_to(target_pos)
	if total_dist < 0.22:
		return true
	var q := PhysicsRayQueryParameters3D.create(origin, target_pos)
	q.collide_with_areas = false
	q.collide_with_bodies = true
	var excl: Array[RID] = [player.get_rid()]
	if extra_exclude_rid.is_valid():
		excl.append(extra_exclude_rid)
	q.exclude = excl
	var hit: Dictionary = space.intersect_ray(q)
	if hit.is_empty():
		return true
	var hit_dist: float = origin.distance_to(hit["position"] as Vector3)
	return hit_dist >= (total_dist - tolerance)

func _scan_interaction_focus() -> void:
	_current_focus.clear()
	if hiding_wardrobe_id != "":
		crosshair_ctrl.visible = false
		lbl_prompt.visible = false
		lbl_lock_hint.visible = false
		return

	if player == null or player.camera == null:
		return

	var ch_enabled: bool = bool(_user_settings.get("crosshair_enabled", true))
	crosshair_ctrl.visible = ch_enabled
	var origin: Vector3 = player.camera.global_position
	var cam_fwd: Vector3 = (-player.camera.global_transform.basis.z).normalized()
	var best_score: float = 999.0

	var consider := func(kind: String, id: String, target_pos: Vector3, los_pos: Vector3, max_d: float, prompt_txt: String, extra_rid: RID, bias: float, payload: Dictionary) -> void:
		var delta_v: Vector3 = target_pos - origin
		var d: float = delta_v.length()
		if d > max_d:
			return
		var dir: Vector3 = delta_v / maxf(0.001, d)
		var align: float = cam_fwd.dot(dir)
		var min_align: float = 0.36 if d < 1.1 else 0.68
		if kind == "battery":
			if player.pitch > -0.18:
				return
			min_align = 0.88
		elif kind == "key" or kind == "note":
			min_align = 0.80
		elif kind == "barrier_inspect":
			min_align = 0.78
		if align < min_align:
			return
		if not _has_line_of_sight_3d(origin, los_pos, extra_rid, 0.38):
			return
		var score: float = d - align * 0.95 + bias
		if score < best_score:
			best_score = score
			_current_focus = {"kind": kind, "id": id, "label": prompt_txt, "dist": d, "data": payload}

	for id in floor_builder.meters_by_id.keys():
		var rec: Dictionary = floor_builder.meters_by_id[id]
		var d: Dictionary = rec["data"]
		var my: float = float(d.get("y", 1.54))
		var pos := Vector3(float(d["x"]), my, float(d["z"]))
		var ix: float = float(d.get("interactX", d["x"]))
		var iz: float = float(d.get("interactZ", d["z"]))
		var los_p := Vector3(lerpf(pos.x, ix, 0.35), my, lerpf(pos.z, iz, 0.35))
		var p_txt: String = "[E] 复看 %s（已登记）" % String(d.get("label", "电表箱")) if bool(rec["checked"]) else "[E] 核对 %s" % String(d.get("label", "电表箱"))
		consider.call("meter", String(id), pos, los_p, 2.7, p_txt, RID(), 0.20 if bool(rec["checked"]) else 0.0, d)

	for id in floor_builder.breakers_by_id.keys():
		var rec: Dictionary = floor_builder.breakers_by_id[id]
		if bool(rec["pulled"]):
			continue
		var d: Dictionary = rec["data"]
		var by: float = float(d.get("y", 1.48))
		var ry: float = float(d.get("rotY", 0.0))
		var pos := Vector3(float(d["x"]), by, float(d["z"]))
		var los_p := pos + Vector3(sin(ry), 0.0, cos(ry)) * 0.28
		consider.call("breaker", String(id), pos, los_p, 2.6, "[E] 拉合 %s" % String(d.get("label", "配电闸")), RID(), 0.0, d)

	for id in floor_builder.keys_by_id.keys():
		var rec: Dictionary = floor_builder.keys_by_id[id]
		if bool(rec["collected"]):
			continue
		var d: Dictionary = rec["data"]
		var pos := Vector3(float(d["x"]), float(d.get("y", 0.9)), float(d["z"]))
		consider.call("key", String(id), pos, pos, 2.5, "[E] 拾取 %s" % String(d.get("label", "铜钥匙")), RID(), -0.1, d)

	for id in floor_builder.batteries_by_id.keys():
		var rec: Dictionary = floor_builder.batteries_by_id[id]
		if bool(rec["collected"]):
			continue
		var d: Dictionary = rec["data"]
		var pos := Vector3(float(d["x"]), 0.16, float(d["z"]))
		var blbl: String = String(d.get("label", "干电池"))
		consider.call("battery", String(id), pos, pos + Vector3(0.0, 0.12, 0.0), 2.4, "[E] 拾取%s" % blbl, RID(), -0.05, d)

	if not floor_builder.note_pickup.is_empty() and not bool(floor_builder.note_pickup.get("collected", false)):
		var np: Dictionary = floor_builder.note_pickup["pos"]
		var nd: Dictionary = floor_builder.note_pickup["data"]
		var pos := Vector3(float(np["x"]), 0.88, float(np["z"]))
		consider.call("note", "note", pos, pos + Vector3(0.0, 0.08, 0.0), 2.6, "[E] 阅读 %s" % String(nd.get("shortLabel", "老周笔记")), RID(), -0.1, nd)

	for id in floor_builder.wardrobes_by_id.keys():
		var rec: Dictionary = floor_builder.wardrobes_by_id[id]
		var d: Dictionary = rec["data"]
		var pos := Vector3(float(d["interactX"]), 1.2, float(d["interactZ"]))
		consider.call("wardrobe", String(id), pos, pos, 2.4, "[E] 躲入 %s" % String(d.get("label", "衣柜")), RID(), 0.1, d)

	for id in floor_builder.doors_by_id.keys():
		var rec: Dictionary = floor_builder.doors_by_id[id]
		var d: Dictionary = rec["data"]
		var act_txt: String = "关门" if bool(rec["is_open"]) else "推开门"
		var prompt_d: String = "[E] %s · %s" % [act_txt, String(d.get("label", "房门"))]
		if not bool(rec["is_open"]) and _linked_resident_door_ids.has(String(id)):
			prompt_d += "  [R] 敲门"
		var pos := Vector3(float(d["x"]), 1.25, float(d["z"]))
		var door_rid := RID()
		if rec.has("body") and rec["body"] is CollisionObject3D:
			door_rid = (rec["body"] as CollisionObject3D).get_rid()
		consider.call("door", String(id), pos, pos, 2.6, prompt_d, door_rid, 0.05, d)

	var rdoors_v: Variant = floor_builder.get("resident_doors_by_id")
	if typeof(rdoors_v) == TYPE_DICTIONARY and not (rdoors_v as Dictionary).is_empty():
		var rdoors: Dictionary = rdoors_v
		for rid in rdoors.keys():
			var rec: Dictionary = rdoors[rid]
			var rd: Dictionary = rec.get("data", {})
			if String(rd.get("linkedDoorId", "")) != "":
				continue
			var rx: float = float(rec.get("x", rd.get("wallX", rd.get("x", 0.0))))
			var rz: float = float(rec.get("z", rd.get("wallZ", rd.get("z", 0.0))))
			var cx: float = float(rd.get("x", rx))
			var cz: float = float(rd.get("z", rz))
			var ry: float = float(rec.get("rot_y", rd.get("rotY", 0.0)))
			var pos := Vector3(rx, 1.35, rz)
			var los_p := Vector3(lerpf(rx, cx, 0.28), 1.35, lerpf(rz, cz, 0.28)) if (absf(rx - cx) > 0.05 or absf(rz - cz) > 0.05) else (pos + Vector3(sin(ry), 0.0, cos(ry)) * 0.35)
			var unit_lbl: String = String(rd.get("unitCode", "%d%s" % [current_floor, String(rd.get("unitSuffix", "01"))]))
			consider.call("resident_door", String(rid), pos, los_p, 2.75, "[R] 敲门核验 · %s 室" % unit_lbl, RID(), 0.28, rd)
	else:
		var rd_arr: Array = floor_data.get("residentDoors", [])
		for idx in range(rd_arr.size()):
			var rd: Dictionary = rd_arr[idx]
			if String(rd.get("linkedDoorId", "")) != "":
				continue
			var rx: float = float(rd.get("wallX", rd.get("x", 0.0)))
			var rz: float = float(rd.get("wallZ", rd.get("z", 0.0)))
			var cx: float = float(rd.get("x", rx))
			var cz: float = float(rd.get("z", rz))
			var pos := Vector3(rx, 1.35, rz)
			var los_p := Vector3(lerpf(rx, cx, 0.28), 1.35, lerpf(rz, cz, 0.28))
			if absf(rx - cx) <= 0.05 and absf(rz - cz) <= 0.05:
				var wall_dir: String = String(rd.get("wall", "S"))
				match wall_dir:
					"N": los_p = pos + Vector3(0.0, 0.0, 0.35)
					"S": los_p = pos + Vector3(0.0, 0.0, -0.35)
					"E": los_p = pos + Vector3(-0.35, 0.0, 0.0)
					"W": los_p = pos + Vector3(0.35, 0.0, 0.0)
			var unit_lbl: String = String(rd.get("unitCode", "%d%s" % [current_floor, String(rd.get("unitSuffix", "01"))]))
			var rid: String = String(rd.get("id", "rd_%d" % idx))
			consider.call("resident_door", rid, pos, los_p, 2.75, "[R] 敲门核验 · %s 室" % unit_lbl, RID(), 0.28, rd)

	# 100% 保留 1F 8 处阻挡与 7 扇外窗的 [E] 试推/望向窗外观察交互（最低优先级 bias=+0.36）
	var barriers_v: Variant = floor_builder.get("inspect_barriers_by_id")
	if typeof(barriers_v) == TYPE_DICTIONARY and not (barriers_v as Dictionary).is_empty():
		var barriers: Dictionary = barriers_v
		for bid in barriers.keys():
			var brec: Dictionary = barriers[bid]
			var bpos: Vector3 = brec.get("pos", Vector3.ZERO) as Vector3
			var blos: Vector3 = brec.get("los_pos", bpos) as Vector3
			var bdist: float = float(brec.get("max_dist", 2.75))
			var bprompt: String = String(brec.get("prompt", "[E] 查看障碍"))
			var brid: RID = brec.get("col_rid", RID()) as RID
			consider.call("barrier_inspect", String(bid), bpos, blos, bdist, bprompt, brid, 0.36, brec)

	var has_focus: bool = not _current_focus.is_empty()
	if crosshair_ctrl.focused != has_focus:
		crosshair_ctrl.focused = has_focus
		crosshair_ctrl.queue_redraw()

	if has_focus:
		lbl_prompt.text = String(_current_focus["label"])
		lbl_prompt.visible = true
		lbl_lock_hint.visible = false
	else:
		lbl_prompt.visible = false
		var show_unlock := (Input.mouse_mode != Input.MOUSE_MODE_CAPTURED) and (not walkie_box.visible) and (_floor_elapsed_sec > 1.2)
		lbl_lock_hint.visible = show_unlock
		if show_unlock:
			lbl_lock_hint.modulate.a = 0.30 + 0.22 * (0.5 + 0.5 * sin(_floor_elapsed_sec * 2.2))

# ==============================================================================
# 智能林素秋 AI 状态机（patrol / corner_peek / pursuing / wardrobe_stalk）
# ==============================================================================

func _ghost_push_doors_nearby() -> void:
	if ghost_node == null:
		return
	var gpos: Vector3 = ghost_node.global_position
	for did in floor_builder.doors_by_id.keys():
		var rec: Dictionary = floor_builder.doors_by_id[did]
		if bool(rec["is_open"]):
			continue
		var d: Dictionary = rec["data"]
		var dist := Vector2(gpos.x - float(d["x"]), gpos.z - float(d["z"])).length()
		if dist <= 1.65:
			if not _is_door_passable_for_ghost(String(did)):
				continue
			if floor_builder.has_method("set_door_open_by_actor"):
				floor_builder.call("set_door_open_by_actor", String(did), gpos, true)
			else:
				floor_builder.toggle_door(String(did), gpos)
			_play_3d_sfx("sfx/door_creak.ogg", Vector3(float(d["x"]), 1.2, float(d["z"])), -2.0)

func _pick_distant_anchor_pos(min_dist: float = 10.0) -> Vector3:
	var anchors: Array = floor_data.get("ghostAnchors", [])
	var candidates: Array = []
	var best_far := Vector3.ZERO
	var best_d: float = -1.0
	for a in anchors:
		var p := _anchor_pos(a)
		var d := p.distance_to(player.global_position)
		if d >= min_dist:
			candidates.append(p)
		if d > best_d:
			best_d = d
			best_far = p
	if not candidates.is_empty():
		return candidates[randi() % candidates.size()]
	if best_d > 0.0:
		return best_far
	if not _nav_nodes.is_empty():
		return _nav_nodes[randi() % _nav_nodes.size()]
	return Vector3(0.0, 0.0, -10.0)

func _compute_ghost_gaze_intensity() -> float:
	if ghost_node == null or not ghost_node.visible or safety_period_active or hiding_wardrobe_id != "":
		return 0.0
	if player == null or player.camera == null:
		return 0.0
	var g_head: Vector3 = ghost_node.global_position + Vector3(0.0, 1.42, 0.0)
	var cam_pos: Vector3 = player.camera.global_position
	var delta_v: Vector3 = g_head - cam_pos
	var dist: float = delta_v.length()
	if dist > 14.0 or dist < 0.25:
		return 0.0
	var cam_fwd: Vector3 = (-player.camera.global_transform.basis.z).normalized()
	var align: float = cam_fwd.dot(delta_v / dist)
	if align < 0.72:
		return 0.0
	if not _has_line_of_sight_3d(cam_pos, g_head, RID(), 0.48):
		return 0.0
	var ang_score: float = clampf((align - 0.72) / 0.26, 0.0, 1.0)
	var dist_score: float = clampf(1.0 - (dist / 14.0), 0.15, 1.0)
	return clampf(ang_score * dist_score, 0.0, 1.0)

func _step_ghost(delta: float) -> void:
	if ghost_node == null or safety_period_active or modal_open != "":
		return

	if _ghost_blink_timer > 0.0:
		_ghost_blink_timer -= delta
		ghost_node.visible = (int(floor(_ghost_blink_timer * 45.0)) % 2) == 0
		if _ghost_blink_timer <= 0.0:
			ghost_node.global_position = _pick_distant_anchor_pos(11.0)
			ghost_node.visible = true
			ghost_state = "patrol"
			_ghost_path.clear()
		return

	if _ghost_stun_cooldown > 0.0:
		_ghost_stun_cooldown = maxf(0.0, _ghost_stun_cooldown - delta)
	if _ghost_stun_timer > 0.0:
		_ghost_stun_timer -= delta
		_play_ghost_anim("glide_pursuit", 0.35)
		return

	var gpos: Vector3 = ghost_node.global_position
	var ppos: Vector3 = player.global_position
	var dist: float = gpos.distance_to(ppos)
	var hidden_in_wardrobe: bool = (hiding_wardrobe_id != "")
	var hidden_safe: bool = hidden_in_wardrobe and (not player.flashlight_on)

	if player.flashlight_on and battery_pct > 0.5 and (not hidden_in_wardrobe) and dist >= 1.6 and dist <= 11.0:
		var cam_pos: Vector3 = player.camera.global_position
		var cam_fwd: Vector3 = (-player.camera.global_transform.basis.z).normalized()
		var to_ghost: Vector3 = (gpos + Vector3(0.0, 1.35, 0.0) - cam_pos)
		var align: float = cam_fwd.dot(to_ghost.normalized())
		if align >= 0.90 and _has_line_of_sight_3d(cam_pos, gpos + Vector3(0.0, 1.35, 0.0), RID(), 0.45):
			_ghost_beam_exposure += delta
			if _ghost_blink_relocations < 2 and _ghost_beam_exposure >= 0.65:
				_ghost_blink_relocations += 1
				_ghost_beam_exposure = 0.0
				_ghost_blink_timer = 0.14
				_flash_white_pulse = maxf(_flash_white_pulse, 0.30)
				_play_3d_sfx("sfx/ghost_whisper.ogg", gpos, -1.5)
				show_toast("手电光晃过那一瞬，她不见了……", 2.4)
				return
			elif _ghost_blink_relocations >= 2 and _ghost_beam_exposure >= 1.15 and _ghost_stun_cooldown <= 0.0:
				_ghost_beam_exposure = 0.0
				_ghost_stun_timer = 1.45
				_ghost_stun_cooldown = 7.5
				_play_3d_sfx("sfx/ghost_whisper.ogg", gpos, -2.0)
				show_toast("强光刺痛了她，趁现在快跑！", 2.0)
				return
		else:
			_ghost_beam_exposure = maxf(0.0, _ghost_beam_exposure - delta * 1.4)
	else:
		_ghost_beam_exposure = maxf(0.0, _ghost_beam_exposure - delta * 1.8)

	var has_los: bool = false
	if not hidden_in_wardrobe and dist < 13.0:
		has_los = _has_line_of_sight_3d(gpos + Vector3(0.0, 1.4, 0.0), ppos + Vector3(0.0, 1.3, 0.0), RID(), 0.45)

	var detect_range: float = 10.5 if player.flashlight_on else 5.2
	if ghost_state != "wardrobe_stalk":
		if (not hidden_safe) and has_los and dist < detect_range:
			if ghost_state != "pursuing":
				_play_3d_sfx("sfx/ghost_whisper.ogg", gpos, -2.5)
				_encounter_count += 1
			ghost_state = "pursuing"
			_ghost_lose_sight_timer = 0.0
		elif ghost_state == "pursuing":
			if hidden_in_wardrobe:
				ghost_state = "wardrobe_stalk"
				_ghost_stalk_wardrobe_id = hiding_wardrobe_id
				_ghost_sniff_timer = 4.5
				_ghost_sniff_started = false
				_ghost_path.clear()
			elif not has_los or dist > 14.5:
				_ghost_lose_sight_timer += delta
				if _ghost_lose_sight_timer >= 4.5:
					ghost_state = "patrol"
					_ghost_path.clear()
			else:
				_ghost_lose_sight_timer = 0.0

	match ghost_state:
		"corner_peek":
			_play_ghost_anim("glide_pursuit", 0.55)
			var look_tgt := Vector3(ppos.x, gpos.y, ppos.z)
			if gpos.distance_to(look_tgt) > 0.2:
				ghost_node.look_at(look_tgt, Vector3.UP, true)
			_ghost_peek_timer -= delta
			if _ghost_peek_timer <= 0.0:
				ghost_state = "patrol"
				_ghost_path.clear()

		"wardrobe_stalk":
			if hiding_wardrobe_id == "" or not floor_builder.wardrobes_by_id.has(_ghost_stalk_wardrobe_id):
				ghost_state = "patrol"
				_ghost_path.clear()
				return
			var wdata: Dictionary = floor_builder.wardrobes_by_id[_ghost_stalk_wardrobe_id]["data"]
			var front_pos := Vector3(float(wdata["interactX"]), 0.0, float(wdata["interactZ"]))
			var wdist: float = Vector2(gpos.x - front_pos.x, gpos.z - front_pos.z).length()
			if wdist > 1.25:
				_ghost_path_recalc -= delta
				if _ghost_path_recalc <= 0.0 or _ghost_path.is_empty():
					_ghost_path_recalc = 0.5
					_ghost_path = _find_nav_path(gpos, front_pos)
					_ghost_path.append(front_pos)
				_move_ghost_along_path(delta, ghost_speed * 0.95)
				_ghost_push_doors_nearby()
				_play_ghost_anim("glide_pursuit", 0.95)
			else:
				var face_w := Vector3(float(wdata["x"]), gpos.y, float(wdata["z"]))
				if gpos.distance_to(face_w) > 0.15:
					ghost_node.look_at(face_w, Vector3.UP, true)
				_play_ghost_anim("wardrobe_sniff", 1.0)
				if not _ghost_sniff_started:
					_ghost_sniff_started = true
					_play_3d_sfx("sfx/wardrobe_sniff.ogg", gpos, -1.0)
					show_toast("她停在柜门外了……快按住 [Space] 屏住呼吸！", 3.2, true)
				var holding_breath: bool = Input.is_key_pressed(KEY_SPACE) and (not _breath_exhausted) and breath_pct > 2.0
				if player.flashlight_on or (not holding_breath):
					_wardrobe_unsafe_accum += delta
					if player.flashlight_on or _wardrobe_unsafe_accum >= 1.45:
						_begin_jumpscare_sequence("wardrobe_breach", "", "她在衣柜缝里听见了你的喘息声。")
						return
				else:
					_wardrobe_unsafe_accum = maxf(0.0, _wardrobe_unsafe_accum - delta * 0.5)
				_ghost_sniff_timer -= delta
				if _ghost_sniff_timer <= 0.0:
					_play_3d_sfx("sfx/ghost_whisper.ogg", gpos, -3.0)
					show_toast("脚步声渐渐远去了……", 2.2)
					ghost_state = "patrol"
					_ghost_path = _find_nav_path(gpos, _pick_distant_anchor_pos(10.0))

		"pursuing":
			_ghost_path_recalc -= delta
			if _ghost_path_recalc <= 0.0 or _ghost_path.is_empty():
				_ghost_path_recalc = 0.35
				_ghost_path = _find_nav_path(gpos, ppos)
			var spd_chase: float = ghost_speed * (1.16 + 0.03 * float(current_floor))
			if _ghost_path.is_empty():
				if not _segment_hits_any_wall(Vector3(gpos.x, 0.0, gpos.z), Vector3(ppos.x, 0.0, ppos.z)):
					_step_ghost_toward(ppos, delta, spd_chase)
			else:
				_move_ghost_along_path(delta, spd_chase)
			_ghost_push_doors_nearby()
			_play_ghost_anim("glide_pursuit", 1.18)

			if (not hidden_safe) and ghost_node.global_position.distance_to(ppos) < 1.12:
				_begin_jumpscare_sequence("ghost_caught", "", "林素秋在黑暗走廊中追上了你。")

		_:
			if _ghost_path.is_empty():
				var anchors: Array = floor_data.get("ghostAnchors", [])
				var tgt: Vector3
				if not anchors.is_empty():
					ghost_anchor_idx = (ghost_anchor_idx + 1) % anchors.size()
					tgt = _anchor_pos(anchors[ghost_anchor_idx])
				elif not _nav_nodes.is_empty():
					tgt = _nav_nodes[randi() % _nav_nodes.size()]
				else:
					return
				_ghost_path = _find_nav_path(gpos, tgt)
				if _ghost_path.is_empty():
					return
			var reached_end: bool = _move_ghost_along_path(delta, ghost_speed * 0.62)
			_play_ghost_anim("glide_pursuit", 0.72)
			if reached_end and dist >= 6.0 and dist <= 16.0:
				ghost_state = "corner_peek"
				_ghost_peek_timer = randf_range(2.2, 3.6)

func _step_ghost_toward(target: Vector3, delta: float, spd: float) -> bool:
	var gpos: Vector3 = ghost_node.global_position
	var mv := Vector3(target.x - gpos.x, 0.0, target.z - gpos.z)
	var d: float = mv.length()
	if d <= 0.25:
		return true
	var step_d: float = minf(d, spd * delta)
	ghost_node.global_position += (mv / d) * step_d
	var look_p := Vector3(target.x, ghost_node.global_position.y, target.z)
	if ghost_node.global_position.distance_to(look_p) > 0.12:
		ghost_node.look_at(look_p, Vector3.UP, true)
	return (d - step_d) <= 0.25

func _move_ghost_along_path(delta: float, spd: float) -> bool:
	if _ghost_path.is_empty():
		return true
	var wp: Vector3 = _ghost_path[0]
	if _step_ghost_toward(wp, delta, spd):
		_ghost_path.remove_at(0)
	return _ghost_path.is_empty()

# ==============================================================================
# 守则 3（红灯屏息）& 守则 4（非礼勿视）精准反馈与异常图鉴解锁
# ==============================================================================

func _step_taboos(delta: float) -> void:
	if modal_open != "":
		taboo_banner.visible = false
		return

	# 1F 新手教程 Step 3 安全演练（100% 保留原有沉浸式体验）
	if tutorial_active:
		taboo_banner.visible = false
		if tutorial_step == 3 and _red_taboo_timer > 0.0:
			_red_taboo_timer = maxf(0.0, _red_taboo_timer - delta)
			_red_taboo_visual = lerpf(_red_taboo_visual, 0.92, clampf(delta * 3.2, 0.0, 1.0))
			if floor_builder.has_method("set_red_taboo_intensity"):
				floor_builder.call("set_red_taboo_intensity", _red_taboo_visual)
			var horiz_spd_t: float = Vector2(player.velocity.x, player.velocity.z).length()
			if (not player.flashlight_on) and horiz_spd_t < 0.30 and hiding_wardrobe_id == "":
				_red_taboo_still_sec += delta
			elif horiz_spd_t >= 0.38 or player.flashlight_on:
				_red_taboo_still_sec = 0.0
			if _red_taboo_timer <= 0.0:
				_advance_tutorial_to_step_4()
		elif _red_taboo_visual > 0.005 and tutorial_step != 3:
			_red_taboo_visual = maxf(0.0, _red_taboo_visual - delta * 1.8)
			if floor_builder.has_method("set_red_taboo_intensity"):
				floor_builder.call("set_red_taboo_intensity", _red_taboo_visual)
		return

	if safety_period_active:
		taboo_banner.visible = false
		return

	var rt_cfg: Dictionary = dataset.get("ruleTabooConfig", {}) if typeof(dataset.get("ruleTabooConfig", null)) == TYPE_DICTIONARY else {}
	var rl_cfg: Dictionary = rt_cfg.get("redLight", {}) if typeof(rt_cfg.get("redLight", null)) == TYPE_DICTIONARY else {}
	var op_cfg: Dictionary = rt_cfg.get("opera", {}) if typeof(rt_cfg.get("opera", null)) == TYPE_DICTIONARY else {}
	var show_overload: bool = overload_banner != null and overload_banner.visible

	# 守则 3：第三条【红灯屏息】
	if _red_taboo_timer > 0.0:
		_red_taboo_timer = maxf(0.0, _red_taboo_timer - delta)
		_red_taboo_elapsed += delta
		var grace: float = float(rl_cfg.get("graceSec", 1.7))
		var req_hold: float = float(rl_cfg.get("requiredHoldSec", 3.6))

		if _red_taboo_await_stomp:
			_red_taboo_visual = maxf(0.0, _red_taboo_visual - delta * 2.5)
			if floor_builder.has_method("set_red_taboo_intensity"):
				floor_builder.call("set_red_taboo_intensity", _red_taboo_visual)
			taboo_banner.visible = not show_overload
			taboo_lbl.text = "第三条【红灯屏息】· 红灯已灭，立即按 [Space] 跺脚！"
			taboo_lbl.add_theme_color_override("font_color", Color(0.99, 0.94, 0.77))
			taboo_bar.value = 100.0
			taboo_sub_lbl.text = "血红灯光已退去——立刻按空格键 [Space] 跺脚震亮昏黄声控灯！"
			taboo_sub_lbl.add_theme_color_override("font_color", Color(0.95, 0.87, 0.69))
			if _red_taboo_timer <= 0.0:
				_red_taboo_await_stomp = false
				_red_taboo_cooldown = randf_range(34.0, 48.0)
			return

		_red_taboo_visual = lerpf(_red_taboo_visual, 1.0, clampf(delta * 3.0, 0.0, 1.0))
		if floor_builder.has_method("set_red_taboo_intensity"):
			floor_builder.call("set_red_taboo_intensity", _red_taboo_visual)

		var horiz_spd: float = Vector2(player.velocity.x, player.velocity.z).length()
		var stationary: bool = horiz_spd < 0.28
		var compliant: bool = (hiding_wardrobe_id != "") or ((not player.flashlight_on) and stationary)
		var violating: bool = (_red_taboo_elapsed >= grace) and (not compliant)

		if compliant:
			_red_taboo_still_sec = minf(req_hold, _red_taboo_still_sec + delta)
			_acute_stress = maxf(0.0, _acute_stress - delta * 0.03)
		else:
			_red_taboo_still_sec = maxf(0.0, _red_taboo_still_sec - delta * 0.45)

		if violating:
			_red_taboo_violation_sec += delta
			_acute_stress = minf(1.0, _acute_stress + delta * 0.20)
			if not _red_taboo_violated_once and _red_taboo_violation_sec >= 0.75:
				_red_taboo_violated_once = true
				_play_sfx("buzz", -3.0)
				_alert_ghost_to_player()

		if _red_taboo_still_sec >= req_hold:
			_red_taboo_await_stomp = true
			_red_taboo_timer = maxf(_red_taboo_timer, 7.0)
			_acute_stress = maxf(0.0, _acute_stress - 0.08)
			show_toast(String(rl_cfg.get("awaitStompMessage", "血红灯光已自行熄灭——现在按 [Space] 用力跺脚震亮黄灯！")), 3.4)
			return

		taboo_banner.visible = not show_overload
		taboo_lbl.text = "第三条【红灯屏息】· 关手电 [F] 并站定不动！（%ds）" % ceili(_red_taboo_timer)
		taboo_lbl.add_theme_color_override("font_color", Color(1.0, 0.85, 0.82) if violating else Color(0.97, 0.87, 0.83))
		taboo_bar.value = clampf((_red_taboo_still_sec / maxf(0.1, req_hold)) * 100.0, 0.0, 100.0)
		var fl_txt: String = "手电：已关闭 ✓" if (not player.flashlight_on) else "手电：仍亮着 · 按 F 关灯"
		var mv_txt: String = "脚步：已站定 ✓" if stationary else "脚步：移动中 · 立即停步"
		taboo_sub_lbl.text = "%s    |    %s" % [fl_txt, mv_txt]
		taboo_sub_lbl.add_theme_color_override("font_color", Color(0.52, 0.82, 0.58) if compliant else Color(1.0, 0.44, 0.38))

		if _red_taboo_timer <= 0.0:
			_red_taboo_cooldown = randf_range(36.0, 50.0)
			if _red_taboo_violation_sec > 2.2:
				_alert_ghost_to_player()
	else:
		if _red_taboo_visual > 0.005:
			_red_taboo_visual = maxf(0.0, _red_taboo_visual - delta * 1.4)
			if floor_builder.has_method("set_red_taboo_intensity"):
				floor_builder.call("set_red_taboo_intensity", _red_taboo_visual)
		if _opera_taboo_timer <= 0.0 and hiding_wardrobe_id == "":
			_red_taboo_cooldown -= delta
			if _red_taboo_cooldown <= 0.0:
				_red_taboo_timer = 15.0
				_red_taboo_elapsed = 0.0
				_red_taboo_still_sec = 0.0
				_red_taboo_await_stomp = false
				_red_taboo_violated_once = false
				_red_taboo_violation_sec = 0.0
				_encounter_count += 1
				_trigger_timestamps_sec.append(_run_elapsed_sec)
				_play_taboo_sfx("sub_impact", -4.0)

	# 守则 4：第四条【非礼勿视】（对齐原版 -0.24 rad 低头判定，进衣柜豁免，度过解锁 #11 图鉴）
	if _opera_taboo_timer > 0.0:
		_opera_taboo_timer = maxf(0.0, _opera_taboo_timer - delta)
		_opera_grace_sec += delta
		var look_down_rad: float = float(rt_cfg.get("operaLookDownPitchRad", -0.24))
		var op_grace: float = float(op_cfg.get("graceSec", 1.8))
		var op_req: float = float(op_cfg.get("requiredHoldSec", 4.0))
		var looking_down: bool = (player.pitch <= look_down_rad) or (hiding_wardrobe_id != "")
		var violating_op: bool = (_opera_grace_sec >= op_grace) and (not looking_down)

		if looking_down:
			_opera_hold_sec = minf(op_req, _opera_hold_sec + delta)
			_acute_stress = maxf(0.0, _acute_stress - delta * 0.03)
		else:
			_opera_hold_sec = maxf(0.0, _opera_hold_sec - delta * 0.45)

		if violating_op:
			_opera_violation_sec += delta
			_acute_stress = minf(1.0, _acute_stress + delta * 0.20)
			if not _opera_violated_once and _opera_violation_sec >= 1.1:
				_opera_violated_once = true
				_play_sfx("buzz", -4.0)
				_alert_ghost_to_player()

		if _opera_hold_sec >= op_req:
			_opera_taboo_timer = 0.0
			_opera_hold_sec = 0.0
			_opera_taboo_cooldown = randf_range(34.0, 48.0)
			_acute_stress = maxf(0.0, _acute_stress - 0.20)
			ArchiveStore.unlock_anomaly(int(op_cfg.get("unlockAnomalyId", 11)))
			show_toast(String(op_cfg.get("resolvedMessage", "戏曲唱腔渐行渐远……第四条【非礼勿视】安然度过，已记入异常档案簿。")), 3.6)
			taboo_banner.visible = false
			return

		taboo_banner.visible = not show_overload
		taboo_lbl.text = "第四条【非礼勿视】· 压低视角盯死脚下地砖！（%ds）" % ceili(_opera_taboo_timer)
		taboo_lbl.add_theme_color_override("font_color", Color(1.0, 0.80, 0.54) if violating_op else Color(0.95, 0.91, 0.82))
		taboo_bar.value = clampf((_opera_hold_sec / maxf(0.1, op_req)) * 100.0, 0.0, 100.0)
		taboo_sub_lbl.text = "视角：已低头避视 / 藏身衣柜 ✓" if looking_down else "视角：请向下拖动鼠标盯住脚下地砖（或按 E 躲入衣柜）"
		taboo_sub_lbl.add_theme_color_override("font_color", Color(0.52, 0.82, 0.58) if looking_down else Color(1.0, 0.44, 0.38))

		if _opera_taboo_timer <= 0.0:
			_opera_taboo_cooldown = randf_range(34.0, 48.0)
	else:
		if _red_taboo_timer <= 0.0:
			taboo_banner.visible = false
			if hiding_wardrobe_id == "":
				_opera_taboo_cooldown -= delta
				if _opera_taboo_cooldown <= 0.0:
					_opera_taboo_timer = 11.0
					_opera_grace_sec = 0.0
					_opera_hold_sec = 0.0
					_opera_violation_sec = 0.0
					_opera_violated_once = false
					_encounter_count += 1
					_trigger_timestamps_sec.append(_run_elapsed_sec)
					_play_taboo_sfx("shriek", -14.0)

func _alert_ghost_to_player() -> void:
	if ghost_node == null or safety_period_active:
		return
	if hiding_wardrobe_id != "":
		ghost_state = "wardrobe_stalk"
		_ghost_stalk_wardrobe_id = hiding_wardrobe_id
		_ghost_sniff_timer = 4.5
		_ghost_sniff_started = false
	else:
		ghost_state = "pursuing"
		_ghost_lose_sight_timer = 0.0
	_ghost_path.clear()

# ==============================================================================
# 随机恐怖事件 (horrorTriggers)、暗处幻觉 (hallucinationEngine)、低电应急电池 (batteryRespawnEngine)
# ==============================================================================

func _parse_rgba_str(rgba_str: String, fallback: Color) -> Color:
	var s: String = rgba_str.strip_edges()
	if not s.begins_with("rgba(") or not s.ends_with(")"):
		return fallback
	var inner: String = s.substr(5, s.length() - 6)
	var parts: PackedStringArray = inner.split(",")
	if parts.size() < 4:
		return fallback
	return Color(
		clampf(float(parts[0].strip_edges()) / 255.0, 0.0, 1.0),
		clampf(float(parts[1].strip_edges()) / 255.0, 0.0, 1.0),
		clampf(float(parts[2].strip_edges()) / 255.0, 0.0, 1.0),
		clampf(float(parts[3].strip_edges()), 0.0, 0.55)
	)

func _fire_horror_trigger(forced_id: String = "") -> void:
	var ht_all: Dictionary = dataset.get("horrorTriggers", {}) if typeof(dataset.get("horrorTriggers", null)) == TYPE_DICTIONARY else {}
	var evs: Array = ht_all.get("events", [])
	if evs.is_empty():
		return
	var chosen: Dictionary = {}
	if forced_id != "":
		for e in evs:
			if typeof(e) == TYPE_DICTIONARY and String((e as Dictionary).get("id", "")) == forced_id:
				chosen = e as Dictionary
				break
	if chosen.is_empty():
		var pool: Array = []
		for e in evs:
			if typeof(e) == TYPE_DICTIONARY and String((e as Dictionary).get("id", "")) != _horror_last_id:
				pool.append(e)
		if pool.is_empty():
			pool = evs
		chosen = pool[randi() % pool.size()] as Dictionary

	var eid: String = String(chosen.get("id", "red_light_surge"))
	_horror_last_id = eid
	_horror_active_dur = clampf(float(chosen.get("durationMs", 2200)) * 0.001, 1.2, 3.2)
	_horror_active_timer = _horror_active_dur
	_horror_active_flash_col = _parse_rgba_str(String(chosen.get("flashColor", "")), Color(0.72, 0.09, 0.07, 0.34))

	match eid:
		"meter_arc_jolt":
			_play_horror_sfx("meter_arc", -3.0)
			_flash_white_pulse = maxf(_flash_white_pulse, 0.38)
		"door_404_hands":
			_play_horror_sfx("thud", -2.0)
		"opera_whisper_flicker":
			_play_horror_sfx("shriek", -12.0)
		_:
			_play_horror_sfx("sub_impact", -4.0)

	if player != null:
		player.trigger_shake(clampf(float(chosen.get("peakTrauma", 0.8)) * 0.16, 0.06, 0.18))
	_encounter_count += 1
	_trigger_timestamps_sec.append(_run_elapsed_sec)
	_acute_stress = minf(1.0, _acute_stress + 0.11)
	show_toast(String(chosen.get("caption", "走廊深处传来一阵异响……")), clampf(_horror_active_dur + 0.6, 2.2, 3.6), true)

func _step_horror_triggers(delta: float) -> void:
	if _horror_active_timer > 0.0:
		_horror_active_timer = maxf(0.0, _horror_active_timer - delta)

	if tutorial_active or safety_period_active or modal_open != "" or hiding_wardrobe_id != "":
		return
	if _red_taboo_timer > 0.0 or _opera_taboo_timer > 0.0:
		return

	_horror_next_delay -= delta
	if _horror_next_delay <= 0.0:
		_fire_horror_trigger()
		var ht_int: Dictionary = (dataset.get("horrorTriggers", {}) as Dictionary).get("interval", {})
		var lo: float = float(ht_int.get("minMs", 8500)) * 0.001
		var hi: float = float(ht_int.get("maxMs", 16500)) * 0.001
		_horror_next_delay = randf_range(lo, maxf(lo + 2.0, hi))

func _fire_hallucination(forced_id: String = "") -> void:
	var h_all: Dictionary = dataset.get("hallucinations", {}) if typeof(dataset.get("hallucinations", null)) == TYPE_DICTIONARY else {}
	var effs: Array = h_all.get("effects", [])
	if effs.is_empty():
		return
	var chosen: Dictionary = {}
	if forced_id != "":
		for e in effs:
			if typeof(e) == TYPE_DICTIONARY and String((e as Dictionary).get("id", "")) == forced_id:
				chosen = e as Dictionary
				break
	if chosen.is_empty():
		var pool: Array = []
		for e in effs:
			if typeof(e) == TYPE_DICTIONARY and String((e as Dictionary).get("id", "")) != _halluc_last_id:
				pool.append(e)
		if pool.is_empty():
			pool = effs
		chosen = pool[randi() % pool.size()] as Dictionary

	_halluc_last_id = String(chosen.get("id", ""))
	_halluc_active_label = String(chosen.get("label", "视幻"))
	_halluc_active_dur = clampf(float(chosen.get("durationMs", 1900)) * 0.001, 1.2, 2.8)
	_halluc_active_timer = _halluc_active_dur
	_halluc_active_tint = _parse_rgba_str(String(chosen.get("tintColor", "")), Color(0.24, 0.48, 0.36, 0.16))
	_play_horror_sfx("whisper", -10.0)
	if lbl_darkness_whisper != null:
		lbl_darkness_whisper.text = _halluc_active_label
		lbl_darkness_whisper.visible = true
	if toast_timer <= 0.1:
		show_toast(String(chosen.get("caption", "黑暗漫过视线，走廊轮廓开始扭曲。")), 2.4)

func _step_hallucinations(delta: float, is_in_dark: bool) -> void:
	var h_cfg: Dictionary = (dataset.get("hallucinations", {}) as Dictionary).get("config", {})
	var threshold: float = float(h_cfg.get("darknessThresholdSec", 5.0))
	var max_dark: float = float(h_cfg.get("maxDarknessSec", 30.0))
	var rec_mult: float = float(h_cfg.get("lightRecoveryMultiplier", 2.5))

	if is_in_dark and not safety_period_active and not tutorial_active:
		_darkness_sec = minf(60.0, _darkness_sec + delta)
	else:
		_darkness_sec = maxf(0.0, _darkness_sec - delta * rec_mult)

	if _halluc_active_timer > 0.0:
		_halluc_active_timer = maxf(0.0, _halluc_active_timer - delta)
		if _halluc_active_timer <= 0.0 and lbl_darkness_whisper != null:
			lbl_darkness_whisper.visible = false
	elif lbl_darkness_whisper != null and lbl_darkness_whisper.visible:
		lbl_darkness_whisper.visible = false

	if (not tutorial_active) and (not safety_period_active) and is_in_dark and _darkness_sec >= threshold and modal_open == "":
		_halluc_next_delay -= delta
		if _halluc_next_delay <= 0.0:
			_fire_hallucination()
			var ratio: float = clampf((_darkness_sec - threshold) / maxf(1.0, max_dark - threshold), 0.0, 1.0)
			var min_d: float = (float(h_cfg.get("minDelayMs", 2200)) + (1.0 - ratio) * 1600.0) * 0.001
			var max_d: float = (float(h_cfg.get("maxDelayMs", 6200)) - ratio * 2400.0) * 0.001
			_halluc_next_delay = randf_range(minf(min_d, max_d), maxf(min_d, max_d))

func _update_screen_tint_overlay() -> void:
	if horror_tint_rect == null:
		return
	var col := Color(0.0, 0.0, 0.0, 0.0)
	if _horror_active_timer > 0.0:
		var prog: float = 1.0 - (_horror_active_timer / maxf(0.1, _horror_active_dur))
		var env: float = (prog / 0.08) if prog < 0.08 else pow(maxf(0.0, 1.0 - (prog - 0.08) / 0.92), 1.45)
		col = Color(_horror_active_flash_col.r, _horror_active_flash_col.g, _horror_active_flash_col.b, _horror_active_flash_col.a * env * 0.62)
	elif _halluc_active_timer > 0.0:
		var h_env: float = sin((_halluc_active_timer / maxf(0.1, _halluc_active_dur)) * PI)
		col = Color(_halluc_active_tint.r, _halluc_active_tint.g, _halluc_active_tint.b, _halluc_active_tint.a * h_env * 0.85)
	horror_tint_rect.color = col

func _try_spawn_emergency_battery() -> bool:
	if floor_builder == null or player == null or _nav_nodes.is_empty():
		return false
	var rep_cfg: Dictionary = dataset.get("batteryReplenishConfig", {}) if typeof(dataset.get("batteryReplenishConfig", null)) == TYPE_DICTIONARY else {}
	var pref_r: float = float(rep_cfg.get("preferredRadius", 14.0))
	var px: float = player.global_position.x
	var pz: float = player.global_position.z

	# 检查 14m 内是否已有未拾电池
	for rec in floor_builder.batteries_by_id.values():
		if bool(rec["collected"]):
			continue
		var d: Dictionary = rec["data"]
		if Vector2(float(d["x"]) - px, float(d["z"]) - pz).length() <= pref_r:
			return false

	# 在玩家附近可行走导航点中选安全位置
	var best_pt := Vector3.ZERO
	var best_score: float = 99999.0
	var found: bool = false
	for np_v in _nav_nodes:
		var np: Vector3 = np_v as Vector3
		var d_p: float = Vector2(np.x - px, np.z - pz).length()
		if d_p < 2.2 or d_p > pref_r:
			continue
		var too_close: bool = false
		for rec in floor_builder.batteries_by_id.values():
			if bool(rec["collected"]):
				continue
			var bd: Dictionary = rec["data"]
			if Vector2(float(bd["x"]) - np.x, float(bd["z"]) - np.z).length() < 2.4:
				too_close = true
				break
		if too_close:
			continue
		if d_p < best_score:
			best_score = d_p
			best_pt = np
			found = true

	if not found:
		return false

	_bat_respawn_seq += 1
	var bid: String = "bat-respawn-%d-%d" % [current_floor, _bat_respawn_seq]
	var jitter_x: float = clampf(randf_range(-0.45, 0.45), -0.45, 0.45)
	var jitter_z: float = clampf(randf_range(-0.45, 0.45), -0.45, 0.45)
	var sx: float = best_pt.x + jitter_x
	var sz: float = best_pt.z + jitter_z

	var holder := Node3D.new()
	holder.name = bid
	holder.position = Vector3(sx, 0.08, sz)
	floor_builder.add_child(holder)

	var bat_mat := StandardMaterial3D.new()
	bat_mat.albedo_color = Color(0.18, 0.42, 0.52)
	bat_mat.metallic = 0.40
	bat_mat.roughness = 0.38
	bat_mat.emission_enabled = true
	bat_mat.emission = Color(0.24, 0.62, 0.78)
	bat_mat.emission_energy_multiplier = 0.55

	var cyl := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.046
	cm.bottom_radius = 0.046
	cm.height = 0.165
	cyl.mesh = cm
	cyl.material_override = bat_mat
	cyl.rotation_degrees.z = 90.0
	cyl.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	holder.add_child(cyl)

	var gl := OmniLight3D.new()
	gl.light_color = Color(0.45, 0.82, 0.96)
	gl.light_energy = 0.45
	gl.omni_range = 1.8
	gl.position.y = 0.14
	holder.add_child(gl)

	floor_builder.batteries_by_id[bid] = {
		"root": holder,
		"data": {"id": bid, "label": "应急一号电池", "x": sx, "z": sz},
		"collected": false,
	}
	show_toast("附近墙角微光一闪，似乎落着一节应急一号电池。", 3.2)
	return true

func _step_battery_respawn(delta: float) -> void:
	if _bat_respawn_cooldown > 0.0:
		_bat_respawn_cooldown = maxf(0.0, _bat_respawn_cooldown - delta)
	if tutorial_active or modal_open != "":
		return
	var rep_cfg: Dictionary = dataset.get("batteryReplenishConfig", {}) if typeof(dataset.get("batteryReplenishConfig", null)) == TYPE_DICTIONARY else {}
	var threshold: float = float(rep_cfg.get("threshold", 30.0))
	if battery_pct <= threshold and _bat_respawn_cooldown <= 0.0:
		if _try_spawn_emergency_battery():
			_bat_respawn_cooldown = float(rep_cfg.get("cooldownSec", 45.0))
		else:
			_bat_respawn_cooldown = 8.0

func _update_overload_banner() -> void:
	if overload_banner == null:
		return
	var hb_cfg: Dictionary = dataset.get("heartbeatConfig", {}) if typeof(dataset.get("heartbeatConfig", null)) == TYPE_DICTIONARY else {}
	var lethal_bpm: float = float(hb_cfg.get("lethalBpmThreshold", 180.0))
	var lethal_hold: float = float(hb_cfg.get("lethalHoldSeconds", 6.5))
	var decay_rate: float = float(hb_cfg.get("overloadDecayRatePerSec", 1.9))
	var show_ov: bool = (modal_open == "") and (_cardiac_overload_sec > 0.05 or heart_rate_bpm >= lethal_bpm)
	overload_banner.visible = show_ov
	if show_ov:
		if taboo_banner != null:
			taboo_banner.visible = false
		if heart_rate_bpm >= lethal_bpm:
			var rem: float = maxf(0.0, lethal_hold - _cardiac_overload_sec)
			overload_lbl.text = "♥ 心率过载 %d BPM · 猝死倒计时 %.1fs" % [int(round(heart_rate_bpm)), rem]
			overload_lbl.add_theme_color_override("font_color", Color(1.0, 0.83, 0.80))
		else:
			var cool_rem: float = maxf(0.1, _cardiac_overload_sec / maxf(0.1, decay_rate))
			overload_lbl.text = "♥ 心率平复中 %d BPM · 风险消退 %.1fs" % [int(round(heart_rate_bpm)), cool_rem]
			overload_lbl.add_theme_color_override("font_color", Color(1.0, 0.89, 0.72))
		overload_bar.value = clampf((_cardiac_overload_sec / maxf(0.1, lethal_hold)) * 100.0, 0.0, 100.0)
	_sync_toast_vertical_offset()

# ==============================================================================
# 何所长 CH-04 全量 17 段非阻塞对讲机引擎（立场追踪 / 7F 顶嘴分支 / 沉默回应 / 咳嗽前奏）
# ==============================================================================

func _is_walkie_defiant() -> bool:
	return (int(_walkie_stance_counts.get("probe", 0)) + int(_walkie_stance_counts.get("defy", 0))) > int(_walkie_stance_counts.get("comply", 0))

func _get_walkie_beat_spec(beat_id: String) -> Dictionary:
	var ws: Variant = dataset.get("walkieScript", null)
	if typeof(ws) == TYPE_DICTIONARY and (ws as Dictionary).has(beat_id):
		return (ws as Dictionary)[beat_id] as Dictionary
	return {}

func _queue_walkie_beat(beat_id: String, delay_sec: float = 0.0) -> void:
	if beat_id == "" or _played_walkie_ids.has(beat_id):
		return
	if not _walkie_current.is_empty() and String(_walkie_current.get("id", "")) == beat_id:
		return
	for q in _walkie_queue:
		if String(q.get("beat_id", "")) == beat_id:
			return
	var spec: Dictionary = _get_walkie_beat_spec(beat_id)
	if spec.is_empty():
		return
	_walkie_queue.append({
		"beat_id": beat_id,
		"delay": maxf(0.0, delay_sec),
		"custom_beat": {},
	})

func _has_active_walkie_choices() -> bool:
	if _walkie_current.is_empty():
		return false
	var choices: Array = _walkie_current.get("choices", [])
	if choices.is_empty():
		return false
	var on_last_line: bool = _walkie_line_idx >= maxi(0, _walkie_lines.size() - 1)
	return _walkie_phase == "awaiting" or (_walkie_phase == "speaking" and on_last_line)

func _rebuild_walkie_choice_buttons() -> void:
	if walkie_choices_row == null:
		return
	for ch in walkie_choices_row.get_children():
		ch.queue_free()
	if not _has_active_walkie_choices():
		walkie_choices_row.visible = false
		return
	var choices: Array = _walkie_current.get("choices", [])
	for c in choices:
		if typeof(c) != TYPE_DICTIONARY:
			continue
		var cd: Dictionary = c as Dictionary
		var k_str: String = String(cd.get("key", "1"))
		var lbl_str: String = String(cd.get("label", ""))
		var btn := Button.new()
		btn.text = "[%s] %s" % [k_str, lbl_str]
		btn.focus_mode = Control.FOCUS_NONE
		btn.add_theme_font_size_override("font_size", 12)
		btn.add_theme_stylebox_override("normal", _make_style(Color(0.02, 0.025, 0.02, 0.78), Color(0.886, 0.722, 0.341, 0.50), 1, 10, 4))
		btn.add_theme_stylebox_override("hover", _make_style(Color(0.11, 0.09, 0.04, 0.90), Color(0.886, 0.722, 0.341, 0.95), 1, 10, 4))
		btn.add_theme_color_override("font_color", Color(0.96, 0.92, 0.80))
		btn.pressed.connect(func() -> void: _select_walkie_choice(k_str))
		walkie_choices_row.add_child(btn)
	walkie_choices_row.visible = true

func _begin_walkie_typing(text: String) -> void:
	var w_cfg: Dictionary = dataset.get("walkieConfig", {}) if typeof(dataset.get("walkieConfig", null)) == TYPE_DICTIONARY else {}
	var char_sec: float = float(w_cfg.get("charTypeSec", 0.07))
	var max_type: float = float(w_cfg.get("maxTypeSec", 2.2))
	var hold_base: float = float(w_cfg.get("holdBaseSec", 2.0))
	var hold_per: float = float(w_cfg.get("holdPerCharSec", 0.05))
	var n_chars: int = text.length()
	_walkie_full_text = text
	_walkie_type_elapsed = 0.0
	_walkie_type_dur = minf(max_type, float(n_chars) * char_sec)
	_walkie_timer = _walkie_type_dur + hold_base + float(n_chars) * hold_per
	walkie_line_lbl.text = ""
	walkie_box.visible = true

func _select_walkie_choice(key_str: String) -> void:
	if not _has_active_walkie_choices():
		return
	var choices: Array = _walkie_current.get("choices", [])
	for c in choices:
		if typeof(c) != TYPE_DICTIONARY:
			continue
		var cd: Dictionary = c as Dictionary
		if String(cd.get("key", "")) == key_str:
			var stance: String = String(cd.get("stance", "probe"))
			if _walkie_stance_counts.has(stance):
				_walkie_stance_counts[stance] = int(_walkie_stance_counts[stance]) + 1
			_walkie_phase = "responding"
			walkie_choices_row.visible = false
			var reply_txt: String = String(cd.get("response", cd.get("reply", "……")))
			if _sfx_streams.has("walkie"):
				_sfx_walkie.stream = _sfx_streams["walkie"] as AudioStream
				_sfx_walkie.play()
			_begin_walkie_typing(reply_txt)
			return

func _end_walkie_beat() -> void:
	var w_cfg: Dictionary = dataset.get("walkieConfig", {}) if typeof(dataset.get("walkieConfig", null)) == TYPE_DICTIONARY else {}
	_walkie_current.clear()
	_walkie_lines.clear()
	_walkie_phase = "idle"
	_walkie_timer = 0.0
	_walkie_gap_timer = float(w_cfg.get("gapSec", 1.6))
	walkie_choices_row.visible = false
	walkie_box.visible = false

func _step_walkie(delta: float) -> void:
	# 躲柜 / 犯禁忌 / 弹窗期间原地冻结对讲机不吞台词
	var can_air: bool = (modal_open == "") and (hiding_wardrobe_id == "") and (_red_taboo_timer <= 0.0) and (_opera_taboo_timer <= 0.0)
	if not can_air:
		walkie_box.visible = false
		return

	if _walkie_enter_delay >= 0.0:
		_walkie_enter_delay -= delta
		if _walkie_enter_delay < 0.0:
			var enter_id: String = "start" if current_floor == 1 else ("floor_%d" % current_floor)
			_queue_walkie_beat(enter_id, 0.0)

	# 队内延迟倒计时
	for q in _walkie_queue:
		q["delay"] = maxf(0.0, float(q["delay"]) - delta)

	if _walkie_phase == "idle":
		if _walkie_gap_timer > 0.0:
			_walkie_gap_timer = maxf(0.0, _walkie_gap_timer - delta)
			walkie_box.visible = false
			return
		var ready_idx: int = -1
		for i in range(_walkie_queue.size()):
			if float(_walkie_queue[i]["delay"]) <= 0.0:
				ready_idx = i
				break
		if ready_idx < 0:
			walkie_box.visible = false
			return
		var item: Dictionary = _walkie_queue.pop_at(ready_idx)
		var beat_id: String = String(item["beat_id"])
		var custom_b: Dictionary = item.get("custom_beat", {})
		var beat: Dictionary = custom_b if not custom_b.is_empty() else _get_walkie_beat_spec(beat_id)
		if beat.is_empty():
			return
		_played_walkie_ids[beat_id] = true
		_walkie_current = beat
		var def_lines: Array = beat.get("defiantLines", [])
		if not def_lines.is_empty() and _is_walkie_defiant():
			_walkie_lines = def_lines
		else:
			_walkie_lines = beat.get("lines", [])
		if _walkie_lines.is_empty():
			_end_walkie_beat()
			return
		_walkie_line_idx = 0
		_walkie_phase = "speaking"
		walkie_speaker_lbl.text = String(beat.get("speaker", "何所长 · CH-04"))
		if bool(beat.get("coughBefore", false)):
			_play_sfx("cough", -4.0)
		if _sfx_streams.has("walkie"):
			_sfx_walkie.stream = _sfx_streams["walkie"] as AudioStream
			_sfx_walkie.play()
		_begin_walkie_typing(String(_walkie_lines[0]))
		_rebuild_walkie_choice_buttons()
		return

	walkie_box.visible = true

	# 逐字打字机动画
	if _walkie_phase == "speaking" or _walkie_phase == "responding":
		_walkie_type_elapsed += delta
		var ratio: float = 1.0 if _walkie_type_dur <= 0.01 else clampf(_walkie_type_elapsed / _walkie_type_dur, 0.0, 1.0)
		var shown_len: int = int(ceil(ratio * float(_walkie_full_text.length())))
		var prefix: String = _walkie_full_text.substr(0, shown_len)
		walkie_line_lbl.text = "“%s%s”" % [prefix, "▌" if shown_len < _walkie_full_text.length() else ""]

	_walkie_timer -= delta
	if _walkie_timer > 0.0:
		return

	if _walkie_phase == "responding":
		_end_walkie_beat()
		return

	if _walkie_phase == "awaiting":
		# 7 秒超时未按键 → 记为沉默，若有 silenceResponse 则播放何所长沉默回应
		_walkie_stance_counts["silent"] = int(_walkie_stance_counts.get("silent", 0)) + 1
		var sil: String = String(_walkie_current.get("silenceResponse", ""))
		if sil != "":
			_walkie_phase = "responding"
			walkie_choices_row.visible = false
			if _sfx_streams.has("walkie"):
				_sfx_walkie.stream = _sfx_streams["walkie"] as AudioStream
				_sfx_walkie.play()
			_begin_walkie_typing(sil)
		else:
			_end_walkie_beat()
		return

	# speaking 阶段结束当前句
	_walkie_line_idx += 1
	if _walkie_line_idx < _walkie_lines.size():
		_begin_walkie_typing(String(_walkie_lines[_walkie_line_idx]))
		_rebuild_walkie_choice_buttons()
	else:
		var choices: Array = _walkie_current.get("choices", [])
		if not choices.is_empty():
			var w_cfg: Dictionary = dataset.get("walkieConfig", {}) if typeof(dataset.get("walkieConfig", null)) == TYPE_DICTIONARY else {}
			_walkie_phase = "awaiting"
			_walkie_timer = float(w_cfg.get("replyWindowSec", 7.0))
			_rebuild_walkie_choice_buttons()
		else:
			_end_walkie_beat()

# ==============================================================================
# 主循环：心率(58..196 BPM & 过载猝死)、暗处幻觉、随机恐怖事件、应急电池、道具异变与着色器信号
# ==============================================================================

func _process(delta: float) -> void:
	if not active:
		return

	if _show_fps and lbl_fps != null:
		_fps_update_accum += delta
		if _fps_update_accum >= 0.25:
			_fps_update_accum = 0.0
			lbl_fps.text = "%d FPS" % Engine.get_frames_per_second()

	if toast_timer > 0.0:
		toast_timer -= delta
		if toast_timer <= 0.0:
			lbl_toast.visible = false
		elif toast_timer < 0.6:
			lbl_toast.modulate.a = clampf(toast_timer / 0.6, 0.0, 1.0)

	if _obj_bright_timer > 0.0:
		_obj_bright_timer -= delta
		lbl_objective.modulate.a = lerpf(lbl_objective.modulate.a, 0.88, clampf(delta * 6.0, 0.0, 1.0))
	else:
		lbl_objective.modulate.a = lerpf(lbl_objective.modulate.a, 0.28, clampf(delta * 2.0, 0.0, 1.0))

	# 0.75s 3D 扑杀演出
	if modal_open == "jumpscare":
		_jumpscare_timer -= delta
		var progress: float = clampf(1.0 - (_jumpscare_timer / 0.75), 0.0, 1.0)
		if ghost_node != null:
			ghost_node.global_position = _jumpscare_start_pos.lerp(_jumpscare_end_pos, pow(progress, 0.55))
			ghost_node.look_at(Vector3(player.global_position.x, ghost_node.global_position.y, player.global_position.z), Vector3.UP, true)
		_flash_white_pulse = maxf(0.0, _flash_white_pulse - delta * 2.2)
		shader_state_changed.emit(1.0, 0.65, _flash_white_pulse)
		if _jumpscare_timer <= 0.0:
			_show_death_modal(_jumpscare_reason)
		return

	# 1.6s 过层晕眩淡出
	if modal_open == "floor_collapse":
		_collapse_timer -= delta
		var p: float = clampf(1.0 - (_collapse_timer / 1.6), 0.0, 1.0)
		if player != null and player.camera != null:
			player.camera.rotation.z = lerpf(0.0, 0.22, p) + sin(p * 8.0) * 0.04 * (1.0 - p)
			player.set_look_angles(player.yaw, lerpf(player.pitch, -0.58, delta * 1.8))
		collapse_fade_rect.color = Color(0.0, 0.0, 0.0, clampf(pow(p, 1.35) * 0.94, 0.0, 0.95))
		shader_state_changed.emit(0.15 * (1.0 - p), clampf(p * 1.15, 0.0, 1.0), 0.0)
		if _collapse_timer <= 0.0:
			if player != null and player.camera != null:
				player.camera.rotation.z = 0.0
			_show_floor_clear_modal()
		return

	# 电表核对界面实时驱动 4 户机械铝盘转动与电弧闪烁
	if modal_open == "meter":
		_meter_anim_time += delta
		for card in meter_dial_cards:
			if card.visible:
				card.tick_anim(_meter_anim_time)

	if modal_open != "":
		crosshair_ctrl.visible = false
		lbl_prompt.visible = false
		lbl_lock_hint.visible = false
		overload_banner.visible = false
		_flash_white_pulse = maxf(0.0, _flash_white_pulse - delta * 2.4)
		shader_state_changed.emit(_red_panic_cur * 0.3, _darkness_exposure * 0.35, _flash_white_pulse)
		return

	# ---- 正常巡楼实机逻辑 ----
	_floor_elapsed_sec += delta
	_run_elapsed_sec += delta
	_update_top_left_osd(false)
	_step_pending_knock_reactions(delta)
	_step_breaker_blackout_penalty(delta)

	# 1. 手电电量消耗 + 警告音 + 低电钨丝闪烁同步 + 防软锁应急电池刷新
	if player.flashlight_on:
		battery_pct = maxf(0.0, battery_pct - delta * 0.28)
		if battery_pct <= 22.0 and not _low_bat_warned:
			_low_bat_warned = true
			_play_sfx("low_bat", -3.0)
			show_toast("手电电量偏低，灯丝开始发暗闪烁……", 2.8)
		if battery_pct <= 0.0 and not _bat_depleted_warned:
			_bat_depleted_warned = true
			player.flashlight_on = false
			player.set_role_visuals(false, false)
			_play_sfx("bat_empty", -2.0)
			show_toast("干电池耗尽！摸黑找电池补给。", 3.2, true)
	player.set_flashlight_battery_ratio(battery_pct / 100.0)
	_step_battery_respawn(delta)

	var prev_bars := int(ceil(bat_icon.pct / 20.0))
	bat_icon.pct = battery_pct
	bat_icon.pulse_t += delta
	if battery_pct <= 22.0 or int(ceil(battery_pct / 20.0)) != prev_bars:
		bat_icon.queue_redraw()

	# 2. 衣柜屏息体力更新
	if hiding_wardrobe_id != "":
		var holding_space: bool = Input.is_key_pressed(KEY_SPACE) and (not _breath_exhausted)
		if holding_space:
			breath_pct = maxf(0.0, breath_pct - 24.0 * delta)
			if breath_pct <= 0.0:
				_breath_exhausted = true
		else:
			breath_pct = minf(100.0, breath_pct + 28.0 * delta)
			if _breath_exhausted and breath_pct >= 30.0:
				_breath_exhausted = false
		breath_bar.value = breath_pct
		breath_box.visible = true
	else:
		breath_pct = minf(100.0, breath_pct + 32.0 * delta)
		breath_box.visible = false

	# 3. 1F 沉浸式引导步进 / 3D 射线聚焦 / 林素秋 AI / 守则禁忌 / 随机恐怖事件 / 对讲机 / 道具异变
	if tutorial_active:
		safety_period_active = true
		if tutorial_step == 0:
			var moved_d: float = Vector2(player.global_position.x - _tutorial_spawn_pos.x, player.global_position.z - _tutorial_spawn_pos.z).length()
			if moved_d > 2.6:
				_advance_tutorial_step(1)
		elif tutorial_step == 2 and _tutorial_red_delay >= 0.0:
			_tutorial_red_delay -= delta
			if _tutorial_red_delay <= 0.0:
				_begin_tutorial_red_drill()
		elif tutorial_step == 4:
			_tutorial_signoff_timer -= delta
			if _tutorial_signoff_timer <= 0.0:
				_complete_tutorial_seamlessly(false)

	_scan_interaction_focus()
	_step_ghost(delta)
	_step_taboos(delta)
	_step_horror_triggers(delta)
	_step_walkie(delta)

	if floor_builder.has_method("update_prop_progression") and player.camera != null:
		var stage: int = _compute_progression_stage()
		var cam_fwd: Vector3 = (-player.camera.global_transform.basis.z).normalized()
		floor_builder.call("update_prop_progression", stage, player.global_position, cam_fwd, delta)

	# 4. 暗处暴露 & 暗处幻觉引擎
	var is_in_dark: bool = (not player.flashlight_on) and (hiding_wardrobe_id == "") and (_red_taboo_timer <= 0.0)
	if is_in_dark:
		_darkness_exposure = minf(1.0, _darkness_exposure + delta * 0.16)
	else:
		_darkness_exposure = maxf(0.0, _darkness_exposure - delta * 0.52)
	_step_hallucinations(delta, is_in_dark)
	_update_screen_tint_overlay()

	# 5. 原版 58..196 BPM 心率 & 急性直视压力 & 6.5s 心源性猝死倒计时
	var hb_cfg: Dictionary = dataset.get("heartbeatConfig", {}) if typeof(dataset.get("heartbeatConfig", null)) == TYPE_DICTIONARY else {}
	var min_bpm: float = float(hb_cfg.get("minBpm", 58.0))
	var max_bpm: float = float(hb_cfg.get("maxBpm", 196.0))
	var lethal_bpm: float = float(hb_cfg.get("lethalBpmThreshold", 180.0))
	var lethal_hold: float = float(hb_cfg.get("lethalHoldSeconds", 6.5))
	var decay_rate: float = float(hb_cfg.get("overloadDecayRatePerSec", 1.9))
	var calm_still: float = float(hb_cfg.get("standstillCalmRatePerSec", 0.26))
	var calm_move: float = float(hb_cfg.get("movingCalmRatePerSec", 0.055))
	var hide_mult: float = float(hb_cfg.get("hidingCalmMultiplier", 1.35))

	var gdist: float = 999.0
	var ghost_closeness: float = 0.0
	if ghost_node != null and ghost_node.visible and not safety_period_active:
		gdist = ghost_node.global_position.distance_to(player.global_position)
		ghost_closeness = clampf(1.0 - (gdist / 15.0), 0.0, 1.0)

	var gaze: float = _compute_ghost_gaze_intensity()
	var is_stationary: bool = Vector2(player.velocity.x, player.velocity.z).length() < 0.25
	var is_hiding: bool = hiding_wardrobe_id != ""

	if not tutorial_active:
		if gaze > 0.12:
			var prox_boost: float = 1.30 if gdist < 4.5 else 1.05
			var freeze_damp: float = 0.45 if is_stationary else 1.0
			_acute_stress = clampf(_acute_stress + (0.24 + gaze * 0.34) * prox_boost * freeze_damp * delta, 0.0, 1.0)
		elif _horror_active_timer > 0.0:
			_acute_stress = clampf(_acute_stress + 0.10 * delta, 0.0, 1.0)
		elif is_stationary:
			var dp: float = 1.0 if is_hiding else (0.72 if is_in_dark else 1.0)
			var hb: float = hide_mult if is_hiding else 1.0
			_acute_stress = clampf(_acute_stress - calm_still * dp * hb * delta, 0.0, 1.0)
		else:
			var dp2: float = 1.0 if is_hiding else (0.55 if is_in_dark else 1.0)
			var hb2: float = hide_mult if is_hiding else 1.0
			_acute_stress = clampf(_acute_stress - calm_move * dp2 * hb2 * delta, 0.0, 1.0)

	var dwell_t: float = 0.34 * (1.0 - exp(-_floor_elapsed_sec / 52.0))
	var recent_w: float = 0.0
	for ts in _trigger_timestamps_sec:
		var age: float = _run_elapsed_sec - ts
		if age >= 0.0 and age <= 45.0:
			recent_w += pow(0.5, age / 22.0)
	var freq_t: float = 0.44 * (1.0 - exp(-recent_w * 0.56))
	var act_boost: float = 0.16 if _horror_active_timer > 0.0 else 0.0
	var dark_t: float = 0.07 if is_in_dark else 0.0
	var amb_t: float = minf(0.60, dwell_t + freq_t + act_boost + dark_t + ghost_closeness * 0.25)
	var calm_relief: float = 0.06 if (is_stationary and gaze <= 0.1) else 0.0
	var raw_tension: float = maxf(amb_t - calm_relief, amb_t * 0.52 + _acute_stress * 0.58 + gaze * 0.20)
	var tension: float = clampf(raw_tension, 0.0, 1.0)
	var target_bpm: float = min_bpm + (max_bpm - min_bpm) * tension
	heart_rate_bpm = lerpf(heart_rate_bpm, target_bpm, clampf(delta * 3.0, 0.0, 1.0))
	_peak_bpm = maxi(_peak_bpm, int(round(heart_rate_bpm)))

	if not tutorial_active:
		if heart_rate_bpm >= lethal_bpm:
			_cardiac_overload_sec = minf(lethal_hold, _cardiac_overload_sec + delta)
			if _cardiac_overload_sec >= lethal_hold:
				_begin_jumpscare_sequence("cardiac_arrest", "", "心率持续过载超过 6.5 秒，引发心源性猝死。")
				return
		else:
			_cardiac_overload_sec = maxf(0.0, _cardiac_overload_sec - decay_rate * delta)
	_update_overload_banner()

	var stress_norm: float = clampf((heart_rate_bpm - 80.0) / 106.0, 0.0, 1.0)
	if player.has_method("update_heartbeat_bpm"):
		player.update_heartbeat_bpm(heart_rate_bpm, stress_norm, delta)
	else:
		player.update_ghost_heartbeat(gdist, delta)

	var violation_panic: float = clampf(_red_taboo_violation_sec * 0.25 + _opera_violation_sec * 0.22 + (_cardiac_overload_sec / maxf(1.0, lethal_hold)) * 0.45, 0.0, 0.65)
	var target_red: float = clampf(maxf(ghost_closeness * 0.65, _red_taboo_visual * 0.52) + violation_panic, 0.0, 1.0)
	_red_panic_cur = lerpf(_red_panic_cur, target_red, clampf(delta * 4.0, 0.0, 1.0))

	var low_bat_dark: float = clampf((22.0 - battery_pct) / 22.0, 0.0, 1.0) * 0.28 if battery_pct < 22.0 else 0.0
	var wardrobe_dark: float = 0.42 if hiding_wardrobe_id != "" else 0.0
	var dark_vig: float = clampf(_darkness_exposure * 0.56 + low_bat_dark + wardrobe_dark, 0.0, 0.92)

	_flash_white_pulse = maxf(0.0, _flash_white_pulse - delta * 2.8)
	shader_state_changed.emit(_red_panic_cur, dark_vig, _flash_white_pulse)

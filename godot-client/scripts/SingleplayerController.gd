class_name SingleplayerController
extends Node

## 《幸福里 404：夜间抄表守则》Godot 4.8 单机 1F–7F 完整玩法引擎 & 极简恐怖 HUD
## 包含：真实 3D 视线射线聚焦、Grid BFS 无穿墙林素秋状态机 AI（巡逻/探头/推门追捕/衣柜嗅探/手电闪退/0.75s 3D 扑杀）、
## 守则 3 红灯禁令（关灯静止+跺脚破除）、守则 4 戏腔禁令（低头规避）、守则 5 敲门核验多声效反馈、
## 动态心率与暗处暴露驱动胶片着色器、道具背身异变、何所长 CH-04 电影字幕对讲机、
## 1.6s 过层晕眩淡出与极简无冗余 1999 恐怖 HUD + Esc 暂停菜单。

signal return_to_title_requested
signal shader_state_changed(red_panic: float, darkness_vignette: float, flash_white: float)
signal floor_changed(floor_num: int)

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

		# 暗影轮廓提升亮/暗走廊可读性
		draw_rect(Rect2(1.0, 2.0, 30.0, 11.0), Color(0.0, 0.0, 0.0, 0.45), true)
		draw_rect(Rect2(0.5, 1.5, 30.0, 11.0), outline_col, false, 1.2)
		draw_rect(Rect2(31.0, 4.5, 3.0, 5.0), outline_col, true)

		var bars: int = clampi(int(ceil(pct / 20.0)), 0, 5)
		if pct <= 0.5:
			bars = 0
		for i in range(bars):
			draw_rect(Rect2(3.0 + float(i) * 5.2, 3.5, 3.8, 7.0), col, true)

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
var modal_open: String = "" # "" | "meter" | "note" | "rules" | "pause" | "jumpscare" | "floor_collapse" | "death" | "ending" | "floor_clear"
var active_meter_id: String = ""
var _floor_elapsed_sec: float = 0.0
var _last_timer_sec_shown: int = -1

# 1F 沉浸式零说教新手教程状态机（user://sp_progress.cfg 轻量化持久化）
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
var _nav_nodes: Array = []           # Array[Vector3]
var _nav_adj: Array = []             # Array[Array[{to: int, door_id: String}]]
var _nav_wall_segs: Array = []       # Array[{x1, z1, x2, z2}]
var _nav_grid_valid: bool = false
var _nav_cell_size: float = 3.2
var _nav_cols: int = 11
var _nav_rows: int = 11
var _nav_center0_x: float = -16.0
var _nav_center0_z: float = -16.0
var _nav_cell_to_idx: Dictionary = {} # row * cols + col -> node idx

# 屏息与衣柜躲藏
var breath_pct: float = 100.0
var _breath_exhausted: bool = false
var _wardrobe_unsafe_accum: float = 0.0

# 守则 3（红灯禁令）& 守则 4（戏腔禁令）
var _red_taboo_cooldown: float = 24.0
var _red_taboo_timer: float = 0.0
var _red_taboo_still_sec: float = 0.0
var _red_taboo_visual: float = 0.0
var _red_taboo_violated_once: bool = false
var _red_taboo_violation_sec: float = 0.0

var _opera_taboo_cooldown: float = 32.0
var _opera_taboo_timer: float = 0.0
var _opera_grace_sec: float = 0.0
var _opera_violation_sec: float = 0.0
var _opera_violated_once: bool = false

# 敲门计数（规则 5 多样化响应）
var _knock_counts: Dictionary = {}
var _linked_resident_door_ids: Dictionary = {}

# 心率 / 暗处暴露 / 胶片着色素状态
var heart_rate_bpm: float = 68.0
var _darkness_exposure: float = 0.0
var _flash_white_pulse: float = 0.0
var _red_panic_cur: float = 0.0

# 0.75s 扑杀 & 1.6s 过层晕眩演出
var _jumpscare_timer: float = 0.0
var _jumpscare_reason: String = ""
var _jumpscare_start_pos: Vector3 = Vector3.ZERO
var _jumpscare_end_pos: Vector3 = Vector3.ZERO
var _collapse_timer: float = 0.0

# 何所长 CH-04 非阻塞字幕对讲机
var _played_walkie_ids: Dictionary = {}
var _walkie_queue: Array = []
var _walkie_current: Dictionary = {}
var _walkie_line_idx: int = 0
var _walkie_timer: float = 0.0
var _walkie_awaiting_choice: bool = false
var _walkie_reply_showing: bool = false
var _walkie_enter_delay: float = -1.0

# 真实 .ogg 音效播放器（零合成）
var _sfx: AudioStreamPlayer
var _sfx_taboo: AudioStreamPlayer
var _sfx_walkie: AudioStreamPlayer
var _sfx_streams: Dictionary = {}

# HUD 控件（极简 1999 恐怖风格）
var hud_root: Control
var lbl_floor: Label
var bat_icon: MinimalBatteryIcon
var lbl_notes: Label
var lbl_objective: Label
var lbl_tutorial_whisper: Label
var _obj_bright_timer: float = 5.0
var lbl_toast: Label
var toast_timer: float = 0.0
var toast_duration: float = 2.8

var crosshair_dot: ColorRect
var lbl_prompt: Label
var lbl_lock_hint: Label

var taboo_banner: PanelContainer
var taboo_lbl: Label

var breath_box: VBoxContainer
var breath_lbl: Label
var breath_bar: ProgressBar

var walkie_box: VBoxContainer
var walkie_speaker_lbl: Label
var walkie_line_lbl: Label
var walkie_choices_lbl: Label

var collapse_fade_rect: ColorRect

# 弹窗
var meter_modal: PanelContainer
var meter_title_lbl: Label
var meter_body_lbl: RichTextLabel
var meter_note_lbl: Label
var _meter_anim_time: float = 0.0
var _meter_refresh_accum: float = 0.0

var note_modal: PanelContainer
var note_title_lbl: Label
var note_body_lbl: RichTextLabel

var rules_modal: PanelContainer
var rules_body_lbl: RichTextLabel

var pause_modal: PanelContainer
var pause_title_lbl: Label
var pause_pixel_btn: Button
var pause_tutorial_btn: Button

var overlay_modal: PanelContainer
var overlay_title_lbl: Label
var overlay_body_lbl: RichTextLabel
var overlay_btn_primary: Button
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
	set_active(false)

func _load_tutorial_progress() -> void:
	var cfg := ConfigFile.new()
	if cfg.load(PROGRESS_CFG_PATH) == OK:
		tutorial_completed = bool(cfg.get_value("tutorial", "completed", false))
	else:
		tutorial_completed = false

func _save_tutorial_progress() -> void:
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
		["buzz", "rule_violation_buzz.ogg"],
		["walkie", "walkie_squelch.ogg"],
		["flatline", "cardiac_flatline.ogg"],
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
		shader_state_changed.emit(0.0, 0.0, 0.0)

func start_floor(floor_num: int, keep_notes: bool = true, skip_tutorial: bool = false) -> void:
	current_floor = clampi(floor_num, 1, 7)
	if not keep_notes:
		collected_note_floors.clear()
	collected_keys.clear()
	unlocked_doors.clear()
	_knock_counts.clear()
	_linked_resident_door_ids.clear()
	hiding_wardrobe_id = ""
	modal_open = ""
	active_meter_id = ""
	safety_period_active = true
	battery_pct = 100.0
	_low_bat_warned = false
	_bat_depleted_warned = false
	_floor_elapsed_sec = 0.0
	_last_timer_sec_shown = -1

	tutorial_active = (current_floor == 1) and (not skip_tutorial) and (not tutorial_completed)
	tutorial_step = 0
	_tutorial_red_delay = -1.0
	_tutorial_signoff_timer = 0.0

	# 重置 AI / 禁忌 / 演出 / 对讲状态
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
	_red_taboo_still_sec = 0.0
	_red_taboo_visual = 0.0
	_red_taboo_violated_once = false
	_red_taboo_violation_sec = 0.0

	_opera_taboo_cooldown = randf_range(28.0, 40.0)
	_opera_taboo_timer = 0.0
	_opera_grace_sec = 0.0
	_opera_violation_sec = 0.0
	_opera_violated_once = false

	heart_rate_bpm = 68.0
	_darkness_exposure = 0.0
	_flash_white_pulse = 0.0
	_red_panic_cur = 0.0
	_jumpscare_timer = 0.0
	_collapse_timer = 0.0

	_played_walkie_ids.clear()
	_walkie_queue.clear()
	_walkie_current.clear()
	_walkie_line_idx = 0
	_walkie_timer = 0.0
	_walkie_awaiting_choice = false
	_walkie_reply_showing = false
	_walkie_enter_delay = 2.6

	_hide_all_modals()
	if collapse_fade_rect != null:
		collapse_fade_rect.color = Color(0.0, 0.0, 0.0, 0.0)
	if taboo_banner != null:
		taboo_banner.visible = false
	if breath_box != null:
		breath_box.visible = false
	if walkie_box != null:
		walkie_box.visible = false

	floor_data = floor_builder.build_floor(current_floor)
	set_active(true)

	# 精准关闭室内干燥楼层的雨声（消除户外雨声泄漏！）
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
		if tagline != "":
			show_toast("%dF %s · %s" % [current_floor, String(theme.get("name", "")), tagline], 3.6)

	floor_changed.emit(current_floor)
	shader_state_changed.emit(0.0, 0.0, 0.0)

func _align_1f_duty_office_key() -> void:
	# 将 1F 黄铜钥匙显著摆放在暖灯传达室老周木桌前沿（避开万用表/台灯/台账本），微微提亮黄铜反光方便一眼辨认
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
		_walkie_awaiting_choice = false
		_walkie_reply_showing = false
	_walkie_queue.append({
		"id": bid,
		"speaker": "何所长 · CH-04",
		"lines": lines,
		"choices": [],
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
	_red_taboo_visual = 0.0
	_save_tutorial_progress()
	if floor_builder != null and floor_builder.has_method("set_red_taboo_intensity"):
		floor_builder.call("set_red_taboo_intensity", 0.0)
	_apply_tutorial_beacon()
	_refresh_tutorial_whisper()
	_refresh_objective_text(true)
	# 无缝切入正式 1F 巡楼（零黑屏、零重加载；若已核过首表则远距释放林素秋巡逻）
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
	_walkie_awaiting_choice = false
	_walkie_reply_showing = false
	_apply_tutorial_beacon()
	_refresh_tutorial_whisper()

func debug_set_red_taboo(intensity: float) -> void:
	var clamped: float = clampf(intensity, 0.0, 1.0)
	_red_taboo_visual = clamped
	_red_taboo_timer = 12.0 if clamped > 0.05 else 0.0
	_red_taboo_still_sec = 0.0
	_red_taboo_violation_sec = 0.0
	if floor_builder != null and floor_builder.has_method("set_red_taboo_intensity"):
		floor_builder.call("set_red_taboo_intensity", clamped)
	_red_panic_cur = clampf(clamped * 0.56, 0.0, 1.0)
	shader_state_changed.emit(_red_panic_cur, clampf(clamped * 0.16, 0.0, 0.92), 0.0)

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

	# 收集全部实心墙线段（排除门楣 lintel 与矮护栏）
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
			# 自动兼容 originX 为格心(-16.0) 或 格角(-17.6) 两种约定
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

			# 仅连接无实心墙阻隔或有门洞连通的相邻网格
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

	# 回退：若尚无 grid 字段，从 ghostAnchors + doors + spawn 自动构建无穿墙可见路点图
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
			# 优先不隔墙的最近格点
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

	# 100% 保留 35 骨林素秋 Blender GLB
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
	ghost_node.visible = false # 探索安全期结束后显现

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
# 极简 1999 恐怖 UI 构建（彻底清除冗余调试栏与常驻色块）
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

func show_toast(text: String, sec: float = 2.8) -> void:
	lbl_toast.text = text
	lbl_toast.modulate.a = 1.0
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

	# 过层晕眩全屏淡黑遮罩（默认完全透明）
	collapse_fade_rect = ColorRect.new()
	collapse_fade_rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	collapse_fade_rect.color = Color(0.0, 0.0, 0.0, 0.0)
	collapse_fade_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud_root.add_child(collapse_fade_rect)

	# 1. 屏幕中心微点准星（静息 3px 骨白，聚焦时扩张为 6px 暖金）
	crosshair_dot = ColorRect.new()
	crosshair_dot.color = Color(0.94, 0.90, 0.82, 0.68)
	crosshair_dot.set_anchors_preset(Control.PRESET_CENTER)
	crosshair_dot.offset_left = -1
	crosshair_dot.offset_right = 2
	crosshair_dot.offset_top = -1
	crosshair_dot.offset_bottom = 2
	crosshair_dot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud_root.add_child(crosshair_dot)

	# 准星正下方单行无框交互提示（无聚焦时彻底隐藏！）
	lbl_prompt = Label.new()
	lbl_prompt.set_anchors_preset(Control.PRESET_CENTER)
	lbl_prompt.offset_left = -260
	lbl_prompt.offset_right = 260
	lbl_prompt.offset_top = 18
	lbl_prompt.offset_bottom = 44
	lbl_prompt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl_prompt.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_style_shadow_label(lbl_prompt, 14, Color(0.98, 0.90, 0.68, 0.95))
	lbl_prompt.visible = false
	hud_root.add_child(lbl_prompt)

	# 鼠标未锁定时极淡的微提醒（无背景框）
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

	# 2. 左上角：彻底无边框的极简 OSD（1F · 00:12 + 5格微电池 + 仅拾取后显示的 笔记 X/6）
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

	# 3. 顶部居中：无边框 1 行极简目标低语（无变化时自动淡化）与 1F 沉浸式引导轻语（二选一零堆叠）
	lbl_objective = Label.new()
	lbl_objective.set_anchors_preset(Control.PRESET_CENTER_TOP)
	lbl_objective.offset_left = -260
	lbl_objective.offset_right = 260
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
	lbl_toast.offset_left = -360
	lbl_toast.offset_right = 360
	lbl_toast.offset_top = 46
	lbl_toast.offset_bottom = 72
	lbl_toast.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl_toast.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_style_shadow_label(lbl_toast, 14, Color(0.98, 0.90, 0.64, 0.94))
	lbl_toast.visible = false
	hud_root.add_child(lbl_toast)

	# 4. 情境浮层：守则 3 红灯 / 守则 4 戏腔微横幅（仅激活时显现）
	taboo_banner = PanelContainer.new()
	taboo_banner.add_theme_stylebox_override("panel", _make_accent_style(Color(0.14, 0.03, 0.03, 0.76), Color(0.96, 0.22, 0.18), 3))
	taboo_banner.set_anchors_preset(Control.PRESET_CENTER_TOP)
	taboo_banner.offset_left = -240
	taboo_banner.offset_right = 240
	taboo_banner.offset_top = 76
	taboo_banner.offset_bottom = 110
	taboo_banner.mouse_filter = Control.MOUSE_FILTER_IGNORE
	taboo_banner.visible = false
	hud_root.add_child(taboo_banner)

	taboo_lbl = Label.new()
	taboo_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_style_shadow_label(taboo_lbl, 14, Color(1.0, 0.86, 0.82))
	taboo_banner.add_child(taboo_lbl)

	# 5. 情境浮层：衣柜屏息细条（仅藏身衣柜时显现）
	breath_box = VBoxContainer.new()
	breath_box.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	breath_box.offset_left = -130
	breath_box.offset_right = 130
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
	breath_bar.custom_minimum_size = Vector2(260, 6)
	var b_bg := StyleBoxFlat.new()
	b_bg.bg_color = Color(0.06, 0.07, 0.06, 0.65)
	var b_fg := StyleBoxFlat.new()
	b_fg.bg_color = Color(0.86, 0.84, 0.72, 0.88)
	breath_bar.add_theme_stylebox_override("background", b_bg)
	breath_bar.add_theme_stylebox_override("fill", b_fg)
	breath_box.add_child(breath_bar)

	# 6. 何所长 CH-04 电影字幕对讲机（无边框底部字幕 + 内联 [1][2][3] 回复）
	walkie_box = VBoxContainer.new()
	walkie_box.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	walkie_box.offset_left = -380
	walkie_box.offset_right = 380
	walkie_box.offset_top = -112
	walkie_box.offset_bottom = -22
	walkie_box.add_theme_constant_override("separation", 4)
	walkie_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	walkie_box.visible = false
	hud_root.add_child(walkie_box)

	walkie_speaker_lbl = Label.new()
	walkie_speaker_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_style_shadow_label(walkie_speaker_lbl, 11, Color(0.86, 0.68, 0.36, 0.88))
	walkie_box.add_child(walkie_speaker_lbl)

	walkie_line_lbl = Label.new()
	walkie_line_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	walkie_line_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD
	_style_shadow_label(walkie_line_lbl, 15, Color(0.96, 0.93, 0.84, 0.96))
	walkie_box.add_child(walkie_line_lbl)

	walkie_choices_lbl = Label.new()
	walkie_choices_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	walkie_choices_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD
	_style_shadow_label(walkie_choices_lbl, 12, Color(0.98, 0.84, 0.44, 0.92))
	walkie_choices_lbl.visible = false
	walkie_box.add_child(walkie_choices_lbl)

	# ---- 弹窗 1：电表箱特写核对（实时旋转铝盘指示 + 电压/读数表） ----
	meter_modal = PanelContainer.new()
	meter_modal.add_theme_stylebox_override("panel", _make_style(Color(0.05, 0.06, 0.05, 0.95), Color(0.78, 0.62, 0.30, 0.85), 2, 18, 14))
	meter_modal.set_anchors_preset(Control.PRESET_CENTER)
	meter_modal.offset_left = -340
	meter_modal.offset_right = 340
	meter_modal.offset_top = -235
	meter_modal.offset_bottom = 235
	meter_modal.visible = false
	hud_root.add_child(meter_modal)
	var mv := VBoxContainer.new()
	mv.add_theme_constant_override("separation", 10)
	meter_modal.add_child(mv)
	meter_title_lbl = Label.new()
	meter_title_lbl.add_theme_font_size_override("font_size", 19)
	meter_title_lbl.add_theme_color_override("font_color", Color(0.98, 0.90, 0.68))
	mv.add_child(meter_title_lbl)
	meter_body_lbl = RichTextLabel.new()
	meter_body_lbl.bbcode_enabled = true
	meter_body_lbl.size_flags_vertical = Control.SIZE_EXPAND_FILL
	mv.add_child(meter_body_lbl)
	meter_note_lbl = Label.new()
	meter_note_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD
	meter_note_lbl.add_theme_color_override("font_color", Color(1.0, 0.42, 0.36))
	mv.add_child(meter_note_lbl)
	var mbtns := HBoxContainer.new()
	mbtns.add_theme_constant_override("separation", 10)
	mv.add_child(mbtns)
	var btn_sign := Button.new()
	btn_sign.text = "[E] 正常 · 签字通过"
	btn_sign.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	btn_sign.add_theme_stylebox_override("normal", _make_style(Color(0.09, 0.26, 0.17), Color(0.42, 0.86, 0.56)))
	btn_sign.pressed.connect(func() -> void: _submit_meter_decision("sign"))
	mbtns.add_child(btn_sign)
	var btn_flag := Button.new()
	btn_flag.text = "[Q] 异常 · 红笔拒签"
	btn_flag.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	btn_flag.add_theme_stylebox_override("normal", _make_style(Color(0.42, 0.09, 0.09), Color(0.94, 0.34, 0.30)))
	btn_flag.pressed.connect(func() -> void: _submit_meter_decision("flag"))
	mbtns.add_child(btn_flag)
	var btn_close_m := Button.new()
	btn_close_m.text = "[Esc] 关箱"
	btn_close_m.pressed.connect(_close_modal)
	mbtns.add_child(btn_close_m)

	# ---- 弹窗 2：老周手写笔记 ----
	note_modal = PanelContainer.new()
	note_modal.add_theme_stylebox_override("panel", _make_style(Color(0.11, 0.09, 0.07, 0.96), Color(0.74, 0.62, 0.38, 0.85), 2, 20, 16))
	note_modal.set_anchors_preset(Control.PRESET_CENTER)
	note_modal.offset_left = -330
	note_modal.offset_right = 330
	note_modal.offset_top = -230
	note_modal.offset_bottom = 230
	note_modal.visible = false
	hud_root.add_child(note_modal)
	var nv := VBoxContainer.new()
	nv.add_theme_constant_override("separation", 10)
	note_modal.add_child(nv)
	note_title_lbl = Label.new()
	note_title_lbl.add_theme_font_size_override("font_size", 19)
	note_title_lbl.add_theme_color_override("font_color", Color(0.98, 0.90, 0.68))
	nv.add_child(note_title_lbl)
	note_body_lbl = RichTextLabel.new()
	note_body_lbl.bbcode_enabled = true
	note_body_lbl.size_flags_vertical = Control.SIZE_EXPAND_FILL
	nv.add_child(note_body_lbl)
	var btn_close_n := Button.new()
	btn_close_n.text = "收进兜里 [Esc / E]"
	btn_close_n.pressed.connect(_close_modal)
	nv.add_child(btn_close_n)

	# ---- 弹窗 3：木夹板 6 条守则（底部含简洁键位速查） ----
	rules_modal = PanelContainer.new()
	rules_modal.add_theme_stylebox_override("panel", _make_style(Color(0.10, 0.08, 0.06, 0.96), Color(0.74, 0.22, 0.18, 0.88), 2, 20, 16))
	rules_modal.set_anchors_preset(Control.PRESET_CENTER)
	rules_modal.offset_left = -350
	rules_modal.offset_right = 350
	rules_modal.offset_top = -260
	rules_modal.offset_bottom = 260
	rules_modal.visible = false
	hud_root.add_child(rules_modal)
	var rv := VBoxContainer.new()
	rv.add_theme_constant_override("separation", 8)
	rules_modal.add_child(rv)
	var rt := Label.new()
	rt.text = "城南供电所 · 夜间抄表守则（1999 铅印本）"
	rt.add_theme_font_size_override("font_size", 18)
	rt.add_theme_color_override("font_color", Color(0.98, 0.90, 0.70))
	rv.add_child(rt)
	rules_body_lbl = RichTextLabel.new()
	rules_body_lbl.bbcode_enabled = true
	rules_body_lbl.size_flags_vertical = Control.SIZE_EXPAND_FILL
	rv.add_child(rules_body_lbl)
	var key_cheat := Label.new()
	key_cheat.text = "操作速查：WASD 移动 · Shift 冲刺 · E 交互/开关门 · R 敲门 · F 手电 · Space 跺脚/屏息 · 1/2/3 对讲回复 · F2 像素 · Esc 暂停"
	key_cheat.autowrap_mode = TextServer.AUTOWRAP_WORD
	key_cheat.add_theme_font_size_override("font_size", 11)
	key_cheat.add_theme_color_override("font_color", Color(0.72, 0.70, 0.62))
	rv.add_child(key_cheat)
	var btn_close_r := Button.new()
	btn_close_r.text = "收起木夹板 [Tab / Esc]"
	btn_close_r.pressed.connect(_close_modal)
	rv.add_child(btn_close_r)

	# ---- 弹窗 4：极简 Esc 暂停菜单（选层调试 1F–7F 与新手引导开关收纳于此） ----
	pause_modal = PanelContainer.new()
	pause_modal.add_theme_stylebox_override("panel", _make_accent_style(Color(0.05, 0.05, 0.05, 0.92), Color(0.76, 0.18, 0.16), 3))
	pause_modal.set_anchors_preset(Control.PRESET_CENTER)
	pause_modal.offset_left = -215
	pause_modal.offset_right = 215
	pause_modal.offset_top = -210
	pause_modal.offset_bottom = 210
	pause_modal.visible = false
	hud_root.add_child(pause_modal)
	var pv := VBoxContainer.new()
	pv.add_theme_constant_override("separation", 10)
	pause_modal.add_child(pv)

	pause_title_lbl = Label.new()
	pause_title_lbl.text = "暂停巡楼 · 1F"
	pause_title_lbl.add_theme_font_size_override("font_size", 19)
	pause_title_lbl.add_theme_color_override("font_color", Color(0.96, 0.90, 0.76))
	pv.add_child(pause_title_lbl)

	var btn_resume := Button.new()
	btn_resume.text = "继续巡楼  [Esc]"
	btn_resume.add_theme_stylebox_override("normal", _make_accent_style(Color(0.11, 0.12, 0.11, 0.9), Color(0.84, 0.68, 0.34), 2))
	btn_resume.pressed.connect(func() -> void:
		_close_modal()
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	)
	pv.add_child(btn_resume)

	var btn_rules := Button.new()
	btn_rules.text = "查看守则  [Tab]"
	btn_rules.pressed.connect(func() -> void:
		pause_modal.visible = false
		_play_sfx("paper")
		modal_open = "rules"
		rules_modal.visible = true
	)
	pv.add_child(btn_rules)

	pause_pixel_btn = Button.new()
	pause_pixel_btn.text = "切换画质  [F2] · Forward+ 高清"
	pause_pixel_btn.pressed.connect(func() -> void:
		if player != null:
			player.pixel_mode = not player.pixel_mode
			player.pixel_mode_toggled.emit(player.pixel_mode)
			_update_pause_pixel_label()
	)
	pv.add_child(pause_pixel_btn)

	pause_tutorial_btn = Button.new()
	pause_tutorial_btn.text = "跳过新手引导"
	pause_tutorial_btn.pressed.connect(func() -> void:
		if tutorial_active:
			_close_modal()
			_complete_tutorial_seamlessly(true)
			Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
		else:
			tutorial_completed = false
			_save_tutorial_progress()
			start_floor(1, true, false)
			Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	)
	pv.add_child(pause_tutorial_btn)

	var dbg_lbl := Label.new()
	dbg_lbl.text = "选层调试 (1F–7F)"
	dbg_lbl.add_theme_font_size_override("font_size", 11)
	dbg_lbl.add_theme_color_override("font_color", Color(0.68, 0.66, 0.60))
	pv.add_child(dbg_lbl)

	var floor_row := HBoxContainer.new()
	floor_row.add_theme_constant_override("separation", 4)
	pv.add_child(floor_row)
	for f in range(1, 8):
		var fb := Button.new()
		fb.text = "%dF" % f
		fb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var floor_i: int = f
		fb.pressed.connect(func() -> void: start_floor(floor_i, true))
		floor_row.add_child(fb)

	var btn_home := Button.new()
	btn_home.text = "返回主菜单"
	btn_home.add_theme_stylebox_override("normal", _make_accent_style(Color(0.16, 0.06, 0.06, 0.9), Color(0.84, 0.22, 0.18), 2))
	btn_home.pressed.connect(func() -> void:
		set_active(false)
		return_to_title_requested.emit()
	)
	pv.add_child(btn_home)

	# ---- 弹窗 5：过层 / 死亡 / 三结局 ----
	overlay_modal = PanelContainer.new()
	overlay_modal.add_theme_stylebox_override("panel", _make_style(Color(0.06, 0.03, 0.03, 0.96), Color(0.82, 0.22, 0.18, 0.88), 2, 22, 18))
	overlay_modal.set_anchors_preset(Control.PRESET_CENTER)
	overlay_modal.offset_left = -335
	overlay_modal.offset_right = 335
	overlay_modal.offset_top = -225
	overlay_modal.offset_bottom = 225
	overlay_modal.visible = false
	hud_root.add_child(overlay_modal)
	var ov := VBoxContainer.new()
	ov.add_theme_constant_override("separation", 12)
	overlay_modal.add_child(ov)
	overlay_title_lbl = Label.new()
	overlay_title_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	overlay_title_lbl.add_theme_font_size_override("font_size", 23)
	ov.add_child(overlay_title_lbl)
	overlay_body_lbl = RichTextLabel.new()
	overlay_body_lbl.bbcode_enabled = true
	overlay_body_lbl.size_flags_vertical = Control.SIZE_EXPAND_FILL
	ov.add_child(overlay_body_lbl)
	var ob := HBoxContainer.new()
	ob.add_theme_constant_override("separation", 10)
	ov.add_child(ob)
	overlay_btn_primary = Button.new()
	overlay_btn_primary.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ob.add_child(overlay_btn_primary)
	overlay_btn_secondary = Button.new()
	overlay_btn_secondary.text = "返回主菜单"
	overlay_btn_secondary.pressed.connect(func() -> void:
		set_active(false)
		return_to_title_requested.emit()
	)
	ob.add_child(overlay_btn_secondary)

func _update_pause_pixel_label() -> void:
	if pause_pixel_btn != null and player != null:
		pause_pixel_btn.text = "切换画质  [F2] · 540p 复古像素" if player.pixel_mode else "切换画质  [F2] · Forward+ 高清"
	if pause_tutorial_btn != null:
		pause_tutorial_btn.text = "跳过新手引导" if tutorial_active else "重温 1F 新手引导"

func _populate_rules_text() -> void:
	if rules_body_lbl == null:
		return
	rules_body_lbl.clear()
	for r in dataset.get("rules", []):
		rules_body_lbl.append_text("[color=#f4cf6a][b]第 %d 条 · %s[/b][/color]\n" % [int(r["id"]), String(r["title"])])
		rules_body_lbl.append_text("[color=#e5dcc2]%s[/color]\n" % String(r["body"]))
		var hw: Variant = r.get("handwrittenNote", null)
		if typeof(hw) == TYPE_DICTIONARY:
			var hwd: Dictionary = hw
			var c_hex: String = "#ff6b61" if String(hwd.get("color", "red")) == "red" else "#60a5fa"
			rules_body_lbl.append_text("[color=%s]批注：%s[/color]\n" % [c_hex, String(hwd.get("text", ""))])
		rules_body_lbl.append_text("\n")

func _hide_all_modals() -> void:
	if active_meter_id != "" and floor_builder != null and floor_builder.has_method("set_meter_door_open"):
		floor_builder.call("set_meter_door_open", active_meter_id, false)
	active_meter_id = ""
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

func _unhandled_input(event: InputEvent) -> void:
	if not active or not (event is InputEventKey) or not event.pressed or event.echo:
		return
	var kc: int = int(event.keycode)

	# 演出锁定期间忽略按键
	if modal_open == "jumpscare" or modal_open == "floor_collapse":
		return

	if kc == KEY_TAB:
		if modal_open == "rules":
			_close_modal()
			get_viewport().set_input_as_handled()
		elif modal_open == "" or modal_open == "pause":
			_hide_all_modals()
			_play_sfx("paper")
			modal_open = "rules"
			rules_modal.visible = true
			_obj_bright_timer = 5.0
			player.input_enabled = false
			Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
			get_viewport().set_input_as_handled()
		return

	if modal_open == "pause":
		if kc == KEY_ESCAPE:
			_close_modal()
			get_viewport().set_input_as_handled()
		return

	if modal_open == "meter":
		if kc == KEY_E:
			_submit_meter_decision("sign")
			get_viewport().set_input_as_handled()
		elif kc == KEY_Q:
			_submit_meter_decision("flag")
			get_viewport().set_input_as_handled()
		elif kc == KEY_ESCAPE:
			_close_modal()
			get_viewport().set_input_as_handled()
		return

	if modal_open == "note":
		if kc == KEY_E or kc == KEY_ESCAPE:
			_close_modal()
			get_viewport().set_input_as_handled()
		return

	if modal_open == "rules" and kc == KEY_ESCAPE:
		_close_modal()
		get_viewport().set_input_as_handled()
		return

	if modal_open != "":
		return

	if kc == KEY_ESCAPE:
		modal_open = "pause"
		pause_title_lbl.text = "暂停巡楼 · %dF" % current_floor
		_update_pause_pixel_label()
		pause_modal.visible = true
		player.input_enabled = false
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
		get_viewport().set_input_as_handled()
		return

	# 非阻塞对讲机 [1][2][3] 回复
	if _walkie_awaiting_choice and (kc == KEY_1 or kc == KEY_2 or kc == KEY_3):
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
	# 1F 新手教程 Step 3 红灯禁令实战演练：关手电站定后按 Space 立刻驱散并进入 Step 4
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
	# 守则 3 红灯禁令：关灯原地站定 1.5s 后按 Space 重跺脚立刻破除！
	if _red_taboo_timer > 0.0:
		if (not player.flashlight_on) and _red_taboo_still_sec >= 1.5:
			_red_taboo_timer = 0.0
			_red_taboo_still_sec = 0.0
			_red_taboo_violation_sec = 0.0
			_flash_white_pulse = maxf(_flash_white_pulse, 0.72)
			_play_sfx("sign", -5.0)
			show_toast("重跺震散了走廊红雾。", 2.6)
		elif player.flashlight_on:
			_play_sfx("buzz", -5.0)
			show_toast("红灯还在！必须先按 [F] 关手电并原地站定！", 2.4)
		else:
			show_toast("再站定片刻（%.1fs）再重跺！" % maxf(0.1, 1.5 - _red_taboo_still_sec), 1.8)

# ==============================================================================
# 规则 5 敲门核验 & 全部交互动作
# ==============================================================================

func _trigger_door_knock() -> void:
	if player.has_method("play_fp_action"):
		player.play_fp_action("knock")
	_play_sfx("knock", -2.5)

	var target_unit: Variant = floor_data.get("blackoutTargetUnit", null)
	var matched_rd: Dictionary = {}
	var matched_pos := Vector3.ZERO
	var matched_key: String = ""

	# 优先使用准星聚焦的住户门
	if not _current_focus.is_empty() and String(_current_focus.get("kind", "")) == "resident_door":
		var fdata: Variant = _current_focus.get("data", null)
		if typeof(fdata) == TYPE_DICTIONARY:
			matched_rd = fdata as Dictionary
			matched_pos = Vector3(float(matched_rd.get("wallX", matched_rd.get("x", player.global_position.x))), 1.35, float(matched_rd.get("wallZ", matched_rd.get("z", player.global_position.z))))
			matched_key = String(_current_focus.get("id", ""))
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
	if target_unit != null and String(target_unit) != "" and suf == String(target_unit):
		_play_3d_sfx("sfx/cough_behind_door.ogg", matched_pos, -2.0)
		show_toast("门内传来苍老咳嗽两声……核验完成，听完快走。", 3.5)
		return

	# 非停电红灯户：真实多样 .ogg 响应（挠门 / 反锁插销 / 闷撞 / 收音机掐断 / 死寂）
	var cnt: int = int(_knock_counts.get(matched_key, 0))
	_knock_counts[matched_key] = cnt + 1
	var h: int = (absi(matched_key.hash()) + cnt) % 5
	match h:
		0:
			_play_3d_sfx("sfx/scratch_behind_door.ogg", matched_pos, -3.0)
			show_toast("门板后传来细碎的指甲抓挠声……", 2.6)
		1:
			_play_3d_sfx("sfx/deadbolt_click.ogg", matched_pos, -3.0)
			show_toast("门后咔哒一声反锁了插销。", 2.4)
		2:
			_play_3d_sfx("sfx/door_thud_behind.ogg", matched_pos, -2.5)
			show_toast("门内沉闷撞了一下，随即没了动静。", 2.6)
		3:
			_play_3d_sfx("sfx/radio_cutoff.ogg", matched_pos, -3.5)
			show_toast("老收音机沙沙响了两秒，猛地掐断了。", 2.6)
		_:
			show_toast("门后死寂无声。", 2.0)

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
				show_toast("门锁着！需要先找到：%s" % String(d.get("requiredKeyLabel", "钥匙")), 2.6)
				return
			if req_key != null and String(req_key) != "" and not unlocked_doors.has(id):
				unlocked_doors[id] = true
				if floor_builder.has_method("unlock_door_visual"):
					floor_builder.call("unlock_door_visual", id)
				_play_sfx("unlock", -2.5)
				show_toast("铜钥匙拧开了挂锁。", 2.0)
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
			battery_pct = minf(100.0, battery_pct + 45.0)
			_low_bat_warned = battery_pct < 22.0
			_bat_depleted_warned = false
			player.set_flashlight_battery_ratio(battery_pct / 100.0)
			if not player.flashlight_on:
				player.flashlight_on = true
				player.set_role_visuals(false, false)
			_play_sfx("bat")
			show_toast("更换干电池 · 手电恢复至 %d%%" % int(round(battery_pct)), 2.2)
		"note":
			var np: Dictionary = floor_builder.note_pickup
			np["collected"] = true
			(np["root"] as Node3D).visible = false
			collected_note_floors[current_floor] = true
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
	# 若林素秋在追捕中或就在附近，切换至衣柜嗅探态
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

func _pull_breaker(bid: String) -> void:
	var rec: Dictionary = floor_builder.breakers_by_id[bid]
	if bool(rec["pulled"]):
		show_toast("该电闸已拉合完毕", 1.8)
		return
	var bdata: Dictionary = rec["data"]
	var req: Variant = bdata.get("requiresBreakerId", null)
	if req != null and String(req) != "":
		var req_rec: Dictionary = floor_builder.breakers_by_id.get(String(req), {})
		if not bool(req_rec.get("pulled", false)):
			_play_sfx("buzz")
			show_toast("顺序错误！4F 必须先拉副闸，再合主闸！", 3.0)
			return
	_end_safety_period()
	rec["pulled"] = true
	(rec["light"] as OmniLight3D).light_color = Color(0.28, 0.92, 0.54)
	if player.has_method("play_fp_action"):
		player.play_fp_action("pull_breaker")
	_play_sfx("breaker")
	show_toast("已拉合：%s" % String(bdata.get("label", "配电总闸")), 2.6)
	_trigger_walkie_event("breaker")
	_refresh_objective_text(true)
	_check_floor_complete()

# ==============================================================================
# 电表箱特写核对（实时旋转铝盘指示 + 3D 表箱门开合）
# ==============================================================================

func _open_meter_modal(mid: String) -> void:
	var rec: Dictionary = floor_builder.meters_by_id[mid]
	if bool(rec["checked"]):
		show_toast("该表箱已核验登记", 1.8)
		return
	_end_safety_period()
	active_meter_id = mid
	modal_open = "meter"
	_meter_anim_time = 0.0
	_meter_refresh_accum = 0.0
	player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

	if floor_builder.has_method("set_meter_door_open"):
		floor_builder.call("set_meter_door_open", mid, true)
	_play_sfx("door", -6.0)

	var m: Dictionary = rec["data"]
	var man: Dictionary = m.get("manifest", {}) if typeof(m.get("manifest", null)) == TYPE_DICTIONARY else {}
	meter_title_lbl.text = String(m.get("label", "电表箱核对"))
	var dn: Variant = man.get("doorNote", null)
	meter_note_lbl.text = "箱门内侧红字：%s" % String(dn) if (dn != null and String(dn) != "") else ""
	_render_meter_modal_body()
	meter_modal.visible = true

func _render_meter_modal_body() -> void:
	if active_meter_id == "" or not floor_builder.meters_by_id.has(active_meter_id):
		return
	var rec: Dictionary = floor_builder.meters_by_id[active_meter_id]
	var m: Dictionary = rec["data"]
	var man: Dictionary = m.get("manifest", {}) if typeof(m.get("manifest", null)) == TYPE_DICTIONARY else {}
	var spin_fwd := ["◐", "◓", "◑", "◒"]
	var spin_rev := ["◒", "◑", "◓", "◐"]
	var tick_slow: int = int(floor(_meter_anim_time * 3.5)) % 4
	var tick_fast: int = int(floor(_meter_anim_time * 16.0)) % 2

	meter_body_lbl.clear()
	meter_body_lbl.append_text("[color=#c9bfa0]%s[/color]\n\n" % String(man.get("inspectorHint", "请核对表盘读数与铝盘转向：")))
	meter_body_lbl.append_text("[color=#8b8676]户号      电压        读数 (kWh)       铝盘与电源灯状态[/color]\n")
	meter_body_lbl.append_text("[color=#3b3a34]─────────────────────────────────────────────────────────[/color]\n")

	for dial in man.get("dials", []):
		var spd: float = float(dial.get("discSpeed", 1.0))
		var sparking: bool = bool(dial.get("sparking", false))
		var led: String = String(dial.get("ledState", "normal"))
		var volt_txt: String = "220V"
		var spd_txt: String = "↻ %s 缓慢正转" % spin_fwd[tick_slow]
		var col: String = "#89f0ad"
		if sparking or spd > 5.0:
			volt_txt = "380V⚡"
			spd_txt = ("%s 高速疯转 + 蓝白电弧！" % ("⚡" if tick_fast == 0 else "✦"))
			col = "#60c5ff"
		elif spd < -0.1:
			volt_txt = "-220V"
			spd_txt = "↺ %s 逆向倒转 + 焦纸灰！" % spin_rev[tick_slow]
			col = "#ff786c"
		elif led == "red_alert":
			volt_txt = "  0V "
			spd_txt = "%s 暗红电源灯常亮（停电户）" % ("●" if tick_fast == 0 else "◉")
			col = "#ff6b61"
		elif absf(spd) < 0.05:
			volt_txt = "  0V "
			spd_txt = "○ 停转（断电）"
			col = "#9ca3af"
		meter_body_lbl.append_text("[color=%s]%-6s  %-7s  %-14s  %s[/color]\n" % [
			col,
			String(dial.get("unitCode", "404")) + "室",
			volt_txt,
			String(dial.get("kwhReading", "0000.0")),
			spd_txt
		])

func _submit_meter_decision(decision: String) -> void:
	if active_meter_id == "" or not floor_builder.meters_by_id.has(active_meter_id):
		return
	var mid: String = active_meter_id
	var rec: Dictionary = floor_builder.meters_by_id[mid]
	var man: Dictionary = rec["data"].get("manifest", {})
	var is_anom: bool = bool(man.get("isAnomalous", false))
	var is_master: bool = bool(man.get("isMasterMeter", false))

	var checked_before: int = 0
	for mr in floor_builder.meters_by_id.values():
		if bool(mr["checked"]):
			checked_before += 1

	_hide_all_modals()

	# 7F「四〇四 · 全楼总表」直接决定三结局
	if is_master:
		if decision == "sign":
			_show_ending("hidden")
		elif collected_note_floors.size() >= 6:
			_show_ending("true")
		else:
			_show_ending("normal")
		return

	# 签错异常表立即触发 0.75s 3D 林素秋扑杀！（1F 教程 Step 2 提供安全网保护）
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
			show_toast("异常表必须按 [Q] 红笔拒签！请重新核对。", 3.2)
			player.input_enabled = true
			return
		_begin_jumpscare_sequence("你在异常表上签了字——「楼是认纸的」。")
		return

	if not is_anom and decision == "flag":
		_play_sfx("buzz")
		show_toast("这块表走势正常，不可误报拒签！请重新核对。", 2.8)
		player.input_enabled = true
		return

	rec["checked"] = true
	rec["decision"] = decision
	(rec["light"] as OmniLight3D).light_color = Color(0.28, 0.94, 0.56)
	if rec.has("label") and rec["label"] is Label3D:
		(rec["label"] as Label3D).text = "%s ✓" % String(rec["data"].get("label", "电表"))

	if player.has_method("play_fp_action"):
		player.play_fp_action("sign")
	if decision == "flag":
		_play_sfx("red_pen", -2.0)
		show_toast("已用红笔标记异常拒签。", 2.4)
	else:
		_play_sfx("sign", -2.5)
		show_toast("核验签字登记完成。", 2.2)

	player.input_enabled = true
	if tutorial_active and tutorial_step <= 2:
		tutorial_step = 2
		_tutorial_red_delay = 1.2
		_apply_tutorial_beacon()
	elif checked_before == 0:
		_trigger_walkie_event("first_meter")
	_refresh_objective_text(true)
	_check_floor_complete()

func _open_note_modal(note_spec: Dictionary) -> void:
	modal_open = "note"
	player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	note_title_lbl.text = "%s（%s）" % [String(note_spec.get("title", "老周笔记")), String(note_spec.get("dateStamp", ""))]
	note_body_lbl.clear()
	for p in note_spec.get("paragraphs", []):
		note_body_lbl.append_text("[color=#ede2c2]%s[/color]\n\n" % String(p))
	note_body_lbl.append_text("[color=#ff6f61]%s[/color]" % String(note_spec.get("marginNote", "")))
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
# 0.75s 3D 扑杀演出 & 1.6s 晕眩淡出过层 & 三结局
# ==============================================================================

func _begin_jumpscare_sequence(reason: String) -> void:
	_hide_all_modals()
	modal_open = "jumpscare"
	_jumpscare_timer = 0.75
	_jumpscare_reason = reason
	hiding_wardrobe_id = ""
	if breath_box != null:
		breath_box.visible = false
	if taboo_banner != null:
		taboo_banner.visible = false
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

func _show_death_modal(reason: String) -> void:
	modal_open = "death"
	player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	_play_sfx("flatline", -4.0)

	overlay_title_lbl.text = "失联 · %dF 录像带走带卡滞" % current_floor
	overlay_title_lbl.add_theme_color_override("font_color", Color(1.0, 0.34, 0.30))
	overlay_body_lbl.clear()
	overlay_body_lbl.append_text("[color=#f5d8d4]%s\n\n点击下方按钮倒带重查本层。[/color]" % reason)
	for c in overlay_btn_primary.pressed.get_connections():
		overlay_btn_primary.pressed.disconnect(c["callable"])
	overlay_btn_primary.text = "倒带重查 %dF" % current_floor
	overlay_btn_primary.pressed.connect(func() -> void:
		_play_sfx("vcr_rewind", -4.0)
		start_floor(current_floor, true)
	)
	overlay_modal.visible = true

func _show_ending(kind: String) -> void:
	modal_open = "ending"
	player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	var endings: Dictionary = dataset.get("endings", {})
	var ed: Dictionary = endings.get(kind, {})
	overlay_title_lbl.text = "%s — %s" % [String(ed.get("title", "结局")), String(ed.get("badge", ""))]
	overlay_title_lbl.add_theme_color_override("font_color", Color(0.98, 0.84, 0.42) if kind == "true" else Color(0.76, 0.88, 0.98))
	overlay_body_lbl.clear()
	for p in ed.get("paragraphs", []):
		overlay_body_lbl.append_text("[color=#efe4c8]%s[/color]\n\n" % String(p))
	for c in overlay_btn_primary.pressed.get_connections():
		overlay_btn_primary.pressed.disconnect(c["callable"])
	overlay_btn_primary.text = "从 1F 重新巡楼"
	overlay_btn_primary.pressed.connect(func() -> void: start_floor(1, false))
	overlay_modal.visible = true

func _check_floor_complete() -> void:
	for rec in floor_builder.meters_by_id.values():
		if not bool(rec["checked"]):
			return
	for rec in floor_builder.breakers_by_id.values():
		if not bool(rec["pulled"]):
			return
	if current_floor >= 7:
		return
	# 启动 1.6s 晕眩淡出，随后弹出 END OF TAPE
	modal_open = "floor_collapse"
	_collapse_timer = 1.6
	_red_taboo_timer = 0.0
	_opera_taboo_timer = 0.0
	if floor_builder.has_method("set_red_taboo_intensity"):
		floor_builder.call("set_red_taboo_intensity", 0.0)
	if taboo_banner != null:
		taboo_banner.visible = false
	if walkie_box != null:
		walkie_box.visible = false
	player.input_enabled = false
	_play_sfx("vcr_eject", -4.0)

func _show_floor_clear_modal() -> void:
	modal_open = "floor_clear"
	player.input_enabled = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	overlay_title_lbl.text = "END OF TAPE · %dF 巡查封存" % current_floor
	overlay_title_lbl.add_theme_color_override("font_color", Color(0.58, 0.94, 0.68))
	overlay_body_lbl.clear()
	overlay_body_lbl.append_text("[color=#e5ddc0]本层电表与配电闸已全部处理完毕。\n录像带已自动退仓封存，准备插入下一盘磁带进入 %dF。[/color]" % (current_floor + 1))
	for c in overlay_btn_primary.pressed.get_connections():
		overlay_btn_primary.pressed.disconnect(c["callable"])
	overlay_btn_primary.text = "插入下一盘带 · 前往 %dF" % (current_floor + 1)
	var next_f: int = current_floor + 1
	overlay_btn_primary.pressed.connect(func() -> void: start_floor(next_f, true))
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
		crosshair_dot.visible = false
		lbl_prompt.visible = false
		lbl_lock_hint.visible = false
		return

	if player == null or player.camera == null:
		return

	crosshair_dot.visible = true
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
			# 地面干电池须真实低头瞄准，防止平视墙面/桌面时误触发 [E] 拾取干电池
			if player.pitch > -0.18:
				return
			min_align = 0.88
		elif kind == "key" or kind == "note":
			min_align = 0.80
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
		if bool(rec["checked"]):
			continue
		var d: Dictionary = rec["data"]
		var my: float = float(d.get("y", 1.54))
		var pos := Vector3(float(d["x"]), my, float(d["z"]))
		var ix: float = float(d.get("interactX", d["x"]))
		var iz: float = float(d.get("interactZ", d["z"]))
		var los_p := Vector3(lerpf(pos.x, ix, 0.35), my, lerpf(pos.z, iz, 0.35))
		consider.call("meter", String(id), pos, los_p, 2.7, "[E] 核对 %s" % String(d.get("label", "电表箱")), RID(), 0.0, d)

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
		consider.call("battery", String(id), pos, pos + Vector3(0.0, 0.12, 0.0), 2.4, "[E] 拾取干电池", RID(), -0.05, d)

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

	# 住户门（支持 scene-builder 的 resident_doors_by_id，亦兼容 floor_data.residentDoors 的 wallX/wallZ 与 unitCode）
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

	# 极简动态准星与单行无框提示（无聚焦时彻底隐藏提示！）
	if not _current_focus.is_empty():
		crosshair_dot.color = Color(1.0, 0.84, 0.36, 0.96)
		crosshair_dot.offset_left = -3
		crosshair_dot.offset_right = 3
		crosshair_dot.offset_top = -3
		crosshair_dot.offset_bottom = 3
		lbl_prompt.text = String(_current_focus["label"])
		lbl_prompt.visible = true
		lbl_lock_hint.visible = false
	else:
		crosshair_dot.color = Color(0.94, 0.90, 0.82, 0.68)
		crosshair_dot.offset_left = -1
		crosshair_dot.offset_right = 2
		crosshair_dot.offset_top = -1
		crosshair_dot.offset_bottom = 2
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

func _step_ghost(delta: float) -> void:
	if ghost_node == null or safety_period_active or modal_open != "":
		return

	# 0.14s 闪退转移演出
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

	# 检测玩家手电直射林素秋（早期触发 0.14s 闪退转移，后期造成短暂受光硬直）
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

	# 视线与感知距离判定
	var has_los: bool = false
	if not hidden_in_wardrobe and dist < 13.0:
		has_los = _has_line_of_sight_3d(gpos + Vector3(0.0, 1.4, 0.0), ppos + Vector3(0.0, 1.3, 0.0), RID(), 0.45)

	var detect_range: float = 10.5 if player.flashlight_on else 5.2
	if ghost_state != "wardrobe_stalk":
		if (not hidden_safe) and has_los and dist < detect_range:
			if ghost_state != "pursuing":
				_play_3d_sfx("sfx/ghost_whisper.ogg", gpos, -2.5)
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

	# 状态机执行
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
				# 站在衣柜前嗅探 4.5 秒：玩家必须熄灯且按住 Space 屏息！
				var face_w := Vector3(float(wdata["x"]), gpos.y, float(wdata["z"]))
				if gpos.distance_to(face_w) > 0.15:
					ghost_node.look_at(face_w, Vector3.UP, true)
				_play_ghost_anim("wardrobe_sniff", 1.0)
				if not _ghost_sniff_started:
					_ghost_sniff_started = true
					_play_3d_sfx("sfx/wardrobe_sniff.ogg", gpos, -1.0)
					show_toast("她停在柜门外了……快按住 [Space] 屏住呼吸！", 3.2)
				var holding_breath: bool = Input.is_key_pressed(KEY_SPACE) and (not _breath_exhausted) and breath_pct > 2.0
				if player.flashlight_on or (not holding_breath):
					_wardrobe_unsafe_accum += delta
					if player.flashlight_on or _wardrobe_unsafe_accum >= 1.45:
						_begin_jumpscare_sequence("她在衣柜缝里听见了你的喘息声。")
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
				# 仅在无墙阻隔时直线逼近，严禁穿墙
				if not _segment_hits_any_wall(Vector3(gpos.x, 0.0, gpos.z), Vector3(ppos.x, 0.0, ppos.z)):
					_step_ghost_toward(ppos, delta, spd_chase)
			else:
				_move_ghost_along_path(delta, spd_chase)
			_ghost_push_doors_nearby()
			_play_ghost_anim("glide_pursuit", 1.18)

			if (not hidden_safe) and ghost_node.global_position.distance_to(ppos) < 1.12:
				_begin_jumpscare_sequence("林素秋在黑暗走廊中追上了你。")

		_: # patrol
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
# 守则 3（红灯禁令）& 守则 4（戏腔禁令）
# ==============================================================================

func _step_taboos(delta: float) -> void:
	if modal_open != "":
		taboo_banner.visible = false
		return

	# 1F 新手教程 Step 3 引导式安全红灯禁令（非致死、不弹大框，仅由顶部无框轻语提示）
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

	# 守则 3：走廊红灯禁令
	if _red_taboo_timer > 0.0:
		_red_taboo_timer = maxf(0.0, _red_taboo_timer - delta)
		_red_taboo_visual = lerpf(_red_taboo_visual, 1.0, clampf(delta * 3.0, 0.0, 1.0))
		if floor_builder.has_method("set_red_taboo_intensity"):
			floor_builder.call("set_red_taboo_intensity", _red_taboo_visual)

		var horiz_spd: float = Vector2(player.velocity.x, player.velocity.z).length()
		if (not player.flashlight_on) and horiz_spd < 0.28 and hiding_wardrobe_id == "":
			_red_taboo_still_sec += delta
		elif horiz_spd >= 0.35 or player.flashlight_on:
			_red_taboo_still_sec = 0.0

		if player.flashlight_on and horiz_spd > 0.45:
			_red_taboo_violation_sec += delta
			if not _red_taboo_violated_once and _red_taboo_violation_sec >= 0.75:
				_red_taboo_violated_once = true
				_play_sfx("buzz", -3.0)
				_alert_ghost_to_player()

		taboo_banner.visible = true
		if _red_taboo_still_sec >= 1.5 and not player.flashlight_on:
			taboo_lbl.text = "红灯禁令 · 按 [Space] 重跺脚破除！（%ds）" % ceili(_red_taboo_timer)
			taboo_lbl.add_theme_color_override("font_color", Color(1.0, 0.90, 0.56))
		else:
			taboo_lbl.text = "红灯禁令 · 按 [F] 关手电并原地站定（%ds）" % ceili(_red_taboo_timer)
			taboo_lbl.add_theme_color_override("font_color", Color(1.0, 0.78, 0.74))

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
				_red_taboo_timer = 14.0
				_red_taboo_still_sec = 0.0
				_red_taboo_violated_once = false
				_red_taboo_violation_sec = 0.0
				_play_taboo_sfx("sub_impact", -4.0)

	# 守则 4：远处戏腔禁令（与红灯互斥，永不同时触发）
	if _opera_taboo_timer > 0.0:
		_opera_taboo_timer = maxf(0.0, _opera_taboo_timer - delta)
		_opera_grace_sec += delta
		var looking_down: bool = player.pitch < -0.42
		if (not looking_down) and _opera_grace_sec > 1.4 and hiding_wardrobe_id == "":
			_opera_violation_sec += delta
			if not _opera_violated_once and _opera_violation_sec >= 1.1:
				_opera_violated_once = true
				_play_sfx("buzz", -4.0)
				_alert_ghost_to_player()

		taboo_banner.visible = true
		if looking_down:
			taboo_lbl.text = "戏腔禁令 · 保持低头，等戏声过去……（%ds）" % ceili(_opera_taboo_timer)
			taboo_lbl.add_theme_color_override("font_color", Color(0.86, 0.88, 0.78))
		else:
			taboo_lbl.text = "戏腔禁令 · 低头看脚下，切勿抬头张望！（%ds）" % ceili(_opera_taboo_timer)
			taboo_lbl.add_theme_color_override("font_color", Color(1.0, 0.80, 0.54))

		if _opera_taboo_timer <= 0.0:
			_opera_taboo_cooldown = randf_range(34.0, 48.0)
	else:
		if _red_taboo_timer <= 0.0:
			taboo_banner.visible = false
			if hiding_wardrobe_id == "":
				_opera_taboo_cooldown -= delta
				if _opera_taboo_cooldown <= 0.0:
					_opera_taboo_timer = 10.0
					_opera_grace_sec = 0.0
					_opera_violation_sec = 0.0
					_opera_violated_once = false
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
# 何所长 CH-04 非阻塞对讲机字幕
# ==============================================================================

func _get_fallback_walkie_beat(trigger_name: String) -> Dictionary:
	if trigger_name == "enter":
		match current_floor:
			1:
				return {
					"id": "fb_f1_enter",
					"trigger": "enter",
					"speaker": "何所长 · CH-04",
					"lines": ["陈默，进 1F 了？照着木夹板把表查完，别听楼里胡扯。"],
					"choices": [
						{"key": "1", "label": "收到，马上查表", "reply": "这就对了，利索点，四点前交单。"},
						{"key": "2", "label": "老周真是请假了吗", "reply": "少打听！干完今晚的活自然给你补休。"},
					],
				}
			3:
				return {
					"id": "fb_f3_enter",
					"trigger": "enter",
					"speaker": "何所长 · CH-04",
					"lines": ["3F 停电了，碰见暗红灯亮的停电户按守则先敲门，听完就走。"],
					"choices": [],
				}
			6:
				return {
					"id": "fb_f6_enter",
					"trigger": "enter",
					"speaker": "何所长 · CH-04",
					"lines": ["404 那块表……能签就签了，别给所里添麻烦。"],
					"choices": [
						{"key": "1", "label": "异常表我绝不签", "reply": "……你跟老周一样倔。自己当心吧。"},
						{"key": "2", "label": "楼里到底烧死了谁", "reply": "滋啦——信号不好，抄完赶紧上天台！"},
					],
				}
	return {}

func _trigger_walkie_event(trigger_name: String) -> void:
	var beats_v: Variant = floor_data.get("walkieBeats", null)
	var matched: Array = []
	if typeof(beats_v) == TYPE_ARRAY:
		for b in (beats_v as Array):
			if typeof(b) == TYPE_DICTIONARY and String((b as Dictionary).get("trigger", "")) == trigger_name:
				matched.append(b)
	if matched.is_empty():
		var fb := _get_fallback_walkie_beat(trigger_name)
		if not fb.is_empty():
			matched.append(fb)

	for b in matched:
		var bid: String = String(b.get("id", "%d_%s" % [current_floor, trigger_name]))
		if _played_walkie_ids.has(bid):
			continue
		_played_walkie_ids[bid] = true
		_walkie_queue.append(b)

func _select_walkie_choice(key_str: String) -> void:
	if not _walkie_awaiting_choice or _walkie_current.is_empty():
		return
	var choices: Array = _walkie_current.get("choices", [])
	for c in choices:
		if typeof(c) != TYPE_DICTIONARY:
			continue
		var cd: Dictionary = c
		if String(cd.get("key", "")) == key_str:
			_walkie_awaiting_choice = false
			_walkie_reply_showing = true
			walkie_choices_lbl.visible = false
			var reply_txt: String = String(cd.get("reply", cd.get("response", "……")))
			walkie_line_lbl.text = "“%s”" % reply_txt
			_walkie_timer = clampf(2.4 + float(reply_txt.length()) * 0.08, 3.0, 5.2)
			if _sfx_streams.has("walkie"):
				_sfx_walkie.stream = _sfx_streams["walkie"] as AudioStream
				_sfx_walkie.play()
			return

func _step_walkie(delta: float) -> void:
	if modal_open != "":
		walkie_box.visible = false
		return

	if _walkie_enter_delay >= 0.0:
		_walkie_enter_delay -= delta
		if _walkie_enter_delay < 0.0:
			_trigger_walkie_event("enter")

	if _walkie_current.is_empty():
		if _walkie_queue.is_empty():
			walkie_box.visible = false
			return
		_walkie_current = _walkie_queue.pop_front()
		_walkie_line_idx = 0
		_walkie_awaiting_choice = false
		_walkie_reply_showing = false
		walkie_speaker_lbl.text = String(_walkie_current.get("speaker", "何所长 · CH-04"))
		walkie_choices_lbl.visible = false
		if _sfx_streams.has("walkie"):
			_sfx_walkie.stream = _sfx_streams["walkie"] as AudioStream
			_sfx_walkie.play()
		_show_current_walkie_line()
		return

	walkie_box.visible = true
	_walkie_timer -= delta
	if _walkie_timer > 0.0:
		return

	if _walkie_reply_showing or _walkie_awaiting_choice:
		_walkie_current.clear()
		_walkie_awaiting_choice = false
		_walkie_reply_showing = false
		walkie_box.visible = false
		return

	_walkie_line_idx += 1
	var lines: Array = _walkie_current.get("lines", [])
	if _walkie_line_idx < lines.size():
		_show_current_walkie_line()
	else:
		var choices: Array = _walkie_current.get("choices", [])
		if not choices.is_empty():
			_walkie_awaiting_choice = true
			var parts: PackedStringArray = PackedStringArray()
			for c in choices:
				if typeof(c) == TYPE_DICTIONARY:
					var cd: Dictionary = c
					parts.append("[%s] %s" % [String(cd.get("key", "1")), String(cd.get("label", ""))])
			walkie_choices_lbl.text = "   ".join(parts)
			walkie_choices_lbl.visible = true
			_walkie_timer = 8.5
		else:
			_walkie_current.clear()
			walkie_box.visible = false

func _show_current_walkie_line() -> void:
	var lines: Array = _walkie_current.get("lines", [])
	if _walkie_line_idx >= lines.size():
		_walkie_timer = 0.0
		return
	var line_txt: String = String(lines[_walkie_line_idx])
	walkie_line_lbl.text = "“%s”" % line_txt
	walkie_box.visible = true
	_walkie_timer = clampf(2.4 + float(line_txt.length()) * 0.075, 2.8, 5.4)

# ==============================================================================
# 主循环：心率、暗处暴露、手电电量、道具异变、演出与着色器信号
# ==============================================================================

func _process(delta: float) -> void:
	if not active:
		return

	# 顶部轻飘字淡出
	if toast_timer > 0.0:
		toast_timer -= delta
		if toast_timer <= 0.0:
			lbl_toast.visible = false
		elif toast_timer < 0.6:
			lbl_toast.modulate.a = clampf(toast_timer / 0.6, 0.0, 1.0)

	# 顶部目标低语动态亮度（静默探索自动淡至 0.28，变化或看守则时恢复 0.88）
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

	# 电表核对界面实时刷新旋转铝盘符号
	if modal_open == "meter":
		_meter_anim_time += delta
		_meter_refresh_accum += delta
		if _meter_refresh_accum >= 0.10:
			_meter_refresh_accum = 0.0
			_render_meter_modal_body()

	if modal_open != "":
		crosshair_dot.visible = false
		lbl_prompt.visible = false
		lbl_lock_hint.visible = false
		_flash_white_pulse = maxf(0.0, _flash_white_pulse - delta * 2.4)
		shader_state_changed.emit(_red_panic_cur * 0.3, _darkness_exposure * 0.35, _flash_white_pulse)
		return

	# ---- 正常巡楼实机逻辑 ----
	_floor_elapsed_sec += delta
	_update_top_left_osd(false)

	# 1. 手电电量消耗 + 警告音 + 低电钨丝闪烁同步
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
			show_toast("干电池耗尽！摸黑找电池补给。", 3.2)
	player.set_flashlight_battery_ratio(battery_pct / 100.0)

	# 刷新左上微电池图标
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

	# 3. 1F 沉浸式引导步进 / 3D 射线聚焦 / 林素秋 AI / 守则禁忌 / 对讲机 / 道具背身异变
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
	_step_walkie(delta)

	if floor_builder.has_method("update_prop_progression") and player.camera != null:
		var stage: int = _compute_progression_stage()
		var cam_fwd: Vector3 = (-player.camera.global_transform.basis.z).normalized()
		floor_builder.call("update_prop_progression", stage, player.global_position, cam_fwd, delta)

	# 4. 动态心率 (64..168 BPM) + 暗处暴露 + 胶片着色器信号
	var ghost_closeness: float = 0.0
	if ghost_node != null and ghost_node.visible and not safety_period_active:
		var gdist: float = ghost_node.global_position.distance_to(player.global_position)
		ghost_closeness = clampf(1.0 - (gdist / 15.0), 0.0, 1.0)

	if (not player.flashlight_on) and hiding_wardrobe_id == "" and _red_taboo_timer <= 0.0:
		_darkness_exposure = minf(1.0, _darkness_exposure + delta * 0.16)
	else:
		_darkness_exposure = maxf(0.0, _darkness_exposure - delta * 0.52)

	var target_bpm: float = 66.0
	target_bpm += ghost_closeness * 68.0
	if ghost_state == "pursuing" or ghost_state == "wardrobe_stalk":
		target_bpm += 18.0
	if _red_taboo_timer > 0.0:
		target_bpm += 22.0 + minf(24.0, _red_taboo_violation_sec * 14.0)
	if _opera_taboo_timer > 0.0:
		target_bpm += 16.0 + minf(22.0, _opera_violation_sec * 12.0)
	target_bpm += _darkness_exposure * 18.0
	target_bpm += clampf((100.0 - player.sprint_stamina) * 0.12, 0.0, 12.0)
	target_bpm = clampf(target_bpm, 64.0, 168.0)
	heart_rate_bpm = lerpf(heart_rate_bpm, target_bpm, clampf(delta * 2.4, 0.0, 1.0))

	var stress_norm: float = clampf((heart_rate_bpm - 80.0) / 84.0, 0.0, 1.0)
	if player.has_method("update_heartbeat_bpm"):
		player.update_heartbeat_bpm(heart_rate_bpm, stress_norm, delta)
	else:
		var fallback_d: float = 999.0 if (ghost_node == null or not ghost_node.visible) else ghost_node.global_position.distance_to(player.global_position)
		player.update_ghost_heartbeat(fallback_d, delta)

	var violation_panic: float = clampf(_red_taboo_violation_sec * 0.25 + _opera_violation_sec * 0.22, 0.0, 0.45)
	var target_red: float = clampf(maxf(ghost_closeness * 0.65, _red_taboo_visual * 0.52) + violation_panic, 0.0, 1.0)
	_red_panic_cur = lerpf(_red_panic_cur, target_red, clampf(delta * 4.0, 0.0, 1.0))

	var low_bat_dark: float = clampf((22.0 - battery_pct) / 22.0, 0.0, 1.0) * 0.28 if battery_pct < 22.0 else 0.0
	var wardrobe_dark: float = 0.42 if hiding_wardrobe_id != "" else 0.0
	var dark_vig: float = clampf(_darkness_exposure * 0.56 + low_bat_dark + wardrobe_dark, 0.0, 0.92)

	_flash_white_pulse = maxf(0.0, _flash_white_pulse - delta * 2.8)
	shader_state_changed.emit(_red_panic_cur, dark_vig, _flash_white_pulse)

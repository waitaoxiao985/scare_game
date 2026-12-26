class_name SimpleHudUi
extends CanvasLayer

## 《幸福里 404：夜间抄表守则》1999 原版标题界面 + 异常档案 + 系统设置 + 4 幕开场电影 + 联机子面板 + 局内 HUD

signal start_tutorial_requested
signal continue_checkpoint_requested(floor_num: int)
signal start_patrol_requested
signal start_singleplayer_requested(floor_num: int)
signal start_solo_explore_requested(class_id: String)
signal verify_llm_requested(server_ws: String, llm_config: Dictionary)
signal join_room_requested(ws_url: String, nickname: String, class_id: String, password: String)
signal select_class_requested(class_id: String)
signal start_match_requested
signal leave_room_requested
signal chat_submitted(text: String)
signal reincarnate_picked(class_id: String)
signal settings_changed(pixel_mode: bool, sensitivity: float, volume: float)
signal user_settings_updated(settings: Dictionary)
signal opening_cinema_state_changed(is_open: bool)
signal quit_game_requested

const DATA_JSON_PATH := "res://data/singleplayer_floors.json"
const SFX_ROOT := "res://assets/audio/sfx/"

const FLOOR_TAPES: Array = [
	[1, "01 常规层"],
	[2, "02 潮湿水房"],
	[3, "03 停电老廊"],
	[4, "04 纸扎忌层"],
	[5, "05 停灵戏台"],
	[6, "06 四〇四廊"],
	[7, "07 雨夜天台"],
]

const QUALITY_OPTIONS: Array = [
	["low", "流畅"],
	["medium", "标准"],
	["high", "极高"],
]

const MAX_FPS_OPTIONS: Array = [
	[0, "不限"],
	[60, "60"],
	[90, "90"],
	[120, "120"],
	[144, "144"],
]

const CROSSHAIR_STYLE_OPTIONS: Array = [
	["dot", "圆点"],
	["ring", "圆环"],
	["cross", "十字"],
]

const CROSSHAIR_COLOR_OPTIONS: Array = [
	["bone", "骨白", Color(0.91, 0.882, 0.784)],
	["ash", "灰绿", Color(0.663, 0.714, 0.659)],
	["crimson", "血红", Color(0.851, 0.255, 0.212)],
	["amber", "琥珀", Color(0.886, 0.722, 0.341)],
]

const HUD_TEXT_SIZE_OPTIONS: Array = [
	["small", "小"],
	["standard", "标准"],
	["large", "大"],
]

# 字体族（ui_font 供外部如 Main.gd 直接复用）
var ui_font: SystemFont
var serif_font: SystemFont
var brush_font: SystemFont
var mono_font: SystemFont
var menu_primary_font: FontVariation
var menu_item_font: FontVariation
var subtitle_wide_font: FontVariation
var mono_wide_font: FontVariation

# 数据集缓存（res://data/singleplayer_floors.json）
var _dataset: Dictionary = {}
var _meta: Dictionary = {}
var _anomalies: Array = []
var _story_notes: Array = []
var _endings_data: Dictionary = {}
var _intro_acts: Array = []

# 后处理滤镜层（F2 切换 Forward+ 高清 vs 540p 复古像素）
var film_rect: ColorRect
var film_mat: ShaderMaterial

# 全局 FPS 角标（可选开启）
var fps_badge_lbl: Label
var _fps_accum: float = 0.0

# 标题页容器与子视觉元素
var lobby_backdrop: Control
var vhs_overlay: Control
var main_menu_column: VBoxContainer
var emblem_widget: Control
var menu_nav_box: VBoxContainer
var secondary_row_box: VBoxContainer
var tape_toggle_btn: Button
var tape_popover: PanelContainer
var veteran_tutorial_card: Button
var footer_doc_lbl: Label
var footer_mute_btn: Button
var top_cam_lbl: Label

var _menu_rows: Array = []
var _menu_focus_idx: int = 0
var _rec_blink_time: float = 0.0

# 公共状态（向后兼容原字段名）
var continue_floor: int = 1
var _tutorial_completed: bool = false
var _current_settings: Dictionary = {}

# 三大原版弹窗与回调
var modal_layer: CanvasLayer
var modal_scrim: ColorRect
var archive_modal: PanelContainer
var settings_modal: PanelContainer
var opening_overlay: Control

var _archive_on_close: Callable = Callable()
var _settings_on_close: Callable = Callable()
var _opening_on_complete: Callable = Callable()

# 异常档案弹窗控件
var _archive_summary_lbl: Label
var _archive_reset_btn: Button
var _archive_confirm_reset: bool = false
var _archive_tab: String = "anomalies" # "anomalies" | "notes" | "endings"
var _archive_filter: String = "ALL" # "ALL" | "A" | "B" | "C"
var _archive_tab_btns: Dictionary = {}
var _archive_filter_bar: HBoxContainer
var _archive_filter_btns: Dictionary = {}
var _archive_body_scroll: ScrollContainer
var _archive_body_box: VBoxContainer

# 系统设置弹窗控件
var _set_fs_on_btn: Button
var _set_fs_off_btn: Button
var _set_pixel_hd_btn: Button
var _set_pixel_540_btn: Button
var _set_quality_btns: Dictionary = {}
var _set_fov_slider: HSlider
var _set_fov_val_lbl: Label
var _set_vsync_btn: Button
var _set_fps_cap_btns: Dictionary = {}
var _set_show_fps_btn: Button
var _set_sens_slider: HSlider
var _set_sens_val_lbl: Label
var _set_invert_y_btn: Button
var _set_crosshair_btn: Button
var _set_crosshair_preview: Control
var _set_crosshair_style_btns: Dictionary = {}
var _set_vol_slider: HSlider
var _set_vol_val_lbl: Label
var _set_mute_btn: Button
var _set_ambient_btn: Button
var _set_adv_toggle_btn: Button
var _set_adv_panel: PanelContainer
var _set_ch_color_btns: Dictionary = {}
var _set_ch_size_slider: HSlider
var _set_ch_size_val_lbl: Label
var _set_ch_alpha_slider: HSlider
var _set_ch_alpha_val_lbl: Label
var _set_hud_size_btns: Dictionary = {}
var _set_deadzone_slider: HSlider
var _set_deadzone_val_lbl: Label
var _set_smooth_slider: HSlider
var _set_smooth_val_lbl: Label
var _set_accel_slider: HSlider
var _set_accel_val_lbl: Label
var _syncing_settings_ui: bool = false

# 4 幕开场电影状态与控件
var _opening_active: bool = false
var _opening_act_idx: int = 0
var _opening_act_elapsed: float = 0.0
var _opening_total_elapsed: float = 0.0
var _opening_bg_tex: TextureRect
var _opening_act_dot: ColorRect
var _opening_act_header_lbl: Label
var _opening_date_lbl: Label
var _opening_dots_box: HBoxContainer
var _opening_skip_btn: Button
var _opening_lines_box: VBoxContainer
var _opening_progress_fill: ColorRect
var _opening_sfx_player: AudioStreamPlayer
var _opening_sfx_cache: Dictionary = {}

# 联机子面板（100% 保留原有功能与信号）
var lobby_root: PanelContainer
var lobby_tabs: TabContainer
var status_label: Label
var solo_btn: Button
var verify_btn: Button
var open_room_btn: Button
var verify_status_lbl: Label
var start_match_btn: Button
var waiting_info_lbl: Label
var waiting_players_lbl: Label

var host_server_ws_edit: LineEdit
var host_base_url_edit: LineEdit
var host_model_edit: LineEdit
var host_api_key_edit: LineEdit
var host_nick_edit: LineEdit

var join_ws_edit: LineEdit
var join_nick_edit: LineEdit
var join_pwd_edit: LineEdit

var selected_human_class: String = "yinyang_eye"
var llm_verified: bool = false
var _class_buttons: Dictionary = {}

# 局内 HUD 容器（联机 / 沙盘试逛模式，100% 保留）
var hud_root: Control
var hud_counts_lbl: Label
var hud_goal_lbl: Label
var hud_goal_bar: ProgressBar
var hud_rule_panel: PanelContainer
var hud_rule_lbl: Label
var hud_class_lbl: Label
var hud_skill_lbl: Label
var hud_flashlight_lbl: Label
var hud_hint_lbl: Label
var hud_seal_panel: PanelContainer
var hud_seal_lbl: Label
var hud_seal_bar: ProgressBar
var hud_toast_lbl: Label
var hud_chat_log: RichTextLabel
var hud_chat_input: LineEdit
var hud_minimap: Control
var hud_reincarnate_panel: PanelContainer
var hud_result_panel: PanelContainer
var hud_result_title: Label
var hud_result_body: Label

var _toast_timer: float = 0.0


# ============================================================================
# 自定义视觉绘制组件（1:1 复刻原版标题页视觉与交互质感）
# ============================================================================

class VhsAtmosphereOverlay extends Control:
	var rec_alpha: float = 1.0
	var anim_time: float = 0.0

	func _draw() -> void:
		var w: float = size.x
		var h: float = size.y
		if w < 100.0 or h < 100.0:
			return

		# 1. 暗红血雾缓慢呼吸（左 404 徽标背后 & 右侧 404 走廊门洞，极淡不挡 3D）
		var breath: float = 0.65 + 0.35 * sin(anim_time * 0.72)
		var left_center := Vector2(w * 0.24, h * 0.37)
		var right_center := Vector2(w * 0.74, h * 0.38)
		for i in range(4):
			var frac: float = float(4 - i) / 4.0
			var r_l: float = w * (0.09 + 0.045 * float(i))
			draw_circle(left_center, r_l, Color(0.64, 0.11, 0.09, 0.036 * frac * breath))
			var r_r: float = w * (0.075 + 0.038 * float(i))
			draw_circle(right_center, r_r, Color(0.70, 0.13, 0.09, 0.024 * frac * breath))

		# 2. 慢扫 VHS 追踪细微光带（11 秒循环自上而下）
		var scan_y: float = fmod(anim_time * 0.09, 1.18) * h - 48.0
		draw_rect(Rect2(0.0, scan_y, w, 46.0), Color(0.83, 0.89, 0.84, 0.025), true)
		draw_rect(Rect2(0.0, scan_y + 20.0, w, 5.0), Color(0.85, 0.24, 0.20, 0.045), true)

		# 3. 四角 CRT 极细取景框线（对齐 docs/screenshots/title.png）
		var inset: float = 20.0
		var arm: float = 18.0
		var col := Color(0.85, 0.81, 0.72, 0.28)
		var lw: float = 1.4
		draw_line(Vector2(inset, inset), Vector2(inset + arm, inset), col, lw)
		draw_line(Vector2(inset, inset), Vector2(inset, inset + arm), col, lw)
		draw_line(Vector2(w - inset - arm, inset), Vector2(w - inset, inset), col, lw)
		draw_line(Vector2(w - inset, inset), Vector2(w - inset, inset + arm), col, lw)
		draw_line(Vector2(inset, h - inset), Vector2(inset + arm, h - inset), col, lw)
		draw_line(Vector2(inset, h - inset - arm), Vector2(inset, h - inset), col, lw)
		draw_line(Vector2(w - inset - arm, h - inset), Vector2(w - inset, h - inset), col, lw)
		draw_line(Vector2(w - inset, h - inset - arm), Vector2(w - inset, h - inset), col, lw)


class RecPulseDot extends Control:
	var pulse_alpha: float = 1.0

	func _init() -> void:
		custom_minimum_size = Vector2(12.0, 16.0)
		mouse_filter = Control.MOUSE_FILTER_IGNORE

	func _draw() -> void:
		var c := Vector2(6.0, size.y * 0.5)
		draw_circle(c, 5.8, Color(0.88, 0.22, 0.19, 0.30 * pulse_alpha))
		draw_circle(c, 3.6, Color(0.95, 0.24, 0.19, pulse_alpha))


class TitleEmblemCanvas extends Control:
	var brush_font: Font
	var serif_font: Font
	var anim_time: float = 0.0

	const CHARS: Array = [
		{"ch": "幸", "x": 6.0, "y": 98.0, "sz": 82, "rot": -1.8, "digit": false},
		{"ch": "福", "x": 88.0, "y": 95.0, "sz": 84, "rot": 1.3, "digit": false},
		{"ch": "里", "x": 170.0, "y": 99.0, "sz": 81, "rot": -1.1, "digit": false},
		{"ch": "4", "x": 254.0, "y": 104.0, "sz": 96, "rot": -6.8, "digit": true},
		{"ch": "0", "x": 300.0, "y": 100.0, "sz": 98, "rot": 2.8, "digit": true},
		{"ch": "4", "x": 344.0, "y": 106.0, "sz": 96, "rot": -3.5, "digit": true},
	]

	func _init() -> void:
		custom_minimum_size = Vector2(436.0, 126.0)
		mouse_filter = Control.MOUSE_FILTER_IGNORE

	func _draw() -> void:
		if brush_font == null:
			return
		var breathe_scale: float = 1.0 + 0.005 * sin(anim_time * 0.48)
		var breathe_dy: float = -1.2 * (0.5 + 0.5 * sin(anim_time * 0.48))
		draw_set_transform(Vector2(0.0, breathe_dy), 0.0, Vector2(breathe_scale, breathe_scale))

		# 1. 墙皮血锈底渍（压在 404 后方）
		for k in range(3):
			var a: float = 0.075 * float(3 - k) / 3.0
			draw_circle(Vector2(328.0, 74.0), 42.0 + float(k) * 20.0, Color(0.56, 0.16, 0.12, a))

		# 2. 逐字渗墨黑影 + 404 红漆光晕 + 主墨层
		for item in CHARS:
			var ch: String = String(item["ch"])
			var pos := Vector2(float(item["x"]), float(item["y"]))
			var sz: int = int(item["sz"])
			var rot_rad: float = deg_to_rad(float(item["rot"]))
			var is_digit: bool = bool(item["digit"])

			draw_set_transform(pos + Vector2(0.0, breathe_dy), rot_rad, Vector2(breathe_scale, breathe_scale))
			# 渗墨阴影
			draw_string(brush_font, Vector2(3.0, 4.0), ch, HORIZONTAL_ALIGNMENT_LEFT, -1, sz, Color(0.04, 0.035, 0.025, 0.85))
			draw_string(brush_font, Vector2(-1.5, 2.0), ch, HORIZONTAL_ALIGNMENT_LEFT, -1, sz, Color(0.04, 0.035, 0.025, 0.65))

			if is_digit:
				# 404 旧门牌红漆外发光晕
				draw_string(brush_font, Vector2(0.0, 0.0), ch, HORIZONTAL_ALIGNMENT_LEFT, -1, sz, Color(0.88, 0.24, 0.17, 0.28))
				draw_string(brush_font, Vector2(1.5, -1.0), ch, HORIZONTAL_ALIGNMENT_LEFT, -1, sz, Color(0.45, 0.10, 0.06, 0.65))
				# 主红漆字（微暗红到朱红层次）
				draw_string(brush_font, Vector2.ZERO, ch, HORIZONTAL_ALIGNMENT_LEFT, -1, sz, Color(0.84, 0.27, 0.19, 0.96))
				draw_string(brush_font, Vector2(-0.6, -1.2), ch, HORIZONTAL_ALIGNMENT_LEFT, -1, sz, Color(0.95, 0.42, 0.32, 0.36))
			else:
				# 幸福里：骨白浓墨
				draw_string(brush_font, Vector2(-0.8, 0.5), ch, HORIZONTAL_ALIGNMENT_LEFT, -1, sz, Color(0.82, 0.77, 0.64, 0.55))
				draw_string(brush_font, Vector2.ZERO, ch, HORIZONTAL_ALIGNMENT_LEFT, -1, sz, Color(0.95, 0.92, 0.83, 0.98))

		# 3. 溅墨与滴痕
		draw_set_transform(Vector2(0.0, breathe_dy), 0.0, Vector2(breathe_scale, breathe_scale))
		draw_circle(Vector2(246.0, 68.0), 1.8, Color(0.65, 0.20, 0.15, 0.78))
		draw_circle(Vector2(239.0, 86.0), 1.1, Color(0.65, 0.20, 0.15, 0.65))
		draw_circle(Vector2(404.0, 64.0), 2.0, Color(0.65, 0.20, 0.15, 0.78))
		draw_circle(Vector2(382.0, 108.0), 1.4, Color(0.65, 0.20, 0.15, 0.60))
		draw_line(Vector2(189.0, 109.0), Vector2(188.0, 121.0), Color(0.65, 0.20, 0.15, 0.48), 2.2)

		# 4. 右上角倾斜 -9° 双线红印章「封存 / 待拆」
		var stamp_pos := Vector2(362.0, 10.0)
		draw_set_transform(stamp_pos + Vector2(0.0, breathe_dy), deg_to_rad(-9.0), Vector2(breathe_scale, breathe_scale))
		var stamp_rect := Rect2(0.0, 0.0, 50.0, 50.0)
		draw_rect(stamp_rect, Color(0.06, 0.03, 0.027, 0.78), true)
		draw_rect(stamp_rect, Color(0.78, 0.21, 0.17, 0.92), false, 2.2)
		draw_rect(Rect2(3.5, 3.5, 43.0, 43.0), Color(0.78, 0.21, 0.17, 0.52), false, 1.0)
		var sf: Font = serif_font if serif_font != null else brush_font
		draw_string(sf, Vector2(6.0, 22.0), "封存", HORIZONTAL_ALIGNMENT_CENTER, 38.0, 15, Color(0.86, 0.27, 0.22, 0.95))
		draw_string(sf, Vector2(6.0, 42.0), "待拆", HORIZONTAL_ALIGNMENT_CENTER, 38.0, 15, Color(0.86, 0.27, 0.22, 0.95))

		draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)


class TitleMenuRow extends Button:
	var item_id: String = ""
	var label_text: String = ""
	var is_primary_item: bool = false
	var is_subtle_item: bool = false
	var right_tag: String = ""
	var right_badge_box: bool = false
	var kb_selected: bool = false
	var sweep_tex: GradientTexture2D
	var label_font: Font
	var tag_font: Font
	var _hover_blend: float = 0.0

	func _init() -> void:
		flat = true
		focus_mode = Control.FOCUS_NONE
		mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		clip_contents = false

	func _process(delta: float) -> void:
		var target: float = 1.0 if (is_hovered() or kb_selected) else 0.0
		if absf(_hover_blend - target) > 0.005:
			_hover_blend = lerpf(_hover_blend, target, clampf(delta * 14.0, 0.0, 1.0))
			queue_redraw()

	func _draw() -> void:
		var w: float = size.x
		var h: float = size.y
		if w <= 4.0 or h <= 4.0:
			return

		# 1. 柔和暗红左到右渐变扫光（无生硬边框！）
		var bg_alpha: float = lerpf(0.58 if is_primary_item else 0.0, 0.95 if is_primary_item else 0.72, _hover_blend)
		if bg_alpha > 0.01 and sweep_tex != null:
			draw_texture_rect(sweep_tex, Rect2(0.0, 0.0, w, h), false, Color(1.0, 1.0, 1.0, bg_alpha))

		# 2. 血漆左竖标
		var bar_alpha: float = 1.0 if is_primary_item else _hover_blend
		if bar_alpha > 0.02:
			var bar_w: float = 3.0 if is_primary_item else 2.2
			var bar_h: float = lerpf(24.0 if is_primary_item else 15.0, 28.0 if is_primary_item else 18.0, _hover_blend)
			var bar_y: float = (h - bar_h) * 0.5
			if is_primary_item:
				draw_rect(Rect2(1.0, bar_y - 3.0, bar_w + 5.0, bar_h + 6.0), Color(0.88, 0.25, 0.20, 0.22 * bar_alpha), true)
			var bar_col: Color = Color(0.88, 0.25, 0.20, bar_alpha).lerp(Color(1.0, 0.34, 0.28, bar_alpha), _hover_blend)
			draw_rect(Rect2(4.0, bar_y, bar_w, bar_h), bar_col, true)

		# 3. 菜单文字（悬浮微右移）
		var shift_x: float = 5.0 * _hover_blend
		var font_sz: int = 23 if is_primary_item else (14 if is_subtle_item else 17)
		var base_col: Color
		var hover_col: Color
		if is_primary_item:
			base_col = Color(0.969, 0.941, 0.878, 0.98)
			hover_col = Color(1.0, 1.0, 1.0, 1.0)
		elif is_subtle_item:
			base_col = Color(0.561, 0.537, 0.482, 0.84)
			hover_col = Color(0.922, 0.565, 0.529, 0.98)
		else:
			base_col = Color(0.773, 0.737, 0.659, 0.88)
			hover_col = Color(0.988, 0.965, 0.910, 1.0)
		var txt_col: Color = base_col.lerp(hover_col, _hover_blend)

		if label_font != null:
			var ascent: float = label_font.get_ascent(font_sz)
			var descent: float = label_font.get_descent(font_sz)
			var baseline_y: float = (h + ascent - descent) * 0.5
			var text_x: float = 18.0 + shift_x
			draw_string(label_font, Vector2(text_x + 1.0, baseline_y + 2.0), label_text, HORIZONTAL_ALIGNMENT_LEFT, -1, font_sz, Color(0.0, 0.0, 0.0, 0.92))
			draw_string(label_font, Vector2(text_x, baseline_y), label_text, HORIZONTAL_ALIGNMENT_LEFT, -1, font_sz, txt_col)

		# 4. 右侧徽标（ENTER ▸ / 单机 · ENTER ▸ / 单机 / ONLINE 红框）
		if right_tag != "" and tag_font != null:
			var t_sz: int = 10
			var tw: float = tag_font.get_string_size(right_tag, HORIZONTAL_ALIGNMENT_LEFT, -1, t_sz).x
			var t_ascent: float = tag_font.get_ascent(t_sz)
			var t_descent: float = tag_font.get_descent(t_sz)
			var t_base_y: float = (h + t_ascent - t_descent) * 0.5
			if right_badge_box:
				var pad_x: float = 6.0
				var box_w: float = tw + pad_x * 2.0
				var box_h: float = 18.0
				var bx: float = w - box_w - 14.0
				var by: float = (h - box_h) * 0.5
				draw_rect(Rect2(bx, by, box_w, box_h), Color(0.165, 0.039, 0.031, 0.78), true)
				var bd_col: Color = Color(0.788, 0.235, 0.196, 0.62).lerp(Color(0.941, 0.329, 0.282, 0.96), _hover_blend)
				draw_rect(Rect2(bx, by, box_w, box_h), bd_col, false, 1.1)
				var tag_col: Color = Color(0.937, 0.482, 0.439, 0.92).lerp(Color(1.0, 0.69, 0.66, 1.0), _hover_blend)
				draw_string(tag_font, Vector2(bx + pad_x, t_base_y), right_tag, HORIZONTAL_ALIGNMENT_LEFT, -1, t_sz, tag_col)
			else:
				var tx: float = w - tw - 14.0 + (3.0 * _hover_blend if is_primary_item else 0.0)
				var tag_col2: Color
				if is_primary_item:
					tag_col2 = Color(0.878, 0.478, 0.431, 0.78).lerp(Color(0.96, 0.58, 0.52, 1.0), _hover_blend)
				else:
					tag_col2 = Color(0.722, 0.682, 0.600, 0.66).lerp(Color(0.886, 0.847, 0.765, 0.96), _hover_blend)
				draw_string(tag_font, Vector2(tx, t_base_y), right_tag, HORIZONTAL_ALIGNMENT_LEFT, -1, t_sz, tag_col2)


class VeteranDutySlipCard extends Button:
	var serif_font: Font
	var mono_font: Font
	var _hover_blend: float = 0.0

	func _init() -> void:
		flat = true
		focus_mode = Control.FOCUS_NONE
		clip_contents = false
		mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		custom_minimum_size = Vector2(246.0, 96.0)

	func _process(delta: float) -> void:
		var target: float = 1.0 if is_hovered() else 0.0
		if absf(_hover_blend - target) > 0.005:
			_hover_blend = lerpf(_hover_blend, target, clampf(delta * 10.0, 0.0, 1.0))
			pivot_offset = size * 0.5
			rotation = deg_to_rad(lerpf(-1.4, 0.0, _hover_blend))
			queue_redraw()

	func _draw() -> void:
		var w: float = size.x
		var h: float = size.y
		if w <= 10.0 or h <= 10.0:
			return

		# 卡片底影 + 1999 暗棕旧档案卡片
		draw_rect(Rect2(4.0, 7.0, w, h), Color(0.0, 0.0, 0.0, 0.58), true)
		var bg: Color = Color(0.071, 0.055, 0.043, 0.86).lerp(Color(0.102, 0.067, 0.055, 0.94), _hover_blend)
		var bd: Color = Color(0.647, 0.557, 0.388, 0.38).lerp(Color(0.851, 0.255, 0.212, 0.74), _hover_blend)
		draw_rect(Rect2(0.0, 0.0, w, h), bg, true)
		draw_rect(Rect2(0.0, 0.0, w, h), bd, false, 1.2)

		# 顶部偏左斜贴暗红美纹纸胶带
		draw_set_transform(Vector2(20.0, -5.0), deg_to_rad(-2.2), Vector2.ONE)
		draw_rect(Rect2(0.0, 0.0, 44.0, 9.0), Color(0.561, 0.141, 0.114, 0.82), true)
		draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)

		# 右上角倾斜 +9° 红框小印章「复训」
		draw_set_transform(Vector2(w - 48.0, 10.0), deg_to_rad(9.0), Vector2.ONE)
		var st_col: Color = Color(0.788, 0.235, 0.196, 0.76).lerp(Color(0.937, 0.341, 0.294, 0.98), _hover_blend)
		draw_rect(Rect2(0.0, 0.0, 36.0, 19.0), Color(0.14, 0.04, 0.035, 0.48), true)
		draw_rect(Rect2(0.0, 0.0, 36.0, 19.0), st_col, false, 1.2)
		if serif_font != null:
			draw_string(serif_font, Vector2(2.0, 14.0), "复训", HORIZONTAL_ALIGNMENT_CENTER, 32.0, 11, st_col)
		draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)

		# 正文三行
		if mono_font != null:
			draw_string(mono_font, Vector2(16.0, 26.0), "TAPE-00 · 老周留档", HORIZONTAL_ALIGNMENT_LEFT, -1, 10, Color(0.710, 0.639, 0.494, 0.80))
		if serif_font != null:
			var t_col: Color = Color(0.922, 0.882, 0.784, 0.96).lerp(Color(1.0, 1.0, 1.0, 1.0), _hover_blend)
			draw_string(serif_font, Vector2(16.0, 54.0), "重温新手教程", HORIZONTAL_ALIGNMENT_LEFT, -1, 16, t_col)
			var tw: float = serif_font.get_string_size("重温新手教程", HORIZONTAL_ALIGNMENT_LEFT, -1, 16).x
			draw_string(serif_font, Vector2(16.0 + tw + 8.0 + 3.0 * _hover_blend, 53.0), "▸", HORIZONTAL_ALIGNMENT_LEFT, -1, 13, Color(0.851, 0.255, 0.212, 0.96))
			var sub_col: Color = Color(0.608, 0.565, 0.475, 0.86).lerp(Color(0.812, 0.761, 0.651, 0.96), _hover_blend)
			draw_string(serif_font, Vector2(16.0, 77.0), "6F 失联夜 · 守则与抄表演练", HORIZONTAL_ALIGNMENT_LEFT, -1, 11, sub_col)


class CrosshairPreviewControl extends Control:
	var ch_enabled: bool = true
	var ch_style: String = "dot"
	var ch_color: Color = Color(0.91, 0.882, 0.784)
	var ch_size: int = 4
	var ch_opacity: float = 0.65

	func _init() -> void:
		custom_minimum_size = Vector2(36.0, 28.0)

	func _draw() -> void:
		draw_rect(Rect2(Vector2.ZERO, size), Color(0.02, 0.043, 0.027, 0.96), true)
		draw_rect(Rect2(Vector2.ZERO, size), Color(0.345, 0.502, 0.376, 0.42), false, 1.0)
		var c := size * 0.5
		if not ch_enabled:
			return
		var col := Color(ch_color.r, ch_color.g, ch_color.b, clampf(ch_opacity, 0.15, 1.0))
		var r: float = clampf(float(ch_size) * 0.6, 1.8, 7.0)
		if ch_style == "dot":
			draw_circle(c, maxf(1.8, r * 0.65), col)
		elif ch_style == "ring":
			draw_arc(c, maxf(4.0, r * 1.15), 0.0, TAU, 20, col, 1.3)
			draw_circle(c, 1.3, col)
		else:
			var arm: float = maxf(4.5, r * 1.35)
			var gap: float = 2.0
			draw_line(c + Vector2(-arm, 0.0), c + Vector2(-gap, 0.0), col, 1.3)
			draw_line(c + Vector2(gap, 0.0), c + Vector2(arm, 0.0), col, 1.3)
			draw_line(c + Vector2(0.0, -arm), c + Vector2(0.0, -gap), col, 1.3)
			draw_line(c + Vector2(0.0, gap), c + Vector2(0.0, arm), col, 1.3)


class DistrictRadarControl extends Control:
	var radar_state: Dictionary = {}
	var radar_font: Font

	func _draw() -> void:
		var rect := Rect2(Vector2.ZERO, size)
		draw_rect(rect, Color(0.03, 0.06, 0.05, 0.84), true)
		draw_rect(rect, Color(0.32, 0.56, 0.42, 0.60), false, 1.5)

		var map_size: float = maxf(40.0, float(radar_state.get("map_size", 80.0)))
		var pad := 10.0
		var usable := minf(size.x, size.y) - pad * 2.0
		var scale := usable / map_size
		var center := size * 0.5

		var zones: Array = radar_state.get("zones", [])
		for z in zones:
			var zx := center.x + (float(z["cx"]) - float(z["hw"])) * scale
			var zz := center.y + (float(z["cz"]) - float(z["hd"])) * scale
			var zw := float(z["hw"]) * 2.0 * scale
			var zh := float(z["hd"]) * 2.0 * scale
			draw_rect(Rect2(zx, zz, zw, zh), Color(0.18, 0.28, 0.24, 0.28), true)
			draw_rect(Rect2(zx, zz, zw, zh), Color(0.35, 0.52, 0.44, 0.38), false, 1.0)
			if radar_font != null:
				draw_string(radar_font, Vector2(zx + 2.0, zz + zh * 0.55), String(z.get("short", "")), HORIZONTAL_ALIGNMENT_LEFT, zw, 9, Color(0.68, 0.80, 0.72, 0.82))

		var bs: Dictionary = radar_state.get("bus_stop", {})
		if not bs.is_empty():
			var bp := Vector2(center.x + float(bs["x"]) * scale, center.y + float(bs["z"]) * scale)
			draw_rect(Rect2(bp - Vector2(3, 3), Vector2(6, 6)), Color(0.95, 0.80, 0.24))

		for n in radar_state.get("seals", []):
			var np := Vector2(center.x + float(n["x"]) * scale, center.y + float(n["z"]) * scale)
			var col := Color(0.32, 0.94, 0.62) if bool(n.get("sealed", false)) else Color(0.24, 0.78, 1.0)
			draw_circle(np, 3.6, col)

		for gp in radar_state.get("ghosts", []):
			var p := Vector2(center.x + float(gp["x"]) * scale, center.y + float(gp["z"]) * scale)
			draw_circle(p, 3.5, Color(0.98, 0.24, 0.24))

		for tp in radar_state.get("teammates", []):
			var p := Vector2(center.x + float(tp["x"]) * scale, center.y + float(tp["z"]) * scale)
			draw_circle(p, 3.2, Color(0.45, 0.96, 0.64))

		var sx := center.x + float(radar_state.get("self_x", 0.0)) * scale
		var sz := center.y + float(radar_state.get("self_z", 0.0)) * scale
		var syaw := float(radar_state.get("self_yaw", 0.0))
		var sp := Vector2(sx, sz)
		var dir := Vector2(-sin(syaw), -cos(syaw))
		var left_dir := dir.rotated(-0.48) * 18.0
		var right_dir := dir.rotated(0.48) * 18.0
		draw_colored_polygon(PackedVector2Array([sp, sp + left_dir, sp + right_dir]), Color(1.0, 0.88, 0.45, 0.28))
		draw_circle(sp, 3.8, Color(1.0, 0.96, 0.78))


# ============================================================================
# 生命周期与初始化
# ============================================================================

func _ready() -> void:
	layer = 10
	_init_fonts()
	_load_dataset()
	ArchiveStore.load_all()
	_current_settings = ArchiveStore.get_settings()
	_tutorial_completed = ArchiveStore.is_tutorial_completed()
	continue_floor = ArchiveStore.get_checkpoint_floor()

	_build_post_shader_layer()
	_build_lobby_ui()
	_build_hud_ui()
	_build_modals_layer()
	_build_fps_badge()

	ArchiveStore.subscribe_archive(Callable(self, "_on_archive_store_changed"))
	ArchiveStore.subscribe_settings(Callable(self, "_on_settings_store_changed"))

	refresh_from_store()
	show_lobby(true)

func _exit_tree() -> void:
	ArchiveStore.unsubscribe_archive(Callable(self, "_on_archive_store_changed"))
	ArchiveStore.unsubscribe_settings(Callable(self, "_on_settings_store_changed"))

func _init_fonts() -> void:
	serif_font = SystemFont.new()
	serif_font.font_names = PackedStringArray(["Noto Serif SC", "STSong", "SimSun", "Songti SC", "Microsoft YaHei", "SimHei"])
	ui_font = serif_font

	brush_font = SystemFont.new()
	brush_font.font_names = PackedStringArray(["Ma Shan Zheng", "STXingkai", "STXinwei", "STKaiti", "KaiTi", "Noto Serif SC"])

	mono_font = SystemFont.new()
	mono_font.font_names = PackedStringArray(["Consolas", "Courier New", "DejaVu Sans Mono", "Noto Serif SC", "Microsoft YaHei"])

	menu_primary_font = FontVariation.new()
	menu_primary_font.base_font = serif_font
	menu_primary_font.spacing_glyph = 5

	menu_item_font = FontVariation.new()
	menu_item_font.base_font = serif_font
	menu_item_font.spacing_glyph = 4

	subtitle_wide_font = FontVariation.new()
	subtitle_wide_font.base_font = serif_font
	subtitle_wide_font.spacing_glyph = 7

	mono_wide_font = FontVariation.new()
	mono_wide_font.base_font = mono_font
	mono_wide_font.spacing_glyph = 2

func _load_dataset() -> void:
	if not FileAccess.file_exists(DATA_JSON_PATH):
		return
	var f := FileAccess.open(DATA_JSON_PATH, FileAccess.READ)
	if f == null:
		return
	var parsed: Variant = JSON.parse_string(f.get_as_text())
	if typeof(parsed) != TYPE_DICTIONARY:
		return
	_dataset = parsed as Dictionary
	_meta = _dataset.get("meta", {}) if typeof(_dataset.get("meta", null)) == TYPE_DICTIONARY else {}
	_anomalies = _dataset.get("anomalies", []) if typeof(_dataset.get("anomalies", null)) == TYPE_ARRAY else []
	_story_notes = _dataset.get("storyNotes", []) if typeof(_dataset.get("storyNotes", null)) == TYPE_ARRAY else []
	_endings_data = _dataset.get("endings", {}) if typeof(_dataset.get("endings", null)) == TYPE_DICTIONARY else {}
	var intro_obj: Variant = _dataset.get("introActs", {})
	if typeof(intro_obj) == TYPE_DICTIONARY:
		_intro_acts = (intro_obj as Dictionary).get("acts", [])

func _make_theme() -> Theme:
	var t := Theme.new()
	t.default_font = serif_font
	t.default_font_size = 14
	return t

func _make_panel_style(bg: Color, border: Color, bw: int = 1, pad_h: int = 12, pad_v: int = 8) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.set_border_width_all(bw)
	sb.content_margin_left = pad_h
	sb.content_margin_right = pad_h
	sb.content_margin_top = pad_v
	sb.content_margin_bottom = pad_v
	return sb

func _make_menu_sweep_tex() -> GradientTexture2D:
	var g := Gradient.new()
	g.offsets = PackedFloat32Array([0.0, 0.52, 1.0])
	g.colors = PackedColorArray([
		Color(0.62, 0.122, 0.094, 0.36),
		Color(0.42, 0.078, 0.063, 0.14),
		Color(0.0, 0.0, 0.0, 0.0),
	])
	var tex := GradientTexture2D.new()
	tex.gradient = g
	tex.width = 192
	tex.height = 4
	tex.fill_from = Vector2(0.0, 0.5)
	tex.fill_to = Vector2(1.0, 0.5)
	return tex

func _add_text_shadow(lbl: Label, alpha: float = 0.88, offset_y: int = 1) -> void:
	lbl.add_theme_color_override("font_shadow_color", Color(0.0, 0.0, 0.0, alpha))
	lbl.add_theme_constant_override("shadow_offset_x", 1)
	lbl.add_theme_constant_override("shadow_offset_y", offset_y)

func _style_action_btn(btn: Button, active: bool = false, compact: bool = false) -> void:
	btn.focus_mode = Control.FOCUS_NONE
	btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	var ph: int = 10 if compact else 14
	var pv: int = 4 if compact else 7
	var normal_bg := Color(0.353, 0.098, 0.082, 0.88) if active else Color(0.055, 0.098, 0.071, 0.94)
	var normal_bd := Color(0.851, 0.255, 0.212, 0.92) if active else Color(0.345, 0.502, 0.376, 0.42)
	var hover_bg := Color(0.45, 0.125, 0.105, 0.95) if active else Color(0.095, 0.155, 0.115, 0.96)
	var hover_bd := Color(0.95, 0.36, 0.30, 1.0) if active else Color(0.886, 0.722, 0.341, 0.72)
	btn.add_theme_stylebox_override("normal", _make_panel_style(normal_bg, normal_bd, 1, ph, pv))
	btn.add_theme_stylebox_override("hover", _make_panel_style(hover_bg, hover_bd, 1, ph, pv))
	btn.add_theme_stylebox_override("pressed", _make_panel_style(Color(0.55, 0.14, 0.12, 0.96), Color(0.98, 0.42, 0.34, 1.0), 1, ph, pv))
	btn.add_theme_font_size_override("font_size", 12)
	btn.add_theme_color_override("font_color", Color(1.0, 0.957, 0.918) if active else Color(0.74, 0.79, 0.71))
	btn.add_theme_color_override("font_hover_color", Color(0.98, 0.95, 0.88))


# ============================================================================
# 后处理滤镜层 & FPS 角标
# ============================================================================

func _build_post_shader_layer() -> void:
	var sh_layer := CanvasLayer.new()
	sh_layer.layer = 5
	add_child(sh_layer)
	film_rect = ColorRect.new()
	film_rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	film_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sh := load("res://shaders/retro_film.gdshader")
	if sh is Shader:
		film_mat = ShaderMaterial.new()
		film_mat.shader = sh
		film_rect.material = film_mat
	sh_layer.add_child(film_rect)

func _build_fps_badge() -> void:
	var fps_layer := CanvasLayer.new()
	fps_layer.layer = 25
	add_child(fps_layer)
	fps_badge_lbl = Label.new()
	fps_badge_lbl.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	fps_badge_lbl.offset_left = -120.0
	fps_badge_lbl.offset_right = -18.0
	fps_badge_lbl.offset_top = 56.0
	fps_badge_lbl.offset_bottom = 76.0
	fps_badge_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	fps_badge_lbl.add_theme_font_override("font", mono_font)
	fps_badge_lbl.add_theme_font_size_override("font_size", 11)
	fps_badge_lbl.add_theme_color_override("font_color", Color(0.886, 0.722, 0.341, 0.88))
	_add_text_shadow(fps_badge_lbl, 0.9)
	fps_badge_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	fps_badge_lbl.visible = false
	fps_layer.add_child(fps_badge_lbl)

func set_shader_state(
	pixel_mode: bool,
	red_panic: float,
	yinyang_tint: float,
	darkness_vignette: float = 0.0,
	flash_white: float = 0.0
) -> void:
	if film_mat == null:
		return
	film_mat.set_shader_parameter("pixel_mode", pixel_mode)
	film_mat.set_shader_parameter("red_panic", clampf(red_panic, 0.0, 1.0))
	film_mat.set_shader_parameter("yinyang_tint", clampf(yinyang_tint, 0.0, 1.0))
	film_mat.set_shader_parameter("darkness_vignette", clampf(darkness_vignette, 0.0, 1.0))
	film_mat.set_shader_parameter("flash_white", clampf(flash_white, 0.0, 1.0))


# ============================================================================
# 公共同步与外部接口（兼容 Main.gd 与 SingleplayerController.gd）
# ============================================================================

func set_continue_floor(floor_num: int) -> void:
	continue_floor = clampi(floor_num, 1, 7)
	_rebuild_title_menu()

func sync_pixel_mode_toggle(enabled: bool) -> void:
	_current_settings["pixel_mode"] = enabled
	_sync_settings_modal_controls()

func refresh_from_store() -> void:
	_current_settings = ArchiveStore.get_settings()
	_tutorial_completed = ArchiveStore.is_tutorial_completed()
	continue_floor = ArchiveStore.get_checkpoint_floor()
	_rebuild_title_menu()
	_refresh_footer_mute_btn()
	_refresh_veteran_card_visibility()
	if fps_badge_lbl != null:
		fps_badge_lbl.visible = bool(_current_settings.get("show_fps", false))
	if settings_modal != null and settings_modal.visible:
		_sync_settings_modal_controls()
	if archive_modal != null and archive_modal.visible:
		_refresh_archive_modal_content()

func _on_archive_store_changed() -> void:
	_tutorial_completed = ArchiveStore.is_tutorial_completed()
	continue_floor = ArchiveStore.get_checkpoint_floor()
	_rebuild_title_menu()
	_refresh_veteran_card_visibility()
	if archive_modal != null and archive_modal.visible:
		_refresh_archive_modal_content()

func _on_settings_store_changed(s: Dictionary) -> void:
	_current_settings = s.duplicate(true)
	_refresh_footer_mute_btn()
	if fps_badge_lbl != null:
		fps_badge_lbl.visible = bool(_current_settings.get("show_fps", false))
	if settings_modal != null and settings_modal.visible and not _syncing_settings_ui:
		_sync_settings_modal_controls()

func is_any_modal_open() -> bool:
	if _opening_active:
		return true
	if archive_modal != null and archive_modal.visible:
		return true
	if settings_modal != null and settings_modal.visible:
		return true
	if lobby_root != null and lobby_root.visible:
		return true
	return false

func open_archive_modal(on_close: Callable = Callable()) -> void:
	_archive_on_close = on_close
	_archive_confirm_reset = false
	_close_tape_popover()
	if settings_modal != null:
		settings_modal.visible = false
	_refresh_archive_modal_content()
	if modal_scrim != null:
		modal_scrim.visible = true
	if archive_modal != null:
		archive_modal.visible = true
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func close_archive_modal() -> void:
	if archive_modal != null:
		archive_modal.visible = false
	_archive_confirm_reset = false
	_update_modal_scrim()
	var cb: Callable = _archive_on_close
	_archive_on_close = Callable()
	if cb.is_valid():
		cb.call()

func open_settings_modal(on_close: Callable = Callable()) -> void:
	_settings_on_close = on_close
	_close_tape_popover()
	if archive_modal != null:
		archive_modal.visible = false
	_current_settings = ArchiveStore.get_settings()
	_sync_settings_modal_controls()
	if modal_scrim != null:
		modal_scrim.visible = true
	if settings_modal != null:
		settings_modal.visible = true
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func close_settings_modal() -> void:
	if settings_modal != null:
		settings_modal.visible = false
	_update_modal_scrim()
	var cb: Callable = _settings_on_close
	_settings_on_close = Callable()
	if cb.is_valid():
		cb.call()

func open_opening_cinema(on_complete: Callable = Callable()) -> void:
	_opening_on_complete = on_complete
	_close_tape_popover()
	if archive_modal != null:
		archive_modal.visible = false
	if settings_modal != null:
		settings_modal.visible = false
	if modal_scrim != null:
		modal_scrim.visible = false
	_opening_active = true
	_opening_act_idx = 0
	_opening_act_elapsed = 0.0
	_opening_total_elapsed = 0.0
	if opening_overlay != null:
		opening_overlay.visible = true
	_render_opening_act(0, true)
	opening_cinema_state_changed.emit(true)
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func close_opening_cinema(mark_seen: bool = true) -> void:
	if not _opening_active:
		return
	_opening_active = false
	if opening_overlay != null:
		opening_overlay.visible = false
	if _opening_sfx_player != null and _opening_sfx_player.playing:
		_opening_sfx_player.stop()
	if mark_seen:
		ArchiveStore.set_opening_seen(true)
	opening_cinema_state_changed.emit(false)
	var cb: Callable = _opening_on_complete
	_opening_on_complete = Callable()
	if cb.is_valid():
		cb.call()

func _update_modal_scrim() -> void:
	if modal_scrim == null:
		return
	var any_box: bool = (archive_modal != null and archive_modal.visible) or (settings_modal != null and settings_modal.visible)
	modal_scrim.visible = any_box


# ============================================================================
# 1:1 原版标题界面构建（MinimalTitleScreen + TitleEmblem + 保留联机/选层）
# ============================================================================

func _build_lobby_ui() -> void:
	lobby_backdrop = Control.new()
	lobby_backdrop.name = "LobbyBackdrop"
	lobby_backdrop.theme = _make_theme()
	lobby_backdrop.set_anchors_preset(Control.PRESET_FULL_RECT)
	lobby_backdrop.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(lobby_backdrop)

	# 1. 选择性左侧墨暗渐变（0..52% 墨暗保清晰，52%..78% 完全透明透出右侧 3D 雨夜四号楼！）
	var left_grad := Gradient.new()
	left_grad.offsets = PackedFloat32Array([0.0, 0.28, 0.50, 0.74, 1.0])
	left_grad.colors = PackedColorArray([
		Color(0.012, 0.012, 0.014, 0.90),
		Color(0.015, 0.015, 0.016, 0.62),
		Color(0.018, 0.014, 0.014, 0.16),
		Color(0.0, 0.0, 0.0, 0.0),
		Color(0.012, 0.008, 0.008, 0.34),
	])
	var left_grad_tex := GradientTexture2D.new()
	left_grad_tex.gradient = left_grad
	left_grad_tex.width = 512
	left_grad_tex.height = 4
	left_grad_tex.fill_from = Vector2(0.0, 0.5)
	left_grad_tex.fill_to = Vector2(1.0, 0.5)

	var left_vignette := TextureRect.new()
	left_vignette.texture = left_grad_tex
	left_vignette.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	left_vignette.stretch_mode = TextureRect.STRETCH_SCALE
	left_vignette.set_anchors_preset(Control.PRESET_FULL_RECT)
	left_vignette.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lobby_backdrop.add_child(left_vignette)

	# 顶部 & 底部极轻电影暗边
	var top_grad := Gradient.new()
	top_grad.offsets = PackedFloat32Array([0.0, 1.0])
	top_grad.colors = PackedColorArray([Color(0.01, 0.01, 0.012, 0.64), Color(0.01, 0.01, 0.012, 0.0)])
	var top_tex := GradientTexture2D.new()
	top_tex.gradient = top_grad
	top_tex.width = 4
	top_tex.height = 64
	top_tex.fill_from = Vector2(0.5, 0.0)
	top_tex.fill_to = Vector2(0.5, 1.0)
	var top_vig := TextureRect.new()
	top_vig.texture = top_tex
	top_vig.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	top_vig.stretch_mode = TextureRect.STRETCH_SCALE
	top_vig.set_anchors_preset(Control.PRESET_TOP_WIDE)
	top_vig.offset_bottom = 86.0
	top_vig.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lobby_backdrop.add_child(top_vig)

	var bot_grad := Gradient.new()
	bot_grad.offsets = PackedFloat32Array([0.0, 1.0])
	bot_grad.colors = PackedColorArray([Color(0.01, 0.01, 0.012, 0.0), Color(0.01, 0.01, 0.012, 0.62)])
	var bot_tex := GradientTexture2D.new()
	bot_tex.gradient = bot_grad
	bot_tex.width = 4
	bot_tex.height = 64
	bot_tex.fill_from = Vector2(0.5, 0.0)
	bot_tex.fill_to = Vector2(0.5, 1.0)
	var bot_vig := TextureRect.new()
	bot_vig.texture = bot_tex
	bot_vig.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	bot_vig.stretch_mode = TextureRect.STRETCH_SCALE
	bot_vig.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	bot_vig.offset_top = -84.0
	bot_vig.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lobby_backdrop.add_child(bot_vig)

	# 2. 四角 CRT 框线 + 暗红血雾呼吸 + 慢扫 VHS 微光带
	var vf := VhsAtmosphereOverlay.new()
	vf.set_anchors_preset(Control.PRESET_FULL_RECT)
	vf.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lobby_backdrop.add_child(vf)
	vhs_overlay = vf

	# 3. 顶栏 1999 VHS 监控 OSD 条
	var top_bar := HBoxContainer.new()
	top_bar.set_anchors_preset(Control.PRESET_TOP_WIDE)
	top_bar.offset_left = 48.0
	top_bar.offset_right = -48.0
	top_bar.offset_top = 24.0
	top_bar.offset_bottom = 48.0
	top_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lobby_backdrop.add_child(top_bar)

	var osd_left := HBoxContainer.new()
	osd_left.add_theme_constant_override("separation", 10)
	osd_left.alignment = BoxContainer.ALIGNMENT_BEGIN
	osd_left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	osd_left.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top_bar.add_child(osd_left)

	var rec_dot := RecPulseDot.new()
	rec_dot.name = "RecPulseDot"
	osd_left.add_child(rec_dot)

	var rec_txt := Label.new()
	rec_txt.text = "REC"
	rec_txt.add_theme_font_override("font", mono_wide_font)
	rec_txt.add_theme_font_size_override("font_size", 11)
	rec_txt.add_theme_color_override("font_color", Color(0.945, 0.369, 0.329, 0.96))
	_add_text_shadow(rec_txt, 0.85)
	osd_left.add_child(rec_txt)

	var sep_bar := Label.new()
	sep_bar.text = "|"
	sep_bar.add_theme_font_override("font", mono_font)
	sep_bar.add_theme_font_size_override("font_size", 11)
	sep_bar.add_theme_color_override("font_color", Color(0.561, 0.533, 0.467, 0.68))
	osd_left.add_child(sep_bar)

	var vhs_lbl := Label.new()
	vhs_lbl.text = "VHS-SP · CH-04"
	vhs_lbl.add_theme_font_override("font", mono_wide_font)
	vhs_lbl.add_theme_font_size_override("font_size", 11)
	vhs_lbl.add_theme_color_override("font_color", Color(0.812, 0.780, 0.698, 0.82))
	_add_text_shadow(vhs_lbl, 0.8)
	osd_left.add_child(vhs_lbl)

	var stamp_lbl := Label.new()
	stamp_lbl.text = String(_meta.get("stampDate", "1999-11-27 00:00"))
	stamp_lbl.add_theme_font_override("font", mono_wide_font)
	stamp_lbl.add_theme_font_size_override("font_size", 11)
	stamp_lbl.add_theme_color_override("font_color", Color(0.612, 0.580, 0.510, 0.82))
	_add_text_shadow(stamp_lbl, 0.8)
	osd_left.add_child(stamp_lbl)

	var osd_right := HBoxContainer.new()
	osd_right.add_theme_constant_override("separation", 12)
	osd_right.alignment = BoxContainer.ALIGNMENT_END
	osd_right.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top_bar.add_child(osd_right)

	var seal_badge := PanelContainer.new()
	seal_badge.mouse_filter = Control.MOUSE_FILTER_IGNORE
	seal_badge.add_theme_stylebox_override(
		"panel",
		_make_panel_style(Color(0.133, 0.035, 0.031, 0.72), Color(0.788, 0.235, 0.196, 0.48), 1, 8, 2)
	)
	osd_right.add_child(seal_badge)
	var seal_badge_lbl := Label.new()
	seal_badge_lbl.text = "封存待拆 · 夜间禁入"
	seal_badge_lbl.add_theme_font_override("font", mono_wide_font)
	seal_badge_lbl.add_theme_font_size_override("font_size", 10)
	seal_badge_lbl.add_theme_color_override("font_color", Color(0.906, 0.553, 0.518, 0.92))
	seal_badge.add_child(seal_badge_lbl)

	top_cam_lbl = Label.new()
	top_cam_lbl.text = "CAM 01/04 · 404 门廊"
	top_cam_lbl.add_theme_font_override("font", mono_wide_font)
	top_cam_lbl.add_theme_font_size_override("font_size", 11)
	top_cam_lbl.add_theme_color_override("font_color", Color(0.722, 0.690, 0.616, 0.76))
	_add_text_shadow(top_cam_lbl, 0.8)
	osd_right.add_child(top_cam_lbl)

	# 4. 左侧主列：TitleEmblem + 引言 + 主菜单 + 次级入口
	main_menu_column = VBoxContainer.new()
	main_menu_column.anchor_left = 0.0
	main_menu_column.anchor_right = 0.0
	main_menu_column.anchor_top = 0.0
	main_menu_column.anchor_bottom = 1.0
	main_menu_column.offset_left = 54.0
	main_menu_column.offset_right = 496.0
	main_menu_column.offset_top = 62.0
	main_menu_column.offset_bottom = -52.0
	main_menu_column.alignment = BoxContainer.ALIGNMENT_CENTER
	main_menu_column.add_theme_constant_override("separation", 4)
	lobby_backdrop.add_child(main_menu_column)

	# 4.1 眉标（城南供电所 · 一九九九年十一月铅印本 · 供南字第 044 号）
	var eyebrow_row := HBoxContainer.new()
	eyebrow_row.add_theme_constant_override("separation", 8)
	main_menu_column.add_child(eyebrow_row)

	var edition_txt: String = String(_meta.get("edition", "城南供电所 · 一九九九年十一月铅印本"))
	var doc_no_txt: String = String(_meta.get("docNo", "供南字第 044 号"))
	var eb1 := Label.new()
	eb1.text = edition_txt
	eb1.add_theme_font_override("font", mono_wide_font)
	eb1.add_theme_font_size_override("font_size", 11)
	eb1.add_theme_color_override("font_color", Color(0.835, 0.788, 0.631, 0.84))
	_add_text_shadow(eb1, 0.8)
	eyebrow_row.add_child(eb1)

	var eb_dot := Label.new()
	eb_dot.text = "·"
	eb_dot.add_theme_font_size_override("font_size", 12)
	eb_dot.add_theme_color_override("font_color", Color(0.788, 0.235, 0.196, 0.92))
	eyebrow_row.add_child(eb_dot)

	var eb2 := Label.new()
	eb2.text = doc_no_txt
	eb2.add_theme_font_override("font", mono_wide_font)
	eb2.add_theme_font_size_override("font_size", 11)
	eb2.add_theme_color_override("font_color", Color(0.851, 0.302, 0.251, 0.90))
	_add_text_shadow(eb2, 0.8)
	eyebrow_row.add_child(eb2)

	# 4.2 手绘毛笔主标（骨白「幸福里」 + 血红发光「404」 + 倾斜红印「封存待拆」）
	var em := TitleEmblemCanvas.new()
	em.brush_font = brush_font
	em.serif_font = serif_font
	main_menu_column.add_child(em)
	emblem_widget = em

	# 4.3 副标行：—— 夜间抄表守则  XINGFU LI 404
	var sub_row := HBoxContainer.new()
	sub_row.add_theme_constant_override("separation", 12)
	sub_row.alignment = BoxContainer.ALIGNMENT_BEGIN
	main_menu_column.add_child(sub_row)

	var sub_dash_wrap := CenterContainer.new()
	sub_row.add_child(sub_dash_wrap)
	var sub_dash := ColorRect.new()
	sub_dash.custom_minimum_size = Vector2(30.0, 1.5)
	sub_dash.color = Color(0.851, 0.286, 0.227, 0.85)
	sub_dash_wrap.add_child(sub_dash)

	var sub_lbl := Label.new()
	sub_lbl.text = String(_meta.get("subtitle", "夜间抄表守则"))
	sub_lbl.add_theme_font_override("font", subtitle_wide_font)
	sub_lbl.add_theme_font_size_override("font_size", 19)
	sub_lbl.add_theme_color_override("font_color", Color(0.882, 0.659, 0.357, 0.96))
	_add_text_shadow(sub_lbl, 0.9)
	sub_row.add_child(sub_lbl)

	var eng_lbl := Label.new()
	eng_lbl.text = String(_meta.get("englishSub", "XINGFU LI 404"))
	eng_lbl.vertical_alignment = VERTICAL_ALIGNMENT_BOTTOM
	eng_lbl.add_theme_font_override("font", mono_wide_font)
	eng_lbl.add_theme_font_size_override("font_size", 10)
	eng_lbl.add_theme_color_override("font_color", Color(0.620, 0.584, 0.506, 0.72))
	_add_text_shadow(eng_lbl, 0.8)
	sub_row.add_child(eng_lbl)

	# 4.4 血红左竖线引言
	var quote_margin := MarginContainer.new()
	quote_margin.add_theme_constant_override("margin_top", 8)
	quote_margin.add_theme_constant_override("margin_bottom", 12)
	main_menu_column.add_child(quote_margin)

	var quote_box := HBoxContainer.new()
	quote_box.add_theme_constant_override("separation", 12)
	quote_margin.add_child(quote_box)

	var quote_bar := ColorRect.new()
	quote_bar.custom_minimum_size = Vector2(2.0, 20.0)
	quote_bar.color = Color(0.725, 0.196, 0.161, 0.88)
	quote_box.add_child(quote_bar)

	var quote_lbl := Label.new()
	quote_lbl.text = "“%s”" % String(_meta.get("logline", "照着木夹板上写的做，别自己拿主意。"))
	quote_lbl.add_theme_font_override("font", menu_item_font)
	quote_lbl.add_theme_font_size_override("font_size", 13)
	quote_lbl.add_theme_color_override("font_color", Color(0.788, 0.749, 0.659, 0.88))
	_add_text_shadow(quote_lbl, 0.92)
	quote_box.add_child(quote_lbl)

	# 4.5 主菜单容器（按原版规则动态构建 6–7 项）
	menu_nav_box = VBoxContainer.new()
	menu_nav_box.custom_minimum_size = Vector2(368.0, 0.0)
	menu_nav_box.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	menu_nav_box.add_theme_constant_override("separation", 2)
	main_menu_column.add_child(menu_nav_box)

	# 4.6 细线隔开的克制次级入口（重温开场电影 + 折叠录像带选层）
	var sec_wrap := MarginContainer.new()
	sec_wrap.add_theme_constant_override("margin_top", 10)
	main_menu_column.add_child(sec_wrap)

	secondary_row_box = VBoxContainer.new()
	secondary_row_box.custom_minimum_size = Vector2(360.0, 0.0)
	secondary_row_box.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	secondary_row_box.add_theme_constant_override("separation", 4)
	sec_wrap.add_child(secondary_row_box)

	var div_line := ColorRect.new()
	div_line.custom_minimum_size = Vector2(310.0, 1.0)
	div_line.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	div_line.color = Color(0.847, 0.812, 0.722, 0.16)
	secondary_row_box.add_child(div_line)

	var sec_links := HBoxContainer.new()
	sec_links.add_theme_constant_override("separation", 18)
	secondary_row_box.add_child(sec_links)

	var replay_btn := _make_secondary_link_btn("●  重温开场电影", "1999 FILM ▸")
	replay_btn.pressed.connect(func() -> void: open_opening_cinema())
	sec_links.add_child(replay_btn)

	tape_toggle_btn = _make_secondary_link_btn("▸  录像带选层", "TAPE 01–07")
	tape_toggle_btn.pressed.connect(_on_toggle_tape_popover)
	sec_links.add_child(tape_toggle_btn)

	# 录像带选层独立浮层（点击展开，紧靠主菜单右下方，不挤压主菜单垂直高度）
	_build_tape_popover()

	# 5. 页脚左下：供南字第 044 号 · v3.0.0 + 静音快捷按钮
	var footer_left := HBoxContainer.new()
	footer_left.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	footer_left.offset_left = 48.0
	footer_left.offset_right = 460.0
	footer_left.offset_top = -44.0
	footer_left.offset_bottom = -20.0
	footer_left.add_theme_constant_override("separation", 14)
	lobby_backdrop.add_child(footer_left)

	var ver_txt: String = String(_meta.get("version", "v3.0.0"))
	footer_doc_lbl = Label.new()
	footer_doc_lbl.text = "%s  ·  %s" % [doc_no_txt, ver_txt]
	footer_doc_lbl.add_theme_font_override("font", mono_wide_font)
	footer_doc_lbl.add_theme_font_size_override("font_size", 10)
	footer_doc_lbl.add_theme_color_override("font_color", Color(0.608, 0.576, 0.502, 0.64))
	_add_text_shadow(footer_doc_lbl, 0.7)
	footer_left.add_child(footer_doc_lbl)

	footer_mute_btn = Button.new()
	footer_mute_btn.flat = true
	footer_mute_btn.focus_mode = Control.FOCUS_NONE
	footer_mute_btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	footer_mute_btn.add_theme_font_override("font", mono_font)
	footer_mute_btn.add_theme_font_size_override("font_size", 10)
	footer_mute_btn.add_theme_color_override("font_color", Color(0.71, 0.67, 0.58, 0.72))
	footer_mute_btn.add_theme_color_override("font_hover_color", Color(0.95, 0.88, 0.70, 1.0))
	footer_mute_btn.pressed.connect(_on_toggle_mute_quick)
	footer_left.add_child(footer_mute_btn)

	# 6. 右下角：老玩家复训档案便签（仅 tutorial_completed == true 显示）
	var vcard := VeteranDutySlipCard.new()
	vcard.name = "VeteranTutorialCard"
	vcard.serif_font = serif_font
	vcard.mono_font = mono_wide_font
	vcard.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	vcard.offset_left = -292.0
	vcard.offset_right = -46.0
	vcard.offset_top = -124.0
	vcard.offset_bottom = -28.0
	vcard.pivot_offset = Vector2(123.0, 48.0)
	vcard.rotation = deg_to_rad(-1.4)
	vcard.pressed.connect(func() -> void: start_tutorial_requested.emit())
	lobby_backdrop.add_child(vcard)
	veteran_tutorial_card = vcard

	# 7. 联机子面板（默认隐藏，100% 保留原有联机与大沙盘功能）
	_build_multiplayer_subpanel()

func _make_secondary_link_btn(main_txt: String, sub_txt: String) -> Button:
	var btn := Button.new()
	btn.flat = true
	btn.focus_mode = Control.FOCUS_NONE
	btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	btn.text = "%s   %s" % [main_txt, sub_txt]
	btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
	btn.add_theme_font_override("font", serif_font)
	btn.add_theme_font_size_override("font_size", 12)
	btn.add_theme_color_override("font_color", Color(0.655, 0.624, 0.553, 0.82))
	btn.add_theme_color_override("font_hover_color", Color(0.96, 0.91, 0.80, 1.0))
	btn.add_theme_color_override("font_pressed_color", Color(0.92, 0.44, 0.38, 1.0))
	return btn

func _build_tape_popover() -> void:
	tape_popover = PanelContainer.new()
	tape_popover.name = "TapeDrawerPopover"
	tape_popover.visible = false
	tape_popover.add_theme_stylebox_override(
		"panel",
		_make_panel_style(Color(0.055, 0.047, 0.043, 0.94), Color(0.76, 0.22, 0.18, 0.72), 1, 14, 12)
	)
	tape_popover.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	tape_popover.offset_left = 432.0
	tape_popover.offset_right = 768.0
	tape_popover.offset_top = -238.0
	tape_popover.offset_bottom = -42.0
	lobby_backdrop.add_child(tape_popover)

	var tv := VBoxContainer.new()
	tv.add_theme_constant_override("separation", 8)
	tape_popover.add_child(tv)

	var hdr := HBoxContainer.new()
	tv.add_child(hdr)
	var t_lbl := Label.new()
	t_lbl.text = "VHS 录像带选层 · 快速空降 1F–7F"
	t_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	t_lbl.add_theme_font_override("font", mono_font)
	t_lbl.add_theme_font_size_override("font_size", 11)
	t_lbl.add_theme_color_override("font_color", Color(0.886, 0.722, 0.341, 0.94))
	hdr.add_child(t_lbl)

	var close_b := Button.new()
	close_b.text = "✕"
	_style_action_btn(close_b, false, true)
	close_b.pressed.connect(_close_tape_popover)
	hdr.add_child(close_b)

	var grid := GridContainer.new()
	grid.columns = 2
	grid.add_theme_constant_override("h_separation", 8)
	grid.add_theme_constant_override("v_separation", 6)
	tv.add_child(grid)

	for item in FLOOR_TAPES:
		var fnum: int = int(item[0])
		var flabel: String = String(item[1])
		var tb := Button.new()
		tb.text = "TAPE-%s" % flabel
		tb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tb.alignment = HORIZONTAL_ALIGNMENT_LEFT
		_style_action_btn(tb, false, true)
		var target_fl: int = fnum
		tb.pressed.connect(func() -> void:
			_close_tape_popover()
			start_singleplayer_requested.emit(target_fl)
		)
		grid.add_child(tb)

func _on_toggle_tape_popover() -> void:
	if tape_popover == null:
		return
	tape_popover.visible = not tape_popover.visible
	if tape_toggle_btn != null:
		tape_toggle_btn.text = "%s   TAPE 01–07" % ("▾  录像带选层" if tape_popover.visible else "▸  录像带选层")

func _close_tape_popover() -> void:
	if tape_popover != null:
		tape_popover.visible = false
	if tape_toggle_btn != null:
		tape_toggle_btn.text = "▸  录像带选层   TAPE 01–07"

func _rebuild_title_menu() -> void:
	if menu_nav_box == null:
		return
	for c in menu_nav_box.get_children():
		c.queue_free()
	_menu_rows.clear()

	var show_tutorial: bool = not _tutorial_completed
	var has_continue: bool = continue_floor > 1
	var sweep := _make_menu_sweep_tex()

	var items: Array = []
	if show_tutorial:
		items.append({
			"id": "tutorial",
			"label": "新手教程",
			"primary": true,
			"subtle": false,
			"tag": "ENTER ▸",
			"badge_box": false,
		})
	if has_continue:
		var cont_primary: bool = not show_tutorial
		items.append({
			"id": "continue",
			"label": "继续巡楼 · %dF" % continue_floor,
			"primary": cont_primary,
			"subtle": false,
			"tag": "ENTER ▸" if cont_primary else "",
			"badge_box": false,
		})

	var start_primary: bool = (not show_tutorial) and (not has_continue)
	items.append({
		"id": "start",
		"label": "开始巡楼",
		"primary": start_primary,
		"subtle": false,
		"tag": "单机 · ENTER ▸" if start_primary else "单机",
		"badge_box": false,
	})
	items.append({
		"id": "multiplayer",
		"label": "联机模式 · 百鬼夜签",
		"primary": false,
		"subtle": false,
		"tag": "ONLINE",
		"badge_box": true,
	})
	items.append({
		"id": "archive",
		"label": "异常档案",
		"primary": false,
		"subtle": false,
		"tag": "",
		"badge_box": false,
	})
	items.append({
		"id": "settings",
		"label": "系统设置",
		"primary": false,
		"subtle": false,
		"tag": "",
		"badge_box": false,
	})
	items.append({
		"id": "quit",
		"label": "退出游戏",
		"primary": false,
		"subtle": true,
		"tag": "",
		"badge_box": false,
	})

	for idx in range(items.size()):
		var spec: Dictionary = items[idx]
		var row := TitleMenuRow.new()
		row.item_id = String(spec["id"])
		row.label_text = String(spec["label"])
		row.is_primary_item = bool(spec["primary"])
		row.is_subtle_item = bool(spec["subtle"])
		row.right_tag = String(spec["tag"])
		row.right_badge_box = bool(spec["badge_box"])
		row.sweep_tex = sweep
		row.label_font = menu_primary_font if row.is_primary_item else menu_item_font
		row.tag_font = mono_wide_font
		row.custom_minimum_size = Vector2(368.0, 44.0 if row.is_primary_item else (32.0 if row.is_subtle_item else 36.0))
		var row_idx: int = idx
		row.mouse_entered.connect(func() -> void: _set_menu_focus_idx(row_idx))
		var action_id: String = row.item_id
		row.pressed.connect(func() -> void: _activate_title_menu_item(action_id))
		menu_nav_box.add_child(row)
		_menu_rows.append(row)

	_menu_focus_idx = clampi(_menu_focus_idx, 0, maxi(0, _menu_rows.size() - 1))
	_sync_menu_focus_visual()

func _set_menu_focus_idx(idx: int) -> void:
	if _menu_rows.is_empty():
		return
	_menu_focus_idx = posmod(idx, _menu_rows.size())
	_sync_menu_focus_visual()

func _sync_menu_focus_visual() -> void:
	for i in range(_menu_rows.size()):
		var r: TitleMenuRow = _menu_rows[i] as TitleMenuRow
		if r != null:
			r.kb_selected = (i == _menu_focus_idx)
			r.queue_redraw()

func _activate_title_menu_item(item_id: String) -> void:
	_close_tape_popover()
	match item_id:
		"tutorial":
			start_tutorial_requested.emit()
		"continue":
			continue_checkpoint_requested.emit(continue_floor)
		"start":
			start_patrol_requested.emit()
		"multiplayer":
			_set_mp_panel_open(true)
		"archive":
			open_archive_modal()
		"settings":
			open_settings_modal()
		"quit":
			quit_game_requested.emit()

func _refresh_veteran_card_visibility() -> void:
	if veteran_tutorial_card == null:
		return
	var mp_open: bool = lobby_root != null and lobby_root.visible
	veteran_tutorial_card.visible = _tutorial_completed and (not mp_open)

func _refresh_footer_mute_btn() -> void:
	if footer_mute_btn == null:
		return
	var is_muted: bool = bool(_current_settings.get("muted", false))
	footer_mute_btn.text = "[ 静音中 ]" if is_muted else "[ 声轨开 ]"

func _on_toggle_mute_quick() -> void:
	var next_muted: bool = not bool(_current_settings.get("muted", false))
	var updated: Dictionary = ArchiveStore.save_settings({"muted": next_muted})
	_current_settings = updated
	_refresh_footer_mute_btn()
	user_settings_updated.emit(updated)


# ============================================================================
# 弹窗顶层（异常档案 / 系统设置 / 4 幕开场电影）
# ============================================================================

func _build_modals_layer() -> void:
	modal_layer = CanvasLayer.new()
	modal_layer.layer = 18
	add_child(modal_layer)

	modal_scrim = ColorRect.new()
	modal_scrim.set_anchors_preset(Control.PRESET_FULL_RECT)
	modal_scrim.color = Color(0.012, 0.020, 0.016, 0.86)
	modal_scrim.visible = false
	modal_scrim.gui_input.connect(func(ev: InputEvent) -> void:
		if ev is InputEventMouseButton and (ev as InputEventMouseButton).pressed and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT:
			if archive_modal != null and archive_modal.visible:
				close_archive_modal()
			elif settings_modal != null and settings_modal.visible:
				close_settings_modal()
	)
	modal_layer.add_child(modal_scrim)

	_build_archive_modal()
	_build_settings_modal()
	_build_opening_cinema_overlay()


# ----------------------------------------------------------------------------
# 1. 异常档案与 404 调查卷宗（1:1 还原 ArchiveModal.tsx + 结局统计）
# ----------------------------------------------------------------------------

func _build_archive_modal() -> void:
	archive_modal = PanelContainer.new()
	archive_modal.name = "ArchiveModal"
	archive_modal.theme = _make_theme()
	archive_modal.add_theme_stylebox_override(
		"panel",
		_make_panel_style(Color(0.039, 0.063, 0.047, 0.98), Color(0.345, 0.502, 0.376, 0.55), 1, 0, 0)
	)
	archive_modal.set_anchors_preset(Control.PRESET_CENTER)
	archive_modal.offset_left = -470.0
	archive_modal.offset_right = 470.0
	archive_modal.offset_top = -302.0
	archive_modal.offset_bottom = 302.0
	archive_modal.visible = false
	modal_layer.add_child(archive_modal)

	var root_v := VBoxContainer.new()
	root_v.add_theme_constant_override("separation", 0)
	archive_modal.add_child(root_v)

	# 头部
	var header_panel := PanelContainer.new()
	header_panel.add_theme_stylebox_override("panel", _make_panel_style(Color(0.035, 0.055, 0.042, 1.0), Color(0.345, 0.502, 0.376, 0.32), 0, 22, 14))
	root_v.add_child(header_panel)

	var hdr_h := HBoxContainer.new()
	hdr_h.add_theme_constant_override("separation", 12)
	header_panel.add_child(hdr_h)

	var title_v := VBoxContainer.new()
	title_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title_v.add_theme_constant_override("separation", 4)
	hdr_h.add_child(title_v)

	var h_title := Label.new()
	h_title.text = "异常档案与 404 调查卷宗"
	h_title.add_theme_font_override("font", menu_item_font)
	h_title.add_theme_font_size_override("font_size", 21)
	h_title.add_theme_color_override("font_color", Color(0.937, 0.910, 0.816))
	title_v.add_child(h_title)

	_archive_summary_lbl = Label.new()
	_archive_summary_lbl.add_theme_font_override("font", mono_font)
	_archive_summary_lbl.add_theme_font_size_override("font_size", 11)
	_archive_summary_lbl.add_theme_color_override("font_color", Color(0.553, 0.616, 0.533))
	title_v.add_child(_archive_summary_lbl)

	_archive_reset_btn = Button.new()
	_archive_reset_btn.text = "重置档案"
	_style_action_btn(_archive_reset_btn, false, true)
	_archive_reset_btn.pressed.connect(_on_archive_reset_clicked)
	hdr_h.add_child(_archive_reset_btn)

	var close_btn := Button.new()
	close_btn.text = "关闭 [Esc]"
	_style_action_btn(close_btn, false, true)
	close_btn.pressed.connect(close_archive_modal)
	hdr_h.add_child(close_btn)

	var hdr_sep := ColorRect.new()
	hdr_sep.custom_minimum_size = Vector2(0.0, 1.0)
	hdr_sep.color = Color(0.345, 0.502, 0.376, 0.34)
	root_v.add_child(hdr_sep)

	# 三大页签栏 + 异常分类子筛选
	var tab_wrap := PanelContainer.new()
	tab_wrap.add_theme_stylebox_override("panel", _make_panel_style(Color(0.032, 0.050, 0.038, 1.0), Color(0, 0, 0, 0), 0, 22, 10))
	root_v.add_child(tab_wrap)

	var tab_row := HBoxContainer.new()
	tab_row.add_theme_constant_override("separation", 10)
	tab_wrap.add_child(tab_row)

	var tabs_left := HBoxContainer.new()
	tabs_left.add_theme_constant_override("separation", 8)
	tabs_left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tab_row.add_child(tabs_left)

	for tspec in [
		["anomalies", "民俗异常"],
		["notes", "老周笔记"],
		["endings", "结局与统计"],
	]:
		var tid: String = String(tspec[0])
		var tb := Button.new()
		tb.text = String(tspec[1])
		_style_action_btn(tb, tid == _archive_tab, true)
		var captured_tid: String = tid
		tb.pressed.connect(func() -> void:
			_archive_tab = captured_tid
			_refresh_archive_modal_content()
		)
		tabs_left.add_child(tb)
		_archive_tab_btns[tid] = tb

	_archive_filter_bar = HBoxContainer.new()
	_archive_filter_bar.add_theme_constant_override("separation", 6)
	tab_row.add_child(_archive_filter_bar)

	for fspec in [
		["ALL", "全部记录"],
		["A", "A 门廊异化"],
		["B", "B 电表异常"],
		["C", "C 环境禁忌"],
	]:
		var fk: String = String(fspec[0])
		var fb := Button.new()
		fb.text = String(fspec[1])
		_style_action_btn(fb, fk == _archive_filter, true)
		var captured_fk: String = fk
		fb.pressed.connect(func() -> void:
			_archive_filter = captured_fk
			_refresh_archive_modal_content()
		)
		_archive_filter_bar.add_child(fb)
		_archive_filter_btns[fk] = fb

	var tab_sep := ColorRect.new()
	tab_sep.custom_minimum_size = Vector2(0.0, 1.0)
	tab_sep.color = Color(0.345, 0.502, 0.376, 0.22)
	root_v.add_child(tab_sep)

	# 滚动内容体
	_archive_body_scroll = ScrollContainer.new()
	_archive_body_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_archive_body_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	root_v.add_child(_archive_body_scroll)

	var body_pad := MarginContainer.new()
	body_pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body_pad.add_theme_constant_override("margin_left", 20)
	body_pad.add_theme_constant_override("margin_right", 20)
	body_pad.add_theme_constant_override("margin_top", 16)
	body_pad.add_theme_constant_override("margin_bottom", 18)
	_archive_body_scroll.add_child(body_pad)

	_archive_body_box = VBoxContainer.new()
	_archive_body_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_archive_body_box.add_theme_constant_override("separation", 12)
	body_pad.add_child(_archive_body_box)

func _on_archive_reset_clicked() -> void:
	if not _archive_confirm_reset:
		_archive_confirm_reset = true
		_archive_reset_btn.text = "确认清空档案？"
		_style_action_btn(_archive_reset_btn, true, true)
		return
	ArchiveStore.reset_archive(false)
	_archive_confirm_reset = false
	_refresh_archive_modal_content()

func _refresh_archive_modal_content() -> void:
	if _archive_body_box == null:
		return
	var snap: Dictionary = ArchiveStore.get_snapshot()
	var unlocked_ids: Array = snap.get("unlocked_anomaly_ids", [])
	var note_floors: Array = snap.get("collected_note_floors", [])
	var endings_unlocked: Array = snap.get("endings_unlocked", [])
	var max_fl: int = int(snap.get("max_floor_reached", 1))
	var total_notes: int = maxi(6, _story_notes.size())

	_archive_summary_lbl.text = "已收录异常 %d/12  ·  老周笔记 %d/%d  ·  最高抵达 %dF  ·  结局 %d/3" % [
		unlocked_ids.size(), note_floors.size(), total_notes, max_fl, endings_unlocked.size()
	]
	if not _archive_confirm_reset:
		_archive_reset_btn.text = "重置档案"
		_style_action_btn(_archive_reset_btn, false, true)

	(_archive_tab_btns["anomalies"] as Button).text = "民俗异常 (%d/12)" % unlocked_ids.size()
	(_archive_tab_btns["notes"] as Button).text = "老周笔记 (%d/%d)" % [note_floors.size(), total_notes]
	(_archive_tab_btns["endings"] as Button).text = "结局与统计 (%d/3)" % endings_unlocked.size()

	for tid in _archive_tab_btns.keys():
		var is_cur: bool = (String(tid) == _archive_tab)
		var btn: Button = _archive_tab_btns[tid] as Button
		btn.add_theme_stylebox_override(
			"normal",
			_make_panel_style(
				Color(0.141, 0.271, 0.196, 0.85) if is_cur else Color(0.063, 0.094, 0.075, 0.92),
				Color(0.886, 0.722, 0.341, 0.78) if is_cur else Color(0.345, 0.502, 0.376, 0.28),
				1, 12, 5
			)
		)
		btn.add_theme_color_override("font_color", Color(0.965, 0.922, 0.816) if is_cur else Color(0.584, 0.643, 0.561))

	_archive_filter_bar.visible = (_archive_tab == "anomalies")
	for fk in _archive_filter_btns.keys():
		var f_cur: bool = (String(fk) == _archive_filter)
		var fb: Button = _archive_filter_btns[fk] as Button
		fb.add_theme_stylebox_override(
			"normal",
			_make_panel_style(
				Color(0.102, 0.200, 0.141, 0.94) if f_cur else Color(0.063, 0.094, 0.075, 0.85),
				Color(0.886, 0.722, 0.341, 0.65) if f_cur else Color(0.345, 0.502, 0.376, 0.18),
				1, 9, 4
			)
		)
		fb.add_theme_color_override("font_color", Color(0.965, 0.922, 0.816) if f_cur else Color(0.584, 0.643, 0.561))

	for c in _archive_body_box.get_children():
		_archive_body_box.remove_child(c)
		c.queue_free()

	if _archive_tab == "anomalies":
		_populate_archive_anomalies_tab(unlocked_ids)
	elif _archive_tab == "notes":
		_populate_archive_notes_tab(note_floors)
	else:
		_populate_archive_endings_tab(snap)

	if _archive_body_scroll != null:
		_archive_body_scroll.scroll_vertical = 0
		_archive_body_scroll.set_deferred("scroll_vertical", 0)

func _populate_archive_anomalies_tab(unlocked_ids: Array) -> void:
	var grid := GridContainer.new()
	grid.columns = 3
	grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grid.add_theme_constant_override("h_separation", 12)
	grid.add_theme_constant_override("v_separation", 12)
	_archive_body_box.add_child(grid)

	for raw_item in _anomalies:
		if typeof(raw_item) != TYPE_DICTIONARY:
			continue
		var item: Dictionary = raw_item as Dictionary
		var klass: String = String(item.get("klass", "A"))
		if _archive_filter != "ALL" and klass != _archive_filter:
			continue
		var aid: int = int(item.get("id", 0))
		var is_unlocked: bool = (aid == 1) or unlocked_ids.has(aid)

		var card := PanelContainer.new()
		card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		card.add_theme_stylebox_override(
			"panel",
			_make_panel_style(
				Color(0.051, 0.082, 0.063, 0.96) if is_unlocked else Color(0.031, 0.051, 0.039, 0.94),
				Color(0.345, 0.502, 0.376, 0.40) if is_unlocked else Color(0.20, 0.259, 0.216, 0.42),
				1, 13, 11
			)
		)
		grid.add_child(card)

		var cv := VBoxContainer.new()
		cv.add_theme_constant_override("separation", 6)
		card.add_child(cv)

		var top_r := HBoxContainer.new()
		cv.add_child(top_r)

		var name_lbl := Label.new()
		name_lbl.text = "%02d. %s" % [aid, String(item.get("name", "")) if is_unlocked else "未收录异常 [机密]"]
		name_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		name_lbl.add_theme_font_size_override("font_size", 14)
		name_lbl.add_theme_color_override("font_color", Color(0.937, 0.910, 0.816) if is_unlocked else Color(0.56, 0.62, 0.54))
		top_r.add_child(name_lbl)

		var cls_lbl := Label.new()
		cls_lbl.text = "基准" if klass == "N" else ("%s 类" % klass)
		cls_lbl.add_theme_font_override("font", mono_font)
		cls_lbl.add_theme_font_size_override("font_size", 11)
		cls_lbl.add_theme_color_override("font_color", Color(0.886, 0.722, 0.341))
		top_r.add_child(cls_lbl)

		var sep := ColorRect.new()
		sep.custom_minimum_size = Vector2(0.0, 1.0)
		sep.color = Color(0.345, 0.502, 0.376, 0.24)
		cv.add_child(sep)

		if is_unlocked:
			var desc_lbl := Label.new()
			desc_lbl.text = String(item.get("desc", ""))
			desc_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			desc_lbl.add_theme_font_size_override("font_size", 12)
			desc_lbl.add_theme_color_override("font_color", Color(0.812, 0.839, 0.761, 0.90))
			cv.add_child(desc_lbl)

			var note_lbl := Label.new()
			note_lbl.text = "「%s」" % String(item.get("note", ""))
			note_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			note_lbl.add_theme_font_size_override("font_size", 11)
			note_lbl.add_theme_color_override("font_color", Color(0.875, 0.424, 0.384))
			cv.add_child(note_lbl)
		else:
			var lock_lbl := Label.new()
			lock_lbl.text = "■ 档案封存 · 尚未在巡楼中目击或处置该异常。查验电表箱、敲门核验或度过红灯/戏腔禁忌即可解锁详细批注。"
			lock_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			lock_lbl.add_theme_font_size_override("font_size", 11)
			lock_lbl.add_theme_color_override("font_color", Color(0.447, 0.510, 0.435))
			cv.add_child(lock_lbl)

		var spacer := Control.new()
		spacer.size_flags_vertical = Control.SIZE_EXPAND_FILL
		cv.add_child(spacer)

		var hint_lbl := Label.new()
		hint_lbl.text = "处置：%s" % (String(item.get("hint", "")) if is_unlocked else "请对照 [Tab] 铅印守则应对")
		hint_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		hint_lbl.add_theme_font_override("font", mono_font)
		hint_lbl.add_theme_font_size_override("font_size", 11)
		hint_lbl.add_theme_color_override("font_color", Color(0.518, 0.769, 0.565))
		cv.add_child(hint_lbl)

func _populate_archive_notes_tab(collected_floors: Array) -> void:
	var grid := GridContainer.new()
	grid.columns = 2
	grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grid.add_theme_constant_override("h_separation", 14)
	grid.add_theme_constant_override("v_separation", 14)
	_archive_body_box.add_child(grid)

	for raw_note in _story_notes:
		if typeof(raw_note) != TYPE_DICTIONARY:
			continue
		var note: Dictionary = raw_note as Dictionary
		var fl: int = int(note.get("floor", 1))
		var collected: bool = collected_floors.has(fl)

		var card := PanelContainer.new()
		card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		card.add_theme_stylebox_override(
			"panel",
			_make_panel_style(
				Color(0.082, 0.071, 0.047, 0.96) if collected else Color(0.031, 0.051, 0.039, 0.94),
				Color(0.702, 0.600, 0.384, 0.48) if collected else Color(0.20, 0.259, 0.216, 0.42),
				1, 14, 12
			)
		)
		grid.add_child(card)

		var cv := VBoxContainer.new()
		cv.add_theme_constant_override("separation", 6)
		card.add_child(cv)

		var top_r := HBoxContainer.new()
		cv.add_child(top_r)

		var title_l := Label.new()
		title_l.text = "%dF · %s" % [fl, String(note.get("title", "")) if collected else "未拾取的字条"]
		title_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		title_l.add_theme_font_size_override("font_size", 14)
		title_l.add_theme_color_override("font_color", Color(0.941, 0.902, 0.784) if collected else Color(0.56, 0.62, 0.54))
		top_r.add_child(title_l)

		var st_l := Label.new()
		st_l.text = "已归档" if collected else "未发现"
		st_l.add_theme_font_override("font", mono_font)
		st_l.add_theme_font_size_override("font_size", 11)
		st_l.add_theme_color_override("font_color", Color(0.886, 0.722, 0.341) if collected else Color(0.48, 0.55, 0.47))
		top_r.add_child(st_l)

		var sep := ColorRect.new()
		sep.custom_minimum_size = Vector2(0.0, 1.0)
		sep.color = Color(0.345, 0.502, 0.376, 0.25)
		cv.add_child(sep)

		if collected:
			var meta_l := Label.new()
			meta_l.text = "%s  ·  %s" % [String(note.get("author", "老周")), String(note.get("dateStamp", ""))]
			meta_l.add_theme_font_override("font", mono_font)
			meta_l.add_theme_font_size_override("font_size", 10)
			meta_l.add_theme_color_override("font_color", Color(0.68, 0.63, 0.52))
			cv.add_child(meta_l)

			var paras: Array = note.get("paragraphs", [])
			for p in paras:
				var pl := Label.new()
				pl.text = String(p)
				pl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				pl.add_theme_font_size_override("font_size", 12)
				pl.add_theme_color_override("font_color", Color(0.851, 0.824, 0.745, 0.92))
				cv.add_child(pl)

			var mnote := String(note.get("marginNote", ""))
			if mnote != "":
				var ml := Label.new()
				ml.text = mnote
				ml.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				ml.add_theme_font_size_override("font_size", 11)
				ml.add_theme_color_override("font_color", Color(0.890, 0.424, 0.384))
				cv.add_child(ml)
		else:
			var clue_l := Label.new()
			clue_l.text = "■ 线索位置提示：位于 %dF「%s」，走近按 [E] 拾取。\n本周目收齐六页老周笔记，并在天台把「四〇四 · 全楼总表」标记为异常（切勿签字），即可揭开真结局《404 结案》。" % [
				fl, String(note.get("shortLabel", "待搜寻"))
			]
			clue_l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			clue_l.add_theme_font_size_override("font_size", 12)
			clue_l.add_theme_color_override("font_color", Color(0.447, 0.510, 0.435))
			cv.add_child(clue_l)

func _populate_archive_endings_tab(snap: Dictionary) -> void:
	# 1. 巡楼统计四格
	var stat_grid := GridContainer.new()
	stat_grid.columns = 4
	stat_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	stat_grid.add_theme_constant_override("h_separation", 12)
	_archive_body_box.add_child(stat_grid)

	var stat_items: Array = [
		["累计巡楼", "%d 次" % int(snap.get("runs", 0)), Color(0.937, 0.910, 0.816)],
		["成功存活", "%d 次" % int(snap.get("survivals", 0)), Color(0.518, 0.84, 0.60)],
		["巡楼身亡", "%d 次" % int(snap.get("deaths", 0)), Color(0.92, 0.42, 0.38)],
		["最高抵达", "%dF / 7F" % int(snap.get("max_floor_reached", 1)), Color(0.886, 0.722, 0.341)],
	]
	for si in stat_items:
		var scard := PanelContainer.new()
		scard.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		scard.custom_minimum_size = Vector2(0.0, 68.0)
		scard.add_theme_stylebox_override("panel", _make_panel_style(Color(0.051, 0.082, 0.063, 0.95), Color(0.345, 0.502, 0.376, 0.35), 1, 14, 10))
		stat_grid.add_child(scard)
		var sv := VBoxContainer.new()
		sv.add_theme_constant_override("separation", 4)
		scard.add_child(sv)
		var k_l := Label.new()
		k_l.text = String(si[0])
		k_l.add_theme_font_override("font", mono_font)
		k_l.add_theme_font_size_override("font_size", 11)
		k_l.add_theme_color_override("font_color", Color(0.58, 0.65, 0.57))
		sv.add_child(k_l)
		var v_l := Label.new()
		v_l.text = String(si[1])
		v_l.add_theme_font_override("font", mono_font)
		v_l.add_theme_font_size_override("font_size", 20)
		v_l.add_theme_color_override("font_color", si[2] as Color)
		sv.add_child(v_l)

	# 2. 三结局卷宗卡片
	var unlocked_endings: Array = snap.get("endings_unlocked", [])
	var ending_specs: Array = [
		{
			"kind": "normal",
			"fallback_title": "侥幸下班",
			"fallback_badge": "NORMAL ENDING · 06:00",
			"col": Color(0.561, 0.706, 0.824),
			"bg": Color(0.031, 0.051, 0.071, 0.95),
			"locked_hint": "抵达 7F 天台并标记「四〇四 · 全楼总表」为异常（未集齐六页老周笔记）即可解锁。",
		},
		{
			"kind": "true",
			"fallback_title": "404 结案",
			"fallback_badge": "TRUE ENDING · CASE 404 CLOSED",
			"col": Color(0.886, 0.722, 0.341),
			"bg": Color(0.063, 0.051, 0.027, 0.95),
			"locked_hint": String(_dataset.get("normalEndingHint", "本周目收齐六页老周笔记，并在天台把「四〇四 · 全楼总表」标记为异常（切勿签字），即可揭开真结局《404 结案》。")),
		},
		{
			"kind": "hidden",
			"fallback_title": "顶替",
			"fallback_badge": "HIDDEN ENDING · 轮到你了",
			"col": Color(0.937, 0.353, 0.310),
			"bg": Color(0.055, 0.018, 0.018, 0.95),
			"locked_hint": "机密档案：若你在 7F 天台全楼总表上听从召唤落笔签字……",
		},
	]

	for es in ending_specs:
		var kind: String = String(es["kind"])
		var unlocked: bool = unlocked_endings.has(kind)
		var edata: Dictionary = _endings_data.get(kind, {}) if typeof(_endings_data.get(kind, null)) == TYPE_DICTIONARY else {}
		var accent: Color = es["col"] as Color

		var card := PanelContainer.new()
		card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		card.add_theme_stylebox_override(
			"panel",
			_make_panel_style(
				es["bg"] as Color if unlocked else Color(0.031, 0.048, 0.038, 0.92),
				Color(accent.r, accent.g, accent.b, 0.65) if unlocked else Color(0.22, 0.28, 0.24, 0.38),
				1, 16, 13
			)
		)
		_archive_body_box.add_child(card)

		var cv := VBoxContainer.new()
		cv.add_theme_constant_override("separation", 6)
		card.add_child(cv)

		var hdr := HBoxContainer.new()
		cv.add_child(hdr)
		var b_lbl := Label.new()
		b_lbl.text = String(edata.get("badge", es["fallback_badge"])) if unlocked else "SEALED ENDING · 未解锁"
		b_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b_lbl.add_theme_font_override("font", mono_font)
		b_lbl.add_theme_font_size_override("font_size", 11)
		b_lbl.add_theme_color_override("font_color", accent if unlocked else Color(0.48, 0.54, 0.47))
		hdr.add_child(b_lbl)

		var st_lbl := Label.new()
		st_lbl.text = "已归档" if unlocked else "未达成"
		st_lbl.add_theme_font_override("font", mono_font)
		st_lbl.add_theme_font_size_override("font_size", 11)
		st_lbl.add_theme_color_override("font_color", accent if unlocked else Color(0.48, 0.54, 0.47))
		hdr.add_child(st_lbl)

		var t_lbl := Label.new()
		t_lbl.text = "结局：《%s》" % (String(edata.get("title", es["fallback_title"])) if unlocked else "？？？")
		t_lbl.add_theme_font_size_override("font_size", 16)
		t_lbl.add_theme_color_override("font_color", Color(0.96, 0.93, 0.85) if unlocked else Color(0.55, 0.60, 0.53))
		cv.add_child(t_lbl)

		if unlocked:
			var paras: Array = edata.get("paragraphs", [])
			for p in paras:
				var pl := Label.new()
				pl.text = String(p)
				pl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				pl.add_theme_font_size_override("font_size", 12)
				pl.add_theme_color_override("font_color", Color(0.84, 0.82, 0.76, 0.92))
				cv.add_child(pl)
			var emph: String = String(edata.get("emphasis", ""))
			if emph != "":
				var el := Label.new()
				el.text = emph
				el.add_theme_font_size_override("font_size", 13)
				el.add_theme_color_override("font_color", Color(0.95, 0.36, 0.31))
				cv.add_child(el)
		else:
			var hl := Label.new()
			hl.text = String(es["locked_hint"])
			hl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			hl.add_theme_font_size_override("font_size", 12)
			hl.add_theme_color_override("font_color", Color(0.46, 0.53, 0.45))
			cv.add_child(hl)


# ----------------------------------------------------------------------------
# 2. 系统设置弹窗（1:1 还原 SettingsModal.tsx + 持久化）
# ----------------------------------------------------------------------------

func _build_settings_modal() -> void:
	settings_modal = PanelContainer.new()
	settings_modal.name = "SettingsModal"
	settings_modal.theme = _make_theme()
	settings_modal.add_theme_stylebox_override(
		"panel",
		_make_panel_style(Color(0.039, 0.075, 0.055, 0.98), Color(0.345, 0.502, 0.376, 0.55), 1, 0, 0)
	)
	settings_modal.set_anchors_preset(Control.PRESET_CENTER)
	settings_modal.offset_left = -335.0
	settings_modal.offset_right = 335.0
	settings_modal.offset_top = -328.0
	settings_modal.offset_bottom = 328.0
	settings_modal.visible = false
	modal_layer.add_child(settings_modal)

	var root_v := VBoxContainer.new()
	root_v.add_theme_constant_override("separation", 0)
	settings_modal.add_child(root_v)

	# Header
	var hdr_p := PanelContainer.new()
	hdr_p.add_theme_stylebox_override("panel", _make_panel_style(Color(0.035, 0.065, 0.048, 1.0), Color(0, 0, 0, 0), 0, 20, 9))
	root_v.add_child(hdr_p)

	var hdr_h := HBoxContainer.new()
	hdr_p.add_child(hdr_h)
	var hv := VBoxContainer.new()
	hv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hdr_h.add_child(hv)

	var h_sub := Label.new()
	h_sub.text = "独立单机客户端 · 系统参数"
	h_sub.add_theme_font_override("font", mono_wide_font)
	h_sub.add_theme_font_size_override("font_size", 10)
	h_sub.add_theme_color_override("font_color", Color(0.545, 0.627, 0.529))
	hv.add_child(h_sub)

	var h_title := Label.new()
	h_title.text = "系统设置"
	h_title.add_theme_font_override("font", menu_item_font)
	h_title.add_theme_font_size_override("font_size", 18)
	h_title.add_theme_color_override("font_color", Color(0.953, 0.925, 0.824))
	hv.add_child(h_title)

	var x_btn := Button.new()
	x_btn.text = "✕"
	_style_action_btn(x_btn, false, true)
	x_btn.pressed.connect(close_settings_modal)
	hdr_h.add_child(x_btn)

	var sep1 := ColorRect.new()
	sep1.custom_minimum_size = Vector2(0.0, 1.0)
	sep1.color = Color(0.345, 0.502, 0.376, 0.32)
	root_v.add_child(sep1)

	# Main Scroll Body（单屏高密度编排，默认折叠高级设置时在 1280x720 首屏完整呈现全部核心参数！）
	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	root_v.add_child(scroll)

	var pad := MarginContainer.new()
	pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pad.add_theme_constant_override("margin_left", 20)
	pad.add_theme_constant_override("margin_right", 20)
	pad.add_theme_constant_override("margin_top", 10)
	pad.add_theme_constant_override("margin_bottom", 10)
	scroll.add_child(pad)

	var body := VBoxContainer.new()
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_theme_constant_override("separation", 6)
	pad.add_child(body)

	# ---- Section 1: 画面与显示 ----
	_add_settings_section_header(body, "画面与显示")

	# 显示模式 + 画面风格 并排紧凑双栏
	var row_disp := HBoxContainer.new()
	row_disp.add_theme_constant_override("separation", 14)
	body.add_child(row_disp)

	var left_fs := HBoxContainer.new()
	left_fs.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left_fs.add_theme_constant_override("separation", 6)
	row_disp.add_child(left_fs)
	var lbl_fs := Label.new()
	lbl_fs.text = "显示模式 (F11)"
	lbl_fs.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lbl_fs.add_theme_font_size_override("font_size", 12)
	lbl_fs.add_theme_color_override("font_color", Color(0.929, 0.902, 0.808))
	left_fs.add_child(lbl_fs)
	_set_fs_on_btn = Button.new()
	_set_fs_on_btn.text = "全屏"
	_set_fs_on_btn.custom_minimum_size = Vector2(54.0, 0.0)
	_set_fs_on_btn.pressed.connect(func() -> void: _commit_setting({"fullscreen": true}))
	left_fs.add_child(_set_fs_on_btn)
	_set_fs_off_btn = Button.new()
	_set_fs_off_btn.text = "窗口"
	_set_fs_off_btn.custom_minimum_size = Vector2(54.0, 0.0)
	_set_fs_off_btn.pressed.connect(func() -> void: _commit_setting({"fullscreen": false}))
	left_fs.add_child(_set_fs_off_btn)

	var right_px := HBoxContainer.new()
	right_px.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_px.add_theme_constant_override("separation", 6)
	row_disp.add_child(right_px)
	var lbl_px := Label.new()
	lbl_px.text = "画面风格 (F2)"
	lbl_px.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lbl_px.add_theme_font_size_override("font_size", 12)
	lbl_px.add_theme_color_override("font_color", Color(0.929, 0.902, 0.808))
	right_px.add_child(lbl_px)
	_set_pixel_hd_btn = Button.new()
	_set_pixel_hd_btn.text = "高清"
	_set_pixel_hd_btn.custom_minimum_size = Vector2(54.0, 0.0)
	_set_pixel_hd_btn.pressed.connect(func() -> void: _commit_setting({"pixel_mode": false}))
	right_px.add_child(_set_pixel_hd_btn)
	_set_pixel_540_btn = Button.new()
	_set_pixel_540_btn.text = "540p像素"
	_set_pixel_540_btn.pressed.connect(func() -> void: _commit_setting({"pixel_mode": true}))
	right_px.add_child(_set_pixel_540_btn)

	# 渲染画质 + 帧率上限
	var row_q := _make_setting_row(body, "渲染画质", "光照与抗锯齿")
	var q_grp := HBoxContainer.new()
	q_grp.add_theme_constant_override("separation", 6)
	row_q.add_child(q_grp)
	for qopt in QUALITY_OPTIONS:
		var qid: String = String(qopt[0])
		var qb := Button.new()
		qb.text = String(qopt[1])
		qb.custom_minimum_size = Vector2(56.0, 0.0)
		var c_qid: String = qid
		qb.pressed.connect(func() -> void: _commit_setting({"graphics_quality": c_qid}))
		q_grp.add_child(qb)
		_set_quality_btns[qid] = qb

	# 视野 FOV (65°–95°; 底层支持 60°–95°)
	var fov_pair := _add_setting_slider(body, "第一人称视野 (FOV)", "65°–95°", 65.0, 95.0, 1.0)
	_set_fov_slider = fov_pair[0] as HSlider
	_set_fov_val_lbl = fov_pair[1] as Label
	_set_fov_slider.value_changed.connect(func(v: float) -> void:
		if _syncing_settings_ui:
			return
		_set_fov_val_lbl.text = "%d°" % int(round(v))
		_commit_setting({"fov": v})
	)

	# 垂直同步 & 显示帧率 并排紧凑双栏
	var row_vs_fps := HBoxContainer.new()
	row_vs_fps.add_theme_constant_override("separation", 14)
	body.add_child(row_vs_fps)

	var left_vs := HBoxContainer.new()
	left_vs.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row_vs_fps.add_child(left_vs)
	var lbl_vs := Label.new()
	lbl_vs.text = "垂直同步 (VSync)"
	lbl_vs.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lbl_vs.add_theme_font_size_override("font_size", 12)
	lbl_vs.add_theme_color_override("font_color", Color(0.929, 0.902, 0.808))
	left_vs.add_child(lbl_vs)
	_set_vsync_btn = Button.new()
	_set_vsync_btn.custom_minimum_size = Vector2(72.0, 0.0)
	_set_vsync_btn.pressed.connect(func() -> void:
		_commit_setting({"vsync": not bool(_current_settings.get("vsync", true))})
	)
	left_vs.add_child(_set_vsync_btn)

	var right_sf := HBoxContainer.new()
	right_sf.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row_vs_fps.add_child(right_sf)
	var lbl_sf := Label.new()
	lbl_sf.text = "显示帧率 (FPS)"
	lbl_sf.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lbl_sf.add_theme_font_size_override("font_size", 12)
	lbl_sf.add_theme_color_override("font_color", Color(0.929, 0.902, 0.808))
	right_sf.add_child(lbl_sf)
	_set_show_fps_btn = Button.new()
	_set_show_fps_btn.custom_minimum_size = Vector2(72.0, 0.0)
	_set_show_fps_btn.pressed.connect(func() -> void:
		_commit_setting({"show_fps": not bool(_current_settings.get("show_fps", false))})
	)
	right_sf.add_child(_set_show_fps_btn)

	var row_fps_cap := _make_setting_row(body, "帧率上限", "")
	var cap_grp := HBoxContainer.new()
	cap_grp.add_theme_constant_override("separation", 4)
	row_fps_cap.add_child(cap_grp)
	for fopt in MAX_FPS_OPTIONS:
		var fval: int = int(fopt[0])
		var fb := Button.new()
		fb.text = String(fopt[1])
		var c_fval: int = fval
		fb.pressed.connect(func() -> void: _commit_setting({"max_fps": c_fval}))
		cap_grp.add_child(fb)
		_set_fps_cap_btns[fval] = fb

	# ---- Section 2: 键鼠操控 ----
	_add_settings_section_header(body, "键鼠操控")

	var sens_pair := _add_setting_slider(body, "鼠标灵敏度", "0.30x–2.50x", 0.30, 2.50, 0.05)
	_set_sens_slider = sens_pair[0] as HSlider
	_set_sens_val_lbl = sens_pair[1] as Label
	_set_sens_slider.value_changed.connect(func(v: float) -> void:
		if _syncing_settings_ui:
			return
		_set_sens_val_lbl.text = "%.2fx" % v
		_commit_setting({"mouse_sensitivity": v})
	)

	# 反转 Y 轴 + 游戏准星开关与预览 并排紧凑双栏
	var row_ctrl2 := HBoxContainer.new()
	row_ctrl2.add_theme_constant_override("separation", 14)
	body.add_child(row_ctrl2)

	var left_inv := HBoxContainer.new()
	left_inv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row_ctrl2.add_child(left_inv)
	var lbl_inv := Label.new()
	lbl_inv.text = "反转 Y 轴"
	lbl_inv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lbl_inv.add_theme_font_size_override("font_size", 12)
	lbl_inv.add_theme_color_override("font_color", Color(0.929, 0.902, 0.808))
	left_inv.add_child(lbl_inv)
	_set_invert_y_btn = Button.new()
	_set_invert_y_btn.custom_minimum_size = Vector2(72.0, 0.0)
	_set_invert_y_btn.pressed.connect(func() -> void:
		_commit_setting({"invert_y": not bool(_current_settings.get("invert_y", false))})
	)
	left_inv.add_child(_set_invert_y_btn)

	var right_ch := HBoxContainer.new()
	right_ch.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_ch.add_theme_constant_override("separation", 6)
	row_ctrl2.add_child(right_ch)
	var lbl_ch := Label.new()
	lbl_ch.text = "游戏准星"
	lbl_ch.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lbl_ch.add_theme_font_size_override("font_size", 12)
	lbl_ch.add_theme_color_override("font_color", Color(0.929, 0.902, 0.808))
	right_ch.add_child(lbl_ch)
	_set_crosshair_preview = CrosshairPreviewControl.new()
	right_ch.add_child(_set_crosshair_preview)
	_set_crosshair_btn = Button.new()
	_set_crosshair_btn.custom_minimum_size = Vector2(72.0, 0.0)
	_set_crosshair_btn.pressed.connect(func() -> void:
		_commit_setting({"crosshair_enabled": not bool(_current_settings.get("crosshair_enabled", true))})
	)
	right_ch.add_child(_set_crosshair_btn)

	var row_chs := _make_setting_row(body, "准星样式", "圆点 / 圆环 / 十字")
	var chs_grp := HBoxContainer.new()
	chs_grp.add_theme_constant_override("separation", 6)
	row_chs.add_child(chs_grp)
	for sopt in CROSSHAIR_STYLE_OPTIONS:
		var sid: String = String(sopt[0])
		var sb := Button.new()
		sb.text = String(sopt[1])
		sb.custom_minimum_size = Vector2(56.0, 0.0)
		var c_sid: String = sid
		sb.pressed.connect(func() -> void: _commit_setting({"crosshair_style": c_sid}))
		chs_grp.add_child(sb)
		_set_crosshair_style_btns[sid] = sb

	# ---- Section 3: 声音 ----
	_add_settings_section_header(body, "声音")

	var vol_wrap := VBoxContainer.new()
	vol_wrap.add_theme_constant_override("separation", 3)
	body.add_child(vol_wrap)

	var vol_hdr := HBoxContainer.new()
	vol_hdr.add_theme_constant_override("separation", 8)
	vol_wrap.add_child(vol_hdr)
	var vol_l := Label.new()
	vol_l.text = "主音量"
	vol_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vol_l.add_theme_font_size_override("font_size", 12)
	vol_l.add_theme_color_override("font_color", Color(0.929, 0.902, 0.808))
	vol_hdr.add_child(vol_l)

	_set_vol_val_lbl = Label.new()
	_set_vol_val_lbl.add_theme_font_override("font", mono_font)
	_set_vol_val_lbl.add_theme_font_size_override("font_size", 12)
	_set_vol_val_lbl.add_theme_color_override("font_color", Color(0.886, 0.722, 0.341))
	vol_hdr.add_child(_set_vol_val_lbl)

	_set_mute_btn = Button.new()
	_set_mute_btn.text = "静音"
	_set_mute_btn.pressed.connect(func() -> void:
		_commit_setting({"muted": not bool(_current_settings.get("muted", false))})
	)
	vol_hdr.add_child(_set_mute_btn)

	_set_vol_slider = HSlider.new()
	_set_vol_slider.min_value = 0.0
	_set_vol_slider.max_value = 100.0
	_set_vol_slider.step = 1.0
	_set_vol_slider.value_changed.connect(func(v: float) -> void:
		if _syncing_settings_ui:
			return
		_set_vol_val_lbl.text = "%d%%" % int(round(v))
		_commit_setting({"master_volume": v / 100.0})
	)
	vol_wrap.add_child(_set_vol_slider)

	var row_amb := _make_setting_row(body, "环境音开关", "标题 BGM · 雨夜与楼层氛围")
	_set_ambient_btn = Button.new()
	_set_ambient_btn.custom_minimum_size = Vector2(72.0, 0.0)
	_set_ambient_btn.pressed.connect(func() -> void:
		_commit_setting({"ambient_enabled": not bool(_current_settings.get("ambient_enabled", true))})
	)
	row_amb.add_child(_set_ambient_btn)

	# ---- Section 4: 折叠「高级设置」 ----
	var adv_sep := ColorRect.new()
	adv_sep.custom_minimum_size = Vector2(0.0, 1.0)
	adv_sep.color = Color(0.345, 0.502, 0.376, 0.28)
	body.add_child(adv_sep)

	_set_adv_toggle_btn = Button.new()
	_set_adv_toggle_btn.flat = true
	_set_adv_toggle_btn.focus_mode = Control.FOCUS_NONE
	_set_adv_toggle_btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
	_set_adv_toggle_btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	_set_adv_toggle_btn.text = "▸  高级设置   （HUD 字号 · 准星微调 · 鼠标手感）"
	_set_adv_toggle_btn.add_theme_font_size_override("font_size", 12)
	_set_adv_toggle_btn.add_theme_color_override("font_color", Color(0.706, 0.761, 0.682))
	_set_adv_toggle_btn.add_theme_color_override("font_hover_color", Color(0.886, 0.722, 0.341))
	_set_adv_toggle_btn.pressed.connect(func() -> void:
		_set_adv_panel.visible = not _set_adv_panel.visible
		_set_adv_toggle_btn.text = "%s  高级设置   （HUD 字号 · 准星微调 · 鼠标手感）" % ("▾" if _set_adv_panel.visible else "▸")
	)
	body.add_child(_set_adv_toggle_btn)

	_set_adv_panel = PanelContainer.new()
	_set_adv_panel.visible = false
	_set_adv_panel.add_theme_stylebox_override("panel", _make_panel_style(Color(0.027, 0.063, 0.043, 0.96), Color(0.345, 0.502, 0.376, 0.28), 1, 14, 12))
	body.add_child(_set_adv_panel)

	var adv_v := VBoxContainer.new()
	adv_v.add_theme_constant_override("separation", 10)
	_set_adv_panel.add_child(adv_v)

	# HUD 文字大小
	var row_hsz := _make_setting_row(adv_v, "HUD 文字大小", "")
	var hsz_grp := HBoxContainer.new()
	hsz_grp.add_theme_constant_override("separation", 6)
	row_hsz.add_child(hsz_grp)
	for hsopt in HUD_TEXT_SIZE_OPTIONS:
		var hid: String = String(hsopt[0])
		var hb := Button.new()
		hb.text = String(hsopt[1])
		hb.custom_minimum_size = Vector2(54.0, 0.0)
		var c_hid: String = hid
		hb.pressed.connect(func() -> void: _commit_setting({"hud_text_size": c_hid}))
		hsz_grp.add_child(hb)
		_set_hud_size_btns[hid] = hb

	# 准星颜色
	var row_chc := _make_setting_row(adv_v, "准星颜色", "")
	var chc_grp := HBoxContainer.new()
	chc_grp.add_theme_constant_override("separation", 6)
	row_chc.add_child(chc_grp)
	for copt in CROSSHAIR_COLOR_OPTIONS:
		var cid: String = String(copt[0])
		var cb := Button.new()
		cb.text = String(copt[1])
		var c_cid: String = cid
		cb.pressed.connect(func() -> void: _commit_setting({"crosshair_color": c_cid}))
		chc_grp.add_child(cb)
		_set_ch_color_btns[cid] = cb

	var chsz_pair := _add_setting_slider(adv_v, "准星大小", "2–12px", 2.0, 12.0, 1.0)
	_set_ch_size_slider = chsz_pair[0] as HSlider
	_set_ch_size_val_lbl = chsz_pair[1] as Label
	_set_ch_size_slider.value_changed.connect(func(v: float) -> void:
		if _syncing_settings_ui:
			return
		_set_ch_size_val_lbl.text = "%dpx" % int(round(v))
		_commit_setting({"crosshair_size": int(round(v))})
	)

	var chal_pair := _add_setting_slider(adv_v, "准星透明度", "5%–100%", 5.0, 100.0, 5.0)
	_set_ch_alpha_slider = chal_pair[0] as HSlider
	_set_ch_alpha_val_lbl = chal_pair[1] as Label
	_set_ch_alpha_slider.value_changed.connect(func(v: float) -> void:
		if _syncing_settings_ui:
			return
		_set_ch_alpha_val_lbl.text = "%d%%" % int(round(v))
		_commit_setting({"crosshair_opacity": v / 100.0})
	)

	var dz_pair := _add_setting_slider(adv_v, "鼠标死区", "0 为关闭", 0.0, 4.0, 0.1)
	_set_deadzone_slider = dz_pair[0] as HSlider
	_set_deadzone_val_lbl = dz_pair[1] as Label
	_set_deadzone_slider.value_changed.connect(func(v: float) -> void:
		if _syncing_settings_ui:
			return
		_set_deadzone_val_lbl.text = "%.1fpx" % v
		_commit_setting({"mouse_deadzone": v})
	)

	var sm_pair := _add_setting_slider(adv_v, "鼠标平滑", "0 为原始手感", 0.0, 90.0, 5.0)
	_set_smooth_slider = sm_pair[0] as HSlider
	_set_smooth_val_lbl = sm_pair[1] as Label
	_set_smooth_slider.value_changed.connect(func(v: float) -> void:
		if _syncing_settings_ui:
			return
		_set_smooth_val_lbl.text = "%d%%" % int(round(v))
		_commit_setting({"mouse_smoothing": v / 100.0})
	)

	var ac_pair := _add_setting_slider(adv_v, "鼠标加速度", "0 为关闭", 0.0, 100.0, 5.0)
	_set_accel_slider = ac_pair[0] as HSlider
	_set_accel_val_lbl = ac_pair[1] as Label
	_set_accel_slider.value_changed.connect(func(v: float) -> void:
		if _syncing_settings_ui:
			return
		_set_accel_val_lbl.text = "%d%%" % int(round(v))
		_commit_setting({"mouse_acceleration": v / 100.0})
	)

	# Footer Actions
	var sep2 := ColorRect.new()
	sep2.custom_minimum_size = Vector2(0.0, 1.0)
	sep2.color = Color(0.345, 0.502, 0.376, 0.32)
	root_v.add_child(sep2)

	var ftr_p := PanelContainer.new()
	ftr_p.add_theme_stylebox_override("panel", _make_panel_style(Color(0.027, 0.055, 0.039, 1.0), Color(0, 0, 0, 0), 0, 22, 11))
	root_v.add_child(ftr_p)

	var ftr_h := HBoxContainer.new()
	ftr_p.add_child(ftr_h)

	var reset_btn := Button.new()
	reset_btn.text = "恢复默认"
	_style_action_btn(reset_btn, false, false)
	reset_btn.pressed.connect(func() -> void:
		var defaults: Dictionary = ArchiveStore.reset_settings()
		_current_settings = defaults
		_sync_settings_modal_controls()
		_emit_all_settings_signals(defaults)
	)
	ftr_h.add_child(reset_btn)

	var sp_mid := Control.new()
	sp_mid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ftr_h.add_child(sp_mid)

	var save_btn := Button.new()
	save_btn.text = "保存并关闭"
	_style_action_btn(save_btn, true, false)
	save_btn.add_theme_stylebox_override("normal", _make_panel_style(Color(0.612, 0.141, 0.118, 0.92), Color(0.851, 0.255, 0.212, 1.0), 1, 22, 7))
	save_btn.pressed.connect(close_settings_modal)
	ftr_h.add_child(save_btn)

func _add_settings_section_header(parent: VBoxContainer, text_str: String) -> void:
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 4)
	parent.add_child(v)
	var l := Label.new()
	l.text = text_str
	l.add_theme_font_override("font", menu_item_font)
	l.add_theme_font_size_override("font_size", 12)
	l.add_theme_color_override("font_color", Color(0.886, 0.722, 0.341))
	v.add_child(l)
	var line := ColorRect.new()
	line.custom_minimum_size = Vector2(0.0, 1.0)
	line.color = Color(0.345, 0.502, 0.376, 0.24)
	v.add_child(line)

func _make_setting_row(parent: VBoxContainer, label_txt: String, hint_txt: String) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	parent.add_child(row)

	var lv := HBoxContainer.new()
	lv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lv.add_theme_constant_override("separation", 8)
	row.add_child(lv)

	var l := Label.new()
	l.text = label_txt
	l.add_theme_font_size_override("font_size", 13)
	l.add_theme_color_override("font_color", Color(0.929, 0.902, 0.808))
	lv.add_child(l)

	if hint_txt != "":
		var hl := Label.new()
		hl.text = hint_txt
		hl.add_theme_font_size_override("font_size", 11)
		hl.add_theme_color_override("font_color", Color(0.486, 0.565, 0.471))
		lv.add_child(hl)
	return row

func _add_setting_slider(parent: VBoxContainer, label_txt: String, hint_txt: String, min_v: float, max_v: float, step_v: float) -> Array:
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 3)
	parent.add_child(box)

	var hdr := _make_setting_row(box, label_txt, hint_txt)
	var val_lbl := Label.new()
	val_lbl.add_theme_font_override("font", mono_font)
	val_lbl.add_theme_font_size_override("font_size", 12)
	val_lbl.add_theme_color_override("font_color", Color(0.886, 0.722, 0.341))
	hdr.add_child(val_lbl)

	var sl := HSlider.new()
	sl.min_value = min_v
	sl.max_value = max_v
	sl.step = step_v
	sl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	box.add_child(sl)
	return [sl, val_lbl]

func _commit_setting(patch: Dictionary) -> void:
	var updated: Dictionary = ArchiveStore.save_settings(patch)
	_current_settings = updated
	_sync_settings_modal_controls()
	_emit_all_settings_signals(updated)

func _emit_all_settings_signals(s: Dictionary) -> void:
	var eff_vol: float = 0.0 if bool(s.get("muted", false)) else float(s.get("master_volume", 0.75))
	settings_changed.emit(bool(s.get("pixel_mode", false)), float(s.get("mouse_sensitivity", 1.0)), eff_vol)
	user_settings_updated.emit(s.duplicate(true))

func _sync_settings_modal_controls() -> void:
	if _set_fs_on_btn == null:
		return
	_syncing_settings_ui = true
	var s: Dictionary = _current_settings

	var fs: bool = bool(s.get("fullscreen", false))
	_style_action_btn(_set_fs_on_btn, fs, true)
	_style_action_btn(_set_fs_off_btn, not fs, true)

	var px: bool = bool(s.get("pixel_mode", false))
	_style_action_btn(_set_pixel_hd_btn, not px, true)
	_style_action_btn(_set_pixel_540_btn, px, true)

	var qual: String = String(s.get("graphics_quality", "high"))
	for qid in _set_quality_btns.keys():
		_style_action_btn(_set_quality_btns[qid] as Button, String(qid) == qual, true)

	var fov_val: float = float(s.get("fov", 72.0))
	_set_fov_slider.value = clampf(fov_val, _set_fov_slider.min_value, _set_fov_slider.max_value)
	_set_fov_val_lbl.text = "%d°" % int(round(fov_val))

	var vsync_on: bool = bool(s.get("vsync", true))
	_set_vsync_btn.text = "已开启" if vsync_on else "已关闭"
	_style_action_btn(_set_vsync_btn, vsync_on, true)

	var cap_val: int = int(s.get("max_fps", 0))
	for fv in _set_fps_cap_btns.keys():
		_style_action_btn(_set_fps_cap_btns[fv] as Button, int(fv) == cap_val, true)

	var show_fps: bool = bool(s.get("show_fps", false))
	_set_show_fps_btn.text = "已开启" if show_fps else "已关闭"
	_style_action_btn(_set_show_fps_btn, show_fps, true)

	var sens_val: float = float(s.get("mouse_sensitivity", 1.0))
	_set_sens_slider.value = sens_val
	_set_sens_val_lbl.text = "%.2fx" % sens_val

	var inv_y: bool = bool(s.get("invert_y", false))
	_set_invert_y_btn.text = "已开启" if inv_y else "已关闭"
	_style_action_btn(_set_invert_y_btn, inv_y, true)

	var ch_on: bool = bool(s.get("crosshair_enabled", true))
	_set_crosshair_btn.text = "已开启" if ch_on else "已关闭"
	_style_action_btn(_set_crosshair_btn, ch_on, true)

	var ch_style: String = String(s.get("crosshair_style", "dot"))
	for sid in _set_crosshair_style_btns.keys():
		_style_action_btn(_set_crosshair_style_btns[sid] as Button, String(sid) == ch_style, true)

	var ch_col_id: String = String(s.get("crosshair_color", "bone"))
	var preview_col := Color(0.91, 0.882, 0.784)
	for copt in CROSSHAIR_COLOR_OPTIONS:
		if String(copt[0]) == ch_col_id:
			preview_col = copt[2] as Color
		if _set_ch_color_btns.has(String(copt[0])):
			_style_action_btn(_set_ch_color_btns[String(copt[0])] as Button, String(copt[0]) == ch_col_id, true)

	if _set_crosshair_preview is CrosshairPreviewControl:
		var cp := _set_crosshair_preview as CrosshairPreviewControl
		cp.ch_enabled = ch_on
		cp.ch_style = ch_style
		cp.ch_color = preview_col
		cp.ch_size = int(s.get("crosshair_size", 4))
		cp.ch_opacity = float(s.get("crosshair_opacity", 0.65))
		cp.queue_redraw()

	var vol_pct: int = int(round(float(s.get("master_volume", 0.75)) * 100.0))
	var muted_on: bool = bool(s.get("muted", false))
	_set_vol_slider.value = float(vol_pct)
	_set_vol_val_lbl.text = "已静音" if muted_on else ("%d%%" % vol_pct)
	_set_mute_btn.text = "取消静音" if muted_on else "静音"
	_style_action_btn(_set_mute_btn, muted_on, true)

	var amb_on: bool = bool(s.get("ambient_enabled", true))
	_set_ambient_btn.text = "已开启" if amb_on else "已关闭"
	_style_action_btn(_set_ambient_btn, amb_on, true)

	var hud_sz: String = String(s.get("hud_text_size", "standard"))
	for hid in _set_hud_size_btns.keys():
		_style_action_btn(_set_hud_size_btns[hid] as Button, String(hid) == hud_sz, true)

	var ch_sz: int = int(s.get("crosshair_size", 4))
	_set_ch_size_slider.value = float(ch_sz)
	_set_ch_size_val_lbl.text = "%dpx" % ch_sz

	var ch_al: int = int(round(float(s.get("crosshair_opacity", 0.65)) * 100.0))
	_set_ch_alpha_slider.value = float(ch_al)
	_set_ch_alpha_val_lbl.text = "%d%%" % ch_al

	var dz: float = float(s.get("mouse_deadzone", 0.0))
	_set_deadzone_slider.value = dz
	_set_deadzone_val_lbl.text = "%.1fpx" % dz

	var sm: int = int(round(float(s.get("mouse_smoothing", 0.0)) * 100.0))
	_set_smooth_slider.value = float(sm)
	_set_smooth_val_lbl.text = "%d%%" % sm

	var ac: int = int(round(float(s.get("mouse_acceleration", 0.0)) * 100.0))
	_set_accel_slider.value = float(ac)
	_set_accel_val_lbl.text = "%d%%" % ac

	_syncing_settings_ui = false


# ----------------------------------------------------------------------------
# 3. 1999 电影感 4 幕开场剧场（完整呈现 INTRO_STORY_ACTS 4 幕）
# ----------------------------------------------------------------------------

func _build_opening_cinema_overlay() -> void:
	opening_overlay = Control.new()
	opening_overlay.name = "OpeningCinemaOverlay"
	opening_overlay.theme = _make_theme()
	opening_overlay.set_anchors_preset(Control.PRESET_FULL_RECT)
	opening_overlay.visible = false
	opening_overlay.gui_input.connect(func(ev: InputEvent) -> void:
		if not _opening_active:
			return
		if ev is InputEventMouseButton and (ev as InputEventMouseButton).pressed and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT:
			_advance_opening_act()
	)
	modal_layer.add_child(opening_overlay)

	var black_bg := ColorRect.new()
	black_bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	black_bg.color = Color(0.008, 0.012, 0.012, 1.0)
	black_bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	opening_overlay.add_child(black_bg)

	_opening_bg_tex = TextureRect.new()
	_opening_bg_tex.set_anchors_preset(Control.PRESET_FULL_RECT)
	_opening_bg_tex.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_opening_bg_tex.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	_opening_bg_tex.modulate = Color(1.0, 1.0, 1.0, 0.58)
	_opening_bg_tex.mouse_filter = Control.MOUSE_FILTER_IGNORE
	opening_overlay.add_child(_opening_bg_tex)

	var cinema_veil := ColorRect.new()
	cinema_veil.set_anchors_preset(Control.PRESET_FULL_RECT)
	cinema_veil.color = Color(0.012, 0.016, 0.015, 0.46)
	cinema_veil.mouse_filter = Control.MOUSE_FILTER_IGNORE
	opening_overlay.add_child(cinema_veil)

	# 顶部 2.35:1 电影遮幅
	var top_bar := ColorRect.new()
	top_bar.set_anchors_preset(Control.PRESET_TOP_WIDE)
	top_bar.offset_bottom = 78.0
	top_bar.color = Color(0.008, 0.01, 0.01, 0.90)
	top_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	opening_overlay.add_child(top_bar)

	var bot_bar := ColorRect.new()
	bot_bar.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	bot_bar.offset_top = -104.0
	bot_bar.color = Color(0.008, 0.01, 0.01, 0.92)
	bot_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	opening_overlay.add_child(bot_bar)

	# 顶部章节头 + 跳过按钮
	var hdr := HBoxContainer.new()
	hdr.set_anchors_preset(Control.PRESET_TOP_WIDE)
	hdr.offset_left = 48.0
	hdr.offset_right = -48.0
	hdr.offset_top = 20.0
	hdr.offset_bottom = 66.0
	opening_overlay.add_child(hdr)

	var left_v := VBoxContainer.new()
	left_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left_v.add_theme_constant_override("separation", 3)
	hdr.add_child(left_v)

	var act_row := HBoxContainer.new()
	act_row.add_theme_constant_override("separation", 10)
	left_v.add_child(act_row)

	var dot_c := CenterContainer.new()
	act_row.add_child(dot_c)
	_opening_act_dot = ColorRect.new()
	_opening_act_dot.custom_minimum_size = Vector2(7.0, 7.0)
	_opening_act_dot.color = Color(0.875, 0.722, 0.384)
	dot_c.add_child(_opening_act_dot)

	_opening_act_header_lbl = Label.new()
	_opening_act_header_lbl.add_theme_font_override("font", menu_item_font)
	_opening_act_header_lbl.add_theme_font_size_override("font_size", 15)
	_opening_act_header_lbl.add_theme_color_override("font_color", Color(0.953, 0.922, 0.847))
	act_row.add_child(_opening_act_header_lbl)

	_opening_date_lbl = Label.new()
	_opening_date_lbl.add_theme_font_override("font", mono_wide_font)
	_opening_date_lbl.add_theme_font_size_override("font_size", 11)
	_opening_date_lbl.add_theme_color_override("font_color", Color(0.706, 0.671, 0.592, 0.86))
	left_v.add_child(_opening_date_lbl)

	var right_h := HBoxContainer.new()
	right_h.add_theme_constant_override("separation", 14)
	right_h.alignment = BoxContainer.ALIGNMENT_END
	hdr.add_child(right_h)

	_opening_dots_box = HBoxContainer.new()
	_opening_dots_box.add_theme_constant_override("separation", 6)
	var dots_cc := CenterContainer.new()
	dots_cc.add_child(_opening_dots_box)
	right_h.add_child(dots_cc)

	_opening_skip_btn = Button.new()
	_opening_skip_btn.text = "跳过开场 (Esc)"
	_style_action_btn(_opening_skip_btn, false, true)
	_opening_skip_btn.pressed.connect(func() -> void: close_opening_cinema(true))
	right_h.add_child(_opening_skip_btn)

	# 中央旁白字幕区
	var center_wrap := CenterContainer.new()
	center_wrap.set_anchors_preset(Control.PRESET_FULL_RECT)
	center_wrap.offset_left = 72.0
	center_wrap.offset_right = -72.0
	center_wrap.offset_top = 120.0
	center_wrap.offset_bottom = -120.0
	center_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	opening_overlay.add_child(center_wrap)

	_opening_lines_box = VBoxContainer.new()
	_opening_lines_box.custom_minimum_size = Vector2(980.0, 0.0)
	_opening_lines_box.alignment = BoxContainer.ALIGNMENT_CENTER
	_opening_lines_box.add_theme_constant_override("separation", 18)
	_opening_lines_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	center_wrap.add_child(_opening_lines_box)

	# 底部进度细线 + 操作提示
	var bot_v := VBoxContainer.new()
	bot_v.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	bot_v.offset_left = 80.0
	bot_v.offset_right = -80.0
	bot_v.offset_top = -68.0
	bot_v.offset_bottom = -22.0
	bot_v.add_theme_constant_override("separation", 10)
	bot_v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	opening_overlay.add_child(bot_v)

	var hint_l := Label.new()
	hint_l.text = "[ Space / 点击 ] 下一幕    ·    [ Esc ] 跳过开场返回标题"
	hint_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hint_l.add_theme_font_override("font", mono_wide_font)
	hint_l.add_theme_font_size_override("font_size", 11)
	hint_l.add_theme_color_override("font_color", Color(0.68, 0.65, 0.58, 0.74))
	bot_v.add_child(hint_l)

	var prog_track := Control.new()
	prog_track.custom_minimum_size = Vector2(0.0, 3.0)
	prog_track.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bot_v.add_child(prog_track)

	var prog_bg := ColorRect.new()
	prog_bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	prog_bg.color = Color(0.847, 0.812, 0.722, 0.16)
	prog_track.add_child(prog_bg)

	_opening_progress_fill = ColorRect.new()
	_opening_progress_fill.anchor_left = 0.0
	_opening_progress_fill.anchor_top = 0.0
	_opening_progress_fill.anchor_bottom = 1.0
	_opening_progress_fill.anchor_right = 0.25
	_opening_progress_fill.color = Color(0.875, 0.722, 0.384)
	prog_track.add_child(_opening_progress_fill)

	_opening_sfx_player = AudioStreamPlayer.new()
	_opening_sfx_player.volume_db = -5.0
	add_child(_opening_sfx_player)

func _get_opening_acts_list() -> Array:
	if not _intro_acts.is_empty():
		return _intro_acts
	return [
		{
			"dateCode": "一九九九年 · 中元节后",
			"chapterTitle": "封楼",
			"accentTone": "amber",
			"imagePath": "res://assets/images/cover_corridor_404_1795850100305.jpg",
			"cue": "distant_hum",
			"lines": [
				"中元节夜里，城南幸福里四号楼起了火。四〇四独居的林老太，没能出来。",
				"火调说是线路老化。楼封了。可每到午夜，四〇四门前的电表还在走字。",
			],
		},
		{
			"dateCode": "三日前 · 11 月 24 日 00:05",
			"chapterTitle": "失联",
			"accentTone": "crimson",
			"imagePath": "res://assets/images/cover_meter_box_1795850104481.jpg",
			"cue": "paper_flip",
			"lines": [
				"带你入行的老周独自进楼核表，再没出来。第三天清晨，他的夹板出现在供电所台阶上。",
				"夹板回来了。他撕下来的那几页，一页都没回来。",
			],
		},
		{
			"dateCode": "1999-11-27 · 00:05",
			"chapterTitle": "顶班",
			"accentTone": "crimson",
			"imagePath": "res://assets/images/cover_poster_stairwell_1795850104296.jpg",
			"cue": "gate_lock",
			"lines": [
				"何所长塞给你夹板和一张销户单——抄表员一栏，已经用钢笔填好了你的名字。",
				"身后的单元铁栅门，咔哒一声反锁了。",
			],
		},
		{
			"dateCode": "供南字第 044 号 · 铁律",
			"chapterTitle": "午夜巡楼",
			"accentTone": "phosphor",
			"imagePath": "res://assets/images/cover_corridor_404_1795850100305.jpg",
			"cue": "flashlight_click",
			"lines": [
				"「照着木夹板上写的做，别自己拿主意。」",
				"点亮铁壳手电。天亮之前，只签正常的表，只认看见的账。",
			],
		},
	]

func _render_opening_act(idx: int, play_cue: bool) -> void:
	var acts: Array = _get_opening_acts_list()
	if acts.is_empty():
		return
	var safe_idx: int = clampi(idx, 0, acts.size() - 1)
	_opening_act_idx = safe_idx
	_opening_act_elapsed = 0.0
	var act: Dictionary = acts[safe_idx] as Dictionary

	var tone: String = String(act.get("accentTone", "amber"))
	var accent := Color(0.875, 0.722, 0.384)
	if tone == "crimson":
		accent = Color(0.886, 0.337, 0.294)
	elif tone == "phosphor":
		accent = Color(0.525, 0.831, 0.580)

	_opening_act_dot.color = accent
	_opening_progress_fill.color = accent
	_opening_act_header_lbl.text = "第 %d / %d 幕  ·  %s" % [safe_idx + 1, acts.size(), String(act.get("chapterTitle", ""))]
	_opening_date_lbl.text = String(act.get("dateCode", ""))

	var img_path: String = String(act.get("imagePath", ""))
	if img_path != "" and ResourceLoader.exists(img_path):
		var tex: Resource = load(img_path)
		if tex is Texture2D:
			_opening_bg_tex.texture = tex as Texture2D

	for c in _opening_dots_box.get_children():
		c.queue_free()
	for i in range(acts.size()):
		var seg := ColorRect.new()
		seg.custom_minimum_size = Vector2(24.0 if i == safe_idx else 11.0, 3.0)
		if i == safe_idx:
			seg.color = accent
		elif i < safe_idx:
			seg.color = Color(0.855, 0.816, 0.729, 0.58)
		else:
			seg.color = Color(0.58, 0.56, 0.52, 0.28)
		_opening_dots_box.add_child(seg)

	for c in _opening_lines_box.get_children():
		c.queue_free()

	var lines: Array = act.get("lines", [])
	for li in range(lines.size()):
		var lbl := Label.new()
		lbl.text = String(lines[li])
		lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		lbl.add_theme_font_override("font", menu_item_font)
		lbl.add_theme_font_size_override("font_size", 21 if li == 0 else 18)
		lbl.add_theme_color_override("font_color", Color(0.96, 0.93, 0.85) if li == 0 else Color(0.84, 0.79, 0.70, 0.92))
		_add_text_shadow(lbl, 0.96, 2)
		_opening_lines_box.add_child(lbl)

	_opening_progress_fill.anchor_right = float(safe_idx + 1) / float(acts.size())

	if play_cue:
		_play_opening_cue(String(act.get("cue", "")))

func _play_opening_cue(cue_name: String) -> void:
	if bool(_current_settings.get("muted", false)):
		return
	var file_map: Dictionary = {
		"distant_hum": "corridor_hum_loop.ogg",
		"paper_flip": "paper_flip.ogg",
		"gate_lock": "deadbolt_click.ogg",
		"flashlight_click": "flashlight_click.ogg",
	}
	var fname: String = String(file_map.get(cue_name, ""))
	if fname == "":
		return
	var full_path: String = SFX_ROOT + fname
	if not _opening_sfx_cache.has(full_path) and ResourceLoader.exists(full_path):
		var st: Resource = load(full_path)
		if st is AudioStream:
			_opening_sfx_cache[full_path] = st
	if _opening_sfx_cache.has(full_path):
		_opening_sfx_player.stream = _opening_sfx_cache[full_path] as AudioStream
		_opening_sfx_player.play()

func _advance_opening_act() -> void:
	var acts: Array = _get_opening_acts_list()
	if _opening_act_idx + 1 < acts.size():
		_render_opening_act(_opening_act_idx + 1, true)
	else:
		close_opening_cinema(true)


# ============================================================================
# 联机子面板（100% 保留原有联机功能与信号）
# ============================================================================

func _build_multiplayer_subpanel() -> void:
	lobby_root = PanelContainer.new()
	lobby_root.name = "MultiplayerSubpanel"
	lobby_root.theme = _make_theme()
	lobby_root.add_theme_stylebox_override("panel", _make_panel_style(Color(0.05, 0.045, 0.04, 0.94), Color(0.78, 0.20, 0.18, 0.85), 2))
	lobby_root.set_anchors_preset(Control.PRESET_CENTER)
	lobby_root.offset_left = -380
	lobby_root.offset_right = 380
	lobby_root.offset_top = -265
	lobby_root.offset_bottom = 265
	lobby_root.visible = false
	lobby_backdrop.add_child(lobby_root)

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 10)
	lobby_root.add_child(vbox)

	var top_bar := HBoxContainer.new()
	top_bar.add_theme_constant_override("separation", 10)
	vbox.add_child(top_bar)

	var back_btn := Button.new()
	back_btn.text = "← 返回主菜单"
	back_btn.focus_mode = Control.FOCUS_NONE
	back_btn.add_theme_stylebox_override("normal", _make_panel_style(Color(0.11, 0.08, 0.08, 0.92), Color(0.62, 0.26, 0.22, 0.78), 1))
	back_btn.pressed.connect(func() -> void: _set_mp_panel_open(false))
	top_bar.add_child(back_btn)

	var mp_title := Label.new()
	mp_title.text = "联机模式 · 百鬼夜签"
	mp_title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mp_title.add_theme_font_size_override("font_size", 19)
	mp_title.add_theme_color_override("font_color", Color(0.96, 0.92, 0.82))
	top_bar.add_child(mp_title)

	solo_btn = Button.new()
	solo_btn.text = "联机大沙盘试逛"
	solo_btn.focus_mode = Control.FOCUS_NONE
	solo_btn.add_theme_stylebox_override("normal", _make_panel_style(Color(0.12, 0.30, 0.20), Color(0.38, 0.84, 0.56), 1))
	solo_btn.pressed.connect(func() -> void: start_solo_explore_requested.emit(selected_human_class))
	top_bar.add_child(solo_btn)

	lobby_tabs = TabContainer.new()
	lobby_tabs.size_flags_vertical = Control.SIZE_EXPAND_FILL
	vbox.add_child(lobby_tabs)

	# Tab 1: 我要当房主（强校验云端 LLM）
	var host_tab := VBoxContainer.new()
	host_tab.name = "我要当房主（连 AI 鬼脑）"
	host_tab.add_theme_constant_override("separation", 8)
	lobby_tabs.add_child(host_tab)

	var host_tip := Label.new()
	host_tip.text = "连上云端 AI 鬼脑即可当房主（先在终端跑 npm run mp:server 或本地演示服）"
	host_tip.add_theme_color_override("font_color", Color(0.88, 0.76, 0.48))
	host_tab.add_child(host_tip)

	var preset_row := HBoxContainer.new()
	preset_row.add_theme_constant_override("separation", 8)
	host_tab.add_child(preset_row)
	for p in [
		["DeepSeek", "https://api.deepseek.com/v1", "deepseek-chat"],
		["Gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.5-flash"],
		["通义千问", "https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen-plus"],
	]:
		var pb := Button.new()
		pb.text = String(p[0])
		var u_str := String(p[1])
		var m_str := String(p[2])
		pb.pressed.connect(func() -> void:
			host_base_url_edit.text = u_str
			host_model_edit.text = m_str
			_set_llm_verified(false, "已切换平台，请点击检测鬼脑")
		)
		preset_row.add_child(pb)

	host_server_ws_edit = _add_labeled_input(host_tab, "本机联机服地址", "ws://127.0.0.1:4040")
	host_base_url_edit = _add_labeled_input(host_tab, "AI 接口地址", "https://api.deepseek.com/v1")
	host_model_edit = _add_labeled_input(host_tab, "AI 模型名称", "deepseek-chat")
	host_api_key_edit = _add_labeled_input(host_tab, "AI 密钥（仅存本机）", "", true)
	host_nick_edit = _add_labeled_input(host_tab, "我的昵称", "值班陈默")

	var host_act := HBoxContainer.new()
	host_act.add_theme_constant_override("separation", 10)
	host_tab.add_child(host_act)

	verify_btn = Button.new()
	verify_btn.text = "① 检测鬼脑连通性"
	verify_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	verify_btn.pressed.connect(_on_verify_clicked)
	host_act.add_child(verify_btn)

	open_room_btn = Button.new()
	open_room_btn.text = "② 开启房间"
	open_room_btn.disabled = true
	open_room_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	open_room_btn.add_theme_stylebox_override("normal", _make_panel_style(Color(0.54, 0.12, 0.11), Color(0.95, 0.35, 0.30), 1))
	open_room_btn.pressed.connect(func() -> void:
		if llm_verified:
			join_room_requested.emit(host_server_ws_edit.text, host_nick_edit.text, selected_human_class, "")
	)
	host_act.add_child(open_room_btn)

	verify_status_lbl = Label.new()
	verify_status_lbl.text = "未检测：请先填入 AI 密钥并点击 ① 检测鬼脑"
	verify_status_lbl.add_theme_color_override("font_color", Color(0.85, 0.56, 0.52))
	host_tab.add_child(verify_status_lbl)

	# Tab 2: 加入好友房间
	var join_tab := VBoxContainer.new()
	join_tab.name = "加入好友房间"
	join_tab.add_theme_constant_override("separation", 8)
	lobby_tabs.add_child(join_tab)

	join_ws_edit = _add_labeled_input(join_tab, "好友房间地址", "ws://127.0.0.1:4040")
	join_nick_edit = _add_labeled_input(join_tab, "我的昵称", "巡楼同事")
	join_pwd_edit = _add_labeled_input(join_tab, "房间密码（无则留空）", "", true)

	var join_btn := Button.new()
	join_btn.text = "进入房间"
	join_btn.add_theme_stylebox_override("normal", _make_panel_style(Color(0.54, 0.12, 0.11), Color(0.95, 0.35, 0.30), 1))
	join_btn.pressed.connect(func() -> void:
		join_room_requested.emit(join_ws_edit.text, join_nick_edit.text, selected_human_class, join_pwd_edit.text)
	)
	join_tab.add_child(join_btn)

	# Tab 3: 等待开始 & 选职业
	var wait_tab := VBoxContainer.new()
	wait_tab.name = "WaitTab"
	wait_tab.add_theme_constant_override("separation", 8)
	lobby_tabs.add_child(wait_tab)
	lobby_tabs.set_tab_title(2, "等待开始 / 选职业")

	waiting_info_lbl = Label.new()
	waiting_info_lbl.text = "尚未连接房间（也可点右上角按钮免开服试逛大沙盘）"
	waiting_info_lbl.add_theme_color_override("font_color", Color(0.86, 0.80, 0.62))
	wait_tab.add_child(waiting_info_lbl)

	var cls_grid := GridContainer.new()
	cls_grid.columns = 2
	cls_grid.add_theme_constant_override("h_separation", 8)
	cls_grid.add_theme_constant_override("v_separation", 8)
	wait_tab.add_child(cls_grid)

	for cls in DistrictMapData.HUMAN_CLASSES:
		var cid := String(cls["id"])
		var btn := Button.new()
		btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
		btn.text = "[%s] %s · %s\n%s" % [String(cls["hotkey"]), String(cls["name"]), String(cls["skill_name"]), String(cls["short_desc"])]
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.pressed.connect(func() -> void:
			selected_human_class = cid
			_refresh_class_buttons()
			select_class_requested.emit(cid)
		)
		cls_grid.add_child(btn)
		_class_buttons[cid] = btn
	_refresh_class_buttons()

	waiting_players_lbl = Label.new()
	waiting_players_lbl.text = "在线玩家：-"
	wait_tab.add_child(waiting_players_lbl)

	var wait_act := HBoxContainer.new()
	wait_act.add_theme_constant_override("separation", 8)
	wait_tab.add_child(wait_act)
	var leave_btn := Button.new()
	leave_btn.text = "退出房间"
	leave_btn.pressed.connect(func() -> void: leave_room_requested.emit())
	wait_act.add_child(leave_btn)

	start_match_btn = Button.new()
	start_match_btn.text = "开启百鬼夜签"
	start_match_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	start_match_btn.add_theme_stylebox_override("normal", _make_panel_style(Color(0.58, 0.12, 0.11), Color(0.95, 0.36, 0.32), 1))
	start_match_btn.pressed.connect(func() -> void: start_match_requested.emit())
	wait_act.add_child(start_match_btn)

	status_label = Label.new()
	status_label.text = "提示：联机需开启本地联机服，或直接点右上角「联机大沙盘试逛」。"
	status_label.add_theme_font_size_override("font_size", 12)
	status_label.add_theme_color_override("font_color", Color(0.65, 0.85, 0.72))
	vbox.add_child(status_label)

func _set_mp_panel_open(open_flag: bool) -> void:
	if open_flag:
		_close_tape_popover()
	if lobby_root != null:
		lobby_root.visible = open_flag
	if main_menu_column != null:
		main_menu_column.visible = not open_flag
	_refresh_veteran_card_visibility()

func _add_labeled_input(parent: Control, lbl_text: String, default_val: String, secret: bool = false) -> LineEdit:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	parent.add_child(row)
	var l := Label.new()
	l.text = lbl_text
	l.custom_minimum_size = Vector2(145, 0)
	row.add_child(l)
	var le := LineEdit.new()
	le.text = default_val
	le.secret = secret
	le.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	le.text_changed.connect(func(_t: String) -> void:
		if parent.name.begins_with("我要当房主"):
			_set_llm_verified(false, "参数已改，请重新点击 ① 检测鬼脑")
	)
	row.add_child(le)
	return le

func _refresh_class_buttons() -> void:
	for cid in _class_buttons.keys():
		var b: Button = _class_buttons[cid]
		var picked: bool = (String(cid) == selected_human_class)
		var bg := Color(0.10, 0.24, 0.28) if picked else Color(0.11, 0.10, 0.09)
		var bd := Color(0.32, 0.82, 0.98) if picked else Color(0.35, 0.32, 0.28)
		b.add_theme_stylebox_override("normal", _make_panel_style(bg, bd, 2 if picked else 1))

func _on_verify_clicked() -> void:
	verify_status_lbl.text = "正在检测云端 AI 鬼脑连通性..."
	verify_status_lbl.add_theme_color_override("font_color", Color(0.95, 0.84, 0.45))
	verify_llm_requested.emit(host_server_ws_edit.text, {
		"baseUrl": host_base_url_edit.text.strip_edges(),
		"apiKey": host_api_key_edit.text.strip_edges(),
		"model": host_model_edit.text.strip_edges(),
		"sttMode": "whisper_stt",
	})

func _set_llm_verified(ok: bool, msg: String) -> void:
	llm_verified = ok
	open_room_btn.disabled = not ok
	verify_status_lbl.text = msg
	verify_status_lbl.add_theme_color_override("font_color", Color(0.42, 0.96, 0.62) if ok else Color(0.95, 0.48, 0.44))

func apply_verify_result(ok: bool, model_name: String, latency_ms: int, err: String) -> void:
	if ok:
		_set_llm_verified(true, "✓ 已连通 %s（%dms），现在可以点 ② 开启房间！" % [model_name, latency_ms])
	else:
		_set_llm_verified(false, "✗ 检测失败：%s" % (err if err != "" else "请检查密钥或联机服"))

func update_lobby_waiting(room_code: String, players: Array, is_host: bool, ai_count: int, seal_target: int, map_size: int) -> void:
	_set_mp_panel_open(true)
	lobby_tabs.current_tab = 2
	waiting_info_lbl.text = "房号 %s · 当前 %d 人 · %d 只林素秋 · 需完成 %d 处封印 · 街区 %dm（人越多鬼越强）" % [
		room_code, players.size(), ai_count, seal_target, map_size
	]
	var names: PackedStringArray = []
	for p in players:
		var cname := String(DistrictMapData.get_class_meta(String(p.get("classId", "yinyang_eye")))["name"])
		names.append("%s(%s)" % [String(p.get("name", "玩家")), cname])
	waiting_players_lbl.text = "在线玩家：" + ", ".join(names)
	start_match_btn.disabled = not is_host
	start_match_btn.text = "开启百鬼夜签" if is_host else "等待房主开启..."


# ============================================================================
# 联机 / 大沙盘局内 HUD（100% 保留原有功能）
# ============================================================================

func _build_hud_ui() -> void:
	hud_root = Control.new()
	hud_root.theme = _make_theme()
	hud_root.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(hud_root)

	var dot := ColorRect.new()
	dot.color = Color(0.95, 0.92, 0.84, 0.85)
	dot.set_anchors_preset(Control.PRESET_CENTER)
	dot.offset_left = -2
	dot.offset_right = 2
	dot.offset_top = -2
	dot.offset_bottom = 2
	dot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud_root.add_child(dot)

	var cnt_panel := PanelContainer.new()
	cnt_panel.add_theme_stylebox_override("panel", _make_panel_style(Color(0.04, 0.06, 0.05, 0.78), Color(0.40, 0.52, 0.44, 0.48)))
	cnt_panel.position = Vector2(14, 12)
	hud_root.add_child(cnt_panel)
	hud_counts_lbl = Label.new()
	hud_counts_lbl.text = "活人 1  |  鬼 0  |  第 1 阶"
	hud_counts_lbl.add_theme_color_override("font_color", Color(0.92, 0.88, 0.78))
	cnt_panel.add_child(hud_counts_lbl)

	var goal_panel := PanelContainer.new()
	goal_panel.add_theme_stylebox_override("panel", _make_panel_style(Color(0.05, 0.045, 0.04, 0.80), Color(0.75, 0.62, 0.34, 0.48)))
	goal_panel.set_anchors_preset(Control.PRESET_TOP_WIDE)
	goal_panel.offset_left = 265
	goal_panel.offset_right = -196
	goal_panel.offset_top = 12
	goal_panel.offset_bottom = 58
	hud_root.add_child(goal_panel)

	var gv := VBoxContainer.new()
	gv.add_theme_constant_override("separation", 4)
	goal_panel.add_child(gv)
	hud_goal_lbl = Label.new()
	hud_goal_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hud_goal_lbl.text = "目标：前往最近蓝色封印光柱，靠近长按 E 完成朱砂封印"
	hud_goal_lbl.add_theme_color_override("font_color", Color(0.98, 0.90, 0.66))
	gv.add_child(hud_goal_lbl)

	hud_goal_bar = ProgressBar.new()
	hud_goal_bar.custom_minimum_size = Vector2(0, 5)
	hud_goal_bar.show_percentage = false
	hud_goal_bar.max_value = 100.0
	gv.add_child(hud_goal_bar)

	hud_rule_panel = PanelContainer.new()
	hud_rule_panel.add_theme_stylebox_override("panel", _make_panel_style(Color(0.18, 0.03, 0.03, 0.88), Color(0.90, 0.24, 0.22, 0.82)))
	hud_rule_panel.set_anchors_preset(Control.PRESET_TOP_WIDE)
	hud_rule_panel.offset_left = 285
	hud_rule_panel.offset_right = -210
	hud_rule_panel.offset_top = 64
	hud_rule_panel.offset_bottom = 102
	hud_rule_panel.visible = false
	hud_root.add_child(hud_rule_panel)
	hud_rule_lbl = Label.new()
	hud_rule_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hud_rule_lbl.add_theme_color_override("font_color", Color(1.0, 0.88, 0.84))
	hud_rule_panel.add_child(hud_rule_lbl)

	var top_right := VBoxContainer.new()
	top_right.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	top_right.offset_left = -164
	top_right.offset_right = -14
	top_right.offset_top = 12
	top_right.offset_bottom = 205
	top_right.add_theme_constant_override("separation", 6)
	hud_root.add_child(top_right)

	var exit_btn := Button.new()
	exit_btn.text = "返回主菜单"
	exit_btn.pressed.connect(func() -> void: leave_room_requested.emit())
	top_right.add_child(exit_btn)

	var radar := DistrictRadarControl.new()
	radar.radar_font = ui_font
	radar.custom_minimum_size = Vector2(148, 148)
	top_right.add_child(radar)
	hud_minimap = radar

	hud_toast_lbl = Label.new()
	hud_toast_lbl.set_anchors_preset(Control.PRESET_CENTER_TOP)
	hud_toast_lbl.offset_left = -260
	hud_toast_lbl.offset_right = 260
	hud_toast_lbl.offset_top = 112
	hud_toast_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hud_toast_lbl.add_theme_color_override("font_color", Color(1.0, 0.92, 0.56))
	hud_toast_lbl.visible = false
	hud_root.add_child(hud_toast_lbl)

	hud_seal_panel = PanelContainer.new()
	hud_seal_panel.add_theme_stylebox_override("panel", _make_panel_style(Color(0.06, 0.08, 0.09, 0.90), Color(0.28, 0.82, 0.98, 0.82)))
	hud_seal_panel.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	hud_seal_panel.offset_left = -175
	hud_seal_panel.offset_right = 175
	hud_seal_panel.offset_top = -152
	hud_seal_panel.offset_bottom = -98
	hud_seal_panel.visible = false
	hud_root.add_child(hud_seal_panel)
	var sv := VBoxContainer.new()
	hud_seal_panel.add_child(sv)
	hud_seal_lbl = Label.new()
	hud_seal_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	sv.add_child(hud_seal_lbl)
	hud_seal_bar = ProgressBar.new()
	hud_seal_bar.max_value = 100.0
	hud_seal_bar.show_percentage = false
	sv.add_child(hud_seal_bar)

	hud_hint_lbl = Label.new()
	hud_hint_lbl.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	hud_hint_lbl.offset_left = -240
	hud_hint_lbl.offset_right = 240
	hud_hint_lbl.offset_top = -90
	hud_hint_lbl.offset_bottom = -68
	hud_hint_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hud_hint_lbl.text = "点击画面锁定视角 · 按 Esc 释放鼠标"
	hud_hint_lbl.add_theme_font_size_override("font_size", 12)
	hud_hint_lbl.add_theme_color_override("font_color", Color(0.92, 0.86, 0.68, 0.82))
	_add_text_shadow(hud_hint_lbl, 0.8)
	hud_root.add_child(hud_hint_lbl)

	var bot_panel := PanelContainer.new()
	bot_panel.add_theme_stylebox_override("panel", _make_panel_style(Color(0.04, 0.06, 0.05, 0.82), Color(0.45, 0.56, 0.46, 0.48)))
	bot_panel.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	bot_panel.offset_left = -205
	bot_panel.offset_right = 205
	bot_panel.offset_top = -60
	bot_panel.offset_bottom = -14
	hud_root.add_child(bot_panel)
	var bh := HBoxContainer.new()
	bh.add_theme_constant_override("separation", 16)
	bh.alignment = BoxContainer.ALIGNMENT_CENTER
	bot_panel.add_child(bh)
	hud_class_lbl = Label.new()
	hud_class_lbl.text = "活人 · 阴阳眼"
	hud_class_lbl.add_theme_color_override("font_color", Color(0.54, 0.96, 0.68))
	bh.add_child(hud_class_lbl)
	hud_skill_lbl = Label.new()
	hud_skill_lbl.text = "[Q] 开阴瞳 · 就绪"
	hud_skill_lbl.add_theme_color_override("font_color", Color(0.42, 0.86, 0.98))
	bh.add_child(hud_skill_lbl)
	hud_flashlight_lbl = Label.new()
	hud_flashlight_lbl.text = "[F] 手电开"
	hud_flashlight_lbl.add_theme_color_override("font_color", Color(0.98, 0.84, 0.45))
	bh.add_child(hud_flashlight_lbl)

	var chat_panel := PanelContainer.new()
	chat_panel.add_theme_stylebox_override("panel", _make_panel_style(Color(0.02, 0.07, 0.04, 0.74), Color(0.28, 0.62, 0.42, 0.48)))
	chat_panel.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	chat_panel.offset_left = 14
	chat_panel.offset_right = 300
	chat_panel.offset_top = -164
	chat_panel.offset_bottom = -14
	hud_root.add_child(chat_panel)
	var cv := VBoxContainer.new()
	cv.add_theme_constant_override("separation", 4)
	chat_panel.add_child(cv)
	hud_chat_log = RichTextLabel.new()
	hud_chat_log.bbcode_enabled = true
	hud_chat_log.scroll_following = true
	hud_chat_log.size_flags_vertical = Control.SIZE_EXPAND_FILL
	hud_chat_log.add_theme_font_size_override("normal_font_size", 12)
	cv.add_child(hud_chat_log)

	hud_chat_input = LineEdit.new()
	hud_chat_input.placeholder_text = "Enter 传呼发言..."
	hud_chat_input.text_submitted.connect(func(txt: String) -> void:
		var clean := txt.strip_edges()
		if clean != "":
			chat_submitted.emit(clean)
		hud_chat_input.text = ""
		hud_chat_input.release_focus()
	)
	cv.add_child(hud_chat_input)

	var kl := Label.new()
	kl.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	kl.offset_left = -330
	kl.offset_right = -16
	kl.offset_top = -34
	kl.offset_bottom = -14
	kl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	kl.text = "WASD 移动 · E 封印 · Q 技能 · F 手电 · F2 像素"
	kl.add_theme_font_size_override("font_size", 11)
	kl.add_theme_color_override("font_color", Color(0.76, 0.80, 0.74, 0.66))
	_add_text_shadow(kl, 0.75)
	hud_root.add_child(kl)

	hud_reincarnate_panel = PanelContainer.new()
	hud_reincarnate_panel.add_theme_stylebox_override("panel", _make_panel_style(Color(0.14, 0.03, 0.03, 0.95), Color(0.92, 0.25, 0.22), 2))
	hud_reincarnate_panel.set_anchors_preset(Control.PRESET_CENTER)
	hud_reincarnate_panel.offset_left = -340
	hud_reincarnate_panel.offset_right = 340
	hud_reincarnate_panel.offset_top = -120
	hud_reincarnate_panel.offset_bottom = 120
	hud_reincarnate_panel.visible = false
	hud_root.add_child(hud_reincarnate_panel)
	var rv := VBoxContainer.new()
	hud_reincarnate_panel.add_child(rv)
	var rt := Label.new()
	rt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	rt.text = "已入百鬼册 · 按 1–4 立即转生继续索命"
	rt.add_theme_font_size_override("font_size", 18)
	rt.add_theme_color_override("font_color", Color(1.0, 0.72, 0.68))
	rv.add_child(rt)
	var rg := GridContainer.new()
	rg.columns = 2
	rv.add_child(rg)
	for g in DistrictMapData.GHOST_CLASSES:
		var gid := String(g["id"])
		var gb := Button.new()
		gb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		gb.text = "[%s] %s · %s\n%s" % [String(g["hotkey"]), String(g["name"]), String(g["skill_name"]), String(g["short_desc"])]
		gb.pressed.connect(func() -> void: reincarnate_picked.emit(gid))
		rg.add_child(gb)

	hud_result_panel = PanelContainer.new()
	hud_result_panel.add_theme_stylebox_override("panel", _make_panel_style(Color(0.08, 0.06, 0.05, 0.96), Color(0.85, 0.25, 0.22), 2))
	hud_result_panel.set_anchors_preset(Control.PRESET_CENTER)
	hud_result_panel.offset_left = -260
	hud_result_panel.offset_right = 260
	hud_result_panel.offset_top = -110
	hud_result_panel.offset_bottom = 110
	hud_result_panel.visible = false
	hud_root.add_child(hud_result_panel)
	var rsv := VBoxContainer.new()
	rsv.alignment = BoxContainer.ALIGNMENT_CENTER
	hud_result_panel.add_child(rsv)
	hud_result_title = Label.new()
	hud_result_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hud_result_title.add_theme_font_size_override("font_size", 24)
	rsv.add_child(hud_result_title)
	hud_result_body = Label.new()
	hud_result_body.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	rsv.add_child(hud_result_body)
	var back_btn := Button.new()
	back_btn.text = "返回主菜单"
	back_btn.pressed.connect(func() -> void: leave_room_requested.emit())
	rsv.add_child(back_btn)

func show_lobby(visible_flag: bool) -> void:
	if lobby_backdrop != null:
		lobby_backdrop.visible = visible_flag
	hud_root.visible = not visible_flag
	if visible_flag:
		_set_mp_panel_open(false)
		_close_tape_popover()
		if archive_modal != null:
			archive_modal.visible = false
		if settings_modal != null:
			settings_modal.visible = false
		_update_modal_scrim()
		refresh_from_store()
		_menu_focus_idx = 0
		_sync_menu_focus_visual()
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func show_toast(msg: String, duration: float = 2.6) -> void:
	hud_toast_lbl.text = msg
	hud_toast_lbl.visible = true
	_toast_timer = duration

func append_chat(sender: String, text: String, kind: String = "all") -> void:
	var col := "#89f0ad"
	if kind == "spoof":
		col = "#ff8f85"
	elif kind == "system":
		col = "#e2c885"
	elif kind == "ghost":
		col = "#f46e66"
	var prefix := "⚡[伪造] %s：" % sender if kind == "spoof" else "[%s] " % sender
	hud_chat_log.append_text("[color=%s]%s%s[/color]\n" % [col, prefix, text])

func update_hud(data: Dictionary) -> void:
	var humans := int(data.get("humans", 1))
	var ghosts := int(data.get("ghosts", 0))
	var tier := int(data.get("tier", 1))
	hud_counts_lbl.text = "活人 %d  |  鬼 %d  |  第 %d 阶" % [humans, ghosts, tier]

	var sealed := int(data.get("sealed", 0))
	var seal_target := maxi(1, int(data.get("seal_target", 4)))
	hud_goal_lbl.text = String(data.get("goal_text", "前往蓝色光柱长按 E 封印"))
	hud_goal_bar.value = float(sealed) / float(seal_target) * 100.0

	var rule_text := String(data.get("rule_text", ""))
	if rule_text != "":
		hud_rule_panel.visible = true
		var rkind := DistrictMapData.format_rule_kind(String(data.get("rule_kind", "")))
		var rem := int(ceil(float(data.get("rule_remaining", 0.0))))
		hud_rule_lbl.text = "【%s】%s（剩余 %ds）" % [rkind, rule_text, rem]
	else:
		hud_rule_panel.visible = false

	var is_ghost := bool(data.get("is_ghost", false))
	var cls := DistrictMapData.get_class_meta(String(data.get("class_id", "yinyang_eye")))
	hud_class_lbl.text = "%s · %s" % ["鬼阵营" if is_ghost else "活人", String(cls["name"])]
	hud_class_lbl.add_theme_color_override("font_color", Color(1.0, 0.48, 0.44) if is_ghost else Color(0.54, 0.96, 0.68))

	var cd := float(data.get("skill_cd", 0.0))
	var active_sec := float(data.get("skill_active", 0.0))
	if active_sec > 0.05:
		hud_skill_lbl.text = "[Q] %s · 生效 %.1fs" % [String(cls["skill_name"]), active_sec]
	elif cd > 0.05:
		hud_skill_lbl.text = "[Q] %s · %.1fs" % [String(cls["skill_name"]), cd]
	else:
		hud_skill_lbl.text = "[Q] %s · 就绪" % String(cls["skill_name"])

	var fl_on := bool(data.get("flashlight_on", true))
	hud_flashlight_lbl.text = "[F] 手电开" if fl_on else "[F] 手电关"

	var seal_prog := float(data.get("sealing_progress", -1.0))
	var seal_name := String(data.get("sealing_label", ""))
	if seal_prog >= 0.0:
		hud_seal_panel.visible = true
		hud_seal_lbl.text = "正在朱砂封印 · %s  %d%%" % [seal_name, int(round(seal_prog * 100.0))]
		hud_seal_bar.value = seal_prog * 100.0
	else:
		hud_seal_panel.visible = false

	hud_hint_lbl.visible = (Input.mouse_mode != Input.MOUSE_MODE_CAPTURED) and not hud_reincarnate_panel.visible and not hud_result_panel.visible
	hud_reincarnate_panel.visible = bool(data.get("awaiting_reincarnation", false))

	if hud_minimap is DistrictRadarControl:
		(hud_minimap as DistrictRadarControl).radar_state = data.get("radar", {})
		hud_minimap.queue_redraw()

func show_match_result(winner: String, reason: String) -> void:
	hud_result_panel.visible = true
	hud_result_title.text = "活人脱身 · 天亮了" if winner == "humans_win" else "百鬼夜签 · 全员入册"
	hud_result_title.add_theme_color_override("font_color", Color(0.52, 0.96, 0.66) if winner == "humans_win" else Color(1.0, 0.42, 0.38))
	hud_result_body.text = reason
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE


# ============================================================================
# 键盘导航与逐帧动效更新
# ============================================================================

func _input(event: InputEvent) -> void:
	if not (event is InputEventKey):
		return
	var ke: InputEventKey = event as InputEventKey
	if not ke.pressed or ke.echo:
		return

	# 1. 开场电影快捷键：Esc 跳过，Space/Enter 下一幕
	if _opening_active:
		if ke.keycode == KEY_ESCAPE:
			close_opening_cinema(true)
			get_viewport().set_input_as_handled()
		elif ke.keycode == KEY_SPACE or ke.keycode == KEY_ENTER or ke.keycode == KEY_KP_ENTER:
			_advance_opening_act()
			get_viewport().set_input_as_handled()
		return

	# 2. 弹窗 Esc 关闭（优先级高于局内或标题页）
	if archive_modal != null and archive_modal.visible:
		if ke.keycode == KEY_ESCAPE:
			close_archive_modal()
			get_viewport().set_input_as_handled()
		return

	if settings_modal != null and settings_modal.visible:
		if ke.keycode == KEY_ESCAPE:
			close_settings_modal()
			get_viewport().set_input_as_handled()
		return

	# 3. 标题页键盘导航
	if lobby_backdrop == null or not lobby_backdrop.visible:
		return

	if lobby_root != null and lobby_root.visible:
		if ke.keycode == KEY_ESCAPE:
			_set_mp_panel_open(false)
			get_viewport().set_input_as_handled()
		return

	if tape_popover != null and tape_popover.visible and ke.keycode == KEY_ESCAPE:
		_close_tape_popover()
		get_viewport().set_input_as_handled()
		return

	if _menu_rows.is_empty():
		return

	match ke.keycode:
		KEY_DOWN, KEY_S:
			_set_menu_focus_idx(_menu_focus_idx + 1)
			get_viewport().set_input_as_handled()
		KEY_UP, KEY_W:
			_set_menu_focus_idx(_menu_focus_idx - 1)
			get_viewport().set_input_as_handled()
		KEY_HOME:
			_set_menu_focus_idx(0)
			get_viewport().set_input_as_handled()
		KEY_END:
			_set_menu_focus_idx(_menu_rows.size() - 1)
			get_viewport().set_input_as_handled()
		KEY_ENTER, KEY_KP_ENTER:
			var cur_row: TitleMenuRow = _menu_rows[_menu_focus_idx] as TitleMenuRow
			if cur_row != null:
				_activate_title_menu_item(cur_row.item_id)
				get_viewport().set_input_as_handled()

func _process(delta: float) -> void:
	if _toast_timer > 0.0:
		_toast_timer -= delta
		if _toast_timer <= 0.0:
			hud_toast_lbl.visible = false

	# FPS 实时角标更新
	if fps_badge_lbl != null and fps_badge_lbl.visible:
		_fps_accum += delta
		if _fps_accum >= 0.25:
			_fps_accum = 0.0
			fps_badge_lbl.text = "FPS %d" % Engine.get_frames_per_second()

	# 4 幕开场电影缓推与自动节拍推进
	if _opening_active:
		_opening_act_elapsed += delta
		_opening_total_elapsed += delta
		if _opening_bg_tex != null:
			var ken: float = 1.02 + minf(0.08, _opening_act_elapsed * 0.015)
			_opening_bg_tex.pivot_offset = _opening_bg_tex.size * 0.5
			_opening_bg_tex.scale = Vector2(ken, ken)
		var acts: Array = _get_opening_acts_list()
		var act_dur: float = 4.2
		if _opening_act_idx < acts.size():
			var ad: Dictionary = acts[_opening_act_idx] as Dictionary
			var start_ms: float = float(ad.get("startMs", 0.0))
			var end_ms: float = float(ad.get("endMs", 0.0))
			if end_ms > start_ms:
				act_dur = maxf(2.8, (end_ms - start_ms) / 1000.0)
		var frac_in_act: float = clampf(_opening_act_elapsed / act_dur, 0.0, 1.0)
		if _opening_progress_fill != null and acts.size() > 0:
			_opening_progress_fill.anchor_right = (float(_opening_act_idx) + frac_in_act) / float(acts.size())
		if _opening_act_elapsed >= act_dur:
			_advance_opening_act()
		return

	# 标题页慢动画（血雾呼吸、慢扫 VHS 光带、REC 红点呼吸、徽标微呼吸）
	if lobby_backdrop != null and lobby_backdrop.visible:
		_rec_blink_time += delta
		var pulse: float = 0.40 + 0.60 * (0.5 + 0.5 * cos(_rec_blink_time * 3.1))
		if vhs_overlay is VhsAtmosphereOverlay:
			var vf := vhs_overlay as VhsAtmosphereOverlay
			vf.rec_alpha = pulse
			vf.anim_time = _rec_blink_time
			vf.queue_redraw()
		var rdot := lobby_backdrop.find_child("RecPulseDot", true, false)
		if rdot is RecPulseDot:
			(rdot as RecPulseDot).pulse_alpha = pulse
			(rdot as RecPulseDot).queue_redraw()
		if emblem_widget is TitleEmblemCanvas:
			(emblem_widget as TitleEmblemCanvas).anim_time = _rec_blink_time
			(emblem_widget as TitleEmblemCanvas).queue_redraw()

# ============================================================================
# 验收辅助方法（供 Main.gd 实机截图或自动化验证，绝不侵入正常流程）
# ============================================================================

func set_archive_tab_for_preview(tab_id: String) -> void:
	if tab_id in ["anomalies", "notes", "endings"]:
		_archive_tab = tab_id
		_refresh_archive_modal_content()

func set_settings_advanced_open_for_preview(open_flag: bool) -> void:
	if _set_adv_panel != null:
		_set_adv_panel.visible = open_flag
	if _set_adv_toggle_btn != null:
		_set_adv_toggle_btn.text = "%s  高级设置   （HUD 字号 · 准星微调 · 鼠标手感）" % ("▾" if open_flag else "▸")

func set_multiplayer_open_for_preview(open_flag: bool) -> void:
	_set_mp_panel_open(open_flag)

func set_tape_popover_open_for_preview(open_flag: bool) -> void:
	if tape_popover != null:
		tape_popover.visible = open_flag
	if tape_toggle_btn != null:
		tape_toggle_btn.text = "%s   TAPE 01–07" % ("▾  录像带选层" if open_flag else "▸  录像带选层")

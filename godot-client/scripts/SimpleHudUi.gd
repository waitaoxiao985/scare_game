class_name SimpleHudUi
extends CanvasLayer

## 《幸福里 404：夜间抄表守则》1999 极简模拟恐怖标题界面 + 联机子面板 + 局内 HUD（Godot 4.8 原生 UI）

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
signal quit_game_requested

var ui_font: SystemFont

# 后处理滤镜层（按 F2 一键切换高清 Forward+ vs 540p 复古像素）
var film_rect: ColorRect
var film_mat: ShaderMaterial

# 标题界面 & 极简主菜单
var lobby_backdrop: Control
var vhs_overlay: Control
var main_menu_container: VBoxContainer
var sp_continue_btn: Button
var sp_restart_btn: Button
var tape_toggle_btn: Button
var tape_drawer: VBoxContainer
var settings_toggle_btn: Button
var settings_drawer: PanelContainer
var setting_pixel_btn: Button
var setting_sens_slider: HSlider
var setting_sens_val_lbl: Label
var setting_vol_slider: HSlider
var setting_vol_val_lbl: Label

var continue_floor: int = 1
var _setting_pixel_mode: bool = false
var _setting_sensitivity: float = 1.0
var _setting_volume: float = 1.0
var _rec_blink_time: float = 0.0

# 联机子面板（默认隐藏，点击「联机模式 · 百鬼夜签」后展开）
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

# 局内 HUD 容器（联机 / 沙盘试逛模式）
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
var _minimap_data: Dictionary = {}

const FLOOR_TAPES: Array = [
	[1, "01 常规层"],
	[2, "02 潮湿水房"],
	[3, "03 停电老廊"],
	[4, "04 纸扎忌层"],
	[5, "05 停灵戏台"],
	[6, "06 四〇四廊"],
	[7, "07 雨夜天台"],
]

class VhsViewfinderOverlay extends Control:
	var rec_alpha: float = 1.0

	func _draw() -> void:
		var w: float = size.x
		var h: float = size.y
		if w < 100.0 or h < 100.0:
			return
		var inset: float = 20.0
		var arm: float = 26.0
		var col := Color(0.88, 0.84, 0.74, 0.42)
		var lw: float = 1.5

		# 四角极简监视器 L 形取景框线
		# 左上
		draw_line(Vector2(inset, inset), Vector2(inset + arm, inset), col, lw)
		draw_line(Vector2(inset, inset), Vector2(inset, inset + arm), col, lw)
		# 右上
		draw_line(Vector2(w - inset - arm, inset), Vector2(w - inset, inset), col, lw)
		draw_line(Vector2(w - inset, inset), Vector2(w - inset, inset + arm), col, lw)
		# 左下
		draw_line(Vector2(inset, h - inset), Vector2(inset + arm, h - inset), col, lw)
		draw_line(Vector2(inset, h - inset - arm), Vector2(inset, h - inset), col, lw)
		# 右下
		draw_line(Vector2(w - inset - arm, h - inset), Vector2(w - inset, h - inset), col, lw)
		draw_line(Vector2(w - inset, h - inset - arm), Vector2(w - inset, h - inset), col, lw)

		# 左上 REC 红点（呼吸闪烁）
		draw_circle(Vector2(inset + 18.0, inset + 15.0), 4.2, Color(0.98, 0.18, 0.14, rec_alpha))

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

		# 绘制街区框与中文简称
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

		# 05:55 公交站黄标
		var bs: Dictionary = radar_state.get("bus_stop", {})
		if not bs.is_empty():
			var bp := Vector2(center.x + float(bs["x"]) * scale, center.y + float(bs["z"]) * scale)
			draw_rect(Rect2(bp - Vector2(3, 3), Vector2(6, 6)), Color(0.95, 0.80, 0.24))

		# 封印节点
		for n in radar_state.get("seals", []):
			var np := Vector2(center.x + float(n["x"]) * scale, center.y + float(n["z"]) * scale)
			var col := Color(0.32, 0.94, 0.62) if bool(n.get("sealed", false)) else Color(0.24, 0.78, 1.0)
			draw_circle(np, 3.6, col)

		# 鬼点（仅阴阳眼/鬼视角标红点）
		for gp in radar_state.get("ghosts", []):
			var p := Vector2(center.x + float(gp["x"]) * scale, center.y + float(gp["z"]) * scale)
			draw_circle(p, 3.5, Color(0.98, 0.24, 0.24))

		# 队友绿点
		for tp in radar_state.get("teammates", []):
			var p := Vector2(center.x + float(tp["x"]) * scale, center.y + float(tp["z"]) * scale)
			draw_circle(p, 3.2, Color(0.45, 0.96, 0.64))

		# 自己位置与第一人称手电朝向扇形（yaw=0 朝 -Z 北向）
		var sx := center.x + float(radar_state.get("self_x", 0.0)) * scale
		var sz := center.y + float(radar_state.get("self_z", 0.0)) * scale
		var syaw := float(radar_state.get("self_yaw", 0.0))
		var sp := Vector2(sx, sz)
		var dir := Vector2(-sin(syaw), -cos(syaw))
		var left_dir := dir.rotated(-0.48) * 18.0
		var right_dir := dir.rotated(0.48) * 18.0
		draw_colored_polygon(PackedVector2Array([sp, sp + left_dir, sp + right_dir]), Color(1.0, 0.88, 0.45, 0.28))
		draw_circle(sp, 3.8, Color(1.0, 0.96, 0.78))

func _ready() -> void:
	layer = 10
	ui_font = SystemFont.new()
	ui_font.font_names = PackedStringArray(["Microsoft YaHei", "SimHei", "PingFang SC", "Noto Sans CJK SC"])

	_build_post_shader_layer()
	_build_lobby_ui()
	_build_hud_ui()
	show_lobby(true)

func _make_theme() -> Theme:
	var t := Theme.new()
	t.default_font = ui_font
	t.default_font_size = 14
	return t

func _make_panel_style(bg: Color, border: Color, bw: int = 1) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.set_border_width_all(bw)
	sb.content_margin_left = 12
	sb.content_margin_right = 12
	sb.content_margin_top = 8
	sb.content_margin_bottom = 8
	return sb

func _make_accent_btn_style(bg: Color, bar_col: Color, bar_w: int, pad_v: int = 8) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = bar_col
	sb.border_width_left = bar_w
	sb.border_width_top = 0
	sb.border_width_right = 0
	sb.border_width_bottom = 0
	sb.content_margin_left = 15
	sb.content_margin_right = 12
	sb.content_margin_top = pad_v
	sb.content_margin_bottom = pad_v
	return sb

func _style_menu_button(btn: Button, is_primary: bool = false, compact: bool = false) -> void:
	btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
	btn.focus_mode = Control.FOCUS_NONE
	var pad_v: int = 5 if compact else (10 if is_primary else 8)
	var normal_bg := Color(0.18, 0.03, 0.03, 0.36) if is_primary else Color(0.02, 0.02, 0.02, 0.0)
	var normal_bar := Color(0.92, 0.22, 0.18, 0.96) if is_primary else Color(0.76, 0.22, 0.18, 0.45)
	var hover_bg := Color(0.34, 0.06, 0.06, 0.62) if is_primary else Color(0.22, 0.04, 0.04, 0.44)
	var pressed_bg := Color(0.48, 0.08, 0.08, 0.78)
	btn.add_theme_stylebox_override("normal", _make_accent_btn_style(normal_bg, normal_bar, 3 if is_primary else 2, pad_v))
	btn.add_theme_stylebox_override("hover", _make_accent_btn_style(hover_bg, Color(1.0, 0.32, 0.26, 1.0), 4 if is_primary else 3, pad_v))
	btn.add_theme_stylebox_override("pressed", _make_accent_btn_style(pressed_bg, Color(1.0, 0.42, 0.34, 1.0), 4 if is_primary else 3, pad_v))
	btn.add_theme_stylebox_override("focus", _make_accent_btn_style(hover_bg, Color(1.0, 0.32, 0.26, 1.0), 3, pad_v))
	btn.add_theme_font_size_override("font_size", 13 if compact else (17 if is_primary else 15))
	btn.add_theme_color_override("font_color", Color(0.98, 0.95, 0.88) if is_primary else Color(0.86, 0.82, 0.74))
	btn.add_theme_color_override("font_hover_color", Color(1.0, 0.98, 0.92))
	btn.add_theme_color_override("font_pressed_color", Color(1.0, 0.86, 0.80))

func _add_text_shadow(lbl: Label, alpha: float = 0.85, offset_y: int = 1) -> void:
	lbl.add_theme_color_override("font_shadow_color", Color(0.0, 0.0, 0.0, alpha))
	lbl.add_theme_constant_override("shadow_offset_x", 1)
	lbl.add_theme_constant_override("shadow_offset_y", offset_y)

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

func set_continue_floor(floor_num: int) -> void:
	continue_floor = clampi(floor_num, 1, 7)
	_refresh_continue_buttons()

func sync_pixel_mode_toggle(enabled: bool) -> void:
	_setting_pixel_mode = enabled
	if setting_pixel_btn != null:
		setting_pixel_btn.text = "540p 复古像素 (F2)" if _setting_pixel_mode else "Forward+ 原生高清"

func _refresh_continue_buttons() -> void:
	if sp_continue_btn == null:
		return
	if continue_floor > 1:
		sp_continue_btn.text = "继续巡楼 · %dF" % continue_floor
		if sp_restart_btn != null:
			sp_restart_btn.visible = true
	else:
		sp_continue_btn.text = "开始巡楼"
		if sp_restart_btn != null:
			sp_restart_btn.visible = false

func _build_lobby_ui() -> void:
	lobby_backdrop = Control.new()
	lobby_backdrop.name = "LobbyBackdrop"
	lobby_backdrop.theme = _make_theme()
	lobby_backdrop.set_anchors_preset(Control.PRESET_FULL_RECT)
	lobby_backdrop.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(lobby_backdrop)

	# 1. 仅左侧柔和暗角渐变（宽 ~420px），右侧 3D 雨夜四号楼与 404 血光窗完全通透无遮挡！
	var left_grad := Gradient.new()
	left_grad.offsets = PackedFloat32Array([0.0, 0.54, 0.80, 1.0])
	left_grad.colors = PackedColorArray([
		Color(0.015, 0.016, 0.020, 0.86),
		Color(0.015, 0.016, 0.020, 0.64),
		Color(0.015, 0.016, 0.020, 0.22),
		Color(0.015, 0.016, 0.020, 0.0),
	])
	var left_grad_tex := GradientTexture2D.new()
	left_grad_tex.gradient = left_grad
	left_grad_tex.width = 256
	left_grad_tex.height = 4
	left_grad_tex.fill_from = Vector2(0.0, 0.5)
	left_grad_tex.fill_to = Vector2(1.0, 0.5)

	var left_vignette := TextureRect.new()
	left_vignette.texture = left_grad_tex
	left_vignette.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	left_vignette.stretch_mode = TextureRect.STRETCH_SCALE
	left_vignette.anchor_left = 0.0
	left_vignette.anchor_top = 0.0
	left_vignette.anchor_right = 0.0
	left_vignette.anchor_bottom = 1.0
	left_vignette.offset_left = 0.0
	left_vignette.offset_right = 430.0
	left_vignette.offset_top = 0.0
	left_vignette.offset_bottom = 0.0
	left_vignette.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lobby_backdrop.add_child(left_vignette)

	# 顶部极轻暗边（仅衬托 VHS 顶栏字迹，不遮挡场景）
	var top_grad := Gradient.new()
	top_grad.offsets = PackedFloat32Array([0.0, 1.0])
	top_grad.colors = PackedColorArray([Color(0.01, 0.012, 0.015, 0.48), Color(0.01, 0.012, 0.015, 0.0)])
	var top_grad_tex := GradientTexture2D.new()
	top_grad_tex.gradient = top_grad
	top_grad_tex.width = 4
	top_grad_tex.height = 64
	top_grad_tex.fill_from = Vector2(0.5, 0.0)
	top_grad_tex.fill_to = Vector2(0.5, 1.0)
	var top_vignette := TextureRect.new()
	top_vignette.texture = top_grad_tex
	top_vignette.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	top_vignette.stretch_mode = TextureRect.STRETCH_SCALE
	top_vignette.set_anchors_preset(Control.PRESET_TOP_WIDE)
	top_vignette.offset_bottom = 66.0
	top_vignette.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lobby_backdrop.add_child(top_vignette)

	# 2. 极简 1999 VHS 监视器四角框线 + 顶栏时间戳
	var vf := VhsViewfinderOverlay.new()
	vf.set_anchors_preset(Control.PRESET_FULL_RECT)
	vf.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lobby_backdrop.add_child(vf)
	vhs_overlay = vf

	var rec_lbl := Label.new()
	rec_lbl.text = "REC  VHS-SP  CH-04"
	rec_lbl.position = Vector2(48.0, 26.0)
	rec_lbl.add_theme_font_size_override("font_size", 13)
	rec_lbl.add_theme_color_override("font_color", Color(0.92, 0.89, 0.80, 0.88))
	_add_text_shadow(rec_lbl)
	lobby_backdrop.add_child(rec_lbl)

	var date_lbl := Label.new()
	date_lbl.text = "1999-11-27  00:05"
	date_lbl.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	date_lbl.offset_left = -240.0
	date_lbl.offset_right = -36.0
	date_lbl.offset_top = 26.0
	date_lbl.offset_bottom = 48.0
	date_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	date_lbl.add_theme_font_size_override("font_size", 13)
	date_lbl.add_theme_color_override("font_color", Color(0.90, 0.87, 0.78, 0.84))
	_add_text_shadow(date_lbl)
	lobby_backdrop.add_child(date_lbl)

	var archive_lbl := Label.new()
	archive_lbl.text = "城南供电所 · 夜间巡检档案"
	archive_lbl.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	archive_lbl.offset_left = -280.0
	archive_lbl.offset_right = -36.0
	archive_lbl.offset_top = -44.0
	archive_lbl.offset_bottom = -24.0
	archive_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	archive_lbl.add_theme_font_size_override("font_size", 11)
	archive_lbl.add_theme_color_override("font_color", Color(0.76, 0.72, 0.62, 0.46))
	_add_text_shadow(archive_lbl, 0.6)
	lobby_backdrop.add_child(archive_lbl)

	# 3. 左侧极简主菜单（最多 5 项清晰入口，无繁杂框体）
	main_menu_container = VBoxContainer.new()
	main_menu_container.anchor_left = 0.0
	main_menu_container.anchor_right = 0.0
	main_menu_container.anchor_top = 0.0
	main_menu_container.anchor_bottom = 1.0
	main_menu_container.offset_left = 54.0
	main_menu_container.offset_right = 336.0
	main_menu_container.offset_top = 74.0
	main_menu_container.offset_bottom = -42.0
	main_menu_container.alignment = BoxContainer.ALIGNMENT_CENTER
	main_menu_container.add_theme_constant_override("separation", 6)
	lobby_backdrop.add_child(main_menu_container)

	# 标题区
	var title_lbl := Label.new()
	title_lbl.text = "幸福里 404"
	title_lbl.add_theme_font_size_override("font_size", 42)
	title_lbl.add_theme_color_override("font_color", Color(0.96, 0.93, 0.86))
	_add_text_shadow(title_lbl, 0.92, 2)
	main_menu_container.add_child(title_lbl)

	var subtitle_lbl := Label.new()
	subtitle_lbl.text = "夜间抄表守则"
	subtitle_lbl.add_theme_font_size_override("font_size", 18)
	subtitle_lbl.add_theme_color_override("font_color", Color(0.90, 0.24, 0.20))
	_add_text_shadow(subtitle_lbl, 0.85, 1)
	main_menu_container.add_child(subtitle_lbl)

	var crimson_line := ColorRect.new()
	crimson_line.custom_minimum_size = Vector2(132.0, 2.0)
	crimson_line.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	crimson_line.color = Color(0.84, 0.18, 0.16, 0.82)
	main_menu_container.add_child(crimson_line)

	var quote_lbl := Label.new()
	quote_lbl.text = "“照着木夹板上写的做，别自己拿主意。”"
	quote_lbl.add_theme_font_size_override("font_size", 13)
	quote_lbl.add_theme_color_override("font_color", Color(0.76, 0.72, 0.62, 0.86))
	_add_text_shadow(quote_lbl, 0.78)
	main_menu_container.add_child(quote_lbl)

	var spacer := Control.new()
	spacer.custom_minimum_size = Vector2(0.0, 18.0)
	main_menu_container.add_child(spacer)

	# 入口 1：开始巡楼 / 继续巡楼 · XF（+ 续关时的次级「从 1F 重新开始」）
	sp_continue_btn = Button.new()
	sp_continue_btn.text = "开始巡楼"
	_style_menu_button(sp_continue_btn, true)
	sp_continue_btn.pressed.connect(func() -> void:
		start_singleplayer_requested.emit(continue_floor)
	)
	main_menu_container.add_child(sp_continue_btn)

	sp_restart_btn = Button.new()
	sp_restart_btn.text = "↳ 从 1F 重新开始"
	_style_menu_button(sp_restart_btn, false, true)
	sp_restart_btn.add_theme_font_size_override("font_size", 12)
	sp_restart_btn.add_theme_color_override("font_color", Color(0.72, 0.68, 0.60, 0.88))
	sp_restart_btn.visible = false
	sp_restart_btn.pressed.connect(func() -> void:
		start_singleplayer_requested.emit(1)
	)
	main_menu_container.add_child(sp_restart_btn)

	# 入口 2：录像带选层（默认折叠）
	tape_toggle_btn = Button.new()
	tape_toggle_btn.text = "录像带选层"
	_style_menu_button(tape_toggle_btn, false)
	tape_toggle_btn.pressed.connect(_on_toggle_tape_drawer)
	main_menu_container.add_child(tape_toggle_btn)

	tape_drawer = VBoxContainer.new()
	tape_drawer.visible = false
	tape_drawer.add_theme_constant_override("separation", 2)
	main_menu_container.add_child(tape_drawer)

	for item in FLOOR_TAPES:
		var fnum: int = int(item[0])
		var flabel: String = String(item[1])
		var tbtn := Button.new()
		tbtn.text = "   TAPE-%s" % flabel
		_style_menu_button(tbtn, false, true)
		var fi: int = fnum
		tbtn.pressed.connect(func() -> void:
			start_singleplayer_requested.emit(fi)
		)
		tape_drawer.add_child(tbtn)

	# 入口 3：联机模式 · 百鬼夜签（点击后切到联机子面板）
	var mp_btn := Button.new()
	mp_btn.text = "联机模式 · 百鬼夜签"
	_style_menu_button(mp_btn, false)
	mp_btn.pressed.connect(func() -> void: _set_mp_panel_open(true))
	main_menu_container.add_child(mp_btn)

	# 入口 4：画面与控制（默认折叠 3 行紧凑抽屉）
	settings_toggle_btn = Button.new()
	settings_toggle_btn.text = "画面与控制"
	_style_menu_button(settings_toggle_btn, false)
	settings_toggle_btn.pressed.connect(_on_toggle_settings_drawer)
	main_menu_container.add_child(settings_toggle_btn)

	settings_drawer = PanelContainer.new()
	settings_drawer.visible = false
	settings_drawer.add_theme_stylebox_override("panel", _make_accent_btn_style(Color(0.04, 0.04, 0.045, 0.78), Color(0.80, 0.22, 0.18, 0.72), 2, 10))
	main_menu_container.add_child(settings_drawer)

	var sv := VBoxContainer.new()
	sv.add_theme_constant_override("separation", 8)
	settings_drawer.add_child(sv)

	# 设置行 1：画质模式
	var row_q := HBoxContainer.new()
	row_q.add_theme_constant_override("separation", 8)
	sv.add_child(row_q)
	var lbl_q := Label.new()
	lbl_q.text = "画质模式"
	lbl_q.custom_minimum_size = Vector2(78.0, 0.0)
	lbl_q.add_theme_font_size_override("font_size", 12)
	lbl_q.add_theme_color_override("font_color", Color(0.82, 0.78, 0.70))
	row_q.add_child(lbl_q)

	setting_pixel_btn = Button.new()
	setting_pixel_btn.text = "Forward+ 原生高清"
	setting_pixel_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	setting_pixel_btn.focus_mode = Control.FOCUS_NONE
	setting_pixel_btn.add_theme_font_size_override("font_size", 12)
	setting_pixel_btn.add_theme_stylebox_override("normal", _make_panel_style(Color(0.11, 0.09, 0.09, 0.92), Color(0.55, 0.24, 0.20, 0.75), 1))
	setting_pixel_btn.pressed.connect(func() -> void:
		_setting_pixel_mode = not _setting_pixel_mode
		sync_pixel_mode_toggle(_setting_pixel_mode)
		_emit_settings_changed()
	)
	row_q.add_child(setting_pixel_btn)

	# 设置行 2：鼠标灵敏度 (0.5x..2.0x)
	var row_s := HBoxContainer.new()
	row_s.add_theme_constant_override("separation", 8)
	sv.add_child(row_s)
	var lbl_s := Label.new()
	lbl_s.text = "鼠标灵敏度"
	lbl_s.custom_minimum_size = Vector2(78.0, 0.0)
	lbl_s.add_theme_font_size_override("font_size", 12)
	lbl_s.add_theme_color_override("font_color", Color(0.82, 0.78, 0.70))
	row_s.add_child(lbl_s)

	setting_sens_slider = HSlider.new()
	setting_sens_slider.min_value = 0.5
	setting_sens_slider.max_value = 2.0
	setting_sens_slider.step = 0.05
	setting_sens_slider.value = _setting_sensitivity
	setting_sens_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	setting_sens_slider.value_changed.connect(func(val: float) -> void:
		_setting_sensitivity = val
		setting_sens_val_lbl.text = "%.2fx" % val
		_emit_settings_changed()
	)
	row_s.add_child(setting_sens_slider)

	setting_sens_val_lbl = Label.new()
	setting_sens_val_lbl.text = "1.00x"
	setting_sens_val_lbl.custom_minimum_size = Vector2(44.0, 0.0)
	setting_sens_val_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	setting_sens_val_lbl.add_theme_font_size_override("font_size", 12)
	setting_sens_val_lbl.add_theme_color_override("font_color", Color(0.92, 0.88, 0.78))
	row_s.add_child(setting_sens_val_lbl)

	# 设置行 3：主音量 (0%..100%)
	var row_v := HBoxContainer.new()
	row_v.add_theme_constant_override("separation", 8)
	sv.add_child(row_v)
	var lbl_v := Label.new()
	lbl_v.text = "主音量"
	lbl_v.custom_minimum_size = Vector2(78.0, 0.0)
	lbl_v.add_theme_font_size_override("font_size", 12)
	lbl_v.add_theme_color_override("font_color", Color(0.82, 0.78, 0.70))
	row_v.add_child(lbl_v)

	setting_vol_slider = HSlider.new()
	setting_vol_slider.min_value = 0.0
	setting_vol_slider.max_value = 1.0
	setting_vol_slider.step = 0.05
	setting_vol_slider.value = _setting_volume
	setting_vol_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	setting_vol_slider.value_changed.connect(func(val: float) -> void:
		_setting_volume = val
		setting_vol_val_lbl.text = "%d%%" % int(round(val * 100.0))
		_emit_settings_changed()
	)
	row_v.add_child(setting_vol_slider)

	setting_vol_val_lbl = Label.new()
	setting_vol_val_lbl.text = "100%"
	setting_vol_val_lbl.custom_minimum_size = Vector2(44.0, 0.0)
	setting_vol_val_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	setting_vol_val_lbl.add_theme_font_size_override("font_size", 12)
	setting_vol_val_lbl.add_theme_color_override("font_color", Color(0.92, 0.88, 0.78))
	row_v.add_child(setting_vol_val_lbl)

	# 入口 5：退出游戏
	var quit_btn := Button.new()
	quit_btn.text = "退出游戏"
	_style_menu_button(quit_btn, false)
	quit_btn.add_theme_color_override("font_color", Color(0.70, 0.66, 0.60))
	quit_btn.pressed.connect(func() -> void: quit_game_requested.emit())
	main_menu_container.add_child(quit_btn)

	# 4. 联机子面板（默认隐藏，保留 100% 联机信号与功能）
	_build_multiplayer_subpanel()
	_refresh_continue_buttons()

func _build_multiplayer_subpanel() -> void:
	lobby_root = PanelContainer.new()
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

	# 顶部栏：← 返回主菜单 + 联机标题 + 联机大沙盘试逛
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
	wait_tab.name = "等待开始 / 选职业"
	wait_tab.add_theme_constant_override("separation", 8)
	lobby_tabs.add_child(wait_tab)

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

func _on_toggle_tape_drawer() -> void:
	var next_open: bool = not tape_drawer.visible
	tape_drawer.visible = next_open
	if next_open and settings_drawer != null:
		settings_drawer.visible = false

func _on_toggle_settings_drawer() -> void:
	var next_open: bool = not settings_drawer.visible
	settings_drawer.visible = next_open
	if next_open and tape_drawer != null:
		tape_drawer.visible = false

func _set_mp_panel_open(open_flag: bool) -> void:
	if lobby_root != null:
		lobby_root.visible = open_flag
	if main_menu_container != null:
		main_menu_container.visible = not open_flag
	if not open_flag:
		if tape_drawer != null:
			tape_drawer.visible = false
		if settings_drawer != null:
			settings_drawer.visible = false

func _emit_settings_changed() -> void:
	settings_changed.emit(_setting_pixel_mode, _setting_sensitivity, _setting_volume)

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

func _build_hud_ui() -> void:
	hud_root = Control.new()
	hud_root.theme = _make_theme()
	hud_root.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(hud_root)

	# 屏幕正中心极简骨白微点准星
	var dot := ColorRect.new()
	dot.color = Color(0.95, 0.92, 0.84, 0.85)
	dot.set_anchors_preset(Control.PRESET_CENTER)
	dot.offset_left = -2
	dot.offset_right = 2
	dot.offset_top = -2
	dot.offset_bottom = 2
	dot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud_root.add_child(dot)

	# 左上：人数状态
	var cnt_panel := PanelContainer.new()
	cnt_panel.add_theme_stylebox_override("panel", _make_panel_style(Color(0.04, 0.06, 0.05, 0.78), Color(0.40, 0.52, 0.44, 0.48)))
	cnt_panel.position = Vector2(14, 12)
	hud_root.add_child(cnt_panel)
	hud_counts_lbl = Label.new()
	hud_counts_lbl.text = "活人 1  |  鬼 0  |  第 1 阶"
	hud_counts_lbl.add_theme_color_override("font_color", Color(0.92, 0.88, 0.78))
	cnt_panel.add_child(hud_counts_lbl)

	# 中上：一句大白话目标带 + 进度条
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

	# 顶部鬼脑全中文新规横幅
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

	# 右上：退房 + 148x148 街区简图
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

	# 中下方：大号 E 封印进度条 + 短时飘字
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

	# 中下方：温和锁鼠提示 + 职业技能底条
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

	# 左下：紧凑半透明 1999 绿屏传呼机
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

	# 右下：克制无框键位微注（不与底部技能条重叠）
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

	# 阵亡即时转生 4 鬼选角条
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

	# 局终结算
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
	var backdrop := get_node_or_null("LobbyBackdrop")
	if backdrop != null:
		backdrop.visible = visible_flag
	hud_root.visible = not visible_flag
	if visible_flag:
		_set_mp_panel_open(false)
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
	var active := float(data.get("skill_active", 0.0))
	if active > 0.05:
		hud_skill_lbl.text = "[Q] %s · 生效 %.1fs" % [String(cls["skill_name"]), active]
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

func _process(delta: float) -> void:
	if _toast_timer > 0.0:
		_toast_timer -= delta
		if _toast_timer <= 0.0:
			hud_toast_lbl.visible = false

	if lobby_backdrop != null and lobby_backdrop.visible and vhs_overlay is VhsViewfinderOverlay:
		_rec_blink_time += delta
		var vf := vhs_overlay as VhsViewfinderOverlay
		vf.rec_alpha = 0.45 + 0.55 * (0.5 + 0.5 * cos(_rec_blink_time * 3.0))
		vf.queue_redraw()

extends Node3D

## 《幸福里 404：夜间抄表守则》Godot 4.8 Forward+ 总控制器
## 支持：
##   1. 1999 极简标题界面（实时雨夜 404 筒子楼运镜）+ 单机 1F–7F 完整巡楼
##   2. 联机子面板直连权威 WS 联机服（desktop/multiplayerServer.cjs）与大沙盘试逛
##   3. CLI 自动化 RTX 实机截图验收参数：`--explore` / `--singleplayer` / `--capture-dir=<path>` / `--capture-sp-dir=<path>`

var world_builder: DistrictWorldBuilder
var sp_builder: SingleplayerFloorBuilder
var sp_controller: SingleplayerController
var player: PlayerController
var hud: SimpleHudUi
var net: NetworkClient

var mode: String = "lobby" # lobby | singleplayer | solo | online
var map_data: Dictionary = {}
var self_id: String = ""
var self_class: String = "yinyang_eye"
var self_role: String = "human"
var is_host: bool = false
var awaiting_reincarnation: bool = false

# 远程实体与 AI 林素秋视觉池
var remote_players: Dictionary = {}
var ai_ghosts: Dictionary = {}
var _lin_tpl: PackedScene = null
var _chenmo_tpl: PackedScene = null
var _chenmo_skins: Array = []

# 标题界面雨夜电影运镜状态 & 标题页原版暗黑 BGM（零手写合成，真实 title_bgm_404.ogg）
var _lobby_cam_time: float = 0.0
const TITLE_CAM_BASE_POS := Vector3(3.2, 0.05, 10.6)
const TITLE_CAM_BASE_YAW := 0.36
const TITLE_CAM_BASE_PITCH := 0.16
const TITLE_BGM_PATH := "res://assets/audio/title_bgm_404.ogg"
const TITLE_BGM_TARGET_DB := -6.5
var _title_bgm_player: AudioStreamPlayer = null
var _title_bgm_tween: Tween = null
var _opening_cinema_open: bool = false
var _ambient_enabled: bool = true

# 单机后处理动态状态缓存（由 SingleplayerController.shader_state_changed 实时驱动）
var _sp_red_panic: float = 0.0
var _sp_darkness_vignette: float = 0.0
var _sp_flash_white: float = 0.0

# 单人漫游演示状态
var solo_seals: Array = []
var solo_ghost_node: Node3D = null
var solo_ghost_pos: Vector3 = Vector3(14.0, 0.0, -14.0)
var solo_ghost_angle: float = 0.0
var solo_skill_cd: float = 0.0
var solo_skill_active: float = 0.0
var solo_rule_timer: float = 38.0
var solo_mist_ratio: float = 0.0

# 联机同步缓冲
var _input_seq: int = 0
var _input_timer: float = 0.0
var _latest_snapshot: Dictionary = {}

# 自动多机位真 GPU 截图验收（--capture-dir / --capture-sp-dir / --capture-menu-dir）
var _capture_dir: String = ""
var _capture_sp_dir: String = ""
var _capture_menu_dir: String = ""
var _capture_step: int = -1
var _capture_wait: float = 0.0

func _ready() -> void:
	ArchiveStore.load_all()

	world_builder = DistrictWorldBuilder.new()
	world_builder.name = "DistrictWorld"
	add_child(world_builder)
	map_data = world_builder.build_world(8)

	sp_builder = SingleplayerFloorBuilder.new()
	sp_builder.name = "SingleplayerWorld"
	sp_builder.visible = false
	add_child(sp_builder)

	_preload_character_glbs()
	_init_title_bgm()

	player = PlayerController.new()
	player.name = "LocalPlayer"
	player.position = TITLE_CAM_BASE_POS
	add_child(player)
	player.set_look_angles(TITLE_CAM_BASE_YAW, TITLE_CAM_BASE_PITCH)

	net = NetworkClient.new()
	net.name = "NetworkClient"
	add_child(net)

	hud = SimpleHudUi.new()
	hud.name = "SimpleHudUi"
	add_child(hud)

	sp_controller = SingleplayerController.new()
	sp_controller.name = "SingleplayerController"
	add_child(sp_controller)
	sp_controller.bind_systems(sp_builder, player)

	_wire_signals()
	ArchiveStore.subscribe_settings(Callable(self, "_apply_user_settings"))
	_parse_cli_args()
	_apply_user_settings(ArchiveStore.get_settings())
	if mode == "lobby":
		_apply_lobby_presentation()

func _exit_tree() -> void:
	ArchiveStore.unsubscribe_settings(Callable(self, "_apply_user_settings"))

func _init_title_bgm() -> void:
	_title_bgm_player = AudioStreamPlayer.new()
	_title_bgm_player.name = "TitleBgmPlayer"
	_title_bgm_player.volume_db = -48.0
	add_child(_title_bgm_player)
	if ResourceLoader.exists(TITLE_BGM_PATH):
		var res: Resource = load(TITLE_BGM_PATH)
		if res is AudioStreamOggVorbis:
			var ogg: AudioStreamOggVorbis = (res as AudioStreamOggVorbis).duplicate() as AudioStreamOggVorbis
			ogg.loop = true
			_title_bgm_player.stream = ogg
		elif res is AudioStream:
			_title_bgm_player.stream = res as AudioStream

func _update_title_bgm_state(fade_sec: float = 0.65) -> void:
	if _title_bgm_player == null or _title_bgm_player.stream == null:
		return
	var s: Dictionary = ArchiveStore.get_settings()
	var is_muted: bool = bool(s.get("muted", false))
	var amb_on: bool = bool(s.get("ambient_enabled", true))
	var should_play: bool = (mode == "lobby") and (not _opening_cinema_open) and amb_on and (not is_muted)

	if _title_bgm_tween != null and is_instance_valid(_title_bgm_tween):
		_title_bgm_tween.kill()
		_title_bgm_tween = null

	if should_play:
		if not _title_bgm_player.playing:
			_title_bgm_player.volume_db = -42.0
			_title_bgm_player.play()
		_title_bgm_tween = create_tween()
		_title_bgm_tween.tween_property(_title_bgm_player, "volume_db", TITLE_BGM_TARGET_DB, maxf(0.1, fade_sec))
	else:
		if _title_bgm_player.playing:
			_title_bgm_tween = create_tween()
			_title_bgm_tween.tween_property(_title_bgm_player, "volume_db", -48.0, maxf(0.1, fade_sec))
			_title_bgm_tween.tween_callback(func() -> void:
				if _title_bgm_player != null:
					_title_bgm_player.stop()
			)

func _preload_character_glbs() -> void:
	if ResourceLoader.exists("res://assets/models/lin_suqiu.glb"):
		var r := load("res://assets/models/lin_suqiu.glb")
		if r is PackedScene:
			_lin_tpl = r
	if ResourceLoader.exists("res://assets/models/char_chenmo.glb"):
		var r2 := load("res://assets/models/char_chenmo.glb")
		if r2 is PackedScene:
			_chenmo_tpl = r2
	for p in [
		"res://assets/models/textures/char_chenmo_variant_02.png",
		"res://assets/models/textures/char_chenmo_variant_03.png",
		"res://assets/models/textures/char_chenmo_variant_04.png",
	]:
		if ResourceLoader.exists(p):
			_chenmo_skins.append(load(p))

func _set_player_outdoor_rain(enabled: bool) -> void:
	if player != null and player.has_method("set_outdoor_rain_enabled"):
		player.call("set_outdoor_rain_enabled", enabled and _ambient_enabled)

func _apply_sp_outdoor_rain() -> void:
	var outdoor_rain: bool = false
	if sp_builder != null and sp_builder.has_method("is_floor_outdoor_rain"):
		outdoor_rain = bool(sp_builder.call("is_floor_outdoor_rain"))
	elif sp_controller != null:
		outdoor_rain = (sp_controller.current_floor == 7)
	_set_player_outdoor_rain(outdoor_rain)

func _set_district_seals_visible(visible_flag: bool) -> void:
	if world_builder == null:
		return
	var sn := world_builder.get_node_or_null("SealNodes")
	if sn is Node3D:
		(sn as Node3D).visible = visible_flag

func _set_tree_collision_enabled(root_node: Node, enabled: bool) -> void:
	if root_node == null:
		return
	if root_node is CollisionShape3D:
		(root_node as CollisionShape3D).disabled = not enabled
	elif root_node is CollisionPolygon3D:
		(root_node as CollisionPolygon3D).disabled = not enabled
	elif root_node is CollisionObject3D:
		var co := root_node as CollisionObject3D
		if not enabled:
			if not co.has_meta("_orig_col_layer"):
				co.set_meta("_orig_col_layer", co.collision_layer)
				co.set_meta("_orig_col_mask", co.collision_mask)
			co.collision_layer = 0
			co.collision_mask = 0
		elif co.has_meta("_orig_col_layer"):
			co.collision_layer = int(co.get_meta("_orig_col_layer"))
			co.collision_mask = int(co.get_meta("_orig_col_mask"))
	for child in root_node.get_children():
		_set_tree_collision_enabled(child, enabled)

func _apply_lobby_presentation() -> void:
	mode = "lobby"
	_lobby_cam_time = 0.0
	_sp_red_panic = 0.0
	_sp_darkness_vignette = 0.0
	_sp_flash_white = 0.0
	_set_tree_collision_enabled(world_builder, true)
	_set_tree_collision_enabled(sp_builder, false)
	player.input_enabled = false
	player.global_position = TITLE_CAM_BASE_POS
	player.set_look_angles(TITLE_CAM_BASE_YAW, TITLE_CAM_BASE_PITCH)
	if player.fp_arms_holder != null:
		player.fp_arms_holder.visible = false
	player.flashlight_on = false
	if player.flashlight != null:
		player.flashlight.visible = false
	if player.flashlight_spill != null:
		player.flashlight_spill.visible = false
	_set_district_seals_visible(false)
	_set_player_outdoor_rain(true)
	hud.show_lobby(true)
	hud.set_shader_state(player.pixel_mode, 0.0, 0.0, 0.0, 0.0)
	_update_title_bgm_state(0.85)

func _wire_signals() -> void:
	hud.start_singleplayer_requested.connect(_on_hud_start_tape_floor)
	if hud.has_signal("start_tutorial_requested"):
		hud.connect("start_tutorial_requested", Callable(self, "_start_singleplayer_tutorial"))
	if hud.has_signal("continue_checkpoint_requested"):
		hud.connect("continue_checkpoint_requested", Callable(self, "_start_singleplayer_checkpoint"))
	if hud.has_signal("start_patrol_requested"):
		hud.connect("start_patrol_requested", Callable(self, "_start_singleplayer_patrol"))
	if hud.has_signal("user_settings_updated"):
		hud.connect("user_settings_updated", Callable(self, "_apply_user_settings"))
	if hud.has_signal("opening_cinema_state_changed"):
		hud.connect("opening_cinema_state_changed", Callable(self, "_on_opening_cinema_state_changed"))

	sp_controller.return_to_title_requested.connect(_return_to_lobby)

	if sp_controller.has_signal("shader_state_changed"):
		sp_controller.connect("shader_state_changed", Callable(self, "_on_sp_shader_state_changed"))
	if sp_controller.has_signal("floor_changed"):
		sp_controller.connect("floor_changed", Callable(self, "_on_sp_floor_changed"))
	if sp_controller.has_signal("open_archive_requested"):
		sp_controller.connect("open_archive_requested", Callable(self, "_on_sp_open_archive_requested"))
	if sp_controller.has_signal("open_settings_requested"):
		sp_controller.connect("open_settings_requested", Callable(self, "_on_sp_open_settings_requested"))

	if hud.has_signal("settings_changed"):
		hud.connect("settings_changed", Callable(self, "_on_hud_settings_changed"))
	if hud.has_signal("quit_game_requested"):
		hud.connect("quit_game_requested", Callable(self, "_on_quit_game_requested"))

	hud.start_solo_explore_requested.connect(_start_solo_explore)
	hud.verify_llm_requested.connect(func(ws_url: String, cfg: Dictionary) -> void:
		net.verify_llm_via_server(ws_url, cfg)
	)
	hud.join_room_requested.connect(func(ws_url: String, nick: String, cid: String, pwd: String) -> void:
		self_class = cid
		net.connect_room(ws_url, nick, cid, pwd)
	)
	hud.select_class_requested.connect(func(cid: String) -> void:
		self_class = cid
		net.send_select_class(cid)
	)
	hud.start_match_requested.connect(func() -> void: net.send_start_match())
	hud.leave_room_requested.connect(_return_to_lobby)
	hud.chat_submitted.connect(func(txt: String) -> void:
		if mode == "online":
			net.send_chat(txt, "all")
		else:
			hud.append_chat("值班陈默", txt, "all")
	)
	hud.reincarnate_picked.connect(func(gid: String) -> void:
		net.send_select_class(gid)
		awaiting_reincarnation = false
	)

	player.interact_pressed.connect(_on_local_interact)
	player.skill_pressed.connect(_on_local_skill)
	player.pixel_mode_toggled.connect(func(en: bool) -> void:
		ArchiveStore.save_settings({"pixel_mode": en})
		if hud.has_method("sync_pixel_mode_toggle"):
			hud.sync_pixel_mode_toggle(en)
		if mode == "singleplayer":
			hud.set_shader_state(en, _sp_red_panic, 0.0, _sp_darkness_vignette, _sp_flash_white)
		else:
			hud.set_shader_state(en, 0.0, 0.0, 0.0, 0.0)
			hud.show_toast("已切换：540p《恶魔轮盘》复古像素风" if en else "已切换：Godot 4.8 Forward+ 原生高清画质", 2.2)
	)
	player.reincarnate_key_pressed.connect(func(gid: String) -> void:
		net.send_select_class(gid)
		awaiting_reincarnation = false
	)

	net.verify_llm_finished.connect(func(ok: bool, model_name: String, latency_ms: int, err: String) -> void:
		hud.apply_verify_result(ok, model_name, latency_ms, err)
	)
	net.welcome_received.connect(_on_net_welcome)
	net.snapshot_received.connect(_on_net_snapshot)
	net.event_received.connect(_on_net_event)
	net.match_result_received.connect(func(msg: Dictionary) -> void:
		var r: Dictionary = msg.get("result", {})
		hud.show_match_result(String(r.get("winner", "ghosts_win")), String(r.get("reason", "本局结束")))
	)
	net.error_received.connect(func(_c: String, m: String) -> void:
		hud.status_label.text = "连接提示：" + m
		hud.show_toast(m, 3.0)
	)
	net.disconnected_from_server.connect(func(reason: String) -> void:
		if mode == "online":
			hud.show_toast("连接断开：" + reason, 3.0)
			_return_to_lobby()
	)

func _on_sp_shader_state_changed(red_panic: float, darkness_vignette: float, flash_white: float) -> void:
	_sp_red_panic = red_panic
	_sp_darkness_vignette = darkness_vignette
	_sp_flash_white = flash_white
	if mode == "singleplayer":
		hud.set_shader_state(player.pixel_mode, red_panic, 0.0, darkness_vignette, flash_white)

func _on_sp_floor_changed(floor_num: int) -> void:
	ArchiveStore.record_floor_reached(floor_num)
	if floor_num > 1:
		ArchiveStore.set_checkpoint_floor(floor_num)
	if hud.has_method("set_continue_floor"):
		hud.set_continue_floor(ArchiveStore.get_checkpoint_floor())
	_apply_sp_outdoor_rain()

func _on_opening_cinema_state_changed(is_open: bool) -> void:
	_opening_cinema_open = is_open
	_update_title_bgm_state(0.35)

func _on_sp_open_archive_requested() -> void:
	hud.open_archive_modal(func() -> void:
		if sp_controller != null and sp_controller.has_method("on_external_modal_closed"):
			sp_controller.call("on_external_modal_closed")
	)

func _on_sp_open_settings_requested() -> void:
	hud.open_settings_modal(func() -> void:
		if sp_controller != null and sp_controller.has_method("on_external_modal_closed"):
			sp_controller.call("on_external_modal_closed")
	)

func _on_hud_settings_changed(pixel_mode_val: bool, sens_mult: float, vol_linear: float) -> void:
	player.pixel_mode = pixel_mode_val
	var raw_sens: float = 0.0022 * clampf(sens_mult, 0.3, 3.0)
	if player.has_method("set_mouse_sensitivity"):
		player.call("set_mouse_sensitivity", raw_sens)
	else:
		player.mouse_sensitivity = raw_sens
	if player.has_method("set_master_volume_linear"):
		player.call("set_master_volume_linear", vol_linear)
	else:
		AudioServer.set_bus_volume_db(0, linear_to_db(clampf(vol_linear, 0.001, 1.5)))
	if mode == "singleplayer":
		hud.set_shader_state(player.pixel_mode, _sp_red_panic, 0.0, _sp_darkness_vignette, _sp_flash_white)
	else:
		hud.set_shader_state(player.pixel_mode, 0.0, 0.0, 0.0, 0.0)

func _apply_user_settings(s: Dictionary) -> void:
	if s.is_empty():
		return
	var is_capturing: bool = (_capture_dir != "" or _capture_sp_dir != "" or _capture_menu_dir != "")
	var is_headless: bool = DisplayServer.get_name() == "headless"

	# 1. 显示模式（全屏 / 窗口，无头与自动截图下保持 1280x720 窗口）
	if not is_headless and not is_capturing:
		var want_fs: bool = bool(s.get("fullscreen", false))
		var cur_mode: DisplayServer.WindowMode = DisplayServer.window_get_mode()
		if want_fs and cur_mode != DisplayServer.WINDOW_MODE_FULLSCREEN:
			DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_FULLSCREEN)
		elif not want_fs and cur_mode == DisplayServer.WINDOW_MODE_FULLSCREEN:
			DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)

	# 2. 垂直同步与帧率上限
	if not is_headless:
		var want_vsync: bool = bool(s.get("vsync", true))
		DisplayServer.window_set_vsync_mode(
			DisplayServer.VSYNC_ENABLED if want_vsync else DisplayServer.VSYNC_DISABLED
		)
	Engine.max_fps = int(s.get("max_fps", 0))

	# 3. 渲染画质档位
	var vp: Viewport = get_viewport()
	if vp != null:
		var qual: String = String(s.get("graphics_quality", "high"))
		if qual == "low":
			vp.scaling_3d_scale = 0.75
			vp.msaa_3d = Viewport.MSAA_DISABLED
		elif qual == "medium":
			vp.scaling_3d_scale = 0.90
			vp.msaa_3d = Viewport.MSAA_2X
		else:
			vp.scaling_3d_scale = 1.0
			vp.msaa_3d = Viewport.MSAA_4X

	# 4. 画面风格 / FOV / 鼠标灵敏度 / 反转 Y / 准星
	var px: bool = bool(s.get("pixel_mode", false))
	player.pixel_mode = px
	if player.camera != null:
		player.camera.fov = clampf(float(s.get("fov", 72.0)), 60.0, 95.0)
	var sens_mult: float = clampf(float(s.get("mouse_sensitivity", 1.0)), 0.3, 2.5)
	var raw_sens: float = 0.0022 * sens_mult
	if player.has_method("set_mouse_sensitivity"):
		player.call("set_mouse_sensitivity", raw_sens)
	else:
		player.mouse_sensitivity = raw_sens
	if player.has_method("apply_settings"):
		player.call("apply_settings", s)
	elif player.has_method("apply_user_settings"):
		player.call("apply_user_settings", s)

	if sp_controller != null and sp_controller.has_method("apply_settings"):
		sp_controller.call("apply_settings", s)

	# 5. 声音：主音量 / 静音 / 环境音开关
	var muted: bool = bool(s.get("muted", false))
	var vol_lin: float = clampf(float(s.get("master_volume", 0.75)), 0.0, 1.0)
	_ambient_enabled = bool(s.get("ambient_enabled", true))
	AudioServer.set_bus_mute(0, muted)
	AudioServer.set_bus_volume_db(0, linear_to_db(maxf(0.0008, vol_lin)))
	if player.has_method("set_master_volume_linear"):
		player.call("set_master_volume_linear", 0.0 if muted else vol_lin)

	if mode == "lobby":
		_set_player_outdoor_rain(true)
	elif mode == "singleplayer":
		_apply_sp_outdoor_rain()
	else:
		_set_player_outdoor_rain(true)
	_update_title_bgm_state(0.35)

	if mode == "singleplayer":
		hud.set_shader_state(player.pixel_mode, _sp_red_panic, 0.0, _sp_darkness_vignette, _sp_flash_white)
	else:
		hud.set_shader_state(player.pixel_mode, 0.0, 0.0, 0.0, 0.0)

func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey:
		var ke: InputEventKey = event as InputEventKey
		if ke.pressed and not ke.echo and ke.keycode == KEY_F11:
			var cur_fs: bool = bool(ArchiveStore.get_settings().get("fullscreen", false))
			ArchiveStore.save_settings({"fullscreen": not cur_fs})
			get_viewport().set_input_as_handled()

func _on_quit_game_requested() -> void:
	get_tree().quit(0)

func _parse_cli_args() -> void:
	var args := OS.get_cmdline_user_args()
	if args.is_empty():
		args = OS.get_cmdline_args()
	var wants_explore := false
	var wants_sp := false
	var start_floor_num: int = 1
	for a in args:
		if a == "--explore":
			wants_explore = true
		elif a == "--singleplayer":
			wants_sp = true
		elif a.begins_with("--floor="):
			start_floor_num = clampi(int(a.substr("--floor=".length())), 1, 7)
			wants_sp = true
		elif a.begins_with("--capture-dir="):
			_capture_dir = a.substr("--capture-dir=".length())
			wants_explore = true
		elif a.begins_with("--capture-sp-dir="):
			_capture_sp_dir = a.substr("--capture-sp-dir=".length())
		elif a.begins_with("--capture-menu-dir="):
			_capture_menu_dir = a.substr("--capture-menu-dir=".length())

	if _capture_menu_dir != "":
		DirAccess.make_dir_recursive_absolute(_capture_menu_dir)
		ArchiveStore.set_storage_path("user://_menu_capture_tmp.cfg")
		ArchiveStore.reload_from_disk()
		ArchiveStore.reset_archive(true)
		_capture_step = 0
		_capture_wait = 0.75
	elif _capture_sp_dir != "":
		DirAccess.make_dir_recursive_absolute(_capture_sp_dir)
		_capture_step = 0
		_capture_wait = 0.85
	elif wants_sp:
		_start_singleplayer_floor(start_floor_num)
	elif wants_explore:
		_start_solo_explore("yinyang_eye")
		if _capture_dir != "":
			DirAccess.make_dir_recursive_absolute(_capture_dir)
			_capture_step = 0
			_capture_wait = 1.2

func _prepare_singleplayer_world() -> void:
	mode = "singleplayer"
	_sp_red_panic = 0.0
	_sp_darkness_vignette = 0.0
	_sp_flash_white = 0.0
	_update_title_bgm_state(0.55)
	net.disconnect_room()
	world_builder.visible = false
	_set_tree_collision_enabled(world_builder, false)
	if world_builder.world_env != null:
		world_builder.world_env.environment = null
	if solo_ghost_node != null:
		solo_ghost_node.visible = false
	hud.show_lobby(false)
	hud.hud_root.visible = false

func _start_singleplayer_tutorial() -> void:
	_prepare_singleplayer_world()
	if sp_controller.has_method("start_tutorial"):
		sp_controller.call("start_tutorial")
	else:
		sp_controller.start_floor(1, false, false)
		sp_controller.tutorial_active = true
		sp_controller.tutorial_step = 0
	_apply_sp_outdoor_rain()
	hud.set_shader_state(player.pixel_mode, 0.0, 0.0, 0.0, 0.0)

func _start_singleplayer_checkpoint(floor_num: int) -> void:
	var target_fl: int = clampi(floor_num, 1, 7)
	_prepare_singleplayer_world()
	if sp_controller.has_method("resume_checkpoint"):
		sp_controller.call("resume_checkpoint", target_fl)
	else:
		sp_controller.start_floor(target_fl, true, true)
	if hud.has_method("set_continue_floor"):
		hud.set_continue_floor(ArchiveStore.get_checkpoint_floor())
	_apply_sp_outdoor_rain()
	hud.set_shader_state(player.pixel_mode, 0.0, 0.0, 0.0, 0.0)

func _start_singleplayer_patrol() -> void:
	_prepare_singleplayer_world()
	sp_controller.start_floor(1, false, true)
	_apply_sp_outdoor_rain()
	hud.set_shader_state(player.pixel_mode, 0.0, 0.0, 0.0, 0.0)

func _on_hud_start_tape_floor(floor_num: int) -> void:
	_start_singleplayer_floor(floor_num, true, (floor_num != 1) or ArchiveStore.is_tutorial_completed())

func _start_singleplayer_floor(floor_num: int, keep_notes: bool = true, skip_tutorial: bool = false) -> void:
	_prepare_singleplayer_world()
	sp_controller.start_floor(floor_num, keep_notes, skip_tutorial)
	if hud.has_method("set_continue_floor"):
		hud.set_continue_floor(ArchiveStore.get_checkpoint_floor())
	_apply_sp_outdoor_rain()
	hud.set_shader_state(player.pixel_mode, 0.0, 0.0, 0.0, 0.0)

func _start_solo_explore(class_id: String) -> void:
	sp_controller.set_active(false)
	_update_title_bgm_state(0.50)
	_set_tree_collision_enabled(sp_builder, false)
	if sp_builder.world_env != null:
		sp_builder.world_env.environment = null
	world_builder.visible = true
	_set_tree_collision_enabled(world_builder, true)
	if world_builder.world_env != null and world_builder.env_res != null:
		world_builder.world_env.environment = world_builder.env_res
	_set_district_seals_visible(true)
	_set_player_outdoor_rain(true)
	mode = "solo"
	self_class = class_id
	self_role = "human"
	awaiting_reincarnation = false
	player.position = Vector3(0.0, 0.05, 8.2)
	player.set_look_angles(0.0, 0.07)
	player.flashlight_on = true
	player.input_enabled = true
	player.set_role_visuals(false, false)
	hud.show_lobby(false)
	hud.hud_result_panel.visible = false
	hud.append_chat("幸福里公告栏", "已进入 Godot 4.8 Forward+ 高画质第一人称拆迁夜城！按 F2 可实时对比 540p 像素风。", "system")
	hud.append_chat("巡楼同事", "我在东北供销社这边看到红灯了，快带手电过来！", "spoof")

	solo_seals.clear()
	for a in map_data["seal_anchors"]:
		solo_seals.append({
			"id": String(a["id"]),
			"label": String(a["label"]),
			"x": float(a["x"]),
			"z": float(a["z"]),
			"progress": 0.0,
			"sealed": false,
		})
		world_builder.update_seal_visual(String(a["id"]), 0.0, false, false)

	if solo_ghost_node == null:
		solo_ghost_node = _spawn_ghost_visual("林素秋·怨灵")
		add_child(solo_ghost_node)
	solo_ghost_node.visible = true
	solo_ghost_node.position = Vector3(-5.8, 0.0, -4.2)

func _return_to_lobby() -> void:
	net.disconnect_room()
	sp_controller.set_active(false)
	_set_tree_collision_enabled(sp_builder, false)
	if sp_builder.world_env != null:
		sp_builder.world_env.environment = null
	world_builder.visible = true
	_set_tree_collision_enabled(world_builder, true)
	if world_builder.world_env != null and world_builder.env_res != null:
		world_builder.world_env.environment = world_builder.env_res
	hud.hud_result_panel.visible = false
	if solo_ghost_node != null:
		solo_ghost_node.visible = false
	_apply_lobby_presentation()

func _spawn_ghost_visual(display_name: String) -> Node3D:
	var g := Node3D.new()
	if _lin_tpl != null:
		var inst := _lin_tpl.instantiate()
		g.add_child(inst)
	else:
		var m := MeshInstance3D.new()
		var cap := CapsuleMesh.new()
		cap.radius = 0.32
		cap.height = 1.85
		m.mesh = cap
		var mat := StandardMaterial3D.new()
		mat.albedo_color = Color(0.82, 0.80, 0.78)
		mat.emission_enabled = true
		mat.emission = Color(0.45, 0.06, 0.08)
		m.material_override = mat
		m.position.y = 0.95
		g.add_child(m)

	var red_aura := OmniLight3D.new()
	red_aura.light_color = Color(0.95, 0.14, 0.14)
	red_aura.light_energy = 1.8
	red_aura.omni_range = 6.5
	red_aura.light_volumetric_fog_energy = 2.0
	red_aura.position.y = 1.35
	g.add_child(red_aura)

	var lbl := Label3D.new()
	lbl.text = display_name
	lbl.font = hud.ui_font
	lbl.font_size = 44
	lbl.pixel_size = 0.0042
	lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	lbl.modulate = Color(1.0, 0.42, 0.38)
	lbl.outline_size = 10
	lbl.position.y = 2.25
	g.add_child(lbl)
	return g

func _on_local_interact() -> void:
	if mode == "online":
		net.send_interact()
		return
	if mode != "solo":
		return
	# 单人漫游：靠近电话亭提示线索
	for pb in map_data["phone_booths"]:
		var d := Vector2(player.global_position.x - float(pb["x"]), player.global_position.z - float(pb["z"])).length()
		if d <= 3.5:
			hud.show_toast("听筒传来沙哑低语：林素秋正在四号楼院落附近游荡……", 3.2)
			hud.append_chat("公用电话", "听筒传来电流声：四号楼院北侧有人影。", "system")
			return

func _on_local_skill(tx: float, tz: float) -> void:
	if mode == "online":
		net.send_use_skill(tx, tz)
		return
	if mode != "solo":
		return
	if solo_skill_cd > 0.05:
		return
	var meta := DistrictMapData.get_class_meta(self_class)
	solo_skill_cd = float(meta["cooldown"])
	solo_skill_active = 5.5
	hud.show_toast("已释放：%s！" % String(meta["skill_name"]), 2.2)

func _on_net_welcome(msg: Dictionary) -> void:
	mode = "online"
	_update_title_bgm_state(0.50)
	sp_controller.set_active(false)
	_set_tree_collision_enabled(sp_builder, false)
	world_builder.visible = true
	_set_player_outdoor_rain(true)
	self_id = String(msg.get("playerId", ""))
	is_host = bool(msg.get("isHost", false))
	var map_sz := int(msg.get("mapSize", 80))
	if int(map_data.get("map_size", 80)) != map_sz:
		map_data = world_builder.build_world(maxi(8, int(msg.get("totalPlayers", 1))))
	_set_tree_collision_enabled(world_builder, true)
	hud.status_label.text = "已连入房间：%s" % String(msg.get("roomCode", ""))
	hud.update_lobby_waiting(
		String(msg.get("roomCode", "")),
		msg.get("players", []),
		is_host,
		1,
		4,
		map_sz
	)

func _on_net_event(msg: Dictionary) -> void:
	var txt := String(msg.get("text", ""))
	if txt == "":
		return
	var sender := String(msg.get("senderName", "系统"))
	var ch := String(msg.get("channel", "system"))
	if bool(msg.get("spoofed", false)):
		ch = "spoof"
	hud.append_chat(sender, txt, ch)

func _on_net_snapshot(msg: Dictionary) -> void:
	_latest_snapshot = msg
	var phase := String(msg.get("phase", "lobby"))
	if phase == "lobby":
		hud.show_lobby(true)
		player.input_enabled = false
		_set_player_outdoor_rain(true)
		var threat: Dictionary = msg.get("threat", {})
		hud.update_lobby_waiting(
			String(msg.get("roomCode", "404")),
			msg.get("players", []),
			is_host,
			int(threat.get("aiGhostCount", 1)),
			int(msg.get("sealTargetCount", 4)),
			int(msg.get("mapSize", 80))
		)
		return

	_set_district_seals_visible(true)
	_set_player_outdoor_rain(true)
	hud.show_lobby(false)
	player.input_enabled = (phase == "playing" or phase == "intro_ascend")

	var self_st: Dictionary = msg.get("selfState", {})
	if not self_st.is_empty():
		self_role = String(self_st.get("role", "human"))
		self_class = String(self_st.get("classId", self_class))
		awaiting_reincarnation = bool(self_st.get("awaitingReincarnation", false))
		player.set_role_visuals(self_role == "ghost", awaiting_reincarnation)
		var sx := float(self_st.get("x", player.global_position.x))
		var sz := float(self_st.get("z", player.global_position.z))
		var server_pos := Vector3(sx, player.global_position.y, sz)
		if player.global_position.distance_to(server_pos) > 3.0:
			player.global_position = server_pos
		else:
			player.global_position = player.global_position.lerp(server_pos, 0.25)

	# 更新封印节点视觉
	for n in msg.get("sealNodes", []):
		world_builder.update_seal_visual(
			String(n.get("id", "")),
			float(n.get("progress", 0.0)),
			bool(n.get("sealed", false)),
			bool(n.get("redMistAffected", false))
		)

	# 同步 AI 林素秋
	var seen_ghosts := {}
	for g in msg.get("aiGhosts", []):
		var gid := String(g.get("id", ""))
		seen_ghosts[gid] = true
		if not ai_ghosts.has(gid):
			var node := _spawn_ghost_visual(String(g.get("name", "林素秋")))
			add_child(node)
			ai_ghosts[gid] = node
		var gn: Node3D = ai_ghosts[gid]
		gn.position = gn.position.lerp(Vector3(float(g.get("x", 0.0)), 0.0, float(g.get("z", 0.0))), 0.35)
		gn.rotation.y = float(g.get("yaw", 0.0))
	for old_id in ai_ghosts.keys():
		if not seen_ghosts.has(old_id):
			(ai_ghosts[old_id] as Node3D).queue_free()
			ai_ghosts.erase(old_id)

func _process(delta: float) -> void:
	if mode != "singleplayer":
		world_builder.follow_rain_to(player.global_position)

	if mode == "lobby" and _capture_step < 0:
		_lobby_cam_time += delta
		var sway_yaw: float = TITLE_CAM_BASE_YAW + sin(_lobby_cam_time * 0.24) * 0.026
		var sway_pitch: float = TITLE_CAM_BASE_PITCH + sin(_lobby_cam_time * 0.40 + 0.7) * 0.010
		var sway_pos := Vector3(
			TITLE_CAM_BASE_POS.x + sin(_lobby_cam_time * 0.18) * 0.14,
			TITLE_CAM_BASE_POS.y,
			TITLE_CAM_BASE_POS.z + cos(_lobby_cam_time * 0.15) * 0.08
		)
		player.global_position = sway_pos
		player.set_look_angles(sway_yaw, sway_pitch)

	if _capture_step >= 0:
		if _capture_menu_dir != "":
			_step_menu_auto_capture(delta)
		elif _capture_sp_dir != "":
			_step_sp_auto_capture(delta)
		else:
			_step_auto_capture(delta)

	if mode == "solo":
		_step_solo_explore(delta)
	elif mode == "online":
		_step_online(delta)

func _step_solo_explore(delta: float) -> void:
	solo_skill_cd = maxf(0.0, solo_skill_cd - delta)
	solo_skill_active = maxf(0.0, solo_skill_active - delta)
	solo_rule_timer -= delta
	if solo_rule_timer <= 0.0:
		solo_rule_timer = 40.0

	# 林素秋在四号楼院落缓缓游荡（演练可见不秒杀，方便用户细看地图）
	if solo_ghost_node != null and _capture_step < 0:
		solo_ghost_angle += delta * 0.28
		solo_ghost_pos = Vector3(cos(solo_ghost_angle) * 6.5, 0.0, -3.5 + sin(solo_ghost_angle) * 2.4)
		solo_ghost_node.position = solo_ghost_pos
		solo_ghost_node.rotation.y = -solo_ghost_angle

	var nearest_ghost_dist := 999.0
	if solo_ghost_node != null:
		nearest_ghost_dist = player.global_position.distance_to(solo_ghost_node.position)
	player.update_ghost_heartbeat(nearest_ghost_dist, delta)

	# 封印交互
	var sealing_prog := -1.0
	var sealing_name := ""
	var sealed_cnt := 0
	var nearest_node: Dictionary = {}
	var nearest_dist := 9999.0
	var holding_e := Input.is_key_pressed(KEY_E) and player.input_enabled

	for s in solo_seals:
		if bool(s["sealed"]):
			sealed_cnt += 1
			continue
		var d := Vector2(player.global_position.x - float(s["x"]), player.global_position.z - float(s["z"])).length()
		if d < nearest_dist:
			nearest_dist = d
			nearest_node = s
		if d <= 3.3 and holding_e:
			s["progress"] = minf(1.0, float(s["progress"]) + delta / 4.2)
			sealing_prog = float(s["progress"])
			sealing_name = String(s["label"])
			if float(s["progress"]) >= 1.0:
				s["sealed"] = true
				sealed_cnt += 1
				player.play_seal_sfx()
				hud.show_toast("已完成朱砂封印：%s！" % sealing_name, 2.8)
			world_builder.update_seal_visual(String(s["id"]), float(s["progress"]), bool(s["sealed"]), false)

	var yy_active := (self_class == "yinyang_eye" and solo_skill_active > 0.05)
	world_builder.apply_supernatural_atmosphere(yy_active, false, solo_mist_ratio, delta)
	var panic := clampf(1.0 - (nearest_ghost_dist / 12.0), 0.0, 1.0)
	hud.set_shader_state(player.pixel_mode, panic * 0.45, 1.0 if yy_active else 0.0, 0.0, 0.0)

	var goal_txt := "所有封印已完成！前往东南 05:55 末班公交站"
	if not nearest_node.is_empty():
		var dir_cn := DistrictMapData.compass_cn(player.global_position.x, player.global_position.z, float(nearest_node["x"]), float(nearest_node["z"]))
		goal_txt = "目标：去 %s·%s (%dm) 长按 E 封印 · 进度 %d/%d" % [
			dir_cn, String(nearest_node["label"]), int(round(nearest_dist)), sealed_cnt, solo_seals.size()
		]

	var ghost_dots := []
	if yy_active and solo_ghost_node != null:
		ghost_dots.append({"x": solo_ghost_node.position.x, "z": solo_ghost_node.position.z})

	hud.update_hud({
		"humans": 1,
		"ghosts": 1,
		"tier": 1,
		"sealed": sealed_cnt,
		"seal_target": solo_seals.size(),
		"goal_text": goal_txt,
		"rule_kind": "NO_FLASHLIGHT",
		"rule_text": "子时三刻禁在供销社门口照手电，违者林素秋循光索命",
		"rule_remaining": solo_rule_timer,
		"is_ghost": false,
		"class_id": self_class,
		"skill_cd": solo_skill_cd,
		"skill_active": solo_skill_active,
		"flashlight_on": player.flashlight_on,
		"sealing_progress": sealing_prog,
		"sealing_label": sealing_name,
		"awaiting_reincarnation": false,
		"radar": {
			"map_size": map_data["map_size"],
			"zones": map_data["zones"],
			"bus_stop": map_data["bus_stop"],
			"seals": solo_seals,
			"ghosts": ghost_dots,
			"teammates": [],
			"self_x": player.global_position.x,
			"self_z": player.global_position.z,
			"self_yaw": player.yaw,
		},
	})

func _step_online(delta: float) -> void:
	_input_timer += delta
	if _input_timer >= 0.05 and net.is_connected_ws and player.input_enabled:
		_input_timer = 0.0
		_input_seq += 1
		var inp := player.get_move_world_input()
		net.send_input(
			_input_seq,
			float(inp["move_x"]),
			float(inp["move_z"]),
			player.yaw,
			player.pitch,
			player.flashlight_on,
			bool(inp["interacting"]),
			bool(inp["sprint"])
		)

	if _latest_snapshot.is_empty():
		return

	var self_st: Dictionary = _latest_snapshot.get("selfState", {})
	var yy_active := (self_role == "human" and self_class == "yinyang_eye" and float(self_st.get("skillActiveSec", 0.0)) > 0.05)
	var blinded := 1.0 if float(self_st.get("blindedSec", 0.0)) > 0.05 else 0.0
	world_builder.apply_supernatural_atmosphere(yy_active, self_role == "ghost", blinded, delta)
	hud.set_shader_state(player.pixel_mode, blinded * 0.7, 1.0 if yy_active else 0.0, 0.0, 0.0)

	var seals: Array = _latest_snapshot.get("sealNodes", [])
	var nearest_node: Dictionary = {}
	var nearest_dist := 9999.0
	var sealing_prog := -1.0
	var sealing_name := ""
	for n in seals:
		if bool(n.get("sealed", false)):
			continue
		var d := Vector2(player.global_position.x - float(n.get("x", 0.0)), player.global_position.z - float(n.get("z", 0.0))).length()
		if d < nearest_dist:
			nearest_dist = d
			nearest_node = n
		if d <= 3.5 and int(n.get("sealingByCount", 0)) > 0:
			sealing_prog = float(n.get("progress", 0.0))
			sealing_name = String(n.get("label", ""))

	var goal_txt := "抓捕所有活人！按 Q 放鬼技"
	if self_role == "human":
		if not nearest_node.is_empty():
			var dir_cn := DistrictMapData.compass_cn(player.global_position.x, player.global_position.z, float(nearest_node.get("x", 0.0)), float(nearest_node.get("z", 0.0)))
			goal_txt = "目标：去 %s·%s (%dm) 长按 E 封印 · 进度 %d/%d" % [
				dir_cn, String(nearest_node.get("label", "")), int(round(nearest_dist)),
				int(_latest_snapshot.get("sealedCount", 0)), int(_latest_snapshot.get("sealTargetCount", 4))
			]
		else:
			goal_txt = "正在搜寻封印点..."

	var rule_d: Variant = _latest_snapshot.get("activeRule", null)
	var r_text := ""
	var r_kind := ""
	var r_rem := 0.0
	if typeof(rule_d) == TYPE_DICTIONARY:
		r_text = String(rule_d.get("ruleText", ""))
		r_kind = String(rule_d.get("ruleKind", ""))
		r_rem = float(rule_d.get("remainingSec", 0.0))

	var teammates := []
	for p in _latest_snapshot.get("players", []):
		if String(p.get("id", "")) != self_id and String(p.get("role", "human")) == "human":
			teammates.append({"x": float(p.get("x", 0.0)), "z": float(p.get("z", 0.0))})

	var ghost_dots := []
	if yy_active or self_role == "ghost":
		for g in _latest_snapshot.get("aiGhosts", []):
			ghost_dots.append({"x": float(g.get("x", 0.0)), "z": float(g.get("z", 0.0))})

	var threat: Dictionary = _latest_snapshot.get("threat", {})
	hud.update_hud({
		"humans": int(_latest_snapshot.get("humanAliveCount", 1)),
		"ghosts": int(_latest_snapshot.get("ghostCount", 0)),
		"tier": int(threat.get("threatTier", 1)),
		"sealed": int(_latest_snapshot.get("sealedCount", 0)),
		"seal_target": int(_latest_snapshot.get("sealTargetCount", 4)),
		"goal_text": goal_txt,
		"rule_kind": r_kind,
		"rule_text": r_text,
		"rule_remaining": r_rem,
		"is_ghost": self_role == "ghost",
		"class_id": self_class,
		"skill_cd": float(self_st.get("skillCooldownSec", 0.0)),
		"skill_active": float(self_st.get("skillActiveSec", 0.0)),
		"flashlight_on": player.flashlight_on,
		"sealing_progress": sealing_prog,
		"sealing_label": sealing_name,
		"awaiting_reincarnation": awaiting_reincarnation,
		"radar": {
			"map_size": map_data["map_size"],
			"zones": map_data["zones"],
			"bus_stop": map_data["bus_stop"],
			"seals": seals,
			"ghosts": ghost_dots,
			"teammates": teammates,
			"self_x": player.global_position.x,
			"self_z": player.global_position.z,
			"self_yaw": player.yaw,
		},
	})

func _step_auto_capture(delta: float) -> void:
	_capture_wait -= delta
	if _capture_wait > 0.0:
		return

	var shots := [
		# 1. 4 号楼院落正面雨夜：红砖多层亮窗 + 404 血红顶窗 + 路灯体积光 + 架空电线 + 封印电表 + 林素秋
		{"file": "godot_01_courtyard_404.png", "pos": Vector3(2.2, 0.05, 9.8), "yaw": 0.16, "pitch": 0.10, "pixel": false, "ghost": Vector3(-3.8, 0.0, -3.2)},
		# 2. 十字路口望向幸福供销社 & 街区远景（展示湿润反光马路、斑马线、挑臂路灯与绿色灯箱招牌）
		{"file": "godot_02_market_street.png", "pos": Vector3(6.5, 0.05, -2.5), "yaw": -0.78, "pitch": 0.05, "pixel": false, "ghost": Vector3(17.5, 0.0, -13.0)},
		# 3. 国营变电站与水塔雨夜（展示高压变压器/电柜 GLB、路灯体积雾丁达尔光束）
		{"file": "godot_03_substation_night.png", "pos": Vector3(-11.5, 0.05, -6.8), "yaw": 0.65, "pitch": 0.08, "pixel": false, "ghost": Vector3(-22.0, 0.0, -15.0)},
		# 4. 同机位按 F2 切 540p《恶魔轮盘》复古像素滤镜对比
		{"file": "godot_04_courtyard_540p_retro.png", "pos": Vector3(2.2, 0.05, 9.8), "yaw": 0.16, "pitch": 0.10, "pixel": true, "ghost": Vector3(-3.8, 0.0, -3.2)},
	]

	if _capture_step >= 100:
		var real_idx := _capture_step - 100
		var shot_info: Dictionary = shots[real_idx]
		var img := get_viewport().get_texture().get_image()
		var out_path := _capture_dir.path_join(String(shot_info["file"]))
		img.save_png(out_path)
		print("[godot-capture] Saved ", out_path)
		_capture_step = real_idx + 1
		_capture_wait = 0.15
		return

	if _capture_step >= shots.size():
		print("[godot-capture] All %d screenshots saved to %s" % [shots.size(), _capture_dir])
		get_tree().quit(0)
		return

	var s: Dictionary = shots[_capture_step]
	player.global_position = s["pos"]
	player.set_look_angles(float(s["yaw"]), float(s["pitch"]))
	player.pixel_mode = bool(s["pixel"])
	if solo_ghost_node != null:
		solo_ghost_node.position = s["ghost"]
		solo_ghost_node.look_at(player.global_position, Vector3.UP)
	_capture_wait = 0.65
	_capture_step += 100

func _compute_yaw_to(from_pos: Vector3, target_pos: Vector3) -> float:
	var dx: float = target_pos.x - from_pos.x
	var dz: float = target_pos.z - from_pos.z
	return atan2(-dx, -dz)

func _step_sp_auto_capture(delta: float) -> void:
	# 6F 实拍等待期间（第 7 帧索引 6 -> step 106）稳住林素秋在 404 血廊视野内并正对玩家
	if _capture_step == 106 and sp_controller.ghost_node != null:
		sp_controller.ghost_node.visible = true
		sp_controller.ghost_node.global_position = Vector3(-0.6, 0.0, -6.5)
		sp_controller.ghost_node.look_at(Vector3(player.global_position.x, 0.0, player.global_position.z), Vector3.UP)
		sp_controller.ghost_node.rotate_y(PI)

	_capture_wait -= delta
	if _capture_wait > 0.0:
		return

	var shots: Array = [
		# 1. 1999 极简标题界面（雨夜四号楼实时运镜）
		{"file": "01_title_minimal.png", "kind": "title", "pixel": false},
		# 2. 1F 筒子主长廊广角：剥落墙皮 + 混凝土顶梁 + 架空管线 + 笼灯定向光斑 + SSR 水洼 + CC0 杂物 + 光学手电光束 + 1F 引导轻语
		{"file": "02_1f_corridor_wide.png", "kind": "1f_wide", "floor": 1, "pos": Vector3(0.45, 0.05, 0.0), "yaw": -1.56, "pitch": -0.04, "pixel": false, "tutorial_step": 0},
		# 3. 1F 走廊杂物与民俗门近景：煤气罐/灭火器/垃圾袋/轮椅/扫帚/梯子 + 墙面渗水贴花 + 民俗春联铁门
		{"file": "03_1f_corridor_clutter_closeup.png", "kind": "1f_clutter", "floor": 1, "pos": Vector3(4.35, 0.05, -0.26), "look_at": Vector3(8.2, 0.85, 0.32), "pitch": -0.11, "pixel": false},
		# 4. 1F 暖光老周传达室引导特写（门已推开！Blender 书桌/台灯 + Poly Haven 万用表/老收音机/挂钟 + 桌沿黄铜钥匙 + 暗廊冷暖对比）
		{"file": "04_1f_duty_office_tutorial.png", "kind": "1f_duty", "floor": 1, "pos": Vector3(-4.55, 0.05, 6.45), "look_at": Vector3(-2.12, 0.86, 5.45), "pitch": -0.15, "pixel": false, "tutorial_step": 1},
		# 5. 1F 规则 3 红灯禁令实战演练（血红走廊氛围 + 顶部无框 Step 3 提示）
		{"file": "05_1f_red_taboo_drill.png", "kind": "1f_red_drill", "floor": 1, "pos": Vector3(0.45, 0.05, 0.0), "yaw": -1.56, "pitch": -0.04, "pixel": false, "tutorial_step": 3},
		# 6. 5F 停灵戏台回归验收（AgX + SSR + 剥落墙皮 + 猩红火盆光影）
		{"file": "06_5f_mourning_hall.png", "kind": "floor", "floor": 5, "pos": Vector3(0.0, 0.05, 3.6), "look_at": Vector3(0.0, 1.35, -1.65), "pitch": -0.04, "pixel": false},
		# 7. 6F 四〇四血廊 + 35 骨林素秋（glide_pursuit）+ 血洼 SSR 倒影
		{"file": "07_6f_404_ghost.png", "kind": "ghost_6f", "floor": 6, "pos": Vector3(-4.8, 0.05, -6.2), "look_at": Vector3(0.0, 1.4, -7.2), "pitch": -0.02, "pixel": false},
		# 8. 1F 走廊按 F2 切 540p Bayer 复古像素滤镜对比
		{"file": "08_1f_540p_retro.png", "kind": "1f_retro", "floor": 1, "pos": Vector3(0.45, 0.05, 0.0), "yaw": -1.56, "pitch": -0.04, "pixel": true},
	]

	if _capture_step >= 100:
		var real_idx: int = _capture_step - 100
		var info: Dictionary = shots[real_idx]
		var img := get_viewport().get_texture().get_image()
		var out_path := _capture_sp_dir.path_join(String(info["file"]))
		img.save_png(out_path)
		print("[godot-sp-capture] Saved ", out_path)
		_capture_step = real_idx + 1
		_capture_wait = 0.20
		return

	if _capture_step >= shots.size():
		print("[godot-sp-capture] All %d SP screenshots saved to %s" % [shots.size(), _capture_sp_dir])
		get_tree().quit(0)
		return

	var s: Dictionary = shots[_capture_step]
	var kind: String = String(s.get("kind", "floor"))
	player.pixel_mode = bool(s.get("pixel", false))

	if kind == "title":
		_return_to_lobby()
		player.pixel_mode = false
		hud.set_shader_state(false, 0.0, 0.0, 0.0, 0.0)
	else:
		var fl: int = int(s["floor"])
		_start_singleplayer_floor(fl)
		player.pixel_mode = bool(s.get("pixel", false))
		var p: Vector3 = s["pos"]
		player.global_position = p
		var yaw_val: float = float(s.get("yaw", 0.0))
		if s.has("look_at"):
			yaw_val = _compute_yaw_to(p, s["look_at"])
		player.set_look_angles(yaw_val, float(s.get("pitch", -0.03)))
		if sp_controller.has_method("debug_set_red_taboo"):
			sp_controller.call("debug_set_red_taboo", 0.0)

		if s.has("tutorial_step") and sp_controller.has_method("debug_set_tutorial_state"):
			sp_controller.call("debug_set_tutorial_state", true, int(s["tutorial_step"]))
		elif sp_controller.has_method("debug_set_tutorial_state"):
			sp_controller.call("debug_set_tutorial_state", false, 0)

		# 截屏期间清除临时漂浮字与对讲机，确保画面纯粹干净
		if sp_controller.lbl_toast != null:
			sp_controller.lbl_toast.visible = false
		if sp_controller.lbl_lock_hint != null:
			sp_controller.lbl_lock_hint.visible = false
		if sp_controller.walkie_box != null:
			sp_controller.walkie_box.visible = false

		if kind == "1f_duty":
			# 推开老周传达室门，展现门外暗廊与室内暖光书桌/杂物/铜钥匙的戏剧冷暖对比
			if sp_builder.doors_by_id.has("door-1f-duty"):
				if not bool(sp_builder.doors_by_id["door-1f-duty"].get("is_open", false)):
					sp_builder.toggle_door("door-1f-duty", Vector3(0.0, 0.0, 3.2))
				# 立即置为全开角度，避免 0.75s 动画未完全打开挡镜头
				var drec: Dictionary = sp_builder.doors_by_id["door-1f-duty"]
				drec["cur_angle"] = float(drec["target_angle"])
				var dpv: Variant = drec.get("pivot", null)
				if dpv is Node3D and is_instance_valid(dpv):
					(dpv as Node3D).rotation.y = float(drec["target_angle"])
		elif kind == "1f_red_drill":
			if sp_controller.has_method("debug_set_red_taboo"):
				sp_controller.call("debug_set_red_taboo", 0.88)
		elif kind == "ghost_6f":
			if sp_controller.ghost_node != null:
				sp_controller.ghost_node.visible = true
				sp_controller.ghost_node.global_position = Vector3(-0.6, 0.0, -6.5)
				sp_controller.ghost_node.look_at(Vector3(p.x, 0.0, p.z), Vector3.UP)
				sp_controller.ghost_node.rotate_y(PI)
				if sp_controller.has_method("_play_ghost_anim"):
					sp_controller.call("_play_ghost_anim", "glide_pursuit", 0.9)

		hud.set_shader_state(player.pixel_mode, _sp_red_panic, 0.0, _sp_darkness_vignette, _sp_flash_white)

	_capture_wait = 0.80
	_capture_step += 100

func _step_menu_auto_capture(delta: float) -> void:
	_capture_wait -= delta
	if _capture_wait > 0.0:
		return

	var shots: Array = [
		{"file": "01_title_new_player.png", "kind": "new_player"},
		{"file": "02_title_veteran_player.png", "kind": "veteran_player"},
		{"file": "03_modal_archive_anomalies.png", "kind": "archive_anomalies"},
		{"file": "04_modal_archive_notes.png", "kind": "archive_notes"},
		{"file": "05_modal_archive_endings.png", "kind": "archive_endings"},
		{"file": "06_modal_settings.png", "kind": "settings"},
		{"file": "07_opening_cinema.png", "kind": "opening_cinema"},
		{"file": "08_multiplayer_panel.png", "kind": "multiplayer"},
		{"file": "09_tape_drawer.png", "kind": "tape_drawer"},
	]

	if _capture_step >= 100:
		var real_idx: int = _capture_step - 100
		var info: Dictionary = shots[real_idx]
		var img := get_viewport().get_texture().get_image()
		var out_path := _capture_menu_dir.path_join(String(info["file"]))
		img.save_png(out_path)
		print("[godot-menu-capture] Saved ", out_path)
		_capture_step = real_idx + 1
		_capture_wait = 0.15
		return

	if _capture_step >= shots.size():
		if FileAccess.file_exists("user://_menu_capture_tmp.cfg"):
			DirAccess.remove_absolute(ProjectSettings.globalize_path("user://_menu_capture_tmp.cfg"))
		print("[godot-menu-capture] All %d menu screenshots saved to %s" % [shots.size(), _capture_menu_dir])
		get_tree().quit(0)
		return

	var s: Dictionary = shots[_capture_step]
	var kind: String = String(s["kind"])
	_apply_lobby_presentation()
	hud.close_archive_modal()
	hud.close_settings_modal()
	hud.close_opening_cinema(false)
	hud.set_multiplayer_open_for_preview(false)
	hud.set_tape_popover_open_for_preview(false)

	match kind:
		"new_player":
			ArchiveStore.reset_archive(true)
			hud.refresh_from_store()
		"veteran_player":
			ArchiveStore.set_tutorial_completed(true)
			ArchiveStore.set_checkpoint_floor(3)
			ArchiveStore.unlock_anomaly("white_couplet")
			ArchiveStore.unlock_anomaly("meter_arc")
			ArchiveStore.unlock_anomaly("red_light")
			ArchiveStore.collect_note(1)
			ArchiveStore.collect_note(2)
			ArchiveStore.unlock_ending("normal", 7)
			hud.refresh_from_store()
		"archive_anomalies":
			hud.open_archive_modal()
			hud.set_archive_tab_for_preview("anomalies")
		"archive_notes":
			hud.open_archive_modal()
			hud.set_archive_tab_for_preview("notes")
		"archive_endings":
			hud.open_archive_modal()
			hud.set_archive_tab_for_preview("endings")
		"settings":
			hud.open_settings_modal()
			hud.set_settings_advanced_open_for_preview(false)
		"opening_cinema":
			hud.open_opening_cinema()
		"multiplayer":
			hud.set_multiplayer_open_for_preview(true)
		"tape_drawer":
			hud.set_tape_popover_open_for_preview(true)

	_capture_wait = 0.50
	_capture_step += 100

class_name PlayerController
extends CharacterBody3D

## 《幸福里 404：夜间抄表守则 / 百鬼夜签》Godot 4.8 第一人称控制器
## 特性：Pointer Lock 自由 360° 环顾 / 真实 5 指陈默手电双臂 + 动作反馈 / 真实阴影体积雾光束手电 /
## 电池低电钨丝闪烁 / 防抖动冲刺体力滞回 / Space 重跺脚 / 真实 .ogg 音频（室内零漏雨声）/ F2 复古像素切换

signal flashlight_toggled(is_on: bool)
signal interact_pressed
signal skill_pressed(target_x: float, target_z: float)
signal pixel_mode_toggled(enabled: bool)
signal reincarnate_key_pressed(class_id: String)
signal stomp_pressed

var eye_pivot: Node3D
var camera: Camera3D
var flashlight: SpotLight3D
var flashlight_spill: SpotLight3D
var fp_bounce_light: OmniLight3D = null
var fp_arms_holder: Node3D
var fp_arms_anim: AnimationPlayer = null
var _fp_lens_anchor: Node3D = null
var _fp_lens_mat: StandardMaterial3D = null
var _fp_hi_loaded: bool = false

var yaw: float = 0.0
var pitch: float = 0.0
var move_speed: float = 4.6
var sprint_mult: float = 1.48
var mouse_sensitivity: float = 0.0022
var invert_y: bool = false
var mouse_deadzone: float = 0.0
var mouse_smoothing: float = 0.0
var mouse_acceleration: float = 0.0
var ambient_enabled: bool = true
var _smooth_dx: float = 0.0
var _smooth_dy: float = 0.0
var _settings_cb: Callable = Callable()

var flashlight_on: bool = true
var input_enabled: bool = false
var is_ghost_role: bool = false
var is_awaiting_reincarnation: bool = false
var pixel_mode: bool = false
var singleplayer_mode: bool = false

# 冲刺体力（带防抖动滞回：耗尽至 0 后需松开 Shift 且回满至 >=28 才可再冲刺）
var sprint_stamina: float = 100.0
var _sprint_exhausted: bool = false
var _shift_released_since_exhausted: bool = true

# 手电电量比例（0.0 ~ 1.0）
var _battery_ratio: float = 1.0
var _outdoor_rain_enabled: bool = true

var _bob_phase: float = 0.0
var _step_accum: float = 0.0
var _heartbeat_accum: float = 0.0
var _shake_amp: float = 0.0
var _stomp_jolt_y: float = 0.0
var _dragging_look: bool = false

# 第一人称双臂程序化后坐力/惯性摇摆/呼吸反馈
var _fp_action_timer: float = 0.0
var _fp_recoil_pos: Vector3 = Vector3.ZERO
var _fp_recoil_rot: Vector3 = Vector3.ZERO
var _sway_x: float = 0.0
var _sway_y: float = 0.0
var _sway_target_x: float = 0.0
var _sway_target_y: float = 0.0
var _breath_time: float = 0.0

# 真实 .ogg 音频播放器（严禁任何手写合成振荡器）
var _sfx_step: AudioStreamPlayer
var _sfx_ui: AudioStreamPlayer
var _sfx_stomp: AudioStreamPlayer
var _sfx_heart: AudioStreamPlayer
var _amb_rain: AudioStreamPlayer
var _step_streams: Array = []
var _stream_click: AudioStream = null
var _stream_stomp: AudioStream = null
var _stream_lub: AudioStream = null
var _stream_dub: AudioStream = null
var _stream_skill: AudioStream = null
var _stream_seal: AudioStream = null
var _heart_phase: bool = false

const AUDIO_ROOT := "res://assets/audio/"
const FLASHLIGHT_PROJECTOR_PATH := "res://assets/textures/flashlight_projector.png"
const BASE_MOUSE_SENSITIVITY := 0.0022
const FLASHLIGHT_BASE_ENERGY := 31.0
const FLASHLIGHT_BASE_COLOR := Color(1.0, 0.92, 0.78)
const FLASHLIGHT_SPILL_BASE_ENERGY := 1.45
const FLASHLIGHT_SPILL_BASE_COLOR := Color(0.88, 0.85, 0.76)
const FP_BOUNCE_ON_ENERGY := 0.14
const FP_BOUNCE_OFF_ENERGY := 0.04
const FP_BOUNCE_ON_COLOR := Color(0.96, 0.91, 0.84)
const FP_BOUNCE_OFF_COLOR := Color(0.78, 0.84, 0.92)
const FP_ARMS_HI_PATH := "res://assets/models/char_chenmo_fp_arms_hi.glb"
const FP_ARMS_FALLBACK_PATH := "res://assets/models/char_chenmo_fp_arms.glb"
const FP_ARMS_BASE_POS := Vector3(0.0, -0.02, -0.04)

func _ready() -> void:
	var col := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.36
	cap.height = 1.72
	col.shape = cap
	col.position.y = 0.86
	add_child(col)

	eye_pivot = Node3D.new()
	eye_pivot.name = "EyePivot"
	eye_pivot.position = Vector3(0.0, 1.62, 0.0)
	add_child(eye_pivot)

	camera = Camera3D.new()
	camera.name = "FirstPersonCamera"
	camera.fov = 72.0
	camera.near = 0.08
	camera.far = 160.0
	camera.current = true
	eye_pivot.add_child(camera)

	# 真实阴影强力光学投影手电（主光束 + 外圈柔和漫反射补光，还原《港诡实录 / 甜蜜家园》双锥手电质感）
	flashlight = SpotLight3D.new()
	flashlight.name = "FlashlightSpot"
	flashlight.light_color = FLASHLIGHT_BASE_COLOR
	flashlight.light_energy = FLASHLIGHT_BASE_ENERGY
	flashlight.spot_range = 30.0
	flashlight.spot_attenuation = 1.02
	flashlight.spot_angle = 29.0
	flashlight.spot_angle_attenuation = 0.55
	flashlight.light_volumetric_fog_energy = 3.2
	flashlight.shadow_enabled = true
	flashlight.shadow_bias = 0.025
	flashlight.position = Vector3(0.18, -0.11, -0.42)
	var proj_tex := _load_flashlight_projector()
	if proj_tex != null:
		flashlight.light_projector = proj_tex
	camera.add_child(flashlight)

	flashlight_spill = SpotLight3D.new()
	flashlight_spill.name = "FlashlightSpillSpot"
	flashlight_spill.light_color = FLASHLIGHT_SPILL_BASE_COLOR
	flashlight_spill.light_energy = FLASHLIGHT_SPILL_BASE_ENERGY
	flashlight_spill.spot_range = 10.5
	flashlight_spill.spot_attenuation = 1.5
	flashlight_spill.spot_angle = 48.0
	flashlight_spill.spot_angle_attenuation = 1.15
	flashlight_spill.light_volumetric_fog_energy = 0.35
	flashlight_spill.shadow_enabled = false
	flashlight_spill.position = Vector3(0.18, -0.11, -0.44)
	camera.add_child(flashlight_spill)

	# 仅作用于第一人称手部/夹板（Visual Layer 2）的柔光环境回弹补光：
	# 零泄漏到走廊墙面/地面（light_cull_mask=2），彻底消除背光死黑剪影同时保持画面恐怖暗调
	fp_bounce_light = OmniLight3D.new()
	fp_bounce_light.name = "FpViewmodelBounceLight"
	fp_bounce_light.light_cull_mask = 2
	fp_bounce_light.position = Vector3(0.0, 0.14, -0.05)
	fp_bounce_light.omni_range = 1.25
	fp_bounce_light.omni_attenuation = 1.8
	fp_bounce_light.shadow_enabled = false
	fp_bounce_light.light_volumetric_fog_energy = 0.0
	fp_bounce_light.light_color = FP_BOUNCE_ON_COLOR
	fp_bounce_light.light_energy = FP_BOUNCE_ON_ENERGY
	camera.add_child(fp_bounce_light)

	# 挂载陈默第一人称 5 指铁壳手电双臂 + 木夹板（100% 保留 Blender GLB）
	fp_arms_holder = Node3D.new()
	fp_arms_holder.name = "FpArmsHolder"
	fp_arms_holder.position = FP_ARMS_BASE_POS
	camera.add_child(fp_arms_holder)
	_load_fp_arms()

	_setup_real_audio()
	_settings_cb = Callable(self, "apply_user_settings")
	apply_user_settings(ArchiveStore.get_settings())
	ArchiveStore.subscribe_settings(_settings_cb)

func _exit_tree() -> void:
	if _settings_cb.is_valid():
		ArchiveStore.unsubscribe_settings(_settings_cb)

func _load_flashlight_projector() -> Texture2D:
	if ResourceLoader.exists(FLASHLIGHT_PROJECTOR_PATH):
		var res: Resource = load(FLASHLIGHT_PROJECTOR_PATH)
		if res is Texture2D:
			return res as Texture2D
	var abs_path: String = ProjectSettings.globalize_path(FLASHLIGHT_PROJECTOR_PATH)
	if FileAccess.file_exists(abs_path):
		var img := Image.load_from_file(abs_path)
		if img != null and not img.is_empty():
			img.generate_mipmaps()
			return ImageTexture.create_from_image(img)
	return null

func _load_fp_arms() -> void:
	var path := FP_ARMS_HI_PATH if ResourceLoader.exists(FP_ARMS_HI_PATH) else FP_ARMS_FALLBACK_PATH
	if not ResourceLoader.exists(path):
		return
	_fp_hi_loaded = (path == FP_ARMS_HI_PATH)
	_fp_lens_anchor = null
	_fp_lens_mat = null
	var scene: Resource = load(path)
	if scene is PackedScene:
		var inst: Node = (scene as PackedScene).instantiate()
		fp_arms_holder.add_child(inst)
		# 关闭第一人称手部阴影防近距自阴影伪影，保留高模皮肤/布料/2K手电真实 PBR 贴图
		_disable_shadows_recursive(inst)
		_refine_fp_arms_materials_recursive(inst, _fp_hi_loaded)
		_fp_lens_anchor = _find_node3d_by_name(inst, "flashlight_lens_anchor")
		if _fp_hi_loaded:
			# 初始对齐老式提灯前玻璃镜头（含 4cm 前偏置彻底规避近距自阴影伪影）
			flashlight.position = Vector3(0.16, -0.18, -0.56)
			if flashlight_spill != null:
				flashlight_spill.position = Vector3(0.16, -0.18, -0.58)
		fp_arms_anim = _find_animation_player(inst)
		if fp_arms_anim != null:
			for loop_clip in ["idle", "walk", "run"]:
				if fp_arms_anim.has_animation(loop_clip):
					var a_res: Animation = fp_arms_anim.get_animation(loop_clip)
					if a_res != null:
						a_res.loop_mode = Animation.LOOP_LINEAR
			if fp_arms_anim.has_animation("idle"):
				fp_arms_anim.play("idle")

func _refine_fp_arms_materials_recursive(node: Node, is_hi_viewmodel: bool = false) -> void:
	if node is MeshInstance3D:
		var mi := node as MeshInstance3D
		if mi.mesh != null:
			var n_low := mi.name.to_lower()
			for si in range(mi.mesh.get_surface_count()):
				var raw_mat: Material = mi.get_active_material(si)
				if raw_mat is StandardMaterial3D:
					var mat: StandardMaterial3D = (raw_mat as StandardMaterial3D).duplicate() as StandardMaterial3D
					var m_low := mat.resource_name.to_lower()
					if is_hi_viewmodel:
						if m_low.contains("vintageflashlight_glass"):
							# Poly Haven 2K 手电玻璃镜片：保留透明折射与灰尘贴图，叠加可控暖钨丝微辉光
							mat.emission_enabled = true
							mat.emission = Color(1.0, 0.87, 0.64)
							mat.emission_energy_multiplier = 0.48
							_fp_lens_mat = mat
						elif m_low.contains("vintageflashlight") or n_low.contains("flashlight"):
							# Poly Haven 2K 扫描烤漆提灯：100% 保留原始 2K Albedo/Normal/ARM 金属粗糙度贴图！
							mat.albedo_color = mat.albedo_color * Color(0.92, 0.90, 0.88)
						elif m_low.contains("hi_skin") or m_low.contains("skin"):
							# MPFB2 2K 真实人体手部皮肤：完整保留 Cycles 烘焙指缝/指节 AO、皮肤 ORM 粗糙度贴图与微褶皱法线
							mat.metallic = 0.0
							if mat.roughness_texture != null:
								mat.roughness = 1.0
							else:
								mat.roughness = 0.68
							mat.metallic_specular = 0.22
							mat.subsurf_scatter_enabled = true
							mat.subsurf_scatter_strength = 0.12
							mat.subsurf_scatter_skin_mode = true
							mat.albedo_color = mat.albedo_color * Color(0.90, 0.87, 0.84)
						elif m_low.contains("hi_sleeve") or m_low.contains("cloth") or n_low.contains("sleeve"):
							# 1999 供电所深藏蓝棉斜纹修身袖口：完整保留 2K 织物漫反射与强化褶皱法线贴图
							mat.metallic = 0.0
							mat.roughness = maxf(mat.roughness, 0.88)
							mat.metallic_specular = 0.16
							if mat.normal_enabled:
								mat.normal_scale = 1.15
							mat.albedo_color = mat.albedo_color * Color(0.96, 0.96, 0.98)
						elif m_low.contains("clipboard_clip"):
							# 夹板金属弹簧夹：拉丝冷钢
							mat.metallic = clampf(mat.metallic, 0.76, 0.84)
							mat.roughness = 0.38
						elif m_low.contains("clipboard") or n_low.contains("clipboard"):
							# 1999 木夹板与《夜间抄表与巡楼守则》泛黄纸面：哑光防顶灯过曝反白
							mat.metallic = 0.0
							mat.roughness = 0.90
							mat.metallic_specular = 0.14
							mat.albedo_color = mat.albedo_color * Color(0.84, 0.81, 0.76)
					else:
						if m_low.contains("metal") or n_low.contains("flashlight"):
							# 旧版回退：老式烤漆铁壳手电（roughness ~ 0.42）
							mat.metallic = clampf(mat.metallic, 0.72, 0.84)
							mat.roughness = 0.42
							mat.albedo_color = mat.albedo_color * Color(0.84, 0.84, 0.82)
						elif m_low.contains("skin"):
							mat.metallic = 0.0
							mat.roughness = 0.86
							mat.metallic_specular = 0.14
							mat.albedo_color = mat.albedo_color * Color(0.66, 0.60, 0.54)
						elif m_low.contains("prop") or n_low.contains("clipboard"):
							mat.metallic = 0.0
							mat.roughness = 0.90
							mat.metallic_specular = 0.14
							mat.albedo_color = mat.albedo_color * Color(0.74, 0.71, 0.65)
						elif m_low.contains("cloth"):
							mat.metallic = 0.0
							mat.roughness = maxf(mat.roughness, 0.90)
							mat.metallic_specular = 0.12
							mat.albedo_color = mat.albedo_color * Color(0.84, 0.83, 0.80)
						else:
							mat.metallic = 0.0
							mat.roughness = maxf(mat.roughness, 0.86)
							mat.metallic_specular = 0.14
							mat.albedo_color = mat.albedo_color * Color(0.70, 0.65, 0.59)
					mi.set_surface_override_material(si, mat)
	for c in node.get_children():
		_refine_fp_arms_materials_recursive(c, is_hi_viewmodel)

func _find_node3d_by_name(node: Node, target_name: String) -> Node3D:
	if node is Node3D and node.name == target_name:
		return node as Node3D
	for c in node.get_children():
		var found := _find_node3d_by_name(c, target_name)
		if found != null:
			return found
	return null

func _disable_shadows_recursive(node: Node) -> void:
	if node is GeometryInstance3D:
		node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	if node is MeshInstance3D:
		# 第一人称手部/道具同时挂载在 Layer 1（世界灯光）与 Layer 2（专属柔和回弹补光）
		(node as MeshInstance3D).layers = 3
	for c in node.get_children():
		_disable_shadows_recursive(c)

func _find_animation_player(node: Node) -> AnimationPlayer:
	if node is AnimationPlayer:
		return node
	for c in node.get_children():
		var found := _find_animation_player(c)
		if found != null:
			return found
	return null

func _load_ogg(rel_path: String) -> AudioStream:
	var full := AUDIO_ROOT + rel_path
	if ResourceLoader.exists(full):
		var s := load(full)
		if s is AudioStream:
			return s
	return null

func _setup_real_audio() -> void:
	_sfx_step = AudioStreamPlayer.new()
	_sfx_step.volume_db = -8.0
	add_child(_sfx_step)

	_sfx_ui = AudioStreamPlayer.new()
	_sfx_ui.volume_db = -4.0
	add_child(_sfx_ui)

	_sfx_stomp = AudioStreamPlayer.new()
	_sfx_stomp.volume_db = -2.5
	add_child(_sfx_stomp)

	_sfx_heart = AudioStreamPlayer.new()
	_sfx_heart.volume_db = -6.0
	add_child(_sfx_heart)

	_amb_rain = AudioStreamPlayer.new()
	_amb_rain.volume_db = -14.0
	add_child(_amb_rain)

	for fname in ["sfx/footstep_concrete.ogg", "sfx/footstep_damp.ogg", "sfx/footstep_creak.ogg"]:
		var st := _load_ogg(fname)
		if st != null:
			_step_streams.append(st)

	_stream_click = _load_ogg("sfx/flashlight_click.ogg")
	_stream_stomp = _load_ogg("sfx/stomp_heavy.ogg")
	_stream_lub = _load_ogg("sfx/heartbeat_lub.ogg")
	_stream_dub = _load_ogg("sfx/heartbeat_dub.ogg")
	_stream_skill = _load_ogg("sfx/horror_sub_impact.ogg")
	_stream_seal = _load_ogg("sfx/breaker_throw.ogg")

	var rain_loop := _load_ogg("f3_courtyard_rain_loop.ogg")
	if rain_loop != null:
		if rain_loop is AudioStreamOggVorbis:
			rain_loop.loop = true
		_amb_rain.stream = rain_loop
		if _outdoor_rain_enabled:
			_amb_rain.play()

func set_outdoor_rain_enabled(enabled: bool) -> void:
	_outdoor_rain_enabled = enabled
	if _amb_rain == null:
		return
	if enabled and ambient_enabled:
		if _amb_rain.stream != null and not _amb_rain.playing:
			_amb_rain.play()
	else:
		if _amb_rain.playing:
			_amb_rain.stop()

func set_ambient_enabled(enabled: bool) -> void:
	ambient_enabled = enabled
	set_outdoor_rain_enabled(_outdoor_rain_enabled)

func set_fov(deg: float) -> void:
	if camera != null:
		camera.fov = clampf(deg, 60.0, 95.0)

func set_invert_y(val: bool) -> void:
	invert_y = val

func apply_settings(s: Dictionary) -> void:
	apply_user_settings(s)

func apply_user_settings(s: Dictionary) -> void:
	if s.is_empty():
		return
	if s.has("fov"):
		set_fov(float(s["fov"]))
	if s.has("mouse_sensitivity"):
		set_mouse_sensitivity(float(s["mouse_sensitivity"]))
	if s.has("invert_y"):
		set_invert_y(bool(s["invert_y"]))
	if s.has("mouse_deadzone"):
		mouse_deadzone = clampf(float(s["mouse_deadzone"]), 0.0, 4.0)
	if s.has("mouse_smoothing"):
		mouse_smoothing = clampf(float(s["mouse_smoothing"]), 0.0, 0.9)
	if s.has("mouse_acceleration"):
		mouse_acceleration = clampf(float(s["mouse_acceleration"]), 0.0, 1.0)
	if s.has("pixel_mode"):
		pixel_mode = bool(s["pixel_mode"])
	if s.has("ambient_enabled"):
		set_ambient_enabled(bool(s["ambient_enabled"]))
	var is_muted: bool = bool(s.get("muted", false))
	var vol_lin: float = float(s.get("master_volume", 0.75))
	if is_muted or vol_lin <= 0.001:
		AudioServer.set_bus_mute(0, true)
	else:
		set_master_volume_linear(vol_lin)

func set_flashlight_battery_ratio(ratio: float) -> void:
	_battery_ratio = clampf(ratio, 0.0, 1.0)
	if flashlight == null:
		return
	if _battery_ratio <= 0.001:
		flashlight.visible = false
		flashlight.light_energy = 0.0
		if flashlight_spill != null:
			flashlight_spill.visible = false
			flashlight_spill.light_energy = 0.0
	else:
		var vis := flashlight_on and not is_ghost_role
		flashlight.visible = vis
		if flashlight_spill != null:
			flashlight_spill.visible = vis

func play_fp_action(action_name: String) -> void:
	var clip_dur: float = 0.35
	if fp_arms_anim != null and fp_arms_anim.has_animation(action_name):
		fp_arms_anim.play(action_name, 0.08)
		var anim_res: Animation = fp_arms_anim.get_animation(action_name)
		if anim_res != null:
			clip_dur = clampf(anim_res.length, 0.25, 0.85)

	match action_name:
		"knock":
			_fp_recoil_pos = Vector3(-0.015, 0.025, -0.075)
			_fp_recoil_rot = Vector3(0.16, 0.0, -0.10)
			_fp_action_timer = maxf(_fp_action_timer, maxf(clip_dur, 0.46))
		"sign":
			_fp_recoil_pos = Vector3(-0.028, 0.048, -0.045)
			_fp_recoil_rot = Vector3(0.14, 0.05, 0.12)
			_fp_action_timer = maxf(_fp_action_timer, maxf(clip_dur, 0.55))
		"pull_breaker":
			_fp_recoil_pos = Vector3(0.012, -0.068, -0.055)
			_fp_recoil_rot = Vector3(-0.24, 0.0, -0.08)
			_fp_action_timer = maxf(_fp_action_timer, maxf(clip_dur, 0.58))
		"flashlight_on":
			_fp_recoil_pos = Vector3(0.012, 0.020, -0.024)
			_fp_recoil_rot = Vector3(0.07, 0.0, 0.11)
			_fp_action_timer = maxf(_fp_action_timer, maxf(clip_dur, 0.28))
		"stomp":
			_fp_recoil_pos = Vector3(0.0, -0.058, 0.018)
			_fp_recoil_rot = Vector3(-0.15, 0.0, 0.0)
			_fp_action_timer = maxf(_fp_action_timer, 0.36)
		_:
			_fp_recoil_pos = Vector3(0.0, -0.018, -0.032)
			_fp_recoil_rot = Vector3(0.06, 0.0, 0.0)
			_fp_action_timer = maxf(_fp_action_timer, 0.30)

func set_mouse_sensitivity(val: float) -> void:
	# 兼容两种传参：0.5..2.0 倍率滑块 或 原始弧度灵敏度 (<=0.05)
	if val > 0.05:
		mouse_sensitivity = BASE_MOUSE_SENSITIVITY * clampf(val, 0.2, 4.0)
	else:
		mouse_sensitivity = clampf(val, 0.0003, 0.02)

func set_master_volume_linear(linear: float) -> void:
	var clamped: float = clampf(linear, 0.001, 1.5)
	AudioServer.set_bus_volume_db(0, linear_to_db(clamped))
	AudioServer.set_bus_mute(0, linear <= 0.001)

func reset_movement_state() -> void:
	sprint_stamina = 100.0
	_sprint_exhausted = false
	_shift_released_since_exhausted = true
	_battery_ratio = 1.0
	_stomp_jolt_y = 0.0
	_shake_amp = 0.0
	_fp_action_timer = 0.0
	_fp_recoil_pos = Vector3.ZERO
	_fp_recoil_rot = Vector3.ZERO
	_sway_x = 0.0
	_sway_y = 0.0
	_sway_target_x = 0.0
	_sway_target_y = 0.0
	if camera != null:
		camera.position = Vector3.ZERO
		camera.rotation.z = 0.0
	if flashlight != null:
		flashlight.rotation = Vector3.ZERO
	if flashlight_spill != null:
		flashlight_spill.rotation = Vector3.ZERO
	if fp_arms_holder != null:
		fp_arms_holder.position = FP_ARMS_BASE_POS
		fp_arms_holder.rotation = Vector3.ZERO

func set_role_visuals(ghost_role: bool, awaiting_reincarnation: bool) -> void:
	is_ghost_role = ghost_role
	is_awaiting_reincarnation = awaiting_reincarnation
	fp_arms_holder.visible = not ghost_role
	if fp_bounce_light != null:
		fp_bounce_light.visible = not ghost_role
	var beam_vis := flashlight_on and (not ghost_role) and (_battery_ratio > 0.001)
	flashlight.visible = beam_vis
	if flashlight_spill != null:
		flashlight_spill.visible = beam_vis
	move_speed = 5.4 if ghost_role else 4.6

func set_look_angles(new_yaw: float, new_pitch: float) -> void:
	yaw = new_yaw
	pitch = clampf(new_pitch, -1.36, 1.36)
	rotation.y = yaw
	eye_pivot.rotation.x = pitch

func trigger_shake(amount: float) -> void:
	_shake_amp = maxf(_shake_amp, clampf(amount, 0.0, 0.35))

func play_seal_sfx() -> void:
	if _stream_seal != null:
		_sfx_ui.stream = _stream_seal
		_sfx_ui.play()

func update_ghost_heartbeat(nearest_ghost_dist: float, delta: float) -> void:
	if is_ghost_role or nearest_ghost_dist > 16.0:
		return
	var intensity := clampf(1.0 - (nearest_ghost_dist / 16.0), 0.0, 1.0)
	var interval := lerpf(0.95, 0.36, intensity)
	_heartbeat_accum += delta
	if _heartbeat_accum >= interval:
		_heartbeat_accum = 0.0
		_heart_phase = not _heart_phase
		var st := _stream_lub if _heart_phase else _stream_dub
		if st != null:
			_sfx_heart.stream = st
			_sfx_heart.volume_db = lerpf(-18.0, -2.0, intensity)
			_sfx_heart.play()

func update_heartbeat_bpm(bpm: float, stress_intensity: float, delta: float) -> void:
	if is_ghost_role or stress_intensity <= 0.05 or bpm < 82.0:
		return
	var beat_sec := clampf(60.0 / clampf(bpm, 64.0, 168.0), 0.34, 0.94)
	var interval := beat_sec * (0.34 if _heart_phase else 0.66)
	_heartbeat_accum += delta
	if _heartbeat_accum >= interval:
		_heartbeat_accum = 0.0
		_heart_phase = not _heart_phase
		var st := _stream_lub if _heart_phase else _stream_dub
		if st != null:
			_sfx_heart.stream = st
			_sfx_heart.volume_db = lerpf(-22.0, -2.5, clampf(stress_intensity, 0.0, 1.0))
			_sfx_heart.play()

func get_move_world_input() -> Dictionary:
	var local_x := 0.0
	var local_z := 0.0
	if input_enabled:
		if Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT):
			local_x -= 1.0
		if Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT):
			local_x += 1.0
		if Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP):
			local_z -= 1.0
		if Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN):
			local_z += 1.0
	var v := Vector2(local_x, local_z)
	if v.length() > 1.0:
		v = v.normalized()
	# 按当前 yaw 转为世界 XZ 方向（yaw=0 时 -Z 朝北）
	var fwd := Vector2(-sin(yaw), -cos(yaw))
	var right := Vector2(cos(yaw), -sin(yaw))
	var world := right * v.x + fwd * (-v.y)
	var wants_sprint := input_enabled and Input.is_key_pressed(KEY_SHIFT) and (not _sprint_exhausted) and sprint_stamina > 0.0
	return {
		"move_x": world.x,
		"move_z": world.y,
		"sprint": wants_sprint,
		"interacting": input_enabled and Input.is_key_pressed(KEY_E),
		"moving": v.length() > 0.05,
	}

func _unhandled_input(event: InputEvent) -> void:
	if not input_enabled:
		return

	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			if Input.mouse_mode != Input.MOUSE_MODE_CAPTURED:
				Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
			_dragging_look = true
		else:
			_dragging_look = false
	elif event is InputEventMouseMotion:
		if Input.mouse_mode == Input.MOUSE_MODE_CAPTURED or _dragging_look:
			var rel: Vector2 = event.relative
			var rel_len: float = rel.length()
			if mouse_deadzone > 0.01 and rel_len <= mouse_deadzone:
				return
			if mouse_deadzone > 0.01 and rel_len > mouse_deadzone:
				rel = rel.normalized() * (rel_len - mouse_deadzone)
			var accel_gain: float = 1.0
			if mouse_acceleration > 0.001:
				accel_gain = 1.0 + clampf(rel.length() / 42.0, 0.0, 1.8) * mouse_acceleration
			var dx: float = rel.x * accel_gain
			var dy: float = rel.y * accel_gain
			if mouse_smoothing > 0.001:
				var keep: float = clampf(mouse_smoothing, 0.0, 0.9)
				_smooth_dx = lerpf(dx, _smooth_dx, keep)
				_smooth_dy = lerpf(dy, _smooth_dy, keep)
				dx = _smooth_dx
				dy = _smooth_dy
			var pitch_sign: float = 1.0 if invert_y else -1.0
			yaw -= dx * mouse_sensitivity
			pitch = clampf(pitch + dy * mouse_sensitivity * pitch_sign, -1.36, 1.36)
			rotation.y = yaw
			eye_pivot.rotation.x = pitch
			# 惯性手部与手电随动滞后（营造厚重真实的写实第一人称手感）
			_sway_target_x = clampf(_sway_target_x - dx * 0.00055, -0.038, 0.038)
			_sway_target_y = clampf(_sway_target_y + dy * 0.00045 * (-pitch_sign), -0.028, 0.028)
	elif event is InputEventKey and event.pressed and not event.echo:
		match event.keycode:
			KEY_ESCAPE:
				Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
			KEY_F:
				if _battery_ratio <= 0.001:
					flashlight_on = false
					flashlight.visible = false
					if flashlight_spill != null:
						flashlight_spill.visible = false
					if _stream_click != null:
						_sfx_ui.stream = _stream_click
						_sfx_ui.play()
					flashlight_toggled.emit(false)
				else:
					flashlight_on = not flashlight_on
					var beam_vis := flashlight_on and not is_ghost_role
					flashlight.visible = beam_vis
					if flashlight_spill != null:
						flashlight_spill.visible = beam_vis
					if _stream_click != null:
						_sfx_ui.stream = _stream_click
						_sfx_ui.play()
					if flashlight_on:
						play_fp_action("flashlight_on")
					flashlight_toggled.emit(flashlight_on)
			KEY_SPACE:
				if _stream_stomp != null:
					_sfx_stomp.stream = _stream_stomp
					_sfx_stomp.play()
				_stomp_jolt_y = -0.14
				trigger_shake(0.11)
				play_fp_action("stomp")
				stomp_pressed.emit()
			KEY_E:
				interact_pressed.emit()
			KEY_Q:
				if not singleplayer_mode:
					var tx := global_position.x - sin(yaw) * 4.5
					var tz := global_position.z - cos(yaw) * 4.5
					if _stream_skill != null:
						_sfx_ui.stream = _stream_skill
						_sfx_ui.play()
					trigger_shake(0.18)
					skill_pressed.emit(tx, tz)
			KEY_F2:
				pixel_mode = not pixel_mode
				pixel_mode_toggled.emit(pixel_mode)
			KEY_1, KEY_2, KEY_3, KEY_4:
				if is_awaiting_reincarnation:
					var idx: int = int(event.keycode) - int(KEY_1)
					if idx >= 0 and idx < DistrictMapData.GHOST_CLASSES.size():
						reincarnate_key_pressed.emit(String(DistrictMapData.GHOST_CLASSES[idx]["id"]))

func _update_flashlight_feel() -> void:
	if flashlight == null:
		return
	if is_ghost_role:
		flashlight.visible = false
		if flashlight_spill != null:
			flashlight_spill.visible = false
		if fp_bounce_light != null:
			fp_bounce_light.visible = false
		if _fp_lens_mat != null:
			_fp_lens_mat.emission_energy_multiplier = 0.0
		return
	if not flashlight_on or _battery_ratio <= 0.001:
		flashlight.visible = false
		if flashlight_spill != null:
			flashlight_spill.visible = false
		if fp_bounce_light != null:
			fp_bounce_light.visible = true
			fp_bounce_light.light_energy = FP_BOUNCE_OFF_ENERGY
			fp_bounce_light.light_color = FP_BOUNCE_OFF_COLOR
		if _fp_lens_mat != null:
			_fp_lens_mat.emission_energy_multiplier = 0.0
		return
	flashlight.visible = true
	if flashlight_spill != null:
		flashlight_spill.visible = true
	if _battery_ratio >= 0.22:
		flashlight.light_energy = FLASHLIGHT_BASE_ENERGY
		flashlight.light_color = FLASHLIGHT_BASE_COLOR
		if flashlight_spill != null:
			flashlight_spill.light_energy = FLASHLIGHT_SPILL_BASE_ENERGY
			flashlight_spill.light_color = FLASHLIGHT_SPILL_BASE_COLOR
		if fp_bounce_light != null:
			fp_bounce_light.visible = true
			fp_bounce_light.light_energy = FP_BOUNCE_ON_ENERGY
			fp_bounce_light.light_color = FP_BOUNCE_ON_COLOR
		if _fp_lens_mat != null:
			_fp_lens_mat.emission = Color(1.0, 0.87, 0.64)
			_fp_lens_mat.emission_energy_multiplier = 0.48
		return
	# 低电量 (<22%)：主光束与漫反射补光同步变暗 + 真实老式钨丝微闪 + 偏暖橘色电压跌落
	var t := clampf(_battery_ratio / 0.22, 0.0, 1.0)
	var base_e := lerpf(5.0, FLASHLIGHT_BASE_ENERGY, pow(t, 0.75))
	var now := Time.get_ticks_msec() * 0.001
	var wave := sin(now * 27.0) * 0.5 + sin(now * 61.3 + 1.4) * 0.35 + sin(now * 113.7) * 0.15
	var flicker_depth := lerpf(0.72, 0.14, t)
	var dip := 0.24 if (wave < -0.58 and t < 0.65) else 1.0
	var final_e := maxf(0.45, base_e * (1.0 - flicker_depth * maxf(0.0, -wave)) * dip)
	var scale_ratio := clampf(final_e / FLASHLIGHT_BASE_ENERGY, 0.0, 1.0)
	flashlight.light_energy = final_e
	flashlight.light_color = Color(1.0, lerpf(0.68, FLASHLIGHT_BASE_COLOR.g, t), lerpf(0.38, FLASHLIGHT_BASE_COLOR.b, t))
	if flashlight_spill != null:
		flashlight_spill.light_energy = FLASHLIGHT_SPILL_BASE_ENERGY * scale_ratio
		flashlight_spill.light_color = FLASHLIGHT_SPILL_BASE_COLOR.lerp(Color(0.95, 0.58, 0.30), 1.0 - t)
	if fp_bounce_light != null:
		fp_bounce_light.visible = true
		fp_bounce_light.light_energy = lerpf(FP_BOUNCE_OFF_ENERGY, FP_BOUNCE_ON_ENERGY, scale_ratio)
		fp_bounce_light.light_color = FP_BOUNCE_ON_COLOR.lerp(Color(0.98, 0.68, 0.40), 1.0 - t)
	if _fp_lens_mat != null:
		var lens_ratio := clampf(scale_ratio, 0.05, 1.0)
		_fp_lens_mat.emission = Color(1.0, lerpf(0.62, 0.87, t), lerpf(0.32, 0.64, t))
		_fp_lens_mat.emission_energy_multiplier = 0.48 * lens_ratio

func _physics_process(delta: float) -> void:
	# 冲刺体力滞回状态机
	var shift_held := input_enabled and Input.is_key_pressed(KEY_SHIFT)
	if _sprint_exhausted:
		if not shift_held:
			_shift_released_since_exhausted = true
		if _shift_released_since_exhausted and sprint_stamina >= 28.0:
			_sprint_exhausted = false

	var inp := get_move_world_input()
	var is_moving := bool(inp["moving"])
	var is_sprinting := shift_held and is_moving and (not _sprint_exhausted) and sprint_stamina > 0.0
	if is_sprinting:
		sprint_stamina = maxf(0.0, sprint_stamina - 22.0 * delta)
		if sprint_stamina <= 0.0:
			_sprint_exhausted = true
			_shift_released_since_exhausted = false
			is_sprinting = false
	else:
		sprint_stamina = minf(100.0, sprint_stamina + 16.0 * delta)

	var spd := move_speed * (sprint_mult if is_sprinting else 1.0)
	velocity.x = float(inp["move_x"]) * spd
	velocity.z = float(inp["move_z"]) * spd
	if not is_on_floor():
		velocity.y -= 18.0 * delta
	else:
		velocity.y = 0.0
	move_and_slide()
	global_position.y = maxf(0.0, global_position.y)

	# 步伐头部微起伏 + 真实 .ogg 脚步节奏
	var horiz_spd := Vector2(velocity.x, velocity.z).length()
	if _fp_action_timer > 0.0:
		_fp_action_timer = maxf(0.0, _fp_action_timer - delta)

	if horiz_spd > 0.35:
		var freq := 10.5 if is_sprinting else 7.2
		_bob_phase += delta * freq
		var bob_y := sin(_bob_phase) * (0.048 if is_sprinting else 0.028)
		var bob_x := cos(_bob_phase * 0.5) * 0.018
		eye_pivot.position = Vector3(bob_x, 1.62 + bob_y, 0.0)
		_step_accum += delta * (1.55 if is_sprinting else 1.0)
		if _step_accum >= 0.46 and _step_streams.size() > 0:
			_step_accum = 0.0
			_sfx_step.stream = _step_streams[randi() % _step_streams.size()]
			_sfx_step.pitch_scale = randf_range(0.92, 1.08)
			_sfx_step.play()
		if fp_arms_anim != null and _fp_action_timer <= 0.0:
			var target_anim := "run" if is_sprinting else "walk"
			if fp_arms_anim.has_animation(target_anim) and fp_arms_anim.current_animation != target_anim:
				fp_arms_anim.play(target_anim, 0.15)
	else:
		eye_pivot.position = eye_pivot.position.lerp(Vector3(0.0, 1.62, 0.0), clampf(delta * 8.0, 0.0, 1.0))
		if fp_arms_anim != null and _fp_action_timer <= 0.0 and fp_arms_anim.has_animation("idle") and fp_arms_anim.current_animation != "idle":
			fp_arms_anim.play("idle", 0.2)

	# 第一人称手部程序化动作回弹 + 鼠标视角惯性摇摆 + 自然呼吸微晃
	var damp := clampf(delta * 10.0, 0.0, 1.0)
	_fp_recoil_pos = _fp_recoil_pos.lerp(Vector3.ZERO, damp)
	_fp_recoil_rot = _fp_recoil_rot.lerp(Vector3.ZERO, damp)
	_sway_target_x = lerpf(_sway_target_x, 0.0, clampf(delta * 8.5, 0.0, 1.0))
	_sway_target_y = lerpf(_sway_target_y, 0.0, clampf(delta * 8.5, 0.0, 1.0))
	_sway_x = lerpf(_sway_x, _sway_target_x, clampf(delta * 10.5, 0.0, 1.0))
	_sway_y = lerpf(_sway_y, _sway_target_y, clampf(delta * 10.5, 0.0, 1.0))
	_breath_time += delta
	var breath_x := cos(_breath_time * 0.82) * 0.0022
	var breath_y := sin(_breath_time * 1.65) * 0.0040
	var breath_roll := sin(_breath_time * 1.65 + 0.6) * 0.0055
	var walk_weight := clampf(horiz_spd / move_speed, 0.0, 1.35)
	var walk_sway_x := cos(_bob_phase * 0.5) * 0.0085 * walk_weight
	var walk_sway_y := absf(sin(_bob_phase * 0.5)) * -0.0065 * walk_weight
	var walk_sway_roll := cos(_bob_phase * 0.5) * 0.014 * walk_weight

	var sway_pos := Vector3(_sway_x * 0.65 + breath_x + walk_sway_x, _sway_y * 0.55 + breath_y + walk_sway_y, 0.0)
	var sway_rot := Vector3(_sway_y * 1.45, _sway_x * 1.85, -_sway_x * 1.35 + breath_roll + walk_sway_roll)
	fp_arms_holder.position = FP_ARMS_BASE_POS + _fp_recoil_pos + sway_pos
	fp_arms_holder.rotation = _fp_recoil_rot + sway_rot
	if _fp_lens_anchor != null and camera != null and _fp_lens_anchor.is_inside_tree() and camera.is_inside_tree():
		var lens_local := camera.to_local(_fp_lens_anchor.global_position)
		# 紧贴镜片前方 4cm 发射主光束，彻底杜绝手部/夹板近距自阴影伪影
		lens_local.z = minf(lens_local.z, -0.35)
		if flashlight != null:
			flashlight.position = lens_local + Vector3(0.0, 0.0, -0.04)
		if flashlight_spill != null:
			flashlight_spill.position = lens_local + Vector3(0.0, 0.0, -0.06)
	if flashlight != null:
		flashlight.rotation = Vector3(_sway_y * 0.52, _sway_x * 0.64, 0.0)
	if flashlight_spill != null:
		flashlight_spill.rotation = Vector3(_sway_y * 0.42, _sway_x * 0.52, 0.0)

	# 重跺脚下沉缓冲 + 相机微震动衰减
	_stomp_jolt_y = lerpf(_stomp_jolt_y, 0.0, clampf(delta * 13.5, 0.0, 1.0))
	if _shake_amp > 0.002:
		camera.position = Vector3(
			randf_range(-1.0, 1.0) * _shake_amp,
			randf_range(-1.0, 1.0) * _shake_amp + _stomp_jolt_y,
			0.0
		)
		_shake_amp = maxf(0.0, _shake_amp - delta * 0.9)
	else:
		camera.position = Vector3(0.0, _stomp_jolt_y, 0.0)

	_update_flashlight_feel()

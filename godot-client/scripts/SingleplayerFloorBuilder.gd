class_name SingleplayerFloorBuilder
extends Node3D

## 《幸福里 404：夜间抄表守则》Godot 4.8 Forward+ 高画质 1F–7F 室内/天台场景建造器
## 完整还原 7 层独立拓扑、全部 Blender 90s GLB 家具与场景组件、无拉伸三平面地坪与上白下绿墙裙、
## 潮湿反光水磨石地坪、真实 3D 住户门与 44 张民俗贴花、电表箱门与转盘/火花/灰烬、
## 空间 3D 声场、视线外道具异变、红灯禁令氛围、漂浮灰尘与屋顶滴水/7F 暴雨天台。

const DATA_PATH := "res://data/singleplayer_floors.json"
const CC0_MANIFEST_PATH := "res://data/cc0_asset_manifest.json"
const MODEL_ROOT := "res://assets/models/"
const TEXTURE_ROOT := "res://assets/textures/"
const DECAL_ROOT := "res://assets/decals/"
const CC0_DECAL_ROOT := "res://assets/cc0_decals/"
const AUDIO_ROOT := "res://assets/audio/"

const WALL_SHELL_GLB := "wall_plaster_shell.glb"
const WALL_SHELL_REF_SCALE := Vector3(3.2, 3.2, 0.18)
const WALL_SHELL_DEFAULT_COLORS := {
	"corridor": Color(0.9412, 0.9176, 0.8588), # #f0eadb
	"plaster": Color(0.9176, 0.8863, 0.8235),  # #eae2d2
	"concrete": Color(0.7608, 0.7843, 0.7529), # #c2c8c0
	"burnt": Color(0.3373, 0.2745, 0.2431),    # #56463e
	"tile": Color(0.8392, 0.8784, 0.8549),     # #d6e0da
	"parapet": Color(0.7451, 0.7686, 0.7373),  # #bec4bc
}

const TURN_WHEN_UNSEEN_KINDS := {
	"furn_405_paper_effigy": true,
	"furn_505_costume_rack": true,
	"furn_401_inner_altar": true,
}
const EMISSIVE_ESCALATE_KINDS := {
	"furn_501_mourning_altar": true,
	"furn_401_brazier": true,
	"furn_404_burnt_shrine": true,
	"furn_405_white_lantern": true,
	"furn_lantern": true,
}
const STROBE_KINDS := {
	"furn_7f_master_console": true,
	"furn_403_emergency_lamp": true,
}

var world_env: WorldEnvironment
var env_res: Environment
var sky_light: DirectionalLight3D
var rain_particles: GPUParticles3D = null
var dust_particles: GPUParticles3D = null
var drip_particles: GPUParticles3D = null
var amb_player: AudioStreamPlayer = null

var floor_data: Dictionary = {}
var full_dataset: Dictionary = {}

# 运行时交互实体索引
var doors_by_id: Dictionary = {}          # id -> {pivot, body, col_shape, holder, padlock, data, is_open, cur_angle, target_angle, open_angle}
var resident_doors_by_id: Dictionary = {} # id -> {root, data, x, z, rot_y, unit_code, is_404}
var meters_by_id: Dictionary = {}         # id -> {root, light, label, data, checked, decision, door_pivot, discs, disc_speeds, ...}
var breakers_by_id: Dictionary = {}       # id -> {root, light, data, pulled, lever_pivot, lever_cur_x}
var keys_by_id: Dictionary = {}           # id -> {root, data, collected}
var batteries_by_id: Dictionary = {}      # id -> {root, data, collected}
var wardrobes_by_id: Dictionary = {}      # id -> {root, data}
var furniture_by_id: Dictionary = {}      # id -> {root, data, kind, base_rot_y, lights, emissive_mats}
var inspect_barriers_by_id: Dictionary = {} # id -> {id, root, pos, los_pos, prompt, toast, sfx, max_dist, shake, col_rid}
var note_pickup: Dictionary = {}          # {root, pos, data, collected}
var flicker_lamps: Array = []             # [{light, base_energy, phase, speed, unstable, is_corridor}]
var reactive_props: Array = []            # [{node, id, kind, watch_mode, lights, emissive_mats, cooldown, base_rot_y}]

var _ui_font: SystemFont
var _shared_mats: Dictionary = {}
var _wall_mat_cache: Dictionary = {}
var _loaded_glbs: Dictionary = {}
var _wall_tex_cache: Dictionary = {}
var _wall_shell_panels: Dictionary = {}
var _current_wall_tint: Color = Color(0.84, 0.86, 0.82)
var _decal_tex_cache: Dictionary = {}
var _audio_cache: Dictionary = {}
var _lamp_pendulums: Array = []           # [{pivot, phase, speed, amp}]
var _corridor_lamp_lights: Array = []     # [{light, base_color}]
var _corridor_bulb_mats: Array = []       # [{mat, base_color, base_energy}]
var _tutorial_beacon_lights: Array = []   # [{light, base_energy}]
var _tutorial_beacon_enabled: bool = false
var _spatial_audio_players: Array = []
var _cc0_manifest: Dictionary = {}
var _cc0_manifest_loaded: bool = false
var _loaded_cc0_scenes: Dictionary = {}
var _cc0_decal_tex_cache: Dictionary = {}
var _cc0_decal_orm_cache: Dictionary = {}
var _cc0_submesh_cache: Dictionary = {}
var _cc0_ext_tex_cache: Dictionary = {}
var _hdri_cache: Dictionary = {}

var _red_taboo_intensity: float = 0.0
var _red_taboo_target: float = 0.0
var _base_lamp_color: Color = Color(0.86, 0.60, 0.26)
var _base_vol_fog_density: float = 0.036
var _base_fog_density: float = 0.018
var _base_vol_fog_albedo: Color = Color(0.68, 0.62, 0.52)
var _base_vol_fog_emission: Color = Color(0.03, 0.04, 0.03)
var _floor_bounds_min: Vector2 = Vector2(-18.0, -18.0)
var _floor_bounds_max: Vector2 = Vector2(18.0, 18.0)

func _init() -> void:
	_ui_font = SystemFont.new()
	_ui_font.font_names = PackedStringArray(["Microsoft YaHei", "SimHei", "PingFang SC", "Noto Sans CJK SC"])

func load_dataset() -> Dictionary:
	if not full_dataset.is_empty():
		return full_dataset
	if not FileAccess.file_exists(DATA_PATH):
		push_error("[SP] Missing singleplayer_floors.json")
		return {}
	var txt: String = FileAccess.get_file_as_string(DATA_PATH)
	var parsed: Variant = JSON.parse_string(txt)
	if typeof(parsed) == TYPE_DICTIONARY:
		full_dataset = parsed
	return full_dataset

func get_floor_dict(floor_number: int) -> Dictionary:
	var ds: Dictionary = load_dataset()
	var floors: Array = ds.get("floors", [])
	var idx: int = clampi(floor_number - 1, 0, maxi(0, floors.size() - 1))
	if idx < floors.size():
		return floors[idx]
	return {}

func is_floor_outdoor_rain() -> bool:
	if floor_data.is_empty():
		return false
	var theme: Dictionary = floor_data.get("theme", {})
	return bool(floor_data.get("openSky", false)) or bool(theme.get("openSky", false)) or float(theme.get("rainIntensity", 0.0)) > 0.05

func build_floor(floor_number: int) -> Dictionary:
	for child in get_children():
		child.queue_free()

	doors_by_id.clear()
	resident_doors_by_id.clear()
	meters_by_id.clear()
	breakers_by_id.clear()
	keys_by_id.clear()
	batteries_by_id.clear()
	wardrobes_by_id.clear()
	furniture_by_id.clear()
	inspect_barriers_by_id.clear()
	note_pickup.clear()
	flicker_lamps.clear()
	reactive_props.clear()
	_shared_mats.clear()
	_wall_mat_cache.clear()
	_lamp_pendulums.clear()
	_corridor_lamp_lights.clear()
	_corridor_bulb_mats.clear()
	_tutorial_beacon_lights.clear()
	_tutorial_beacon_enabled = false
	_spatial_audio_players.clear()
	rain_particles = null
	dust_particles = null
	drip_particles = null
	amb_player = null
	sky_light = null
	_red_taboo_intensity = 0.0
	_red_taboo_target = 0.0

	floor_data = get_floor_dict(floor_number)
	if floor_data.is_empty():
		return {}

	var theme: Dictionary = floor_data.get("theme", {})
	_compute_floor_bounds()
	_setup_environment(theme)
	_build_pbr_materials(theme)
	_build_slabs_and_ceilings()
	_build_walls()
	_build_architectural_trim()
	_build_doors()
	_build_resident_doors()
	_build_lamps(theme)
	_build_meters()
	_build_breakers()
	_build_wardrobes()
	_build_keys_batteries_and_note()
	_build_signs_and_decals()
	_build_furniture_glbs()
	_build_extra_props()
	_build_overhead_pipes_and_cables()
	if int(floor_data.get("floorNumber", 1)) == 1:
		_build_1f_aaa_corridor_dressing()
		_build_1f_diegetic_barriers()
		_build_1f_exterior_world()
	_build_cc0_grime_decals()
	_build_reactive_props_index()
	_build_spatial_audio()

	var is_open_sky: bool = bool(theme.get("openSky", false)) or bool(floor_data.get("openSky", false))
	if is_open_sky or float(theme.get("rainIntensity", 0.0)) > 0.05:
		_build_rooftop_rain()
	else:
		_build_corridor_dust()
		var drip_i: float = float(theme.get("dripIntensity", 0.0))
		if drip_i > 0.1:
			_build_ceiling_drips(drip_i)

	_start_floor_ambient_audio(String(floor_data.get("ambientOgg", "f1_duty_tenement_loop.ogg")))
	return floor_data

func _compute_floor_bounds() -> void:
	var slabs: Array = floor_data.get("slabs", [])
	if slabs.is_empty():
		_floor_bounds_min = Vector2(-16.0, -16.0)
		_floor_bounds_max = Vector2(16.0, 16.0)
		return
	var min_x: float = 9999.0
	var min_z: float = 9999.0
	var max_x: float = -9999.0
	var max_z: float = -9999.0
	for s in slabs:
		var cx: float = float(s.get("centerX", 0.0))
		var cz: float = float(s.get("centerZ", 0.0))
		var hw: float = float(s.get("width", 3.2)) * 0.5
		var hd: float = float(s.get("depth", 3.2)) * 0.5
		min_x = minf(min_x, cx - hw)
		max_x = maxf(max_x, cx + hw)
		min_z = minf(min_z, cz - hd)
		max_z = maxf(max_z, cz + hd)
	_floor_bounds_min = Vector2(min_x, min_z)
	_floor_bounds_max = Vector2(max_x, max_z)

func _rgb(arr: Variant, fallback: Color) -> Color:
	if typeof(arr) == TYPE_ARRAY and (arr as Array).size() >= 3:
		var a: Array = arr
		return Color(float(a[0]), float(a[1]), float(a[2]))
	return fallback

func _setup_environment(theme: Dictionary) -> void:
	world_env = WorldEnvironment.new()
	world_env.name = "FloorEnvironment"
	env_res = Environment.new()

	var open_sky: bool = bool(theme.get("openSky", false))
	var fog_col: Color = _rgb(theme.get("fogColor", null), Color(0.015, 0.02, 0.018))
	var hemi_col: Color = _rgb(theme.get("hemiColor", null), Color(0.16, 0.24, 0.21))
	var lamp_col: Color = _rgb(theme.get("lampColor", null), Color(0.86, 0.60, 0.26))
	var fog_scale: float = float(theme.get("fogScale", 1.0))

	_base_lamp_color = lamp_col

	if open_sky:
		var sky := Sky.new()
		var sm := ProceduralSkyMaterial.new()
		sm.sky_top_color = Color(0.018, 0.036, 0.070)
		sm.sky_horizon_color = Color(0.062, 0.098, 0.152)
		sm.ground_bottom_color = Color(0.015, 0.022, 0.036)
		sm.ground_horizon_color = Color(0.045, 0.068, 0.102)
		sky.sky_material = sm
		env_res.background_mode = Environment.BG_SKY
		env_res.sky = sky
		env_res.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
		env_res.ambient_light_energy = 0.44
	else:
		var fnum: int = int(floor_data.get("floorNumber", 1))
		if fnum == 1:
			# 1F 真透空外窗：启用雨夜阴云 HDRI 天空供窗外仰视，但严格隔离室内环境光与 IBL 反射以 100% 保住港诡深暗氛围
			var sky_1f := Sky.new()
			var hdr_tex: Texture2D = _load_hdri_tex("res://assets/cc0_hdris/kloppenheim_07_puresky_1k.hdr")
			if hdr_tex == null:
				hdr_tex = _load_hdri_tex("res://assets/cc0_hdris/qwantani_night_puresky_1k.hdr")
			if hdr_tex != null:
				var psm := PanoramaSkyMaterial.new()
				psm.panorama = hdr_tex
				psm.energy_multiplier = 1.0
				sky_1f.sky_material = psm
			else:
				var sm1 := ProceduralSkyMaterial.new()
				sm1.sky_top_color = Color(0.016, 0.032, 0.064)
				sm1.sky_horizon_color = Color(0.056, 0.088, 0.138)
				sm1.ground_bottom_color = Color(0.014, 0.020, 0.030)
				sm1.ground_horizon_color = Color(0.036, 0.052, 0.082)
				sky_1f.sky_material = sm1
			env_res.background_mode = Environment.BG_SKY
			env_res.sky = sky_1f
			env_res.background_energy_multiplier = 0.76
			env_res.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
			env_res.ambient_light_sky_contribution = 0.0
			env_res.reflected_light_source = Environment.REFLECTION_SOURCE_DISABLED
		else:
			env_res.background_mode = Environment.BG_COLOR
			env_res.background_color = fog_col.darkened(0.45)
			env_res.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
		# 《港诡实录 / 甜蜜家园》压黑冷青碧环境底光，让未照亮的角落充满真实压迫感
		var eerie_cyan := Color(0.08, 0.16, 0.15)
		if fnum == 6:
			env_res.ambient_light_color = Color(0.12, 0.10, 0.10).lerp(hemi_col, 0.25)
		else:
			env_res.ambient_light_color = eerie_cyan.lerp(hemi_col, 0.18)
		env_res.ambient_light_energy = 0.04 if fnum == 3 else (0.08 if fnum == 6 else 0.065)

	env_res.tonemap_mode = Environment.TONE_MAPPER_AGX
	env_res.tonemap_exposure = clampf(float(theme.get("exposure", 0.90)) * 1.28, 1.08, 1.18) if not open_sky else 1.16
	env_res.tonemap_white = 6.0

	# 真实屏幕空间反射 (SSR)：湿滑局部水洼清晰倒映吊灯、红门与火光
	env_res.ssr_enabled = true
	env_res.ssr_max_steps = 48
	env_res.ssr_fade_in = 0.12
	env_res.ssr_fade_out = 1.6
	env_res.ssr_depth_tolerance = 0.25

	# 紧实接触阴影 SSAO + 局部间接光 SSIL：墙角、踢脚线与道具牢牢咬合地面
	env_res.ssao_enabled = true
	env_res.ssao_radius = 1.1
	env_res.ssao_intensity = 2.4
	env_res.ssao_power = 1.8

	env_res.ssil_enabled = true
	env_res.ssil_radius = 4.2
	env_res.ssil_intensity = 1.15

	env_res.glow_enabled = true
	env_res.glow_intensity = 0.52
	env_res.glow_strength = 0.78
	env_res.glow_bloom = 0.18
	env_res.glow_hdr_threshold = 1.08

	# 真实 3D 体积雾：手电光柱与下射灯池切出干净尘埃光束，同时严守深黑不泛灰汤
	_base_vol_fog_density = clampf(0.030 * fog_scale, 0.026, 0.042) if not open_sky else clampf(0.024 * fog_scale, 0.018, 0.036)
	_base_vol_fog_albedo = lamp_col.lerp(Color(0.46, 0.56, 0.55), 0.58)
	_base_vol_fog_emission = fog_col.darkened(0.25)
	_base_fog_density = clampf(0.013 * fog_scale, 0.010, 0.020)

	env_res.volumetric_fog_enabled = true
	env_res.volumetric_fog_density = _base_vol_fog_density
	env_res.volumetric_fog_albedo = _base_vol_fog_albedo
	env_res.volumetric_fog_emission = _base_vol_fog_emission
	env_res.volumetric_fog_emission_energy = 0.18
	env_res.volumetric_fog_anisotropy = 0.72
	env_res.volumetric_fog_length = 42.0
	env_res.volumetric_fog_detail_spread = 1.5

	env_res.fog_enabled = true
	env_res.fog_light_color = fog_col.lightened(0.025)
	env_res.fog_density = _base_fog_density
	if not open_sky and int(floor_data.get("floorNumber", 1)) == 1:
		# 保留室内厚重体积雾光柱，但防止距离雾与体积雾把窗外夜空云层吞成死黑
		env_res.fog_sky_affect = 0.15
		env_res.volumetric_fog_sky_affect = 0.14

	world_env.environment = env_res
	add_child(world_env)

	if open_sky:
		sky_light = DirectionalLight3D.new()
		sky_light.light_color = Color(0.54, 0.74, 0.98)
		sky_light.light_energy = 0.58
		sky_light.light_volumetric_fog_energy = 0.55
		sky_light.shadow_enabled = true
		sky_light.rotation_degrees = Vector3(-50.0, -35.0, 0.0)
		add_child(sky_light)

# ==================== PBR 贴图与材质（零拉伸三平面 + 精确 1.25m 墙裙） ====================

func _make_noise_tex(seed_val: int, freq: float, as_normal: bool = false, bump_strength: float = 3.2) -> NoiseTexture2D:
	var n := FastNoiseLite.new()
	n.seed = seed_val
	n.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	n.frequency = freq
	n.fractal_octaves = 4
	var nt := NoiseTexture2D.new()
	nt.width = 256
	nt.height = 256
	nt.seamless = true
	nt.noise = n
	if as_normal:
		nt.as_normal_map = true
		nt.bump_strength = bump_strength
	return nt

func _make_puddle_roughness_tex(seed_val: int, wet_bias: float) -> NoiseTexture2D:
	# 锐利局部积水粗糙度贴图：干燥区 0.88~0.92 真实哑光积灰，孤立积水区 0.05~0.07 镜面 SSR 倒影（零全域塑料油光）
	var n := FastNoiseLite.new()
	n.seed = seed_val
	n.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	n.frequency = 0.014
	n.fractal_octaves = 4
	n.fractal_lacunarity = 2.1
	n.fractal_gain = 0.45
	var grad := Gradient.new()
	var low_r: float = 0.055
	var hi_r: float = 0.88
	var thresh: float = clampf(0.32 + wet_bias * 0.16, 0.30, 0.50)
	grad.set_offset(0, 0.0)
	grad.set_color(0, Color(low_r, low_r, low_r))
	grad.set_offset(1, 1.0)
	grad.set_color(1, Color(0.92, 0.92, 0.92))
	grad.add_point(thresh, Color(low_r + 0.015, low_r + 0.015, low_r + 0.015))
	grad.add_point(minf(0.95, thresh + 0.055), Color(hi_r, hi_r, hi_r))
	var nt := NoiseTexture2D.new()
	nt.width = 256
	nt.height = 256
	nt.seamless = true
	nt.noise = n
	nt.color_ramp = grad
	return nt

func _make_corridor_dado_wall_tex(wall_tint: Color, is_burnt: bool, seed_val: int) -> ImageTexture:
	# 1999 中国老式筒子楼标志性墙面：上半斑驳泛黄白灰墙皮 + 精确 1.25m (v=0.39) 复古墨绿油漆墙裙 + 踢脚线 + 返潮水渍
	var w: int = 256
	var h: int = 256
	var img := Image.create(w, h, false, Image.FORMAT_RGBA8)
	var noise := FastNoiseLite.new()
	noise.seed = seed_val
	noise.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	noise.frequency = 0.045
	noise.fractal_octaves = 4
	var noise_img: Image = noise.get_seamless_image(w, h)

	var upper_base: Color = Color(0.76, 0.74, 0.67) * wall_tint
	var dado_base: Color = Color(0.13, 0.29, 0.20) * wall_tint
	var stripe_col: Color = Color(0.055, 0.145, 0.10)
	if is_burnt:
		upper_base = Color(0.24, 0.20, 0.18)
		dado_base = Color(0.10, 0.12, 0.10)
		stripe_col = Color(0.05, 0.05, 0.05)

	for py in range(h):
		var v: float = 1.0 - float(py) / float(h) # 0 = 地板, 1 = 天花板
		for px in range(w):
			var n_val: float = noise_img.get_pixel(px, py).r
			var grit: float = float(((px * 53 + py * 97) ^ (px * 13)) & 31) / 31.0
			var streak: float = sin(float(px) * 0.098 + n_val * 2.5) * 0.5 + 0.5
			var col: Color
			if v < 0.045:
				col = Color(0.085, 0.095, 0.085).darkened(grit * 0.15) # 踢脚线
			elif v < 0.39:
				var scuff: float = clampf((n_val - 0.55) * 0.45, 0.0, 0.18)
				col = dado_base.darkened(0.03 + grit * 0.07 + (0.39 - v) * 0.18 + scuff)
			elif v < 0.415:
				col = stripe_col # 墨绿墙裙顶腰线
			else:
				var damp: float = clampf((0.60 - v) * 0.42 * streak * (0.5 + n_val * 0.8), 0.0, 0.28)
				var top_stain: float = clampf((v - 0.85) * 1.35 * (0.35 + n_val * 0.7), 0.0, 0.32)
				var peel: float = 0.08 if (n_val > 0.74 and v > 0.45 and v < 0.82) else 0.0
				col = upper_base.darkened(0.02 + grit * 0.06 + damp + top_stain + peel)
			img.set_pixel(px, py, col)
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

func _make_dado_roughness_tex(wet_bias: float) -> ImageTexture:
	# 上半白灰粗糙哑光 (0.91)，下半墨绿油漆半亮反光 (0.46)，返潮处微润
	var w: int = 64
	var h: int = 256
	var img := Image.create(w, h, false, Image.FORMAT_L8)
	for py in range(h):
		var v: float = 1.0 - float(py) / float(h)
		var base_r: float = 0.91
		if v < 0.045:
			base_r = 0.72
		elif v < 0.415:
			base_r = clampf(0.48 - wet_bias * 0.12, 0.30, 0.56)
		else:
			base_r = clampf(0.92 - wet_bias * 0.08 * clampf(0.65 - v, 0.0, 0.3), 0.78, 0.95)
		for px in range(w):
			var j: float = float(((px * 31 + py * 67) & 15)) / 15.0 * 0.05
			var rv: float = clampf(base_r + j - 0.025, 0.15, 0.98)
			img.set_pixel(px, py, Color(rv, rv, rv))
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

func _make_terrazzo_tex(floor_tint: Color) -> ImageTexture:
	var img := Image.create(256, 256, false, Image.FORMAT_RGBA8)
	var base: Color = Color(0.35, 0.37, 0.35) * floor_tint
	img.fill(base)
	for py in range(256):
		for px in range(256):
			var c: Color = base
			if (px % 64) < 2 or (py % 64) < 2:
				# 1999 铜条嵌缝微黄暗沟
				c = base.darkened(0.36).lerp(Color(0.30, 0.27, 0.18), 0.25)
			else:
				var h_v: int = ((px * 73 + py * 149) ^ (px * 29)) & 63
				if h_v == 3 or h_v == 27:
					c = base.lightened(0.26)
				elif h_v == 9 or h_v == 17 or h_v == 41:
					c = base.darkened(0.24)
				else:
					c = base.darkened(float(h_v & 7) * 0.015)
			img.set_pixel(px, py, c)
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

func _make_wood_floor_tex() -> ImageTexture:
	var img := Image.create(256, 256, false, Image.FORMAT_RGBA8)
	for py in range(256):
		var plank: int = py / 32
		var joint_x: int = (plank * 97) % 256
		for px in range(256):
			var grain: float = sin(float(px) * 0.09 + float(plank) * 2.1) * 0.045
			var col: Color = Color(0.28, 0.19, 0.12).darkened(float((plank * 7) % 5) * 0.04 + grain)
			if (py % 32) < 2 or abs(px - joint_x) < 2:
				col = col.darkened(0.48)
			img.set_pixel(px, py, col)
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

func _make_tile_tex(base_col: Color) -> ImageTexture:
	var img := Image.create(256, 256, false, Image.FORMAT_RGBA8)
	for py in range(256):
		for px in range(256):
			var col: Color = base_col
			if (px % 32) < 2 or (py % 32) < 2:
				col = base_col.darkened(0.42)
			else:
				var tile_id: int = (px / 32) * 13 + (py / 32) * 29
				var tile_var: float = float(tile_id & 7) * 0.014
				var dirty: float = float(((px * 19 + py * 43) & 15)) / 15.0 * 0.10
				col = base_col.darkened(dirty + tile_var)
			img.set_pixel(px, py, col)
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

func _make_concrete_tex(base_col: Color, seed_val: int) -> ImageTexture:
	var img := Image.create(256, 256, false, Image.FORMAT_RGBA8)
	var noise := FastNoiseLite.new()
	noise.seed = seed_val
	noise.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	noise.frequency = 0.06
	noise.fractal_octaves = 4
	var n_img: Image = noise.get_seamless_image(256, 256)
	for py in range(256):
		for px in range(256):
			var nv: float = n_img.get_pixel(px, py).r
			var speck: float = float(((px * 41 + py * 83) ^ (py * 11)) & 15) / 15.0
			var c: Color = base_col.darkened(0.14 * (1.0 - nv) + speck * 0.08)
			img.set_pixel(px, py, c)
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

func _apply_triplanar(mat: StandardMaterial3D, scale_val: float) -> void:
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_scale = Vector3(scale_val, scale_val, scale_val)
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC

func _load_wall_tex(filename: String) -> Texture2D:
	if filename == "":
		return null
	if _wall_tex_cache.has(filename):
		return _wall_tex_cache[filename]
	var full: String = filename if filename.begins_with("res://") else (TEXTURE_ROOT + filename)
	if ResourceLoader.exists(full):
		var res: Resource = load(full)
		if res is Texture2D:
			_wall_tex_cache[filename] = res
			return res as Texture2D
	var abs_path: String = ProjectSettings.globalize_path(full)
	if FileAccess.file_exists(abs_path):
		var img := Image.load_from_file(abs_path)
		if img != null and not img.is_empty():
			img.generate_mipmaps()
			var itex := ImageTexture.create_from_image(img)
			_wall_tex_cache[filename] = itex
			return itex
	return null

func _resolve_wall_theme_color(wall_theme: String, wall_tint: Color) -> Color:
	var base_col: Color = WALL_SHELL_DEFAULT_COLORS.get(wall_theme, WALL_SHELL_DEFAULT_COLORS["corridor"])
	match wall_theme:
		"corridor":
			return base_col * Color.WHITE.lerp(wall_tint, 0.65)
		"burnt":
			return base_col * Color.WHITE.lerp(wall_tint, 0.25)
		_:
			return base_col * Color.WHITE.lerp(wall_tint, 0.35)

func _make_seamless_wall_mat(
	wall_theme: String,
	wall_tint: Color,
	plaster_albedo: Texture2D,
	plaster_norm: Texture2D,
	plaster_rough: Texture2D,
	fallback_norm: Texture2D
) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = _resolve_wall_theme_color(wall_theme, wall_tint)
	if plaster_albedo != null:
		mat.albedo_texture = plaster_albedo
	mat.metallic = 0.01
	mat.roughness = 0.96
	if plaster_rough != null:
		mat.roughness_texture = plaster_rough
		mat.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_GREEN
	mat.normal_enabled = true
	if plaster_norm != null:
		mat.normal_texture = plaster_norm
		mat.normal_scale = 0.82
	else:
		mat.normal_texture = fallback_norm
		mat.normal_scale = 0.50
	_apply_triplanar(mat, 0.3125) # 1 tile = 3.2m，与相邻 3D 剥落墙壳无缝同源
	return mat

func _collect_mesh_instances_recursive(node: Node, out: Array) -> void:
	if node is MeshInstance3D:
		var mi := node as MeshInstance3D
		if mi.mesh != null:
			out.append(mi)
	for c in node.get_children():
		_collect_mesh_instances_recursive(c, out)

func _tune_wall_shell_material(
	raw_mat: Material,
	plaster_norm: Texture2D,
	plaster_rough: Texture2D
) -> StandardMaterial3D:
	var mat: StandardMaterial3D
	if raw_mat is StandardMaterial3D:
		mat = (raw_mat as StandardMaterial3D).duplicate() as StandardMaterial3D
	else:
		mat = StandardMaterial3D.new()
	# 保留 wall_plaster_shell.glb 各自面板的实拍雕刻 albedo_texture，仅按 tuneShellMaterial 调优 PBR
	mat.albedo_color = Color.WHITE
	mat.metallic = 0.01
	mat.roughness = 0.96
	mat.cull_mode = BaseMaterial3D.CULL_BACK
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	if mat.normal_texture == null and plaster_norm != null:
		mat.normal_enabled = true
		mat.normal_texture = plaster_norm
		mat.normal_scale = 0.55
	elif mat.normal_texture != null:
		mat.normal_enabled = true
		mat.normal_scale = 0.82
	if mat.roughness_texture == null and plaster_rough != null:
		mat.roughness_texture = plaster_rough
		mat.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_GREEN
	return mat

func _bake_wall_shell_mesh(src_mesh: Mesh, ref_scale: Vector3) -> Mesh:
	if src_mesh == null or src_mesh.get_surface_count() == 0:
		return src_mesh
	var arrays: Array = src_mesh.surface_get_arrays(0)
	if arrays.size() <= Mesh.ARRAY_VERTEX:
		return src_mesh
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	if verts.is_empty():
		return src_mesh
	var norms: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL] if arrays[Mesh.ARRAY_NORMAL] is PackedVector3Array else PackedVector3Array()
	var uvs: PackedVector2Array = arrays[Mesh.ARRAY_TEX_UV] if arrays[Mesh.ARRAY_TEX_UV] is PackedVector2Array else PackedVector2Array()
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX] if arrays[Mesh.ARRAY_INDEX] is PackedInt32Array else PackedInt32Array()

	var inv_scale := Vector3(1.0 / ref_scale.x, 1.0 / ref_scale.y, 1.0 / ref_scale.z)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var has_norms: bool = norms.size() == verts.size()
	var has_uvs: bool = uvs.size() == verts.size()

	for i in range(verts.size()):
		if has_norms:
			var n: Vector3 = norms[i] * inv_scale
			st.set_normal(n.normalized() if n.length_squared() > 0.00000001 else Vector3(0.0, 0.0, 1.0))
		if has_uvs:
			st.set_uv(uvs[i])
		st.add_vertex(verts[i] * ref_scale)

	if not indices.is_empty():
		for idx in indices:
			st.add_index(idx)
	if not has_norms:
		st.generate_normals()
	if has_uvs:
		st.generate_tangents()
	return st.commit()

func _load_wall_shell_panels() -> Dictionary:
	if not _wall_shell_panels.is_empty():
		return _wall_shell_panels
	_wall_shell_panels = {"loaded": false, "panel_a": null, "panel_b": null}
	var tpl: PackedScene = _load_glb(WALL_SHELL_GLB)
	if tpl == null:
		return _wall_shell_panels
	var inst: Node = tpl.instantiate()
	if inst == null:
		return _wall_shell_panels

	var plaster_norm: Texture2D = _load_wall_tex("wall_plaster_seamless_normal.png")
	var plaster_rough: Texture2D = _load_wall_tex("wall_plaster_seamless_roughness.png")
	var found: Array = []
	_collect_mesh_instances_recursive(inst, found)

	var panel_a: Variant = null
	var panel_b: Variant = null
	for item in found:
		var mi := item as MeshInstance3D
		var node_name: String = mi.name
		var parent_name: String = mi.get_parent().name if mi.get_parent() != null else ""
		if node_name.contains("WallPanelA") or parent_name.contains("WallPanelA"):
			panel_a = {
				"mesh": _bake_wall_shell_mesh(mi.mesh, WALL_SHELL_REF_SCALE),
				"base_mat": _tune_wall_shell_material(mi.get_active_material(0), plaster_norm, plaster_rough),
			}
		elif node_name.contains("WallPanelB") or parent_name.contains("WallPanelB"):
			panel_b = {
				"mesh": _bake_wall_shell_mesh(mi.mesh, WALL_SHELL_REF_SCALE),
				"base_mat": _tune_wall_shell_material(mi.get_active_material(0), plaster_norm, plaster_rough),
			}

	if panel_a == null and found.size() >= 1:
		var mi0 := found[0] as MeshInstance3D
		panel_a = {
			"mesh": _bake_wall_shell_mesh(mi0.mesh, WALL_SHELL_REF_SCALE),
			"base_mat": _tune_wall_shell_material(mi0.get_active_material(0), plaster_norm, plaster_rough),
		}
	if panel_b == null and found.size() >= 1:
		var mi1 := (found[1] if found.size() >= 2 else found[0]) as MeshInstance3D
		panel_b = {
			"mesh": _bake_wall_shell_mesh(mi1.mesh, WALL_SHELL_REF_SCALE),
			"base_mat": _tune_wall_shell_material(mi1.get_active_material(0), plaster_norm, plaster_rough),
		}

	inst.free()

	if panel_a != null and panel_b != null:
		_wall_shell_panels["loaded"] = true
		_wall_shell_panels["panel_a"] = panel_a
		_wall_shell_panels["panel_b"] = panel_b
	return _wall_shell_panels

func _get_wall_shell_themed_material(panel_key: String, wall_theme: String) -> StandardMaterial3D:
	var cache_key: String = "%s|%s" % [panel_key, wall_theme]
	if _wall_mat_cache.has(cache_key):
		return _wall_mat_cache[cache_key] as StandardMaterial3D
	var panel_rec: Dictionary = _wall_shell_panels[panel_key]
	var base_mat: StandardMaterial3D = panel_rec["base_mat"] as StandardMaterial3D
	var mat: StandardMaterial3D = base_mat.duplicate() as StandardMaterial3D
	mat.albedo_color = _resolve_wall_theme_color(wall_theme, _current_wall_tint)
	_wall_mat_cache[cache_key] = mat
	return mat

func _build_pbr_materials(theme: Dictionary) -> void:
	var wall_tint: Color = _rgb(theme.get("wallTint", null), Color(0.84, 0.86, 0.82))
	var floor_tint: Color = _rgb(theme.get("floorTint", null), Color(0.80, 0.82, 0.78))
	var ceil_tint: Color = _rgb(theme.get("ceilTint", null), Color(0.14, 0.16, 0.14))
	var wet_bias: float = clampf(float(theme.get("dripIntensity", 0.0)) + float(theme.get("rainIntensity", 0.0)), 0.0, 1.0)
	var fnum: int = int(floor_data.get("floorNumber", 1))
	_current_wall_tint = wall_tint

	var plaster_norm := _make_noise_tex(404 + fnum, 0.075, true, 2.2)
	var floor_norm := _make_noise_tex(707 + fnum, 0.09, true, 1.9)
	var puddle_rough := _make_puddle_roughness_tex(909 + fnum, wet_bias)

	# 方案 A：全部门侧短墙 (<1.25m) 与门楣统一使用 512x512 实拍剥落墙皮无缝贴图 + 三平面 3.2m 平铺
	var seamless_albedo: Texture2D = _load_wall_tex("wall_plaster_seamless_albedo.png")
	var seamless_norm: Texture2D = _load_wall_tex("wall_plaster_seamless_normal.png")
	var seamless_rough: Texture2D = _load_wall_tex("wall_plaster_seamless_roughness.png")

	_shared_mats["wall_corridor"] = _make_seamless_wall_mat("corridor", wall_tint, seamless_albedo, seamless_norm, seamless_rough, plaster_norm)
	_shared_mats["wall_plaster"] = _make_seamless_wall_mat("plaster", wall_tint, seamless_albedo, seamless_norm, seamless_rough, plaster_norm)
	_shared_mats["wall_burnt"] = _make_seamless_wall_mat("burnt", wall_tint, seamless_albedo, seamless_norm, seamless_rough, plaster_norm)
	_shared_mats["wall_concrete"] = _make_seamless_wall_mat("concrete", wall_tint, seamless_albedo, seamless_norm, seamless_rough, plaster_norm)
	_shared_mats["wall_tile"] = _make_seamless_wall_mat("tile", wall_tint, seamless_albedo, seamless_norm, seamless_rough, plaster_norm)

	# 3F/7F 矮女儿墙保持混凝土贴图（世界三平面防拉伸）
	var parapet_wall := StandardMaterial3D.new()
	parapet_wall.albedo_texture = _make_concrete_tex(Color(0.34, 0.36, 0.34) * wall_tint, 300 + fnum)
	parapet_wall.roughness = 0.90
	parapet_wall.normal_enabled = true
	parapet_wall.normal_texture = plaster_norm
	parapet_wall.normal_scale = 0.56
	_apply_triplanar(parapet_wall, 0.35)
	_shared_mats["wall_parapet"] = parapet_wall

	# 地板材质集（保留原有水磨石/木地板/地砖基底贴图，去全域塑料清漆，改由局部 0.06 水洼粗糙度 + SSR 呈现真实水迹反光）
	var terrazzo := StandardMaterial3D.new()
	terrazzo.albedo_texture = _make_terrazzo_tex(floor_tint)
	terrazzo.roughness = 1.0
	terrazzo.roughness_texture = puddle_rough
	terrazzo.metallic_specular = 0.54
	terrazzo.clearcoat_enabled = false
	terrazzo.clearcoat = 0.0
	terrazzo.normal_enabled = true
	terrazzo.normal_texture = floor_norm
	terrazzo.normal_scale = 0.44
	_apply_triplanar(terrazzo, 0.35)
	_shared_mats["slab_corridor_terrazzo"] = terrazzo

	var wood := StandardMaterial3D.new()
	wood.albedo_texture = _make_wood_floor_tex()
	wood.roughness = 0.74
	wood.normal_enabled = true
	wood.normal_texture = floor_norm
	wood.normal_scale = 0.44
	_apply_triplanar(wood, 0.42)
	_shared_mats["slab_room_wood"] = wood

	var r_tile := StandardMaterial3D.new()
	r_tile.albedo_texture = _make_tile_tex(Color(0.42, 0.48, 0.46))
	r_tile.roughness = 0.90
	r_tile.roughness_texture = puddle_rough
	r_tile.metallic_specular = 0.56
	r_tile.clearcoat_enabled = false
	r_tile.clearcoat = 0.0
	r_tile.normal_enabled = true
	r_tile.normal_texture = floor_norm
	r_tile.normal_scale = 0.40
	_apply_triplanar(r_tile, 0.48)
	_shared_mats["slab_room_tile"] = r_tile

	var r_conc := StandardMaterial3D.new()
	r_conc.albedo_texture = _make_concrete_tex(Color(0.28, 0.30, 0.29) * floor_tint, 500 + fnum)
	r_conc.roughness = 1.0
	r_conc.roughness_texture = puddle_rough
	r_conc.clearcoat_enabled = false
	r_conc.clearcoat = 0.0
	r_conc.normal_enabled = true
	r_conc.normal_texture = floor_norm
	r_conc.normal_scale = 0.54
	_apply_triplanar(r_conc, 0.35)
	_shared_mats["slab_room_concrete"] = r_conc

	var r_burnt := StandardMaterial3D.new()
	r_burnt.albedo_texture = _make_concrete_tex(Color(0.15, 0.13, 0.12), 666)
	r_burnt.roughness = 0.94
	r_burnt.normal_enabled = true
	r_burnt.normal_texture = plaster_norm
	r_burnt.normal_scale = 0.95
	_apply_triplanar(r_burnt, 0.35)
	_shared_mats["slab_room_burnt"] = r_burnt

	var roof_deck := StandardMaterial3D.new()
	roof_deck.albedo_texture = _make_concrete_tex(Color(0.21, 0.24, 0.26), 777)
	roof_deck.roughness = 0.92
	roof_deck.roughness_texture = puddle_rough
	roof_deck.metallic = 0.08
	roof_deck.metallic_specular = 0.58
	roof_deck.clearcoat_enabled = false
	roof_deck.clearcoat = 0.0
	roof_deck.normal_enabled = true
	roof_deck.normal_texture = floor_norm
	roof_deck.normal_scale = 0.48
	_apply_triplanar(roof_deck, 0.35)
	_shared_mats["slab_rooftop_deck"] = roof_deck

	# 建筑细部材质：旧暗混凝土吊梁 & 深渍暗木/水磨石踢脚线
	var beam_mat := StandardMaterial3D.new()
	beam_mat.albedo_texture = _make_concrete_tex(Color(0.24, 0.25, 0.23) * wall_tint, 811 + fnum)
	beam_mat.roughness = 0.92
	beam_mat.normal_enabled = true
	beam_mat.normal_texture = plaster_norm
	beam_mat.normal_scale = 0.65
	_apply_triplanar(beam_mat, 0.42)
	_shared_mats["trim_beam"] = beam_mat

	var base_mat := StandardMaterial3D.new()
	base_mat.albedo_texture = _make_concrete_tex(Color(0.13, 0.12, 0.11) * wall_tint, 823 + fnum)
	base_mat.roughness = 0.72
	base_mat.normal_enabled = true
	base_mat.normal_texture = floor_norm
	base_mat.normal_scale = 0.35
	_apply_triplanar(base_mat, 0.55)
	_shared_mats["trim_baseboard"] = base_mat

	# 90° 转角实心老混凝土立柱（彻底消除垂直墙壳重叠锯齿 Z-fighting，并强化筒子楼承重柱质感）
	var pilaster_mat := StandardMaterial3D.new()
	if seamless_albedo != null:
		pilaster_mat.albedo_texture = seamless_albedo
		pilaster_mat.albedo_color = _resolve_wall_theme_color("corridor", wall_tint).darkened(0.22)
	else:
		pilaster_mat.albedo_texture = _make_concrete_tex(Color(0.28, 0.29, 0.27) * wall_tint, 839 + fnum)
	pilaster_mat.roughness = 0.92
	pilaster_mat.normal_enabled = true
	pilaster_mat.normal_texture = seamless_norm if seamless_norm != null else plaster_norm
	pilaster_mat.normal_scale = 0.72
	_apply_triplanar(pilaster_mat, 0.35)
	_shared_mats["trim_pilaster"] = pilaster_mat

	var ceiling := StandardMaterial3D.new()
	var ceil_base: Color = Color(0.737, 0.710, 0.651) * Color.WHITE.lerp(wall_tint, 0.45) # 0xbcb5a6 与剥落墙皮同源调和
	if fnum == 6:
		ceil_base = ceil_base * Color(0.76, 0.70, 0.66)
	ceiling.albedo_color = ceil_base
	if seamless_albedo != null:
		ceiling.albedo_texture = seamless_albedo
	else:
		ceiling.albedo_texture = _make_concrete_tex(ceil_tint.lightened(0.10), 888 + fnum)
	ceiling.metallic = 0.0
	ceiling.roughness = 0.96
	if seamless_rough != null:
		ceiling.roughness_texture = seamless_rough
		ceiling.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_GREEN
	ceiling.normal_enabled = true
	if seamless_norm != null:
		ceiling.normal_texture = seamless_norm
		ceiling.normal_scale = 0.72
	else:
		ceiling.normal_texture = plaster_norm
		ceiling.normal_scale = 0.62
	_apply_triplanar(ceiling, 0.3125)
	_shared_mats["ceiling"] = ceiling

func _get_wall_material(theme_key: String) -> Material:
	return _shared_mats.get(theme_key, _shared_mats["wall_corridor"])

func _make_wall_box_mesh(length: float, h: float, thick: float, y_off: float) -> ArrayMesh:
	# 使用自定义 ArrayMesh 替代 BoxMesh（Godot 4 BoxMesh 默认 3x2 图集 UV 会切掉下半墙裙并 3 倍拉伸）
	# 四个立面均严格映射 U: 0..length/3.2（端面 0..thick/3.2）、V: 1-(y_off+h)/3.2 .. 1-y_off/3.2
	var hx: float = length * 0.5
	var hy: float = h * 0.5
	var hz: float = thick * 0.5
	var u_len: float = maxf(0.05, length / 3.2)
	var u_thk: float = maxf(0.05, thick / 3.2)
	var v_top: float = clampf(1.0 - (y_off + h) / 3.2, 0.0, 1.0)
	var v_bot: float = clampf(1.0 - y_off / 3.2, 0.0, 1.0)

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)

	var add_quad := func(tl: Vector3, tr: Vector3, br: Vector3, bl: Vector3, nrm: Vector3, u0: float, u1: float, v0: float, v1: float) -> void:
		st.set_normal(nrm)
		st.set_uv(Vector2(u0, v0))
		st.add_vertex(tl)
		st.set_uv(Vector2(u1, v0))
		st.add_vertex(tr)
		st.set_uv(Vector2(u1, v1))
		st.add_vertex(br)

		st.set_uv(Vector2(u0, v0))
		st.add_vertex(tl)
		st.set_uv(Vector2(u1, v1))
		st.add_vertex(br)
		st.set_uv(Vector2(u0, v1))
		st.add_vertex(bl)

	# +Z 正面
	add_quad.call(Vector3(-hx, hy, hz), Vector3(hx, hy, hz), Vector3(hx, -hy, hz), Vector3(-hx, -hy, hz), Vector3(0.0, 0.0, 1.0), 0.0, u_len, v_top, v_bot)
	# -Z 背面
	add_quad.call(Vector3(hx, hy, -hz), Vector3(-hx, hy, -hz), Vector3(-hx, -hy, -hz), Vector3(hx, -hy, -hz), Vector3(0.0, 0.0, -1.0), 0.0, u_len, v_top, v_bot)
	# +X 右端面
	add_quad.call(Vector3(hx, hy, hz), Vector3(hx, hy, -hz), Vector3(hx, -hy, -hz), Vector3(hx, -hy, hz), Vector3(1.0, 0.0, 0.0), 0.0, u_thk, v_top, v_bot)
	# -X 左端面
	add_quad.call(Vector3(-hx, hy, -hz), Vector3(-hx, hy, hz), Vector3(-hx, -hy, hz), Vector3(-hx, -hy, -hz), Vector3(-1.0, 0.0, 0.0), 0.0, u_thk, v_top, v_bot)
	# +Y 顶面
	add_quad.call(Vector3(-hx, hy, -hz), Vector3(hx, hy, -hz), Vector3(hx, hy, hz), Vector3(-hx, hy, hz), Vector3(0.0, 1.0, 0.0), 0.0, u_len, 0.0, u_thk)
	# -Y 底面
	add_quad.call(Vector3(-hx, -hy, hz), Vector3(hx, -hy, hz), Vector3(hx, -hy, -hz), Vector3(-hx, -hy, -hz), Vector3(0.0, -1.0, 0.0), 0.0, u_len, 0.0, u_thk)

	st.generate_tangents()
	return st.commit()

func _add_box(parent: Node3D, pos: Vector3, sz: Vector3, mat: Material, with_col: bool = true, rot_y: float = 0.0, cast_sh: bool = true) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = sz
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	mi.rotation.y = rot_y
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if cast_sh else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mi)

	if with_col:
		var sb := StaticBody3D.new()
		sb.position = pos
		sb.rotation.y = rot_y
		var cs := CollisionShape3D.new()
		var sh := BoxShape3D.new()
		sh.size = sz
		cs.shape = sh
		sb.add_child(cs)
		parent.add_child(sb)
	return mi

func _build_slabs_and_ceilings() -> void:
	var root := Node3D.new()
	root.name = "SlabsAndCeilings"
	add_child(root)

	var open_sky: bool = bool(floor_data.get("openSky", false))
	var slabs: Array = floor_data.get("slabs", [])
	for s in slabs:
		var cx: float = float(s["centerX"])
		var cz: float = float(s["centerZ"])
		var w: float = float(s["width"])
		var d: float = float(s["depth"])
		var mat_key: String = "slab_" + String(s.get("material", "corridor_terrazzo"))
		var mat: Material = _shared_mats.get(mat_key, _shared_mats["slab_corridor_terrazzo"])
		_add_box(root, Vector3(cx, -0.10, cz), Vector3(w, 0.20, d), mat, true, 0.0, false)

		if not open_sky and bool(s.get("hasCeiling", true)):
			_add_box(root, Vector3(cx, 3.28, cz), Vector3(w, 0.16, d), _shared_mats["ceiling"], false, 0.0, false)

func _should_use_3d_wall_shell(is_parapet: bool, is_lintel: bool, h: float, length: float) -> bool:
	return (not is_parapet) and (not is_lintel) and h >= 2.5 and length >= 1.25

func _hash_wall_variant(x: float, z: float, sub_index: int) -> int:
	var ix: int = int(round(x * 100.0))
	var iz: int = int(round(z * 100.0))
	var h: int = ((ix * 73856093) ^ (iz * 19349663) ^ ((sub_index + 1) * 83492791)) & 0x7FFFFFFF
	h = (((h >> 16) ^ h) * 0x45d9f3b) & 0x7FFFFFFF
	h = ((h >> 16) ^ h) & 0x7FFFFFFF
	return h

func _wall_vertex_key(vx: float, vz: float) -> String:
	return "%d|%d" % [int(round(vx * 20.0)), int(round(vz * 20.0))]

func _get_1f_wall_cutouts() -> Array:
	if int(floor_data.get("floorNumber", 1)) != 1:
		return []
	return [
		# 4 处落地门洞（sill_h = 0.0）
		{"id": "foyer_unit_gate", "cx": 0.0, "cz": 8.0, "open_w": 2.18, "open_h": 2.54, "sill_h": 0.0},
		{"id": "east_stair_barricade", "cx": 14.4, "cz": -3.2, "open_w": 2.00, "open_h": 2.54, "sill_h": 0.0},
		{"id": "west_wing_sealed", "cx": -14.4, "cz": 0.0, "open_w": 2.00, "open_h": 2.50, "sill_h": 0.0},
		{"id": "north_backyard_gate", "cx": 0.0, "cz": -11.2, "open_w": 2.08, "open_h": 2.50, "sill_h": 0.0},
		# 10 处 1F 外墙真透空钢窗洞（W=1.48, H=1.34, sill_h=0.90 -> 洞底0.90m 洞顶2.24m 窗心1.57m）
		{"id": "win_n1", "cx": -9.60, "cz": -11.20, "open_w": 1.48, "open_h": 1.34, "sill_h": 0.90},
		{"id": "win_n2", "cx": -6.40, "cz": -11.20, "open_w": 1.48, "open_h": 1.34, "sill_h": 0.90},
		{"id": "win_n3", "cx": 3.20, "cz": -11.20, "open_w": 1.48, "open_h": 1.34, "sill_h": 0.90},
		{"id": "win_n4", "cx": 9.60, "cz": -11.20, "open_w": 1.48, "open_h": 1.34, "sill_h": 0.90},
		{"id": "win_s1", "cx": -12.80, "cz": 8.00, "open_w": 1.48, "open_h": 1.34, "sill_h": 0.90},
		{"id": "win_s2", "cx": -3.20, "cz": 8.00, "open_w": 1.48, "open_h": 1.34, "sill_h": 0.90},
		{"id": "win_w1", "cx": -14.40, "cz": -6.40, "open_w": 1.48, "open_h": 1.34, "sill_h": 0.90},
		{"id": "win_w2", "cx": -14.40, "cz": 6.40, "open_w": 1.48, "open_h": 1.34, "sill_h": 0.90},
		{"id": "win_e1", "cx": 14.40, "cz": -6.40, "open_w": 1.48, "open_h": 1.34, "sill_h": 0.90},
		{"id": "win_e2", "cx": 14.40, "cz": 0.00, "open_w": 1.48, "open_h": 1.34, "sill_h": 0.90},
	]

func _find_1f_wall_cutout(cx: float, cz: float) -> Dictionary:
	for c in _get_1f_wall_cutouts():
		if Vector2(cx - float(c["cx"]), cz - float(c["cz"])).length() < 0.16:
			return c as Dictionary
	return {}

func _build_walls() -> void:
	var root := Node3D.new()
	root.name = "Walls"
	add_child(root)

	var panels: Dictionary = _load_wall_shell_panels()
	var has_shell: bool = bool(panels.get("loaded", false))
	var shell_buckets: Dictionary = {} # "panel_a|corridor" -> Array[Transform3D]
	var shadow_proxy_xforms: Array = []

	var walls: Array = floor_data.get("walls", [])

	# 预扫描所有满高墙端点：识别任意“横墙+竖墙”90°垂直交汇拐角，供墙壳缩退 + 转角立柱封口（彻底零 Z-fighting）
	var vtx_dirs: Dictionary = {} # key -> {h: bool, v: bool, x: float, z: float, max_h: float, max_t: float}
	for w in walls:
		if bool(w.get("isLintel", false)) or bool(w.get("isParapet", false)):
			continue
		var wh: float = float(w.get("height", 3.2))
		if wh < 2.5:
			continue
		var wx1: float = float(w["x1"])
		var wz1: float = float(w["z1"])
		var wx2: float = float(w["x2"])
		var wz2: float = float(w["z2"])
		var wt: float = maxf(0.10, float(w.get("thickness", 0.18)))
		var is_horiz: bool = absf(wx2 - wx1) >= absf(wz2 - wz1)
		for pt in [[wx1, wz1], [wx2, wz2]]:
			var px0: float = float(pt[0])
			var pz0: float = float(pt[1])
			var vk: String = _wall_vertex_key(px0, pz0)
			if not vtx_dirs.has(vk):
				vtx_dirs[vk] = {"h": false, "v": false, "x": px0, "z": pz0, "max_h": wh, "max_t": wt}
			var rec: Dictionary = vtx_dirs[vk]
			if is_horiz:
				rec["h"] = true
			else:
				rec["v"] = true
			rec["max_h"] = maxf(float(rec["max_h"]), wh)
			rec["max_t"] = maxf(float(rec["max_t"]), wt)

	var corner_vtx: Dictionary = {}
	var pilaster_xforms: Array = []
	for vk in vtx_dirs.keys():
		var rec: Dictionary = vtx_dirs[vk]
		if bool(rec["h"]) and bool(rec["v"]):
			corner_vtx[vk] = true
			var ph: float = float(rec["max_h"]) + 0.02
			var pw: float = float(rec["max_t"]) + 0.048 # 0.228m 严密包覆 0.18m 墙壳及浮雕边缘
			pilaster_xforms.append(Transform3D(
				Basis.from_scale(Vector3(pw, ph, pw)),
				Vector3(float(rec["x"]), ph * 0.5, float(rec["z"]))
			))

	for w in walls:
		var x1: float = float(w["x1"])
		var z1: float = float(w["z1"])
		var x2: float = float(w["x2"])
		var z2: float = float(w["z2"])
		var dx: float = x2 - x1
		var dz: float = z2 - z1
		var length: float = maxf(0.06, sqrt(dx * dx + dz * dz))
		var thick: float = maxf(0.10, float(w.get("thickness", 0.18)))
		var h: float = float(w.get("height", 3.2))
		var y_off: float = float(w.get("yOffset", 0.0))
		var is_lintel: bool = bool(w.get("isLintel", false))
		var is_parapet: bool = bool(w.get("isParapet", false))
		var wall_theme: String = String(w.get("wallTheme", "corridor"))
		var theme_key: String = "wall_" + ("parapet" if is_parapet else wall_theme)

		var cx: float = (x1 + x2) * 0.5
		var cz: float = (z1 + z2) * 0.5
		var rot_y: float = -atan2(dz, dx)
		var pos := Vector3(cx, y_off + h * 0.5, cz)
		var k1: String = _wall_vertex_key(x1, z1)
		var k2: String = _wall_vertex_key(x2, z2)
		var start_is_corner: bool = corner_vtx.has(k1)
		var end_is_corner: bool = corner_vtx.has(k2)
		var cutout: Dictionary = {}
		if not is_parapet and not is_lintel and h >= 2.5 and length >= 2.4:
			cutout = _find_1f_wall_cutout(cx, cz)

		if not cutout.is_empty():
			# 1F 英雄门洞与真透空外窗洞：仅做视觉切洞（左右垛 + 窗下墙裙 + 顶过梁，原整段满宽隐形 StaticBody3D 碰撞墙 100% 保留防穿出！）
			var sill_h: float = clampf(float(cutout.get("sill_h", 0.0)), 0.0, h - 0.60)
			var open_w: float = clampf(float(cutout.get("open_w", 2.04)), 0.80, length - 0.36)
			var open_h: float = clampf(float(cutout.get("open_h", 2.52)), 0.60, h - sill_h - 0.20)
			var dir_x0: float = dx / length
			var dir_z0: float = dz / length
			var s_min: float = -length * 0.5 + (0.075 if start_is_corner else 0.0)
			var s_max: float = length * 0.5 - (0.075 if end_is_corner else 0.0)
			var mat_c: Material = _get_wall_material(theme_key)

			var left_w: float = (-open_w * 0.5) - s_min
			if left_w > 0.04:
				var left_s: float = (s_min - open_w * 0.5) * 0.5
				var lpos := Vector3(cx + dir_x0 * left_s, y_off + h * 0.5, cz + dir_z0 * left_s)
				_add_box(root, lpos, Vector3(left_w, h, thick), mat_c, false, rot_y, true)

			var right_w: float = s_max - (open_w * 0.5)
			if right_w > 0.04:
				var right_s: float = (open_w * 0.5 + s_max) * 0.5
				var rpos := Vector3(cx + dir_x0 * right_s, y_off + h * 0.5, cz + dir_z0 * right_s)
				_add_box(root, rpos, Vector3(right_w, h, thick), mat_c, false, rot_y, true)

			if sill_h > 0.04:
				var bpos := Vector3(cx, y_off + sill_h * 0.5, cz)
				_add_box(root, bpos, Vector3(open_w, sill_h, thick), mat_c, false, rot_y, true)

			var lintel_h: float = h - (sill_h + open_h)
			if lintel_h > 0.04:
				var tpos := Vector3(cx, y_off + sill_h + open_h + lintel_h * 0.5, cz)
				_add_box(root, tpos, Vector3(open_w, lintel_h, thick), mat_c, false, rot_y, true)
		elif has_shell and _should_use_3d_wall_shell(is_parapet, is_lintel, h, length):
			# 还原 3D 浮雕剥落墙皮壳（垂直拐角端缩退至立柱内侧，绝不重叠穿插 Z-fighting）
			var sub_count: int = maxi(1, int(round(length / 3.2)))
			var sub_len: float = length / float(sub_count)
			var scale_h: float = h + 0.02
			var dir_x: float = dx / length if length > 0.00001 else 1.0
			var dir_z: float = dz / length if length > 0.00001 else 0.0

			for i in range(sub_count):
				var mid_frac: float = (float(i) + 0.5) / float(sub_count)
				var left_extra: float = (-0.075 if start_is_corner else 0.015) if i == 0 else 0.015
				var right_extra: float = (-0.075 if end_is_corner else 0.015) if i == sub_count - 1 else 0.015
				var span_w: float = maxf(0.12, sub_len + left_extra + right_extra)
				var shift_along: float = (right_extra - left_extra) * 0.5

				var px: float = x1 + dx * mid_frac + dir_x * shift_along
				var pz: float = z1 + dz * mid_frac + dir_z * shift_along
				var hv: int = _hash_wall_variant(px, pz, i)
				var use_panel_a: bool = (hv % 3 != 0) if wall_theme == "burnt" else (hv % 2 == 0)
				var flip_180: bool = ((hv >> 2) % 2) == 1

				var panel_key: String = "panel_a" if use_panel_a else "panel_b"
				var bkey: String = "%s|%s" % [panel_key, wall_theme]
				if not shell_buckets.has(bkey):
					shell_buckets[bkey] = []
				var final_rot: float = rot_y + (PI if flip_180 else 0.0)
				var rel_scale := Vector3(
					span_w / WALL_SHELL_REF_SCALE.x,
					scale_h / WALL_SHELL_REF_SCALE.y,
					thick / WALL_SHELL_REF_SCALE.z
				)
				var basis: Basis = Basis(Vector3.UP, final_rot) * Basis.from_scale(rel_scale)
				(shell_buckets[bkey] as Array).append(Transform3D(basis, Vector3(px, pos.y, pz)))

			# 低模隐形遮光代理（高模墙壳关闭 cast_shadow，避免阴影 Pass 暴涨且零漏光）
			var proxy_basis: Basis = Basis(Vector3.UP, rot_y) * Basis.from_scale(Vector3(length + thick * 0.9, h, thick * 0.72))
			shadow_proxy_xforms.append(Transform3D(proxy_basis, pos))
		else:
			# 门侧短墙 (<1.25m)、门楣与女儿墙：使用方案 A 无缝实拍剥落墙皮（女儿墙保持混凝土）
			var mat: Material = _get_wall_material(theme_key)
			var box_len: float = (length + thick) if is_parapet else length
			var box_pos: Vector3 = pos
			if not is_parapet and not is_lintel and h >= 2.5:
				var trim_l: float = 0.075 if start_is_corner else 0.0
				var trim_r: float = 0.075 if end_is_corner else 0.0
				if length > (trim_l + trim_r + 0.12):
					var dir_x2: float = dx / length
					var dir_z2: float = dz / length
					box_len = length - trim_l - trim_r
					var shift2: float = (trim_l - trim_r) * 0.5
					box_pos = Vector3(cx + dir_x2 * shift2, pos.y, cz + dir_z2 * shift2)
			var bm := BoxMesh.new()
			bm.size = Vector3(box_len, h, thick)
			var mi := MeshInstance3D.new()
			mi.mesh = bm
			mi.material_override = mat
			mi.position = box_pos
			mi.rotation.y = rot_y
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF if is_parapet else GeometryInstance3D.SHADOW_CASTING_SETTING_ON
			root.add_child(mi)

		if not is_lintel:
			var sb := StaticBody3D.new()
			sb.position = pos
			sb.rotation.y = rot_y
			var cs := CollisionShape3D.new()
			var sh := BoxShape3D.new()
			sh.size = Vector3(length, h, thick)
			cs.shape = sh
			sb.add_child(cs)
			root.add_child(sb)

	# 批量提交 3D 浮雕墙壳 MultiMeshInstance3D（每套面板×主题 1 个 Draw Call，关闭直接投阴影）
	for bkey in shell_buckets.keys():
		var parts: PackedStringArray = String(bkey).split("|")
		if parts.size() < 2:
			continue
		var panel_key: String = parts[0]
		var w_theme: String = parts[1]
		var xforms: Array = shell_buckets[bkey]
		if xforms.is_empty():
			continue
		var panel_rec: Dictionary = panels[panel_key]
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = panel_rec["mesh"] as Mesh
		mm.instance_count = xforms.size()
		for idx in range(xforms.size()):
			mm.set_instance_transform(idx, xforms[idx] as Transform3D)
		var mmi := MultiMeshInstance3D.new()
		mmi.name = "WallShell_%s_%s" % [panel_key, w_theme]
		mmi.multimesh = mm
		mmi.material_override = _get_wall_shell_themed_material(panel_key, w_theme)
		mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		root.add_child(mmi)

	# 批量提交 90° 拐角立柱封口 MultiMesh（1 个 Draw Call 彻底消除全部垂直墙转角穿插锯齿）
	if not pilaster_xforms.is_empty():
		var pil_box := BoxMesh.new()
		pil_box.size = Vector3.ONE
		var pil_mm := MultiMesh.new()
		pil_mm.transform_format = MultiMesh.TRANSFORM_3D
		pil_mm.mesh = pil_box
		pil_mm.instance_count = pilaster_xforms.size()
		for idx in range(pilaster_xforms.size()):
			pil_mm.set_instance_transform(idx, pilaster_xforms[idx] as Transform3D)
		var pil_mmi := MultiMeshInstance3D.new()
		pil_mmi.name = "WallCornerPilasters"
		pil_mmi.multimesh = pil_mm
		pil_mmi.material_override = _shared_mats.get("trim_pilaster", _shared_mats["wall_corridor"])
		pil_mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		root.add_child(pil_mmi)

	# 批量提交隐形低模遮光代理（1 个 Draw Call 搞定整层所有 3D 墙壳的硬朗阴影阻挡）
	if not shadow_proxy_xforms.is_empty():
		var p_box := BoxMesh.new()
		p_box.size = Vector3.ONE
		var p_mm := MultiMesh.new()
		p_mm.transform_format = MultiMesh.TRANSFORM_3D
		p_mm.mesh = p_box
		p_mm.instance_count = shadow_proxy_xforms.size()
		for idx in range(shadow_proxy_xforms.size()):
			p_mm.set_instance_transform(idx, shadow_proxy_xforms[idx] as Transform3D)
		var p_mmi := MultiMeshInstance3D.new()
		p_mmi.name = "WallShellShadowProxy"
		p_mmi.multimesh = p_mm
		p_mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
		root.add_child(p_mmi)

# ==================== 建筑细部：走廊混凝土过梁 + 暗色防潮踢脚线（零平盒子直边） ====================

func _build_architectural_trim() -> void:
	if bool(floor_data.get("openSky", false)):
		return
	var root := Node3D.new()
	root.name = "ArchitecturalTrim"
	add_child(root)

	# 1. 走廊顶混凝土过梁（每 ~3.2m 位于格间交界处，绝不遮挡格心吊灯，y=3.12m 紧贴 3.20m 吊顶）
	var corr_map: Dictionary = {}
	for s in floor_data.get("slabs", []):
		if not bool(s.get("isRoom", false)) and bool(s.get("hasCeiling", true)):
			var key := Vector2i(int(s.get("col", 0)), int(s.get("row", 0)))
			corr_map[key] = s

	var beam_xforms: Array = []
	for key in corr_map.keys():
		var k := key as Vector2i
		var s: Dictionary = corr_map[k]
		var cx: float = float(s["centerX"])
		var cz: float = float(s["centerZ"])
		var w: float = float(s["width"])
		var d: float = float(s["depth"])
		# 东西向走廊：在东侧相邻走廊格交界放南北横梁
		if corr_map.has(Vector2i(k.x + 1, k.y)):
			var b_ns := Basis.from_scale(Vector3(0.24, 0.16, d - 0.04))
			beam_xforms.append(Transform3D(b_ns, Vector3(cx + w * 0.5, 3.12, cz)))
		# 南北向走廊：在南侧相邻走廊格交界放东西横梁
		if corr_map.has(Vector2i(k.x, k.y + 1)):
			var b_ew := Basis.from_scale(Vector3(w - 0.04, 0.16, 0.24))
			beam_xforms.append(Transform3D(b_ew, Vector3(cx, 3.12, cz + d * 0.5)))

	if not beam_xforms.is_empty():
		var bm := BoxMesh.new()
		bm.size = Vector3.ONE
		var b_mm := MultiMesh.new()
		b_mm.transform_format = MultiMesh.TRANSFORM_3D
		b_mm.mesh = bm
		b_mm.instance_count = beam_xforms.size()
		for i in range(beam_xforms.size()):
			b_mm.set_instance_transform(i, beam_xforms[i] as Transform3D)
		var b_mmi := MultiMeshInstance3D.new()
		b_mmi.name = "CorridorCeilingBeams"
		b_mmi.multimesh = b_mm
		b_mmi.material_override = _shared_mats.get("trim_beam", _shared_mats["ceiling"])
		b_mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		root.add_child(b_mmi)

	# 2. 满高墙面暗渍踢脚线（高 0.11m，单侧探出墙皮 ~0.034m，与 SSAO 形成锐利接地阴影线）
	var base_xforms: Array = []
	for w in floor_data.get("walls", []):
		if bool(w.get("isLintel", false)) or bool(w.get("isParapet", false)):
			continue
		if float(w.get("height", 3.2)) < 2.5 or float(w.get("yOffset", 0.0)) > 0.05:
			continue
		var x1: float = float(w["x1"])
		var z1: float = float(w["z1"])
		var x2: float = float(w["x2"])
		var z2: float = float(w["z2"])
		var dx: float = x2 - x1
		var dz: float = z2 - z1
		var length: float = maxf(0.08, sqrt(dx * dx + dz * dz))
		var thick: float = maxf(0.10, float(w.get("thickness", 0.18)))
		var cx: float = (x1 + x2) * 0.5
		var cz: float = (z1 + z2) * 0.5
		var rot_y: float = -atan2(dz, dx)
		var cutout_b: Dictionary = _find_1f_wall_cutout(cx, cz)
		if not cutout_b.is_empty() and float(cutout_b.get("sill_h", 0.0)) < 0.15:
			var open_wb: float = clampf(float(cutout_b.get("open_w", 2.04)), 1.4, length - 0.36)
			var side_w: float = maxf(0.06, (length - open_wb) * 0.5)
			var dir_xb: float = dx / length
			var dir_zb: float = dz / length
			var shift_b: float = (open_wb + side_w) * 0.5
			var b_sk_side := Basis(Vector3.UP, rot_y) * Basis.from_scale(Vector3(side_w, 0.11, thick + 0.068))
			base_xforms.append(Transform3D(b_sk_side, Vector3(cx - dir_xb * shift_b, 0.055, cz - dir_zb * shift_b)))
			base_xforms.append(Transform3D(b_sk_side, Vector3(cx + dir_xb * shift_b, 0.055, cz + dir_zb * shift_b)))
		else:
			var span_len: float = length + (0.05 if length >= 1.25 else 0.0)
			var b_sk := Basis(Vector3.UP, rot_y) * Basis.from_scale(Vector3(span_len, 0.11, thick + 0.068))
			base_xforms.append(Transform3D(b_sk, Vector3(cx, 0.055, cz)))

	if not base_xforms.is_empty():
		var sm := BoxMesh.new()
		sm.size = Vector3.ONE
		var s_mm := MultiMesh.new()
		s_mm.transform_format = MultiMesh.TRANSFORM_3D
		s_mm.mesh = sm
		s_mm.instance_count = base_xforms.size()
		for i in range(base_xforms.size()):
			s_mm.set_instance_transform(i, base_xforms[i] as Transform3D)
		var s_mmi := MultiMeshInstance3D.new()
		s_mmi.name = "CorridorBaseboards"
		s_mmi.multimesh = s_mm
		s_mmi.material_override = _shared_mats.get("trim_baseboard", _shared_mats["trim_beam"])
		s_mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		root.add_child(s_mmi)

# ==================== CC0 实拍资产 Manifest 与自动贴地挂载助手 ====================

func _load_cc0_manifest() -> Dictionary:
	if _cc0_manifest_loaded:
		return _cc0_manifest
	_cc0_manifest_loaded = true
	if not FileAccess.file_exists(CC0_MANIFEST_PATH):
		return _cc0_manifest
	var txt: String = FileAccess.get_file_as_string(CC0_MANIFEST_PATH)
	var parsed: Variant = JSON.parse_string(txt)
	if typeof(parsed) == TYPE_DICTIONARY:
		_cc0_manifest = parsed
	return _cc0_manifest

func _get_cc0_model_meta(model_id: String) -> Dictionary:
	var man: Dictionary = _load_cc0_manifest()
	var models: Variant = man.get("models", null)
	if typeof(models) == TYPE_DICTIONARY and (models as Dictionary).has(model_id):
		return (models as Dictionary)[model_id] as Dictionary
	return {}

func _load_cc0_scene(model_id: String) -> PackedScene:
	if _loaded_cc0_scenes.has(model_id):
		return _loaded_cc0_scenes[model_id] as PackedScene
	var meta: Dictionary = _get_cc0_model_meta(model_id)
	var res_path: String = String(meta.get("res_path", ""))
	if res_path == "":
		res_path = "res://assets/cc0_models/%s/%s_1k.gltf" % [model_id, model_id]
	if not ResourceLoader.exists(res_path):
		return null
	var res: Resource = load(res_path)
	if res is PackedScene:
		_loaded_cc0_scenes[model_id] = res
		return res as PackedScene
	return null

func _load_cc0_decal_tex(filename: String) -> Texture2D:
	if filename == "":
		return null
	if _cc0_decal_tex_cache.has(filename):
		return _cc0_decal_tex_cache[filename] as Texture2D
	var full: String = filename if filename.begins_with("res://") else (CC0_DECAL_ROOT + filename)
	if not ResourceLoader.exists(full):
		return null
	var res: Resource = load(full)
	if res is Texture2D:
		_cc0_decal_tex_cache[filename] = res
		return res as Texture2D
	return null

func _get_cc0_decal_orm(decal_id: String) -> Texture2D:
	if _cc0_decal_orm_cache.has(decal_id):
		return _cc0_decal_orm_cache[decal_id] as Texture2D
	var r_tex: Texture2D = _load_cc0_decal_tex("%s_roughness.png" % decal_id)
	if r_tex == null:
		return null
	var r_img: Image = r_tex.get_image()
	if r_img == null or r_img.is_empty():
		return null
	# 合成标准 ORM 贴图：R=1.0 (无多余黑框 AO)，G=实拍 Roughness，B=0.0 (非金属)
	var src: Image = r_img.duplicate() as Image
	if src.is_compressed():
		src.decompress()
	var w: int = mini(src.get_width(), 256)
	var h: int = mini(src.get_height(), 256)
	if src.get_width() != w or src.get_height() != h:
		src.resize(w, h, Image.INTERPOLATE_BILINEAR)
	var orm := Image.create(w, h, false, Image.FORMAT_RGB8)
	for py in range(h):
		for px in range(w):
			var rv: float = src.get_pixel(px, py).r
			orm.set_pixel(px, py, Color(1.0, clampf(rv, 0.12, 0.96), 0.0))
	orm.generate_mipmaps()
	var itex := ImageTexture.create_from_image(orm)
	_cc0_decal_orm_cache[decal_id] = itex
	return itex

func _get_cc0_submesh_data(model_id: String, submesh_name: String) -> Dictionary:
	var cache_key: String = "%s|%s" % [model_id, submesh_name]
	if _cc0_submesh_cache.has(cache_key):
		return _cc0_submesh_cache[cache_key] as Dictionary
	var tpl: PackedScene = _load_cc0_scene(model_id)
	if tpl == null:
		return {}
	var inst: Node = tpl.instantiate()
	if inst == null:
		return {}
	var found_meshes: Array = []
	_collect_mesh_instances_recursive(inst, found_meshes)
	var picked: MeshInstance3D = null
	for m in found_meshes:
		var mi := m as MeshInstance3D
		if mi.name == submesh_name:
			picked = mi
			break
	if picked == null:
		for m in found_meshes:
			var mi := m as MeshInstance3D
			if mi.name.to_lower().contains(submesh_name.to_lower()):
				picked = mi
				break
	var result: Dictionary = {}
	if picked != null and picked.mesh != null:
		var mats: Array = []
		for si in range(picked.mesh.get_surface_count()):
			mats.append(picked.get_active_material(si))
		result = {
			"mesh": picked.mesh,
			"mats": mats,
			"name": picked.name,
		}
	inst.free()
	_cc0_submesh_cache[cache_key] = result
	return result

func _place_cc0_submesh(
	parent: Node3D,
	model_id: String,
	submesh_name: String,
	pos_xz: Vector2,
	target_y: float = 0.0,
	rot_y: float = 0.0,
	scale_val: float = 1.0,
	cast_sh: bool = true,
	with_col: bool = false
) -> Node3D:
	var sm_data: Dictionary = _get_cc0_submesh_data(model_id, submesh_name)
	if sm_data.is_empty():
		return null
	var meta: Dictionary = _get_cc0_model_meta(model_id)
	var sb_map: Dictionary = meta.get("submesh_bounds", {})
	var sb: Dictionary = sb_map.get(submesh_name, {})
	var lmin: Array = sb.get("local_min", [0.0, 0.0, 0.0])
	var lsz: Array = sb.get("local_size", [0.4, 0.4, 0.4])
	var min_y: float = float(lmin[1]) if lmin.size() >= 2 else 0.0

	var holder := Node3D.new()
	holder.name = "CC0_%s_%s" % [model_id, submesh_name]
	holder.position = Vector3(pos_xz.x, target_y, pos_xz.y)
	holder.rotation.y = rot_y
	parent.add_child(holder)

	var mi := MeshInstance3D.new()
	mi.mesh = sm_data["mesh"] as Mesh
	var mats: Array = sm_data.get("mats", [])
	for si in range(mats.size()):
		if mats[si] != null:
			mi.set_surface_override_material(si, mats[si] as Material)
	mi.scale = Vector3(scale_val, scale_val, scale_val)
	mi.position = Vector3(0.0, -min_y * scale_val, 0.0)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if cast_sh else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	holder.add_child(mi)

	if with_col and lsz.size() >= 3:
		var sx: float = float(lsz[0]) * scale_val
		var sy: float = float(lsz[1]) * scale_val
		var sz: float = float(lsz[2]) * scale_val
		var sbody := StaticBody3D.new()
		sbody.position = Vector3(0.0, sy * 0.5, 0.0)
		var cs := CollisionShape3D.new()
		var sh := BoxShape3D.new()
		sh.size = Vector3(clampf(sx * 0.85, 0.14, 1.4), clampf(sy * 0.92, 0.16, 2.0), clampf(sz * 0.85, 0.14, 1.4))
		cs.shape = sh
		sbody.add_child(cs)
		holder.add_child(sbody)

	return holder

func _place_cc0_variant_group(
	parent: Node3D,
	model_id: String,
	keep_substr: String,
	origin_shift: Vector3,
	pos_xz: Vector2,
	target_y: float = 0.0,
	rot_y: float = 0.0,
	scale_val: float = 1.0,
	cast_sh: bool = true,
	with_col: bool = false,
	col_size: Vector3 = Vector3(0.5, 0.7, 0.5)
) -> Node3D:
	var tpl: PackedScene = _load_cc0_scene(model_id)
	if tpl == null:
		return null
	var inst: Node = tpl.instantiate()
	if not (inst is Node3D):
		if inst != null:
			inst.free()
		return null

	var all_meshes: Array = []
	_collect_mesh_instances_recursive(inst, all_meshes)
	for m in all_meshes:
		var mi := m as MeshInstance3D
		if not mi.name.to_lower().contains(keep_substr.to_lower()):
			mi.visible = false
			mi.queue_free()

	var holder := Node3D.new()
	holder.name = "CC0_%s_%s" % [model_id, keep_substr]
	holder.position = Vector3(pos_xz.x, target_y, pos_xz.y)
	holder.rotation.y = rot_y
	parent.add_child(holder)

	var n3 := inst as Node3D
	n3.scale = Vector3(scale_val, scale_val, scale_val)
	n3.position = -origin_shift * scale_val
	if not cast_sh:
		_disable_shadows_recursive(n3)
	holder.add_child(n3)

	if with_col:
		var sbody := StaticBody3D.new()
		sbody.position = Vector3(0.0, col_size.y * scale_val * 0.5, 0.0)
		var cs := CollisionShape3D.new()
		var sh := BoxShape3D.new()
		sh.size = col_size * scale_val
		cs.shape = sh
		sbody.add_child(cs)
		holder.add_child(sbody)

	return holder

func _place_cc0_prop(
	parent: Node3D,
	model_id: String,
	pos_xz: Vector2,
	target_y: float = 0.0,
	rot_y: float = 0.0,
	scale_val: float = 1.0,
	cast_sh: bool = true,
	with_col: bool = false,
	tilt_euler_deg: Vector3 = Vector3.ZERO
) -> Node3D:
	var tpl: PackedScene = _load_cc0_scene(model_id)
	if tpl == null:
		return null
	var meta: Dictionary = _get_cc0_model_meta(model_id)
	var min_arr: Array = meta.get("min", [0.0, 0.0, 0.0])
	var sz_arr: Array = meta.get("size", [0.4, 0.4, 0.4])
	var min_y: float = float(min_arr[1]) if min_arr.size() >= 2 else 0.0
	var sx: float = float(sz_arr[0]) * scale_val if sz_arr.size() >= 3 else 0.4 * scale_val
	var sy: float = float(sz_arr[1]) * scale_val if sz_arr.size() >= 3 else 0.4 * scale_val
	var sz: float = float(sz_arr[2]) * scale_val if sz_arr.size() >= 3 else 0.4 * scale_val

	var inst: Node = tpl.instantiate()
	if not (inst is Node3D):
		if inst != null:
			inst.free()
		return null
	var holder := Node3D.new()
	holder.name = "CC0_%s" % model_id
	holder.position = Vector3(pos_xz.x, target_y, pos_xz.y)
	holder.rotation.y = rot_y
	parent.add_child(holder)

	var n3 := inst as Node3D
	n3.scale = Vector3(scale_val, scale_val, scale_val)
	n3.position = Vector3(0.0, -min_y * scale_val, 0.0)
	if tilt_euler_deg != Vector3.ZERO:
		n3.rotation_degrees = tilt_euler_deg
	if not cast_sh:
		_disable_shadows_recursive(n3)
	holder.add_child(n3)

	if with_col and sx > 0.08 and sy > 0.08 and sz > 0.08:
		var sb := StaticBody3D.new()
		sb.position = Vector3(0.0, sy * 0.5, 0.0)
		var cs := CollisionShape3D.new()
		var sh := BoxShape3D.new()
		sh.size = Vector3(clampf(sx * 0.85, 0.14, 1.6), clampf(sy * 0.92, 0.20, 2.2), clampf(sz * 0.85, 0.14, 1.6))
		cs.shape = sh
		sb.add_child(cs)
		holder.add_child(sb)

	return holder

func _extract_cc0_submesh_node(model_id: String, submesh_substr: String) -> Node3D:
	var tpl: PackedScene = _load_cc0_scene(model_id)
	if tpl == null:
		return null
	var inst: Node = tpl.instantiate()
	if inst == null:
		return null
	if submesh_substr == "":
		if inst is Node3D:
			return inst as Node3D
		inst.free()
		return null
	var found_meshes: Array = []
	_collect_mesh_instances_recursive(inst, found_meshes)
	var picked: MeshInstance3D = null
	for m in found_meshes:
		var mi := m as MeshInstance3D
		if mi.name.to_lower().contains(submesh_substr.to_lower()):
			picked = mi
			break
	if picked == null and not found_meshes.is_empty():
		picked = found_meshes[0] as MeshInstance3D
	if picked == null:
		inst.free()
		return null
	var clone := MeshInstance3D.new()
	clone.name = picked.name
	clone.mesh = picked.mesh
	for si in range(picked.mesh.get_surface_count()):
		var mat: Material = picked.get_active_material(si)
		if mat != null:
			clone.set_surface_override_material(si, mat)
	inst.free()
	return clone

# ==================== 资源加载与通用贴花/音频助手 ====================

func _load_glb(filename: String) -> PackedScene:
	if filename == "":
		return null
	if _loaded_glbs.has(filename):
		return _loaded_glbs[filename]
	var full: String = MODEL_ROOT + filename
	if not ResourceLoader.exists(full):
		return null
	var res: Resource = load(full)
	if res is PackedScene:
		_loaded_glbs[filename] = res
		return res as PackedScene
	return null

func _load_decal_tex(filename: String) -> Texture2D:
	if filename == "":
		return null
	if _decal_tex_cache.has(filename):
		return _decal_tex_cache[filename]
	var full: String = filename if filename.begins_with("res://") else (DECAL_ROOT + filename)
	if not ResourceLoader.exists(full):
		return null
	var res: Resource = load(full)
	if res is Texture2D:
		_decal_tex_cache[filename] = res
		return res as Texture2D
	return null

func _load_audio_stream(rel_path: String) -> AudioStream:
	if rel_path == "":
		return null
	var normalized: String = rel_path
	if normalized.begins_with("res://"):
		pass
	else:
		normalized = AUDIO_ROOT + normalized
	if _audio_cache.has(normalized):
		return _audio_cache[normalized]
	if not ResourceLoader.exists(normalized):
		return null
	var res: Resource = load(normalized)
	if res is AudioStream:
		_audio_cache[normalized] = res
		return res as AudioStream
	return null

func _make_quad_decal(parent: Node3D, filename: String, pos: Vector3, sz: Vector2, rot_y: float = 0.0, emissive_boost: float = 0.0, double_sided: bool = false, albedo_tint: Color = Color.WHITE) -> MeshInstance3D:
	var tex: Texture2D = _load_decal_tex(filename)
	if tex == null:
		return null
	var qm := QuadMesh.new()
	qm.size = sz
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = tex
	mat.albedo_color = albedo_tint
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.roughness = 0.88
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED if double_sided else BaseMaterial3D.CULL_BACK
	if emissive_boost > 0.001:
		mat.emission_enabled = true
		mat.emission_texture = tex
		mat.emission = albedo_tint
		mat.emission_energy_multiplier = emissive_boost
	var mi := MeshInstance3D.new()
	mi.mesh = qm
	mi.material_override = mat
	mi.position = pos
	mi.rotation.y = rot_y
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mi)
	return mi

func _disable_shadows_recursive(node: Node) -> void:
	if node is GeometryInstance3D:
		(node as GeometryInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	for c in node.get_children():
		_disable_shadows_recursive(c)

func _extract_unit_code_from_plaque(plaque: String) -> String:
	var digits: String = ""
	for i in range(plaque.length()):
		var ch: String = plaque.substr(i, 1)
		if ch >= "0" and ch <= "9":
			digits += ch
		elif digits.length() == 3:
			break
		else:
			digits = ""
	if digits.length() == 3:
		return digits
	return ""

func _make_brass_padlock() -> Node3D:
	var lock_root := Node3D.new()
	lock_root.name = "BrassPadlock"

	var brass := StandardMaterial3D.new()
	brass.albedo_color = Color(0.76, 0.58, 0.22)
	brass.metallic = 0.86
	brass.roughness = 0.34
	brass.emission_enabled = true
	brass.emission = Color(0.28, 0.20, 0.06)
	brass.emission_energy_multiplier = 0.35

	var steel := StandardMaterial3D.new()
	steel.albedo_color = Color(0.42, 0.44, 0.46)
	steel.metallic = 0.90
	steel.roughness = 0.38

	_add_box(lock_root, Vector3(0.0, -0.025, 0.0), Vector3(0.068, 0.082, 0.030), brass, false, 0.0, false)
	_add_box(lock_root, Vector3(-0.018, 0.034, 0.0), Vector3(0.012, 0.044, 0.012), steel, false, 0.0, false)
	_add_box(lock_root, Vector3(0.018, 0.034, 0.0), Vector3(0.012, 0.044, 0.012), steel, false, 0.0, false)
	_add_box(lock_root, Vector3(0.0, 0.056, 0.0), Vector3(0.048, 0.013, 0.013), steel, false, 0.0, false)
	return lock_root

func _add_recessed_door_trim(holder: Node3D, is_iron: bool) -> void:
	var trim_mat := StandardMaterial3D.new()
	trim_mat.albedo_color = Color(0.10, 0.16, 0.13) if is_iron else Color(0.20, 0.13, 0.08)
	trim_mat.roughness = 0.62 if is_iron else 0.78
	trim_mat.metallic = 0.45 if is_iron else 0.06
	# 紧贴门洞内沿的窄木/铁门套与门槛条，增强景深与扎实感
	_add_box(holder, Vector3(-0.625, 1.19, 0.0), Vector3(0.055, 2.38, 0.22), trim_mat, false, 0.0, false)
	_add_box(holder, Vector3(0.625, 1.19, 0.0), Vector3(0.055, 2.38, 0.22), trim_mat, false, 0.0, false)
	_add_box(holder, Vector3(0.0, 2.38, 0.0), Vector3(1.30, 0.065, 0.23), trim_mat, false, 0.0, false)
	_add_box(holder, Vector3(0.0, 0.012, 0.0), Vector3(1.24, 0.024, 0.21), trim_mat, false, 0.0, false)

func _add_red_shoes_prop(parent: Node3D, base_pos: Vector3) -> void:
	var shoes := Node3D.new()
	shoes.name = "RedClothShoes"
	shoes.position = base_pos
	parent.add_child(shoes)

	var shoe_mat := StandardMaterial3D.new()
	shoe_mat.albedo_color = Color(0.56, 0.05, 0.06)
	shoe_mat.roughness = 0.76
	shoe_mat.emission_enabled = true
	shoe_mat.emission = Color(0.32, 0.02, 0.02)
	shoe_mat.emission_energy_multiplier = 0.25

	var sole_mat := StandardMaterial3D.new()
	sole_mat.albedo_color = Color(0.76, 0.72, 0.64)
	sole_mat.roughness = 0.90

	for side in [-1.0, 1.0]:
		var sx: float = side * 0.062
		var yaw_off: float = side * -0.10
		_add_box(shoes, Vector3(sx, 0.010, 0.0), Vector3(0.072, 0.018, 0.215), sole_mat, false, yaw_off, false)
		_add_box(shoes, Vector3(sx, 0.036, 0.012), Vector3(0.066, 0.042, 0.190), shoe_mat, false, yaw_off, false)
		_add_box(shoes, Vector3(sx, 0.048, -0.050), Vector3(0.054, 0.028, 0.072), shoe_mat, false, yaw_off, false)

func _attach_door_folklore_decals(
	holder: Node3D,
	leaf_parent: Node3D,
	leaf_center_x: float,
	doorplate_tex: String,
	chunlian_tex: String,
	fu_tex: String,
	is_404: bool,
	has_red_shoes: bool,
	wall_face_z: float,
	leaf_face_z: float
) -> void:
	if holder.has_meta("folklore_attached"):
		return
	holder.set_meta("folklore_attached", true)

	if doorplate_tex != "":
		# 搪瓷门牌稳固钉在门楣上方墙面（y=2.46），绝不压铁栅栏且手电直射不惨白过曝
		_make_quad_decal(
			holder,
			doorplate_tex,
			Vector3(0.0, 2.50, wall_face_z + 0.045),
			Vector2(0.38, 0.142),
			0.0,
			0.04 if is_404 else 0.02,
			false,
			Color(0.92, 0.80, 0.78) if is_404 else Color(0.84, 0.82, 0.78)
		)

	if fu_tex != "":
		_make_quad_decal(
			leaf_parent,
			fu_tex,
			Vector3(leaf_center_x, 1.44, leaf_face_z - 0.004),
			Vector2(0.32, 0.32),
			0.0,
			0.10 if is_404 else 0.0,
			false,
			Color(0.90, 0.86, 0.82)
		)

	if chunlian_tex != "":
		var cz: float = wall_face_z + 0.032
		_make_quad_decal(holder, chunlian_tex, Vector3(-0.74, 1.46, cz), Vector2(0.18, 1.06), 0.0, 0.08 if is_404 else 0.0, false, Color(0.90, 0.88, 0.84))
		_make_quad_decal(holder, chunlian_tex, Vector3(0.74, 1.46, cz), Vector2(0.18, 1.06), 0.0, 0.08 if is_404 else 0.0, false, Color(0.90, 0.88, 0.84))

	if is_404:
		var leak := OmniLight3D.new()
		leak.light_color = Color(1.0, 0.10, 0.07)
		leak.light_energy = 1.15
		leak.omni_range = 4.0
		leak.light_volumetric_fog_energy = 1.45
		leak.position = Vector3(0.0, 0.14, wall_face_z + 0.32)
		holder.add_child(leak)

		var blood_seam := StandardMaterial3D.new()
		blood_seam.albedo_color = Color(0.22, 0.015, 0.015, 0.80)
		blood_seam.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		blood_seam.roughness = 0.24
		blood_seam.emission_enabled = true
		blood_seam.emission = Color(0.55, 0.04, 0.03)
		blood_seam.emission_energy_multiplier = 0.45
		_add_box(holder, Vector3(0.0, 0.003, wall_face_z + 0.14), Vector3(1.10, 0.006, 0.15), blood_seam, false, 0.0, false)

	if has_red_shoes:
		_add_red_shoes_prop(holder, Vector3(0.38, 0.0, wall_face_z + 0.30))

# ==================== 交互门（带真实门框 + 铜挂锁 + 404 民俗贴花） ====================

func _build_doors() -> void:
	var root := Node3D.new()
	root.name = "Doors"
	add_child(root)

	var wood_tpl: PackedScene = _load_glb("prop_door_wood.glb")
	var iron_tpl: PackedScene = _load_glb("prop_door_iron.glb")
	var doors: Array = floor_data.get("doors", [])
	var fnum: int = int(floor_data.get("floorNumber", 1))

	for d in doors:
		var did: String = String(d["id"])
		var dx: float = float(d["x"])
		var dz: float = float(d["z"])
		var rot_y: float = float(d.get("rotY", 0.0))
		var is_iron: bool = bool(d.get("isIron", false))
		var is_404: bool = bool(d.get("isDoor404", false))
		var plaque: String = String(d.get("plaqueCode", ""))
		var req_key: Variant = d.get("lockedByKeyId", null)
		var is_locked: bool = (req_key != null and String(req_key) != "")
		var open_angle: float = clampf(float(d.get("openAngle", 1.58)), 1.35, 1.72)

		var holder := Node3D.new()
		holder.name = did
		holder.position = Vector3(dx, 0.0, dz)
		holder.rotation.y = rot_y
		root.add_child(holder)

		_add_recessed_door_trim(holder, is_iron or is_404)

		var pivot: Node3D = null
		var leaf_center_x: float = 0.55
		var tpl: PackedScene = iron_tpl if (is_iron or is_404) else wood_tpl
		if tpl != null:
			var inst: Node = tpl.instantiate()
			if inst is Node3D:
				holder.add_child(inst)
				var found_pivot: Node = inst.find_child("DoorLeafPivot", true, false)
				if found_pivot is Node3D:
					pivot = found_pivot as Node3D
					leaf_center_x = 0.55
				else:
					pivot = Node3D.new()
					pivot.position = Vector3(-0.55, 0.0, 0.0)
					holder.add_child(pivot)
					inst.reparent(pivot)
					(inst as Node3D).position = Vector3(0.55, 0.0, 0.0)
					leaf_center_x = 0.55

		if pivot == null:
			pivot = Node3D.new()
			pivot.position = Vector3(-0.58, 0.0, 0.0)
			holder.add_child(pivot)
			var dmat := StandardMaterial3D.new()
			dmat.albedo_color = Color(0.14, 0.24, 0.18) if (is_iron or is_404) else Color(0.32, 0.22, 0.14)
			dmat.roughness = 0.78
			_add_box(pivot, Vector3(0.58, 1.15, 0.0), Vector3(1.16, 2.30, 0.08), dmat, false)
			leaf_center_x = 0.58

		# 门牌：统一装在门楣上方墙面（y=2.46, z=0.135），绝不遮挡/浮空于铁栅栏上且手电直射不惨白
		var unit_code: String = "404" if is_404 else _extract_unit_code_from_plaque(plaque)
		var enamel_tex: String = "doorplate_%s.png" % unit_code if unit_code != "" else ""
		var used_enamel: bool = false
		if enamel_tex != "" and _load_decal_tex(enamel_tex) != null:
			_make_quad_decal(
				holder,
				enamel_tex,
				Vector3(0.0, 2.50, 0.135),
				Vector2(0.38, 0.142),
				0.0,
				0.04 if is_404 else 0.02,
				false,
				Color(0.92, 0.80, 0.78) if is_404 else Color(0.84, 0.82, 0.78)
			)
			used_enamel = true

		if plaque != "" and not used_enamel:
			var lbl := Label3D.new()
			lbl.text = plaque
			lbl.font = _ui_font
			lbl.font_size = 46
			lbl.pixel_size = 0.0032
			lbl.modulate = Color(0.88, 0.24, 0.20) if is_404 else Color(0.84, 0.78, 0.62)
			lbl.outline_size = 7
			lbl.outline_modulate = Color(0.08, 0.04, 0.04)
			lbl.position = Vector3(0.0, 2.50, 0.135)
			holder.add_child(lbl)

		if is_404:
			var red_404 := OmniLight3D.new()
			red_404.light_color = Color(1.0, 0.14, 0.10)
			red_404.light_energy = 2.6
			red_404.omni_range = 6.5
			red_404.light_volumetric_fog_energy = 2.4
			red_404.position = Vector3(0.0, 2.0, 0.65)
			holder.add_child(red_404)

		# 上锁门挂载 3D 黄铜挂锁（开锁后通过 unlock_door_visual 消失）
		var padlock_node: Node3D = null
		if is_locked:
			padlock_node = _make_brass_padlock()
			padlock_node.position = Vector3(leaf_center_x + 0.40, 1.04, 0.125)
			pivot.add_child(padlock_node)

		# 动态关门碰撞体（装在 holder 上精准封堵门洞；开门后禁用）
		var door_body := StaticBody3D.new()
		door_body.position = Vector3(0.0, 1.15, 0.0)
		var cs := CollisionShape3D.new()
		var sh := BoxShape3D.new()
		sh.size = Vector3(1.18, 2.32, 0.20)
		cs.shape = sh
		door_body.add_child(cs)
		holder.add_child(door_body)

		doors_by_id[did] = {
			"holder": holder,
			"pivot": pivot,
			"body": door_body,
			"col_shape": cs,
			"padlock": padlock_node,
			"leaf_center_x": leaf_center_x,
			"has_doorplate": used_enamel,
			"data": d,
			"is_open": false,
			"cur_angle": 0.0,
			"target_angle": 0.0,
			"open_angle": open_angle,
			"unlocked_visual": not is_locked,
		}

func unlock_door_visual(door_id: String) -> void:
	if not doors_by_id.has(door_id):
		return
	var rec: Dictionary = doors_by_id[door_id]
	rec["unlocked_visual"] = true
	var pl: Variant = rec.get("padlock", null)
	if pl != null and is_instance_valid(pl):
		(pl as Node3D).visible = false

func _compute_door_away_sign(d: Dictionary, actor_pos: Vector3) -> float:
	var rot_y: float = float(d.get("rotY", 0.0))
	var door_fwd := Vector2(sin(rot_y), cos(rot_y))
	var to_actor := Vector2(actor_pos.x - float(d["x"]), actor_pos.z - float(d["z"]))
	return -1.0 if door_fwd.dot(to_actor) >= 0.0 else 1.0

func set_door_open_by_actor(door_id: String, actor_pos: Vector3, open_state: bool) -> bool:
	if not doors_by_id.has(door_id):
		return false
	var rec: Dictionary = doors_by_id[door_id]
	if bool(rec["is_open"]) == open_state:
		return false
	rec["is_open"] = open_state
	var cs: CollisionShape3D = rec["col_shape"] as CollisionShape3D
	if open_state:
		var d: Dictionary = rec["data"]
		var away_sign: float = _compute_door_away_sign(d, actor_pos)
		rec["target_angle"] = away_sign * float(rec.get("open_angle", 1.58))
		if is_instance_valid(cs):
			cs.disabled = true
		unlock_door_visual(door_id)
	else:
		rec["target_angle"] = 0.0
		if is_instance_valid(cs):
			cs.disabled = false
	_update_spatial_audio_muffle_for_door(door_id, open_state)
	return true

func toggle_door(door_id: String, player_pos: Vector3) -> bool:
	if not doors_by_id.has(door_id):
		return false
	var rec: Dictionary = doors_by_id[door_id]
	var will_open: bool = not bool(rec["is_open"])
	set_door_open_by_actor(door_id, player_pos, will_open)
	return will_open

# ==================== 真实 3D 住户门 + 44 张民俗贴花 ====================

func _has_full_height_backing_wall(px: float, pz: float, rot_y: float) -> bool:
	var nrm := Vector2(sin(rot_y), cos(rot_y))
	var wall_probe := Vector2(px - nrm.x * 0.145, pz - nrm.y * 0.145)
	var walls: Array = floor_data.get("walls", [])
	for w in walls:
		if bool(w.get("isLintel", false)) or bool(w.get("isParapet", false)):
			continue
		if float(w.get("height", 3.2)) < 2.5:
			continue
		var a := Vector2(float(w["x1"]), float(w["z1"]))
		var b := Vector2(float(w["x2"]), float(w["z2"]))
		var ab: Vector2 = b - a
		var len_sq: float = ab.length_squared()
		if len_sq < 2.25: # 墙段净长至少 1.5m 才容纳一扇 1.24m 住户门
			continue
		var seg_len: float = sqrt(len_sq)
		var t: float = (wall_probe - a).dot(ab) / len_sq
		var margin: float = 0.52 / seg_len
		if t < margin or t > (1.0 - margin):
			continue
		var closest: Vector2 = a + ab * t
		if closest.distance_to(wall_probe) <= 0.42:
			return true
	return false

func _detect_nearest_solid_wall_dir(cx: float, cz: float) -> String:
	var walls: Array = floor_data.get("walls", [])
	var candidates := [
		["N", cx, cz - 1.6],
		["S", cx, cz + 1.6],
		["W", cx - 1.6, cz],
		["E", cx + 1.6, cz],
	]
	var best_dir: String = ""
	var best_dist: float = 0.55
	for cand in candidates:
		var dir_code: String = String(cand[0])
		var tx: float = float(cand[1])
		var tz: float = float(cand[2])
		for w in walls:
			if bool(w.get("isLintel", false)) or bool(w.get("isParapet", false)):
				continue
			if float(w.get("height", 3.2)) < 2.5:
				continue
			var wx1: float = float(w["x1"])
			var wz1: float = float(w["z1"])
			var wx2: float = float(w["x2"])
			var wz2: float = float(w["z2"])
			var seg_len: float = sqrt((wx2 - wx1) * (wx2 - wx1) + (wz2 - wz1) * (wz2 - wz1))
			if seg_len < 1.8:
				continue
			var mx: float = (wx1 + wx2) * 0.5
			var mz: float = (wz1 + wz2) * 0.5
			var dist: float = Vector2(mx - tx, mz - tz).length()
			if dist < best_dist:
				best_dist = dist
				best_dir = dir_code
	return best_dir

func _build_resident_doors() -> void:
	var root := Node3D.new()
	root.name = "ResidentDoors3D"
	add_child(root)

	var wood_tpl: PackedScene = _load_glb("prop_door_wood.glb")
	var iron_tpl: PackedScene = _load_glb("prop_door_iron.glb")
	var rds: Array = floor_data.get("residentDoors", [])
	var fnum: int = int(floor_data.get("floorNumber", 1))
	var inset: float = 1.6 - 0.145 # 精准齐平走廊内墙面 (1.51m)，零 Z-fighting

	for idx in range(rds.size()):
		var rd: Dictionary = rds[idx]
		var suffix: String = String(rd.get("unitSuffix", ""))
		var default_code: String = "404" if suffix == "404" else ("%d%s" % [fnum, suffix])
		var unit_code: String = String(rd.get("unitCode", default_code))
		if unit_code == "":
			unit_code = default_code
		var is_404: bool = (unit_code == "404")
		var rd_id: String = String(rd.get("id", "resdoor-%df-%s-%d" % [fnum, unit_code, idx]))
		var ax: float = float(rd.get("x", 0.0))
		var az: float = float(rd.get("z", 0.0))
		var wall_dir: String = String(rd.get("wall", ""))
		var linked_id: String = String(rd.get("linkedDoorId", ""))

		# 解析民俗贴花贴图（兼容 data-exporter 新字段 + 旧数据平滑降级）
		var dp_tex: String = String(rd.get("doorplateTex", ""))
		if dp_tex == "":
			var fallback_dp: String = "doorplate_%s.png" % unit_code
			if _load_decal_tex(fallback_dp) != null:
				dp_tex = fallback_dp

		var cl_tex: String = String(rd.get("chunlianTex", ""))
		if cl_tex == "":
			if is_404:
				cl_tex = "chunlian_blood.png"
			elif fnum == 5:
				cl_tex = "chunlian_mourning.png"
			elif fnum <= 2:
				cl_tex = "chunlian_normal.png"
			else:
				cl_tex = "chunlian_faded.png"

		var fu_tex: String = String(rd.get("fuTex", ""))
		if fu_tex == "":
			if is_404:
				fu_tex = "fu_blood.png"
			elif fnum == 5:
				fu_tex = "fu_mourning.png"
			elif (idx + fnum) % 3 == 0:
				fu_tex = "fu_inverted.png"
			else:
				fu_tex = "fu_normal.png"

		var has_red_shoes: bool = bool(rd.get("hasRedShoes", is_404))
		var is_iron: bool = bool(rd.get("isIron", is_404))

		# 优先通过 linkedDoorId（或无墙向近邻）绑定已有交互门，贴齐民俗贴花且绝不悬空重复造门
		var matched_id: String = ""
		if linked_id != "" and doors_by_id.has(linked_id):
			matched_id = linked_id
		elif wall_dir == "":
			var matched_dist: float = 2.1
			for did in doors_by_id.keys():
				var drec: Dictionary = doors_by_id[did]
				var dd: Dictionary = drec["data"]
				var dist: float = Vector2(float(dd["x"]) - ax, float(dd["z"]) - az).length()
				if dist < matched_dist:
					matched_dist = dist
					matched_id = String(did)

		if matched_id != "":
			var mrec: Dictionary = doors_by_id[matched_id]
			var md: Dictionary = mrec["data"]
			var use_dp: String = "" if bool(mrec.get("has_doorplate", false)) else dp_tex
			_attach_door_folklore_decals(
				mrec["holder"] as Node3D,
				mrec["pivot"] as Node3D,
				float(mrec.get("leaf_center_x", 0.55)),
				use_dp,
				cl_tex,
				fu_tex,
				is_404,
				has_red_shoes,
				0.09,
				0.122
			)
			resident_doors_by_id[rd_id] = {
				"root": mrec["holder"],
				"data": rd,
				"x": float(md["x"]),
				"z": float(md["z"]),
				"rot_y": float(md.get("rotY", 0.0)),
				"unit_code": unit_code,
				"is_404": is_404,
			}
			continue

		# 独立墙面住户门坐标：优先采用 data-exporter 精确计算好的 wallX/wallZ/rotY
		var dx: float = ax
		var dz: float = az
		var rot_y: float = 0.0
		if rd.has("wallX") and rd.has("wallZ") and rd.has("rotY"):
			dx = float(rd["wallX"])
			dz = float(rd["wallZ"])
			rot_y = float(rd["rotY"])
		else:
			if wall_dir == "":
				wall_dir = _detect_nearest_solid_wall_dir(ax, az)
			if wall_dir == "":
				continue
			if wall_dir == "N":
				dz -= inset
				rot_y = 0.0
			elif wall_dir == "S":
				dz += inset
				rot_y = PI
			elif wall_dir == "W":
				dx -= inset
				rot_y = PI * 0.5
			else:
				dx += inset
				rot_y = -PI * 0.5

		var overlaps_real: bool = false
		for drec in doors_by_id.values():
			var dd: Dictionary = drec["data"]
			if Vector2(float(dd["x"]) - dx, float(dd["z"]) - dz).length() < 1.15:
				overlaps_real = true
				break
		if overlaps_real:
			continue

		# 严禁将 2.32m 独立住户门贴到天台 1.12m 矮女儿墙（isParapet）或无满高背墙处
		if not _has_full_height_backing_wall(dx, dz, rot_y):
			continue

		var holder := Node3D.new()
		holder.name = "ResDoor_%s" % rd_id
		holder.position = Vector3(dx, 0.0, dz)
		holder.rotation.y = rot_y
		root.add_child(holder)

		var tpl: PackedScene = iron_tpl if is_iron else wood_tpl
		if tpl != null:
			var inst: Node = tpl.instantiate()
			if inst is Node3D:
				holder.add_child(inst)
				_disable_shadows_recursive(inst)
		else:
			var dmat := StandardMaterial3D.new()
			dmat.albedo_color = Color(0.14, 0.22, 0.18) if is_iron else Color(0.32, 0.21, 0.14)
			dmat.roughness = 0.78
			_add_box(holder, Vector3(0.0, 1.16, 0.0), Vector3(1.18, 2.32, 0.10), dmat, false, 0.0, false)

		# 贴合住户门的真实搪瓷门牌、福字、春联、404 红光与门边红布鞋
		_attach_door_folklore_decals(
			holder,
			holder,
			0.0,
			dp_tex,
			cl_tex,
			fu_tex,
			is_404,
			has_red_shoes,
			-0.055,
			0.115
		)

		resident_doors_by_id[rd_id] = {
			"root": holder,
			"data": rd,
			"x": dx,
			"z": dz,
			"rot_y": rot_y,
			"unit_code": unit_code,
			"is_404": is_404,
		}

	# 兜底：若 404/4F/5F 交互门未在 residentDoors 中被关联，仍补齐对应民俗贴花
	for drec in doors_by_id.values():
		var holder_d: Node3D = drec["holder"] as Node3D
		if holder_d.has_meta("folklore_attached"):
			continue
		var dd: Dictionary = drec["data"]
		var is_404_d: bool = bool(dd.get("isDoor404", false))
		var ucode: String = _extract_unit_code_from_plaque(String(dd.get("plaqueCode", "")))
		if is_404_d:
			_attach_door_folklore_decals(
				holder_d, drec["pivot"] as Node3D, float(drec.get("leaf_center_x", 0.55)),
				"", "chunlian_blood.png", "fu_blood.png",
				true, true, 0.09, 0.122
			)
		elif ucode != "" and (fnum == 4 or fnum == 5):
			var c_fb: String = "chunlian_mourning.png" if fnum == 5 else "chunlian_faded.png"
			var f_fb: String = "fu_mourning.png" if fnum == 5 else "fu_inverted.png"
			_attach_door_folklore_decals(
				holder_d, drec["pivot"] as Node3D, float(drec.get("leaf_center_x", 0.55)),
				"", c_fb, f_fb,
				false, false, 0.09, 0.122
			)

# ==================== 走廊吊灯（《港诡实录 / 甜蜜家园》下射灯池 + 暗区留白 + 1F 冷暖红三色叙事 + 红灯禁令） ====================

func _make_lamp_bulb_mat(col: Color, energy: float, register_corridor: bool) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = col.lightened(0.32)
	mat.emission_enabled = true
	mat.emission = col
	mat.emission_energy_multiplier = energy
	if register_corridor:
		_corridor_bulb_mats.append({
			"mat": mat,
			"base_color": col,
			"base_energy": energy,
		})
	return mat

func _build_lamps(theme: Dictionary) -> void:
	var root := Node3D.new()
	root.name = "CorridorLamps"
	add_child(root)

	var lamp_tpl: PackedScene = _load_glb("prop_lamp_90s.glb")
	var lamp_col: Color = _rgb(theme.get("lampColor", null), Color(0.88, 0.62, 0.28))
	var lamp_mult: float = float(theme.get("lampIntensity", 1.0))
	var open_sky: bool = bool(theme.get("openSky", false))
	var lamps: Array = floor_data.get("lamps", [])
	var fnum: int = int(floor_data.get("floorNumber", 1))

	# 1F 使用实拍 Poly Haven 铁笼吊灯 / 日光灯管（其他楼层与兜底保留 prop_lamp_90s.glb）
	var cc0_caged_tpl: PackedScene = _load_cc0_scene("caged_hanging_light") if (fnum == 1 and not open_sky) else null
	var cc0_fluor_tpl: PackedScene = _load_cc0_scene("mounted_fluorescent_lights") if (fnum == 1 and not open_sky) else null
	var caged_meta: Dictionary = _get_cc0_model_meta("caged_hanging_light") if cc0_caged_tpl != null else {}
	var fluor_meta: Dictionary = _get_cc0_model_meta("mounted_fluorescent_lights") if cc0_fluor_tpl != null else {}

	var base_bulb_e: float = (2.1 if open_sky else 4.2) * maxf(0.38, lamp_mult)
	var default_corr_col: Color = Color(0.76, 0.88, 0.72) if fnum == 1 else lamp_col
	var duty_amber_col := Color(1.0, 0.64, 0.26)
	var hall101_crimson_col := Color(0.95, 0.22, 0.14)

	var corr_bulb_mat := _make_lamp_bulb_mat(default_corr_col, base_bulb_e, true)
	var room_bulb_mat := _make_lamp_bulb_mat(lamp_col, base_bulb_e * 0.85, false)
	var duty_bulb_mat := _make_lamp_bulb_mat(duty_amber_col, 4.8, false)
	var hall101_bulb_mat := _make_lamp_bulb_mat(hall101_crimson_col, 3.0, false)

	var pole_mat := StandardMaterial3D.new()
	pole_mat.albedo_color = Color(0.14, 0.16, 0.18)
	pole_mat.metallic = 0.65
	pole_mat.roughness = 0.58

	var shadow_limit: int = 12 if fnum == 1 else 10
	var shadow_budget: int = 0
	for l in lamps:
		var lx: float = float(l["x"])
		var lz: float = float(l["z"])
		var is_room: bool = bool(l.get("isRoom", false))
		var is_stair: bool = bool(l.get("isStairwell", false))
		var ly: float = 3.20 if not open_sky else 3.25

		var is_1f_duty: bool = (fnum == 1 and is_room and lx >= -8.1 and lx <= -1.5 and lz >= 1.5 and lz <= 8.1)
		var is_1f_101: bool = (fnum == 1 and is_room and lx >= -11.3 and lx <= -4.7 and lz >= -8.1 and lz <= -1.5)
		var is_1f_foyer: bool = (fnum == 1 and not is_room and absf(lx) < 1.5 and lz > 4.5)
		var is_1f_main_ew: bool = (fnum == 1 and not is_room and (absf(lz) < 0.6 or absf(lz + 9.6) < 0.6))

		var cur_col: Color = lamp_col
		var cur_bulb_mat: StandardMaterial3D = room_bulb_mat
		if not is_room:
			cur_col = default_corr_col
			cur_bulb_mat = corr_bulb_mat
		elif is_1f_duty:
			cur_col = duty_amber_col
			cur_bulb_mat = duty_bulb_mat
		elif is_1f_101:
			cur_col = hall101_crimson_col
			cur_bulb_mat = hall101_bulb_mat

		var holder := Node3D.new()
		holder.position = Vector3(lx, ly, lz)
		root.add_child(holder)

		var light_drop_y: float = -0.44
		if not open_sky:
			var used_cc0_fixture: bool = false
			if is_1f_main_ew and cc0_fluor_tpl != null:
				# 从 7 件组目录中仅提取原位居中的单支日光灯 mounted_fluorescent_lights_d（0.91x0.032x0.042m，顶面已齐平 y=0）
				var fluor_node: Node3D = _extract_cc0_submesh_node("mounted_fluorescent_lights", "mounted_fluorescent_lights_d")
				if fluor_node != null:
					var f_sc: float = 1.24
					fluor_node.scale = Vector3(f_sc, f_sc, f_sc)
					fluor_node.position = Vector3(0.0, -0.002, 0.0)
					holder.add_child(fluor_node)
					_disable_shadows_recursive(fluor_node)
					var tube := MeshInstance3D.new()
					var tm := BoxMesh.new()
					tm.size = Vector3(1.02, 0.026, 0.038)
					tube.mesh = tm
					tube.material_override = cur_bulb_mat
					tube.position = Vector3(0.0, -0.044, 0.0)
					tube.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
					holder.add_child(tube)
					light_drop_y = -0.22
					used_cc0_fixture = true
			elif fnum == 1 and cc0_caged_tpl != null:
				var c_inst: Node = cc0_caged_tpl.instantiate()
				if c_inst is Node3D:
					# caged_hanging_light 已顶面锚定 y=0，下垂 0.75m 宽 1.16m；缩放 0.68 得 0.79m 宽 × 0.51m 下垂工业铁笼吊灯
					var cn3 := c_inst as Node3D
					var c_sc: float = 0.68
					cn3.scale = Vector3(c_sc, c_sc, c_sc)
					cn3.position = Vector3(0.0, 0.0, 0.0)
					if is_1f_foyer:
						cn3.rotation.y = PI * 0.5
					holder.add_child(cn3)
					_disable_shadows_recursive(cn3)
					# 利用模型自带 emissiveTexture 乘以灯色（传达室呈暖钨丝琥珀光，走廊随红灯禁令同步变血红）
					var caged_meshes: Array = []
					_collect_mesh_instances_recursive(cn3, caged_meshes)
					for cm in caged_meshes:
						var cmi := cm as MeshInstance3D
						if cmi.mesh == null:
							continue
						for si in range(cmi.mesh.get_surface_count()):
							var raw_m: Material = cmi.get_active_material(si)
							if raw_m is StandardMaterial3D:
								var dup_m: StandardMaterial3D = (raw_m as StandardMaterial3D).duplicate() as StandardMaterial3D
								dup_m.emission_enabled = true
								dup_m.emission = cur_col
								dup_m.emission_operator = BaseMaterial3D.EMISSION_OP_MULTIPLY
								dup_m.emission_energy_multiplier = 3.2 if is_1f_duty else 2.6
								cmi.set_surface_override_material(si, dup_m)
								if not is_room:
									_corridor_bulb_mats.append({
										"mat": dup_m,
										"base_color": cur_col,
										"base_energy": dup_m.emission_energy_multiplier,
									})
					light_drop_y = -0.54
					_lamp_pendulums.append({
						"pivot": holder,
						"phase": lx * 0.73 + lz * 0.41,
						"speed": 1.15 + fmod(absf(lx * 0.23 + lz * 0.17), 0.55),
						"amp": 0.015 if not is_room else 0.008,
					})
					used_cc0_fixture = true

			if not used_cc0_fixture and lamp_tpl != null:
				var inst: Node = lamp_tpl.instantiate()
				if inst is Node3D:
					(inst as Node3D).position = Vector3(0.0, -0.06, 0.0)
					holder.add_child(inst)
					_disable_shadows_recursive(inst)
					var bulb_node: Node = inst.find_child("LampBulb", true, false)
					if bulb_node is MeshInstance3D:
						(bulb_node as MeshInstance3D).material_override = cur_bulb_mat
				_lamp_pendulums.append({
					"pivot": holder,
					"phase": lx * 0.73 + lz * 0.41,
					"speed": 1.15 + fmod(absf(lx * 0.23 + lz * 0.17), 0.65),
					"amp": (0.022 if not is_room else 0.012) * (1.35 if fnum >= 4 else 1.0),
				})
				light_drop_y = -0.50

			# 室内 AAA 高反差双灯结构：定向下射 SpotLight3D（塑造明暗交错灯池与体积光柱）+ 极柔弱顶面泛光 OmniLight3D
			var spot := SpotLight3D.new()
			spot.light_color = cur_col
			var spot_mult: float = maxf(0.32, lamp_mult)
			var spot_e: float = (3.85 if not is_room else 2.35) * spot_mult
			if is_1f_foyer:
				spot_e *= 0.62
			elif is_1f_duty:
				spot_e = 3.35
			elif is_1f_101:
				spot_e = 1.65
			elif is_stair:
				spot_e *= 0.78
			spot.light_energy = spot_e
			spot.spot_angle = 58.0 if not is_room else 60.0
			spot.spot_angle_attenuation = 1.2
			spot.spot_range = 7.4 if not is_room else 6.0
			spot.spot_attenuation = 1.35
			spot.light_volumetric_fog_energy = 2.8 if not is_room else 1.55
			spot.position = Vector3(0.0, light_drop_y, 0.0)
			spot.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
			var want_shadow: bool = (not is_room and shadow_budget < shadow_limit) or is_1f_duty
			if want_shadow:
				spot.shadow_enabled = true
				spot.shadow_bias = 0.035
				spot.shadow_normal_bias = 1.2
				if not is_room:
					shadow_budget += 1
			holder.add_child(spot)

			var bounce := OmniLight3D.new()
			bounce.light_color = cur_col
			var bounce_e: float = (0.45 if not is_room else 0.36) * maxf(0.35, lamp_mult)
			if is_1f_foyer:
				bounce_e = 0.28
			elif is_1f_duty:
				bounce_e = 0.36
			elif is_1f_101:
				bounce_e = 0.30
			elif fnum == 5 and is_room:
				bounce_e = 0.22
			bounce.light_energy = bounce_e
			bounce.omni_range = 4.2 if not is_room else 3.6
			bounce.omni_attenuation = 1.65
			bounce.shadow_enabled = false
			bounce.light_volumetric_fog_energy = 0.42
			bounce.position = Vector3(0.0, light_drop_y + 0.08, 0.0)
			holder.add_child(bounce)

			if not is_room:
				_corridor_lamp_lights.append({"light": spot, "base_color": cur_col})
				_corridor_lamp_lights.append({"light": bounce, "base_color": cur_col})

			var is_1f_buzz: bool = (fnum == 1 and not is_room and (absf(lx - 6.4) < 0.6 or absf(lx + 6.4) < 0.6) and absf(lz) < 0.6)
			var is_unstable: bool = is_1f_buzz or (fnum >= 3 and (not is_room))
			flicker_lamps.append({
				"light": spot,
				"base_energy": spot_e,
				"phase": float(shadow_budget) * 1.7 + lx * 0.3,
				"speed": 9.5 if is_1f_buzz else (3.5 + fmod(absf(lx + lz), 4.0)),
				"unstable": is_unstable,
				"is_corridor": not is_room,
			})
			flicker_lamps.append({
				"light": bounce,
				"base_energy": bounce_e,
				"phase": float(shadow_budget) * 1.7 + lx * 0.3,
				"speed": 9.5 if is_1f_buzz else (3.5 + fmod(absf(lx + lz), 4.0)),
				"unstable": is_unstable,
				"is_corridor": not is_room,
			})
			if is_1f_duty:
				_tutorial_beacon_lights.append({"light": spot, "base_energy": spot_e})
		else:
			# 7F 露天雨夜天台：真实生锈镀锌铁杆 + 搪瓷防雨灯罩 + 柔冷灯泡
			var pole := MeshInstance3D.new()
			var pm := CylinderMesh.new()
			pm.top_radius = 0.032
			pm.bottom_radius = 0.042
			pm.height = ly
			pole.mesh = pm
			pole.material_override = pole_mat
			pole.position = Vector3(0.0, -ly * 0.5, 0.0)
			holder.add_child(pole)

			var hood := MeshInstance3D.new()
			var hm := CylinderMesh.new()
			hm.top_radius = 0.045
			hm.bottom_radius = 0.22
			hm.height = 0.11
			hood.mesh = hm
			hood.material_override = pole_mat
			hood.position = Vector3(0.0, 0.02, 0.0)
			holder.add_child(hood)

			var bm := MeshInstance3D.new()
			var sm := SphereMesh.new()
			sm.radius = 0.06
			bm.mesh = sm
			bm.material_override = corr_bulb_mat
			bm.position = Vector3(0.0, -0.06, 0.0)
			holder.add_child(bm)

			var omni := OmniLight3D.new()
			omni.light_color = lamp_col
			var base_e: float = 2.65 * maxf(0.30, lamp_mult)
			omni.light_energy = base_e
			omni.omni_range = 9.5
			omni.omni_attenuation = 1.42
			omni.light_volumetric_fog_energy = 2.2
			if shadow_budget < 6:
				omni.shadow_enabled = true
				omni.shadow_bias = 0.04
				shadow_budget += 1
			omni.position = Vector3(0.0, -0.22, 0.0)
			holder.add_child(omni)

			_corridor_lamp_lights.append({"light": omni, "base_color": lamp_col})
			flicker_lamps.append({
				"light": omni,
				"base_energy": base_e,
				"phase": float(shadow_budget) * 1.7 + lx * 0.3,
				"speed": 3.5 + fmod(absf(lx + lz), 4.0),
				"unstable": false,
				"is_corridor": true,
			})

	# 1F 《港诡实录》专属视觉引导光效：老周传达室暖琥珀门缝溢光 + 101 堂屋幽红香火溢光 + 东尽头轮椅暗红轮廓光
	if fnum == 1 and not open_sky:
		# 1. 传达室桌边暖琥珀台灯核心池（聚焦桌案并保留墙角深邃阴影，告别平亮橙墙）
		var duty_desk_light := OmniLight3D.new()
		duty_desk_light.name = "DutyOfficeDeskGlow"
		duty_desk_light.light_color = Color(1.0, 0.62, 0.24)
		duty_desk_light.light_energy = 2.15
		duty_desk_light.omni_range = 3.8
		duty_desk_light.omni_attenuation = 1.75
		duty_desk_light.light_volumetric_fog_energy = 1.65
		duty_desk_light.position = Vector3(-2.22, 1.26, 6.15)
		root.add_child(duty_desk_light)
		_tutorial_beacon_lights.append({"light": duty_desk_light, "base_energy": 2.15})

		# 2. 传达室门口暖光溢向幽暗门厅（引导新手自然走向传达室，教程期呼吸脉动）
		var door_spill := SpotLight3D.new()
		door_spill.name = "DutyDoorWarmSpill"
		door_spill.light_color = Color(1.0, 0.64, 0.26)
		door_spill.light_energy = 2.65
		door_spill.spot_angle = 54.0
		door_spill.spot_angle_attenuation = 1.15
		door_spill.spot_range = 4.8
		door_spill.spot_attenuation = 1.35
		door_spill.light_volumetric_fog_energy = 2.5
		door_spill.shadow_enabled = false
		root.add_child(door_spill)
		door_spill.look_at_from_position(Vector3(-1.42, 2.18, 3.20), Vector3(0.45, 0.0, 3.20), Vector3.UP)
		_tutorial_beacon_lights.append({"light": door_spill, "base_energy": 2.65})

		var door_seam_glow := OmniLight3D.new()
		door_seam_glow.name = "DutyDoorThresholdGlow"
		door_seam_glow.light_color = Color(1.0, 0.58, 0.20)
		door_seam_glow.light_energy = 1.15
		door_seam_glow.omni_range = 3.6
		door_seam_glow.omni_attenuation = 1.5
		door_seam_glow.light_volumetric_fog_energy = 1.5
		door_seam_glow.position = Vector3(-1.24, 0.34, 3.20)
		root.add_child(door_seam_glow)
		_tutorial_beacon_lights.append({"light": door_seam_glow, "base_energy": 1.15})

		# 3. 101 堂屋门外/供桌幽暗香火暗红溢光（与冷青绿主走廊形成极致冷暖红反差）
		var hall101_spill := OmniLight3D.new()
		hall101_spill.name = "Hall101CrimsonSpill"
		hall101_spill.light_color = Color(0.95, 0.14, 0.10)
		hall101_spill.light_energy = 1.25
		hall101_spill.omni_range = 4.6
		hall101_spill.omni_attenuation = 1.45
		hall101_spill.light_volumetric_fog_energy = 1.9
		hall101_spill.position = Vector3(-6.40, 0.88, -1.24)
		root.add_child(hall101_spill)
		flicker_lamps.append({
			"light": hall101_spill,
			"base_energy": 1.25,
			"phase": 2.1,
			"speed": 6.4,
			"unstable": true,
			"is_corridor": false,
		})

		var hall101_altar_glow := OmniLight3D.new()
		hall101_altar_glow.name = "Hall101AltarCandleGlow"
		hall101_altar_glow.light_color = Color(0.96, 0.18, 0.10)
		hall101_altar_glow.light_energy = 1.85
		hall101_altar_glow.omni_range = 5.2
		hall101_altar_glow.light_volumetric_fog_energy = 1.85
		hall101_altar_glow.position = Vector3(-6.35, 1.32, -4.15)
		root.add_child(hall101_altar_glow)
		flicker_lamps.append({
			"light": hall101_altar_glow,
			"base_energy": 1.85,
			"phase": 4.3,
			"speed": 7.2,
			"unstable": true,
			"is_corridor": false,
		})

		# 4. 东走廊尽头幽暗暗红侧逆光（勾勒阴影中废弃轮椅剪影）
		var east_end_rim := OmniLight3D.new()
		east_end_rim.name = "EastDeadEndCrimsonRim"
		east_end_rim.light_color = Color(0.95, 0.14, 0.10)
		east_end_rim.light_energy = 1.05
		east_end_rim.omni_range = 4.6
		east_end_rim.omni_attenuation = 1.45
		east_end_rim.light_volumetric_fog_energy = 1.85
		east_end_rim.position = Vector3(13.68, 1.42, 0.92)
		root.add_child(east_end_rim)
		flicker_lamps.append({
			"light": east_end_rim,
			"base_energy": 1.05,
			"phase": 1.3,
			"speed": 4.8,
			"unstable": true,
			"is_corridor": false,
		})

# ==================== 电表箱（箱门开合 + 铝盘实转 + 蓝白火花 + 倒转纸灰） ====================

func _build_meter_spark_particles() -> GPUParticles3D:
	var gp := GPUParticles3D.new()
	gp.name = "MeterSparkFX"
	gp.amount = 24
	gp.lifetime = 0.42
	gp.explosiveness = 0.55
	gp.randomness = 0.65
	gp.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	gp.visibility_aabb = AABB(Vector3(-1.2, -1.2, -0.5), Vector3(2.4, 2.4, 1.8))

	var pm := ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pm.emission_box_extents = Vector3(0.22, 0.20, 0.06)
	pm.direction = Vector3(0.0, 0.25, 1.0)
	pm.spread = 58.0
	pm.initial_velocity_min = 0.8
	pm.initial_velocity_max = 2.4
	pm.gravity = Vector3(0.0, -6.5, 0.0)
	pm.scale_min = 0.6
	pm.scale_max = 1.3
	gp.process_material = pm

	var mesh := BoxMesh.new()
	mesh.size = Vector3(0.012, 0.012, 0.055)
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.68, 0.92, 1.0)
	mat.emission_enabled = true
	mat.emission = Color(0.45, 0.86, 1.0)
	mat.emission_energy_multiplier = 4.2
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mesh.material = mat
	gp.draw_pass_1 = mesh
	return gp

func _build_meter_ash_particles() -> GPUParticles3D:
	var gp := GPUParticles3D.new()
	gp.name = "MeterReverseAshFX"
	gp.amount = 28
	gp.lifetime = 2.4
	gp.randomness = 0.45
	gp.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	gp.visibility_aabb = AABB(Vector3(-1.0, -0.6, -0.5), Vector3(2.0, 2.2, 1.5))

	var pm := ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pm.emission_box_extents = Vector3(0.26, 0.14, 0.08)
	pm.direction = Vector3(0.0, 1.0, 0.18)
	pm.spread = 32.0
	pm.initial_velocity_min = 0.18
	pm.initial_velocity_max = 0.48
	pm.gravity = Vector3(0.0, 0.12, 0.0)
	pm.angular_velocity_min = -1.6
	pm.angular_velocity_max = 1.6
	gp.process_material = pm

	var mesh := QuadMesh.new()
	mesh.size = Vector2(0.028, 0.020)
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.10, 0.08, 0.07, 0.78)
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mesh.material = mat
	gp.draw_pass_1 = mesh
	return gp

func _build_meters() -> void:
	var root := Node3D.new()
	root.name = "MeterBoxes"
	add_child(root)

	var tpl: PackedScene = _load_glb("prop_meterbox_90s.glb")
	var meters: Array = floor_data.get("meters", [])
	for m in meters:
		var mid: String = String(m["id"])
		var mx: float = float(m["x"])
		var my: float = float(m.get("y", 1.54))
		var mz: float = float(m["z"])
		var rot_y: float = float(m.get("rotY", 0.0))
		var manifest: Dictionary = m.get("manifest", {}) if typeof(m.get("manifest", null)) == TYPE_DICTIONARY else {}
		var mode: String = String(manifest.get("mode", "normal"))
		var is_master: bool = bool(manifest.get("isMasterMeter", false))

		var holder := Node3D.new()
		holder.name = mid
		holder.position = Vector3(mx, my, mz)
		holder.rotation.y = rot_y
		root.add_child(holder)

		var door_pivot: Node3D = null
		var discs: Array = []
		if tpl != null:
			var inst: Node = tpl.instantiate()
			if inst is Node3D:
				holder.add_child(inst)
				var dp: Node = inst.find_child("MeterDoorPivot", true, false)
				if dp is Node3D:
					door_pivot = dp as Node3D
				for di in range(4):
					var dn: Node = inst.find_child("MeterDisc_%d" % di, true, false)
					if dn is Node3D:
						discs.append(dn as Node3D)
		else:
			var mat := StandardMaterial3D.new()
			mat.albedo_color = Color(0.24, 0.32, 0.30)
			_add_box(holder, Vector3.ZERO, Vector3(0.62, 0.78, 0.24), mat, false)

		var disc_speeds: Array = []
		var dials: Array = manifest.get("dials", [])
		for di in range(discs.size()):
			var spd: float = 1.0
			if di < dials.size() and typeof(dials[di]) == TYPE_DICTIONARY:
				spd = float((dials[di] as Dictionary).get("discSpeed", 1.0))
			disc_speeds.append(spd)

		# 指示灯（正常绿 / 电弧蓝白 / 倒转血红 / 断电红灯）
		var led_col: Color = Color(0.25, 0.92, 0.50)
		if is_master or mode == "reverse_ash" or mode == "blackout_red":
			led_col = Color(1.0, 0.16, 0.14)
		elif mode == "fast_spark":
			led_col = Color(0.36, 0.78, 1.0)

		var base_e: float = 1.65 if mode != "normal" else 0.60
		var light := OmniLight3D.new()
		light.light_color = led_col
		light.light_energy = base_e
		light.omni_range = 4.0 if mode != "normal" else 2.15
		light.light_volumetric_fog_energy = 1.65 if mode != "normal" else 0.75
		light.position = Vector3(0.0, 0.05, 0.30)
		holder.add_child(light)

		if mode == "fast_spark":
			var sparks: GPUParticles3D = _build_meter_spark_particles()
			sparks.position = Vector3(0.0, 0.06, 0.14)
			holder.add_child(sparks)
			flicker_lamps.append({
				"light": light,
				"base_energy": base_e,
				"phase": mx * 1.9 + mz,
				"speed": 14.5,
				"unstable": true,
				"is_corridor": false,
			})
			var arc_st: AudioStream = _load_audio_stream("sfx/meter_arc_jolt.ogg")
			if arc_st != null:
				var arc_dup: AudioStream = arc_st.duplicate() as AudioStream
				if arc_dup is AudioStreamOggVorbis:
					(arc_dup as AudioStreamOggVorbis).loop = true
				var p3 := AudioStreamPlayer3D.new()
				p3.stream = arc_dup
				p3.volume_db = -14.0
				p3.max_distance = 10.5
				p3.unit_size = 2.6
				p3.attenuation_filter_cutoff_hz = 2200.0
				p3.position = Vector3(0.0, 0.0, 0.18)
				holder.add_child(p3)
				if is_inside_tree():
					p3.play()
				else:
					p3.autoplay = true
				_spatial_audio_players.append({"player": p3, "door_id": "", "base_vol": -14.0})
		elif mode == "reverse_ash":
			var ash: GPUParticles3D = _build_meter_ash_particles()
			ash.position = Vector3(0.0, 0.04, 0.16)
			holder.add_child(ash)

		var lbl := Label3D.new()
		lbl.text = String(m.get("label", "电表箱"))
		lbl.font = _ui_font
		lbl.font_size = 38
		lbl.pixel_size = 0.0028
		lbl.modulate = Color(1.0, 0.85, 0.55) if is_master else Color(0.86, 0.90, 0.82)
		lbl.outline_size = 8
		lbl.position = Vector3(0.0, 0.58, 0.16)
		holder.add_child(lbl)

		meters_by_id[mid] = {
			"root": holder,
			"light": light,
			"label": lbl,
			"data": m,
			"checked": false,
			"decision": "",
			"door_pivot": door_pivot,
			"discs": discs,
			"disc_speeds": disc_speeds,
			"door_open": false,
			"cur_door_angle": 0.0,
			"target_door_angle": 0.0,
			"base_light_energy": base_e,
			"mode": mode,
			"is_master": is_master,
		}

func set_meter_door_open(meter_id: String, open_state: bool) -> void:
	if not meters_by_id.has(meter_id):
		return
	var rec: Dictionary = meters_by_id[meter_id]
	rec["door_open"] = open_state
	rec["target_door_angle"] = -1.62 if open_state else 0.0
	var lt: Variant = rec.get("light", null)
	if lt != null and is_instance_valid(lt):
		var base_e: float = float(rec.get("base_light_energy", 1.0))
		(lt as OmniLight3D).light_energy = base_e * (1.55 if open_state else 1.0)

# ==================== 配电闸（拉闸手柄动画） ====================

func _build_breakers() -> void:
	var root := Node3D.new()
	root.name = "Breakers"
	add_child(root)

	var tpl: PackedScene = _load_glb("prop_breaker_90s.glb")
	var breakers: Array = floor_data.get("breakers", [])
	for b in breakers:
		var bid: String = String(b["id"])
		var holder := Node3D.new()
		holder.name = bid
		holder.position = Vector3(float(b["x"]), float(b.get("y", 1.48)), float(b["z"]))
		holder.rotation.y = float(b.get("rotY", 0.0))
		root.add_child(holder)

		var lever_pivot: Node3D = null
		var lever_init_x: float = 0.84
		if tpl != null:
			var inst: Node = tpl.instantiate()
			if inst is Node3D:
				holder.add_child(inst)
				var lp: Node = inst.find_child("BreakerLeverPivot", true, false)
				if lp is Node3D:
					lever_pivot = lp as Node3D
					lever_init_x = lever_pivot.rotation.x
		else:
			var mat := StandardMaterial3D.new()
			mat.albedo_color = Color(0.28, 0.26, 0.22)
			_add_box(holder, Vector3.ZERO, Vector3(0.42, 0.60, 0.20), mat, false)

		var light := OmniLight3D.new()
		light.light_color = Color(1.0, 0.62, 0.16)
		light.light_energy = 1.4
		light.omni_range = 3.6
		light.position = Vector3(0.0, 0.0, 0.26)
		holder.add_child(light)

		breakers_by_id[bid] = {
			"root": holder,
			"light": light,
			"data": b,
			"pulled": false,
			"lever_pivot": lever_pivot,
			"lever_cur_x": lever_init_x,
			"lever_init_x": lever_init_x,
		}

# ==================== 衣柜、拾取物、1999 手绘标语与墙面公告贴花 ====================

func _build_wardrobes() -> void:
	var root := Node3D.new()
	root.name = "Wardrobes"
	add_child(root)

	var wood_w: PackedScene = _load_glb("prop_wardrobe_wood.glb")
	var iron_w: PackedScene = _load_glb("prop_locker_iron.glb")
	var wardrobes: Array = floor_data.get("wardrobes", [])
	for w in wardrobes:
		var wid: String = String(w["id"])
		var holder := Node3D.new()
		holder.name = wid
		holder.position = Vector3(float(w["x"]), 0.0, float(w["z"]))
		holder.rotation.y = float(w.get("rotY", 0.0))
		root.add_child(holder)

		var is_iron_locker: bool = String(w.get("label", "")).contains("铁")
		var tpl: PackedScene = iron_w if is_iron_locker else wood_w
		if tpl != null:
			var inst: Node = tpl.instantiate()
			if inst is Node3D:
				holder.add_child(inst)
		else:
			var mat := StandardMaterial3D.new()
			mat.albedo_color = Color(0.24, 0.16, 0.11)
			_add_box(holder, Vector3(0.0, 1.0, 0.0), Vector3(1.0, 2.0, 0.62), mat, false)

		wardrobes_by_id[wid] = {"root": holder, "data": w}

func _build_keys_batteries_and_note() -> void:
	var root := Node3D.new()
	root.name = "Pickups"
	add_child(root)

	var key_mat := StandardMaterial3D.new()
	key_mat.albedo_color = Color(0.76, 0.60, 0.24)
	key_mat.metallic = 0.88
	key_mat.roughness = 0.32
	key_mat.emission_enabled = true
	key_mat.emission = Color(0.58, 0.44, 0.14)
	key_mat.emission_energy_multiplier = 0.45

	for k in floor_data.get("keys", []):
		var kid: String = String(k["id"])
		var g := Node3D.new()
		g.position = Vector3(float(k["x"]), float(k.get("y", 0.9)), float(k["z"]))
		g.rotation.y = 0.38
		root.add_child(g)

		# ~12cm 老式黄铜钥匙精细轮廓（环形钥匙柄 + 圆柱茎 + 双齿槽），告别发光大砖块
		var bow := MeshInstance3D.new()
		var tm := TorusMesh.new()
		tm.inner_radius = 0.014
		tm.outer_radius = 0.025
		tm.rings = 14
		tm.ring_segments = 8
		bow.mesh = tm
		bow.material_override = key_mat
		bow.position = Vector3(-0.042, 0.0, 0.0)
		bow.scale = Vector3(1.15, 0.55, 0.92)
		bow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		g.add_child(bow)

		var shaft := MeshInstance3D.new()
		var sm := CylinderMesh.new()
		sm.top_radius = 0.0052
		sm.bottom_radius = 0.0052
		sm.height = 0.078
		shaft.mesh = sm
		shaft.material_override = key_mat
		shaft.rotation_degrees.z = 90.0
		shaft.position = Vector3(0.014, 0.0, 0.0)
		shaft.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		g.add_child(shaft)

		_add_box(g, Vector3(0.044, 0.0, 0.011), Vector3(0.012, 0.0045, 0.018), key_mat, false, 0.0, false)
		_add_box(g, Vector3(0.029, 0.0, 0.009), Vector3(0.008, 0.0045, 0.013), key_mat, false, 0.0, false)

		var kl := OmniLight3D.new()
		kl.light_color = Color(0.98, 0.80, 0.36)
		kl.light_energy = 0.45
		kl.omni_range = 1.65
		kl.light_volumetric_fog_energy = 0.35
		kl.position.y = 0.16
		g.add_child(kl)
		keys_by_id[kid] = {"root": g, "data": k, "collected": false}

	var bat_mat := StandardMaterial3D.new()
	bat_mat.albedo_color = Color(0.16, 0.34, 0.42)
	bat_mat.metallic = 0.38
	bat_mat.roughness = 0.42
	bat_mat.emission_enabled = true
	bat_mat.emission = Color(0.18, 0.44, 0.56)
	bat_mat.emission_energy_multiplier = 0.28
	for b in floor_data.get("batteries", []):
		var bid: String = String(b["id"])
		var g := Node3D.new()
		g.position = Vector3(float(b["x"]), 0.08, float(b["z"]))
		root.add_child(g)
		var cyl := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.045
		cm.bottom_radius = 0.045
		cm.height = 0.16
		cyl.mesh = cm
		cyl.material_override = bat_mat
		cyl.rotation_degrees.z = 90.0
		g.add_child(cyl)
		batteries_by_id[bid] = {"root": g, "data": b, "collected": false}

	var note_pos: Variant = floor_data.get("storyNotePos", null)
	var note_spec: Variant = floor_data.get("storyNote", null)
	if typeof(note_pos) == TYPE_DICTIONARY and typeof(note_spec) == TYPE_DICTIONARY:
		var np: Dictionary = note_pos
		var g := Node3D.new()
		g.position = Vector3(float(np["x"]), 0.86, float(np["z"]))
		root.add_child(g)
		var paper_mat := StandardMaterial3D.new()
		paper_mat.albedo_color = Color(0.92, 0.85, 0.68)
		paper_mat.emission_enabled = true
		paper_mat.emission = Color(0.88, 0.76, 0.48)
		paper_mat.emission_energy_multiplier = 0.9
		_add_box(g, Vector3.ZERO, Vector3(0.30, 0.02, 0.40), paper_mat, false, 0.22, false)
		var nl := OmniLight3D.new()
		nl.light_color = Color(1.0, 0.84, 0.50)
		nl.light_energy = 1.15
		nl.omni_range = 2.8
		nl.position.y = 0.28
		g.add_child(nl)
		note_pickup = {"root": g, "pos": np, "data": note_spec, "collected": false}

func _make_stencil_smudge_mat(is_crimson: bool) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.14, 0.07, 0.06, 0.36) if is_crimson else Color(0.12, 0.11, 0.08, 0.34)
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.roughness = 0.96
	mat.cull_mode = BaseMaterial3D.CULL_BACK
	return mat

func _build_signs_and_decals() -> void:
	var root := Node3D.new()
	root.name = "SignsAndDecals"
	add_child(root)

	var crimson_backing := _make_stencil_smudge_mat(true)
	var ochre_backing := _make_stencil_smudge_mat(false)

	# 1999 氧化暗红/土黄手刷墙面标语（带淡旧墙漆底晕，告别惨白悬浮字）
	var fnum_signs: int = int(floor_data.get("floorNumber", 1))
	for s in floor_data.get("signs", []):
		var is_stencil: bool = String(s.get("kind", "")) == "floor_stencil"
		var main_t: String = String(s.get("text", ""))
		var sub_t: String = String(s.get("subtext", ""))
		var full_t: String = main_t if sub_t == "" else "%s\n%s" % [main_t, sub_t]
		var sx: float = float(s["x"])
		var sy: float = float(s.get("y", 1.9))
		var sz: float = float(s["z"])
		var pix_sz: float = 0.0038
		var bg_scale: float = 1.0
		# 1F 南门厅西墙红漆标语错开传达室传物窗（窗位 z=4.58 -> [4.12, 5.04]），向南微上移至 z=6.72, y=2.12 彻底零叠字
		if fnum_signs == 1 and String(s.get("id", "")) == "sign-1f-entry":
			sy = 2.12
			sz = 6.72
			pix_sz = 0.0031
			bg_scale = 0.82

		var holder := Node3D.new()
		holder.position = Vector3(sx, sy, sz)
		holder.rotation.y = float(s.get("rotY", 0.0))
		root.add_child(holder)

		# 斑驳底漆晕斑板
		var max_chars: int = maxi(main_t.length(), sub_t.length())
		var bw: float = clampf(float(max_chars) * 0.095 + 0.32, 0.72, 1.85) * bg_scale
		var bh: float = (0.48 if sub_t != "" else 0.30) * bg_scale
		var bg_quad := MeshInstance3D.new()
		var qm := QuadMesh.new()
		qm.size = Vector2(bw, bh)
		bg_quad.mesh = qm
		bg_quad.material_override = crimson_backing if is_stencil else ochre_backing
		bg_quad.position = Vector3(0.0, 0.0, 0.014)
		bg_quad.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		holder.add_child(bg_quad)

		var lbl := Label3D.new()
		lbl.text = full_t
		lbl.font = _ui_font
		lbl.font_size = 48 if is_stencil else 42
		lbl.pixel_size = pix_sz
		lbl.modulate = Color(0.72, 0.17, 0.13) if is_stencil else Color(0.80, 0.62, 0.32)
		lbl.outline_size = 6
		lbl.outline_modulate = Color(0.09, 0.05, 0.04, 0.85)
		lbl.position = Vector3(0.0, 0.0, 0.022)
		holder.add_child(lbl)

	# 墙面民俗公告 / 安全海报 / 1999 牛皮癣小广告（来自 data-exporter 的 decals[]）
	var decals: Array = floor_data.get("decals", [])
	if not decals.is_empty():
		for dc in decals:
			var tex_name: String = String(dc.get("texture", ""))
			if tex_name == "notice_fake_black.png":
				tex_name = "notice_fake_blackstamp.png"
			if tex_name == "":
				continue
			var rot_y: float = float(dc.get("rotY", 0.0))
			var w: float = float(dc.get("width", 0.54))
			var h: float = float(dc.get("height", 0.72))
			var dcx: float = float(dc["x"])
			var dcy: float = float(dc.get("y", 1.55))
			var dcz: float = float(dc["z"])
			# 1F 南门厅南墙已切洞改装锁死单元铁栅大门，原「通知」公告移至东墙信报箱南侧防悬空穿模
			if int(floor_data.get("floorNumber", 1)) == 1 and String(dc.get("id", "")) == "decal-f1-notice-main":
				dcx = 1.51
				dcy = 1.56
				dcz = 7.50
				rot_y = -PI * 0.5
				w = 0.56
				h = 0.76
			# 外偏 0.022m 保证紧贴 3D 浮雕剥落墙皮外沿且绝不被墙皮凸起吞没或 Z-fighting
			var nrm := Vector3(sin(rot_y), 0.0, cos(rot_y))
			var pos := Vector3(dcx, dcy, dcz) + nrm * 0.022
			var kind: String = String(dc.get("kind", ""))
			var glow_e: float = 0.08 if (kind == "notice" or kind == "poster") else 0.0
			_make_quad_decal(root, tex_name, pos, Vector2(w, h), rot_y, glow_e)
	else:
		# 兼容降级（在 data-exporter 尚未导出 decals[] 时，依托真实入口标语墙面贴上已验证存在的通知与安全海报）
		var signs: Array = floor_data.get("signs", [])
		var fnum: int = int(floor_data.get("floorNumber", 1))
		if not signs.is_empty():
			var s0: Dictionary = signs[0]
			var s_rot: float = float(s0.get("rotY", 0.0))
			var right_v := Vector3(cos(s_rot), 0.0, -sin(s_rot))
			var nrm_v := Vector3(sin(s_rot), 0.0, cos(s_rot))
			var notice_tex: String = "notice_fake_blackstamp.png" if (fnum == 5 or fnum == 6 or bool(floor_data.get("hasForgedNotice", false))) else "notice_normal.png"
			var base_p := Vector3(float(s0["x"]), 1.48, float(s0["z"])) + nrm_v * 0.025
			_make_quad_decal(root, notice_tex, base_p + right_v * 0.92, Vector2(0.50, 0.66), s_rot, 0.06)
			var poster_tex: String = "poster_safety_burnt.png" if fnum >= 6 else "poster_safety_normal.png"
			_make_quad_decal(root, poster_tex, base_p - right_v * 0.92, Vector2(0.54, 0.72), s_rot, 0.04)

# ==================== Blender 90s 家具与扩展组件 ====================

func _collect_emissive_mats(node: Node, out: Array) -> void:
	if node is MeshInstance3D:
		var mi := node as MeshInstance3D
		if mi.mesh != null:
			for si in range(mi.mesh.get_surface_count()):
				var mat: Material = mi.get_active_material(si)
				if mat is StandardMaterial3D and (mat as StandardMaterial3D).emission_enabled:
					var dup: StandardMaterial3D = (mat as StandardMaterial3D).duplicate() as StandardMaterial3D
					mi.set_surface_override_material(si, dup)
					out.append({
						"mat": dup,
						"base_energy": dup.emission_energy_multiplier,
					})
	for c in node.get_children():
		_collect_emissive_mats(c, out)

func _build_furniture_glbs() -> void:
	var root := Node3D.new()
	root.name = "Furniture90sGLB"
	add_child(root)

	var reactive_id_set: Dictionary = {}
	for rp_decl in floor_data.get("reactiveProps", []):
		var r_fid: String = String(rp_decl.get("furnitureId", ""))
		if r_fid != "":
			reactive_id_set[r_fid] = true

	var furniture: Array = floor_data.get("furniture", [])
	for idx in range(furniture.size()):
		var f: Dictionary = furniture[idx]
		var fid: String = String(f.get("id", "furn-%d" % idx))
		var glb_name: String = String(f.get("glb", ""))
		var kind: String = String(f.get("kind", ""))
		var fx: float = float(f["x"])
		var fy: float = float(f.get("y", 0.0))
		var fz: float = float(f["z"])
		var rot_y: float = float(f.get("rotY", 0.0))
		var tpl: PackedScene = _load_glb(glb_name)

		var n3: Node3D = null
		if tpl != null:
			var inst: Node = tpl.instantiate()
			if inst is Node3D:
				n3 = inst as Node3D
				n3.name = fid
				n3.position = Vector3(fx, fy, fz)
				n3.rotation.y = rot_y
				root.add_child(n3)

		var attached_lights: Array = []
		var emissive_mats: Array = []
		if n3 != null and (EMISSIVE_ESCALATE_KINDS.has(kind) or STROBE_KINDS.has(kind) or reactive_id_set.has(fid)):
			_collect_emissive_mats(n3, emissive_mats)

		# 501 灵堂、401 烧纸火盆、白/红灯笼、404 焦坛、7F 主控台预建静态池光源（运行期零新建灯光！）
		if EMISSIVE_ESCALATE_KINDS.has(kind) or STROBE_KINDS.has(kind):
			var glow := OmniLight3D.new()
			var base_e: float = 1.75
			var g_range: float = 5.2
			var g_atten: float = 1.55
			var g_y: float = fy + 1.05
			if kind == "furn_7f_master_console":
				glow.light_color = Color(0.95, 0.24, 0.16)
				base_e = 1.6
				g_range = 5.8
			elif kind == "furn_403_emergency_lamp":
				glow.light_color = Color(0.32, 0.94, 0.56)
				base_e = 1.35
				g_range = 5.2
			elif kind == "furn_405_white_lantern":
				glow.light_color = Color(0.84, 0.90, 0.86)
				base_e = 1.15
				g_range = 4.4
				g_atten = 1.85
				g_y = fy - 0.16 if fy > 1.8 else (fy + 1.0)
			elif kind == "furn_lantern":
				glow.light_color = Color(1.0, 0.42, 0.18)
				base_e = 1.65
				g_range = 5.0
				g_atten = 1.70
				g_y = fy - 0.18 if fy > 1.8 else (fy + 1.0)
			elif kind == "furn_401_brazier":
				glow.light_color = Color(1.0, 0.28, 0.12)
				base_e = 1.65
				g_range = 4.2
				g_atten = 1.95
				g_y = fy + 0.52
			elif kind == "furn_501_mourning_altar":
				glow.light_color = Color(1.0, 0.36, 0.16)
				base_e = 1.55
				g_range = 4.4
				g_atten = 1.90
				g_y = fy + 0.92
			else:
				glow.light_color = Color(1.0, 0.28, 0.14)
				base_e = 1.85
				g_range = 5.0
				g_atten = 1.75
			glow.light_energy = base_e
			glow.omni_range = g_range
			glow.omni_attenuation = g_atten
			glow.light_volumetric_fog_energy = 1.75
			glow.position = Vector3(fx, minf(g_y, 2.75), fz)
			root.add_child(glow)
			var fl_entry := {
				"light": glow,
				"base_energy": base_e,
				"orig_base_energy": base_e,
				"phase": fx * 0.9 + fz * 0.4,
				"speed": 7.5,
				"unstable": true,
				"is_corridor": false,
			}
			flicker_lamps.append(fl_entry)
			attached_lights.append(fl_entry)

		if n3 != null:
			furniture_by_id[fid] = {
				"root": n3,
				"data": f,
				"kind": kind,
				"base_rot_y": rot_y,
				"lights": attached_lights,
				"emissive_mats": emissive_mats,
			}

		# 真实物理碰撞体（不阻挡地毯/吊灯等无 footprint 装饰）
		var fp: Variant = f.get("footprint", null)
		if typeof(fp) == TYPE_DICTIONARY:
			var fpd: Dictionary = fp
			var dim: Dictionary = f.get("dim", {})
			var hw: float = float(fpd.get("halfW", 0.4))
			var hd: float = float(fpd.get("halfD", 0.3))
			var h_y: float = clampf(float(dim.get("heightY", 1.0)), 0.35, 2.2)
			var sb := StaticBody3D.new()
			sb.position = Vector3(fx, fy + h_y * 0.5, fz)
			sb.rotation.y = rot_y
			var cs := CollisionShape3D.new()
			var sh := BoxShape3D.new()
			sh.size = Vector3(hw * 1.85, h_y, hd * 1.85)
			cs.shape = sh
			sb.add_child(cs)
			root.add_child(sb)

func _build_extra_props() -> void:
	var extras: Array = floor_data.get("extraProps", [])
	if extras.is_empty():
		return
	var root := Node3D.new()
	root.name = "ExtraProps90sGLB"
	add_child(root)

	for idx in range(extras.size()):
		var ep: Dictionary = extras[idx]
		var glb_name: String = String(ep.get("glb", ""))
		var tpl: PackedScene = _load_glb(glb_name)
		if tpl == null:
			continue
		var ex: float = float(ep.get("x", 0.0))
		var ey: float = float(ep.get("y", 0.0))
		var ez: float = float(ep.get("z", 0.0))
		var rot_y: float = float(ep.get("rotY", 0.0))
		var sc: float = maxf(0.1, float(ep.get("scale", 1.0)))

		var inst: Node = tpl.instantiate()
		if inst is Node3D:
			var n3 := inst as Node3D
			n3.name = String(ep.get("id", "extra-%d" % idx))
			n3.position = Vector3(ex, ey, ez)
			n3.rotation.y = rot_y
			n3.scale = Vector3(sc, sc, sc)
			root.add_child(n3)

		if bool(ep.get("hasCollider", false)):
			var hw: float = maxf(0.15, float(ep.get("halfW", 0.45)) * sc)
			var hd: float = maxf(0.15, float(ep.get("halfD", 0.35)) * sc)
			var hy: float = clampf(float(ep.get("heightY", 1.1)) * sc, 0.35, 2.4)
			var sb := StaticBody3D.new()
			sb.position = Vector3(ex, ey + hy * 0.5, ez)
			sb.rotation.y = rot_y
			var cs := CollisionShape3D.new()
			var sh := BoxShape3D.new()
			sh.size = Vector3(hw * 2.0, hy, hd * 2.0)
			cs.shape = sh
			sb.add_child(cs)
			root.add_child(sb)

# ==================== 顶棚真实旧管道/电线 + 1F 高密度生活杂物 + AmbientCG 污渍贴花 ====================

func _submit_cc0_multimesh(parent: Node3D, node_name: String, sm_data: Dictionary, xforms: Array, cast_sh: bool = false) -> void:
	if sm_data.is_empty() or xforms.is_empty():
		return
	var mesh: Mesh = sm_data.get("mesh", null) as Mesh
	if mesh == null:
		return
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = mesh
	mm.instance_count = xforms.size()
	for i in range(xforms.size()):
		mm.set_instance_transform(i, xforms[i] as Transform3D)
	var mmi := MultiMeshInstance3D.new()
	mmi.name = node_name
	mmi.multimesh = mm
	var mats: Array = sm_data.get("mats", [])
	if mats.size() == 1 and mats[0] != null:
		mmi.material_override = mats[0] as Material
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if cast_sh else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mmi)

func _build_overhead_pipes_and_cables() -> void:
	if bool(floor_data.get("openSky", false)):
		return
	var man: Dictionary = _load_cc0_manifest()
	if man.is_empty():
		return

	var pipe_metal_sm: Dictionary = _get_cc0_submesh_data("modular_pipes", "pipe_thin_200cm_metal")
	var pipe_pvc_sm: Dictionary = _get_cc0_submesh_data("modular_pipes", "pipe_thin_200cm_pvc")
	var pipe_valve_sm: Dictionary = _get_cc0_submesh_data("modular_pipes", "pipe_thin_valve_1_metal")
	var cable_long_sm: Dictionary = _get_cc0_submesh_data("modular_electric_cables", "cable_straight_long")
	var cable_curve_sm: Dictionary = _get_cc0_submesh_data("modular_electric_cables", "cable_double_scurve")

	if pipe_metal_sm.is_empty() and cable_long_sm.is_empty():
		return

	var root := Node3D.new()
	root.name = "OverheadPipesAndCables"
	add_child(root)

	var corr_map: Dictionary = {}
	for s in floor_data.get("slabs", []):
		if not bool(s.get("isRoom", false)) and bool(s.get("hasCeiling", true)):
			corr_map[Vector2i(int(s.get("col", 0)), int(s.get("row", 0)))] = s

	var metal_xforms: Array = []
	var pvc_xforms: Array = []
	var valve_xforms: Array = []
	var cable_xforms: Array = []
	var cable_sag_xforms: Array = []

	# 沿走廊上墙角（y = 2.74..2.94m，严守过梁 3.04m 下方与门牌 2.57m 上方）铺设真实生锈水管与垂挂黑电缆
	var cell_idx: int = 0
	for key in corr_map.keys():
		var k := key as Vector2i
		var s: Dictionary = corr_map[k]
		var cx: float = float(s["centerX"])
		var cz: float = float(s["centerZ"])
		var has_n: bool = corr_map.has(Vector2i(k.x, k.y - 1))
		var has_s: bool = corr_map.has(Vector2i(k.x, k.y + 1))
		var has_w: bool = corr_map.has(Vector2i(k.x - 1, k.y))
		var has_e: bool = corr_map.has(Vector2i(k.x + 1, k.y))

		# 北墙沿东西走向：双层管道（金属上管 y=2.94m + PVC下管 y=2.84m）
		if not has_n and (has_e or has_w):
			var wall_z: float = cz - 1.44
			# pipe_thin_200cm_metal 沿 +X 延伸 2.0m -> 缩放 X=1.60 刚好覆盖 3.2m 整跨
			var b_m := Basis.from_scale(Vector3(1.60, 1.18, 1.18))
			metal_xforms.append(Transform3D(b_m, Vector3(cx - 1.60, 2.94, wall_z)))
			var b_p := Basis.from_scale(Vector3(1.60, 1.05, 1.05))
			pvc_xforms.append(Transform3D(b_p, Vector3(cx - 1.60, 2.83, wall_z + 0.02)))
			if (cell_idx % 3) == 0 and not pipe_valve_sm.is_empty():
				var bv := Basis(Vector3.FORWARD, PI * 0.5) * Basis.from_scale(Vector3(0.95, 0.95, 0.95))
				valve_xforms.append(Transform3D(bv, Vector3(cx + 0.72, 2.94, wall_z + 0.03)))

		# 南墙沿东西走向：黑胶电缆束（y=2.89m）+ 贴墙局部下垂 S 弯线（绝不横穿半空！）
		if not has_s and (has_e or has_w):
			var wall_zs: float = cz + 1.48
			# Godot Vector3.FORWARD=(0,0,-1)，绕其旋 +PI/2 将局部 +Y 映射为世界 +X（精准沿南墙延伸 3.2m）
			var bc := Basis(Vector3.FORWARD, PI * 0.5) * Basis.from_scale(Vector3(1.35, 5.27, 1.35))
			cable_xforms.append(Transform3D(bc, Vector3(cx - 1.60, 2.89, wall_zs)))
			if (cell_idx % 2) == 0 and not cable_curve_sm.is_empty():
				# 正交贴墙矩阵：local +X 仅外探 2.5cm，local +Y 沿墙 -X，local -Z 紧贴墙面向下垂挂
				var b_sag := Basis(Vector3(0.0, 0.0, -1.0), Vector3(-1.0, 0.0, 0.0), Vector3(0.0, 1.0, 0.0)) * Basis.from_scale(Vector3(1.15, 1.85, 1.15))
				cable_sag_xforms.append(Transform3D(b_sag, Vector3(cx + 0.18, 2.89, wall_zs + 0.01)))

		# 东西两侧南北向走廊（含 1F 南门厅与东西连廊）
		if not has_w and (has_n or has_s):
			var wall_xw: float = cx - 1.44
			var bm_ns := Basis(Vector3.UP, -PI * 0.5) * Basis.from_scale(Vector3(1.60, 1.15, 1.15))
			metal_xforms.append(Transform3D(bm_ns, Vector3(wall_xw, 2.94, cz - 1.60)))
			var bp_ns := Basis(Vector3.UP, -PI * 0.5) * Basis.from_scale(Vector3(1.60, 1.02, 1.02))
			pvc_xforms.append(Transform3D(bp_ns, Vector3(wall_xw + 0.02, 2.83, cz - 1.60)))

		if not has_e and (has_n or has_s):
			var wall_xe: float = cx + 1.48
			# 绕 UP 旋 -PI/2 把 +X 转成 +Z，精准从 cz-1.60 沿东墙延伸至 cz+1.60
			var bc_ns := Basis(Vector3.UP, -PI * 0.5) * Basis(Vector3.FORWARD, PI * 0.5) * Basis.from_scale(Vector3(1.35, 5.27, 1.35))
			cable_xforms.append(Transform3D(bc_ns, Vector3(wall_xe, 2.89, cz - 1.60)))

		cell_idx += 1

	# 1F 细节：从顶棚黑电缆引出垂直穿线管接入主电表箱与配电箱
	if int(floor_data.get("floorNumber", 1)) == 1 and not cable_long_sm.is_empty():
		# 门厅主电表箱 (1.45, 1.54, 3.20) 顶部引线至 y=2.90m
		cable_xforms.append(Transform3D(Basis(Vector3.UP, PI) * Basis.from_scale(Vector3(1.35, 1.68, 1.35)), Vector3(1.49, 1.92, 3.16)))
		# 主走廊北墙配电箱 (-1.24, -1.466) & (6.35, -1.466) 顶部引线至 y=2.92m
		cable_xforms.append(Transform3D(Basis(Vector3.UP, PI * 0.5) * Basis.from_scale(Vector3(1.35, 1.82, 1.35)), Vector3(-1.24, 1.82, -1.49)))
		cable_xforms.append(Transform3D(Basis(Vector3.UP, PI * 0.5) * Basis.from_scale(Vector3(1.35, 1.78, 1.35)), Vector3(6.35, 1.84, -1.49)))

	_submit_cc0_multimesh(root, "CorridorMetalPipes", pipe_metal_sm, metal_xforms, false)
	_submit_cc0_multimesh(root, "CorridorPvcPipes", pipe_pvc_sm, pvc_xforms, false)
	_submit_cc0_multimesh(root, "CorridorPipeValves", pipe_valve_sm, valve_xforms, false)
	_submit_cc0_multimesh(root, "CorridorElectricCables", cable_long_sm, cable_xforms, false)
	_submit_cc0_multimesh(root, "CorridorDroopingCables", cable_curve_sm, cable_sag_xforms, false)

func _build_1f_aaa_corridor_dressing() -> void:
	var man: Dictionary = _load_cc0_manifest()
	if man.is_empty():
		return
	var root := Node3D.new()
	root.name = "Floor1AAADressing"
	add_child(root)

	# 所有坐标均严格对齐 singleplayer_floors.json 1F 墙体、门洞、门扇摆动弧线与原有家具，零穿墙、零浮空、零堵路！
	# 1. 南门厅（Foyer: x ∈ [-1.51, 1.51], z ∈ [1.6, 7.91]；避让传达室门 (-1.6, 3.2) 与电表箱 (1.45, 3.2)）
	_place_cc0_prop(root, "cardboard_box_01", Vector2(-1.26, 5.15), 0.0, 0.14, 1.0, true, false)
	_place_cc0_prop(root, "plastic_crate_01", Vector2(-1.28, 4.62), 0.0, -0.08, 1.15, true, false)
	_place_cc0_prop(root, "trashbag", Vector2(-1.22, 5.62), 0.0, 0.62, 0.84, true, false)
	_place_cc0_prop(root, "wooden_broom", Vector2(-1.29, 7.35), 0.0, PI * 0.5, 0.96, false, false, Vector3(-8.5, 0.0, 0.0))

	_place_cc0_variant_group(root, "metal_trash_can", "rust", Vector3(-0.5, 0.0, 0.0), Vector2(1.18, 4.92), 0.0, PI * 0.5, 0.80, true, false)
	_place_cc0_prop(root, "trashbag", Vector2(1.22, 5.82), 0.0, 1.25, 0.82, true, false)
	_place_cc0_prop(root, "wicker_basket_01", Vector2(1.20, 7.45), 0.0, 0.30, 1.15, false, false)

	# 2. 中心十字路口北墙（z = -1.51，玩家一进门直视前景 + 主走廊宽景前景）
	var pbox_w: Node3D = _place_cc0_prop(root, "power_box_01", Vector2(-1.24, -1.466), 1.38, 0.0, 0.92, true, false)
	if pbox_w != null:
		var d_w: Node = pbox_w.find_child("power_box_01_door", true, false)
		if d_w is Node3D:
			(d_w as Node3D).rotation = Vector3(0.0, -0.05, 0.0)
	_place_cc0_prop(root, "small_lpg_tank", Vector2(1.38, -1.24), 0.0, 0.42, 0.96, true, true)
	_place_cc0_submesh(root, "compost_bags", "compost_bags_standing", Vector2(0.86, -1.24), 0.0, 0.10, 0.78, true, false)
	_place_cc0_prop(root, "plastic_crate_01", Vector2(-0.98, -1.24), 0.0, 0.06, 1.15, true, false)
	_place_cc0_prop(root, "cardboard_box_01", Vector2(-0.98, -1.24), 0.304, -0.18, 0.92, true, false)
	_place_cc0_prop(root, "wicker_basket_01", Vector2(-0.44, -1.26), 0.0, 0.35, 1.15, false, false)

	# 3. 东段主走廊（核心长镜头视觉区：x ∈ [1.8, 14.2], z ∈ [-1.51, 1.51]；严避 3.2/6.4/9.6 全部房门）
	# 北墙长实墙段 x ∈ [4.4, 8.3]
	_place_cc0_prop(root, "wooden_ladder", Vector2(5.05, -1.22), 0.0, 0.04, 0.92, true, true)
	var pbox_e: Node3D = _place_cc0_prop(root, "power_box_01", Vector2(6.35, -1.466), 1.40, 0.0, 0.95, true, false)
	if pbox_e != null:
		var d_e: Node = pbox_e.find_child("power_box_01_door", true, false)
		if d_e is Node3D:
			(d_e as Node3D).rotation = Vector3(0.0, -0.05, 0.0)
	_place_cc0_variant_group(root, "metal_trash_can", "rust", Vector3(-0.5, 0.0, 0.0), Vector2(6.18, -1.20), 0.0, 0.0, 0.80, true, false)
	_place_cc0_prop(root, "trashbag", Vector2(6.74, -1.20), 0.0, -0.78, 0.90, true, false)
	_place_cc0_prop(root, "cardboard_box_01", Vector2(7.36, -1.22), 0.0, 0.16, 1.02, true, false)
	_place_cc0_prop(root, "plastic_crate_01", Vector2(7.90, -1.24), 0.0, -0.10, 1.15, true, false)
	_place_cc0_prop(root, "fire_alarm", Vector2(10.85, -1.50), 1.98, 0.0, 1.45, false, false)

	# 南墙门间壁龛（避让 103/104/105 铁门）
	_place_cc0_prop(root, "korean_fire_extinguisher_01", Vector2(2.06, 1.26), 0.0, PI - 0.24, 0.94, true, false)
	_place_cc0_prop(root, "fire_alarm", Vector2(2.06, 1.50), 1.96, PI, 1.45, false, false)
	_place_cc0_prop(root, "small_lpg_tank", Vector2(4.68, 1.22), 0.0, -0.52, 0.96, true, true)
	_place_cc0_prop(root, "trashbag", Vector2(5.16, 1.20), 0.0, 0.88, 0.88, true, false)
	_place_cc0_prop(root, "wooden_broom", Vector2(4.28, 1.29), 0.0, PI, 0.96, false, false, Vector3(-8.5, 0.0, 0.0))
	_place_cc0_variant_group(root, "vintage_suitcase", "_01_", Vector3(0.4585, 0.0, 0.0), Vector2(7.86, 1.26), 0.0, PI + 0.12, 1.0, true, false)
	_place_cc0_submesh(root, "compost_bags", "compost_bags_standing", Vector2(8.38, 1.24), 0.0, PI - 0.14, 0.78, true, false)
	_place_cc0_prop(root, "wicker_basket_01", Vector2(7.44, 1.26), 0.0, 0.25, 1.15, false, false)

	# 东走廊尽头阴影恐怖视觉焦点：逆光剪影废弃老轮椅（《甜蜜家园 / 港诡实录》经典惊悚构图）
	_place_cc0_prop(root, "wheelchair_01", Vector2(13.26, 0.72), 0.0, -2.05, 0.92, true, true)
	_place_cc0_prop(root, "cardboard_box_01", Vector2(11.75, 1.22), 0.0, 0.22, 1.0, true, false)
	_place_cc0_prop(root, "trashbag", Vector2(11.24, 1.24), 0.0, -0.45, 0.86, true, false)

	# 4. 西段主走廊（x ∈ [-14.2, -2.0], z ∈ [-1.51, 1.51]；避让 101/102/水房门与贴花）
	_place_cc0_prop(root, "korean_fire_extinguisher_01", Vector2(-4.82, -1.26), 0.0, 0.15, 0.94, true, false)
	_place_cc0_prop(root, "small_lpg_tank", Vector2(-8.15, -1.24), 0.0, 0.70, 0.95, true, true)
	_place_cc0_prop(root, "plastic_crate_01", Vector2(-8.68, -1.24), 0.0, 0.05, 1.15, true, false)
	_place_cc0_prop(root, "cardboard_box_01", Vector2(-10.25, -1.22), 0.0, -0.22, 1.0, true, false)

	_place_cc0_variant_group(root, "metal_trash_can", "rust", Vector3(-0.5, 0.0, 0.0), Vector2(-5.22, 1.20), 0.0, PI, 0.80, true, false)
	_place_cc0_prop(root, "trashbag", Vector2(-4.36, 1.22), 0.0, -0.60, 0.88, true, false)
	_place_cc0_variant_group(root, "vintage_suitcase", "_02_", Vector3(-0.4559, 0.0, 0.0), Vector2(-7.50, 1.26), 0.0, PI - 0.18, 1.0, true, false)
	_place_cc0_submesh(root, "compost_bags", "compost_bags_floor", Vector2(-8.12, 1.12), 0.0, 0.30, 0.78, false, false)
	_place_cc0_prop(root, "wooden_ladder", Vector2(-12.25, 1.22), 0.0, PI - 0.06, 0.92, true, true)

	# 5. 老周传达室（Room A: x ∈ [-8.0, -1.6], z ∈ [1.6, 8.0]；严格避让门扇摆动区 x∈[-3.0,-1.6], z∈[2.2,4.2]）
	# 老周办公桌桌面（y = 0.785m，避让原有 prop_duty_desk_set_90s 台灯与红色暖水瓶，不重复放水瓶）
	_place_cc0_prop(root, "retro_multimeter", Vector2(-2.22, 5.64), 0.785, -1.85, 1.05, true, false)
	# 传达室办公桌旁封箱纸箱上的老式无线电台（比例 0.82 厚重清晰，平顶实箱承载）
	_place_cc0_prop(root, "cardboard_box_01", Vector2(-2.08, 4.80), 0.0, 0.08, 1.08, true, false)
	_place_cc0_prop(root, "vintage_radio_transceiver", Vector2(-2.08, 4.80), 0.365, -PI * 0.5 + 0.14, 0.82, true, false)
	# 传达室东墙办公桌正上方复古圆挂钟（推门望向桌案正入画面）
	_place_cc0_prop(root, "wall_clock", Vector2(-1.70, 5.65), 1.98, -PI * 0.5, 1.18, false, false)
	# 传达室生活化杂物（扫帚退入北墙后角，绝不挡镜头前景边缘）
	_place_cc0_prop(root, "plastic_crate_01", Vector2(-2.06, 7.42), 0.0, -0.15, 1.15, true, false)
	_place_cc0_prop(root, "wooden_broom", Vector2(-3.62, 1.90), 0.0, 0.0, 0.95, false, false, Vector3(-8.5, 0.0, 0.0))
	_place_cc0_variant_group(root, "vintage_suitcase", "_01_", Vector3(0.4585, 0.0, 0.0), Vector2(-4.85, 7.56), 0.0, PI + 0.10, 1.0, true, false)

	# 6. 101 堂屋香案黄铜烛台 & 茶几暖水瓶（供桌 y=0.802m，茶几 y=0.427m）
	_place_cc0_prop(root, "plastic_thermos", Vector2(-7.88, -2.52), 0.427, 0.85, 1.05, true, false)
	_place_cc0_submesh(root, "brass_candleholders", "brass_candleholder_02", Vector2(-5.68, -4.40), 0.802, 0.0, 0.92, false, false)
	_place_cc0_submesh(root, "brass_candleholders", "brass_candleholder_01", Vector2(-7.02, -4.40), 0.802, 0.3, 0.95, false, false)
	_place_cc0_submesh(root, "brass_candleholders", "brass_candleholder_02", Vector2(-5.58, -1.32), 0.0, 0.25, 0.85, false, false)

func _add_wall_grime_decal(
	parent: Node3D,
	decal_id: String,
	wall_pos: Vector3,
	wall_normal: Vector3,
	width_m: float,
	height_m: float,
	alpha_val: float = 0.78,
	tint: Color = Color(0.75, 0.72, 0.65)
) -> void:
	var alb: Texture2D = _load_cc0_decal_tex("%s_albedo.png" % decal_id)
	if alb == null:
		return
	var nrm: Texture2D = _load_cc0_decal_tex("%s_normal.png" % decal_id)
	var orm: Texture2D = _get_cc0_decal_orm(decal_id)

	var dec := Decal.new()
	dec.name = "Grime_%s" % decal_id
	dec.texture_albedo = alb
	if nrm != null:
		dec.texture_normal = nrm
	if orm != null:
		dec.texture_orm = orm
	dec.size = Vector3(width_m, 0.24, height_m)
	dec.cull_mask = 1
	dec.albedo_mix = 0.85
	dec.modulate = Color(tint.r, tint.g, tint.b, alpha_val)
	dec.upper_fade = 0.25
	dec.lower_fade = 0.25
	dec.normal_fade = 0.45

	# 精确正交投影矩阵：local -Y 射入墙体，local +Z 垂直向下（水渍自然下垂），local +X 沿墙面右向
	var by: Vector3 = wall_normal.normalized()
	var bz := Vector3(0.0, -1.0, 0.0)
	var bx: Vector3 = by.cross(bz).normalized()
	dec.transform = Transform3D(Basis(bx, by, bz), wall_pos)
	parent.add_child(dec)

func _add_floor_grime_decal(
	parent: Node3D,
	decal_id: String,
	floor_pos: Vector3,
	width_m: float,
	depth_m: float,
	rot_y: float = 0.0,
	alpha_val: float = 0.86,
	tint: Color = Color(0.78, 0.76, 0.72)
) -> void:
	var alb: Texture2D = _load_cc0_decal_tex("%s_albedo.png" % decal_id)
	if alb == null:
		return
	var nrm: Texture2D = _load_cc0_decal_tex("%s_normal.png" % decal_id)
	var orm: Texture2D = _get_cc0_decal_orm(decal_id)

	var dec := Decal.new()
	dec.name = "FloorGrime_%s" % decal_id
	dec.texture_albedo = alb
	if nrm != null:
		dec.texture_normal = nrm
	if orm != null:
		dec.texture_orm = orm
	dec.size = Vector3(width_m, 0.24, depth_m)
	dec.cull_mask = 1
	dec.albedo_mix = 0.88
	dec.modulate = Color(tint.r, tint.g, tint.b, alpha_val)
	dec.upper_fade = 0.20
	dec.lower_fade = 0.20
	dec.normal_fade = 0.45
	dec.position = floor_pos
	dec.rotation.y = rot_y
	parent.add_child(dec)

# ==================== 1F 叙事化物理阻挡与 1999 筒子楼真实建筑改造 ====================

func _register_barrier_inspect(
	bid: String,
	root_node: Node3D,
	focus_pos: Vector3,
	los_pos: Vector3,
	prompt_txt: String,
	toast_txt: String,
	sfx_key: String = "locked_iron",
	max_dist: float = 2.75,
	shake_amp: float = 0.025,
	col_rid: RID = RID(),
	silent_look: bool = false
) -> void:
	inspect_barriers_by_id[bid] = {
		"id": bid,
		"root": root_node,
		"pos": focus_pos,
		"los_pos": los_pos,
		"prompt": prompt_txt,
		"toast": toast_txt,
		"sfx": sfx_key,
		"max_dist": max_dist,
		"shake": shake_amp,
		"col_rid": col_rid,
		"silent_look": silent_look,
	}

func _place_barrier_glb(
	parent: Node3D,
	glb_name: String,
	pos: Vector3,
	rot_y: float = 0.0,
	scale_vec: Vector3 = Vector3.ONE,
	cast_sh: bool = true,
	col_size: Vector3 = Vector3.ZERO,
	col_local_offset: Vector3 = Vector3.ZERO
) -> Dictionary:
	var tpl: PackedScene = _load_glb(glb_name)
	if tpl == null:
		return {}
	var inst: Node = tpl.instantiate()
	if not (inst is Node3D):
		if inst != null:
			inst.free()
		return {}
	var holder := Node3D.new()
	holder.name = glb_name.get_basename()
	holder.position = pos
	holder.rotation.y = rot_y
	parent.add_child(holder, true)

	var n3 := inst as Node3D
	n3.scale = scale_vec
	if not cast_sh:
		_disable_shadows_recursive(n3)
	if glb_name.begins_with("window_"):
		# 压低 Godot glTF 默认 0.50 metallic_specular，防止近距 31.0 能量手电直射产生刺眼镜面泛白
		var w_meshes: Array = []
		_collect_mesh_instances_recursive(n3, w_meshes)
		for wm in w_meshes:
			var wmi := wm as MeshInstance3D
			if wmi.mesh == null:
				continue
			for si in range(wmi.mesh.get_surface_count()):
				var rm: Material = wmi.get_active_material(si)
				if rm is StandardMaterial3D:
					var sm := rm as StandardMaterial3D
					if sm.resource_name.to_lower().contains("glass") or sm.transparency == BaseMaterial3D.TRANSPARENCY_ALPHA:
						var dup_w: StandardMaterial3D = sm.duplicate() as StandardMaterial3D
						dup_w.metallic_specular = 0.18
						wmi.set_surface_override_material(si, dup_w)
	holder.add_child(n3)

	var col_rid := RID()
	if col_size != Vector3.ZERO:
		var sb := StaticBody3D.new()
		sb.position = col_local_offset
		var cs := CollisionShape3D.new()
		var sh := BoxShape3D.new()
		sh.size = col_size
		cs.shape = sh
		sb.add_child(cs)
		holder.add_child(sb)
		col_rid = sb.get_rid()

	return {"root": holder, "col_rid": col_rid}

func _make_alcove_rain_strip(parent: Node3D, pos: Vector3, extents: Vector3) -> void:
	var gp := GPUParticles3D.new()
	gp.name = "ExteriorRainCurtain"
	gp.amount = 64
	gp.lifetime = 0.55
	gp.preprocess = 0.5
	gp.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	gp.visibility_aabb = AABB(Vector3(-extents.x - 0.4, -3.2, -extents.z - 0.4), Vector3(extents.x * 2.0 + 0.8, 4.0, extents.z * 2.0 + 0.8))

	var pm := ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pm.emission_box_extents = extents
	pm.direction = Vector3(0.0, -1.0, 0.0)
	pm.spread = 2.5
	pm.initial_velocity_min = 6.5
	pm.initial_velocity_max = 9.5
	pm.gravity = Vector3(0.0, -9.8, 0.0)
	gp.process_material = pm

	var drop := BoxMesh.new()
	drop.size = Vector3(0.004, 0.24, 0.004)
	var dmat := StandardMaterial3D.new()
	dmat.albedo_color = Color(0.62, 0.80, 0.98, 0.30)
	dmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	dmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	drop.material = dmat
	gp.draw_pass_1 = drop
	gp.position = pos
	parent.add_child(gp)

func _make_alcove_mats() -> Dictionary:
	var dark_brick := StandardMaterial3D.new()
	dark_brick.albedo_texture = _make_concrete_tex(Color(0.16, 0.18, 0.19), 911)
	dark_brick.roughness = 0.86
	dark_brick.normal_enabled = true
	dark_brick.normal_texture = _make_noise_tex(912, 0.09, true, 2.4)
	dark_brick.normal_scale = 0.72
	_apply_triplanar(dark_brick, 0.45)

	var wet_conc := StandardMaterial3D.new()
	wet_conc.albedo_texture = _make_concrete_tex(Color(0.14, 0.16, 0.18), 923)
	wet_conc.roughness = 0.32
	wet_conc.metallic_specular = 0.60
	_apply_triplanar(wet_conc, 0.42)

	var night_back := StandardMaterial3D.new()
	night_back.albedo_color = Color(0.04, 0.07, 0.11)
	night_back.roughness = 0.95
	night_back.emission_enabled = true
	night_back.emission = Color(0.08, 0.14, 0.22)
	night_back.emission_energy_multiplier = 0.85

	var threshold_stone := StandardMaterial3D.new()
	threshold_stone.albedo_texture = _make_concrete_tex(Color(0.26, 0.27, 0.26), 937)
	threshold_stone.roughness = 0.52
	_apply_triplanar(threshold_stone, 0.65)

	var iron_dark := StandardMaterial3D.new()
	iron_dark.albedo_color = Color(0.11, 0.14, 0.13)
	iron_dark.metallic = 0.72
	iron_dark.roughness = 0.58

	return {
		"brick": dark_brick,
		"wet_conc": wet_conc,
		"night_back": night_back,
		"threshold": threshold_stone,
		"iron": iron_dark,
	}

func _build_1f_hero_foyer_unit_gate(root: Node3D, mats: Dictionary) -> void:
	var sec := Node3D.new()
	sec.name = "HeroBarrier_FoyerUnitGate"
	root.add_child(sec)

	# 1. 单元双扇绿漆铁栅夹丝玻璃大门 + 铁链挂锁 + 拆迁封条 + 花岗岩门槛石（墙心 z=8.0, 朝北 rotY=PI）
	var gate_res: Dictionary = _place_barrier_glb(sec, "barrier_unit_gate_sealed.glb", Vector3(0.0, 0.0, 8.0), PI, Vector3.ONE, true)
	var gate_node: Node3D = gate_res.get("root", sec) as Node3D
	# 运行时提透压暗单元大门夹丝玻璃（防 31.0 能量手电直射打成乳白毛玻璃，清晰透视南院门头、路灯、罩车与 3 号楼）
	var gate_meshes: Array = []
	_collect_mesh_instances_recursive(gate_node, gate_meshes)
	for gm in gate_meshes:
		var gmi := gm as MeshInstance3D
		if gmi.mesh == null:
			continue
		for si in range(gmi.mesh.get_surface_count()):
			var raw_m: Material = gmi.get_active_material(si)
			if raw_m is StandardMaterial3D:
				var sm := raw_m as StandardMaterial3D
				var mname: String = sm.resource_name.to_lower()
				if mname.contains("glass") or gmi.name.to_lower().contains("glass") or sm.transparency == BaseMaterial3D.TRANSPARENCY_ALPHA:
					if mname.contains("seal") or mname.contains("paper") or mname.contains("sign"):
						continue
					var dup_g: StandardMaterial3D = sm.duplicate() as StandardMaterial3D
					dup_g.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
					dup_g.cull_mode = BaseMaterial3D.CULL_DISABLED
					dup_g.albedo_color = Color(0.06, 0.09, 0.11, 0.14)
					dup_g.roughness = 0.07
					dup_g.metallic = 0.05
					dup_g.metallic_specular = 0.24
					gmi.set_surface_override_material(si, dup_g)

	# 门槛内沿微潮石条，严密承接切洞下方跳过踢脚线的区域
	_add_box(sec, Vector3(0.0, 0.014, 7.91), Vector3(2.26, 0.028, 0.26), mats["threshold"], false, 0.0, false)

	# 2. 已拆除旧封闭暗匣侧墙/背板，直接打通连通南院门头雨棚与 1999 幸福里小区雨夜主世界！
	# 门外两级湿水泥入户台阶，平滑由门槛石 (+0.028) 过渡至南院大院地坪 (-0.04)
	_add_box(sec, Vector3(0.0, -0.055, 8.72), Vector3(3.15, 0.08, 1.35), mats["wet_conc"], false, 0.0, false)
	_add_box(sec, Vector3(0.0, -0.060, 9.68), Vector3(3.25, 0.06, 0.72), mats["wet_conc"], false, 0.0, false)

	# 门外斜射进铁栅的英雄冷蓝路灯 SpotLight3D（跨层 Layer 1+3，把铁栅与铁链投影拉到门厅潮湿水磨石地面）
	var street_spot := SpotLight3D.new()
	street_spot.name = "FoyerGateRainStreetlight"
	street_spot.light_color = Color(0.46, 0.72, 0.98)
	street_spot.light_energy = 5.4
	street_spot.spot_angle = 48.0
	street_spot.spot_angle_attenuation = 1.15
	street_spot.spot_range = 7.4
	street_spot.spot_attenuation = 1.28
	street_spot.light_volumetric_fog_energy = 2.4
	street_spot.light_cull_mask = 5
	street_spot.shadow_enabled = true
	street_spot.shadow_bias = 0.03
	sec.add_child(street_spot)
	street_spot.look_at_from_position(Vector3(0.75, 2.52, 9.85), Vector3(-0.22, 0.25, 6.45), Vector3.UP)

	_register_barrier_inspect(
		"barrier-1f-unit-gate",
		gate_node,
		Vector3(0.0, 1.32, 7.82),
		Vector3(0.0, 1.32, 7.56),
		"[E] 试推 · 锁死单元大门",
		"单元铁门从外头缠了两道粗铁链，透过夹丝玻璃能看见南院雨幕和对面三号楼……天亮前是出不去了。",
		"locked_iron",
		2.85,
		0.032
	)

func _build_1f_hero_east_stairwell(root: Node3D, mats: Dictionary) -> void:
	var sec := Node3D.new()
	sec.name = "HeroBarrier_EastStairwell"
	root.add_child(sec)

	# 1. 焊死防盗铁栅 + X形木板 + 「危梯塌方 禁止通行」红牌（墙心 x=14.4, z=-3.2, 朝西 rotY=-PI/2）
	var bar_res: Dictionary = _place_barrier_glb(sec, "barrier_stair_barricade.glb", Vector3(14.4, 0.0, -3.20), -PI * 0.5, Vector3.ONE, true)
	var bar_node: Node3D = bar_res.get("root", sec) as Node3D

	# 2. 洞后 2.3m 断裂水泥步梯与塌落楼板景深暗匣（原点底前中 Z∈[-2.30, 0] -> 旋转 -PI/2 后向 +X 延伸，对齐外墙面 14.49）
	_place_barrier_glb(sec, "barrier_stair_rubble_backdrop.glb", Vector3(14.49, 0.0, -3.20), -PI * 0.5, Vector3.ONE, true)

	# 暗匣外围全封闭护壳，绝不漏出世界虚空
	_add_box(sec, Vector3(15.70, -0.06, -3.20), Vector3(2.60, 0.12, 3.20), mats["wet_conc"], false, 0.0, false)
	_add_box(sec, Vector3(15.70, 3.22, -3.20), Vector3(2.60, 0.16, 3.20), mats["brick"], false, 0.0, false)
	_add_box(sec, Vector3(15.70, 1.60, -4.65), Vector3(2.60, 3.30, 0.18), mats["brick"], false, 0.0, false)
	_add_box(sec, Vector3(15.70, 1.60, -1.75), Vector3(2.60, 3.30, 0.18), mats["brick"], false, 0.0, false)
	_add_box(sec, Vector3(16.92, 1.60, -3.20), Vector3(0.18, 3.30, 3.10), mats["brick"], false, 0.0, false)
	_add_box(sec, Vector3(14.31, 0.014, -3.20), Vector3(0.24, 0.028, 2.08), mats["threshold"], false, 0.0, false)

	# 危梯内部斜射冷青绿灯光（把铁栅与木板缝隙光斑打到东廊水磨石地面）
	var stair_spot := SpotLight3D.new()
	stair_spot.name = "EastStairCollapseSpot"
	stair_spot.light_color = Color(0.46, 0.88, 0.68)
	stair_spot.light_energy = 5.0
	stair_spot.spot_angle = 52.0
	stair_spot.spot_angle_attenuation = 1.15
	stair_spot.spot_range = 6.6
	stair_spot.spot_attenuation = 1.32
	stair_spot.light_volumetric_fog_energy = 2.4
	stair_spot.shadow_enabled = true
	stair_spot.shadow_bias = 0.03
	sec.add_child(stair_spot)
	stair_spot.look_at_from_position(Vector3(15.65, 2.68, -3.20), Vector3(12.95, 0.25, -3.20), Vector3.UP)

	var stair_fill := OmniLight3D.new()
	stair_fill.light_color = Color(0.42, 0.78, 0.62)
	stair_fill.light_energy = 0.80
	stair_fill.omni_range = 4.0
	stair_fill.shadow_enabled = false
	stair_fill.position = Vector3(15.30, 1.48, -3.20)
	sec.add_child(stair_fill)

	_register_barrier_inspect(
		"barrier-1f-east-stair",
		bar_node,
		Vector3(14.20, 1.32, -3.20),
		Vector3(13.94, 1.32, -3.20),
		"[E] 查看 · 封死危梯口",
		"旧楼梯口被角钢焊死又交叉钉了粗木板，缝里看进去二楼平台塌了半边，堆满水泥袋和碎砖。",
		"locked_iron",
		2.85,
		0.028
	)

func _build_1f_hero_west_wing_gate(root: Node3D, mats: Dictionary) -> void:
	var sec := Node3D.new()
	sec.name = "HeroBarrier_WestWingGate"
	root.add_child(sec)

	# 1. 下半砌红砖 + 上半锈铁栅木板 + 「西翼危房 拆迁封闭」红牌（墙心 x=-14.4, z=0.0, 朝东 rotY=+PI/2）
	var west_res: Dictionary = _place_barrier_glb(sec, "barrier_west_wing_sealed_gate.glb", Vector3(-14.4, 0.0, 0.0), PI * 0.5, Vector3.ONE, true)
	var west_node: Node3D = west_res.get("root", sec) as Node3D

	# 2. 洞后 2.1m 废弃西翼走廊暗匣（x = -16.6 .. -14.4）
	_add_box(sec, Vector3(-15.55, -0.06, 0.0), Vector3(2.30, 0.12, 3.20), mats["wet_conc"], false, 0.0, false)
	_add_box(sec, Vector3(-15.55, 3.22, 0.0), Vector3(2.30, 0.16, 3.20), mats["brick"], false, 0.0, false)
	_add_box(sec, Vector3(-15.55, 1.60, -1.55), Vector3(2.30, 3.30, 0.18), mats["brick"], false, 0.0, false)
	_add_box(sec, Vector3(-15.55, 1.60, 1.55), Vector3(2.30, 3.30, 0.18), mats["brick"], false, 0.0, false)
	_add_box(sec, Vector3(-16.65, 1.60, 0.0), Vector3(0.18, 3.30, 3.10), mats["night_back"], false, 0.0, false)
	_add_box(sec, Vector3(-14.31, 0.014, 0.0), Vector3(0.24, 0.028, 2.08), mats["threshold"], false, 0.0, false)

	var west_spot := SpotLight3D.new()
	west_spot.name = "WestWingSealedSpot"
	west_spot.light_color = Color(0.38, 0.62, 0.92)
	west_spot.light_energy = 4.6
	west_spot.spot_angle = 50.0
	west_spot.spot_angle_attenuation = 1.15
	west_spot.spot_range = 6.4
	west_spot.spot_attenuation = 1.32
	west_spot.light_volumetric_fog_energy = 2.2
	west_spot.shadow_enabled = true
	west_spot.shadow_bias = 0.03
	sec.add_child(west_spot)
	west_spot.look_at_from_position(Vector3(-15.72, 2.52, 0.24), Vector3(-12.85, 0.45, -0.15), Vector3.UP)

	var west_fill := OmniLight3D.new()
	west_fill.light_color = Color(0.34, 0.54, 0.84)
	west_fill.light_energy = 0.65
	west_fill.omni_range = 3.5
	west_fill.shadow_enabled = false
	west_fill.position = Vector3(-15.28, 1.62, 0.0)
	sec.add_child(west_fill)

	_register_barrier_inspect(
		"barrier-1f-west-wing",
		west_node,
		Vector3(-14.20, 1.32, 0.0),
		Vector3(-13.94, 1.32, 0.0),
		"[E] 查看 · 封堵西翼连廊",
		"通往西翼三号楼的连廊砌了半堵红砖又焊死铁栅，砖缝里直往里灌湿冷夜风。",
		"locked_iron",
		2.85,
		0.026
	)

func _build_1f_hero_north_backyard_gate(root: Node3D, mats: Dictionary) -> void:
	var sec := Node3D.new()
	sec.name = "HeroBarrier_NorthBackyardGate"
	root.add_child(sec)

	# 1. 通透双扇绿漆铁栅后院门 + 铁链挂锁 + 残缺封条（墙心 z=-11.2, 朝南 rotY=0.0）
	var yard_res: Dictionary = _place_barrier_glb(sec, "barrier_backyard_gate_sealed.glb", Vector3(0.0, 0.0, -11.20), 0.0, Vector3.ONE, true)
	var yard_node: Node3D = yard_res.get("root", sec) as Node3D

	_add_box(sec, Vector3(0.0, 0.014, -11.11), Vector3(2.16, 0.028, 0.24), mats["threshold"], false, 0.0, false)

	# 2. 已拆除旧封闭暗匣侧墙/背板，直接打通连通北后院开放式单车棚、乔木与五号楼雨夜大世界！
	_add_box(sec, Vector3(0.0, -0.028, -11.86), Vector3(2.85, 0.08, 1.25), mats["wet_conc"], false, 0.0, false)

	# 门外冷月/后院路灯斜射入穿廊的英雄阴影光（Layer 1+3，清晰勾勒铁栅与铁链地面投影）
	var yard_spot := SpotLight3D.new()
	yard_spot.name = "BackyardGateMoonSpot"
	yard_spot.light_color = Color(0.42, 0.70, 0.98)
	yard_spot.light_energy = 4.6
	yard_spot.spot_angle = 52.0
	yard_spot.spot_angle_attenuation = 1.15
	yard_spot.spot_range = 7.0
	yard_spot.spot_attenuation = 1.28
	yard_spot.light_volumetric_fog_energy = 2.2
	yard_spot.light_cull_mask = 5
	yard_spot.shadow_enabled = true
	yard_spot.shadow_bias = 0.03
	sec.add_child(yard_spot)
	yard_spot.look_at_from_position(Vector3(-0.62, 2.52, -13.15), Vector3(0.18, 0.25, -9.45), Vector3.UP)

	_register_barrier_inspect(
		"barrier-1f-backyard-gate",
		yard_node,
		Vector3(0.0, 1.32, -11.02),
		Vector3(0.0, 1.32, -10.76),
		"[E] 试推 · 后院锁死铁栅门",
		"通往北后院单车棚的铁栅门锁死了，外面下着冷雨，棚顶滴水声和对面五号楼的黑影一清二楚。",
		"locked_iron",
		2.85,
		0.030
	)

func _collect_mesh_entries_with_xform(node: Node, parent_xform: Transform3D, out: Array) -> void:
	var cur_xform: Transform3D = parent_xform
	if node is Node3D:
		cur_xform = parent_xform * (node as Node3D).transform
	if node is MeshInstance3D:
		var mi := node as MeshInstance3D
		if mi.mesh != null:
			var mats: Array = []
			for si in range(mi.mesh.get_surface_count()):
				mats.append(mi.get_active_material(si))
			out.append({"mesh": mi.mesh, "xform": cur_xform, "mats": mats})
	for c in node.get_children():
		_collect_mesh_entries_with_xform(c, cur_xform, out)

func _build_1f_porcelain_wire_runs(root: Node3D) -> void:
	var tpl: PackedScene = _load_glb("barrier_porcelain_wire_run.glb")
	if tpl == null:
		return
	var inst: Node = tpl.instantiate()
	if inst == null:
		return
	var entries: Array = []
	_collect_mesh_entries_with_xform(inst, Transform3D.IDENTITY, entries)
	inst.free()
	if entries.is_empty():
		return

	# 沿 1F 主廊、北侧后院穿廊、西连廊、东连廊与南门厅高位 y=2.74m 批量铺设瓷瓶明装电线（高于气窗 2.64m，低于 PVC 管 2.83m）
	var xforms: Array = []
	var wy: float = 2.74
	# 1. 主廊北墙 z=-1.51 (rotY=0) & 南墙 z=1.51 (rotY=PI)
	for wx in [-12.8, -9.6, -6.4, -3.2, 0.0, 3.2, 6.4, 9.6, 12.8]:
		xforms.append(Transform3D(Basis(Vector3.UP, 0.0), Vector3(float(wx), wy, -1.51)))
		if absf(float(wx)) > 0.5:
			xforms.append(Transform3D(Basis(Vector3.UP, PI), Vector3(float(wx), wy, 1.51)))
	# 2. 北侧后院穿廊北墙 z=-11.11 (rotY=0) & 南墙 z=-8.09 (rotY=PI)
	for wx in [-12.8, -9.6, -6.4, -3.2, 0.0, 3.2, 6.4, 9.6, 12.8]:
		xforms.append(Transform3D(Basis(Vector3.UP, 0.0), Vector3(float(wx), wy, -11.11)))
		if absf(float(wx)) < 11.5:
			xforms.append(Transform3D(Basis(Vector3.UP, PI), Vector3(float(wx), wy, -8.09)))
	# 3. 东连廊 & 西连廊 & 南门厅纵墙
	for wz in [-6.4, -3.2]:
		xforms.append(Transform3D(Basis(Vector3.UP, -PI * 0.5), Vector3(14.31, wy, float(wz))))
		xforms.append(Transform3D(Basis(Vector3.UP, PI * 0.5), Vector3(11.29, wy, float(wz))))
		xforms.append(Transform3D(Basis(Vector3.UP, PI * 0.5), Vector3(-14.31, wy, float(wz))))
		xforms.append(Transform3D(Basis(Vector3.UP, -PI * 0.5), Vector3(-11.29, wy, float(wz))))
	for wz in [3.2, 6.4]:
		xforms.append(Transform3D(Basis(Vector3.UP, -PI * 0.5), Vector3(1.51, wy, float(wz))))
		xforms.append(Transform3D(Basis(Vector3.UP, PI * 0.5), Vector3(-1.51, wy, float(wz))))

	for ei in range(entries.size()):
		var ent: Dictionary = entries[ei]
		var mesh_e: Mesh = ent["mesh"] as Mesh
		var local_xf: Transform3D = ent["xform"] as Transform3D
		var mats_e: Array = ent["mats"] as Array
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = mesh_e
		mm.instance_count = xforms.size()
		for i in range(xforms.size()):
			mm.set_instance_transform(i, (xforms[i] as Transform3D) * local_xf)
		var mmi := MultiMeshInstance3D.new()
		mmi.name = "PorcelainWireRuns1F_%d" % ei
		mmi.multimesh = mm
		if mats_e.size() == 1 and mats_e[0] != null:
			mmi.material_override = mats_e[0] as Material
		mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		root.add_child(mmi)

func _build_1f_diegetic_barriers() -> void:
	var root := Node3D.new()
	root.name = "Floor1DiegeticBarriers"
	add_child(root)

	var mats: Dictionary = _make_alcove_mats()

	# A. 4 处英雄切洞封堵口 + 真 3D 景深暗匣与冷光层次
	_build_1f_hero_foyer_unit_gate(root, mats)
	_build_1f_hero_east_stairwell(root, mats)
	_build_1f_hero_west_wing_gate(root, mats)
	_build_1f_hero_north_backyard_gate(root, mats)

	# B. 东段实心核水暖管道井 & 水泥抹死垃圾道（(9,4)W 与 (9,3)W）
	var shaft_res: Dictionary = _place_barrier_glb(
		root, "barrier_shaft_iron_door.glb", Vector3(11.29, 0.0, -3.20), PI * 0.5,
		Vector3.ONE, true, Vector3(1.20, 2.15, 0.14), Vector3(0.0, 1.075, 0.07)
	)
	if not shaft_res.is_empty():
		_register_barrier_inspect(
			"barrier-1f-pipe-shaft",
			shaft_res["root"] as Node3D,
			Vector3(11.42, 1.25, -3.20),
			Vector3(11.66, 1.25, -3.20),
			"[E] 试推 · 焊死水暖管道井",
			"水暖管道井的铁门锈死焊住了，贴近能听见空井里呼呼灌穿堂风。",
			"locked_iron",
			2.65,
			0.022,
			shaft_res["col_rid"] as RID
		)

	var chute_res: Dictionary = _place_barrier_glb(
		root, "barrier_garbage_chute_sealed.glb", Vector3(11.29, 1.18, -6.40), PI * 0.5,
		Vector3.ONE, true, Vector3(0.86, 1.15, 0.16), Vector3(0.0, 0.0, 0.08)
	)
	if not chute_res.is_empty():
		_register_barrier_inspect(
			"barrier-1f-garbage-chute",
			chute_res["root"] as Node3D,
			Vector3(11.44, 1.20, -6.40),
			Vector3(11.68, 1.20, -6.40),
			"[E] 查看 · 封死垃圾道",
			"老式混凝土垃圾道拿水泥抹死了，焊条缝里还渗出陈年煤灰味。",
			"thud",
			2.65,
			0.015,
			chute_res["col_rid"] as RID
		)

	# C. 南门厅西墙传达室传物窗（z=4.58 -> [4.12, 5.04]，距门框 3.85 与红漆标语 z≥6.01 均彻底零重叠）
	_place_barrier_glb(root, "barrier_duty_window.glb", Vector3(-1.51, 1.48, 4.58), PI * 0.5, Vector3.ONE, true)

	# D. 10 扇 1999 真透空透明脏玻璃钢窗（精对齐 1.48x1.34m 墙心切洞，零旧假窗重叠）+ 窗下铸铁暖气片 + 低调 [E] 望向窗外
	# 1. WIN-E2 主廊东尽头（轮椅背后英雄钉板透缝窗 + 窗外斜射冷蓝光栅）
	var win_e2_res: Dictionary = _place_barrier_glb(root, "window_steel_boarded_through.glb", Vector3(14.40, 1.57, 0.0), -PI * 0.5, Vector3.ONE, true)
	_place_barrier_glb(root, "barrier_cast_iron_radiator.glb", Vector3(14.31, 0.0, 0.0), -PI * 0.5, Vector3.ONE, true, Vector3(0.96, 0.62, 0.18), Vector3(0.0, 0.31, 0.09))
	var east_win_spot := SpotLight3D.new()
	east_win_spot.name = "EastEndWindowColdSlats"
	east_win_spot.light_color = Color(0.42, 0.68, 0.98)
	east_win_spot.light_energy = 4.6
	east_win_spot.spot_angle = 44.0
	east_win_spot.spot_angle_attenuation = 1.15
	east_win_spot.spot_range = 7.6
	east_win_spot.spot_attenuation = 1.25
	east_win_spot.light_volumetric_fog_energy = 2.2
	east_win_spot.light_cull_mask = 5
	east_win_spot.shadow_enabled = true
	east_win_spot.shadow_bias = 0.03
	root.add_child(east_win_spot)
	east_win_spot.look_at_from_position(Vector3(16.65, 2.48, -0.24), Vector3(12.40, 0.32, 0.18), Vector3.UP)
	_register_barrier_inspect(
		"window-1f-east-end",
		win_e2_res.get("root", root) as Node3D,
		Vector3(14.22, 1.54, 0.0),
		Vector3(13.86, 1.54, 0.0),
		"[E] 透过木板缝望向东院",
		"木板缝外头一棵老槐树的湿枝条垂在路灯边，冷雨夹着夜风直往走廊里灌。",
		"", 2.75, 0.0, RID(), true
	)

	# 2. WIN-E1 东连廊东墙 (9,3) E（新增透空钢窗 + 窗下暖气片，距危梯暗匣北壁 1.01m 净空）
	var win_e1_res: Dictionary = _place_barrier_glb(root, "window_steel_grille_through.glb", Vector3(14.40, 1.57, -6.40), -PI * 0.5, Vector3.ONE, true)
	_place_barrier_glb(root, "barrier_cast_iron_radiator.glb", Vector3(14.31, 0.0, -6.40), -PI * 0.5, Vector3.ONE, true, Vector3(0.96, 0.62, 0.18), Vector3(0.0, 0.31, 0.09))
	_register_barrier_inspect(
		"window-1f-east-corr",
		win_e1_res.get("root", root) as Node3D,
		Vector3(14.22, 1.54, -6.40),
		Vector3(13.86, 1.54, -6.40),
		"[E] 望向窗外 · 东侧院落",
		"东院湿润的灌木丛后面立着红砖围墙，远处六号楼黑沉沉的，只有一扇高窗透着冷光。",
		"", 2.75, 0.0, RID(), true
	)

	# 3. WIN-W1 西连廊西墙 (1,3) W（距 meter-1f-west 3.2m、距 bat-1f-3 1.76m 净空）
	var win_w1_res: Dictionary = _place_barrier_glb(root, "window_steel_grille_through.glb", Vector3(-14.40, 1.57, -6.40), PI * 0.5, Vector3.ONE, true)
	_place_barrier_glb(root, "barrier_cast_iron_radiator.glb", Vector3(-14.31, 0.0, -6.40), PI * 0.5, Vector3.ONE, true, Vector3(0.96, 0.62, 0.18), Vector3(0.0, 0.31, 0.09))
	_register_barrier_inspect(
		"window-1f-west-corr",
		win_w1_res.get("root", root) as Node3D,
		Vector3(-14.22, 1.54, -6.40),
		Vector3(-13.86, 1.54, -6.40),
		"[E] 望向窗外 · 西侧窄巷",
		"窗外是雨夜窄巷，电线杆上的黑线垂在雨里，隔壁二号楼的空调外机锈成了一坨暗影。",
		"", 2.75, 0.0, RID(), true
	)

	# 4. WIN-W2 102 杂物间西墙 (1,7) W（新增透空钢窗，距 storage-shelf 净空 1.75m）
	var win_w2_res: Dictionary = _place_barrier_glb(root, "window_steel_grille_through.glb", Vector3(-14.40, 1.57, 6.40), PI * 0.5, Vector3.ONE, true)
	_register_barrier_inspect(
		"window-1f-102-west",
		win_w2_res.get("root", root) as Node3D,
		Vector3(-14.22, 1.54, 6.40),
		Vector3(-13.86, 1.54, 6.40),
		"[E] 望向窗外 · 102 西窗",
		"西巷口的水泥隔离墩被冷雨冲得发亮，老树影在墙根下来回摇晃。",
		"", 2.75, 0.0, RID(), true
	)

	# 5. WIN-N1~N4 北侧后院单车穿廊北墙（防盗透空窗与钉板透缝窗错落，跳过 x=-3.2 标语与 x=6.4 铁衣柜）
	var win_n1_res: Dictionary = _place_barrier_glb(root, "window_steel_grille_through.glb", Vector3(-9.60, 1.57, -11.20), 0.0, Vector3.ONE, true)
	_place_barrier_glb(root, "barrier_cast_iron_radiator.glb", Vector3(-9.60, 0.0, -11.11), 0.0, Vector3.ONE, true, Vector3(0.96, 0.62, 0.18), Vector3(0.0, 0.31, 0.09))
	_register_barrier_inspect(
		"window-1f-north-w",
		win_n1_res.get("root", root) as Node3D,
		Vector3(-9.60, 1.54, -11.02),
		Vector3(-9.60, 1.54, -10.68),
		"[E] 望向窗外 · 北后院",
		"北后院的老铁皮单车棚底下停着几辆锈透的破车，高树和院墙后面就是五号楼。",
		"", 2.75, 0.0, RID(), true
	)

	_place_barrier_glb(root, "window_steel_boarded_through.glb", Vector3(-6.40, 1.57, -11.20), 0.0, Vector3.ONE, true)
	_place_barrier_glb(root, "barrier_cast_iron_radiator.glb", Vector3(-6.40, 0.0, -11.11), 0.0, Vector3.ONE, true, Vector3(0.96, 0.62, 0.18), Vector3(0.0, 0.31, 0.09))

	var win_n3_res: Dictionary = _place_barrier_glb(root, "window_steel_grille_through.glb", Vector3(3.20, 1.57, -11.20), 0.0, Vector3.ONE, true)
	_place_barrier_glb(root, "barrier_cast_iron_radiator.glb", Vector3(3.20, 0.0, -11.11), 0.0, Vector3.ONE, true, Vector3(0.96, 0.62, 0.18), Vector3(0.0, 0.31, 0.09))
	_register_barrier_inspect(
		"window-1f-north-e",
		win_n3_res.get("root", root) as Node3D,
		Vector3(3.20, 1.54, -11.02),
		Vector3(3.20, 1.54, -10.68),
		"[E] 望向窗外 · 北后院",
		"冷雨打在单车棚铁皮顶上哗啦啦直响，后院红砖墙外的槐树在风里黑压压一片。",
		"", 2.75, 0.0, RID(), true
	)

	_place_barrier_glb(root, "window_steel_boarded_through.glb", Vector3(9.60, 1.57, -11.20), 0.0, Vector3.ONE, true)
	_place_barrier_glb(root, "barrier_cast_iron_radiator.glb", Vector3(9.60, 0.0, -11.11), 0.0, Vector3.ONE, true, Vector3(0.96, 0.62, 0.18), Vector3(0.0, 0.31, 0.09))

	# 6. WIN-S2 老周传达室英雄南窗（右扇微开 22° + 左侧蓝布帘）& WIN-S1 102 室西南钉板透缝窗
	var win_s2_res: Dictionary = _place_barrier_glb(root, "window_duty_street_through.glb", Vector3(-3.20, 1.57, 8.00), PI, Vector3.ONE, true)
	_place_barrier_glb(root, "barrier_cast_iron_radiator.glb", Vector3(-3.20, 0.0, 7.91), PI, Vector3.ONE, true, Vector3(0.96, 0.62, 0.18), Vector3(0.0, 0.31, 0.09))
	var duty_win_spill := SpotLight3D.new()
	duty_win_spill.name = "DutySouthWindowMoonRim"
	duty_win_spill.light_color = Color(0.52, 0.72, 0.96)
	duty_win_spill.light_energy = 1.65
	duty_win_spill.spot_angle = 36.0
	duty_win_spill.spot_angle_attenuation = 1.30
	duty_win_spill.spot_range = 4.5
	duty_win_spill.spot_attenuation = 1.50
	duty_win_spill.light_volumetric_fog_energy = 0.75
	duty_win_spill.light_cull_mask = 5
	duty_win_spill.shadow_enabled = false
	root.add_child(duty_win_spill)
	duty_win_spill.look_at_from_position(Vector3(-3.20, 2.38, 9.55), Vector3(-3.20, 0.65, 6.45), Vector3.UP)
	_register_barrier_inspect(
		"window-1f-duty-south",
		win_s2_res.get("root", root) as Node3D,
		Vector3(-3.20, 1.54, 7.82),
		Vector3(-3.20, 1.54, 7.46),
		"[E] 望向窗外 · 传达室南窗",
		"外头雨越下越大，院里路灯在湿柏油地上拉出昏黄水光，对面三号楼只有两三户还亮着灯。",
		"", 2.75, 0.0, RID(), true
	)

	_place_barrier_glb(root, "window_steel_boarded_through.glb", Vector3(-12.80, 1.57, 8.00), PI, Vector3.ONE, true)

	# E. 筒子楼高位「亮子 / 气窗」（y=2.40m，介于 2.14m 标语与 2.68m 瓷瓶电线之间，零重叠）
	for t_cfg in [
		[Vector3(-9.60, 2.40, -1.51), 0.0],
		[Vector3(0.00, 2.40, -1.51), 0.0],
		[Vector3(6.40, 2.40, -1.51), 0.0],
		[Vector3(-12.80, 2.40, -11.11), 0.0],
		[Vector3(12.80, 2.40, -11.11), 0.0],
		[Vector3(-11.29, 2.40, -6.40), -PI * 0.5],
		[Vector3(-11.29, 2.40, -3.20), -PI * 0.5],
		[Vector3(-12.80, 2.40, 1.51), PI],
	]:
		_place_barrier_glb(root, "barrier_corridor_transom.glb", t_cfg[0] as Vector3, float(t_cfg[1]), Vector3.ONE, false)

	# F. 北侧后院单车穿廊点题组件：既有蜂窝煤垛 + 90s 二八大杠锈蚀单车（贴南墙，外探 ≤0.45m，净宽 ≥2.1m）
	_place_barrier_glb(
		root, "prop_coal_heap_90s.glb", Vector3(-9.60, 0.0, -8.38), PI,
		Vector3(0.88, 0.88, 0.88), true, Vector3(0.92, 0.68, 0.44), Vector3(0.0, 0.34, 0.0)
	)
	_place_barrier_glb(
		root, "barrier_rusted_bicycle.glb", Vector3(-6.40, 0.0, -8.30), PI + 0.02,
		Vector3.ONE, true, Vector3(1.80, 1.04, 0.38), Vector3(0.0, 0.52, 0.0)
	)

	# G. 公共水房南门外水磨石门槛石条
	_add_box(root, Vector3(-3.20, 0.012, -1.58), Vector3(1.26, 0.024, 0.24), mats["threshold"], false, 0.0, false)

	# H. 1F 陶瓷瓷瓶双股明线批量敷设
	_build_1f_porcelain_wire_runs(root)

	# I. 1F 新增 18 套 CC0 实拍封堵/搬迁堆物与管件（全部按 cc0_asset_manifest.json 精确 submesh 落位）
	_build_1f_cc0_barrier_clutter(root, mats)

func _build_1f_cc0_barrier_clutter(root: Node3D, mats: Dictionary) -> void:
	var man: Dictionary = _load_cc0_manifest()
	if man.is_empty():
		return
	var cl := Node3D.new()
	cl.name = "Floor1CC0BarrierClutter"
	root.add_child(cl)

	# 1. 英雄暗匣内部景深道具（零侵占主廊空间）
	# 1a. 东危梯暗匣内：塌落水泥袋 + 工业笼灯壁灯 + 走廊侧撬棍（曾有人试图撬开木板）
	_place_cc0_prop(cl, "cement_bag", Vector2(15.22, -2.56), 0.0, 0.45, 1.0, true, false)
	_place_cc0_prop(cl, "cement_bag", Vector2(15.24, -2.58), 0.172, 0.82, 0.98, true, false)
	_place_cc0_prop(cl, "cement_bag", Vector2(15.56, -3.78), 0.0, -0.58, 1.0, true, false)
	_place_cc0_submesh(cl, "industrial_caged_sconce", "industrial_caged_sconce_a", Vector2(15.32, -4.54), 2.38, 0.0, 1.08, false, false)
	_place_cc0_prop(cl, "crowbar_01", Vector2(14.16, -2.02), 0.0, -PI * 0.5 + 0.32, 1.25, true, false, Vector3(-14.0, 0.0, 0.0))

	# 1b. 西翼封堵暗匣内：废弃老铁床架 + 木条箱剪影
	_place_cc0_prop(cl, "old_bed_frame", Vector2(-15.62, 0.46), 0.0, 0.22, 0.92, true, false)
	_place_cc0_prop(cl, "wooden_crate_02", Vector2(-15.52, -0.82), 0.0, 0.34, 0.90, true, false)
	# （原 1c 北暗匣铁丝网已迁至开放式 _build_1f_exterior_world() 北后院中景围栏）

	# 2. 东北 / 西北转角锈死铁卷帘门（移出至 x=±14.23 完整露出全部金属门帘与双侧导轨，宽度 1.22x 增强封门体量 + 深铁背框零斜角漏缝）
	var e_shut: Node3D = _place_cc0_submesh(cl, "rollershutter_door", "rollershutter_door", Vector2(14.23, -9.60), 0.0, -PI * 0.5, 1.0, true, false)
	if e_shut != null:
		e_shut.scale = Vector3(1.22, 1.0, 1.0)
		_add_box(cl, Vector3(14.29, 1.20, -9.60), Vector3(0.11, 2.40, 1.36), mats["iron"], false, 0.0, false)
		_register_barrier_inspect(
			"barrier-1f-east-shutter",
			e_shut,
			Vector3(14.08, 1.25, -9.60),
			Vector3(13.80, 1.25, -9.60),
			"[E] 试推 · 锈死煤房卷帘门",
			"东头后巷煤房的铁卷帘门早就锈死在导轨里了，拉手一碰直掉锈渣。",
			"locked_iron",
			2.65,
			0.024
		)

	var w_shut: Node3D = _place_cc0_submesh(cl, "rollershutter_door", "rollershutter_door", Vector2(-14.23, -9.60), 0.0, PI * 0.5, 1.0, true, false)
	if w_shut != null:
		w_shut.scale = Vector3(1.22, 1.0, 1.0)
		_add_box(cl, Vector3(-14.29, 1.20, -9.60), Vector3(0.11, 2.40, 1.36), mats["iron"], false, 0.0, false)
		_register_barrier_inspect(
			"barrier-1f-west-shutter",
			w_shut,
			Vector3(-14.08, 1.25, -9.60),
			Vector3(-13.80, 1.25, -9.60),
			"[E] 试推 · 封死西棚卷帘门",
			"西头单车煤棚的卷帘门从里头焊死了，门缝底下全是积水味。",
			"locked_iron",
			2.65,
			0.024
		)

	# 3. 东北 / 西北墙角老式锈蚀金属落水管（3 段 section + 底部弯头 outlet，紧贴内角 ≤0.20m）
	for gutter_cfg in [
		[Vector2(14.18, -10.98), -PI * 0.25],
		[Vector2(-14.18, -10.98), PI * 0.25],
	]:
		var gp: Vector2 = gutter_cfg[0] as Vector2
		var gy: float = float(gutter_cfg[1])
		_place_cc0_submesh(cl, "modular_metal_gutter", "modular_metal_gutter_outlet", gp, 0.0, gy, 0.90, false, false)
		_place_cc0_submesh(cl, "modular_metal_gutter", "modular_metal_gutter_section", gp, 0.34, gy, 0.90, false, false)
		_place_cc0_submesh(cl, "modular_metal_gutter", "modular_metal_gutter_section", gp, 1.24, gy, 0.90, false, false)
		_place_cc0_submesh(cl, "modular_metal_gutter", "modular_metal_gutter_section", gp, 2.14, gy, 0.90, false, false)

	# 4. 东段管道井外粗铸铁水暖立管与红阀 + 东端南墙拉货手推车
	_place_cc0_submesh(cl, "modular_industrial_pipes_01", "modular_industrial_pipes_01_pipe02", Vector2(11.42, -2.35), 0.0, PI * 0.5, 1.0, true, false)
	_place_cc0_submesh(cl, "modular_industrial_pipes_01", "modular_industrial_pipes_01_pipe02", Vector2(11.42, -2.35), 1.85, PI * 0.5, 0.68, false, false)
	_place_cc0_submesh(cl, "modular_industrial_pipes_01", "modular_industrial_pipes_01_pipe08", Vector2(11.42, -2.35), 1.24, PI * 0.5, 0.95, false, false)
	_place_cc0_prop(cl, "hand_truck", Vector2(12.42, 1.38), 0.0, PI - 0.14, 0.88, true, true)

	# 5. 西连廊西南角麻袋与水泥袋（远离木梯 -12.25 与鬼锚点 -12.22,-0.58）
	_place_cc0_prop(cl, "compost_bag_02", Vector2(-13.92, 1.24), 0.0, 0.42, 0.94, true, true)
	_place_cc0_prop(cl, "cement_bag", Vector2(-13.36, 1.28), 0.0, 1.54, 0.96, true, false)
	_place_cc0_prop(cl, "cement_bag", Vector2(-13.38, 1.28), 0.168, 1.66, 0.94, true, false)

	# 6. 墙面老式钢制配电/接线控制箱（比例 0.56 贴墙高位挂载，避开表箱与门扇）
	_place_cc0_prop(cl, "utility_box_01", Vector2(1.39, 4.78), 1.32, -PI * 0.5, 0.56, true, false)
	_place_cc0_prop(cl, "utility_box_01", Vector2(-11.40, -4.85), 1.32, -PI * 0.5, 0.56, true, false)
	_place_cc0_prop(cl, "utility_box_01", Vector2(-13.68, 1.39), 1.32, PI, 0.56, true, false)

	# 7. 北侧后院单车穿廊南墙（z=-8.09，严避水房后门 x∈[-1.2,+1.2]，所有堆物外探 ≤0.48m，通道净宽 ≥2.1m）
	# (2,2) S 蜂窝煤垛两侧：废木箱 + 斜靠旧轮胎
	_place_cc0_prop(cl, "wooden_crate_02", Vector2(-10.58, -8.34), 0.0, PI * 0.5 + 0.04, 0.82, true, true)
	_place_cc0_prop(cl, "old_tyre", Vector2(-8.76, -8.25), 0.0, PI + 0.12, 0.96, true, false, Vector3(-11.0, 0.0, 0.0))

	# (3,2) S 锈单车旁：旧塑料周转筐
	_place_cc0_prop(cl, "plastic_crate_02", Vector2(-5.16, -8.32), 0.0, 0.14, 1.0, true, false)

	# (4,2) S 公共水房背墙：双根铸铁上下水立管 + 泥泞胶鞋
	_place_cc0_submesh(cl, "modular_industrial_pipes_01", "modular_industrial_pipes_01_pipe02", Vector2(-3.36, -8.22), 0.0, PI, 1.0, true, false)
	_place_cc0_submesh(cl, "modular_industrial_pipes_01", "modular_industrial_pipes_01_pipe02", Vector2(-3.36, -8.22), 1.85, PI, 0.68, false, false)
	_place_cc0_submesh(cl, "modular_industrial_pipes_01", "modular_industrial_pipes_01_pipe08", Vector2(-3.36, -8.22), 1.22, PI, 0.95, false, false)
	_place_cc0_submesh(cl, "modular_industrial_pipes_01", "modular_industrial_pipes_01_pipe02", Vector2(-3.02, -8.22), 0.0, PI, 0.92, true, false)
	_place_cc0_submesh(cl, "modular_industrial_pipes_01", "modular_industrial_pipes_01_pipe02", Vector2(-3.02, -8.22), 1.72, PI, 0.72, false, false)
	_place_cc0_submesh(cl, "rubber_boots", "rubber_boots_dirty_l", Vector2(-2.68, -8.34), 0.0, PI + 0.22, 1.0, false, false)
	_place_cc0_submesh(cl, "rubber_boots", "rubber_boots_dirt_r", Vector2(-2.50, -8.38), 0.0, PI - 0.18, 1.0, false, false)

	# (6,2) S 搬迁堆物段：锈铁货架 + 旧铁桶 + 水泥袋 + 木条箱
	_place_cc0_prop(cl, "cement_bag", Vector2(2.42, -8.32), 0.0, 1.50, 0.98, true, false)
	_place_cc0_prop(cl, "cement_bag", Vector2(2.45, -8.34), 0.172, 1.64, 0.95, true, false)
	_place_cc0_prop(cl, "worn_metal_rack", Vector2(3.32, -8.36), 0.0, PI, 0.84, true, true)
	_place_cc0_prop(cl, "Barrel_02", Vector2(4.06, -8.36), 0.0, 0.65, 0.94, true, true)
	_place_cc0_prop(cl, "wooden_crate_02", Vector2(5.12, -8.34), 0.0, PI * 0.5 - 0.05, 0.78, true, true)

	# (7,2) S 对面是储物铁柜 (6.4,-10.74)，紧贴南墙放手推车与叠放塑料筐留足 2.1m 逃生通道
	_place_cc0_prop(cl, "hand_truck", Vector2(6.36, -8.22), 0.0, PI + 0.16, 0.88, true, true)
	_place_cc0_prop(cl, "plastic_crate_02", Vector2(7.06, -8.32), 0.0, -0.14, 1.0, true, false)
	_place_cc0_prop(cl, "plastic_crate_02", Vector2(7.04, -8.32), 0.252, 0.08, 0.98, true, false)

	# (8,2) S 管井北背墙：锈死卷帘小窗（移出至 z=-8.17 完整露出窗帘片与导轨 + 深铁背框防漏缝）+ 窗侧工业铁笼壁灯 + 窗下轮胎与周转箱
	_place_cc0_submesh(cl, "rollershutter_window_01", "rollershutter_window_01", Vector2(9.60, -8.17), 0.92, PI, 0.74, true, false)
	_add_box(cl, Vector3(9.60, 1.60, -8.11), Vector3(1.58, 1.38, 0.11), mats["iron"], false, 0.0, false)
	_place_cc0_submesh(cl, "industrial_caged_sconce", "industrial_caged_sconce_a", Vector2(8.56, -8.09), 2.18, PI, 1.05, false, false)
	_place_cc0_prop(cl, "plastic_crate_02", Vector2(9.12, -8.32), 0.0, 0.16, 1.0, true, false)
	_place_cc0_prop(cl, "old_tyre", Vector2(10.04, -8.25), 0.0, PI - 0.15, 0.92, true, false, Vector3(-10.0, 0.0, 0.0))
	var rear_sconce_lt := OmniLight3D.new()
	rear_sconce_lt.name = "RearCorridorSconceGlow"
	rear_sconce_lt.light_color = Color(0.92, 0.62, 0.30)
	rear_sconce_lt.light_energy = 0.55
	rear_sconce_lt.omni_range = 3.8
	rear_sconce_lt.omni_attenuation = 1.65
	rear_sconce_lt.shadow_enabled = false
	rear_sconce_lt.position = Vector3(8.56, 2.34, -8.38)
	cl.add_child(rear_sconce_lt)

# ==================== 1F 窗外 1999 幸福里雨夜小区完整 3D 外景世界（零碰撞、Layer 1+3 防室内串光） ====================

func _load_hdri_tex(res_path: String) -> Texture2D:
	if res_path == "":
		return null
	if _hdri_cache.has(res_path):
		return _hdri_cache[res_path] as Texture2D
	if ResourceLoader.exists(res_path):
		var res: Resource = load(res_path)
		if res is Texture2D:
			_hdri_cache[res_path] = res
			return res as Texture2D
	return null

func _load_cc0_ext_tex(tex_id: String, map_kind: String) -> Texture2D:
	var ckey: String = "%s|%s" % [tex_id, map_kind]
	if _cc0_ext_tex_cache.has(ckey):
		return _cc0_ext_tex_cache[ckey] as Texture2D
	var man: Dictionary = _load_cc0_manifest()
	var tex_dict: Variant = man.get("textures", null)
	if typeof(tex_dict) != TYPE_DICTIONARY or not (tex_dict as Dictionary).has(tex_id):
		return null
	var entry: Dictionary = (tex_dict as Dictionary)[tex_id] as Dictionary
	var res_path: String = String(entry.get(map_kind, ""))
	if res_path == "" or not ResourceLoader.exists(res_path):
		return null
	var res: Resource = load(res_path)
	if res is Texture2D:
		_cc0_ext_tex_cache[ckey] = res
		return res as Texture2D
	return null

func _set_visual_layers_recursive(node: Node, layer_mask: int) -> void:
	if node is VisualInstance3D:
		(node as VisualInstance3D).layers = layer_mask
	for c in node.get_children():
		_set_visual_layers_recursive(c, layer_mask)

func _make_1f_exterior_mats() -> Dictionary:
	var fallback_norm: Texture2D = _make_noise_tex(1404, 0.08, true, 2.2)
	var puddle_rough: Texture2D = _make_puddle_roughness_tex(1499, 0.55)

	# 1. 湿润龟裂柏油小区主路（低粗糙度反射路灯琥珀水光）
	var asphalt := StandardMaterial3D.new()
	var asp_alb: Texture2D = _load_cc0_ext_tex("worn_asphalt", "albedo")
	var asp_nrm: Texture2D = _load_cc0_ext_tex("worn_asphalt", "normal")
	if asp_alb != null:
		asphalt.albedo_texture = asp_alb
		asphalt.albedo_color = Color(0.56, 0.59, 0.64)
	else:
		asphalt.albedo_color = Color(0.14, 0.16, 0.18)
	asphalt.roughness = 0.42
	asphalt.roughness_texture = puddle_rough
	asphalt.metallic = 0.06
	asphalt.metallic_specular = 0.65
	asphalt.normal_enabled = true
	asphalt.normal_texture = asp_nrm if asp_nrm != null else fallback_norm
	asphalt.normal_scale = 0.65
	_apply_triplanar(asphalt, 0.24)

	# 2. 院落湿水泥地面与步道
	var pavement := StandardMaterial3D.new()
	var pav_alb: Texture2D = _load_cc0_ext_tex("concrete_pavement", "albedo")
	var pav_nrm: Texture2D = _load_cc0_ext_tex("concrete_pavement", "normal")
	if pav_alb != null:
		pavement.albedo_texture = pav_alb
		pavement.albedo_color = Color(0.60, 0.62, 0.60)
	else:
		pavement.albedo_color = Color(0.24, 0.26, 0.26)
	pavement.roughness = 0.52
	pavement.roughness_texture = puddle_rough
	pavement.metallic_specular = 0.58
	pavement.normal_enabled = true
	pavement.normal_texture = pav_nrm if pav_nrm != null else fallback_norm
	pavement.normal_scale = 0.60
	_apply_triplanar(pavement, 0.28)

	# 3. 1999 斑驳红砖墙（四号楼外立面、院墙、对面 3/5/2/6 号居民楼）
	var brick := StandardMaterial3D.new()
	var brk_alb: Texture2D = _load_cc0_ext_tex("red_brick_plaster_patch_02", "albedo")
	var brk_nrm: Texture2D = _load_cc0_ext_tex("red_brick_plaster_patch_02", "normal")
	var brk_rgh: Texture2D = _load_cc0_ext_tex("red_brick_plaster_patch_02", "roughness")
	if brk_alb != null:
		brick.albedo_texture = brk_alb
		brick.albedo_color = Color(0.76, 0.67, 0.62)
	else:
		brick.albedo_color = Color(0.42, 0.24, 0.20)
	brick.roughness = 0.90
	if brk_rgh != null:
		brick.roughness_texture = brk_rgh
	brick.normal_enabled = true
	brick.normal_texture = brk_nrm if brk_nrm != null else fallback_norm
	brick.normal_scale = 0.85
	_apply_triplanar(brick, 0.34)

	# 4. 斑驳青灰红砖（隔壁楼色差区分，打破单调重复）
	var brick_cool := brick.duplicate() as StandardMaterial3D
	brick_cool.albedo_color = Color(0.62, 0.62, 0.60)

	# 5. 生锈波纹铁皮
	var corrugated := StandardMaterial3D.new()
	var cor_alb: Texture2D = _load_cc0_ext_tex("rusty_corrugated_iron", "albedo")
	var cor_nrm: Texture2D = _load_cc0_ext_tex("rusty_corrugated_iron", "normal")
	if cor_alb != null:
		corrugated.albedo_texture = cor_alb
		corrugated.albedo_color = Color(0.72, 0.68, 0.65)
	else:
		corrugated.albedo_color = Color(0.28, 0.22, 0.19)
	corrugated.metallic = 0.45
	corrugated.roughness = 0.72
	corrugated.normal_enabled = true
	corrugated.normal_texture = cor_nrm if cor_nrm != null else fallback_norm
	corrugated.normal_scale = 0.75
	_apply_triplanar(corrugated, 0.42)

	# 6. 深灰水泥勒脚 / 楼层腰线 / 压顶 / 马路牙子
	var plinth := StandardMaterial3D.new()
	plinth.albedo_texture = _make_concrete_tex(Color(0.28, 0.30, 0.29), 1421)
	plinth.roughness = 0.84
	plinth.normal_enabled = true
	plinth.normal_texture = fallback_norm
	plinth.normal_scale = 0.55
	_apply_triplanar(plinth, 0.38)

	var conc_trim := StandardMaterial3D.new()
	conc_trim.albedo_texture = _make_concrete_tex(Color(0.42, 0.43, 0.40), 1433)
	conc_trim.roughness = 0.88
	_apply_triplanar(conc_trim, 0.42)

	var roof_dark := StandardMaterial3D.new()
	roof_dark.albedo_color = Color(0.12, 0.13, 0.15)
	roof_dark.roughness = 0.88

	var soil := StandardMaterial3D.new()
	soil.albedo_texture = _make_concrete_tex(Color(0.14, 0.11, 0.08), 1447)
	soil.roughness = 0.94
	_apply_triplanar(soil, 0.55)

	var green_frame := StandardMaterial3D.new()
	green_frame.albedo_color = Color(0.13, 0.25, 0.20)
	green_frame.roughness = 0.66
	green_frame.metallic = 0.32

	var rust_iron := StandardMaterial3D.new()
	rust_iron.albedo_color = Color(0.22, 0.18, 0.15)
	rust_iron.roughness = 0.74
	rust_iron.metallic = 0.56

	var wire_mat := StandardMaterial3D.new()
	wire_mat.albedo_color = Color(0.04, 0.04, 0.05)
	wire_mat.roughness = 0.92

	var yellow_line := StandardMaterial3D.new()
	yellow_line.albedo_color = Color(0.68, 0.54, 0.20)
	yellow_line.roughness = 0.68

	# 7. 对面居民楼窗玻璃材质（黑窗 / 居家暖黄 / 老式惨青日光灯 / 极稀诡暗红）
	var win_dark := StandardMaterial3D.new()
	win_dark.albedo_color = Color(0.03, 0.045, 0.065)
	win_dark.roughness = 0.16
	win_dark.metallic = 0.28

	var win_warm := StandardMaterial3D.new()
	win_warm.albedo_color = Color(0.96, 0.76, 0.42)
	win_warm.emission_enabled = true
	win_warm.emission = Color(1.0, 0.66, 0.26)
	win_warm.emission_energy_multiplier = 2.35

	var win_cold := StandardMaterial3D.new()
	win_cold.albedo_color = Color(0.68, 0.86, 0.88)
	win_cold.emission_enabled = true
	win_cold.emission = Color(0.42, 0.76, 0.82)
	win_cold.emission_energy_multiplier = 1.65

	var win_red := StandardMaterial3D.new()
	win_red.albedo_color = Color(0.86, 0.18, 0.14)
	win_red.emission_enabled = true
	win_red.emission = Color(0.88, 0.12, 0.10)
	win_red.emission_energy_multiplier = 1.85

	var bulb_amber := StandardMaterial3D.new()
	bulb_amber.albedo_color = Color(1.0, 0.88, 0.64)
	bulb_amber.emission_enabled = true
	bulb_amber.emission = Color(1.0, 0.72, 0.30)
	bulb_amber.emission_energy_multiplier = 4.6

	var bulb_cool := StandardMaterial3D.new()
	bulb_cool.albedo_color = Color(0.76, 0.90, 0.98)
	bulb_cool.emission_enabled = true
	bulb_cool.emission = Color(0.54, 0.78, 0.96)
	bulb_cool.emission_energy_multiplier = 3.6

	return {
		"asphalt": asphalt,
		"pavement": pavement,
		"brick": brick,
		"brick_cool": brick_cool,
		"corrugated": corrugated,
		"plinth": plinth,
		"conc_trim": conc_trim,
		"roof_dark": roof_dark,
		"soil": soil,
		"green_frame": green_frame,
		"rust_iron": rust_iron,
		"wire": wire_mat,
		"yellow_line": yellow_line,
		"win_dark": win_dark,
		"win_warm": win_warm,
		"win_cold": win_cold,
		"win_red": win_red,
		"bulb_amber": bulb_amber,
		"bulb_cool": bulb_cool,
	}

func _add_ext_facade_strip(
	parent: Node3D,
	axis: String,
	fixed_coord: float,
	start_v: float,
	end_v: float,
	openings: Array,
	brick_mat: Material,
	plinth_mat: Material
) -> void:
	# 沿 1F 四面外墙生成斑驳红砖+0.86m深灰水泥勒脚薄包层，精准避让所有门窗切洞，消除窗边斜看白色内墙穿帮
	var sorted_ops: Array = openings.duplicate()
	sorted_ops.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return float(a["c"]) < float(b["c"]))
	var thk: float = 0.04
	var wall_h: float = 3.28
	var plinth_h: float = 0.86
	var cur: float = start_v

	var place_seg := func(s0: float, s1: float, y0: float, y1: float, use_plinth: bool) -> void:
		var seg_l: float = s1 - s0
		var seg_h: float = y1 - y0
		if seg_l <= 0.04 or seg_h <= 0.04:
			return
		var mid_s: float = (s0 + s1) * 0.5
		var mid_y: float = (y0 + y1) * 0.5
		var m_use: Material = plinth_mat if use_plinth else brick_mat
		if axis == "x":
			_add_box(parent, Vector3(mid_s, mid_y, fixed_coord), Vector3(seg_l, seg_h, thk), m_use, false, 0.0, false)
		else:
			_add_box(parent, Vector3(fixed_coord, mid_y, mid_s), Vector3(thk, seg_h, seg_l), m_use, false, 0.0, false)

	for op in sorted_ops:
		var oc: float = float(op["c"])
		var ow: float = float(op["w"])
		var osill: float = float(op["sill"])
		var oh: float = float(op["h"])
		var o0: float = oc - ow * 0.5
		var o1: float = oc + ow * 0.5
		if o0 > cur + 0.03:
			place_seg.call(cur, o0, 0.0, plinth_h, true)
			place_seg.call(cur, o0, plinth_h, wall_h, false)
		if osill > 0.04:
			place_seg.call(o0, o1, 0.0, minf(osill, plinth_h), true)
			if osill > plinth_h + 0.02:
				place_seg.call(o0, o1, plinth_h, osill, false)
		var top_y0: float = osill + oh
		if wall_h > top_y0 + 0.04:
			place_seg.call(o0, o1, top_y0, wall_h, false)
		cur = maxf(cur, o1)

	if end_v > cur + 0.03:
		place_seg.call(cur, end_v, 0.0, plinth_h, true)
		place_seg.call(cur, end_v, plinth_h, wall_h, false)

func _push_ext_box(buckets: Dictionary, mat_key: String, pos: Vector3, sz: Vector3, rot_y: float = 0.0) -> void:
	if not buckets.has(mat_key):
		buckets[mat_key] = []
	var basis: Basis = Basis(Vector3.UP, rot_y) * Basis.from_scale(sz)
	(buckets[mat_key] as Array).append(Transform3D(basis, pos))

func _push_ext_box_xform(buckets: Dictionary, mat_key: String, xform: Transform3D) -> void:
	if not buckets.has(mat_key):
		buckets[mat_key] = []
	(buckets[mat_key] as Array).append(xform)

func _flush_ext_box_buckets(parent: Node3D, buckets: Dictionary, mats: Dictionary) -> void:
	var unit_box := BoxMesh.new()
	unit_box.size = Vector3.ONE
	for mat_key in buckets.keys():
		var xforms: Array = buckets[mat_key]
		if xforms.is_empty():
			continue
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = unit_box
		mm.instance_count = xforms.size()
		for i in range(xforms.size()):
			mm.set_instance_transform(i, xforms[i] as Transform3D)
		var mmi := MultiMeshInstance3D.new()
		mmi.name = "ExtBatch_%s" % String(mat_key)
		mmi.multimesh = mm
		mmi.material_override = mats[mat_key] as Material
		mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		parent.add_child(mmi)

func _build_1f_building4_outer_shell(root: Node3D, mats: Dictionary, buckets: Dictionary) -> void:
	var b4 := Node3D.new()
	b4.name = "Building4OuterShell"
	root.add_child(b4)

	# 1. 四号楼 2F–5F 上层完整主楼体（y=3.30..16.20，彻底防止从窗边抬头穿帮并绝对封顶防漏光）
	_add_box(b4, Vector3(0.0, 9.75, -1.60), Vector3(29.06, 12.90, 19.46), mats["brick"], false, 0.0, false)
	_push_ext_box(buckets, "roof_dark", Vector3(0.0, 16.28, -1.60), Vector3(29.26, 0.16, 19.66))
	for ly in [3.34, 6.50, 9.65, 12.80, 16.10]:
		_push_ext_box(buckets, "conc_trim", Vector3(0.0, float(ly), -1.60), Vector3(29.30, 0.20, 19.70))

	# 四号楼 2F–4F 外立面窗框装饰（窗边抬头斜视可见上层真实住户窗台与绿漆铁框）
	for fl_y in [4.95, 8.10, 11.25]:
		for wx in [-12.8, -9.6, -6.4, -3.2, 3.2, 6.4, 9.6, 12.8]:
			for sz_dir in [-1.0, 1.0]:
				var wz: float = -11.35 if sz_dir < 0.0 else 8.15
				_push_ext_box(buckets, "green_frame", Vector3(float(wx), float(fl_y), wz), Vector3(1.48, 1.38, 0.10))
				_push_ext_box(buckets, "win_dark", Vector3(float(wx), float(fl_y), wz + sz_dir * 0.04), Vector3(1.28, 1.18, 0.04))
				_push_ext_box(buckets, "conc_trim", Vector3(float(wx), float(fl_y) - 0.74, wz + sz_dir * 0.08), Vector3(1.62, 0.10, 0.22))
		for wz_s in [-6.4, 0.0, 6.4]:
			for sx_dir in [-1.0, 1.0]:
				var wx_s: float = -14.55 if sx_dir < 0.0 else 14.55
				_push_ext_box(buckets, "green_frame", Vector3(wx_s, float(fl_y), float(wz_s)), Vector3(0.10, 1.38, 1.48))
				_push_ext_box(buckets, "win_dark", Vector3(wx_s + sx_dir * 0.04, float(fl_y), float(wz_s)), Vector3(0.04, 1.18, 1.28))
				_push_ext_box(buckets, "conc_trim", Vector3(wx_s + sx_dir * 0.08, float(fl_y) - 0.74, float(wz_s)), Vector3(0.22, 0.10, 1.62))

	# 2. 1F 东南翼（103~105 不可进入住户房区域）补齐为完整四号楼红砖体量（严格退距至 x>=1.72, z>=1.72 彻底零干涉室内墙壳）
	_add_box(b4, Vector3(8.125, 1.65, 4.925), Vector3(12.81, 3.30, 6.41), mats["brick"], false, 0.0, false)
	_add_box(b4, Vector3(8.125, 0.43, 4.925), Vector3(12.83, 0.86, 6.43), mats["plinth"], false, 0.0, false)
	for wx_se in [4.2, 8.2, 12.0]:
		_push_ext_box(buckets, "green_frame", Vector3(float(wx_se), 1.57, 8.15), Vector3(1.48, 1.36, 0.10))
		_push_ext_box(buckets, "win_dark", Vector3(float(wx_se), 1.57, 8.19), Vector3(1.28, 1.16, 0.04))
		_push_ext_box(buckets, "conc_trim", Vector3(float(wx_se), 0.84, 8.22), Vector3(1.62, 0.10, 0.22))
	_push_ext_box(buckets, "green_frame", Vector3(14.55, 1.57, 4.8), Vector3(0.10, 1.36, 1.48))
	_push_ext_box(buckets, "win_dark", Vector3(14.59, 1.57, 4.8), Vector3(0.04, 1.16, 1.28))
	_place_cc0_submesh(b4, "exterior_aircon_unit", "exterior_aircon_unit_rusted", Vector2(6.2, 8.32), 2.15, 0.0, 0.88, false, false)
	_place_cc0_submesh(b4, "exterior_aircon_unit", "exterior_aircon_unit", Vector2(10.2, 8.32), 5.30, 0.0, 0.88, false, false)

	# 3. 1F 四面外墙精准避洞红砖外皮（消除窗边斜看露白色内墙）
	_add_ext_facade_strip(b4, "x", -11.31, -14.53, 14.53, [
		{"c": -9.60, "w": 1.48, "sill": 0.90, "h": 1.34},
		{"c": -6.40, "w": 1.48, "sill": 0.90, "h": 1.34},
		{"c": 0.00, "w": 2.08, "sill": 0.00, "h": 2.50},
		{"c": 3.20, "w": 1.48, "sill": 0.90, "h": 1.34},
		{"c": 9.60, "w": 1.48, "sill": 0.90, "h": 1.34},
	], mats["brick"], mats["plinth"])
	_add_ext_facade_strip(b4, "x", 8.11, -14.53, 1.74, [
		{"c": -12.80, "w": 1.48, "sill": 0.90, "h": 1.34},
		{"c": -3.20, "w": 1.48, "sill": 0.90, "h": 1.34},
		{"c": 0.00, "w": 2.18, "sill": 0.00, "h": 2.54},
	], mats["brick"], mats["plinth"])
	_add_ext_facade_strip(b4, "z", -14.51, -11.33, 8.13, [
		{"c": -6.40, "w": 1.48, "sill": 0.90, "h": 1.34},
		{"c": 0.00, "w": 2.00, "sill": 0.00, "h": 2.50},
		{"c": 6.40, "w": 1.48, "sill": 0.90, "h": 1.34},
	], mats["brick"], mats["plinth"])
	_add_ext_facade_strip(b4, "z", 14.51, -11.33, 1.74, [
		{"c": -6.40, "w": 1.48, "sill": 0.90, "h": 1.34},
		{"c": -3.20, "w": 2.00, "sill": 0.00, "h": 2.54},
		{"c": 0.00, "w": 1.48, "sill": 0.90, "h": 1.34},
	], mats["brick"], mats["plinth"])

	# 4. 保留的东危梯暗匣（x∈[14.53,17.08], z∈[-4.78,-1.62]）外包红砖楼梯间附楼（不遮室内暗匣空腔）
	_add_box(b4, Vector3(15.80, 1.65, -4.78), Vector3(2.58, 3.30, 0.08), mats["brick"], false, 0.0, false)
	_add_box(b4, Vector3(15.80, 1.65, -1.62), Vector3(2.58, 3.30, 0.08), mats["brick"], false, 0.0, false)
	_add_box(b4, Vector3(17.06, 1.65, -3.20), Vector3(0.08, 3.30, 3.24), mats["brick"], false, 0.0, false)
	_add_box(b4, Vector3(15.80, 9.75, -3.20), Vector3(2.58, 12.90, 3.24), mats["brick"], false, 0.0, false)
	for ly_st in [3.34, 6.50, 9.65, 12.80]:
		_push_ext_box(buckets, "conc_trim", Vector3(15.80, float(ly_st), -3.20), Vector3(2.74, 0.18, 3.40))

	# 5. 保留的西翼封闭连廊暗匣（x∈[-16.70,-14.53], z∈[-1.68,1.68]）外包红砖 + 延续为跨越西窄巷通往 2 号楼的封闭过街砖廊
	_add_box(b4, Vector3(-15.62, 1.68, -1.68), Vector3(2.26, 3.36, 0.10), mats["brick"], false, 0.0, false)
	_add_box(b4, Vector3(-15.62, 1.68, 1.68), Vector3(2.26, 3.36, 0.10), mats["brick"], false, 0.0, false)
	_push_ext_box(buckets, "conc_trim", Vector3(-15.62, 3.34, 0.0), Vector3(2.26, 0.12, 3.46))
	_add_box(b4, Vector3(-18.55, 1.68, 0.0), Vector3(3.65, 3.36, 3.42), mats["brick"], false, 0.0, false)
	_push_ext_box(buckets, "conc_trim", Vector3(-18.55, 3.40, 0.0), Vector3(3.75, 0.14, 3.56))
	for bz_side in [-1.74, 1.74]:
		_push_ext_box(buckets, "green_frame", Vector3(-17.8, 1.72, float(bz_side)), Vector3(1.10, 0.92, 0.08))
		_push_ext_box(buckets, "win_dark", Vector3(-17.8, 1.72, float(bz_side) * 1.015), Vector3(0.92, 0.74, 0.04))

func _build_exterior_tenement_block(
	parent: Node3D,
	block_name: String,
	center_pos: Vector3,
	bw: float,
	bd: float,
	num_floors: int,
	face_axis: String, # "N" (-Z), "S" (+Z), "E" (+X), "W" (-X)
	brick_mat: Material,
	mats: Dictionary,
	buckets: Dictionary,
	lit_windows: Dictionary, # "fl_col" -> "warm" | "cold" | "red"
	with_balconies: bool = true
) -> void:
	var floor_h: float = 3.15
	var bh: float = float(num_floors) * floor_h + 0.45
	var unit := Node3D.new()
	unit.name = block_name
	unit.position = center_pos
	parent.add_child(unit)

	# 主体红砖楼身 + 深灰水泥勒脚 + 楼层腰线 + 屋顶女儿墙 & 水箱楼梯间剪影（重复构件全走 MultiMesh 合批）
	_add_box(unit, Vector3(0.0, bh * 0.5, 0.0), Vector3(bw, bh, bd), brick_mat, false, 0.0, false)
	_add_box(unit, Vector3(0.0, 0.55, 0.0), Vector3(bw + 0.16, 1.10, bd + 0.16), mats["plinth"], false, 0.0, false)
	for fl in range(1, num_floors + 1):
		var ly: float = float(fl) * floor_h + 0.18
		if ly < bh:
			_push_ext_box(buckets, "conc_trim", center_pos + Vector3(0.0, ly, 0.0), Vector3(bw + 0.24, 0.20, bd + 0.24))

	_push_ext_box(buckets, "roof_dark", center_pos + Vector3(0.0, bh + 0.06, 0.0), Vector3(bw + 0.12, 0.12, bd + 0.12))
	var para_h: float = 0.72
	_push_ext_box(buckets, "conc_trim", center_pos + Vector3(0.0, bh + para_h * 0.5, bd * 0.5), Vector3(bw + 0.22, para_h, 0.26))
	_push_ext_box(buckets, "conc_trim", center_pos + Vector3(0.0, bh + para_h * 0.5, -bd * 0.5), Vector3(bw + 0.22, para_h, 0.26))
	_push_ext_box(buckets, "conc_trim", center_pos + Vector3(bw * 0.5, bh + para_h * 0.5, 0.0), Vector3(0.26, para_h, bd + 0.22))
	_push_ext_box(buckets, "conc_trim", center_pos + Vector3(-bw * 0.5, bh + para_h * 0.5, 0.0), Vector3(0.26, para_h, bd + 0.22))

	# 屋顶楼梯间小房子 + 水箱塔 + 鱼骨天线剪影（透过 1F 窗抬头可清晰看见居民楼天际线）
	_push_ext_box(buckets, "conc_trim", center_pos + Vector3(-bw * 0.22, bh + 1.25, 0.0), Vector3(2.8, 2.3, 2.4))
	_push_ext_box(buckets, "conc_trim", center_pos + Vector3(-bw * 0.22, bh + 2.46, 0.0), Vector3(3.05, 0.16, 2.65))
	var tank := MeshInstance3D.new()
	var tm := CylinderMesh.new()
	tm.top_radius = 0.85
	tm.bottom_radius = 0.85
	tm.height = 1.9
	tank.mesh = tm
	tank.material_override = mats["rust_iron"]
	tank.position = Vector3(bw * 0.18, bh + 1.15, 0.0)
	tank.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	unit.add_child(tank)
	_place_barrier_glb(unit, "prop_7f_roof_antenna_junk_90s.glb", Vector3(bw * 0.04, bh + 0.12, 0.0), 0.3, Vector3(1.15, 1.15, 1.15), false)

	# 朝向四号楼的主立面窗列、凸阳台、单元门洞与外挂空调机
	var span_len: float = bw if (face_axis == "N" or face_axis == "S") else bd
	var face_dist: float = (bd * 0.5 + 0.05) if (face_axis == "N" or face_axis == "S") else (bw * 0.5 + 0.05)
	var win_cols: int = clampi(int(floor(span_len / 3.8)), 3, 9)

	var make_face_pos := func(along: float, y: float, out_off: float) -> Vector3:
		match face_axis:
			"N":
				return Vector3(along, y, -(face_dist + out_off))
			"S":
				return Vector3(along, y, face_dist + out_off)
			"E":
				return Vector3(face_dist + out_off, y, along)
			_:
				return Vector3(-(face_dist + out_off), y, along)

	var face_rot_y: float = 0.0
	match face_axis:
		"N": face_rot_y = PI
		"S": face_rot_y = 0.0
		"E": face_rot_y = PI * 0.5
		_: face_rot_y = -PI * 0.5

	# 一楼雨棚与暗门洞（宽正面居民楼设两个单元口）
	if span_len >= 22.0 and with_balconies:
		for u_off in [-span_len * 0.24, span_len * 0.24]:
			_push_ext_box(buckets, "conc_trim", center_pos + make_face_pos.call(float(u_off), 2.86, 0.58), Vector3(3.1, 0.16, 1.15), face_rot_y)
			_push_ext_box(buckets, "rust_iron", center_pos + make_face_pos.call(float(u_off), 1.32, 0.04), Vector3(1.9, 2.50, 0.08), face_rot_y)

	for fl in range(0, num_floors):
		var wy: float = float(fl) * floor_h + 1.65
		if wy + 0.8 > bh:
			continue
		for ci in range(win_cols):
			var frac: float = (float(ci) + 0.5) / float(win_cols) - 0.5
			var along: float = frac * (span_len - 2.4)
			if fl == 0 and with_balconies and span_len >= 22.0:
				if absf(along + span_len * 0.24) < 1.9 or absf(along - span_len * 0.24) < 1.9:
					continue
			var lkey: String = "%d_%d" % [fl, ci]
			var lit_kind: String = String(lit_windows.get(lkey, ""))
			var gkey: String = "win_dark"
			if lit_kind == "warm":
				gkey = "win_warm"
			elif lit_kind == "cold":
				gkey = "win_cold"
			elif lit_kind == "red":
				gkey = "win_red"

			_push_ext_box(buckets, "green_frame", center_pos + make_face_pos.call(along, wy, 0.02), Vector3(1.56, 1.44, 0.12), face_rot_y)
			_push_ext_box(buckets, gkey, center_pos + make_face_pos.call(along, wy, 0.06), Vector3(1.36, 1.24, 0.05), face_rot_y)
			_push_ext_box(buckets, "green_frame", center_pos + make_face_pos.call(along, wy, 0.095), Vector3(0.05, 1.28, 0.04), face_rot_y)
			_push_ext_box(buckets, "green_frame", center_pos + make_face_pos.call(along, wy + 0.16, 0.095), Vector3(1.38, 0.05, 0.04), face_rot_y)
			_push_ext_box(buckets, "conc_trim", center_pos + make_face_pos.call(along, wy - 0.78, 0.10), Vector3(1.70, 0.10, 0.24), face_rot_y)

			# 每隔两列加 1999 突出混凝土小阳台
			if with_balconies and fl >= 1 and (ci % 3 == 1):
				_push_ext_box(buckets, "conc_trim", center_pos + make_face_pos.call(along, wy - 0.88, 0.46), Vector3(2.30, 0.14, 0.92), face_rot_y)
				_push_ext_box(buckets, "conc_trim", center_pos + make_face_pos.call(along, wy - 0.36, 0.88), Vector3(2.30, 0.90, 0.10), face_rot_y)
				_push_ext_box(buckets, "rust_iron", center_pos + make_face_pos.call(along, wy + 0.12, 0.88), Vector3(2.34, 0.06, 0.12), face_rot_y)

			# 在 2~3 层窗侧稀疏挂载 Poly Haven 锈蚀/正常空调外机（按子网拆分单挂！）
			if (fl == 1 or fl == 2) and ((ci + fl) % 3 == 0):
				var ac_pos: Vector3 = make_face_pos.call(along + 1.18, wy - 0.42, 0.22)
				var ac_sub: String = "exterior_aircon_unit_rusted" if ((ci + fl) % 2 == 0) else "exterior_aircon_unit"
				_place_cc0_submesh(unit, "exterior_aircon_unit", ac_sub, Vector2(ac_pos.x, ac_pos.z), ac_pos.y, face_rot_y, 0.86, false, false)

func _add_ext_brick_wall_run(parent: Node3D, a: Vector3, b: Vector3, height: float, mats: Dictionary, buckets: Dictionary) -> void:
	var dx: float = b.x - a.x
	var dz: float = b.z - a.z
	var length: float = sqrt(dx * dx + dz * dz)
	if length < 0.2:
		return
	var rot_y: float = -atan2(dz, dx)
	var mid := (a + b) * 0.5
	_add_box(parent, Vector3(mid.x, a.y + height * 0.5, mid.z), Vector3(length, height, 0.26), mats["brick"], false, rot_y, false)
	_push_ext_box(buckets, "conc_trim", Vector3(mid.x, a.y + height + 0.06, mid.z), Vector3(length + 0.08, 0.12, 0.34), rot_y)
	var pillars: int = maxi(2, int(round(length / 4.2)) + 1)
	for i in range(pillars):
		var t: float = float(i) / float(pillars - 1)
		var pp: Vector3 = a.lerp(b, t)
		_push_ext_box(buckets, "conc_trim", Vector3(pp.x, a.y + height * 0.5 + 0.06, pp.z), Vector3(0.38, height + 0.14, 0.38), rot_y)

func _add_ext_street_lamp(parent: Node3D, pos: Vector3, rot_y: float, is_warm: bool, mats: Dictionary) -> Vector3:
	_place_cc0_prop(parent, "street_lamp_01", Vector2(pos.x, pos.z), pos.y, rot_y, 1.08, false, false)
	var bulb_pos := pos + Vector3(0.0, 3.92, 0.0)
	var bulb := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.13
	bulb.mesh = sm
	bulb.material_override = mats["bulb_amber"] if is_warm else mats["bulb_cool"]
	bulb.position = bulb_pos
	bulb.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(bulb)

	var spot := SpotLight3D.new()
	spot.light_color = Color(1.0, 0.72, 0.32) if is_warm else Color(0.58, 0.80, 0.98)
	spot.light_energy = 16.5 if is_warm else 12.5
	spot.spot_range = 20.5
	spot.spot_attenuation = 1.24
	spot.spot_angle = 66.0
	spot.spot_angle_attenuation = 0.70
	spot.light_volumetric_fog_energy = 1.55
	spot.light_cull_mask = 4 # 仅照亮 Layer 3 室外世界，绝对零泄漏进 1F 室内！
	spot.shadow_enabled = false
	spot.position = bulb_pos - Vector3(0.0, 0.10, 0.0)
	spot.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
	parent.add_child(spot)
	return bulb_pos

func _add_ext_wall_lamp(parent: Node3D, pos: Vector3, rot_y: float, is_warm: bool, mats: Dictionary) -> Vector3:
	_place_cc0_prop(parent, "street_lamp_02", Vector2(pos.x, pos.z), pos.y, rot_y, 1.0, false, false)
	var fwd := Vector3(sin(rot_y), 0.0, cos(rot_y))
	var bulb_pos := pos + fwd * 0.68 + Vector3(0.0, 1.48, 0.0)
	var bulb := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.10
	bulb.mesh = sm
	bulb.material_override = mats["bulb_amber"] if is_warm else mats["bulb_cool"]
	bulb.position = bulb_pos
	bulb.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(bulb)

	var spot := SpotLight3D.new()
	spot.light_color = Color(1.0, 0.74, 0.36) if is_warm else Color(0.58, 0.80, 0.98)
	spot.light_energy = 14.5
	spot.spot_range = 16.5
	spot.spot_attenuation = 1.28
	spot.spot_angle = 68.0
	spot.spot_angle_attenuation = 0.74
	spot.light_volumetric_fog_energy = 1.35
	spot.light_cull_mask = 4
	spot.shadow_enabled = false
	spot.position = bulb_pos - Vector3(0.0, 0.12, 0.0)
	spot.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
	parent.add_child(spot)
	return bulb_pos

func _add_ext_catenary_wire(buckets: Dictionary, a: Vector3, b: Vector3, sag: float) -> void:
	var segs: int = 10
	var prev: Vector3 = a
	for i in range(1, segs + 1):
		var t: float = float(i) / float(segs)
		var p: Vector3 = a.lerp(b, t)
		p.y -= sin(t * PI) * sag
		var diff: Vector3 = p - prev
		var d: float = diff.length()
		if d > 0.01:
			var mid: Vector3 = (prev + p) * 0.5
			var basis: Basis = Basis.looking_at(diff / d, Vector3.UP) * Basis.from_scale(Vector3(0.024, 0.024, d))
			_push_ext_box_xform(buckets, "wire", Transform3D(basis, mid))
		prev = p

func _add_ext_utility_pole(parent: Node3D, pos: Vector3, height: float, mats: Dictionary) -> Vector3:
	var pole := MeshInstance3D.new()
	var pm := CylinderMesh.new()
	pm.top_radius = 0.09
	pm.bottom_radius = 0.14
	pm.height = height
	pole.mesh = pm
	pole.material_override = mats["conc_trim"]
	pole.position = pos + Vector3(0.0, height * 0.5, 0.0)
	pole.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(pole)
	_add_box(parent, pos + Vector3(0.0, height - 0.35, 0.0), Vector3(1.15, 0.09, 0.10), mats["rust_iron"], false, 0.0, false)
	return pos + Vector3(0.0, height - 0.30, 0.0)

func _add_ext_rain_zone(parent: Node3D, zone_name: String, pos: Vector3, extents: Vector3, amount: int = 180) -> void:
	var gp := GPUParticles3D.new()
	gp.name = zone_name
	gp.amount = amount
	gp.lifetime = 0.72
	gp.preprocess = 0.72
	gp.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	gp.visibility_aabb = AABB(
		Vector3(-extents.x - 1.5, -12.0, -extents.z - 1.5),
		Vector3(extents.x * 2.0 + 3.0, 14.0, extents.z * 2.0 + 3.0)
	)
	var pm := ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pm.emission_box_extents = extents
	pm.direction = Vector3(0.03, -1.0, 0.02)
	pm.spread = 1.8
	pm.initial_velocity_min = 14.0
	pm.initial_velocity_max = 18.0
	pm.gravity = Vector3(0.0, -6.0, 0.0)
	gp.process_material = pm

	var drop := BoxMesh.new()
	drop.size = Vector3(0.0065, 0.44, 0.0065)
	var dmat := StandardMaterial3D.new()
	dmat.albedo_color = Color(0.76, 0.88, 1.0, 0.42)
	dmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	dmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	drop.material = dmat
	gp.draw_pass_1 = drop
	gp.position = pos
	parent.add_child(gp)

func _build_1f_exterior_world() -> void:
	var ext_root := Node3D.new()
	ext_root.name = "Floor1ExteriorWorld"
	add_child(ext_root)

	var mats: Dictionary = _make_1f_exterior_mats()
	var buckets: Dictionary = {}
	var g_y: float = -0.04

	# ==================== 1. 室外雨夜主月光 + 反向天光辅光（严格仅照亮 Layer 3，0% 穿透室内） ====================
	var ext_moon := DirectionalLight3D.new()
	ext_moon.name = "ExteriorMoonLight1F"
	ext_moon.light_color = Color(0.46, 0.68, 0.96)
	ext_moon.light_energy = 1.30
	ext_moon.light_volumetric_fog_energy = 0.0
	ext_moon.light_cull_mask = 4
	ext_moon.shadow_enabled = false
	ext_moon.rotation_degrees = Vector3(-38.0, -32.0, 0.0)
	ext_root.add_child(ext_moon)

	# 反向低仰角雨夜天光辅光（照亮 2/3/5/6 号楼背光砖墙与湿树叶轮廓，根除“亮灯窗悬空黑空”观感，0 室内泄漏）
	var ext_sky_fill := DirectionalLight3D.new()
	ext_sky_fill.name = "ExteriorSkyFill1F"
	ext_sky_fill.light_color = Color(0.30, 0.48, 0.72)
	ext_sky_fill.light_energy = 0.46
	ext_sky_fill.light_volumetric_fog_energy = 0.0
	ext_sky_fill.light_cull_mask = 4
	ext_sky_fill.shadow_enabled = false
	ext_sky_fill.rotation_degrees = Vector3(-28.0, 148.0, 0.0)
	ext_root.add_child(ext_sky_fill)

	# ==================== 2. 室外湿润反光地面、小区柏油主路、西窄巷与花坛 ====================
	var gnd := Node3D.new()
	gnd.name = "ExteriorGroundAndRoads"
	ext_root.add_child(gnd)

	# 大院水泥基底（顶面 y=-0.04，低于 1F 室内水磨石 0.0 零穿插）
	_add_box(gnd, Vector3(2.0, g_y - 0.10, 0.0), Vector3(96.0, 0.20, 94.0), mats["pavement"], false, 0.0, false)
	# 南院东西向湿润柏油小区主路（z ∈ [13.9, 21.1]）
	_add_box(gnd, Vector3(2.0, g_y + 0.01, 17.5), Vector3(92.0, 0.04, 7.2), mats["asphalt"], false, 0.0, false)
	_add_box(gnd, Vector3(2.0, g_y + 0.06, 13.78), Vector3(92.0, 0.12, 0.28), mats["conc_trim"], false, 0.0, false)
	_add_box(gnd, Vector3(2.0, g_y + 0.06, 21.22), Vector3(92.0, 0.12, 0.28), mats["conc_trim"], false, 0.0, false)
	for rx in [-24.0, -17.5, -11.0, -4.5, 2.0, 8.5, 15.0, 21.5]:
		_push_ext_box(buckets, "yellow_line", Vector3(float(rx), g_y + 0.032, 17.5), Vector3(2.8, 0.01, 0.15))
	# 西侧雨夜窄巷柏油面（x ∈ [-19.9, -14.7], z ∈ [-20.5, 14.2]）
	_add_box(gnd, Vector3(-17.3, g_y + 0.01, -3.2), Vector3(5.2, 0.04, 34.8), mats["asphalt"], false, 0.0, false)
	# 南门厅门外步道与东西两座水泥红砖花坛
	_add_box(gnd, Vector3(0.0, g_y + 0.02, 11.1), Vector3(3.4, 0.04, 5.6), mats["conc_trim"], false, 0.0, false)
	for bed_cfg in [
		[Vector3(-5.65, g_y + 0.16, 11.90), Vector3(7.1, 0.32, 2.8)],
		[Vector3(6.35, g_y + 0.16, 11.90), Vector3(8.5, 0.32, 2.8)],
	]:
		var bpos: Vector3 = bed_cfg[0] as Vector3
		var bsz: Vector3 = bed_cfg[1] as Vector3
		_add_box(gnd, bpos, bsz, mats["brick"], false, 0.0, false)
		_add_box(gnd, bpos + Vector3(0.0, 0.14, 0.0), Vector3(bsz.x - 0.28, 0.08, bsz.z - 0.28), mats["soil"], false, 0.0, false)

	# ==================== 3. 四号楼自身完整红砖外立面 + 2F–5F 主楼壳（零穿帮） ====================
	_build_1f_building4_outer_shell(ext_root, mats, buckets)

	# ==================== 4. 南院主景区（门头雨棚 / 罩车 / 长椅 / 乔灌木 / 钠灯 / 小区铁门 / 对面 3 号楼） ====================
	var south := Node3D.new()
	south.name = "SouthCourtyard"
	ext_root.add_child(south)

	# 单元门头混凝土雨棚（精确贴南墙 z=8.09，正面朝 +Z，与传达室南窗 x=-2.46 留足 1.00m 净距）
	_place_barrier_glb(south, "exterior_unit_canopy.glb", Vector3(0.0, -0.02, 8.09), 0.0, Vector3.ONE, false)
	var canopy_lt := OmniLight3D.new()
	canopy_lt.name = "UnitCanopyCeilingGlow"
	canopy_lt.light_color = Color(1.0, 0.72, 0.36)
	canopy_lt.light_energy = 2.4
	canopy_lt.omni_range = 8.0
	canopy_lt.omni_attenuation = 1.40
	canopy_lt.light_volumetric_fog_energy = 1.0
	canopy_lt.light_cull_mask = 4
	canopy_lt.shadow_enabled = false
	canopy_lt.position = Vector3(0.0, 2.38, 9.05)
	south.add_child(canopy_lt)
	_place_cc0_prop(south, "security_light", Vector2(-1.68, 8.13), 2.58, 0.0, 0.92, false, false)
	_place_cc0_prop(south, "security_light", Vector2(1.68, 8.13), 2.58, 0.0, 0.92, false, false)

	# 门头两侧水泥花盆 + 灌木 & 垃圾桶
	_place_cc0_prop(south, "planter_box_01", Vector2(-1.95, 9.85), g_y, 0.0, 1.0, false, false)
	_place_cc0_submesh(south, "shrub_03", "shrub_03_a", Vector2(-1.95, 9.85), g_y + 0.36, 0.3, 1.25, false, false)
	_place_cc0_prop(south, "planter_box_01", Vector2(1.95, 9.85), g_y, 0.0, 1.0, false, false)
	_place_cc0_submesh(south, "shrub_03", "shrub_03_b", Vector2(1.95, 9.85), g_y + 0.36, -0.4, 1.25, false, false)
	_place_cc0_variant_group(south, "metal_trash_can", "rust", Vector3(-0.5, 0.0, 0.0), Vector2(2.65, 9.55), g_y, 0.25, 0.86, false, false)
	_place_cc0_prop(south, "trashbag", Vector2(3.15, 9.52), g_y, 0.7, 0.88, false, false)

	# 南院东西花坛乔木与灌木（西花坛留出传达室南窗 x=-3.2 清晰望向主路与 3 号楼的通透视廊）
	_place_barrier_glb(south, "exterior_courtyard_tree_a.glb", Vector3(-7.8, g_y + 0.18, 11.9), 0.55, Vector3(0.95, 0.95, 0.95), false)
	_place_barrier_glb(south, "exterior_courtyard_tree_b.glb", Vector3(7.4, g_y + 0.18, 11.7), 1.45, Vector3(0.96, 0.96, 0.96), false)
	_place_barrier_glb(south, "exterior_courtyard_tree_b.glb", Vector3(-13.6, g_y, 22.8), 2.2, Vector3(1.02, 1.02, 1.02), false)
	_place_barrier_glb(south, "exterior_courtyard_tree_a.glb", Vector3(12.6, g_y, 22.4), -0.9, Vector3(1.0, 1.0, 1.0), false)
	_place_barrier_glb(south, "exterior_courtyard_tree_a.glb", Vector3(-1.4, g_y, 23.0), 1.8, Vector3(0.88, 0.88, 0.88), false)

	var bed_y: float = g_y + 0.26
	_place_cc0_submesh(south, "shrub_02", "shrub_02_b", Vector2(-5.5, 11.9), bed_y - 0.04, 0.4, 0.85, false, false)
	_place_cc0_submesh(south, "shrub_02", "shrub_02_d", Vector2(-8.6, 11.4), bed_y - 0.04, 1.2, 0.88, false, false)
	_place_cc0_submesh(south, "shrub_04", "shrub_04", Vector2(-3.2, 12.1), bed_y, 0.2, 1.65, false, false)
	_place_cc0_submesh(south, "shrub_03", "shrub_03_a", Vector2(-2.7, 11.5), bed_y, 0.8, 1.45, false, false)
	_place_cc0_submesh(south, "shrub_02", "shrub_02_d", Vector2(3.4, 11.8), bed_y - 0.04, -0.5, 0.90, false, false)
	_place_cc0_submesh(south, "shrub_04", "shrub_04", Vector2(5.4, 12.1), bed_y, 1.1, 1.75, false, false)
	_place_cc0_submesh(south, "shrub_02", "shrub_02_a", Vector2(9.4, 11.7), bed_y - 0.04, 0.7, 0.88, false, false)
	_place_cc0_submesh(south, "weed_plant_02", "weed_plant_02_a_LOD0", Vector2(-4.4, 8.35), g_y, 0.2, 1.6, false, false)
	_place_cc0_submesh(south, "weed_plant_02", "weed_plant_02_b_LOD0", Vector2(-11.4, 8.35), g_y, 1.1, 1.6, false, false)

	# 院落街景道具（木长椅 / 1999 雨布罩车 / 隔离墩 / 路边电箱 / 琥珀钠灯 / 东口铸铁院门）
	_place_cc0_prop(south, "painted_wooden_bench", Vector2(-3.9, 13.52), g_y + 0.01, 0.0, 1.0, false, false)
	_place_cc0_prop(south, "painted_wooden_bench", Vector2(4.6, 13.52), g_y + 0.01, 0.0, 1.0, false, false)
	_place_cc0_prop(south, "covered_car", Vector2(-6.3, 15.85), g_y + 0.02, PI * 0.5 + 0.05, 1.0, false, false)
	_place_cc0_prop(south, "concrete_road_barrier_02", Vector2(11.4, 15.10), g_y + 0.02, 0.12, 0.95, false, false)
	_place_cc0_prop(south, "concrete_road_barrier_02", Vector2(-13.6, 15.20), g_y + 0.02, -0.18, 0.95, false, false)
	_place_cc0_prop(south, "utility_box_02", Vector2(11.8, 10.7), g_y, 0.0, 1.0, false, false)

	var s_lamp_w: Vector3 = _add_ext_street_lamp(south, Vector3(-10.4, g_y + 0.02, 13.45), 0.0, true, mats)
	var s_lamp_mid: Vector3 = _add_ext_street_lamp(south, Vector3(-0.9, g_y + 0.02, 21.48), PI, true, mats)
	var s_lamp_e: Vector3 = _add_ext_street_lamp(south, Vector3(9.8, g_y + 0.02, 13.45), 0.0, true, mats)

	# 东口小区铸铁院门 + 红砖院墙（从南单元大门向东斜看清晰可见）
	_place_cc0_prop(south, "large_iron_gate", Vector2(17.8, 17.5), g_y + 0.02, PI * 0.5, 1.12, false, false)
	_add_box(south, Vector3(17.8, g_y + 1.65, 15.72), Vector3(0.65, 3.30, 0.65), mats["brick"], false, 0.0, false)
	_add_box(south, Vector3(17.8, g_y + 1.65, 19.28), Vector3(0.65, 3.30, 0.65), mats["brick"], false, 0.0, false)
	_add_ext_brick_wall_run(south, Vector3(17.8, g_y, 19.55), Vector3(17.8, g_y, 26.8), 2.45, mats, buckets)
	_add_ext_brick_wall_run(south, Vector3(-19.8, g_y, 21.5), Vector3(-19.8, g_y, 27.0), 2.45, mats, buckets)

	# 对面 3 号居民楼（5 层红砖+阳台+空调外机+4 扇零星亮灯住户窗+屋顶水箱）
	_build_exterior_tenement_block(
		south, "Building3OppositeSouth",
		Vector3(0.0, g_y, 31.2), 36.0, 9.0, 5, "N",
		mats["brick"], mats, buckets,
		{"1_2": "warm", "2_5": "warm", "3_3": "cold", "4_4": "red", "1_7": "cold"},
		true
	)
	# 南院远景冷暖环境溢光（仅 Layer 3，让花坛老槐树、罩车与对面 3 号楼红砖立面在雨夜清晰可读）
	var south_yard_wash := OmniLight3D.new()
	south_yard_wash.name = "SouthCourtyardMoonWash"
	south_yard_wash.light_color = Color(0.56, 0.72, 0.94)
	south_yard_wash.light_energy = 3.2
	south_yard_wash.omni_range = 24.0
	south_yard_wash.omni_attenuation = 1.25
	south_yard_wash.light_volumetric_fog_energy = 0.0
	south_yard_wash.light_cull_mask = 4
	south_yard_wash.shadow_enabled = false
	south_yard_wash.position = Vector3(-3.5, 5.2, 22.8)
	south.add_child(south_yard_wash)

	# ==================== 5. 北后院景区（开放式单车棚 / 锈单车 / 晾衣架 / 铁丝网 / 乔木 / 5 号楼） ====================
	var north := Node3D.new()
	north.name = "NorthBackyard"
	ext_root.add_child(north)

	# 两座错落开放式波纹铁皮单车棚（z=-15.6，离北外墙 3m 净距，完全敞开不挡 5 号楼与夜空）
	_place_barrier_glb(north, "exterior_bike_shed.glb", Vector3(0.2, g_y, -15.6), 0.0, Vector3.ONE, false)
	_place_barrier_glb(north, "exterior_bike_shed.glb", Vector3(-9.8, g_y, -15.6), 0.0, Vector3(0.62, 1.0, 1.0), false)
	# 棚下锈单车、废铁桶炉、蜂窝煤垛与木箱（全部内收至 z∈[-15.4,-14.9]，彻底远离 z=-16.85 低檐侧横杆零穿模！）
	_place_barrier_glb(north, "barrier_rusted_bicycle.glb", Vector3(-10.1, g_y, -15.2), 0.22, Vector3.ONE, false)
	_place_barrier_glb(north, "barrier_rusted_bicycle.glb", Vector3(-2.1, g_y, -15.2), -0.18, Vector3.ONE, false)
	_place_barrier_glb(north, "barrier_rusted_bicycle.glb", Vector3(1.5, g_y, -15.2), 0.28, Vector3.ONE, false)
	_place_barrier_glb(north, "barrier_rusted_bicycle.glb", Vector3(3.7, g_y, -15.1), -0.35, Vector3.ONE, false)
	_place_cc0_prop(north, "barrel_stove", Vector2(-0.5, -15.1), g_y, 0.4, 1.0, false, false)
	_place_barrier_glb(north, "prop_coal_heap_90s.glb", Vector3(-8.0, g_y, -15.0), 0.2, Vector3(0.95, 0.95, 0.95), false)
	_place_cc0_prop(north, "old_tyre", Vector2(4.4, -15.2), g_y, 0.3, 1.0, false, false)
	_place_cc0_prop(north, "wooden_crate_02", Vector2(-3.4, -15.0), g_y, 0.12, 0.95, false, false)

	# 东段后院晾衣区（WIN-N4 视野）
	_place_barrier_glb(north, "prop_7f_drying_rack_90s.glb", Vector3(8.6, g_y, -15.2), 0.18, Vector3.ONE, false)
	_place_barrier_glb(north, "prop_7f_drying_rack_90s.glb", Vector3(11.4, g_y, -15.6), -0.25, Vector3.ONE, false)
	_place_cc0_prop(north, "Barrel_02", Vector2(6.2, -15.8), g_y, 0.5, 0.96, false, false)

	# 单车棚防雨外灯（稳挂于高檐底面下方 y=2.08，零穿铁皮顶；仅照亮 Layer 3 棚内单车与湿地面）
	for sx_sl in [-2.4, 2.8]:
		_place_cc0_prop(north, "security_light", Vector2(float(sx_sl), -14.18), 2.08, PI, 0.90, false, false)
		var slt := OmniLight3D.new()
		slt.light_color = Color(0.96, 0.72, 0.36) if sx_sl < 0.0 else Color(0.64, 0.84, 0.96)
		slt.light_energy = 3.2
		slt.omni_range = 9.0
		slt.omni_attenuation = 1.38
		slt.light_volumetric_fog_energy = 1.0
		slt.light_cull_mask = 4
		slt.shadow_enabled = false
		slt.position = Vector3(float(sx_sl), 2.04, -14.65)
		north.add_child(slt)

	# 后院中景分段铁丝网围栏 + 4 棵高矮老树 + 灌木蕨类 + 2 盏路灯 + 红砖院墙
	for fx_cl in [-11.4, -7.6, 5.4, 9.2]:
		_place_cc0_submesh(north, "modular_chainlink_fence", "modular_chainlink_fence_double", Vector2(float(fx_cl), -18.5), g_y, 0.0, 1.0, false, false)
		_place_cc0_submesh(north, "modular_chainlink_fence", "modular_chainlink_fence_post", Vector2(float(fx_cl), -18.5), g_y, 0.0, 1.0, false, false)

	_place_barrier_glb(north, "exterior_courtyard_tree_a.glb", Vector3(-12.4, g_y, -19.2), 1.1, Vector3(0.98, 0.98, 0.98), false)
	_place_barrier_glb(north, "exterior_courtyard_tree_b.glb", Vector3(-4.0, g_y, -20.5), 0.3, Vector3(1.04, 1.04, 1.04), false)
	_place_barrier_glb(north, "exterior_courtyard_tree_a.glb", Vector3(6.4, g_y, -19.1), -1.3, Vector3(0.96, 0.96, 0.96), false)
	_place_barrier_glb(north, "exterior_courtyard_tree_b.glb", Vector3(12.6, g_y, -20.2), 2.4, Vector3(1.0, 1.0, 1.0), false)

	_place_cc0_submesh(north, "shrub_02", "shrub_02_a", Vector2(-10.5, -18.8), g_y - 0.03, 0.6, 0.92, false, false)
	_place_cc0_submesh(north, "shrub_02", "shrub_02_c", Vector2(3.2, -19.2), g_y - 0.03, -0.8, 0.90, false, false)
	_place_cc0_submesh(north, "shrub_02", "shrub_02_b", Vector2(9.8, -19.0), g_y - 0.03, 1.4, 0.92, false, false)
	_place_cc0_submesh(north, "fern_02", "fern_02_b", Vector2(-6.4, -11.95), g_y, 0.3, 1.15, false, false)
	_place_cc0_submesh(north, "fern_02", "fern_02_c", Vector2(5.2, -11.95), g_y, 1.2, 1.15, false, false)
	_place_cc0_submesh(north, "weed_plant_02", "weed_plant_02_a_LOD0", Vector2(-9.2, -11.65), g_y, 0.5, 1.65, false, false)

	var n_lamp_w: Vector3 = _add_ext_street_lamp(north, Vector3(-6.8, g_y, -18.0), 0.0, true, mats)
	var n_lamp_e: Vector3 = _add_ext_street_lamp(north, Vector3(7.4, g_y, -18.0), 0.0, false, mats)
	_add_ext_brick_wall_run(north, Vector3(-19.8, g_y, -21.8), Vector3(24.8, g_y, -21.8), 2.32, mats, buckets)

	# 北侧对面 5 号居民楼（5 层斑驳砖混+阳台+外机+3 扇零星暗灯+屋顶水箱）
	_build_exterior_tenement_block(
		north, "Building5OppositeNorth",
		Vector3(0.0, g_y, -31.8), 36.0, 9.0, 5, "S",
		mats["brick_cool"], mats, buckets,
		{"1_3": "warm", "2_6": "cold", "3_1": "warm", "4_5": "cold"},
		true
	)
	var north_yard_wash := OmniLight3D.new()
	north_yard_wash.name = "NorthCourtyardMoonWash"
	north_yard_wash.light_color = Color(0.52, 0.70, 0.94)
	north_yard_wash.light_energy = 2.9
	north_yard_wash.omni_range = 24.0
	north_yard_wash.omni_attenuation = 1.25
	north_yard_wash.light_volumetric_fog_energy = 0.0
	north_yard_wash.light_cull_mask = 4
	north_yard_wash.shadow_enabled = false
	north_yard_wash.position = Vector3(0.0, 5.2, -23.8)
	north.add_child(north_yard_wash)

	# ==================== 6. 西侧雨夜窄巷（相邻 2 号楼 / 壁挂路灯 / 隔离墩 / 电箱 / 蕨类野草） ====================
	var west := Node3D.new()
	west.name = "WestRainAlley"
	ext_root.add_child(west)

	_build_exterior_tenement_block(
		west, "Building2WestNeighbor",
		Vector3(-24.8, g_y, -2.0), 9.0, 36.0, 5, "E",
		mats["brick_cool"], mats, buckets,
		{"1_2": "warm", "2_5": "cold", "3_6": "warm"},
		false
	)
	var w_lamp_n: Vector3 = _add_ext_wall_lamp(west, Vector3(-20.22, 3.32, -6.2), PI * 0.5, true, mats)
	var w_lamp_s: Vector3 = _add_ext_wall_lamp(west, Vector3(-20.22, 3.32, 6.2), PI * 0.5, false, mats)

	_place_cc0_prop(west, "concrete_road_barrier_02", Vector2(-17.4, 7.6), g_y + 0.02, 0.22, 0.95, false, false)
	_place_cc0_prop(west, "concrete_road_barrier_02", Vector2(-17.2, -8.4), g_y + 0.02, -0.15, 0.95, false, false)
	_place_cc0_prop(west, "utility_box_02", Vector2(-19.55, -4.4), g_y + 0.02, PI * 0.5, 1.0, false, false)
	_place_cc0_variant_group(west, "metal_trash_can", "rust", Vector3(-0.5, 0.0, 0.0), Vector2(-19.4, 4.4), g_y + 0.02, 0.4, 0.85, false, false)
	_place_cc0_prop(west, "trashbag", Vector2(-19.2, 5.1), g_y + 0.02, 1.1, 0.88, false, false)
	_place_cc0_submesh(west, "fern_02", "fern_02_a", Vector2(-15.05, -7.8), g_y + 0.02, 0.6, 1.1, false, false)
	_place_cc0_submesh(west, "fern_02", "fern_02_d", Vector2(-19.55, -7.2), g_y + 0.02, -0.4, 1.1, false, false)
	_place_cc0_submesh(west, "weed_plant_02", "weed_plant_02_c_LOD0", Vector2(-15.05, 5.1), g_y + 0.02, 0.2, 1.65, false, false)
	_place_barrier_glb(west, "exterior_courtyard_tree_b.glb", Vector3(-17.6, g_y, -15.6), 0.7, Vector3(0.95, 0.95, 0.95), false)
	_place_barrier_glb(west, "exterior_courtyard_tree_a.glb", Vector3(-17.8, g_y, 11.4), -0.5, Vector3(0.92, 0.92, 0.92), false)

	var w_pole_n: Vector3 = _add_ext_utility_pole(west, Vector3(-15.7, g_y, -10.0), 6.2, mats)
	var w_pole_s: Vector3 = _add_ext_utility_pole(west, Vector3(-15.7, g_y, 10.2), 6.2, mats)

	# ==================== 7. 东侧院落（老槐树影正对 WIN-E2 钉板窗 / 灌木 / 钠灯 / 东邻 6 号楼） ====================
	var east := Node3D.new()
	east.name = "EastCourtyard"
	ext_root.add_child(east)

	_place_barrier_glb(east, "exterior_courtyard_tree_a.glb", Vector3(20.2, g_y, 0.85), 0.85, Vector3(1.0, 1.0, 1.0), false)
	_place_barrier_glb(east, "exterior_courtyard_tree_b.glb", Vector3(21.6, g_y, -8.4), 2.15, Vector3(1.02, 1.02, 1.02), false)
	_place_barrier_glb(east, "exterior_courtyard_tree_a.glb", Vector3(22.2, g_y, 9.6), -0.6, Vector3(0.96, 0.96, 0.96), false)

	_place_cc0_submesh(east, "shrub_02", "shrub_02_a", Vector2(18.6, 2.2), g_y - 0.03, 0.4, 0.92, false, false)
	_place_cc0_submesh(east, "shrub_02", "shrub_02_d", Vector2(19.2, -5.6), g_y - 0.03, 1.5, 0.90, false, false)
	_place_cc0_submesh(east, "shrub_03", "shrub_03_b", Vector2(16.6, -7.2), g_y, 0.3, 1.4, false, false)
	_place_cc0_submesh(east, "fern_02", "fern_02_b", Vector2(15.2, -0.8), g_y, -0.7, 1.15, false, false)
	_place_cc0_prop(east, "painted_wooden_bench", Vector2(18.5, -6.2), g_y, -PI * 0.5, 1.0, false, false)
	_place_cc0_prop(east, "planter_box_01", Vector2(17.1, -8.2), g_y, PI * 0.5, 1.0, false, false)

	var e_lamp_mid: Vector3 = _add_ext_street_lamp(east, Vector3(19.2, g_y, -1.8), -PI * 0.5, true, mats)
	var e_lamp_n: Vector3 = _add_ext_street_lamp(east, Vector3(20.0, g_y, -11.4), -PI * 0.5, false, mats)
	# 东端钉板窗 WIN-E2 正对老槐树湿枝暖琥珀侧照（仅 Layer 3，让木板缝外老树枝叶与 6 号楼轮廓清晰可见）
	var east_tree_rim := OmniLight3D.new()
	east_tree_rim.name = "EastTreeSodiumSideRim"
	east_tree_rim.light_color = Color(1.0, 0.74, 0.36)
	east_tree_rim.light_energy = 4.2
	east_tree_rim.omni_range = 14.5
	east_tree_rim.omni_attenuation = 1.28
	east_tree_rim.light_volumetric_fog_energy = 0.85
	east_tree_rim.light_cull_mask = 4
	east_tree_rim.shadow_enabled = false
	east_tree_rim.position = Vector3(18.0, 2.8, 2.4)
	east.add_child(east_tree_rim)
	_add_ext_brick_wall_run(east, Vector3(24.8, g_y, -21.8), Vector3(24.8, g_y, 14.2), 2.38, mats, buckets)

	_build_exterior_tenement_block(
		east, "Building6EastNeighbor",
		Vector3(32.5, g_y, -3.5), 9.0, 32.0, 5, "W",
		mats["brick"], mats, buckets,
		{"1_3": "warm", "2_1": "cold", "3_4": "warm"},
		false
	)

	# ==================== 8. 架空悬垂黑电线网（贯穿四面院落与楼顶上空，MultiMesh 1 Draw Call 合批） ====================
	var wires := Node3D.new()
	wires.name = "ExteriorOverheadWires"
	ext_root.add_child(wires)
	var s_pole_w: Vector3 = _add_ext_utility_pole(wires, Vector3(-13.8, g_y, 13.4), 6.2, mats)
	var s_pole_e: Vector3 = _add_ext_utility_pole(wires, Vector3(15.2, g_y, 13.4), 6.2, mats)
	var n_pole_w: Vector3 = _add_ext_utility_pole(wires, Vector3(-14.2, g_y, -18.2), 6.0, mats)
	var n_pole_e: Vector3 = _add_ext_utility_pole(wires, Vector3(15.2, g_y, -18.2), 6.0, mats)

	for pair in [
		[s_pole_w, s_pole_e, 0.85],
		[s_pole_w + Vector3(0.0, -0.30, 0.25), s_pole_e + Vector3(0.0, -0.30, 0.25), 1.05],
		[s_pole_w, Vector3(-8.0, 6.2, 26.7), 0.78],
		[s_pole_e, Vector3(10.0, 6.2, 26.7), 0.78],
		[s_lamp_w + Vector3(0.0, 0.2, 0.0), s_lamp_mid + Vector3(0.0, 0.2, 0.0), 0.65],
		[s_lamp_mid + Vector3(0.0, 0.2, 0.0), s_lamp_e + Vector3(0.0, 0.2, 0.0), 0.65],
		[n_pole_w, n_pole_e, 0.85],
		[n_pole_w + Vector3(0.0, -0.28, -0.22), n_pole_e + Vector3(0.0, -0.28, -0.22), 1.02],
		[n_pole_w, Vector3(-9.0, 6.0, -27.2), 0.70],
		[n_pole_e, Vector3(9.5, 6.0, -27.2), 0.70],
		[n_lamp_w + Vector3(0.0, 0.2, 0.0), n_lamp_e + Vector3(0.0, 0.2, 0.0), 0.65],
		[w_pole_n, w_pole_s, 0.75],
		[w_pole_n, w_lamp_n + Vector3(0.0, 0.4, 0.0), 0.42],
		[w_pole_s, w_lamp_s + Vector3(0.0, 0.4, 0.0), 0.42],
		[e_lamp_mid + Vector3(0.0, 0.2, 0.0), e_lamp_n + Vector3(0.0, 0.2, 0.0), 0.62],
		[e_lamp_mid + Vector3(0.0, 0.2, 0.0), s_pole_e, 0.72],
	]:
		_add_ext_catenary_wire(buckets, pair[0] as Vector3, pair[1] as Vector3, float(pair[2]))

	# 批量提交全部室外重复建筑构件与电线（~1400 实例合并为 <=11 个 MultiMeshInstance3D Draw Call）
	_flush_ext_box_buckets(ext_root, buckets, mats)

	# ==================== 9. 四面界外 3D 夜雨丝（严守建筑外 >=1.0m，零室内飘雨） ====================
	var rain_root := Node3D.new()
	rain_root.name = "ExteriorNightRain1F"
	ext_root.add_child(rain_root)
	_add_ext_rain_zone(rain_root, "RainSouthYard", Vector3(0.0, 9.2, 15.6), Vector3(17.0, 0.4, 6.2), 240)
	_add_ext_rain_zone(rain_root, "RainNorthYard", Vector3(0.0, 9.2, -18.2), Vector3(17.0, 0.4, 5.8), 220)
	_add_ext_rain_zone(rain_root, "RainWestAlley", Vector3(-17.4, 8.8, -1.5), Vector3(2.0, 0.4, 12.2), 180)
	_add_ext_rain_zone(rain_root, "RainEastYard", Vector3(19.6, 9.2, -2.5), Vector3(4.0, 0.4, 11.2), 200)

	# 统一将室外世界全部网格纳入 Layer 1 + Layer 3（mask = 5），接受室外月光/远景钠灯且绝对隔离室内渲染层！
	_set_visual_layers_recursive(ext_root, 5)

func _build_cc0_grime_decals() -> void:
	if bool(floor_data.get("openSky", false)):
		return
	var man: Dictionary = _load_cc0_manifest()
	if man.is_empty():
		return
	var decal_ids: Array = man.get("decals", [])
	if decal_ids.is_empty():
		return

	var root := Node3D.new()
	root.name = "CC0GrimeDecals"
	add_child(root)

	var fnum: int = int(floor_data.get("floorNumber", 1))
	if fnum == 1:
		# 1F 精准手工布置 AmbientCG 实拍漏水/墙顶渗渍/踢脚返潮/管下水迹（零黑框，完美贴合 WallShell_* 浮雕墙皮）
		var n_wall := Vector3(0.0, 0.0, 1.0)
		var s_wall := Vector3(0.0, 0.0, -1.0)
		var w_wall := Vector3(1.0, 0.0, 0.0)
		var e_wall := Vector3(-1.0, 0.0, 0.0)

		# 门厅主电表箱下方渗水 + 门厅墙顶/墙脚返潮
		_add_wall_grime_decal(root, "Leaking006", Vector3(1.51, 0.84, 3.20), e_wall, 0.44, 1.48, 0.82)
		_add_wall_grime_decal(root, "Leaking003", Vector3(1.51, 2.58, 5.10), e_wall, 1.85, 0.92, 0.78)
		_add_wall_grime_decal(root, "Leaking009", Vector3(-1.51, 0.42, 5.25), w_wall, 2.10, 0.56, 0.76)
		_add_wall_grime_decal(root, "Leaking012A", Vector3(-1.51, 1.72, 4.45), w_wall, 1.10, 1.10, 0.74)

		# 十字路口北墙（正对门厅，天花板下渗渍 + 煤气罐后返潮）
		_add_wall_grime_decal(root, "Leaking003", Vector3(0.45, 2.60, -1.51), n_wall, 2.15, 1.05, 0.82)
		_add_wall_grime_decal(root, "Leaking009", Vector3(0.20, 0.38, -1.51), n_wall, 2.40, 0.62, 0.78)
		_add_wall_grime_decal(root, "Leaking006", Vector3(-1.35, 0.86, -1.51), n_wall, 0.42, 1.38, 0.80)

		# 东段主走廊北墙（长镜头最核心受光面：顶渗、配电箱下垂渍、梯子旁污渍、墙脚潮斑）
		_add_wall_grime_decal(root, "Leaking001", Vector3(4.95, 2.56, -1.51), n_wall, 2.10, 1.05, 0.80)
		_add_wall_grime_decal(root, "Leaking013A", Vector3(5.30, 1.55, -1.51), n_wall, 1.15, 1.15, 0.75)
		_add_wall_grime_decal(root, "Leaking006", Vector3(6.35, 0.92, -1.51), n_wall, 0.46, 1.55, 0.84)
		_add_wall_grime_decal(root, "Leaking003", Vector3(7.55, 2.58, -1.51), n_wall, 1.95, 0.98, 0.78)
		_add_wall_grime_decal(root, "Leaking009", Vector3(6.80, 0.40, -1.51), n_wall, 2.45, 0.62, 0.80)
		_add_wall_grime_decal(root, "Leaking016A", Vector3(10.72, 1.80, -1.51), n_wall, 0.76, 1.05, 0.74)

		# 东段主走廊南墙（门间污渍、灭火器旁、尽头东墙轮椅背后）
		_add_wall_grime_decal(root, "Leaking017A", Vector3(2.08, 1.12, 1.51), s_wall, 0.92, 0.95, 0.72)
		_add_wall_grime_decal(root, "Leaking006", Vector3(4.85, 1.72, 1.51), s_wall, 0.44, 1.65, 0.78)
		_add_wall_grime_decal(root, "Leaking018A", Vector3(8.05, 1.56, 1.51), s_wall, 1.05, 1.05, 0.74)
		_add_wall_grime_decal(root, "Leaking003", Vector3(12.60, 2.58, 1.51), s_wall, 2.05, 1.02, 0.82)
		_add_wall_grime_decal(root, "Leaking001", Vector3(14.31, 2.68, 0.55), e_wall, 1.85, 0.82, 0.82)
		_add_wall_grime_decal(root, "Leaking009", Vector3(14.31, 0.40, 0.82), e_wall, 1.65, 0.54, 0.80)

		# 新增 1F 阻挡点位墙面渗水与地面井盖/地坪裂损贴花（若对应 AmbientCG 贴花已落盘则自动生效）
		_add_wall_grime_decal(root, "Leaking008", Vector3(1.51, 1.38, 4.90), e_wall, 1.25, 1.15, 0.78)
		_add_wall_grime_decal(root, "Leaking008", Vector3(-12.90, 1.42, 1.51), s_wall, 1.30, 1.15, 0.76)
		_add_wall_grime_decal(root, "Leaking005", Vector3(11.29, 1.35, -2.55), w_wall, 1.20, 1.35, 0.80)
		_add_wall_grime_decal(root, "Leaking005", Vector3(-3.20, 1.25, -8.09), s_wall, 1.45, 1.35, 0.82)
		_add_wall_grime_decal(root, "Leaking004", Vector3(-14.31, 0.86, -3.20), w_wall, 1.15, 1.20, 0.76)
		_add_wall_grime_decal(root, "Leaking004", Vector3(-14.31, 0.44, -6.40), w_wall, 1.35, 0.76, 0.76)
		_add_wall_grime_decal(root, "Leaking004", Vector3(-9.60, 0.44, -11.11), n_wall, 1.40, 0.76, 0.78)
		_add_wall_grime_decal(root, "Leaking004", Vector3(3.20, 0.44, -11.11), n_wall, 1.40, 0.76, 0.78)

		_add_floor_grime_decal(root, "ManholeCover006", Vector3(-3.20, 0.02, -1.16), 0.72, 0.72, 0.0, 0.88)
		_add_floor_grime_decal(root, "ManholeCover006", Vector3(-3.20, 0.02, -8.72), 0.76, 0.76, 0.4, 0.88)
		_add_floor_grime_decal(root, "ManholeCover008", Vector3(12.65, 0.02, -2.20), 0.74, 0.74, 0.25, 0.88)
		_add_floor_grime_decal(root, "AsphaltDamage001", Vector3(13.45, 0.02, -3.20), 1.45, 1.35, 0.15, 0.80)
		_add_floor_grime_decal(root, "AsphaltDamage001", Vector3(0.0, 0.02, 7.36), 1.50, 1.15, 0.0, 0.72)
		_add_floor_grime_decal(root, "AsphaltDamage001", Vector3(0.0, 0.02, -10.52), 1.45, 1.15, 0.3, 0.76)

		# 西段主走廊 + 101 堂屋门侧 + 传达室内墙角潮渍
		_add_wall_grime_decal(root, "Leaking019A", Vector3(-4.82, 1.58, -1.51), n_wall, 0.96, 1.05, 0.74)
		_add_wall_grime_decal(root, "Leaking003", Vector3(-8.80, 2.60, -1.51), n_wall, 2.15, 1.06, 0.80)
		_add_wall_grime_decal(root, "Leaking009", Vector3(-6.20, 0.40, 1.51), s_wall, 2.35, 0.60, 0.76)
		_add_wall_grime_decal(root, "Leaking012A", Vector3(-5.15, 1.65, 1.51), s_wall, 1.10, 1.10, 0.72)
		_add_wall_grime_decal(root, "Leaking003", Vector3(-3.20, 2.74, 7.91), s_wall, 1.85, 0.84, 0.68)
		_add_wall_grime_decal(root, "Leaking009", Vector3(-1.69, 0.38, 6.20), e_wall, 2.10, 0.56, 0.68)
	else:
		# 2F-6F 自动在电表箱下方与长走廊墙段叠加适量 AmbientCG 渗水污渍（提升全楼统一 3A 质感）
		for m in floor_data.get("meters", []):
			var rot_y: float = float(m.get("rotY", 0.0))
			var nrm := Vector3(sin(rot_y), 0.0, cos(rot_y))
			var mp := Vector3(float(m["x"]), 0.82, float(m["z"])) - nrm * 0.04
			_add_wall_grime_decal(root, "Leaking006", mp, nrm, 0.42, 1.40, 0.78)
		var wall_pool: Array = ["Leaking003", "Leaking009", "Leaking013A", "Leaking018A", "Leaking001"]
		var count: int = 0
		for w in floor_data.get("walls", []):
			if count >= 18:
				break
			if bool(w.get("isLintel", false)) or bool(w.get("isParapet", false)):
				continue
			if String(w.get("wallTheme", "")) != "corridor":
				continue
			var x1: float = float(w["x1"])
			var z1: float = float(w["z1"])
			var x2: float = float(w["x2"])
			var z2: float = float(w["z2"])
			var dx: float = x2 - x1
			var dz: float = z2 - z1
			if sqrt(dx * dx + dz * dz) < 2.8:
				continue
			var hv: int = _hash_wall_variant((x1 + x2) * 0.5, (z1 + z2) * 0.5, count)
			if (hv % 3) != 0:
				continue
			var rot_y: float = -atan2(dz, dx)
			var nrm := Vector3(sin(rot_y), 0.0, cos(rot_y))
			if ((hv >> 3) % 2) == 1:
				nrm = -nrm
			var did: String = String(wall_pool[count % wall_pool.size()])
			var wy: float = 2.58 if (did == "Leaking003" or did == "Leaking001") else (0.40 if did == "Leaking009" else 1.55)
			var dw: float = 2.05 if (did == "Leaking003" or did == "Leaking001") else (2.30 if did == "Leaking009" else 1.15)
			var dh: float = 1.02 if (did == "Leaking003" or did == "Leaking001") else (0.58 if did == "Leaking009" else 1.15)
			var wp := Vector3((x1 + x2) * 0.5, wy, (z1 + z2) * 0.5) + nrm * 0.095
			_add_wall_grime_decal(root, did, wp, nrm, dw, dh, 0.76)
			count += 1

# ==================== 视线外道具异变与自发光升级 ====================

func _build_reactive_props_index() -> void:
	var seen_ids: Dictionary = {}
	var declared: Array = floor_data.get("reactiveProps", [])
	for rp in declared:
		var fid: String = String(rp.get("furnitureId", ""))
		if fid == "" or not furniture_by_id.has(fid):
			continue
		var rec: Dictionary = furniture_by_id[fid]
		seen_ids[fid] = true
		reactive_props.append({
			"id": fid,
			"node": rec["root"],
			"kind": String(rec["kind"]),
			"watch_mode": String(rp.get("watchMode", "emissive_escalate")),
			"lights": rec["lights"],
			"emissive_mats": rec["emissive_mats"],
			"cooldown": 0.0,
			"base_rot_y": float(rec["base_rot_y"]),
		})

	# 自动按 kind 补齐经典视线外异变/祭坛/总控道具（兼容未导出 reactiveProps 的旧数据）
	for fid in furniture_by_id.keys():
		if seen_ids.has(fid):
			continue
		var rec: Dictionary = furniture_by_id[fid]
		var kind: String = String(rec["kind"])
		var mode: String = ""
		if TURN_WHEN_UNSEEN_KINDS.has(kind):
			mode = "turn_when_unseen"
		elif STROBE_KINDS.has(kind):
			mode = "strobe"
		elif EMISSIVE_ESCALATE_KINDS.has(kind):
			mode = "emissive_escalate"
		if mode != "":
			reactive_props.append({
				"id": String(fid),
				"node": rec["root"],
				"kind": kind,
				"watch_mode": mode,
				"lights": rec["lights"],
				"emissive_mats": rec["emissive_mats"],
				"cooldown": 0.0,
				"base_rot_y": float(rec["base_rot_y"]),
			})

func update_prop_progression(stage: int, player_pos: Vector3, player_fwd: Vector3, delta: float) -> bool:
	var st: int = clampi(stage, 0, 3)
	var did_silent_turn: bool = false
	var fwd_xz := Vector2(player_fwd.x, player_fwd.z)
	if fwd_xz.length_squared() > 0.0001:
		fwd_xz = fwd_xz.normalized()
	else:
		fwd_xz = Vector2(0.0, -1.0)
	var t_now: float = Time.get_ticks_msec() * 0.001

	for rp in reactive_props:
		var node: Variant = rp.get("node", null)
		if node == null or not is_instance_valid(node):
			continue
		var n3 := node as Node3D
		var mode: String = String(rp.get("watch_mode", ""))
		var cd: float = maxf(0.0, float(rp.get("cooldown", 0.0)) - delta)
		rp["cooldown"] = cd

		if mode == "turn_when_unseen":
			if st >= 1 and cd <= 0.0:
				var ppos: Vector3 = n3.global_position if n3.is_inside_tree() else n3.position
				var to_prop := Vector2(ppos.x - player_pos.x, ppos.z - player_pos.z)
				var dist: float = to_prop.length()
				if dist > 1.4 and dist <= 14.0:
					var dot_v: float = fwd_xz.dot(to_prop / dist)
					if dot_v < 0.22:
						var target_yaw: float = atan2(player_pos.x - ppos.x, player_pos.z - ppos.z)
						var diff: float = absf(wrapf(target_yaw - n3.rotation.y, -PI, PI))
						if diff > 0.16:
							n3.rotation.y = target_yaw
							rp["cooldown"] = 5.0
							play_3d_sfx("f5_costume_rack_cue.ogg", ppos + Vector3(0.0, 1.2, 0.0), -5.0)
							did_silent_turn = true
		elif mode == "emissive_escalate":
			var mult: float = 1.0 + float(st) * 0.45
			for fl in rp.get("lights", []):
				var orig_e: float = float(fl.get("orig_base_energy", 2.0))
				fl["base_energy"] = orig_e * mult
			for em in rp.get("emissive_mats", []):
				var mat: StandardMaterial3D = em["mat"]
				if is_instance_valid(mat):
					mat.emission_energy_multiplier = float(em["base_energy"]) * mult
		elif mode == "strobe":
			var pulse_freq: float = 2.0 + float(st) * 4.5
			var strobe_wave: float = 0.25 + 0.75 * absf(sin(t_now * pulse_freq))
			if st >= 2 and sin(t_now * (pulse_freq * 2.7)) > 0.65:
				strobe_wave = 1.75
			var mult_s: float = (0.85 + float(st) * 0.35) * strobe_wave
			for fl in rp.get("lights", []):
				var orig_e: float = float(fl.get("orig_base_energy", 1.5))
				fl["base_energy"] = orig_e * mult_s
			for em in rp.get("emissive_mats", []):
				var mat: StandardMaterial3D = em["mat"]
				if is_instance_valid(mat):
					mat.emission_energy_multiplier = float(em["base_energy"]) * mult_s

	return did_silent_turn

# ==================== 空间 3D 声场与一次性 3D 音效 ====================

func _build_spatial_audio() -> void:
	var emitters: Array = floor_data.get("spatialAudio", [])
	if emitters.is_empty():
		return
	var root := Node3D.new()
	root.name = "SpatialAudio3D"
	add_child(root)

	for idx in range(emitters.size()):
		var sa: Dictionary = emitters[idx]
		var ogg_rel: String = String(sa.get("ogg", ""))
		var st: AudioStream = _load_audio_stream(ogg_rel)
		if st == null:
			continue
		var dup: AudioStream = st.duplicate() as AudioStream
		if dup is AudioStreamOggVorbis:
			(dup as AudioStreamOggVorbis).loop = true
		var p3 := AudioStreamPlayer3D.new()
		var did_ref: String = String(sa.get("doorId", ""))
		var base_vol: float = float(sa.get("volumeDb", -10.0))
		var starts_muffled: bool = (did_ref != "" and doors_by_id.has(did_ref) and not bool(doors_by_id[did_ref].get("is_open", false)))
		p3.name = String(sa.get("id", "spatial-%d" % idx))
		p3.stream = dup
		p3.position = Vector3(float(sa.get("x", 0.0)), float(sa.get("y", 1.4)), float(sa.get("z", 0.0)))
		p3.max_distance = maxf(4.0, float(sa.get("maxDistance", 14.0)))
		p3.volume_db = base_vol - (3.5 if starts_muffled else 0.0)
		p3.unit_size = 3.5
		p3.attenuation_filter_cutoff_hz = 1250.0 if starts_muffled else 2200.0
		p3.attenuation_model = AudioStreamPlayer3D.ATTENUATION_INVERSE_DISTANCE
		root.add_child(p3)
		if is_inside_tree():
			p3.play()
		else:
			p3.autoplay = true
		_spatial_audio_players.append({
			"player": p3,
			"door_id": did_ref,
			"base_vol": base_vol,
		})

func _update_spatial_audio_muffle_for_door(door_id: String, is_open: bool) -> void:
	for entry in _spatial_audio_players:
		if String(entry.get("door_id", "")) != door_id:
			continue
		var p3: Variant = entry.get("player", null)
		if p3 != null and is_instance_valid(p3):
			var base_vol: float = float(entry.get("base_vol", -10.0))
			(p3 as AudioStreamPlayer3D).volume_db = base_vol if is_open else (base_vol - 3.5)
			(p3 as AudioStreamPlayer3D).attenuation_filter_cutoff_hz = 2500.0 if is_open else 1250.0

func play_3d_sfx(ogg_rel_path: String, world_pos: Vector3, volume_db: float = -4.0) -> void:
	var st: AudioStream = _load_audio_stream(ogg_rel_path)
	if st == null:
		return
	var play_st: AudioStream = st
	if st is AudioStreamOggVorbis and (st as AudioStreamOggVorbis).loop:
		play_st = st.duplicate() as AudioStream
		(play_st as AudioStreamOggVorbis).loop = false
	var p3 := AudioStreamPlayer3D.new()
	p3.stream = play_st
	p3.volume_db = volume_db
	p3.unit_size = 3.5
	p3.max_distance = 22.0
	p3.attenuation_filter_cutoff_hz = 2400.0
	p3.attenuation_model = AudioStreamPlayer3D.ATTENUATION_INVERSE_DISTANCE
	add_child(p3)
	if is_inside_tree():
		p3.global_position = world_pos
		p3.finished.connect(p3.queue_free)
		p3.play()
	else:
		p3.position = world_pos
		p3.finished.connect(p3.queue_free)
		p3.autoplay = true

# ==================== 大气粒子（室内悬浮灰尘 + 潮湿滴水 + 7F 暴雨） ====================

func _build_corridor_dust() -> void:
	var center_x: float = (_floor_bounds_min.x + _floor_bounds_max.x) * 0.5
	var center_z: float = (_floor_bounds_min.y + _floor_bounds_max.y) * 0.5
	var ext_x: float = clampf((_floor_bounds_max.x - _floor_bounds_min.x) * 0.5, 6.0, 22.0)
	var ext_z: float = clampf((_floor_bounds_max.y - _floor_bounds_min.y) * 0.5, 6.0, 22.0)

	dust_particles = GPUParticles3D.new()
	dust_particles.name = "CorridorDustMotes3D"
	dust_particles.amount = 220
	dust_particles.lifetime = 7.5
	dust_particles.preprocess = 4.0
	dust_particles.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	dust_particles.visibility_aabb = AABB(Vector3(-ext_x - 2.0, -2.0, -ext_z - 2.0), Vector3(ext_x * 2.0 + 4.0, 4.5, ext_z * 2.0 + 4.0))

	var pmat := ParticleProcessMaterial.new()
	pmat.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pmat.emission_box_extents = Vector3(ext_x, 1.35, ext_z)
	pmat.direction = Vector3(0.25, 0.35, 0.15)
	pmat.spread = 180.0
	pmat.initial_velocity_min = 0.04
	pmat.initial_velocity_max = 0.12
	pmat.gravity = Vector3(0.0, 0.012, 0.0)
	pmat.scale_min = 0.65
	pmat.scale_max = 1.45
	dust_particles.process_material = pmat

	var mote := QuadMesh.new()
	mote.size = Vector2(0.011, 0.011)
	var mmat := StandardMaterial3D.new()
	mmat.albedo_color = Color(0.96, 0.90, 0.74, 0.13)
	mmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mmat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	mmat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	mmat.roughness = 0.9
	mote.material = mmat
	dust_particles.draw_pass_1 = mote
	dust_particles.position = Vector3(center_x, 1.55, center_z)
	add_child(dust_particles)

func _build_ceiling_drips(drip_intensity: float) -> void:
	var center_x: float = (_floor_bounds_min.x + _floor_bounds_max.x) * 0.5
	var center_z: float = (_floor_bounds_min.y + _floor_bounds_max.y) * 0.5
	var ext_x: float = clampf((_floor_bounds_max.x - _floor_bounds_min.x) * 0.45, 5.0, 18.0)
	var ext_z: float = clampf((_floor_bounds_max.y - _floor_bounds_min.y) * 0.45, 5.0, 18.0)

	drip_particles = GPUParticles3D.new()
	drip_particles.name = "CeilingWaterDrips3D"
	drip_particles.amount = int(clampf(drip_intensity * 95.0, 24.0, 110.0))
	drip_particles.lifetime = 0.82
	drip_particles.preprocess = 0.8
	drip_particles.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	drip_particles.visibility_aabb = AABB(Vector3(-ext_x - 2.0, -3.5, -ext_z - 2.0), Vector3(ext_x * 2.0 + 4.0, 4.0, ext_z * 2.0 + 4.0))

	var pmat := ParticleProcessMaterial.new()
	pmat.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pmat.emission_box_extents = Vector3(ext_x, 0.04, ext_z)
	pmat.direction = Vector3(0.0, -1.0, 0.0)
	pmat.spread = 3.0
	pmat.initial_velocity_min = 0.9
	pmat.initial_velocity_max = 1.6
	pmat.gravity = Vector3(0.0, -9.8, 0.0)
	drip_particles.process_material = pmat

	var drop := BoxMesh.new()
	drop.size = Vector3(0.004, 0.08, 0.004)
	var dmat := StandardMaterial3D.new()
	dmat.albedo_color = Color(0.62, 0.76, 0.82, 0.22)
	dmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	dmat.roughness = 0.20
	dmat.metallic = 0.06
	drop.material = dmat
	drip_particles.draw_pass_1 = drop
	drip_particles.position = Vector3(center_x, 3.16, center_z)
	add_child(drip_particles)

func _build_rooftop_rain() -> void:
	rain_particles = GPUParticles3D.new()
	rain_particles.name = "RooftopRain3D"
	rain_particles.amount = 900
	rain_particles.lifetime = 0.85
	rain_particles.preprocess = 0.85
	rain_particles.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	rain_particles.visibility_aabb = AABB(Vector3(-25, -4, -25), Vector3(50, 24, 50))
	var pmat := ParticleProcessMaterial.new()
	pmat.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pmat.emission_box_extents = Vector3(20.0, 0.5, 20.0)
	pmat.direction = Vector3(-0.2, -1.0, 0.14)
	pmat.initial_velocity_min = 19.0
	pmat.initial_velocity_max = 24.0
	rain_particles.process_material = pmat

	var drop := BoxMesh.new()
	drop.size = Vector3(0.005, 0.44, 0.005)
	var dmat := StandardMaterial3D.new()
	dmat.albedo_color = Color(0.68, 0.84, 0.98, 0.24)
	dmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	dmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	drop.material = dmat
	rain_particles.draw_pass_1 = drop
	rain_particles.position = Vector3(0.0, 14.0, 0.0)
	add_child(rain_particles)

# ==================== 规则三红灯禁令氛围切换 & 1F 传达室新手引导信标 ====================

func set_tutorial_beacon_room(enabled: bool) -> void:
	_tutorial_beacon_enabled = enabled
	if not enabled:
		for entry in _tutorial_beacon_lights:
			var lt: Variant = entry.get("light", null)
			if lt != null and is_instance_valid(lt):
				(lt as Light3D).light_energy = float(entry.get("base_energy", 2.0)) * 0.92

func set_red_taboo_intensity(intensity: float) -> void:
	var clamped: float = clampf(intensity, 0.0, 1.0)
	_red_taboo_target = clamped
	if absf(clamped - _red_taboo_intensity) <= 0.18:
		_red_taboo_intensity = clamped
	_apply_red_taboo_visuals()

func _apply_red_taboo_visuals() -> void:
	var t: float = _red_taboo_intensity
	var blood_red := Color(1.0, 0.10, 0.08)

	for cl in _corridor_lamp_lights:
		var lt: Light3D = cl["light"]
		if is_instance_valid(lt):
			var base_c: Color = cl["base_color"]
			lt.light_color = base_c.lerp(blood_red, t)

	for bm in _corridor_bulb_mats:
		var mat: StandardMaterial3D = bm["mat"]
		if is_instance_valid(mat):
			var base_c: Color = bm["base_color"]
			var cur_c: Color = base_c.lerp(blood_red, t)
			mat.emission = cur_c
			if mat.albedo_texture == null:
				mat.albedo_color = cur_c.lightened(0.22)
			mat.emission_energy_multiplier = float(bm["base_energy"]) * (1.0 + t * 0.45)

	if env_res != null:
		env_res.volumetric_fog_density = _base_vol_fog_density * (1.0 + t * 0.55)
		env_res.fog_density = _base_fog_density * (1.0 + t * 0.45)
		env_res.volumetric_fog_albedo = _base_vol_fog_albedo.lerp(Color(0.86, 0.16, 0.13), t * 0.65)
		env_res.volumetric_fog_emission = _base_vol_fog_emission.lerp(Color(0.14, 0.015, 0.012), t * 0.72)

# ==================== 楼层环境音频与实时动画循环 ====================

func _start_floor_ambient_audio(ogg_name: String) -> void:
	var st: AudioStream = _load_audio_stream(ogg_name)
	if st == null:
		return
	var dup: AudioStream = st.duplicate() as AudioStream
	if dup is AudioStreamOggVorbis:
		(dup as AudioStreamOggVorbis).loop = true
	amb_player = AudioStreamPlayer.new()
	amb_player.stream = dup
	amb_player.volume_db = -11.0
	add_child(amb_player)
	if is_inside_tree():
		amb_player.play()
	else:
		amb_player.autoplay = true

func _process(delta: float) -> void:
	var t_now: float = Time.get_ticks_msec() * 0.001

	# 红灯禁令平滑过渡
	if absf(_red_taboo_target - _red_taboo_intensity) > 0.002:
		_red_taboo_intensity = move_toward(_red_taboo_intensity, _red_taboo_target, delta * 2.8)
		_apply_red_taboo_visuals()

	# 平滑推门动画
	for rec in doors_by_id.values():
		var cur: float = float(rec["cur_angle"])
		var tgt: float = float(rec["target_angle"])
		if absf(cur - tgt) > 0.004:
			cur = lerpf(cur, tgt, clampf(delta * 7.8, 0.0, 1.0))
			rec["cur_angle"] = cur
			var pv: Variant = rec.get("pivot", null)
			if pv != null and is_instance_valid(pv):
				(pv as Node3D).rotation.y = cur

	# 电表箱玻璃门开合 + 4 块老式铝盘实转
	for mrec in meters_by_id.values():
		var dp: Variant = mrec.get("door_pivot", null)
		if dp != null and is_instance_valid(dp):
			var c_ang: float = float(mrec["cur_door_angle"])
			var t_ang: float = float(mrec["target_door_angle"])
			if absf(c_ang - t_ang) > 0.004:
				c_ang = lerpf(c_ang, t_ang, clampf(delta * 8.5, 0.0, 1.0))
				mrec["cur_door_angle"] = c_ang
				(dp as Node3D).rotation.y = c_ang
		var discs: Array = mrec.get("discs", [])
		var spds: Array = mrec.get("disc_speeds", [])
		for di in range(discs.size()):
			var dn: Variant = discs[di]
			if dn != null and is_instance_valid(dn):
				var sp: float = float(spds[di]) if di < spds.size() else 1.0
				if absf(sp) > 0.01:
					(dn as Node3D).rotate_y(sp * delta * 1.4)

	# 配电闸拉下手柄动画
	for brec in breakers_by_id.values():
		var lp: Variant = brec.get("lever_pivot", null)
		if lp != null and is_instance_valid(lp):
			var target_x: float = -0.82 if bool(brec.get("pulled", false)) else float(brec.get("lever_init_x", 0.84))
			var cur_x: float = float(brec.get("lever_cur_x", target_x))
			if absf(cur_x - target_x) > 0.005:
				cur_x = lerpf(cur_x, target_x, clampf(delta * 9.0, 0.0, 1.0))
				brec["lever_cur_x"] = cur_x
				(lp as Node3D).rotation.x = cur_x

	# 走廊吊灯轻微钟摆晃动
	for pend in _lamp_pendulums:
		var pv: Node3D = pend["pivot"]
		if is_instance_valid(pv):
			var ph: float = float(pend["phase"])
			var spd: float = float(pend["speed"])
			var amp: float = float(pend["amp"])
			pv.rotation.z = sin(t_now * spd + ph) * amp
			pv.rotation.x = cos(t_now * spd * 0.72 + ph) * (amp * 0.55)

	# 1999 老旧电压不稳微闪与红烛摇曳
	for fl in flicker_lamps:
		var light: Light3D = fl["light"]
		if not is_instance_valid(light):
			continue
		var base_e: float = float(fl["base_energy"])
		var ph: float = float(fl["phase"])
		var spd: float = float(fl["speed"])
		if bool(fl["unstable"]):
			var wave: float = sin(t_now * spd + ph) * 0.5 + sin(t_now * spd * 2.3 + ph) * 0.5
			light.light_energy = base_e * (0.72 + 0.32 * clampf(wave, -0.6, 1.0))
		else:
			light.light_energy = base_e * (0.96 + 0.04 * sin(t_now * 2.1 + ph))

	# 1F 新手期传达室暖琥珀门缝柔脉动（无侵入视觉引导）
	if _tutorial_beacon_enabled and not _tutorial_beacon_lights.is_empty():
		var pulse: float = 1.06 + 0.22 * sin(t_now * 2.15)
		for entry in _tutorial_beacon_lights:
			var bl: Variant = entry.get("light", null)
			if bl != null and is_instance_valid(bl):
				(bl as Light3D).light_energy = float(entry.get("base_energy", 2.0)) * pulse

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
		env_res.background_mode = Environment.BG_COLOR
		env_res.background_color = fog_col.darkened(0.45)
		env_res.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
		var fnum: int = int(floor_data.get("floorNumber", 1))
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

		if has_shell and _should_use_3d_wall_shell(is_parapet, is_lintel, h, length):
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
	for s in floor_data.get("signs", []):
		var is_stencil: bool = String(s.get("kind", "")) == "floor_stencil"
		var main_t: String = String(s.get("text", ""))
		var sub_t: String = String(s.get("subtext", ""))
		var full_t: String = main_t if sub_t == "" else "%s\n%s" % [main_t, sub_t]

		var holder := Node3D.new()
		holder.position = Vector3(float(s["x"]), float(s.get("y", 1.9)), float(s["z"]))
		holder.rotation.y = float(s.get("rotY", 0.0))
		root.add_child(holder)

		# 斑驳底漆晕斑板
		var max_chars: int = maxi(main_t.length(), sub_t.length())
		var bw: float = clampf(float(max_chars) * 0.095 + 0.32, 0.72, 1.85)
		var bh: float = 0.48 if sub_t != "" else 0.30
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
		lbl.pixel_size = 0.0038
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
			# 外偏 0.022m 保证紧贴 3D 浮雕剥落墙皮外沿且绝不被墙皮凸起吞没或 Z-fighting
			var nrm := Vector3(sin(rot_y), 0.0, cos(rot_y))
			var pos := Vector3(float(dc["x"]), float(dc.get("y", 1.55)), float(dc["z"])) + nrm * 0.022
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
		_add_wall_grime_decal(root, "Leaking001", Vector3(14.31, 2.22, 0.40), e_wall, 2.00, 1.10, 0.82)
		_add_wall_grime_decal(root, "Leaking009", Vector3(14.31, 0.40, 0.35), e_wall, 2.20, 0.58, 0.80)

		# 西段主走廊 + 101 堂屋门侧 + 传达室内墙角潮渍
		_add_wall_grime_decal(root, "Leaking019A", Vector3(-4.82, 1.58, -1.51), n_wall, 0.96, 1.05, 0.74)
		_add_wall_grime_decal(root, "Leaking003", Vector3(-8.80, 2.60, -1.51), n_wall, 2.15, 1.06, 0.80)
		_add_wall_grime_decal(root, "Leaking009", Vector3(-6.20, 0.40, 1.51), s_wall, 2.35, 0.60, 0.76)
		_add_wall_grime_decal(root, "Leaking012A", Vector3(-5.15, 1.65, 1.51), s_wall, 1.10, 1.10, 0.72)
		_add_wall_grime_decal(root, "Leaking003", Vector3(-3.20, 2.62, 7.91), s_wall, 1.95, 0.96, 0.68)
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

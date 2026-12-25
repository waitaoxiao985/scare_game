class_name DistrictWorldBuilder
extends Node3D

## Godot 4.8 Forward+ 电影级 1999 幸福里拆迁夜城大沙盘建造器
## 特性：真实 3D 体积雾 / SSAO / SSIL / 湿润反光柏油路与高低差马路牙子 /
## 多层真实凹陷窗洞+窗台+绿铁框+404血光窗+女儿墙+顶楼水箱 / 高空悬垂架空电线 /
## 真实软阴影挑臂钠灯 / 真实 Decal 1999 民俗贴花投影 / 63 套 Blender GLB 场景陈设 / 3D 夜雨粒子

var world_env: WorldEnvironment
var env_res: Environment
var moon_light: DirectionalLight3D
var rain_particles: GPUParticles3D
var map_data: Dictionary = {}

var seal_visuals: Dictionary = {}      # id -> {root, pillar, light, label, ring}
var phone_visuals: Dictionary = {}     # id -> {root, light, ringing}
var _ui_font: SystemFont
var _shared_mats: Dictionary = {}
var _loaded_glbs: Dictionary = {}      # filename -> PackedScene

const MODEL_ROOT := "res://assets/models/"
const DECAL_ROOT := "res://assets/decals/"

func _init() -> void:
	_ui_font = SystemFont.new()
	_ui_font.font_names = PackedStringArray(["Microsoft YaHei", "SimHei", "PingFang SC", "Noto Sans CJK SC"])

func build_world(player_count: int = 8) -> Dictionary:
	for child in get_children():
		child.queue_free()
	seal_visuals.clear()
	phone_visuals.clear()
	_shared_mats.clear()

	map_data = DistrictMapData.build_district(player_count)
	_setup_environment_and_lighting()
	_init_pbr_materials()
	_build_ground_roads_and_sidewalks()
	_build_perimeter_demolition_walls()
	_build_detailed_1999_buildings()
	_build_street_lamps_and_overhead_wires()
	_build_phone_booths()
	_build_bus_stop_landmark()
	_build_seal_nodes()
	_place_90s_glb_props_and_decals()
	_build_rain_particles()
	return map_data

func _setup_environment_and_lighting() -> void:
	world_env = WorldEnvironment.new()
	world_env.name = "NightEnvironment"
	env_res = Environment.new()

	var sky := Sky.new()
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.032, 0.052, 0.088)
	sky_mat.sky_horizon_color = Color(0.075, 0.115, 0.165)
	sky_mat.ground_bottom_color = Color(0.025, 0.032, 0.042)
	sky_mat.ground_horizon_color = Color(0.06, 0.085, 0.115)
	sky_mat.sky_curve = 0.25
	sky.sky_material = sky_mat
	env_res.background_mode = Environment.BG_SKY
	env_res.sky = sky

	env_res.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env_res.ambient_light_color = Color(0.24, 0.34, 0.46)
	env_res.ambient_light_energy = 0.72
	env_res.ambient_light_sky_contribution = 0.55

	# Forward+ 电影质感核心：ACES 色调映射 + SSAO + SSIL + 真实 3D 体积雾 + 克制辉光
	env_res.tonemap_mode = Environment.TONE_MAPPER_ACES
	env_res.tonemap_exposure = 1.18
	env_res.tonemap_white = 5.5

	env_res.ssao_enabled = true
	env_res.ssao_radius = 1.6
	env_res.ssao_intensity = 1.45

	env_res.ssil_enabled = true
	env_res.ssil_radius = 4.5
	env_res.ssil_intensity = 0.65

	env_res.glow_enabled = true
	env_res.glow_intensity = 0.55
	env_res.glow_strength = 0.78
	env_res.glow_bloom = 0.18
	env_res.glow_hdr_threshold = 1.05

	# 真实 3D 体积雾：手电与钠灯路灯在雨夜里直接拉出丁达尔实体光束！
	env_res.volumetric_fog_enabled = true
	env_res.volumetric_fog_density = 0.022
	env_res.volumetric_fog_albedo = Color(0.46, 0.58, 0.68)
	env_res.volumetric_fog_emission = Color(0.015, 0.026, 0.042)
	env_res.volumetric_fog_emission_energy = 0.55
	env_res.volumetric_fog_anisotropy = 0.62
	env_res.volumetric_fog_length = 72.0
	env_res.volumetric_fog_detail_spread = 1.8

	env_res.fog_enabled = true
	env_res.fog_light_color = Color(0.08, 0.125, 0.175)
	env_res.fog_density = 0.012
	env_res.fog_sky_affect = 0.45

	world_env.environment = env_res
	add_child(world_env)

	# 冷青雨夜月光（带软阴影）
	moon_light = DirectionalLight3D.new()
	moon_light.name = "MoonLight"
	moon_light.light_color = Color(0.56, 0.74, 0.96)
	moon_light.light_energy = 0.52
	moon_light.light_volumetric_fog_energy = 0.35
	moon_light.shadow_enabled = true
	moon_light.shadow_bias = 0.04
	moon_light.directional_shadow_max_distance = 95.0
	moon_light.rotation_degrees = Vector3(-48.0, -32.0, 0.0)
	add_child(moon_light)

func apply_supernatural_atmosphere(yinyang_active: bool, is_ghost: bool, mist_ratio: float, delta: float) -> void:
	if env_res == null:
		return
	var target_density := 0.022
	var target_albedo := Color(0.46, 0.58, 0.68)
	var target_emission := Color(0.015, 0.026, 0.042)
	var target_ambient := 0.72

	if is_ghost:
		target_density = 0.014
		target_albedo = Color(0.75, 0.24, 0.26)
		target_emission = Color(0.075, 0.015, 0.018)
		target_ambient = 1.05
	elif yinyang_active:
		target_density = 0.016
		target_albedo = Color(0.28, 0.76, 0.84)
		target_emission = Color(0.02, 0.08, 0.11)
		target_ambient = 0.92

	if mist_ratio > 0.02:
		target_density = lerpf(target_density, 0.095, mist_ratio)
		target_albedo = target_albedo.lerp(Color(0.82, 0.12, 0.14), mist_ratio)
		target_emission = target_emission.lerp(Color(0.18, 0.02, 0.025), mist_ratio)

	var t := clampf(delta * 5.0, 0.0, 1.0)
	env_res.volumetric_fog_density = lerpf(env_res.volumetric_fog_density, target_density, t)
	env_res.volumetric_fog_albedo = env_res.volumetric_fog_albedo.lerp(target_albedo, t)
	env_res.volumetric_fog_emission = env_res.volumetric_fog_emission.lerp(target_emission, t)
	env_res.ambient_light_energy = lerpf(env_res.ambient_light_energy, target_ambient, t)

func _make_noise_tex(seed_val: int, freq: float, as_normal: bool = false, bump_strength: float = 3.5) -> NoiseTexture2D:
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

func _make_puddle_roughness_tex(seed_val: int) -> NoiseTexture2D:
	var n := FastNoiseLite.new()
	n.seed = seed_val
	n.noise_type = FastNoiseLite.TYPE_CELLULAR
	n.frequency = 0.045
	n.fractal_octaves = 3
	var grad := Gradient.new()
	# 深色 = 极低粗糙度(积水镜面反光), 浅色 = 潮湿粗糙混凝土
	grad.set_color(0, Color(0.06, 0.06, 0.06))
	grad.set_color(1, Color(0.76, 0.76, 0.76))
	grad.add_point(0.36, Color(0.12, 0.12, 0.12))
	grad.add_point(0.55, Color(0.68, 0.68, 0.68))
	var nt := NoiseTexture2D.new()
	nt.width = 256
	nt.height = 256
	nt.seamless = true
	nt.noise = n
	nt.color_ramp = grad
	return nt

func _make_brick_albedo_tex(base_col: Color, mortar_col: Color) -> ImageTexture:
	var img := Image.create(256, 256, false, Image.FORMAT_RGBA8)
	img.fill(mortar_col)
	var rows := 16
	var cols := 8
	var bh := 16
	var bw := 32
	for r in range(rows):
		var offset := 0 if (r % 2 == 0) else 16
		for c in range(-1, cols + 1):
			var hash_v := float(((r * 73 + c * 41) & 31)) / 31.0
			var grime := clampf(float(r) / 16.0, 0.0, 1.0)
			var col := base_col.darkened(0.08 + hash_v * 0.22 + grime * 0.18)
			var x0 := c * bw + offset + 1
			var y0 := r * bh + 1
			for py in range(maxi(0, y0), mini(256, y0 + bh - 2)):
				for px in range(maxi(0, x0), mini(256, x0 + bw - 2)):
					img.set_pixel(px, py, col)
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

func _init_pbr_materials() -> void:
	var wet_norm := _make_noise_tex(101, 0.08, true, 2.2)
	var wet_rough := _make_puddle_roughness_tex(202)
	var brick_norm := _make_noise_tex(303, 0.14, true, 4.2)

	# 1. 湿润水泥院落地面（带真实积水反光斑！）
	var yard_mat := StandardMaterial3D.new()
	yard_mat.albedo_color = Color(0.24, 0.26, 0.27)
	yard_mat.roughness = 1.0
	yard_mat.roughness_texture = wet_rough
	yard_mat.normal_enabled = true
	yard_mat.normal_texture = wet_norm
	yard_mat.normal_scale = 0.55
	yard_mat.uv1_scale = Vector3(18, 18, 1)
	_shared_mats["yard"] = yard_mat

	# 2. 雨夜潮湿柏油马路（强湿润镜面反射路灯暖光）
	var road_mat := StandardMaterial3D.new()
	road_mat.albedo_color = Color(0.14, 0.155, 0.17)
	road_mat.roughness = 0.85
	road_mat.roughness_texture = wet_rough
	road_mat.metallic = 0.08
	road_mat.normal_enabled = true
	road_mat.normal_texture = wet_norm
	road_mat.normal_scale = 0.4
	road_mat.uv1_scale = Vector3(6, 22, 1)
	_shared_mats["road"] = road_mat

	# 3. 人行道与马路牙子
	var curb_mat := StandardMaterial3D.new()
	curb_mat.albedo_color = Color(0.36, 0.37, 0.35)
	curb_mat.roughness = 0.86
	curb_mat.normal_enabled = true
	curb_mat.normal_texture = brick_norm
	curb_mat.normal_scale = 0.45
	_shared_mats["curb"] = curb_mat

	# 4. 斑马线 / 道路标线
	var stripe_mat := StandardMaterial3D.new()
	stripe_mat.albedo_color = Color(0.76, 0.72, 0.56)
	stripe_mat.roughness = 0.72
	_shared_mats["stripe"] = stripe_mat

	var yellow_line_mat := StandardMaterial3D.new()
	yellow_line_mat.albedo_color = Color(0.78, 0.61, 0.22)
	yellow_line_mat.roughness = 0.72
	_shared_mats["yellow_line"] = yellow_line_mat

	# 5. 1999 老红砖墙（带像素砖缝纹理 + 凹凸法线）
	var red_brick_tex := _make_brick_albedo_tex(Color(0.52, 0.25, 0.20), Color(0.24, 0.21, 0.19))
	var brick_mat := StandardMaterial3D.new()
	brick_mat.albedo_texture = red_brick_tex
	brick_mat.roughness = 0.90
	brick_mat.normal_enabled = true
	brick_mat.normal_texture = brick_norm
	brick_mat.normal_scale = 0.85
	brick_mat.uv1_triplanar = true
	brick_mat.uv1_scale = Vector3(0.35, 0.35, 0.35)
	_shared_mats["red_brick"] = brick_mat

	# 6. 斑驳水渍青灰水泥墙（变电站 / 水塔 / 供销社）
	var plaster_tex := _make_brick_albedo_tex(Color(0.38, 0.41, 0.39), Color(0.28, 0.31, 0.29))
	var plaster_mat := StandardMaterial3D.new()
	plaster_mat.albedo_texture = plaster_tex
	plaster_mat.roughness = 0.92
	plaster_mat.normal_enabled = true
	plaster_mat.normal_texture = brick_norm
	plaster_mat.normal_scale = 0.75
	plaster_mat.uv1_triplanar = true
	plaster_mat.uv1_scale = Vector3(0.28, 0.28, 0.28)
	_shared_mats["plaster"] = plaster_mat

	# 7. 绿漆铁窗框 / 混凝土腰线 / 屋顶沥青
	var green_frame := StandardMaterial3D.new()
	green_frame.albedo_color = Color(0.14, 0.28, 0.22)
	green_frame.roughness = 0.65
	green_frame.metallic = 0.35
	_shared_mats["green_frame"] = green_frame

	var concrete_trim := StandardMaterial3D.new()
	concrete_trim.albedo_color = Color(0.42, 0.43, 0.40)
	concrete_trim.roughness = 0.92
	_shared_mats["concrete_trim"] = concrete_trim

	var roof_mat := StandardMaterial3D.new()
	roof_mat.albedo_color = Color(0.15, 0.16, 0.17)
	roof_mat.roughness = 0.88
	_shared_mats["roof"] = roof_mat

	var rust_iron := StandardMaterial3D.new()
	rust_iron.albedo_color = Color(0.26, 0.20, 0.17)
	rust_iron.roughness = 0.75
	rust_iron.metallic = 0.55
	_shared_mats["rust_iron"] = rust_iron

	# 8. 窗户玻璃材质（暗夜黑玻璃 / 暗暖居家灯 / 404 血红诡光）
	var win_dark := StandardMaterial3D.new()
	win_dark.albedo_color = Color(0.04, 0.06, 0.08)
	win_dark.roughness = 0.12
	win_dark.metallic = 0.35
	_shared_mats["win_dark"] = win_dark

	var win_warm := StandardMaterial3D.new()
	win_warm.albedo_color = Color(0.95, 0.72, 0.35)
	win_warm.emission_enabled = true
	win_warm.emission = Color(1.0, 0.66, 0.24)
	win_warm.emission_energy_multiplier = 2.4
	_shared_mats["win_warm"] = win_warm

	var win_red := StandardMaterial3D.new()
	win_red.albedo_color = Color(0.95, 0.16, 0.14)
	win_red.emission_enabled = true
	win_red.emission = Color(0.95, 0.10, 0.08)
	win_red.emission_energy_multiplier = 3.2
	_shared_mats["win_red"] = win_red

	var win_green := StandardMaterial3D.new()
	win_green.albedo_color = Color(0.32, 0.88, 0.65)
	win_green.emission_enabled = true
	win_green.emission = Color(0.18, 0.76, 0.52)
	win_green.emission_energy_multiplier = 1.9
	_shared_mats["win_green"] = win_green

	var wire_mat := StandardMaterial3D.new()
	wire_mat.albedo_color = Color(0.05, 0.05, 0.06)
	wire_mat.roughness = 0.9
	_shared_mats["wire"] = wire_mat

func _add_static_box(parent: Node3D, pos: Vector3, size: Vector3, mat: Material, with_collision: bool = true, rot_y: float = 0.0) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = size
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = pos
	mi.rotation.y = rot_y
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	parent.add_child(mi)

	if with_collision:
		var body := StaticBody3D.new()
		body.position = pos
		body.rotation.y = rot_y
		var cs := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = size
		cs.shape = shape
		body.add_child(cs)
		parent.add_child(body)
	return mi

func _build_ground_roads_and_sidewalks() -> void:
	var map_size: float = float(map_data["map_size"])
	var g_root := Node3D.new()
	g_root.name = "GroundAndRoads"
	add_child(g_root)

	# 主地面（带碰撞）
	_add_static_box(g_root, Vector3(0.0, -0.25, 0.0), Vector3(map_size + 24.0, 0.5, map_size + 24.0), _shared_mats["yard"], true)

	# 十字柏油路与中心院落铺装
	for r in map_data["roads"]:
		var rx: float = float(r["x"])
		var rz: float = float(r["z"])
		var rw: float = float(r["w"])
		var rd: float = float(r["d"])
		var axis: String = String(r["axis"])
		if axis == "plaza":
			_add_static_box(g_root, Vector3(rx, 0.02, rz), Vector3(rw, 0.04, rd), _shared_mats["curb"], false)
		else:
			_add_static_box(g_root, Vector3(rx, 0.015, rz), Vector3(rw, 0.03, rd), _shared_mats["road"], false)
			# 两侧立体马路牙子 + 虚黄中线
			if axis == "x":
				_add_static_box(g_root, Vector3(rx, 0.06, rz - rd * 0.5 - 0.18), Vector3(rw, 0.12, 0.36), _shared_mats["curb"], false)
				_add_static_box(g_root, Vector3(rx, 0.06, rz + rd * 0.5 + 0.18), Vector3(rw, 0.12, 0.36), _shared_mats["curb"], false)
				var sx := -rw * 0.45
				while sx < rw * 0.45:
					if absf(sx) > 12.0:
						_add_static_box(g_root, Vector3(rx + sx, 0.035, rz), Vector3(2.4, 0.01, 0.16), _shared_mats["yellow_line"], false)
					sx += 5.5
			else:
				_add_static_box(g_root, Vector3(rx - rw * 0.5 - 0.18, 0.06, rz), Vector3(0.36, 0.12, rd), _shared_mats["curb"], false)
				_add_static_box(g_root, Vector3(rx + rw * 0.5 + 0.18, 0.06, rz), Vector3(0.36, 0.12, rd), _shared_mats["curb"], false)
				var sz := -rd * 0.45
				while sz < rd * 0.45:
					if absf(sz) > 12.0:
						_add_static_box(g_root, Vector3(rx, 0.035, rz + sz), Vector3(0.16, 0.01, 2.4), _shared_mats["yellow_line"], false)
					sz += 5.5

	# 四向十字路口斑马线
	for side in [-12.8, 12.8]:
		for i in range(-3, 4):
			_add_static_box(g_root, Vector3(float(i) * 0.95, 0.036, side), Vector3(0.45, 0.01, 2.4), _shared_mats["stripe"], false)
			_add_static_box(g_root, Vector3(side, 0.036, float(i) * 0.95), Vector3(2.4, 0.01, 0.45), _shared_mats["stripe"], false)

	# 下水井盖（院口 & 路口）
	var manhole_positions := [
		Vector3(-4.5, 0.04, 4.5), Vector3(5.2, 0.04, -4.8),
		Vector3(-18.0, 0.035, -3.2), Vector3(18.0, 0.035, 3.2),
	]
	for mp in manhole_positions:
		var cyl := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.45
		cm.bottom_radius = 0.45
		cm.height = 0.04
		cyl.mesh = cm
		cyl.material_override = _shared_mats["rust_iron"]
		cyl.position = mp
		g_root.add_child(cyl)

func _build_perimeter_demolition_walls() -> void:
	var half: float = float(map_data["map_half"])
	var w_root := Node3D.new()
	w_root.name = "PerimeterWalls"
	add_child(w_root)

	var h := 3.8
	var t := 1.4
	var length := half * 2.0 + t * 2.0
	var sides := [
		[Vector3(0.0, h * 0.5, -half - t * 0.5), Vector3(length, h, t)],
		[Vector3(0.0, h * 0.5, half + t * 0.5), Vector3(length, h, t)],
		[Vector3(-half - t * 0.5, h * 0.5, 0.0), Vector3(t, h, length)],
		[Vector3(half + t * 0.5, h * 0.5, 0.0), Vector3(t, h, length)],
	]
	for s in sides:
		_add_static_box(w_root, s[0], s[1], _shared_mats["red_brick"], true)

	# 围墙刷大红圈「拆」字标语牌（地道 1999 拆迁区风味）
	var chai_spots := [
		[Vector3(-14.0, 2.0, -half + 0.08), 0.0],
		[Vector3(16.0, 2.0, -half + 0.08), 0.0],
		[Vector3(-half + 0.08, 2.0, -8.0), PI * 0.5],
		[Vector3(half - 0.08, 2.0, 12.0), -PI * 0.5],
		[Vector3(-10.0, 2.0, half - 0.08), PI],
	]
	for cs in chai_spots:
		var circle_lbl := Label3D.new()
		circle_lbl.text = "○"
		circle_lbl.font = _ui_font
		circle_lbl.font_size = 240
		circle_lbl.pixel_size = 0.0095
		circle_lbl.modulate = Color(0.84, 0.14, 0.12, 0.90)
		circle_lbl.outline_size = 10
		circle_lbl.outline_modulate = Color(0.18, 0.02, 0.02, 0.75)
		circle_lbl.position = cs[0]
		circle_lbl.rotation.y = cs[1]
		w_root.add_child(circle_lbl)

		var lbl := Label3D.new()
		lbl.text = "拆"
		lbl.font = _ui_font
		lbl.font_size = 112
		lbl.pixel_size = 0.0095
		lbl.modulate = Color(0.88, 0.16, 0.14, 0.94)
		lbl.outline_size = 10
		lbl.outline_modulate = Color(0.18, 0.02, 0.02, 0.8)
		lbl.position = cs[0] + Vector3(0.0, -0.04, 0.0)
		lbl.rotation.y = cs[1]
		w_root.add_child(lbl)

func _build_detailed_1999_buildings() -> void:
	var b_root := Node3D.new()
	b_root.name = "Buildings1999"
	add_child(b_root)

	var idx := 0
	for b in map_data["buildings"]:
		idx += 1
		var bx: float = float(b["x"])
		var bz: float = float(b["z"])
		var bw: float = float(b["w"])
		var bd: float = float(b["d"])
		var bh: float = float(b["h"])
		var style: String = String(b.get("style", "tenement"))
		var label_text: String = String(b.get("label", ""))

		var unit := Node3D.new()
		unit.name = String(b["id"])
		unit.position = Vector3(bx, 0.0, bz)
		b_root.add_child(unit)

		# 水塔单独做成圆柱水箱塔楼，辨识度极高！
		if style == "water_tower":
			_build_water_tower_structure(unit, bw, bd, bh, label_text)
			continue
		if style == "bus":
			_build_wrecked_bus_structure(unit, bw, bd, bh)
			continue

		var wall_mat: Material = _shared_mats["red_brick"]
		if style == "industrial" or style == "industrial_wall" or style == "market" or style == "transit":
			wall_mat = _shared_mats["plaster"]

		# 1. 一楼深灰水泥台基（+ 真实主建筑碰撞体）
		_add_static_box(unit, Vector3(0.0, bh * 0.5, 0.0), Vector3(bw, bh, bd), wall_mat, true)
		_add_static_box(unit, Vector3(0.0, 0.65, 0.0), Vector3(bw + 0.18, 1.3, bd + 0.18), _shared_mats["concrete_trim"], false)

		# 2. 水平混凝土楼层腰线 + 屋顶女儿墙围栏 + 屋顶水泥楼顶
		var floor_h := 3.1
		var num_floors := maxi(1, int(floor(bh / floor_h)))
		for fl in range(1, num_floors):
			var ly := float(fl) * floor_h
			_add_static_box(unit, Vector3(0.0, ly, 0.0), Vector3(bw + 0.24, 0.22, bd + 0.24), _shared_mats["concrete_trim"], false)

		# 屋顶沥青面 + 四周凸起女儿墙
		_add_static_box(unit, Vector3(0.0, bh + 0.06, 0.0), Vector3(bw + 0.12, 0.12, bd + 0.12), _shared_mats["roof"], false)
		var para_h := 0.68
		var para_t := 0.26
		_add_static_box(unit, Vector3(0.0, bh + para_h * 0.5, bd * 0.5), Vector3(bw + 0.2, para_h, para_t), _shared_mats["concrete_trim"], false)
		_add_static_box(unit, Vector3(0.0, bh + para_h * 0.5, -bd * 0.5), Vector3(bw + 0.2, para_h, para_t), _shared_mats["concrete_trim"], false)
		_add_static_box(unit, Vector3(bw * 0.5, bh + para_h * 0.5, 0.0), Vector3(para_t, para_h, bd + 0.2), _shared_mats["concrete_trim"], false)
		_add_static_box(unit, Vector3(-bw * 0.5, bh + para_h * 0.5, 0.0), Vector3(para_t, para_h, bd + 0.2), _shared_mats["concrete_trim"], false)

		# 3. 屋顶小楼梯间 & 水箱/管道（告别光秃平顶！）
		if bh >= 7.5 and bw >= 7.0:
			_add_static_box(unit, Vector3(-bw * 0.22, bh + 1.15, 0.0), Vector3(2.4, 2.1, 2.2), _shared_mats["plaster"], false)
			_add_static_box(unit, Vector3(-bw * 0.22, bh + 2.25, 0.0), Vector3(2.65, 0.18, 2.45), _shared_mats["concrete_trim"], false)
			# 屋顶铁烟囱/通风管
			var pipe := MeshInstance3D.new()
			var pm := CylinderMesh.new()
			pm.top_radius = 0.22
			pm.bottom_radius = 0.26
			pm.height = 2.4
			pipe.mesh = pm
			pipe.material_override = _shared_mats["rust_iron"]
			pipe.position = Vector3(bw * 0.28, bh + 1.2, 0.2)
			unit.add_child(pipe)

		# 4. 立体多层真窗户（窗框 + 凸窗台 + 玻璃 + 防盗格栅 + 随机亮灯/404血光窗）
		if style != "industrial_wall" and style != "shed":
			_attach_facade_windows(unit, bw, bd, bh, num_floors, style, idx)

		# 5. 一楼雨棚与 1999 发光灯箱门头招牌（朝向院落中心方向）
		var face_dir := 1.0 if bz <= 0.0 else -1.0
		var sign_z := face_dir * (bd * 0.5 + 0.16)
		var sign_rot := 0.0 if face_dir > 0.0 else PI
		if bw >= 5.0:
			# 门口雨棚
			_add_static_box(unit, Vector3(0.0, 2.95, face_dir * (bd * 0.5 + 0.55)), Vector3(minf(4.6, bw * 0.6), 0.16, 1.15), _shared_mats["concrete_trim"], false)
			# 卷帘铁门凹面
			_add_static_box(unit, Vector3(0.0, 1.38, face_dir * (bd * 0.5 + 0.04)), Vector3(2.4, 2.6, 0.08), _shared_mats["rust_iron"], false)

		if label_text != "" and (style == "tenement_404" or style == "industrial" or style == "market" or style == "transit" or style == "cinema" or style == "kiosk"):
			_attach_1999_signboard(unit, label_text, Vector3(0.0, minf(3.65, bh - 0.55), sign_z), sign_rot, style)

func _attach_facade_windows(unit: Node3D, bw: float, bd: float, bh: float, num_floors: int, style: String, seed_idx: int) -> void:
	var floor_h := 3.1
	var win_cols := clampi(int(floor(bw / 2.6)), 1, 5)
	for fl in range(1, num_floors):
		var wy := float(fl) * floor_h + 1.45
		if wy + 0.9 > bh:
			continue
		for side in [-1.0, 1.0]:
			var s_dir: float = float(side)
			var wz: float = s_dir * (bd * 0.5 + 0.04)
			for ci in range(win_cols):
				var frac := (float(ci) + 0.5) / float(win_cols) - 0.5
				var wx := frac * (bw - 1.6)
				# 窗框外凸 + 凸窗台
				_add_static_box(unit, Vector3(wx, wy, wz), Vector3(1.38, 1.48, 0.14), _shared_mats["green_frame"], false)
				_add_static_box(unit, Vector3(wx, wy - 0.78, wz + s_dir * 0.1), Vector3(1.56, 0.12, 0.28), _shared_mats["concrete_trim"], false)
				# 选择玻璃发光态：4号楼顶层固定一扇 404 血红灯窗，其他偶有暖灯/青灯
				var h_code := (seed_idx * 17 + fl * 31 + ci * 13 + (1 if s_dir > 0.0 else 0)) % 11
				var glass_mat: Material = _shared_mats["win_dark"]
				var emit_light_col := Color.BLACK
				if style == "tenement_404" and fl == num_floors - 1 and ci == win_cols / 2 and s_dir > 0.0:
					glass_mat = _shared_mats["win_red"]
					emit_light_col = Color(1.0, 0.14, 0.10)
				elif h_code == 2 or h_code == 7:
					glass_mat = _shared_mats["win_warm"]
					emit_light_col = Color(1.0, 0.72, 0.34)
				elif style == "market" and h_code == 4:
					glass_mat = _shared_mats["win_green"]
					emit_light_col = Color(0.28, 0.85, 0.62)

				_add_static_box(unit, Vector3(wx, wy, wz + s_dir * 0.05), Vector3(1.16, 1.24, 0.05), glass_mat, false)
				# 窗格十字铁棂
				_add_static_box(unit, Vector3(wx, wy, wz + s_dir * 0.09), Vector3(0.06, 1.28, 0.04), _shared_mats["green_frame"], false)
				_add_static_box(unit, Vector3(wx, wy, wz + s_dir * 0.09), Vector3(1.18, 0.06, 0.04), _shared_mats["green_frame"], false)

				# 404 血红窗额外渗出真实血光打在夜雾中
				if emit_light_col != Color.BLACK and style == "tenement_404" and glass_mat == _shared_mats["win_red"]:
					var red_omni := OmniLight3D.new()
					red_omni.light_color = emit_light_col
					red_omni.light_energy = 4.2
					red_omni.omni_range = 14.0
					red_omni.light_volumetric_fog_energy = 2.8
					red_omni.position = Vector3(wx, wy, wz + s_dir * 0.8)
					unit.add_child(red_omni)

func _attach_1999_signboard(unit: Node3D, text: String, pos: Vector3, rot_y: float, style: String) -> void:
	var holder := Node3D.new()
	holder.position = pos
	holder.rotation.y = rot_y
	unit.add_child(holder)

	var board_w := clampf(float(text.length()) * 0.62 + 0.9, 2.8, 6.2)
	var bg_col := Color(0.16, 0.04, 0.04)
	var txt_col := Color(0.98, 0.88, 0.62)
	var glow_col := Color(0.95, 0.25, 0.18)

	if style == "market":
		bg_col = Color(0.05, 0.20, 0.14)
		txt_col = Color(0.94, 0.96, 0.86)
		glow_col = Color(0.28, 0.85, 0.56)
	elif style == "industrial":
		bg_col = Color(0.20, 0.16, 0.04)
		txt_col = Color(0.98, 0.85, 0.28)
		glow_col = Color(0.95, 0.72, 0.22)
	elif style == "transit":
		bg_col = Color(0.06, 0.18, 0.12)
		txt_col = Color(0.98, 0.92, 0.65)
		glow_col = Color(0.32, 0.92, 0.62)

	var board_mat := StandardMaterial3D.new()
	board_mat.albedo_color = bg_col
	board_mat.emission_enabled = true
	board_mat.emission = bg_col.lightened(0.22)
	board_mat.emission_energy_multiplier = 1.2
	board_mat.roughness = 0.55
	_add_static_box(holder, Vector3(0.0, 0.0, 0.0), Vector3(board_w, 0.88, 0.18), board_mat, false)

	var lbl := Label3D.new()
	lbl.text = text
	lbl.font = _ui_font
	lbl.font_size = 76
	lbl.pixel_size = 0.0058
	lbl.modulate = txt_col
	lbl.outline_size = 12
	lbl.outline_modulate = Color(0.05, 0.02, 0.02)
	lbl.position = Vector3(0.0, 0.0, 0.11)
	holder.add_child(lbl)

	# 门头灯箱微光渗入体积雾
	var sign_light := OmniLight3D.new()
	sign_light.light_color = glow_col
	sign_light.light_energy = 1.65
	sign_light.omni_range = 7.5
	sign_light.light_volumetric_fog_energy = 1.6
	sign_light.position = Vector3(0.0, 0.0, 0.85)
	holder.add_child(sign_light)

func _build_water_tower_structure(unit: Node3D, bw: float, bd: float, bh: float, label_text: String) -> void:
	# 底座碰撞体
	var body := StaticBody3D.new()
	var cs := CollisionShape3D.new()
	var sh := BoxShape3D.new()
	sh.size = Vector3(bw, bh, bd)
	cs.shape = sh
	body.position = Vector3(0.0, bh * 0.5, 0.0)
	body.add_child(cs)
	unit.add_child(body)

	# 细塔身 + 粗水箱头 + 圆锥顶 + 四根钢支架
	var shaft := MeshInstance3D.new()
	var sm := CylinderMesh.new()
	sm.top_radius = 1.55
	sm.bottom_radius = 1.95
	sm.height = bh * 0.68
	shaft.mesh = sm
	shaft.material_override = _shared_mats["plaster"]
	shaft.position.y = bh * 0.34
	unit.add_child(shaft)

	var tank := MeshInstance3D.new()
	var tm := CylinderMesh.new()
	tm.top_radius = 2.75
	tm.bottom_radius = 2.55
	tm.height = bh * 0.30
	tank.mesh = tm
	tank.material_override = _shared_mats["concrete_trim"]
	tank.position.y = bh * 0.80
	unit.add_child(tank)

	var roof := MeshInstance3D.new()
	var rm := CylinderMesh.new()
	rm.top_radius = 0.25
	rm.bottom_radius = 2.95
	rm.height = 1.4
	roof.mesh = rm
	roof.material_override = _shared_mats["roof"]
	roof.position.y = bh * 0.96 + 0.4
	unit.add_child(roof)

	# 顶灯警示红灯
	var red_light := OmniLight3D.new()
	red_light.light_color = Color(1.0, 0.18, 0.14)
	red_light.light_energy = 3.0
	red_light.omni_range = 12.0
	red_light.light_volumetric_fog_energy = 2.4
	red_light.position = Vector3(0.0, bh + 1.2, 0.0)
	unit.add_child(red_light)

	_attach_1999_signboard(unit, label_text, Vector3(0.0, 3.2, 2.05), 0.0, "industrial")

func _build_wrecked_bus_structure(unit: Node3D, bw: float, bd: float, bh: float) -> void:
	var bus_body_mat := StandardMaterial3D.new()
	bus_body_mat.albedo_color = Color(0.24, 0.36, 0.34)
	bus_body_mat.roughness = 0.72
	bus_body_mat.metallic = 0.25
	_add_static_box(unit, Vector3(0.0, 1.45, 0.0), Vector3(bw, 2.3, bd), bus_body_mat, true)
	# 锈蚀车顶与破碎车窗
	_add_static_box(unit, Vector3(0.0, 2.66, 0.0), Vector3(bw - 0.2, 0.18, bd - 0.15), _shared_mats["rust_iron"], false)
	for side in [-1.0, 1.0]:
		for i in range(-2, 3):
			_add_static_box(unit, Vector3(float(i) * 1.15, 1.75, side * (bd * 0.5 + 0.03)), Vector3(0.88, 0.78, 0.06), _shared_mats["win_dark"], false)
	# 四个车轮
	for wx in [-2.1, 2.1]:
		for wz in [-1.35, 1.35]:
			var wheel := MeshInstance3D.new()
			var wm := CylinderMesh.new()
			wm.top_radius = 0.45
			wm.bottom_radius = 0.45
			wm.height = 0.28
			wheel.mesh = wm
			wheel.material_override = _shared_mats["wire"]
			wheel.rotation_degrees.x = 90.0
			wheel.position = Vector3(wx, 0.45, wz)
			unit.add_child(wheel)

func _build_street_lamps_and_overhead_wires() -> void:
	var l_root := Node3D.new()
	l_root.name = "StreetLampsAndWires"
	add_child(l_root)

	var bulb_mat := StandardMaterial3D.new()
	bulb_mat.albedo_color = Color(1.0, 0.90, 0.65)
	bulb_mat.emission_enabled = true
	bulb_mat.emission = Color(1.0, 0.76, 0.34)
	bulb_mat.emission_energy_multiplier = 5.5

	var pole_tops: Array = []

	for lamp in map_data["street_lamps"]:
		var lx: float = float(lamp["x"])
		var lz: float = float(lamp["z"])
		var yaw: float = float(lamp.get("yaw", 0.0))
		var is_hero: bool = bool(lamp.get("hero", true))

		var holder := Node3D.new()
		holder.position = Vector3(lx, 0.0, lz)
		holder.rotation.y = yaw
		l_root.add_child(holder)

		# 水泥电线杆（5.6m）+ 挑臂 + 老式搪瓷灯罩
		var pole := MeshInstance3D.new()
		var pm := CylinderMesh.new()
		pm.top_radius = 0.08
		pm.bottom_radius = 0.13
		pm.height = 5.6
		pole.mesh = pm
		pole.material_override = _shared_mats["concrete_trim"]
		pole.position.y = 2.8
		holder.add_child(pole)

		# 杆顶绝缘瓷瓶横担（用来挂架空电线）
		_add_static_box(holder, Vector3(0.0, 5.2, 0.0), Vector3(0.14, 0.1, 1.15), _shared_mats["rust_iron"], false)
		pole_tops.append(Vector3(lx, 5.25, lz))

		# 弯曲挑臂 + 灯头
		_add_static_box(holder, Vector3(0.75, 5.5, 0.0), Vector3(1.5, 0.09, 0.09), _shared_mats["rust_iron"], false)
		_add_static_box(holder, Vector3(1.42, 5.42, 0.0), Vector3(0.52, 0.14, 0.32), _shared_mats["green_frame"], false)
		_add_static_box(holder, Vector3(1.42, 5.32, 0.0), Vector3(0.36, 0.08, 0.22), bulb_mat, false)

		# 真实暖琥珀高压钠灯（开启软阴影 + 体积雾实体光锥！）
		var spot := SpotLight3D.new()
		spot.light_color = Color(1.0, 0.74, 0.36)
		spot.light_energy = 16.0
		spot.spot_range = 19.5
		spot.spot_attenuation = 1.45
		spot.spot_angle = 54.0
		spot.spot_angle_attenuation = 0.65
		spot.light_volumetric_fog_energy = 2.6
		spot.shadow_enabled = is_hero
		spot.shadow_bias = 0.05
		spot.position = Vector3(1.42, 5.2, 0.0)
		spot.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
		holder.add_child(spot)

	# 1999 老旧小区灵魂：架空抛物线悬垂黑电线网！
	var wire_pairs := [
		[0, 2], [2, 1], [1, 3], [3, 0],
		[0, 4], [4, 2], [2, 5], [5, 1],
		[0, 6], [6, 3], [3, 7], [7, 1],
	]
	for wp in wire_pairs:
		if wp[0] < pole_tops.size() and wp[1] < pole_tops.size():
			_add_catenary_wire(l_root, pole_tops[wp[0]], pole_tops[wp[1]], 0.75)
			_add_catenary_wire(l_root, pole_tops[wp[0]] + Vector3(0, -0.25, 0.25), pole_tops[wp[1]] + Vector3(0, -0.25, 0.25), 0.92)

func _add_catenary_wire(parent: Node3D, a: Vector3, b: Vector3, sag: float) -> void:
	var segs := 10
	var prev := a
	for i in range(1, segs + 1):
		var t := float(i) / float(segs)
		var p := a.lerp(b, t)
		p.y -= sin(t * PI) * sag
		var mid := (prev + p) * 0.5
		var d := prev.distance_to(p)
		var wire := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.024, 0.024, d)
		wire.mesh = bm
		wire.material_override = _shared_mats["wire"]
		wire.position = mid
		wire.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		parent.add_child(wire)
		wire.look_at(p, Vector3.UP)
		prev = p

func _build_phone_booths() -> void:
	var p_root := Node3D.new()
	p_root.name = "PhoneBooths"
	add_child(p_root)

	var red_booth := StandardMaterial3D.new()
	red_booth.albedo_color = Color(0.56, 0.12, 0.11)
	red_booth.roughness = 0.52
	red_booth.metallic = 0.28

	var glass_mat := StandardMaterial3D.new()
	glass_mat.albedo_color = Color(0.45, 0.72, 0.85, 0.28)
	glass_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass_mat.roughness = 0.1

	for pb in map_data["phone_booths"]:
		var g := Node3D.new()
		g.name = String(pb["id"])
		g.position = Vector3(float(pb["x"]), 0.0, float(pb["z"]))
		p_root.add_child(g)

		# 4 根红漆角柱 + 顶盖 + 半透明玻璃 + 顶部发光电话标志灯
		_add_static_box(g, Vector3(0.0, 2.38, 0.0), Vector3(1.22, 0.24, 1.22), red_booth, false)
		_add_static_box(g, Vector3(0.0, 0.15, 0.0), Vector3(1.18, 0.3, 1.18), _shared_mats["concrete_trim"], true)
		for cx in [-0.52, 0.52]:
			for cz in [-0.52, 0.52]:
				_add_static_box(g, Vector3(cx, 1.28, cz), Vector3(0.11, 2.1, 0.11), red_booth, false)
		_add_static_box(g, Vector3(0.0, 1.32, 0.0), Vector3(1.02, 1.75, 1.02), glass_mat, false)

		var light := OmniLight3D.new()
		light.light_color = Color(1.0, 0.62, 0.22)
		light.light_energy = 2.4
		light.omni_range = 7.5
		light.light_volumetric_fog_energy = 1.8
		light.position = Vector3(0.0, 2.15, 0.0)
		g.add_child(light)

		var lbl := Label3D.new()
		lbl.text = "公用电话"
		lbl.font = _ui_font
		lbl.font_size = 44
		lbl.pixel_size = 0.0042
		lbl.modulate = Color(1.0, 0.92, 0.72)
		lbl.position = Vector3(0.0, 2.40, 0.63)
		g.add_child(lbl)

		phone_visuals[String(pb["id"])] = {"root": g, "light": light, "ringing": false}

func _build_bus_stop_landmark() -> void:
	var bs: Dictionary = map_data["bus_stop"]
	var g := Node3D.new()
	g.name = "BusStop0555"
	g.position = Vector3(float(bs["x"]), 0.0, float(bs["z"]))
	add_child(g)

	# 绿漆铁候车棚 + 复古站牌
	_add_static_box(g, Vector3(0.0, 2.75, 0.0), Vector3(5.8, 0.16, 2.1), _shared_mats["green_frame"], false)
	for px in [-2.5, 0.0, 2.5]:
		_add_static_box(g, Vector3(px, 1.38, -0.85), Vector3(0.14, 2.76, 0.14), _shared_mats["green_frame"], false)
	_add_static_box(g, Vector3(0.0, 0.45, -0.55), Vector3(4.2, 0.12, 0.52), _shared_mats["rust_iron"], false)

	var sign_light := OmniLight3D.new()
	sign_light.light_color = Color(0.32, 0.92, 0.65)
	sign_light.light_energy = 2.8
	sign_light.omni_range = 9.0
	sign_light.light_volumetric_fog_energy = 2.0
	sign_light.position = Vector3(0.0, 2.4, 0.3)
	g.add_child(sign_light)

func _build_seal_nodes() -> void:
	var s_root := Node3D.new()
	s_root.name = "SealNodes"
	add_child(s_root)

	var meter_tpl := _load_glb("prop_meterbox_90s.glb")

	for anchor in map_data["seal_anchors"]:
		var id: String = String(anchor["id"])
		var label_str: String = String(anchor["label"])
		var g := Node3D.new()
		g.name = id
		g.position = Vector3(float(anchor["x"]), 0.0, float(anchor["z"]))
		s_root.add_child(g)

		# 水泥墩 + 真 90s 电表箱 GLB
		_add_static_box(g, Vector3(0.0, 0.55, 0.0), Vector3(0.75, 1.1, 0.62), _shared_mats["concrete_trim"], false)
		if meter_tpl != null:
			var m_inst := meter_tpl.instantiate()
			m_inst.position = Vector3(0.0, 1.25, 0.34)
			g.add_child(m_inst)

		# 地面朱砂八卦阵光环
		var ring_mat := StandardMaterial3D.new()
		ring_mat.albedo_color = Color(0.22, 0.76, 0.98, 0.72)
		ring_mat.emission_enabled = true
		ring_mat.emission = Color(0.22, 0.78, 1.0)
		ring_mat.emission_energy_multiplier = 2.6
		ring_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		ring_mat.cull_mode = BaseMaterial3D.CULL_DISABLED

		var ring := MeshInstance3D.new()
		var torus := TorusMesh.new()
		torus.inner_radius = 1.38
		torus.outer_radius = 1.54
		ring.mesh = torus
		ring.material_override = ring_mat
		ring.position.y = 0.08
		g.add_child(ring)

		# 半透明能量光柱（直冲雨夜天际方便辨位）
		var pillar_mat := StandardMaterial3D.new()
		pillar_mat.albedo_color = Color(0.22, 0.76, 0.98, 0.14)
		pillar_mat.emission_enabled = true
		pillar_mat.emission = Color(0.24, 0.78, 1.0)
		pillar_mat.emission_energy_multiplier = 1.8
		pillar_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		pillar_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		pillar_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
		pillar_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED

		var pillar := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.18
		cm.bottom_radius = 0.55
		cm.height = 14.0
		pillar.mesh = cm
		pillar.material_override = pillar_mat
		pillar.position.y = 7.0
		g.add_child(pillar)

		var light := OmniLight3D.new()
		light.light_color = Color(0.28, 0.80, 1.0)
		light.light_energy = 3.2
		light.omni_range = 10.5
		light.light_volumetric_fog_energy = 2.5
		light.position = Vector3(0.0, 2.0, 0.0)
		g.add_child(light)

		var lbl := Label3D.new()
		lbl.text = "%s\n[按住 E 封印]" % label_str
		lbl.font = _ui_font
		lbl.font_size = 46
		lbl.pixel_size = 0.0045
		lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		lbl.modulate = Color(0.85, 0.96, 1.0)
		lbl.outline_size = 10
		lbl.outline_modulate = Color(0.02, 0.08, 0.14)
		lbl.position = Vector3(0.0, 2.65, 0.0)
		g.add_child(lbl)

		seal_visuals[id] = {
			"root": g,
			"pillar": pillar,
			"pillar_mat": pillar_mat,
			"ring_mat": ring_mat,
			"light": light,
			"label": lbl,
			"base_label": label_str,
		}

func update_seal_visual(id: String, progress: float, sealed: bool, red_mist: bool) -> void:
	if not seal_visuals.has(id):
		return
	var v: Dictionary = seal_visuals[id]
	var col := Color(0.22, 0.88, 0.55) if sealed else (Color(0.95, 0.22, 0.22) if red_mist else Color(0.24, 0.78, 1.0))
	(v["ring_mat"] as StandardMaterial3D).albedo_color = Color(col.r, col.g, col.b, 0.75)
	(v["ring_mat"] as StandardMaterial3D).emission = col
	(v["pillar_mat"] as StandardMaterial3D).emission = col
	(v["pillar"] as MeshInstance3D).visible = not sealed
	(v["light"] as OmniLight3D).light_color = col
	(v["light"] as OmniLight3D).light_energy = 1.6 if sealed else 3.2
	var lbl: Label3D = v["label"]
	if sealed:
		lbl.text = "%s\n已朱砂封印 ✓" % String(v["base_label"])
		lbl.modulate = Color(0.55, 0.98, 0.72)
	elif progress > 0.01:
		lbl.text = "%s\n封印中 %d%%" % [String(v["base_label"]), int(round(progress * 100.0))]
		lbl.modulate = Color(1.0, 0.90, 0.45)
	else:
		lbl.text = "%s\n[按住 E 封印]" % String(v["base_label"])
		lbl.modulate = Color(0.85, 0.96, 1.0)

func _load_glb(filename: String) -> PackedScene:
	if _loaded_glbs.has(filename):
		return _loaded_glbs[filename]
	var full := MODEL_ROOT + filename
	if not ResourceLoader.exists(full):
		return null
	var res := load(full)
	if res is PackedScene:
		_loaded_glbs[filename] = res
		return res
	return null

func _place_glb(parent: Node3D, filename: String, pos: Vector3, yaw: float = 0.0, scale_f: float = 1.0) -> void:
	var tpl := _load_glb(filename)
	if tpl == null:
		return
	var inst := tpl.instantiate()
	if inst is Node3D:
		inst.position = pos
		inst.rotation.y = yaw
		inst.scale = Vector3.ONE * scale_f
		parent.add_child(inst)

func _place_90s_glb_props_and_decals() -> void:
	var props_root := Node3D.new()
	props_root.name = "Props90sGLB"
	add_child(props_root)

	# 4 号楼院落：民俗火盆、花圈、烧纸堆、老邮箱、庭院栏杆、木门/铁门点缀
	_place_glb(props_root, "prop_401_brazier_90s.glb", Vector3(-3.2, 0.04, -5.8), 0.4, 1.15)
	_place_glb(props_root, "prop_floor4_corridor_altar_90s.glb", Vector3(3.4, 0.04, -6.2), -0.5, 1.1)
	_place_glb(props_root, "prop_501_funeral_wreath_90s.glb", Vector3(-5.8, 0.04, -7.2), 0.5, 1.05)
	_place_glb(props_root, "prop_501_funeral_wreath_90s.glb", Vector3(5.6, 0.04, -7.2), -0.4, 1.05)
	_place_glb(props_root, "prop_mailbox_90s.glb", Vector3(-6.4, 0.04, 4.4), PI * 0.5, 1.0)
	_place_glb(props_root, "prop_405_white_lantern_90s.glb", Vector3(-2.6, 2.7, -7.2), 0.0, 1.0)
	_place_glb(props_root, "prop_405_white_lantern_90s.glb", Vector3(2.6, 2.7, -7.2), 0.0, 1.0)
	_place_glb(props_root, "prop_corridor_clutter_90s.glb", Vector3(6.8, 0.04, 4.6), 0.8, 1.1)
	_place_glb(props_root, "prop_locker_iron.glb", Vector3(-6.4, 0.04, 6.2), PI * 0.5, 1.0)

	# 院落火盆真实暖火光
	var brazier_light := OmniLight3D.new()
	brazier_light.light_color = Color(1.0, 0.42, 0.14)
	brazier_light.light_energy = 2.8
	brazier_light.omni_range = 7.0
	brazier_light.light_volumetric_fog_energy = 2.2
	brazier_light.position = Vector3(-3.2, 0.85, -5.8)
	props_root.add_child(brazier_light)

	# 国营变电站：真变压器、高压电柜、总闸、工业杂物
	_place_glb(props_root, "prop_transformer_90s.glb", Vector3(-25.5, 0.0, -19.5), 0.2, 1.25)
	_place_glb(props_root, "prop_elec_cabinet_90s.glb", Vector3(-29.5, 0.0, -18.0), PI * 0.5, 1.15)
	_place_glb(props_root, "prop_7f_master_console_90s.glb", Vector3(-22.5, 0.0, -20.5), 0.0, 1.0)
	_place_glb(props_root, "prop_403_emergency_lamp_90s.glb", Vector3(-19.5, 0.0, -16.2), 0.5, 1.1)

	# 供销社菜市场：豆腐灶、石磨、旧柜台、收音机书架、断头纸人彩蛋
	_place_glb(props_root, "prop_tofu_stove_90s.glb", Vector3(22.0, 0.0, -20.0), 0.2, 1.15)
	_place_glb(props_root, "prop_stone_mill_90s.glb", Vector3(27.5, 0.0, -19.2), 0.7, 1.2)
	_place_glb(props_root, "prop_bookshelf_radio_90s.glb", Vector3(29.0, 0.0, -20.8), -0.4, 1.05)
	_place_glb(props_root, "prop_405_paper_effigy_90s.glb", Vector3(17.2, 0.0, -18.5), 0.6, 1.05)

	# 水塔煤场：水泵、煤堆、蜂窝煤箱、晾衣架
	_place_glb(props_root, "prop_7f_water_tank_pump_90s.glb", Vector3(-24.8, 0.0, 18.2), 0.3, 1.15)
	_place_glb(props_root, "prop_coal_heap_90s.glb", Vector3(-19.2, 0.0, 19.5), -0.3, 1.3)
	_place_glb(props_root, "prop_402_coal_crate_90s.glb", Vector3(-28.5, 0.0, 21.0), 0.5, 1.2)
	_place_glb(props_root, "prop_5f_fire_pump_90s.glb", Vector3(-29.5, 0.0, 15.5), 0.0, 1.1)

	# 公交站周边：旧长凳/行李箱/杂物堆/戏班大衣箱
	_place_glb(props_root, "prop_505_opera_trunk_90s.glb", Vector3(26.5, 0.0, 24.5), 0.3, 1.15)
	_place_glb(props_root, "prop_floor3_clutter_90s.glb", Vector3(19.5, 0.0, 25.0), -0.5, 1.15)
	_place_glb(props_root, "prop_7f_roof_antenna_junk_90s.glb", Vector3(29.2, 0.0, 21.8), 1.0, 1.1)

	# 真实 3D Decal 民俗贴花投影（4 号楼墙面贴白事挽联 & 假通知 & 404 门牌）
	_place_decal(props_root, "chunlian_mourning.png", Vector3(0.0, 2.0, -7.6), Vector3(2.2, 0.8, 2.0), Vector3(-90, 0, 0))
	_place_decal(props_root, "doorplate_404.png", Vector3(0.0, 3.15, -7.6), Vector3(0.9, 0.6, 0.5), Vector3(-90, 0, 0))
	_place_decal(props_root, "notice_fake_black.png", Vector3(-6.6, 1.8, 6.5), Vector3(1.1, 0.6, 1.3), Vector3(0, 0, -90))

func _place_decal(parent: Node3D, filename: String, pos: Vector3, sz: Vector3, rot_deg: Vector3) -> void:
	var full := DECAL_ROOT + filename
	if not ResourceLoader.exists(full):
		return
	var tex := load(full)
	if not (tex is Texture2D):
		return
	var d := Decal.new()
	d.texture_albedo = tex
	d.size = sz
	d.position = pos
	d.rotation_degrees = rot_deg
	parent.add_child(d)

func _build_rain_particles() -> void:
	rain_particles = GPUParticles3D.new()
	rain_particles.name = "NightRain3D"
	rain_particles.amount = 900
	rain_particles.lifetime = 0.85
	rain_particles.preprocess = 0.85
	rain_particles.visibility_aabb = AABB(Vector3(-25, -4, -25), Vector3(50, 24, 50))

	var pmat := ParticleProcessMaterial.new()
	pmat.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pmat.emission_box_extents = Vector3(22.0, 0.5, 22.0)
	pmat.direction = Vector3(-0.18, -1.0, 0.12)
	pmat.spread = 3.0
	pmat.initial_velocity_min = 19.0
	pmat.initial_velocity_max = 24.0
	pmat.gravity = Vector3(0.0, -6.0, 0.0)
	rain_particles.process_material = pmat

	var drop_mesh := BoxMesh.new()
	drop_mesh.size = Vector3(0.005, 0.42, 0.005)
	var drop_mat := StandardMaterial3D.new()
	drop_mat.albedo_color = Color(0.68, 0.82, 0.96, 0.18)
	drop_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	drop_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	drop_mesh.material = drop_mat
	rain_particles.draw_pass_1 = drop_mesh

	rain_particles.position = Vector3(0.0, 15.0, 0.0)
	add_child(rain_particles)

func follow_rain_to(pos: Vector3) -> void:
	if rain_particles != null:
		rain_particles.position = Vector3(pos.x, 15.5, pos.z)

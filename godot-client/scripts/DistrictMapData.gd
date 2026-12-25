class_name DistrictMapData
extends RefCounted

## 《幸福里 404：百鬼夜签》1999 拆迁夜城大沙盘纯数据蓝图（与 src/multiplayer/districtMap.ts 坐标 100% 对齐）

const HUMAN_CLASSES: Array = [
	{
		"id": "yinyang_eye",
		"name": "阴阳眼",
		"hotkey": "1",
		"skill_name": "开阴瞳",
		"short_desc": "按 Q 透视墙壁与暗雾中的鬼，5.5 秒内现原形。",
		"cooldown": 15.0,
		"color": Color("#38bdf8"),
	},
	{
		"id": "electrician",
		"name": "老电工",
		"hotkey": "2",
		"skill_name": "合闸点路灯",
		"short_desc": "封印速度快 60%；按 Q 点亮 11m 路灯驱散血雾。",
		"cooldown": 18.0,
		"color": Color("#facc15"),
	},
	{
		"id": "soul_caller",
		"name": "引魂人",
		"hotkey": "3",
		"skill_name": "镇魂铃",
		"short_desc": "听得到远方声响方位；按 Q 摇铃震退周围的鬼。",
		"cooldown": 14.0,
		"color": Color("#34d399"),
	},
	{
		"id": "talisman_scribe",
		"name": "画符人",
		"hotkey": "4",
		"skill_name": "朱砂符阵",
		"short_desc": "按 Q 脚下画符阵，鬼踩到定身 2.6 秒并破伪装。",
		"cooldown": 16.0,
		"color": Color("#f43f5e"),
	},
]

const GHOST_CLASSES: Array = [
	{
		"id": "painted_skin",
		"name": "画皮伪人",
		"hotkey": "1",
		"skill_name": "借声唤名",
		"short_desc": "伪装活人外观，按 Q 播队友原声诱杀。",
		"cooldown": 12.0,
		"color": Color("#f87171"),
	},
	{
		"id": "blink_effigy",
		"name": "闪现纸人",
		"hotkey": "2",
		"skill_name": "穿墙闪现",
		"short_desc": "高速移速，按 Q 向前穿墙闪现 8.5 米。",
		"cooldown": 10.0,
		"color": Color("#fb923c"),
	},
	{
		"id": "maze_phantom",
		"name": "迷墙鬼",
		"hotkey": "3",
		"skill_name": "鬼打墙",
		"short_desc": "按 Q 在前方竖起假墙堵路挡视野 14 秒。",
		"cooldown": 14.0,
		"color": Color("#c084fc"),
	},
	{
		"id": "crimson_mist",
		"name": "红雾煞",
		"hotkey": "4",
		"skill_name": "血雾弥漫",
		"short_desc": "按 Q 释放 10m 浓血雾致盲手电并回退封印。",
		"cooldown": 15.0,
		"color": Color("#ef4444"),
	},
]

static func get_class_meta(class_id: String) -> Dictionary:
	for c in HUMAN_CLASSES:
		if c["id"] == class_id:
			return c
	for g in GHOST_CLASSES:
		if g["id"] == class_id:
			return g
	return HUMAN_CLASSES[0]

static func format_rule_kind(kind: String) -> String:
	var k := kind.strip_edges().to_upper()
	match k:
		"NO_FLASHLIGHT", "FLASHLIGHT", "DARK":
			return "禁开手电"
		"PHONE_TRAP", "PHONE":
			return "电话陷阱"
		"NO_STILL", "KEEP_MOVING":
			return "禁止久停"
		"SILENCE", "NO_VOICE":
			return "禁止出声"
		"CURFEW":
			return "子时宵禁"
		_:
			return "夜签禁忌"

static func compute_ring_count(player_count: int) -> int:
	var n := maxi(1, player_count)
	if n <= 8:
		return 1
	if n <= 20:
		return 2
	if n <= 36:
		return 3
	return 3 + int(ceil(float(n - 36) / 24.0))

static func build_district(player_count: int = 8) -> Dictionary:
	var ring_count := compute_ring_count(player_count)
	var map_size := 80.0 + float(maxi(0, ring_count - 1)) * 32.0
	var half := map_size * 0.5

	var zones: Array = [
		{"id": "courtyard_b4", "name": "4号楼院落", "short": "4号楼院", "ring": 1, "cx": 0.0, "cz": 0.0, "hw": 13.0, "hd": 13.0, "theme": "courtyard"},
		{"id": "substation", "name": "国营变电站", "short": "变电站", "ring": 1, "cx": -24.0, "cz": -20.0, "hw": 12.0, "hd": 12.0, "theme": "industrial"},
		{"id": "supply_market", "name": "供销社菜市场", "short": "供销社", "ring": 1, "cx": 24.0, "cz": -20.0, "hw": 12.0, "hd": 12.0, "theme": "market"},
		{"id": "water_tower_coal", "name": "水塔煤场", "short": "水塔煤场", "ring": 1, "cx": -24.0, "cz": 20.0, "hw": 12.0, "hd": 12.0, "theme": "coal"},
		{"id": "bus_stop_0555", "name": "05:55末班公交站", "short": "公交站", "ring": 1, "cx": 20.0, "cz": 24.0, "hw": 14.0, "hd": 10.0, "theme": "transit"},
	]

	var roads: Array = [
		{"id": "road-main-ew", "x": 0.0, "z": 0.0, "w": map_size - 2.0, "d": 8.0, "axis": "x"},
		{"id": "road-main-ns", "x": 0.0, "z": 0.0, "w": 8.0, "d": map_size - 2.0, "axis": "z"},
		{"id": "plaza-b4", "x": 0.0, "z": 0.0, "w": 22.0, "d": 22.0, "axis": "plaza"},
	]

	var buildings: Array = [
		# 4 号楼院落
		{"id": "b4-tower-n", "x": 0.0, "z": -9.5, "w": 11.0, "d": 3.6, "h": 11.2, "zone": "courtyard_b4", "label": "幸福里四号楼", "style": "tenement_404"},
		{"id": "b4-kiosk", "x": -8.5, "z": 6.5, "w": 3.6, "d": 3.6, "h": 4.2, "zone": "courtyard_b4", "label": "传达室", "style": "kiosk"},
		{"id": "b4-shed", "x": 8.5, "z": 6.5, "w": 4.2, "d": 2.8, "h": 3.8, "zone": "courtyard_b4", "label": "旧车棚", "style": "shed"},
		# 国营变电站
		{"id": "sub-main", "x": -26.0, "z": -24.0, "w": 9.5, "d": 5.2, "h": 9.6, "zone": "substation", "label": "城南国营变电站", "style": "industrial"},
		{"id": "sub-wall-w", "x": -33.0, "z": -17.0, "w": 2.2, "d": 8.5, "h": 5.2, "zone": "substation", "label": "变电站西墙", "style": "industrial_wall"},
		{"id": "sub-rack", "x": -18.0, "z": -14.0, "w": 5.0, "d": 2.0, "h": 4.2, "zone": "substation", "label": "高压配电排", "style": "industrial_wall"},
		# 供销社菜市场
		{"id": "mkt-hall", "x": 26.0, "z": -24.0, "w": 10.5, "d": 5.0, "h": 9.2, "zone": "supply_market", "label": "幸福供销社", "style": "market"},
		{"id": "mkt-stall-a", "x": 19.0, "z": -15.0, "w": 5.5, "d": 2.2, "h": 4.0, "zone": "supply_market", "label": "菜摊长棚", "style": "shed"},
		{"id": "mkt-stall-b", "x": 31.0, "z": -14.0, "w": 4.4, "d": 2.4, "h": 4.4, "zone": "supply_market", "label": "肉铺冷柜", "style": "market"},
		# 水塔煤场
		{"id": "coal-tower", "x": -25.0, "z": 23.0, "w": 5.2, "d": 5.2, "h": 12.0, "zone": "water_tower_coal", "label": "幸福里水塔", "style": "water_tower"},
		{"id": "coal-bunker", "x": -16.0, "z": 16.0, "w": 4.8, "d": 3.0, "h": 3.8, "zone": "water_tower_coal", "label": "煤堆矮墙", "style": "industrial_wall"},
		{"id": "coal-shed", "x": -33.0, "z": 18.0, "w": 3.0, "d": 7.5, "h": 5.4, "zone": "water_tower_coal", "label": "煤场工具房", "style": "shed"},
		# 05:55 末班公交站
		{"id": "bus-shelter", "x": 23.0, "z": 27.0, "w": 9.0, "d": 2.4, "h": 4.6, "zone": "bus_stop_0555", "label": "05:55 末班站", "style": "transit"},
		{"id": "bus-wreck", "x": 15.0, "z": 20.0, "w": 6.6, "d": 2.8, "h": 3.4, "zone": "bus_stop_0555", "label": "报废中巴", "style": "bus"},
		{"id": "bus-sign-wall", "x": 31.0, "z": 18.0, "w": 3.2, "d": 5.2, "h": 5.8, "zone": "bus_stop_0555", "label": "拆迁广告墙", "style": "tenement"},
	]

	var seal_anchors: Array = [
		{"id": "seal-b4-yard", "zone": "courtyard_b4", "label": "4号楼总表井", "x": 0.0, "z": 3.5},
		{"id": "seal-substation", "zone": "substation", "label": "变电站闸箱", "x": -21.0, "z": -18.5},
		{"id": "seal-market", "zone": "supply_market", "label": "供销社账柜", "x": 25.0, "z": -18.0},
		{"id": "seal-coal", "zone": "water_tower_coal", "label": "水塔阀门井", "x": -20.5, "z": 22.5},
		{"id": "seal-bus", "zone": "bus_stop_0555", "label": "末班站牌碑", "x": 23.0, "z": 22.5},
	]

	var phone_booths: Array = [
		{"id": "phone-b4", "zone": "courtyard_b4", "label": "院口公用电话亭", "x": -6.2, "z": -2.0},
		{"id": "phone-market", "zone": "supply_market", "label": "菜场电话亭", "x": 14.2, "z": -22.5},
		{"id": "phone-coal", "zone": "water_tower_coal", "label": "煤场电话亭", "x": -13.5, "z": 26.0},
		{"id": "phone-bus", "zone": "bus_stop_0555", "label": "公交站电话亭", "x": 29.0, "z": 26.5},
	]

	var street_lamps: Array = [
		{"id": "lamp-center-w", "x": -10.0, "z": 0.0, "yaw": 0.0, "hero": true},
		{"id": "lamp-center-e", "x": 10.0, "z": 0.0, "yaw": PI, "hero": true},
		{"id": "lamp-center-n", "x": 0.0, "z": -16.0, "yaw": -PI * 0.5, "hero": true},
		{"id": "lamp-center-s", "x": 0.0, "z": 16.0, "yaw": PI * 0.5, "hero": true},
		{"id": "lamp-sub", "x": -24.0, "z": -10.0, "yaw": PI * 0.5, "hero": true},
		{"id": "lamp-mkt", "x": 24.0, "z": -10.0, "yaw": PI * 0.5, "hero": true},
		{"id": "lamp-coal", "x": -24.0, "z": 10.0, "yaw": -PI * 0.5, "hero": true},
		{"id": "lamp-bus", "x": 24.0, "z": 10.0, "yaw": -PI * 0.5, "hero": true},
	]

	if ring_count >= 2:
		roads.append({"id": "ring2-n", "x": 0.0, "z": -48.0, "w": 100.0, "d": 6.0, "axis": "x"})
		roads.append({"id": "ring2-s", "x": 0.0, "z": 48.0, "w": 100.0, "d": 6.0, "axis": "x"})
		roads.append({"id": "ring2-w", "x": -48.0, "z": 0.0, "w": 6.0, "d": 100.0, "axis": "z"})
		roads.append({"id": "ring2-e", "x": 48.0, "z": 0.0, "w": 6.0, "d": 100.0, "axis": "z"})
		zones.append({"id": "scrapyard", "name": "废品站", "short": "废品站", "ring": 2, "cx": -46.0, "cz": -28.0, "hw": 9.0, "hd": 12.0, "theme": "scrap"})
		zones.append({"id": "red_brick_alley", "name": "红砖巷", "short": "红砖巷", "ring": 2, "cx": 46.0, "cz": 0.0, "hw": 9.0, "hd": 18.0, "theme": "alley"})
		zones.append({"id": "cinema_ruins", "name": "电影院废墟", "short": "影院废墟", "ring": 2, "cx": 0.0, "cz": -46.0, "hw": 16.0, "hd": 8.0, "theme": "ruins"})
		buildings.append({"id": "scrap-press", "x": -47.0, "z": -30.0, "w": 6.5, "d": 5.0, "h": 7.8, "zone": "scrapyard", "label": "废品收购站", "style": "industrial"})
		buildings.append({"id": "scrap-office", "x": -47.0, "z": -18.0, "w": 4.2, "d": 6.0, "h": 6.8, "zone": "scrapyard", "label": "地磅房", "style": "kiosk"})
		buildings.append({"id": "alley-wall-n", "x": 46.0, "z": -12.0, "w": 3.2, "d": 10.5, "h": 8.4, "zone": "red_brick_alley", "label": "红砖巷北", "style": "tenement"})
		buildings.append({"id": "alley-wall-s", "x": 46.0, "z": 12.0, "w": 3.2, "d": 10.5, "h": 8.4, "zone": "red_brick_alley", "label": "红砖巷南", "style": "tenement"})
		buildings.append({"id": "cinema-hall", "x": 0.0, "z": -48.0, "w": 16.0, "d": 5.5, "h": 10.5, "zone": "cinema_ruins", "label": "红星电影院", "style": "cinema"})
		buildings.append({"id": "cinema-booth", "x": -14.0, "z": -44.0, "w": 4.0, "d": 3.6, "h": 6.4, "zone": "cinema_ruins", "label": "旧售票亭", "style": "kiosk"})

	return {
		"ring_count": ring_count,
		"map_size": map_size,
		"map_half": half,
		"zones": zones,
		"roads": roads,
		"buildings": buildings,
		"seal_anchors": seal_anchors,
		"phone_booths": phone_booths,
		"street_lamps": street_lamps,
		"bus_stop": {"x": 23.0, "z": 24.5, "label": "05:55 末班公交站"},
	}

static func compass_cn(from_x: float, from_z: float, to_x: float, to_z: float) -> String:
	var dx := to_x - from_x
	var dz := to_z - from_z
	var deg := fposmod(rad_to_deg(atan2(dx, -dz)), 360.0)
	if deg < 22.5 or deg >= 337.5:
		return "正北"
	elif deg < 67.5:
		return "东北"
	elif deg < 112.5:
		return "正东"
	elif deg < 157.5:
		return "东南"
	elif deg < 202.5:
		return "正南"
	elif deg < 247.5:
		return "西南"
	elif deg < 292.5:
		return "正西"
	else:
		return "西北"

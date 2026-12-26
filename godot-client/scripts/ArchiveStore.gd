class_name ArchiveStore
extends RefCounted

## 《幸福里 404：夜间抄表守则》统一持久化管理模块
## 负责持久化：异常图鉴（13 项，ID 2..13 可解锁）、老周笔记（6 页，1F..6F）、
## 三结局与巡楼统计、新手教程完成态、检查点楼层、以及完整系统设置。
## 存档位置：user://archive_and_settings.cfg（自动兼容迁移旧版 user://sp_progress.cfg）。

const CFG_PATH := "user://archive_and_settings.cfg"
const LEGACY_PROGRESS_CFG_PATH := "user://sp_progress.cfg"

const ANOMALY_ID_TO_KEY: Dictionary = {
	1: "normal",
	2: "white_couplet",
	3: "peephole",
	4: "ghost_hands",
	5: "burned_poster",
	6: "bloody_handprints",
	7: "meter_arc",
	8: "meter_reverse",
	9: "fake_notice",
	10: "red_light",
	11: "opera_radio",
	12: "blackout_knock",
	13: "red_shoes",
}

const ANOMALY_KEY_TO_ID: Dictionary = {
	"normal": 1,
	"white_couplet": 2,
	"peephole": 3,
	"ghost_hands": 4,
	"burned_poster": 5,
	"bloody_handprints": 6,
	"meter_arc": 7,
	"meter_reverse": 8,
	"fake_notice": 9,
	"red_light": 10,
	"opera_radio": 11,
	"blackout_knock": 12,
	"red_shoes": 13,
}

const VALID_ENDINGS: PackedStringArray = ["normal", "true", "hidden"]
const VALID_QUALITIES: PackedStringArray = ["low", "medium", "high"]
const VALID_CROSSHAIR_STYLES: PackedStringArray = ["dot", "ring", "cross"]
const VALID_CROSSHAIR_COLORS: PackedStringArray = ["bone", "ash", "crimson", "amber"]
const VALID_HUD_TEXT_SIZES: PackedStringArray = ["small", "standard", "large"]
const VALID_MAX_FPS: Array[int] = [0, 60, 90, 120, 144]

static var _storage_path: String = CFG_PATH
static var _loaded: bool = false
static var _state: Dictionary = {}
static var _settings_listeners: Array[Callable] = []
static var _archive_listeners: Array[Callable] = []

static func get_default_settings() -> Dictionary:
	return {
		"fullscreen": false,
		"pixel_mode": false,
		"graphics_quality": "high",
		"fov": 72.0,
		"vsync": true,
		"max_fps": 0,
		"mouse_sensitivity": 1.0,
		"invert_y": false,
		"crosshair_enabled": true,
		"crosshair_style": "dot",
		"crosshair_color": "bone",
		"crosshair_size": 4,
		"crosshair_opacity": 0.65,
		"master_volume": 0.75,
		"muted": false,
		"ambient_enabled": true,
		"show_fps": false,
		"hud_text_size": "standard",
		"mouse_deadzone": 0.0,
		"mouse_smoothing": 0.0,
		"mouse_acceleration": 0.0,
	}

static func _make_default_state() -> Dictionary:
	return {
		"unlocked_anomaly_ids": [] as Array[int],
		"collected_note_floors": [] as Array[int],
		"endings_unlocked": [] as Array[String],
		"runs": 0,
		"survivals": 0,
		"deaths": 0,
		"max_floor_reached": 1,
		"tutorial_completed": false,
		"checkpoint_floor": 1,
		"checkpoint_note_floors": [] as Array[int],
		"opening_seen": false,
		"settings": get_default_settings(),
	}

static func set_storage_path(path: String) -> void:
	_storage_path = path if path != "" else CFG_PATH
	_loaded = false

static func get_storage_path() -> String:
	return _storage_path

static func _ensure_loaded() -> void:
	if not _loaded:
		load_all()

static func load_all() -> Dictionary:
	_state = _make_default_state()
	var cfg := ConfigFile.new()
	var err: Error = cfg.load(_storage_path)
	if err == OK:
		_state["unlocked_anomaly_ids"] = _sanitize_int_array(
			cfg.get_value("archive", "unlocked_anomaly_ids", []), 2, 13
		)
		_state["collected_note_floors"] = _sanitize_int_array(
			cfg.get_value("archive", "collected_note_floors", []), 1, 6
		)
		_state["endings_unlocked"] = _sanitize_endings(
			cfg.get_value("archive", "endings_unlocked", [])
		)
		_state["runs"] = maxi(0, int(cfg.get_value("archive", "runs", 0)))
		_state["survivals"] = maxi(0, int(cfg.get_value("archive", "survivals", 0)))
		_state["deaths"] = maxi(0, int(cfg.get_value("archive", "deaths", 0)))
		_state["max_floor_reached"] = clampi(int(cfg.get_value("archive", "max_floor_reached", 1)), 1, 7)
		_state["tutorial_completed"] = bool(cfg.get_value("archive", "tutorial_completed", false))
		_state["checkpoint_floor"] = clampi(int(cfg.get_value("archive", "checkpoint_floor", 1)), 1, 7)
		_state["checkpoint_note_floors"] = _sanitize_int_array(
			cfg.get_value("archive", "checkpoint_note_floors", []), 1, 6
		)
		_state["opening_seen"] = bool(cfg.get_value("archive", "opening_seen", false))

		var loaded_settings: Dictionary = {}
		var defaults: Dictionary = get_default_settings()
		for k in defaults.keys():
			loaded_settings[k] = cfg.get_value("settings", String(k), defaults[k])
		_state["settings"] = sanitize_settings(loaded_settings)
	else:
		# 兼容迁移旧版 user://sp_progress.cfg 的教程完成态
		if _storage_path == CFG_PATH:
			var legacy := ConfigFile.new()
			if legacy.load(LEGACY_PROGRESS_CFG_PATH) == OK:
				_state["tutorial_completed"] = bool(legacy.get_value("tutorial", "completed", false))

	_loaded = true
	return get_snapshot()

static func reload_from_disk() -> Dictionary:
	_loaded = false
	return load_all()

static func save_all() -> void:
	_ensure_loaded()
	var cfg := ConfigFile.new()
	cfg.set_value("archive", "unlocked_anomaly_ids", PackedInt32Array(_state["unlocked_anomaly_ids"]))
	cfg.set_value("archive", "collected_note_floors", PackedInt32Array(_state["collected_note_floors"]))
	cfg.set_value("archive", "endings_unlocked", PackedStringArray(_state["endings_unlocked"]))
	cfg.set_value("archive", "runs", int(_state["runs"]))
	cfg.set_value("archive", "survivals", int(_state["survivals"]))
	cfg.set_value("archive", "deaths", int(_state["deaths"]))
	cfg.set_value("archive", "max_floor_reached", int(_state["max_floor_reached"]))
	cfg.set_value("archive", "tutorial_completed", bool(_state["tutorial_completed"]))
	cfg.set_value("archive", "checkpoint_floor", int(_state["checkpoint_floor"]))
	cfg.set_value("archive", "checkpoint_note_floors", PackedInt32Array(_state["checkpoint_note_floors"]))
	cfg.set_value("archive", "opening_seen", bool(_state["opening_seen"]))

	var s: Dictionary = _state["settings"]
	for k in s.keys():
		cfg.set_value("settings", String(k), s[k])
	cfg.save(_storage_path)

static func get_snapshot() -> Dictionary:
	_ensure_loaded()
	return {
		"unlocked_anomaly_ids": (_state["unlocked_anomaly_ids"] as Array).duplicate(),
		"unlocked_anomaly_keys": get_unlocked_anomaly_keys(),
		"collected_note_floors": (_state["collected_note_floors"] as Array).duplicate(),
		"collected_note_ids": get_collected_note_ids(),
		"endings_unlocked": (_state["endings_unlocked"] as Array).duplicate(),
		"runs": int(_state["runs"]),
		"survivals": int(_state["survivals"]),
		"deaths": int(_state["deaths"]),
		"max_floor_reached": int(_state["max_floor_reached"]),
		"tutorial_completed": bool(_state["tutorial_completed"]),
		"checkpoint_floor": int(_state["checkpoint_floor"]),
		"checkpoint_note_floors": (_state["checkpoint_note_floors"] as Array).duplicate(),
		"opening_seen": bool(_state["opening_seen"]),
		"settings": (_state["settings"] as Dictionary).duplicate(true),
	}

# ================= 异常图鉴 =================

static func resolve_anomaly_id(key_or_id: Variant) -> int:
	if typeof(key_or_id) == TYPE_INT or typeof(key_or_id) == TYPE_FLOAT:
		var id_num: int = int(key_or_id)
		return id_num if id_num >= 1 and id_num <= 13 else -1
	var key_str: String = String(key_or_id).strip_edges().to_lower()
	if ANOMALY_KEY_TO_ID.has(key_str):
		return int(ANOMALY_KEY_TO_ID[key_str])
	if key_str.is_valid_int():
		var parsed: int = int(key_str)
		return parsed if parsed >= 1 and parsed <= 13 else -1
	return -1

static func unlock_anomaly(key_or_id: Variant) -> bool:
	_ensure_loaded()
	var aid: int = resolve_anomaly_id(key_or_id)
	if aid < 2 or aid > 13:
		return false
	var list: Array[int] = _state["unlocked_anomaly_ids"]
	if list.has(aid):
		return false
	list.append(aid)
	list.sort()
	save_all()
	_notify_archive_listeners()
	return true

static func is_anomaly_unlocked(key_or_id: Variant) -> bool:
	_ensure_loaded()
	var aid: int = resolve_anomaly_id(key_or_id)
	if aid == 1:
		return true
	if aid < 2 or aid > 13:
		return false
	var list: Array[int] = _state["unlocked_anomaly_ids"]
	return list.has(aid)

static func get_unlocked_anomaly_ids() -> Array[int]:
	_ensure_loaded()
	var res: Array[int] = []
	for v in _state["unlocked_anomaly_ids"]:
		res.append(int(v))
	return res

static func get_unlocked_anomaly_keys() -> Array[String]:
	_ensure_loaded()
	var res: Array[String] = []
	for v in _state["unlocked_anomaly_ids"]:
		var aid: int = int(v)
		if ANOMALY_ID_TO_KEY.has(aid):
			res.append(String(ANOMALY_ID_TO_KEY[aid]))
	return res

# ================= 老周笔记（1F–6F） =================

static func resolve_note_floor(floor_num_or_id: Variant) -> int:
	if typeof(floor_num_or_id) == TYPE_INT or typeof(floor_num_or_id) == TYPE_FLOAT:
		var fn: int = int(floor_num_or_id)
		return fn if fn >= 1 and fn <= 6 else -1
	var s: String = String(floor_num_or_id).strip_edges().to_lower()
	if s.begins_with("note-") and s.ends_with("f"):
		var mid: String = s.substr(5, s.length() - 6)
		if mid.is_valid_int():
			var fn2: int = int(mid)
			return fn2 if fn2 >= 1 and fn2 <= 6 else -1
	if s.is_valid_int():
		var fn3: int = int(s)
		return fn3 if fn3 >= 1 and fn3 <= 6 else -1
	return -1

static func collect_note(floor_num_or_id: Variant) -> bool:
	_ensure_loaded()
	var fl: int = resolve_note_floor(floor_num_or_id)
	if fl < 1 or fl > 6:
		return false
	var list: Array[int] = _state["collected_note_floors"]
	if list.has(fl):
		return false
	list.append(fl)
	list.sort()
	save_all()
	_notify_archive_listeners()
	return true

static func is_note_collected(floor_num_or_id: Variant) -> bool:
	_ensure_loaded()
	var fl: int = resolve_note_floor(floor_num_or_id)
	if fl < 1 or fl > 6:
		return false
	var list: Array[int] = _state["collected_note_floors"]
	return list.has(fl)

static func get_collected_note_floors() -> Array[int]:
	_ensure_loaded()
	var res: Array[int] = []
	for v in _state["collected_note_floors"]:
		res.append(int(v))
	return res

static func get_collected_note_ids() -> Array[String]:
	_ensure_loaded()
	var res: Array[String] = []
	for v in _state["collected_note_floors"]:
		res.append("note-%df" % int(v))
	return res

# ================= 结局与巡楼统计 =================

static func unlock_ending(kind: String, floor_reached: int = 7) -> bool:
	_ensure_loaded()
	var clean_kind: String = kind.strip_edges().to_lower()
	if not VALID_ENDINGS.has(clean_kind):
		return false
	var endings: Array[String] = _state["endings_unlocked"]
	var is_new: bool = not endings.has(clean_kind)
	if is_new:
		endings.append(clean_kind)
	_state["runs"] = int(_state["runs"]) + 1
	if clean_kind == "normal" or clean_kind == "true":
		_state["survivals"] = int(_state["survivals"]) + 1
	_state["max_floor_reached"] = maxi(int(_state["max_floor_reached"]), clampi(floor_reached, 1, 7))
	save_all()
	_notify_archive_listeners()
	return is_new

static func is_ending_unlocked(kind: String) -> bool:
	_ensure_loaded()
	var endings: Array[String] = _state["endings_unlocked"]
	return endings.has(kind.strip_edges().to_lower())

static func get_unlocked_endings() -> Array[String]:
	_ensure_loaded()
	var res: Array[String] = []
	for v in _state["endings_unlocked"]:
		res.append(String(v))
	return res

static func record_death(floor_reached: int = 1) -> void:
	_ensure_loaded()
	_state["deaths"] = int(_state["deaths"]) + 1
	_state["runs"] = maxi(int(_state["runs"]) + 1, int(_state["survivals"]) + int(_state["deaths"]))
	_state["max_floor_reached"] = maxi(int(_state["max_floor_reached"]), clampi(floor_reached, 1, 7))
	save_all()
	_notify_archive_listeners()

static func record_floor_reached(floor_num: int) -> void:
	_ensure_loaded()
	var clamped: int = clampi(floor_num, 1, 7)
	if clamped > int(_state["max_floor_reached"]):
		_state["max_floor_reached"] = clamped
		save_all()
		_notify_archive_listeners()

static func get_stats() -> Dictionary:
	_ensure_loaded()
	return {
		"runs": int(_state["runs"]),
		"survivals": int(_state["survivals"]),
		"deaths": int(_state["deaths"]),
		"max_floor_reached": int(_state["max_floor_reached"]),
		"endings_count": (_state["endings_unlocked"] as Array).size(),
		"anomalies_count": (_state["unlocked_anomaly_ids"] as Array).size(),
		"notes_count": (_state["collected_note_floors"] as Array).size(),
	}

# ================= 教程态 · 检查点 · 开场电影 =================

static func set_tutorial_completed(done: bool) -> void:
	_ensure_loaded()
	if bool(_state["tutorial_completed"]) == done:
		return
	_state["tutorial_completed"] = done
	save_all()
	_notify_archive_listeners()

static func is_tutorial_completed() -> bool:
	_ensure_loaded()
	return bool(_state["tutorial_completed"])

static func set_checkpoint_floor(floor_num: int, note_floors: Array = []) -> void:
	_ensure_loaded()
	var clamped: int = clampi(floor_num, 1, 7)
	_state["checkpoint_floor"] = clamped
	if clamped > int(_state["max_floor_reached"]):
		_state["max_floor_reached"] = clamped
	if not note_floors.is_empty():
		_state["checkpoint_note_floors"] = _sanitize_int_array(note_floors, 1, 6)
	elif clamped <= 1:
		_state["checkpoint_note_floors"] = [] as Array[int]
	save_all()
	_notify_archive_listeners()

static func get_checkpoint_floor() -> int:
	_ensure_loaded()
	return int(_state["checkpoint_floor"])

static func get_checkpoint_note_floors() -> Array[int]:
	_ensure_loaded()
	var res: Array[int] = []
	for v in _state["checkpoint_note_floors"]:
		res.append(int(v))
	return res

static func clear_checkpoint() -> void:
	set_checkpoint_floor(1, [])

static func set_opening_seen(seen: bool) -> void:
	_ensure_loaded()
	if bool(_state["opening_seen"]) == seen:
		return
	_state["opening_seen"] = seen
	save_all()

static func is_opening_seen() -> bool:
	_ensure_loaded()
	return bool(_state["opening_seen"])

static func reset_archive(reset_tutorial: bool = false) -> void:
	_ensure_loaded()
	_state["unlocked_anomaly_ids"] = [] as Array[int]
	_state["collected_note_floors"] = [] as Array[int]
	_state["endings_unlocked"] = [] as Array[String]
	_state["runs"] = 0
	_state["survivals"] = 0
	_state["deaths"] = 0
	_state["max_floor_reached"] = 1
	_state["checkpoint_floor"] = 1
	_state["checkpoint_note_floors"] = [] as Array[int]
	if reset_tutorial:
		_state["tutorial_completed"] = false
	save_all()
	_notify_archive_listeners()

# ================= 系统设置 =================

static func sanitize_settings(raw: Dictionary) -> Dictionary:
	var d: Dictionary = get_default_settings()
	if raw.is_empty():
		return d

	d["fullscreen"] = bool(raw.get("fullscreen", d["fullscreen"]))
	d["pixel_mode"] = bool(raw.get("pixel_mode", d["pixel_mode"]))

	var qual: String = String(raw.get("graphics_quality", d["graphics_quality"])).to_lower()
	d["graphics_quality"] = qual if VALID_QUALITIES.has(qual) else "high"

	d["fov"] = clampf(float(raw.get("fov", d["fov"])), 60.0, 95.0)
	d["vsync"] = bool(raw.get("vsync", d["vsync"]))

	var fps_val: int = int(raw.get("max_fps", d["max_fps"]))
	d["max_fps"] = fps_val if VALID_MAX_FPS.has(fps_val) else 0

	d["mouse_sensitivity"] = snappedf(clampf(float(raw.get("mouse_sensitivity", d["mouse_sensitivity"])), 0.3, 2.5), 0.05)
	d["invert_y"] = bool(raw.get("invert_y", d["invert_y"]))

	d["crosshair_enabled"] = bool(raw.get("crosshair_enabled", d["crosshair_enabled"]))
	var ch_style: String = String(raw.get("crosshair_style", d["crosshair_style"])).to_lower()
	d["crosshair_style"] = ch_style if VALID_CROSSHAIR_STYLES.has(ch_style) else "dot"
	var ch_col: String = String(raw.get("crosshair_color", d["crosshair_color"])).to_lower()
	d["crosshair_color"] = ch_col if VALID_CROSSHAIR_COLORS.has(ch_col) else "bone"
	d["crosshair_size"] = clampi(int(raw.get("crosshair_size", d["crosshair_size"])), 2, 12)
	d["crosshair_opacity"] = snappedf(clampf(float(raw.get("crosshair_opacity", d["crosshair_opacity"])), 0.05, 1.0), 0.05)

	d["master_volume"] = snappedf(clampf(float(raw.get("master_volume", d["master_volume"])), 0.0, 1.0), 0.01)
	d["muted"] = bool(raw.get("muted", d["muted"]))
	d["ambient_enabled"] = bool(raw.get("ambient_enabled", d["ambient_enabled"]))
	d["show_fps"] = bool(raw.get("show_fps", d["show_fps"]))

	var hud_sz: String = String(raw.get("hud_text_size", d["hud_text_size"])).to_lower()
	d["hud_text_size"] = hud_sz if VALID_HUD_TEXT_SIZES.has(hud_sz) else "standard"

	d["mouse_deadzone"] = snappedf(clampf(float(raw.get("mouse_deadzone", d["mouse_deadzone"])), 0.0, 4.0), 0.1)
	d["mouse_smoothing"] = snappedf(clampf(float(raw.get("mouse_smoothing", d["mouse_smoothing"])), 0.0, 0.9), 0.05)
	d["mouse_acceleration"] = snappedf(clampf(float(raw.get("mouse_acceleration", d["mouse_acceleration"])), 0.0, 1.0), 0.05)
	return d

static func get_settings() -> Dictionary:
	_ensure_loaded()
	return (_state["settings"] as Dictionary).duplicate(true)

static func save_settings(dict: Dictionary) -> Dictionary:
	_ensure_loaded()
	var merged: Dictionary = (_state["settings"] as Dictionary).duplicate(true)
	for k in dict.keys():
		merged[k] = dict[k]
	var clean: Dictionary = sanitize_settings(merged)
	_state["settings"] = clean
	save_all()
	_notify_settings_listeners(clean)
	return clean.duplicate(true)

static func reset_settings() -> Dictionary:
	_ensure_loaded()
	var defaults: Dictionary = get_default_settings()
	_state["settings"] = defaults
	save_all()
	_notify_settings_listeners(defaults)
	return defaults.duplicate(true)

# ================= 变更监听 =================

static func subscribe_settings(cb: Callable) -> void:
	if not cb.is_valid():
		return
	if not _settings_listeners.has(cb):
		_settings_listeners.append(cb)

static func unsubscribe_settings(cb: Callable) -> void:
	_settings_listeners.erase(cb)

static func subscribe_archive(cb: Callable) -> void:
	if not cb.is_valid():
		return
	if not _archive_listeners.has(cb):
		_archive_listeners.append(cb)

static func unsubscribe_archive(cb: Callable) -> void:
	_archive_listeners.erase(cb)

static func _notify_settings_listeners(settings_dict: Dictionary) -> void:
	var alive: Array[Callable] = []
	for cb in _settings_listeners:
		if cb.is_valid():
			alive.append(cb)
			cb.call(settings_dict.duplicate(true))
	_settings_listeners = alive

static func _notify_archive_listeners() -> void:
	var alive: Array[Callable] = []
	for cb in _archive_listeners:
		if cb.is_valid():
			alive.append(cb)
			cb.call()
	_archive_listeners = alive

# ================= 内部清洗工具 =================

static func _sanitize_int_array(raw: Variant, min_v: int, max_v: int) -> Array[int]:
	var res: Array[int] = []
	if typeof(raw) != TYPE_ARRAY and typeof(raw) != TYPE_PACKED_INT32_ARRAY:
		return res
	for item in raw:
		var n: int = int(item)
		if n >= min_v and n <= max_v and not res.has(n):
			res.append(n)
	res.sort()
	return res

static func _sanitize_endings(raw: Variant) -> Array[String]:
	var res: Array[String] = []
	if typeof(raw) != TYPE_ARRAY and typeof(raw) != TYPE_PACKED_STRING_ARRAY:
		return res
	for item in raw:
		var s: String = String(item).strip_edges().to_lower()
		if VALID_ENDINGS.has(s) and not res.has(s):
			res.append(s)
	return res

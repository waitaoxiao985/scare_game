class_name NetworkClient
extends Node

## 对接现有 desktop/multiplayerServer.cjs 的零依赖 WebSocket 客户端 + 强制云端 LLM API 校验

signal connected_to_server
signal disconnected_from_server(reason: String)
signal welcome_received(msg: Dictionary)
signal snapshot_received(msg: Dictionary)
signal event_received(msg: Dictionary)
signal match_result_received(msg: Dictionary)
signal error_received(code: String, message: String)
signal verify_llm_finished(ok: bool, model_name: String, latency_ms: int, err: String)

var ws: WebSocketPeer = WebSocketPeer.new()
var is_connected_ws: bool = false
var is_connecting: bool = false
var current_ws_url: String = "ws://127.0.0.1:4040"
var _pending_join: Dictionary = {}
var _http_verify: HTTPRequest = null

func _ready() -> void:
	_http_verify = HTTPRequest.new()
	_http_verify.timeout = 12.0
	add_child(_http_verify)
	_http_verify.request_completed.connect(_on_verify_http_completed)

func verify_llm_via_server(server_ws_url: String, llm_config: Dictionary) -> void:
	var http_url := server_ws_url.strip_edges()
	if http_url.begins_with("wss://"):
		http_url = "https://" + http_url.substr(6)
	elif http_url.begins_with("ws://"):
		http_url = "http://" + http_url.substr(5)
	elif not http_url.begins_with("http://") and not http_url.begins_with("https://"):
		http_url = "http://" + http_url
	http_url = http_url.trim_suffix("/") + "/verify-llm"

	var body := JSON.stringify({"llmConfig": llm_config})
	var headers := PackedStringArray(["Content-Type: application/json"])
	var err := _http_verify.request(http_url, headers, HTTPClient.METHOD_POST, body)
	if err != OK:
		verify_llm_finished.emit(false, String(llm_config.get("model", "")), 0, "无法请求本地联机服 /verify-llm")

func _on_verify_http_completed(result: int, response_code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	if result != HTTPRequest.RESULT_SUCCESS:
		verify_llm_finished.emit(false, "", 0, "连接联机专服失败，请先启动 npm run mp:server")
		return
	var text := body.get_string_from_utf8()
	var parsed: Variant = JSON.parse_string(text)
	if typeof(parsed) != TYPE_DICTIONARY:
		verify_llm_finished.emit(false, "", 0, "校验接口返回格式异常 (HTTP %d)" % response_code)
		return
	var d: Dictionary = parsed
	var ok := bool(d.get("ok", false))
	var model_name := String(d.get("model", ""))
	var latency := int(d.get("latencyMs", 0))
	var err_msg := String(d.get("error", ""))
	verify_llm_finished.emit(ok, model_name, latency, err_msg)

func connect_room(ws_url: String, player_name: String, preferred_class: String, password: String = "") -> Error:
	disconnect_room()
	current_ws_url = ws_url.strip_edges()
	ws = WebSocketPeer.new()
	ws.inbound_buffer_size = 1024 * 1024
	ws.outbound_buffer_size = 512 * 1024
	_pending_join = {
		"type": "join",
		"name": player_name if player_name.strip_edges() != "" else "值班陈默",
		"preferredClass": preferred_class,
	}
	if password.strip_edges() != "":
		_pending_join["password"] = password.strip_edges()
	var err := ws.connect_to_url(current_ws_url)
	if err == OK:
		is_connecting = true
	else:
		error_received.emit("CONNECT_FAIL", "无法连接服务器：%s" % current_ws_url)
	return err

func disconnect_room() -> void:
	if is_connected_ws or is_connecting:
		ws.close(1000, "client_leave")
	is_connected_ws = false
	is_connecting = false
	_pending_join.clear()

func send_json(payload: Dictionary) -> void:
	if not is_connected_ws:
		return
	ws.send_text(JSON.stringify(payload))

func send_select_class(class_id: String) -> void:
	send_json({"type": "select_class", "classId": class_id})

func send_start_match() -> void:
	send_json({"type": "start_match"})

func send_input(seq: int, move_x: float, move_z: float, aim_yaw: float, pitch: float, flashlight_on: bool, interacting: bool, sprint: bool) -> void:
	send_json({
		"type": "input",
		"seq": seq,
		"moveX": move_x,
		"moveZ": move_z,
		"aimYaw": aim_yaw,
		"pitch": pitch,
		"flashlightOn": flashlight_on,
		"interacting": interacting,
		"sprint": sprint,
	})

func send_interact() -> void:
	send_json({"type": "interact"})

func send_use_skill(target_x: float, target_z: float) -> void:
	send_json({"type": "use_skill", "targetX": target_x, "targetZ": target_z})

func send_chat(text: String, channel: String = "all") -> void:
	send_json({"type": "chat", "text": text, "channel": channel})

func _process(_delta: float) -> void:
	if not is_connecting and not is_connected_ws:
		return
	ws.poll()
	var st := ws.get_ready_state()
	if st == WebSocketPeer.STATE_OPEN:
		if is_connecting:
			is_connecting = false
			is_connected_ws = true
			connected_to_server.emit()
			if not _pending_join.is_empty():
				send_json(_pending_join)
				_pending_join.clear()
		while ws.get_available_packet_count() > 0:
			var pkt := ws.get_packet()
			if ws.was_string_packet():
				_handle_message(pkt.get_string_from_utf8())
	elif st == WebSocketPeer.STATE_CLOSED:
		var reason := ws.get_close_reason()
		is_connecting = false
		is_connected_ws = false
		disconnected_from_server.emit(reason if reason != "" else "连接已断开")

func _handle_message(raw: String) -> void:
	var parsed: Variant = JSON.parse_string(raw)
	if typeof(parsed) != TYPE_DICTIONARY:
		return
	var msg: Dictionary = parsed
	var t := String(msg.get("type", ""))
	match t:
		"welcome":
			welcome_received.emit(msg)
		"snapshot":
			snapshot_received.emit(msg)
		"event":
			event_received.emit(msg)
		"match_result":
			match_result_received.emit(msg)
		"error":
			error_received.emit(String(msg.get("code", "ERR")), String(msg.get("message", "未知错误")))

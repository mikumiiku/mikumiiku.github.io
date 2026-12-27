extends Node2D
## 第一关主控：搭建关卡、管理生命/金币/计时、死亡重生、旗杆通关、镜头跟随、音效与网页通信。
## 结构：静态地形层 Terrain + 动态对象层 Dynamic（重开时整体重建）+ 玩家 Player + 镜头 Camera2D。

const PlayerScript = preload("res://scripts/player.gd")
const EnemyScript = preload("res://scripts/enemy.gd")
const CoinScript = preload("res://scripts/level_coin.gd")
const BlockScript = preload("res://scripts/interactive_block.gd")
const FlagScript = preload("res://scripts/flagpole.gd")
const CheckpointScript = preload("res://scripts/checkpoint.gd")
const HUDScript = preload("res://scripts/hud.gd")
const BackgroundScript = preload("res://scripts/background.gd")

const TEX_GROUND = preload("res://assets/sprites/tile_ground.svg")
const TEX_DIRT = preload("res://assets/sprites/tile_dirt.svg")
const TEX_PIPE_BODY = preload("res://assets/sprites/pipe_body.svg")
const TEX_PIPE_CAP = preload("res://assets/sprites/pipe_cap.svg")
const TEX_CASTLE = preload("res://assets/sprites/castle.svg")

# 8-bit 音效在运行时由代码合成（AudioStreamWAV），无需外部音频二进制文件
const SFX_RATE := 22050

const DEATH_RESPAWN_DELAY := 1.25
const INITIAL_LIVES := 5

var coins := 0
var lives := INITIAL_LIVES
var elapsed := 0.0
var game_state := "playing"  # playing / won / gameover
var respawn_pos := Vector2.ZERO

var _level: Dictionary = {}
var _dynamic: Node2D
var _player: MarioPlayer
var _cam: Camera2D
var _hud: GameHUD
var _flagpole: GoalFlagpole

var _death_wait := -1.0
var _pending_gameover := false
var _js_sync_cd := 0.0
var _js_cb: JavaScriptObject = null
var _sfx_pool: Array = []
var _sfx: Dictionary = {}
var _sfx_idx := 0
var _stomps := 0

func _ready() -> void:
	_setup_inputs()
	_level = Level1Data.build()

	var bg := Node2D.new()
	bg.name = "Background"
	bg.set_script(BackgroundScript)
	bg.level_length = _level["length"]
	add_child(bg)

	var terrain := Node2D.new()
	terrain.name = "Terrain"
	add_child(terrain)
	_build_terrain(terrain)

	_dynamic = Node2D.new()
	_dynamic.name = "Dynamic"
	add_child(_dynamic)

	_player = PlayerScript.new()
	_player.name = "Player"
	_player._main = self
	add_child(_player)

	_cam = Camera2D.new()
	_cam.name = "Camera2D"
	_cam.position_smoothing_enabled = true
	_cam.position_smoothing_speed = 9.0
	_cam.limit_left = 0
	_cam.limit_right = int(_level["length"])
	_cam.limit_top = 0
	_cam.limit_bottom = 540
	_cam.enabled = true
	add_child(_cam)

	_hud = HUDScript.new()
	_hud.name = "HUD"
	add_child(_hud)
	_hud.restart_requested.connect(restart_game)
	_hud.touch_dir_changed.connect(func(d): _player.touch_dir = d)
	_hud.touch_jump_pressed.connect(func():
		_player.touch_jump_held = true
		_player.request_jump()
	)
	_hud.touch_jump_released.connect(func(): _player.touch_jump_held = false)

	_build_audio_pool()
	bg.queue_redraw()

	_reset_run_state()
	_build_dynamic_level()
	_place_player(_level["spawn"])
	_cam.position = _cam_target_pos()
	_cam.reset_smoothing()

	if OS.has_feature("web"):
		_init_web_bridge()

func _process(delta: float) -> void:
	if game_state == "playing":
		elapsed += delta
	_hud.update_stats(coins, lives, elapsed)

	# 只激活镜头附近的敌人，降低屏幕外开销
	var cam_x := _cam.position.x
	for e in get_tree().get_nodes_in_group("enemies"):
		e.active = absf(e.position.x - cam_x) < 1000.0

	# 玩家死亡后的重生计时
	if _death_wait >= 0.0:
		_death_wait += delta
		if _death_wait >= DEATH_RESPAWN_DELAY:
			_death_wait = -1.0
			if _pending_gameover:
				_finish_gameover()
			else:
				_do_respawn()

	if game_state != "playing" and Input.is_action_just_pressed("ui_accept"):
		restart_game()

	# 玩家与存活敌人的每帧重叠判定（踩扁或受伤）
	if game_state == "playing" and is_instance_valid(_player) and _player.state == "normal":
		var p_rect := Rect2(_player.position.x - 12.0, _player.position.y - 18.0, 24.0, 38.0)
		for e in _dynamic.get_children():
			if e is PatrolEnemy and e.alive:
				var e_rect := Rect2(e.position.x - 13.0, e.position.y - 13.0, 26.0, 26.0)
				if p_rect.intersects(e_rect):
					resolve_enemy_contact(_player, e)
					if _player.state != "normal":
						break

	_js_sync_cd -= delta
	if _js_sync_cd <= 0.0:
		_js_sync_cd = 0.05
		_sync_web_state()

func _input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo:
		if event.physical_keycode == KEY_R or event.keycode == KEY_R:
			restart_game()

func _physics_process(delta: float) -> void:
	if is_instance_valid(_player):
		_cam.position = _cam_target_pos()

func _cam_target_pos() -> Vector2:
	# 横向平滑跟随玩家（前方多偏 90px 便于观察前路），纵向固定在 270
	var x := clampf(_player.position.x + 90.0, 480.0, _level["length"] - 480.0)
	return Vector2(x, 270.0)

func _setup_inputs() -> void:
	_bind_action("move_left", [KEY_LEFT, KEY_A])
	_bind_action("move_right", [KEY_RIGHT, KEY_D])
	# 除空格/W/上外，额外提供 Z（左手）与 J（右手）备选跳跃键，规避部分键盘矩阵冲突
	_bind_action("jump", [KEY_SPACE, KEY_W, KEY_UP, KEY_Z, KEY_J])

func _bind_action(action_name: String, keys: Array) -> void:
	if not InputMap.has_action(action_name):
		InputMap.add_action(action_name)
	InputMap.action_erase_events(action_name)
	for k in keys:
		# 同时注册物理键码与逻辑键码，兼容不同键盘布局及浏览器按键上报差异
		var phys := InputEventKey.new()
		phys.physical_keycode = k
		InputMap.action_add_event(action_name, phys)
		var logical := InputEventKey.new()
		logical.keycode = k
		InputMap.action_add_event(action_name, logical)

func _build_terrain(terrain: Node2D) -> void:
	for seg in _level["ground"]:
		var w_px: float = seg["w"] * Level1Data.CELL
		var h_px: float = Level1Data.GROUND_DEPTH
		var body := StaticBody2D.new()
		body.collision_layer = 1
		body.collision_mask = 0
		var shape := CollisionShape2D.new()
		var rect := RectangleShape2D.new()
		rect.size = Vector2(w_px, h_px)
		shape.shape = rect
		body.position = Vector2(seg["x"] + w_px * 0.5, Level1Data.GROUND_Y + h_px * 0.5)
		body.add_child(shape)
		terrain.add_child(body)

		# 视觉贴图平铺：顶部 32px 草皮 + 下方纯泥土层，避免草皮纵向重复成多条纹
		var grass := TextureRect.new()
		grass.texture = TEX_GROUND
		grass.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		grass.stretch_mode = TextureRect.STRETCH_TILE
		grass.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
		grass.position = Vector2(seg["x"], Level1Data.GROUND_Y)
		grass.size = Vector2(w_px, 32)
		terrain.add_child(grass)

		var dirt := TextureRect.new()
		dirt.texture = TEX_DIRT
		dirt.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		dirt.stretch_mode = TextureRect.STRETCH_TILE
		dirt.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
		dirt.position = Vector2(seg["x"], Level1Data.GROUND_Y + 32.0)
		dirt.size = Vector2(w_px, h_px - 32.0)
		terrain.add_child(dirt)

	# 管道
	for p in _level["pipes"]:
		var px: float = p["gx"] * Level1Data.CELL
		var h_px: float = p["h"] * Level1Data.CELL
		var body := StaticBody2D.new()
		body.collision_layer = 1
		body.collision_mask = 0
		var shape := CollisionShape2D.new()
		var rect := RectangleShape2D.new()
		rect.size = Vector2(64, h_px)
		shape.shape = rect
		body.position = Vector2(px + 32.0, Level1Data.GROUND_Y - h_px * 0.5)
		body.add_child(shape)
		terrain.add_child(body)

		var cap := Sprite2D.new()
		cap.texture = TEX_PIPE_CAP
		cap.centered = false
		cap.position = Vector2(px, Level1Data.GROUND_Y - h_px)
		terrain.add_child(cap)
		var body_tex := TextureRect.new()
		body_tex.texture = TEX_PIPE_BODY
		body_tex.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		body_tex.stretch_mode = TextureRect.STRETCH_TILE
		body_tex.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
		body_tex.position = Vector2(px, Level1Data.GROUND_Y - h_px + 32.0)
		body_tex.size = Vector2(64, maxf(0.0, h_px - 32.0))
		terrain.add_child(body_tex)

	# 终点城堡
	var castle := Sprite2D.new()
	castle.texture = TEX_CASTLE
	castle.centered = false
	castle.position = Vector2(_level["castle_x"], Level1Data.GROUND_Y - 128)
	terrain.add_child(castle)

func _build_dynamic_level() -> void:
	for c in _dynamic.get_children():
		c.queue_free()

	# 砖块 / 问号块 / 实心阶梯
	for b in _level["blocks"]:
		var blk := BlockScript.new()
		blk.setup(b["kind"], Vector2((b["gx"] + 0.5) * Level1Data.CELL, Level1Data.GROUND_Y - b["cells"] * Level1Data.CELL))
		blk.block_coin_spawned.connect(_on_block_coin)
		_dynamic.add_child(blk)

	# 金币
	for pos in _level["coins"]:
		var coin := CoinScript.new()
		coin.position = pos
		coin.collected.connect(_on_coin_collected)
		_dynamic.add_child(coin)

	# 敌人
	_spawn_enemies()

	# 旗杆
	_flagpole = FlagScript.new()
	_flagpole.position = Vector2(_level["flag_x"], Level1Data.GROUND_Y)
	_flagpole.reached.connect(on_flag_reached)
	_dynamic.add_child(_flagpole)

	# 检查点
	for cx in _level["checkpoints"]:
		var cp := CheckpointScript.new()
		cp.setup(Vector2(cx, Level1Data.GROUND_Y))
		cp.activated.connect(_on_checkpoint)
		_dynamic.add_child(cp)

func _spawn_enemies() -> void:
	for e in _dynamic.get_children():
		if e is PatrolEnemy:
			e.queue_free()
	for pos in _level["enemies"]:
		var enemy := EnemyScript.new()
		enemy.position = pos
		enemy._main = self
		_dynamic.add_child(enemy)

func _place_player(pos: Vector2) -> void:
	_player.position = pos
	_player.velocity = Vector2.ZERO
	_player.state = "normal"
	_player.control_enabled = true

func _reset_run_state() -> void:
	coins = 0
	lives = INITIAL_LIVES
	elapsed = 0.0
	game_state = "playing"
	respawn_pos = _level["spawn"]
	_death_wait = -1.0
	_pending_gameover = false
	_stomps = 0

func restart_game() -> void:
	_reset_run_state()
	_build_dynamic_level()
	_place_player(_level["spawn"])
	_hud.hide_result()
	_hud.show_toast("WORLD 1-1  -  GO!", 1.4)
	_cam.position = _cam_target_pos()
	_cam.reset_smoothing()
	_post_event("restart")

func on_player_died(reason: String) -> void:
	if game_state != "playing" or _death_wait >= 0.0:
		return
	lives -= 1
	play_sfx("die")
	_death_wait = 0.0
	if lives <= 0:
		_pending_gameover = true
		_hud.show_toast("NO LIVES LEFT!", DEATH_RESPAWN_DELAY)
	else:
		_pending_gameover = false
		var msg := "FELL DOWN! -1 LIFE" if reason == "fall" else "OUCH! -1 LIFE"
		_hud.show_toast(msg, DEATH_RESPAWN_DELAY)
	_post_event("death")

func _do_respawn() -> void:
	# 重置敌人位置防止守在重生点；金币与已顶问号块不重置（避免刷取）
	_spawn_enemies()
	_place_player(respawn_pos)
	_cam.position = _cam_target_pos()
	_cam.reset_smoothing()
	_post_event("respawn")

func _finish_gameover() -> void:
	game_state = "gameover"
	_hud.show_result(false, coins, elapsed, lives)
	_post_event("gameover")

func on_flag_reached() -> void:
	if game_state != "playing":
		return
	game_state = "won"
	play_sfx("win")
	_player.start_win_sequence()
	_hud.show_result(true, coins, elapsed, lives)
	_post_event("win")

func _on_coin_collected(_coin: LevelCoin) -> void:
	coins += 1
	play_sfx("coin")
	_post_event("coin")

func _on_block_coin(pos: Vector2) -> void:
	play_sfx("bump")
	# 顶出金币弹动画 + 直接计入金币数
	var sprite := Sprite2D.new()
	sprite.texture = preload("res://assets/sprites/coin_0.svg")
	sprite.position = pos
	_dynamic.add_child(sprite)
	var tw := sprite.create_tween()
	tw.set_parallel(true)
	tw.tween_property(sprite, "position:y", pos.y - 58.0, 0.18).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
	tw.chain().tween_property(sprite, "position:y", pos.y - 10.0, 0.22).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
	tw.chain().tween_callback(sprite.queue_free)
	coins += 1
	play_sfx("coin")

func _on_checkpoint(pos: Vector2) -> void:
	respawn_pos = pos
	play_sfx("checkpoint")
	_hud.show_toast("CHECKPOINT!", 1.8)
	_post_event("checkpoint")

func resolve_enemy_contact(p: Node2D, enemy: PatrolEnemy) -> void:
	if game_state != "playing" or p.state != "normal" or not enemy.alive:
		return
	# 踩扁判定：玩家正在下落（velocity.y > 20）且中心明显高于敌人（高度差超过 12px）；
	# 避免平地行走碰撞（高度差约 7px）被误判为踩敌。
	if (p.position.y - enemy.position.y) < -12.0 and p.velocity.y > 20.0:
		enemy.stomp()
		p.bounce()
		_stomps += 1
		play_sfx("stomp")
		_hud.show_toast("STOMP!  (+%d TOTAL)" % _stomps, 0.9)
		_post_event("stomp")
	else:
		p.die("enemy")

func play_sfx(name_key: String) -> void:
	if not _sfx.has(name_key) or _sfx_pool.is_empty():
		return
	var p: AudioStreamPlayer = _sfx_pool[_sfx_idx]
	_sfx_idx = (_sfx_idx + 1) % _sfx_pool.size()
	p.stream = _sfx[name_key]
	p.play()

func _build_audio_pool() -> void:
	_build_sfx_streams()
	for i in 10:
		var p := AudioStreamPlayer.new()
		p.volume_db = -6.0
		add_child(p)
		_sfx_pool.append(p)

# ---------- 8-bit 音效代码合成（纯 GDScript 生成 PCM 波形，零外部音频文件） ----------

func _build_sfx_streams() -> void:
	_sfx["coin"] = _synth_notes([[987.77, 0.075], [1318.5, 0.075]], "square", 0.28)
	_sfx["bump"] = _synth_notes([[196.0, 0.045], [140.0, 0.045]], "square", 0.3)
	_sfx["jump"] = _synth_sweep(260.0, 760.0, 0.16, 0.3, "square")
	_sfx["stomp"] = _synth_sweep(520.0, 140.0, 0.14, 0.35, "square")
	_sfx["die"] = _synth_notes([[494.0, 0.11], [440.0, 0.11], [392.0, 0.11], [349.0, 0.11], [311.0, 0.11], [262.0, 0.11], [196.0, 0.11]], "square", 0.28)
	_sfx["checkpoint"] = _synth_notes([[523.25, 0.08], [659.25, 0.08], [783.99, 0.08]], "square", 0.25)
	_sfx["win"] = _synth_notes([[523.25, 0.12], [659.25, 0.12], [783.99, 0.12], [1046.5, 0.12], [783.99, 0.12], [1046.5, 0.12]], "square", 0.26)

func _wave_sample(phase: float, wave_type: String) -> float:
	if wave_type == "square":
		return 1.0 if fposmod(phase, 1.0) < 0.5 else -1.0
	return sin(TAU * phase)

func _synth_notes(notes: Array, wave_type: String, vol: float) -> AudioStreamWAV:
	var buf := PackedByteArray()
	for note in notes:
		var freq: float = note[0]
		var n := int(SFX_RATE * float(note[1]))
		for i in n:
			var env := minf(1.0, (1.0 - float(i) / float(n)) * 3.0)
			var v := _wave_sample(float(i) / SFX_RATE * freq, wave_type) * env * vol
			buf.append_array(_s16_le(int(v * 32000.0)))
	return _make_wav(buf)

func _synth_sweep(f0: float, f1: float, dur: float, vol: float, wave_type: String) -> AudioStreamWAV:
	var buf := PackedByteArray()
	var n := int(SFX_RATE * dur)
	var phase := 0.0
	for i in n:
		var t := float(i) / float(n)
		var freq := lerpf(f0, f1, pow(t, 0.7))
		phase += freq / SFX_RATE
		var v := _wave_sample(phase, wave_type) * (1.0 - t) * vol
		buf.append_array(_s16_le(int(v * 32000.0)))
	return _make_wav(buf)

func _s16_le(v: int) -> PackedByteArray:
	var b := PackedByteArray()
	b.resize(2)
	b.encode_s16(0, clampi(v, -32767, 32767))
	return b

func _make_wav(data: PackedByteArray) -> AudioStreamWAV:
	var s := AudioStreamWAV.new()
	s.format = AudioStreamWAV.FORMAT_16_BITS
	s.mix_rate = SFX_RATE
	s.stereo = false
	s.data = data
	return s

# ---------- Web 桥接：与外层集成页 postMessage 通信 + 测试接口 ----------

func _init_web_bridge() -> void:
	_js_cb = JavaScriptBridge.create_callback(_on_js_command)
	var window := JavaScriptBridge.get_interface("window")
	if window != null:
		window.marioBridge = _js_cb
	_sync_web_state()

func _on_js_command(args: Array) -> void:
	if args.is_empty():
		return
	var cmd := str(args[0])
	if cmd == "restart":
		restart_game()
	elif cmd == "jump":
		if _player != null:
			_player.request_jump()
	elif cmd.begins_with("teleport:"):
		var parts := cmd.substr(9).split(",")
		if parts.size() == 2 and _player != null:
			_player.position = Vector2(float(parts[0]), float(parts[1]))
			_player.velocity = Vector2.ZERO
			_cam.position = _cam_target_pos()
			_cam.reset_smoothing()
			_sync_web_state()
	elif cmd == "focus":
		# 请求键盘焦点由外层处理
		pass

func _post_event(ev: String) -> void:
	if not OS.has_feature("web"):
		return
	var payload := JSON.stringify({
		"source": "mario-level1",
		"type": ev,
		"coins": coins,
		"lives": maxi(lives, 0),
		"time": snappedf(elapsed, 0.1),
		"stomps": _stomps,
	})
	JavaScriptBridge.eval("window.parent.postMessage(%s, window.location.origin);" % payload)

func _sync_web_state() -> void:
	if not OS.has_feature("web") or _player == null:
		return
	var state_str := game_state
	var js := "window.marioState = {coins:%d, lives:%d, state:\"%s\", playerState:\"%s\", x:%.1f, y:%.1f, camX:%.1f, stomps:%d, time:%.1f, fps:%d};" % [
		coins, maxi(lives, 0), state_str, _player.state,
		_player.position.x, _player.position.y, _cam.position.x, _stomps, elapsed,
		Engine.get_frames_per_second()
	]
	# 记录最近一只存活敌人的位置，便于自动化测试精确定位踩敌/碰敌
	var nearest_x := -1.0
	var nearest_y := 0.0
	var best_dist := 1e20
	for e in get_tree().get_nodes_in_group("enemies"):
		if e.alive:
			var d := absf(e.position.x - _player.position.x)
			if d < best_dist:
				best_dist = d
				nearest_x = e.position.x
				nearest_y = e.position.y
	js += "window.marioNearestEnemy = {x:%.1f, y:%.1f};" % [nearest_x, nearest_y]
	JavaScriptBridge.eval(js)

class_name MarioPlayer
extends CharacterBody2D
## 玩家角色（碰撞层 2，掩码 1：只与地形碰撞）。
## 具备重力、跳跃缓冲、土狼时间、可变跳高、顶砖块、踩敌弹跳、死亡与重生状态。

signal block_bumped(block: InteractiveBlock)

const GRAVITY := 1850.0
const MAX_FALL_SPEED := 950.0
const SPEED := 235.0
const JUMP_VELOCITY := -660.0
const JUMP_CUT := -230.0
const BOUNCE_VELOCITY := -480.0
const COYOTE_TIME := 0.1
const JUMP_BUFFER := 0.12

var state := "normal"  # normal / dead / won
var control_enabled := true
var touch_dir := 0           # 触屏方向（-1 / 0 / 1）
var touch_jump_held := false # 触屏跳跃键按住状态

var _coyote := 0.0
var _jump_buf := 0.0
var _jump_held := false
var _dead_timer := 0.0
var _win_timer := 0.0
var _sprite: AnimatedSprite2D
var _main: Node

func setup(main_ref: Node, pos: Vector2) -> void:
	_main = main_ref
	position = pos

func _ready() -> void:
	collision_layer = 2
	collision_mask = 1
	add_to_group("player")
	var shape := CollisionShape2D.new()
	var rect := RectangleShape2D.new()
	rect.size = Vector2(24, 38)
	shape.shape = rect
	shape.position = Vector2(0, 1)
	add_child(shape)

	_sprite = AnimatedSprite2D.new()
	var frames := SpriteFrames.new()
	frames.add_animation("idle")
	frames.add_frame("idle", preload("res://assets/sprites/player_idle.svg"))
	frames.add_animation("run")
	frames.set_animation_speed("run", 9.0)
	frames.add_frame("run", preload("res://assets/sprites/player_run1.svg"))
	frames.add_frame("run", preload("res://assets/sprites/player_run2.svg"))
	frames.add_animation("jump")
	frames.add_frame("jump", preload("res://assets/sprites/player_jump.svg"))
	frames.add_animation("dead")
	frames.add_frame("dead", preload("res://assets/sprites/player_dead.svg"))
	_sprite.frames = frames
	_sprite.play("idle")
	_sprite.position.y = -2.0
	add_child(_sprite)

func _input(event: InputEvent) -> void:
	# 事件驱动跳跃触发：避免在 _physics_process 中轮询 is_action_just_pressed
	# 因网页端渲染帧率与物理帧（60Hz）不同步导致漏跳、晚跳。
	if state != "normal" or not control_enabled:
		return
	if event is InputEventKey and event.pressed and not event.echo:
		var codes := [KEY_SPACE, KEY_W, KEY_UP, KEY_Z, KEY_J]
		if event.physical_keycode in codes or event.keycode in codes:
			request_jump()

func request_jump() -> void:
	if state == "normal" and control_enabled:
		_jump_buf = JUMP_BUFFER

func _physics_process(delta: float) -> void:
	if state == "dead":
		_dead_timer += delta
		velocity.y += GRAVITY * delta * 0.75
		position.y += velocity.y * delta
		return
	if state == "won":
		# 通关后自动向城堡门方向行走，镜头仍可跟随
		_win_timer += delta
		velocity.y += GRAVITY * delta
		if _win_timer > 0.5 and _win_timer < 2.2:
			velocity.x = 110.0
			_sprite.flip_h = false
			_sprite.play("run")
		else:
			velocity.x = 0.0
			_sprite.play("idle")
		move_and_slide()
		return

	# 正常游玩：输入方向（键盘 + 触屏）
	var axis := 0.0
	if control_enabled:
		axis = Input.get_axis("move_left", "move_right")
		if touch_dir != 0:
			axis = float(touch_dir)
	var target_vx := axis * SPEED
	velocity.x = move_toward(velocity.x, target_vx, 2200.0 * delta)
	if absf(axis) < 0.01:
		velocity.x = move_toward(velocity.x, 0.0, 2600.0 * delta)

	velocity.y = minf(velocity.y + GRAVITY * delta, MAX_FALL_SPEED)

	if is_on_floor():
		_coyote = COYOTE_TIME
	else:
		_coyote = maxf(0.0, _coyote - delta)

	# 跳跃缓冲由 request_jump()（键盘 _input / 触屏按钮）写入，这里只做倒计时衰减
	_jump_buf = maxf(0.0, _jump_buf - delta)

	if _jump_buf > 0.0 and _coyote > 0.0:
		velocity.y = JUMP_VELOCITY
		_jump_buf = 0.0
		_coyote = 0.0
		if _main:
			_main.play_sfx("jump")

	var holding := false
	if control_enabled:
		holding = Input.is_action_pressed("jump") or _any_jump_key_held() or touch_jump_held
	if not holding and velocity.y < JUMP_CUT:
		velocity.y = move_toward(velocity.y, JUMP_CUT, 2400.0 * delta)

	move_and_slide()

	# 顶块检测：Godot 坐标 y 向下为正，向上撞到天花板时法线朝向下（normal.y > 0.5）
	for i in get_slide_collision_count():
		var col := get_slide_collision(i)
		var collider := col.get_collider()
		if collider != null and collider.is_in_group("blocks") and col.get_normal().y > 0.5:
			if collider.has_method("bump_from_below"):
				collider.bump_from_below()

	if velocity.x != 0.0:
		_sprite.flip_h = velocity.x < 0.0
	if not is_on_floor():
		_sprite.play("jump")
	elif absf(velocity.x) > 12.0:
		_sprite.play("run")
	else:
		_sprite.play("idle")

	if position.y > 720.0:
		die("fall")

func _any_jump_key_held() -> bool:
	for k in [KEY_SPACE, KEY_W, KEY_UP, KEY_Z, KEY_J]:
		if Input.is_physical_key_pressed(k):
			return true
	return false

func die(reason: String = "enemy") -> void:
	if state != "normal":
		return
	state = "dead"
	_dead_timer = 0.0
	velocity = Vector2(0, -520.0)
	_sprite.play("dead")
	if _main:
		_main.on_player_died(reason)

func bounce() -> void:
	velocity.y = BOUNCE_VELOCITY
	_jump_buf = 0.0

func start_win_sequence() -> void:
	if state == "won":
		return
	state = "won"
	_win_timer = 0.0
	velocity = Vector2.ZERO

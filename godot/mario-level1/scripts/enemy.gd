class_name PatrolEnemy
extends CharacterBody2D
## 栗子怪风格的巡逻敌人（碰撞层 4）。左右巡逻，遇墙转向，掉坑自行销毁。
## 通过子 Area2D 检测与玩家重叠，交回 main 统一判定踩扁或玩家受伤。

const GRAVITY := 1850.0
const SPEED := 72.0

var alive := true
var dir := -1
var active := false  # 镜头靠近后才激活，减少首屏外的物理开销

var _sprite: AnimatedSprite2D
var _anim_t := 0.0
var _main: Node

func _ready() -> void:
	collision_layer = 4
	collision_mask = 1
	add_to_group("enemies")
	var shape := CollisionShape2D.new()
	var rect := RectangleShape2D.new()
	rect.size = Vector2(26, 26)
	shape.shape = rect
	add_child(shape)

	_sprite = AnimatedSprite2D.new()
	var frames := SpriteFrames.new()
	frames.add_animation("walk")
	frames.set_animation_speed("walk", 5.0)
	frames.add_frame("walk", preload("res://assets/sprites/enemy_0.svg"))
	frames.add_frame("walk", preload("res://assets/sprites/enemy_1.svg"))
	frames.add_animation("squashed")
	frames.add_frame("squashed", preload("res://assets/sprites/enemy_squashed.svg"))
	_sprite.frames = frames
	_sprite.play("walk")
	_sprite.position.y = 3.0
	add_child(_sprite)

	# 与玩家的重叠判定由 main.gd 每帧统一矩形检测（比 body_entered 更稳定，避免瞬移/时序漏检）

func _physics_process(delta: float) -> void:
	if not alive:
		return
	if not active:
		return
	velocity.y += GRAVITY * delta
	velocity.x = dir * SPEED
	move_and_slide()
	if is_on_wall():
		dir = -dir
		sprite_flip()
	if position.y > 700.0:
		queue_free()

func _process(delta: float) -> void:
	if alive:
		_anim_t += delta
		_sprite.flip_h = dir > 0

func sprite_flip() -> void:
	_sprite.flip_h = dir > 0

func stomp() -> void:
	if not alive:
		return
	alive = false
	velocity = Vector2.ZERO
	_sprite.animation = "squashed"
	_sprite.stop()
	set_deferred("collision_layer", 0)
	var tw := create_tween()
	tw.tween_interval(0.35)
	tw.tween_callback(queue_free)

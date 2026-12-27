class_name LevelCoin
extends Area2D
## 场景中的可收集金币（碰撞层 8，只检测玩家层 2）。

signal collected(coin: LevelCoin)

const FRAMES: Array = [
	preload("res://assets/sprites/coin_0.svg"),
	preload("res://assets/sprites/coin_1.svg"),
	preload("res://assets/sprites/coin_2.svg"),
	preload("res://assets/sprites/coin_1.svg"),
]

var _sprite: AnimatedSprite2D
var _t := 0.0
var _taken := false

func _ready() -> void:
	collision_layer = 8
	collision_mask = 2
	var shape := CollisionShape2D.new()
	var rect := RectangleShape2D.new()
	rect.size = Vector2(26, 28)
	shape.shape = rect
	add_child(shape)

	_sprite = AnimatedSprite2D.new()
	var frames := SpriteFrames.new()
	frames.add_animation("spin")
	frames.set_animation_speed("spin", 7.0)
	for tex in FRAMES:
		frames.add_frame("spin", tex)
	_sprite.frames = frames
	_sprite.play("spin")
	_t = randf() * 4.0
	add_child(_sprite)
	body_entered.connect(_on_body_entered)

func _process(delta: float) -> void:
	_t += delta
	_sprite.position.y = sin(_t * 3.2) * 3.0

func _on_body_entered(body: Node2D) -> void:
	if _taken or not body.is_in_group("player"):
		return
	_taken = true
	collected.emit(self)
	queue_free()

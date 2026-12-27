class_name GoalFlagpole
extends Area2D
## 终点旗杆触发区：玩家触碰后发出 reached 信号（碰撞层 8，掩码 2）。

signal reached

var _cloth: Sprite2D
var _triggered := false
var _slide_t := -1.0

func _ready() -> void:
	collision_layer = 8
	collision_mask = 2
	_cloth = Sprite2D.new()
	_cloth.texture = preload("res://assets/sprites/flag_cloth.svg")
	_cloth.position = Vector2(17, -340)
	add_child(_cloth)

	var shape := CollisionShape2D.new()
	var rect := RectangleShape2D.new()
	rect.size = Vector2(28, 384)
	shape.shape = rect
	shape.position = Vector2(0, -192)
	add_child(shape)
	body_entered.connect(_on_body_entered)

func _process(delta: float) -> void:
	if _slide_t >= 0.0:
		_slide_t += delta
		if _cloth.position.y < -40.0:
			_cloth.position.y = minf(-40.0, _cloth.position.y + 280.0 * delta)

func _on_body_entered(body: Node2D) -> void:
	if _triggered or not body.is_in_group("player"):
		return
	_triggered = true
	_slide_t = 0.0
	reached.emit()

func _draw() -> void:
	draw_rect(Rect2(-3, -384, 6, 384), Color("#1c7c34"))
	draw_rect(Rect2(-1, -384, 2, 384), Color("#9ef29a"))
	draw_circle(Vector2(0, -384), 10, Color("#2fa33c"))
	draw_circle(Vector2(0, -384), 10, Color("#0e4619"), false, 2.0)
	draw_rect(Rect2(-20, -32, 40, 32), Color("#bd4d2b"))
	draw_rect(Rect2(-20, -32, 40, 32), Color("#6e2411"), false, 3.0)

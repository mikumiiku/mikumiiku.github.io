class_name CheckpointFlag
extends Area2D
## 中途检查点：玩家触碰后更新重生位置并变绿提示。

signal activated(pos: Vector2)

var reached := false
var spawn_pos := Vector2.ZERO

func setup(pos: Vector2) -> void:
	position = pos
	spawn_pos = Vector2(pos.x, 416 - 32)

func _ready() -> void:
	collision_layer = 8
	collision_mask = 2
	var shape := CollisionShape2D.new()
	var rect := RectangleShape2D.new()
	rect.size = Vector2(32, 90)
	shape.shape = rect
	shape.position = Vector2(0, -45)
	add_child(shape)
	body_entered.connect(_on_body_entered)
	queue_redraw()

func _on_body_entered(body: Node2D) -> void:
	if reached or not body.is_in_group("player"):
		return
	reached = true
	queue_redraw()
	activated.emit(spawn_pos)

func _draw() -> void:
	draw_rect(Rect2(-2, -84, 4, 84), Color("#4a4a4a"))
	var c := Color("#4cd964") if reached else Color("#f2b632")
	draw_colored_polygon(PackedVector2Array([Vector2(2, -82), Vector2(28, -72), Vector2(2, -62)]), c)
	draw_rect(Rect2(-8, -4, 16, 4), Color("#4a4a4a"))

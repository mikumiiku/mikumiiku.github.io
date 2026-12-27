class_name InteractiveBlock
extends StaticBody2D
## 砖块 / 问号块 / 实心阶梯块（碰撞层 1：地形）。
## 玩家从下方顶到问号块时产出一枚金币并变为已使用块；砖块给出顶跳反馈。

signal block_coin_spawned(pos: Vector2)

var kind := "brick"
var used := false
var bump_cd := 0.0

var _sprite: Sprite2D
var _base_y := 0.0
var _bump_t := -1.0

const TEX := {
	"brick": preload("res://assets/sprites/tile_brick.svg"),
	"question": preload("res://assets/sprites/tile_question.svg"),
	"used": preload("res://assets/sprites/tile_used.svg"),
}

func setup(p_kind: String, pos: Vector2) -> void:
	kind = p_kind
	position = pos

func _ready() -> void:
	collision_layer = 1
	collision_mask = 0
	add_to_group("blocks")
	var shape := CollisionShape2D.new()
	var rect := RectangleShape2D.new()
	rect.size = Vector2(32, 32)
	shape.shape = rect
	add_child(shape)

	_sprite = Sprite2D.new()
	_sprite.texture = TEX.get(kind, TEX["brick"])
	if kind == "solid":
		_sprite.texture = TEX["brick"]
	# 阶梯实心块使用问号块的边框结构不好看，单独给阶梯用砖块贴图即可。
	if kind == "solid":
		_sprite.texture = TEX["brick"]
	add_child(_sprite)
	_base_y = position.y

func _process(delta: float) -> void:
	if bump_cd > 0.0:
		bump_cd -= delta
	if _bump_t >= 0.0:
		_bump_t += delta
		var dur := 0.16
		if _bump_t >= dur:
			_sprite.position.y = 0.0
			_bump_t = -1.0
		else:
			_sprite.position.y = -sin(_bump_t / dur * PI) * 7.0

func bump_from_below() -> void:
	if bump_cd > 0.0 or kind == "solid":
		return
	bump_cd = 0.18
	_bump_t = 0.0
	if kind == "question" and not used:
		used = true
		_sprite.texture = TEX["used"]
		block_coin_spawned.emit(position + Vector2(0, -28))

func is_solid_block() -> bool:
	return kind == "solid"

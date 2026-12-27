extends Node2D
## 背景装饰：远山、灌木与云朵（跟随关卡长度绘制，纯 _draw 一次完成）。

var level_length := 12000.0

func _draw() -> void:
	# 远山（视差由固定偏移实现）
	for i in range(0, int(level_length) + 1200, 520):
		var bx := float(i)
		draw_colored_polygon(PackedVector2Array([Vector2(bx, 416), Vector2(bx + 120, 250), Vector2(bx + 240, 416)]), Color("#7ec86b"))
		draw_colored_polygon(PackedVector2Array([Vector2(bx + 110, 416), Vector2(bx + 235, 290), Vector2(bx + 360, 416)]), Color("#63b356"))
		# 云朵
		var cx := bx + 90.0
		var cy := 86.0 + float((i / 520) % 3) * 26.0
		draw_circle(Vector2(cx, cy), 22, Color(1, 1, 1, 0.88))
		draw_circle(Vector2(cx + 22, cy - 8), 26, Color(1, 1, 1, 0.88))
		draw_circle(Vector2(cx + 48, cy + 2), 20, Color(1, 1, 1, 0.88))
		# 地面灌木
		var sx := bx + 300.0
		draw_circle(Vector2(sx, 406), 18, Color("#45a83e"))
		draw_circle(Vector2(sx + 20, 400), 24, Color("#45a83e"))
		draw_circle(Vector2(sx + 42, 406), 18, Color("#45a83e"))

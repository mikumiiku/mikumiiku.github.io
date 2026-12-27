class_name GameHUD
extends CanvasLayer
## 游戏内 HUD：经典英文短词（内置字体，零外部字体文件）、提示、结算面板与触屏虚拟按键。
## 外层网页入口页保留中文说明，游戏画布内采用原作风格短词显示，避免 Web 导出缺中文字形问题。

signal restart_requested
signal touch_dir_changed(dir: int)
signal touch_jump_pressed
signal touch_jump_released

var _coins_label: Label
var _lives_label: Label
var _time_label: Label
var _toast_label: Label
var _toast_timer := 0.0
var _panel: PanelContainer
var _panel_title: Label
var _panel_body: Label
var _touch_root: Control
var _left_held := false
var _right_held := false

func _ready() -> void:
	layer = 10
	var root := Control.new()
	root.position = Vector2.ZERO
	root.size = Vector2(960, 540)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)

	# 顶部状态条（直角、半透明）
	var bar := PanelContainer.new()
	bar.position = Vector2(12, 10)
	bar.size = Vector2(936, 44)
	bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bar.add_theme_stylebox_override("panel", _box_style(Color(0.06, 0.12, 0.18, 0.55), 6))
	root.add_child(bar)

	var hbox := HBoxContainer.new()
	hbox.add_theme_constant_override("separation", 42)
	hbox.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bar.add_child(hbox)

	_coins_label = _make_label("COINS 00", 22)
	_lives_label = _make_label("LIVES 5", 22)
	_time_label = _make_label("TIME 00:00", 22)
	hbox.add_child(_coins_label)
	hbox.add_child(_lives_label)
	hbox.add_child(_time_label)

	# 临时提示
	_toast_label = _make_label("", 22)
	_toast_label.position = Vector2(280, 66)
	_toast_label.size = Vector2(400, 36)
	_toast_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_toast_label.visible = false
	root.add_child(_toast_label)

	# 通关 / 结束结算面板（固定虚拟坐标居中）
	_panel = PanelContainer.new()
	_panel.position = Vector2(270, 150)
	_panel.size = Vector2(420, 240)
	_panel.add_theme_stylebox_override("panel", _box_style(Color(0.98, 0.97, 0.93, 0.96), 16, Color("#1b2a22")))
	_panel.visible = false
	root.add_child(_panel)

	var vb := VBoxContainer.new()
	vb.alignment = BoxContainer.ALIGNMENT_CENTER
	vb.add_theme_constant_override("separation", 14)
	_panel.add_child(vb)

	_panel_title = _make_label("COURSE CLEAR!", 32, Color("#1b2a22"))
	_panel_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	vb.add_child(_panel_title)

	_panel_body = _make_label("", 20, Color("#33463b"))
	_panel_body.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	vb.add_child(_panel_body)

	var btn := Button.new()
	btn.text = "PLAY AGAIN"
	btn.custom_minimum_size = Vector2(190, 46)
	btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	btn.focus_mode = Control.FOCUS_NONE
	btn.add_theme_font_size_override("font_size", 22)
	btn.add_theme_color_override("font_color", Color("#ffffff"))
	btn.add_theme_stylebox_override("normal", _box_style(Color("#2a679c")))
	btn.add_theme_stylebox_override("hover", _box_style(Color("#235a89")))
	btn.add_theme_stylebox_override("pressed", _box_style(Color("#1d4b73")))
	btn.pressed.connect(func(): restart_requested.emit())
	vb.add_child(btn)

	var hint := _make_label("Press Enter / R", 15, Color("#5b6b60"))
	hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	vb.add_child(hint)

	_build_touch_buttons(root)

func _build_touch_buttons(root: Control) -> void:
	_touch_root = Control.new()
	_touch_root.position = Vector2.ZERO
	_touch_root.size = Vector2(960, 540)
	_touch_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(_touch_root)
	_touch_root.visible = DisplayServer.is_touchscreen_available()

	var left_btn := _make_touch_btn("<", Vector2(28, 428))
	_wire_touch_dir(left_btn, true)
	var right_btn := _make_touch_btn(">", Vector2(116, 428))
	_wire_touch_dir(right_btn, false)
	_touch_root.add_child(left_btn)
	_touch_root.add_child(right_btn)

	var jump_btn := _make_touch_btn("JUMP", Vector2(836, 428))
	jump_btn.button_down.connect(func(): touch_jump_pressed.emit())
	jump_btn.button_up.connect(func(): touch_jump_released.emit())
	_touch_root.add_child(jump_btn)

func _make_touch_btn(text: String, pos: Vector2) -> Button:
	var b := Button.new()
	b.text = text
	b.focus_mode = Control.FOCUS_NONE
	b.size = Vector2(80, 84)
	b.position = pos
	b.add_theme_font_size_override("font_size", 26)
	b.modulate = Color(1, 1, 1, 0.85)
	b.add_theme_stylebox_override("normal", _box_style(Color(0.08, 0.14, 0.2, 0.55)))
	b.add_theme_stylebox_override("pressed", _box_style(Color(0.16, 0.4, 0.6, 0.8)))
	b.add_theme_color_override("font_color", Color("#ffffff"))
	return b

func _wire_touch_dir(btn: Button, is_left: bool) -> void:
	btn.button_down.connect(func():
		if is_left:
			_left_held = true
		else:
			_right_held = true
		_emit_touch_dir()
	)
	btn.button_up.connect(func():
		if is_left:
			_left_held = false
		else:
			_right_held = false
		_emit_touch_dir()
	)

func _emit_touch_dir() -> void:
	var d := 0
	if _left_held:
		d -= 1
	if _right_held:
		d += 1
	touch_dir_changed.emit(d)

func update_stats(coins: int, lives: int, seconds: float) -> void:
	_coins_label.text = "COINS %02d" % coins
	_lives_label.text = "LIVES %d" % maxi(lives, 0)
	var s := int(seconds)
	_time_label.text = "TIME %02d:%02d" % [s / 60, s % 60]

func show_toast(text: String, duration: float = 1.6) -> void:
	_toast_label.text = text
	_toast_label.visible = true
	_toast_timer = duration

func show_result(is_win: bool, coins: int, seconds: float, lives: int) -> void:
	_panel_title.text = "COURSE CLEAR!" if is_win else "GAME OVER"
	_panel_title.add_theme_color_override("font_color", Color("#1f6b3b") if is_win else Color("#9b3327"))
	var s := int(seconds)
	_panel_body.text = "COINS: %d   TIME: %02d:%02d\nLIVES LEFT: %d" % [coins, s / 60, s % 60, maxi(lives, 0)]
	_panel.visible = true

func hide_result() -> void:
	_panel.visible = false

func _process(delta: float) -> void:
	if _toast_timer > 0.0:
		_toast_timer -= delta
		if _toast_timer <= 0.0:
			_toast_label.visible = false

func _make_label(text: String, font_size: int, color: Color = Color("#ffffff")) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", font_size)
	l.add_theme_color_override("font_color", color)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l

func _box_style(bg: Color, pad: int = 12, border_color: Color = Color.TRANSPARENT) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.corner_radius_top_left = 0
	sb.corner_radius_top_right = 0
	sb.corner_radius_bottom_left = 0
	sb.corner_radius_bottom_right = 0
	sb.content_margin_left = pad
	sb.content_margin_right = pad
	sb.content_margin_top = pad
	sb.content_margin_bottom = pad
	if border_color.a > 0.0:
		sb.border_color = border_color
		sb.border_width_left = 3
		sb.border_width_right = 3
		sb.border_width_top = 3
		sb.border_width_bottom = 3
	return sb

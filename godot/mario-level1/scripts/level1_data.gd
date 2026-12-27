class_name Level1Data
extends RefCounted
## 第一关关卡布局数据（纯数据，与节点实现解耦，方便后续新增关卡文件）。
## 坐标单位：格索引 g 对应世界像素 x = g * CELL。地面顶面固定为 GROUND_Y。

const CELL := 32
const GROUND_Y := 416
const GROUND_DEPTH := 200

static func build() -> Dictionary:
	# 所有坑洞宽度为 2～3 格（64～96px），低于满跳水平距离（约 167px），保证起跳容差充足
	var ground_ranges := [
		[0, 24], [26, 58], [61, 104], [107, 148],
		[151, 196], [199, 238], [241, 286], [289, 330], [333, 365],
	]
	var ground: Array = []
	for r in ground_ranges:
		ground.append({"x": float(r[0] * CELL), "w": int(r[1] - r[0])})

	var blocks: Array = []
	# 辅助函数：在离地 height_cells 格高度放置一组块（kind: "brick" 或 "question"）
	_add_row(blocks, 18, 3, ["question", "brick", "question", "brick"])
	_add_row(blocks, 32, 3, ["brick", "question", "brick"])
	_add_row(blocks, 44, 3, ["question", "brick", "question", "question"])
	# 高空奖励块（从下方浮台跳上去才能顶到）
	_add_row(blocks, 19, 6, ["question"])
	_add_row(blocks, 47, 6, ["question", "brick", "question"])

	# 区域 B：管道上方与走廊砖块（置于 5 格高，保证站管道上时顶部净空充足）
	_add_row(blocks, 68, 5, ["question", "brick"])
	_add_row(blocks, 75, 5, ["brick", "question"])
	_add_row(blocks, 92, 3, ["question", "brick", "question", "brick"])
	# 区域 C：高空栈道（架在坑洞上方，走上面更安全、奖励更多）
	for g in range(112, 128):
		var kind := "question" if (g - 112) % 4 == 0 else "brick"
		blocks.append({"gx": g, "cells": 3, "kind": kind})
	# 高空栈道上方第二层的奖励块
	_add_row(blocks, 116, 6, ["question", "brick", "question"])
	_add_row(blocks, 121, 6, ["question"])
	# 跨坑浮空块
	_add_row(blocks, 149, 3, ["brick"])
	_add_row(blocks, 150, 3, ["brick"])
	_add_row(blocks, 156, 3, ["question", "question", "brick"])
	_add_row(blocks, 172, 3, ["brick", "question", "brick", "brick"])
	# 区域 D：混合走廊与跨坑桥
	_add_row(blocks, 204, 3, ["question", "brick", "question"])
	_add_row(blocks, 228, 3, ["brick", "question", "question", "brick"])
	_add_row(blocks, 239, 3, ["brick", "brick", "question"])
	_add_row(blocks, 250, 3, ["question", "brick", "brick", "question"])
	_add_row(blocks, 252, 6, ["question"])
	_add_row(blocks, 296, 3, ["brick", "question", "question", "brick", "question"])
	_add_row(blocks, 310, 3, ["question", "brick", "question"])
	# 阶梯（step_x 起每列高度递增或递减，实心堆叠）
	_add_stairs(blocks, 134, [1, 2, 3, 4])
	_add_stairs(blocks, 140, [4, 3, 2, 1])
	_add_stairs(blocks, 216, [1, 2, 3])
	_add_stairs(blocks, 320, [1, 2, 3, 4, 5, 6])
	_add_stairs(blocks, 335, [1, 2, 3, 4, 5, 6, 7, 8])

	# 所有需跨越障碍高度不超过 3 格（96px），低于玩家最大跳跃高度（约 118px），确保可通行
	var pipes := [
		{"gx": 66, "h": 2}, {"gx": 73, "h": 3}, {"gx": 80, "h": 2}, {"gx": 87, "h": 3},
		{"gx": 222, "h": 2}, {"gx": 262, "h": 3}, {"gx": 304, "h": 2},
	]

	var coins: Array = []
	# 平台上方一排金币
	for g in range(112, 128):
		if g % 2 == 0:
			coins.append(Vector2((g + 0.5) * CELL, GROUND_Y - 3 * CELL - 28))
	# 空中弧线与走廊金币
	_add_coin_arc(coins, 22, 2, 6, 5)
	_add_coin_arc(coins, 41, 2, 6, 4)
	_add_coin_arc(coins, 56, 2, 7, 5)
	_add_coin_arc(coins, 58, 5, 3, 5)
	_add_coin_arc(coins, 77, 2, 7, 5)
	_add_coin_arc(coins, 102, 2, 6, 5)
	_add_coin_arc(coins, 133, 5, 4, 4)
	_add_coin_arc(coins, 138, 6, 4, 4)
	_add_coin_arc(coins, 146, 4, 6, 6)
	_add_coin_arc(coins, 165, 2, 7, 5)
	_add_coin_arc(coins, 194, 2, 6, 5)
	_add_coin_arc(coins, 207, 2, 5, 5)
	_add_coin_arc(coins, 236, 4, 7, 6)
	_add_coin_arc(coins, 255, 2, 6, 5)
	_add_coin_arc(coins, 284, 2, 6, 5)
	_add_coin_arc(coins, 315, 2, 5, 5)
	for gx in [35, 36, 37, 62, 63, 76, 77, 78, 166, 167, 168, 212, 213]:
		coins.append(Vector2((gx + 0.5) * CELL, GROUND_Y - 26))

	var enemy_positions := [
		12, 36, 40, 50, 63, 77, 83, 91, 98, 111, 120, 130,
		155, 162, 168, 178, 184, 190, 203, 210, 226, 233, 245, 255, 265, 276,
		292, 298, 307, 313, 324, 345, 348,
	]
	var enemies: Array = []
	for gx in enemy_positions:
		enemies.append(Vector2((gx + 0.5) * CELL, GROUND_Y - 16))

	return {
		"ground": ground,
		"blocks": blocks,
		"pipes": pipes,
		"coins": coins,
		"enemies": enemies,
		"checkpoints": [112.5 * CELL, 215.5 * CELL],
		"spawn": Vector2(4.5 * CELL, GROUND_Y - 32),
		"flag_x": 352.5 * CELL,
		"castle_x": 357.0 * CELL,
		"length": 365.0 * CELL,
	}

static func _add_row(blocks: Array, gx_start: int, height_cells: int, kinds: Array) -> void:
	for i in kinds.size():
		blocks.append({"gx": gx_start + i, "cells": height_cells, "kind": kinds[i]})

static func _add_stairs(blocks: Array, gx_start: int, heights: Array) -> void:
	for i in heights.size():
		for h in range(1, heights[i] + 1):
			blocks.append({"gx": gx_start + i, "cells": h, "kind": "solid"})

static func _add_coin_arc(coins: Array, gx_start: int, base_cells: int, count: int, peak_add: int) -> void:
	# peak_add 用于把中段金币抬高一格，形成跳跃弧线；参数值取 5 代表中段抬 1 格，取 6 抬 2 格。
	var lift := 1 if peak_add <= 5 else 2
	for i in count:
		var t := float(i) / maxf(1.0, float(count - 1))
		var cells := base_cells + (1 if (i > 0 and i < count - 1 and t > 0.25 and t < 0.8 and lift == 1) or (i % 3 == 1 and lift == 2) else 0)
		coins.append(Vector2((gx_start + i + 0.5) * CELL, GROUND_Y - cells * CELL - 24))

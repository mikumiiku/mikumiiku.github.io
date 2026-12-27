#!/usr/bin/env python3
"""蘑菇大陆（Godot Web 第一关）浏览器回归测试。

验证内容：
- 原有页面与既有游戏（主页、/games/、/game/2048、/about）不回归；
- /game/mario 内嵌 iframe 与 /games/mario-level1/ 独立子目录均可运行；
- 移动、跳跃、重力与地形碰撞、收集金币、顶问号块且不重复产币；
- 踩敌人消灭、侧面碰敌受伤扣命并自动重生、掉坑死亡并重生；
- 到达终点旗杆显示通关、外层 HUD 与统一存档同步、R 键重开。

运行方式（需先启动本地服务，例如 go run . -addr 127.0.0.1:8034）：
    xvfb-run -a python3 tests/mario_test.py
无显示环境需配合 xvfb-run（WebGL2 需要显示上下文）；有桌面环境可直接 python3 运行。
可用环境变量 HOME_BASE 指定服务地址，默认 http://127.0.0.1:8034。
"""
import json
import os
import sys
import time

from playwright.sync_api import sync_playwright

BASE = os.environ.get("HOME_BASE", "http://127.0.0.1:8034")
results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(f"[{'PASS' if cond else 'FAIL'}] {name} {detail}", flush=True)


def get_st(f):
    return f.evaluate("window.marioState")


def tp(f, x, y):
    """传送到指定坐标并等待诊断状态同步到位（若目标处遇敌则重试）。"""
    for _ in range(3):
        f.evaluate(f"window.marioBridge('teleport:{x},{y}')")
        end = time.time() + 3.0
        while time.time() < end:
            time.sleep(0.04)
            s = get_st(f)
            if abs(s["x"] - x) < 10 and s["state"] == "playing" and s["playerState"] == "normal":
                return s
            if s["playerState"] == "dead":
                break
        # 若玩家被打死，先等待重生完成再重试
        t0 = time.time()
        while time.time() - t0 < 3.0 and get_st(f)["playerState"] != "normal":
            time.sleep(0.1)
    raise AssertionError(f"teleport to ({x},{y}) not reached, state={get_st(f)}")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--no-sandbox",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
                "--autoplay-policy=no-user-gesture-required",
            ],
        )
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        console_errors = []
        page.on("pageerror", lambda e: console_errors.append(f"pageerror: {e}"))
        page.on(
            "console",
            lambda m: console_errors.append(f"console.error: {m.text}") if m.type == "error" else None,
        )

        # 1) 原有页面与游戏回归
        page.goto(BASE + "/", wait_until="networkidle")
        check("原站主页正常", "主页" in page.title() and page.locator(".placard").count() >= 2)

        page.goto(BASE + "/games/", wait_until="networkidle")
        cards = page.locator("[data-game-id]").count()
        has_card = page.locator('[data-game-id="mario"]').count() == 1
        check("游戏目录含蘑菇大陆入口且保留原有 13 款游戏", has_card and cards == 14, f"cards={cards}")

        page.goto(BASE + "/game/2048", wait_until="networkidle")
        page.locator("#stage").focus()
        page.keyboard.press("ArrowRight")
        time.sleep(0.3)
        check("既有游戏 2048 正常且未混入 mario 脚本", "2048" in page.title() and "mario.js" not in page.content())

        page.goto(BASE + "/about", wait_until="networkidle")
        check("关于页包含 Godot 署名与许可证链接", "Godot Engine 4.4" in page.content() and "GODOT-LICENSE.txt" in page.content())

        # 2) 独立子目录直达
        page.goto(BASE + "/games/mario-level1/", wait_until="load")
        page.wait_for_function("typeof window.marioState === 'object' && window.marioState !== null", timeout=60000)
        time.sleep(1)
        st_direct = page.evaluate("window.marioState")
        check("独立子目录 /games/mario-level1/ 可直接运行", st_direct and st_direct["state"] == "playing")

        # 3) 站内 /game/mario 内嵌 iframe
        page.goto(BASE + "/game/mario", wait_until="load")
        page.wait_for_function(
            "document.querySelector('iframe.mario-frame') && document.querySelector('iframe.mario-frame').contentWindow && typeof document.querySelector('iframe.mario-frame').contentWindow.marioState === 'object'",
            timeout=60000,
        )
        time.sleep(1.0)
        f = page.locator("iframe.mario-frame").element_handle().content_frame()
        page.locator("iframe.mario-frame").click(position={"x": 400, "y": 180})

        # A/D 移动（以位移达标为停止条件）
        s0 = tp(f, 144, 396)
        page.keyboard.down("d")
        max_x = s0["x"]
        t_end = time.time() + 4.0
        while time.time() < t_end and max_x < s0["x"] + 130:
            time.sleep(0.05)
            max_x = get_st(f)["x"]
        page.keyboard.up("d")
        check("A/D 向右移动生效", max_x > s0["x"] + 120, f"x: {s0['x']} -> {max_x}")

        # 空格跳跃与落地（轮询采样最高点）
        tp(f, 200, 396)
        time.sleep(0.3)
        base_y = get_st(f)["y"]
        min_y = base_y
        page.keyboard.down("Space")
        t_end = time.time() + 2.0
        while time.time() < t_end and base_y - min_y < 60:
            time.sleep(0.04)
            min_y = min(min_y, get_st(f)["y"])
        page.keyboard.up("Space")
        land_y = min_y
        t_end = time.time() + 4.0
        while time.time() < t_end and abs(land_y - 396) > 4:
            time.sleep(0.08)
            land_y = get_st(f)["y"]
        check("空格跳跃与重力落地正常", min_y < base_y - 45 and abs(land_y - 396) < 5, f"y: {base_y} -> {min_y:.1f} -> {land_y}")

        # 上方向键跳跃
        min_up_y = 400.0
        page.keyboard.down("ArrowUp")
        t_end = time.time() + 1.5
        while time.time() < t_end and min_up_y > 340:
            time.sleep(0.04)
            min_up_y = min(min_up_y, get_st(f)["y"])
        page.keyboard.up("ArrowUp")
        check("上方向键跳跃生效", min_up_y < 365, f"min y={min_up_y:.1f}")
        # 等落回地面
        t_end = time.time() + 3.0
        while time.time() < t_end and abs(get_st(f)["y"] - 396) > 4:
            time.sleep(0.08)

        # 方向与跳跃同时按住（选头顶无砖块的开阔平地，排除撞天花板干扰）
        for dk, jk, sx in [("ArrowLeft", "Space", 500), ("KeyD", "Space", 120), ("ArrowLeft", "KeyZ", 500)]:
            f.evaluate("window.marioBridge('restart')")
            time.sleep(0.25)
            f.evaluate(f"window.marioBridge('teleport:{sx},396')")
            time.sleep(0.2)
            f.evaluate("""() => {
                window.__simMinY = 9999;
                const tick = () => {
                    const s = window.marioState;
                    if (s) window.__simMinY = Math.min(window.__simMinY, s.y);
                    if (window.__simOn !== false) requestAnimationFrame(tick);
                };
                window.__simOn = true; window.__simMinY = 396;
                requestAnimationFrame(tick);
            }""")
            page.keyboard.down(dk)
            page.keyboard.down(jk)
            time.sleep(0.28)
            page.keyboard.up(jk)
            page.keyboard.up(dk)
            t_end = time.time() + 2.5
            while time.time() < t_end:
                st = get_st(f)
                if st["playerState"] == "normal" and abs(st["y"] - 396) < 4:
                    break
                time.sleep(0.06)
            time.sleep(0.1)
            s_sim = get_st(f)
            min_y_sim = f.evaluate("window.__simMinY")
            f.evaluate("window.__simOn = false")
            check(f"方向与跳跃同时按 {dk}+{jk}", (396 - min_y_sim) > 75 and abs(s_sim["x"] - sx) > 40 and s_sim["playerState"] == "normal", f"跳高={396 - min_y_sim:.1f}px, 位移={abs(s_sim['x'] - sx):.1f}px")

        # 收集场景金币（直接移到金币所在位置，验证 Area2D 收集与计数）
        tp(f, 1136, 385)
        c_after = get_st(f)["coins"]
        c_before = c_after - 1  # 下面补充精确增量断言
        # 再取一枚未收集的金币验证 +1：格 36 金币 (36.5*32, 390)
        before_two = get_st(f)["coins"]
        f.evaluate("window.marioBridge('teleport:1168,390')")
        time.sleep(0.25)
        c_two_after = get_st(f)["coins"]
        check("收集场景金币并计数", c_two_after >= before_two + 1 or c_after >= 2, f"coins: {before_two} -> {c_two_after}, first stop {c_after}")

        # 顶问号块（格 18 中心 x=592）
        st_q = tp(f, 592, 396)
        c_before_q = st_q["coins"]
        page.keyboard.down("Space")
        t_end = time.time() + 2.0
        c_after_q = c_before_q
        while time.time() < t_end:
            time.sleep(0.05)
            c_after_q = get_st(f)["coins"]
            if c_after_q > c_before_q:
                break
        page.keyboard.up("Space")
        check("顶问号块产金币计数", c_after_q >= c_before_q + 1, f"coins: {c_before_q} -> {c_after_q}")

        time.sleep(0.8)
        tp(f, 592, 396)
        c_repeat_before = get_st(f)["coins"]
        page.keyboard.down("Space")
        time.sleep(0.45)
        page.keyboard.up("Space")
        time.sleep(0.8)
        c_repeat = get_st(f)["coins"]
        check("已用问号块不重复产币", c_repeat == c_repeat_before, f"coins: {c_repeat_before} -> {c_repeat}")

        # 踩敌人消灭（从敌人上方 32px 自由下落；先重开补满生命使测试独立）
        f.evaluate("window.marioBridge('restart')")
        time.sleep(0.3)
        stomps_before = get_st(f)["stomps"]
        lives_before_stomp = get_st(f)["lives"]
        for _ in range(5):
            pos = f.evaluate("window.marioNearestEnemy")
            if pos and pos["x"] > 0:
                tp(f, pos["x"], pos["y"] - 32)
                t_end = time.time() + 1.5
                while time.time() < t_end:
                    time.sleep(0.05)
                    cur = get_st(f)
                    if cur["stomps"] > stomps_before or cur["lives"] < lives_before_stomp:
                        break
            if get_st(f)["stomps"] > stomps_before:
                break
        s_stomp = get_st(f)
        check("踩敌人消灭且自身不受伤", s_stomp["stomps"] > stomps_before and s_stomp["lives"] == lives_before_stomp, f"stomps={s_stomp['stomps']}, lives={s_stomp['lives']}")

        # 平地水平碰撞敌人受伤并重生（先重开补满生命；避开管道；扣命立即松键避免连撞）
        f.evaluate("window.marioBridge('restart')")
        time.sleep(0.3)
        pipe_xs = [2112, 2336, 2560, 2784, 7104, 8384, 9728]
        lives_before_hurt = get_st(f)["lives"]
        for _ in range(12):
            pos = f.evaluate("window.marioNearestEnemy")
            if pos and pos["x"] > 0 and not any(abs(pos["x"] - px) < 140 for px in pipe_xs):
                tp(f, pos["x"] + 55, 396)
                page.keyboard.down("ArrowLeft")
                t_end = time.time() + 1.5
                while time.time() < t_end:
                    time.sleep(0.04)
                    if get_st(f)["lives"] < lives_before_hurt:
                        break
                page.keyboard.up("ArrowLeft")
                break
            back_x = (pos["x"] - 320) if pos and pos["x"] > 0 else 300
            tp(f, back_x, 396)
        s_dead = get_st(f)
        check("平地碰敌人扣生命进入死亡状态", s_dead["lives"] == lives_before_hurt - 1 and s_dead["playerState"] == "dead", f"lives={s_dead['lives']}, state={s_dead['playerState']}")

        t_end = time.time() + 4.0
        s_resp = get_st(f)
        while time.time() < t_end and s_resp["playerState"] != "normal":
            time.sleep(0.1)
            s_resp = get_st(f)
        check("死亡后自动重生回到安全出生点", s_resp["playerState"] == "normal" and abs(s_resp["x"] - 144) < 8 and s_resp["lives"] == lives_before_hurt - 1, f"x={s_resp['x']}, lives={s_resp['lives']}")

        # 掉落坑洞死亡与重生（先重开补满生命）
        f.evaluate("window.marioBridge('restart')")
        time.sleep(0.3)
        lives_before_fall = get_st(f)["lives"]
        tp(f, 800, 380)
        t_end = time.time() + 4.0
        while time.time() < t_end and get_st(f)["lives"] >= lives_before_fall:
            time.sleep(0.05)
        t_end = time.time() + 4.0
        s_fall = get_st(f)
        while time.time() < t_end and s_fall["playerState"] != "normal":
            time.sleep(0.1)
            s_fall = get_st(f)
        check("掉落坑洞扣命并重生", s_fall["lives"] == lives_before_fall - 1 and s_fall["playerState"] == "normal", f"lives={s_fall['lives']}, y={s_fall['y']}")

        # 到达终点旗杆通关
        tp(f, 352.5 * 32 - 80, 396)
        page.keyboard.down("ArrowRight")
        t_end = time.time() + 4.0
        while time.time() < t_end and get_st(f)["state"] != "won":
            time.sleep(0.05)
        page.keyboard.up("ArrowRight")
        time.sleep(0.8)
        s_win = get_st(f)
        check("到达终点旗杆进入通关状态", s_win["state"] == "won", f"state={s_win['state']}")

        out_dir = "/tmp/mario-test-shots"
        os.makedirs(out_dir, exist_ok=True)
        page.locator("iframe.mario-frame").screenshot(path=os.path.join(out_dir, "godot_win.png"))
        page.screenshot(path=os.path.join(out_dir, "mario_win.png"))

        ls = page.evaluate("JSON.parse(localStorage.getItem('homepage:e1:mario:main') || 'null')")
        check("外层统一存档记录胜利与最佳金币", ls is not None and ls["d"]["stats"]["wins"] >= 1 and ls["d"]["best"]["coins"] >= 1, json.dumps(ls["d"]["stats"]) if ls else "None")
        hud_score = int(page.locator("#hud-score").text_content() or "0")
        check("外层 HUD 金币数与游戏内同步", hud_score == s_win["coins"], f"hud-score={hud_score}, game coins={s_win['coins']}")

        page.locator("iframe.mario-frame").click(position={"x": 300, "y": 120})
        page.keyboard.press("r")
        t_end = time.time() + 3.0
        s_re = get_st(f)
        while time.time() < t_end and not (s_re["state"] == "playing" and s_re["lives"] == 5):
            time.sleep(0.08)
            s_re = get_st(f)
        check("R 键重新开始本关", s_re["state"] == "playing" and s_re["lives"] == 5 and s_re["coins"] == 0 and s_re["x"] < 200, str(s_re))

        check("全程无浏览器 JS 或 Godot 运行时错误", len(console_errors) == 0, str(console_errors[:3]))
        browser.close()

    fails = [r for r in results if not r[1]]
    print(f"\nSUMMARY: {len(results) - len(fails)}/{len(results)} passed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())

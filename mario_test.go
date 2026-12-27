package main

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestMarioGameRoutes 验证新增 Godot 游戏入口接入现有模板路由，且不污染其他游戏。
func TestMarioGameRoutes(t *testing.T) {
	initTemplates(webFS)
	for _, ua := range []string{"Mozilla/5.0 desktop", "Mozilla/5.0 iPhone Mobile"} {
		req := httptest.NewRequest("GET", "/game/mario", nil)
		req.Header.Set("User-Agent", ua)
		w := httptest.NewRecorder()
		gameHandler(w, req)
		if w.Code != 200 {
			t.Fatalf("/game/mario status = %d, want 200", w.Code)
		}
		body := w.Body.String()
		for _, want := range []string{"蘑菇大陆", `data-game="mario"`, "mario.js?v=", "mario.css?v="} {
			if !strings.Contains(body, want) {
				t.Errorf("%s response lacks %q", ua, want)
			}
		}
		if strings.Contains(body, "core/game-ui.js") {
			t.Errorf("mario page should not load game-ui.js to avoid stage resize conflicts")
		}
		if strings.Contains(body, "用你当前的设备玩可能不太顺手") {
			t.Errorf("mario supports both platforms, unexpected mismatch notice")
		}
	}

	// 不泄漏到其他游戏页
	w := httptest.NewRecorder()
	gameHandler(w, httptest.NewRequest("GET", "/game/2048", nil))
	for _, leak := range []string{"mario.js", "mario.css"} {
		if strings.Contains(w.Body.String(), leak) {
			t.Errorf("%s leaked into 2048 page", leak)
		}
	}

	// 游戏目录列表与元数据接口包含新游戏
	w = httptest.NewRecorder()
	gamesHandler(w, httptest.NewRequest("GET", "/games/", nil))
	if !strings.Contains(w.Body.String(), `data-game-id="mario"`) {
		t.Error("/games/ missing mario card")
	}

	w = httptest.NewRecorder()
	apiGamesHandler(w, httptest.NewRequest("GET", "/api/games?scope=all", nil))
	var resp struct {
		Games []Game `json:"games"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, g := range resp.Games {
		if g.ID == "mario" {
			found = true
			if g.Title != "蘑菇大陆" || !g.Supports(PlatformDesktop) || !g.Supports(PlatformMobile) {
				t.Errorf("unexpected mario metadata: %+v", g)
			}
		}
	}
	if !found {
		t.Error("mario missing from gamesOrder")
	}

	// 非 Godot 子路径仍走原列表路由的 404 逻辑
	w = httptest.NewRecorder()
	gamesHandler(w, httptest.NewRequest("GET", "/games/unknown-subpage/", nil))
	if w.Code != 404 {
		t.Errorf("unknown /games subpage status = %d, want 404", w.Code)
	}

	schemas, err := webFS.ReadFile("web/static/js/core/schemas.js")
	if err != nil || !strings.Contains(string(schemas), "D('mario', 'main'") {
		t.Errorf("schemas.js missing mario slot registration")
	}
}

// TestMarioGodotStaticFiles 验证 Go HTTP 预览与静态导出均能提供 Godot Web 文件。
// CI 中先执行 tools/build_godot_web.sh 生成产物后运行；干净克隆未导出时跳过本测试。
func TestMarioGodotStaticFiles(t *testing.T) {
	if _, err := webFS.ReadFile("web/games/mario-level1/index.html"); err != nil {
		t.Skip("Godot Web 未导出，先运行 bash tools/build_godot_web.sh")
	}
	initTemplates(webFS)

	w := httptest.NewRecorder()
	gamesHandler(w, httptest.NewRequest("GET", "/games/mario-level1/", nil))
	if w.Code != 200 || !strings.Contains(w.Body.String(), "index.js") {
		t.Errorf("/games/mario-level1/ status=%d body lacks index.js", w.Code)
	}

	w = httptest.NewRecorder()
	gamesHandler(w, httptest.NewRequest("GET", "/games/mario-level1/index.wasm", nil))
	if w.Code != 200 {
		t.Errorf("wasm status=%d, want 200", w.Code)
	}
	ct := w.Header().Get("Content-Type")
	if !strings.HasPrefix(ct, "application/wasm") {
		t.Errorf("wasm Content-Type = %q, want application/wasm", ct)
	}

	// 静态导出包含 Godot 独立目录与游戏入口页
	out := t.TempDir()
	if err := exportSite(out, "mariotest"); err != nil {
		t.Fatal(err)
	}
	for _, rel := range []string{
		filepath.Join("games", "mario-level1", "index.html"),
		filepath.Join("games", "mario-level1", "index.js"),
		filepath.Join("games", "mario-level1", "index.wasm"),
		filepath.Join("game", "mario", "index.html"),
		filepath.Join("static", "js", "games", "mario.js"),
		filepath.Join("static", "css", "mario.css"),
		filepath.Join("static", "img", "mushroom-jump.svg"),
	} {
		if _, err := os.Stat(filepath.Join(out, rel)); err != nil {
			t.Errorf("export missing %s: %v", rel, err)
		}
	}
}

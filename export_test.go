package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestExportSite(t *testing.T) {
	initTemplates(webFS)
	out := t.TempDir()
	const ver = "testver123"
	if err := exportSite(out, ver); err != nil {
		t.Fatalf("exportSite failed: %v", err)
	}

	// 核心页面与标记文件必须存在
	required := []string{
		"index.html",
		"404.html",
		".nojekyll",
		filepath.Join("games", "index.html"),
		filepath.Join("home", "index.html"),
		filepath.Join("about", "index.html"),
		filepath.Join("static", "css", "home.css"),
		filepath.Join("static", "js", "core", "common.js"),
		filepath.Join("static", "vendor", "gnugo", "gnugo.wasm"),
		filepath.Join("static", "models", "sandstrike", "soldier.glb"),
	}
	for _, g := range gamesOrder {
		required = append(required, filepath.Join("game", g.ID, "index.html"))
	}
	for _, rel := range required {
		if _, err := os.Stat(filepath.Join(out, rel)); err != nil {
			t.Errorf("missing exported file %s: %v", rel, err)
		}
	}

	// 验证 /games/ 包含全量游戏、版本号与单端平台标记
	gamesHTML, err := os.ReadFile(filepath.Join(out, "games", "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	gamesBody := string(gamesHTML)
	for _, want := range []string{
		"?v=" + ver,
		`data-platform-only="desktop"`,
		`data-platform-only="mobile"`,
		`data-game-id="tetris"`,
		`data-game-id="swipe"`,
	} {
		if !strings.Contains(gamesBody, want) {
			t.Errorf("games/index.html missing %q", want)
		}
	}

	// 验证双端游戏（如围棋）不包含不匹配提示，且含双端操作提示数据属性
	goHTML, err := os.ReadFile(filepath.Join(out, "game", "go", "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	goBody := string(goHTML)
	if strings.Contains(goBody, "用你当前的设备玩可能不太顺手") {
		t.Error("universal game go should not render mismatch notice")
	}
	for _, want := range []string{"data-hint-desktop=", "data-hint-mobile=", "go-engine.js?v=" + ver} {
		if !strings.Contains(goBody, want) {
			t.Errorf("game/go/index.html missing %q", want)
		}
	}

	// 验证单端游戏（如俄罗斯方块）包含按 UA 显隐的不匹配提示
	tetrisHTML, err := os.ReadFile(filepath.Join(out, "game", "tetris", "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	tetrisBody := string(tetrisHTML)
	for _, want := range []string{
		`id="platform-notice"`,
		`data-platform-only="desktop"`,
		"用你当前的设备玩可能不太顺手",
	} {
		if !strings.Contains(tetrisBody, want) {
			t.Errorf("game/tetris/index.html missing %q", want)
		}
	}

	// 验证 AI 对话页保留 no-referrer 元标签
	chatHTML, err := os.ReadFile(filepath.Join(out, "home", "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(chatHTML), `name="referrer" content="no-referrer"`) {
		t.Error("home/index.html missing no-referrer meta tag")
	}
}

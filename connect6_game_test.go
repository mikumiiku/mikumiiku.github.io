package main

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestConnect6Routes(t *testing.T) {
	initTemplates(webFS)
	for _, ua := range []string{"Mozilla/5.0 desktop", "Mozilla/5.0 iPhone Mobile"} {
		req := httptest.NewRequest("GET", "/game/connect6", nil)
		req.Header.Set("User-Agent", ua)
		w := httptest.NewRecorder()
		gameHandler(w, req)
		body := w.Body.String()
		for _, want := range []string{
			"六子棋", `data-game="connect6"`, `class="is-connect6"`,
			"connect6-engine.js?v=", "connect6-weights.js?v=", "connect6-ai.js?v=", "connect6.js?v=", "connect6.css?v=",
		} {
			if !strings.Contains(body, want) {
				t.Errorf("%s response lacks %q", ua, want)
			}
		}
		if strings.Contains(body, "用你当前的设备玩可能不太顺手") {
			t.Error("connect6 must support both platforms")
		}
	}

	req := httptest.NewRequest("GET", "/game/2048", nil)
	w := httptest.NewRecorder()
	gameHandler(w, req)
	for _, leak := range []string{"connect6-engine.js", "connect6-weights.js", "connect6.css"} {
		if strings.Contains(w.Body.String(), leak) {
			t.Errorf("%s leaked to another game", leak)
		}
	}

	w = httptest.NewRecorder()
	apiGamesHandler(w, httptest.NewRequest("GET", "/api/games?scope=all", nil))
	var response struct {
		Games []Game `json:"games"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, g := range response.Games {
		if g.ID == "connect6" {
			found = true
			if g.Title != "六子棋" {
				t.Errorf("title mismatch: %q", g.Title)
			}
		}
	}
	if !found {
		t.Fatal("connect6 missing from public game list")
	}

	for _, path := range []string{
		"web/static/js/games/connect6-engine.js",
		"web/static/js/games/connect6-weights.js",
		"web/static/js/games/connect6-ai.js",
		"web/static/js/games/connect6-worker.js",
		"web/static/js/games/connect6.js",
		"web/static/css/connect6.css",
		"web/static/img/connect6.svg",
	} {
		if _, err := webFS.ReadFile(path); err != nil {
			t.Fatal(err)
		}
	}
}

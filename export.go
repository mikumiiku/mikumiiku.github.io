package main

import (
	"bytes"
	"errors"
	"fmt"
	"html/template"
	"io/fs"
	"os"
	"path/filepath"
)

// exportSite 将站点所有页面与静态资源渲染到指定目录，用于 GitHub Pages 等纯静态托管。
// 产物假设部署在站点根路径 `/`（例如 <user>.github.io 或自定义域名）。
func exportSite(outDir, ver string) error {
	if err := os.RemoveAll(outDir); err != nil {
		return fmt.Errorf("清理输出目录失败: %w", err)
	}
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return fmt.Errorf("创建输出目录失败: %w", err)
	}

	pages := []struct {
		rel  string
		tmpl *template.Template
		data ViewData
	}{
		{
			rel:  "index.html",
			tmpl: navTmpl,
			data: ViewData{Title: "主页", Items: navItems, GamesMeta: gamesOrder},
		},
		{
			rel:  filepath.Join("games", "index.html"),
			tmpl: gamesTmpl,
			data: ViewData{
				Title:      "小游戏",
				Platform:   PlatformAll,
				Games:      gamesOrder,
				GameGroups: gameGroupsForPlatform(PlatformAll),
				GamesMeta:  gamesOrder,
			},
		},
		{
			rel:  filepath.Join("about", "index.html"),
			tmpl: aboutTmpl,
			data: ViewData{Title: "关于"},
		},
		{
			rel:  "404.html",
			tmpl: notFoundTmpl,
			data: ViewData{Title: "页面不存在"},
		},
	}

	for _, g := range gamesOrder {
		pages = append(pages, struct {
			rel  string
			tmpl *template.Template
			data ViewData
		}{
			rel:  filepath.Join("game", g.ID, "index.html"),
			tmpl: gameTmpl,
			data: ViewData{
				Title:    g.Title,
				Platform: PlatformAll,
				Game:     g,
				Hint:     g.HintDesktop,
				Scripts:  gameScripts(g.ID),
			},
		})
	}

	for _, p := range pages {
		p.data.Ver = ver
		p.data.Static = true
		var buf bytes.Buffer
		if err := p.tmpl.ExecuteTemplate(&buf, "layout", p.data); err != nil {
			return fmt.Errorf("渲染 %s 失败: %w", p.rel, err)
		}
		dst := filepath.Join(outDir, p.rel)
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			return fmt.Errorf("创建目录 %s 失败: %w", dst, err)
		}
		if err := os.WriteFile(dst, buf.Bytes(), 0o644); err != nil {
			return fmt.Errorf("写入 %s 失败: %w", dst, err)
		}
	}

	// 拷贝静态资源到 outDir/static/
	if err := copyWebDir("web/static", filepath.Join(outDir, "static")); err != nil {
		return fmt.Errorf("拷贝静态资源失败: %w", err)
	}

	// 拷贝 Godot Web 独立导出目录到 outDir/games/（与 games/index.html 共存）
	if err := copyWebDir("web/games", filepath.Join(outDir, "games")); err != nil {
		return fmt.Errorf("拷贝独立游戏导出目录失败: %w", err)
	}

	// 禁用 GitHub Pages 默认的 Jekyll 处理
	if err := os.WriteFile(filepath.Join(outDir, ".nojekyll"), nil, 0o644); err != nil {
		return fmt.Errorf("写入 .nojekyll 失败: %w", err)
	}

	return nil
}

// copyWebDir 将嵌入文件系统中的 srcDir 递归复制到磁盘 dstDir；源目录不存在时安全跳过。
func copyWebDir(srcDir, dstDir string) error {
	srcFS := mustSub(webFS, srcDir)
	if _, err := fs.Stat(srcFS, "."); err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		return err
	}
	return fs.WalkDir(srcFS, ".", func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		dst := filepath.Join(dstDir, filepath.FromSlash(path))
		if d.IsDir() {
			return os.MkdirAll(dst, 0o755)
		}
		data, err := fs.ReadFile(srcFS, path)
		if err != nil {
			return err
		}
		return os.WriteFile(dst, data, 0o644)
	})
}

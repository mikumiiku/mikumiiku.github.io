# 蘑菇大陆 · 第一关（Godot 4.4 Web 可玩版）

基于 Godot 4.4（`4.4.1-stable`）标准 2D 节点与 GDScript 制作的超级马里奥风格横版平台跳跃第一关。

**当前仓库只提交纯文本 Godot 源码与像素 SVG 精灵，不提交约 42 MB 的 `index.wasm` 等导出产物**。Web 导出文件由 `tools/build_godot_web.sh`（本地/CI 通用脚本）生成，并由 GitHub Actions 自动导出。

- 站内入口页：`/game/mario`（带统一页头、金币 HUD、最佳纪录、重开与 iframe 内嵌）
- 独立直达页：`/games/mario-level1/`（Godot Web 导出页，可直接打开游玩）
- 目录卡片入口：`/games/`「街机与益智」分区下的「蘑菇大陆」卡片

---

## 1. 本地运行方式

前置：Go 1.18+、Python 3、curl、unzip。本地首次运行（或修改 `godot/` 源码后）先生成 Web 导出文件：

```bash
cd <仓库根目录>
bash tools/build_godot_web.sh
```

脚本会自动：

1. 检查缓存目录（默认 `~/.cache/homepage-godot`），若本机没有 Godot 4.4.1 则自动从 GitHub Release 下载 Linux 版编辑器；也可通过环境变量 `GODOT_BIN` 指定本机已安装的 Godot 4.4.1 跳过下载。
2. 检查导出模板目录（默认 `~/.local/share/godot/export_templates/4.4.1.stable/`），缺少 Web 模板时自动下载 `export_templates.tpz` 并只提取 `web_nothreads_release.zip` 等所需文件。
3. 执行 `godot --headless --path godot/mario-level1 --import` 导入纯文本资源，再执行 `--export-release "Web"` 输出到 `web/games/mario-level1/index.html`。

随后运行完整站点或静态导出站点：

```bash
# 方式 A：Go 本地预览（go:embed 内嵌 web/，修改前端或导出后需重启）
go run . -addr 127.0.0.1:8034
# 打开 http://127.0.0.1:8034/game/mario 或 http://127.0.0.1:8034/games/mario-level1/

# 方式 B：纯静态导出（与 GitHub Pages 一致）
go run . -export _site -ver local
python3 -m http.server 8034 -d _site
# 打开 http://127.0.0.1:8034/game/mario/ 或 http://127.0.0.1:8034/games/mario-level1/
```

> 必须经 HTTP(S) 访问，不能 `file://` 直接打开 `index.html`（浏览器拦截 wasm 加载）。
> 若在未生成 `web/games/mario-level1/` 的干净仓库中直接跑 `go test ./...`，Godot 静态文件测试会跳过并提示先运行导出脚本；入口路由与原有项目测试照常执行。

---

## 2. 操作说明

| 动作 | 按键 / 方式 |
| --- | --- |
| 左右移动 | 方向键 `←` `→` 或 `A` `D`（可与跳跃同时按住） |
| 跳跃 | `空格` / `W` / `↑`，另提供备选键 `Z`（左手）与 `J`（右手）（支持长短跳：按住跳得高，轻点跳得低） |
| 重新开始本关 | `R` 键（任意时刻） |
| 通关 / 本关结束后重玩 | `Enter` 或 `R` 键，或点击 `PLAY AGAIN` 按钮 |
| 触屏设备 | 屏幕左下 `<` `>` 方向键 + 右下 `JUMP` 键（支持按住长跳，触屏设备自动显示） |

> 输入说明：
> - 跳跃采用事件驱动（`_input` 捕获按下并写入跳跃缓冲），不在 `_physics_process` 中轮询 `is_action_just_pressed`，避免网页端渲染帧与物理帧不同步导致漏跳。
> - 站内 `/game/mario` 入口页会在游戏舞台位于视口内时自动把键盘焦点交给游戏并转发首键，未点击画布或刚点击工具栏按钮时也能直接操作。
> - **中文输入法（微软拼音、搜狗等）**在候选词窗口弹出时会于系统层拦截字母、方向键与空格（空格被用于选字），表现为「移动和跳跃不能同时按」。游玩前请按 `Shift` 切换到英文输入状态；部分笔记本键盘矩阵冲突时也可改用 `Z` / `J` 跳跃键。

游戏画布内 HUD 采用原作风格的英文短词（`COINS`、`LIVES`、`TIME`、`COURSE CLEAR!` 等，使用 Godot 内置字体），外层网页（标题、说明、按钮、关于页）均为中文。像素贴图为像素块 SVG，音效为 GDScript 运行时合成的 `AudioStreamWAV`，因此整个 Godot 工程都是纯文本文件。

---

## 3. GitHub Actions 自动导出说明

### 工作流组成

1. **`.github/workflows/godot-web.yml`（`Build Godot Web (Level 1)`）**
   - 触发条件：`push` 到 `main` 或 `feat/godot-ci-export` 且涉及 `godot/**`、`tools/build_godot_web.sh` 或该工作流自身；`pull_request` 涉及上述路径；以及手动 `workflow_dispatch`。
   - 步骤：Checkout → `actions/cache@v4` 缓存 Godot 下载与导出模板（key `godot-4.4.1-web-templates-v1`）→ 执行 `bash tools/build_godot_web.sh` → 校验 `index.html` / `index.wasm` / `index.pck` 存在且非空 → 启动本地 HTTP 服务验证页面返回 200 且 `index.wasm` 的 `Content-Type` 为 `application/wasm`。

2. **`.github/workflows/pages.yml`（`Deploy to GitHub Pages`）**
   - 在原 `Setup Go` 之后、`Run Go tests` 之前插入相同的 Godot 缓存步骤与 `bash tools/build_godot_web.sh` 步骤。
   - 后续 `go test ./...` 与 `go run . -export _site` 会把 CI 刚导出的 Godot Web 文件一并嵌入与导出，推送 `main` 即可自动部署包含本关卡的完整站点。

### 手动触发

仓库启用 Actions 后，可在 GitHub 网页 **Actions → Build Godot Web (Level 1) → Run workflow** 手动运行，或在本地执行 `bash tools/build_godot_web.sh` 验证脚本。

---

## 4. Godot 导出与工程结构说明

- **渲染器**：`gl_compatibility`（WebGL2 必需），像素纹理 `default_texture_filter=0`（Nearest，保证像素 SVG 边缘锐利）。
- **视口与拉伸**：`960×540`，`canvas_items` + `keep` 比例，`canvas_resize_policy=2` 自适应窗口与 iframe。
- **单线程导出**：`export_presets.cfg` 中 `variant/thread_support=false`，避免依赖 SharedArrayBuffer 与跨源隔离响应头。

工程文件清单（全部为纯文本）：

```
project.godot                  项目配置
export_presets.cfg             Web 导出预设（路径 ../../web/games/mario-level1/index.html）
icon.svg                       工程图标
GODOT-LICENSE.txt              Godot MIT 许可文本（导出时复制到导出目录）
scenes/main.tscn               主场景
scripts/
  main.gd                      主控：构建关卡、生命/金币/计时、重生、通关、镜头跟随、音效合成、Web 桥接
  level1_data.gd               第一关布局数据（纯数据表）
  player.gd                    CharacterBody2D：移动、跳跃、顶块、踩敌、死亡与通关状态
  enemy.gd                     CharacterBody2D：巡逻、激活距离控制、被踩扁动画
  interactive_block.gd         StaticBody2D：砖块 / 问号块 / 实心阶梯块
  level_coin.gd                Area2D：旋转金币与收集信号
  flagpole.gd                  Area2D：旗杆绘制、旗子下滑与通关触发
  checkpoint.gd                Area2D：中途检查点更新重生点
  background.gd                远山、云、灌木背景绘制
  hud.gd                       CanvasLayer：内置字体 HUD、面板与触屏虚拟按键
assets/sprites/*.svg           20 个像素块矢量精灵（每个色块一个 <rect>，导入后像素尺寸与原 PNG 一致）
```

物理层约定：层 1（值 1）地形，层 2（值 2）玩家，层 3（值 4）敌人。

---

## 5. 网页集成说明

1. `games.go` 的 `gamesOrder` 末尾追加 `ID: "mario"`，保留既有 13 款游戏顺序。
2. `web/static/js/core/schemas.js` 登记 `D('mario', 'main', ...)`（`version: 1`）。Godot 内部不写 `localStorage`，由外层 `mario.js` 通过 `M.store` 统一存档。
3. `handlers.go` 中 `gamesHandler` 仅对 `/games/mario-level1` 前缀走 `godotWebHandler`；其它未知 `/games/...` 路径仍返回 404。
4. `export.go` 把 `web/games` 复制到静态导出目录的 `games/`，与 `games/index.html` 共存。
5. `/game/mario` 加载 `mario.css` 与 `mario.js`（排除 `game-ui.js` 防止通用舞台宽度压缩），`mario.js` 内嵌 iframe 并将 Godot `postMessage` 同步到外层 `M.hud` 与 `M.store`。
6. `about.html` 收录 Godot 4.4（MIT）署名与许可证文本链接。

---

## 6. 测试与验证

```bash
bash tools/build_godot_web.sh
go test ./...
for f in tests/*.cjs; do node "$f"; done
HOME_BASE=http://127.0.0.1:8034 xvfb-run -a python3 tests/mario_test.py
```

本环境实测：

- CI 脚本在删除 `web/games/mario-level1/` 与所有 `.import`/`.godot` 缓存的干净状态下从零构建成功，`index.pck` 约 56 KB、`index.wasm` 约 42 MB。
- `go test ./...`、12 个原有 Node 测试、20 项 Playwright 浏览器回归全部通过，全程 0 运行时错误。
- 自动玩家无传送真实物理跑通全程（约 80 秒，途中死亡 2 次均由检查点重生继续），正常玩家预计 2–4 分钟通关。

---

## 7. 第一关范围与扩展建议

第一关包含：移动跳跃重力碰撞、草皮地面与 8 个 2–3 格宽坑洞、砖块/问号块、7 根管道、阶梯、约 90 枚场景金币 + 问号块金币、33 只栗子怪、2 个检查点、初始 5 条生命、终点旗杆与城堡、横向平滑跟随镜头、金币/生命计数与通关提示。不含第二关、变大/火花等强化道具、BGM 与云存档。

扩展建议：

1. 多关卡：把 `main.gd` 中的 `Level1Data.build()` 抽为可传入的数据源，新增 `level2_data.gd`。
2. 强化道具：在 `player.gd` 增加大小形态，让问号块按形态产金币或蘑菇。
3. 随关卡复杂度增长，可把地形替换为 `TileMapLayer` 编辑。
4. 若希望仓库包含贴图二进制原文件（如 Photoshop/Aseprite 源稿），可在本地使用 git 提交；当前纯文本 SVG 方案便于文本 API 推送且差异可读。

---

## 8. 已知问题

1. 必须经 HTTP(S) 访问；修改前端或重新导出后需重启 Go 服务（`go:embed`）。
2. 静态导出中 `index.wasm` / `index.pck` 文件名固定，外层设 `max-age=3600`，重新部署后可强刷浏览器。
3. 无 GPU 软件渲染环境（SwiftShader）下大画布帧率会下降；现代浏览器开启硬件加速 WebGL2 后流畅运行。首次按键或点击后浏览器才允许音效播放。

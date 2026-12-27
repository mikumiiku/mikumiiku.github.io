#!/usr/bin/env bash
# 下载 Godot 4.4.1 与 Web 导出模板，导出「蘑菇大陆」第一关到 web/games/mario-level1/。
# 用于 GitHub Actions 与本地一键生成，避免把约 42MB 的 index.wasm 提交进仓库。
#
# 环境变量（可选）：
#   GODOT_VERSION     默认 4.4.1
#   GODOT_BIN         指定本机已安装的 Godot 可执行文件；指定后不下载编辑器，但仍需模板存在（或自动下载模板）
#   GODOT_CACHE_DIR   下载缓存目录，默认 ${XDG_CACHE_HOME:-$HOME/.cache}/homepage-godot
#   GODOT_TPL_DIR     导出模板目录，默认 ~/.local/share/godot/export_templates/${GODOT_VERSION}.stable

set -euo pipefail

GODOT_VERSION="${GODOT_VERSION:-4.4.1}"
VERSION_TAG="${GODOT_VERSION}-stable"
TPL_VERSION="${GODOT_VERSION}.stable"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJ_DIR="$REPO_ROOT/godot/mario-level1"
OUT_DIR="$REPO_ROOT/web/games/mario-level1"
CACHE_DIR="${GODOT_CACHE_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/homepage-godot}"
TPL_DIR="${GODOT_TPL_DIR:-$HOME/.local/share/godot/export_templates/$TPL_VERSION}"

mkdir -p "$CACHE_DIR" "$TPL_DIR" "$OUT_DIR"

# 1) 准备 Godot 编辑器可执行文件
GODOT_BIN="${GODOT_BIN:-}"
if [ -z "$GODOT_BIN" ]; then
  GODOT_BIN="$CACHE_DIR/Godot_v${VERSION_TAG}_linux.x86_64"
  if [ ! -x "$GODOT_BIN" ]; then
    ZIP_PATH="$CACHE_DIR/godot_${VERSION_TAG}_linux.zip"
    echo "[godot-export] 下载 Godot $VERSION_TAG Linux 编辑器..."
    curl -fL --retry 3 --connect-timeout 20 -o "$ZIP_PATH" \
      "https://github.com/godotengine/godot/releases/download/${VERSION_TAG}/Godot_v${VERSION_TAG}_linux.x86_64.zip"
    unzip -o -q "$ZIP_PATH" -d "$CACHE_DIR"
    chmod +x "$GODOT_BIN"
  fi
fi

# 2) 准备 Web 导出模板（只需单线程模板与 version.txt）
if [ ! -f "$TPL_DIR/web_nothreads_release.zip" ]; then
  TPZ_PATH="$CACHE_DIR/Godot_v${VERSION_TAG}_export_templates.tpz"
  if [ ! -f "$TPZ_PATH" ]; then
    echo "[godot-export] 下载 Godot $VERSION_TAG 导出模板..."
    curl -fL --retry 3 --connect-timeout 20 -o "$TPZ_PATH" \
      "https://github.com/godotengine/godot/releases/download/${VERSION_TAG}/Godot_v${VERSION_TAG}_export_templates.tpz"
  fi
  echo "[godot-export] 安装 Web 导出模板到 $TPL_DIR ..."
  TPZ_PATH="$TPZ_PATH" TPL_DIR="$TPL_DIR" python3 - <<'PY'
import os, zipfile
tpz = os.environ["TPZ_PATH"]
dst = os.environ["TPL_DIR"]
os.makedirs(dst, exist_ok=True)
keep = {"version.txt", "web_nothreads_release.zip", "web_nothreads_debug.zip"}
with zipfile.ZipFile(tpz) as z:
    for name in z.namelist():
        base = name.split("/")[-1]
        if base in keep:
            with z.open(name) as src, open(os.path.join(dst, base), "wb") as out:
                while True:
                    chunk = src.read(1024 * 1024)
                    if not chunk:
                        break
                    out.write(chunk)
PY
fi

echo "[godot-export] 使用引擎: $("$GODOT_BIN" --version)"

# 3) 导入纯文本资源（SVG / GDScript）并导出 Web
"$GODOT_BIN" --headless --path "$PROJ_DIR" --import
"$GODOT_BIN" --headless --path "$PROJ_DIR" --export-release "Web" "$OUT_DIR/index.html"

# 4) 附带引擎许可证
if [ -f "$PROJ_DIR/GODOT-LICENSE.txt" ]; then
  cp "$PROJ_DIR/GODOT-LICENSE.txt" "$OUT_DIR/GODOT-LICENSE.txt"
fi

# 5) 校验产物完整性
for f in index.html index.js index.wasm index.pck; do
  if [ ! -s "$OUT_DIR/$f" ]; then
    echo "[godot-export] 错误：缺少导出产物 $OUT_DIR/$f" >&2
    exit 1
  fi
done

ls -lh "$OUT_DIR"
echo "[godot-export] 完成：$OUT_DIR"

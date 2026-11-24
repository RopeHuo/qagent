#!/bin/sh
# QAgent installer (macOS Apple Silicon)
#
#   curl -fsSL https://ropehuo.github.io/qagent/install.sh | sh
#
# 可用环境变量：
#   QAGENT_BASE_URL  下载地址，默认 https://ropehuo.github.io/qagent/download
#   QAGENT_HOME      安装目录，默认 ~/.local/share/qagent
#   QAGENT_BIN_DIR   可执行文件目录，默认 ~/.local/bin
set -eu

BASE_URL="${QAGENT_BASE_URL:-https://ropehuo.github.io/qagent/download}"
INSTALL_DIR="${QAGENT_HOME:-$HOME/.local/share/qagent}"
BIN_DIR="${QAGENT_BIN_DIR:-$HOME/.local/bin}"
ASSET="qagent-darwin-arm64"

say() { printf '%s\n' "$*"; }
fail() {
  printf 'qagent: %s\n' "$*" >&2
  exit 1
}

[ "$(uname -s)" = "Darwin" ] || fail "目前仅支持 macOS（检测到 $(uname -s)）"
[ "$(uname -m)" = "arm64" ] || fail "目前只提供 Apple Silicon 构建（检测到 $(uname -m)）"

fetch() {
  command -v curl >/dev/null 2>&1 || fail "需要 curl"
  curl -fsSL "$1" -o "$2"
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

say "下载 QAgent"
say "  $BASE_URL"
fetch "$BASE_URL/$ASSET" "$TMP/$ASSET"
fetch "$BASE_URL/SHA256SUMS" "$TMP/SHA256SUMS"

grep -F "  $ASSET" "$TMP/SHA256SUMS" > "$TMP/expected" || fail "SHA256SUMS 中没有 $ASSET"
(cd "$TMP" && shasum -a 256 -c expected >/dev/null 2>&1) || fail "下载内容校验失败"

mkdir -p "$INSTALL_DIR" "$BIN_DIR"
cp "$TMP/$ASSET" "$INSTALL_DIR/qagent"
chmod +x "$INSTALL_DIR/qagent"
ln -sf "$INSTALL_DIR/qagent" "$BIN_DIR/qagent"

VERSION="$("$INSTALL_DIR/qagent" --version)"
say ""
say "已安装 qagent $VERSION → $BIN_DIR/qagent"

case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *)
    say ""
    say "提示：$BIN_DIR 不在 PATH 中，把下面一行加到 shell 配置："
    say "  export PATH=\"$BIN_DIR:\$PATH\""
    ;;
esac

say ""
say "下一步：qagent"

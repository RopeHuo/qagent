#!/bin/sh
# QAgent installer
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

say() { printf '%s\n' "$*"; }
fail() {
  printf 'qagent: %s\n' "$*" >&2
  exit 1
}

command -v node >/dev/null 2>&1 || fail "需要 Node.js 22 或更高版本（找不到 node）"
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' ||
  fail "需要 Node.js 22 或更高版本（当前 $(node -v)）"

fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then
    wget -q "$1" -O "$2"
  else
    fail "需要 curl 或 wget"
  fi
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/lib"

say "下载 QAgent"
say "  $BASE_URL"
fetch "$BASE_URL/lib/qagent.cjs" "$TMP/lib/qagent.cjs"
fetch "$BASE_URL/browsers.json" "$TMP/browsers.json"
fetch "$BASE_URL/package.json" "$TMP/package.json"
fetch "$BASE_URL/SHA256SUMS" "$TMP/SHA256SUMS"

if command -v sha256sum >/dev/null 2>&1; then
  (cd "$TMP" && sha256sum -c SHA256SUMS >/dev/null 2>&1) || fail "下载内容校验失败"
elif command -v shasum >/dev/null 2>&1; then
  (cd "$TMP" && shasum -a 256 -c SHA256SUMS >/dev/null 2>&1) || fail "下载内容校验失败"
else
  fail "需要 sha256sum 或 shasum 校验下载内容"
fi

mkdir -p "$INSTALL_DIR/lib" "$BIN_DIR"
cp "$TMP/lib/qagent.cjs" "$INSTALL_DIR/lib/qagent.cjs"
cp "$TMP/browsers.json" "$INSTALL_DIR/browsers.json"
cp "$TMP/package.json" "$INSTALL_DIR/package.json"
chmod +x "$INSTALL_DIR/lib/qagent.cjs"
ln -sf "$INSTALL_DIR/lib/qagent.cjs" "$BIN_DIR/qagent"

VERSION="$(node -p "require('$INSTALL_DIR/package.json').version")"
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
say "下一步：qagent --help"

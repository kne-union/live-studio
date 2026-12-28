#!/bin/sh
# Live Studio macOS 一键安装
#   curl -fsSL https://raw.githubusercontent.com/kne-union/live-studio/master/install.sh | sh
set -e

REPO="kne-union/live-studio"
APP_NAME="Live Studio.app"
VERSION="${LIVE_STUDIO_VERSION:-}"

OS="$(uname -s)"
if [ "$OS" != "Darwin" ]; then
  echo "Live Studio 仅支持 macOS" >&2
  exit 1
fi

case "$(uname -m)" in
  arm64|aarch64) ARCH=arm64 ;;
  x86_64)        ARCH=x86_64 ;;
  *)
    echo "不支持的架构: $(uname -m)" >&2
    exit 1
    ;;
esac

if [ -z "$VERSION" ]; then
  TAG_URL="$(curl --proto '=https' --tlsv1.2 -fsSLI -o /dev/null -w '%{url_effective}' \
    "https://github.com/$REPO/releases/latest")"
  VERSION="${TAG_URL##*/}"
fi
case "$VERSION" in
  ""|*/*|v*)
    echo "无法解析版本号: $VERSION" >&2
    exit 1
    ;;
esac

FILE="Live-Studio-${VERSION}-macos-${ARCH}.zip"
URL="https://github.com/$REPO/releases/download/$VERSION/$FILE"

INSTALL_DIR="${INSTALL_DIR:-/Applications}"
mkdir -p "$INSTALL_DIR" 2>/dev/null || true
if [ ! -w "$INSTALL_DIR" ]; then
  INSTALL_DIR="$HOME/Applications"
  mkdir -p "$INSTALL_DIR"
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "==> 下载 Live Studio $VERSION ($ARCH)"
curl --proto '=https' --tlsv1.2 -fsSL -o "$TMP/$FILE" "$URL"

echo "==> 解压"
unzip -oq "$TMP/$FILE" -d "$TMP"
APP_SRC="$TMP/$APP_NAME"
if [ ! -d "$APP_SRC" ]; then
  echo "安装包内容异常：未找到 $APP_NAME" >&2
  exit 1
fi

# 当前产物为 ad-hoc 签名、未做 Apple 公证，清除隔离属性以避免 Gatekeeper 拦截
xattr -dr com.apple.quarantine "$APP_SRC" 2>/dev/null || true

DEST="$INSTALL_DIR/$APP_NAME"
if [ -d "$DEST" ]; then
  osascript -e 'tell application "Live Studio" to quit' >/dev/null 2>&1 || true
  rm -rf "$DEST"
fi
mv "$APP_SRC" "$DEST"
xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true

echo "==> 已安装: $DEST"
if [ -z "${LIVE_STUDIO_NO_OPEN:-}" ]; then
  open "$DEST"
fi

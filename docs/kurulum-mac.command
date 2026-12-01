#!/usr/bin/env bash
set -euo pipefail

BASE_URL="https://bekircansnk.github.io/filmsync-watch-party"
INSTALL_DIR="$HOME/FilmPartisi"
PLIST_PATH="$HOME/Library/LaunchAgents/com.filmpartisi.autoupdate.plist"
UPDATER_PATH="$INSTALL_DIR/.updater.sh"
LOG_DIR="$HOME/Library/Logs"

echo "🍿 Film Partisi — macOS Otomatik Güncelleyici Kurulumu ($INSTALL_DIR)"
mkdir -p "$INSTALL_DIR" "$HOME/Library/LaunchAgents" "$LOG_DIR"

cat > "$UPDATER_PATH" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
BASE_URL="https://bekircansnk.github.io/filmsync-watch-party"
INSTALL_DIR="$HOME/FilmPartisi"
LOCAL_VER_FILE="$INSTALL_DIR/version.json"
json_field() { sed -n "s/.*\"${1}\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p" "$2" | head -n 1; }
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
curl -fsSL --max-time 15 "$BASE_URL/version.json?t=$(date +%s)" -o "$TMP_DIR/r.json" || exit 0
REMOTE_VER="$(json_field version "$TMP_DIR/r.json")"
REMOTE_SHA="$(json_field sha256 "$TMP_DIR/r.json")"
[ -n "$REMOTE_VER" ] || exit 0
LOCAL_VER=""
[ -f "$LOCAL_VER_FILE" ] && LOCAL_VER="$(json_field version "$LOCAL_VER_FILE")"
[ "$REMOTE_VER" = "$LOCAL_VER" ] && [ -f "$INSTALL_DIR/manifest.json" ] && exit 0
curl -fsSL --max-time 60 "$BASE_URL/film-partisi-extension.zip?t=$(date +%s)" -o "$TMP_DIR/ext.zip"
if [ -n "$REMOTE_SHA" ]; then
  ACTUAL_SHA="$(shasum -a 256 "$TMP_DIR/ext.zip" | awk '{print $1}')"
  [ "$ACTUAL_SHA" = "$REMOTE_SHA" ] || { echo "SHA-256 mismatch"; exit 1; }
fi
mkdir -p "$TMP_DIR/unpack"
unzip -q -o "$TMP_DIR/ext.zip" -d "$TMP_DIR/unpack"
if [ -d "$TMP_DIR/unpack/extension" ] && [ -f "$TMP_DIR/unpack/extension/manifest.json" ]; then
  SRC_DIR="$TMP_DIR/unpack/extension"
else
  SRC_DIR="$TMP_DIR/unpack"
fi
[ -f "$SRC_DIR/manifest.json" ] || exit 1
find "$INSTALL_DIR" -mindepth 1 -maxdepth 1 ! -name '.updater.sh' -exec rm -rf {} +
cp -R "$SRC_DIR"/. "$INSTALL_DIR"/
echo "[FilmPartisi] Güncellendi: v$REMOTE_VER"
EOF

chmod +x "$UPDATER_PATH"
"$UPDATER_PATH"

cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.filmpartisi.autoupdate</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$UPDATER_PATH</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>1800</integer>
  <key>StandardOutPath</key><string>$LOG_DIR/filmpartisi-updater.log</string>
  <key>StandardErrorPath</key><string>$LOG_DIR/filmpartisi-updater.log</string>
</dict>
</plist>
EOF

launchctl unload "$PLIST_PATH" 2>/dev/null || true
launchctl load "$PLIST_PATH"
echo "✅ Kurulum tamamlandı! Chrome'da chrome://extensions -> Geliştirici modu -> Paketlenmemiş öğe yükle -> $INSTALL_DIR"
open "$INSTALL_DIR" 2>/dev/null || true

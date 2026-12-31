#!/usr/bin/env bash
# 流亡鑑價 Linux / SteamOS 安裝。只寫使用者自己的家目錄,不需要 sudo。說明見 docs/linux.md
#   bash install.sh [AppImage 路徑]   安裝 / 更新(省略 = 用同資料夾裡最新的那個)
#   bash install.sh --uninstall       移除程式(保留設定)
set -euo pipefail
export LC_ALL=C.UTF-8

DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
DIR="$DATA/exile-appraiser"
APP="$DIR/ExileAppraiser.AppImage" # 檔名不含版號:自動更新會原地換掉這個檔
MENU="$DATA/applications/exile-appraiser.desktop"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
UNIT=exile-appraiser-gamemode.service

# 請執行中的程式自己結束(沒有在執行就什麼都不做)
stop_app() {
  [ -x "$APP" ] || return 0
  timeout 20 "$APP" --ozone-platform=x11 --quit > /dev/null 2>&1 || true
  sleep 1
}

if [ "${1:-}" = --uninstall ]; then
  systemctl --user disable "$UNIT" 2>/dev/null || true
  stop_app
  rm -f "$UNIT_DIR/$UNIT" "$MENU" "$APP" "$DIR/icon.png" "$DIR/gamemode.sh"
  rmdir "$DIR" 2>/dev/null || true
  systemctl --user daemon-reload 2>/dev/null || true
  echo "已移除。設定保留在 ${XDG_CONFIG_HOME:-$HOME/.config}/exile-appraiser,不需要可自行刪除。"
  exit 0
fi

SRC="${1:-}"
if [ -z "$SRC" ]; then
  HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  SRC="$(find "$HERE" -maxdepth 1 -name 'ExileAppraiser-*-linux-x64.AppImage' | sort -V | tail -n 1)"
fi
[ -f "$SRC" ] || { echo "找不到 ExileAppraiser-*-linux-x64.AppImage,請放在這個腳本旁邊,或把路徑寫在後面。" >&2; exit 1; }

mkdir -p "$DIR" "$(dirname "$MENU")" "$UNIT_DIR"
cp "$SRC" "$APP.new"
chmod +x "$APP.new"
stop_app
mv -f "$APP.new" "$APP"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
(cd "$TMP" && "$APP" --appimage-extract 'usr/share/icons/*' > /dev/null 2>&1) || true
ICON="$(find "$TMP" -name '*.png' -type f | sort -V | tail -n 1)"
[ -n "$ICON" ] && cp "$ICON" "$DIR/icon.png"

cat > "$MENU" <<EOT
[Desktop Entry]
Type=Application
Name=ExileAppraiser
Name[zh_TW]=流亡鑑價
Exec="$APP" --ozone-platform=x11
Icon=$DIR/icon.png
Categories=Game;Utility;
StartupWMClass=exile-appraiser
Terminal=false
EOT

# 遊戲模式:Steam 所在的 X 畫面(:0)出現後才啟動;在背景執行,這個腳本馬上結束
cat > "$DIR/gamemode.sh" <<'EOT'
#!/usr/bin/env bash
export DISPLAY="${DISPLAY:-:0}"
SOCK="/tmp/.X11-unix/X$(echo "$DISPLAY" | sed 's/^[^:]*://; s/\..*//')"
for _ in $(seq 60); do [ -S "$SOCK" ] && break; sleep 1; done
sleep 5
nohup "$(dirname "$0")/ExileAppraiser.AppImage" --ozone-platform=x11 > /dev/null 2>&1 &
EOT
chmod +x "$DIR/gamemode.sh"

# oneshot + RemainAfterExit:程式更新或切換遊戲時會自己重新啟動,服務不能因此把它當成結束而清掉
cat > "$UNIT_DIR/$UNIT" <<EOT
[Unit]
Description=ExileAppraiser (Steam game mode)
PartOf=gamescope-session.target
After=gamescope-session.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/bin/env bash "$DIR/gamemode.sh"

[Install]
WantedBy=gamescope-session.target
EOT

if command -v gamescope > /dev/null && systemctl --user daemon-reload 2>/dev/null; then
  systemctl --user enable "$UNIT" 2>/dev/null && echo "已設定:進入遊戲模式時自動啟動。"
else
  echo "這台電腦沒有 gamescope 或 systemd 使用者服務,略過遊戲模式的自動啟動。"
fi
echo "安裝完成:$APP"
echo "桌面模式:從應用程式選單開啟「流亡鑑價」。"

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
  rm -f "$UNIT_DIR/$UNIT" "$MENU" "$APP" "$DIR/icon.png" "$DIR/gamemode.sh" "$DIR/run.sh" "$DIR/collect-logs.sh"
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
Exec="$DIR/run.sh"
Icon=$DIR/icon.png
Categories=Game;Utility;
StartupWMClass=exile-appraiser
Terminal=false
Actions=CollectLogs;

[Desktop Action CollectLogs]
Name=Collect logs to desktop
Name[zh_TW]=收集記錄檔到桌面
Exec="$DIR/collect-logs.sh"
EOT

# 啟動程式,錯誤輸出與結束碼寫進 launch.log:當掉時程式自己來不及記,只有這裡留得下來
cat > "$DIR/run.sh" <<'EOT'
#!/usr/bin/env bash
LOGS="${XDG_CONFIG_HOME:-$HOME/.config}/exile-appraiser/logs"
LOG="$LOGS/launch.log"
mkdir -p "$LOGS"
[ "$(stat -c %s "$LOG" 2>/dev/null || echo 0)" -gt 2000000 ] && mv -f "$LOG" "$LOG.1"
say() { echo "=== $(date '+%F %T') $*" >> "$LOG"; }
export EXILE_LAUNCH_LOG="$LOG"
say "啟動 DISPLAY=${DISPLAY:-無} WAYLAND_DISPLAY=${WAYLAND_DISPLAY:-無} 工作階段=${XDG_SESSION_TYPE:-不明}"
"$(dirname "$0")/ExileAppraiser.AppImage" --ozone-platform=x11 "$@" 2>> "$LOG" > /dev/null
CODE=$?
case $CODE in
  0) WHY="正常結束或重新啟動" ;;
  126|127) WHY="AppImage 無法執行(缺 FUSE、沒有執行權限或檔案不見)" ;;
  132) WHY="當掉:處理器不支援的指令" ;;
  134) WHY="當掉:程式自行中止" ;;
  137) WHY="被強制結束(可能是記憶體不足)" ;;
  139) WHY="當掉:記憶體存取錯誤" ;;
  143) WHY="被要求結束(登出、切換模式)" ;;
  *) WHY="不正常結束" ;;
esac
say "結束碼 $CODE:$WHY"
exit $CODE
EOT

# 把記錄、系統資訊、當機堆疊打包成一個檔放到桌面;只存本機,不上傳
cat > "$DIR/collect-logs.sh" <<'EOT'
#!/usr/bin/env bash
export LC_ALL=C.UTF-8
LOGS="${XDG_CONFIG_HOME:-$HOME/.config}/exile-appraiser/logs"
UNIT=exile-appraiser-gamemode.service
OUT="$(xdg-user-dir DESKTOP 2>/dev/null)"; [ -d "$OUT" ] || OUT="$HOME"
NAME="exile-appraiser-log-$(date +%Y%m%d-%H%M%S)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir "$TMP/$NAME"
find "$LOGS" -maxdepth 1 -type f -name '*.log*' -mtime -3 -exec cp {} "$TMP/$NAME/" \; 2>/dev/null
part() { echo; echo "##### $1"; shift; timeout 20 "$@" 2>&1 || echo "(指令結束碼 $?)"; }
{
  part 系統 cat /etc/os-release
  part 核心 uname -srm
  part glibc ldd --version
  part gamescope版本 gamescope --version
  part 安裝的檔案 ls -la "$(dirname "$0")"
  part Steam手把配置切換 sh -c "grep -aiE 'activation for controller|OnFocusWindowChanged' ~/.steam/steam/logs/controller*.txt | tail -n 60"
  part 顯示卡 sh -c "lspci | grep -iE 'vga|3d|display'"
  # 只取名稱與編號,不含手把的序號(藍牙位址)
  part 輸入裝置 grep -E '^(I|N|H):' /proc/bus/input/devices
  part 輸入裝置權限 ls -l /dev/input
  part X畫面 ls -l /tmp/.X11-unix
  part 遊戲模式服務 systemctl --user --no-pager --lines=0 status "$UNIT"
  part 服務記錄 journalctl --user --no-pager -o short-iso --no-hostname -n 100 -u "$UNIT"
  part 當機紀錄 coredumpctl --no-pager list --since=-7days exile-appraiser
  part 最近一次當機的堆疊 sh -c "coredumpctl --no-pager info -1 exile-appraiser | grep -vE '^ *(Hostname|Boot ID|Machine ID|Command Line|Owner UID|Control Group|Slice|Unit|User Unit|Session)' | head -n 150"
} > "$TMP/$NAME/system.txt"
# 家目錄路徑含使用者名稱 → 換成 ~
find "$TMP/$NAME" -type f -exec sed -i "s#$(readlink -f "$HOME")#~#g; s#$HOME#~#g" {} +
tar -czf "$OUT/$NAME.tar.gz" -C "$TMP" "$NAME"
echo "已存到 $OUT/$NAME.tar.gz"
command -v notify-send > /dev/null && notify-send "ExileAppraiser" "記錄已存到 $OUT/$NAME.tar.gz" || true
EOT
chmod +x "$DIR/run.sh" "$DIR/collect-logs.sh"

# 遊戲模式:Steam 所在的 X 畫面(:0)出現後才啟動;在背景執行,這個腳本馬上結束
cat > "$DIR/gamemode.sh" <<'EOT'
#!/usr/bin/env bash
export DISPLAY="${DISPLAY:-:0}"
SOCK="/tmp/.X11-unix/X$(echo "$DISPLAY" | sed 's/^[^:]*://; s/\..*//')"
for _ in $(seq 60); do [ -S "$SOCK" ] && break; sleep 1; done
[ -S "$SOCK" ] || echo "等了 60 秒還沒有 X 畫面 $DISPLAY,照樣嘗試啟動" >&2
sleep 5
nohup "$(dirname "$0")/run.sh" > /dev/null 2>&1 &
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

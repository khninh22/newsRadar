#!/usr/bin/env bash
# Sends the newest copy to Google Drive, checks it there and keeps 14. A failure is reported on Telegram.
set -euo pipefail
cd /opt/news-radar
export RCLONE_CONFIG=/opt/news-radar/drive/rclone.conf
target=gdrive:NewsRadar

setting() { sed -n "s/^$1=//p" .env | tr -d '\r"' | tail -1; }
report() {
  # Passed through standard input so that the token never shows in the process list.
  curl -sS -m 30 -o /dev/null -K - <<END || true
url = "https://api.telegram.org/bot$(setting TELEGRAM_BOT_TOKEN)/sendMessage"
data-urlencode = "chat_id=$(setting TELEGRAM_CHAT_ID)"
data-urlencode = "text=Sao lưu Google Drive bị lỗi. Xem: sudo journalctl -u news-radar-backup"
END
}
trap report ERR

newest=$(find data/backups -name 'radar-????-??-??.db' -mmin -1560 | sort | tail -1)
[[ -n "$newest" ]] || { echo "Không có bản sao nào mới hơn 26 giờ"; false; }
/opt/rclone/rclone copy "$newest" "$target" --retries 5
/opt/rclone/rclone check "$(dirname "$newest")" "$target" --include "$(basename "$newest")" --one-way
# Old copies go only after the new one is safely there.
/opt/rclone/rclone lsf "$target" --include 'radar-????-??-??.db' | sort | head -n -14 | while read -r old; do
  /opt/rclone/rclone deletefile "$target/$old"
done
echo "Đã lưu $(basename "$newest") lên Drive, đang giữ $(/opt/rclone/rclone lsf "$target" --include 'radar-????-??-??.db' | wc -l) bản"

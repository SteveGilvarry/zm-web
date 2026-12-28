#!/bin/sh
# Go back to serving only the API. deb passes a word, rpm the number of copies
# left, pacman the version it removed. Skip everything but a real removal.
case "$1" in
  1 | upgrade | purge | failed-upgrade | abort-install | abort-upgrade | disappear) ;;
  *)
    if [ -d /run/systemd/system ]; then
      systemctl daemon-reload || true
      # In takeover mode a restart would interrupt recordings. zm-api answers
      # 404 for the missing pages until it is next restarted.
      if ! grep -qE '^APP_DAEMON__ENABLED=true' /etc/zm-api/zm-api.env 2>/dev/null; then
        systemctl try-restart zm-api.service || true
      fi
    fi
    ;;
esac

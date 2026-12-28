#!/bin/sh
# Have a running zm-api pick up the web interface. preinstall.sh leaves the
# marker on a first install. An upgrade needs nothing: zm-api reads the files
# from disk on each request.
if [ -e /run/zm-web.new ]; then
  rm -f /run/zm-web.new
  if [ -d /run/systemd/system ]; then
    systemctl daemon-reload || true
    if systemctl is-active --quiet zm-api.service; then
      if grep -qE '^APP_DAEMON__ENABLED=true' /etc/zm-api/zm-api.env 2>/dev/null; then
        # In takeover mode the cameras run under zm-api. Installing a web page
        # must not interrupt a recording.
        echo "zm-web: zm-api runs your cameras, so it was not restarted."
        echo "zm-web: to turn the web interface on, run: systemctl restart zm-api"
        echo "zm-web: recording stops for a few seconds while it restarts."
      else
        # deb-systemd-invoke respects a host's ban on service changes during
        # package installs (policy-rc.d).
        restart=systemctl
        if command -v deb-systemd-invoke >/dev/null 2>&1; then
          restart=deb-systemd-invoke
        fi
        $restart try-restart zm-api.service || true
        echo "zm-web: zm-api now serves the web interface on its own port (8080 unless you changed it)."
      fi
    fi
  fi
fi

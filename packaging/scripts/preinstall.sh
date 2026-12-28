#!/bin/sh
# zm-api looks for the web interface only when it starts, so it needs a restart
# the first time the files appear, and not on an upgrade. deb, rpm and pacman
# tell a script which of the two it is in different ways. Whether the files are
# already there is the same question everywhere.
if [ ! -e /usr/share/zm-web/index.html ]; then
  : >/run/zm-web.new 2>/dev/null || true
fi

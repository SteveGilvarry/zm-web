#!/usr/bin/env bash
# Runs inside the test host, started by packaging/test.sh. /e2e is zm-api's own
# set of test helpers: check, check_eq, wait_until, sys_install, svc_prop.
. /e2e/lib.sh

www=/usr/share/zm-web
env_file=/etc/zm-api/zm-api.env

package() {
  local f
  for f in /zm-web/"$1"/zm-web_*.deb /zm-web/"$1"/zm-web-*.rpm /zm-web/"$1"/zm-web-*.pkg.tar.zst; do
    case "$E2E_FAMILY:$f" in
      deb:*.deb | rpm:*.rpm | arch:*.zst) echo "$f" ;;
    esac
  done
}
web_install() {
  local file; file="$(package "$1")"
  case "$E2E_FAMILY" in
    deb) DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$file" ;;
    rpm)
      if command -v zypper >/dev/null 2>&1; then
        zypper --non-interactive --no-gpg-checks install --no-recommends --allow-unsigned-rpm "$file"
      else
        dnf -y install --setopt=install_weak_deps=False "$file"
      fi ;;
    arch) pacman -U --noconfirm "$file" ;;
  esac
}
web_remove() {
  case "$E2E_FAMILY" in
    deb) DEBIAN_FRONTEND=noninteractive apt-get remove -y zm-web ;;
    rpm)
      if command -v zypper >/dev/null 2>&1; then
        zypper --non-interactive remove zm-web
      else
        dnf -y remove zm-web
      fi ;;
    arch) pacman -R --noconfirm zm-web ;;
  esac
}
web_version() {
  case "$E2E_FAMILY" in
    deb) dpkg-query -W -f '${Version}' zm-web ;;
    rpm) rpm -q --qf '%{VERSION}-%{RELEASE}' zm-web ;;
    arch) pacman -Q zm-web | cut -d' ' -f2 ;;
  esac
}

status()   { curl -sS -m 10 -o /dev/null -w '%{http_code}' "$API$1"; }
header()   { curl -sS -m 10 -o /dev/null -D - "${@:3}" "$API$1" | tr -d '\r' | sed -n "s/^$2: //Ip"; }
is_app()   { curl -fsS -m 10 "$API$1" | grep -q '<div id="root">'; }
not_app()  { ! is_app "$1"; }
# systemd refuses a sixth start within ten seconds, and this test gets there on
# a fast host. No administrator would, so clear its count first.
restart()  {
  systemctl daemon-reload
  systemctl reset-failed zm-api.service
  systemctl restart zm-api.service
  wait_until 60 api_up
}
set_mode() { sed -i "s/^APP_DAEMON__ENABLED=.*/APP_DAEMON__ENABLED=$1/" "$env_file"; }

section "zm-web on a host without zm-api"
check "installs" web_install new
check "the service account can read the files" \
  runuser -u "$E2E_WEB_USER" -- cat "$www/index.html" "$www/config.js"
check "removes" web_remove
check "leaves no files behind" test ! -e "$www/index.html"
check "leaves no drop-in behind" test ! -e /usr/lib/systemd/system/zm-api.service.d/20-zm-web.conf

section "zm-api on its own"
check "zm-api installs" bash /e2e/stages/install.sh
check "zm-api answers" wait_until 60 api_up
check_eq "/ is not found" 404 "$(status /)"

section "Install zm-web beside it"
before="$(zm_api_pid)"
check "installs" web_install old
check "zm-api comes back" wait_until 60 api_up
check "zm-api was restarted" test "$(zm_api_pid)" != "$before"
check "/ is the web interface" is_app /
check "a page's own address works" is_app /events/123
asset="$(curl -fsS "$API/" | grep 'type="module"' | grep -o '/assets/[^"]*\.js' | head -1)"
check_eq "a script is there" 200 "$(status "$asset")"
check_eq "scripts are sent compressed" gzip "$(header "$asset" content-encoding -H 'accept-encoding: gzip')"
check_eq "and named as scripts" text/javascript "$(header "$asset" content-type -H 'accept-encoding: gzip')"
check_eq "scripts are cached" "public, max-age=31536000, immutable" "$(header "$asset" cache-control)"
check_eq "config.js is not" no-store "$(header /config.js cache-control)"
check_eq "a wrong API address is still an error" 404 "$(status /api/v3/no-such-thing)"

if command -v chromium >/dev/null 2>&1; then
  dom="$ARTIFACTS/login.html"
  timeout 60 chromium --headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage \
    --user-data-dir=/tmp/chromium --virtual-time-budget=10000 --dump-dom "$API/" \
    >"$dom" 2>"$ARTIFACTS/chromium.log" || true
  check "a browser shows the login form" grep -q 'type="password"' "$dom"
fi

section "Upgrade"
echo "// edited by the administrator" >>/etc/zm-web/config.js
old="$(web_version)" before="$(zm_api_pid)"
check "installs over the old version" web_install new
check "the version changed ($old, now $(web_version))" test "$(web_version)" != "$old"
check_eq "zm-api kept running" "$before" "$(zm_api_pid)"
check "/ is the web interface" is_app /
check "config.js keeps the administrator's edit" \
  sh -c "curl -fsS $API/config.js | grep -q 'edited by the administrator'"

section "Turned off in zm-api.env"
echo APP_WEB__ENABLED=false >>"$env_file"
restart
check_eq "/ is not found" 404 "$(status /)"
sed -i '/^APP_WEB__ENABLED=false$/d' "$env_file"
restart
check "/ is back without that line" is_app /

section "Remove"
before="$(zm_api_pid)"
check "removes" web_remove
check "zm-api comes back" wait_until 60 api_up
check "zm-api was restarted" test "$(zm_api_pid)" != "$before"
check_eq "/ is not found" 404 "$(status /)"
check "leaves no files behind" test ! -e "$www/index.html"

# Only the setting: this host has no cameras, and the scripts read no more.
section "In takeover mode"
set_mode true
before="$(zm_api_pid)"
check "installs" web_install new
check_eq "zm-api kept running" "$before" "$(zm_api_pid)"
set_mode false
restart
check "/ is the web interface after a restart" is_app /
set_mode true
before="$(zm_api_pid)"
check "removes" web_remove
check_eq "zm-api kept running" "$before" "$(zm_api_pid)"
check_eq "a missing page is an error, not a crash" 404 "$(status /)"
check "zm-api still answers" api_up
set_mode false

finish

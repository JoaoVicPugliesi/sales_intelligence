#!/bin/bash
set -euo pipefail
check_transfers() {
 systemctl is-active --quiet alencar-transfers || return 1
 systemctl is-active --quiet alencar-tunnel || return 1
 curl -fsS --max-time 15 https://alencarmotorstransfers.com/ | grep -q 'Alencar Motors' || return 1
 test "$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' http://127.0.0.1:3328/api/transfers)" = 401 || return 1
 echo "Transfers OK"
}
check_transfers
base=/srv/alencar-data-control
cd "$base"
[[ $1 =~ ^[a-f0-9]{40}$ ]]
test -f "releases/$1/server/app.ts"
test -s "releases/$1/client/dist/index.html"
exec 9>activate.lock
flock -n 9
previous=$(readlink current || true)
activate() {
 ln -s "$1" "next-$$" || return 1
 mv -Tf "next-$$" current || return 1
 systemctl restart alencar-data-control
}
verify() {
 curl --retry 6 --retry-connrefused --retry-delay 1 -fsS http://127.0.0.1:3329/api/session | grep -q '"user":null' &&
 curl -fsS http://127.0.0.1:8329/api/session | grep -q '"user":null' &&
 curl -fsS http://127.0.0.1:8329/ | grep -q 'Alencar Motors'
}
if ! activate "releases/$1" || ! verify || ! (set -e; check_transfers); then
 if [[ -n "$previous" ]]; then activate "$previous"; verify; else systemctl stop alencar-data-control; fi
 exit 1
fi
echo "Active: $1 Previous: $previous"

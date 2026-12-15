#!/bin/bash
set -euo pipefail
[[ $1 =~ ^[a-f0-9]{40}$ ]]
cd /srv/alencar-data-control/releases
archive=/home/ubuntu/dc-$1.tar.gz
if [[ ! -d "$1" ]]; then
 stage=$(mktemp -d .incoming.XXXXXXXX)
 tar --no-same-owner -xzf "$archive" -C "$stage"
 chmod 755 "$stage"
 (cd "$stage/server" && npm ci --omit=dev --ignore-scripts --no-fund --no-audit --offline)
 sed -i 's/\r$//' "$stage/deploy/activate.sh"
 mv -T "$stage" "$1"
fi
bash "$1/deploy/activate.sh" "$1"

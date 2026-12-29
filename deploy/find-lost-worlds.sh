#!/usr/bin/env bash
# Lists servers that have files on another machine than the one the panel has them
# on: a world a move left behind (domestos, 2026-12-28). Only reads, changes nothing.
# Run on the main machine: ./find-lost-worlds.sh
set -euo pipefail
cd "$(dirname "$0")"

VOLUMES=${VOLUMES:-/var/lib/docker/volumes}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# Runs a command on a machine ("main" is this one).
on() {
  if [ "$1" = main ]; then
    bash -c "$2"
  else
    ssh -n -o ConnectTimeout=10 "$(grep '^NODE_TARGET=' "nodes/$1.env" | cut -d= -f2)" "$2"
  fi
}

# Size and newest change of a server's files on a machine.
details() {
  on "$1" "d=$VOLUMES/mc-$2/_data; [ -d \$d ] || { echo 'no files'; exit; }
    echo \"\$(du -sh \$d | cut -f1), world files \$(find \$d -name '*.mca' -print0 | du -ch --files0-from=- 2>/dev/null | tail -1 | cut -f1), last change \$(find \$d -type f -printf '%TY-%Tm-%Td %TH:%TM\n' | sort | tail -1)\"" || echo "can't read"
}

docker compose exec -T db psql -U mchost -d mchost -AtF '|' \
  -c 'SELECT s.id, s.node, s.plan, u.email, s.name FROM "Server" s JOIN "User" u ON u.id = s."ownerId"' > "$WORK/servers"

nodes=(main)
for f in nodes/*.env; do [ -e "$f" ] && nodes+=("$(basename "$f" .env)"); done

found=0
for node in "${nodes[@]}"; do
  if ! on "$node" "ls $VOLUMES" > "$WORK/volumes"; then
    echo "!! $node doesn't answer, not checked"
    continue
  fi
  sed -n 's/^mc-\([a-z0-9]*\)$/\1/p' "$WORK/volumes" > "$WORK/ids"
  awk -F'|' -v node="$node" 'NR == FNR { here[$1]; next } ($1 in here) && $2 != node' "$WORK/ids" "$WORK/servers" > "$WORK/stray"
  while IFS='|' read -r id home plan email name <&3; do
    found=$((found + 1))
    echo "=== $name ($plan, $email) $id"
    echo "    panel: $home: $(details "$home" "$id")"
    echo "    left:  $node: $(details "$node" "$id")"
  done 3< "$WORK/stray"
done
echo "Done: $found found."

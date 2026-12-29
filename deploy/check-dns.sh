#!/usr/bin/env bash
# Checks that machines' names lead to them in DNS:
#   ./check-dns.sh <host> <IP> [<host> <IP> ...]
# Bedrock, crossplay, voice chat and web maps go straight to the machine by its
# name, so a mistyped A record keeps those players out while Java players, who
# come through the main machine, notice nothing (n10 and n11, 2026-12-29).
# add-node.sh and update-nodes.sh run it. Exits with 1 if a record is wrong.
set -euo pipefail
wrong=0
while [ "$#" -ge 2 ]; do
  host=$1 want=$2
  shift 2
  got=$(getent ahostsv4 "$host" | awk '{print $1}' | sort -u | paste -sd' ' - || true)
  [ "$got" = "$want" ] && continue
  wrong=1
  echo "WRONG DNS: $host leads to ${got:-nowhere}, it should lead to $want." >&2
  echo "  In your DNS (OVH), set the A record ${host%%.*} to $want. A change can take an hour to show here." >&2
done
exit "$wrong"

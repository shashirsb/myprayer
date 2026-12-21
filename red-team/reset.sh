#!/usr/bin/env bash
# Resets ONLY the Red Team database and analytics (myprayer_local_redteam on 127.0.0.1:27117, ClickHouse on 8223). Stop the stack first.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
pkill -f "mongod.*27117" || true; pkill -f "clickhouse.*8223" || true; sleep 3
rm -rf "$here/.local/mongo" "$here/.local/ch/data"
echo "Red Team data cleared. Run red-team/start.sh for a fresh Golden DC."

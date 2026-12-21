#!/usr/bin/env bash
# Explicit RESET: stops the Red Team stack, then deletes ONLY the Red Team MongoDB and ClickHouse data (red-team/.local/mongo and
# red-team/.local/ch/data). The generated password file is kept. Refuses to delete anything while a Red Team process is still running or
# while another process holds the Red Team ports. Run start.sh afterwards for a fresh Golden DC.
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"$here/stop.sh" || { echo "Reset stopped: could not stop every Red Team process. Nothing was deleted." >&2; exit 1; }
. "$here/lib.sh"
for p in 27117 8223 8231 8232 8333; do port_open "$p" && { echo "Reset stopped: port $p is still in use by a process that is not this tool's. Nothing was deleted." >&2; exit 1; }; done
rm -rf "$local_dir/mongo" "$local_dir/ch/data" "$local_dir/s3/data"
echo "Red Team data cleared (MongoDB, ClickHouse and object store). Run red-team/start.sh for a fresh Golden DC."

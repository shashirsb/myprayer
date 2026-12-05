#!/usr/bin/env bash
# Stops the MyPrayer local demo. Containers and volumes are kept, so ./up.sh resumes with the same data.
# To delete this demo's data as well (only this project's volumes): docker compose -p myprayer-local -f compose.yaml down -v
set -euo pipefail
cd "$(dirname "$0")"
docker compose -p "${MYPRAYER_PROJECT:-myprayer-local}" -f compose.yaml stop
echo "Stopped (data kept). Start again with: $(pwd)/up.sh"

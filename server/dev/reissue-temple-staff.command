#!/bin/zsh
# Re-issue the Sri Vishnuvardhana Temple assignments after the roles and approvals simplification (dev/clean-slate.ts reissueTempleStaff).
# Run it after the staff container runs branch roles/simplify (PR 76) or later: the old server does not know the moved powers.
set -euo pipefail
repo=${0:A:h:h:h}
runtime="$HOME/.myprayer-laptop-batches-1-11"
cd "$runtime"
[[ -s runtime.env && -s login-password ]]
[[ "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" == unix://* && "${DOCKER_HOST:-unix:///var/run/docker.sock}" == unix://* ]]
mongo=myprayer-laptop-mongo
staff=myprayer-laptop-11-staff-1
[[ "$(docker inspect -f '{{index .Config.Labels "local.myprayer.laptop-db"}}' "$mongo")" == managed ]]
for entry in MYPRAYER_ENVIRONMENT=development NODE_ENV=development MONGODB_DB=myprayer_laptop 'MONGODB_URI=mongodb://myprayer-laptop-mongo:27017/?directConnection=true' PORTAL_ORIGIN=https://localhost:9443 MYPRAYER_DEV_SHARED_LOGIN=enabled; do
  grep -Fxq "$entry" runtime.env || { print -u2 'Wrong development stack. No data changed.'; exit 1; }
done
docker container inspect "$staff" >/dev/null
docker cp "$repo/server/dev/clean-slate.ts" "$staff:/app/dev/clean-slate.ts"
docker cp "$repo/server/dev/reissue-temple-staff-laptop.ts" "$staff:/app/dev/reissue-temple-staff-laptop.ts"
docker cp "$repo/server/dev/roster.ts" "$staff:/app/dev/roster.ts"
docker exec "$staff" node dev/reissue-temple-staff-laptop.ts "$@"
print "Done. Everyone at Sri Vishnuvardhana Temple signs in again with the same password."

#!/bin/zsh
# Remove the Karnataka temples' synthetic records from the laptop stack and keep the Ministry's. A backup of every
# removed or changed record is written to the runtime folder first; `--restore <backup.ejson>` puts it back exactly.
# Never touches another stack, database or Docker project.
set -euo pipefail
repo=${0:A:h:h:h}
runtime="$HOME/.myprayer-laptop-batches-1-11"
cd "$runtime"
[[ -s runtime.env ]]
[[ "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" == unix://* && "${DOCKER_HOST:-unix:///var/run/docker.sock}" == unix://* ]]
mongo=myprayer-laptop-mongo
staff=myprayer-laptop-11-staff-1
[[ "$(docker inspect -f '{{index .Config.Labels "local.myprayer.laptop-db"}}' "$mongo")" == managed ]]
for entry in MYPRAYER_ENVIRONMENT=development NODE_ENV=development MONGODB_DB=myprayer_laptop 'MONGODB_URI=mongodb://myprayer-laptop-mongo:27017/?directConnection=true' PORTAL_ORIGIN=https://localhost:9443 MYPRAYER_DEV_SHARED_LOGIN=enabled; do
  grep -Fxq "$entry" runtime.env || { print -u2 'Wrong development stack. No data changed.'; exit 1; }
done
docker container inspect "$staff" >/dev/null
docker cp "$repo/server/dev/clear-temples.ts" "$staff:/app/dev/clear-temples.ts"
docker cp "$repo/server/dev/clear-karnataka-temples.ts" "$staff:/app/dev/clear-karnataka-temples.ts"
envfile=()
if docker exec "$staff" test -s /tmp/lotus-photos.env; then envfile=(--env-file=/tmp/lotus-photos.env); fi
if [[ "${1:-}" == --restore ]]; then
  [[ -s "${2:-}" ]] || { print -u2 'Usage: clear-karnataka-temples.command --restore <backup.ejson>'; exit 1; }
  docker cp "$2" "$staff:/tmp/myprayer-temple-restore.ejson"
  docker exec "$staff" node "${envfile[@]}" dev/clear-karnataka-temples.ts --restore /tmp/myprayer-temple-restore.ejson
  exit 0
fi
out=$(docker exec "$staff" node "${envfile[@]}" dev/clear-karnataka-temples.ts)
print -r -- "$out"
backup=$(print -r -- "$out" | sed -n 's/^BACKUP=//p')
[[ -n "$backup" ]]
copy="temple-backup-$(date +%Y%m%d-%H%M%S).ejson"
docker cp "$staff:$backup" "./$copy"
print "Backup copied to $runtime/$copy (restore with: $0 --restore $runtime/$copy)"
# Locally stored face-verification photos of the removed people.
for id in $(print -r -- "$out" | sed -n 's/^ENROLLMENTS=//p'); do
  [[ "$id" == [a-z]##-[0-9a-f]## && -f "enrollments/$id.jpg" ]] && rm -f "enrollments/$id.jpg" && print "Removed enrollment photo $id"
done
print 'Temple records removed. The Ministry is unchanged at https://localhost:9443/staff/sign-in'

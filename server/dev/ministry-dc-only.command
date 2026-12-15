#!/bin/zsh
# Laptop stack: one Ministry officer (ML-1, Shashi 2026-12-15). The District Commissioner (Girish Bhat, deputy-commissioner seat) gets every
# Ministry decision; the other Ministry accounts are switched off, not deleted. Temple people and records are not touched.
#   --rebuild   first rebuild the staff, web and https containers from this checkout (as vishnu-sagara.command --rebuild does, no temple reset).
#   --restore   put the Ministry accounts back exactly as they were (cascading approvals again).
set -euo pipefail
repo=${0:A:h:h:h}
base=${repo:h}
runtime="$HOME/.myprayer-laptop-batches-1-11"
cd "$runtime"
[[ -s runtime.env ]]
[[ "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" == unix://* && "${DOCKER_HOST:-unix:///var/run/docker.sock}" == unix://* ]]
mongo=myprayer-laptop-mongo
staff=myprayer-laptop-11-staff-1
[[ "$(docker inspect -f '{{index .Config.Labels "local.myprayer.laptop-db"}}' "$mongo")" == managed ]]
for entry in MYPRAYER_ENVIRONMENT=development NODE_ENV=development MONGODB_DB=myprayer_laptop 'MONGODB_URI=mongodb://myprayer-laptop-mongo:27017/?directConnection=true' PORTAL_ORIGIN=https://localhost:9443; do
  grep -Fxq "$entry" runtime.env || { print -u2 'Wrong development stack. No data changed.'; exit 1; }
done
if [[ " $* " == *" --rebuild "* ]]; then
  [[ -s compose.yaml ]]
  revision=$(git -C "$repo" rev-parse HEAD)
  release=$(mktemp -d "$runtime/release-${revision[1,8]}.XXXXXX")
  (umask 022; git -C "$repo" archive "$revision" server site deploy/wave2/nginx.conf | tar -x -C "$release")
  manifest="$release/compose.yaml"
  sed "s|\./app/|./${release:t}/|g" compose.yaml > "$manifest"
  dc() { docker compose --project-directory "$runtime" -p myprayer-laptop-11 -f "$manifest" "$@"; }
  dc config --quiet
  dc build staff
  dc up -d --no-deps --force-recreate staff
  docker cp "$release/server/dev" "$staff:/app/dev"
  [[ -x "$base/Enable-Lotus-Test-Photos.command" ]] && "$base/Enable-Lotus-Test-Photos.command"
  dc up -d --no-deps --force-recreate web
  dc up -d --no-deps --force-recreate https
  for _ in {1..60}; do curl -4 --cacert tls/localhost.pem -fsS --max-time 3 https://localhost:9443/readyz >/dev/null 2>&1 && break; sleep 2; done
  print "Rebuilt the laptop stack from ${revision[1,8]}"
fi
docker container inspect "$staff" >/dev/null
for f in dev/ministry-dc-only.ts dev/ministry-dc-only-laptop.ts; do docker cp "$repo/server/$f" "$staff:/app/$f"; done
if [[ " $* " == *" --restore "* ]]; then docker exec "$staff" node dev/ministry-dc-only-laptop.ts --restore
else docker exec "$staff" node dev/ministry-dc-only-laptop.ts; fi
print "Sign in as syn-girish-bhat (District Commissioner) at https://localhost:9443/staff/sign-in"

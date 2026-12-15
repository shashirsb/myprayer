#!/bin/zsh
# Laptop stack: replace the demonstration temple with Sri Vishnu Sagara Temple (Shashi, 2026-12-15). Ministry people and records are kept.
#   1. --rebuild (optional): rebuild the staff, web and https containers from this checkout, as install-karnataka.command does.
#   2. Remove every temple, its staff and its records with dev/clear-karnataka-temples.command (backup written first; --restore puts it back).
#   3. Seed Sri Vishnu Sagara Temple: EO, one administrator, 18 workers, contract workers, one approval line (dev/vishnu-sagara.ts).
# Never touches another stack, database or Docker project. Logins start with syn-; the sign-in page fills the development password.
set -euo pipefail
repo=${0:A:h:h:h}
base=${repo:h}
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
if [[ "${1:-}" == --rebuild ]]; then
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
"$repo/server/dev/clear-karnataka-temples.command"
for f in dev/vishnu-sagara.ts dev/vishnu-sagara-laptop.ts dev/roster.ts; do docker cp "$repo/server/$f" "$staff:/app/$f"; done
docker exec -i "$staff" sh -ec 'umask 077 && cat > /tmp/myprayer-lotus-username-login' < login-password
docker exec "$staff" node dev/vishnu-sagara-laptop.ts
print "Sign in at https://localhost:9443/staff/sign-in (logins in the output above; the password is in $runtime/login-password)"

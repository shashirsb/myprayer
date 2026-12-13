#!/bin/zsh
# Install the two Karnataka fixtures in the empty laptop stack. Never wipe existing data.
set -euo pipefail
repo=${0:A:h:h:h}
base=${repo:h}
runtime="$HOME/.myprayer-laptop-batches-1-11"
cd "$runtime"
[[ -s runtime.env && -s compose.yaml && -x "$base/Enable-Lotus-Test-Photos.command" ]]
[[ "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" == unix://* && "${DOCKER_HOST:-unix:///var/run/docker.sock}" == unix://* ]]
mongo=myprayer-laptop-mongo
staff=myprayer-laptop-11-staff-1
[[ "$(docker inspect -f '{{index .Config.Labels "local.myprayer.laptop-db"}}' "$mongo")" == managed ]]
for entry in MYPRAYER_ENVIRONMENT=development NODE_ENV=development MONGODB_DB=myprayer_laptop 'MONGODB_URI=mongodb://myprayer-laptop-mongo:27017/?directConnection=true' PORTAL_ORIGIN=https://localhost:9443 MYPRAYER_DEV_SHARED_LOGIN=enabled MYPRAYER_FUNDS=enabled MYPRAYER_HOSPITALITY=enabled; do
  grep -Fxq "$entry" runtime.env || { print -u2 'Wrong development stack. No data changed.'; exit 1; }
done
docker exec "$mongo" mongosh --quiet --eval '
const d=db.getSiblingDB("myprayer_laptop");
if(!db.hello().isWritablePrimary) quit(2);
for (const n of d.getCollectionNames()) if (!n.startsWith("system.") && d.getCollection(n).findOne()) {
  print("Existing records in "+n+". No import performed."); quit(3);
}'
if docker container inspect myprayer-lotus-photos >/dev/null 2>&1; then
  print -u2 'Existing photo service detected. No import performed.'
  exit 1
fi
if [[ -e tester-provisioned || -e uat-credentials-backup.json ]]; then
  print -u2 'Previous test accounts detected. No import performed.'
  exit 1
fi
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
if [[ ! -s login-password ]]; then (umask 077; openssl rand -hex 24 > login-password); fi
docker exec -i "$staff" sh -ec 'umask 077 && cat > /tmp/myprayer-lotus-username-login' < login-password
"$base/Enable-Lotus-Test-Photos.command"
docker exec "$staff" node --env-file=/tmp/lotus-photos.env dev/install-karnataka.ts
# Leave the staff container running so the photo sidecar keeps its network namespace.
dc up -d --no-deps --force-recreate web
dc up -d --no-deps --force-recreate https
for _ in {1..60}; do
  if curl -4 --cacert tls/localhost.pem -fsS --max-time 3 https://localhost:9443/readyz >/dev/null 2>&1; then
    docker exec "$staff" node dev/check-karnataka.ts
    print 'Karnataka temples ready at https://localhost:9443/staff/sign-in'
    exit 0
  fi
  sleep 2
done
print -u2 'Data imported. Staff service did not report ready.'
exit 1

#!/bin/zsh
# Add the ten Sri Vishnuvardhana Temple staff (dev/clean-slate.ts templeStaffRoster) to the laptop stack seeded by
# dev/seed-clean-slate.command (pass --second for the second batch of four). Refuses unless the temple and its EO exist, and if any of the ten logins already exists.
# All logins start with syn- and use the development password in $runtime/login-password (the sign-in page fills it for syn- logins).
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
docker cp "$repo/server/dev/add-temple-staff-laptop.ts" "$staff:/app/dev/add-temple-staff-laptop.ts"
docker cp "$repo/server/dev/roster.ts" "$staff:/app/dev/roster.ts"
docker cp "$repo/server/src/access.ts" "$staff:/app/src/access.ts"
docker exec -i "$staff" sh -ec 'umask 077 && cat > /tmp/myprayer-lotus-username-login' < login-password
docker exec "$staff" node dev/add-temple-staff-laptop.ts "$@"
print "Sign in at https://localhost:9443/staff/sign-in with any login above; the password is in $runtime/login-password"

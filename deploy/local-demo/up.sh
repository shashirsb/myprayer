#!/usr/bin/env bash
# One command for the MyPrayer local Docker demo on a Mac with Docker Desktop. Synthetic data only; everything binds to 127.0.0.1.
# Starts (or restarts) Compose project "myprayer-local": MongoDB 9.0.4 atlas-local (mongod + mongot), the cached ClickHouse 24.8-alpine,
# and the web app; waits for health checks; seeds the demo accounts; runs the stack check and the $search / $vectorSearch checks.
# Existing containers, images and volumes of other projects are not touched. Stop with ./down.sh (data is kept).
set -euo pipefail
cd "$(dirname "$0")"
project=${MYPRAYER_PROJECT:-myprayer-local}
compose=(docker compose -p "$project" -f compose.yaml)
say() { printf '%s\n' "$*"; }
fail() { printf 'FAILED: %s\n' "$*" >&2; exit 1; }

docker info >/dev/null 2>&1 || fail "Docker Desktop is not running (start it and wait for 'Engine running')"
docker compose version >/dev/null 2>&1 || fail "docker compose v2 is required"
commit=$(git -C ../.. rev-parse --short=7 HEAD 2>/dev/null || echo unknown)
say "MyPrayer local demo · commit $commit · project $project"

# Generated local-only secrets (kept on this Mac, never committed).
if [ ! -f .env ]; then
  umask 077
  { echo "MONGO_PASSWORD=$(openssl rand -hex 18)"
    echo "CLICKHOUSE_PASSWORD=$(openssl rand -hex 18)"
    echo "DEMO_PASSWORD=Local-$(openssl rand -hex 10)"
    echo "MYPRAYER_PORT=${MYPRAYER_PORT:-8090}"
    echo "MYPRAYER_MONGO_PORT=${MYPRAYER_MONGO_PORT:-27029}"; } > .env
fi
sed -i.bak "/^MYPRAYER_COMMIT=/d" .env && rm -f .env.bak && echo "MYPRAYER_COMMIT=$commit" >> .env
set -a; . ./.env; set +a
port=$MYPRAYER_PORT

# The port must be free, or already ours.
if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
  "${compose[@]}" ps --status running --services 2>/dev/null | grep -qx web || fail "port $port is in use by something else (set MYPRAYER_PORT in deploy/local-demo/.env)"
fi

say "[1/5] Images"
for image in $(sed -n 's/^ *image: \([^ ]*@sha256:[0-9a-f]*\).*/\1/p' compose.yaml); do
  if docker image inspect "$image" >/dev/null 2>&1; then say "  cached  $image"; else say "  pulling $image"; docker pull "$image" >/dev/null || fail "could not pull $image"; fi
done

say "[2/5] Build and start (waits for health checks; first start of the search image can take a few minutes)"
"${compose[@]}" up -d --build --wait --wait-timeout 600 || { "${compose[@]}" ps; "${compose[@]}" logs --tail 40 web; fail "stack did not become healthy"; }

say "[3/5] Demo accounts seeded by the web service"
"${compose[@]}" logs web 2>/dev/null | grep -m1 local_stack_ready | sed 's/^[^{]*/  /' || true

( umask 077
cat > .demo-login <<LOGIN
MyPrayer local demo (synthetic data only; this Mac only)
URL:       http://localhost:$port/staff/sign-in
Password:  $DEMO_PASSWORD   (the same for every login below)

Try first: demo  -> "Development test login" box -> "Continue to role selection" -> choose an assignment
  demo                       executive officer, cashier (counter-demo-01), gate verifier (gate-demo-01), accountant,
                             device support, auditors, ministry readers   (OTP alternative: demo-000001)
  demo-tariff-approver       appointed administrator: approves prices
  demo-registry-operator     ministry registry operator: proposes temple/module changes
  demo-registry-approver     ministry registry approver (per district)
  demo-catalogue-publisher   ministry catalogue publisher
  demo-catalogue-reviewer    ministry catalogue reviewer (per district)
  demo-ticketing-supervisor  approves reprints and gate exceptions
  demo-finance-approver      approves refunds
  demo-second-counter        cashier at counters 02/03/99 and gate-02

MongoDB (Compass, optional): mongodb://myprayer:$MONGO_PASSWORD@127.0.0.1:27029/?directConnection=true&authSource=admin
Stop (keeps data): deploy/local-demo/down.sh
LOGIN
)
say "  logins written to $(pwd)/.demo-login"

say "[4/5] Stack check (sign-in for every demo login; audit events in ClickHouse)"
"${compose[@]}" exec -T web node dev/local-stack-smoke.ts | tee .last-smoke.json | sed 's/^/  /' || true
grep -q '"ok":true' .last-smoke.json || fail "stack check"

say "[5/5] MongoDB Search checks (\$search and \$vectorSearch, synthetic data, fixed 4-d vectors)"
"${compose[@]}" exec -T web node dev/search-smoke.ts | tee .last-search.json | sed 's/^/  /' || true
grep -q '"ok":true' .last-search.json || fail "search check"

say ""
say "READY  http://localhost:$port/staff/sign-in"
say "Logins and password: $(pwd)/.demo-login"

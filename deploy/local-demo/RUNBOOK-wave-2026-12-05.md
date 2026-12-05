# Integrated ticketing wave (2026-12-05): pinned local Docker validation and rollback (Mac, Docker Desktop)

Local only: nothing is pushed, merged, deployed or run on Actions. Synthetic data only. Everything binds to 127.0.0.1.

The running demo (`myprayer-local` on 127.0.0.1:8090, built from `~/claude/myprayer/myprayer-local-layout-5cc926b` or earlier) is **not touched**. The wave runs as a **second, isolated Compose project**, `myprayer-wave`, from its own checkout, with its own containers and volumes, on ports 8095 (web) and 27031 (MongoDB). It uses the same pinned images:
- `mongodb/mongodb-atlas-local:9.0.4@sha256:3c6b6df4…d4243771`
- `clickhouse/clickhouse-server:24.8-alpine@sha256:b002e56e…614feb5`

## 0. Files (in `~/claude/myprayer/wave-<commit>/`)
- `myprayer-wave-<commit>.bundle`: git bundle of branch `wave-integrated-ticketing` (5cc926b..wave head)
- `MyPrayer-Thermal-Printer-Simulator.zip`: your existing file in `~/Documents/ChatGPT/myprayer/PrintPilotDelivery/` (not re-shipped)
- `SHA256SUMS.txt`

## 1. Verify and check out (new folder; the demo checkout is not changed)
```
cd ~/claude/myprayer/wave-<commit>
shasum -a 256 -c SHA256SUMS.txt
git clone ../myprayer-local-layout-5cc926b myprayer-wave      # the layout checkout as the base (ad09b44 = 5cc926b's changes)
cd myprayer-wave
git fetch ../myprayer-wave-<commit>.bundle wave-integrated-ticketing:wave-integrated-ticketing
git checkout wave-integrated-ticketing
git log --oneline -8                                            # expect the wave commits on top of 5cc926b
```
The bundle's base is `5cc926b`. If `git fetch` reports a missing prerequisite, fetch from the full bundle `myprayer-wave-<commit>-full.bundle` instead (it has the whole history).

## 2. Start the isolated stack
```
cd deploy/local-demo
MYPRAYER_PROJECT=myprayer-wave MYPRAYER_PORT=8095 MYPRAYER_MONGO_PORT=27031 ./up.sh
```
- The first start builds `myprayer-local-web:<commit>` and uses the two cached pinned images. Nothing is pulled if they are cached. `up.sh` fails rather than working around a refused pull.
- `up.sh` writes this folder's own `.env` (new passwords) and `.demo-login`, then runs the stack smoke check and the `$search` / `$vectorSearch` check.
- **Expected:** every login signs in, audit events reach ClickHouse (deduplicated read equals the evidence log), and both search checks pass.

## 3. Checks against the wave stack
The test commands run inside the web container, which carries Node and the dependencies. The test folder is not in the image, so it is mounted read-only from the checkout.
```
P=(docker compose -p myprayer-wave -f compose.yaml)
# Server suite (in-memory stores; no network):
"${P[@]}" run --rm -v "$PWD/../../server/test:/app/test:ro" --no-deps web node --test test/*.test.ts | tail -8
# Evidence chain of the wave stack:
"${P[@]}" exec -T web node src/verify-evidence.ts
```
Then, from the Mac shell, the pilot load and alert check against the wave stack, with a real ClickHouse outage:
```
cd ../../server
set -a; . ../deploy/local-demo/.env; set +a
PILOT_BASE=http://127.0.0.1:8095 MONGODB_URI="mongodb://myprayer:$MONGO_PASSWORD@127.0.0.1:27031/?authSource=admin&directConnection=true" \
MONGODB_DB=myprayer_local_demo CLICKHOUSE_URL=http://127.0.0.1:8123/ CLICKHOUSE_USER=myprayer CLICKHOUSE_PASSWORD="$CLICKHOUSE_PASSWORD" \
PILOT_STEADY_SECONDS=180 PILOT_ALERT_SCALE=0.1 PILOT_OUTAGE=stop-start \
CLICKHOUSE_STOP_CMD="docker stop myprayer-wave-clickhouse-1" CLICKHOUSE_START_CMD="docker start myprayer-wave-clickhouse-1" \
node dev/pilot-load.ts > ~/claude/myprayer/wave-pilot-load-mac.json
```
- **Needs Node 22.** If the Mac has no Node 22, run the same command inside `docker run --rm --network container:myprayer-wave-web-1 -v "$PWD":/w -w /w node:22-alpine ...`. Note that `PILOT_BASE` is then `http://127.0.0.1:8090` (the container's own port).
- **Synthetic roster.** The harness needs the synthetic roster. Start the wave stack with `MYPRAYER_DEMO_ROSTER=synthetic` in `.env` for this step: add the line, then rerun `up.sh`.
- **Mart ports.** The ClickHouse HTTP port (8123) is not published by `compose.yaml`. For the reconciliation step, publish it locally by adding `ports: ["127.0.0.1:18123:8123"]` to the clickhouse service in this checkout only, and use `CLICKHOUSE_URL=http://127.0.0.1:18123/`.

Printer simulator and reference agent (both need Node 20+; the simulator package needs no npm install):
```
unzip ~/Documents/ChatGPT/myprayer/PrintPilotDelivery/MyPrayer-Thermal-Printer-Simulator.zip -d ~/claude/myprayer/sim
node ~/claude/myprayer/sim/thermal-printer-simulator/simulator.js        # panel http://127.0.0.1:9180, RAW 127.0.0.1:9100
# In the wave stack: register an ESC/POS printer, assign it, issue an agent code (docs/modules/printer-agent.md), then:
node agent/print-agent.mjs enroll --server http://127.0.0.1:8095 --institution <temple> --code <CODE> --state ~/claude/myprayer/agent-state.json
node agent/print-agent.mjs run --printer 127.0.0.1:9100 --state ~/claude/myprayer/agent-state.json
```
For the agent tests with the simulator, run the agent test file from the checkout with `THERMAL_SIM_DIR=~/claude/myprayer/sim/thermal-printer-simulator`. The mounted container cannot see the host folder unless it is mounted too: add `-v ~/claude/myprayer/sim/thermal-printer-simulator:/sim:ro -e THERMAL_SIM_DIR=/sim`.

## 4. Stop, keep, or remove the wave stack
```
MYPRAYER_PROJECT=myprayer-wave ./down.sh                          # stop; data kept
docker compose -p myprayer-wave -f compose.yaml down -v           # remove only the wave project's containers and volumes
docker image rm myprayer-local-web:<wave commit>                  # optional: the wave's web image only
```
`-p myprayer-wave` limits every command to the wave project. The demo project `myprayer-local`, its volumes and the pinned images are not affected.

## 5. Rollback
- **Code.** The wave is a branch in a separate checkout. Rolling back means not using it: the demo checkout and its stack stay on `5cc926b`/`ad09b44`. To roll back inside the wave checkout: `git checkout 5cc926b` (or `ad09b44`), then `MYPRAYER_PROJECT=myprayer-wave ./up.sh` rebuilds that commit's image on the wave volumes.
- **Data.** The wave adds MongoDB collections: `policy_versions`, `print_agents`, `print_agent_codes` and `print_agent_jobs`. It also adds fields: `policy` on refunds and exceptions; key rotation fields on gate devices; `cancelledAt` on enrollment codes; `adapter: escpos-agent` and `dots` on printers. Older code ignores the extra fields and collections. Printers registered as `escpos-agent` would not print on older code (its printer type has only the local test adapter), so disable them before rolling back. To return to a clean wave state, use `down -v` on the wave project (step 4).
- **Production.** None. No deployment, no shared services.

## 6. Expected results (from the cloud validation of the same commit)
See the project doc `claude/integrated-wave-2026-12-05.md`: server suite, Chrome and layout suites, the simulator scenarios, and the pilot load figures with real ClickHouse 24.8.14.39. The Mac run is the pinned atlas-local 9.0.4 confirmation.

# MyPrayer local Docker demo (Docker Desktop)

A laptop-only stack for trying the ticketing build in a browser. **Synthetic data only.** Everything is published on `127.0.0.1`.
It runs as its own Compose project, `myprayer-local`, so containers and volumes from other projects are left alone.

| Service | Image | Host port |
|---|---|---|
| `web` | built from `server/`, using this folder's Dockerfile (`node:22-alpine`) | `127.0.0.1:8090` (`MYPRAYER_PORT`) |
| `mongo` | `mongodb/mongodb-atlas-local:9.0.4`, pinned by digest: MongoDB 9.0.4 with `mongot` for search | `127.0.0.1:27029` (optional, for Compass) |
| `clickhouse` | `clickhouse/clickhouse-server:24.8-alpine`, pinned by digest | not published |

## How it works
- **`web`** runs `server/dev/local-stack.ts`:
  - It uses the same module wiring as `src/main.ts`, over MongoDB, and sends audit events to the real local ClickHouse through the scheduled outbox forwarder.
  - It reuses the in-memory demo's people and fixtures (`demoPersonas` in `dev/demo.ts`).
  - It uses the demo's **fixture photo verifier**: any well-formed pair of camera frames passes. No face data exists in this stack.
  - Payments, refunds and printing use the **local simulator, refund provider and test printer**. Physical printer integration is deferred to the final phase.
- **Guard.** `dev/local-stack-guard.ts` refuses to start unless all of these hold:
  - development mode
  - a localhost origin
  - MongoDB and ClickHouse addressed by loopback or a Compose service name
  - a `myprayer_local_*` database that holds only synthetic staff accounts
- **Seeding.** Every start refreshes the demo accounts and their single generated password. Registry records, temple summaries, counters and printers are inserted only if they're missing, so approved changes survive restarts.
- **Restarts.** QR and payment secrets are new on every start, so QR codes from an earlier start no longer verify.

## Use
```sh
deploy/local-demo/up.sh      # pull missing images, build, start, wait for health, seed, stack check, $search/$vectorSearch check
deploy/local-demo/down.sh    # stop; containers and volumes are kept
```
- **Logins.** `up.sh` writes `deploy/local-demo/.env` (generated passwords) and `deploy/local-demo/.demo-login` (URL, logins, password). Both are created with mode 600 and are git-ignored.
- **Deleting this demo's data:** `docker compose -p myprayer-local -f deploy/local-demo/compose.yaml down -v`. This removes only this project's volumes.

## Checks run by `up.sh`
- **`dev/local-stack-smoke.ts`:**
  - `/healthz` answers
  - every demo login signs in and has assignments
  - after the forwarder runs, the ClickHouse `FINAL` row count equals the number of MongoDB evidence events, with none pending
- **`dev/search-smoke.ts`:**
  - Builds a scratch collection in `myprayer_local_search_smoke` with four synthetic offerings and fixed 4-dimension vectors.
  - Creates a `$search` index and a `$vectorSearch` (cosine) index.
  - `$search` for "abhisheka" must return exactly offering 1.
  - `$vectorSearch` for `[1,0,0,0]` must rank offering 1, then offering 4, with descending scores.
  - It prints the running MongoDB version.

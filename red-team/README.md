# My Temple Red Team

Local, synthetic, no deployment. One module at a time; one PR per module.

**Baseline:** PR #96 merged into `main` as `31287e7ea19f385afceab5e7dc6b98664e782841` (PR #94 = `08fadb4`). Every Red Team change starts from this commit.

## Phase 0: clean environment and Golden DC

An isolated stack with exactly one person: the Golden DC.

| Part | Where | Notes |
| --- | --- | --- |
| MongoDB | `127.0.0.1:27117`, database `myprayer_local_redteam` | own data directory in `red-team/.local/mongo` |
| ClickHouse (analytics mart) | `127.0.0.1:8223` | own data directory in `red-team/.local/ch` |
| Staff server | `http://127.0.0.1:8231` behind a local TLS front at `https://localhost:8232` (the address to use) | `server/dev/red-team/stack.ts`, built on the local stack with a one-account seed; `red-team/tls-proxy.mjs` (self-signed, loopback only) so the real HTTPS camera sign-in runs |

Object storage (resolved in Phase 1): `start.sh` also runs a local, private, S3-compatible store (SeaweedFS `weed server -s3`, loopback only, port 8333, bucket `redteam-local`, synthetic keys) whose data lives in `red-team/.local/s3/data`. It persists across restarts and is wiped only by `reset.sh`. Set `WEED` to the binary (from github.com/seaweedfs/seaweedfs releases). Receipt images, guest documents, heritage evidence and media use it. `node server/dev/red-team/s3-check.mjs put|get|delete` proves it with the application's own S3 client (including that anonymous reads are refused).

Isolation: `stack.ts` refuses to start unless the database, ports and origin are exactly the Red Team ones (it can never address the laptop stack on 9443 / `myprayer_laptop` or a deployed host). The demo fixture generators (`dev/demo.ts`, `seedLocalStack`) are not called. SMS, payments, refunds, payouts and printing use the stack's in-process simulators; nothing leaves the machine. Object storage is the local loopback store above; no cloud storage is addressed.

### Initialise, restart, reset (three separate operations)
```sh
export MONGOD=/path/to/mongod CLICKHOUSE=/path/to/clickhouse WEED=/path/to/weed   # binaries
red-team/start.sh   # INITIALISE in an empty environment, RESTART otherwise; serves https://localhost:8232
red-team/stop.sh    # stops the stack, keeps all data
red-team/reset.sh   # RESET: stops the stack, then deletes only the Red Team MongoDB and ClickHouse data; keeps the password file
node server/dev/red-team/verify-clean.mjs [--fresh]       # exits 1 unless exactly 1 DC, 0 temples, no other data
node server/dev/red-team/restart-check.mjs snapshot|compare   # proves a restart changed nothing
```
| Operation | Behaviour |
| --- | --- |
| Initialise | Only in a genuinely empty database (no accounts, credentials, temples or seed event): creates the Golden DC, his credential and one seed audit event. |
| Restart | The Golden DC, his credential and the seed event are all present: nothing is written. Every user, temple, credential, assignment, transaction and audit record is kept; the DC account is never overwritten, authority instruments are not regenerated, the seed event is not duplicated. A password file that no longer matches the stored password only produces a warning. |
| Reset | Explicit only (`reset.sh`). |
| Anything else | A partial or unrecognised state (for example a credential without its account, or a temple without a DC) is refused with the missing items named and the reset instruction; nothing is changed. Logic and tests: `seedPlan` in `server/dev/red-team/golden-dc.ts`, `server/test/red-team-seed.test.ts`. |

Process safety: `start.sh` records pid files under `red-team/.local/pids/`. `stop.sh` and `reset.sh` stop only a recorded process whose command line also names this tool's own data directory or script, never anything found by port number or loose name. `start.sh` refuses to start when a port (27117, 8223, 8231, 8232) is held by a process that is not this tool's, and `reset.sh` refuses to delete data in that case (both tested).

Restart tested: with only the DC, and with an extra person present, `restart-check.mjs` found accounts, credentials and the audit chain unchanged across `stop.sh` + `start.sh`. It must be repeated after temple onboarding in Phase 1.

### Golden DC
| | |
| --- | --- |
| Name / login | Girish Bhat / `syn-girish-bhat` |
| Role | `deputy-commissioner` (the sole Ministry officer, rule ML-1), District Commissioner, Karnataka, Mysuru |
| Contact | fictional mobile in the unallocated 9000 0xxxxx range, `girish.bhat@example.org` |
| Authority | the roster's synthetic instruments (`SYN-AUTH-...`), 5-year validity |
| Password | generated at first start, kept only in `red-team/.local/login-password` |

The seat is a normal business role under the normal authorisation engine, not a superuser. Normal sign-in works: the password form, then the camera panel (in the browser tests Chrome's synthetic camera; this stack's fixture verifier accepts a live camera session and holds no face data; the account carries an opaque synthetic enrolment reference). The camera-free "Development test login" form also works. Accept the self-signed certificate for `localhost:8232`.

### Acceptance evidence
After `reset.sh` + `start.sh` (plan: initialise), `verify-clean.mjs --fresh`: staff accounts 1, Ministry officers 1, Executive Officers 0, other staff 0, temples 0, temple summaries 0, operational records 0, every account synthetic, seed audit event `redteam.golden_dc.seeded` first and the only event.

Browser run (`node dev/red-team/phase0-browser.mjs` from `server/`; needs `npm i --no-save puppeteer-core`), 10 of 10 pass, no console or network errors. Report and screenshots: `red-team/phase0-evidence/`.

| Check | Result |
| --- | --- |
| R1 username + password sign-in, then camera step, lands on the Ministry desk | pass |
| R2 wrong password rejected (page message; API 401) | pass |
| R3 DC name and fictional avatar in the top bar pill and the jobs card | pass |
| R4 avatar also shown after the camera-free sign-in (independent of the camera) | pass |
| R5 first-time welcome: "Welcome, Girish Bhat", Registered 0 / Pending approvals 0 / Active 0, no error banner | pass |
| R6 the "Onboard a temple" button opens the form; with an empty registry the district list holds `mysuru` | pass |
| R7 empty registry message, Ministry menu, and 23 Ministry pages open without errors | pass |
| R8 empty dashboards show zeros; a failing queue is still reported as unavailable (unit test `test/workload.test.ts`) | pass |
| R9 unauthenticated: browsers go to sign-in (302), APIs answer 401, nothing protected leaks | pass |
| R10 sign-out kills the session (old cookie 401), browser goes to sign-in, signing back in works | pass |

### Defects found and fixed in Phase 0
| ID | Finding | Fix |
| --- | --- | --- |
| RT0-D1 | Person's name and avatar never shown. | Top bar pill and jobs card show the name, role and place, with a fictional avatar (`avatar-girish-bhat.svg`, black/white/red/yellow). `Account.avatar` is carried in the session profile; used by Ministry and Temple shells. |
| RT0-D2 | Empty Ministry home showed "Could not load counts for Waiting for my approval". | The approvals list page is not a count source any more (it was reported as a failed queue). The home shows a first-time welcome card while the registry is empty; it goes away once a temple exists. |
| RT0-N1 | Protected page after sign-out showed a 401 page. | Browsers get a 302 to `/staff/sign-in`; APIs and scripts still get 401 JSON. |
| RT0-N2 | Password sign-in unavailable in the stack. | The stack is reached over HTTPS (local TLS front) and the DC has a synthetic enrolment, so the real password + camera flow runs. |

Open note: the Ministry audit page counts sign-in and page-read events as "visible audit events"; expect that number to rise with use.

### Model log
| Activity | Model used | Note |
| --- | --- | --- |
| Environment, seed script, stack wiring, defect fixes | Sonnet 5.5 | Preferred Opus for implementation; this thread is pinned to Sonnet by the project's standing default. Substitution recorded. |
| Browser validation | Sonnet 5.5 | as planned |
| Research and gap analysis | not performed in Phase 0 | |

## Phase 1: onboard the first temple
Sri Vishnu Saraswathy Temple and its first Executive Officer, created by the Golden DC through the application only. Report, research and capability classification, journey report and screenshots are in `red-team/phase1/` (`REPORT.md`, `research-and-capabilities.md`, `journey-report.json`, `shots/`).
```sh
node dev/red-team/phase1/journey.mjs          # from a fresh reset: 17 steps + 9 negative scenarios, writes journey-report.json and shots/
node dev/red-team/phase1/journey2.mjs         # documents, amendment workflow, identity, logo, object store (part B)
node dev/red-team/phase1/journey3.mjs         # DISPOSABLE scenario: two extra temples, ITMS rules, lookup, concurrency, document verification (part C)
node dev/red-team/discard-disposable.mjs --confirm-red-team-local   # removes the part C temples again (Red Team database only)
node dev/red-team/verify-clean.mjs --phase1   # 1 temple, 1 DC, 1 EO, 0 administrators and workers, 0 modules enabled
node dev/red-team/restart-check.mjs snapshot  # then stop.sh, start.sh, restart-check.mjs compare, dev/red-team/phase1/after-restart.mjs
```
The stack's MongoDB now runs as a one-member replica set `rs0` (the product writes in transactions); `start.sh` initiates it once (`dev/red-team/rs-init.mjs`). Golden data: ITMS TM999001, temple id KAR-TM999001, EO `syn-meera-rao` (Meera Rao). Model for Phase 1: Sonnet 5.5 throughout.

## Phase 2: identity and access
The Golden workforce (administrator Arjun Hegde, workers Lakshmi Gowda and Ravi Kumar, next to the EO and the DC), created through the browser, and the hardening of passwords, sessions, recovery, suspension, removal, acting arrangements and staff reports. Report, inventory and test matrix: `red-team/phase2/REPORT.md`; journey reports `journey*-report.json` and `shots/`; provisional rules DD-13 to DD-20 in `DEPARTMENTAL-DECISIONS.md`.
```sh
node dev/red-team/phase2/journey.mjs     # people, photos, first sign-in, lockout, recovery
node dev/red-team/phase2/journey2.mjs    # reset, suspend, separation of duties, sessions
node dev/red-team/phase2/journey4.mjs    # DC recovery codes (/staff/recover), acting-arrangement form
node dev/red-team/phase2/journey5.mjs    # DISPOSABLE person: administrator proposes, EO approves, EO removes
node dev/red-team/discard-disposable.mjs --phase2 --confirm-red-team-local
node dev/red-team/phase2/journey6.mjs    # nine staff reports and cross-temple isolation (after phase1/journey3.mjs, before its discard)
node dev/red-team/verify-clean.mjs --phase2   # 1 temple, 1 DC, 1 EO, 1 administrator, 2 workers, 0 modules
MYPRAYER_IDLE_SECONDS=75 red-team/start.sh    # then phase2/journey3.mjs (idle expiry and the two-minute warning)
```
The EO and every new person now choose their own password at first sign-in (the Phase 1 journey does this). The stack stores uploaded staff photos like production, with the fixture camera verifier, so a new person's photo can be added from the Users & Roles page and they can then sign in.

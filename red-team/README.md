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

Isolation: `stack.ts` refuses to start unless the database, ports and origin are exactly the Red Team ones (it can never address the laptop stack on 9443 / `myprayer_laptop` or a deployed host). The demo fixture generators (`dev/demo.ts`, `seedLocalStack`) are not called. SMS, payments, refunds, payouts and printing use the stack's in-process simulators; nothing leaves the machine. Receipt-image object storage is not configured.

### Start, reset
```sh
export MONGOD=/path/to/mongod CLICKHOUSE=/path/to/clickhouse   # binaries
red-team/start.sh      # generates red-team/.local/login-password on first run (gitignored), seeds the Golden DC, serves https://localhost:8232
red-team/reset.sh      # stops the Red Team MongoDB and ClickHouse and deletes only their Red Team data (the password file is kept)
node server/dev/red-team/verify-clean.mjs --fresh   # exits 1 unless exactly 1 DC and 0 temples
```
`start.sh` after `reset.sh` gives a fresh Golden DC. The seed refuses a database that already holds other people or any temple.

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
After `reset.sh` + `start.sh`, `verify-clean.mjs --fresh`: staff accounts 1, Ministry officers 1, Executive Officers 0, other staff 0, temples 0, temple summaries 0, operational records 0, every account synthetic, seed audit event `redteam.golden_dc.seeded` first and the only event.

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

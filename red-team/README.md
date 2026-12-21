# My Temple Red Team

Local, synthetic, no deployment. One module at a time; one PR per module.

**Baseline:** PR #96 merged into `main` as `31287e7ea19f385afceab5e7dc6b98664e782841` (PR #94 = `08fadb4`). Every Red Team change starts from this commit.

## Phase 0: clean environment and Golden DC

An isolated stack with exactly one person: the Golden DC.

| Part | Where | Notes |
| --- | --- | --- |
| MongoDB | `127.0.0.1:27117`, database `myprayer_local_redteam` | own data directory in `red-team/.local/mongo` |
| ClickHouse (analytics mart) | `127.0.0.1:8223` | own data directory in `red-team/.local/ch` |
| Staff server | `http://localhost:8231` | `server/dev/red-team/stack.ts`, built on the local stack with a one-account seed |

Isolation: `stack.ts` refuses to start unless the database, ports and origin are exactly the Red Team ones (it can never address the laptop stack on 9443 / `myprayer_laptop` or a deployed host). The demo fixture generators (`dev/demo.ts`, `seedLocalStack`) are not called. SMS, payments, refunds, payouts and printing use the stack's in-process simulators; nothing leaves the machine. Receipt-image object storage is not configured.

### Start, reset
```sh
export MONGOD=/path/to/mongod CLICKHOUSE=/path/to/clickhouse   # binaries
red-team/start.sh      # generates red-team/.local/login-password on first run (gitignored), seeds the Golden DC, serves :8231
red-team/reset.sh      # stops the Red Team MongoDB and ClickHouse and deletes only their Red Team data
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

The seat is a normal business role under the normal authorisation engine, not a superuser. Sign in with the "Development test login" form on `/staff/sign-in`; the password form needs the HMAC-keyed credential service that the local stack deliberately omits.

### Acceptance evidence (taken straight after the seed, before browsing)
| Check | Result |
| --- | --- |
| Staff accounts / Ministry officers | 1 / 1 |
| Executive Officers, administrators, workers | 0 |
| Temples (`temple_registry`, `ministry_temple_summary`) | 0 |
| Operational transactions, demo fixtures | 0 |
| Seed audit event `redteam.golden_dc.seeded` | present (sequence 1) |
| DC browser sign-in, sign-out, sign-in | pass |
| Empty temple registry message | pass |
| "Onboard a temple" reachable; district list with an empty registry | pass: lists `mysuru` (a district-scoped DC is offered his own district, so an empty registry does not block onboarding) |
| 23 Ministry pages open for the DC | pass, no 4xx or error banner |
| Environment isolation | verified (guard, ports, own databases) |

Browser run: `node dev/red-team/phase0-browser.mjs` from `server/` (needs `npm i --no-save puppeteer-core`). Latest report and screenshots: `red-team/phase0-evidence/`.

### Defects found
| ID | Severity | Finding | Proposal |
| --- | --- | --- | --- |
| RT0-D1 | low | The person's name is never shown (only "DC" initials and the role); no avatar or profile image. | Show name and avatar in the user menu. |
| RT0-D2 | medium | Ministry home, empty environment: "Could not load counts for Waiting for my approval. Try Refresh." and the "Start here" card points at an empty approvals list. | Return zero counts for an empty scope; make the first step "Onboard your first temple" while the registry is empty. |
| RT0-N1 | note | After sign-out, a protected URL answers 401 with a "Please sign in again" page instead of redirecting to sign-in. | Optional: redirect. |
| RT0-N2 | note | Password sign-in is unavailable in the local stack (no credential HMAC key), so only the development login works. | By design for local; revisit for staging. |

Phase 0 acceptance does not depend on D1 or D2; both are queued for the UX/remediation work.

### Model log
| Activity | Model used | Note |
| --- | --- | --- |
| Environment, seed script, stack wiring | Sonnet 5.5 | Preferred Opus for implementation; this thread is pinned to Sonnet by the project's standing default. Substitution recorded. |
| Browser validation | Sonnet 5.5 | as planned |
| Research and gap analysis | not performed in Phase 0 | |

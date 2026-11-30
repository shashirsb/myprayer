# MyPrayer delivery baseline (2026-11-30)

Branch `claude/myprayer-wave2-baseline` from main `312eeb861839509d3ac784ea8c087505263b9283` ("Connect Wave 2 staff sign-in to camera verification and role workspaces (#7)"). This PR changes documentation only. No application code, access policy or deployment file is modified. Draft until the owner releases it.

## 1. Verified facts

| Item | Result | Evidence |
| --- | --- | --- |
| Main SHA | `312eeb8` | `git rev-parse HEAD` after shallow clone |
| Repository write | Allowed | session repo list reports `can_push: true`; branch created locally |
| Typecheck | Pass | `cd server && npm ci && npm run check` (`tsc --noEmit`, exit 0) |
| Unit/integration tests | 15 of 15 pass | `npm test` (`node --test test/*.test.ts`, about 0.4 s, Node 22.23.5) |
| Staff access service | Present | `server/src/access.ts`, `http.ts`, `roles.ts`, `credentials.ts`, `mongo.ts` |
| Browser sign-in | Present | `server/assets/staff/sign-in.{html,js,css}`; served at `/staff/sign-in` |
| Role workspaces | Present | `assignmentWorkspace()` in `roles.ts` gives `ministry` or `temple`; pages in `ministry.ts`, `temple.ts` |
| CI entry | `.github/workflows/wave2-checks.yml`, on pull requests touching `server/**`, `deploy/wave2/**`, `site/portal.js` | file read |
| Deploy entry | `deploy/gcp/{provision,bootstrap,sync-site}.sh`: a VM polls GitHub `main` about once a minute and serves `site/` only; Wave 2 stack is `deploy/wave2/compose.yaml` | files read |

Verified in code and tests (not by a live run):

- Session creation requires `liveness === true && match === true` for the same attempt, enrollment and photo ID, after password or OTP (`access.ts` `complete()`; tests cover mismatch, no liveness, provider outage, expiry, unbound attempt).
- A development tester never gets an automatic assignment (`assignmentId` stays undefined; `needsAssignment: true`). Confirmed again by the review harness. Production and staging reject the tester and the demo OTP.
- Scope is enforced server-side in `roleDecision()`: institution, jurisdiction, station, shift, case and work order; authority and a different initiator for approval actions. `/v1/access/check` takes only institution and station by design (server README says so).

## 2. Not verified here (environment limits)

- **Full stack not run.** The sandbox proxy blocks Docker Hub (`registry-1.docker.io`), `storage.openvinotoolkit.org` (anti-spoof model) and MongoDB downloads. So `docker build server`, the model smoke check, `deploy/wave2/test-stack.sh` and `test-browser.mjs` did not run. `dockerd` itself starts. Please treat CI on the draft PR as the first real run of those steps, or tell me an allowed registry mirror.
- **Substitute used:** `docs/baseline/review-harness.mjs` runs the real `accessServer` and policy code on an in-memory store with synthetic photo evidence and synthetic accounts, plus headless Chrome. It proves page rendering, scoping and keyboard behaviour, not the camera or MongoDB path.
- The public landing page's hop to `/staff/sign-in` only happens behind the nginx stack (`sub_filter` injects `myprayer-staff-service`). The harness served `site/` directly, so it shows the Wave 1 simulated login instead.

## 3. Identity source: unresolved (paused)

- **"AI Founder – Startup" project rules and its identity, authentication and role source were not found.** The Project "myprayer" has no docs. Google Drive search returned only unrelated Murmur/Agentrex OKR and org-governance specs (for example `3.objective_to_role_architecture_org_governance_specification.md`). They describe Objective/KR roles, not an identity or authentication contract, and I have not mapped them to MyPrayer.
- What MyPrayer actually uses today is first-party: `staff_accounts`, `staff_credentials` (password hash, demo OTP), `roles.ts` (policy `roles-blueprint-v2`), and the photo gateway contract in `server/README.md`. The role `project-core` has no grants and is not treated as a link to any external project.
- Needed from the owner: the file or service contract, or an explicit decision that MyPrayer keeps its own identity store for the first release. No access change has been made.

### Existing pieces and MyPrayer scopes (from code)

| MyPrayer scope | Workspace | Existing roles (examples) | Scope fields enforced |
| --- | --- | --- | --- |
| Ministry (state) | ministry | `state-oversight-reader`, `department-secretariat`, `hrice-commissioner` | institution = state scope |
| Ministry (district) | ministry | `deputy-commissioner`, `assistant-commissioner`, `jurisdiction-reviewer`, `inspector` | jurisdiction (must be assigned) |
| Temple | temple | `executive-officer`, `trustee`, `ticketing-supervisor` | institution |
| Temple staff | temple | `cashier`, `print-operator`, `gate-verifier`, `accommodation-worker` | institution + station (+ shift) |
| Contractor | temple | `works-contractor` | institution + `workOrderId` (required) |

## 4. Artwork inventory and findings

Approved mockups were **not found** in the repo, the Project, or Drive. The only references available are the artwork already in the repo and the `wave-1-reference-layouts` branch, which is an older Wave 1 snapshot containing the same images. Visual review needs the approved mockup files from the owner.

| Surface | Artwork today | Source |
| --- | --- | --- |
| Public landing | `temple-hero.jpg`, `temple-feature.jpg` (Kabbalamma) | `site/assets` |
| Wave 1 staff login (simulated) | `temple-login.jpg` | `site/assets` |
| Public services, module, ticketing, stay cards | `module-1..6`, `ticketing-1..6`, `stay-1..6`, `ticket-1..6`, `overview-hero`, `print-counter` | `site/assets`, referenced from `site/portal.js` |
| Wave 1 photo drawer | `drawer-rangoli.jpg`, `sample-operator.jpg` | `wave1.css`, `portal.js` |
| Ministry (staff service) | hero plus six module images (registry, inspections, finance, governance, performance, audit), base64 JPEG served at `/ministry/art/*` | `server/assets/ministry` |
| **Staff sign-in (staff service)** | **none** | gap |
| **Temple workspace and its drawer (staff service)** | **none**, plain text cards | gap |

Observed with the review harness (1440x900 and 390x844, `docs/baseline/screenshots/`, details in `review-report.json`):

- Every image that is present loads and has non-zero natural size; no horizontal overflow on any page.
- Ministry hero and cards crop with `object-fit: cover`; mobile card crops are legible. Ministry cards stay three columns on mobile (about 155 px wide) and the header wraps ("My assignment").
- Ministry drawer shows nested drill-down (module, temple); the Temple drawer is a single level with a plain "Close" link and no rangoli.
- Ministry modules without a matching permission do not render (state reader sees only Service performance). Finance and audit art could not be viewed with these synthetic roles.
- Keyboard: Tab reaches every control with a visible outline on all pages. Not tested: Esc to close drawers, focus trap and return focus, because the drawers are server-rendered pages rather than dialogs.

## 5. Proposed smallest first release: "Staff access and scoped workspaces"

Scope: staff sign-in (password or dev OTP, then live photo/liveness plus match), explicit role selection, Ministry and Temple workspaces for the roles above, with approved artwork on landing, sign-in, Ministry and Temple views and module cards, and the dynamic right drawer. This is the boundary the repo already draws (Wave 2 service, nothing business-side is wired).

Out of scope: ticketing, finance, audit feeds, approvals and counter printing (the server README says they need business handlers and authority instruments), production enrollment, production cut-over.

End-to-end acceptance:

1. Visitor opens landing, chooses Staff login, reaches `/staff/sign-in` behind the nginx stack.
2. Password (and dev OTP in development only), camera check with front and turn poses, then role selection; no session before a pass.
3. Failed liveness or match, expired challenge, and replay all deny, with audit events.
4. A multi-assignment user must choose a role; switching rotates the session.
5. A Ministry district user sees only their jurisdiction's temples; a temple cashier cannot open `/ministry` (403); a contractor sees only their work order scope.
6. Approved artwork appears on landing, sign-in, Ministry, Temple and module cards, loads on desktop and mobile, and matches the approved mockups; drawer is keyboard operable with Esc and focus return.
7. CI (`wave2-checks.yml`) green on the exact commit, including docker build, model smoke and `test-stack.sh`.

Dependencies and blockers:

- Owner decision on the identity source (section 3).
- Approved mockup files (section 4).
- Network access for Docker Hub, OpenCV Zoo/OpenVINO model hosts and MongoDB in the test environment, or CI as the sole full-stack run.
- A consented enrollment fixture for any real camera test; liveness and match thresholds are only demonstration values.
- The root `README.md` still describes Wave 1 only; update it in the release if you want.

Note: this draft changes only `docs/**`, so `wave2-checks.yml` will not run on it (path filter). The first code change in `server/**` will trigger it.

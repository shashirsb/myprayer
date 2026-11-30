# Milestone 1 evidence: staff access and scoped workspaces (draft)

Owner decisions applied: native MyPrayer identity on the existing Wave 2 implementation; AI Founder and Murmur identity are not dependencies. Nothing here is merged or deployed.

## 1. Identity and authority

- Identity stays first-party: permanent `personId`, password or development-only demo OTP, then mandatory live photo (two-pose liveness plus anti-spoof) and enrolled-face match, then explicit assignment selection for the development test operator. No change was made to these paths or to any role grant.
- **The MyPrayer government roles and responsibilities blueprint document was not found** (Drive, Project, repo). The encoded blueprint is `server/src/roles.ts` (policy `roles-blueprint-v2`); I treated it as the authority and did not alter it. Please supply the document so I can diff the catalogue against it. Until then lifecycle and separation-of-duties checks are against the code, not the source document.
- New tests (all in `server/test/access.test.ts`):
  - assignment lifecycle: not yet valid, expired, revoked, and a contractor whose work-order assignment has lapsed all lose access in the live session;
  - separation of duties for `refund.approve`: no initiator, initiator equals approver, amount above the authority limit, missing authority and expired authority are all denied; a different initiator within the limit is allowed.
- Not implemented (not in the repo and outside this milestone): invite, approve and offboard handlers for `access-administrator` and `grant-approver`. Lifecycle today is roster import (`provision-staff.ts`) plus `validFrom`, `validUntil` and `revoked` enforcement.

## 2. Approved imagery: trace and gaps

Searched Drive by exact title for "Kabbalamma Temple administration overview", "Karnataka temple portal with counter menu open", "Myprayer-E-ticketing-Module" and "Myprayer-Ticketing-Dropdown": **no results**. Broader searches (ticketing, Kabbalamma, mockup, blueprint) found only an unrelated `kabbalamma backup` folder with `send_assets.zip` (2021, not opened). A request to search the Mac's Downloads, Desktop, Documents and Pictures was denied, so mockups stored only there are unlocated. **Those four mockups are still needed.** Until then fidelity is traced through repo history only.

| Asset(s) | First commit | Trace |
| --- | --- | --- |
| `temple-hero`, `temple-feature`, `temple-login`, `module-1..6`, `ticket-1..6` | `57dcbed` Wave 1 portal (PR #1) | Original Wave 1 portal images |
| `overview-hero`, `drawer-rangoli`, `print-counter`, `sample-operator`, `sample-qr`, `ticket-temple-mark`, `stay-1..6`, `ticketing-1..6` | `278b9ef` "Match Wave 1 portal to the supplied mockups" (PR #3) | PR text says staff overview, ticketing dashboard, accommodation dashboard, e-ticket preview and photo-check drawer were built from the supplied artwork. Likely the origin of the four named mockups, not confirmed per file |
| `server/assets/ministry/*.b64` (hero plus six module images) | `d271901` (PR #6) | Ministry preview; no mockup named in the PR |

Applied this milestone (copies in `server/assets/staff/art/`, served from an allow-list at `/staff/art/<name>`, a test asserts they are byte-identical to `site/assets`):

- Staff sign-in: `temple-login` (side panel on desktop, banner on mobile).
- Temple workspace: `temple-hero` banner; area cards use `module-1..6` (ticket, admission, refund to Ticketing; donation, hundi, finance, adjustment to Fund collection; room to Accommodation; ritual to Sevas; meal to Annadana; work, asset, estate to Facilities).
- Right drawers (Temple and Ministry): `drawer-rangoli` in the drawer heading, as in the Wave 1 photo drawer.

Specific gaps to review:

1. No approved artwork for Temple areas without a Wave 1 module: staff, governance, tender, support, audit, photo, device, queue, incident, visitor and others render text-only cards.
2. The mapping of permission areas to the six Wave 1 module images is my judgement, not from a mockup. For example `refund` and `admission` reuse Ticketing art.
3. The ticketing card art is cropped by `object-fit: cover` at about 130 px tall, so lettering on the ticket illustration is partly cut off (see `07-temple-drawer-desktop.png`).
4. Ministry module cards stay a three-column grid on mobile at 390 px (carried over, not changed).
5. The public landing page and its module cards are the Wave 1 site, unchanged here; their Wave 2 hop to `/staff/sign-in` needs the nginx stack (see section 4).
6. Finance and audit Ministry art could not be exercised with the synthetic roles used.

## 3. Right drawer: keyboard focus and Escape

New `server/assets/staff/drawer.js` (served at `/staff/drawer.js`, same-origin, CSP `script-src 'self'`). Drawers are `role="dialog" aria-modal="true"`, the page behind is `inert`, focus moves to the drawer heading on open, Tab and Shift+Tab are trapped, Escape closes, and focus returns to the control that opened it. Verified in headless Chrome at 1440 and 390 px for the Temple area drawer, the Ministry module drawer and the nested Ministry temple drawer: 6 of 6 journeys pass (`keyboard-journeys.json`). Not tested: screen reader output, and the browser's own focus ring on touch devices.

## 4. Checks run (sandbox)

| Command | Result |
| --- | --- |
| `cd server && npm run check` | pass |
| `cd server && npm test` | 19 of 19 pass (was 15; 4 new) |
| `docs/milestone1/review-harness.mjs` (real HTTP and policy code, in-memory store, synthetic photo evidence, headless Chrome) | 16 page shots and 6 keyboard journeys; all images load, no horizontal overflow |

Not run here, and **required before merge**: `docker build server`, the model smoke check, `bash deploy/wave2/test-stack.sh` (MongoDB replica set, packaged stack, browser journey) and real verifier checks. The sandbox proxy blocks Docker Hub, `mirror.gcr.io`, ghcr, quay, ECR, Hugging Face, `storage.openvinotoolkit.org` (anti-spoof model), `repo.mongodb.org` and `downloads.mongodb.org`; only npm, PyPI and the Ubuntu apt mirror respond. No cached images, model files or `mongod` binary exist in the sandbox, and a local OpenCV 5.0 is not the pinned 4.10. The only other local environment is the Mac, where no folders are connected and folder access was denied. PR CI runs these steps on GitHub runners for any change under `server/**` and is the next evidence.

## 5. Backend deployment: plan only (nothing executed)

What exists: `deploy/gcp/provision.sh` creates one e2-micro Debian 12 VM (asia-south1-a, no service account, IAP-only ingress on tcp 22 and 80); `bootstrap.sh` installs nginx and a systemd timer that runs `sync-site.sh` every 60 s. `sync-site.sh` takes `git archive` of **only `site/`** at the main SHA, validates a fixed list of images, and switches a `current` symlink. So **any merge to main auto-publishes `site/` within about a minute, and `server/` and `deploy/wave2/` are never deployed.** This milestone changes no `site/` file, so merging it would deploy no visible change by itself, which is why the backend path below is needed.

What the backend needs (decisions marked):

1. Compute: the Wave 2 container (Node plus OpenCV plus three ONNX models) is too heavy for an e2-micro (shared 0.25 vCPU, 1 GB). Options: Cloud Run or GKE service in asia-south1 from `server/Dockerfile` (**decision**), or a larger VM running `deploy/wave2/compose.yaml`.
2. TLS and origin: session cookies are `__Host-` plus `Secure`, so `PORTAL_ORIGIN` must be an HTTPS origin and the browser camera needs a secure context. The current VM serves plain HTTP behind IAP; a managed HTTPS front end or IAP-protected load balancer is needed.
3. Routing: serve `site/` and proxy `/staff/`, `/v1/`, `/temple`, `/ministry`, `/healthz` to the service, as `deploy/wave2/nginx.conf` does, on one origin.
4. Data: an isolated MongoDB Atlas staging cluster with IP allow-listing or private connectivity and a replica set (roster import uses transactions); secrets (`MONGODB_URI`, `STAFF_CREDENTIAL_HMAC_KEY`) in Secret Manager, not in the repo.
5. Enrollment photos: a private volume or bucket mounted read-only at `PHOTO_REFERENCE_DIR`, outside the repo, with consent and retention decided by the owner.
6. Environment: `MYPRAYER_ENVIRONMENT=staging`, `NODE_ENV=production`; the test operator and demo OTP are rejected in that mode, so the explicit-role test operator is available only in an isolated development deployment.
7. Pipeline: a separate workflow gated on owner release (build and push image, deploy, smoke `/healthz` and `/revision.txt`); the existing minute-timer sync must not be extended to pull `server/`.
8. Pre-merge gates: PR CI green on the exact commit, `test-stack.sh`, and a model evaluation on the target cameras.

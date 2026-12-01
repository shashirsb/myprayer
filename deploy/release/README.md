# Backend release (prepared, inactive)

`.github/workflows/backend-release.yml` deploys the staff service on the approved merge to main. It does nothing until the owner sets the
repository variable `BACKEND_RELEASE_ENABLED=true` plus `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_DEPLOY_SERVICE_ACCOUNT`, `GCP_VM_NAME`, `GCP_ZONE`
and `PORTAL_ORIGIN`, and approves the `production` environment. No cloud resources are created by anything in this folder.

* `remote-deploy.sh` runs on the host: loads the image, starts the candidate on the idle port (8080/8081), checks `/healthz`, `/staff/sign-in`,
  `/v1/staff-config` (module "Identity & Access") and that `/temple`, `/ministry`, `/v1/session` fail closed (503 while `MYPRAYER_FULL_AUTH`
  is not enabled, 401 after cutover), switches the nginx upstream, re-checks through the HTTPS origin, and reverts automatically on failure.
  `rollback` restarts the previous recorded release with the same checks.
* `test-release.sh` exercises success, unhealthy candidate, open protected route, post-switch failure, cutover expectations and rollback with stubs.
* `host-setup.sh` (run once on the VM, as root, inside an IAP SSH session; idempotent) creates the private pilot origin and the co-located private ClickHouse. See "Private ClickHouse" below.
* `test-private-clickhouse.sh` needs Docker (the owner's Mac): real ClickHouse image, TLS success and every failure mode. Not run in CI, never run on the VM.
* `benchmark.sh` measures the verifier container at several CPU/memory limits (see its header for what the workload does and does not represent).

## Host prerequisites (not yet in place; verified GCP state on 2026-11-30: nginx up, Docker up with no containers, nothing on 8080)
1. HTTPS on the portal origin (`__Host-` cookies require Secure) with nginx proxying `/` and `/v1`, `/staff`, `/temple`, `/ministry`, `/audit` to
   the upstream defined in `/etc/nginx/myprayer-upstream.conf` (`set $myprayer_upstream http://127.0.0.1:8080;`). Static site sync stays as is.
2. `/etc/myprayer/runtime.env` (root-only): Mongo URI/DB, `STAFF_CREDENTIAL_HMAC_KEY`, `PORTAL_ORIGIN`, `MYPRAYER_ENVIRONMENT`, photo settings;
   `MYPRAYER_DEV_SHARED_LOGIN`, `MYPRAYER_DEMO_MODE` must be absent in any non-development environment (startup refuses otherwise).
3. Enrollment directory, a service account limited to IAP SSH, and a VM larger than e2-micro. Size it from the benchmark output, re-measured with consented real-face images.

## Private ClickHouse (co-located on the existing VM; no extra VM or paid service)
Images: staff `myprayer-staff:<full commit sha>` (built by the workflow, shipped over IAP SSH as a tar; never pushed to a registry) and `clickhouse/clickhouse-server:24.8-alpine` (the version CI and the Mac run test; pulled by `host-setup.sh` once).

* Dedicated Docker network `myprayer-private`. Members: `myprayer-clickhouse` and the two staff containers `myprayer-staff-8080/8081`. Nothing else may join (a deploy refuses if something does).
* ClickHouse publishes no host port, has no plain-HTTP listener (`http_port` removed) and serves HTTPS only on 8443 inside the network. Its memory is capped for the 8 GB VM.
* One private CA (`/etc/myprayer/pilot-tls/ca.crt`) signs ClickHouse's certificate (name `myprayer-clickhouse`) and the staff origin's (`localhost`). Staff containers mount only the CA certificate read-only and trust it via `NODE_EXTRA_CA_CERTS`. The application and the check never disable verification; `host-setup.sh` and the tests fail if `NODE_TLS_REJECT_UNAUTHORIZED`, `CLICKHOUSE_ALLOW_INSECURE_HTTP`, a shared login, demo mode or full auth appear in `runtime.env`.
* Application login `myprayer_app` has INSERT and SELECT on `myprayer_audit_events` only (SELECT is needed by the reconciliation). The admin login lives in a root-only file and is not used by the application. The ops guide recommends separate write-only and read-only users; this is the pilot simplification.
* `PORTAL_ORIGIN` stays https (`https://localhost:8443` for the pilot, reached through an IAP tunnel; the owner creates the firewall rule for 35.235.240.0/20).
* `remote-deploy.sh` activates all of this when `CLICKHOUSE_URL` is in `runtime.env`; without it the deploy is exactly as before. On deploy it refuses, before starting anything, if the network is missing, has a foreign member, or ClickHouse is not running, is on another network, or publishes/binds any port. After the candidate is healthy it runs the mart check inside the candidate (same network, CA, URL and credentials the application uses): validated TLS, login, table readable. A failure removes the candidate and leaves the live release, nginx upstream and recorded state untouched. Rollback does not need ClickHouse to be up (events queue in the MongoDB outbox) but does need the network to exist.

### What a pre-cutover deployment can and cannot verify
Can: image tag and container start, `/healthz`, `/staff/sign-in`, `/v1/staff-config` (module Identity & Access), `/temple`, `/ministry`, `/v1/session` failing closed with 503, the same checks through the https origin after the nginx switch, ClickHouse reachable over validated TLS with the application login and the mart table present (0 rows on a fresh database), rollback to the previous image.
Cannot (full authentication is deliberately off until the project-end cutover; no staff accounts exist and the shared login is refused outside development): staff sign-in, role-scoped access, and audit events flowing to ClickHouse from real use. Those were verified on synthetic data in the local and Mac packaged runs (ClickHouse drain 128/128, reconciliation 131/131 after outage and replay) and are re-verified at cutover. The service also refuses to start on a database holding synthetic data, so the target database must be empty.

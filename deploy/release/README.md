# Backend release (prepared, inactive)

`.github/workflows/backend-release.yml` deploys the staff service on the approved merge to main. It does nothing until the owner sets the
repository variable `BACKEND_RELEASE_ENABLED=true` plus `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_DEPLOY_SERVICE_ACCOUNT`, `GCP_VM_NAME`, `GCP_ZONE`
and `PORTAL_ORIGIN`, and approves the `production` environment. No cloud resources are created by anything in this folder.

* `remote-deploy.sh` runs on the host: loads the image, starts the candidate on the idle port (8080/8081), checks `/healthz`, `/staff/sign-in`,
  `/v1/staff-config` (module "Identity & Access") and that `/temple`, `/ministry`, `/v1/session` fail closed (503 while `MYPRAYER_FULL_AUTH`
  is not enabled, 401 after cutover), switches the nginx upstream, re-checks through the HTTPS origin, and reverts automatically on failure.
  `rollback` restarts the previous recorded release with the same checks.
* `test-release.sh` exercises success, unhealthy candidate, open protected route, post-switch failure, cutover expectations and rollback with stubs.
* `benchmark.sh` measures the verifier container at several CPU/memory limits (see its header for what the workload does and does not represent).

## Host prerequisites (not yet in place; verified GCP state on 2026-11-30: nginx up, Docker up with no containers, nothing on 8080)
1. HTTPS on the portal origin (`__Host-` cookies require Secure) with nginx proxying `/` and `/v1`, `/staff`, `/temple`, `/ministry`, `/audit` to
   the upstream defined in `/etc/nginx/myprayer-upstream.conf` (`set $myprayer_upstream http://127.0.0.1:8080;`). Static site sync stays as is.
2. `/etc/myprayer/runtime.env` (root-only): Mongo URI/DB, `STAFF_CREDENTIAL_HMAC_KEY`, `PORTAL_ORIGIN`, `MYPRAYER_ENVIRONMENT`, photo settings;
   `MYPRAYER_DEV_SHARED_LOGIN`, `MYPRAYER_DEMO_MODE` must be absent in any non-development environment (startup refuses otherwise).
3. Enrollment directory, a service account limited to IAP SSH, and a VM larger than e2-micro. Size it from the benchmark output, re-measured with consented real-face images.

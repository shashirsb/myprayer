# Run the Wave 2 portal

This stack serves the existing visitor site and the staff service on one origin.
Staff links open password or development OTP sign-in. The internal camera flow asks for a front view and a randomly chosen turn. Both images must match the enrolled face, pass the presentation-attack classifier and satisfy the requested pose change. Camera JPEGs exist only in request and worker memory. A failed, expired or consumed challenge requires fresh sign-in.

1. Prepare an isolated Atlas database and a private directory outside the repository containing a consented, single-face enrollment JPEG named after its opaque enrollment key. The runtime user (UID 1000) needs read access. Restrict administrative write access. Replace the enrollment key on the account when re-enrolling so existing sessions become invalid.
2. Create a private environment file containing MONGODB_URI, MONGODB_DB, STAFF_CREDENTIAL_HMAC_KEY (a random secret of at least 32 bytes), PORTAL_ORIGIN (the browser-visible HTTPS origin), MYPRAYER_ENVIRONMENT=development and NODE_ENV=development. Production uses production for both settings and disables the test account and dummy OTP.
3. Export MYPRAYER_ENV_FILE and MYPRAYER_ENROLLMENTS as absolute paths, and run the commands below from the repository root. Configure the existing HTTPS reverse proxy or private Cloud Shell web preview to forward the configured origin to the stack on loopback port 8080.
4. For a first development deployment, create the test operator using an enrolled person's reference image and a new password of 15–256 characters. Creation is transactional and refuses duplicate accounts. The command reads the password on stdin.

```bash
docker compose -f deploy/wave2/compose.yaml up -d --build
read -rsp 'New test operator password: ' test_password
printf '%s' "$test_password" | docker compose -f deploy/wave2/compose.yaml exec -T staff \
  node dev/provision-tester.ts tester enrollment-key synthetic synthetic
unset test_password
```

Open the visitor site and choose Staff login. Complete either the password or development OTP (demo-000001), allow the camera, follow both poses, and explicitly confirm a role. Use My assignment to switch between Ministry and Temple workspaces or to sign out. District records come from ministry_temple_summary.

Test on the intended cameras with consenting subjects before operational use. Measure false matches, false rejections and presentation attacks against the application's thresholds. The model smoke check only verifies loading and inference. The UI and demo OTP do not establish the identity of a new enrollee. Enrollment and assignment of ordinary staff use the existing trusted administrative data process.

## Provision staff and contractors

A trusted roster administrator creates an account from an approved JSON file and the person's protected enrollment JPEG. A sample record is below. Keep actual rosters and photos outside the source tree. Supply bank, legal and other sensitive approval instruments through the approved authority process.

```json
{"personId":"worker-123","login":"worker123","enrollment":"ref-123","assignments":[{"id":"works-slip","role":"works-contractor","institution":"temple-key","workOrderId":"wo-123","permissions":["work.order.read","work.order.submit"],"validFrom":"2026-11-25T00:00:00Z","validUntil":"2026-12-31T23:59:59Z"}]}
```

Mount the approved file read-only into a one-off staff container and pipe the new password from a hidden prompt. Account and credential creation commit in a single Atlas transaction. Rotation and revocation use the existing staff administration process.

```bash
read -rsp 'New staff password: ' staff_password
printf '%s' "$staff_password" | docker compose -f deploy/wave2/compose.yaml run --rm -T \
  -v "$PWD/approved-roster.json:/run/approved-roster.json:ro" staff node src/provision-staff.ts /run/approved-roster.json
unset staff_password
```

## Receipt image attachment: local object storage

Receipt images are stored only in private S3-compatible object storage. MongoDB keeps the object key and non-binary metadata (see `docs/modules/receipt-image.md`). For local validation:

1. Start MinIO on loopback, pinned to `minio-server=2025.01.20.14.49.07` from conda-forge (`RELEASE.2025-01-20T14-49-07Z`). Use synthetic credentials, no console and a throwaway data directory:
   `MINIO_ROOT_USER=myprayer-local-s3 MINIO_ROOT_PASSWORD=<synthetic> MINIO_BROWSER=off minio server /tmp/minio-data --address 127.0.0.1:9010`
2. Export the store settings for the server or local stack:
   `MYPRAYER_OBJECT_STORE_ENDPOINT=http://127.0.0.1:9010 MYPRAYER_OBJECT_STORE_BUCKET=myprayer-receipt-images-local MYPRAYER_OBJECT_STORE_REGION=us-east-1 MYPRAYER_OBJECT_STORE_ACCESS_KEY_ID=myprayer-local-s3 MYPRAYER_OBJECT_STORE_SECRET_ACCESS_KEY=<synthetic> MYPRAYER_OBJECT_STORE_ALLOW_INSECURE_HTTP=development-only`
3. `node dev/local-stack.ts` creates the bucket as private and logs `receiptImageStore` in `local_stack_ready`. Without these settings, attaching a receipt image is refused and nothing is written to MongoDB.
4. Run the checks:
   - `node dev/mongo-receipt-image-check.ts` (replica set and S3)
   - `node deploy/wave2/test-receipt-image-ui.mjs` (browser; `IMAGE_FIXTURE`, `HD_FIXTURE`, `SHOTS`)
   - `node dev/receipt-image-storage-report.ts` (references resolve, anonymous reads get 403, no binary values in any collection)

Production needs an HTTPS S3-compatible endpoint, a private bucket and credentials. These are not provisioned by this change.

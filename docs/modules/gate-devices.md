# Gate device registry and signed offline scan batches

Temple-scoped registry of gate devices (`src/gate-devices.ts`; stores `dev/gate-devices.ts` and `src/gate-devices-mongo.ts`). Offline scans are confirmed only as a batch signed by an enrolled device. Local only, synthetic data. The authority rules are illustrative.

## Roles (existing temple-scoped roles)
| Who | Permission | Does |
|---|---|---|
| `device-support` | `device.register` | Issues a one-time enrollment code for one gate of their temple, in the counters and printers drawer. |
| Gate staff (`gate-verifier`) | `admission.redeem` | Enter the code on the gate's browser to enroll it. Upload signed batches of offline scans from their gate. |
| `ticketing-supervisor` | `device.manage` | Revokes a device, with a reason. |

## Enrollment (identity pattern: one-time code plus a key held by the device)
- **The code.** It is random, shown once, and valid for 10 minutes. Only a SHA-256 digest is stored, scoped to the issuing temple. It can be used once: using it and creating the device is a single conditional step.
- **Who can use it.** Only gate staff of the same temple whose own gate (station) is the code's gate. Staff at another gate are refused (`gate_mismatch`) without using up the code. A code from another temple is simply unknown (`invalid_code`).
- **The key.** The browser generates an ECDSA P-256 key pair with WebCrypto. The private key is non-exportable and stays in the browser's IndexedDB. Only the public key (JWK x/y) is sent. Anything else is refused (`invalid_key`), including a JWK that contains private material.
- **The device record.** Temple, gate, name, public key, key digest, enrolled by and at, status, and the last accepted batch number.

## Signed batch (`POST /v1/admission/batches`)
- **What is signed.** `MPGB1\n` + JSON `[institution, gate, deviceId, batchId, batchSeq, [[scanId, seq, qr, scannedAt], …]]`, signed with ECDSA P-256 / SHA-256 (IEEE P1363 signature).
- **Checks, in order** (any refusal decides nothing, the scans stay pending on the device, and the refusal is audited under the uploader's temple):
  1. The batch is well formed: 1–200 scans with valid IDs and times (`invalid_batch`).
  2. The device is enrolled at the uploader's own temple. Another temple's device answers like an unknown one (`unknown_device`).
  3. The device's gate equals the uploader's gate, and the batch's declared temple and gate equal the device's (`device_gate_mismatch`).
  4. The device is active (`device_revoked`). Scans signed before a revocation but uploaded after it are refused too; they wait for a supervised exception.
  5. The signature verifies against the stored public key (`invalid_signature`).
  6. **Order:**
     - A new batch must carry a number above the device's last accepted one (`batch_out_of_order`).
     - A jump is accepted and flagged `batch_gap`.
     - The same batch ID with different content is refused (`batch_conflict`).
- **Idempotency.**
  - Resending an accepted batch returns its stored results (`replayed: true`) and decides nothing again.
  - A batch accepted but not yet finished answers `batch_in_progress` for one minute, since another request may still be deciding it. After that it counts as interrupted (for example, the server stopped): exactly one resend claims it atomically and decides it again, and every scan is idempotent by scan ID. This was corrected in the forwarder commit. Before, concurrent resends of a batch still in processing each re-ran the decisions. Admission safety held, but the "one decision per batch" contract did not; it showed up once on MongoDB 7.0.34.
  - Concurrent uploads of one batch produce one decision; the others get `batch_in_progress` or the stored results.
  - The same scans under a new batch ID are idempotent by scan ID.
- **Decisions.** The admission service decides each scan, in device order, against the server clock and the latest ticket state, with the admission window and one admission per ticket as before. Scans carry the flags `offline` and `signed_batch` (plus any window or replay flags), and the audit records the batch ID and device ID.
- **Unsigned replay is closed.** `POST /v1/admission/replay` refuses with `signed_batch_required` and is audited.

## Gate browser (`assets/staff/gate.js`)
- The gate drawer shows whether this browser is enrolled for this gate, and offers enrollment with a code.
- Offline scans queue as before. On reconnect the queue becomes one signed batch, numbered per device.
- The batch is kept until the server answers, so a retry resends exactly the same batch.
- A refused batch keeps the scans pending and says why. Nobody is admitted on a pending scan.

## Tests
- `test/gate-devices.test.ts`:
  - enrollment: codes, reuse, other gate, expiry, other temple, bad keys, roles
  - a signed batch decided on the server clock and the latest ticket state
  - signature verification: tampered, wrong key, forged ID, garbage, unsigned replay
  - ordering and idempotency: resend, duplicate content, conflict, stale, gap, in-batch order, concurrent uploads
  - revocation and scope: other gate, other temple, revoked, drawer
- The existing offline tests now replay through enrolled devices (`test/signed-replay.ts`).
- Replica-set check "gate devices on MongoDB": one device per code under concurrent enrollment, one decision per batch under concurrent uploads, one batch per number, forged, revoked and foreign batches refused, indexes, codes stored only as digests.
- Chrome walkthrough, screenshots gd1–gd5. The gate and window walkthroughs enroll their gate browser before going offline.

## Later
- Supervised exceptions for refused batches (for example a revoked device's pending scans).
- Device key rotation, and an enrollment-code list with cancellation.

## Enrollment codes: list and cancel (wave 2026-12-05)
- **Listing.** The Devices page lists outstanding one-time codes: unused, uncancelled and unexpired. It shows gate, device name, issuer, expiry and a reference (the first 16 hex characters of the code digest). The code itself is never stored or shown again.
- **Cancelling.** Device support (`device.register`) or a supervisor (`device.manage`) of the same temple can cancel a code with a reason (`POST /v1/gate-devices/codes/cancel`, evidenced as `ticketing.gate_device.enrollment_code.cancel`).
  - Refused when the code was already used, cancelled or has expired (`code_not_outstanding`, 409).
  - Another temple's code answers like a missing one (404).
  - Cancel and enrollment are conditional writes on the same record (in MongoDB, enrollment is a transaction whose update also requires the code to be uncancelled). Of a concurrent cancel and enrollment exactly one succeeds; of two concurrent cancels exactly one succeeds.

## Key rotation (wave 2026-12-05)
- **Who.** The enrolled device rotates its own key (`POST /v1/gate-devices/rotate`), through gate staff at the device's own gate and temple (`admission.redeem`). Supervisors and support cannot rotate (they do not hold the device key).
  - Another temple's device answers `unknown_device`; another gate gets `device_gate_mismatch`. A revoked device cannot rotate.
- **What the device sends:**
  - a new P-256 public key
  - a rotation ID
  - the current key version
  - `nextBatchSeq`: the first batch number the new key will sign
  - two ECDSA signatures over `MPGR1\n[institution, gate, device, rotationId, keyVersion, nextBatchSeq, [x, y]]`, one by the current key and one by the new key (possession of both)
- **Server checks:**
  - both signatures
  - the key version (compare-and-set on the device version; of two concurrent rotations one wins, the other gets `stale_version`)
  - `nextBatchSeq` within last accepted + 1 … + 1001
  - the new key is not the current key or a retired key (`key_reused`)
- **Retries.** Idempotent by rotation ID: a retry returns the same device with `replayed`. The browser keeps the new key as `pending-key` until the server confirms, so a lost answer resends the same rotation.
- **Old keys.**
  - The retired key is kept with its batch range (`fromSeq … nextBatchSeq − 1`). Batches numbered in that range, signed offline before the rotation, are still accepted until `acceptUntil`: **7 days, a pilot default to confirm**.
  - After that, such a batch is authentic but too late: it is kept as quarantined evidence (`retired_key_expired`), and decides nothing.
  - The old key cannot sign batch numbers from `nextBatchSeq` on (`invalid_signature`).
  - Revocation still stops every key (`device_revoked`, quarantined as before).
- **Audit.** `ticketing.gate_device.rotate_key` records old and new key digest prefixes, versions, `nextBatchSeq` and the retired key's acceptance limit. Batch events carry the key version and `retiredKey` when an old key signed them.
- **Tests:** `server/test/gate-devices.test.ts`:
  - listing and cancel (refusals, the cancel/enroll race, duplicate cancels, expiry, another temple)
  - rotation (wrong old or new key, scope, numbers, key reuse, the rotation race, the replay, backlog accepted under the retired key, the old key refused for new numbers)
  - grace expiry quarantined; revocation after rotation

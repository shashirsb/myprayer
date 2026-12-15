// Gate device registry and signed offline scan batches (docs/modules/gate-devices.md). Temple-scoped, using the existing roles:
//   ticketing-supervisor device.register   (also the retired device-support role) issues a one-time enrollment code for one gate of their temple
//   gate-verifier        admission.redeem  enrolls their gate's browser with the code (the device generates its own ECDSA P-256 key pair;
//                                          the private key never leaves the device) and uploads signed batches of offline scans
//   ticketing-supervisor device.manage     revokes a device with a reason
// A batch is accepted only from an active device enrolled at the uploader's own temple and gate, with a valid signature over the
// canonical batch, and in batch order (a batch number not above the device's last accepted one is refused unless it is the same batch
// again). Accepted scans are then decided one by one by the admission service against the server clock and the latest ticket state,
// idempotently by scan ID; a resent batch returns its stored results. Refused batches decide nothing: their scans stay pending.
// Every allowed and refused action is evidenced (refusals under the actor's own temple).
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import type { makeAdmission } from './admission.ts';
import type { EvidenceInput } from './evidence.ts';
import { tenantEvent } from './registry.ts';
import { grantedPermissions, policyVersion, roleDecision } from './roles.ts';

export type GateDevice = {
  institution: string; jurisdiction?: string; id: string; gate: string; name: string; status: 'active' | 'revoked';
  publicKey: { kty: 'EC'; crv: 'P-256'; x: string; y: string }; keyDigest: string;
  enrolledBy: string; enrolledAt: string; lastBatchSeq: number; version: number;
  revokedBy?: string; revokedAt?: string; revokedReason?: string;
  // Key rotation (absent on devices enrolled before rotation existed = key version 1 from batch 1). The current key signs batches numbered
  // keyFromSeq and later; each retired key keeps the batch numbers it was used for, accepted until `acceptUntil` (offline backlog).
  keyVersion?: number; keyFromSeq?: number; lastRotationId?: string;
  retiredKeys?: { keyVersion: number; publicKey: GateDevice['publicKey']; keyDigest: string; fromSeq: number; untilSeq: number; retiredAt: string; acceptUntil: string }[];
};
export type Enrollment = { digest: string; institution: string; jurisdiction?: string; gate: string; name: string; createdBy: string; expiresAt: string; usedAt?: string; deviceId?: string;
  cancelledAt?: string; cancelledBy?: string; cancelReason?: string };
export type BatchRecord = {
  institution: string; deviceId: string; batchId: string; batchSeq: number; messageDigest: string; gate: string; status: 'processing' | 'decided';
  receivedAt: string; by: string; flags: string[]; scanIds: string[]; results?: unknown[]; claimedAt?: string;
};
// A revoked device's correctly signed batch: kept as evidence only. Its scans are never decided; staff resolve the record with a reason,
// and the visitor's current ticket must be scanned again at a trusted gate (online, or an active enrolled device) before any admission.
export type Quarantine = {
  id: string; institution: string; jurisdiction?: string; gate: string; deviceId: string; batchId: string; batchSeq: number; messageDigest: string;
  receivedAt: string; by: string; scans: { scanId: string; seq: number; scannedAt: string; codeDigest: string; ticketNumber?: string }[];
  status: 'quarantined' | 'resolved'; resolvedBy?: string; resolvedAt?: string; resolution?: string;
  // Gate staff cleared the batch's pending scans on the device (audited, with a reason); independent of the resolution, admits nobody.
  localClearedBy?: string; localClearedAt?: string; localClearReason?: string;
};
export interface GateDeviceStore {
  devices(institution: string): Promise<GateDevice[]>;
  device(institution: string, id: string): Promise<GateDevice | null>;
  insertEnrollment(e: Enrollment): Promise<void>;
  // Codes issued in the temple (bounded); the caller filters outstanding ones.
  enrollmentsAt(institution: string): Promise<Enrollment[]>;
  // Cancels a code only while it is unused, uncancelled and unexpired at `now`; false otherwise. Enrollment refuses a cancelled code,
  // and of a concurrent cancel and enrollment exactly one succeeds.
  cancelEnrollment(institution: string, digest: string, now: string, patch: Pick<Enrollment, 'cancelledAt' | 'cancelledBy' | 'cancelReason'>): Promise<boolean>;
  // Compare-and-set on the device version (active devices only): the new key replaces the current one, which joins retiredKeys.
  rotateKey(institution: string, id: string, version: number, patch: Partial<GateDevice>): Promise<boolean>;
  // Marks the code used and creates the device in one step; null if the code is unknown, used or expired at `now`.
  enroll(digest: string, now: string, device: (e: Enrollment) => GateDevice): Promise<GateDevice | null>;
  revoke(institution: string, id: string, version: number, patch: Partial<GateDevice>): Promise<boolean>;
  batch(institution: string, deviceId: string, batchId: string): Promise<BatchRecord | null>;
  // Records a new batch and moves the device's last batch number to batchSeq, only if batchSeq is above it; false otherwise
  // (or when the batch ID already exists).
  acceptBatch(record: BatchRecord): Promise<'accepted' | 'stale' | 'exists'>;
  finishBatch(institution: string, deviceId: string, batchId: string, results: unknown[]): Promise<void>;
  // Claims an accepted but unfinished batch for recovery, only if nobody has worked on it since `staleBefore`; false otherwise.
  claimResume(institution: string, deviceId: string, batchId: string, staleBefore: string, now: string): Promise<boolean>;
  record(event: EvidenceInput): Promise<void>;
  // One record per (temple, device, batch ID); returns the existing record for a resend.
  quarantine(q: Quarantine): Promise<Quarantine>;
  quarantined(institution: string): Promise<Quarantine[]>;
  resolveQuarantine(institution: string, id: string, patch: Partial<Quarantine>): Promise<boolean>;
  // Records the device-side clearing once; false if already recorded.
  clearQuarantineLocal(institution: string, id: string, patch: Partial<Quarantine>): Promise<boolean>;
}

// The exact bytes a device signs (browser and server build the same string). Version tag first, then a JSON array in fixed order.
// Key rotation message, signed by both the current key (possession of the enrolled key) and the new key (possession of the new one).
export function rotationMessage(r: { institution: string; gate: string; deviceId: string; rotationId: string; keyVersion: number; nextBatchSeq: number; publicKey: { x: string; y: string } }) {
  return 'MPGR1\n' + JSON.stringify([r.institution, r.gate, r.deviceId, r.rotationId, r.keyVersion, r.nextBatchSeq, [r.publicKey.x, r.publicKey.y]]);
}
export function batchMessage(b: { institution: string; gate: string; deviceId: string; batchId: string; batchSeq: number; scans: { scanId: string; seq: number; qr: string; scannedAt: string }[] }) {
  return 'MPGB1\n' + JSON.stringify([b.institution, b.gate, b.deviceId, b.batchId, b.batchSeq, b.scans.map(s => [s.scanId, s.seq, s.qr, s.scannedAt])]);
}
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const b64url = /^[A-Za-z0-9_-]+$/;
const text = (value: unknown, min: number, max: number) => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max ? value.trim() : null;
const gatePattern = /^[A-Za-z0-9_-]{3,64}$/, batchIdPattern = /^[A-Za-z0-9_-]{8,64}$/, scanIdPattern = /^[A-Za-z0-9_-]{8,64}$/;
type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
type Operation = { actor: Actor; at: Date; action: string; correlation: string };
const explicit = new Set(['code_not_outstanding', 'invalid_rotation', 'key_reused', 'retired_key_expired', 'invalid_code', 'gate_mismatch', 'device_revoked', 'unknown_device', 'device_gate_mismatch', 'invalid_signature', 'batch_conflict',
  'batch_out_of_order', 'batch_in_progress', 'invalid_batch', 'invalid_key', 'reason_required', 'stale_version', 'already_revoked', 'invalid_gate', 'invalid_name', 'signed_batch_required', 'already_resolved', 'gate_scope_mismatch', 'already_cleared']);
// The ticket number a scanned code names (for the quarantine record only; never used to decide anything).
const numberIn = (qr: string) => { try { const n = JSON.parse(Buffer.from(qr.split('.')[1] ?? '', 'base64url').toString('utf8')).n; return typeof n === 'string' ? n.slice(0, 80) : undefined; } catch { return undefined; } };
const enrollmentSeconds = 10 * 60;
// How long a retired key's signatures are still accepted for the batch numbers it covered (an offline backlog uploaded late).
// Pilot default, flagged for sign-off in docs/modules/gate-devices.md.
export const retiredKeyGraceSeconds = 7 * 86400;
const rotationIdPattern = /^[A-Za-z0-9_-]{8,64}$/;
const keyDigestOf = (key: { crv: string; x: string; y: string }) => sha(JSON.stringify([key.crv, key.x, key.y]));
const verifyWith = (key: GateDevice['publicKey'], message: string, signature: string) => {
  try { return verify('sha256', Buffer.from(message), { key: createPublicKey({ key, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')); } catch { return false; }
};
// The key that must have signed batch number `seq`: the current key from keyFromSeq on, otherwise the retired key covering it.
export function keyForBatch(d: GateDevice, seq: number) {
  if (seq >= (d.keyFromSeq ?? 1)) return { key: d.publicKey, keyVersion: d.keyVersion ?? 1, retired: null };
  const r = (d.retiredKeys ?? []).find(k => seq >= k.fromSeq && seq <= k.untilSeq);
  return r ? { key: r.publicKey, keyVersion: r.keyVersion, retired: r } : null;
}

export function makeGateDevices(store: GateDeviceStore, access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>, admission: Pick<ReturnType<typeof makeAdmission>, 'decideOffline'>,
  options: { clock?: () => Date; registry?: { temple(id: string): Promise<{ jurisdiction?: string } | null> }; resumeAfterMs?: number } = {}) {
  const clock = options.clock ?? (() => new Date());
  const resumeAfterMs = options.resumeAfterMs ?? 60_000;
  // A device (and any quarantine record) carries its temple's jurisdiction from the registry, not the issuer's assignment.
  const templeJurisdiction = async (institution: string, fallback?: string) => (await options.registry?.temple(institution))?.jurisdiction ?? fallback;
  const operation = async (session: string, action: string): Promise<Operation> => ({ actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() });
  const own = (op: Operation) => op.actor.assignment ? { id: op.actor.assignment.institution, jurisdiction: op.actor.assignment.jurisdiction } : undefined;
  const event = (op: Operation, outcome: EvidenceInput['outcome'], record?: string, detail?: EvidenceInput['detail']): EvidenceInput =>
    tenantEvent(op.actor, { action: op.action, outcome, record, correlation: op.correlation, at: op.at, policyVersion, detail }, own(op));
  async function refuse(op: Operation, reason: string, status: number, record?: string, detail: EvidenceInput['detail'] = {}): Promise<never> {
    await store.record({ ...event(op, 'denied', record, detail), reason });
    throw new AccessError(status, status === 403 && !explicit.has(reason) ? 'permission_denied' : reason);
  }
  const allowedHere = (op: Operation, permission: string) => {
    const { assignment, personId } = op.actor;
    return !!assignment && !!roleDecision(assignment, permission, { institution: assignment.institution, jurisdiction: assignment.jurisdiction,
      ...(assignment.station ? { station: assignment.station } : {}) }, personId, op.at);
  };
  async function require(op: Operation, permission: string) {
    if (allowedHere(op, permission)) return op.actor.assignment!;
    return refuse(op, op.actor.assignment ? 'permission_denied' : 'assignment_required', 403, undefined, { permission });
  }
  const view = (d: GateDevice) => ({ id: d.id, gate: d.gate, name: d.name, status: d.status, enrolledAt: d.enrolledAt, enrolledBy: d.enrolledBy, lastBatchSeq: d.lastBatchSeq,
    keyDigest: d.keyDigest.slice(0, 16), version: d.version, keyVersion: d.keyVersion ?? 1, keyFromSeq: d.keyFromSeq ?? 1, retiredKeys: (d.retiredKeys ?? []).length, ...(d.status === 'revoked' ? { revokedAt: d.revokedAt, revokedReason: d.revokedReason } : {}) });

  return {
    async overview(session: string) {
      const op = await operation(session, 'ticketing.gate_device.read');
      const assignment = op.actor.assignment;
      const canRegister = allowedHere(op, 'device.register'), canManage = allowedHere(op, 'device.manage');
      if (!canRegister && !canManage) return refuse(op, assignment ? 'permission_denied' : 'assignment_required', 403);
      const now = op.at.toISOString();
      // Outstanding one-time codes: unused, uncancelled, unexpired. The code itself is never stored; the reference is its digest prefix.
      const codes = (await store.enrollmentsAt(assignment!.institution)).filter(e => !e.usedAt && !e.cancelledAt && e.expiresAt > now)
        .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt)).map(e => ({ ref: e.digest.slice(0, 16), gate: e.gate, name: e.name, createdBy: e.createdBy, expiresAt: e.expiresAt }));
      return { canRegister, canManage, codes, devices: (await store.devices(assignment!.institution)).sort((a, b) => a.gate.localeCompare(b.gate) || a.enrolledAt.localeCompare(b.enrolledAt)).map(view) };
    },
    // Cancel an outstanding code (device support or supervisors of the code's own temple), with a reason. A code of another temple, a used,
    // expired or already cancelled code is refused; a concurrent enrollment and cancellation cannot both succeed.
    async cancelCode(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.gate_device.enrollment_code.cancel');
      const assignment = op.actor.assignment;
      if (!allowedHere(op, 'device.register') && !allowedHere(op, 'device.manage')) return refuse(op, assignment ? 'permission_denied' : 'assignment_required', 403);
      const ref = typeof body.code === 'string' && /^[0-9a-f]{16}$/.test(body.code) ? body.code : '';
      const reason = text(body.reason, 5, 300);
      if (!reason) return refuse(op, 'reason_required', 400, ref || undefined);
      const e = ref ? (await store.enrollmentsAt(assignment!.institution)).find(x => x.digest.startsWith(ref)) : undefined;
      if (!e) return refuse(op, 'not_found', 404, undefined, { requested: ref });
      const now = op.at.toISOString();
      if (!await store.cancelEnrollment(e.institution, e.digest, now, { cancelledAt: now, cancelledBy: op.actor.personId, cancelReason: reason })) {
        return refuse(op, 'code_not_outstanding', 409, ref, { gate: e.gate, used: !!e.usedAt, cancelled: !!e.cancelledAt, expired: e.expiresAt <= now });
      }
      await store.record(event(op, 'allowed', ref, { gate: e.gate, name: e.name, reason, issuedBy: e.createdBy, expiresAt: e.expiresAt }));
      return { code: ref, gate: e.gate, status: 'cancelled' as const };
    },
    // Key rotation, initiated by the enrolled device itself (gate staff at the device's own gate and temple). The device proves possession
    // of its current key and of the new one; it names the first batch number the new key will sign, so batches it already signed offline
    // with the old key (lower numbers) are still accepted for the grace period. Revoked devices cannot rotate. Idempotent by rotation ID.
    async rotateKey(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.gate_device.rotate_key');
      const assignment = await require(op, 'admission.redeem');
      const deviceId = String(body.device ?? '').slice(0, 64), rotationId = typeof body.rotationId === 'string' && rotationIdPattern.test(body.rotationId) ? body.rotationId : '';
      const jwk = body.publicKey as Record<string, unknown> | undefined;
      const oldSignature = typeof body.oldSignature === 'string' && b64url.test(body.oldSignature) ? body.oldSignature : '';
      const newSignature = typeof body.newSignature === 'string' && b64url.test(body.newSignature) ? body.newSignature : '';
      const keyVersion = Number(body.keyVersion), nextBatchSeq = Number(body.nextBatchSeq);
      let key: GateDevice['publicKey'];
      try {
        if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.x !== 'string' || typeof jwk.y !== 'string' || !b64url.test(jwk.x) || !b64url.test(jwk.y) || 'd' in jwk) throw new Error();
        key = { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
        createPublicKey({ key, format: 'jwk' });
      } catch { return refuse(op, 'invalid_key', 400, deviceId || undefined); }
      if (!rotationId || !oldSignature || !newSignature || !Number.isSafeInteger(keyVersion) || !Number.isSafeInteger(nextBatchSeq)) return refuse(op, 'invalid_rotation', 400, deviceId || undefined);
      const device = await store.device(assignment.institution, deviceId);
      if (!device) return refuse(op, 'unknown_device', 403, undefined, { deviceId });
      if (device.gate !== assignment.station) return refuse(op, 'device_gate_mismatch', 403, device.id, { deviceGate: device.gate, uploaderGate: assignment.station ?? '' });
      if (device.status !== 'active') return refuse(op, 'device_revoked', 403, device.id);
      const newDigest = keyDigestOf(key);
      const detail = { rotationId, keyVersion, nextBatchSeq, newKeyDigest: newDigest.slice(0, 16) };
      // A retry of a completed rotation answers with the same result and changes nothing.
      if (device.lastRotationId === rotationId) {
        if (device.keyDigest !== newDigest) return refuse(op, 'invalid_rotation', 409, device.id, { ...detail, reason: 'rotation_id_reused' });
        await store.record(event(op, 'allowed', device.id, { ...detail, replayed: true }));
        return { ...view(device), replayed: true };
      }
      const current = device.keyVersion ?? 1;
      if (keyVersion !== current) return refuse(op, 'stale_version', 409, device.id, { ...detail, currentKeyVersion: current });
      if (nextBatchSeq < device.lastBatchSeq + 1 || nextBatchSeq > device.lastBatchSeq + 1001) return refuse(op, 'invalid_rotation', 400, device.id, { ...detail, lastBatchSeq: device.lastBatchSeq });
      if (newDigest === device.keyDigest || (device.retiredKeys ?? []).some(k => k.keyDigest === newDigest)) return refuse(op, 'key_reused', 409, device.id, detail);
      const message = rotationMessage({ institution: device.institution, gate: device.gate, deviceId: device.id, rotationId, keyVersion, nextBatchSeq, publicKey: key });
      if (!verifyWith(device.publicKey, message, oldSignature) || !verifyWith(key, message, newSignature)) return refuse(op, 'invalid_signature', 403, device.id, detail);
      const at = op.at.toISOString();
      const retired = { keyVersion: current, publicKey: device.publicKey, keyDigest: device.keyDigest, fromSeq: device.keyFromSeq ?? 1, untilSeq: nextBatchSeq - 1, retiredAt: at,
        acceptUntil: new Date(op.at.getTime() + retiredKeyGraceSeconds * 1000).toISOString() };
      const patch: Partial<GateDevice> = { publicKey: key, keyDigest: newDigest, keyVersion: current + 1, keyFromSeq: nextBatchSeq, lastRotationId: rotationId,
        retiredKeys: [...(device.retiredKeys ?? []), retired].filter(k => k.untilSeq >= k.fromSeq).slice(-5) };
      if (!await store.rotateKey(device.institution, device.id, device.version, patch)) return refuse(op, 'stale_version', 409, device.id, detail);
      await store.record(event(op, 'allowed', device.id, { ...detail, gate: device.gate, oldKeyDigest: device.keyDigest.slice(0, 16), oldKeyVersion: current, newKeyVersion: current + 1,
        retiredKeyAcceptUntil: retired.acceptUntil }));
      return view({ ...device, ...patch, version: device.version + 1 });
    },
    // One-time code (shown once) to enroll one device at one gate of the issuer's temple; valid for 10 minutes.
    async issueCode(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.gate_device.enrollment_code');
      const assignment = await require(op, 'device.register');
      const gate = typeof body.gate === 'string' && gatePattern.test(body.gate) ? body.gate : null, name = text(body.name, 3, 60);
      if (!gate) return refuse(op, 'invalid_gate', 400);
      if (!name) return refuse(op, 'invalid_name', 400, undefined, { gate });
      const code = randomBytes(9).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10).padEnd(10, '7');
      const expiresAt = new Date(op.at.getTime() + enrollmentSeconds * 1000).toISOString();
      await store.insertEnrollment({ digest: sha(assignment.institution + ':' + code), institution: assignment.institution, jurisdiction: await templeJurisdiction(assignment.institution, assignment.jurisdiction), gate, name, createdBy: op.actor.personId, expiresAt });
      await store.record(event(op, 'allowed', undefined, { gate, name, expiresAt }));
      return { code, gate, name, expiresAt };
    },
    // The gate's browser enrolls itself: gate staff of the code's own temple and gate, presenting the device's public key.
    async enroll(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.gate_device.enroll');
      const assignment = await require(op, 'admission.redeem');
      const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
      const jwk = body.publicKey as Record<string, unknown> | undefined;
      let key: GateDevice['publicKey'];
      try {
        if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.x !== 'string' || typeof jwk.y !== 'string' || !b64url.test(jwk.x) || !b64url.test(jwk.y) || 'd' in jwk) throw new Error();
        key = { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
        createPublicKey({ key, format: 'jwk' });   // must be a valid point on the curve
      } catch { return refuse(op, 'invalid_key', 400); }
      // Look the code up within the enroller's own temple only; check its gate before using it, so a wrong gate does not burn the code.
      const digest = sha(assignment.institution + ':' + code);
      const now = op.at.toISOString();
      let mismatch = false;
      const device = await store.enroll(digest, now, e => {
        if (e.gate !== assignment.station) { mismatch = true; throw new Error('gate_mismatch'); }
        return { institution: e.institution, jurisdiction: e.jurisdiction, id: 'gd-' + randomBytes(8).toString('hex'), gate: e.gate, name: e.name, status: 'active', publicKey: key,
          keyDigest: sha(JSON.stringify([key.crv, key.x, key.y])), enrolledBy: op.actor.personId, enrolledAt: now, lastBatchSeq: 0, version: 1 };
      }).catch(error => { if (mismatch) return 'gate_mismatch' as const; throw error; });
      if (device === 'gate_mismatch') return refuse(op, 'gate_mismatch', 403, undefined, { gate: assignment.station ?? '' });
      if (!device) return refuse(op, 'invalid_code', 400);
      await store.record(event(op, 'allowed', device.id, { gate: device.gate, name: device.name, keyDigest: device.keyDigest.slice(0, 16) }));
      return view(device);
    },
    // Quarantined batches of revoked devices in the caller's temple (exception approvers).
    async quarantineQueue(session: string) {
      const op = await operation(session, 'ticketing.gate_device.quarantine.read');
      // Listing needs the permission in the caller's own temple (deciding anything is checked per record, with its gate).
      const { assignment } = op.actor;
      if (!assignment || !grantedPermissions(assignment).includes('admission.exception.approve')) return refuse(op, assignment ? 'permission_denied' : 'assignment_required', 403);
      return (await store.quarantined(assignment.institution)).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    },
    // Gate staff at the device's own gate clear the batch's pending scans on that device, with a reason. This is the record of the
    // device-side queue being emptied: it admits nobody and does not resolve the quarantine (an approver does that). The visitors' current
    // tickets must be scanned again at a trusted gate. The device is identified by its ID and the batch ID it sent.
    async clearQuarantineLocal(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.gate_device.quarantine.clear_local');
      const assignment = await require(op, 'admission.redeem');
      const deviceId = String(body.device ?? '').slice(0, 64), batchId = String(body.batch ?? '').slice(0, 64), reason = text(body.reason, 5, 300);
      if (!reason) return refuse(op, 'reason_required', 400, deviceId, { batchId });
      const q = (await store.quarantined(assignment.institution)).find(x => x.deviceId === deviceId && x.batchId === batchId);
      if (!q) return refuse(op, 'not_found', 404, undefined, { deviceId, batchId });
      if (q.gate !== assignment.station) return refuse(op, 'gate_scope_mismatch', 403, q.id, { gate: q.gate });
      if (q.localClearedAt) return refuse(op, 'already_cleared', 409, q.id);
      const at = op.at.toISOString();
      if (!await store.clearQuarantineLocal(q.institution, q.id, { localClearedBy: op.actor.personId, localClearedAt: at, localClearReason: reason })) return refuse(op, 'already_cleared', 409, q.id);
      await store.record(event(op, 'allowed', q.id, { deviceId, batchId, gate: q.gate, scans: q.scans.length, reason, admission: 'requires_fresh_scan_at_trusted_gate' }));
      return { quarantine: q.id, cleared: q.scans.map(s => s.scanId), admission: 'requires_fresh_scan_at_trusted_gate' };
    },
    // Resolve a quarantined record with an audit reason. Never admits: the current ticket must be scanned again at a trusted gate.
    async resolveQuarantine(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.gate_device.quarantine.resolve');
      const { assignment } = op.actor;
      if (!assignment || !grantedPermissions(assignment).includes('admission.exception.approve')) return refuse(op, assignment ? 'permission_denied' : 'assignment_required', 403);
      const id = String(body.quarantine ?? '').slice(0, 64), reason = text(body.reason, 5, 300);
      if (!reason) return refuse(op, 'reason_required', 400, id);
      const q = (await store.quarantined(assignment.institution)).find(x => x.id === id);
      if (!q) return refuse(op, 'not_found', 404, undefined, { requested: id });
      if (!roleDecision(assignment, 'admission.exception.approve', { institution: q.institution, jurisdiction: q.jurisdiction, station: q.gate, initiatorPersonId: q.by + ':quarantine', amountMinor: 0 }, op.actor.personId, op.at)) {
        return refuse(op, assignment.station !== undefined && assignment.station !== q.gate ? 'gate_scope_mismatch' : 'permission_denied', 403, q.id, { gate: q.gate });
      }
      if (q.status !== 'quarantined') return refuse(op, 'already_resolved', 409, q.id);
      const at = op.at.toISOString();
      if (!await store.resolveQuarantine(q.institution, q.id, { status: 'resolved', resolvedBy: op.actor.personId, resolvedAt: at, resolution: reason })) return refuse(op, 'already_resolved', 409, q.id);
      await store.record(event(op, 'allowed', q.id, { deviceId: q.deviceId, batchId: q.batchId, gate: q.gate, scans: q.scans.length, reason, admission: 'requires_fresh_scan_at_trusted_gate' }));
      return { ...q, status: 'resolved' as const, resolvedBy: op.actor.personId, resolvedAt: at, resolution: reason };
    },
    async revoke(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.gate_device.revoke');
      const assignment = await require(op, 'device.manage');
      const id = String(body.device ?? '').slice(0, 64), reason = text(body.reason, 5, 300);
      if (!reason) return refuse(op, 'reason_required', 400, id);
      const device = await store.device(assignment.institution, id);
      if (!device) return refuse(op, 'not_found', 404, undefined, { requested: id });
      if (device.status === 'revoked') return refuse(op, 'already_revoked', 409, id);
      const version = body.version === undefined || body.version === '' ? device.version : Number(body.version);
      if (version !== device.version) return refuse(op, 'stale_version', 409, id);
      const at = op.at.toISOString();
      if (!await store.revoke(assignment.institution, id, version, { status: 'revoked', revokedBy: op.actor.personId, revokedAt: at, revokedReason: reason })) return refuse(op, 'stale_version', 409, id);
      await store.record(event(op, 'allowed', id, { gate: device.gate, reason }));
      return view({ ...device, status: 'revoked', revokedAt: at, revokedReason: reason, revokedBy: op.actor.personId, version: version + 1 });
    },
    // A signed batch of offline scans from an enrolled device.
    async submitBatch(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.gate_device.batch');
      const assignment = await require(op, 'admission.redeem');
      const b = body.batch as Record<string, unknown> | undefined, signature = typeof body.signature === 'string' ? body.signature : '';
      const scans = Array.isArray(b?.scans) ? (b!.scans as Record<string, unknown>[]).slice(0, 201) : null;
      if (!b || typeof b.deviceId !== 'string' || typeof b.batchId !== 'string' || !batchIdPattern.test(b.batchId) || !Number.isSafeInteger(b.batchSeq) || (b.batchSeq as number) < 1
        || typeof b.institution !== 'string' || typeof b.gate !== 'string' || !scans || !scans.length || scans.length > 200 || !b64url.test(signature)
        || scans.some(s => typeof s.scanId !== 'string' || !scanIdPattern.test(s.scanId) || typeof s.qr !== 'string' || s.qr.length > 600 || !Number.isSafeInteger(s.seq) || (s.seq as number) < 1
          || typeof s.scannedAt !== 'string' || Number.isNaN(Date.parse(s.scannedAt)))) return refuse(op, 'invalid_batch', 400);
      const batch = { institution: b.institution, gate: b.gate, deviceId: b.deviceId.slice(0, 64), batchId: b.batchId, batchSeq: b.batchSeq as number,
        scans: scans.map(s => ({ scanId: s.scanId as string, seq: s.seq as number, qr: s.qr as string, scannedAt: s.scannedAt as string })) };
      const detail = { deviceId: batch.deviceId, batchId: batch.batchId, batchSeq: batch.batchSeq, scans: batch.scans.length };
      // The device: enrolled at the uploader's own temple (another temple's device answers like an unknown one), at the same gate, active.
      const device = await store.device(assignment.institution, batch.deviceId);
      if (!device) return refuse(op, 'unknown_device', 403, undefined, detail);
      if (device.gate !== assignment.station || batch.gate !== device.gate || batch.institution !== device.institution) {
        return refuse(op, 'device_gate_mismatch', 403, device.id, { ...detail, deviceGate: device.gate, uploaderGate: assignment.station ?? '' });
      }
      const message = batchMessage(batch);
      // The batch number selects the key: the current key, or the retired key that covered that number before a rotation.
      const signer = keyForBatch(device, batch.batchSeq);
      if (!signer || !verifyWith(signer.key, message, signature)) return refuse(op, 'invalid_signature', 403, device.id, { ...detail, keyVersion: signer?.keyVersion ?? 0 });
      const retiredExpired = !!signer.retired && signer.retired.acceptUntil <= op.at.toISOString();
      if (device.status !== 'active' || retiredExpired) {
        // Revoked: keep the authentic batch as quarantined evidence (no raw codes), decide nothing.
        const q = await store.quarantine({ id: randomUUID(), institution: device.institution, jurisdiction: device.jurisdiction, gate: device.gate, deviceId: device.id, batchId: batch.batchId,
          batchSeq: batch.batchSeq, messageDigest: sha(message), receivedAt: op.at.toISOString(), by: op.actor.personId, status: 'quarantined',
          scans: [...batch.scans].sort((x, y) => x.seq - y.seq).map(s => ({ scanId: s.scanId, seq: s.seq, scannedAt: s.scannedAt, codeDigest: sha(s.qr).slice(0, 16), ...(numberIn(s.qr) ? { ticketNumber: numberIn(s.qr) } : {}) })) });
        // A retired key's batch arriving after its grace period is authentic but too late to decide: kept as quarantined evidence the same way.
        if (device.status === 'active') return refuse(op, 'retired_key_expired', 403, device.id, { ...detail, keyVersion: signer.keyVersion, quarantineId: q.id, quarantine: q.status });
        return refuse(op, 'device_revoked', 403, device.id, { ...detail, quarantineId: q.id, quarantine: q.status });
      }
      // Ordering and idempotency by batch ID and batch number.
      const messageDigest = sha(message);
      const decideAll = (flags: string[]) => admission.decideOffline(session, { deviceId: device.id, scans: batch.scans }, { flags, batchId: batch.batchId });
      const existing = await store.batch(device.institution, device.id, batch.batchId);
      if (existing) {
        if (existing.messageDigest !== messageDigest) return refuse(op, 'batch_conflict', 409, device.id, detail);
        if (existing.status === 'decided') {
          await store.record(event(op, 'allowed', device.id, { ...detail, replayed: true }));
          return { batchId: batch.batchId, batchSeq: batch.batchSeq, replayed: true, flags: existing.flags, results: existing.results };
        }
        // Accepted but not finished. While another request may still be deciding it (accepted or claimed within the last minute), the
        // answer is "in progress": exactly one request decides a batch. After that it counts as interrupted (e.g. the server stopped) and
        // one request claims it atomically and decides again; every scan is idempotent by its ID.
        const staleBefore = new Date(op.at.getTime() - resumeAfterMs).toISOString();
        if (!await store.claimResume(device.institution, device.id, batch.batchId, staleBefore, op.at.toISOString())) return refuse(op, 'batch_in_progress', 409, device.id, detail);
        const { results } = await decideAll(['signed_batch', ...existing.flags]);
        await store.finishBatch(device.institution, device.id, batch.batchId, results);
        await store.record(event(op, 'allowed', device.id, { ...detail, resumed: true }));
        return { batchId: batch.batchId, batchSeq: batch.batchSeq, replayed: false, resumed: true, flags: existing.flags, results };
      }
      const flags = batch.batchSeq > device.lastBatchSeq + 1 ? ['batch_gap'] : [];
      const accepted = await store.acceptBatch({ institution: device.institution, deviceId: device.id, batchId: batch.batchId, batchSeq: batch.batchSeq, messageDigest, gate: device.gate,
        status: 'processing', receivedAt: op.at.toISOString(), by: op.actor.personId, flags, scanIds: batch.scans.map(s => s.scanId) });
      if (accepted === 'exists') return refuse(op, 'batch_in_progress', 409, device.id, detail);
      if (accepted === 'stale') return refuse(op, 'batch_out_of_order', 409, device.id, { ...detail, lastBatchSeq: device.lastBatchSeq });
      await store.record(event(op, 'allowed', device.id, { ...detail, flags, keyVersion: signer.keyVersion, ...(signer.retired ? { retiredKey: true } : {}) }));
      const { results } = await decideAll(['signed_batch', ...flags]);
      await store.finishBatch(device.institution, device.id, batch.batchId, results);
      return { batchId: batch.batchId, batchSeq: batch.batchSeq, replayed: false, flags, results };
    },
  };
}

import { counterWait, counterReview, type Stamp, type ReviewStore } from './workflow-verification.ts';
// Gate redemption: admits one person per printed ticket, once (docs/modules/admission.md). Authority rules are illustrative.
//
// Only an individual ticket QR (MPT1, current copy) is an admission credential. Each scan is one transaction: the scan record, the
// evidence and, when admitted, a conditional write on the ticket (current copy, not refunded, not yet admitted). A ticket admits once in
// its lifetime, whichever copy was used, so a replacement copy can never create a second admission. Refused: receipt QRs, superseded
// copies, already-admitted tickets, refunded tickets, another temple's tickets and anything that does not verify.
// Admission window: a ticket admits only during its booked slot, from the slot's start (inclusive) to its end (exclusive), in IST, as
// frozen on the ticket. No grace period: the blueprint sets none, so the pilot uses the exact booked window. The decision always uses the
// server clock at redemption, also for offline replays (a device clock is not trusted); an offline scan the device recorded inside the
// window but replayed after it closes is refused as too late and flagged `device_time_in_window` for a later supervised exception; one
// the device recorded outside the window but replayed inside it is admitted (nobody entered on a pending scan) and flagged
// `device_time_outside_window` for scrutiny.
// Offline: a gate that loses its connection records scans as pending verification and admits nobody; when it reconnects it replays
// them in device order and the server decides each one at that moment (so revocation in the meantime is honoured). Replays are
// idempotent by scan ID and carry audit flags for scrutiny.
import { decidesHere, escalationRefusal, withEscalation, type Escalation } from './escalation.ts';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import type { EvidenceInput } from './evidence.ts';
import type { Ticket } from './printing.ts';
import type { RegistryStore } from './registry.ts';
import type { AppliedPolicy, makePolicies } from './policy.ts';
import { localDay } from './ticketing.ts';
import { tenantEvent } from './registry.ts';
import { grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import { startInstant } from './slots.ts';

export type ScanOutcome = 'admitted' | 'refused';
export type ScanReason = 'receipt_not_admission' | 'invalid_code' | 'foreign_temple' | 'superseded' | 'already_admitted' | 'refunded' | 'too_early' | 'too_late';
export type Scan = {
  scanId: string; digest: string; institution: string; jurisdiction?: string; gate: string; deviceId: string; seq?: number; mode: 'online' | 'offline' | 'exception';
  codeDigest: string; ticketId?: string; ticketNumber?: string; copy?: number; outcome: ScanOutcome; reason?: ScanReason;
  scannedAt: string; receivedAt: string; by: string; flags: string[];
};
export type Admission = { admittedAt: string; admittedCopy: number; admittedBy: string; admittedGate: string; admittedScanId: string };

// A supervised exception: gate staff ask to admit an otherwise valid ticket outside its booked window; a separate authorized approver
// of the same temple and gate decides. Approval rechecks the ticket and consumes the admission in the same transaction.
export type GateException = {
  workflowCheck?:Stamp;
  // Same-person rule: the requester also approves gate exceptions, so the EO decides (src/escalation.ts).
  escalation?: Escalation;
  id: string; institution: string; jurisdiction?: string; gate: string; ticketId: string; ticketNumber: string; copy: number; copyId: string; amountMinor: number;
  windowState: 'too_early' | 'too_late'; opensAt: string; closesAt: string; reason: string; requestedBy: string; requestedAt: string; expiresAt: string;
  status: 'pending' | 'approved' | 'rejected' | 'void' | 'expired';
  decidedBy?: string; decidedAt?: string; note?: string; voidReason?: string; scanId?: string; authorityReference?: string;
  // The exception policy version the request was made under (src/policy.ts); the approval re-checks the booked-day limit with it.
  policy?: AppliedPolicy & { bookedDayOnly: boolean; expiryMinutes: number };
};
export interface AdmissionTx {
  now(): Date;
  scan(scanId: string): Promise<Scan | null>;
  insertScan(scan: Scan): Promise<void>;
  ticket(id: string): Promise<(Ticket & Partial<Admission> & { status?: 'refunded' }) | null>;
  // Conditional: the ticket is on `copy`/`copyId`, not refunded and not yet admitted -> admitted.
  redeem(ticketId: string, copy: number, copyId: string, admission: Admission): Promise<boolean>;
  lastSeq(institution: string, deviceId: string): Promise<number>;
  append(event: EvidenceInput): Promise<void>;
  exception(id: string): Promise<GateException | null>;
  // Fails with AccessError 409 `exception_pending` when the ticket already has a pending exception.
  insertException(e: GateException): Promise<void>;
  // Conditional on the current status; false when it changed meanwhile.
  updateException(id: string, from: GateException['status'], patch: Partial<GateException>): Promise<boolean>;
}
export interface AdmissionStore extends ReviewStore {
  transact<T>(run: (tx: AdmissionTx) => Promise<T>): Promise<T>;
  recent(institution: string, limit: number): Promise<Scan[]>;
  record(event: EvidenceInput): Promise<void>;
  exceptions(institution: string, limit: number): Promise<GateException[]>;
}

const scanIdPattern = /^[A-Za-z0-9_-]{8,64}$/;
const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const hmac = (secret: string, value: string) => createHmac('sha256', secret).update(value).digest();
const sameMac = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
class Retry extends Error {}
type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
type Operation = { actor: Actor; at: Date; action: string; correlation: string };
type Input = { scanId: string; qr: string; mode: 'online' | 'offline'; deviceId: string; seq?: number; scannedAt?: string; extraFlags?: string[]; batchId?: string };
// Offline replay scrutiny thresholds.
const lateMs = 10 * 60_000, skewMs = 2 * 60_000;
// A supervised exception request is decided while the visitor waits at the gate; an undecided one expires after this long.
const exceptionMs = 30 * 60_000;
const ineligible = new Set<ScanReason>(['receipt_not_admission', 'invalid_code', 'foreign_temple', 'superseded', 'already_admitted', 'refunded']);
// The booked window of a ticket as absolute instants (IST, the same rule as slot creation: src/slots.ts startInstant).
export const admissionWindow = (slot: { date: string; start: string; end: string }) =>
  ({ opensAt: startInstant(slot.date, slot.start).toISOString(), closesAt: startInstant(slot.date, slot.end).toISOString() });
export const windowState = (slot: { date: string; start: string; end: string }, at: string): 'open' | 'too_early' | 'too_late' => {
  const { opensAt, closesAt } = admissionWindow(slot);
  return at < opensAt ? 'too_early' : at >= closesAt ? 'too_late' : 'open';
};

export function makeAdmission(store: AdmissionStore, registry: Pick<RegistryStore, 'temple'>, access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>,
  options: { policies?: Pick<ReturnType<typeof makePolicies>, 'resolve'>; clock?: () => Date; qrSecret: string }) {
  const clock = options.clock ?? (() => new Date());
  const workflowReview=counterReview('gateExceptions',store,access,clock);
  if (options.qrSecret.length < 32) throw new Error('QR secret must be at least 32 characters');
  async function operation(session: string, action: string): Promise<Operation> {
    return { actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() };
  }
  // The gate's own temple and station; scanning needs admission.redeem on a station-bound assignment of that temple.
  async function gate(op: Operation) {
    const { assignment, personId } = op.actor;
    const place = assignment ? { institution: assignment.institution, jurisdiction: assignment.jurisdiction, ...(assignment.station ? { station: assignment.station } : {}) } : null;
    if (!assignment || !place || !roleDecision(assignment, 'admission.redeem', place, personId, op.at)) {
      const reason = !assignment ? 'assignment_required' : !grantedPermissions(assignment).includes('admission.redeem') ? 'permission_denied' : 'station_required';
      await store.record({ ...tenantEvent(op.actor, { action: op.action, outcome: 'denied', correlation: op.correlation, at: op.at, policyVersion }), reason });
      throw new AccessError(403, 'permission_denied');
    }
    const temple = await registry.temple(assignment.institution);
    if (!temple) throw new AccessError(403, 'permission_denied');
    return { institution: assignment.institution, jurisdiction: assignment.jurisdiction, station: assignment.station!, code: temple.registryCode };
  }
  // Gate staff requesting an exception: admission.exception.record on a station-bound assignment of their temple.
  async function exceptionGate(op: Operation) {
    const { assignment, personId } = op.actor;
    const place = assignment ? { institution: assignment.institution, jurisdiction: assignment.jurisdiction, ...(assignment.station ? { station: assignment.station } : {}) } : null;
    if (!assignment || !place?.station || !roleDecision(assignment, 'admission.exception.record', place, personId, op.at)) {
      await store.record({ ...tenantEvent(op.actor, { action: op.action, outcome: 'denied', correlation: op.correlation, at: op.at, policyVersion }), reason: assignment ? 'permission_denied' : 'assignment_required' });
      throw new AccessError(403, 'permission_denied');
    }
    const temple = await registry.temple(assignment.institution);
    if (!temple) throw new AccessError(403, 'permission_denied');
    // The temple's own jurisdiction (registry), not the requester's assignment, so the approver's scope check sees the temple.
    return { institution: assignment.institution, jurisdiction: temple.jurisdiction ?? assignment.jurisdiction, station: assignment.station!, code: temple.registryCode };
  }
  // Parses and authenticates a scanned code. Never looks up another temple's records.
  function parse(qr: string, code: string): { reason: ScanReason } | { ticketId: string; number: string; copy: number; copyId: string } {
    if (qr.length > 600) return { reason: 'invalid_code' };
    const parts = qr.split('.');
    if (parts.length !== 3 || (parts[0] !== 'MPT1' && parts[0] !== 'MPQ1')) return { reason: 'invalid_code' };
    if (!sameMac(hmac(options.qrSecret, parts[0] + '.' + parts[1]), Buffer.from(parts[2], 'base64url'))) return { reason: 'invalid_code' };
    let payload: Record<string, unknown> = {};
    try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return { reason: 'invalid_code' }; }
    if (typeof payload.t !== 'string') return { reason: 'invalid_code' };
    if (payload.t !== code) return { reason: 'foreign_temple' };
    if (parts[0] === 'MPQ1') return { reason: 'receipt_not_admission' };
    if (typeof payload.n !== 'string' || typeof payload.k !== 'string' || !idPattern.test(payload.k) || typeof payload.c !== 'number' || typeof payload.i !== 'string') return { reason: 'invalid_code' };
    return { ticketId: payload.k, number: payload.n, copy: payload.c, copyId: payload.i };
  }
  const publicTicket = (t: Ticket) => ({ number: t.number, offering: t.offeringName, kind: t.kind, date: t.slot.date, start: t.slot.start, end: t.slot.end,
    ticket: t.index, of: t.of, copy: t.copy, duplicate: t.copy > 1 });

  async function redeemOne(op: Operation, place: Awaited<ReturnType<typeof gate>>, input: Input) {
    const digest = sha(JSON.stringify({ qr: input.qr, mode: input.mode, deviceId: input.deviceId, seq: input.seq ?? null, scannedAt: input.scannedAt ?? null }));
    const codeDigest = sha(input.qr).slice(0, 16);
    for (let attempt = 0; ; attempt++) {
      try {
        return await store.transact(async tx => {
          const now = tx.now(), receivedAt = now.toISOString();
          const earlier = await tx.scan(input.scanId);
          if (earlier) {
            if (earlier.digest !== digest || earlier.institution !== place.institution) throw new AccessError(409, 'scan_id_reused');
            return { scan: earlier, replayed: true, ticket: null as Ticket | null };
          }
          const scannedAt = input.mode === 'offline' && input.scannedAt ? input.scannedAt : receivedAt;
          const flags: string[] = [];
          if (input.mode === 'offline') {
            flags.push('offline', ...(input.extraFlags ?? []));
            const age = now.getTime() - Date.parse(scannedAt);
            if (age > lateMs) flags.push('late_replay');
            if (age < -skewMs) flags.push('device_clock_ahead');
            const last = await tx.lastSeq(place.institution, input.deviceId);
            if (input.seq !== undefined && input.seq <= last) flags.push('out_of_order');
            if (input.seq !== undefined && input.seq > last + 1) flags.push('sequence_gap');
          }
          const parsed = parse(input.qr, place.code);
          let ticket: Awaited<ReturnType<AdmissionTx['ticket']>> = null;
          let reason: ScanReason | undefined;
          if ('reason' in parsed) reason = parsed.reason;
          else {
            ticket = await tx.ticket(parsed.ticketId);
            const copyRecord = ticket?.copies.find(c => c.copy === parsed.copy && c.copyId === parsed.copyId);
            if (!ticket || ticket.institution !== place.institution || ticket.number !== parsed.number || !copyRecord) { reason = 'invalid_code'; ticket = null; }
            else if (ticket.status === 'refunded') reason = 'refunded';
            else if (ticket.copy !== parsed.copy) {
              reason = 'superseded';
              if (input.mode === 'offline' && ticket.copies.some(c => c.copy > parsed.copy && c.issuedAt > scannedAt)) flags.push('revoked_after_scan');
            }
            else if (ticket.admittedAt) reason = 'already_admitted';
            else if (windowState(ticket.slot, receivedAt) !== 'open') {
              reason = windowState(ticket.slot, receivedAt) as 'too_early' | 'too_late';
              if (input.mode === 'offline' && windowState(ticket.slot, scannedAt) === 'open') flags.push('device_time_in_window');
            }
            else if (!await tx.redeem(ticket.id, parsed.copy, parsed.copyId, { admittedAt: receivedAt, admittedCopy: parsed.copy, admittedBy: op.actor.personId,
              admittedGate: place.station, admittedScanId: input.scanId })) throw new Retry();
            else if (input.mode === 'offline' && windowState(ticket.slot, scannedAt) !== 'open') flags.push('device_time_outside_window');
          }
          if (reason && input.mode === 'offline') flags.push('refused_after_offline_scan');
          const scan: Scan = { scanId: input.scanId, digest, institution: place.institution, jurisdiction: place.jurisdiction, gate: place.station, deviceId: input.deviceId,
            ...(input.seq !== undefined ? { seq: input.seq } : {}), mode: input.mode, codeDigest, ...(ticket ? { ticketId: ticket.id, ticketNumber: ticket.number, copy: 'reason' in parsed ? undefined : parsed.copy } : {}),
            outcome: reason ? 'refused' : 'admitted', ...(reason ? { reason } : {}), scannedAt, receivedAt, by: op.actor.personId, flags };
          await tx.insertScan(scan);
          await tx.append({ ...tenantEvent(op.actor, { action: 'ticketing.admission.redeem', outcome: reason ? 'denied' : 'allowed', record: ticket?.id ?? input.scanId,
            correlation: op.correlation, at: now, policyVersion, detail: { scanId: input.scanId, gate: place.station, deviceId: input.deviceId, mode: input.mode, codeDigest,
              ...(ticket ? { ticketNumber: ticket.number, copy: String(scan.copy ?? ''), currentCopy: String(ticket.copy), ...admissionWindow(ticket.slot), decidedAt: receivedAt } : {}),
              ...(input.seq !== undefined ? { seq: input.seq } : {}), ...(input.batchId ? { batchId: input.batchId } : {}), scannedAt, flags } }, { id: place.institution, jurisdiction: place.jurisdiction }), ...(reason ? { reason } : {}) });
          return { scan, replayed: false, ticket: ticket ? (reason ? ticket : { ...ticket, admittedAt: receivedAt }) : null };
        });
      } catch (error) {
        if (!(error instanceof Retry) || attempt >= 3) throw error;
      }
    }
  }
  const view = (r: Awaited<ReturnType<typeof redeemOne>>) => ({
    scanId: r.scan.scanId, outcome: r.scan.outcome, reason: r.scan.reason, replayed: r.replayed, flags: r.scan.flags, mode: r.scan.mode, seq: r.scan.seq,
    // Describe the copy that was scanned (a superseded copy is reported as itself, not as the ticket's current copy).
    receivedAt: r.scan.receivedAt, ...(r.ticket ? { ticket: { ...publicTicket(r.ticket), copy: r.scan.copy ?? r.ticket.copy, duplicate: (r.scan.copy ?? r.ticket.copy) > 1 } } : {}),
    // For a reused ticket the gate sees when and where it was first admitted (same temple only).
    ...(r.ticket && (r.scan.reason === 'too_early' || r.scan.reason === 'too_late') ? { window: admissionWindow(r.ticket.slot) } : {}),
    ...(r.scan.reason === 'already_admitted' && r.ticket ? { firstAdmission: { at: (r.ticket as Partial<Admission>).admittedAt, gate: (r.ticket as Partial<Admission>).admittedGate } } : {}),
  });

  return {
    workflowReview,
    // Online scan: decided now. `scanId` makes a retried request idempotent.
    async scan(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.admission.scan');
      const place = await gate(op);
      const qr = typeof body.qr === 'string' ? body.qr.trim() : '';
      const scanId = typeof body.scanId === 'string' && scanIdPattern.test(body.scanId) ? body.scanId : 'srv-' + randomUUID().replaceAll('-', '');
      const deviceId = typeof body.deviceId === 'string' && scanIdPattern.test(body.deviceId) ? body.deviceId : 'online';
      return view(await redeemOne(op, place, { scanId, qr, mode: 'online', deviceId }));
    },
    // ---- Supervised exceptions (window only). ----
    // Gate staff request one for a scanned ticket that is valid except for its booked window, with a reason. Every other refusal stays.
    async requestException(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.admission.exception.request');
      const place = await exceptionGate(op);
      const qr = typeof body.qr === 'string' ? body.qr.trim() : '';
      const reason = typeof body.reason === 'string' && body.reason.trim().length >= 5 && body.reason.trim().length <= 300 ? body.reason.trim() : null;
      const placeRef = { id: place.institution, jurisdiction: place.jurisdiction };
      const deny = async (why: string, status: number, record?: string, detail: EvidenceInput['detail'] = {}): Promise<never> => {
        await store.record({ ...tenantEvent(op.actor, { action: op.action, outcome: 'denied', record, correlation: op.correlation, at: op.at, policyVersion, detail: { gate: place.station, codeDigest: sha(qr).slice(0, 16), ...detail } }, placeRef), reason: why });
        throw new AccessError(status, why);
      };
      if (!reason) return deny('reason_required', 400);
      const parsed = parse(qr, place.code);
      if ('reason' in parsed) return deny(parsed.reason, 409);
      // The exception policy in effect now (pilot default: 30-minute expiry; booked IST day only). Production without a signed-off
      // version: refused.
      const policy = options.policies ? await options.policies.resolve(place.institution, 'gate_exception', op.at) : null;
      if (options.policies && !policy) return deny('policy_not_signed_off', 409);
      const expiryMinutes = policy?.parameters.expiryMinutes ?? exceptionMs / 60_000;
      return store.transact(async tx => {
        const now = tx.now(), at = now.toISOString();
        const ticket = await tx.ticket(parsed.ticketId);
        const copyRecord = ticket?.copies.find(c => c.copy === parsed.copy && c.copyId === parsed.copyId);
        const why: ScanReason | 'within_window' | 'outside_booked_day' | null = !ticket || ticket.institution !== place.institution || ticket.number !== parsed.number || !copyRecord ? 'invalid_code'
          : ticket.status === 'refunded' ? 'refunded' : ticket.copy !== parsed.copy ? 'superseded' : ticket.admittedAt ? 'already_admitted'
          : windowState(ticket.slot, at) === 'open' ? 'within_window'
          : policy?.parameters.bookedDayOnly && localDay(now) !== ticket.slot.date ? 'outside_booked_day' : null;
        if (why) {
          await tx.append({ ...tenantEvent(op.actor, { action: op.action, outcome: 'denied', record: ticket && why !== 'invalid_code' ? ticket.id : undefined, correlation: op.correlation, at: now, policyVersion,
            detail: { gate: place.station, codeDigest: sha(qr).slice(0, 16), ...(ticket && why !== 'invalid_code' ? { ticketNumber: ticket.number } : {}) } }, placeRef), reason: why });
          return { refused: why };
        }
        const t = ticket!;
        const e: GateException = { id: randomUUID(), institution: place.institution, jurisdiction: place.jurisdiction, gate: place.station, ticketId: t.id, ticketNumber: t.number,
          copy: parsed.copy, copyId: parsed.copyId, amountMinor: t.unitAmountMinor, windowState: windowState(t.slot, at) as 'too_early' | 'too_late', ...admissionWindow(t.slot),
          reason, requestedBy: op.actor.personId, requestedAt: at, expiresAt: new Date(now.getTime() + expiryMinutes * 60_000).toISOString(), status: 'pending',
          ...withEscalation(op.actor, 'admission.exception.approve', at),
          ...(policy ? { policy: { ...policy.applied, bookedDayOnly: policy.parameters.bookedDayOnly, expiryMinutes } } : {}) };
        await workflowReview.prepare(e);
        await tx.insertException(e);
        await tx.append(tenantEvent(op.actor, { action: op.action, outcome: 'allowed', record: e.id, correlation: op.correlation, at: now, policyVersion,
          detail: { ticketId: t.id, ticketNumber: t.number, gate: e.gate, windowState: e.windowState, opensAt: e.opensAt, closesAt: e.closesAt, reason, expiresAt: e.expiresAt,
            ...(e.escalation ? { escalatedTo: e.escalation.to, escalation: e.escalation.reason } : {}),
            ...(e.policy ? { policyKind: 'gate_exception', policyVersion: e.policy.version, policySource: e.policy.source, bookedDayOnly: e.policy.bookedDayOnly } : {}) } }, placeRef));
        return { exception: e };
      }).then(r => 'refused' in r ? deny(String(r.refused), 409) : r.exception!, async error => {
        if (error instanceof AccessError && error.message === 'exception_pending') return deny('exception_pending', 409, parsed.ticketId);
        throw error;
      });
    },
    // A separate authorized approver of the same temple and gate approves (admitting at once) or rejects, with a note.
    async decideException(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.admission.exception.decide');
      const { assignment, personId } = op.actor;
      const id = typeof body.exception === 'string' && idPattern.test(body.exception) ? body.exception : '';
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';
      const own = assignment ? { id: assignment.institution, jurisdiction: assignment.jurisdiction } : undefined;
      const deny = async (why: string, status: number, record?: string, place = own, detail: EvidenceInput['detail'] = {}): Promise<never> => {
        await store.record({ ...tenantEvent(op.actor, { action: op.action, outcome: 'denied', record, correlation: op.correlation, at: op.at, policyVersion, detail: { decision: decision ?? 'invalid', ...detail } }, place), reason: why });
        throw new AccessError(status, why);
      };
      if (!assignment || !grantedPermissions(assignment).includes('admission.exception.approve')) return deny(assignment ? 'permission_denied' : 'assignment_required', 403);
      if (!decision) return deny('invalid_decision', 400);
      if (decision === 'reject' && note.length < 5) return deny('reason_required', 400, id);
      const found = (await store.exceptions(assignment.institution, 500)).find(x => x.id === id) ?? null;
      if (!found) return deny('not_found', 404, undefined, own, { requested: id });
      const place = { id: found.institution, jurisdiction: found.jurisdiction };
      const authority = roleDecision(assignment, 'admission.exception.approve', { institution: found.institution, jurisdiction: found.jurisdiction, station: found.gate,
        initiatorPersonId: found.requestedBy, amountMinor: found.amountMinor }, personId, op.at);
      if (!authority) {
        const why = found.requestedBy === personId ? 'self_approval_refused' : assignment.station !== undefined && assignment.station !== found.gate ? 'gate_scope_mismatch' : 'permission_denied';
        return deny(why, 403, found.id, place, { gate: found.gate });
      }
      const escalated = escalationRefusal(assignment, found);
      if (escalated) return deny(escalated, 403, found.id, place, { gate: found.gate });
      workflowReview.guard(found,personId);
      for (let attempt = 0; ; attempt++) {
        try {
          const result = await store.transact(async tx => {
            const now = tx.now(), at = now.toISOString();
            const e = await tx.exception(found.id);
            if (!e || e.status !== 'pending') return { refused: 'exception_already_decided' as const, status: e?.status };
            const base = { decidedBy: personId, decidedAt: at, authorityReference: authority.authorityReference ?? '' };
            const event = (outcome: 'allowed' | 'denied', why?: string, extra: EvidenceInput['detail'] = {}) => tx.append({ ...tenantEvent(op.actor, { action: op.action, outcome, record: e.id, correlation: op.correlation,
              at: now, policyVersion, detail: { decision, ticketId: e.ticketId, ticketNumber: e.ticketNumber, gate: e.gate, requestedBy: e.requestedBy, requestReason: e.reason,
                windowState: e.windowState, authorityReference: base.authorityReference, ...(note ? { note } : {}), ...extra } }, place), ...(why ? { reason: why } : {}) });
            if (e.expiresAt <= at) {
              await tx.updateException(e.id, 'pending', { status: 'expired', ...base });
              await event('denied', 'exception_expired');
              return { refused: 'exception_expired' as const };
            }
            if (decision === 'reject') {
              if (!await tx.updateException(e.id, 'pending', { status: 'rejected', ...base, note })) throw new Retry();
              await event('allowed');
              return { exception: { ...e, status: 'rejected' as const, ...base, note } };
            }
            // Approve: the ticket must still be the same current copy, not refunded, not admitted. Otherwise the exception is void.
            const t = await tx.ticket(e.ticketId);
            // The booked-day limit of the request's own policy version is checked again at approval (IST day of the decision).
            const why: ScanReason | 'outside_booked_day' | null = !t ? 'invalid_code' : t.status === 'refunded' ? 'refunded' : t.copy !== e.copy || t.copyId !== e.copyId ? 'superseded' : t.admittedAt ? 'already_admitted'
              : e.policy?.bookedDayOnly && localDay(now) !== t.slot.date ? 'outside_booked_day' : null;
            if (why) {
              if (!await tx.updateException(e.id, 'pending', { status: 'void', ...base, voidReason: why })) throw new Retry();
              await event('denied', why);
              return { refused: why };
            }
            const scanId = 'exc-' + e.id.replaceAll('-', '');
            if (!await tx.redeem(e.ticketId, e.copy, e.copyId, { admittedAt: at, admittedCopy: e.copy, admittedBy: personId, admittedGate: e.gate, admittedScanId: scanId })) throw new Retry();
            if (!await tx.updateException(e.id, 'pending', { status: 'approved', ...base, note, scanId })) throw new Retry();
            await tx.insertScan({ scanId, digest: sha('exception:' + e.id), institution: e.institution, jurisdiction: e.jurisdiction, gate: e.gate, deviceId: 'supervised-exception', mode: 'exception',
              codeDigest: sha(e.ticketId).slice(0, 16), ticketId: e.ticketId, ticketNumber: e.ticketNumber, copy: e.copy, outcome: 'admitted', scannedAt: e.requestedAt, receivedAt: at, by: personId,
              flags: ['supervised_exception', e.windowState] });
            await tx.append({ ...tenantEvent(op.actor, { action: 'ticketing.admission.redeem', outcome: 'allowed', record: e.ticketId, correlation: op.correlation, at: now, policyVersion,
              detail: { scanId, gate: e.gate, mode: 'exception', exceptionId: e.id, ticketNumber: e.ticketNumber, copy: String(e.copy), ...admissionWindow(t!.slot), decidedAt: at, flags: ['supervised_exception', e.windowState] } }, place) });
            await event('allowed', undefined, { scanId });
            return { exception: { ...e, status: 'approved' as const, ...base, note, scanId } };
          });
          if ('refused' in result) {
            if (result.refused === 'exception_already_decided') return deny('exception_already_decided', 409, found.id, place, { status: result.status ?? 'unknown' });
            throw new AccessError(409, String(result.refused));   // already evidenced inside the transaction
          }
          return result.exception;
        } catch (error) {
          if (!(error instanceof Retry) || attempt >= 3) throw error;
        }
      }
    },
    // Pending and recent exceptions of the caller's temple (gate staff and approvers).
    async exceptionQueue(session: string) {
      const op = await operation(session, 'ticketing.admission.exception.read');
      const { assignment } = op.actor;
      const perms = assignment ? grantedPermissions(assignment) : [];
      if (!assignment || !(perms.includes('admission.exception.approve') || perms.includes('admission.exception.record'))) {
        await store.record({ ...tenantEvent(op.actor, { action: op.action, outcome: 'denied', correlation: op.correlation, at: op.at, policyVersion }), reason: 'permission_denied' });
        throw new AccessError(403, 'permission_denied');
      }
      const now = op.at.toISOString();
      // An approver sees the requests that are theirs to decide: escalated ones for the EO, the rest for the supervisor (src/escalation.ts).
      const list = (await store.exceptions(assignment.institution, 50)).map(e => e.status === 'pending' && e.expiresAt <= now ? { ...e, status: 'expired' as const } : e)
        .filter(e => !assignment.eoFinal || !perms.includes('admission.exception.approve') || e.requestedBy === op.actor.personId || decidesHere(assignment, e));
      return { personId: op.actor.personId, canApprove: perms.includes('admission.exception.approve'), canRequest: perms.includes('admission.exception.record'), station: assignment.station, exceptions: list.map(e => ({
        ...e, waitingFor:counterWait(e,op.actor.personId,!!roleDecision(assignment,'admission.exception.approve',{
          institution:e.institution,jurisdiction:e.jurisdiction,station:e.gate,initiatorPersonId:e.requestedBy,amountMinor:e.amountMinor
        },op.actor.personId,op.at))
      })) };
    },
    // Unsigned offline replay is no longer accepted: offline scans arrive as signed batches from an enrolled gate device
    // (src/gate-devices.ts). The attempt is audited and decides nothing.
    async replay(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.admission.replay');
      await gate(op);
      await store.record({ ...tenantEvent(op.actor, { action: op.action, outcome: 'denied', correlation: op.correlation, at: op.at, policyVersion,
        detail: { deviceId: typeof body.deviceId === 'string' ? body.deviceId.slice(0, 64) : '', scans: Array.isArray(body.scans) ? body.scans.length : 0 } }), reason: 'signed_batch_required' });
      throw new AccessError(403, 'signed_batch_required');
    },
    // Decides the offline scans of a verified batch (called only by the gate device service after signature, device and order checks):
    // in device order, each idempotent by scan ID, against the server clock and the latest ticket state.
    async decideOffline(session: string, body: Record<string, unknown>, verified: { flags: string[]; batchId: string }) {
      const op = await operation(session, 'ticketing.admission.replay');
      const place = await gate(op);
      const deviceId = typeof body.deviceId === 'string' && scanIdPattern.test(body.deviceId) ? body.deviceId : null;
      const scans = Array.isArray(body.scans) ? body.scans.slice(0, 200) : null;
      if (!deviceId || !scans) throw new AccessError(400, 'invalid_replay');
      const inputs: Input[] = [];
      for (const raw of scans) {
        const s = raw as Record<string, unknown>;
        if (typeof s.scanId !== 'string' || !scanIdPattern.test(s.scanId) || typeof s.qr !== 'string' || !Number.isSafeInteger(s.seq) || (s.seq as number) < 1
          || typeof s.scannedAt !== 'string' || Number.isNaN(Date.parse(s.scannedAt))) throw new AccessError(400, 'invalid_replay');
        inputs.push({ scanId: s.scanId, qr: s.qr.trim(), mode: 'offline', deviceId, seq: s.seq as number, scannedAt: new Date(s.scannedAt).toISOString(), extraFlags: verified.flags, batchId: verified.batchId });
      }
      inputs.sort((a, b) => a.seq! - b.seq!);
      const results = [];
      for (const input of inputs) {
        try { results.push(view(await redeemOne(op, place, input))); }
        catch (error) {
          if (error instanceof AccessError && error.message === 'scan_id_reused') results.push({ scanId: input.scanId, seq: input.seq, outcome: 'rejected' as const, reason: 'scan_id_reused', flags: [] as string[] });
          else throw error;
        }
      }
      return { deviceId, results };
    },
    async gateView(session: string) {
      const op = await operation(session, 'ticketing.admission.read');
      const place = await gate(op);
      return { station: place.station, institution: place.institution, scans: await store.recent(place.institution, 15) };
    },
    // Admission and footfall of a period (IST days), and the gate exceptions asked in it: read-only, for the people who read the temple's reports.
    async activityReport(session: string, from: string, to: string) {
      const op = await operation(session, 'ticketing.admission.report');
      const { assignment } = op.actor;
      const perms = assignment ? grantedPermissions(assignment) : [];
      if (!assignment || !['temple.operations.read', 'finance.reconcile', 'adjustment.approve'].some(x => perms.includes(x))) {
        await store.record({ ...tenantEvent(op.actor, { action: op.action, outcome: 'denied', correlation: op.correlation, at: op.at, policyVersion }), reason: assignment ? 'permission_denied' : 'assignment_required' });
        throw new AccessError(403, 'permission_denied');
      }
      const inRange = (iso: string) => { const d = localDay(new Date(iso)); return d >= from && d <= to; };
      const scans = (await store.recent(assignment.institution, 20000)).filter(x => inRange(x.scannedAt));
      const exceptions = (await store.exceptions(assignment.institution, 1000)).filter(x => inRange(x.requestedAt));
      return { institution: assignment.institution, scans: scans.map(x => ({ day: localDay(new Date(x.scannedAt)), at: x.scannedAt, gate: x.gate, mode: x.mode, outcome: x.outcome, reason: x.reason, ticketNumber: x.ticketNumber, flags: x.flags })),
        exceptions: exceptions.map(x => ({ ticketNumber: x.ticketNumber, gate: x.gate, windowState: x.windowState, reason: x.reason, requestedBy: x.requestedBy, requestedAt: x.requestedAt, status: x.status.valueOf(), decidedBy: x.decidedBy, decidedAt: x.decidedAt, note: x.note })) };
    },
    // Whether the caller works a gate (for the temple workspace).
    async isGate(session: string) {
      const { assignment } = await access.activeActor(session);
      return !!assignment && grantedPermissions(assignment).includes('admission.redeem');
    },
  };
}

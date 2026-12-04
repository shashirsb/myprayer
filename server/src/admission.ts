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
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import type { EvidenceInput } from './evidence.ts';
import type { Ticket } from './printing.ts';
import type { RegistryStore } from './registry.ts';
import { tenantEvent } from './registry.ts';
import { grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import { startInstant } from './slots.ts';

export type ScanOutcome = 'admitted' | 'refused';
export type ScanReason = 'receipt_not_admission' | 'invalid_code' | 'foreign_temple' | 'superseded' | 'already_admitted' | 'refunded' | 'too_early' | 'too_late';
export type Scan = {
  scanId: string; digest: string; institution: string; jurisdiction?: string; gate: string; deviceId: string; seq?: number; mode: 'online' | 'offline';
  codeDigest: string; ticketId?: string; ticketNumber?: string; copy?: number; outcome: ScanOutcome; reason?: ScanReason;
  scannedAt: string; receivedAt: string; by: string; flags: string[];
};
export type Admission = { admittedAt: string; admittedCopy: number; admittedBy: string; admittedGate: string; admittedScanId: string };

export interface AdmissionTx {
  now(): Date;
  scan(scanId: string): Promise<Scan | null>;
  insertScan(scan: Scan): Promise<void>;
  ticket(id: string): Promise<(Ticket & Partial<Admission> & { status?: 'refunded' }) | null>;
  // Conditional: the ticket is on `copy`/`copyId`, not refunded and not yet admitted -> admitted.
  redeem(ticketId: string, copy: number, copyId: string, admission: Admission): Promise<boolean>;
  lastSeq(institution: string, deviceId: string): Promise<number>;
  append(event: EvidenceInput): Promise<void>;
}
export interface AdmissionStore {
  transact<T>(run: (tx: AdmissionTx) => Promise<T>): Promise<T>;
  recent(institution: string, limit: number): Promise<Scan[]>;
  record(event: EvidenceInput): Promise<void>;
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
// The booked window of a ticket as absolute instants (IST, the same rule as slot creation: src/slots.ts startInstant).
export const admissionWindow = (slot: { date: string; start: string; end: string }) =>
  ({ opensAt: startInstant(slot.date, slot.start).toISOString(), closesAt: startInstant(slot.date, slot.end).toISOString() });
export const windowState = (slot: { date: string; start: string; end: string }, at: string): 'open' | 'too_early' | 'too_late' => {
  const { opensAt, closesAt } = admissionWindow(slot);
  return at < opensAt ? 'too_early' : at >= closesAt ? 'too_late' : 'open';
};

export function makeAdmission(store: AdmissionStore, registry: Pick<RegistryStore, 'temple'>, access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>,
  options: { clock?: () => Date; qrSecret: string }) {
  const clock = options.clock ?? (() => new Date());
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
    // Online scan: decided now. `scanId` makes a retried request idempotent.
    async scan(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.admission.scan');
      const place = await gate(op);
      const qr = typeof body.qr === 'string' ? body.qr.trim() : '';
      const scanId = typeof body.scanId === 'string' && scanIdPattern.test(body.scanId) ? body.scanId : 'srv-' + randomUUID().replaceAll('-', '');
      const deviceId = typeof body.deviceId === 'string' && scanIdPattern.test(body.deviceId) ? body.deviceId : 'online';
      return view(await redeemOne(op, place, { scanId, qr, mode: 'online', deviceId }));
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
    // Whether the caller works a gate (for the temple workspace).
    async isGate(session: string) {
      const { assignment } = await access.activeActor(session);
      return !!assignment && grantedPermissions(assignment).includes('admission.redeem');
    },
  };
}

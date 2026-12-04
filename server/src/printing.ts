// Ticket printing: original prints capped at the paid quantity, one ticket number and QR per printed ticket, and an approved reprint
// workflow (docs/modules/printing.md). Authority rules are illustrative.
//
// Originals: a print run takes a count. Across all runs a receipt can have at most `quantity` originals (claimed with one conditional
// increment on the receipt). Each original gets its own number (<receipt number>-<n>) and its own signed QR.
// Reprints: a replacement for an issued ticket is requested with a reason, then approved by a different authorized person. Approval
// issues the next copy and, in the same transaction, makes every earlier copy's QR invalid: a ticket QR verifies only while its copy is
// the ticket's current copy. Every reprint copy carries the DUPLICATE background watermark.
// Print jobs render once: a batch (originals) or an approved reprint can be opened for printing one time; a lost or spoiled paper needs a
// reprint. No gate redemption, printer integration or refunds here.
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import type { EvidenceInput } from './evidence.ts';
import type { Receipt } from './bookings.ts';
import type { RegistryStore } from './registry.ts';
import { tenantEvent } from './registry.ts';
import { grantedPermissions, policyVersion, roleDecision } from './roles.ts';

export type TicketCopy = { copy: number; copyId: string; source: 'original' | 'reprint'; issuedAt: string; issuedBy: string; reprintId?: string };
export type Ticket = {
  id: string; institution: string; jurisdiction?: string; receiptId: string; bookingId: string; orderId: string; receiptNumber: string;
  index: number; of: number; number: string; registryCode: string; templeName: string; offeringName: string; kind: string;
  slot: Receipt['slot']; unitAmountMinor: number; batchId: string;
  copy: number; copyId: string; qr: string; copies: TicketCopy[]; issuedAt: string;
};
export type PrintBatch = {
  id: string; institution: string; jurisdiction?: string; receiptId: string; orderId: string; requestKey: string; digest: string; count: number;
  ticketIds: string[]; numbers: string[]; printedBy: string; at: string; rendered: boolean; renderedAt?: string; renderedBy?: string;
};
export type ReprintStatus = 'pending' | 'approved' | 'rejected';
export type ReprintRequest = {
  id: string; institution: string; jurisdiction?: string; ticketId: string; ticketNumber: string; receiptId: string; orderId: string; fromCopy: number; amountMinor: number;
  reason: string; requestedBy: string; requestedAt: string; status: ReprintStatus; decidedBy?: string; decidedAt?: string; note?: string;
  toCopy?: number; rendered: boolean; renderedAt?: string; renderedBy?: string;
};

// One unit of work; any thrown error rolls everything back. Conditional writes return false when their condition does not hold.
export interface PrintTx {
  now(): Date;
  receipt(id: string): Promise<(Receipt & { originalsPrinted?: number }) | null>;
  batchByKey(institution: string, requestKey: string): Promise<PrintBatch | null>;
  claimOriginals(receiptId: string, count: number): Promise<number | null>;   // printed + count <= quantity -> new printed total
  insertTickets(tickets: Ticket[]): Promise<void>;
  insertBatch(batch: PrintBatch): Promise<void>;
  ticket(id: string): Promise<Ticket | null>;
  reprint(id: string): Promise<ReprintRequest | null>;
  insertReprint(request: ReprintRequest): Promise<'saved' | 'pending_exists'>;   // at most one pending request per ticket
  setReprint(id: string, from: ReprintStatus, patch: Partial<ReprintRequest>): Promise<boolean>;
  supersede(ticketId: string, fromCopy: number, next: TicketCopy, qr: string): Promise<boolean>;   // copy === fromCopy -> next copy
  claimRender(kind: 'batch' | 'reprint', id: string, at: string, by: string): Promise<boolean>;   // rendered false -> true
  batch(id: string): Promise<PrintBatch | null>;
  append(event: EvidenceInput): Promise<void>;
}
export interface PrintStore {
  transact<T>(run: (tx: PrintTx) => Promise<T>): Promise<T>;
  receipt(id: string): Promise<(Receipt & { originalsPrinted?: number }) | null>;
  ticket(id: string): Promise<Ticket | null>;
  tickets(receiptId: string): Promise<Ticket[]>;
  batch(id: string): Promise<PrintBatch | null>;
  batches(receiptId: string): Promise<PrintBatch[]>;
  reprint(id: string): Promise<ReprintRequest | null>;
  reprints(filter: { receiptId?: string; institution?: string; status?: ReprintStatus }): Promise<ReprintRequest[]>;
  record(event: EvidenceInput): Promise<void>;
}

const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const keyPattern = /^[A-Za-z0-9_-]{8,64}$/;
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const b64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');
const hmac = (secret: string, value: string) => createHmac('sha256', secret).update(value).digest();
const sameMac = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
const text = (value: unknown, min: number, max: number) => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max ? value.trim() : null;
type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
type Operation = { actor: Actor; at: Date; action: string; correlation: string };
// A refusal decided inside a transaction (also thrown by stores, e.g. on a unique-index race): rolls back, then is evidenced and returned.
export class PrintRefusal extends Error {
  reason: string; status: number; detail: EvidenceInput['detail'];
  constructor(reason: string, status: number, detail: EvidenceInput['detail'] = {}) { super(reason); this.reason = reason; this.status = status; this.detail = detail; }
}
const Refusal = PrintRefusal;

export function makePrinting(store: PrintStore, registry: Pick<RegistryStore, 'byCode'>, access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>,
  options: { clock?: () => Date; qrSecret: string }) {
  const clock = options.clock ?? (() => new Date());
  if (options.qrSecret.length < 32) throw new Error('QR secret must be at least 32 characters');
  async function operation(session: string, action: string): Promise<Operation> {
    return { actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() };
  }
  const event = (op: Operation, outcome: EvidenceInput['outcome'], place?: { id?: string; jurisdiction?: string }, record?: string, detail?: EvidenceInput['detail']): EvidenceInput =>
    tenantEvent(op.actor, { action: op.action, outcome, record, correlation: op.correlation, at: op.at, policyVersion, detail }, place);
  async function refuse(op: Operation, reason: string, status: number, place?: { id?: string; jurisdiction?: string }, record?: string, detail?: EvidenceInput['detail']): Promise<never> {
    await store.record({ ...event(op, 'denied', place, record, { assignmentInstitution: op.actor.assignment?.institution, ...detail }), reason });
    throw new AccessError(status, status === 403 && reason !== 'self_approval_refused' ? 'permission_denied' : reason);
  }
  async function own<T extends { institution: string; jurisdiction?: string }>(op: Operation, permission: string, record: T | null, ref?: string) {
    const { assignment, personId } = op.actor;
    const resource = record && { institution: record.institution, jurisdiction: record.jurisdiction, ...(assignment?.station ? { station: assignment.station } : {}) };
    if (record && assignment && roleDecision(assignment, permission, resource!, personId, op.at)) return record;
    const reason = !assignment ? 'assignment_required' : !grantedPermissions(assignment).includes(permission) ? 'permission_denied' : record ? 'temple_scope_mismatch' : 'permission_denied';
    return refuse(op, reason, 403, record ? { id: record.institution, jurisdiction: record.jurisdiction } : undefined, record ? ref : undefined);
  }
  const may = (op: Operation, permission: string, record: { institution: string; jurisdiction?: string }) => {
    const { assignment, personId } = op.actor;
    return !!assignment && !!roleDecision(assignment, permission, { institution: record.institution, jurisdiction: record.jurisdiction,
      ...(assignment.station ? { station: assignment.station } : {}) }, personId, op.at);
  };
  // Ticket QR: MPT1.<payload>.<mac>, payload = {t: registry code, n: ticket number, k: ticket id, c: copy, i: copy id}.
  const qrFor = (ticket: Pick<Ticket, 'registryCode' | 'number' | 'id'>, copy: number, copyId: string) => {
    const body = 'MPT1.' + b64url(JSON.stringify({ t: ticket.registryCode, n: ticket.number, k: ticket.id, c: copy, i: copyId }));
    return body + '.' + b64url(hmac(options.qrSecret, body));
  };
  // Runs a transaction; a Refusal inside it rolls back and is then evidenced (outside the rolled-back transaction) and thrown.
  async function guarded<T>(op: Operation, place: { id?: string; jurisdiction?: string }, record: string, run: (tx: PrintTx) => Promise<T>) {
    try {
      return await store.transact(run);
    } catch (error) {
      if (error instanceof PrintRefusal) return refuse(op, error.reason, error.status, place, record, error.detail);
      throw error;
    }
  }

  return {
    // ---- Originals: print `count` tickets of a paid receipt now; the rest can be printed later, never more than the paid quantity. ----
    async printOriginals(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.ticket.print');
      const receiptId = typeof body.receipt === 'string' && idPattern.test(body.receipt) ? body.receipt : undefined;
      const receipt = await own(op, 'ticket.print', receiptId ? await store.receipt(receiptId) : null, receiptId);
      const place = { id: receipt.institution, jurisdiction: receipt.jurisdiction };
      const count = typeof body.count === 'number' ? body.count : typeof body.count === 'string' && /^\d{1,4}$/.test(body.count) ? Number(body.count) : NaN;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      if (!Number.isInteger(count) || count < 1 || count > receipt.quantity) return refuse(op, 'invalid_count', 400, place, receipt.id, { count: String(body.count).slice(0, 8), quantity: receipt.quantity });
      if (!requestKey) return refuse(op, 'invalid_request_key', 400, place, receipt.id);
      const digest = sha(JSON.stringify({ receipt: receipt.id, count }));
      return guarded(op, place, receipt.id, async tx => {
        const at = tx.now().toISOString();
        const earlier = await tx.batchByKey(receipt.institution, requestKey);
        if (earlier) {
          if (earlier.digest !== digest) throw new Refusal('request_key_reused', 409, { batchId: earlier.id });
          await tx.append(event(op, 'allowed', place, earlier.id, { replay: true, receiptId: receipt.id, count }));
          return { batch: earlier, replayed: true };
        }
        const current = await tx.receipt(receipt.id);
        const printed = await tx.claimOriginals(receipt.id, count);
        if (printed === null) {
          throw new Refusal('print_cap_reached', 409, { quantity: receipt.quantity, alreadyPrinted: current?.originalsPrinted ?? 0, requested: count,
            remaining: receipt.quantity - (current?.originalsPrinted ?? 0) });
        }
        const batchId = randomUUID();
        const tickets: Ticket[] = [];
        for (let index = printed - count + 1; index <= printed; index++) {
          const id = randomUUID(), copyId = randomUUID();
          const base = { id, registryCode: receipt.registryCode, number: `${receipt.number}-${index}` };
          tickets.push({ ...base, institution: receipt.institution, jurisdiction: receipt.jurisdiction, receiptId: receipt.id, bookingId: receipt.bookingId,
            orderId: receipt.orderId, receiptNumber: receipt.number, index, of: receipt.quantity, templeName: receipt.templeName, offeringName: receipt.offeringName,
            kind: receipt.kind, slot: receipt.slot, unitAmountMinor: receipt.unitAmountMinor, batchId, copy: 1, copyId, qr: qrFor(base, 1, copyId),
            copies: [{ copy: 1, copyId, source: 'original', issuedAt: at, issuedBy: op.actor.personId }], issuedAt: at });
        }
        const batch: PrintBatch = { id: batchId, institution: receipt.institution, jurisdiction: receipt.jurisdiction, receiptId: receipt.id, orderId: receipt.orderId,
          requestKey, digest, count, ticketIds: tickets.map(t => t.id), numbers: tickets.map(t => t.number), printedBy: op.actor.personId, at, rendered: false };
        await tx.insertTickets(tickets);
        await tx.insertBatch(batch);
        await tx.append(event(op, 'allowed', place, batchId, { receiptId: receipt.id, receiptNumber: receipt.number, count, numbers: batch.numbers,
          originalsPrinted: printed, quantity: receipt.quantity }));
        return { batch, replayed: false };
      });
    },

    // ---- Reprint: request (reason required) -> approve or reject by a different authorized person. ----
    async requestReprint(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.ticket.reprint.request');
      const ticketId = typeof body.ticket === 'string' && idPattern.test(body.ticket) ? body.ticket : undefined;
      const ticket = await own(op, 'ticket.reprint.request', ticketId ? await store.ticket(ticketId) : null, ticketId);
      const place = { id: ticket.institution, jurisdiction: ticket.jurisdiction };
      const reason = text(body.reason, 5, 300);
      if (!reason) return refuse(op, 'reason_required', 400, place, ticket.id);
      return guarded(op, place, ticket.id, async tx => {
        const at = tx.now().toISOString();
        const current = (await tx.ticket(ticket.id))!;
        const request: ReprintRequest = { id: randomUUID(), institution: ticket.institution, jurisdiction: ticket.jurisdiction, ticketId: ticket.id, ticketNumber: ticket.number,
          receiptId: ticket.receiptId, orderId: ticket.orderId, fromCopy: current.copy, amountMinor: ticket.unitAmountMinor, reason, requestedBy: op.actor.personId, requestedAt: at, status: 'pending', rendered: false };
        if (await tx.insertReprint(request) === 'pending_exists') throw new Refusal('reprint_pending', 409, { ticketNumber: ticket.number });
        await tx.append(event(op, 'allowed', place, request.id, { ticketId: ticket.id, ticketNumber: ticket.number, fromCopy: current.copy, reason }));
        return request;
      });
    },
    async decideReprint(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.ticket.reprint.decide');
      const requestId = typeof body.request === 'string' && idPattern.test(body.request) ? body.request : undefined;
      const found = requestId ? await store.reprint(requestId) : null;
      const { assignment, personId } = op.actor;
      // ticket.reprint.approve is an authority action: the approver must hold a valid authority instrument and must not be the requester.
      // A requester who would otherwise be allowed gets an explicit self-approval refusal; everyone else goes through the scope check.
      const scope = (initiator: string) => found && assignment ? roleDecision(assignment, 'ticket.reprint.approve', { institution: found.institution, jurisdiction: found.jurisdiction,
        initiatorPersonId: initiator, amountMinor: found.amountMinor, ...(assignment.station ? { station: assignment.station } : {}) }, personId, op.at) : null;
      if (found && found.requestedBy === personId && scope(found.requestedBy + ':other')) {
        return refuse(op, 'self_approval_refused', 403, { id: found.institution, jurisdiction: found.jurisdiction }, found.id, { ticketNumber: found.ticketNumber });
      }
      const authority = scope(found?.requestedBy ?? '');
      if (!authority || !found) {
        const reason = !assignment ? 'assignment_required' : !grantedPermissions(assignment).includes('ticket.reprint.approve') ? 'permission_denied' : found ? 'temple_scope_mismatch' : 'permission_denied';
        return refuse(op, reason, 403, found ? { id: found.institution, jurisdiction: found.jurisdiction } : undefined, found ? found.id : undefined);
      }
      const request = found;
      const place = { id: request.institution, jurisdiction: request.jurisdiction };
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      if (!decision) return refuse(op, 'invalid_decision', 400, place, request.id);
      const note = text(body.note, decision === 'reject' ? 5 : 0, 300) ?? (decision === 'approve' && (body.note === undefined || body.note === '') ? '' : null);
      if (note === null) return refuse(op, 'reason_required', 400, place, request.id, { decision });
      const authorityReference = authority?.authorityReference ?? '';
      return guarded(op, place, request.id, async tx => {
        const now = tx.now(), at = now.toISOString();
        const current = await tx.reprint(request.id);
        if (!current || current.status !== 'pending') throw new Refusal('reprint_not_pending', 409, { status: current?.status });
        if (decision === 'reject') {
          await tx.setReprint(request.id, 'pending', { status: 'rejected', decidedBy: op.actor.personId, decidedAt: at, note });
          await tx.append({ ...event(op, 'allowed', place, request.id, { decision, ticketNumber: request.ticketNumber, note, authorityReference }), action: 'ticketing.ticket.reprint.reject' });
          return { ...current, status: 'rejected' as const, decidedBy: op.actor.personId, decidedAt: at, note };
        }
        const ticket = (await tx.ticket(request.ticketId))!;
        const toCopy = request.fromCopy + 1, copyId = randomUUID();
        const next: TicketCopy = { copy: toCopy, copyId, source: 'reprint', issuedAt: at, issuedBy: op.actor.personId, reprintId: request.id };
        if (!await tx.setReprint(request.id, 'pending', { status: 'approved', decidedBy: op.actor.personId, decidedAt: at, note, toCopy })) throw new Refusal('reprint_not_pending', 409);
        if (!await tx.supersede(ticket.id, request.fromCopy, next, qrFor(ticket, toCopy, copyId))) throw new Refusal('ticket_changed', 409, { fromCopy: request.fromCopy, currentCopy: ticket.copy });
        await tx.append({ ...event(op, 'allowed', place, request.id, { decision, ticketId: ticket.id, ticketNumber: ticket.number, fromCopy: request.fromCopy, toCopy,
          invalidatedCopies: Array.from({ length: request.fromCopy }, (_, i) => String(i + 1)), reason: request.reason, requestedBy: request.requestedBy, note, authorityReference }), action: 'ticketing.ticket.reprint.approve' });
        return { ...current, status: 'approved' as const, decidedBy: op.actor.personId, decidedAt: at, note, toCopy };
      });
    },

    // ---- Print jobs: a batch of originals or an approved reprint opens for printing once. ----
    async printJob(session: string, ref: { batch?: string | null; reprint?: string | null }) {
      const op = await operation(session, 'ticketing.ticket.print.render');
      const kind = ref.batch ? 'batch' as const : 'reprint' as const;
      const id = (ref.batch ?? ref.reprint ?? '');
      const job = idPattern.test(id) ? kind === 'batch' ? await store.batch(id) : await store.reprint(id) : null;
      const record = await own(op, 'ticket.print', job, id);
      const place = { id: record.institution, jurisdiction: record.jurisdiction };
      if (kind === 'reprint' && (record as ReprintRequest).status !== 'approved') return refuse(op, 'reprint_not_approved', 409, place, id);
      return guarded(op, place, id, async tx => {
        const at = tx.now().toISOString();
        if (!await tx.claimRender(kind, id, at, op.actor.personId)) {
          throw new Refusal('print_job_used', 409, { kind, renderedAt: (kind === 'batch' ? (await tx.batch(id))?.renderedAt : (await tx.reprint(id))?.renderedAt) ?? '' });
        }
        const ticketIds = kind === 'batch' ? (record as PrintBatch).ticketIds : [(record as ReprintRequest).ticketId];
        const tickets = await Promise.all(ticketIds.map(t => tx.ticket(t)));
        // Only a ticket's current copy prints. A batch ticket already replaced by a reprint, or a reprint overtaken by a later one, is listed, not printed.
        const wanted = (t: Ticket) => kind === 'batch' ? t.copy === 1 : t.copy === (record as ReprintRequest).toCopy;
        const printable = tickets.filter((t): t is Ticket => !!t && wanted(t));
        const skipped = tickets.filter((t): t is Ticket => !!t && !wanted(t)).map(t => t.number);
        await tx.append(event(op, 'allowed', place, id, { kind, numbers: printable.map(t => t.number), copies: printable.map(t => String(t.copy)), skipped }));
        return { kind, id, tickets: printable, skipped, renderedAt: at };
      });
    },

    // ---- Staff views (own temple) ----
    async receiptPrinting(session: string, receipt: Receipt) {
      const op = await operation(session, 'ticketing.ticket.read');
      if (!may(op, 'ticket.lookup', receipt) && !may(op, 'ticket.print', receipt)) return null;
      const [stored, tickets, batches, reprints] = await Promise.all([store.receipt(receipt.id), store.tickets(receipt.id), store.batches(receipt.id), store.reprints({ receiptId: receipt.id })]);
      return { originalsPrinted: stored?.originalsPrinted ?? 0, tickets, batches, reprints,
        can: { print: may(op, 'ticket.print', receipt), request: may(op, 'ticket.reprint.request', receipt) } };
    },
    async reprintQueue(session: string) {
      const op = await operation(session, 'ticketing.reprint.queue');
      const assignment = op.actor.assignment;
      if (!assignment || !grantedPermissions(assignment).includes('ticket.reprint.approve')) return refuse(op, 'permission_denied', 403);
      // The same scope rule as a decision (own temple, authority instrument, amount within its bound); own requests are listed but cannot be decided.
      const inScope = (r: ReprintRequest) => !!roleDecision(assignment, 'ticket.reprint.approve', { institution: r.institution, jurisdiction: r.jurisdiction,
        initiatorPersonId: r.requestedBy + ':queue', amountMinor: r.amountMinor, ...(assignment.station ? { station: assignment.station } : {}) }, op.actor.personId, op.at);
      const list = (await store.reprints({ institution: assignment.institution })).filter(inScope);
      return { pending: list.filter(r => r.status === 'pending'), decided: list.filter(r => r.status !== 'pending').slice(-20), personId: op.actor.personId };
    },

    // ---- Public verification of a ticket QR: valid only for the ticket's current copy; safe fields only. ----
    async verify(token: unknown, code?: string) {
      const invalid = { valid: false as const };
      if (typeof token !== 'string' || token.length > 600) return invalid;
      const parts = token.split('.');
      if (parts.length !== 3 || parts[0] !== 'MPT1') return invalid;
      const body = parts[0] + '.' + parts[1];
      if (!sameMac(hmac(options.qrSecret, body), Buffer.from(parts[2], 'base64url'))) return invalid;
      let payload: { t?: unknown; n?: unknown; k?: unknown; c?: unknown; i?: unknown } = {};
      try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return invalid; }
      if (typeof payload.t !== 'string' || typeof payload.n !== 'string' || typeof payload.k !== 'string' || !idPattern.test(payload.k)
        || typeof payload.c !== 'number' || typeof payload.i !== 'string' || !idPattern.test(payload.i)) return invalid;
      if (code !== undefined && payload.t !== code) return invalid;
      const temple = await registry.byCode(payload.t);
      const ticket = await store.ticket(payload.k);
      if (!temple || !ticket || ticket.institution !== temple.id || ticket.number !== payload.n) return invalid;
      const copy = ticket.copies.find(c => c.copy === payload.c && c.copyId === payload.i);
      if (!copy) return invalid;
      if (ticket.copy !== copy.copy) return { valid: false as const, reason: 'superseded' as const, number: ticket.number, copy: copy.copy };
      return { valid: true as const, ticket: {
        number: ticket.number, receiptNumber: ticket.receiptNumber, temple: { registryCode: ticket.registryCode, name: ticket.templeName }, offering: ticket.offeringName,
        kind: ticket.kind, date: ticket.slot.date, start: ticket.slot.start, end: ticket.slot.end, ticket: ticket.index, of: ticket.of,
        copy: ticket.copy, duplicate: ticket.copy > 1, issuedAt: copy.issuedAt } };
    },
  };
}

import { counterWait, counterReview, type Stamp, type ReviewStore } from './workflow-verification.ts';
// Ticket printing: original prints capped at the paid quantity, one ticket number and QR per printed ticket, and an approved reprint
// workflow (docs/modules/printing.md). Authority rules are illustrative.
//
// Originals: a print run takes a count. Across all runs a receipt can have at most `quantity` originals (claimed with one conditional
// increment on the receipt). Each original gets its own number from the range reserved at payment and its own signed QR.
// Reprints: a replacement for an issued ticket is requested with a reason, then approved by a different authorized person. Approval
// issues the next copy and, in the same transaction, makes every earlier copy's QR invalid: a ticket QR verifies only while its copy is
// the ticket's current copy. Every reprint copy carries the DUPLICATE background watermark.
// Printing goes only to an active printer assigned to the cashier's own counter (same temple), after a fresh face/liveness step-up for
// that counter. Each print is a job: claim + job in one transaction, then the printer adapter; a failure before paper may be retried with
// the same numbers and QRs, an unknown outcome may not (a replacement needs a reprint). Every allowed and refused action is evidenced.
// Ticketing suspension does not stop printing or reprints of already-paid tickets (owner decision 2026-12-04); new bookings stay blocked.
// No gate redemption or refunds here.
import { decidesHere, escalationRefusal, withEscalation, type Escalation } from './escalation.ts';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AccessError } from './access.ts';
import { admissionTicketNumber } from './bookings.ts';
import type { makeAccess } from './access.ts';
import type { EvidenceInput } from './evidence.ts';
import type { Receipt, ReceiptImage } from './bookings.ts';
import type { RegistryStore } from './registry.ts';
import { tenantEvent } from './registry.ts';
import { grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import type { DeviceStore, Printer } from './devices.ts';
import type { PrinterAdapter } from './printer-adapter.ts';
import { printPage } from './print-view.ts';
import { imageLimits, processReceiptImage, receiptImageBudget } from './receipt-image-process.ts';
import { ObjectStoreError } from './object-store.ts';
import type { ObjectStore } from './object-store.ts';
import { a4ReceiptPage } from './receipt-a4-view.ts';

export type TicketCopy = { copy: number; copyId: string; source: 'original' | 'reprint'; issuedAt: string; issuedBy: string; reprintId?: string };
export type Ticket = {
  offeringId?: string; serial?: string;
  id: string; institution: string; jurisdiction?: string; receiptId: string; bookingId: string; orderId: string; receiptNumber: string;
  index: number; of: number; number: string; registryCode: string; templeName: string; offeringName: string; kind: string;
  slot: Receipt['slot']; unitAmountMinor: number; batchId: string;
  // Sankalpa details of the sale (src/sankalpa.ts), shown on the seva ticket only; the gate scan and the public check never carry them.
  sankalpa?: Receipt['sankalpa'];
  copy: number; copyId: string; qr: string; copies: TicketCopy[]; issuedAt: string;
};
export type PrintBatch = {
  id: string; institution: string; jurisdiction?: string; receiptId: string; orderId: string; requestKey: string; digest: string; count: number;
  ticketIds: string[]; numbers: string[]; printedBy: string; at: string;
};
export type PrintJobStatus = 'sending' | 'printed' | 'failed_no_paper' | 'uncertain';
export type PrintAttempt = { n: number; phase: 'sent' | 'printed' | 'failed' | 'unknown'; at: string; by: string; printerId: string; error?: string };
export type PrintJob = {
  id: string; institution: string; jurisdiction?: string; kind: 'original' | 'reprint'; receiptId: string; orderId: string; batchId?: string; reprintId?: string;
  ticketIds: string[]; numbers: string[]; copies: number[]; counterId: string; printerId: string; requestedBy: string; createdAt: string; updatedAt: string;
  status: PrintJobStatus; attempts: PrintAttempt[]; lastError?: string;
};
export type ReprintStatus = 'pending' | 'approved' | 'rejected';
export type ReprintRequest = {
  workflowCheck?:Stamp;
  id: string; institution: string; jurisdiction?: string; ticketId: string; ticketNumber: string; receiptId: string; orderId: string; fromCopy: number; amountMinor: number;
  reason: string; requestedBy: string; requestedAt: string; status: ReprintStatus; decidedBy?: string; decidedAt?: string; note?: string;
  // Same-person rule: the requester also approves reprints, so the EO decides (src/escalation.ts).
  escalation?: Escalation;
  toCopy?: number; dispatched: boolean; dispatchedAt?: string; jobId?: string;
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
  claimReprintDispatch(id: string, at: string, jobId: string): Promise<boolean>;   // approved and not dispatched -> dispatched
  insertJob(job: PrintJob): Promise<void>;
  job(id: string): Promise<PrintJob | null>;
  setJob(id: string, from: PrintJobStatus[], patch: Partial<PrintJob>, attempt: PrintAttempt): Promise<boolean>;   // status in from -> patch, attempt appended
  append(event: EvidenceInput): Promise<void>;
  // Receipt image reference: set image (version expected -> expected + 1) only while no original ticket is printed and the receipt is not
  // refunded, and only if the new object is still tracked as 'pending'; in the same unit of work the new object becomes 'referenced' and
  // the replaced one 'retired'. Returns the retired key for deletion after commit.
  attachImage(receiptId: string, expectedVersion: number, image: ReceiptImage): Promise<{ result: 'saved' | 'conflict' | 'locked'; retired?: string }>;
}
// Lifecycle of every object written to object storage. An object is deleted only after a conditional claim ('deleting') that succeeds
// only while no receipt references its key, so a referenced image is never deleted and a receipt never points at a deleted object.
export type ImageObjectState = 'pending' | 'referenced' | 'retired' | 'deleting';
export type ImageObject = { key: string; institution: string; receiptId: string; state: ImageObjectState; createdAt: string; updatedAt: string };
export interface PrintStore extends ReviewStore {
  trackImageObject(object: ImageObject): Promise<void>;
  claimImageObject(key: string, from: ImageObjectState[], at: string, createdBefore?: string): Promise<boolean>;
  forgetImageObject(key: string): Promise<void>;
  sweepableImageObjects(pendingBefore: string, limit: number): Promise<ImageObject[]>;
  imageObject(key: string): Promise<ImageObject | null>;
  transact<T>(run: (tx: PrintTx) => Promise<T>): Promise<T>;
  receipt(id: string): Promise<(Receipt & { originalsPrinted?: number }) | null>;
  ticket(id: string): Promise<Ticket | null>;
  tickets(receiptId: string): Promise<Ticket[]>;
  batch(id: string): Promise<PrintBatch | null>;
  batches(receiptId: string): Promise<PrintBatch[]>;
  reprint(id: string): Promise<ReprintRequest | null>;
  reprints(filter: { receiptId?: string; institution?: string; status?: ReprintStatus }): Promise<ReprintRequest[]>;
  job(id: string): Promise<PrintJob | null>;
  jobs(receiptId: string): Promise<PrintJob[]>;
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

type PrintAccess = Pick<ReturnType<typeof makeAccess>, 'activeActor' | 'requirePrintVerification' | 'stepUpStatus'>;
// Refusal reasons returned as-is (they reveal nothing about another temple); other 403s are reported as permission_denied.
const explicit = new Set(['self_approval_refused', 'fresh_verification_required', 'stale_verification', 'station_mismatch', 'counter_not_assigned',
  'printer_not_assigned', 'counter_mismatch']);
export function makePrinting(store: PrintStore, registry: Pick<RegistryStore, 'byCode'>, access: PrintAccess, devices: DeviceStore, adapter: PrinterAdapter | undefined,
  options: { clock?: () => Date; qrSecret: string; images?: ObjectStore; testPrinter?: { latest(jobId: string): { document: string } | undefined; script(printerId: string, outcome: never): void };
    // M04-01 (pre-GCP batch 6): the temple's current approved ticket template (late-bound: set once the hospitality services exist).
    templates?: { active?(institution: string, kind: 'ticket'): Promise<{ header: string[]; footer: string[]; label: string } | null> } }) {
  const clock = options.clock ?? (() => new Date());
  const workflowReview=counterReview('reprintRequests',store,access,clock);
  if (options.qrSecret.length < 32) throw new Error('QR secret must be at least 32 characters');
  async function operation(session: string, action: string): Promise<Operation> {
    return { actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() };
  }
  const event = (op: Operation, outcome: EvidenceInput['outcome'], place?: { id?: string; jurisdiction?: string }, record?: string, detail?: EvidenceInput['detail']): EvidenceInput =>
    tenantEvent(op.actor, { action: op.action, outcome, record, correlation: op.correlation, at: op.at, policyVersion, detail }, place);
  async function refuse(op: Operation, reason: string, status: number, place?: { id?: string; jurisdiction?: string }, record?: string, detail?: EvidenceInput['detail']): Promise<never> {
    await store.record({ ...event(op, 'denied', place, record, { assignmentInstitution: op.actor.assignment?.institution, ...detail }), reason });
    throw new AccessError(status, status === 403 && !explicit.has(reason) ? 'permission_denied' : reason);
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
  const images = options.images;
  // Delete an object that no receipt references: claim it (conditional), delete it from object storage, then forget it. A failure at any
  // step leaves it claimed or tracked for the sweeper; deleting a missing object succeeds, so a retry is safe.
  async function release(key: string, from: ImageObjectState[], createdBefore?: string) {
    if (!images) return false;
    try {
      if (!await store.claimImageObject(key, from, clock().toISOString(), createdBefore)) return false;
      await images.delete(key);
      await store.forgetImageObject(key);
      return true;
    } catch { return false; }
  }
  // Receipt image and A4 receipt: staff of the receipt's temple who may issue, look up or handle reprints of its tickets.
  async function viewable(op: Operation, receiptId?: string) {
    const receipt = receiptId ? await store.receipt(receiptId) : null;
    if (receipt && ['ticket.print', 'ticket.lookup', 'ticket.reprint.request', 'ticket.reprint.approve'].some(p => may(op, p, receipt))) return receipt;
    return own(op, 'ticket.print', receipt, receiptId);
  }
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

  // Counter, printer and step-up gate for every print action (originals, duplicates, retries). Order: own counter -> printer on that
  // counter -> fresh face/liveness for that counter. Each refusal is evidenced under the actor's own temple.
  async function gate(session: string, op: Operation, record: { id: string; institution: string; jurisdiction?: string }, printerRef: unknown, counterRequired?: string) {
    const place = { id: record.institution, jurisdiction: record.jurisdiction };
    if (!adapter) return refuse(op, 'printer_unavailable', 503, place, record.id);
    const station = op.actor.assignment?.station;
    const counter = station ? await devices.counter(record.institution, station) : null;
    if (!counter || counter.status !== 'active') return refuse(op, 'counter_not_assigned', 403, place, record.id, { station: station ?? '' });
    if (counterRequired && counter.id !== counterRequired) return refuse(op, 'counter_mismatch', 403, place, record.id, { counter: counter.id, jobCounter: counterRequired });
    const printerId = typeof printerRef === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(printerRef) ? printerRef : '';
    const printer = printerId ? await devices.printer(record.institution, printerId) : null;
    if (!printer || printer.counterId !== counter.id || printer.status !== 'active') {
      return refuse(op, 'printer_not_assigned', 403, place, record.id, { counter: counter.id, printerRef: printerId.slice(0, 64) });
    }
    try {
      const verified = await access.requirePrintVerification(session, counter.id);
      return { counter, printer, verifiedAt: 'verifiedAt' in verified ? String(verified.verifiedAt) : '' };
    } catch (error) {
      if (error instanceof AccessError) return refuse(op, error.message, error.status, place, record.id, { counter: counter.id, printer: printer.id });
      throw error;
    }
  }
  // Sends one attempt of a job to the printer and records the outcome. Called only after a transaction moved the job to 'sending'.
  async function dispatch(op: Operation, job: PrintJob, tickets: Ticket[], printer: Printer) {
    const n = job.attempts.filter(a => a.phase === 'sent').length;
    const document = printPage({ kind: job.kind, tickets, printedAt: op.at.toISOString(), printer: printer.name, jobId: job.id, attempt: n });
    let result: Awaited<ReturnType<PrinterAdapter['send']>>;
    const template = await options.templates?.active?.(job.institution, 'ticket').catch(() => null) ?? null;
    try {
      result = await adapter!.send({ jobId: job.id, attempt: n, printerId: printer.id, institution: job.institution, document, numbers: job.numbers, copies: job.copies,
        adapter: printer.adapter, ...(printer.dots ? { dots: printer.dots } : {}),
        tickets: tickets.map(t => ({ templeName: t.templeName, registryCode: t.registryCode, offeringName: t.offeringName, kind: t.kind, date: t.slot.date, start: t.slot.start,
          end: t.slot.end, number: t.number, index: t.index, of: t.of, copy: t.copy, qr: t.qr, amountMinor: t.unitAmountMinor, issuedAt: t.issuedAt,
          ...(template ? { headerLines: template.header, footerLines: template.footer, template: template.label } : {}) })) });
    } catch {
      result = { outcome: 'unknown', error: 'adapter_error' };
    }
    const status: PrintJobStatus = result.outcome === 'printed' ? 'printed' : result.outcome === 'failed' ? 'failed_no_paper' : 'uncertain';
    const error = result.outcome === 'printed' ? undefined : result.error;
    const place = { id: job.institution, jurisdiction: job.jurisdiction };
    return store.transact(async tx => {
      const at = tx.now().toISOString();
      const phase = result.outcome === 'printed' ? 'printed' as const : result.outcome === 'failed' ? 'failed' as const : 'unknown' as const;
      if (!await tx.setJob(job.id, ['sending'], { status, updatedAt: at, ...(error ? { lastError: error } : {}) }, { n, phase, at, by: op.actor.personId, printerId: printer.id, ...(error ? { error } : {}) })) {
        throw new Error('print_job_state');
      }
      await tx.append({ ...event(op, status === 'printed' ? 'allowed' : 'denied', place, job.id, { kind: job.kind, attempt: n, printer: printer.id, counter: job.counterId,
        numbers: job.numbers, copies: job.copies.map(String), status, ...(template ? { layoutVersion: template.label } : {}) }), action: 'ticketing.ticket.print.dispatch', ...(error ? { reason: status === 'uncertain' ? 'printer_outcome_unknown' : 'printer_failed_before_paper' } : {}) });
      return (await tx.job(job.id))!;
    });
  }
  const newJob = (op: Operation, at: string, base: Pick<PrintJob, 'institution' | 'jurisdiction' | 'kind' | 'receiptId' | 'orderId' | 'batchId' | 'reprintId'>, tickets: Ticket[], counter: string, printer: string): PrintJob => ({
    id: randomUUID(), ...base, ticketIds: tickets.map(t => t.id), numbers: tickets.map(t => t.number), copies: tickets.map(t => t.copy), counterId: counter, printerId: printer,
    requestedBy: op.actor.personId, createdAt: at, updatedAt: at, status: 'sending', attempts: [{ n: 1, phase: 'sent', at, by: op.actor.personId, printerId: printer }],
  });

  return {
    workflowReview,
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
      // An offering marked "Image attachment required?" (snapshot on the receipt): no original is issued until one image is attached.
      // Checked here for an early answer and again atomically when the originals are claimed. The paid order and receipt stay as they are.
      if (receipt.imageRequired && !receipt.image && !(receipt as { originalsPrinted?: number }).originalsPrinted) return refuse(op, 'receipt_image_required', 409, place, receipt.id);
      const digest = sha(JSON.stringify({ receipt: receipt.id, count }));
      const { counter, printer, verifiedAt } = await gate(session, op, receipt, body.printer);
      const issued = await guarded(op, place, receipt.id, async tx => {
        const at = tx.now().toISOString();
        const earlier = await tx.batchByKey(receipt.institution, requestKey);
        if (earlier) {
          if (earlier.digest !== digest) throw new Refusal('request_key_reused', 409, { batchId: earlier.id });
          await tx.append(event(op, 'allowed', place, earlier.id, { replay: true, receiptId: receipt.id, count }));
          return { batch: earlier, replayed: true, job: null as PrintJob | null, tickets: [] as Ticket[] };
        }
        const current = await tx.receipt(receipt.id);
        const printed = await tx.claimOriginals(receipt.id, count);
        if (printed === null && current?.status === 'refunded') throw new Refusal('receipt_refunded', 409);
        if (printed === null && current?.imageRequired && !current.image) throw new Refusal('receipt_image_required', 409);
        if (printed === null) {
          throw new Refusal('print_cap_reached', 409, { quantity: receipt.quantity, alreadyPrinted: current?.originalsPrinted ?? 0, requested: count,
            remaining: receipt.quantity - (current?.originalsPrinted ?? 0) });
        }
        const batchId = randomUUID();
        const tickets: Ticket[] = [];
        for (let index = printed - count + 1; index <= printed; index++) {
          const id = randomUUID(), copyId = randomUUID();
          const base = { id, registryCode: receipt.registryCode, number: admissionTicketNumber(receipt, index) };
          tickets.push({ ...base, ...(receipt.ticketRange ? { offeringId: receipt.ticketRange.offeringId, serial: base.number.slice(base.number.lastIndexOf('/') + 1) } : {}),
            institution: receipt.institution, jurisdiction: receipt.jurisdiction, receiptId: receipt.id, bookingId: receipt.bookingId,
            orderId: receipt.orderId, receiptNumber: receipt.number, index, of: receipt.quantity, templeName: receipt.templeName, offeringName: receipt.offeringName,
            kind: receipt.kind, slot: receipt.slot, unitAmountMinor: receipt.unitAmountMinor, batchId, ...(receipt.sankalpa ? { sankalpa: receipt.sankalpa } : {}), copy: 1, copyId, qr: qrFor(base, 1, copyId),
            copies: [{ copy: 1, copyId, source: 'original', issuedAt: at, issuedBy: op.actor.personId }], issuedAt: at });
        }
        const batch: PrintBatch = { id: batchId, institution: receipt.institution, jurisdiction: receipt.jurisdiction, receiptId: receipt.id, orderId: receipt.orderId,
          requestKey, digest, count, ticketIds: tickets.map(t => t.id), numbers: tickets.map(t => t.number), printedBy: op.actor.personId, at };
        const job = newJob(op, at, { institution: receipt.institution, jurisdiction: receipt.jurisdiction, kind: 'original', receiptId: receipt.id, orderId: receipt.orderId, batchId },
          tickets, counter.id, printer.id);
        await tx.insertTickets(tickets);
        await tx.insertBatch(batch);
        await tx.insertJob(job);
        await tx.append(event(op, 'allowed', place, batchId, { receiptId: receipt.id, receiptNumber: receipt.number, count, numbers: batch.numbers,
          originalsPrinted: printed, quantity: receipt.quantity, jobId: job.id, counter: counter.id, printer: printer.id, stepUpVerifiedAt: verifiedAt,
          ...(current?.image ? { imageVersion: current.image.version, imageDigest: current.image.sha256.slice(0, 16) } : {}) }));
        return { batch, replayed: false, job, tickets };
      });
      if (!issued.job) return { batch: issued.batch, replayed: true, job: null };
      return { batch: issued.batch, replayed: false, job: await dispatch(op, issued.job, issued.tickets, printer) };
    },

    // ---- The approved duplicate of a reprint: printed once through the same gate, then any failure is recovered through its job. ----
    async printReprint(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.ticket.reprint.print');
      const requestId = typeof body.request === 'string' && idPattern.test(body.request) ? body.request : undefined;
      const request = await own(op, 'ticket.print', requestId ? await store.reprint(requestId) : null, requestId);
      const place = { id: request.institution, jurisdiction: request.jurisdiction };
      if (request.status !== 'approved') return refuse(op, 'reprint_not_approved', 409, place, request.id, { status: request.status });
      const { counter, printer, verifiedAt } = await gate(session, op, request, body.printer);
      const issued = await guarded(op, place, request.id, async tx => {
        const at = tx.now().toISOString();
        const ticket = (await tx.ticket(request.ticketId))!;
        if ((ticket as { status?: string }).status === 'refunded') throw new Refusal('ticket_refunded', 409);
        if (ticket.copy !== request.toCopy) throw new Refusal('ticket_changed', 409, { toCopy: request.toCopy ?? 0, currentCopy: ticket.copy });
        const job = newJob(op, at, { institution: request.institution, jurisdiction: request.jurisdiction, kind: 'reprint', receiptId: request.receiptId, orderId: request.orderId,
          reprintId: request.id }, [ticket], counter.id, printer.id);
        if (!await tx.claimReprintDispatch(request.id, at, job.id)) throw new Refusal('reprint_already_printed', 409);
        await tx.insertJob(job);
        await tx.append(event(op, 'allowed', place, request.id, { ticketNumber: ticket.number, copy: ticket.copy, jobId: job.id, counter: counter.id, printer: printer.id, stepUpVerifiedAt: verifiedAt }));
        return { job, ticket };
      });
      return { job: await dispatch(op, issued.job, [issued.ticket], printer) };
    },

    // ---- Recovery: a job that failed before any paper was produced is sent again with the same tickets, numbers and QRs. ----
    // Only from the same counter, through the same gate. A printed job or an uncertain one (paper may exist) cannot be retried.
    async retryJob(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.ticket.print.retry');
      const jobId = typeof body.job === 'string' && idPattern.test(body.job) ? body.job : undefined;
      const job = await own(op, 'ticket.print', jobId ? await store.job(jobId) : null, jobId);
      const place = { id: job.institution, jurisdiction: job.jurisdiction };
      if (job.status !== 'failed_no_paper') return refuse(op, job.status === 'uncertain' ? 'print_outcome_unknown_use_reprint' : 'print_job_not_retryable', 409, place, job.id, { status: job.status });
      const { printer } = await gate(session, op, job, body.printer ?? job.printerId, job.counterId);
      const claimed = await guarded(op, place, job.id, async tx => {
        const at = tx.now().toISOString();
        const tickets = await Promise.all(job.ticketIds.map(id => tx.ticket(id)));
        // The job prints exactly the copies it was created for; a ticket replaced meanwhile is not printed from this job.
        if (tickets.some(t => (t as { status?: string } | null)?.status === 'refunded')) throw new Refusal('ticket_refunded', 409);
        if (tickets.some((t, i) => !t || t.copy !== job.copies[i])) throw new Refusal('ticket_changed', 409);
        const n = job.attempts.filter(a => a.phase === 'sent').length + 1;
        if (!await tx.setJob(job.id, ['failed_no_paper'], { status: 'sending', updatedAt: at, printerId: printer.id }, { n, phase: 'sent', at, by: op.actor.personId, printerId: printer.id })) {
          throw new Refusal('print_job_not_retryable', 409);
        }
        await tx.append(event(op, 'allowed', place, job.id, { kind: job.kind, attempt: n, numbers: job.numbers, printer: printer.id, counter: job.counterId }));
        return { job: (await tx.job(job.id))!, tickets: tickets as Ticket[] };
      });
      return { job: await dispatch(op, claimed.job, claimed.tickets, printer) };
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
        // An admitted ticket has been used; it is not replaced (a replacement could never admit anyway).
        if ((current as { admittedAt?: string }).admittedAt) throw new Refusal('ticket_already_admitted', 409, { ticketNumber: ticket.number });
        if ((current as { status?: string }).status === 'refunded') throw new Refusal('ticket_refunded', 409, { ticketNumber: ticket.number });
        const request: ReprintRequest = { id: randomUUID(), institution: ticket.institution, jurisdiction: ticket.jurisdiction, ticketId: ticket.id, ticketNumber: ticket.number,
          receiptId: ticket.receiptId, orderId: ticket.orderId, fromCopy: current.copy, amountMinor: ticket.unitAmountMinor, reason, requestedBy: op.actor.personId, requestedAt: at, status: 'pending', dispatched: false,
          ...withEscalation(op.actor, 'ticket.reprint.approve', at) };
        await workflowReview.prepare(request);
        if (await tx.insertReprint(request) === 'pending_exists') throw new Refusal('reprint_pending', 409, { ticketNumber: ticket.number });
        await tx.append(event(op, 'allowed', place, request.id, { ticketId: ticket.id, ticketNumber: ticket.number, fromCopy: current.copy, reason,
          ...(request.escalation ? { escalatedTo: request.escalation.to, escalation: request.escalation.reason } : {}) }));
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
      const escalated = found && authority ? escalationRefusal(assignment, found) : null;
      if (escalated) return refuse(op, escalated, 403, { id: found!.institution, jurisdiction: found!.jurisdiction }, found!.id, { ticketNumber: found!.ticketNumber });
      if (!authority || !found) {
        const reason = !assignment ? 'assignment_required' : !grantedPermissions(assignment).includes('ticket.reprint.approve') ? 'permission_denied' : found ? 'temple_scope_mismatch' : 'permission_denied';
        return refuse(op, reason, 403, found ? { id: found.institution, jurisdiction: found.jurisdiction } : undefined, found ? found.id : undefined);
      }
      const request = found;
      workflowReview.guard(request,personId);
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
        if ((ticket as { admittedAt?: string }).admittedAt) throw new Refusal('ticket_already_admitted', 409, { ticketNumber: ticket.number });
        if ((ticket as { status?: string }).status === 'refunded') throw new Refusal('ticket_refunded', 409, { ticketNumber: ticket.number });
        const toCopy = request.fromCopy + 1, copyId = randomUUID();
        const next: TicketCopy = { copy: toCopy, copyId, source: 'reprint', issuedAt: at, issuedBy: op.actor.personId, reprintId: request.id };
        if (!await tx.setReprint(request.id, 'pending', { status: 'approved', decidedBy: op.actor.personId, decidedAt: at, note, toCopy })) throw new Refusal('reprint_not_pending', 409);
        // Conditional on the copy and on the ticket not being admitted: a scan committed first makes the approval fail here.
        if (!await tx.supersede(ticket.id, request.fromCopy, next, qrFor(ticket, toCopy, copyId))) {
          const now = await tx.ticket(ticket.id);
          throw new Refusal((now as { admittedAt?: string } | null)?.admittedAt ? 'ticket_already_admitted' : 'ticket_changed', 409, { fromCopy: request.fromCopy, currentCopy: now?.copy ?? 0 });
        }
        await tx.append({ ...event(op, 'allowed', place, request.id, { decision, ticketId: ticket.id, ticketNumber: ticket.number, fromCopy: request.fromCopy, toCopy,
          invalidatedCopies: Array.from({ length: request.fromCopy }, (_, i) => String(i + 1)), reason: request.reason, requestedBy: request.requestedBy, note, authorityReference }), action: 'ticketing.ticket.reprint.approve' });
        return { ...current, status: 'approved' as const, decidedBy: op.actor.personId, decidedAt: at, note, toCopy };
      });
    },

    // ---- Staff views (own temple) ----
    async receiptPrinting(session: string, receipt: Receipt) {
      const op = await operation(session, 'ticketing.ticket.read');
      if (!may(op, 'ticket.lookup', receipt) && !may(op, 'ticket.print', receipt)) return null;
      const [stored, tickets, batches, reprints, jobs] = await Promise.all([store.receipt(receipt.id), store.tickets(receipt.id), store.batches(receipt.id),
        store.reprints({ receiptId: receipt.id }), store.jobs(receipt.id)]);
      const station = op.actor.assignment?.station;
      const counter = station ? await devices.counter(receipt.institution, station) : null;
      const printers = counter && counter.status === 'active' ? (await devices.printersFor(receipt.institution, counter.id)).filter(p => p.status === 'active') : [];
      const stepUp = counter ? await access.stepUpStatus(session, 'print:' + counter.id) : { fresh: false as const };
      return { originalsPrinted: stored?.originalsPrinted ?? 0, tickets, batches, reprints, jobs, counter, printers, stepUp, testPrinter: !!options.testPrinter,
        image: { required: !!stored?.imageRequired, current: stored?.image ?? null, locked: (stored?.originalsPrinted ?? 0) > 0 || stored?.status === 'refunded' },
        can: { print: may(op, 'ticket.print', receipt) && !!adapter, request: may(op, 'ticket.reprint.request', receipt) } };
    },
    // ---- Local test printer (development only): what it printed for a job of the own temple, and scripted failures for its printers. ----
    async testPrinterOutput(session: string, jobId: string) {
      if (!options.testPrinter) throw new AccessError(404, 'not_found');
      const op = await operation(session, 'ticketing.test_printer.read');
      const job = await own(op, 'ticket.lookup', idPattern.test(jobId) ? await store.job(jobId) : null, jobId);
      return options.testPrinter.latest(job.id)?.document ?? null;
    },
    async scriptTestPrinter(session: string, body: Record<string, unknown>) {
      if (!options.testPrinter) throw new AccessError(404, 'not_found');
      const op = await operation(session, 'ticketing.test_printer.script');
      const institution = op.actor.assignment?.institution ?? '';
      const printer = typeof body.printer === 'string' ? await devices.printer(institution, body.printer) : null;
      const outcome = ['printed', 'jam_before_paper', 'offline', 'no_response'].includes(String(body.outcome)) ? String(body.outcome) : null;
      if (!printer || !outcome || !may(op, 'ticket.print', printer)) throw new AccessError(404, 'not_found');
      options.testPrinter.script(printer.id, outcome as never);
      return { scripted: outcome, printer: printer.id };
    },
    // ---- Receipt image (one per receipt/order): attached by the ticket issuer (ticket.print) of the receipt's temple, before the first
    // original is printed. The upload is validated, decoded, oriented, downscaled to the A4 image box at print resolution and re-encoded
    // (src/receipt-image-process.ts); only that copy is kept, in private object storage under a new opaque key. MongoDB keeps the key and
    // non-binary metadata. The same result again is a replay; a different image replaces the current one until issuance, then it is
    // locked. Order: track the key as pending -> write the object -> reference it in one transaction (CAS) -> delete the replaced object.
    // Any failure leaves either the old reference intact or an unreferenced pending object for the sweeper; never a broken reference.
    async attachImage(session: string, receiptRef: unknown, declaredType: string, data: Buffer) {
      const op = await operation(session, 'ticketing.receipt.image.attach');
      const receiptId = typeof receiptRef === 'string' && idPattern.test(receiptRef) ? receiptRef : undefined;
      const receipt = await own(op, 'ticket.print', receiptId ? await store.receipt(receiptId) : null, receiptId);
      const place = { id: receipt.institution, jurisdiction: receipt.jurisdiction };
      if (!receipt.imageRequired) return refuse(op, 'image_not_required', 409, place, receipt.id);
      if (receipt.status === 'refunded') return refuse(op, 'receipt_refunded', 409, place, receipt.id);
      if ((receipt.originalsPrinted ?? 0) > 0) return refuse(op, 'receipt_image_locked', 409, place, receipt.id, { imageVersion: receipt.image?.version ?? 0 });
      if (!images) return refuse(op, 'image_storage_unavailable', 503, place, receipt.id);
      const processed = processReceiptImage(data, declaredType);
      if ('refused' in processed) {
        const status = processed.refused === 'image_too_large' ? 413 : processed.refused === 'unsupported_image_type' || processed.refused === 'unsupported_image_encoding' ? 415 : 400;
        return refuse(op, processed.refused, status, place, receipt.id, { size: data.length, declaredType: declaredType.slice(0, 40) });
      }
      const facts = { receiptNumber: receipt.number, contentType: processed.contentType, storedBytes: processed.bytes.length, width: processed.width, height: processed.height,
        quality: processed.quality, uploadBytes: processed.source.size, uploadWidth: processed.source.width, uploadHeight: processed.source.height,
        uploadType: processed.source.contentType, orientation: processed.source.orientation, imageDigest: processed.sha256.slice(0, 16) };
      if (receipt.image?.sha256 === processed.sha256) {
        await store.record(event(op, 'allowed', place, receipt.id, { ...facts, imageVersion: receipt.image.version, replay: true }));
        return { image: receipt.image, replayed: true, orderId: receipt.orderId };
      }
      const at = op.at.toISOString();
      const key = `receipt-images/v1/${randomUUID()}.jpg`;
      await store.trackImageObject({ key, institution: receipt.institution, receiptId: receipt.id, state: 'pending', createdAt: at, updatedAt: at });
      try {
        await images.put(key, processed.bytes, processed.contentType);
      } catch (error) {
        await release(key, ['pending']);
        if (error instanceof ObjectStoreError) return refuse(op, 'image_storage_unavailable', 503, place, receipt.id, { storeError: error.message.slice(0, 60) });
        throw error;
      }
      const version = (receipt.image?.version ?? 0) + 1;
      const image: ReceiptImage = { key, version, contentType: processed.contentType, size: processed.bytes.length, width: processed.width,
        height: processed.height, sha256: processed.sha256, attachedBy: op.actor.personId, attachedAt: at };
      let outcome: Awaited<ReturnType<PrintTx['attachImage']>>;
      try {
        outcome = await store.transact(async tx => {
          const result = await tx.attachImage(receipt.id, receipt.image?.version ?? 0, image);
          if (result.result === 'saved') await tx.append(event(op, 'allowed', place, receipt.id, { ...facts, imageVersion: version, replaced: !!receipt.image }));
          return result;
        });
      } catch (error) {
        if (error instanceof PrintRefusal) outcome = { result: 'conflict' };
        // Otherwise the commit outcome is unknown: the object stays 'pending' (or became 'referenced'); the sweeper deletes it only if
        // nothing references it, so the error never leaves a broken reference.
        else throw error;
      }
      if (outcome.result !== 'saved') {
        await release(key, ['pending']);
        return refuse(op, outcome.result === 'locked' ? 'receipt_image_locked' : 'receipt_image_changed_meanwhile', 409, place, receipt.id);
      }
      if (outcome.retired) await release(outcome.retired, ['retired']);
      return { image, replayed: false, orderId: receipt.orderId };
    },
    // The current image's bytes from object storage, for staff of the receipt's temple who may issue, look up or reprint its tickets.
    async receiptImage(session: string, receiptRef: unknown) {
      const op = await operation(session, 'ticketing.receipt.image.read');
      const receiptId = typeof receiptRef === 'string' && idPattern.test(receiptRef) ? receiptRef : undefined;
      const receipt = await viewable(op, receiptId);
      const place = { id: receipt.institution, jurisdiction: receipt.jurisdiction };
      if (!receipt.image) return refuse(op, 'receipt_image_missing', 404, place, receipt.id);
      if (!images) return refuse(op, 'image_storage_unavailable', 503, place, receipt.id);
      let object: Awaited<ReturnType<ObjectStore['get']>>;
      try { object = await images.get(receipt.image.key); }
      catch (error) { if (error instanceof ObjectStoreError) return refuse(op, 'image_storage_unavailable', 503, place, receipt.id); throw error; }
      if (!object) return refuse(op, 'receipt_image_object_missing', 404, place, receipt.id, { imageVersion: receipt.image.version });
      await store.record(event(op, 'allowed', place, receipt.id, { imageVersion: receipt.image.version, imageDigest: receipt.image.sha256.slice(0, 16) }));
      return { contentType: receipt.image.contentType, data: object.body, version: receipt.image.version };
    },
    // Deletes unreferenced objects: retired (replaced) ones, claims left in 'deleting', and pending ones older than the cutoff (an upload
    // whose reference was never written). Each deletion first claims the object, which fails while any receipt references its key.
    async sweepImageObjects(pendingOlderThanMs = 15 * 60_000) {
      if (!images) return { deleted: 0 };
      const cutoff = new Date(clock().getTime() - pendingOlderThanMs).toISOString();
      let deleted = 0;
      for (const object of await store.sweepableImageObjects(cutoff, 200)) {
        if (await release(object.key, ['pending', 'retired', 'deleting'], object.state === 'pending' ? cutoff : undefined)) deleted++;
      }
      return { deleted };
    },
    imageLimits, receiptImageBudget,

    // A4 receipt with the attached image (regular laser/inkjet printer, browser print or Print to PDF). Available once the image is
    // locked by issuance; shows the receipt details, its payment-proof QR and the issued ticket numbers with their current copy (so an
    // approved reprint is reflected), never a ticket admission QR. Not sent to ESC/POS. Each rendering is audited.
    async a4Receipt(session: string, receiptRef: unknown) {
      const op = await operation(session, 'ticketing.receipt.a4.view');
      const receiptId = typeof receiptRef === 'string' && idPattern.test(receiptRef) ? receiptRef : undefined;
      const receipt = await viewable(op, receiptId);
      const place = { id: receipt.institution, jurisdiction: receipt.jurisdiction };
      if (!receipt.image) return refuse(op, 'receipt_image_missing', 409, place, receipt.id);
      if (!(receipt.originalsPrinted ?? 0)) return refuse(op, 'tickets_not_issued', 409, place, receipt.id);
      const tickets = await store.tickets(receipt.id);
      await store.record(event(op, 'allowed', place, receipt.id, { receiptNumber: receipt.number, imageVersion: receipt.image.version,
        imageDigest: receipt.image.sha256.slice(0, 16), tickets: tickets.length, copies: tickets.map(t => String(t.copy)) }));
      return a4ReceiptPage({ receipt, image: receipt.image, tickets, printedAt: op.at.toISOString(), printedBy: op.actor.personId });
    },

    // Reprints and invalidated tickets of a period (IST days): each request with who asked, who decided, and whether the old code was replaced (a reprint
    // invalidates the earlier QR). Read-only, for the people who read the temple's reports.
    async reprintReport(session: string, from: string, to: string) {
      const op = await operation(session, 'ticketing.reprint.report');
      const assignment = op.actor.assignment;
      const perms = assignment ? grantedPermissions(assignment) : [];
      if (!assignment || !['temple.operations.read', 'finance.reconcile', 'adjustment.approve'].some(x => perms.includes(x))) return refuse(op, 'permission_denied', 403);
      const day = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
      const list = (await store.reprints({ institution: assignment.institution })).filter(r => day(r.requestedAt) >= from && day(r.requestedAt) <= to);
      return list.map(r => ({ ticketNumber: r.ticketNumber, reason: r.reason, requestedBy: r.requestedBy, requestedAt: r.requestedAt, status: r.status, decidedBy: r.decidedBy, decidedAt: r.decidedAt, note: r.note, fromCopy: r.fromCopy, toCopy: r.toCopy, printed: r.dispatched, amountMinor: r.amountMinor }));
    },

    async reprintQueue(session: string) {
      const op = await operation(session, 'ticketing.reprint.queue');
      const assignment = op.actor.assignment;
      if (!assignment || !grantedPermissions(assignment).includes('ticket.reprint.approve')) return refuse(op, 'permission_denied', 403);
      // The same scope rule as a decision (own temple, authority instrument, amount within its bound); own requests are listed but cannot be decided.
      const inScope = (r: ReprintRequest) => !!roleDecision(assignment, 'ticket.reprint.approve', { institution: r.institution, jurisdiction: r.jurisdiction,
        initiatorPersonId: r.requestedBy + ':queue', amountMinor: r.amountMinor, ...(assignment.station ? { station: assignment.station } : {}) }, op.actor.personId, op.at);
      // Escalated requests are the EO's; the others the supervisor's (src/escalation.ts).
      const list = (await store.reprints({ institution: assignment.institution })).filter(r => inScope(r) && (!assignment.eoFinal || decidesHere(assignment, r)));
      return { pending: list.filter(r => r.status === 'pending').map(r => ({...r, waitingFor:counterWait(r,op.actor.personId)})), decided: list.filter(r => r.status !== 'pending').slice(-20), personId: op.actor.personId };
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

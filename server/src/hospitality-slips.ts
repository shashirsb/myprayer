// Printed booking and prasada slips (module 6, docs/modules/accommodation-prasada.md). Reuses the counter printing building blocks: the
// temple's counters and printers (src/devices.ts), the printer adapters (src/printer-adapter.ts: local test printer, ESC/POS print agent)
// and the same job states and reprint protections as tickets (src/printing.ts).
//
//   - Counter: the actor's assigned counter station; staff without a station (front desk, kitchen counter) name a counter of their own
//     temple. A station holder can only print at their station, and must pass the fresh face check for that station when the full sign-in
//     is on (the same requirePrintVerification as tickets).
//   - Printer: active and assigned to that counter.
//   - Original: exactly one per booking or coupon (copy 1), idempotent by request key. A job that failed before paper can be retried at
//     the same counter; an uncertain outcome is never retried automatically (it may have printed) and needs an approved reprint.
//   - Reprint: requested with a reason by a slip printer; approved or rejected by a different person holding the approval permission
//     (bookings: room.block.approve; coupons: ticket.reprint.approve). One open request per slip. Printing an approved reprint uses it
//     once and prints the next copy number with a "DUPLICATE (COPY n)" banner.
//   - Content: booking or coupon number, temple, dates, quantity and amount, the guest's masked name. Never a guest ID value or phone.
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { Refusal, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import { AccessError } from './access.ts';
import type { Counter, DeviceStore, Printer } from './devices.ts';
import type { PrinterAdapter } from './printer-adapter.ts';
import type { TicketFace } from './escpos.ts';
import type { Coupon, HospitalityStore, RoomBooking, SlipJob, SlipReprint } from './hospitality-store.ts';
import { escapeHtml } from './drawer.ts';

export type SlipKind = 'booking' | 'coupon';
export type SlipsOptions = HospitalityOptions & { devices?: DeviceStore; adapter?: PrinterAdapter;
  // M04-01 (pre-GCP batch 6): the temple's current approved room-slip or coupon template.
  templates?: { active(institution: string, kind: 'room' | 'coupon'): Promise<{ header: string[]; footer: string[]; label: string } | null> };
  printVerification?: (session: string, station: string) => Promise<unknown> };

const devicePattern = /^[A-Za-z0-9_-]{1,64}$/;
const sha = (v: string) => createHash('sha256').update(v).digest('hex').slice(0, 32);
const rupees = (minor: number) => 'Rs ' + (minor / 100).toFixed(2);
const printable = { booking: ['confirmed', 'checked_in', 'checked_out'], coupon: ['reserved', 'partially_fulfilled', 'fulfilled'] } as const;

// What a slip shows (shared by the HTML document of the local test printer and the ESC/POS face).
export function slipFace(kind: SlipKind, target: RoomBooking | Coupon, copy: number): TicketFace & { lines: string[] } {
  if (kind === 'booking') {
    const b = target as RoomBooking;
    return { templeName: b.templeName, registryCode: b.registryCode, offeringName: b.roomTypeName, kind: 'accommodation', date: b.checkIn, start: '12:00', end: '11:00',
      number: b.number, index: 1, of: 1, copy, qr: b.number, amountMinor: b.amountMinor, issuedAt: b.bookedAt, label: 'ACCOMMODATION SLIP',
      detail: `${b.rooms} ROOM(S) ${b.nights.length} NIGHT(S)`, footer: 'CHECK-OUT ' + b.checkOut + ' 11:00 IST',
      lines: [b.facilityName + ' · ' + b.roomTypeName, `Check-in ${b.checkIn} · Check-out ${b.checkOut}`, `${b.rooms} room(s) · ${b.guests} guest(s) · ${b.nights.length} night(s)`,
        'Guest ' + b.guestDisplay.split(' · ')[0], 'Amount ' + rupees(b.amountMinor) + (b.payment ? ' · ' + b.payment.mode : '')] };
  }
  const c = target as Coupon;
  const [start, end] = c.window.split('–');
  return { templeName: c.templeName, registryCode: c.registryCode, offeringName: c.offeringName, kind: c.kind, date: c.date, start: start ?? '', end: end ?? '',
    number: c.number, index: 1, of: 1, copy, qr: c.number, amountMinor: c.amountMinor, issuedAt: c.issuedAt, label: c.kind === 'meal' ? 'MEAL COUPON' : 'PRASADA COUPON',
    detail: `QTY ${c.quantity} ${c.unit.toUpperCase()}`, footer: 'VALID ONLY ON ' + c.date,
    lines: [c.offeringName, `${c.date} · ${c.window} IST`, `Quantity ${c.quantity} ${c.unit}`, 'Amount ' + rupees(c.amountMinor) + (c.payment ? ' · ' + c.payment.mode : '')] };
}
function slipDocument(face: ReturnType<typeof slipFace>, job: { id: string; attempt: number; printer: string; at: string }) {
  const dup = face.copy > 1 ? `<p class="dup">DUPLICATE (COPY ${face.copy})</p>` : '';
  return `<!doctype html><meta charset="utf-8"><title>${escapeHtml(face.number)}</title><style>body{font:14px monospace;width:72mm}.dup{background:#000;color:#fff;text-align:center}</style>` +
    `${dup}<h1>${escapeHtml(face.templeName)}</h1><p>${escapeHtml(face.registryCode)}</p><h2>${escapeHtml(face.label ?? '')}</h2>` +
    face.lines.map(l => `<p>${escapeHtml(l)}</p>`).join('') + `<p><b>${escapeHtml(face.number)}</b></p><p>${escapeHtml(face.footer ?? '')}</p>` +
    `<small>job ${escapeHtml(job.id)} · attempt ${job.attempt} · ${escapeHtml(job.printer)} · ${escapeHtml(job.at)}</small>`;
}

export function makeHospitalitySlips(store: HospitalityStore, access: FundAccess, options: SlipsOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, policy, ownTemple } = core;
  const S = policy.permissions.slips;
  const printPermissions = (kind: SlipKind) => kind === 'booking' ? S.booking : S.coupon;
  const approvePermission = (kind: SlipKind) => kind === 'booking' ? S.approveBooking : S.approveCoupon;
  const kindOf = (v: unknown): SlipKind | null => v === 'booking' || v === 'coupon' ? v : null;
  const load = async (kind: SlipKind, id: string) => kind === 'booking' ? await store.get('bookings', id) : await store.get('coupons', id);

  async function targetIn(op: Operation, kindRaw: unknown, idRaw: unknown, permissions: (k: SlipKind) => string[], extra?: Record<string, unknown>) {
    const kind = kindOf(kindRaw);
    const id = typeof idRaw === 'string' && uuidPattern.test(idRaw) ? idRaw : null;
    const target = kind && id ? await load(kind, id) : null;
    await require(op, permissions(kind ?? 'booking'), target ? placeOf(target) : null, typeof idRaw === 'string' ? idRaw.slice(0, 64) : undefined, extra);
    return { kind: kind!, target: target!, place: placeOf(target!) };
  }
  // Counter and printer for a print action (see the header). Every refusal is evidenced under the target's temple.
  async function gate(session: string, op: Operation, target: RoomBooking | Coupon, body: Record<string, unknown>, counterRequired?: string): Promise<{ counter: Counter; printer: Printer }> {
    const place = placeOf(target);
    if (!options.devices || !options.adapter) return refuse(op, 'printer_unavailable', 503, place, target.id);
    const station = op.actor.assignment?.station;
    const named = typeof body.counter === 'string' && devicePattern.test(body.counter) ? body.counter : '';
    if (station && named && named !== station) return refuse(op, 'counter_mismatch', 403, place, target.id, { counter: station, requested: named });
    const counterId = station ?? named;
    const counter = counterId ? await options.devices.counter(target.institution, counterId) : null;
    if (!counter || counter.status !== 'active') return refuse(op, 'counter_not_assigned', 403, place, target.id, { counter: counterId.slice(0, 64) });
    if (counterRequired && counter.id !== counterRequired) return refuse(op, 'counter_mismatch', 403, place, target.id, { counter: counter.id, jobCounter: counterRequired });
    const printerId = typeof body.printer === 'string' && devicePattern.test(body.printer) ? body.printer : '';
    const printer = printerId ? await options.devices.printer(target.institution, printerId) : null;
    if (!printer || printer.counterId !== counter.id || printer.status !== 'active') return refuse(op, 'printer_not_assigned', 403, place, target.id, { counter: counter.id, printerRef: printerId });
    if (station && options.printVerification) {
      try { await options.printVerification(session, station); } catch (error) {
        if (error instanceof AccessError) return refuse(op, error.message, error.status, place, target.id, { counter: counter.id, printer: printer.id });
        throw error;
      }
    }
    return { counter, printer };
  }
  // One attempt of a job (the job is already 'sending'); records the outcome.
  async function dispatch(op: Operation, job: SlipJob, target: RoomBooking | Coupon, printer: Printer) {
    const n = job.attempts.length;
    const template = await options.templates?.active(job.institution, job.kind === 'booking' ? 'room' : 'coupon').catch(() => null) ?? null;
    const face = { ...slipFace(job.kind, target, job.copy), ...(template ? { headerLines: template.header, footerLines: template.footer, template: template.label } : {}) };
    const { lines: _lines, ...ticket } = face;
    let result: Awaited<ReturnType<PrinterAdapter['send']>>;
    try {
      result = await options.adapter!.send({ jobId: job.id, attempt: n, printerId: printer.id, institution: job.institution, document: slipDocument(face, { id: job.id, attempt: n, printer: printer.name, at: op.at.toISOString() }),
        numbers: [job.number], copies: [job.copy], adapter: printer.adapter, ...(printer.dots ? { dots: printer.dots } : {}), tickets: [ticket] });
    } catch {
      result = { outcome: 'unknown', error: 'adapter_error' };
    }
    const status: SlipJob['status'] = result.outcome === 'printed' ? 'printed' : result.outcome === 'failed' ? 'failed_no_paper' : 'uncertain';
    const error = result.outcome === 'printed' ? undefined : result.error;
    return store.transact(async tx => {
      const fresh = (await tx.get('slips', job.id))!;
      const at = tx.now().toISOString();
      const attempts = fresh.attempts.map(a => a.n === n ? { ...a, outcome: status, at, ...(error ? { error } : {}) } : a);
      if (!await tx.update('slips', job.id, { version: fresh.version, status: 'sending' }, { status, attempts, updatedAt: at, version: fresh.version + 1 })) throw new Error('slip_job_state');
      await tx.append({ ...event(op, status === 'printed' ? 'allowed' : 'denied', placeOf(job), job.id, { kind: job.kind, number: job.number, copy: job.copy, attempt: n, printer: printer.id,
        counter: job.counterId, status, ...(template ? { layoutVersion: template.label } : {}) }), action: 'hospitality.slip.print.dispatch', ...(error ? { reason: status === 'uncertain' ? 'printer_outcome_unknown' : 'printer_failed_before_paper' } : {}) });
      return { ...fresh, status, attempts, updatedAt: at, version: fresh.version + 1 } as SlipJob;
    });
  }
  const newJob = (op: Operation, at: string, kind: SlipKind, target: RoomBooking | Coupon, copy: number, requestKey: string, counter: string, printer: string, reprintId?: string): SlipJob => ({
    id: randomUUID(), institution: target.institution, ...(target.jurisdiction ? { jurisdiction: target.jurisdiction } : {}), kind, targetId: target.id, number: target.number, copy,
    source: reprintId ? 'reprint' : 'original', requestKey, counterId: counter, printerId: printer, status: 'sending', attempts: [{ n: 1, outcome: 'sent', at }],
    ...(reprintId ? { reprintId } : {}), createdBy: op.actor.personId, createdAt: at, updatedAt: at, version: 1, ...synthetic(op) });

  return {
    // Slip state of one booking or coupon: jobs, reprint requests and what the reader may do (with the counter's printers).
    async status(session: string, kindRaw: string, id: string) {
      const op = await operation(session, 'hospitality.slip.read');
      const { kind, target, place } = await targetIn(op, kindRaw, id, k => [...printPermissions(k), approvePermission(k)], core.readAs(op));
      const [jobs, reprints] = await Promise.all([store.find('slips', { targetId: target.id }, 100), store.find('reprints', { targetId: target.id }, 100)]);
      const station = op.actor.assignment?.station;
      const printers = options.devices && station ? (await options.devices.printersFor(target.institution, station)).filter(p => p.status === 'active').map(p => ({ id: p.id, name: p.name })) : [];
      const original = jobs.find(j => j.copy === 1);
      const open = reprints.find(r => r.pending);
      const canPrint = printPermissions(kind).some(p => can(op, p, place)) && (printable[kind] as readonly string[]).includes(target.status);
      await store.record(event(op, 'allowed', place, target.id, { kind, number: target.number, jobs: jobs.length }));
      return { kind, target: { id: target.id, number: target.number, status: target.status }, jobs: jobs.sort((a, b) => a.copy - b.copy || a.createdAt.localeCompare(b.createdAt)),
        reprints: reprints.sort((a, b) => a.requestedAt.localeCompare(b.requestedAt)), station: station ?? null, printers, personId: op.actor.personId,
        can: { printOriginal: canPrint && !original, retry: canPrint && original?.status === 'failed_no_paper', requestReprint: canPrint && !!original && original.status !== 'sending' && original.status !== 'failed_no_paper' && !open,
          decide: !!open && open.status === 'pending' && open.requestedBy !== op.actor.personId && can(op, approvePermission(kind), place, { initiatorPersonId: open.requestedBy, amountMinor: 0 }),
          printReprint: canPrint && open?.status === 'approved' } };
    },
    // Reprint requests of this kind waiting for the reader's decision (for the approval bell): open, not their own, and within what they may decide.
    async waiting(session: string, kind: SlipKind) {
      const op = await operation(session, 'hospitality.slip.read');
      const { temple, place } = await ownTemple(op, [approvePermission(kind)], true);
      const open = await store.find('reprints', { institution: temple.id, kind, pending: true }, 100);
      return { personId: op.actor.personId, reprints: open.filter(r => r.status === 'pending' && r.requestedBy !== op.actor.personId
        && can(op, approvePermission(kind), place, { initiatorPersonId: r.requestedBy, amountMinor: 0 })) };
    },
    async printOriginal(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.slip.print');
      const { kind, target, place } = await targetIn(op, body.kind, body.target, printPermissions);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, target.id);
      if (!(printable[kind] as readonly string[]).includes(target.status)) return refuse(op, 'slip_not_printable', 409, place, target.id, { status: target.status });
      const { counter, printer } = await gate(session, op, target, body);
      const claimed = await guarded(op, place, target.id, async tx => {
        const at = tx.now().toISOString();
        const [earlier] = await tx.find('slips', { institution: target.institution, requestKey });
        if (earlier) {
          if (earlier.targetId !== target.id || earlier.createdBy !== op.actor.personId || earlier.source !== 'original') throw new Refusal('request_key_reused', 409, { number: earlier.number });
          await tx.append(event(op, 'allowed', place, earlier.id, { kind, number: earlier.number, replayed: true, status: earlier.status }));
          return { job: earlier, replayed: true };
        }
        const fresh = kind === 'booking' ? await tx.get('bookings', target.id) : await tx.get('coupons', target.id);
        if (!fresh || !(printable[kind] as readonly string[]).includes(fresh.status)) throw new Refusal('slip_not_printable', 409, { status: fresh?.status ?? '' });
        const job = newJob(op, at, kind, fresh, 1, requestKey!, counter.id, printer.id);
        if (await tx.insert('slips', job) === 'duplicate') throw new Refusal('original_already_printed', 409, { number: fresh.number, hint: 'request_reprint' });
        await tx.append(event(op, 'allowed', place, job.id, { kind, number: job.number, copy: 1, counter: counter.id, printer: printer.id }));
        return { job, replayed: false };
      });
      if (claimed.replayed) return claimed;
      return { job: await dispatch(op, claimed.job, target, printer), replayed: false };
    },
    // Retry of a job that failed before paper (never of an uncertain one), at the job's counter.
    async retry(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.slip.retry');
      const job = typeof body.job === 'string' && uuidPattern.test(body.job) ? await store.get('slips', body.job) : null;
      const { target, place } = await targetIn(op, job?.kind, job?.targetId ?? body.job, printPermissions);
      if (job!.status !== 'failed_no_paper') return refuse(op, job!.status === 'uncertain' ? 'outcome_uncertain_reprint_required' : 'job_not_retryable', 409, place, job!.id, { status: job!.status });
      const { printer } = await gate(session, op, target, { ...body, printer: body.printer ?? job!.printerId }, job!.counterId);
      const next = await guarded(op, place, job!.id, async tx => {
        const fresh = (await tx.get('slips', job!.id))!;
        if (fresh.status !== 'failed_no_paper') throw new Refusal('job_not_retryable', 409, { status: fresh.status });
        const at = tx.now().toISOString();
        const attempts = [...fresh.attempts, { n: fresh.attempts.length + 1, outcome: 'sent', at }];
        if (!await tx.update('slips', fresh.id, { version: fresh.version }, { status: 'sending', attempts, printerId: printer.id, updatedAt: at, version: fresh.version + 1 })) throw new Refusal('job_not_retryable', 409);
        await tx.append(event(op, 'allowed', place, fresh.id, { number: fresh.number, attempt: attempts.length, printer: printer.id }));
        return { ...fresh, status: 'sending', attempts, printerId: printer.id, version: fresh.version + 1 } as SlipJob;
      });
      return { job: await dispatch(op, next, target, printer) };
    },
    async requestReprint(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.slip.reprint.request');
      const { kind, target, place } = await targetIn(op, body.kind, body.target, printPermissions);
      const reason = text(body.reason, 5, 200);
      if (!reason) return refuse(op, 'reason_required', 400, place, target.id);
      return guarded(op, place, target.id, async tx => {
        const jobs = await tx.find('slips', { targetId: target.id });
        const original = jobs.find(j => j.copy === 1);
        if (!original) throw new Refusal('original_not_printed', 409);
        if (original.status === 'failed_no_paper' || original.status === 'sending') throw new Refusal('retry_original_instead', 409, { status: original.status });
        const [open] = await tx.find('reprints', { targetId: target.id, pending: true });
        if (open) {
          if (open.requestedBy === op.actor.personId && open.reason === reason) return { reprint: open, replayed: true };
          throw new Refusal('reprint_already_requested', 409, { reprint: open.id });
        }
        const at = tx.now().toISOString();
        const reprint: SlipReprint = { id: randomUUID(), institution: target.institution, ...(target.jurisdiction ? { jurisdiction: target.jurisdiction } : {}), kind, targetId: target.id,
          number: target.number, reason: reason!, requestedBy: op.actor.personId, requestedAt: at, status: 'pending', pending: true, ...synthetic(op) };
        if (await tx.insert('reprints', reprint) === 'duplicate') throw new Refusal('reprint_already_requested', 409);
        await tx.append(event(op, 'allowed', place, reprint.id, { kind, number: target.number, reason: redactText(reason!), lastStatus: original.status }));
        return { reprint, replayed: false };
      });
    },
    // Approve or reject (a different person with the approval permission and an authority instrument).
    async decideReprint(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.slip.reprint.decide');
      const reprint = typeof body.reprint === 'string' && uuidPattern.test(body.reprint) ? await store.get('reprints', body.reprint) : null;
      const place = reprint ? placeOf(reprint) : null;
      await require(op, [approvePermission(reprint?.kind ?? 'booking')], place, typeof body.reprint === 'string' ? body.reprint.slice(0, 64) : undefined,
        { initiatorPersonId: reprint?.requestedBy ?? '', amountMinor: 0 });
      const outcome = body.outcome === 'approved' || body.outcome === 'rejected' ? body.outcome : null;
      const reason = text(body.reason, 5, 200);
      if (reprint!.requestedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place!, reprint!.id);
      if (!outcome || !reason) return refuse(op, !outcome ? 'outcome_required' : 'reason_required', 400, place!, reprint!.id);
      return guarded(op, place!, reprint!.id, async tx => {
        const fresh = (await tx.get('reprints', reprint!.id))!;
        if (fresh.status !== 'pending') throw new Refusal('reprint_already_decided', 409, { status: fresh.status });
        const at = tx.now().toISOString();
        const authority = core.decide(op, approvePermission(fresh.kind), place!, { initiatorPersonId: fresh.requestedBy, amountMinor: 0 });
        const set: Partial<SlipReprint> = { status: outcome!, decidedBy: op.actor.personId, decidedAt: at, decisionReason: reason!, authorityReference: authority?.authorityReference ?? '' };
        if (!await tx.update('reprints', fresh.id, { status: 'pending' }, set, outcome === 'rejected' ? ['pending'] : [])) throw new Refusal('reprint_already_decided', 409);
        await tx.append({ ...event(op, 'allowed', place!, fresh.id, { kind: fresh.kind, number: fresh.number, outcome: outcome!, reason: redactText(reason!) }),
          action: 'hospitality.slip.reprint.' + (outcome === 'approved' ? 'approve' : 'reject') });
        return { reprint: { ...fresh, ...set } as SlipReprint };
      });
    },
    async printReprint(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.slip.reprint.print');
      const reprint = typeof body.reprint === 'string' && uuidPattern.test(body.reprint) ? await store.get('reprints', body.reprint) : null;
      const { kind, target, place } = await targetIn(op, reprint?.kind, reprint?.targetId ?? body.reprint, printPermissions);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, target.id);
      const { counter, printer } = await gate(session, op, target, body);
      const claimed = await guarded(op, place, reprint!.id, async tx => {
        const [earlier] = await tx.find('slips', { institution: target.institution, requestKey });
        if (earlier) {
          if (earlier.reprintId !== reprint!.id || earlier.createdBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          return { job: earlier, replayed: true };
        }
        const fresh = (await tx.get('reprints', reprint!.id))!;
        if (fresh.status !== 'approved') throw new Refusal(fresh.status === 'used' ? 'reprint_already_used' : 'reprint_not_approved', 409, { status: fresh.status });
        const at = tx.now().toISOString();
        const copy = Math.max(0, ...(await tx.find('slips', { targetId: target.id })).map(j => j.copy)) + 1;
        if (!await tx.update('reprints', fresh.id, { status: 'approved' }, { status: 'used' }, ['pending'])) throw new Refusal('reprint_already_used', 409);
        const job = newJob(op, at, kind, target, copy, requestKey!, counter.id, printer.id, fresh.id);
        if (await tx.insert('slips', job) === 'duplicate') throw new Refusal('reprint_already_used', 409);
        await tx.append(event(op, 'allowed', place, job.id, { kind, number: target.number, copy, reprint: fresh.id, counter: counter.id, printer: printer.id }));
        return { job, replayed: false };
      });
      if (claimed.replayed) return claimed;
      return { job: await dispatch(op, claimed.job, target, printer), replayed: false };
    },
  };
}
export type HospitalitySlips = ReturnType<typeof makeHospitalitySlips>;

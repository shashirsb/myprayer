// M03-03 (pre-GCP batch 6): emergency closure of ticketing, and the effective tariff publication on the public ticket page.
//
// Closure: the executive officer (slot.configure) proposes closing ticketing for whole IST days `from`..`to` (at most DS-4 closureMaxDays),
// for every offering or the listed ones, with a cause, a reason and the message devotees will see. A second person (the appointed
// administrator, tariff.approve; never the proposer while DS-4 closureSecondPerson is on) confirms it. Confirmation then, step by step and
// idempotently (each step records what it did on the closure, so a re-run or the sweep finishes an interrupted run without repeating
// anything): closes every open slot of the period that has not started, releases their active holds, cancels unpaid online bookings on them
// and, while DS-4 closureRefundsAutomatic is on, asks the refund workflow (src/refunds.ts) for a full refund of each paid booking. The
// refund decision stays with an independent refund approver; the payout with the provider. While DS-4 closurePublicNotice is on the public
// ticket page shows the closure. Reopening is proposed by the officer and confirmed by the second person; it reopens only the slots this
// closure closed that have not started (bookings already refunded stay refunded).
// Overlapping open closures of the same offering are refused. Synthetic payments and refunds only.
import { createHash, randomUUID } from 'node:crypto';
import { devoteeCore } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import { closureCauseLabels } from './devotee-services-policy.ts';
import type { TicketClosure } from './devotee-store.ts';
import { redactText } from './evidence.ts';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, addDays, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityStore } from './hospitality-store.ts';
import type { DevoteeNotices } from './devotee-notices.ts';
import type { TicketLink } from './public-tickets.ts';
import { policyVersion } from './roles.ts';
import { istDay } from './settlement.ts';

export type ClosureOptions = DevoteeOptions & { tickets?: TicketLink; notices?: DevoteeNotices };
const fingerprint = (v: object) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const PROPOSE = 'slot.configure', CONFIRM = 'tariff.approve';
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const overlaps = (a: { from: string; to: string; items: string[] }, b: { from: string; to: string; items: string[] }) =>
  a.from <= b.to && b.from <= a.to && (!a.items.length || !b.items.length || a.items.some(i => b.items.includes(i)));

export function makeTicketClosures(store: HospitalityStore, access: FundAccess, options: ClosureOptions) {
  const dc = devoteeCore(store, access, options);
  const link = () => { if (!options.tickets?.slots.updateSlot || !options.tickets.slots.holds || !options.tickets.slots.closeHold) throw new Refusal('ticketing_not_available', 404); return options.tickets; };
  type Op = Awaited<ReturnType<typeof dc.operation>>;

  async function load(op: Op, body: Record<string, unknown>, permissions: string[]) {
    const closure = typeof body.closure === 'string' && uuidPattern.test(body.closure) ? await store.get('ticketClosures', body.closure) : null;
    const place = closure ? { id: closure.institution, jurisdiction: closure.jurisdiction } : null;
    // The second person's power is an approval power (role policy grants it against an initiator); independence is checked by `second`.
    await dc.require(op, permissions, place, typeof body.closure === 'string' ? body.closure.slice(0, 40) : undefined, { initiatorPersonId: 'closure:' + (closure?.id ?? ''), amountMinor: 0 });
    return { closure: closure!, place: place! };
  }
  async function transition(op: Op, c: TicketClosure, from: TicketClosure['status'], set: Partial<TicketClosure>, action: string, detail: Record<string, string | number | boolean>, unsetOpen = false) {
    const place = { id: c.institution, jurisdiction: c.jurisdiction };
    return dc.guarded(op, place, c.id, async tx => {
      const at = tx.now().toISOString();
      if (!await tx.update('ticketClosures', c.id, { version: c.version, status: from }, { ...set, version: c.version + 1, history: [...c.history, entry(op.actor.personId, at, action)] }, unsetOpen ? ['open'] : [])) throw new Retry();
      await tx.append(dc.event(op, 'allowed', place, c.id, { number: c.number, ...detail }));
      return { ...c, ...set, version: c.version + 1 } as TicketClosure;
    });
  }
  async function second(op: Op, c: TicketClosure, initiator: string) {
    const s = await dc.templeSettings(c.institution);
    if (s.settings.closureSecondPerson && initiator === op.actor.personId) return dc.refuse(op, 'second_person_required', 409, { id: c.institution, jurisdiction: c.jurisdiction }, c.id);
    return s;
  }
  // The refunds of a closure are requested by the closure itself, not by the person who confirmed it: the confirming Executive Officer then decides them as the
  // independent approver (a person cannot approve their own request), and the Workflow Verifier checks first. Without this the refunds of an EO-confirmed closure
  // could never be decided at a temple whose only approver is the EO.
  const closureRequester = (c: { number: string }) => 'closure:' + c.number;
  async function save(c: TicketClosure, applied: TicketClosure['applied']) {
    for (let i = 0; i < 5; i++) {
      const cur = (await store.get('ticketClosures', c.id))!;
      const ok = await store.transact(async tx => tx.update('ticketClosures', c.id, { version: cur.version }, { applied, version: cur.version + 1 }));
      if (ok) return { ...cur, applied, version: cur.version + 1 } as TicketClosure;
    }
    throw new Refusal('concurrent_change_retry', 409);
  }

  // The effect of a confirmed closure. Each step is idempotent; the closure records progress.
  async function apply(c: TicketClosure, by: { personId: string; role: string; synthetic?: boolean }, op?: Op): Promise<TicketClosure> {
    const t = link();
    const s = await dc.templeSettings(c.institution);
    const at = dc.clock();
    const now = at.toISOString();
    const applied = { ...c.applied, slots: [...c.applied.slots], refunds: [...c.applied.refunds] };
    const ev = (action: string, record: string, detail: Record<string, string | number | boolean>) => ({ actor: by.personId, role: by.role, action, outcome: 'allowed' as const, institution: c.institution,
      jurisdiction: c.jurisdiction, record, correlation: op?.correlation ?? randomUUID(), at, policyVersion, detail: { closure: c.number, ...detail }, ...(by.synthetic ? { synthetic: true } : {}) });
    const slots = (await t.slots.slots(c.institution)).filter(x => x.institution === c.institution && x.date >= c.from && x.date <= c.to && (!c.items.length || c.items.includes(x.itemId)));
    for (const slot of slots) {
      // 1. Close the slot (only open slots that have not started; one this closure closed before stays in the list).
      if (!applied.slots.includes(slot.id) && slot.status === 'open' && slot.startsAt > now) {
        for (let attempt = 0; attempt < 3; attempt++) {
          const cur = (await t.slots.slot(slot.id))!;
          if (cur.status === 'closed') break;
          const r = await t.slots.updateSlot!(cur, { status: 'closed' }, ev('ticketing.slot.update', cur.id, { status: 'closed', source: 'devotee.closure', date: cur.date, start: cur.start }) as never, now);
          if (r === 'saved') { applied.slots.push(slot.id); break; }
          if (r !== 'conflict') break;
        }
      }
      if (!applied.slots.includes(slot.id)) continue;
      // 2. Release active holds on it (a hold converted meanwhile is a paid booking and is refunded below).
      for (const h of (await t.slots.holds!(c.institution, slot.id)).filter(x => x.status === 'active')) {
        if (await t.slots.closeHold!(h, 'released', ev('ticketing.hold.release', h.id, { source: 'devotee.closure', quantity: h.quantity }) as never, now, by.personId, 'temple_closure') === 'saved') applied.holdsReleased += h.quantity;
      }
      // 3. Cancel unpaid online and assisted bookings on it.
      for (const b of (await store.find('ticketBookings', { slotId: slot.id, live: true }, 1000)).filter(x => x.status === 'awaiting_payment' || x.status === 'reserving')) {
        const done = await store.transact(async tx => {
          if (!await tx.update('ticketBookings', b.id, { version: b.version, status: b.status }, { status: 'cancelled', reason: 'temple_closure', version: b.version + 1,
            history: [...b.history, entry(by.personId, now, 'cancelled', { closure: c.number })] }, ['live'])) return false;
          await tx.append(ev('ticketing.online.cancel', b.id, { number: b.number, reason: 'temple_closure' }) as never);
          // A devotee who agreed to SMS updates is told at once (the notice is queued in this same step, once per booking).
          if (options.notices && b.contact?.consentKey) await options.notices.queue(tx, { consentKey: b.contact!.consentKey!, purpose: 'service-updates', module: 'devotee', kind: 'ticket_closure_cancelled', tag: b.id + ':' + c.number,
            title: 'Ticket booking cancelled', body: `${b.number}: the temple is closed on ${slot.date}, so your unpaid booking is cancelled. ${c.publicMessage}`.slice(0, 300), subject: { id: b.id, number: b.number }, ...(by.synthetic ? { synthetic: true } : {}) });
          return true;
        });
        if (done) applied.bookingsCancelled++;
      }
      // 4. Full refund request for each paid booking (the refund workflow is idempotent per order).
      if (s.settings.closureRefundsAutomatic && t.refunds && t.bookingStore?.ordersForSlot) {
        for (const o of (await t.bookingStore.ordersForSlot(slot.id)).filter(x => x.institution === c.institution && x.status === 'paid' && x.amountMinor > 0)) {
          if (applied.refunds.some(r => r.orderId === o.id && r.refundId)) continue;
          const r = await t.refunds.requestForTempleCancellation({ orderId: o.id, institution: c.institution, reason: `Temple closure ${c.number}: ${c.reason}`.slice(0, 300), requestedBy: closureRequester(c),
            requestedRole: by.role, synthetic: by.synthetic, source: c.number, origin: 'devotee.closure' });
          const rec = 'refundId' in r ? { orderId: o.id, refundId: r.refundId } : { orderId: o.id, error: r.error };
          if ('refundId' in r && options.notices) {
            const paid = (await store.find('ticketBookings', { slotId: slot.id }, 1000)).find(x => x.orderId === o.id && x.contact?.consentKey);
            if (paid) await store.transact(async tx => { await options.notices!.queue(tx, { consentKey: paid.contact!.consentKey!, purpose: 'service-updates', module: 'devotee', kind: 'ticket_closure_refund', tag: paid.id + ':' + c.number,
              title: 'Ticket refund requested', body: `${paid.number}: the temple is closed on ${slot.date}. A full refund has been requested for your booking. ${c.publicMessage}`.slice(0, 300), subject: { id: paid.id, number: paid.number }, ...(by.synthetic ? { synthetic: true } : {}) }); return true; });
          }
          const i = applied.refunds.findIndex(x => x.orderId === o.id);
          if (i >= 0) applied.refunds[i] = rec; else applied.refunds.push(rec);
        }
      }
    }
    applied.complete = applied.refunds.every(r => r.refundId || r.error === 'order_not_refundable' || r.error === 'ticket_already_admitted');
    const saved = await save(c, applied);
    await store.record({ ...ev('ticketing.closure.apply', c.id, { slots: applied.slots.length, holdsReleased: applied.holdsReleased, bookingsCancelled: applied.bookingsCancelled,
      refundsRequested: applied.refunds.filter(r => r.refundId).length, refundErrors: applied.refunds.filter(r => r.error).length, complete: applied.complete }) } as never);
    return saved;
  }

  return {
    async propose(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'ticketing.closure.propose');
      const { temple, place } = await dc.ownTemple(op, [PROPOSE]);
      await dc.require(op, [PROPOSE], place);
      const s = await dc.templeSettings(temple.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const today = istDay(op.at);
      const from = typeof body.from === 'string' && dayPattern.test(body.from) ? body.from : null;
      const to = typeof body.to === 'string' && dayPattern.test(body.to) ? body.to : from;
      const rawItems = Array.isArray(body.items) ? body.items : typeof body.items === 'string' && body.items ? [body.items] : [];
      const items = [...new Set(rawItems.filter((x): x is string => typeof x === 'string' && uuidPattern.test(x)))].sort();
      const cause = typeof body.cause === 'string' && closureCauseLabels.some(([k]) => k === body.cause) ? body.cause : null;
      const reason = text(body.reason, 5, 250);
      const publicMessage = text(body.publicMessage, 5, 200);
      const own = items.length ? await Promise.all(items.map(i => link().items.item(i))) : [];
      const invalid = !requestKey ? 'request_key_required' : !from || !to ? 'invalid_period' : from < today || to < from ? 'invalid_period'
        : to > addDays(from, s.settings.closureMaxDays - 1) ? 'closure_too_long' : !cause ? 'invalid_cause' : !reason ? 'reason_required' : !publicMessage ? 'public_message_required'
        : rawItems.length !== items.length || own.some(i => !i || i.institution !== temple.id) ? 'invalid_items' : null;
      if (invalid) return dc.refuse(op, invalid, 400, place, undefined, { field: invalid });
      const print = fingerprint({ from, to, items, cause, reason, publicMessage });
      return dc.guarded(op, place, undefined, async tx => {
        dc.gate(s);
        const [earlier] = await tx.find('ticketClosures', { institution: temple.id, requestKey });
        if (earlier) {
          if (earlier.fingerprint !== print) throw new Refusal('request_key_reused', 409);
          return { closure: earlier, replayed: true };
        }
        const open = (await tx.find('ticketClosures', { institution: temple.id, open: true })).filter(x => overlaps(x, { from: from!, to: to!, items }));
        if (open.length) throw new Refusal('closure_overlaps', 409, { other: open[0].number });
        const at = tx.now().toISOString();
        const seq = await tx.nextNumber(temple.id, 'CLO');
        const c: TicketClosure = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, registryCode: temple.registryCode, number: `${temple.registryCode}/CLO/${String(seq).padStart(6, '0')}`,
          seq, requestKey: requestKey!, fingerprint: print, from: from!, to: to!, items, cause: cause!, reason: reason!, publicMessage: publicMessage!, status: 'proposed', open: true,
          proposedBy: op.actor.personId, proposedAt: at, applied: { complete: false, slots: [], holdsReleased: 0, bookingsCancelled: 0, refunds: [] }, version: 1,
          history: [entry(op.actor.personId, at, 'proposed')], policy: s.policy, ...dc.synthetic(op) };
        await tx.insert('ticketClosures', c);
        await tx.append(dc.event(op, 'allowed', place, c.id, { number: c.number, from: c.from, to: c.to, items: items.length, cause: c.cause, reason: redactText(c.reason) }));
        return { closure: c, replayed: false };
      });
    },
    async confirm(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'ticketing.closure.confirm');
      const { closure: c, place } = await load(op, body, [CONFIRM]);
      if (c.status !== 'proposed') return dc.refuse(op, 'closure_not_proposed', 409, place, c.id, { status: c.status });
      await second(op, c, c.proposedBy);
      const confirmed = await transition(op, c, 'proposed', { status: 'confirmed', confirmedBy: op.actor.personId, confirmedRole: op.actor.assignment!.role, confirmedAt: op.at.toISOString() }, 'confirmed', { from: c.from, to: c.to });
      return { closure: await apply(confirmed, { personId: op.actor.personId, role: op.actor.assignment!.role, ...(op.actor.synthetic ? { synthetic: true } : {}) }, op) };
    },
    // Re-run the effect of a confirmed closure (after an interrupted run or a refund error); either person may do it.
    async resume(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'ticketing.closure.resume');
      const { closure: c, place } = await load(op, body, [PROPOSE, CONFIRM]);
      if (c.status !== 'confirmed') return dc.refuse(op, 'closure_not_confirmed', 409, place, c.id);
      await store.record(dc.event(op, 'allowed', place, c.id, { number: c.number }));
      return { closure: await apply(c, { personId: op.actor.personId, role: op.actor.assignment!.role, ...(op.actor.synthetic ? { synthetic: true } : {}) }, op) };
    },
    async withdraw(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'ticketing.closure.withdraw');
      const { closure: c, place } = await load(op, body, [PROPOSE, CONFIRM]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return dc.refuse(op, 'reason_required', 400, place, c.id);
      if (c.status !== 'proposed') return dc.refuse(op, 'closure_not_proposed', 409, place, c.id, { status: c.status });
      return { closure: await transition(op, c, 'proposed', { status: 'withdrawn' }, 'withdrawn', { reason: redactText(reason) }, true) };
    },
    async proposeReopen(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'ticketing.closure.reopen.propose');
      const { closure: c, place } = await load(op, body, [PROPOSE]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return dc.refuse(op, 'reason_required', 400, place, c.id);
      if (c.status !== 'confirmed') return dc.refuse(op, 'closure_not_confirmed', 409, place, c.id);
      return { closure: await transition(op, c, 'confirmed', { status: 'reopening', reopenProposedBy: op.actor.personId, reopenReason: reason }, 'reopen_proposed', { reason: redactText(reason) }) };
    },
    async confirmReopen(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'ticketing.closure.reopen.confirm');
      const { closure: c, place } = await load(op, body, [CONFIRM]);
      if (c.status !== 'reopening') return dc.refuse(op, 'reopen_not_proposed', 409, place, c.id);
      await second(op, c, c.reopenProposedBy!);
      const t = link();
      const now = op.at.toISOString();
      const reopened: string[] = [];
      for (const id of c.applied.slots) {
        const slot = await t.slots.slot(id);
        if (!slot || slot.status !== 'closed' || slot.startsAt <= now) continue;
        const r = await t.slots.updateSlot!(slot, { status: 'open' }, dc.event(op, 'allowed', place, slot.id, { status: 'open', source: 'devotee.closure', closure: c.number }, 'ticketing.slot.update'), now);
        if (r === 'saved') reopened.push(id);
      }
      return { closure: await transition(op, c, 'reopening', { status: 'reopened', reopenedBy: op.actor.personId, reopenedAt: now, applied: { ...c.applied, reopenedSlots: reopened } }, 'reopened', { slotsReopened: reopened.length }, true) };
    },
    // Staff view of the temple's closures.
    async templeView(session: string) {
      const op = await dc.operation(session, 'ticketing.closure.read');
      const { temple, place } = await dc.ownTemple(op, [PROPOSE, CONFIRM, 'tariff.read'], true);
      const closures = (await store.find('ticketClosures', { institution: temple.id }, 500)).sort((a, b) => b.proposedAt.localeCompare(a.proposedAt));
      const items = (await link().items.list({ institution: temple.id, jurisdiction: temple.jurisdiction })).map(i => ({ id: i.id, name: i.name }));
      const s = await dc.templeSettings(temple.id);
      await store.record(dc.event(op, 'allowed', place, undefined, { closures: closures.length }));
      return { personId: op.actor.personId, canPropose: dc.can(op, PROPOSE, place), canConfirm: dc.can(op, CONFIRM, place, { initiatorPersonId: 'closure:view', amountMinor: 0 }), closures, items, settings: s.settings, sources: s.sources };
    },
    // Public notice: confirmed closures of the temple that cover `date` or later days within a week.
    async publicNotices(templeId: string, date: string) {
      const s = await dc.templeSettings(templeId);
      if (!s.settings.closurePublicNotice) return [];
      const until = addDays(date, 7);
      return (await store.find('ticketClosures', { institution: templeId, status: 'confirmed' }, 100)).filter(c => c.to >= date && c.from <= until)
        .map(c => ({ cause: closureCauseLabels.find(([k]) => k === c.cause)?.[1] ?? c.cause, reason: c.publicMessage, from: c.from, to: c.to, offerings: c.items.length ? 'some' : 'all' }));
    },
    // Sweep: finish confirmed closures whose effect is incomplete (interrupted run, refund policy not yet signed off, …).
    async sweep() {
      let resumed = 0;
      for (const c of (await store.find('ticketClosures', { status: 'confirmed' }, 200)).filter(x => !x.applied.complete)) {
        await apply(c, { personId: c.confirmedBy!, role: c.confirmedRole ?? 'appointed-administrator', ...(c.synthetic ? { synthetic: true } : {}) }).catch(() => null);
        resumed++;
      }
      return { resumed };
    },
  };
}
export type TicketClosures = ReturnType<typeof makeTicketClosures>;

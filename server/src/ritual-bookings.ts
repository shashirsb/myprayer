// The link between the ritual calendar (module 11) and devotee bookings (modules 3–4): when a ritual is cancelled, the booking slots of the
// same seva on the same day whose time overlaps the ritual are closed, and every paid booking on them gets a full refund request in the
// existing refund workflow (src/refunds.ts requestForTempleCancellation: independent approver, synthetic provider, settlement ledger).
// Each step is idempotent, so the calendar can run it again until it completes. Synthetic payment adapters only.
import { randomUUID } from 'node:crypto';
import type { BookingStore } from './bookings.ts';
import type { EvidenceInput } from './evidence.ts';
import type { RefundStore, makeRefunds } from './refunds.ts';
import type { RitualBookingLink } from './rituals.ts';
import { policyVersion } from './roles.ts';
import { NO_LIMIT } from './slots.ts';
import type { SlotStore } from './slots.ts';

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function makeRitualBookingLink(deps: { slots: Pick<SlotStore, 'slots' | 'slot' | 'updateSlot' | 'createSlot'>; bookings: Pick<BookingStore, 'ordersForSlot' | 'receipt' | 'booking'>;
  refunds: Pick<ReturnType<typeof makeRefunds>, 'requestForTempleCancellation'>; refundStore: Pick<RefundStore, 'refunds'>; clock?: () => Date }): RitualBookingLink {
  const clock = deps.clock ?? (() => new Date());
  return {
    async affected({ institution, itemId, day, start, end, occurrenceId }) {
      // Phase 8: a slot that names an occurrence belongs to that occurrence only; the time-overlap match is kept for slots made before the link existed.
      const slots = (await deps.slots.slots(institution, itemId)).filter(s => s.institution === institution && s.itemId === itemId && s.date === day
        && (s.occurrenceId ? s.occurrenceId === occurrenceId : minutes(s.start) < minutes(end) && minutes(start) < minutes(s.end)));
      const orders = [];
      for (const slot of slots) {
        for (const o of await deps.bookings.ordersForSlot?.(slot.id) ?? []) {
          if (o.institution !== institution) continue;
          const receipt = o.receiptId ? await deps.bookings.receipt(o.receiptId) : null;
          orders.push({ orderId: o.id, slotId: slot.id, ...(receipt ? { receiptNumber: receipt.number } : {}), amountMinor: o.amountMinor, status: o.status, ...(o.refundId ? { refundId: o.refundId } : {}), ...(o.notice ? { consentKey: o.notice.consentKey } : {}) });
        }
      }
      return { slots: slots.map(s => ({ id: s.id, start: s.start, end: s.end, status: s.status })), orders };
    },
    async closeSlot({ slotId, institution, jurisdiction, by, role, reason }) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const slot = await deps.slots.slot(slotId);
        if (!slot || slot.institution !== institution) return 'failed';
        if (slot.status === 'closed') return 'already_closed';
        const at = clock();
        const event = { actor: by, role, action: 'ticketing.slot.update', outcome: 'allowed', institution, jurisdiction, record: slot.id, correlation: randomUUID(), at, policyVersion,
          detail: { status: 'closed', source: 'ritual.cancellation', reason: reason.slice(0, 120), itemId: slot.itemId, date: slot.date, start: slot.start } } as unknown as EvidenceInput;
        const r = await deps.slots.updateSlot(slot, { status: 'closed' }, event, at.toISOString());
        if (r === 'saved') return 'closed';
        if (r !== 'conflict') return 'failed';
      }
      return 'failed';
    },
    async openSlot({ occurrenceId, institution, jurisdiction, itemId, kind, day, start, end, capacity, by, onlineClosesAt }) {
      const at = clock();
      const slot = { id: randomUUID(), institution, ...(jurisdiction ? { jurisdiction } : {}), itemId, kind, date: day, start, end,
        startsAt: new Date(`${day}T${start}:00+05:30`).toISOString(), endsAt: new Date(`${day}T${end}:00+05:30`).toISOString(), capacity, held: 0, booked: 0,
        status: 'open' as const, version: 1, createdBy: by, createdAt: at.toISOString(), updatedAt: at.toISOString(), occurrenceId, ...(onlineClosesAt ? { onlineClosesAt } : {}) };
      const event = { actor: by, role: 'ritual-lead', action: 'ticketing.slot.create', outcome: 'allowed', institution, jurisdiction, record: slot.id, correlation: randomUUID(), at, policyVersion,
        detail: { source: 'ritual.open_bookings', occurrenceId, itemId, date: day, start, end, capacity } } as unknown as EvidenceInput;
      return { result: await deps.slots.createSlot(slot, event), slotId: slot.id };
    },
    async bookingsOf({ slotId, institution }) {
      const out = [];
      for (const o of await deps.bookings.ordersForSlot?.(slotId) ?? []) {
        if (o.institution !== institution || o.status !== 'paid' || !o.bookingId) continue;
        const b = await deps.bookings.booking(o.bookingId);
        if (!b) continue;
        const receipt = o.receiptId ? await deps.bookings.receipt(o.receiptId) : null;
        out.push({ bookingId: b.id, orderId: o.id, quantity: b.quantity, amountMinor: o.amountMinor, ...(receipt ? { receiptNumber: receipt.number } : {}), onBehalfAllowed: !!b.sankalpa?.onBehalf });
      }
      return out;
    },
    // Phase 8: places set aside for an approved concession (complimentary or sponsored seva) leave the sale capacity of the occurrence's slot, so a paid sale cannot take
    // them. A slot with no limit has nothing to reserve. The slot's own guard refuses to go below the places already held or sold.
    async adjustCapacity({ slotId, institution, by, delta, reason }) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const slot = await deps.slots.slot(slotId);
        if (!slot || slot.institution !== institution) return 'failed';
        if (slot.capacity >= NO_LIMIT) return 'unlimited';
        if (slot.capacity + delta < 1) return 'no_capacity';
        const at = clock();
        const event = { actor: by, role: 'ritual-lead', action: 'ticketing.slot.update', outcome: 'allowed', institution, jurisdiction: slot.jurisdiction, record: slot.id, correlation: randomUUID(), at, policyVersion,
          detail: { source: 'ritual.concession', before: slot.capacity, after: slot.capacity + delta, reason: reason.slice(0, 120), itemId: slot.itemId, date: slot.date } } as unknown as EvidenceInput;
        const r = await deps.slots.updateSlot(slot, { capacity: slot.capacity + delta }, event, at.toISOString());
        if (r === 'saved') return 'saved';
        if (r === 'below_held') return 'no_capacity';
        if (r !== 'conflict') return 'failed';
      }
      return 'failed';
    },
    async requestRefund({ orderId, institution, reason, requestedBy, requestedRole, source }) {
      return deps.refunds.requestForTempleCancellation({ orderId, institution, reason, requestedBy, requestedRole, source });
    },
    async refunds(institution, orderIds) {
      const out = [];
      for (const orderId of [...new Set(orderIds)]) {
        const all = (await deps.refundStore.refunds({ institution, orderId })).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
        const r = all.find(x => x.status !== 'rejected') ?? all[0];
        if (r) out.push({ orderId, refundId: r.id, status: r.status, amountMinor: r.amountMinor });
      }
      return out;
    },
  };
}

// Local test delivery adapter for ritual notifications (development and tests only): records each message once by key (a re-send after a
// lost response is not delivered twice) and can be told to fail the next sends or to lose its response after delivering.
export function localRitualDelivery() {
  const delivered = new Map<string, { key: string; recipient: string; channel: string; title: string; body: string; institution: string; at: string }>();
  let script: ('fail' | 'lose_response')[] = [];
  let calls = 0;
  return {
    delivered, get calls() { return calls; },
    script(...steps: ('fail' | 'lose_response')[]) { script = steps; },
    async send(m: { key: string; recipient: string; channel: string; title: string; body: string; institution: string }) {
      calls++;
      const step = script.shift();
      if (step === 'fail') throw new Error('delivery_unavailable');
      if (!delivered.has(m.key)) delivered.set(m.key, { ...m, at: new Date().toISOString() });
      if (step === 'lose_response') throw new Error('delivery_no_response');
      return { providerRef: 'local-' + m.key.slice(0, 8) };
    },
  };
}

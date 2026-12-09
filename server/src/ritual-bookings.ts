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
import type { SlotStore } from './slots.ts';

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function makeRitualBookingLink(deps: { slots: Pick<SlotStore, 'slots' | 'slot' | 'updateSlot'>; bookings: Pick<BookingStore, 'ordersForSlot' | 'receipt'>;
  refunds: Pick<ReturnType<typeof makeRefunds>, 'requestForTempleCancellation'>; refundStore: Pick<RefundStore, 'refunds'>; clock?: () => Date }): RitualBookingLink {
  const clock = deps.clock ?? (() => new Date());
  return {
    async affected({ institution, itemId, day, start, end }) {
      const slots = (await deps.slots.slots(institution, itemId)).filter(s => s.institution === institution && s.itemId === itemId && s.date === day
        && minutes(s.start) < minutes(end) && minutes(start) < minutes(s.end));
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

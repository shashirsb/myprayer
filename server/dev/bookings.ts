// In-memory booking store for the isolated demo and tests. Each transaction runs on the registry's serial queue against working copies
// and commits all of its writes and evidence together, or none of them.
import type { EvidenceInput, EvidenceLog } from '../src/evidence.ts';
import type { Booking, BookingStore, BookingTx, Order, PaymentEvent, Receipt } from '../src/bookings.ts';
import type { Hold, Slot } from '../src/slots.ts';
import type { LedgerEntry } from '../src/settlement.ts';
import type { TempleRecord } from '../src/registry.ts';

export function memoryBookings(evidence: EvidenceLog, serial: <T>(run: () => Promise<T>) => Promise<T>, shared: {
  holds: Map<string, Hold>; slots: Map<string, Slot>; temples: Map<string, TempleRecord>; published(definitionId: string): boolean; clock: () => Date;
}): BookingStore & { orders: Map<string, Order>; receiptsById: Map<string, Receipt>; events: Map<string, PaymentEvent>; ledger: Map<string, LedgerEntry>; bookingsById: Map<string, Booking>; insertReceiptDirect(receipt: Receipt): Promise<void> } {
  const orders = new Map<string, Order>();
  const events = new Map<string, PaymentEvent>();
  const bookings = new Map<string, Booking>();
  const receipts = new Map<string, Receipt>();
  const counters = new Map<string, number>();
  const ticketCounters = new Map<string, { code: string; last: bigint }>();
  const ledger = new Map<string, LedgerEntry>();
  const copy = <T>(value: T) => structuredClone(value);
  const maps = { orders, events, bookings, receipts, counters, ticketCounters, ledger, holds: shared.holds, slots: shared.slots } as Record<string, Map<string, unknown>>;
  // The same uniqueness rules as the MongoDB indexes.
  const assertReceiptUnique = (receipt: Receipt) => {
    for (const r of receipts.values()) {
      if (r.bookingId === receipt.bookingId || (r.institution === receipt.institution && (r.number === receipt.number || (r.series === receipt.series && r.seq === receipt.seq)))) {
        throw Object.assign(new Error('duplicate receipt number'), { code: 11000 });
      }
    }
  };
  return {
    orders, receiptsById: receipts, events, ledger, bookingsById: bookings,
    async insertReceiptDirect(receipt) { await serial(async () => { assertReceiptUnique(receipt); receipts.set(receipt.id, copy(receipt)); }); },
    transact: run => serial(async () => {
      const snapshot = Object.fromEntries(Object.entries(maps).map(([k, m]) => [k, copy([...m.entries()])]));
      const staged: EvidenceInput[] = [];
      const tx: BookingTx = {
        now: shared.clock,
        async paymentEvent(id) { const e = events.get(id); return e ? copy(e) : null; },
        async order(id) { const o = orders.get(id); return o ? copy(o) : null; },
        async hold(id) { const h = shared.holds.get(id); return h ? copy(h) : null; },
        async fenceActive(institution, kind) { const t = shared.temples.get(institution); return t?.ticketing.state === 'active' && t.ticketing.kinds.includes(kind as never); },
        async fenceDefinition(id) { return shared.published(id); },
        async convertHold(id, now) {
          const h = shared.holds.get(id);
          if (!h || h.status !== 'active' || h.expiresAt <= now) return false;
          shared.holds.set(id, { ...h, status: 'converted', closedAt: now, closedBy: 'payment:simulator', closedReason: 'booked' });
          return true;
        },
        async moveCapacity(slotId, quantity) {
          const s = shared.slots.get(slotId);
          if (!s || s.held < quantity) return false;
          shared.slots.set(slotId, { ...s, held: s.held - quantity, booked: (s.booked ?? 0) + quantity });
          return true;
        },
        async setOrder(id, from, patch) {
          const o = orders.get(id);
          if (!o || !from.includes(o.status)) return false;
          const next = { ...o, ...patch } as Record<string, unknown>;
          for (const [k, v] of Object.entries(patch)) if (v === undefined) delete next[k];
          orders.set(id, next as typeof o);
          return true;
        },
        async nextNumber(institution, series) { const key = institution + '|' + series; const n = (counters.get(key) ?? 0) + 1; counters.set(key, n); return n; },
        async reserveTickets(institution, offeringId, initialCode, quantity) {
          const key = JSON.stringify([institution, offeringId]);
          const { code, last } = ticketCounters.get(key) ?? { code: initialCode, last: 0n };
          ticketCounters.set(key, { code, last: last + BigInt(quantity) });
          return { offeringId, code, first: (last + 1n).toString() };
        },
        async insertBooking(b) { if ([...bookings.values()].some(x => x.holdId === b.holdId || x.orderId === b.orderId)) throw new Error('duplicate booking'); bookings.set(b.id, copy(b)); },
        async insertReceipt(r) { assertReceiptUnique(r); receipts.set(r.id, copy(r)); },
        async insertPaymentEvent(e) { if (events.has(e.eventId)) throw new Error('duplicate payment event'); events.set(e.eventId, copy(e)); },
        async insertLedger(entry) {
          if ([...ledger.values()].some(x => (entry.kind === 'collection' && x.kind === 'collection' && x.orderId === entry.orderId) || (entry.kind === 'refund' && x.kind === 'refund' && x.refundId === entry.refundId))) throw Object.assign(new Error('duplicate ledger entry'), { code: 11000 });
          ledger.set(entry.id, copy(entry));
        },
        async append(e) { staged.push(e); },
      };
      try {
        const result = await run(tx);
        for (const e of staged) await evidence.append(e);
        return result;
      } catch (error) {
        for (const [k, m] of Object.entries(maps)) { m.clear(); for (const [key, value] of snapshot[k] as [string, unknown][]) m.set(key, value); }
        throw error;
      }
    }),
    createOrder: (order, event) => serial(async () => {
      if ([...orders.values()].some(o => o.holdId === order.holdId)) return 'exists' as const;
      await evidence.append(event);
      orders.set(order.id, copy(order));
      return 'saved' as const;
    }),
    async order(id) { const o = orders.get(id); return o ? copy(o) : null; },
    async orderForHold(holdId) { const o = [...orders.values()].find(x => x.holdId === holdId); return o ? copy(o) : null; },
    async recentPaid(institution,counter,person,since) {
      return [...orders.values()].filter(o=>o.institution===institution && o.counter===counter && o.createdBy===person &&
        o.status==='paid' && !o.channel && o.createdAt>=since).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,25).map(copy);
    },
    async quantities(orderIds) { const want = new Set(orderIds); return Object.fromEntries([...bookings.values()].filter(b => want.has(b.orderId)).map(b => [b.orderId, b.quantity])); },
    async ordersForSlot(slotId) { return [...orders.values()].filter(x => x.slotId === slotId).map(copy); },
    async booking(id) { const b = bookings.get(id); return b ? copy(b) : null; },
    async receipt(id) { const r = receipts.get(id); return r ? copy(r) : null; },
    async receiptForBooking(bookingId) { const r = [...receipts.values()].find(x => x.bookingId === bookingId); return r ? copy(r) : null; },
    async receipts(institution) { return [...receipts.values()].filter(r => r.institution === institution).sort((a, b) => a.seq - b.seq).map(copy); },
    async receiptsBetween(institution, from, to, limit) { return [...receipts.values()].filter(r => r.institution === institution && r.issuedAt >= from && r.issuedAt <= to).sort((a, b) => a.issuedAt.localeCompare(b.issuedAt) || a.seq - b.seq).slice(0, limit).map(copy); },
    async paymentEvents(orderId) { return [...events.values()].filter(e => e.orderId === orderId).map(copy); },
    async record(event) { await evidence.append(event); },
  };
}

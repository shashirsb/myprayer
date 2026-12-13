// In-memory refund store for the isolated demo and tests: the same rules as the MongoDB indexes and conditional writes; each
// transaction runs on the registry's serial queue and commits all of its writes and evidence together, or none of them.
import type { Booking, Order, PaymentEvent, Receipt } from '../src/bookings.ts';
import type { EvidenceInput, EvidenceLog } from '../src/evidence.ts';
import type { Ticket } from '../src/printing.ts';
import type { Refund, RefundStore, RefundTx } from '../src/refunds.ts';
import type { LedgerEntry } from '../src/settlement.ts';
import type { Slot } from '../src/slots.ts';

type GateTicket = Ticket & { admittedAt?: string; status?: 'refunded'; refundedAt?: string };
export function memoryRefunds(evidence: EvidenceLog, serial: <T>(run: () => Promise<T>) => Promise<T>, shared: {
  orders: Map<string, Order>; receipts: Map<string, Receipt>; events: Map<string, PaymentEvent>; ledger: Map<string, LedgerEntry>; bookings: Map<string, Booking>;
  tickets: Map<string, Ticket>; slots: Map<string, Slot>; clock: () => Date;
}): RefundStore & { refundsById: Map<string, Refund> } {
  const refunds = new Map<string, Refund>();
  const tickets = shared.tickets as Map<string, GateTicket>;
  const copy = <T>(value: T) => structuredClone(value);
  const maps = { refunds, orders: shared.orders, receipts: shared.receipts, ledger: shared.ledger, tickets, slots: shared.slots } as Record<string, Map<string, unknown>>;
  return {
    refundsById: refunds,
    transact: run => serial(async () => {
      const snapshot = Object.fromEntries(Object.entries(maps).map(([k, m]) => [k, copy([...m.entries()])]));
      const staged: EvidenceInput[] = [];
      const tx: RefundTx = {
        now: shared.clock,
        async order(id) { const o = shared.orders.get(id); return o ? copy(o) : null; },
        async refund(id) { const r = refunds.get(id); return r ? copy(r) : null; },
        async insertRefund(refund) {
          if ([...refunds.values()].some(r => r.orderId === refund.orderId && r.open)) return 'open_exists';
          refunds.set(refund.id, copy(refund));
          return 'saved';
        },
        async setRefund(id, from, patch, attempt, close) {
          const r = refunds.get(id);
          if (!r || !from.includes(r.status)) return false;
          const next: Refund = { ...r, ...patch, attempts: attempt ? [...r.attempts, attempt] : r.attempts };
          if (close) delete next.open;
          refunds.set(id, next);
          return true;
        },
        async tickets(receiptId) { return [...tickets.values()].filter(t => t.receiptId === receiptId).map(copy); },
        async revokeTickets(receiptId, at) {
          let n = 0;
          for (const t of tickets.values()) if (t.receiptId === receiptId && !t.admittedAt && t.status !== 'refunded') { tickets.set(t.id, { ...t, status: 'refunded', refundedAt: at }); n++; }
          return n;
        },
        async revokeReceipt(id, at) {
          const r = shared.receipts.get(id);
          if (!r || r.status === 'refunded') return false;
          shared.receipts.set(id, { ...r, status: 'refunded', refundedAt: at });
          return true;
        },
        async releaseCapacity(slotId, quantity) {
          const s = shared.slots.get(slotId);
          if (!s || (s.booked ?? 0) < quantity) return false;
          shared.slots.set(slotId, { ...s, booked: (s.booked ?? 0) - quantity });
          return true;
        },
        async setOrder(id, from, patch) {
          const o = shared.orders.get(id);
          if (!o || !from.includes(o.status)) return false;
          shared.orders.set(id, { ...o, ...patch });
          return true;
        },
        async insertLedger(entry) {
          if ([...shared.ledger.values()].some(x => x.kind === entry.kind && (entry.kind === 'refund' ? x.refundId === entry.refundId : x.orderId === entry.orderId))) {
            throw Object.assign(new Error('duplicate ledger entry'), { code: 11000 });
          }
          shared.ledger.set(entry.id, copy(entry));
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
    async order(id) { const o = shared.orders.get(id); return o ? copy(o) : null; },
    async receipt(id) { const r = shared.receipts.get(id); return r ? copy(r) : null; },
    async refund(id) { const r = refunds.get(id); return r ? copy(r) : null; },
    async refunds(filter) {
      return [...refunds.values()].filter(r => (!filter.institution || r.institution === filter.institution) && (!filter.orderId || r.orderId === filter.orderId))
        .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt)).map(copy);
    },
    async ledger(institution, from, to) { return [...shared.ledger.values()].filter(e => e.institution === institution && e.businessDay >= from && e.businessDay <= to).sort((a, b) => a.at.localeCompare(b.at)).map(copy); },
    async capturedEvents(institution) { return [...shared.events.values()].filter(e => e.institution === institution && e.status === 'captured' && (e.outcome === 'booked' || e.outcome === 'late_unfulfilled')).map(copy); },
    async unfulfilledOrders(institution) {
      return [...shared.orders.values()].filter(o => o.institution === institution && (o.status === 'captured_unfulfilled' || ((o.status === 'refunding' || o.status === 'refunded') && !o.bookingId))).map(copy);
    },
    async pendingChecks(institution,status) {
      return [...refunds.values()].filter(r=>r.institution===institution && r.status===status && r.workflowCheck?.state==='waiting').map(copy);
    },
    markChecked: (r,check,event)=>serial(async()=>{
      const current=refunds.get(r.id);
      if (!current || current.institution!==r.institution || current.status!==r.status ||
        current.workflowCheck?.id!==check.id || current.workflowCheck.state!=='waiting') return false;
      await evidence?.append(event);
      current.workflowCheck=check;
      return true;
    }),
    async record(event) { await evidence.append(event); },
  };
}

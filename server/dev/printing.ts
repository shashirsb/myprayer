// In-memory print store for the isolated demo and tests: the same rules as the MongoDB indexes and conditional writes, each transaction
// on the registry's serial queue against working copies, committing all writes and evidence together or none of them.
import type { EvidenceInput, EvidenceLog } from '../src/evidence.ts';
import type { Receipt } from '../src/bookings.ts';
import type { PrintBatch, PrintStore, PrintTx, ReprintRequest, Ticket } from '../src/printing.ts';

type StoredReceipt = Receipt & { originalsPrinted?: number };
export function memoryPrinting(evidence: EvidenceLog, serial: <T>(run: () => Promise<T>) => Promise<T>, shared: { receipts: Map<string, Receipt>; clock: () => Date })
  : PrintStore & { ticketsById: Map<string, Ticket>; batchesById: Map<string, PrintBatch>; reprintsById: Map<string, ReprintRequest> } {
  const tickets = new Map<string, Ticket>();
  const batches = new Map<string, PrintBatch>();
  const reprints = new Map<string, ReprintRequest>();
  const receipts = shared.receipts as Map<string, StoredReceipt>;
  const copy = <T>(value: T) => structuredClone(value);
  const maps = { tickets, batches, reprints, receipts } as Record<string, Map<string, unknown>>;
  const unique = (ticket: Ticket) => {
    for (const t of tickets.values()) {
      if ((t.institution === ticket.institution && t.number === ticket.number) || (t.receiptId === ticket.receiptId && t.index === ticket.index)) throw Object.assign(new Error('duplicate ticket'), { code: 11000 });
    }
  };
  return {
    ticketsById: tickets, batchesById: batches, reprintsById: reprints,
    transact: run => serial(async () => {
      const snapshot = Object.fromEntries(Object.entries(maps).map(([k, m]) => [k, copy([...m.entries()])]));
      const staged: EvidenceInput[] = [];
      const tx: PrintTx = {
        now: shared.clock,
        async receipt(id) { const r = receipts.get(id); return r ? copy(r) : null; },
        async batchByKey(institution, key) { const b = [...batches.values()].find(x => x.institution === institution && x.requestKey === key); return b ? copy(b) : null; },
        async claimOriginals(id, count) {
          const r = receipts.get(id);
          if (!r || (r.originalsPrinted ?? 0) + count > r.quantity) return null;
          receipts.set(id, { ...r, originalsPrinted: (r.originalsPrinted ?? 0) + count });
          return (r.originalsPrinted ?? 0) + count;
        },
        async insertTickets(list) { for (const t of list) { unique(t); tickets.set(t.id, copy(t)); } },
        async insertBatch(b) {
          if ([...batches.values()].some(x => x.institution === b.institution && x.requestKey === b.requestKey)) throw Object.assign(new Error('duplicate batch'), { code: 11000 });
          batches.set(b.id, copy(b));
        },
        async ticket(id) { const t = tickets.get(id); return t ? copy(t) : null; },
        async reprint(id) { const r = reprints.get(id); return r ? copy(r) : null; },
        async insertReprint(request) {
          if ([...reprints.values()].some(r => r.ticketId === request.ticketId && r.status === 'pending')) return 'pending_exists';
          reprints.set(request.id, copy(request));
          return 'saved';
        },
        async setReprint(id, from, patch) { const r = reprints.get(id); if (!r || r.status !== from) return false; reprints.set(id, { ...r, ...patch }); return true; },
        async supersede(id, fromCopy, next, qr) {
          const t = tickets.get(id);
          if (!t || t.copy !== fromCopy) return false;
          tickets.set(id, { ...t, copy: next.copy, copyId: next.copyId, qr, copies: [...t.copies, next] });
          return true;
        },
        async claimRender(kind, id, at, by) {
          const map = (kind === 'batch' ? batches : reprints) as Map<string, { rendered: boolean }>;
          const job = map.get(id);
          if (!job || job.rendered) return false;
          map.set(id, { ...job, rendered: true, renderedAt: at, renderedBy: by } as never);
          return true;
        },
        async batch(id) { const b = batches.get(id); return b ? copy(b) : null; },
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
    async receipt(id) { const r = receipts.get(id); return r ? copy(r) : null; },
    async ticket(id) { const t = tickets.get(id); return t ? copy(t) : null; },
    async tickets(receiptId) { return [...tickets.values()].filter(t => t.receiptId === receiptId).sort((a, b) => a.index - b.index).map(copy); },
    async batch(id) { const b = batches.get(id); return b ? copy(b) : null; },
    async batches(receiptId) { return [...batches.values()].filter(b => b.receiptId === receiptId).map(copy); },
    async reprint(id) { const r = reprints.get(id); return r ? copy(r) : null; },
    async reprints(filter) {
      return [...reprints.values()].filter(r => (!filter.receiptId || r.receiptId === filter.receiptId) && (!filter.institution || r.institution === filter.institution)
        && (!filter.status || r.status === filter.status)).sort((a, b) => a.requestedAt.localeCompare(b.requestedAt)).map(copy);
    },
    async record(event) { await evidence.append(event); },
  };
}

// In-memory print store for the isolated demo and tests: the same rules as the MongoDB indexes and conditional writes, each transaction
// on the registry's serial queue against working copies, committing all writes and evidence together or none of them.
import type { EvidenceInput, EvidenceLog } from '../src/evidence.ts';
import type { Receipt } from '../src/bookings.ts';
import type { ImageObject, PrintBatch, PrintJob, PrintStore, PrintTx, ReprintRequest, Ticket } from '../src/printing.ts';

type StoredReceipt = Receipt & { originalsPrinted?: number };
export function memoryPrinting(evidence: EvidenceLog, serial: <T>(run: () => Promise<T>) => Promise<T>, shared: { receipts: Map<string, Receipt>; clock: () => Date })
  : PrintStore & { imageObjects: Map<string, ImageObject>; ticketsById: Map<string, Ticket>; batchesById: Map<string, PrintBatch>; reprintsById: Map<string, ReprintRequest>; jobsById: Map<string, PrintJob> } {
  const tickets = new Map<string, Ticket>();
  const batches = new Map<string, PrintBatch>();
  const reprints = new Map<string, ReprintRequest>();
  const jobs = new Map<string, PrintJob>();
  const imageObjects = new Map<string, ImageObject>();
  const receipts = shared.receipts as Map<string, StoredReceipt>;
  const copy = <T>(value: T) => structuredClone(value);
  const maps = { tickets, batches, reprints, receipts, jobs, imageObjects } as Record<string, Map<string, unknown>>;
  const unique = (ticket: Ticket) => {
    for (const t of tickets.values()) {
      if ((t.institution === ticket.institution && t.number === ticket.number) || (t.receiptId === ticket.receiptId && t.index === ticket.index)) throw Object.assign(new Error('duplicate ticket'), { code: 11000 });
    }
  };
  return {
    imageObjects, ticketsById: tickets, batchesById: batches, reprintsById: reprints, jobsById: jobs,
    transact: run => serial(async () => {
      const snapshot = Object.fromEntries(Object.entries(maps).map(([k, m]) => [k, copy([...m.entries()])]));
      const staged: EvidenceInput[] = [];
      const tx: PrintTx = {
        now: shared.clock,
        async receipt(id) { const r = receipts.get(id); return r ? copy(r) : null; },
        async batchByKey(institution, key) { const b = [...batches.values()].find(x => x.institution === institution && x.requestKey === key); return b ? copy(b) : null; },
        async claimOriginals(id, count) {
          const r = receipts.get(id);
          if (!r || r.status === 'refunded' || (r.originalsPrinted ?? 0) + count > r.quantity || (r.imageRequired && !r.image)) return null;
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
          if (!t || t.copy !== fromCopy || (t as { admittedAt?: string }).admittedAt) return false;
          tickets.set(id, { ...t, copy: next.copy, copyId: next.copyId, qr, copies: [...t.copies, next] });
          return true;
        },
        async claimReprintDispatch(id, at, jobId) {
          const r = reprints.get(id);
          if (!r || r.status !== 'approved' || r.dispatched) return false;
          reprints.set(id, { ...r, dispatched: true, dispatchedAt: at, jobId });
          return true;
        },
        async insertJob(job) { if (jobs.has(job.id)) throw Object.assign(new Error('duplicate job'), { code: 11000 }); jobs.set(job.id, copy(job)); },
        async job(id) { const j = jobs.get(id); return j ? copy(j) : null; },
        async setJob(id, from, patch, attempt) {
          const j = jobs.get(id);
          if (!j || !from.includes(j.status)) return false;
          jobs.set(id, { ...j, ...patch, attempts: [...j.attempts, attempt] });
          return true;
        },
        async append(e) { staged.push(e); },
        async attachImage(receiptId, expected, image) {
          const r = receipts.get(receiptId);
          if (!r || r.status === 'refunded' || (r.originalsPrinted ?? 0) > 0) return { result: 'locked' };
          if ((r.image?.version ?? 0) !== expected) return { result: 'conflict' };
          const tracked = imageObjects.get(image.key);
          if (!tracked || tracked.state !== 'pending') return { result: 'conflict' };
          const at = shared.clock().toISOString();
          imageObjects.set(image.key, { ...tracked, state: 'referenced', updatedAt: at });
          const old = r.image?.key;
          if (old && imageObjects.has(old)) imageObjects.set(old, { ...imageObjects.get(old)!, state: 'retired', updatedAt: at });
          receipts.set(receiptId, { ...r, image: copy(image) });
          return { result: 'saved', ...(old ? { retired: old } : {}) };
        },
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
    async trackImageObject(object) { await serial(async () => { imageObjects.set(object.key, copy(object)); }); },
    claimImageObject: (key, from, at, createdBefore) => serial(async () => {
      const o = imageObjects.get(key);
      if (!o || !from.includes(o.state) || (o.state === 'pending' && createdBefore && o.createdAt >= createdBefore)) return false;
      if ([...receipts.values()].some(r => r.image?.key === key)) return false;
      imageObjects.set(key, { ...o, state: 'deleting', updatedAt: at });
      return true;
    }),
    async forgetImageObject(key) { await serial(async () => { if (imageObjects.get(key)?.state === 'deleting') imageObjects.delete(key); }); },
    async sweepableImageObjects(pendingBefore, limit) {
      return [...imageObjects.values()].filter(o => o.state === 'retired' || o.state === 'deleting' || (o.state === 'pending' && o.createdAt < pendingBefore)).slice(0, limit).map(copy);
    },
    async imageObject(key) { const o = imageObjects.get(key); return o ? copy(o) : null; },
    async ticket(id) { const t = tickets.get(id); return t ? copy(t) : null; },
    async tickets(receiptId) { return [...tickets.values()].filter(t => t.receiptId === receiptId).sort((a, b) => a.index - b.index).map(copy); },
    async batch(id) { const b = batches.get(id); return b ? copy(b) : null; },
    async batches(receiptId) { return [...batches.values()].filter(b => b.receiptId === receiptId).map(copy); },
    async reprint(id) { const r = reprints.get(id); return r ? copy(r) : null; },
    async reprints(filter) {
      return [...reprints.values()].filter(r => (!filter.receiptId || r.receiptId === filter.receiptId) && (!filter.institution || r.institution === filter.institution)
        && (!filter.status || r.status === filter.status)).sort((a, b) => a.requestedAt.localeCompare(b.requestedAt)).map(copy);
    },
    async job(id) { const j = jobs.get(id); return j ? copy(j) : null; },
    async jobs(receiptId) { return [...jobs.values()].filter(j => j.receiptId === receiptId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(copy); },
    async pendingChecks(institution,status) {
      return [...reprints.values()].filter(r=>r.institution===institution && r.status===status && r.workflowCheck?.state==='waiting').map(copy);
    },
    markChecked: (r,check,event)=>serial(async()=>{
      const current=reprints.get(r.id);
      if (!current || current.institution!==r.institution || current.status!==r.status ||
        current.workflowCheck?.id!==check.id || current.workflowCheck.state!=='waiting') return false;
      await evidence?.append(event);
      current.workflowCheck=check;
      return true;
    }),
    async record(event) { await evidence.append(event); },
  };
}

import { MongoServerError } from 'mongodb';
import type { ClientSession, Db } from 'mongodb';
import { buildEvent, genesis, toMartRow } from './evidence.ts';
import type { EvidenceEvent, EvidenceInput, EvidenceLog, OutboxItem, OutboxSource } from './evidence.ts';

type Doc = EvidenceEvent & { outbox: { status: 'pending' | 'sent'; attempts: number; row: OutboxItem['row'] } };

// Event and outbox state are ONE document, so "business evidence + outbox entry" commit atomically without a transaction.
// The unique index on seq makes concurrent appenders retry against the new head, keeping the chain linear.
export class EvidenceContention extends Error {}

// Retry policy for contention on the chain head (docs/modules/lineage.md, "Burst writes"). A time budget, not an attempt count, with
// jittered exponential backoff so a burst spreads out instead of retrying in lock-step. Overridable for stress tests.
export const contention = { budgetMs: 20_000, baseMs: 2, capMs: 200, transactionsInFlight: Number(process.env.MYPRAYER_EVIDENCE_TX_IN_FLIGHT ?? 4) };
export const backoff = (attempt: number) => new Promise(resolve =>
  setTimeout(resolve, Math.min(contention.capMs, contention.baseMs * 2 ** Math.min(attempt, 10)) * (0.5 + Math.random())));
// Every evidenced transaction appends to the same chain head, so they commit one at a time whatever the concurrency. Letting a
// burst of them run at once only multiplies write conflicts (which the driver retries internally without backoff). This bounds how
// many evidenced transactions one process runs at a time; the rest wait in FIFO order. It is a semaphore, not a lock: a transaction
// paused inside (the race tests do this) does not stop the others, as long as fewer than the limit are paused.
let inFlight = 0;
const waiting: (() => void)[] = [];
export async function transactionGate<T>(run: () => Promise<T>): Promise<T> {
  if (inFlight >= contention.transactionsInFlight) await new Promise<void>(resolve => waiting.push(resolve));
  else inFlight++;
  try { return await run(); }
  finally { const next = waiting.shift(); if (next) next(); else inFlight--; }
}
// Runs a step again while the chain head is contended, within the budget. Used by every transaction runner and the plain append.
export async function retryContended<T>(step: () => Promise<T>, contended: (error: unknown) => boolean): Promise<T> {
  const deadline = Date.now() + contention.budgetMs;
  for (let attempt = 0; ; attempt++) {
    try { return await step(); }
    catch (error) {
      if (!contended(error) || Date.now() >= deadline) throw error;
      await backoff(attempt);
    }
  }
}
type MongoEvidence = EvidenceLog & OutboxSource & { stats(): Promise<{ pending: number; oldestPendingSeq?: number; oldestPendingAt?: string }>;
  append(input: EvidenceInput, session?: ClientSession): Promise<EvidenceEvent>;
};

export async function mongoEvidence(db: Db): Promise<MongoEvidence> {
  const col = db.collection<Doc>('staff_evidence');
  await Promise.all([
    col.createIndex({ seq: 1 }, { unique: true }),
    col.createIndex({ id: 1 }, { unique: true }),
    col.createIndex({ 'outbox.status': 1, seq: 1 }),
    col.createIndex({ action: 1, correlation: 1 }),
  ]);
  // Plain (non-transactional) appends from this process go through one lane: they would otherwise race each other for the same head.
  // Transactional appends do not use the lane (a transaction may be paused or retried while holding its uncommitted insert); they
  // retry whole transactions through retryContended instead. Contention across processes is handled by the same backoff.
  let lane: Promise<unknown> = Promise.resolve();
  const inLane = <T>(run: () => Promise<T>): Promise<T> => { const next = lane.then(run, run); lane = next.catch(() => undefined); return next; };
  const insertAtHead = async (input: EvidenceInput, session?: ClientSession) => {
    const head = await col.find({}, { projection: { seq: 1, hash: 1 }, session }).sort({ seq: -1 }).limit(1).next();
    const event = buildEvent(input, (head?.seq ?? 0) + 1, head?.hash ?? genesis);
    await col.insertOne({ ...(JSON.parse(JSON.stringify(event)) as EvidenceEvent), outbox: { status: 'pending', attempts: 0, row: toMartRow(event) } }, { session });
    return event;
  };
  const duplicateSeq = (error: unknown) => error instanceof MongoServerError && error.code === 11000;
  const strip = ({ outbox: _outbox, ...event }: Doc & { _id?: unknown }): EvidenceEvent => { const { _id, ...rest } = event as EvidenceEvent & { _id?: unknown }; return rest; };
  return {
    async append(input: EvidenceInput, session?: ClientSession) {
      if (session) {
        // The transaction must restart with a fresh snapshot before appending again; its runner retries it (retryContended).
        try { return await insertAtHead(input, session); }
        catch (error) { if (duplicateSeq(error)) throw new EvidenceContention(); throw error; }
      }
      try { return await inLane(() => retryContended(() => insertAtHead(input), duplicateSeq)); }
      catch (error) { if (duplicateSeq(error)) throw new Error('Evidence append contention'); throw error; }
    },
    async has(action: string, correlation: string) { return (await col.countDocuments({ action, correlation }, { limit: 1 })) > 0; },
    async all() { return (await col.find({}).sort({ seq: 1 }).toArray()).map(strip); },
    async pending(limit) {
      const docs = await col.find({ 'outbox.status': 'pending' }).sort({ seq: 1 }).limit(limit).toArray();
      return docs.map(d => ({ eventId: d.id, seq: d.seq, row: d.outbox.row, status: 'pending' as const, attempts: d.outbox.attempts }));
    },
    async settle(ids, sent) {
      await col.updateMany({ id: { $in: ids } }, sent ? { $set: { 'outbox.status': 'sent' }, $inc: { 'outbox.attempts': 1 } } : { $inc: { 'outbox.attempts': 1 } });
    },
    // Monitoring: pending count and the oldest pending event (uses the outbox.status + seq index).
    async stats() {
      const [pending, oldest] = await Promise.all([
        col.countDocuments({ 'outbox.status': 'pending' }),
        col.find({ 'outbox.status': 'pending' }, { projection: { _id: 0, seq: 1, at: 1 } }).sort({ seq: 1 }).limit(1).next(),
      ]);
      return { pending, ...(oldest ? { oldestPendingSeq: oldest.seq, oldestPendingAt: new Date(oldest.at as unknown as string).toISOString() } : {}) };
    },
  };
}

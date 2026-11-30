import { MongoServerError } from 'mongodb';
import type { Db } from 'mongodb';
import { buildEvent, genesis, toMartRow } from './evidence.ts';
import type { EvidenceEvent, EvidenceInput, EvidenceLog, OutboxItem, OutboxSource } from './evidence.ts';

type Doc = EvidenceEvent & { outbox: { status: 'pending' | 'sent'; attempts: number; row: OutboxItem['row'] } };

// Event and outbox state are ONE document, so "business evidence + outbox entry" commit atomically without a transaction.
// The unique index on seq makes concurrent appenders retry against the new head, keeping the chain linear.
export async function mongoEvidence(db: Db): Promise<EvidenceLog & OutboxSource> {
  const col = db.collection<Doc>('staff_evidence');
  await Promise.all([
    col.createIndex({ seq: 1 }, { unique: true }),
    col.createIndex({ id: 1 }, { unique: true }),
    col.createIndex({ 'outbox.status': 1, seq: 1 }),
    col.createIndex({ action: 1, correlation: 1 }),
  ]);
  const strip = ({ outbox: _outbox, ...event }: Doc & { _id?: unknown }): EvidenceEvent => { const { _id, ...rest } = event as EvidenceEvent & { _id?: unknown }; return rest; };
  return {
    async append(input: EvidenceInput) {
      for (let attempt = 0; attempt < 20; attempt++) {
        const head = await col.find({}, { projection: { seq: 1, hash: 1 } }).sort({ seq: -1 }).limit(1).next();
        const event = buildEvent(input, (head?.seq ?? 0) + 1, head?.hash ?? genesis);
        try {
          await col.insertOne({ ...(JSON.parse(JSON.stringify(event)) as EvidenceEvent), outbox: { status: 'pending', attempts: 0, row: toMartRow(event) } });
          return event;
        } catch (error) {
          if (error instanceof MongoServerError && error.code === 11000) continue;
          throw error;
        }
      }
      throw new Error('Evidence append contention');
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
  };
}

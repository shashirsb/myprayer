// MongoDB fund-collection store. Every write runs in a replica-set transaction with its evidence (src/evidence-mongo.ts); uniqueness is
// enforced by partial unique indexes from the shared declaration in funds-store.ts, so concurrent duplicates lose with error 11000.
import { Long, MongoServerError } from 'mongodb';
import type { ClientSession, Collection, Db, Document } from 'mongodb';
import type { mongoEvidence } from './evidence-mongo.ts';
import { keyField, uniqueSets } from './funds-store.ts';
import type { Filter, FundStore, FundTx, Kind, Kinds } from './funds-store.ts';
import { transactionRunner } from './registry-mongo.ts';

class DuplicateAfterSnapshot extends Error { constructor() { super('duplicate_after_snapshot'); } }
export const fundCollections: Record<Kind, string> = {
  modules: 'fund_module_settings', changes: 'fund_module_changes', donations: 'fund_donation_receipts', donors: 'fund_donors', remittances: 'fund_remittances',
  boxes: 'hundi_boxes', openings: 'hundi_openings', valuables: 'hundi_valuables',
  corrections: 'fund_corrections', certificates: 'fund_tax_certificates', alerts: 'fund_alerts', journal: 'fund_journal', imageObjects: 'fund_image_objects', ledgerExports: 'fund_ledger_exports',
  heritageIssues: 'heritage_issues', heritageGifts: 'heritage_gifts', heritageInspections: 'heritage_inspections', heritageDiscrepancies: 'heritage_discrepancies', heritageCoverages: 'heritage_coverages', heritageIncidents: 'heritage_incidents',
  fundHeads: 'fund_heads', fundHeadRequests: 'fund_head_requests', fundOnline: 'fund_online', fundSettings: 'fund_settings',
};
const hidden = { projection: { _id: 0 } };
// Shared filter semantics (funds-store.ts `matches`): arrays are "one of", null is "absent", {$gte,$lte} is a range.
export function mongoFilter(filter: Filter): Document {
  return Object.fromEntries(Object.entries(filter).map(([field, want]) => [field,
    want === null ? { $exists: false } : Array.isArray(want) ? { $in: want } : want]));
}

export async function mongoFunds(db: Db, evidence: Awaited<ReturnType<typeof mongoEvidence>>, clock: () => Date = () => new Date(),
  hooks: { beforeCommit?: (tx: FundTx) => Promise<void> } = {}): Promise<FundStore> {
  const coll = <K extends Kind>(kind: K) => db.collection(fundCollections[kind]) as unknown as Collection<Document>;
  const counters = db.collection<{ _id: string; seq: number }>('fund_receipt_counters');
  await Promise.all((Object.keys(uniqueSets) as Kind[]).flatMap(kind => uniqueSets[kind].map(fields => coll(kind).createIndex(
    Object.fromEntries(fields.map(f => [f, 1])), { unique: true, name: 'unique_' + fields.join('_'), ...(fields.length > 1 || fields[0] !== keyField[kind]
      ? { partialFilterExpression: Object.fromEntries(fields.map(f => [f, { $exists: true }])) } : {}) }))));
  await Promise.all([
    coll('donations').createIndex({ institution: 1, businessDay: 1 }), coll('donations').createIndex({ institution: 1, remittanceId: 1 }),
    coll('openings').createIndex({ institution: 1, openedAt: -1 }), coll('remittances').createIndex({ institution: 1, createdAt: -1 }),
    coll('valuables').createIndex({ institution: 1, status: 1 }), coll('changes').createIndex({ templeId: 1, status: 1 }),
    coll('corrections').createIndex({ institution: 1, status: 1 }), coll('certificates').createIndex({ institution: 1, status: 1 }),
    coll('alerts').createIndex({ institution: 1, status: 1 }), coll('journal').createIndex({ institution: 1, businessDay: 1 }), coll('imageObjects').createIndex({ state: 1, updatedAt: 1 }),
    coll('heritageIssues').createIndex({ institution: 1, status: 1 }), coll('heritageIssues').createIndex({ valuableId: 1 }), coll('heritageInspections').createIndex({ institution: 1, status: 1 }),
    coll('heritageDiscrepancies').createIndex({ institution: 1, status: 1 }), coll('heritageDiscrepancies').createIndex({ valuableId: 1 }), coll('heritageCoverages').createIndex({ institution: 1, status: 1 }),
    coll('heritageIncidents').createIndex({ institution: 1, status: 1 }), coll('heritageIncidents').createIndex({ valuableId: 1 }),
  ]);
  const transaction = transactionRunner(db);
  const byKey = <K extends Kind>(kind: K, key: string) => ({ [keyField[kind]]: key });
  const update = (unset?: string[], set: object = {}) => ({ ...(Object.keys(set).length ? { $set: set } : {}), ...(unset?.length ? { $unset: Object.fromEntries(unset.map(f => [f, ''])) } : {}) });
  const tx = (session: ClientSession): FundTx => ({
    now: () => clock(),
    get: async (kind, key) => (await coll(kind).findOne(byKey(kind, key), { ...hidden, session })) as never,
    find: async (kind, filter) => (await coll(kind).find(mongoFilter(filter), { ...hidden, session }).limit(5000).toArray()) as never,
    // A duplicate-key error aborts the whole server-side transaction, so a duplicate is detected by reading first (in the transaction's
    // snapshot). A competitor that commits after the snapshot makes the insert fail; the transaction is then retried from the start
    // (DuplicateAfterSnapshot below), and the retry sees the competitor's document and returns 'duplicate' without aborting.
    async insert(kind, doc) {
      const d = doc as Record<string, unknown>;
      for (const fields of uniqueSets[kind]) {
        if (!fields.every(f => d[f] !== undefined)) continue;
        if (await coll(kind).findOne(Object.fromEntries(fields.map(f => [f, d[f]])), { session, projection: { _id: 1 } })) return 'duplicate';
      }
      try { await coll(kind).insertOne({ ...(doc as object) }, { session, forceServerObjectId: true }); return 'saved'; }
      catch (error) { if (error instanceof MongoServerError && error.code === 11000) throw new DuplicateAfterSnapshot(); throw error; }
    },
    async update(kind, key, expect, set, unset) {
      const change = update(unset, set as object);
      if (!Object.keys(change).length) return !!await coll(kind).findOne({ ...byKey(kind, key), ...mongoFilter(expect) }, { session, projection: { _id: 1 } });
      return (await coll(kind).updateOne({ ...byKey(kind, key), ...mongoFilter(expect) }, change, { session })).matchedCount === 1;
    },
    async updateMany(kind, keys, expect, set, unset) {
      const change = update(unset, set as object);
      const filter = { [keyField[kind]]: { $in: keys }, ...mongoFilter(expect) };
      if (!Object.keys(change).length) return coll(kind).countDocuments(filter, { session });
      return (await coll(kind).updateMany(filter, change, { session })).matchedCount;
    },
    async nextNumber(institution, series) {
      // The counter is a 64-bit integer. MongoDB refuses an $inc that would pass 2^63-1 (nothing is written), and a number above 2^53-1 is
      // refused here, so a series can neither wrap nor repeat; the failed issue rolls back with its transaction and the counter keeps its value.
      const next = await counters.findOneAndUpdate({ _id: institution + '|' + series }, { $inc: { seq: Long.fromNumber(1) } },
        { upsert: true, returnDocument: 'after', promoteLongs: false, session }).catch(error => { throw /Failed to apply \$inc/.test(String((error as Error)?.message)) ? new Error('receipt_series_exhausted') : error; });
      const seq = next!.seq as unknown;
      const value = Long.isLong(seq) ? seq.toBigInt() : BigInt(seq as number);
      if (value < 1n || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('receipt_series_exhausted');
      return Number(value);
    },
    async append(event) { await evidence.append(event, session); },
  });
  return {
    async transact(run) {
      for (let attempt = 0; ; attempt++) {
        try { return await transaction(async session => { const t = tx(session); const result = await run(t); await hooks.beforeCommit?.(t); return result; }); }
        catch (error) { if (error instanceof DuplicateAfterSnapshot && attempt < 5) continue; throw error; }
      }
    },
    get: async (kind, key) => (await coll(kind).findOne(byKey(kind, key), hidden)) as Kinds[typeof kind] | null as never,
    find: async (kind, filter, limit = 5000) => (await coll(kind).find(mongoFilter(filter), hidden).limit(limit).toArray()) as never,
    async record(event) { await evidence.append(event); },
  };
}

import { MongoServerError } from 'mongodb';
import type { ClientSession, Db } from 'mongodb';
import { EvidenceContention, retryContended, transactionGate } from './evidence-mongo.ts';
import type { mongoEvidence } from './evidence-mongo.ts';
import { writableStates } from './registry.ts';
import type { TempleRecord } from './registry.ts';
import type { CatalogueItem, Tariff, TicketingStore } from './ticketing.ts';

class Closed extends Error {}
// `afterSnapshot` is a test hook (replica-set race check only): it runs inside the transaction after the snapshot is taken and
// before the module fence, to force a registry transition to commit in between.
export async function mongoTicketing(db: Db, evidence: Awaited<ReturnType<typeof mongoEvidence>>, hooks: { afterSnapshot?: () => Promise<void> } = {}): Promise<TicketingStore> {
  const items = db.collection<CatalogueItem>('ticketing_items');
  const tariffs = db.collection<Tariff>('ticketing_tariffs');
  await Promise.all([
    items.createIndex({ id: 1 }, { unique: true }),
    items.createIndex({ institution: 1, jurisdiction: 1, name: 1 }),
    tariffs.createIndex({ id: 1 }, { unique: true }),
    tariffs.createIndex({ institution: 1, itemId: 1, effectiveOn: -1 }, { unique: true, name: 'one_revision_per_date' }),
  ]);
  const registry = db.collection<TempleRecord>('temple_registry');
  const transaction = async <T>(run: (session: ClientSession) => Promise<T>): Promise<T | 'closed'> => {
    try { return await retryContended(() => transactionGate(() => db.client.withSession(session => session.withTransaction(() => run(session)))), error => error instanceof EvidenceContention); }
    catch (error) { if (error instanceof Closed) return 'closed'; throw error; }
  };
  // Module fence: a conditional write to the temple's registry record. It matches only while the module allows the kind, and because it
  // writes the record, a concurrent registry transition and this write conflict; whichever commits second re-runs on the new state.
  const fence = async (institution: string, kind: string, session: ClientSession) => {
    await registry.findOne({ id: institution }, { session, projection: { _id: 1 } });
    await hooks.afterSnapshot?.();
    const open = await registry.updateOne({ id: institution, 'ticketing.state': { $in: [...writableStates] }, 'ticketing.kinds': kind },
      { $inc: { writeFence: 1 } }, { session });
    if (!open.matchedCount) throw new Closed();
  };

  return {
    list: (scope, id) => items.find({
      institution: scope.institution, ...(scope.jurisdiction ? { jurisdiction: scope.jurisdiction } : {}), ...(id ? { id } : {}),
    }, { projection: { _id: 0 } }).sort({ name: 1, id: 1 }).toArray(),
    pendingTariffs: (scope, today) => tariffs.find({
      institution: scope.institution, ...(scope.jurisdiction ? { jurisdiction: scope.jurisdiction } : {}),
      approval: { $exists: false }, effectiveOn: { $gte: today },
    }, { projection: { _id: 0 } }).toArray(),
    revisions: item => tariffs.find({ institution: item.institution, itemId: item.id }, { projection: { _id: 0 } }).toArray(),
    item: id => items.findOne({ id }, { projection: { _id: 0 } }),
    tariff: id => tariffs.findOne({ id }, { projection: { _id: 0 } }),
    async record(event) { await evidence.append(event); },
    async create(item, event) {
      return transaction(async session => {
        await fence(item.institution, item.kind, session);
        await items.insertOne(item, { session, forceServerObjectId: true });
        await evidence.append(event, session);
        return 'saved' as const;
      });
    },
    async propose(tariff, event, kind) {
      try {
        return await transaction(async session => {
          await fence(tariff.institution, kind, session);
          const proposal = await evidence.append(event, session);
          await tariffs.insertOne({ ...tariff, proposalEventId: proposal.id }, { session });
          return 'saved' as const;
        });
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000 && error.keyPattern?.effectiveOn) return 'conflict';
        throw error;
      }
    },
    async settings(item, patch, event, kind) {
      return transaction(async session => {
        await fence(item.institution, kind, session);
        const version = item.settingsVersion ?? 0;
        // A key set to undefined is removed from the item (pendingSetting, pendingOnline); every other key is set.
        const set: Record<string, unknown> = {}, unset: Record<string, ''> = {};
        for (const [key, value] of Object.entries(patch)) { if (value === undefined) unset[key] = ''; else set[key] = value; }
        const updated = await items.updateOne({ id: item.id, institution: item.institution, ...(version ? { settingsVersion: version } : { $or: [{ settingsVersion: 0 }, { settingsVersion: { $exists: false } }] }) },
          { $set: { ...set, settingsVersion: version + 1 }, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { session });
        if (!updated.modifiedCount) return 'conflict';
        await evidence.append(event, session);
        return 'saved' as const;
      });
    },
    async verifyTariff(tariff,check,event) {
      return transaction(async session=>{
        const updated=await tariffs.updateOne({id:tariff.id,institution:tariff.institution,approval:{$exists:false},
          'workflowCheck.id':check.id,'workflowCheck.state':'waiting'},{$set:{workflowCheck:check}},{session});
        if(!updated.matchedCount) return 'conflict' as const;
        await evidence.append(event,session);
        return 'saved' as const;
      });
    },
    async approve(tariff, approval, event, kind) {
      return transaction(async session => {
        await fence(tariff.institution, kind, session);
        const updated = await tariffs.updateOne({ id: tariff.id, institution: tariff.institution, approval: { $exists: false } }, { $set: { approval } }, { session });
        if (!updated.modifiedCount) return 'conflict';
        await evidence.append(event, session);
        return 'saved' as const;
      });
    },
  };
}

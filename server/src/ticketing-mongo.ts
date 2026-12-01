import { MongoServerError } from 'mongodb';
import type { ClientSession, Db } from 'mongodb';
import { EvidenceContention } from './evidence-mongo.ts';
import type { mongoEvidence } from './evidence-mongo.ts';
import type { CatalogueItem, Tariff, TicketingStore } from './ticketing.ts';

export async function mongoTicketing(db: Db, evidence: Awaited<ReturnType<typeof mongoEvidence>>): Promise<TicketingStore> {
  const items = db.collection<CatalogueItem>('ticketing_items');
  const tariffs = db.collection<Tariff>('ticketing_tariffs');
  await Promise.all([
    items.createIndex({ id: 1 }, { unique: true }),
    items.createIndex({ institution: 1, jurisdiction: 1, name: 1 }),
    tariffs.createIndex({ id: 1 }, { unique: true }),
    tariffs.createIndex({ institution: 1, itemId: 1, effectiveOn: -1 }, { unique: true, name: 'one_revision_per_date' }),
  ]);
  const transaction = async <T>(run: (session: ClientSession) => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      try { return await db.client.withSession(session => session.withTransaction(() => run(session))); }
      catch (error) {
        if (!(error instanceof EvidenceContention) || attempt >= 19) throw error;
      }
    }
  };

  return {
    list: (scope, id) => items.find({
      institution: scope.institution, ...(scope.jurisdiction ? { jurisdiction: scope.jurisdiction } : {}), ...(id ? { id } : {}),
    }, { projection: { _id: 0 } }).sort({ name: 1, id: 1 }).toArray(),
    revisions: item => tariffs.find({ institution: item.institution, itemId: item.id }, { projection: { _id: 0 } }).toArray(),
    item: id => items.findOne({ id }, { projection: { _id: 0 } }),
    tariff: id => tariffs.findOne({ id }, { projection: { _id: 0 } }),
    async record(event) { await evidence.append(event); },
    async create(item, event) {
      await transaction(async session => {
        await items.insertOne(item, { session, forceServerObjectId: true });
        await evidence.append(event, session);
      });
    },
    async propose(tariff, event) {
      try {
        return await transaction(async session => {
          const proposal = await evidence.append(event, session);
          await tariffs.insertOne({ ...tariff, proposalEventId: proposal.id }, { session });
          return 'saved' as const;
        });
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000 && error.keyPattern?.effectiveOn) return 'conflict';
        throw error;
      }
    },
    async approve(tariff, approval, event) {
      return transaction(async session => {
        const updated = await tariffs.updateOne({ id: tariff.id, institution: tariff.institution, approval: { $exists: false } }, { $set: { approval } }, { session });
        if (!updated.modifiedCount) return 'conflict';
        await evidence.append(event, session);
        return 'saved' as const;
      });
    },
  };
}

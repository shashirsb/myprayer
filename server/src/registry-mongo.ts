import { MongoServerError } from 'mongodb';
import type { ClientSession, Db } from 'mongodb';
import { EvidenceContention } from './evidence-mongo.ts';
import type { mongoEvidence } from './evidence-mongo.ts';
import { backfillEvent, backfillRecord } from './registry.ts';
import type { BackfillSource, RegistryChange, RegistryStore, TempleRecord } from './registry.ts';

const hidden = { projection: { _id: 0 } };
const scoped = (scope: { stateScope: string; jurisdiction?: string }) => ({ stateScope: scope.stateScope, ...(scope.jurisdiction ? { jurisdiction: scope.jurisdiction } : {}) });

export async function mongoRegistry(db: Db, evidence: Awaited<ReturnType<typeof mongoEvidence>>): Promise<RegistryStore & { backfill(at?: Date): Promise<string[]> }> {
  const temples = db.collection<TempleRecord>('temple_registry');
  const changes = db.collection<RegistryChange>('temple_registry_changes');
  await Promise.all([
    temples.createIndex({ id: 1 }, { unique: true, name: 'stable_temple_id' }),
    temples.createIndex({ stateScope: 1, jurisdiction: 1, name: 1 }),
    changes.createIndex({ id: 1 }, { unique: true }),
    changes.createIndex({ templeId: 1, proposedAt: -1 }),
    // At most one open change per temple identifier (covers duplicate onboarding of the same identifier as well).
    changes.createIndex({ templeId: 1 }, { unique: true, name: 'one_pending_change_per_temple', partialFilterExpression: { status: 'pending' } }),
  ]);
  const transaction = async <T>(run: (session: ClientSession) => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      try { return await db.client.withSession(session => session.withTransaction(() => run(session))); }
      catch (error) { if (!(error instanceof EvidenceContention) || attempt >= 19) throw error; }
    }
  };
  const duplicate = (error: unknown, index: string) => error instanceof MongoServerError && error.code === 11000 && String(error.message).includes(index);

  return {
    temple: id => temples.findOne({ id }, hidden),
    list: scope => temples.find(scoped(scope), hidden).sort({ name: 1, id: 1 }).limit(500).toArray(),
    jurisdictions: async stateScope => (await temples.distinct('jurisdiction', { stateScope })).sort(),
    change: id => changes.findOne({ id }, hidden),
    changes: templeId => changes.find({ templeId }, hidden).sort({ proposedAt: -1 }).limit(50).toArray(),
    pending: scope => changes.find({ ...scoped(scope), status: 'pending' }, hidden).sort({ proposedAt: 1 }).limit(200).toArray(),
    async record(event) { await evidence.append(event); },
    async propose(change, event) {
      try {
        return await transaction(async session => {
          if (change.kind === 'onboard' && await temples.countDocuments({ id: change.templeId }, { session, limit: 1 })) return 'conflict' as const;
          const proposal = await evidence.append(event, session);
          await changes.insertOne({ ...change, proposalEventId: proposal.id }, { session, forceServerObjectId: true });
          return 'saved' as const;
        });
      } catch (error) {
        if (duplicate(error, 'one_pending_change_per_temple')) return 'conflict';
        throw error;
      }
    },
    async approve(change, decision, event, at) {
      try {
        return await transaction(async session => {
          const decided = await changes.updateOne({ id: change.id, status: 'pending' }, { $set: { status: 'approved', decision } }, { session });
          if (!decided.modifiedCount) return 'conflict' as const;
          if (change.kind === 'onboard') {
            const record: TempleRecord = {
              id: change.templeId, name: change.proposed.name!, jurisdiction: change.jurisdiction, stateScope: change.stateScope, status: 'active',
              ticketing: change.proposed.ticketing, version: 1, createdAt: at, updatedAt: at, origin: 'onboarding', lastChangeId: change.id,
            };
            await temples.insertOne(record, { session, forceServerObjectId: true });
          } else {
            const applied = await temples.updateOne({ id: change.templeId, version: change.baseVersion },
              { $set: { ticketing: change.proposed.ticketing, updatedAt: at, lastChangeId: change.id }, $inc: { version: 1 } }, { session });
            if (!applied.modifiedCount) {
              // Leave the change pending and write nothing; the caller records the refusal.
              await session.abortTransaction();
              return 'stale' as const;
            }
          }
          await evidence.append(event, session);
          return 'saved' as const;
        });
      } catch (error) {
        if (duplicate(error, 'stable_temple_id')) return 'taken';
        throw error;
      }
    },
    // Compatibility backfill (see registry.ts): sources are the seeded oversight summaries and institutions that already hold catalogue items.
    async backfill(at = new Date()) {
      const summaries = await db.collection('ministry_temple_summary')
        .find({}, { projection: { _id: 0, institution: 1, name: 1, jurisdiction: 1, stateScope: 1 } }).toArray();
      const withCatalogue = new Map<string, string | undefined>();
      for (const item of await db.collection('ticketing_items').find({}, { projection: { _id: 0, institution: 1, jurisdiction: 1 } }).toArray()) {
        withCatalogue.set(String(item.institution), item.jurisdiction ? String(item.jurisdiction) : undefined);
      }
      const sources = new Map<string, BackfillSource>();
      for (const s of summaries) {
        if (typeof s.institution !== 'string') continue;
        sources.set(s.institution, { id: s.institution, name: String(s.name ?? s.institution), jurisdiction: String(s.jurisdiction ?? 'unassigned'),
          stateScope: String(s.stateScope ?? 'unscoped'), hasCatalogue: withCatalogue.has(s.institution) });
      }
      // Catalogue records with no oversight summary: kept usable by temple staff; the ministry sees them once a state scope is assigned.
      for (const [institution, jurisdiction] of withCatalogue) {
        if (!sources.has(institution)) sources.set(institution, { id: institution, name: institution, jurisdiction: jurisdiction ?? 'unassigned', stateScope: 'unscoped', hasCatalogue: true });
      }
      const inserted: string[] = [];
      for (const source of sources.values()) {
        if (await temples.countDocuments({ id: source.id }, { limit: 1 })) continue;
        const now = new Date(at);
        const record = backfillRecord(source, now.toISOString());
        try {
          await transaction(async session => {
            await temples.insertOne(record, { session, forceServerObjectId: true });
            await evidence.append(backfillEvent(record, now), session);
          });
          inserted.push(source.id);
        } catch (error) {
          if (!duplicate(error, 'stable_temple_id')) throw error;   // another instance inserted it first
        }
      }
      return inserted;
    },
  };
}

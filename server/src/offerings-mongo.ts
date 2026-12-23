import { MongoServerError } from 'mongodb';
import type { ClientSession, Db, Filter } from 'mongodb';
import type { mongoEvidence } from './evidence-mongo.ts';
import { writableStates } from './registry.ts';
import { transactionRunner } from './registry-mongo.ts';
import type { Definition, DefinitionVersion, OfferingStore } from './offerings.ts';
import type { CatalogueItem, OfferingReview } from './ticketing.ts';

class Stop<T> extends Error { result: T; constructor(result: T) { super('stop'); this.result = result; } }

// `beforeReviewWrite` is a test hook (replica-set race check only): it runs inside a review transaction after its snapshot read.
export async function mongoOfferings(db: Db, evidence: Awaited<ReturnType<typeof mongoEvidence>>, hooks: { beforeReviewWrite?: () => Promise<void> } = {}): Promise<OfferingStore> {
  const definitions = db.collection<Definition>('ticketing_definitions');
  const versions = db.collection<DefinitionVersion>('ticketing_definition_versions');
  const items = db.collection<CatalogueItem>('ticketing_items');
  const registry = db.collection('temple_registry');
  await Promise.all([
    definitions.createIndex({ id: 1 }, { unique: true }),
    definitions.createIndex({ stateScope: 1, code: 1 }, { unique: true, name: 'statewide_code' }),
    versions.createIndex({ definitionId: 1, version: 1 }, { unique: true }),
    items.createIndex({ institution: 1, definitionId: 1 }, { unique: true, name: 'one_instance_per_definition', partialFilterExpression: { definitionId: { $type: 'string' } } }),
    items.createIndex({ institution: 1, 'review.status': 1 }),
  ]);
  // Submissions recorded before submission binding: name the pending submission explicitly (its latest submit event). Idempotent.
  await items.updateMany({ 'review.status': 'submitted', 'review.submission': { $exists: false } }, [{ $set: { 'review.submission': {
    $let: { vars: { last: { $last: { $filter: { input: '$review.history', cond: { $eq: ['$$this.action', 'submit'] } } } } }, in: '$$last.eventId' },
  } } }]);
  const transaction = transactionRunner(db);
  const run = async <T>(body: (session: ClientSession) => Promise<T>): Promise<T> => {
    try { return await transaction(body); } catch (error) { if (error instanceof Stop) return error.result as T; throw error; }
  };
  // Same module fence as catalogue and tariff writes (see ticketing-mongo.ts).
  const fence = async (institution: string, kind: string, session: ClientSession) => {
    const open = await registry.updateOne({ id: institution, 'ticketing.state': { $in: [...writableStates] }, 'ticketing.kinds': kind }, { $inc: { writeFence: 1 } }, { session });
    if (!open.matchedCount) throw new Stop('closed' as const);
  };
  const hidden = { projection: { _id: 0 } };
  return {
    definitions: stateScope => definitions.find({ stateScope }, hidden).sort({ code: 1 }).toArray(),
    definition: id => definitions.findOne({ id }, hidden),
    versions: id => versions.find({ definitionId: id }, hidden).sort({ version: 1 }).toArray(),
    async record(event) { await evidence.append(event); },
    async publish(definition, event) {
      try {
        return await run(async session => {
          const logged = await evidence.append(event, session);
          const stored = { ...definition, eventId: logged.id };
          if (definition.version === 1) await definitions.insertOne({ ...stored }, { session, forceServerObjectId: true });
          else {
            const updated = await definitions.updateOne({ id: definition.id, version: definition.version - 1 }, { $set: stored }, { session });
            if (!updated.modifiedCount) throw new Stop('conflict' as const);
          }
          await versions.insertOne({ ...stored, definitionId: definition.id }, { session, forceServerObjectId: true });
          return 'saved' as const;
        });
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) return 'conflict';
        throw error;
      }
    },
    async withdraw(id, version, event) {
      return run(async session => {
        const updated = await definitions.updateOne({ id, version, status: 'published' }, { $set: { status: 'withdrawn' } }, { session });
        if (!updated.modifiedCount) throw new Stop('conflict' as const);
        await evidence.append(event, session);
        return 'saved' as const;
      });
    },
    async adopt(item, event) {
      try {
        return await run(async session => {
          await fence(item.institution, item.kind, session);
          await evidence.append(event, session);
          await items.insertOne({ ...item }, { session, forceServerObjectId: true });
          return 'saved' as const;
        });
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000 && String(error.message).includes('one_instance_per_definition')) return 'conflict';
        throw error;
      }
    },
    async review(item, from, to, entry, event, fenced, submission) {
      return run(async session => {
        // Read first so the transaction's snapshot predates any concurrent decision or resubmission (test hook point).
        await items.findOne({ id: item.id }, { session, projection: { _id: 1 } });
        await hooks.beforeReviewWrite?.();
        if (fenced) await fence(item.institution, item.kind, session);
        const logged = await evidence.append(event, session);
        // Items from before this slice have no review and read as 'unreviewed'.
        const fromFilter: Filter<CatalogueItem> = from.includes('unreviewed')
          ? { $or: [{ 'review.status': { $in: from as OfferingReview['status'][] } }, { review: { $exists: false }, source: { $ne: 'statewide' as const } }] }
          : { 'review.status': { $in: from as OfferingReview['status'][] } };
        // A decision applies only to the exact pending submission it names.
        const bound: Filter<CatalogueItem> = submission !== undefined ? { 'review.submission': submission } : {};
        const updated = await items.updateOne({ id: item.id, ...fromFilter, ...bound },
          [{ $set: { review: {
            status: to, history: { $concatArrays: [{ $ifNull: ['$review.history', []] }, [{ ...entry, eventId: logged.id }]] },
            submission: fenced ? logged.id : { $ifNull: ['$review.submission', '$$REMOVE'] },
          } } }], { session });
        if (!updated.modifiedCount) throw new Stop('conflict' as const);
        return 'saved' as const;
      });
    },
    // Local offerings awaiting a review decision, and offerings whose online-booking request has passed the EO and waits for the District Commissioner.
    submitted: templeIds => items.find({ institution: { $in: templeIds }, $or: [{ 'review.status': 'submitted' }, { 'pendingOnline.eo': { $exists: true } }, { 'pendingOnline.resume': true }, { 'pendingSankalpa.eo': { $exists: true } }] }, hidden).limit(500).toArray(),
  };
}

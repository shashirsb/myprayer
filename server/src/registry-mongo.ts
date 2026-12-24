import type { Account } from './access.ts';
import { officerAssignment } from './registry.ts';
import { MongoServerError } from 'mongodb';
import type { ClientSession, Db } from 'mongodb';
import { EvidenceContention, retryContended, transactionGate } from './evidence-mongo.ts';
import type { mongoEvidence } from './evidence-mongo.ts';
import { applyAmendment, itmsCodesOf, backfillEvent, backfillRecord, codeSequence, legacyStates, migrationEvent, registryCodeFor } from './registry.ts';
import type { BackfillSource, ExternalId, IssuedDocument, RegistryChange, RegistryStore, TempleRecord } from './registry.ts';

const hidden = { projection: { _id: 0, writeFence: 0 } };
const scoped = (scope: { stateScope: string; jurisdiction?: string }) => ({ stateScope: scope.stateScope, ...(scope.jurisdiction ? { jurisdiction: scope.jurisdiction } : {}) });
type Evidence = Awaited<ReturnType<typeof mongoEvidence>>;
// Restart the whole transaction with a fresh snapshot when the evidence chain head moved.
export function transactionRunner(db: Db) {
  return async <T>(run: (session: ClientSession) => Promise<T>): Promise<T> => {
    return retryContended(() => transactionGate(() => db.client.withSession(session => session.withTransaction(() => run(session)))), error => error instanceof EvidenceContention);
  };
}
class Abort<T> extends Error { result: T; constructor(result: T) { super('abort'); this.result = result; } }

export async function mongoRegistry(db: Db, evidence: Evidence): Promise<RegistryStore & { backfill(at?: Date): Promise<string[]>; migrate(at?: Date): Promise<string[]> }> {
  const temples = db.collection<TempleRecord>('temple_registry');
  const changes = db.collection<RegistryChange>('temple_registry_changes');
  const accounts = db.collection<Account>('staff_accounts');
  const incumbent = (institution: string, role = 'executive-officer') => ({ enabled: true, assignments: { $elemMatch: { institution, role, revoked: { $ne: true }, delegation: { $exists: false } } } });
  const documents = db.collection<IssuedDocument>('registry_documents');
  const counters = db.collection<{ _id: string; seq: number }>('temple_registry_counters');
  // Records written before itmsCodes existed: derive it from their external IDs so the unique index covers them.
  for (const t of await temples.find({ itmsCodes: { $exists: false }, 'externalIds.scheme': { $regex: '^Karnataka_HRCE_ITMS' } }).toArray()) {
    await temples.updateOne({ id: t.id }, { $set: { itmsCodes: itmsCodesOf(t.externalIds) } });
  }
  await Promise.all([
    documents.createIndex({ reference: 1 }, { unique: true, name: 'document_reference' }),
    temples.createIndex({ itmsCodes: 1 }, { unique: true, name: 'itms_codes', partialFilterExpression: { itmsCodes: { $type: 'string' } } }),
    temples.createIndex({ id: 1 }, { unique: true, name: 'stable_temple_id' }),
    temples.createIndex({ registryCode: 1 }, { unique: true, name: 'public_registry_code', partialFilterExpression: { registryCode: { $type: 'string' } } }),
    temples.createIndex({ 'externalIds.scheme': 1, 'externalIds.value': 1 }, { unique: true, name: 'external_ids', partialFilterExpression: { 'externalIds.value': { $exists: true } } }),
    temples.createIndex({ stateScope: 1, jurisdiction: 1, name: 1 }),
    changes.createIndex({ id: 1 }, { unique: true }),
    changes.createIndex({ templeId: 1, proposedAt: -1 }),
    changes.createIndex({ templeId: 1 }, { unique: true, name: 'one_pending_change_per_temple', partialFilterExpression: { status: 'pending' } }),
  ]);
  const transaction = transactionRunner(db);
  const duplicate = (error: unknown, index: string) => error instanceof MongoServerError && error.code === 11000 && String(error.message).includes(index);
  // Abort and return a result without writing anything (withTransaction aborts on a thrown error).
  const guarded = async <T>(run: (session: ClientSession) => Promise<T>): Promise<T> => {
    try { return await transaction(run); } catch (error) { if (error instanceof Abort) return error.result as T; throw error; }
  };
  const allocate = async (stateScope: string, session?: ClientSession) => {
    const next = await counters.findOneAndUpdate({ _id: stateScope }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
    return registryCodeFor(stateScope, next!.seq);
  };
  // Counters never fall behind codes already issued (fixtures, earlier migrations).
  const alignCounters = async () => {
    const issued = await temples.find({ registryCode: { $type: 'string' } }, { projection: { _id: 0, stateScope: 1, registryCode: 1 } }).toArray();
    const max = new Map<string, number>();
    for (const t of issued) max.set(t.stateScope, Math.max(max.get(t.stateScope) ?? 0, codeSequence(t.registryCode)));
    for (const [stateScope, seq] of max) await counters.updateOne({ _id: stateScope }, { $max: { seq } }, { upsert: true });
  };
  const closeActivation = async (change: RegistryChange, at: string, session: ClientSession) => {
    if (change.kind !== 'activation') return;
    const reverted = await temples.updateOne({ id: change.templeId, version: change.baseVersion, 'ticketing.state': 'awaiting_approval' },
      { $set: { 'ticketing.state': 'configuring', updatedAt: at, lastChangeId: change.id }, $inc: { version: 1 } }, { session });
    if (!reverted.modifiedCount) throw new Abort('stale' as const);
  };

  return {
    eligibleOfficer: async (personId, institution, role, replacing) => !!await accounts.countDocuments({ personId, enabled: true }, { limit: 1 }) &&
      !await accounts.countDocuments({ ...incumbent(institution, role), ...(replacing ? { personId: { $ne: replacing } } : {}) }, { limit: 1 }),
    temple: id => temples.findOne({ id }, hidden),
    byCode: code => temples.findOne({ registryCode: code }, hidden),
    list: scope => temples.find(scoped(scope), hidden).sort({ name: 1, id: 1 }).limit(500).toArray(),
    jurisdictions: async stateScope => (await temples.distinct('jurisdiction', { stateScope })).sort(),
    async issueDocument(doc) { await documents.updateOne({ reference: doc.reference }, { $setOnInsert: doc }, { upsert: true }); },
    document: reference => documents.findOne({ reference }, { projection: { _id: 0 } }),
    byItms: code => temples.findOne({ itmsCodes: code }, hidden),
    externalIdTaken: async (id: ExternalId) => !!await temples.countDocuments({ externalIds: { $elemMatch: id } }, { limit: 1 }),
    change: id => changes.findOne({ id }, { projection: { _id: 0 } }),
    // Newest first; the insertion-ordered _id breaks ties between changes proposed in the same millisecond.
    changes: templeId => changes.find({ templeId }, { projection: { _id: 0 } }).sort({ proposedAt: -1, _id: -1 }).limit(50).toArray(),
    pending: scope => changes.find({ ...scoped(scope), status: 'pending' }, { projection: { _id: 0 } }).sort({ proposedAt: 1 }).limit(200).toArray(),
    async record(event) { await evidence.append(event); },
    async propose(change, event) {
      try {
        return await guarded(async session => {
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
        return await guarded(async session => {
          const decided = await changes.updateOne({ id: change.id, status: 'pending' }, { $set: { status: 'approved', decision } }, { session });
          if (!decided.modifiedCount) throw new Abort('conflict' as const);
          if (change.kind === 'onboard') {
            const record: TempleRecord = {
              id: change.templeId, registryCode: await allocate(change.stateScope, session), externalIds: change.proposed.externalIds ?? [],
              ...(itmsCodesOf(change.proposed.externalIds).length ? { itmsCodes: itmsCodesOf(change.proposed.externalIds) } : {}),
              ...change.proposed.profile, name: change.proposed.name!, jurisdiction: change.jurisdiction, stateScope: change.stateScope, status: 'active',
              ticketing: change.proposed.ticketing, version: 1, createdAt: at, updatedAt: at, origin: 'onboarding', lastChangeId: change.id,
            };
            await temples.insertOne(record, { session, forceServerObjectId: true });
          } else if (change.kind === 'amendment') {
            const current = await temples.findOne({ id: change.templeId, version: change.baseVersion }, { session });
            if (!current) throw new Abort('stale' as const);
            const { _id: _keep, ...next } = applyAmendment(current, change, decision, at) as TempleRecord & { _id?: unknown };
            await temples.replaceOne({ id: change.templeId, version: change.baseVersion }, next, { session });
          } else if (change.kind === 'officer' || change.kind === 'administrator') {
            const administrator = change.kind === 'administrator';
            const field = administrator ? 'tariffAdministrator' : 'firstOfficer';
            const personId = change.proposed.nominee;
            const outgoing = administrator ? undefined : change.proposed.replaces;
            const role = administrator ? 'appointed-administrator' : 'executive-officer';
            if (!personId || await accounts.countDocuments({ ...incumbent(change.templeId, role), ...(outgoing ? { personId: { $ne: outgoing } } : {}) }, { session, limit: 1 })) throw new Abort('stale' as const);
            const updated = outgoing
              ? await temples.updateOne({ id: change.templeId, version: change.baseVersion, firstOfficer: outgoing },
                { $set: { firstOfficer: personId, updatedAt: at, lastChangeId: change.id }, $push: { formerOfficers: { personId: outgoing, endedAt: at, changeId: change.id } }, $inc: { version: 1 } }, { session })
              : await temples.updateOne({ id: change.templeId, version: change.baseVersion, [field]: { $exists: false } },
                { $set: { [field]: personId, updatedAt: at, lastChangeId: change.id }, $inc: { version: 1 } }, { session });
            if (!updated.modifiedCount) throw new Abort('stale' as const);
            // The outgoing officer's executive-officer seat here ends and their open sessions end with it; nothing else of theirs is touched.
            if (outgoing) await accounts.updateOne({ personId: outgoing }, { $set: { 'assignments.$[a].revoked': true }, $inc: { sessionEpoch: 1 } },
              { session, arrayFilters: [{ 'a.institution': change.templeId, 'a.role': 'executive-officer', 'a.revoked': { $ne: true } }] });
            // What the outgoing officer handed over (acting seats, expired or not) goes with them: the new officer decides what to hand over.
            if (outgoing) await accounts.updateMany({ 'assignments.delegation.fromPersonId': outgoing }, { $set: { 'assignments.$[a].revoked': true }, $inc: { sessionEpoch: 1 } },
              { session, arrayFilters: [{ 'a.institution': change.templeId, 'a.delegation.fromPersonId': outgoing, 'a.revoked': { $ne: true } }] });
            const granted = await accounts.updateOne({ personId, enabled: true }, { $push: { assignments: officerAssignment({ ...change, decision }, at) } }, { session });
            if (!granted.modifiedCount) throw new Abort('stale' as const);
          } else {
            const filter = { id: change.templeId, version: change.baseVersion, ...(change.kind === 'activation' ? { 'ticketing.state': 'awaiting_approval' as const } : {}) };
            const applied = await temples.updateOne(filter,
              { $set: { ticketing: change.proposed.ticketing, updatedAt: at, lastChangeId: change.id }, $inc: { version: 1 } }, { session });
            if (!applied.modifiedCount) throw new Abort('stale' as const);
          }
          await evidence.append(event, session);
          return 'saved' as const;
        });
      } catch (error) {
        if (duplicate(error, 'stable_temple_id') || duplicate(error, 'external_ids') || duplicate(error, 'itms_codes')) return 'taken';
        throw error;
      }
    },
    async close(change, decision, event, at) {
      return guarded(async session => {
        const closed = await changes.updateOne({ id: change.id, status: 'pending' }, { $set: { status: decision.outcome, decision } }, { session });
        if (!closed.modifiedCount) throw new Abort('conflict' as const);
        await closeActivation(change, at, session);
        await evidence.append(event, session);
        return 'saved' as const;
      });
    },
    async step(step, event) {
      try {
        return await guarded(async session => {
          const applied = await temples.updateOne({ id: step.templeId, version: step.baseVersion },
            { $set: { ticketing: step.ticketing, updatedAt: step.at }, $inc: { version: 1 } }, { session });
          if (!applied.modifiedCount) throw new Abort('stale' as const);
          const logged = await evidence.append(event, session);
          if (step.submit) await changes.insertOne({ ...step.submit, proposalEventId: logged.id }, { session, forceServerObjectId: true });
          return 'saved' as const;
        });
      } catch (error) {
        if (duplicate(error, 'one_pending_change_per_temple')) return 'conflict';
        throw error;
      }
    },

    // Records written before this version: map the earlier state names and allocate missing public registry codes. Idempotent.
    async migrate(at = new Date()) {
      await alignCounters();
      const changed: string[] = [];
      const old = await temples.find({ $or: [{ 'ticketing.state': { $in: Object.keys(legacyStates) } }, { registryCode: { $exists: false } }] }, { projection: { _id: 0 } })
        .sort({ id: 1 }).toArray();
      for (const record of old) {
        await transaction(async session => {
          const current = await temples.findOne({ id: record.id }, { session });
          if (!current) return;
          const state = legacyStates[current.ticketing.state] ?? current.ticketing.state;
          const registryCode = current.registryCode ?? await allocate(current.stateScope, session);
          if (state === current.ticketing.state && registryCode === current.registryCode) return;
          await temples.updateOne({ id: record.id }, { $set: { 'ticketing.state': state, registryCode, externalIds: current.externalIds ?? [] } }, { session });
          await evidence.append(migrationEvent(record.id, current.jurisdiction, { state: current.ticketing.state, registryCode: current.registryCode },
            { state, registryCode }, new Date(at)), session);
          changed.push(record.id);
        });
      }
      return changed;
    },
    // Compatibility backfill (see registry.ts). Sources: seeded oversight summaries and institutions that already hold catalogue items.
    async backfill(at = new Date()) {
      await alignCounters();
      const summaries = await db.collection('ministry_temple_summary')
        .find({}, { projection: { _id: 0, id: 1, institution: 1, name: 1, jurisdiction: 1, stateScope: 1, governmentCode: 1 } }).toArray();
      const withCatalogue = new Map<string, string | undefined>();
      for (const item of await db.collection('ticketing_items').find({}, { projection: { _id: 0, institution: 1, jurisdiction: 1 } }).toArray()) {
        withCatalogue.set(String(item.institution), item.jurisdiction ? String(item.jurisdiction) : undefined);
      }
      const sources = new Map<string, BackfillSource>();
      for (const s of summaries) {
        if (typeof s.institution !== 'string') continue;
        // Existing codes are preserved as external identifiers, never as the internal ID or the public registry code.
        const externalIds: ExternalId[] = [
          ...(typeof s.id === 'string' ? [{ scheme: 'oversight-summary', value: s.id }] : []),
          ...(typeof s.governmentCode === 'string' && s.governmentCode ? [{ scheme: 'government', value: s.governmentCode }] : []),
        ];
        sources.set(s.institution, { id: s.institution, name: String(s.name ?? s.institution), jurisdiction: String(s.jurisdiction ?? 'unassigned'),
          stateScope: String(s.stateScope ?? 'unscoped'), hasCatalogue: withCatalogue.has(s.institution), externalIds });
      }
      for (const [institution, jurisdiction] of withCatalogue) {
        if (!sources.has(institution)) sources.set(institution, { id: institution, name: institution, jurisdiction: jurisdiction ?? 'unassigned', stateScope: 'unscoped', hasCatalogue: true, externalIds: [] });
      }
      const inserted: string[] = [];
      for (const source of [...sources.values()].sort((a, b) => a.id.localeCompare(b.id))) {
        if (await temples.countDocuments({ id: source.id }, { limit: 1 })) continue;
        const now = new Date(at);
        try {
          await transaction(async session => {
            const record = backfillRecord(source, now.toISOString(), await allocate(source.stateScope, session));
            await temples.insertOne(record, { session, forceServerObjectId: true });
            await evidence.append(backfillEvent(record, now), session);
          });
          inserted.push(source.id);
        } catch (error) {
          if (!duplicate(error, 'stable_temple_id')) throw error;
        }
      }
      return inserted;
    },
  };
}

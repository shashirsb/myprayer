import { MongoServerError } from 'mongodb';
import type { Db } from 'mongodb';
import type { Account, Attempt, Audit, RosterRequest, Session, Store, Transfer } from './access.ts';

const sameSeat = (a: { role: string; institution: string; station?: string; workOrderId?: string; caseId?: string }) => ({ assignments: { $not: { $elemMatch: { role: a.role, institution: a.institution, station: a.station ?? { $exists: false }, workOrderId: a.workOrderId ?? { $exists: false }, caseId: a.caseId ?? { $exists: false }, revoked: { $ne: true }, delegation: { $exists: false }, $or: [{ validUntil: { $exists: false } }, { validUntil: { $gt: new Date() } }] } } } });
export async function mongoStore(db: Db): Promise<Store> {
  const accounts = db.collection<Account>('staff_accounts');
  const attempts = db.collection<Attempt & { consumedAt?: Date }>('staff_sign_in_attempts');
  const sessions = db.collection<Session>('staff_sessions');
  const events = db.collection<Audit>('staff_access_events');
  const requests = db.collection<RosterRequest>('staff_roster_requests');
  const transfers = db.collection<Transfer>('staff_transfers');
  await Promise.all([
    accounts.createIndex({ id: 1 }, { unique: true }),
    attempts.createIndex({ key: 1 }, { unique: true }),
    attempts.createIndex({ primaryReceipt: 1 }, { unique: true }),
    attempts.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    sessions.createIndex({ key: 1 }, { unique: true }),
    sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    events.createIndex({ attemptId: 1, at: 1 }),
    requests.createIndex({ id: 1 }, { unique: true }),
    requests.createIndex({ key: 1 }, { unique: true }),
    transfers.createIndex({ id: 1 }, { unique: true }),
    transfers.createIndex({ fromInstitution: 1 }), transfers.createIndex({ toInstitution: 1 }),
    // one open transfer per person, even if two offers arrive at the same moment
    transfers.createIndex({ accountId: 1 }, { unique: true, partialFilterExpression: { state: { $in: ['offered', 'accepting'] } } }),
    accounts.createIndex({ homeInstitution: 1 }, { sparse: true }),
    requests.createIndex({ jurisdiction: 1, ministryReview: 1 }, { sparse: true }),
  ]);
  return {
    transfers: {
      async insert(t) { try { await transfers.insertOne({ ...t }); return true; } catch (error) { if (error instanceof MongoServerError && error.code === 11000) return false; throw error; } },
      get: id => transfers.findOne({ id }),
      at: institution => transfers.find({ $or: [{ fromInstitution: institution }, { toInstitution: institution }] }).sort({ offeredAt: -1 }).limit(100).toArray(),
      open: accountId => transfers.findOne({ accountId, state: { $in: ['offered', 'accepting'] } }),
      move: (id, from, patch) => transfers.findOneAndUpdate({ id, state: { $in: from } }, { $set: patch }, { returnDocument: 'after' }),
    },
    account: id => accounts.findOne({ id }),
    async newAttempt(attempt) {
      try {
        await attempts.insertOne(attempt);
        return true;
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) return false;
        throw error;
      }
    },
    consumeAttempt: (key, now) => attempts.findOneAndUpdate(
      { key, expiresAt: { $gt: now }, consumedAt: { $exists: false } }, { $set: { consumedAt: now } },
    ),
    async newSession(session) { await sessions.insertOne(session); },
    session: (key, now) => sessions.findOne({ key, expiresAt: { $gt: now } }),
    async rotateSession(oldKey, session, now) {
      const result = await sessions.updateOne(
        { key: oldKey, expiresAt: { $gt: now } }, { $set: { key: session.key, assignmentId: session.assignmentId } },
      );
      return result.modifiedCount === 1;
    },
    async deleteSession(key) { await sessions.deleteOne({ key }); },
    async endSessions(accountId) { return (await accounts.updateOne({ id: accountId }, { $inc: { sessionEpoch: 1 } })).modifiedCount === 1; },
    // Idempotent by assignment id: a retry after a crash finds it already there and reports success without a duplicate.
    async addAssignment(accountId, assignment) {
      const added = await accounts.updateOne({ id: accountId, 'assignments.id': { $ne: assignment.id }, ...(assignment.delegation ? {} : sameSeat(assignment)) }, { $push: { assignments: assignment } });
      return added.modifiedCount === 1 || (await accounts.countDocuments({ id: accountId, 'assignments.id': assignment.id })) === 1;
    },
    async touchSession(key, at) { await sessions.updateOne({ key }, { $set: { lastSeen: at } }); },
    async expireSession(key) { return (await sessions.deleteOne({ key })).deletedCount === 1; },
    async expiredUnrecorded(now) {
      return accounts.find({ assignments: { $elemMatch: { revoked: { $ne: true }, expiryRecorded: { $ne: true }, $or: [{ validUntil: { $lte: now } }, { 'contract.endsOn': { $lte: now } }] } } }).limit(500).toArray();
    },
    async markExpiryRecorded(accountId, assignmentId, recorded) {
      const result = await accounts.updateOne({ id: accountId, assignments: { $elemMatch: { id: assignmentId, expiryRecorded: recorded ? { $ne: true } : true } } },
        { $set: { 'assignments.$[a].expiryRecorded': recorded } }, { arrayFilters: [{ 'a.id': assignmentId }] });
      return result.modifiedCount === 1;
    },
    async putRequest(request) {
      try { await requests.insertOne({ ...request }); return request; }
      catch (error) { if (error instanceof MongoServerError && error.code === 11000) { const existing = await requests.findOne({ key: request.key }); if (existing) return existing; } throw error; }
    },
    request: id => requests.findOne({ id }),
    async approveAndGrant(request, granted, actor) {
      // A competing rejection must never leave a usable assignment behind.
      return db.client.withSession(session => session.withTransaction(async () => {
        const moved = await requests.findOneAndUpdate({id:request.id,state:request.state},
          {$set:{state:'approved',approvedBy:actor,assignmentId:granted.id}}, {session,returnDocument:'after'});
        if (!moved) return null;
        const result = await accounts.updateOne({id:request.subjectAccountId,personId:request.subjectPersonId,enabled:true,
          'assignments.id':{$ne:granted.id},...sameSeat(granted)}, {$push:{assignments:granted}}, {session});
        if (!result.modifiedCount) throw Error('Roster target changed');
        return moved;
      }));
    },
    async moveRequest(id, from, patch) { return requests.findOneAndUpdate({ id, state: { $in: from } }, { $set: patch }, { returnDocument: 'after' }); },
    holders: (permission, _now) => accounts.find({ enabled: true, 'assignments.permissions': permission }).toArray(),
    requestsAt: institution => requests.find({ institution }).sort({ createdAt: -1 }).limit(200).toArray(),
    staffAt: institution => accounts.find({ 'assignments.institution': institution }).toArray(),
    async createAccount(account) {
      if (await accounts.countDocuments({ $or: [{ personId: account.personId }, { staffLogin: account.staffLogin }] }, { limit: 1 })) return false;
      try { await accounts.insertOne({ ...account }); return true; }
      catch (error) { if (error instanceof MongoServerError && error.code === 11000) return false; throw error; }
    },
    async setSuspension(accountId, suspension) { return (await accounts.updateOne({ id: accountId }, suspension ? { $set: { suspended: suspension } } : { $unset: { suspended: '' } })).matchedCount === 1; },
    async setSeatSuspension(accountId, assignmentId, suspension) {
      return (await accounts.updateOne({ id: accountId, 'assignments.id': assignmentId },
        suspension ? { $set: { 'assignments.$.suspended': suspension } } : { $unset: { 'assignments.$.suspended': '' } })).modifiedCount === 1;
    },
    async setEnrollment(accountId, enrollment) { return (await accounts.updateOne({ id: accountId, enrollment: null }, { $set: { enrollment } })).modifiedCount === 1; },
    async replaceEnrollment(accountId, enrollment) { return (await accounts.updateOne({ id: accountId }, { $set: { enrollment } })).matchedCount === 1; },
    recruitsAt: institution => accounts.find({ homeInstitution: institution }).limit(200).toArray(),
    firstHires: jurisdiction => requests.find({ jurisdiction, ministryReview: true, eoApprovedBy:{$exists:true} }).sort({ createdAt: -1 }).limit(200).toArray(),
    async revokeAssignment(accountId, assignmentId) {
      return (await accounts.updateOne({ id: accountId }, { $set: { 'assignments.$[a].revoked': true } }, { arrayFilters: [{ 'a.id': assignmentId }] })).modifiedCount === 1;
    },
    async markVerified(key, purpose, at) { return (await sessions.updateOne({ key }, { $set: { verified: { purpose, at } } })).modifiedCount === 1; },
    async audit(event) { await events.insertOne(event); },
  };
}

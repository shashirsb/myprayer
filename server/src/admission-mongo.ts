import { MongoServerError } from 'mongodb';
import type { ClientSession, Db } from 'mongodb';
import { AccessError } from './access.ts';
import type { Admission, AdmissionStore, AdmissionTx, GateException, Scan } from './admission.ts';
import type { mongoEvidence } from './evidence-mongo.ts';
import type { Ticket } from './printing.ts';
import { transactionRunner } from './registry-mongo.ts';

const hidden = { projection: { _id: 0 } };
// `beforeRedeem` is a test hook (replica-set race checks only): it runs inside a scan transaction after the ticket was read.
export async function mongoAdmission(db: Db, evidence: Awaited<ReturnType<typeof mongoEvidence>>, clock: () => Date = () => new Date(),
  hooks: { beforeRedeem?: () => Promise<void> } = {}): Promise<AdmissionStore> {
  const tickets = db.collection<Ticket & Partial<Admission> & { status?: 'refunded' }>('ticketing_tickets');
  const scans = db.collection<Scan>('admission_scans');
  const exceptions = db.collection<GateException>('admission_exceptions');
  await Promise.all([
    scans.createIndex({ scanId: 1 }, { unique: true, name: 'idempotent_scan' }),
    // Belt and braces next to the conditional write on the ticket: at most one admitted scan per ticket.
    scans.createIndex({ ticketId: 1 }, { unique: true, name: 'one_admission_per_ticket', partialFilterExpression: { outcome: 'admitted' } }),
    scans.createIndex({ institution: 1, deviceId: 1, seq: -1 }),
    scans.createIndex({ institution: 1, receivedAt: -1 }),
    exceptions.createIndex({ id: 1 }, { unique: true, name: 'exception_id' }),
    // At most one pending exception per ticket (an expired pending one is closed when the next request finds it).
    exceptions.createIndex({ ticketId: 1 }, { unique: true, name: 'one_pending_exception_per_ticket', partialFilterExpression: { status: 'pending' } }),
    exceptions.createIndex({ institution: 1, requestedAt: -1 }),
  ]);
  const transaction = transactionRunner(db);
  const tx = (session: ClientSession): AdmissionTx => ({
    now: () => clock(),
    scan: scanId => scans.findOne({ scanId }, { ...hidden, session }),
    async insertScan(scan) {
      try { await scans.insertOne({ ...scan }, { session, forceServerObjectId: true }); }
      catch (error) {
        // A concurrent request with the same scan ID won: report it as a reuse (the winner's result stands).
        if (error instanceof MongoServerError && error.code === 11000 && String(error.message).includes('idempotent_scan')) throw new AccessError(409, 'scan_in_progress');
        throw error;
      }
    },
    ticket: id => tickets.findOne({ id }, { ...hidden, session }),
    async redeem(ticketId, copy, copyId, admission) {
      await hooks.beforeRedeem?.();
      return (await tickets.updateOne({ id: ticketId, copy, copyId, admittedAt: { $exists: false }, status: { $ne: 'refunded' } }, { $set: admission }, { session })).modifiedCount === 1;
    },
    async lastSeq(institution, deviceId) {
      const last = await scans.find({ institution, deviceId, seq: { $exists: true } }, { session, projection: { seq: 1 } }).sort({ seq: -1 }).limit(1).toArray();
      return last[0]?.seq ?? 0;
    },
    async append(event) { await evidence.append(event, session); },
    exception: id => exceptions.findOne({ id }, { ...hidden, session }),
    async insertException(e) {
      // An expired pending request no longer blocks a new one.
      await exceptions.updateMany({ ticketId: e.ticketId, status: 'pending', expiresAt: { $lte: e.requestedAt } }, { $set: { status: 'expired' } }, { session });
      try { await exceptions.insertOne({ ...e }, { session, forceServerObjectId: true }); }
      catch (error) {
        if (error instanceof MongoServerError && error.code === 11000 && String(error.message).includes('one_pending_exception_per_ticket')) throw new AccessError(409, 'exception_pending');
        throw error;
      }
    },
    async updateException(id, from, patch) {
      const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
      return (await exceptions.updateOne({ id, status: from }, { $set: set }, { session })).modifiedCount === 1;
    },
  });
  return {
    transact: run => transaction(session => run(tx(session))),
    recent: (institution, limit) => scans.find({ institution }, hidden).sort({ receivedAt: -1 }).limit(limit).toArray(),
    pendingChecks: (institution,status)=>exceptions.find({institution,status:status as GateException['status'],'workflowCheck.state':'waiting'}).toArray(),
    markChecked: (r,check,event)=>transaction(async session=>{
      const result=await exceptions.updateOne({institution:r.institution,id:r.id,status:r.status as GateException['status'],
        'workflowCheck.id':check.id,'workflowCheck.state':'waiting'},{$set:{workflowCheck:check}},{session});
      if (!result.modifiedCount) return false;
      await evidence.append(event,session);
      return true;
    }),
    async record(event) { await evidence.append(event); },
    exceptions: (institution, limit) => exceptions.find({ institution }, hidden).sort({ requestedAt: -1 }).limit(limit).toArray(),
  };
}

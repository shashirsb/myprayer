import { MongoServerError } from 'mongodb';
import type { ClientSession, Db } from 'mongodb';
import type { Receipt } from './bookings.ts';
import type { mongoEvidence } from './evidence-mongo.ts';
import { PrintRefusal } from './printing.ts';
import type { ImageObject, PrintBatch, PrintJob, PrintStore, PrintTx, ReprintRequest, Ticket } from './printing.ts';
import { transactionRunner } from './registry-mongo.ts';

const hidden = { projection: { _id: 0 } };
// Test hooks (replica-set race checks only): `beforeClaim` runs inside a print transaction before the cap is claimed;
// `afterSupersede` runs inside an approval transaction after the ticket switched copies and before the transaction commits.
export async function mongoPrinting(db: Db, evidence: Awaited<ReturnType<typeof mongoEvidence>>, clock: () => Date = () => new Date(),
  hooks: { beforeClaim?: () => Promise<void>; afterSupersede?: () => Promise<void> } = {}): Promise<PrintStore> {
  const receipts = db.collection<Receipt & { originalsPrinted?: number }>('ticketing_receipts');
  const tickets = db.collection<Ticket>('ticketing_tickets');
  const batches = db.collection<PrintBatch>('ticketing_print_batches');
  const reprints = db.collection<ReprintRequest>('ticketing_reprints');
  const jobs = db.collection<PrintJob>('ticketing_print_jobs');
  // Receipt image objects: key and lifecycle state only (the bytes are in private object storage, src/object-store.ts).
  const imageObjects = db.collection<ImageObject>('ticketing_receipt_image_objects');
  await Promise.all([
    imageObjects.createIndex({ key: 1 }, { unique: true }),
    imageObjects.createIndex({ state: 1, createdAt: 1 }),
    receipts.createIndex({ 'image.key': 1 }, { sparse: true, name: 'receipt_image_key' }),
    tickets.createIndex({ id: 1 }, { unique: true }),
    tickets.createIndex({ institution: 1, number: 1 }, { unique: true, name: 'ticket_number' }),
    tickets.createIndex({ institution: 1, offeringId: 1, serial: 1 }, { unique: true, name: 'ticket_serial_per_offering',
      partialFilterExpression: { serial: { $exists: true } } }),
    tickets.createIndex({ receiptId: 1, index: 1 }, { unique: true, name: 'one_original_per_position' }),
    batches.createIndex({ id: 1 }, { unique: true }),
    batches.createIndex({ institution: 1, requestKey: 1 }, { unique: true, name: 'idempotent_print_batch' }),
    batches.createIndex({ receiptId: 1, at: 1 }),
    reprints.createIndex({ id: 1 }, { unique: true }),
    reprints.createIndex({ ticketId: 1 }, { unique: true, name: 'one_pending_reprint_per_ticket', partialFilterExpression: { status: 'pending' } }),
    reprints.createIndex({ institution: 1, status: 1, requestedAt: 1 }),
    jobs.createIndex({ id: 1 }, { unique: true }),
    jobs.createIndex({ receiptId: 1, createdAt: 1 }),
    // A reprint is dispatched once: at most one job per reprint request.
    jobs.createIndex({ reprintId: 1 }, { unique: true, name: 'one_job_per_reprint', partialFilterExpression: { kind: 'reprint' } }),
  ]);
  const transaction = transactionRunner(db);
  const duplicate = (error: unknown, index: string) => error instanceof MongoServerError && error.code === 11000 && String(error.message).includes(index);
  const tx = (session: ClientSession): PrintTx => ({
    now: () => clock(),
    receipt: id => receipts.findOne({ id }, { ...hidden, session }),
    batchByKey: (institution, requestKey) => batches.findOne({ institution, requestKey }, { ...hidden, session }),
    async claimOriginals(receiptId, count) {
      await hooks.beforeClaim?.();
      const after = await receipts.findOneAndUpdate(
        { id: receiptId, status: { $ne: 'refunded' }, $expr: { $lte: [{ $add: [{ $ifNull: ['$originalsPrinted', 0] }, count] }, '$quantity'] },
          $or: [{ imageRequired: { $ne: true } }, { image: { $exists: true } }] },
        { $inc: { originalsPrinted: count } }, { returnDocument: 'after', session, projection: { originalsPrinted: 1 } });
      return after ? after.originalsPrinted! : null;
    },
    async insertTickets(list) { await tickets.insertMany(list.map(t => ({ ...t })), { session, forceServerObjectId: true }); },
    async insertBatch(batch) {
      try { await batches.insertOne({ ...batch }, { session, forceServerObjectId: true }); }
      catch (error) { if (duplicate(error, 'idempotent_print_batch')) throw new PrintRefusal('request_in_progress', 409); throw error; }
    },
    ticket: id => tickets.findOne({ id }, { ...hidden, session }),
    reprint: id => reprints.findOne({ id }, { ...hidden, session }),
    async insertReprint(request) {
      if (await reprints.findOne({ ticketId: request.ticketId, status: 'pending' }, { session, projection: { _id: 1 } })) return 'pending_exists';
      try { await reprints.insertOne({ ...request }, { session, forceServerObjectId: true }); return 'saved'; }
      catch (error) { if (duplicate(error, 'one_pending_reprint_per_ticket')) throw new PrintRefusal('reprint_pending', 409); throw error; }
    },
    async setReprint(id, from, patch) {
      return (await reprints.updateOne({ id, status: from }, { $set: patch }, { session })).modifiedCount === 1;
    },
    async supersede(ticketId, fromCopy, next, qr) {
      const ok = (await tickets.updateOne({ id: ticketId, copy: fromCopy, admittedAt: { $exists: false } }, { $set: { copy: next.copy, copyId: next.copyId, qr }, $push: { copies: next } }, { session })).modifiedCount === 1;
      if (ok) await hooks.afterSupersede?.();
      return ok;
    },
    async claimReprintDispatch(id, at, jobId) {
      return (await reprints.updateOne({ id, status: 'approved', dispatched: false }, { $set: { dispatched: true, dispatchedAt: at, jobId } }, { session })).modifiedCount === 1;
    },
    async insertJob(job) { await jobs.insertOne({ ...job }, { session, forceServerObjectId: true }); },
    job: id => jobs.findOne({ id }, { ...hidden, session }),
    async setJob(id, from, patch, attempt) {
      return (await jobs.updateOne({ id, status: { $in: from } }, { $set: patch, $push: { attempts: attempt } }, { session })).modifiedCount === 1;
    },
    async append(event) { await evidence.append(event, session); },
    async attachImage(receiptId, expected, image) {
      const current = await receipts.findOne({ id: receiptId }, { session, projection: { _id: 0, image: 1, originalsPrinted: 1, status: 1 } });
      if (!current || current.status === 'refunded' || (current.originalsPrinted ?? 0) > 0) return { result: 'locked' };
      const at = clock().toISOString();
      const tracked = await imageObjects.updateOne({ key: image.key, state: 'pending' }, { $set: { state: 'referenced', updatedAt: at } }, { session });
      if (!tracked.modifiedCount) return { result: 'conflict' };
      const updated = await receipts.updateOne({ id: receiptId, status: { $ne: 'refunded' }, $and: [
        { $or: [{ originalsPrinted: { $exists: false } }, { originalsPrinted: 0 }] },
        expected ? { 'image.version': expected } : { image: { $exists: false } }] }, { $set: { image } }, { session });
      if (!updated.modifiedCount) throw new PrintRefusal('receipt_image_changed_meanwhile', 409);   // rolls the tracking update back
      const old = current.image?.key;
      if (old) await imageObjects.updateOne({ key: old }, { $set: { state: 'retired', updatedAt: at } }, { session });
      return { result: 'saved', ...(old ? { retired: old } : {}) };
    },
  });
  return {
    transact: run => transaction(session => run(tx(session))),
    receipt: id => receipts.findOne({ id }, hidden),
    async trackImageObject(object) { await imageObjects.insertOne({ ...object }, { forceServerObjectId: true }); },
    async claimImageObject(key, from, at, createdBefore) {
      return transaction(async session => {
        if (await receipts.findOne({ 'image.key': key }, { session, projection: { _id: 1 } })) return false;
        const filter = createdBefore ? { key, $or: [{ state: { $in: from.filter(x => x !== 'pending') } }, ...(from.includes('pending') ? [{ state: 'pending' as const, createdAt: { $lt: createdBefore } }] : [])] }
          : { key, state: { $in: from } };
        return (await imageObjects.updateOne(filter, { $set: { state: 'deleting', updatedAt: at } }, { session })).modifiedCount === 1;
      });
    },
    async forgetImageObject(key) { await imageObjects.deleteOne({ key, state: 'deleting' }); },
    sweepableImageObjects: (pendingBefore, limit) => imageObjects.find({ $or: [{ state: { $in: ['retired', 'deleting'] } }, { state: 'pending', createdAt: { $lt: pendingBefore } }] },
      hidden).limit(limit).toArray(),
    imageObject: key => imageObjects.findOne({ key }, hidden),
    ticket: id => tickets.findOne({ id }, hidden),
    tickets: receiptId => tickets.find({ receiptId }, hidden).sort({ index: 1 }).toArray(),
    batch: id => batches.findOne({ id }, hidden),
    batches: receiptId => batches.find({ receiptId }, hidden).sort({ at: 1 }).toArray(),
    reprint: id => reprints.findOne({ id }, hidden),
    reprints: filter => reprints.find(Object.fromEntries(Object.entries(filter).filter(([, v]) => v !== undefined)), hidden).sort({ requestedAt: 1 }).limit(500).toArray(),
    job: id => jobs.findOne({ id }, hidden),
    jobs: receiptId => jobs.find({ receiptId }, hidden).sort({ createdAt: 1 }).toArray(),
    pendingChecks: (institution,status)=>reprints.find({institution,status:status as ReprintRequest['status'],'workflowCheck.state':'waiting'}).toArray(),
    markChecked: (r,check,event)=>transaction(async session=>{
      const result=await reprints.updateOne({institution:r.institution,id:r.id,status:r.status as ReprintRequest['status'],
        'workflowCheck.id':check.id,'workflowCheck.state':'waiting'},{$set:{workflowCheck:check}},{session});
      if (!result.modifiedCount) return false;
      await evidence.append(event,session);
      return true;
    }),
    async record(event) { await evidence.append(event); },
  };
}

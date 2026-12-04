import { MongoServerError } from 'mongodb';
import type { ClientSession, Db } from 'mongodb';
import type { Receipt } from './bookings.ts';
import type { mongoEvidence } from './evidence-mongo.ts';
import { PrintRefusal } from './printing.ts';
import type { PrintBatch, PrintStore, PrintTx, ReprintRequest, Ticket } from './printing.ts';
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
  await Promise.all([
    tickets.createIndex({ id: 1 }, { unique: true }),
    tickets.createIndex({ institution: 1, number: 1 }, { unique: true, name: 'ticket_number' }),
    tickets.createIndex({ receiptId: 1, index: 1 }, { unique: true, name: 'one_original_per_position' }),
    batches.createIndex({ id: 1 }, { unique: true }),
    batches.createIndex({ institution: 1, requestKey: 1 }, { unique: true, name: 'idempotent_print_batch' }),
    batches.createIndex({ receiptId: 1, at: 1 }),
    reprints.createIndex({ id: 1 }, { unique: true }),
    reprints.createIndex({ ticketId: 1 }, { unique: true, name: 'one_pending_reprint_per_ticket', partialFilterExpression: { status: 'pending' } }),
    reprints.createIndex({ institution: 1, status: 1, requestedAt: 1 }),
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
        { id: receiptId, $expr: { $lte: [{ $add: [{ $ifNull: ['$originalsPrinted', 0] }, count] }, '$quantity'] } },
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
      const ok = (await tickets.updateOne({ id: ticketId, copy: fromCopy }, { $set: { copy: next.copy, copyId: next.copyId, qr }, $push: { copies: next } }, { session })).modifiedCount === 1;
      if (ok) await hooks.afterSupersede?.();
      return ok;
    },
    async claimRender(kind, id, at, by) {
      const collection = (kind === 'batch' ? batches : reprints) as typeof batches;
      return (await collection.updateOne({ id, rendered: false }, { $set: { rendered: true, renderedAt: at, renderedBy: by } }, { session })).modifiedCount === 1;
    },
    batch: id => batches.findOne({ id }, { ...hidden, session }),
    async append(event) { await evidence.append(event, session); },
  });
  return {
    transact: run => transaction(session => run(tx(session))),
    receipt: id => receipts.findOne({ id }, hidden),
    ticket: id => tickets.findOne({ id }, hidden),
    tickets: receiptId => tickets.find({ receiptId }, hidden).sort({ index: 1 }).toArray(),
    batch: id => batches.findOne({ id }, hidden),
    batches: receiptId => batches.find({ receiptId }, hidden).sort({ at: 1 }).toArray(),
    reprint: id => reprints.findOne({ id }, hidden),
    reprints: filter => reprints.find(Object.fromEntries(Object.entries(filter).filter(([, v]) => v !== undefined)), hidden).sort({ requestedAt: 1 }).limit(500).toArray(),
    async record(event) { await evidence.append(event); },
  };
}

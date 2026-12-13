import { MongoServerError } from 'mongodb';
import type { ClientSession, Db, UpdateFilter } from 'mongodb';
import type { Order, PaymentEvent, Receipt } from './bookings.ts';
import type { mongoEvidence } from './evidence-mongo.ts';
import type { Ticket } from './printing.ts';
import type { Refund, RefundStore, RefundTx } from './refunds.ts';
import { transactionRunner } from './registry-mongo.ts';
import type { LedgerEntry } from './settlement.ts';
import type { Slot } from './slots.ts';

const hidden = { projection: { _id: 0 } };
// `beforeRevoke` is a test hook (replica-set race checks only): it runs inside an approval transaction after the tickets were read.
export async function mongoRefunds(db: Db, evidence: Awaited<ReturnType<typeof mongoEvidence>>, clock: () => Date = () => new Date(),
  hooks: { beforeRevoke?: () => Promise<void> } = {}): Promise<RefundStore> {
  const refunds = db.collection<Refund>('ticketing_refunds');
  const orders = db.collection<Order>('ticketing_orders');
  const receipts = db.collection<Receipt>('ticketing_receipts');
  const tickets = db.collection<Ticket & { admittedAt?: string; status?: 'refunded' }>('ticketing_tickets');
  const slots = db.collection<Slot>('ticketing_slots');
  const ledger = db.collection<LedgerEntry>('settlement_ledger');
  const events = db.collection<PaymentEvent>('payment_events');
  await Promise.all([
    refunds.createIndex({ id: 1 }, { unique: true }),
    // At most one open refund (pending, processing or failed) per order.
    refunds.createIndex({ orderId: 1 }, { unique: true, name: 'one_open_refund_per_order', partialFilterExpression: { open: true } }),
    refunds.createIndex({ institution: 1, requestedAt: -1 }),
  ]);
  const transaction = transactionRunner(db);
  const tx = (session: ClientSession): RefundTx => ({
    now: () => clock(),
    order: id => orders.findOne({ id }, { ...hidden, session }),
    refund: id => refunds.findOne({ id }, { ...hidden, session }),
    async insertRefund(refund) {
      if (await refunds.findOne({ orderId: refund.orderId, open: true }, { session, projection: { _id: 1 } })) return 'open_exists';
      try { await refunds.insertOne({ ...refund }, { session, forceServerObjectId: true }); return 'saved'; }
      catch (error) { if (error instanceof MongoServerError && error.code === 11000) return 'open_exists'; throw error; }
    },
    async setRefund(id, from, patch, attempt, close) {
      const update = { $set: patch, ...(attempt ? { $push: { attempts: attempt } } : {}), ...(close ? { $unset: { open: '' } } : {}) } as UpdateFilter<Refund>;
      return (await refunds.updateOne({ id, status: { $in: from } }, update, { session })).modifiedCount === 1;
    },
    tickets: receiptId => tickets.find({ receiptId }, { ...hidden, session }).toArray(),
    async revokeTickets(receiptId, at) {
      await hooks.beforeRevoke?.();
      return (await tickets.updateMany({ receiptId, admittedAt: { $exists: false }, status: { $ne: 'refunded' } }, { $set: { status: 'refunded', refundedAt: at } }, { session })).modifiedCount;
    },
    async revokeReceipt(receiptId, at) {
      return (await receipts.updateOne({ id: receiptId, status: { $ne: 'refunded' } }, { $set: { status: 'refunded', refundedAt: at } }, { session })).modifiedCount === 1;
    },
    async releaseCapacity(slotId, quantity) {
      return (await slots.updateOne({ id: slotId, booked: { $gte: quantity } }, { $inc: { booked: -quantity } }, { session })).modifiedCount === 1;
    },
    async setOrder(id, from, patch) {
      return (await orders.updateOne({ id, status: { $in: from } }, { $set: patch }, { session })).modifiedCount === 1;
    },
    async insertLedger(entry) { await ledger.insertOne({ ...entry }, { session, forceServerObjectId: true }); },
    async append(event) { await evidence.append(event, session); },
  });
  return {
    transact: run => transaction(session => run(tx(session))),
    order: id => orders.findOne({ id }, hidden),
    receipt: id => receipts.findOne({ id }, hidden),
    refund: id => refunds.findOne({ id }, hidden),
    refunds: filter => refunds.find(Object.fromEntries(Object.entries(filter).filter(([, v]) => v !== undefined)), hidden).sort({ requestedAt: 1 }).limit(500).toArray(),
    ledger: (institution, fromDay, toDay) => ledger.find({ institution, businessDay: { $gte: fromDay, $lte: toDay } }, hidden).sort({ at: 1 }).toArray(),
    capturedEvents: institution => events.find({ institution, status: 'captured', outcome: { $in: ['booked', 'late_unfulfilled'] } }, hidden).toArray(),
    unfulfilledOrders: institution => orders.find({ institution, $or: [{ status: 'captured_unfulfilled' }, { status: { $in: ['refunding', 'refunded'] }, bookingId: { $exists: false } }] }, hidden).toArray(),
    pendingChecks: (institution,status)=>refunds.find({institution,status:status as Refund['status'],'workflowCheck.state':'waiting'}).toArray(),
    markChecked: (r,check,event)=>transaction(async session=>{
      const result=await refunds.updateOne({institution:r.institution,id:r.id,status:r.status as Refund['status'],
        'workflowCheck.id':check.id,'workflowCheck.state':'waiting'},{$set:{workflowCheck:check}},{session});
      if (!result.modifiedCount) return false;
      await evidence.append(event,session);
      return true;
    }),
    async record(event) { await evidence.append(event); },
  };
}

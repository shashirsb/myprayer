import { Long, MongoServerError } from 'mongodb';
import type { ClientSession, Db, UpdateFilter } from 'mongodb';
import type { Booking, BookingStore, BookingTx, Order, PaymentEvent, Receipt } from './bookings.ts';
import type { mongoEvidence } from './evidence-mongo.ts';
import { transactionRunner } from './registry-mongo.ts';
import type { Hold, Slot } from './slots.ts';
import type { LedgerEntry } from './settlement.ts';

const hidden = { projection: { _id: 0 } };
// `beforeConvert` is a test hook (replica-set race checks only): it runs inside a callback transaction after the hold was read.
export async function mongoBookings(db: Db, evidence: Awaited<ReturnType<typeof mongoEvidence>>, clock: () => Date = () => new Date(),
  hooks: { beforeConvert?: () => Promise<void> } = {}): Promise<BookingStore> {
  const orders = db.collection<Order>('ticketing_orders');
  const events = db.collection<PaymentEvent>('payment_events');
  const bookings = db.collection<Booking>('ticketing_bookings');
  const receipts = db.collection<Receipt>('ticketing_receipts');
  const counters = db.collection<{ _id: string; seq: number }>('ticketing_receipt_counters');
  const ticketCounters = db.collection<{ _id: { institution: string; offeringId: string }; code: string; last: Long }>('ticketing_offering_counters');
  const holds = db.collection<Hold>('ticketing_holds');
  const slots = db.collection<Slot>('ticketing_slots');
  const registry = db.collection('temple_registry');
  const definitions = db.collection('ticketing_definitions');
  const ledger = db.collection<LedgerEntry>('settlement_ledger');
  await Promise.all([
    orders.createIndex({ id: 1 }, { unique: true }),
    orders.createIndex({ holdId: 1 }, { unique: true, name: 'one_order_per_hold' }),
    orders.createIndex({ slotId: 1 }),
    orders.createIndex({ institution:1, counter:1, createdBy:1, status:1, createdAt:-1 }),
    events.createIndex({ eventId: 1 }, { unique: true, name: 'idempotent_payment_event' }),
    events.createIndex({ orderId: 1, receivedAt: 1 }),
    bookings.createIndex({ id: 1 }, { unique: true }),
    bookings.createIndex({ holdId: 1 }, { unique: true, name: 'one_booking_per_hold' }),
    bookings.createIndex({ orderId: 1 }, { unique: true, name: 'one_booking_per_order' }),
    receipts.createIndex({ id: 1 }, { unique: true }),
    receipts.createIndex({ bookingId: 1 }, { unique: true, name: 'one_receipt_per_booking' }),
    receipts.createIndex({ institution: 1, series: 1, seq: 1 }, { unique: true, name: 'receipt_number_per_series' }),
    receipts.createIndex({ institution: 1, number: 1 }, { unique: true, name: 'receipt_number' }),
    receipts.createIndex({ institution: 1, issuedAt: 1 }, { name: 'receipts_by_time' }),
    ledger.createIndex({ id: 1 }, { unique: true }),
    // A payment is collected once and a refund paid out once, whatever the retries.
    ledger.createIndex({ orderId: 1 }, { unique: true, name: 'one_collection_per_order', partialFilterExpression: { kind: 'collection' } }),
    ledger.createIndex({ refundId: 1 }, { unique: true, name: 'one_payout_per_refund', partialFilterExpression: { kind: 'refund' } }),
    ledger.createIndex({ institution: 1, businessDay: 1 }),
  ]);
  const transaction = transactionRunner(db);
  const tx = (session: ClientSession): BookingTx => ({
    now: () => clock(),
    paymentEvent: eventId => events.findOne({ eventId }, { ...hidden, session }),
    order: id => orders.findOne({ id }, { ...hidden, session }),
    hold: id => holds.findOne({ id }, { ...hidden, session }),
    async fenceActive(institution, kind) {
      return (await registry.updateOne({ id: institution, 'ticketing.state': 'active', 'ticketing.kinds': kind }, { $inc: { writeFence: 1 } }, { session })).matchedCount === 1;
    },
    async fenceDefinition(id) {
      return (await definitions.updateOne({ id, status: 'published' }, { $inc: { holdFence: 1 } }, { session })).matchedCount === 1;
    },
    async convertHold(holdId, now) {
      await hooks.beforeConvert?.();
      return (await holds.updateOne({ id: holdId, status: 'active', expiresAt: { $gt: now } },
        { $set: { status: 'converted', closedAt: now, closedBy: 'payment:simulator', closedReason: 'booked' } }, { session })).modifiedCount === 1;
    },
    async moveCapacity(slotId, quantity) {
      return (await slots.updateOne({ id: slotId, held: { $gte: quantity } }, { $inc: { held: -quantity, booked: quantity } }, { session })).modifiedCount === 1;
    },
    async setOrder(id, from, patch) {
      // A key set to undefined is removed (e.g. the reason of an earlier failed attempt once the order is paid).
      const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
      const unset = Object.fromEntries(Object.entries(patch).filter(([, v]) => v === undefined).map(([k]) => [k, '' as const])) as Record<string, ''>;
      return (await orders.updateOne({ id, status: { $in: from } }, (Object.keys(unset).length ? { $set: set, $unset: unset } : { $set: set }) as UpdateFilter<Order>, { session })).modifiedCount === 1;
    },
    async nextNumber(institution, series) {
      const next = await counters.findOneAndUpdate({ _id: institution + '|' + series }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
      return next!.seq;
    },
    async reserveTickets(institution, offeringId, initialCode, quantity) {
      // MongoDB refuses a $inc that would pass 2^63-1 (nothing is written and the counter keeps its value), so the series can neither wrap nor repeat a number.
      const counter = await ticketCounters.findOneAndUpdate({ _id: { institution, offeringId } },
        { $inc: { last: Long.fromNumber(quantity) }, $setOnInsert: { code: initialCode } },
        { upsert: true, returnDocument: 'after', promoteLongs: false, session }).catch(error => { throw /Failed to apply \$inc/.test(String((error as Error)?.message)) ? new Error('ticket_serial_exhausted') : error; });
      if (!counter || counter.last.isNegative()) throw new Error('ticket_serial_exhausted');
      return { offeringId, code: counter.code, first: (counter.last.toBigInt() - BigInt(quantity) + 1n).toString() };
    },
    async insertBooking(booking) { await bookings.insertOne({ ...booking }, { session, forceServerObjectId: true }); },
    async insertReceipt(receipt) { await receipts.insertOne({ ...receipt }, { session, forceServerObjectId: true }); },
    async insertPaymentEvent(event) { await events.insertOne({ ...event }, { session, forceServerObjectId: true }); },
    async insertLedger(entry) { await ledger.insertOne({ ...entry }, { session, forceServerObjectId: true }); },
    async append(event) { await evidence.append(event, session); },
  });
  return {
    transact: run => transaction(session => run(tx(session))),
    async createOrder(order, event) {
      try {
        await transaction(async session => {
          await evidence.append(event, session);
          await orders.insertOne({ ...order }, { session, forceServerObjectId: true });
        });
        return 'saved';
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000 && String(error.message).includes('one_order_per_hold')) return 'exists';
        throw error;
      }
    },
    order: id => orders.findOne({ id }, hidden),
    orderForHold: holdId => orders.findOne({ holdId }, hidden),
    recentPaid: (institution,counter,createdBy,since) => orders.find({institution,counter,createdBy,status:'paid',
      channel:{$exists:false},createdAt:{$gte:since}},hidden).sort({createdAt:-1}).limit(25).toArray(),
    quantities: async orderIds => Object.fromEntries((await bookings.find({ orderId: { $in: orderIds.slice(0, 5000) } }, { projection: { _id: 0, orderId: 1, quantity: 1 } }).toArray()).map(b => [b.orderId, b.quantity])),
    ordersForSlot: slotId => orders.find({ slotId }, hidden).limit(5000).toArray(),
    booking: id => bookings.findOne({ id }, hidden),
    receipt: id => receipts.findOne({ id }, hidden),
    receiptForBooking: bookingId => receipts.findOne({ bookingId }, hidden),
    receipts: institution => receipts.find({ institution }, hidden).sort({ series: 1, seq: 1 }).limit(500).toArray(),
    receiptsBetween: (institution, from, to, limit) => receipts.find({ institution, issuedAt: { $gte: from, $lte: to } }, hidden).sort({ issuedAt: 1, seq: 1 }).limit(limit).toArray(),
    paymentEvents: orderId => events.find({ orderId }, hidden).sort({ receivedAt: 1 }).toArray(),
    async record(event) { await evidence.append(event); },
  };
}

import { MongoServerError } from 'mongodb';
import type { ClientSession, Db } from 'mongodb';
import type { mongoEvidence } from './evidence-mongo.ts';
import { writableStates } from './registry.ts';
import { transactionRunner } from './registry-mongo.ts';
import { startInstant, slotEnd } from './slots.ts';
import type { Hold, HoldResult, Slot, SlotStore } from './slots.ts';

class Stop<T> extends Error { result: T; constructor(result: T) { super('stop'); this.result = result; } }
const hidden = { projection: { _id: 0 } };

// `beforeCapacity` is a test hook (replica-set race checks only): it runs inside a hold transaction after its snapshot read.
export async function mongoSlots(db: Db, evidence: Awaited<ReturnType<typeof mongoEvidence>>, hooks: { beforeCapacity?: () => Promise<void> } = {}): Promise<SlotStore> {
  const slots = db.collection<Slot>('ticketing_slots');
  const holds = db.collection<Hold>('ticketing_holds');
  const registry = db.collection('temple_registry');
  const definitions = db.collection('ticketing_definitions');
  await Promise.all([
    slots.createIndex({ status: 1, endsAt: 1 }),
    slots.createIndex({ id: 1 }, { unique: true }),
    slots.createIndex({ institution: 1, itemId: 1, date: 1, start: 1 }, { unique: true, name: 'one_slot_per_item_start' }),
    holds.createIndex({ id: 1 }, { unique: true }),
    holds.createIndex({ institution: 1, requestKey: 1 }, { unique: true, name: 'idempotent_request_key' }),
    holds.createIndex({ status: 1, expiresAt: 1 }),
    holds.createIndex({ institution: 1, slotId: 1, createdAt: -1 }),
  ]);
  // Slots written before start instants were stored: add `startsAt` (idempotent).
  for (const slot of await slots.find({ startsAt: { $exists: false } }, { projection: { _id: 0, id: 1, date: 1, start: 1 } }).toArray()) {
    await slots.updateOne({ id: slot.id, startsAt: { $exists: false } }, { $set: { startsAt: startInstant(slot.date, slot.start).toISOString() } });
  }
  // Existing Lotus slots predate the end-time index.
  for await (const slot of slots.find({ endsAt: { $exists: false } }, { projection: { id: 1, date: 1, end: 1 } })) {
    await slots.updateOne({ id: slot.id, endsAt: { $exists: false } }, { $set: { endsAt: slotEnd(slot) } });
  }
  const transaction = transactionRunner(db);
  const run = async <T>(body: (session: ClientSession) => Promise<T>): Promise<T> => {
    try { return await transaction(body); } catch (error) { if (error instanceof Stop) return error.result as T; throw error; }
  };
  const duplicate = (error: unknown, index: string) => error instanceof MongoServerError && error.code === 11000 && String(error.message).includes(index);
  // Same fences as catalogue writes: a conditional write to the temple's registry record (and, for statewide instances, the definition),
  // so a concurrent suspension, kind removal or withdrawal conflicts with this transaction instead of being read stale.
  const fence = async (institution: string, kind: string, states: readonly string[], session: ClientSession) => {
    const open = await registry.updateOne({ id: institution, 'ticketing.state': { $in: [...states] }, 'ticketing.kinds': kind }, { $inc: { writeFence: 1 } }, { session });
    if (!open.matchedCount) throw new Stop('closed' as const);
  };

  return {
    endedSlots: (now, limit) => slots.find({ status: 'open', endsAt: { $lte: now } }, hidden).sort({ endsAt: 1 }).limit(limit).toArray(),
    closeEnded: (slot, now, event) => run(async session => {
      const result = await slots.updateOne({ id: slot.id, institution: slot.institution, status: 'open', endsAt: { $lte: now } },
        { $set: { status: 'closed', updatedAt: now }, $inc: { version: 1 } }, { session });
      if (!result.modifiedCount) return false;
      await evidence.append(event, session);
      return true;
    }),
    slots: (institution, itemId) => slots.find({ institution, ...(itemId ? { itemId } : {}) }, hidden).sort({ date: 1, start: 1 }).limit(500).toArray(),
    slot: id => slots.findOne({ id }, hidden),
    hold: id => holds.findOne({ id }, hidden),
    holds: (institution, slotId) => holds.find({ institution, ...(slotId ? { slotId } : {}) }, hidden).sort({ createdAt: -1 }).limit(200).toArray(),
    holdByKey: (institution, requestKey) => holds.findOne({ institution, requestKey }, hidden),
    dueHolds: (now, limit, slotId) => holds.find({ status: 'active', expiresAt: { $lte: now }, ...(slotId ? { slotId } : {}) }, hidden).sort({ expiresAt: 1 }).limit(limit).toArray(),
    async record(event) { await evidence.append(event); },

    async createSlot(slot, event) {
      try {
        return await run(async session => {
          await fence(slot.institution, slot.kind, writableStates, session);
          await evidence.append(event, session);
          await slots.insertOne({ ...slot }, { session, forceServerObjectId: true });
          return 'saved' as const;
        });
      } catch (error) {
        if (duplicate(error, 'one_slot_per_item_start')) return 'conflict';
        throw error;
      }
    },

    async updateSlot(slot, change, event, at) {
      return run(async session => {
        await fence(slot.institution, slot.kind, writableStates, session);
        const filter = { id: slot.id, version: slot.version, ...(change.capacity !== undefined ? { $expr: { $lte: [{ $add: ['$held', { $ifNull: ['$booked', 0] }] }, change.capacity] } } : {}) };
        const updated = await slots.updateOne(filter, { $set: { ...change, updatedAt: at }, $inc: { version: 1 } }, { session });
        if (!updated.modifiedCount) {
          const current = await slots.findOne({ id: slot.id }, { session });
          throw new Stop(current && current.version === slot.version && change.capacity !== undefined && current.held + (current.booked ?? 0) > change.capacity ? 'below_held' as const : 'conflict' as const);
        }
        await evidence.append(event, session);
        return 'saved' as const;
      });
    },

    async createHold(hold, event, clock, definitionId, channel): Promise<HoldResult> {
      try {
        return await run(async (session): Promise<HoldResult> => {
          const earlier = await holds.findOne({ institution: hold.institution, requestKey: hold.requestKey }, { session, projection: { _id: 0 } });
          if (earlier) throw new Stop<HoldResult>({ result: earlier.requestDigest === hold.requestDigest ? 'replay' : 'key_reused', hold: earlier });
          await hooks.beforeCapacity?.();
          // New commitments need an active module with the kind enabled.
          await fence(hold.institution, hold.offering.kind, ['active'], session);
          if (definitionId) {
            const published = await definitions.updateOne({ id: definitionId, status: 'published' }, { $inc: { holdFence: 1 } }, { session });
            if (!published.matchedCount) throw new Stop<HoldResult>({ result: 'definition_closed' });
          }
          // Fresh clock, read inside the transaction after any wait (and again on every retry): apply the correct channel cutoff.
          const now = clock().toISOString();
          // Capacity is enforced by the database: the increment applies only while held + quantity <= capacity on an open slot
          // before the end for cashiers, before the start for public bookings.
          const cutoff = channel === 'counter' ? 'endsAt' : 'startsAt';
          const taken = await slots.updateOne(
            { id: hold.slotId, institution: hold.institution, status: 'open', [cutoff]: { $gt: now }, ...(channel === 'counter' ? {} : { $or: [{ onlineClosesAt: { $exists: false } }, { onlineClosesAt: { $gt: now } }] }), $expr: { $lte: [{ $add: ['$held', { $ifNull: ['$booked', 0] }, hold.quantity] }, '$capacity'] } },
            { $inc: { held: hold.quantity } }, { session });
          if (!taken.modifiedCount) {
            const current = await slots.findOne({ id: hold.slotId }, { session });
            throw new Stop<HoldResult>({ result: current?.status !== 'open' ? 'slot_closed' : ((current[cutoff] ?? '') <= now || (channel !== 'counter' && current.onlineClosesAt && current.onlineClosesAt <= now)) ? (channel === 'counter' ? 'slot_ended' : 'slot_started') : 'sold_out' });
          }
          await evidence.append(event, session);
          await holds.insertOne({ ...hold }, { session, forceServerObjectId: true });
          return { result: 'saved' };
        });
      } catch (error) {
        // A concurrent request with the same key committed first: this transaction (including its increment) was rolled back.
        if (duplicate(error, 'idempotent_request_key')) {
          const earlier = await holds.findOne({ institution: hold.institution, requestKey: hold.requestKey }, hidden);
          if (earlier) return { result: earlier.requestDigest === hold.requestDigest ? 'replay' : 'key_reused', hold: earlier };
        }
        if (error instanceof Stop) return error.result as HoldResult;
        throw error;
      }
    },

    async closeHold(hold, status, event, at, by, reason) {
      return run(async session => {
        const closed = await holds.updateOne({ id: hold.id, status: 'active' }, { $set: { status, closedAt: at, closedBy: by, closedReason: reason } }, { session });
        if (!closed.modifiedCount) throw new Stop('conflict' as const);
        const returned = await slots.updateOne({ id: hold.slotId, held: { $gte: hold.quantity } }, { $inc: { held: -hold.quantity } }, { session });
        // Invariant: an active hold's places are always counted in `held`. Abort rather than under-count.
        if (!returned.modifiedCount) throw new Error('slot_held_invariant');
        await evidence.append(event, session);
        return 'saved' as const;
      });
    },
  };
}

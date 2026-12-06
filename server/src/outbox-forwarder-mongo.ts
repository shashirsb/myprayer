import { MongoServerError } from 'mongodb';
import type { Db } from 'mongodb';
import type { ForwarderState, ForwarderStateStore } from './outbox-forwarder.ts';

// Forwarder lease and run state: one document per forwarder name. The lease is taken with a conditional upsert (free, expired or ours),
// renewed and released only by its owner; the run outcome is recorded only while holding the lease (fencing).
export async function mongoForwarderState(db: Db): Promise<ForwarderStateStore> {
  const col = db.collection<ForwarderState & { _id: string }>('outbox_forwarder');
  const hidden = { projection: { _id: 0 } };
  return {
    read: name => col.findOne({ _id: name }, hidden) as Promise<ForwarderState | null>,
    async acquire(name, owner, now, until) {
      try {
        const r = await col.updateOne(
          { _id: name, $or: [{ owner: { $exists: false } }, { owner }, { leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }] },
          { $set: { owner, leaseUntil: until }, $setOnInsert: { name, consecutiveFailures: 0, totalSent: 0, runs: 0 } }, { upsert: true });
        return r.matchedCount + r.upsertedCount === 1;
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) return false;   // held by another owner (the upsert collided)
        throw error;
      }
    },
    async renew(name, owner, until) { return (await col.updateOne({ _id: name, owner }, { $set: { leaseUntil: until } })).matchedCount === 1; },
    async finish(name, owner, patch, release) {
      const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
      const unset = Object.fromEntries([...Object.entries(patch).filter(([, v]) => v === undefined).map(([k]) => [k, '']), ...(release ? [['owner', ''], ['leaseUntil', '']] : [])]);
      return (await col.updateOne({ _id: name, owner }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) })).matchedCount === 1;
    },
  };
}

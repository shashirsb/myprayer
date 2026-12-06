import { MongoServerError } from 'mongodb';
import type { ClientSession, Db } from 'mongodb';
import type { BatchRecord, Enrollment, GateDevice, GateDeviceStore, Quarantine } from './gate-devices.ts';
import type { EvidenceInput } from './evidence.ts';
import { transactionRunner } from './registry-mongo.ts';

type Evidence = { append(input: EvidenceInput, session?: ClientSession): Promise<unknown> };
const hidden = { projection: { _id: 0 } };
// Gate devices, one-time enrollment codes (stored as digests) and accepted batches. Enrollment (code used + device created) and batch
// acceptance (batch recorded + device's last batch number advanced) are single transactions with conditional writes.
export async function mongoGateDevices(db: Db, evidence: Evidence): Promise<GateDeviceStore> {
  const devices = db.collection<GateDevice>('gate_devices');
  const enrollments = db.collection<Enrollment & { expires: Date }>('gate_device_enrollments');
  const batches = db.collection<BatchRecord>('gate_device_batches');
  const quarantine = db.collection<Quarantine>('gate_device_quarantine');
  await Promise.all([
    devices.createIndex({ institution: 1, id: 1 }, { unique: true, name: 'gate_device_per_temple' }),
    devices.createIndex({ institution: 1, gate: 1 }),
    enrollments.createIndex({ digest: 1 }, { unique: true, name: 'enrollment_code' }),
    enrollments.createIndex({ expires: 1 }, { expireAfterSeconds: 86400, name: 'enrollment_cleanup' }),
    batches.createIndex({ institution: 1, deviceId: 1, batchId: 1 }, { unique: true, name: 'batch_once' }),
    batches.createIndex({ institution: 1, deviceId: 1, batchSeq: 1 }, { unique: true, name: 'batch_number_once' }),
    quarantine.createIndex({ institution: 1, deviceId: 1, batchId: 1 }, { unique: true, name: 'quarantine_once' }),
    quarantine.createIndex({ institution: 1, status: 1, receivedAt: -1 }),
  ]);
  const transaction = transactionRunner(db);
  const duplicate = (error: unknown) => error instanceof MongoServerError && error.code === 11000;
  return {
    devices: institution => devices.find({ institution }, hidden).toArray(),
    device: (institution, id) => devices.findOne({ institution, id }, hidden),
    async insertEnrollment(e) { await enrollments.insertOne({ ...e, expires: new Date(e.expiresAt) }); },
    enrollmentsAt: institution => enrollments.find({ institution }, { projection: { _id: 0, expires: 0 } }).sort({ expiresAt: -1 }).limit(200).toArray(),
    async cancelEnrollment(institution, digest, now, patch) {
      return (await enrollments.updateOne({ institution, digest, usedAt: { $exists: false }, cancelledAt: { $exists: false }, expiresAt: { $gt: now } }, { $set: patch })).modifiedCount === 1;
    },
    async rotateKey(institution, id, version, patch) {
      return (await devices.updateOne({ institution, id, version, status: 'active' }, { $set: { ...patch, version: version + 1 } })).modifiedCount === 1;
    },
    enroll: (digest, now, make) => transaction(async session => {
      const e = await enrollments.findOne({ digest, usedAt: { $exists: false }, cancelledAt: { $exists: false }, expiresAt: { $gt: now } }, { ...hidden, session });
      if (!e) return null;
      const device = make(e);
      const used = await enrollments.updateOne({ digest, usedAt: { $exists: false }, cancelledAt: { $exists: false } }, { $set: { usedAt: now, deviceId: device.id } }, { session });
      if (used.modifiedCount !== 1) return null;
      await devices.insertOne({ ...device }, { session });
      return device;
    }),
    async revoke(institution, id, version, patch) {
      return (await devices.updateOne({ institution, id, version, status: 'active' }, { $set: { ...patch, version: version + 1 } })).modifiedCount === 1;
    },
    batch: (institution, deviceId, batchId) => batches.findOne({ institution, deviceId, batchId }, hidden),
    async acceptBatch(r) {
      try {
        return await transaction(async session => {
          if (await batches.findOne({ institution: r.institution, deviceId: r.deviceId, batchId: r.batchId }, { session, projection: { _id: 1 } })) return 'exists' as const;
          const moved = await devices.updateOne({ institution: r.institution, id: r.deviceId, status: 'active', lastBatchSeq: { $lt: r.batchSeq } }, { $set: { lastBatchSeq: r.batchSeq } }, { session });
          if (moved.modifiedCount !== 1) return 'stale' as const;
          await batches.insertOne({ ...r }, { session });
          return 'accepted' as const;
        });
      } catch (error) { if (duplicate(error)) return 'exists'; throw error; }
    },
    async claimResume(institution, deviceId, batchId, staleBefore, now) {
      const r = await batches.updateOne({ institution, deviceId, batchId, status: 'processing',
        $or: [{ claimedAt: { $lte: staleBefore } }, { claimedAt: { $exists: false }, receivedAt: { $lte: staleBefore } }] }, { $set: { claimedAt: now } });
      return r.modifiedCount === 1;
    },
    async finishBatch(institution, deviceId, batchId, results) {
      await batches.updateOne({ institution, deviceId, batchId }, { $set: { status: 'decided', results } });
    },
    async record(event) { await evidence.append(event); },
    async quarantine(q) {
      try { await quarantine.insertOne({ ...q }); return q; }
      catch (error) { if (duplicate(error)) return (await quarantine.findOne({ institution: q.institution, deviceId: q.deviceId, batchId: q.batchId }, hidden))!; throw error; }
    },
    quarantined: institution => quarantine.find({ institution }, hidden).sort({ receivedAt: -1 }).limit(200).toArray(),
    async clearQuarantineLocal(institution, id, patch) {
      return (await quarantine.updateOne({ institution, id, localClearedAt: { $exists: false } }, { $set: patch })).modifiedCount === 1;
    },
    async resolveQuarantine(institution, id, patch) {
      return (await quarantine.updateOne({ institution, id, status: 'quarantined' }, { $set: patch })).modifiedCount === 1;
    },
  };
}

// In-memory gate device registry for the isolated demo and tests. Each check-and-write runs without an await in between, so it is atomic.
import type { BatchRecord, Enrollment, GateDevice, GateDeviceStore, Quarantine } from '../src/gate-devices.ts';
import type { EvidenceLog } from '../src/evidence.ts';

const copy = <T>(v: T): T => structuredClone(v);
export function memoryGateDevices(evidence?: EvidenceLog): GateDeviceStore & { devicesById: Map<string, GateDevice>; enrollments: Map<string, Enrollment>; batches: Map<string, BatchRecord>; quarantines: Map<string, Quarantine> } {
  const devicesById = new Map<string, GateDevice>(), enrollments = new Map<string, Enrollment>(), batches = new Map<string, BatchRecord>(), quarantines = new Map<string, Quarantine>();
  const key = (institution: string, id: string) => institution + '|' + id;
  const batchKey = (institution: string, deviceId: string, batchId: string) => [institution, deviceId, batchId].join('|');
  return {
    devicesById, enrollments, batches, quarantines,
    async devices(institution) { return [...devicesById.values()].filter(d => d.institution === institution).map(copy); },
    async device(institution, id) { return copy(devicesById.get(key(institution, id)) ?? null); },
    async insertEnrollment(e) { enrollments.set(e.digest, copy(e)); },
    async enrollmentsAt(institution) { return [...enrollments.values()].filter(e => e.institution === institution).map(copy); },
    async cancelEnrollment(institution, digest, now, patch) {
      const e = enrollments.get(digest);
      if (!e || e.institution !== institution || e.usedAt || e.cancelledAt || e.expiresAt <= now) return false;
      Object.assign(e, patch);
      return true;
    },
    async rotateKey(institution, id, version, patch) {
      const d = devicesById.get(key(institution, id));
      if (!d || d.version !== version || d.status !== 'active') return false;
      Object.assign(d, copy(patch), { version: version + 1 });
      return true;
    },
    async enroll(digest, now, make) {
      const e = enrollments.get(digest);
      if (!e || e.usedAt || e.cancelledAt || e.expiresAt <= now) return null;
      const device = make(copy(e));
      e.usedAt = now; e.deviceId = device.id;
      devicesById.set(key(device.institution, device.id), copy(device));
      return copy(device);
    },
    async revoke(institution, id, version, patch) {
      const d = devicesById.get(key(institution, id));
      if (!d || d.version !== version || d.status !== 'active') return false;
      Object.assign(d, patch, { version: version + 1 });
      return true;
    },
    async batch(institution, deviceId, batchId) { return copy(batches.get(batchKey(institution, deviceId, batchId)) ?? null); },
    async acceptBatch(r) {
      const k = batchKey(r.institution, r.deviceId, r.batchId);
      if (batches.has(k)) return 'exists';
      const d = devicesById.get(key(r.institution, r.deviceId));
      if (!d || r.batchSeq <= d.lastBatchSeq) return 'stale';
      d.lastBatchSeq = r.batchSeq;
      batches.set(k, copy(r));
      return 'accepted';
    },
    async claimResume(institution, deviceId, batchId, staleBefore, now) {
      const b = batches.get(batchKey(institution, deviceId, batchId));
      if (!b || b.status !== 'processing' || (b.claimedAt ?? b.receivedAt) > staleBefore) return false;
      b.claimedAt = now;
      return true;
    },
    async finishBatch(institution, deviceId, batchId, results) {
      const b = batches.get(batchKey(institution, deviceId, batchId));
      if (b) { b.status = 'decided'; b.results = copy(results); }
    },
    async record(event) { await evidence?.append(event); },
    async quarantine(q) {
      const existing = [...quarantines.values()].find(x => x.institution === q.institution && x.deviceId === q.deviceId && x.batchId === q.batchId);
      if (existing) return copy(existing);
      quarantines.set(q.id, copy(q));
      return copy(q);
    },
    async quarantined(institution) { return [...quarantines.values()].filter(q => q.institution === institution).map(copy); },
    async clearQuarantineLocal(institution, id, patch) {
      const q = quarantines.get(id);
      if (!q || q.institution !== institution || q.localClearedAt) return false;
      Object.assign(q, copy(patch));
      return true;
    },
    async resolveQuarantine(institution, id, patch) {
      const q = quarantines.get(id);
      if (!q || q.institution !== institution || q.status !== 'quarantined') return false;
      Object.assign(q, copy(patch));
      return true;
    },
  };
}

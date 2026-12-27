// Food compliance register and kitchen entry register (Red Team Phase 6; ChatGPT decisions 3 and 8, provisional DD-67 and DD-68).
//
// The register RECORDS the registration, licence or certificate the temple holds (number, issuing authority, validity, applicable operation, a reference
// to the supporting paper) and who verified it. It never certifies that the temple complies; an unverified or expired record is shown as such. What a missing,
// expired or unverified record DOES is a per-temple rule set by the approver ('warn', 'block_paid' or 'block_all'); it starts at 'warn' because no
// departmental enforcement rule has been confirmed, and the research found a registration or licence is required to offer prasad (FSSAI), so the
// blocking controls exist for when the department confirms them.
//
// The kitchen entry register is lightweight and optional: who entered the kitchen, when, why, under which supervisor, with an acknowledgement or exception.
// It holds no biometric data. When the approver switches `kitchenEntryRequired` on, cooking a batch needs an open entry for the cook; off, it never obstructs.
import { createHash, randomUUID } from 'node:crypto';
import { redactNote, redactText } from './evidence.ts';
import { Refusal, Retry, hospitalityCore, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess } from './fund-core.ts';
import type { FoodCompliance, FoodEvidenceFile, FoodSettings, HospitalityStore, HospitalityTx } from './hospitality-store.ts';
import { ObjectStoreError } from './object-store.ts';
import type { ObjectStore } from './object-store.ts';
import { processReceiptImage } from './receipt-image-process.ts';
import { istDay } from './settlement.ts';

export const defaultSettings = { enforces: 'warn' as FoodSettings['enforces'], kitchenEntryRequired: false };
type Reader = Pick<HospitalityStore, 'find'> | Pick<HospitalityTx, 'find'>;
export type FoodStanding = { status: 'valid' | 'expired' | 'unverified' | 'missing'; number?: string; validTo?: string; enforces: FoodSettings['enforces']; blocks: { paid: boolean; all: boolean }; kitchenEntryRequired: boolean };

// Where the temple stands today. `number` is the verified, unexpired registration (it is printed on paid receipts); a record never verified is "unverified".
export async function foodStanding(store: Reader, institution: string, today: string): Promise<FoodStanding> {
  const [records, [settings]] = await Promise.all([store.find('foodCompliance', { institution, status: 'active' }, 200), store.find('foodSettings', { institution }, 1)]);
  const live = records.filter(r => r.verification === 'verified' && (!r.validTo || r.validTo >= today) && (!r.validFrom || r.validFrom <= today));
  const enforces = settings?.enforces ?? defaultSettings.enforces;
  const best = live.sort((a, b) => (b.validTo ?? '9999').localeCompare(a.validTo ?? '9999'))[0];
  const status: FoodStanding['status'] = best ? 'valid' : !records.length ? 'missing' : records.some(r => r.verification === 'verified') ? 'expired' : 'unverified';
  const bad = status !== 'valid';
  return { status, ...(best ? { number: best.number, ...(best.validTo ? { validTo: best.validTo } : {}) } : {}), enforces, kitchenEntryRequired: settings?.kitchenEntryRequired ?? false,
    blocks: { paid: bad && enforces !== 'warn', all: bad && enforces === 'block_all' } };
}

export const evidenceLimits = { maxBytes: 5 * 1024 * 1024, perRecord: 6 };
export const foodEvidenceUrl = (id: string) => `/temple/kitchen/compliance/evidence/${encodeURIComponent(id)}/file`;
const safeName = (v: string | null, type: string) => (v ?? '').replace(/[^A-Za-z0-9 ._()-]/g, '').trim().slice(0, 80) || (type === 'application/pdf' ? 'document.pdf' : 'photo.jpg');

export function makeFoodCompliance(store: HospitalityStore, access: FundAccess, options: HospitalityOptions, images?: ObjectStore) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, ownTemple, guarded, can, placeOf, synthetic, activeIn, policy } = core;
  const P = policy.permissions, K = P.kitchen;
  const readPermissions = [...K.read, P.configure, P.rates.approve, 'temple.operations.read'];
  const kinds = ['registration', 'licence', 'bhog', 'other'] as const;
  return {
    async overview(session: string) {
      const op = await operation(session, 'food.compliance.read');
      const { temple, place } = await ownTemple(op, readPermissions, true);
      const today = istDay(op.at);
      const [records, entries, standing, evidence] = await Promise.all([store.find('foodCompliance', { institution: temple.id }, 500), store.find('kitchenEntries', { institution: temple.id, day: today }, 500), foodStanding(store, temple.id, today), store.find('foodEvidence', { institution: temple.id }, 1000)]);
      await store.record(event(op, 'allowed', place, temple.id, { standing: standing.status }));
      return { temple, today, standing, evidence: evidence.map(({ key: _k, ...f }) => f).sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt)), records: records.sort((a, b) => b.createdAt.localeCompare(a.createdAt)), entries: entries.sort((a, b) => b.enteredAt.localeCompare(a.enteredAt)), personId: op.actor.personId,
        can: { attach: can(op, P.configure, place), record: can(op, P.configure, place), verify: can(op, P.rates.approve, place, core.readAs(op)), settings: can(op, P.rates.approve, place, core.readAs(op)), entry: [K.stock, K.wastage, P.configure].some(p => can(op, p, place)) } };
    },
    async record(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'food.compliance.record');
      const { temple, place } = await ownTemple(op, [P.configure]);
      const kind = kinds.find(k => k === body.kind) ?? null;
      const number = text(body.number, 4, 40), authority = text(body.issuingAuthority, 3, 80), appliesTo = text(body.appliesTo, 3, 80);
      const validFrom = body.validFrom ? String(body.validFrom) : undefined, validTo = body.validTo ? String(body.validTo) : undefined;
      const reference = body.reference ? text(body.reference, 3, 200) : undefined;
      const invalid = !kind ? 'invalid_kind' : !number ? 'invalid_number' : !authority ? 'issuing_authority_required' : !appliesTo ? 'applies_to_required' : (validFrom && !validDay(validFrom)) || (validTo && !validDay(validTo)) || (validFrom && validTo && validTo < validFrom) ? 'invalid_dates' : reference === null ? 'invalid_reference' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const at = op.at.toISOString();
      const doc: FoodCompliance = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, kind: kind!, number: number!, issuingAuthority: authority!, ...(validFrom ? { validFrom } : {}), ...(validTo ? { validTo } : {}),
        ...(reference ? { reference } : {}), ...(body.evidenceExpected === true || body.evidenceExpected === 'on' || body.evidenceExpected === 'true' ? { evidenceExpected: true } : {}), appliesTo: appliesTo!, verification: 'unverified', status: 'active', createdBy: op.actor.personId, createdAt: at, version: 1, ...synthetic(op) };
      return guarded(op, place, doc.id, async tx => {
        await activeIn(tx, temple.id, 'prasada', ['not_requested', 'suspended']);
        if (await tx.insert('foodCompliance', doc) === 'duplicate') throw new Refusal('already_recorded', 409);
        await tx.append(event(op, 'allowed', place, doc.id, { kind: kind!, number: number!, ...(validTo ? { validTo } : {}) }));
        return doc;
      });
    },
    // A different person with the approver's power checks the paper and verifies or rejects the record.
    async verify(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'food.compliance.verify');
      const doc = typeof body.record === 'string' && uuidPattern.test(body.record) ? await store.get('foodCompliance', body.record) : null;
      const place = doc ? placeOf(doc) : null;
      const extra = { initiatorPersonId: doc?.createdBy, amountMinor: 0 };
      if (doc?.createdBy === op.actor.personId && can(op, P.rates.approve, place!, { ...extra, initiatorPersonId: doc.createdBy + ':other' })) return refuse(op, 'self_approval_refused', 403, place!, doc.id);
      await require(op, [P.rates.approve], place, typeof body.record === 'string' ? body.record.slice(0, 64) : undefined, extra);
      const decision = body.decision === 'verify' ? 'verified' as const : body.decision === 'reject' ? 'rejected' as const : null, note = text(body.reason, 5, 250);
      const held = doc && doc.evidenceExpected && decision === 'verified' ? (await store.find('foodEvidence', { institution: doc.institution, recordId: doc.id }, 5)).length : 1;
      const invalid = !decision ? 'invalid_decision' : !note ? 'reason_required' : doc!.verification !== 'unverified' ? 'already_decided' : !held ? 'evidence_missing' : null;
      if (invalid) return refuse(op, invalid, invalid === 'already_decided' || invalid === 'evidence_missing' ? 409 : 400, place!, doc!.id, { field: invalid });
      return guarded(op, place!, doc!.id, async tx => {
        const set = { verification: decision!, verifiedBy: op.actor.personId, verifiedAt: tx.now().toISOString(), verificationNote: redactNote(note!), version: doc!.version + 1 };
        if (!await tx.update('foodCompliance', doc!.id, { version: doc!.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, doc!.id, { decision: decision!, number: doc!.number }));
        return { ...doc!, ...set };
      });
    },
    // The paper behind a record (a scan, photo or PDF). Only the temple's own people who may record; the bytes go to private storage, a failed store leaves nothing behind and
    // the record stays unverified when its paper was expected. The same file sent again by the same person is a retry.
    async attach(session: string, q: URLSearchParams, declaredType: string, data: Buffer) {
      const op = await operation(session, 'food.compliance.evidence.upload');
      const id = q.get('record');
      const doc = id && uuidPattern.test(id) ? await store.get('foodCompliance', id) : null;
      const place = doc ? placeOf(doc) : null;
      await require(op, [P.configure], place, id ? id.slice(0, 64) : undefined);
      if (op.actor.assignment?.institution !== doc!.institution) return refuse(op, 'permission_denied', 403, place!, doc!.id);
      const count = (await store.find('foodEvidence', { institution: doc!.institution, recordId: doc!.id }, 50)).length;
      if (count >= evidenceLimits.perRecord) return refuse(op, 'too_many_files', 409, place!, doc!.id, { attached: count });
      const declared = declaredType.split(';')[0].trim().toLowerCase();
      let stored: { bytes: Buffer; contentType: 'image/jpeg' | 'application/pdf'; sha256: string };
      if (declared === 'application/pdf') {
        if (!data.length) return refuse(op, 'file_missing', 400, place!, doc!.id);
        if (data.length > evidenceLimits.maxBytes) return refuse(op, 'file_too_large', 413, place!, doc!.id, { size: data.length });
        if (data.subarray(0, 5).toString('latin1') !== '%PDF-') return refuse(op, 'file_type_mismatch', 415, place!, doc!.id, { size: data.length });
        stored = { bytes: data, contentType: 'application/pdf', sha256: createHash('sha256').update(data).digest('hex') };
      } else {
        const processed = processReceiptImage(data, declaredType);
        if ('refused' in processed) return refuse(op, processed.refused, processed.refused === 'image_too_large' ? 413 : ['unsupported_image_type', 'unsupported_image_encoding'].includes(processed.refused) ? 415 : 400, place!, doc!.id, { size: data.length, declaredType: declaredType.slice(0, 40) });
        stored = { bytes: processed.bytes, contentType: 'image/jpeg', sha256: processed.sha256 };
      }
      if (!images) return refuse(op, 'image_storage_unavailable', 503, place!, doc!.id);
      const again = (await store.find('foodEvidence', { institution: doc!.institution, recordId: doc!.id }, 50)).find(f => f.sha256 === stored.sha256);
      if (again) { const { key: _k, ...meta } = again; void _k; return { file: meta, replayed: true }; }
      const key = `food-evidence/v1/${randomUUID()}.${stored.contentType === 'application/pdf' ? 'pdf' : 'jpg'}`;
      try { await images.put(key, stored.bytes, stored.contentType); }
      catch (error) { if (error instanceof ObjectStoreError) return refuse(op, 'image_storage_unavailable', 503, place!, doc!.id); throw error; }
      const file: FoodEvidenceFile = { id: randomUUID(), institution: doc!.institution, jurisdiction: doc!.jurisdiction, recordId: doc!.id, name: safeName(q.get('name'), stored.contentType), key, sha256: stored.sha256,
        size: stored.bytes.length, contentType: stored.contentType, uploadedBy: op.actor.personId, uploadedAt: op.at.toISOString(), ...synthetic(op) };
      try {
        await guarded(op, place!, doc!.id, async tx => {
          if (await tx.insert('foodEvidence', file) === 'duplicate') throw new Refusal('evidence_conflict', 409);
          await tx.append(event(op, 'allowed', place!, doc!.id, { number: doc!.number, evidenceFile: file.id, contentType: file.contentType, storedBytes: file.size, fileDigest: 'sha-' + file.sha256.slice(0, 16) }));
        });
      } catch (error) { await images.delete(key).catch(() => undefined); throw error; }
      const { key: _k, ...meta } = file; void _k;
      return { file: meta, replayed: false };
    },
    async readEvidence(session: string, id: string) {
      const op = await operation(session, 'food.compliance.evidence.read');
      const f = uuidPattern.test(id) ? await store.get('foodEvidence', id) : null;
      const place = f ? placeOf(f) : null;
      if (!f) return refuse(op, 'not_found', 404, undefined, id.slice(0, 64));
      await require(op, readPermissions, place, f.id, core.readAs(op));
      if (op.actor.assignment?.institution !== f.institution) return refuse(op, 'permission_denied', 403, place!, f.id);
      if (!images) return refuse(op, 'image_storage_unavailable', 503, place!, f.id);
      const object = await images.get(f.key).catch(() => null);
      if (!object) return refuse(op, 'file_unavailable', 404, place!, f.id);
      await store.record(event(op, 'allowed', place!, f.id, { evidenceFile: f.id, record: f.recordId }));
      return { body: object.body, contentType: f.contentType, name: f.name };
    },
    async setRule(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'food.settings.set');
      const { temple, place } = await ownTemple(op, [P.rates.approve], true);
      const enforces = body.enforces === 'warn' || body.enforces === 'block_paid' || body.enforces === 'block_all' ? body.enforces : null;
      const required = body.kitchenEntryRequired === true || body.kitchenEntryRequired === 'on' || body.kitchenEntryRequired === 'true';
      const why = text(body.reason, 5, 250);
      const invalid = !enforces ? 'invalid_enforcement' : !why ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      return guarded(op, place, temple.id, async tx => {
        const [current] = await tx.find('foodSettings', { institution: temple.id });
        const at = tx.now().toISOString();
        const next: FoodSettings = { id: current?.id ?? temple.id, institution: temple.id, jurisdiction: temple.jurisdiction, enforces: enforces!, kitchenEntryRequired: required, version: (current?.version ?? 0) + 1, updatedBy: op.actor.personId, updatedAt: at, reason: redactNote(why!), ...synthetic(op) };
        if (current) { if (!await tx.update('foodSettings', current.id, { version: current.version }, next)) throw new Retry(); } else if (await tx.insert('foodSettings', next) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, next.id, { enforces: enforces!, kitchenEntryRequired: required, fromEnforces: current?.enforces ?? 'none', fromEntryRequired: current?.kitchenEntryRequired ?? false, reason: redactText(why!) }));
        return next;
      });
    },
    // ---- Kitchen entry register ----
    async enter(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'kitchen.entry.record');
      const { temple, place } = await ownTemple(op, [K.stock, K.wastage, P.configure]);
      const who = text(body.who, 3, 80), purpose = text(body.purpose, 3, 120);
      const whoKind = body.whoKind === 'visitor' ? 'visitor' as const : 'employee' as const;
      const personId = whoKind === 'employee' && typeof body.personId === 'string' && body.personId ? body.personId.slice(0, 64) : undefined;
      const invalid = !who ? 'name_required' : !purpose ? 'purpose_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const at = op.at.toISOString();
      const doc = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, who: who!, whoKind, ...(personId ? { personId } : {}), purpose: purpose!, supervisorId: op.actor.personId, enteredAt: at, day: istDay(op.at),
        acknowledged: body.acknowledged === true || body.acknowledged === 'on' || body.acknowledged === 'true', ...(body.exception ? { exception: redactNote(String(body.exception).slice(0, 200)) } : {}), recordedBy: op.actor.personId, version: 1, ...synthetic(op) };
      return guarded(op, place, doc.id, async tx => {
        if (await tx.insert('kitchenEntries', doc) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, doc.id, { whoKind, purpose: redactText(purpose!) }));
        return doc;
      });
    },
    async exit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'kitchen.entry.exit');
      const doc = typeof body.entry === 'string' && uuidPattern.test(body.entry) ? await store.get('kitchenEntries', body.entry) : null;
      const place = doc ? placeOf(doc) : null;
      await require(op, [K.stock, K.wastage, P.configure], place, typeof body.entry === 'string' ? body.entry.slice(0, 64) : undefined);
      return guarded(op, place!, doc!.id, async tx => {
        const fresh = (await tx.get('kitchenEntries', doc!.id))!;
        if (fresh.exitedAt) throw new Refusal('already_left', 409);
        const set = { exitedAt: tx.now().toISOString(), version: fresh.version + 1 };
        if (!await tx.update('kitchenEntries', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { who: fresh.whoKind }));
        return { ...fresh, ...set };
      });
    },
  };
}
export type FoodCompliance_ = ReturnType<typeof makeFoodCompliance>;

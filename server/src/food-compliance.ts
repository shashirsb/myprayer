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
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { Refusal, Retry, hospitalityCore, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess } from './fund-core.ts';
import type { FoodCompliance, FoodSettings, HospitalityStore, HospitalityTx } from './hospitality-store.ts';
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

export function makeFoodCompliance(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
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
      const [records, entries, standing] = await Promise.all([store.find('foodCompliance', { institution: temple.id }, 500), store.find('kitchenEntries', { institution: temple.id, day: today }, 500), foodStanding(store, temple.id, today)]);
      await store.record(event(op, 'allowed', place, temple.id, { standing: standing.status }));
      return { temple, today, standing, records: records.sort((a, b) => b.createdAt.localeCompare(a.createdAt)), entries: entries.sort((a, b) => b.enteredAt.localeCompare(a.enteredAt)), personId: op.actor.personId,
        can: { record: can(op, P.configure, place), verify: can(op, P.rates.approve, place, core.readAs(op)), settings: can(op, P.rates.approve, place, core.readAs(op)), entry: [K.stock, K.wastage, P.configure].some(p => can(op, p, place)) } };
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
        ...(reference ? { reference } : {}), appliesTo: appliesTo!, verification: 'unverified', status: 'active', createdBy: op.actor.personId, createdAt: at, version: 1, ...synthetic(op) };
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
      const invalid = !decision ? 'invalid_decision' : !note ? 'reason_required' : doc!.verification !== 'unverified' ? 'already_decided' : null;
      if (invalid) return refuse(op, invalid, invalid === 'already_decided' ? 409 : 400, place!, doc!.id, { field: invalid });
      return guarded(op, place!, doc!.id, async tx => {
        const set = { verification: decision!, verifiedBy: op.actor.personId, verifiedAt: tx.now().toISOString(), verificationNote: redactText(note!), version: doc!.version + 1 };
        if (!await tx.update('foodCompliance', doc!.id, { version: doc!.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, doc!.id, { decision: decision!, number: doc!.number }));
        return { ...doc!, ...set };
      });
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
        const next: FoodSettings = { id: current?.id ?? temple.id, institution: temple.id, jurisdiction: temple.jurisdiction, enforces: enforces!, kitchenEntryRequired: required, version: (current?.version ?? 0) + 1, updatedBy: op.actor.personId, updatedAt: at, reason: redactText(why!), ...synthetic(op) };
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
        acknowledged: body.acknowledged === true || body.acknowledged === 'on' || body.acknowledged === 'true', ...(body.exception ? { exception: redactText(String(body.exception).slice(0, 200)) } : {}), recordedBy: op.actor.personId, version: 1, ...synthetic(op) };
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

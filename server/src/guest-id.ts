// Guest ID capture for accommodation (module 6, docs/modules/accommodation-prasada.md, pilot rule HX-3).
//
// Policy gate: an ID document is recorded only under a departmentally approved HX-3 version that names the document types, the purpose and
// the retention period (src/pilot-rules.ts). Until then live capture is refused (`guest_id_policy_pending`). Development and tests use the
// synthetic fixture policy (hospitalityPolicy.guestId.fixture), and there every number must start with "SYN" so that a real number cannot be
// typed into a demo by mistake.
//
// Minimum data: document type and number only (no image, no date of birth, no address). The number is sealed with AES-256-GCM under a key
// held outside the database (MYPRAYER_GUEST_ID_KEY; a throwaway key is generated in development), plus a keyed digest for duplicate checks
// and the last four characters for the masked display. The number never appears in evidence, telemetry, receipts, slips or logs: evidence
// carries the document type and rule version only. Revealing the full number needs room.guest.id.reveal and a stated reason, and is itself
// evidenced. After the retention period (check-out date + retention days) the sealed value, digest and last four are erased (`purged`).
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { Refusal, addDays, hospitalityCore, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import { approvedGuestIdRule } from './pilot-rules.ts';
import type { GuestIdRecord, HospitalityStore, HospitalityTx, RoomBooking } from './hospitality-store.ts';
import { istDay } from './settlement.ts';
import { policyVersion } from './roles.ts';

export type GuestIdOptions = HospitalityOptions & { guestIdKey?: Buffer; syntheticIdPolicy?: boolean };
type IdPolicy = { version: string; docTypes: string[]; retentionDays: number; purpose: string; mandatoryAtCheckIn: boolean; fixture: boolean };

const numberPattern = /^[A-Z0-9]{6,20}$/;
export const maskedId = (r: Pick<GuestIdRecord, 'docType' | 'last4' | 'status'>) => r.status === 'purged' ? r.docType + ' · erased' : r.docType + ' · ••••' + r.last4;

export function makeGuestIds(store: HospitalityStore, access: FundAccess, options: GuestIdOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, activeIn, policy } = core;
  const G = policy.permissions.guestId;
  const key = options.guestIdKey ?? randomBytes(32);
  if (key.length !== 32) throw new Error('guest ID key must be 32 bytes');
  const keyId = createHash('sha256').update(key).digest('hex').slice(0, 12);
  const digestOf = (docType: string, number: string) => createHmac('sha256', key).update(docType + '|' + number).digest('hex');
  const seal = (value: string) => {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64'), keyId };
  };
  const unseal = (s: GuestIdRecord['sealed']) => {
    if (s.keyId !== keyId) throw new Refusal('guest_id_key_unavailable', 409);
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(s.iv, 'base64'));
    d.setAuthTag(Buffer.from(s.tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(s.data, 'base64')), d.final()]).toString('utf8');
  };

  // The policy in force for a temple: the approved HX-3 version of its pilot jurisdiction, else (development only) the synthetic fixture.
  async function policyFor(institution: string): Promise<IdPolicy | null> {
    const temple = await options.registry.temple(institution);
    const approved = temple ? await approvedGuestIdRule(store, temple.stateScope, temple.jurisdiction) : null;
    if (approved) return { ...approved, fixture: false };
    if (options.syntheticIdPolicy && !options.production) {
      const f = policy.guestId.fixture;
      return { version: 'fixture', docTypes: f.docTypes, retentionDays: f.retentionDays, purpose: f.purpose, mandatoryAtCheckIn: f.mandatoryAtCheckIn, fixture: true };
    }
    return null;
  }
  async function bookingIn(op: Operation, id: unknown, permissions: string[], extra?: Record<string, unknown>) {
    const booking = typeof id === 'string' && uuidPattern.test(id) ? await store.get('bookings', id) : null;
    await require(op, permissions, booking ? placeOf(booking) : null, typeof id === 'string' ? id.slice(0, 64) : undefined, extra);
    return { booking: booking!, place: placeOf(booking!) };
  }
  const view = (r: GuestIdRecord | null) => r ? { id: r.id, docType: r.docType, masked: maskedId(r), purpose: r.purpose, capturedAt: r.capturedAt, capturedBy: r.capturedBy,
    retainUntil: r.retainUntil, ruleVersion: r.ruleVersion, status: r.status } : null;

  // Pre-GCP batch 6 (M06-02): the same key seals guest identity document pictures before they reach object storage.
  const sealBytes = (value: Buffer) => {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(value), cipher.final()]);
    return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data, keyId };
  };
  const unsealBytes = (s: { iv: string; tag: string; keyId: string }, data: Buffer) => {
    if (s.keyId !== keyId) throw new Refusal('guest_id_key_unavailable', 409);
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(s.iv, 'base64'));
    d.setAuthTag(Buffer.from(s.tag, 'base64'));
    return Buffer.concat([d.update(data), d.final()]);
  };
  const keyedDigest = (value: Buffer) => createHmac('sha256', key).update(value).digest('hex');

  return {
    policyFor, sealBytes, unsealBytes, keyedDigest,
    // Check-in hook: when the approved rule makes the ID mandatory, a check-in without a captured ID is refused.
    async requireAtCheckIn(tx: HospitalityTx, booking: RoomBooking) {
      const p = await policyFor(booking.institution);
      if (!p?.mandatoryAtCheckIn) return;
      const [held] = await tx.find('guestIds', { bookingId: booking.id });
      if (!held || held.status !== 'held') throw new Refusal('guest_id_required', 409, { number: booking.number });
    },
    async status(session: string, bookingId: string) {
      const op = await operation(session, 'accommodation.guest_id.read');
      const { booking, place } = await bookingIn(op, bookingId, [...policy.permissions.booking.read, G.reveal], core.readAs(op));
      const [record] = await store.find('guestIds', { bookingId: booking.id }, 1);
      const p = await policyFor(booking.institution);
      await store.record(event(op, 'allowed', place, booking.id, { number: booking.number, held: !!record && record.status === 'held' }));
      return { booking: { id: booking.id, number: booking.number, status: booking.status }, record: view(record ?? null),
        policy: p ? { version: p.version, docTypes: p.docTypes, purpose: p.purpose, retentionDays: p.retentionDays, mandatoryAtCheckIn: p.mandatoryAtCheckIn, fixture: p.fixture } : null,
        can: { capture: !!p && !record && can(op, G.capture, place) && (booking.status === 'confirmed' || booking.status === 'checked_in'),
          reveal: !!record && record.status === 'held' && can(op, G.reveal, place) } };
    },
    async capture(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.guest_id.capture');
      const { booking, place } = await bookingIn(op, body.booking, [G.capture]);
      const p = await policyFor(booking.institution);
      if (!p) return refuse(op, 'guest_id_policy_pending', 409, place, booking.id, { rule: 'HX-3' });
      const docType = typeof body.docType === 'string' && p.docTypes.includes(body.docType) ? body.docType : null;
      const number = typeof body.number === 'string' ? body.number.replace(/[\s-]/g, '').toUpperCase() : '';
      const invalid = !docType ? 'doc_type_not_allowed' : !numberPattern.test(number) ? 'invalid_id_number' : p.fixture && !number.startsWith('SYN') ? 'synthetic_fixture_only'
        : body.purposeAcknowledged !== true && body.purposeAcknowledged !== 'yes' ? 'purpose_acknowledgement_required' : null;
      // The refusal names the field only; the typed value is never echoed or evidenced.
      if (invalid) return refuse(op, invalid, 400, place, booking.id, { field: invalid });
      return guarded(op, place, booking.id, async tx => {
        await activeIn(tx, booking.institution, 'accommodation', ['suspended']);
        const current = (await tx.get('bookings', booking.id))!;
        if (current.status !== 'confirmed' && current.status !== 'checked_in') throw new Refusal('booking_not_open', 409, { number: current.number, status: current.status });
        const digest = digestOf(docType!, number);
        const [existing] = await tx.find('guestIds', { bookingId: current.id });
        if (existing) {
          if (existing.numberDigest === digest && existing.capturedBy === op.actor.personId) {
            await tx.append(event(op, 'allowed', place, current.id, { number: current.number, replayed: true, docType: existing.docType }));
            return { record: view(existing)!, replayed: true };
          }
          throw new Refusal('guest_id_already_captured', 409, { number: current.number });
        }
        const at = tx.now().toISOString();
        const record: GuestIdRecord = { id: randomUUID(), institution: current.institution, ...(current.jurisdiction ? { jurisdiction: current.jurisdiction } : {}), bookingId: current.id,
          bookingNumber: current.number, docType: docType!, last4: number.slice(-4), numberDigest: digest, sealed: seal(number), purpose: p.purpose, capturedBy: op.actor.personId,
          capturedAt: at, retainUntil: addDays(current.checkOut, p.retentionDays), ruleVersion: p.version, status: 'held', version: 1, ...synthetic(op) };
        if (await tx.insert('guestIds', record) === 'duplicate') throw new Refusal('guest_id_already_captured', 409, { number: current.number });
        await tx.append(event(op, 'allowed', place, current.id, { number: current.number, docType: docType!, ruleVersion: p.version, retainUntil: record.retainUntil }));
        return { record: view(record)!, replayed: false };
      });
    },
    // Full number on screen for a stated reason (room.guest.id.reveal). The reveal is evidenced; the value is not.
    async reveal(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.guest_id.reveal');
      const { booking, place } = await bookingIn(op, body.booking, [G.reveal]);
      const reason = text(body.reason, 10, 200);
      if (!reason) return refuse(op, 'reason_required', 400, place, booking.id);
      const [record] = await store.find('guestIds', { bookingId: booking.id }, 1);
      if (!record || record.status !== 'held') return refuse(op, record ? 'guest_id_erased' : 'guest_id_not_captured', 404, place, booking.id);
      const number = unseal(record.sealed);
      await store.record(event(op, 'allowed', place, booking.id, { number: booking.number, docType: record.docType, reason: redactText(reason) }));
      return { docType: record.docType, value: number, purpose: record.purpose, retainUntil: record.retainUntil };
    },
    // Retention sweep: erase every sealed value whose retention date has passed (runs on a timer in the server; idempotent).
    async purgeDue() {
      const today = istDay(core.clock());
      const due = (await store.find('guestIds', { status: 'held' }, 20000)).filter(r => r.retainUntil < today);
      let purged = 0;
      for (const r of due) {
        const done = await store.transact(async tx => {
          const at = tx.now().toISOString();
          const ok = await tx.update('guestIds', r.id, { version: r.version, status: 'held' }, { status: 'purged', purgedAt: at, purgedBy: 'retention:sweep', last4: '', numberDigest: '',
            sealed: { iv: '', tag: '', data: '', keyId: '' }, version: r.version + 1 });
          if (ok) await tx.append({ actor: 'system:retention-sweep', actorType: 'service', action: 'accommodation.guest_id.purge', outcome: 'allowed', at: tx.now(), policyVersion,
            institution: r.institution, jurisdiction: r.jurisdiction, record: r.bookingId, correlation: randomUUID(), detail: { number: r.bookingNumber, docType: r.docType, retainUntil: r.retainUntil } });
          return ok;
        });
        if (done) purged++;
      }
      return { purged };
    },
  };
}
export type GuestIds = ReturnType<typeof makeGuestIds>;

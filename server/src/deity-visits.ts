// Deity Home Booking (Calendar & Rituals, module 11; Shashi 2026-12-18): a temple sends one of its small utsava deities to a devotee's house
// for one or more days and charges per day.
//
//   rituals administrator adds a deity with a day rate and the most days per visit ──► the EO approves the rate (an EO who adds one approves
//   it in the same step) ──► desk books: deity, from and to (both days count), devotee name, phone and house address ──► each day of the visit
//   is held for that deity (one visit per deity per day, a fence document per deity-day) ──► payment (cash or UPI, at booking or later)
//   ──► send out (only when paid: who carries it, what goes with it, condition) ──► bring back (condition, everything back or not; a problem is
//   flagged to the EO, who settles it with a note) ──► done.
//   Cancel before it goes out frees the days; a paid visit's refund goes to the EO (refund.approve, never the person who cancelled).
//
// Rule DH-1 (proposed, not approved by the department): day rates need the EO; a refund needs the EO; visits up to 180 days ahead. In
// production every write is refused until the department decides it (`deity_home_rules_pending`). Every allowed and refused action writes an
// evidence event. Records of one temple only; another temple's record is refused like a missing one. Request keys make retries idempotent.
import { createHash, randomUUID } from 'node:crypto';
import type { Operation, Place } from './fund-core.ts';
import type { FundAccess } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, Retry, addDays, daysBetween, hospitalityCore, keyPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx, RecordedPayment } from './hospitality-store.ts';
import { redactText } from './evidence.ts';
import { istDay } from './settlement.ts';

export type DeityHistory = { at: string; by: string; action: string; detail?: Record<string, string | number | boolean> };
export type HomeDeity = {
  id: string; institution: string; jurisdiction?: string; requestKey: string; name: string; nameKey: string; note?: string;
  // The approved rate and day limit (none until the EO approves the first one) and a change waiting for the EO.
  rateMinor?: number; maxDays?: number;
  pending?: { rateMinor: number; maxDays: number; by: string; role: string; at: string };
  // Phase 8: online eligibility, set only by an approved stay-governance change (kind online_deity: administrator asks, EO approves, DC approves); the EO may suspend. Absent = counter only.
  online?: { enabled: boolean; decidedAt: string; suspended?: { at: string; by: string; reason: string } };
  status: 'active' | 'paused'; version: number; history: DeityHistory[]; createdBy: string; createdAt: string; synthetic?: boolean;
};
// Payment status is kept apart from the reservation: a held visit is a reservation, never a payment. Only a recorded counter payment is 'paid'.
export type DeityPaymentState = 'due_at_temple' | 'paid' | 'released_unpaid' | 'refund_pending' | 'refund_approved' | 'refund_refused';
export function deityPaymentState(v: { status: string; payment?: unknown; cancel?: { refund?: { status: string } } }): DeityPaymentState {
  if (v.status === 'cancelled') return !v.payment || !v.cancel?.refund ? 'released_unpaid' : v.cancel.refund.status === 'pending' ? 'refund_pending' : v.cancel.refund.status === 'approved' ? 'refund_approved' : 'refund_refused';
  return v.payment ? 'paid' : 'due_at_temple';
}
export const DEITY_PAYMENT_WORDS: Record<DeityPaymentState, string> = {
  due_at_temple: 'Payment due at the temple', paid: 'Paid', released_unpaid: 'Cancelled, nothing was paid and nothing is refundable',
  refund_pending: 'Cancelled, refund waiting for the EO', refund_approved: 'Cancelled, refund approved', refund_refused: 'Cancelled, refund refused' };
export type DeityVisitStatus = 'booked' | 'paid' | 'out' | 'returned' | 'cancelled';
export type DeityVisit = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string;
  deityId: string; deityName: string; from: string; to: string; days: string[]; rateMinor: number; amountMinor: number;
  devotee: { name: string; phone: string; address: string }; occasion?: string; priest?: string;
  status: DeityVisitStatus;
  payment?: RecordedPayment & { by: string; at: string };
  sendOut?: { by: string; at: string; carriedBy: string; items: string; condition: string; vehicle?: string };
  returned?: { by: string; at: string; receivedBy: string; condition: string; allBack: boolean; note?: string; issue: boolean;
    settled?: { by: string; at: string; note: string } };
  cancel?: { by: string; role: string; at: string; reason: string;
    refund?: { amountMinor: number; status: 'pending' | 'approved' | 'rejected'; by?: string; at?: string; note?: string } };
  // Phase 8: a visit asked for on the temple's public page is held unpaid until holdUntil, then released by the sweep (the devotee pays at the temple).
  channel?: 'online'; holdUntil?: string;
  bookedBy: string; bookedRole: string; bookedAt: string; version: number; history: DeityHistory[]; synthetic?: boolean;
};
export type DeityDay = { key: string; institution: string; deityId: string; day: string; visitId?: string; version: number };

export const deityHomeRule = { id: 'DH-1', title: 'Deity home visits',
  rule: 'The rituals administrator adds each deity with a rate per day and the most days per visit; the Executive Officer approves the rate. A visit is charged per day, both ends counted. The deity goes out only when the visit is paid. A paid visit that is cancelled is refunded only when the EO approves.',
  status: 'Owner request (Shashi, 2026-12-18); awaiting the department' } as const;
export const deityHomePermissions = {
  configure: ['slot.configure'], rateApprove: 'tariff.approve', refundApprove: 'refund.approve',
  book: ['ritual.schedule.propose', 'ritual.fulfil', 'slot.configure'],
  move: ['ritual.schedule.propose', 'ritual.fulfil', 'slot.configure'],
  cancel: ['ritual.schedule.propose', 'slot.configure'],
  read: ['ritual.schedule.propose', 'ritual.fulfil', 'slot.configure', 'temple.operations.read', 'audit.read'],
  approverRead: ['tariff.approve', 'refund.approve'],
} as const;
const P = deityHomePermissions;
const horizonDays = 180, maxDaysCap = 30, maxRateRupees = 100000, holdHours = 24;
const phonePattern = /^[6-9]\d{9}$/;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>): DeityHistory => ({ at, by, action, ...(detail ? { detail } : {}) });
const dayKey = (deityId: string, day: string) => deityId + ':' + day;
const intOf = (v: unknown, min: number, max: number) => { const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,6}$/.test(v.trim()) ? Number(v.trim()) : NaN; return Number.isInteger(n) && n >= min && n <= max ? n : null; };
export const visitDays = (from: string, to: string) => Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));

export function makeDeityVisits(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, readAs, activeIn, parsePayment } = core;
  const production = !!options.production;
  const keyOf = (b: Record<string, unknown>) => typeof b.requestKey === 'string' && keyPattern.test(b.requestKey) ? b.requestKey : null;
  const numberFor = async (tx: HospitalityTx, institution: string) => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'DEITY-HOME');
    return `${temple?.registryCode ?? institution}/DHB/${String(seq).padStart(6, '0')}`;
  };
  async function gate(op: Operation, place: Place, record?: string) {
    if (production) return refuse(op, 'deity_home_rules_pending', 409, place, record ?? place.id, { rule: deityHomeRule.id });
  }
  async function load<K extends 'deityHomeDeities' | 'deityHomeVisits'>(kind: K, id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  // A temple record of the actor's own temple, or a refusal that does not reveal another temple's record.
  async function own<K extends 'deityHomeDeities' | 'deityHomeVisits'>(op: Operation, kind: K, id: unknown, permissions: readonly string[], extra?: Record<string, unknown>) {
    const { doc, ref } = await load(kind, id);
    const place = doc && doc.institution === op.actor.assignment?.institution ? placeOf(doc) : null;
    await require(op, [...permissions], place, ref, extra);
    return { doc: doc!, place: place! };
  }
  const approvesRates = (op: Operation, place: Place) => can(op, P.rateApprove, place, { initiatorPersonId: 'another-person', amountMinor: 0 });

  // ---------------- Deities and day rates ----------------
  async function addDeity(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.deity.add');
    const { temple, place } = await core.ownTemple(op, [...P.configure]);
    await gate(op, place);
    const requestKey = keyOf(body), name = text(body.name, 3, 60), note = body.note === undefined || body.note === '' ? undefined : text(body.note, 3, 200);
    const rateMinor = toPaise(body.rate), maxDays = intOf(body.maxDays, 1, maxDaysCap);
    const invalid = !requestKey ? 'request_key_required' : !name ? 'invalid_name' : note === null ? 'invalid_note'
      : rateMinor === null || rateMinor <= 0 || rateMinor > maxRateRupees * 100 ? 'invalid_rate' : !maxDays ? 'invalid_max_days' : null;
    if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid === 'invalid_rate' ? 'rate' : invalid === 'invalid_max_days' ? 'maxDays' : invalid === 'invalid_note' ? 'note' : 'name' });
    const me = op.actor.personId, iso = op.at.toISOString(), self = approvesRates(op, place);
    return guarded(op, place, temple.id, async tx => {
      const [seen] = await tx.find('deityHomeDeities', { institution: temple.id, requestKey });
      if (seen) { await tx.append(event(op, 'allowed', place, seen.id, { deity: seen.id, replayed: true })); return { deity: seen, replayed: true }; }
      await activeIn(tx, temple.id, 'rituals');
      const terms = { rateMinor: rateMinor!, maxDays: maxDays! };
      const deity: HomeDeity = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, requestKey: requestKey!, name: name!, nameKey: name!.toLowerCase(),
        ...(note ? { note } : {}), ...(self ? terms : { pending: { ...terms, by: me, role: op.actor.assignment!.role, at: iso } }),
        status: 'active', version: 1, createdBy: me, createdAt: iso,
        history: [entry(me, iso, 'added', terms), ...(self ? [entry(me, iso, 'rate approved', { ...terms, byExecutiveOfficer: true })] : [])], ...synthetic(op) };
      if (await tx.insert('deityHomeDeities', deity) === 'duplicate') throw new Refusal('deity_name_taken', 409, { field: 'name' });
      await tx.append(event(op, 'allowed', place, deity.id, { deity: deity.id, name: deity.name, rateMinor: rateMinor!, maxDays: maxDays!, approvedAtOnce: self }));
      return { deity, replayed: false };
    });
  }
  async function changeRate(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.deity.rate');
    const { doc, place } = await own(op, 'deityHomeDeities', body.deity, P.configure);
    await gate(op, place, doc.id);
    const rateMinor = toPaise(body.rate), maxDays = intOf(body.maxDays, 1, maxDaysCap);
    if (rateMinor === null || rateMinor <= 0 || rateMinor > maxRateRupees * 100) return refuse(op, 'invalid_rate', 400, place, doc.id, { field: 'rate' });
    if (!maxDays) return refuse(op, 'invalid_max_days', 400, place, doc.id, { field: 'maxDays' });
    const me = op.actor.personId, iso = op.at.toISOString(), self = approvesRates(op, place), terms = { rateMinor, maxDays };
    return guarded(op, place, doc.id, async tx => {
      const d = (await tx.get('deityHomeDeities', doc.id))!;
      if (!self && d.pending) throw new Refusal('rate_change_waiting', 409, {});
      const set: Partial<HomeDeity> = self ? { ...terms, version: d.version + 1, history: [...d.history, entry(me, iso, 'rate approved', { ...terms, byExecutiveOfficer: true })] }
        : { pending: { ...terms, by: me, role: op.actor.assignment!.role, at: iso }, version: d.version + 1, history: [...d.history, entry(me, iso, 'rate change asked', terms)] };
      if (!await tx.update('deityHomeDeities', d.id, { version: d.version }, set, self ? ['pending'] : [])) throw new Retry();
      await tx.append(event(op, 'allowed', place, d.id, { deity: d.id, ...terms, approvedAtOnce: self }));
      return { deity: { ...d, ...set, ...(self ? { pending: undefined } : {}) } as HomeDeity };
    });
  }
  async function decideRate(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.deity.rate.decide');
    const { doc: found, ref } = await load('deityHomeDeities', body.deity);
    const place = found && found.institution === op.actor.assignment?.institution ? placeOf(found) : null;
    if (found && place && found.pending?.by === op.actor.personId && approvesRates(op, place)) return refuse(op, 'second_person_required', 409, place, found.id);
    await require(op, [P.rateApprove], place, ref, { initiatorPersonId: found?.pending?.by ?? 'x', amountMinor: 0 });
    const doc = found!;
    await gate(op, place!, doc.id);
    const outcome = body.outcome === 'approved' || body.outcome === 'rejected' ? body.outcome : null;
    if (!outcome) return refuse(op, 'invalid_outcome', 400, place!, doc.id);
    const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 3, 200);
    if (note === null) return refuse(op, 'invalid_note', 400, place!, doc.id, { field: 'note' });
    const me = op.actor.personId, iso = op.at.toISOString();
    return guarded(op, place!, doc.id, async tx => {
      const d = (await tx.get('deityHomeDeities', doc.id))!;
      if (!d.pending) throw new Refusal('nothing_to_decide', 409, {});
      const terms = { rateMinor: d.pending.rateMinor, maxDays: d.pending.maxDays };
      const set: Partial<HomeDeity> = { ...(outcome === 'approved' ? terms : {}), version: d.version + 1,
        history: [...d.history, entry(me, iso, outcome === 'approved' ? 'rate approved' : 'rate rejected', { ...terms, ...(note ? { note } : {}) })] };
      if (!await tx.update('deityHomeDeities', d.id, { version: d.version }, set, ['pending'])) throw new Retry();
      await tx.append(event(op, 'allowed', place!, d.id, { deity: d.id, outcome, ...terms, ...(note ? { note: redactText(note, 200) } : {}) }));
      return { deity: { ...d, ...set, pending: undefined } as HomeDeity };
    });
  }
  async function setDeityStatus(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.deity.status');
    const { doc, place } = await own(op, 'deityHomeDeities', body.deity, P.configure);
    await gate(op, place, doc.id);
    const status = body.status === 'active' || body.status === 'paused' ? body.status as HomeDeity['status'] : null;
    if (!status) return refuse(op, 'invalid_status', 400, place, doc.id);
    const me = op.actor.personId, iso = op.at.toISOString();
    return guarded(op, place, doc.id, async tx => {
      const d = (await tx.get('deityHomeDeities', doc.id))!;
      if (d.status === status) return { deity: d };
      const set = { status, version: d.version + 1, history: [...d.history, entry(me, iso, status === 'paused' ? 'paused' : 'bookable again')] };
      if (!await tx.update('deityHomeDeities', d.id, { version: d.version }, set)) throw new Retry();
      await tx.append(event(op, 'allowed', place, d.id, { deity: d.id, status }));
      return { deity: { ...d, ...set } };
    });
  }

  // ---------------- Visits ----------------
  async function book(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.deity.book');
    const { temple, place } = await core.ownTemple(op, [...P.book]);
    await gate(op, place);
    return bookAs(op, temple, place, body, false);
  }
  // The temple's public page books through the same rules (anonymous actor; online eligibility and the temple-wide switch are checked by the caller).
  async function bookAs(op: Operation, temple: { id: string; jurisdiction?: string; registryCode?: string }, place: Place, body: Record<string, unknown>, pub: boolean) {
    const requestKey = keyOf(body), today = istDay(op.at);
    const { doc: deity } = await load('deityHomeDeities', body.deity);
    const from = validDay(body.from) ? body.from : null, to = validDay(body.to) ? body.to : null;
    const name = text(body.name, 2, 80), address = text(body.address, 8, 300);
    const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '').replace(/^(\+91|0)/, '') : '';
    const occasion = body.occasion === undefined || body.occasion === '' ? undefined : text(body.occasion, 2, 80);
    const priest = typeof body.priest === 'string' && /^[A-Za-z0-9._:@-]{3,80}$/.test(body.priest) ? body.priest : undefined;
    const days = from && to && to >= from ? visitDays(from, to) : [];
    // Phase 8: a booking that comes from the online channel needs the deity's own online approval (default: counter only) and is refused while the EO has paused it.
    const online = pub || body.channel === 'online';
    const invalid = !requestKey ? 'request_key_required' : !deity || deity.institution !== temple.id ? 'deity_not_found'
      : online && (!deity.online?.enabled || deity.online.suspended) ? 'deity_not_online'
      : deity.rateMinor === undefined ? 'deity_rate_not_approved' : deity.status !== 'active' ? 'deity_paused'
      : !from ? 'invalid_from' : !to || to < from ? 'invalid_to' : from < today ? 'visit_in_past' : to > addDays(today, horizonDays) ? 'visit_too_far_ahead'
      : days.length > deity.maxDays! ? 'too_many_days' : !name ? 'invalid_name' : !phonePattern.test(phone) ? 'invalid_devotee_phone' : !address ? 'invalid_address'
      : occasion === null ? 'invalid_occasion' : null;
    const fieldOf: Record<string, string> = { deity_not_found: 'deity', deity_rate_not_approved: 'deity', deity_paused: 'deity', deity_not_online: 'deity', invalid_from: 'from', visit_in_past: 'from', invalid_to: 'to',
      visit_too_far_ahead: 'to', too_many_days: 'to', invalid_name: 'name', invalid_devotee_phone: 'phone', invalid_address: 'address', invalid_occasion: 'occasion' };
    if (invalid) return refuse(op, invalid, invalid === 'deity_not_found' ? 404 : invalid.startsWith('deity_') ? 409 : 400, place, deity?.id ?? temple.id,
      { field: fieldOf[invalid] ?? 'requestKey', ...(invalid === 'too_many_days' ? { maxDays: deity!.maxDays! } : {}) });
    const amountMinor = deity!.rateMinor! * days.length;
    const later = pub || !body.payment || (typeof body.payment === 'object' && (body.payment as Record<string, unknown>).mode === 'later');
    const payment = later ? null : parsePayment(body, ['cash', 'upi'], amountMinor);
    if (payment && 'invalid' in payment) return refuse(op, payment.invalid, 400, place, deity!.id, { field: 'payment.mode' });
    const me = pub ? 'public:online' : op.actor.personId, iso = op.at.toISOString();
    const print = fingerprint({ deity: deity!.id, from, to, name, phone, address, occasion, priest, payment, online });
    return guarded(op, place, deity!.id, async tx => {
      const [seen] = await tx.find('deityHomeVisits', { institution: temple.id, requestKey });
      if (seen) {
        if (seen.fingerprint !== print || seen.bookedBy !== me) throw new Refusal('request_key_reused', 409, { number: seen.number });
        await tx.append(event(op, 'allowed', place, seen.id, { visit: seen.id, number: seen.number, replayed: true }));
        return { visit: seen, replayed: true };
      }
      await activeIn(tx, temple.id, 'rituals');
      const d = (await tx.get('deityHomeDeities', deity!.id))!;
      if (d.status !== 'active' || d.rateMinor !== deity!.rateMinor) throw new Refusal('charge_changed', 409, { field: 'deity' });
      const id = randomUUID();
      // Hold every day of the visit for this deity: a day already held by another live visit refuses the whole booking.
      const held = await Promise.all(days.map(day => tx.get('deityHomeDays', dayKey(d.id, day))));
      const taken = days.filter((_, i) => held[i]?.visitId);
      if (taken.length) throw new Refusal('deity_already_booked', 409, { field: 'from', days: taken.join(',') });
      for (const [i, day] of days.entries()) {
        const doc = held[i];
        if (!doc) { if (await tx.insert('deityHomeDays', { key: dayKey(d.id, day), institution: temple.id, deityId: d.id, day, visitId: id, version: 1 }) === 'duplicate') throw new Retry(); }
        else if (!await tx.update('deityHomeDays', doc.key, { version: doc.version }, { visitId: id, version: doc.version + 1 })) throw new Retry();
      }
      const visit: DeityVisit = { id, institution: temple.id, jurisdiction: temple.jurisdiction, number: await numberFor(tx, temple.id), requestKey: requestKey!, fingerprint: print,
        deityId: d.id, deityName: d.name, from: from!, to: to!, days, rateMinor: d.rateMinor!, amountMinor, devotee: { name: name!, phone, address: address! },
        ...(occasion ? { occasion } : {}), ...(priest ? { priest } : {}), status: payment ? 'paid' : 'booked',
        ...(payment ? { payment: { ...payment, by: me, at: iso } } : {}),
        ...(online ? { channel: 'online' as const, ...(payment ? {} : { holdUntil: new Date(op.at.getTime() + holdHours * 3_600_000).toISOString() }) } : {}),
        bookedBy: me, bookedRole: pub ? 'devotee-online' : op.actor.assignment!.role, bookedAt: iso, version: 1,
        history: [entry(me, iso, 'booked', { days: days.length, amountMinor, ...(online ? { online: true } : {}) }), ...(payment ? [entry(me, iso, 'paid', { mode: payment.mode, amountMinor })] : [])], ...synthetic(op) };
      await tx.insert('deityHomeVisits', visit);
      await tx.append(event(op, 'allowed', place, visit.id, { visit: visit.id, number: visit.number, deity: d.id, from: from!, to: to!, days: days.length, amountMinor, paid: !!payment }));
      return { visit, replayed: false };
    });
  }
  // One step on a visit, checked against its current status inside the transaction.
  async function step(op: Operation, visitId: unknown, permissions: readonly string[], from: DeityVisitStatus[], change: (v: DeityVisit, me: string, iso: string) => Partial<DeityVisit>,
    detail: (v: DeityVisit) => Record<string, string | number | boolean>, extra?: Record<string, unknown>, release = false) {
    const { doc, place } = await own(op, 'deityHomeVisits', visitId, permissions, extra);
    await gate(op, place, doc.id);
    const me = op.actor.personId, iso = op.at.toISOString();
    return guarded(op, place, doc.id, async tx => {
      const v = (await tx.get('deityHomeVisits', doc.id))!;
      if (!from.includes(v.status)) throw new Refusal('visit_status_changed', 409, { status: v.status });
      await activeIn(tx, v.institution, 'rituals', ['suspended']);
      const set = change(v, me, iso);
      if (release) for (const day of v.days) {
        const d = await tx.get('deityHomeDays', dayKey(v.deityId, day));
        if (d?.visitId === v.id && !await tx.update('deityHomeDays', d.key, { version: d.version }, { version: d.version + 1 }, ['visitId'])) throw new Retry();
      }
      if (!await tx.update('deityHomeVisits', v.id, { version: v.version }, { ...set, version: v.version + 1 })) throw new Retry();
      const next = { ...v, ...set, version: v.version + 1 } as DeityVisit;
      await tx.append(event(op, 'allowed', place, v.id, { visit: v.id, number: v.number, ...detail(next) }));
      return { visit: next };
    });
  }
  async function pay(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.deity.pay');
    const { doc, place } = await own(op, 'deityHomeVisits', body.visit, P.book);
    const payment = parsePayment(body, ['cash', 'upi'], doc.amountMinor);
    if (!payment || 'invalid' in payment) return refuse(op, payment ? payment.invalid : 'payment_mode_required', 400, place, doc.id, { field: 'payment.mode' });
    return step(op, doc.id, P.book, ['booked'], (v, me, iso) => ({ status: 'paid', payment: { ...payment, by: me, at: iso }, history: [...v.history, entry(me, iso, 'paid', { mode: payment.mode, amountMinor: v.amountMinor })] }),
      v => ({ mode: v.payment!.mode, amountMinor: v.amountMinor }));
  }
  async function sendOut(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.deity.send');
    const carriedBy = text(body.carriedBy, 2, 80), items = text(body.items, 2, 200), condition = text(body.condition, 2, 200);
    const vehicle = body.vehicle === undefined || body.vehicle === '' ? undefined : text(body.vehicle, 2, 30);
    const { doc, place } = await own(op, 'deityHomeVisits', body.visit, P.move);
    const today = istDay(op.at);
    const invalid = doc.status === 'booked' ? 'visit_not_paid' : !carriedBy ? 'invalid_carrier' : !items ? 'invalid_items' : !condition ? 'invalid_condition' : vehicle === null ? 'invalid_vehicle'
      : today < addDays(doc.from, -1) ? 'too_early_to_send' : today > doc.to ? 'visit_days_over' : null;
    if (invalid) return refuse(op, invalid, invalid === 'visit_not_paid' || invalid === 'too_early_to_send' || invalid === 'visit_days_over' ? 409 : 400, place, doc.id,
      { field: ({ invalid_carrier: 'carriedBy', invalid_items: 'items', invalid_condition: 'condition', invalid_vehicle: 'vehicle' } as Record<string, string>)[invalid] ?? 'visit' });
    return step(op, doc.id, P.move, ['paid'], (v, me, iso) => ({ status: 'out', sendOut: { by: me, at: iso, carriedBy: carriedBy!, items: items!, condition: condition!, ...(vehicle ? { vehicle } : {}) },
      history: [...v.history, entry(me, iso, 'sent out', { carriedBy: carriedBy! })] }), () => ({ carriedBy: carriedBy! }));
  }
  async function bringBack(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.deity.return');
    const receivedBy = text(body.receivedBy, 2, 80), condition = text(body.condition, 2, 200);
    const allBack = body.allBack === 'yes' ? true : body.allBack === 'no' ? false : null;
    const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 3, 300);
    const { doc, place } = await own(op, 'deityHomeVisits', body.visit, P.move);
    const conditionOk = body.conditionOk === 'yes' ? true : body.conditionOk === 'no' ? false : null;
    const invalid = !receivedBy ? 'invalid_receiver' : conditionOk === null ? 'condition_choice_required' : !condition ? 'invalid_condition' : allBack === null ? 'all_back_required'
      : note === null ? 'invalid_note' : (!allBack || !conditionOk) && !note ? 'problem_note_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, doc.id, { field: ({ invalid_receiver: 'receivedBy', condition_choice_required: 'conditionOk', invalid_condition: 'condition', all_back_required: 'allBack' } as Record<string, string>)[invalid] ?? 'note' });
    const issue = !allBack || !conditionOk;
    return step(op, doc.id, P.move, ['out'], (v, me, iso) => ({ status: 'returned', returned: { by: me, at: iso, receivedBy: receivedBy!, condition: condition!, allBack: allBack!, issue, ...(note ? { note } : {}) },
      history: [...v.history, entry(me, iso, issue ? 'back, with a problem' : 'back at the temple', { allBack: allBack! })] }), () => ({ issue, allBack: allBack! }), undefined, true);
  }
  async function settleIssue(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.deity.issue.settle');
    const note = text(body.note, 5, 300);
    const { doc, place } = await own(op, 'deityHomeVisits', body.visit, [P.refundApprove], { initiatorPersonId: 'another-person', amountMinor: 0 });
    if (!note) return refuse(op, 'note_required', 400, place, doc.id, { field: 'note' });
    if (!doc.returned?.issue || doc.returned.settled) return refuse(op, 'no_open_issue', 409, place, doc.id);
    return step(op, doc.id, [P.refundApprove], ['returned'], (v, me, iso) => ({ returned: { ...v.returned!, settled: { by: me, at: iso, note: note! } }, history: [...v.history, entry(me, iso, 'problem settled')] }),
      () => ({ note: redactText(note!, 300) }), { initiatorPersonId: 'another-person', amountMinor: 0 });
  }
  async function cancel(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.deity.cancel');
    const reason = text(body.reason, 5, 250);
    const { doc, place } = await own(op, 'deityHomeVisits', body.visit, P.cancel);
    if (!reason) return refuse(op, 'reason_required', 400, place, doc.id, { field: 'reason' });
    return step(op, doc.id, P.cancel, ['booked', 'paid'], (v, me, iso) => ({ status: 'cancelled',
      cancel: { by: me, role: op.actor.assignment!.role, at: iso, reason: reason!, ...(v.payment ? { refund: { amountMinor: v.amountMinor, status: 'pending' as const } } : {}) },
      history: [...v.history, entry(me, iso, 'cancelled', v.payment ? { refundAsked: v.amountMinor } : undefined)] }), v => ({ refund: !!v.payment, reason: redactText(reason!, 250) }), undefined, true);
  }
  async function decideRefund(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.deity.refund');
    const { doc: found, ref } = await load('deityHomeVisits', body.visit);
    const place = found && found.institution === op.actor.assignment?.institution ? placeOf(found) : null;
    const initiator = found?.cancel?.by ?? 'x';
    if (found && place && initiator === op.actor.personId && can(op, P.refundApprove, place, { initiatorPersonId: 'another-person', amountMinor: found.amountMinor })) return refuse(op, 'second_person_required', 409, place, found.id);
    await require(op, [P.refundApprove], place, ref, { initiatorPersonId: initiator, amountMinor: found?.amountMinor ?? 0 });
    const outcome = body.outcome === 'approved' || body.outcome === 'rejected' ? body.outcome : null;
    const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 3, 200);
    if (!outcome || note === null) return refuse(op, !outcome ? 'invalid_outcome' : 'invalid_note', 400, place!, found!.id, { field: !outcome ? 'outcome' : 'note' });
    if (found!.cancel?.refund?.status !== 'pending') return refuse(op, 'nothing_to_decide', 409, place!, found!.id);
    return step(op, found!.id, [P.refundApprove], ['cancelled'], (v, me, iso) => ({ cancel: { ...v.cancel!, refund: { ...v.cancel!.refund!, status: outcome, by: me, at: iso, ...(note ? { note } : {}) } },
      history: [...v.history, entry(me, iso, outcome === 'approved' ? 'refund approved' : 'refund refused', { amountMinor: v.amountMinor })] }),
      () => ({ outcome, amountMinor: found!.amountMinor }), { initiatorPersonId: initiator, amountMinor: found!.amountMinor });
  }

  // ---------------- Reads ----------------
  async function reader(session: string, action: string) {
    const op = await operation(session, action);
    const institution = op.actor.assignment?.institution;
    const temple = institution ? await options.registry.temple(institution) : null;
    const place = temple ? { id: temple.id, jurisdiction: temple.jurisdiction } : null;
    const ok = place && ([...P.read].some(p => can(op, p, place)) || P.approverRead.some(p => can(op, p, place, readAs(op))));
    if (!ok) await require(op, [...P.read], place, temple?.id);
    return { op, temple: temple!, place: place! };
  }
  function abilities(op: Operation, place: Place) {
    const approver = { initiatorPersonId: 'another-person', amountMinor: 0 };
    return { configure: P.configure.some(p => can(op, p, place)), approveRates: can(op, P.rateApprove, place, approver), approveRefunds: can(op, P.refundApprove, place, approver),
      book: P.book.some(p => can(op, p, place)), move: P.move.some(p => can(op, p, place)), cancel: P.cancel.some(p => can(op, p, place)) };
  }
  async function overview(session: string) {
    const { op, temple, place } = await reader(session, 'ritual.deity.read');
    const today = istDay(op.at);
    const [deities, visits, module] = await Promise.all([store.find('deityHomeDeities', { institution: temple.id }), store.find('deityHomeVisits', { institution: temple.id }), core.moduleOf(temple.id, 'rituals')]);
    deities.sort((a, b) => a.name.localeCompare(b.name));
    visits.sort((a, b) => a.from.localeCompare(b.from) || a.number.localeCompare(b.number));
    return { temple: { id: temple.id, name: temple.name }, today, me: op.actor.personId, can: abilities(op, place), moduleActive: module.state === 'active', deities, visits, rule: deityHomeRule };
  }
  async function visit(session: string, id: string) {
    const { op, temple, place } = await reader(session, 'ritual.deity.read');
    const v = uuidPattern.test(id) ? await store.get('deityHomeVisits', id) : null;
    if (!v || v.institution !== temple.id) return refuse(op, 'not_found', 404, place, id.slice(0, 64));
    const deity = await store.get('deityHomeDeities', v.deityId);
    return { temple: { id: temple.id, name: temple.name, registryCode: temple.registryCode }, today: istDay(op.at), me: op.actor.personId, can: abilities(op, place), visit: v, deity };
  }
  // ---------------- The temple's public page (Phase 8) ----------------
  // What a devotee may see: the deities this temple offers online (approved online eligibility, not paused, not suspended, an approved rate) and which days are taken. No names or addresses.
  async function publicInfo(temple: { id: string }, now: Date) {
    const today = istDay(now), last = addDays(today, horizonDays);
    const deities = (await store.find('deityHomeDeities', { institution: temple.id }, 500))
      .filter(d => d.status === 'active' && d.rateMinor !== undefined && d.online?.enabled && !d.online.suspended);
    const days = await store.find('deityHomeDays', { institution: temple.id }, 20000);
    return { today, lastDay: last, holdHours, deities: deities.sort((a, b) => a.name.localeCompare(b.name)).map(d => ({ id: d.id, name: d.name, ...(d.note ? { note: d.note } : {}), rateMinor: d.rateMinor!, maxDays: d.maxDays!,
      takenDays: days.filter(x => x.deityId === d.id && x.visitId && x.day >= today && x.day <= last).map(x => x.day).sort() })) };
  }
  // A devotee's own visit: the temple's number and the mobile number given when booking; the address is never returned.
  async function publicStatus(temple: { id: string }, number: unknown, phoneRaw: unknown) {
    const phone = typeof phoneRaw === 'string' ? phoneRaw.replace(/[\s-]/g, '').replace(/^(\+91|0)/, '') : '';
    const n = typeof number === 'string' ? number.trim().slice(0, 60) : '';
    const [v] = n && phonePattern.test(phone) ? (await store.find('deityHomeVisits', { institution: temple.id, number: n }, 1)) : [];
    if (!v || v.devotee.phone !== phone) return null;
    return { number: v.number, deity: v.deityName, from: v.from, to: v.to, days: v.days.length, amountMinor: v.amountMinor, status: v.status, online: v.channel === 'online',
      paymentStatus: deityPaymentState(v), ...(v.payment || v.status === 'cancelled' ? {} : { amountDueMinor: v.amountMinor, paymentNote: 'Not paid yet. Pay at the temple counter; the days are only held for you.' }),
      ...(v.status === 'booked' && v.holdUntil ? { holdUntil: v.holdUntil } : {}) };
  }
  // Release the days of an online visit nobody paid for within the hold. Each visit once: conditional on it still being 'booked'.
  async function sweepHolds() {
    const now = core.clock(), due = (await store.find('deityHomeVisits', { status: 'booked' }, 5000)).filter(v => v.channel === 'online' && v.holdUntil && v.holdUntil <= now.toISOString());
    let released = 0;
    for (const v of due) {
      const done = await store.transact(async tx => {
        const f = await tx.get('deityHomeVisits', v.id);
        if (!f || f.status !== 'booked' || f.payment) return false;
        const at = tx.now().toISOString();
        for (const day of f.days) {
          const d = await tx.get('deityHomeDays', dayKey(f.deityId, day));
          if (d?.visitId === f.id && !await tx.update('deityHomeDays', d.key, { version: d.version }, { version: d.version + 1 }, ['visitId'])) throw new Retry();
        }
        const set = { status: 'cancelled' as const, cancel: { by: 'system:hold-expired', role: 'system', at, reason: 'Not paid within the hold' }, version: f.version + 1,
          history: [...f.history, entry('system:hold-expired', at, 'hold expired', { holdHours })] };
        if (!await tx.update('deityHomeVisits', f.id, { version: f.version }, set)) throw new Retry();
        return true;
      }).catch(() => false);
      if (done) released++;
    }
    return released;
  }
  return { addDeity, changeRate, decideRate, setDeityStatus, book, bookAs, pay, sendOut, bringBack, settleIssue, cancel, decideRefund, overview, visit, publicInfo, publicStatus, sweepHolds };
}
export type DeityVisits = ReturnType<typeof makeDeityVisits>;

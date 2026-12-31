import { itmsIdentity } from './temple-profile.ts';
// Calendar and ritual fulfilment (module 11): the ritual lead picks one of the temple's own approved sevas and schedules dated occurrences
// (once, daily, weekly, on the days of a festival or on every occurrence of a tithi from an approved calendar source) in Asia/Kolkata
// wall-clock time; the executive officer declares whole-day temple blackouts, which no occurrence may fall on; the ritual lead assigns an
// eligible, qualified priest, never to two overlapping rituals (at this temple or, without disclosing it, at another temple the priest
// serves); the assigned priest (or the ritual lead on their behalf) records fulfilment, or the ritual lead reschedules or cancels:
//     approved seva ──► occurrence(s) (blackout days skipped) ──► priest assigned ──► fulfilled | rescheduled | cancelled
//     cancelled ──► matching devotee booking slots closed ──► refund requests in the existing refund workflow ──► reconciliation
// Changes are notified to the people concerned (in-app inbox and the delivery adapter, deduplicated, retried with backoff).
// Rules are the CR-1 … CR-12 settings (src/rituals-policy.ts) in effect for the temple's district; in production every write is refused until
// the department has decided all of them. Every allowed and refused action writes an evidence event on the shared chain (forwarded through
// the outbox to the reporting mart). Calendar days and priest days carry version fences so racing writes are serialized and re-checked.
import { createHash, randomUUID } from 'node:crypto';
import type { Account } from './access.ts';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import type { Operation, Place } from './fund-core.ts';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, addDays, hospitalityCore, istInstant, keyPattern, text, timePattern, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityTx, HospitalityStore, RitualCalendarRef, RitualDay, RitualImpact, RitualNotification, RitualOccurrence, RitualRequest, RitualSeries, RitualSource, RitualSubstitution } from './hospitality-store.ts';
import type { Definition } from './offerings.ts';
import { reviewOf } from './offerings.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import type { Assignment } from './roles.ts';
import { makeRitualConfig, personPattern, profileKey, settingsFor, sourcesFor, upcoming } from './rituals-calendar.ts';
import type { EffectiveSettings } from './rituals-calendar.ts';
import { blackoutCategoryLabels, cancelCategoryLabels, notifyEventLabels, ritualRules, ritualsPending, ritualsPolicy, tithiNames } from './rituals-policy.ts';
import type { RitualSettings } from './rituals-policy.ts';
import type { DevoteeNotices } from './devotee-notices.ts';
import { istDay } from './settlement.ts';
import { windowClash } from './ritual-windows.ts';
import type { CatalogueItem } from './ticketing.ts';

// The temple's darshan and seva catalogue (read only): items by ID and by temple, and statewide definitions for adopted items.
export type RitualCatalogue = {
  item(id: string): Promise<CatalogueItem | null>;
  list(scope: { institution: string; jurisdiction?: string }): Promise<CatalogueItem[]>;
  definition?(id: string): Promise<Definition | null>;
  // Phase 8: every tariff revision of one item (the price of a complimentary place is read from the approved tariff, never typed).
  revisions?(item: CatalogueItem): Promise<{ id: string; amountMinor: number; effectiveOn: string; approval?: unknown }[]>;
};
export type RitualWorkforce = (institution: string) => Promise<(Pick<Account, 'personId' | 'enabled' | 'assignments'> & Partial<Pick<Account, 'suspended'>>)[]>;
// Devotee bookings of the same seva (ticketing slots, orders and the existing refund workflow; src/ritual-bookings.ts). Synthetic payments only.
export type AffectedBookings = {
  slots: { id: string; start: string; end: string; status: 'open' | 'closed' }[];
  orders: { orderId: string; slotId: string; receiptNumber?: string; amountMinor: number; status: string; refundId?: string; consentKey?: string }[];
};
export type RitualBookingLink = {
  affected(input: { institution: string; itemId: string; day: string; start: string; end: string; occurrenceId?: string }): Promise<AffectedBookings>;
  // Phase 8: the explicit link. openSlot creates the booking slot that belongs to one occurrence (capacity shared by counter and online sales);
  // bookingsOf lists the confirmed bookings on that slot.
  openSlot(input: { occurrenceId: string; institution: string; jurisdiction?: string; itemId: string; kind: 'seva' | 'darshan'; day: string; start: string; end: string; capacity: number; by: string; onlineClosesAt?: string }): Promise<{ result: 'saved' | 'conflict' | 'closed'; slotId: string }>;
  bookingsOf(input: { slotId: string; institution: string }): Promise<{ bookingId: string; orderId: string; quantity: number; amountMinor: number; receiptNumber?: string; onBehalfAllowed: boolean }[]>;
  adjustCapacity(input: { slotId: string; institution: string; by: string; delta: number; reason: string }): Promise<'saved' | 'unlimited' | 'no_capacity' | 'failed'>;
  closeSlot(input: { slotId: string; institution: string; jurisdiction?: string; by: string; role: string; reason: string }): Promise<'closed' | 'already_closed' | 'failed'>;
  requestRefund(input: { orderId: string; institution: string; reason: string; requestedBy: string; requestedRole: string; source: string }): Promise<{ refundId: string; created: boolean } | { error: string }>;
  refunds(institution: string, orderIds: string[]): Promise<{ orderId: string; refundId: string; status: string; amountMinor: number }[]>;
};
// Delivery adapter for notifications outside the in-app inbox (locally the test adapter; idempotent by `key`).
export type RitualDelivery = { send(message: { key: string; recipient: string; channel: string; title: string; body: string; institution: string }): Promise<{ providerRef: string }> };
export type RitualsOptions = HospitalityOptions & { evidenceLog?: { all(): Promise<EvidenceEvent[]> }; catalogue?: RitualCatalogue; workforce?: RitualWorkforce;
  bookings?: RitualBookingLink; delivery?: RitualDelivery; notices?: DevoteeNotices };

const P = ritualsPolicy.permissions;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const intOf = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && /^\d{1,4}$/.test(v.trim()) ? Number(v.trim()) : null;
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const timeOf = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
// Day of the week of an IST calendar date (0 = Sunday); noon UTC is the same date in IST.
export const weekdayOf = (day: string) => new Date(day + 'T12:00:00Z').getUTCDay();
const dayKey = (institution: string, day: string) => institution + ':' + day;
const priestDayKey = (personId: string, day: string) => personId + ':' + day;
const dateOf = (v: Date | string | undefined) => v === undefined ? undefined : new Date(v);
const current = (a: Assignment, now: Date) => !a.revoked && dateOf(a.validFrom)! <= now && (!a.validUntil || dateOf(a.validUntil)! > now);
const overlapsMs = (aStart: number, aEnd: number, bStart: number, bEnd: number, pad: number) => aStart < bEnd + pad && bStart < aEnd + pad;
const systemActor = 'system:ritual-calendar';

// The dates a scheduling request asks for (before blackouts are applied): one date, every day, or chosen weekdays, from start to until.
export function seriesDays(repeat: 'once' | 'daily' | 'weekly', startDay: string, until: string, weekdays: number[], cap = 31) {
  if (repeat === 'once') return [startDay];
  const days: string[] = [];
  for (let d = startDay; d <= until && days.length <= cap; d = addDays(d, 1)) {
    if (repeat === 'daily' || weekdays.includes(weekdayOf(d))) days.push(d);
  }
  return days;
}

export function makeRituals(store: HospitalityStore, access: FundAccess, options: RitualsOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, readAs, reasonFor, activeIn } = core;
  const config = makeRitualConfig(store, access, options);
  const production = !!options.production;
  const settingsOf = (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'>) => settingsFor(store, t, production);

  const numberFor = async (tx: HospitalityTx, institution: string, series: 'RIT' | 'RSR') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'RITUAL-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  const fullReader = (op: Operation, place: Place) => P.read.some(p => can(op, p, place, readAs(op)));
  const assignedReader = (op: Operation, place: Place) => P.assigned.some(p => can(op, p, place));
  const occFacts = (o: RitualOccurrence) => ({ occurrence: o.id, occurrenceNumber: o.number, series: o.seriesId, seriesNumber: o.seriesNumber, seva: o.itemId, day: o.day, start: o.start });
  const now = (op: Operation) => op.at;
  const overdue = (o: RitualOccurrence, at: Date) => o.status === 'scheduled' && Date.parse(o.endsAt) <= at.getTime();
  const fulfilmentCloses = (o: RitualOccurrence, s: RitualSettings) => Date.parse(o.endsAt) + s.fulfilmentWindowDays * 86_400_000;
  const view = (o: RitualOccurrence, at: Date) => ({ ...o, overdue: overdue(o, at) });
  const policyRef = (s: EffectiveSettings) => ({ version: s.policy.version, source: s.policy.source });
  async function load<K extends 'ritualOccurrences' | 'ritualSeries'>(kind: K, id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  const lineageEvents = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} }))
    : null;
  // Production gate (CR-1 … CR-12): every write is refused until the department has decided every rule for this district.
  async function gate(op: Operation, temple: Pick<TempleRecord, 'id' | 'stateScope' | 'jurisdiction'>, place: Place) {
    const s = await settingsOf(temple);
    if (production && !s.productionReady) return refuse(op, 'ritual_rules_pending', 409, place, temple.id, { missing: s.missing.join(',') });
    return s;
  }

  // ---- Seva eligibility for scheduling (CR-1): the temple's own seva, approved in the catalogue. ----
  async function sevaState(item: CatalogueItem, temple: TempleRecord, s: RitualSettings) {
    if (item.kind !== 'seva') return 'not_a_seva';
    if (item.source === 'statewide') {
      if (!s.allowStatewideAdopted) return 'statewide_seva_not_allowed';
      const d = item.definitionId && options.catalogue?.definition ? await options.catalogue.definition(item.definitionId) : null;
      return d && d.status === 'published' && d.stateScope === temple.stateScope && d.kind === 'seva' ? null : 'seva_not_approved';
    }
    return !s.requireCatalogueApproval || reviewOf(item).status === 'approved' ? null : 'seva_not_approved';
  }
  async function sevas(temple: TempleRecord, s: RitualSettings) {
    const items = options.catalogue ? await options.catalogue.list({ institution: temple.id }) : [];
    const profiles = await store.find('ritualSevaProfiles', { institution: temple.id }, 2000);
    return Promise.all(items.filter(i => i.kind === 'seva' && i.institution === temple.id).map(async i => {
      const reason = await sevaState(i, temple, s);
      return { id: i.id, name: i.name, source: i.source ?? 'local', eligible: !reason, reason: reason ?? null, required: profiles.find(p => p.itemId === i.id)?.required ?? [] };
    }));
  }
  // ---- Priests eligible for an occurrence (CR-5): a current assignment at this temple with ritual.fulfil, valid until the ritual ends;
  // annotated with the seva's required qualifications they hold or miss on the day. ----
  async function priests(temple: TempleRecord, at: Date, o?: Pick<RitualOccurrence, 'endsAt' | 'itemId' | 'day'>, s?: RitualSettings) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    const out = new Map<string, { personId: string; role: string; assignmentId: string; missing: string[] }>();
    const required = o && s?.requireQualifications ? (await store.get('ritualSevaProfiles', profileKey(temple.id, o.itemId)))?.required ?? [] : [];
    for (const account of staff) {
      if (!account.enabled || account.suspended) continue;   // a suspended person (whole account or this seat) is never offered or assigned as a priest
      for (const a of account.assignments) {
        if (a.suspended || a.institution !== temple.id || !current(a, at) || assignmentWorkspace(a.role) !== 'temple' || !grantedPermissions(a).includes(P.fulfil)) continue;
        if (o && a.validUntil && dateOf(a.validUntil)!.getTime() < Date.parse(o.endsAt)) continue;
        if (!roleDecision(a, P.fulfil, { institution: temple.id, jurisdiction: temple.jurisdiction }, account.personId, at)) continue;
        if (out.has(account.personId)) continue;
        const held = required.length ? (await store.find('ritualQualifications', { institution: temple.id, personId: account.personId, status: 'verified' }))
          .filter(q => !q.validUntil || q.validUntil >= o!.day).map(q => q.code) : [];
        out.set(account.personId, { personId: account.personId, role: a.role, assignmentId: a.id, missing: required.filter(c => !held.includes(c)) });
      }
    }
    return [...out.values()].sort((x, y) => x.personId.localeCompare(y.personId));
  }
  // A retried request against an occurrence: the same key, action, content and person replays; any other use of the key is refused.
  function replayOf(o: RitualOccurrence, key: string, action: RitualRequest['action'], print: string, by: string) {
    const seen = o.requests.find(r => r.key === key);
    if (!seen) return false;
    if (seen.action !== action || seen.fingerprint !== print || seen.by !== by) throw new Refusal('request_key_reused', 409, { occurrenceNumber: o.number });
    return true;
  }
  // Calendar-day fence: insert the day or bump its version (a concurrent blackout or schedule on the same day forces a retry and re-check).
  async function touchDay(tx: HospitalityTx, existing: RitualDay | null, base: { institution: string; jurisdiction?: string; day: string }, set: Partial<RitualDay> = {}, unset: string[] = []) {
    if (!existing) {
      const doc: RitualDay = { key: dayKey(base.institution, base.day), institution: base.institution, ...(base.jurisdiction ? { jurisdiction: base.jurisdiction } : {}), day: base.day, version: 1, history: [], ...set };
      if (await tx.insert('ritualDays', doc) === 'duplicate') throw new Retry();
      return;
    }
    if (!await tx.update('ritualDays', existing.key, { version: existing.version }, { ...set, version: existing.version + 1 }, unset)) throw new Retry();
  }

  // ---- Priest days across temples (CR-6). `occupy` checks the priest's time ranges on every IST day the ritual (with buffer) touches, at
  // every temple, and records this ritual on its own day; the other touched days get a version bump so that a racing write retries. A
  // conflict at another temple is refused without naming it. `release` frees the ritual's time range. ----
  const istDaysOf = (fromMs: number, toMs: number) => {
    const days: string[] = [];
    for (let d = istDay(new Date(fromMs)); d <= istDay(new Date(toMs - 1)); d = addDays(d, 1)) days.push(d);
    return days;
  };
  async function occupy(tx: HospitalityTx, personId: string, o: Pick<RitualOccurrence, 'id' | 'institution' | 'day' | 'startsAt' | 'endsAt'>, s: RitualSettings) {
    const pad = s.bufferMinutes * 60_000, start = Date.parse(o.startsAt), end = Date.parse(o.endsAt);
    const days = [...new Set([o.day, ...istDaysOf(start - pad, end + pad)])].sort();
    const docs = await Promise.all(days.map(async d => ({ day: d, doc: await tx.get('ritualPriestDays', priestDayKey(personId, d)) })));
    for (const { doc } of docs) for (const slot of doc?.slots ?? []) {
      if (slot.occurrenceId === o.id || !overlapsMs(start, end, Date.parse(slot.startsAt), Date.parse(slot.endsAt), pad)) continue;
      if (slot.institution === o.institution) {
        const other = await tx.get('ritualOccurrences', slot.occurrenceId);
        throw new Refusal('priest_unavailable', 409, { priest: personId, ...(other ? { conflictNumber: other.number, conflictStart: other.start, conflictEnd: other.end } : {}) });
      }
      if (s.crossTemple) throw new Refusal('priest_unavailable_elsewhere', 409, { priest: personId, conflict: 'other_temple' });
    }
    for (const { day, doc } of docs) {
      const slots = (doc?.slots ?? []).filter(x => x.occurrenceId !== o.id);
      if (day === o.day) slots.push({ occurrenceId: o.id, institution: o.institution, startsAt: o.startsAt, endsAt: o.endsAt });
      if (!doc) { if (await tx.insert('ritualPriestDays', { key: priestDayKey(personId, day), personId, day, version: 1, slots }) === 'duplicate') throw new Retry(); }
      else if (!await tx.update('ritualPriestDays', doc.key, { version: doc.version }, { slots, version: doc.version + 1 })) throw new Retry();
    }
  }
  async function release(tx: HospitalityTx, personId: string, occurrenceId: string, day: string) {
    const doc = await tx.get('ritualPriestDays', priestDayKey(personId, day));
    if (!doc || !doc.slots.some(x => x.occurrenceId === occurrenceId)) return;
    if (!await tx.update('ritualPriestDays', doc.key, { version: doc.version }, { slots: doc.slots.filter(x => x.occurrenceId !== occurrenceId), version: doc.version + 1 })) throw new Retry();
  }
  // Required qualifications the priest does not hold (verified, not revoked, valid on the day), read inside the transaction (CR-5).
  async function missingQualifications(tx: HospitalityTx, institution: string, itemId: string, personId: string, day: string, s: RitualSettings) {
    if (!s.requireQualifications) return [];
    const required = (await tx.get('ritualSevaProfiles', profileKey(institution, itemId)))?.required ?? [];
    if (!required.length) return [];
    const held = (await tx.find('ritualQualifications', { institution, personId, status: 'verified' })).filter(q => !q.validUntil || q.validUntil >= day).map(q => q.code);
    return required.filter(c => !held.includes(c));
  }

  // ---- Notifications (CR-12): created in the change's own transaction, one per recipient, channel and change (unique dedupe key). ----
  const channelsFor = (s: RitualSettings) => s.channels.filter(c => c === 'in-app' || (c === 'sms' && !!options.delivery)) as ('in-app' | 'sms')[];
  async function notify(tx: HospitalityTx, s: RitualSettings, base: { institution: string; jurisdiction?: string; synthetic?: boolean }, kind: string, recipients: string[], tag: string,
    content: { title: string; body: string; occurrence?: Pick<RitualOccurrence, 'id' | 'number'> }) {
    if (!s.notifyEvents.includes(kind)) return 0;
    const at = tx.now().toISOString();
    let created = 0;
    for (const recipient of [...new Set(recipients)]) for (const channel of channelsFor(s)) {
      const n: RitualNotification = { id: randomUUID(), dedupeKey: [kind, tag, recipient, channel].join(':'), institution: base.institution, ...(base.jurisdiction ? { jurisdiction: base.jurisdiction } : {}),
        recipient, kind, channel, ...(content.occurrence ? { occurrenceId: content.occurrence.id, occurrenceNumber: content.occurrence.number } : {}), title: content.title, body: content.body,
        status: channel === 'in-app' ? 'sent' : 'pending', attempts: channel === 'in-app' ? 1 : 0, nextAttemptAt: at, createdAt: at, ...(channel === 'in-app' ? { sentAt: at, providerRef: 'inbox' } : {}),
        ...(base.synthetic ? { synthetic: true } : {}) };
      if (await tx.insert('ritualNotifications', n) === 'saved') created++;
    }
    return created;
  }
  const when = (o: Pick<RitualOccurrence, 'day' | 'start' | 'end'>) => `${o.day} ${o.start}–${o.end} IST`;
  // Temple refund approvers (CR-12 refund_review recipients): the people who check refunds (first level) and the EO who approves them.
  async function refundApprovers(temple: TempleRecord, at: Date) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    return staff.filter(a => a.enabled && !a.suspended && a.assignments.some(x => x.institution === temple.id && !x.suspended && current(x, at) &&
      grantedPermissions(x).some(p => p === P.refundApprove || p === P.refundCheck))).map(a => a.personId).sort();
  }
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail'], outcome: 'allowed' | 'denied' = 'allowed'): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome, institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion, detail } as EvidenceInput);

  // ---- Cancellation impact (CR-8): close the matching booking slots and open refund requests for paid bookings, idempotently. Runs right
  // after the cancellation commits and again from the sweep until it has completed (each step is idempotent: a slot already closed and an
  // order already refunding or with an open refund are recognized). ----
  async function settle(occurrenceId: string, actor?: Operation) {
    const o = await store.get('ritualOccurrences', occurrenceId);
    if (!o || o.status !== 'cancelled' || !o.impactPending || !options.bookings || !o.cancellation) return o?.impact ?? null;
    const temple = (await options.registry.temple(o.institution))!;
    const s = (await settingsOf(temple)).settings;
    const at = (actor?.at ?? core.clock()), iso = at.toISOString();
    const found = await options.bookings.affected({ institution: o.institution, itemId: o.itemId, day: o.day, start: o.start, end: o.end, occurrenceId: o.id });
    const slots: RitualImpact['slots'] = [];
    for (const slot of found.slots) {
      const outcome = !s.closeSlotsOnCancel ? 'left_open' as const : slot.status === 'closed' ? 'already_closed' as const
        : await options.bookings.closeSlot({ slotId: slot.id, institution: o.institution, jurisdiction: o.jurisdiction, by: o.cancellation.by, role: o.cancellation.role, reason: `Ritual ${o.number} cancelled` });
      slots.push({ id: slot.id, start: slot.start, end: slot.end, outcome });
    }
    const orders: RitualImpact['orders'] = [];
    for (const order of found.orders.filter(x => ['paid', 'refunding', 'refunded'].includes(x.status))) {
      const base = { orderId: order.orderId, ...(order.receiptNumber ? { receiptNumber: order.receiptNumber } : {}), amountMinor: order.amountMinor };
      if (order.status !== 'paid') { orders.push({ ...base, ...(order.refundId ? { refundId: order.refundId } : {}), outcome: 'refund_exists' }); continue; }
      if (!s.refundOnCancel) { orders.push({ ...base, outcome: 'not_refundable', reason: 'refunds_disabled_by_policy' }); continue; }
      const r = await options.bookings.requestRefund({ orderId: order.orderId, institution: o.institution, reason: `Ritual ${o.number} cancelled by the temple (${o.cancellation.category})`,
        requestedBy: o.cancellation.by, requestedRole: o.cancellation.role, source: o.number });
      orders.push('error' in r ? { ...base, outcome: ['ticket_already_admitted', 'order_not_refundable'].includes(r.error) ? 'not_refundable' : 'failed', reason: r.error }
        : { ...base, refundId: r.refundId, outcome: r.created ? 'refund_requested' : 'refund_exists' });
    }
    const failed = slots.some(x => x.outcome === 'failed') || orders.some(x => x.outcome === 'failed');
    const attempts = (o.impact?.attempts ?? 0) + 1;
    const state: RitualImpact['state'] = failed ? (attempts >= 5 ? 'attention' : 'pending')
      : slots.some(x => x.outcome === 'left_open') || orders.some(x => x.outcome === 'not_refundable') ? 'attention' : 'complete';
    const impact: RitualImpact = { state, attempts, checkedAt: iso, slots, orders };
    const requested = orders.filter(x => x.outcome === 'refund_requested').length;
    await store.transact(async tx => {
      const fresh = await tx.get('ritualOccurrences', o.id);
      if (!fresh?.impactPending) return;
      await tx.update('ritualOccurrences', o.id, { status: 'cancelled' }, { impact }, state === 'pending' ? [] : ['impactPending']);
      if (orders.some(x => x.refundId)) {
        await notify(tx, s, fresh, 'refund_review', await refundApprovers(temple, at), o.id, { occurrence: o,
          title: `Refunds to review: ritual ${o.number} cancelled`, body: `${o.itemName} on ${when(o)} was cancelled; ${orders.filter(x => x.refundId).length} booking refund(s) wait for review.` });
      }
      // M11-01 (SH-03): the devotees of the affected bookings who asked for SMS updates are told once (one per order and cancellation).
      let devoteeSms = 0;
      if (options.notices) for (const order of found.orders.filter(x => x.consentKey)) {
        const outcome = orders.find(x => x.orderId === order.orderId);
        const refundText = outcome?.refundId ? ' A full refund has been requested for your booking.' : '';
        if (await options.notices.queue(tx, { consentKey: order.consentKey!, purpose: 'service-updates', module: 'rituals', kind: 'ritual_cancelled', tag: o.id + ':' + order.orderId,
          title: `Seva cancelled: ${o.itemName}`, body: `${o.itemName} on ${when(o)} at ${temple.name} was cancelled by the temple.${refundText}`, subject: { id: o.id, number: o.number },
          maxAttempts: s.maxAttempts, backoffSeconds: s.backoffSeconds, ...(o.synthetic ? { synthetic: true } : {}) }) === 'queued') devoteeSms++;
      }
      const detail = { ...occFacts(o), devoteeSms, slots: slots.length, slotsClosed: slots.filter(x => x.outcome === 'closed').length, orders: orders.length, refundsRequested: requested,
        refundsExisting: orders.filter(x => x.outcome === 'refund_exists').length, notRefundable: orders.filter(x => x.outcome === 'not_refundable').length, failed: failed ? 1 : 0, state };
      await tx.append(actor ? event(actor, 'allowed', placeOf(o), o.id, detail, 'ritual.cancellation.settle') : systemEvent('ritual.cancellation.settle', o.institution, o.jurisdiction, o.id, at, detail));
    });
    return impact;
  }

  // ---- Notification delivery through the adapter (CR-12): claim with a lease (conditional on status and attempts), send with the
  // notification ID as idempotency key, then record sent; a failure retries with exponential backoff until the attempt limit. ----
  async function deliver(limit = 100) {
    const nowAt = core.clock(), iso = nowAt.toISOString();
    if (!options.delivery) return { sent: 0, failed: 0, retried: 0 };
    const due = [...(await store.find('ritualNotifications', { status: 'pending', nextAttemptAt: { $lte: iso } }, limit)),
      ...(await store.find('ritualNotifications', { status: 'sending', leaseUntil: { $lte: iso } }, limit))].slice(0, limit);
    const settingsCache = new Map<string, RitualSettings>();
    const counts = { sent: 0, failed: 0, retried: 0 };
    for (const n of due) {
      let s = settingsCache.get(n.institution);
      if (!s) { const t = await options.registry.temple(n.institution); s = t ? (await settingsOf(t)).settings : undefined; if (s) settingsCache.set(n.institution, s); }
      if (!s) continue;
      const attempt = n.attempts + 1;
      const claimed = await store.transact(tx => tx.update('ritualNotifications', n.id, { status: n.status, attempts: n.attempts },
        { status: 'sending', attempts: attempt, leaseUntil: new Date(nowAt.getTime() + 30_000).toISOString() }));
      if (!claimed) continue;
      // A devotee SMS (SH-03) is sent only while the devotee's consent stands for this number; otherwise it ends unsent.
      if (n.consentKey) {
        const c = await store.get('noticeConsents', n.consentKey);
        if (!c || c.status !== 'granted' || c.phone !== n.recipient) {
          await store.transact(async tx => {
            if (!await tx.update('ritualNotifications', n.id, { status: 'sending', attempts: attempt }, { status: 'failed', lastError: 'unsubscribed', permanentFailure: true, ...(c ? { recipient: c.phoneMasked } : {}) }, ['leaseUntil'])) return;
            await tx.append(systemEvent((n.module ?? 'ritual') + '.notification.deliver', n.institution, n.jurisdiction, n.id, core.clock(), { notification: n.id, kind: n.kind, channel: n.channel, attempt, outcome: 'suppressed', reason: 'consent_withdrawn' }, 'denied'));
          });
          counts.failed++;
          continue;
        }
      }
      try {
        const r = await options.delivery.send({ key: n.id, recipient: n.recipient, channel: n.channel, title: n.title, body: n.body, institution: n.institution });
        await store.transact(async tx => {
          if (!await tx.update('ritualNotifications', n.id, { status: 'sending', attempts: attempt }, { status: 'sent', sentAt: core.clock().toISOString(), providerRef: r.providerRef }, ['leaseUntil', 'lastError'])) return;
          await tx.append(systemEvent(n.module ? n.module + '.notification.deliver' : 'ritual.notification.deliver', n.institution, n.jurisdiction, n.id, core.clock(), { notification: n.id, kind: n.kind, channel: n.channel, attempt, outcome: 'sent',
            ...(n.occurrenceNumber ? { occurrenceNumber: n.occurrenceNumber } : {}) }));
        });
        counts.sent++;
      } catch (error) {
        // A notification may carry its own limit and backoff (sanitation, SN-12); ritual notifications use CR-12.
        // A permanent provider rejection (for example a number the provider refuses) is final at once: retrying cannot help.
        const permanent = (error as { permanent?: boolean } | null)?.permanent === true;
        const final = permanent || attempt >= (n.maxAttempts ?? s.maxAttempts);
        const next = new Date(core.clock().getTime() + (n.backoffSeconds ?? s.backoffSeconds) * 1000 * 2 ** (attempt - 1)).toISOString();
        const message = String(error instanceof Error ? error.message : error).slice(0, 120);
        await store.transact(async tx => {
          if (!await tx.update('ritualNotifications', n.id, { status: 'sending', attempts: attempt }, { status: final ? 'failed' : 'pending', nextAttemptAt: next, lastError: message, ...(permanent ? { permanentFailure: true as const } : {}) }, ['leaseUntil'])) return;
          await tx.append(systemEvent(n.module ? n.module + '.notification.deliver' : 'ritual.notification.deliver', n.institution, n.jurisdiction, n.id, core.clock(), { notification: n.id, kind: n.kind, channel: n.channel, attempt,
            outcome: final ? 'failed' : 'retry', ...(permanent ? { permanent: true } : {}), error: redactText(message, 120) }, final ? 'denied' : 'allowed'));
        });
        if (final) counts.failed++; else counts.retried++;
      }
    }
    return counts;
  }

  // A provider's delivery receipt for a notification it accepted (looked up by its provider reference). Recorded once; the same receipt again is a
  // replay, a different final status for the same message is a conflict and changes nothing. Evidenced like every delivery step.
  async function receipt(providerRef: string, status: 'delivered' | 'undelivered' | 'expired', code?: string) {
    if (!/^[A-Za-z0-9._:-]{6,64}$/.test(providerRef) || !['delivered', 'undelivered', 'expired'].includes(status)) return { recorded: false as const, reason: 'invalid_receipt' };
    const found = (await store.find('ritualNotifications', { providerRef }, 2))[0];
    if (!found) return { recorded: false as const, reason: 'unknown_reference' };
    if (found.receipt) return found.receipt.status === status ? { recorded: false as const, replayed: true as const, notification: found.id } : { recorded: false as const, reason: 'receipt_conflict', notification: found.id };
    if (found.status !== 'sent') return { recorded: false as const, reason: 'not_sent_yet', notification: found.id };
    const at = core.clock().toISOString();
    const done = await store.transact(async tx => {
      if (!await tx.update('ritualNotifications', found.id, { status: 'sent' }, { receipt: { status, at, ...(code ? { code: code.slice(0, 40) } : {}) } })) return false;
      await tx.append(systemEvent(found.module ? found.module + '.notification.receipt' : 'ritual.notification.receipt', found.institution, found.jurisdiction, found.id, core.clock(),
        { notification: found.id, kind: found.kind, channel: found.channel, receipt: status }, status === 'delivered' ? 'allowed' : 'denied'));
      return true;
    });
    return done ? { recorded: true as const, notification: found.id } : { recorded: false as const, reason: 'concurrent_change_retry', notification: found.id };
  }

  // Ministry read scope: the assignment's state and (when set) jurisdiction, for holders of an oversight permission (CR-9).
  const ministryScope = (op: Operation): RegistryScope | null => {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => P.ministry.includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  };
  async function ministryTemples(op: Operation) {
    const scope = ministryScope(op);
    if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
    return { scope, temples: (await options.registry.list(scope)).filter(t => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction)) };
  }
  async function oversightOf(t: TempleRecord, at: Date) {
    const today = istDay(at);
    const s = (await settingsOf(t)).settings;
    const w = s.ministryWindowDays;
    const [occurrences, days] = await Promise.all([
      store.find('ritualOccurrences', { institution: t.id, day: { $gte: addDays(today, -w), $lte: addDays(today, w) } }, 20000),
      store.find('ritualDays', { institution: t.id, day: { $gte: today, $lte: addDays(today, s.blackoutHorizonDays) } }, 2000)]);
    const ahead = occurrences.filter(o => o.status === 'scheduled' && o.day >= today);
    const past = occurrences.filter(o => o.day <= today);
    const blackouts = days.filter(d => d.blackout).sort((a, b) => a.day.localeCompare(b.day));
    const allOverdue = (await store.find('ritualOccurrences', { institution: t.id, status: 'scheduled', day: { $lte: today } }, 20000)).filter(o => overdue(o, at));
    return { occurrences, blackouts, settings: s, summary: { scheduledAhead: ahead.length, unassignedAhead: ahead.filter(o => !o.priestId).length,
      fulfilledWindow: past.filter(o => o.status === 'fulfilled').length, cancelledWindow: past.filter(o => o.status === 'cancelled').length,
      overdue: allOverdue.length, blackoutDays: blackouts.length, windowDays: w } };
  }
  // Calendar days a festival or tithi request asks for, from the temple's approved sources (CR-3, CR-11).
  function sourceDays(sources: RitualSource[], kind: 'festival' | 'tithi', sourceId: string | null, name: string, from: string, to: string) {
    const pick = kind === 'festival' ? sources.filter(x => x.id === sourceId) : sources.filter(x => x.kind === 'panchanga').slice(0, 1);
    const src = pick[0];
    if (!src) return null;
    const hits = src.entries.filter(e => e.day >= from && e.day <= to && (kind === 'festival' ? e.festival === name : e.tithi === name));
    const byDay = new Map<string, typeof hits[number]>();
    for (const e of hits) if (!byDay.has(e.day)) byDay.set(e.day, e);
    return { source: src, entries: [...byDay.values()] };
  }

  return {
    policy: ritualsPolicy, pending: ritualsPending, rules: ritualRules, config, settle, deliver, receipt,
    // Background work (called by the servers' sweep): retry cancellation impacts that have not completed, then deliver notifications.
    async sweep() {
      const pending = await store.find('ritualOccurrences', { impactPending: true }, 50);
      let settled = 0;
      for (const o of pending) { try { await settle(o.id); settled++; } catch { /* retried on the next sweep */ } }
      return { settled, ...(await deliver()) };
    },

    // ---- Temple calendar: occurrences in a window, overdue rituals, blackout days, festivals, schedulable sevas and eligible priests. ----
    async overview(session: string, query: { from?: string; days?: string } = {}) {
      const op = await operation(session, 'ritual.calendar.read');
      const { temple, place } = await core.ownTemple(op, [...P.read, ...P.assigned], true);
      const eff = await settingsOf(temple), s = eff.settings;
      const full = fullReader(op, place) || (s.workerSeesTempleCalendar && assignedReader(op, place));
      const me = op.actor.personId, at = now(op), today = istDay(at);
      const from = validDay(query.from) ? query.from : today;
      const span = Math.min(Math.max(intOf(query.days) ?? 14, 1), 31);
      const to = addDays(from, span - 1);
      const mine = (o: RitualOccurrence) => full || o.priestId === me;
      const occurrences = (await store.find('ritualOccurrences', { institution: temple.id, day: { $gte: from, $lte: to } }, 5000)).filter(mine)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.seq - b.seq);
      const late = (await store.find('ritualOccurrences', { institution: temple.id, status: 'scheduled', day: { $lte: today } }, 5000)).filter(o => mine(o) && overdue(o, at))
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      const blackouts = (await store.find('ritualDays', { institution: temple.id, day: { $gte: today, $lte: addDays(today, s.blackoutHorizonDays) } }, 2000))
        .filter(d => d.blackout).sort((a, b) => a.day.localeCompare(b.day));
      const canSchedule = can(op, P.schedule, place);
      const { adoption, sources } = await sourcesFor(store, temple, s);
      const unread = (await store.find('ritualNotifications', { institution: temple.id, recipient: me, channel: 'in-app', readAt: null }, 500)).length;
      const module = await core.moduleOf(temple.id, 'rituals');
      const attention = full ? (await store.find('ritualOccurrences', { institution: temple.id, status: 'cancelled', 'impact.state': ['pending', 'attention'] }, 500)).length
        + (await store.find('ritualOccurrences', { institution: temple.id, impactPending: true }, 500)).filter(o => !o.impact).length : 0;
      await store.record(event(op, 'allowed', place, temple.id, { from, to, occurrences: occurrences.length, scope: full ? 'temple' : 'assigned' }));
      return { temple, place, today, from, to, days: span, personId: me, full, moduleState: module.state,
        occurrences: occurrences.map(o => view(o, at)), overdue: late.map(o => view(o, at)), blackouts,
        festivals: full ? upcoming(sources, today, addDays(today, s.horizonDays)) : [], adoption: adoption ? { sourceNumber: adoption.sourceNumber, edition: adoption.edition, checksum: adoption.checksum } : null,
        sources: full ? sources.map(x => ({ id: x.id, number: x.number, kind: x.kind, title: x.title, edition: x.edition })) : [],
        sevas: full ? await sevas(temple, s) : [], priests: canSchedule ? await priests(temple, at) : [], unread, attention,
        settings: s, rules: eff.sources, productionReady: eff.productionReady,
        can: { schedule: canSchedule, blackout: can(op, P.blackout, place), fulfil: can(op, P.fulfil, place), configure: can(op, P.configure, place) }, pending: ritualsPending };
    },

    // ---- Occurrence drawer: details, assignment, outcome, eligible priests (with qualifications), bookings, impact and the audit trail. ----
    async occurrence(session: string, id: string) {
      const op = await operation(session, 'ritual.occurrence.read');
      const { doc, ref } = await load('ritualOccurrences', id);
      const place = doc ? placeOf(doc) : null, me = op.actor.personId, at = now(op);
      const temple0 = doc ? await options.registry.temple(doc.institution) : null;
      const s = temple0 ? (await settingsOf(temple0)).settings : null;
      const workerFull = !!(s?.workerSeesTempleCalendar && place && assignedReader(op, place));
      if (!doc || !place || !(fullReader(op, place) || workerFull || (assignedReader(op, place) && doc.priestId === me))) {
        return refuse(op, doc && place && assignedReader(op, place) ? 'permission_denied' : reasonFor(op, [...P.read, ...P.assigned], place ?? undefined), 403, place ?? undefined, place ? ref : undefined);
      }
      const o = doc, temple = temple0!, settings = s!;
      const series = await store.get('ritualSeries', o.seriesId);
      await store.record(event(op, 'allowed', place, o.id, occFacts(o)));
      const lead = can(op, P.schedule, place), full = fullReader(op, place);
      const scheduled = o.status === 'scheduled', ended = Date.parse(o.endsAt) <= at.getTime(), started = Date.parse(o.startsAt) <= at.getTime();
      const bookings = full && options.bookings && scheduled ? await options.bookings.affected({ institution: o.institution, itemId: o.itemId, day: o.day, start: o.start, end: o.end, occurrenceId: o.id }) : null;
      const paid = bookings ? bookings.orders.filter(x => x.status === 'paid') : [];
      const refunds = full && options.bookings && o.impact?.orders.length ? await options.bookings.refunds(o.institution, o.impact.orders.map(x => x.orderId)) : [];
      const required = (await store.get('ritualSevaProfiles', profileKey(o.institution, o.itemId)))?.required ?? [];
      return { occurrence: view(o, at), series, today: istDay(at), personId: me, full, startsLater: !started, settings, required,
        priests: lead && scheduled && !ended ? await priests(temple, at, o, settings) : [],
        bookings: bookings ? { slots: bookings.slots.length, paidOrders: paid.length, amountMinor: paid.reduce((t, x) => t + x.amountMinor, 0) } : null,
        refunds, events: full ? await lineageEvents(o.institution, new Set([o.id, o.seriesId])) : null,
        can: { assign: lead && scheduled && !ended, cancel: lead && scheduled, reschedule: lead && scheduled && !started && (settings.rescheduleWithBookings || !paid.length),
          fulfil: scheduled && !!o.priestId && started && at.getTime() <= fulfilmentCloses(o, settings) && can(op, P.fulfil, place) && (o.priestId === me || (lead && settings.onBehalf)),
          onBehalf: o.priestId !== me } };
    },

    // ---- Series drawer: the scheduling request, its occurrences, skipped days and the calendar provenance. ----
    async series(session: string, id: string) {
      const op = await operation(session, 'ritual.series.read');
      const { doc, ref } = await load('ritualSeries', id);
      await require(op, P.read, doc ? placeOf(doc) : null, ref, readAs(op));
      const s = doc!, at = now(op);
      const occurrences = (await store.find('ritualOccurrences', { seriesId: s.id }, 200)).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      await store.record(event(op, 'allowed', placeOf(s), s.id, { series: s.id, seriesNumber: s.number, occurrences: occurrences.length }));
      return { series: s, occurrences: occurrences.map(o => view(o, at)), events: await lineageEvents(s.institution, new Set([s.id])) };
    },

    // ---- 1. Schedule one occurrence, a bounded recurrence, a festival or a tithi of an approved seva (ritual lead), idempotent by key. ----
    async schedule(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.occurrence.schedule');
      const { temple, place } = await core.ownTemple(op, [P.schedule]);
      const eff = await gate(op, temple, place), S = eff.settings;
      const at = now(op), today = istDay(at), me = op.actor.personId;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const item = typeof body.seva === 'string' && uuidPattern.test(body.seva) && options.catalogue ? await options.catalogue.item(body.seva) : null;
      // Another temple's seva is refused like a missing one (the evidence stays in this temple, without the other temple's reference).
      if (!item || item.institution !== temple.id) return refuse(op, 'seva_not_found', 404, item ? { id: item.institution, jurisdiction: item.jurisdiction } : place, item?.id);
      const sevaReason = await sevaState(item, temple, S);
      if (sevaReason) return refuse(op, sevaReason, 409, place, item.id, { seva: item.id });
      const repeat = body.repeat === undefined || body.repeat === '' || body.repeat === 'once' ? 'once' as const
        : ['daily', 'weekly', 'festival', 'tithi'].includes(body.repeat as string) ? body.repeat as 'daily' | 'weekly' | 'festival' | 'tithi' : null;
      const startDay = validDay(body.date) ? body.date : null;
      const start = typeof body.start === 'string' && timePattern.test(body.start) ? body.start : null;
      const duration = body.durationMinutes === undefined || body.durationMinutes === '' ? S.defaultDuration : intOf(body.durationMinutes);
      const horizon = addDays(today, S.horizonDays);
      const until = repeat === 'once' ? startDay : validDay(body.until) ? body.until : (repeat === 'festival' || repeat === 'tithi') && startDay ? horizon : null;
      const rawDays = Array.isArray(body.weekdays) ? body.weekdays : typeof body.weekdays === 'string' && body.weekdays ? body.weekdays.split(',') : [];
      const weekdays = repeat === 'weekly' ? [...new Set(rawDays.map(v => intOf(v)))].sort() : [];
      // The form sends one choice "sourceId|festival" (festivalPick); the API also accepts source and festival separately.
      const pick = typeof body.festivalPick === 'string' && body.festivalPick.includes('|') ? body.festivalPick.split('|') : null;
      const festival = repeat === 'festival' ? text(pick ? pick.slice(1).join('|') : body.festival, 3, 80) : null;
      const rawSource = pick ? pick[0] : body.source;
      const sourceId = repeat === 'festival' && typeof rawSource === 'string' && uuidPattern.test(rawSource) ? rawSource : null;
      const tithi = repeat === 'tithi' && typeof body.tithi === 'string' && tithiNames.includes(body.tithi) ? body.tithi : null;
      const location = body.location === undefined || body.location === '' ? undefined : text(body.location, 3, 80);
      const invalid = !requestKey ? 'request_key_required' : !repeat ? 'invalid_repeat' : !S.repeats.includes(repeat) ? 'repeat_not_allowed' : !startDay ? 'invalid_date'
        : !start || minutesOf(start) % S.minuteStep ? 'invalid_start_time'
        : duration === null || duration < S.minDuration || duration > S.maxDuration ? 'invalid_duration' : minutesOf(start) + duration > 24 * 60 ? 'ends_after_midnight'
        : !until || until < startDay ? 'invalid_until' : repeat === 'weekly' && (!weekdays.length || weekdays.some(w => w === null || w > 6)) ? 'weekdays_required'
        : repeat === 'festival' && (!festival || !sourceId) ? 'festival_required' : repeat === 'tithi' && !tithi ? 'tithi_required'
        : location === null ? 'invalid_location' : startDay < today ? 'start_in_past' : until > horizon ? 'beyond_horizon' : null;
      if (invalid) return refuse(op, invalid, 400, place, item.id, { seva: item.id, field: invalid });
      // Days asked for, with the calendar source entry behind each when the request names a festival or a tithi.
      let days: string[], refs = new Map<string, RitualCalendarRef>(), provenance: RitualSeries['provenance'];
      if (repeat === 'festival' || repeat === 'tithi') {
        const { sources } = await sourcesFor(store, temple, S);
        const found = sourceDays(sources, repeat, sourceId, (festival ?? tithi)!, startDay!, until!);
        if (!found) return refuse(op, repeat === 'festival' ? 'source_not_available' : 'no_adopted_panchanga', 409, place, item.id, { seva: item.id });
        const src = found.source;
        days = found.entries.map(e => e.day);
        for (const e of found.entries) refs.set(e.day, { sourceId: src.id, sourceNumber: src.number, kind: src.kind, edition: src.edition, checksum: src.checksum, entryRef: e.ref,
          ...(e.festival ? { festival: e.festival } : {}), ...(e.tithi ? { tithi: e.tithi } : {}) });
        provenance = { sourceId: src.id, sourceNumber: src.number, kind: src.kind, edition: src.edition, checksum: src.checksum, entryRefs: found.entries.map(e => e.ref), title: src.title, publisher: src.publisher };
      } else days = seriesDays(repeat!, startDay!, until!, weekdays as number[], S.maxOccurrencesPerSeries);
      if (days.length > S.maxOccurrencesPerSeries) return refuse(op, 'too_many_occurrences', 400, place, item.id, { seva: item.id, requested: days.length });
      if (!days.length) return refuse(op, 'no_matching_days', 400, place, item.id, { seva: item.id });
      if (istInstant(days[0], start!).getTime() <= at.getTime()) return refuse(op, 'start_in_past', 400, place, item.id, { seva: item.id, field: 'start_in_past' });
      const end = timeOf(minutesOf(start!) + duration!);
      const print = fingerprint({ seva: item.id, repeat, startDay, until, weekdays, start, duration, location: location ?? null, festival, sourceId, tithi });
      return guarded(op, place, item.id, async tx => {
        const [existing] = await tx.find('ritualSeries', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.createdBy !== me) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { series: existing.id, seriesNumber: existing.number, replayed: true }));
          return { series: existing, occurrences: (await tx.find('ritualOccurrences', { seriesId: existing.id })).sort((a, b) => a.seriesIndex - b.seriesIndex), replayed: true };
        }
        await activeIn(tx, temple.id, 'rituals');
        const skipped: { day: string; reason: string }[] = [], kept: { day: string; doc: RitualDay | null }[] = [];
        for (const day of days) {
          const doc = await tx.get('ritualDays', dayKey(temple.id, day));
          if (doc?.blackout) { skipped.push({ day, reason: 'blackout:' + doc.blackout.category }); continue; }
          // Batch 8 (M11-02, RX-1): a partial-day blackout window overlapping the ritual skips the day like a whole-day blackout.
          const window = windowClash(doc, start!, end);
          if (window) { skipped.push({ day, reason: 'blackout-window:' + window.category + ':' + window.from + '-' + window.to }); continue; }
          const [clash] = await tx.find('ritualOccurrences', { slotKey: `${item.id}|${day}|${start}`, live: true });
          if (clash && S.clash === 'refuse-series') throw new Refusal('occurrence_exists', 409, { seva: item.id, day, start: start!, occurrenceNumber: clash.number });
          if (clash) { skipped.push({ day, reason: 'clash:' + clash.number }); continue; }
          kept.push({ day, doc });
        }
        if (!kept.length) throw new Refusal(skipped.every(x => x.reason.startsWith('blackout')) ? (repeat === 'once' ? (skipped[0]?.reason.startsWith('blackout-window') ? 'blackout_window' : 'blackout_day') : 'all_days_blacked_out') : 'occurrence_exists', 409,
          { seva: item.id, day: days[0], skipped: skipped.length });
        for (const { day, doc } of kept) await touchDay(tx, doc, { institution: temple.id, jurisdiction: temple.jurisdiction, day });
        const iso = at.toISOString();
        const sn = await numberFor(tx, temple.id, 'RSR');
        const series: RitualSeries = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: sn.number, seq: sn.seq, requestKey: requestKey!, fingerprint: print,
          itemId: item.id, itemName: item.name, repeat: repeat!, startDay: startDay!, until: until!, weekdays: weekdays as number[], start: start!, durationMinutes: duration!,
          ...(festival ? { festival } : {}), ...(tithi ? { tithi } : {}), ...(provenance ? { provenance } : {}),
          ...(location ? { location } : {}), occurrenceIds: [], skipped, createdBy: me, createdRole: op.actor.assignment!.role, createdAt: iso, policy: policyRef(eff), ...synthetic(op),
          ...(repeat !== 'once' ? { approval: op.actor.assignment!.role === 'executive-officer' ? { status: 'approved' as const, by: me, at: iso, auto: true } : { status: 'awaiting_eo' as const } } : {}),
          versions: [{ n: 1, at: iso, by: me, action: 'created' }] };
        const occurrences: RitualOccurrence[] = [];
        for (const [i, { day }] of kept.entries()) {
          const n = await numberFor(tx, temple.id, 'RIT');
          const startsAt = istInstant(day, start!);
          const ref = refs.get(day);
          const o: RitualOccurrence = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: n.number, seq: n.seq, requestKey: requestKey! + '#' + (i + 1),
            seriesId: series.id, seriesNumber: series.number, seriesIndex: i + 1, itemId: item.id, itemName: item.name, itemSource: item.source ?? 'local', day, start: start!, end,
            durationMinutes: duration!, startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + duration! * 60_000).toISOString(), ...(location ? { location } : {}),
            slotKey: `${item.id}|${day}|${start}`, live: true, status: 'scheduled', ...(ref ? { calendarRef: ref } : {}), scheduledBy: me, scheduledRole: op.actor.assignment!.role, scheduledAt: iso,
            requests: [], version: 1, history: [entry(me, iso, 'scheduled', { series: series.number, day, start: start!, ...(ref ? { source: ref.sourceNumber, entry: ref.entryRef } : {}) })],
            policy: policyRef(eff), ...synthetic(op) };
          if (await tx.insert('ritualOccurrences', o) === 'duplicate') throw new Retry();
          occurrences.push(o);
        }
        series.occurrenceIds = occurrences.map(o => o.id);
        if (await tx.insert('ritualSeries', series) === 'duplicate') throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, series.id, { series: series.id, seriesNumber: series.number, seva: item.id, sevaName: redactText(item.name), repeat: repeat!,
          startDay: startDay!, until: until!, weekdays: (weekdays as number[]).join(','), start: start!, durationMinutes: duration!, occurrences: occurrences.length, skipped: skipped.length,
          skippedDays: skipped.map(x => x.day).join(','), policySource: eff.policy.source, ...(provenance ? { source: provenance.sourceNumber, sourceChecksum: provenance.checksum, edition: redactText(provenance.edition, 60) } : {}),
          ...(festival ? { festival: redactText(festival, 80) } : {}), ...(tithi ? { tithi } : {}) }), action: 'ritual.series.create' });
        for (const o of occurrences) await tx.append(event(op, 'allowed', place, o.id, { ...occFacts(o), end, startsAt: o.startsAt, ...(o.calendarRef ? { source: o.calendarRef.sourceNumber, entry: o.calendarRef.entryRef } : {}) }));
        return { series, occurrences, replayed: false };
      });
    },

    // ---- 2. Assign (or reassign, with a reason) an eligible, qualified priest with no overlapping ritual anywhere (ritual lead). ----
    async assign(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.priest.assign');
      const { doc, ref } = await load('ritualOccurrences', body.occurrence);
      await require(op, [P.assign], doc ? placeOf(doc) : null, ref);
      const o = doc!, place = placeOf(o), me = op.actor.personId, at = now(op);
      const temple = (await options.registry.temple(o.institution))!;
      const eff = await gate(op, temple, place), S = eff.settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const priestId = typeof body.priest === 'string' && personPattern.test(body.priest) ? body.priest : null;
      const reason = body.reason === undefined || body.reason === '' ? undefined : text(body.reason, 5, 250);
      const invalid = !requestKey ? 'request_key_required' : !priestId ? 'priest_required' : reason === null ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, o.id, { ...occFacts(o), field: invalid });
      const print = fingerprint({ occurrence: o.id, priestId, reason: reason ?? null });
      const replay = o.requests.some(r => r.key === requestKey);
      const chosen = replay ? null : (await priests(temple, at, o)).find(p => p.personId === priestId);
      if (!chosen && !replay) return refuse(op, 'priest_not_eligible', 409, place, o.id, { ...occFacts(o), priest: priestId!.slice(0, 80) });
      if (!replay && priestId === me && !S.leadMayAssignSelf) return refuse(op, 'ritual_self_assignment_refused', 409, place, o.id, occFacts(o));
      return guarded(op, place, o.id, async tx => {
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        if (replayOf(fresh, requestKey!, 'assign', print, me)) {
          await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), priest: fresh.priestId ?? 'none', replayed: true }));
          return { occurrence: view(fresh, at), replayed: true };
        }
        await activeIn(tx, temple.id, 'rituals');
        if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { ...occFacts(fresh), status: fresh.status });
        if (Date.parse(fresh.endsAt) <= at.getTime()) throw new Refusal('occurrence_ended', 409, occFacts(fresh));
        if (fresh.priestId === priestId) throw new Refusal('priest_already_assigned', 409, { ...occFacts(fresh), priest: priestId! });
        if (fresh.priestId && !reason) throw new Refusal('reassign_reason_required', 409, { ...occFacts(fresh), priest: fresh.priestId });
        // Qualifications (CR-5), re-read inside the transaction.
        const missing = await missingQualifications(tx, fresh.institution, fresh.itemId, priestId!, fresh.day, S);
        if (missing.length) throw new Refusal('priest_not_qualified', 409, { ...occFacts(fresh), priest: priestId!, missing: missing.join(',') });
        // Phase 8: replacing the priest of an occurrence that has confirmed devotee bookings needs the Executive Officer's approval of that substitution.
        let approved: RitualSubstitution | undefined;
        if (fresh.priestId && options.bookings) {
          const found = await options.bookings.affected({ institution: fresh.institution, itemId: fresh.itemId, day: fresh.day, start: fresh.start, end: fresh.end, occurrenceId: fresh.id });
          const confirmed = found.orders.filter(x => x.status === 'paid').length;
          if (confirmed) {
            approved = (await tx.find('ritualSubstitutions', { institution: fresh.institution, occurrenceId: fresh.id })).find(x => x.status === 'approved' && x.replacementId === priestId && x.originalId === fresh.priestId);
            if (!approved) throw new Refusal('eo_approval_required', 409, { ...occFacts(fresh), priest: priestId!, confirmedBookings: confirmed });
          }
        }
        // Overlap at this and other temples (CR-6); the previous priest's time is released.
        await occupy(tx, priestId!, fresh, S);
        if (fresh.priestId) await release(tx, fresh.priestId, fresh.id, fresh.day);
        const iso = at.toISOString();
        const required = (await tx.get('ritualSevaProfiles', profileKey(fresh.institution, fresh.itemId)))?.required ?? [];
        const set = { priestId: priestId!, version: fresh.version + 1,
          ...(fresh.assignment ? { assignmentHistory: [...(fresh.assignmentHistory ?? []), { ...fresh.assignment, replacedAt: iso, replacedBy: me, ...(approved ? { substitutionId: approved.id } : {}) }] } : {}),
          assignment: { priestId: priestId!, priestRole: chosen!.role, priestAssignmentId: chosen!.assignmentId, by: me, role: op.actor.assignment!.role, at: iso, ...(reason ? { reason } : {}),
            ...(S.requireQualifications && required.length ? { qualifications: required } : {}) },
          requests: [...fresh.requests, { key: requestKey!, action: 'assign' as const, fingerprint: print, by: me, at: iso }],
          history: [...fresh.history, entry(me, iso, fresh.priestId ? 'reassigned' : 'assigned', { priest: priestId!, ...(fresh.priestId ? { from: fresh.priestId } : {}) })] };
        if (!await tx.update('ritualOccurrences', fresh.id, { version: fresh.version, status: 'scheduled' }, set)) throw new Retry();
        if (approved) {
          const sub = (await tx.get('ritualSubstitutions', approved.id))!;
          if (!await tx.update('ritualSubstitutions', sub.id, { version: sub.version }, { status: 'applied' as const, appliedAt: iso, version: sub.version + 1, history: [...sub.history, entry(me, iso, 'applied', { replacement: priestId! })] })) throw new Retry();
        }
        const tag = fresh.id + ':v' + set.version;
        await notify(tx, S, fresh, 'assigned', [priestId!], tag, { occurrence: fresh, title: `Ritual assigned: ${fresh.itemName}`, body: `You are assigned ${fresh.itemName} (${fresh.number}) on ${when(fresh)}${fresh.location ? ' at ' + fresh.location : ''}.` });
        if (fresh.priestId) await notify(tx, S, fresh, 'unassigned', [fresh.priestId], tag, { occurrence: fresh, title: `Ritual reassigned: ${fresh.itemName}`, body: `${fresh.itemName} (${fresh.number}) on ${when(fresh)} is now assigned to another priest.` });
        await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), priest: priestId!, priestRole: chosen!.role, previousPriest: fresh.priestId ?? 'none',
          qualifications: required.join(',') || 'none', ...(reason ? { reassignReason: redactText(reason, 250) } : {}) }));
        return { occurrence: view({ ...fresh, ...set }, at), replayed: false };
      });
    },

    // ---- 3. Reschedule a ritual that has not started to another day or time (ritual lead, CR-8): blackout, clash and the priest's overlap
    // are re-checked; refused while paid devotee bookings are attached (unless the rule allows it); the assigned priest is notified. ----
    async reschedule(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.occurrence.reschedule');
      const { doc, ref } = await load('ritualOccurrences', body.occurrence);
      await require(op, [P.schedule], doc ? placeOf(doc) : null, ref);
      const o = doc!, place = placeOf(o), me = op.actor.personId, at = now(op), today = istDay(at);
      const temple = (await options.registry.temple(o.institution))!;
      const eff = await gate(op, temple, place), S = eff.settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const day = validDay(body.date) ? body.date : null;
      const start = typeof body.start === 'string' && timePattern.test(body.start) ? body.start : null;
      const duration = body.durationMinutes === undefined || body.durationMinutes === '' ? o.durationMinutes : intOf(body.durationMinutes);
      const reason = text(body.reason, 5, 250);
      const invalid = !requestKey ? 'request_key_required' : !day ? 'invalid_date' : !start || minutesOf(start) % S.minuteStep ? 'invalid_start_time'
        : duration === null || duration < S.minDuration || duration > S.maxDuration ? 'invalid_duration' : minutesOf(start) + duration > 24 * 60 ? 'ends_after_midnight'
        : !reason ? 'reason_required' : day < today || istInstant(day, start).getTime() <= at.getTime() ? 'start_in_past' : day > addDays(today, S.horizonDays) ? 'beyond_horizon' : null;
      if (invalid) return refuse(op, invalid, 400, place, o.id, { ...occFacts(o), field: invalid });
      const end = timeOf(minutesOf(start!) + duration!);
      const print = fingerprint({ occurrence: o.id, day, start, duration, reason });
      if (!o.requests.some(r => r.key === requestKey) && options.bookings && !S.rescheduleWithBookings) {
        const b = await options.bookings.affected({ institution: o.institution, itemId: o.itemId, day: o.day, start: o.start, end: o.end, occurrenceId: o.id });
        const paid = b.orders.filter(x => x.status === 'paid');
        if (paid.length) return refuse(op, 'devotee_bookings_attached', 409, place, o.id, { ...occFacts(o), paidOrders: paid.length });
      }
      return guarded(op, place, o.id, async tx => {
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        if (replayOf(fresh, requestKey!, 'reschedule', print, me)) {
          await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), replayed: true }));
          return { occurrence: view(fresh, at), replayed: true };
        }
        await activeIn(tx, temple.id, 'rituals');
        if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { ...occFacts(fresh), status: fresh.status });
        if (Date.parse(fresh.startsAt) <= at.getTime()) throw new Refusal('occurrence_started', 409, occFacts(fresh));
        if (fresh.day === day && fresh.start === start && fresh.durationMinutes === duration) throw new Refusal('no_change', 409, occFacts(fresh));
        const target = await tx.get('ritualDays', dayKey(fresh.institution, day!));
        if (target?.blackout) throw new Refusal('blackout_day', 409, { ...occFacts(fresh), toDay: day! });
        const window = windowClash(target, start!, end);
        if (window) throw new Refusal('blackout_window', 409, { ...occFacts(fresh), toDay: day!, windowFrom: window.from, windowTo: window.to });
        const slotKey = `${fresh.itemId}|${day}|${start}`;
        const [clash] = slotKey === fresh.slotKey ? [] : await tx.find('ritualOccurrences', { slotKey, live: true });
        if (clash) throw new Refusal('occurrence_exists', 409, { ...occFacts(fresh), occurrenceNumber: clash.number });
        // Both calendar days change version (a concurrent blackout or schedule on either day retries).
        await touchDay(tx, await tx.get('ritualDays', dayKey(fresh.institution, fresh.day)), { institution: fresh.institution, jurisdiction: fresh.jurisdiction, day: fresh.day });
        if (day !== fresh.day) await touchDay(tx, target, { institution: fresh.institution, jurisdiction: fresh.jurisdiction, day: day! });
        const startsAt = istInstant(day!, start!), iso = at.toISOString();
        const moved = { day: day!, start: start!, end, durationMinutes: duration!, startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + duration! * 60_000).toISOString(), slotKey };
        if (fresh.priestId) {
          await release(tx, fresh.priestId, fresh.id, fresh.day);
          await occupy(tx, fresh.priestId, { ...fresh, ...moved }, S);
        }
        const set = { ...moved, version: fresh.version + 1,
          reschedules: [...(fresh.reschedules ?? []), { by: me, at: iso, from: { day: fresh.day, start: fresh.start, end: fresh.end }, to: { day: day!, start: start!, end }, reason: reason! }],
          requests: [...fresh.requests, { key: requestKey!, action: 'reschedule' as const, fingerprint: print, by: me, at: iso }],
          history: [...fresh.history, entry(me, iso, 'rescheduled', { fromDay: fresh.day, fromStart: fresh.start, toDay: day!, toStart: start! })] };
        if (!await tx.update('ritualOccurrences', fresh.id, { version: fresh.version, status: 'scheduled' }, set)) throw new Retry();
        if (fresh.priestId) await notify(tx, S, fresh, 'rescheduled', [fresh.priestId], fresh.id + ':v' + set.version, { occurrence: fresh, title: `Ritual moved: ${fresh.itemName}`,
          body: `${fresh.itemName} (${fresh.number}) moved from ${when(fresh)} to ${when({ day: day!, start: start!, end })}.` });
        await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), toDay: day!, toStart: start!, toEnd: end, priest: fresh.priestId ?? 'none', reason: redactText(reason!, 250) }));
        return { occurrence: view({ ...fresh, ...set }, at), replayed: false };
      });
    },

    // ---- 4. Record fulfilment: the assigned priest, or the ritual lead on their behalf with a note, within the window (CR-7). ----
    async fulfil(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.occurrence.fulfil');
      const { doc, ref } = await load('ritualOccurrences', body.occurrence);
      const place0 = doc ? placeOf(doc) : null, me = op.actor.personId;
      // A ritual worker who is not the assignee is refused (without the occurrence details).
      if (doc && place0 && !can(op, P.schedule, place0) && can(op, P.fulfil, place0) && doc.priestId !== me) return refuse(op, 'not_assigned_priest', 409, place0, doc.id, occFacts(doc));
      await require(op, [P.fulfil], place0, ref);
      const o = doc!, place = place0!, at = now(op);
      const temple = (await options.registry.temple(o.institution))!;
      const S = (await gate(op, temple, place)).settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 5, 250);
      const onBehalf = o.priestId !== me;
      const invalid = !requestKey ? 'request_key_required' : note === null ? 'invalid_note' : onBehalf && !S.onBehalf ? 'on_behalf_not_allowed' : onBehalf && !note ? 'note_required_on_behalf' : null;
      if (invalid) return refuse(op, invalid, invalid === 'on_behalf_not_allowed' ? 409 : 400, place, o.id, { ...occFacts(o), field: invalid });
      const print = fingerprint({ occurrence: o.id, note: note ?? null });
      return guarded(op, place, o.id, async tx => {
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        if (replayOf(fresh, requestKey!, 'fulfil', print, me)) {
          await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), replayed: true }));
          return { occurrence: view(fresh, at), replayed: true };
        }
        await activeIn(tx, temple.id, 'rituals', ['suspended']);
        if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { ...occFacts(fresh), status: fresh.status });
        if (!fresh.priestId) throw new Refusal('no_priest_assigned', 409, occFacts(fresh));
        // Phase 8: an occurrence still in preparation, or with an open exception, cannot be performed.
        if (fresh.stage === 'preparation_required') throw new Refusal('preparation_incomplete', 409, occFacts(fresh));
        if (fresh.stage === 'exception') throw new Refusal('exception_open', 409, occFacts(fresh));
        if ((fresh.priestId !== me) !== onBehalf) throw new Refusal('assignment_changed_meanwhile', 409, occFacts(fresh));
        if (Date.parse(fresh.startsAt) > at.getTime()) throw new Refusal('not_started', 409, { ...occFacts(fresh), startsAt: fresh.startsAt });
        if (at.getTime() > fulfilmentCloses(fresh, S)) throw new Refusal('fulfilment_window_closed', 409, occFacts(fresh));
        const iso = at.toISOString();
        const set = { status: 'fulfilled' as const, version: fresh.version + 1, fulfilment: { by: me, role: op.actor.assignment!.role, at: iso, onBehalf, ...(note ? { note } : {}) },
          requests: [...fresh.requests, { key: requestKey!, action: 'fulfil' as const, fingerprint: print, by: me, at: iso }],
          history: [...fresh.history, entry(me, iso, 'fulfilled', { priest: fresh.priestId, onBehalf })] };
        if (!await tx.update('ritualOccurrences', fresh.id, { version: fresh.version, status: 'scheduled' }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), priest: fresh.priestId, onBehalf, ...(note ? { note: redactText(note, 250) } : {}) }));
        return { occurrence: view({ ...fresh, ...set }, at), replayed: false };
      });
    },

    // ---- 5. Cancel a scheduled occurrence with a category and reason (ritual lead, CR-8): frees the priest and the seva time, notifies the
    // priest, then closes the matching booking slots and opens refund requests for paid bookings (settle, retried by the sweep). ----
    async cancel(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.occurrence.cancel');
      const { doc, ref } = await load('ritualOccurrences', body.occurrence);
      await require(op, [P.cancel], doc ? placeOf(doc) : null, ref);
      const o = doc!, place = placeOf(o), me = op.actor.personId, at = now(op);
      const temple = (await options.registry.temple(o.institution))!;
      const S = (await gate(op, temple, place)).settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const category = typeof body.category === 'string' && S.cancelCategories.includes(body.category) ? body.category : null;
      const reason = text(body.reason, 5, 250);
      const invalid = !requestKey ? 'request_key_required' : !category ? 'invalid_category' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, o.id, { ...occFacts(o), field: invalid });
      const print = fingerprint({ occurrence: o.id, category, reason });
      const result = await guarded(op, place, o.id, async tx => {
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        if (replayOf(fresh, requestKey!, 'cancel', print, me)) {
          await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), replayed: true }));
          return { occurrence: view(fresh, at), replayed: true };
        }
        await activeIn(tx, temple.id, 'rituals', ['suspended']);
        if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { ...occFacts(fresh), status: fresh.status });
        if (fresh.priestId) await release(tx, fresh.priestId, fresh.id, fresh.day);
        const iso = at.toISOString();
        const withImpact = !!options.bookings && (S.refundOnCancel || S.closeSlotsOnCancel);
        const set = { status: 'cancelled' as const, version: fresh.version + 1, cancellation: { by: me, role: op.actor.assignment!.role, at: iso, category: category!, reason: reason! },
          ...(withImpact ? { impactPending: true as const } : {}),
          requests: [...fresh.requests, { key: requestKey!, action: 'cancel' as const, fingerprint: print, by: me, at: iso }],
          history: [...fresh.history, entry(me, iso, 'cancelled', { category: category!, ...(fresh.priestId ? { priest: fresh.priestId } : {}) })] };
        if (!await tx.update('ritualOccurrences', fresh.id, { version: fresh.version, status: 'scheduled' }, set, ['live'])) throw new Retry();
        if (fresh.priestId) await notify(tx, S, fresh, 'cancelled', [fresh.priestId], fresh.id + ':v' + set.version, { occurrence: fresh, title: `Ritual cancelled: ${fresh.itemName}`,
          body: `${fresh.itemName} (${fresh.number}) on ${when(fresh)} is cancelled (${cancelCategoryLabels.find(([k]) => k === category)?.[1] ?? category}).` });
        await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), category: category!, reason: redactText(reason!, 250), priest: fresh.priestId ?? 'none',
          afterStart: Date.parse(fresh.startsAt) <= at.getTime(), bookingImpact: withImpact }));
        const { live: _live, ...rest } = fresh;
        return { occurrence: view({ ...rest, ...set } as RitualOccurrence, at), replayed: false };
      });
      if (result.occurrence.impactPending) {
        try { await settle(result.occurrence.id, op); } catch { /* left pending: the sweep retries */ }
        const after = await store.get('ritualOccurrences', result.occurrence.id);
        if (after) return { ...result, occurrence: view(after, at) };
      }
      return result;
    },

    // ---- 6. Declare a whole-day temple blackout (executive officer, CR-4): refused while rituals are scheduled that day. ----
    async declareBlackout(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.blackout.declare');
      const { temple, place } = await core.ownTemple(op, [P.blackout]);
      const S = (await gate(op, temple, place)).settings;
      const at = now(op), today = istDay(at), me = op.actor.personId;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const day = validDay(body.day) ? body.day : null;
      const category = typeof body.category === 'string' && S.blackoutCategories.includes(body.category) ? body.category : null;
      const reason = text(body.reason, 5, 250);
      const invalid = !requestKey ? 'request_key_required' : !day ? 'invalid_date' : day < today ? 'blackout_in_past' : day > addDays(today, S.blackoutHorizonDays) ? 'beyond_horizon'
        : !category ? 'invalid_category' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      return guarded(op, place, dayKey(temple.id, day!), async tx => {
        const existing = await tx.get('ritualDays', dayKey(temple.id, day!));
        if (existing?.blackout) {
          if (existing.blackout.requestKey === requestKey && existing.blackout.by === me && existing.blackout.category === category && existing.blackout.reason === reason) {
            await tx.append(event(op, 'allowed', place, existing.key, { day: day!, category: category!, replayed: true }));
            return { day: existing, replayed: true };
          }
          throw new Refusal('already_blacked_out', 409, { day: day!, category: existing.blackout.category });
        }
        await activeIn(tx, temple.id, 'rituals');
        const scheduled = await tx.find('ritualOccurrences', { institution: temple.id, day: day!, status: 'scheduled' });
        if (scheduled.length && S.refuseBlackoutWhenScheduled) throw new Refusal('rituals_scheduled_on_day', 409, { day: day!, scheduled: scheduled.length, numbers: scheduled.slice(0, 5).map(o => o.number).join(',') });
        const iso = at.toISOString();
        const blackout = { category: category!, reason: reason!, by: me, role: op.actor.assignment!.role, at: iso, requestKey: requestKey! };
        const history = [...(existing?.history ?? []), entry(me, iso, 'blackout_declared', { category: category!, requestKey: requestKey! })];
        await touchDay(tx, existing, { institution: temple.id, jurisdiction: temple.jurisdiction, day: day! }, { blackout, history, ...synthetic(op) });
        await tx.append(event(op, 'allowed', place, dayKey(temple.id, day!), { day: day!, category: category!, reason: redactText(reason!, 250), scheduledThatDay: scheduled.length }));
        return { day: { ...(existing ?? { key: dayKey(temple.id, day!), institution: temple.id, jurisdiction: temple.jurisdiction, day: day!, version: 0 }), blackout, history,
          version: (existing?.version ?? 0) + 1 } as RitualDay, replayed: false, scheduledThatDay: scheduled.length };
      });
    },

    // ---- 7. Lift a blackout with a reason (executive officer). ----
    async liftBlackout(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.blackout.lift');
      const { temple, place } = await core.ownTemple(op, [P.blackout]);
      await gate(op, temple, place);
      const at = now(op), me = op.actor.personId;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const day = validDay(body.day) ? body.day : null;
      const reason = text(body.reason, 5, 250);
      const invalid = !requestKey ? 'request_key_required' : !day ? 'invalid_date' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      return guarded(op, place, dayKey(temple.id, day!), async tx => {
        const existing = await tx.get('ritualDays', dayKey(temple.id, day!));
        if (!existing?.blackout) {
          const last = existing?.history.at(-1);
          if (existing && last?.action === 'blackout_lifted' && last.detail?.requestKey === requestKey && last.by === me) {
            await tx.append(event(op, 'allowed', place, existing.key, { day: day!, replayed: true }));
            return { day: existing, replayed: true };
          }
          throw new Refusal('no_blackout', 409, { day: day! });
        }
        const iso = at.toISOString();
        const history = [...existing.history, entry(me, iso, 'blackout_lifted', { category: existing.blackout.category, requestKey: requestKey! })];
        await touchDay(tx, existing, existing, { history }, ['blackout']);
        await tx.append(event(op, 'allowed', place, existing.key, { day: day!, category: existing.blackout.category, reason: redactText(reason!, 250) }));
        const { blackout: _b, ...rest } = existing;
        return { day: { ...rest, history, version: existing.version + 1 } as RitualDay, replayed: false };
      });
    },

    // ---- Cancellations and refunds reconciliation (CR-8): every cancelled ritual with booking impact, the refunds it opened and their
    // status in the refund workflow, with exceptions (impact not settled, slot still open, paid booking without a refund, refund rejected or
    // failed, amount mismatch). Temple calendar readers. ----
    async reconciliation(session: string, query: { from?: string | null; to?: string | null } = {}) {
      const op = await operation(session, 'ritual.cancellation.reconcile');
      const { temple, place } = await core.ownTemple(op, P.read, true);
      const today = istDay(op.at);
      const from = validDay(query.from) ? query.from : addDays(today, -60), to = validDay(query.to) ? query.to : addDays(today, 120);
      const cancelled = (await store.find('ritualOccurrences', { institution: temple.id, status: 'cancelled', day: { $gte: from, $lte: to } }, 5000))
        .filter(o => o.impact || o.impactPending).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      const rows = [];
      const totals = { rituals: 0, orders: 0, amountMinor: 0, requested: 0, refundedMinor: 0, pending: 0, processing: 0, refunded: 0, rejected: 0, failed: 0, notRefundable: 0, exceptions: 0 };
      for (const o of cancelled) {
        const orders = o.impact?.orders ?? [];
        const refunds = options.bookings && orders.length ? await options.bookings.refunds(o.institution, orders.map(x => x.orderId)) : [];
        const now2 = options.bookings ? await options.bookings.affected({ institution: o.institution, itemId: o.itemId, day: o.day, start: o.start, end: o.end, occurrenceId: o.id }) : { slots: [], orders: [] };
        const exceptions: string[] = [];
        if (o.impactPending || o.impact?.state === 'pending') exceptions.push('impact_not_settled');
        if (o.impact && now2.slots.some(x => x.status === 'open')) exceptions.push('slot_still_open');
        for (const x of now2.orders.filter(x => x.status === 'paid')) if (!refunds.some(r => r.orderId === x.orderId && !['rejected'].includes(r.status))) exceptions.push('paid_without_refund:' + (x.receiptNumber ?? x.orderId.slice(0, 8)));
        const lines = orders.map(x => {
          const r = refunds.filter(r => r.orderId === x.orderId).sort((a, b) => (a.status === 'rejected' ? 1 : 0) - (b.status === 'rejected' ? 1 : 0))[0];
          if (r && r.amountMinor !== x.amountMinor) exceptions.push('amount_mismatch:' + (x.receiptNumber ?? x.orderId.slice(0, 8)));
          if (r?.status === 'rejected') exceptions.push('refund_rejected:' + (x.receiptNumber ?? x.orderId.slice(0, 8)));
          if (r?.status === 'failed') exceptions.push('refund_failed:' + (x.receiptNumber ?? x.orderId.slice(0, 8)));
          if (x.outcome === 'not_refundable') exceptions.push('not_refundable:' + (x.receiptNumber ?? x.orderId.slice(0, 8)));
          return { ...x, refundStatus: r?.status ?? null, refundAmountMinor: r?.amountMinor ?? null };
        });
        totals.rituals++; totals.orders += lines.length; totals.amountMinor += lines.reduce((t, x) => t + x.amountMinor, 0);
        totals.requested += lines.filter(x => x.refundId).length; totals.refundedMinor += lines.filter(x => x.refundStatus === 'refunded').reduce((t, x) => t + (x.refundAmountMinor ?? 0), 0);
        for (const k of ['pending', 'processing', 'refunded', 'rejected', 'failed'] as const) totals[k] += lines.filter(x => x.refundStatus === k).length;
        totals.notRefundable += lines.filter(x => x.outcome === 'not_refundable').length;
        totals.exceptions += exceptions.length;
        rows.push({ occurrence: { id: o.id, number: o.number, itemName: o.itemName, day: o.day, start: o.start, end: o.end, category: o.cancellation?.category ?? '', cancelledAt: o.cancellation?.at ?? '' },
          impact: o.impact ?? null, lines, exceptions, reconciled: !exceptions.length && lines.every(x => x.refundStatus === 'refunded' || x.outcome === 'refund_exists') });
      }
      await store.record(event(op, 'allowed', place, temple.id, { from, to, rituals: totals.rituals, orders: totals.orders, exceptions: totals.exceptions }));
      return { temple, from, to, rows, totals };
    },

    // ---- Notifications: the person's own in-app inbox at the active temple; calendar readers also see the temple's delivery log. ----
    async notifications(session: string) {
      const op = await operation(session, 'ritual.notification.list');
      const { temple, place } = await core.ownTemple(op, [...P.read, ...P.assigned, P.refundApprove, P.refundCheck], true);
      const me = op.actor.personId;
      // Sanitation notifications (module 12) share the store; they have their own inbox (module: null keeps ritual ones only).
      const mine = (await store.find('ritualNotifications', { institution: temple.id, recipient: me, channel: 'in-app', module: null }, 500)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const full = fullReader(op, place);
      const log = full ? (await store.find('ritualNotifications', { institution: temple.id, module: null }, 2000)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200)
        .map(n => ({ id: n.id, kind: n.kind, recipient: n.recipient, channel: n.channel, status: n.status, attempts: n.attempts, occurrenceNumber: n.occurrenceNumber ?? null, createdAt: n.createdAt, sentAt: n.sentAt ?? null, lastError: n.lastError ?? null })) : null;
      await store.record(event(op, 'allowed', place, temple.id, { notifications: mine.length, unread: mine.filter(n => !n.readAt).length }));
      return { temple, personId: me, notifications: mine, log, kinds: notifyEventLabels };
    },
    async markRead(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.notification.read');
      const n = typeof body.notification === 'string' && uuidPattern.test(body.notification) ? await store.get('ritualNotifications', body.notification) : null;
      if (!n || n.recipient !== op.actor.personId || op.actor.assignment?.institution !== n.institution) return refuse(op, 'notification_not_found', 404);
      if (n.readAt) return { notification: n };
      const readAt = op.at.toISOString();
      await store.transact(async tx => { await tx.update('ritualNotifications', n.id, { readAt: null }, { readAt }); await tx.append(event(op, 'allowed', placeOf(n), n.id, { notification: n.id, kind: n.kind })); });
      return { notification: { ...n, readAt } };
    },

    // ---- Ministry oversight (read only, CR-9): counts per temple in scope; a temple drill-down without free text (and without priest
    // identities unless the rule allows them). ----
    async ministryView(session: string) {
      const op = await operation(session, 'ritual.oversight.read');
      const { scope, temples } = await ministryTemples(op);
      const rows = await Promise.all(temples.map(async t => ({ temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, ...(await oversightOf(t, op.at)).summary })));
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      return { scope, today: istDay(op.at), rows, pending: ritualsPending };
    },
    async ministryTemple(session: string, templeId: string) {
      const op = await operation(session, 'ritual.oversight.temple.read');
      const { scope, temples } = await ministryTemples(op);
      const t = temples.find(x => x.id === templeId);
      if (!t) return refuse(op, 'permission_denied', 403, undefined, undefined, { scope: scope.stateScope + (scope.jurisdiction ? '|' + scope.jurisdiction : ''), refDigest: fingerprint({ templeId }).slice(0, 16) });
      const o = await oversightOf(t, op.at);
      await store.record(event(op, 'allowed', { id: t.id, jurisdiction: t.jurisdiction }, t.id, { scheduledAhead: o.summary.scheduledAhead, overdue: o.summary.overdue }));
      return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, today: istDay(op.at), summary: o.summary,
        occurrences: o.occurrences.sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map(x => ({ number: x.number, seva: x.itemName, day: x.day, start: x.start, end: x.end,
          status: x.status, assigned: !!x.priestId, ...(o.settings.ministryShowsPriests && x.priestId ? { priest: x.priestId } : {}), overdue: overdue(x, op.at),
          ...(x.calendarRef ? { source: x.calendarRef.sourceNumber } : {}), ...(x.cancellation ? { cancelCategory: x.cancellation.category } : {}),
          ...(x.impact ? { refundsOpened: x.impact.orders.filter(r => r.refundId).length } : {}) })),
        blackouts: o.blackouts.map(d => ({ day: d.day, category: d.blackout!.category })) };
    },
  };
}
export type Rituals = ReturnType<typeof makeRituals>;
export { blackoutCategoryLabels };

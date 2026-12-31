// Phase 8 (Red Team): the operational lifecycle of a ritual occurrence and the outcome of each devotee booking at it.
//
//   scheduled ──► preparation required ──► ready ──► in progress ──► performed (fulfil, src/rituals.ts)      exception (from any open stage) ──► back
//   open bookings: the occurrence owns ONE booking slot (explicit link, never matched by name/day/time); counter and online sales share its capacity
//   per booking: fulfilled in person | fulfilled by proxy (only when the offering allows booking on behalf) | absent | unfulfilled
//
// Rules (ChatGPT decisions DD-112 onward, provisional pilot): a scheduled occurrence never becomes ready or started on its own; preparation is
// optional per occurrence (a simple daily puja may go straight to in progress); an occurrence in preparation or in exception cannot be performed;
// completing the occurrence does not mark any booking: each booking is recorded on its own, once. Every allowed and refused action writes an
// evidence event. Records of one temple only; another temple's record is refused like a missing one. Request keys make retries idempotent.
import { createHash } from 'node:crypto';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, RitualBookingOutcome, RitualOccurrence } from './hospitality-store.ts';
import type { RitualBookingLink } from './rituals.ts';
import { ritualsPolicy } from './rituals-policy.ts';
import { NO_LIMIT } from './slots.ts';

const P = ritualsPolicy.permissions;
type Stage = NonNullable<RitualOccurrence['stage']>;
// Legal moves of an open occurrence. `none` = plain scheduled. Exception returns only to the stage it came from (see resolveException).
export const stageMoves: Record<'none' | Stage, Stage[]> = {
  none: ['preparation_required', 'ready', 'in_progress', 'exception'],
  preparation_required: ['ready', 'exception'],
  ready: ['preparation_required', 'in_progress', 'exception'],
  in_progress: ['exception'],
  exception: [],
};
export const outcomeLabels: [RitualBookingOutcome['outcome'], string][] = [['fulfilled_in_person', 'Performed, devotee present'], ['fulfilled_proxy', 'Performed on behalf of the devotee'],
  ['absent', 'Devotee absent'], ['unfulfilled', 'Not performed']];
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);

export type RitualLifecycleOptions = HospitalityOptions & { bookings?: RitualBookingLink; clockNow?: () => Date };

export function makeRitualLifecycle(store: HospitalityStore, access: FundAccess, options: RitualLifecycleOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, activeIn } = core;
  const keyOf = (b: Record<string, unknown>) => typeof b.requestKey === 'string' && keyPattern.test(b.requestKey) ? b.requestKey : null;
  async function loadOccurrence(id: unknown) {
    return typeof id === 'string' && uuidPattern.test(id) ? await store.get('ritualOccurrences', id) : null;
  }
  const facts = (o: RitualOccurrence) => ({ occurrence: o.id, occurrenceNumber: o.number, seva: o.itemId, day: o.day, start: o.start, stage: o.stage ?? 'scheduled' });
  const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
  // The ritual lead (schedule permission) may act on any occurrence of the temple; a ritual worker only on the one assigned to them.
  async function actorFor(op: Awaited<ReturnType<typeof operation>>, o: RitualOccurrence | null, ref: string | undefined, lead: boolean) {
    const place = o ? placeOf(o) : undefined;
    if (o && place && !lead && !can(op, P.schedule, place) && can(op, P.fulfil, place) && o.priestId !== op.actor.personId) return refuse(op, 'not_assigned_priest', 409, place, o.id, facts(o));
    await require(op, lead ? [P.schedule] : [P.fulfil], place ?? null, ref);
    return { o: o!, place: place! };
  }

  return {
    // ---- 1. Open bookings: the occurrence gets its own booking slot (capacity shared by the counter and online sales). ----
    async openBookings(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.bookings.open');
      const o0 = await loadOccurrence(body.occurrence);
      const { o, place } = await actorFor(op, o0, typeof body.occurrence === 'string' ? body.occurrence.slice(0, 64) : undefined, true);
      const requestKey = keyOf(body);
      const unlimited = body.capacity === undefined || body.capacity === '' || body.capacity === null;
      const n = typeof body.capacity === 'number' ? body.capacity : typeof body.capacity === 'string' && /^\d{1,5}$/.test(body.capacity.trim()) ? Number(body.capacity.trim()) : NaN;
      const capacity = unlimited ? NO_LIMIT : n;
      if (!requestKey || !(Number.isInteger(capacity) && capacity >= 1 && capacity <= NO_LIMIT)) return refuse(op, !requestKey ? 'request_key_required' : 'invalid_capacity', 400, place, o.id, facts(o));
      // The advance-booking cutoff: online and public booking stops this many minutes before the start (blank = at the start). Counters keep selling until the slot ends.
      const cutoffRaw = body.cutoffMinutes, cutoff = cutoffRaw === undefined || cutoffRaw === '' || cutoffRaw === null ? 0 : typeof cutoffRaw === 'number' ? cutoffRaw : /^\d{1,5}$/.test(String(cutoffRaw).trim()) ? Number(String(cutoffRaw).trim()) : NaN;
      if (!Number.isInteger(cutoff) || cutoff < 0 || cutoff > 14 * 24 * 60) return refuse(op, 'invalid_cutoff', 400, place, o.id, { ...facts(o), field: 'cutoffMinutes' });
      if (!options.bookings) return refuse(op, 'booking_link_unavailable', 409, place, o.id, facts(o));
      // A recurring or festival series takes devotee bookings only once the Executive Officer has approved it.
      const series = await store.get('ritualSeries', o.seriesId);
      if (series?.approval && series.approval.status !== 'approved') return refuse(op, series.approval.status === 'rejected' ? 'series_rejected' : 'series_awaiting_approval', 409, place, o.id, { ...facts(o), series: series.number });
      return guarded(op, place, o.id, async tx => {
        await activeIn(tx, o.institution, 'rituals');
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        if (fresh.slotId) return { occurrence: fresh, slotId: fresh.slotId, replayed: true };
        if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { ...facts(fresh), status: fresh.status });
        if (Date.parse(fresh.startsAt) <= op.at.getTime()) throw new Refusal('occurrence_started', 409, facts(fresh));
        return { fresh };
      }).then(async (r): Promise<{ occurrence: RitualOccurrence; slotId: string; replayed: boolean }> => {
        if ('replayed' in r) return r as { occurrence: RitualOccurrence; slotId: string; replayed: boolean };
        const fresh = (r as { fresh: RitualOccurrence }).fresh;
        const made = await options.bookings!.openSlot({ occurrenceId: fresh.id, institution: fresh.institution, jurisdiction: fresh.jurisdiction, itemId: fresh.itemId, kind: 'seva',
          day: fresh.day, start: fresh.start, end: fresh.end, capacity, by: op.actor.personId, ...(cutoff ? { onlineClosesAt: new Date(Date.parse(fresh.startsAt) - cutoff * 60_000).toISOString() } : {}) });
        if (made.result === 'conflict') return refuse(op, 'slot_already_exists', 409, place, fresh.id, facts(fresh));
        if (made.result === 'closed') return refuse(op, 'ticketing_not_active', 409, place, fresh.id, facts(fresh));
        return guarded(op, place, fresh.id, async tx => {
          const again = (await tx.get('ritualOccurrences', fresh.id))!;
          const iso = op.at.toISOString();
          if (!await tx.update('ritualOccurrences', again.id, { version: again.version }, { version: again.version + 1, slotId: made.slotId, bookingCapacity: capacity, ...(cutoff ? { bookingCutoffMinutes: cutoff } : {}),
            history: [...again.history, entry(op.actor.personId, iso, 'bookings_opened', { slot: made.slotId, capacity, cutoffMinutes: cutoff })] })) throw new Retry();
          await tx.append(event(op, 'allowed', place, again.id, { ...facts(again), slot: made.slotId, capacity }));
          return { occurrence: { ...again, slotId: made.slotId, bookingCapacity: capacity, ...(cutoff ? { bookingCutoffMinutes: cutoff } : {}) }, slotId: made.slotId, replayed: false };
        });
      });
    },

    // ---- 2. Stage changes: prepare, ready, start, exception (lead; the assigned priest may only start). ----
    async setStage(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.stage.set');
      const o0 = await loadOccurrence(body.occurrence);
      const to = body.to as Stage;
      const starting = to === 'in_progress';
      const { o, place } = await actorFor(op, o0, typeof body.occurrence === 'string' ? body.occurrence.slice(0, 64) : undefined, !starting);
      const requestKey = keyOf(body);
      const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 3, 250);
      const bad = !requestKey ? 'request_key_required' : !(to in stageMoves) || to === ('none' as unknown) ? 'invalid_stage' : note === null ? 'invalid_note'
        : (to === 'exception' || to === 'preparation_required') && !note ? 'note_required' : null;
      if (bad) return refuse(op, bad, 400, place, o.id, { ...facts(o), field: bad });
      const print = fingerprint({ o: o.id, to, note: note ?? null });
      return guarded(op, place, o.id, async tx => {
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        const prior = fresh.history.find(h => h.action === 'stage_' + to && h.detail?.requestKey === requestKey);
        if (prior && prior.detail?.fingerprint === print) return { occurrence: fresh, replayed: true };
        await activeIn(tx, o.institution, 'rituals');
        if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { ...facts(fresh), status: fresh.status });
        const from = fresh.stage ?? 'none';
        if (!stageMoves[from].includes(to)) throw new Refusal('stage_change_not_allowed', 409, { ...facts(fresh), to });
        if (starting) {
          if (!fresh.priestId) throw new Refusal('no_priest_assigned', 409, facts(fresh));
          if (Date.parse(fresh.startsAt) > op.at.getTime()) throw new Refusal('not_started', 409, { ...facts(fresh), startsAt: fresh.startsAt });
        }
        const iso = op.at.toISOString();
        const set: Partial<RitualOccurrence> = { stage: to, version: fresh.version + 1,
          ...(to === 'exception' ? { exception: { reason: note!, by: op.actor.personId, at: iso, ...(from !== 'none' && from !== 'exception' ? { from } : {}) } } : {}),
          history: [...fresh.history, entry(op.actor.personId, iso, 'stage_' + to, { from, requestKey: requestKey!, fingerprint: print, ...(note ? { note } : {}) })] };
        if (!await tx.update('ritualOccurrences', fresh.id, { version: fresh.version, status: 'scheduled' }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(fresh), from, to, ...(note ? { note } : {}) }));
        return { occurrence: { ...fresh, ...set }, replayed: false };
      });
    },

    // ---- 3. Resolve an exception: the occurrence returns to the stage it left (or plain scheduled). ----
    async resolveException(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.exception.resolve');
      const o0 = await loadOccurrence(body.occurrence);
      const { o, place } = await actorFor(op, o0, typeof body.occurrence === 'string' ? body.occurrence.slice(0, 64) : undefined, true);
      const requestKey = keyOf(body);
      const note = text(body.note, 5, 250);
      if (!requestKey || !note) return refuse(op, !requestKey ? 'request_key_required' : 'note_required', 400, place, o.id, facts(o));
      return guarded(op, place, o.id, async tx => {
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        if (fresh.stage !== 'exception') {
          if (fresh.history.some(h => h.action === 'exception_resolved' && h.detail?.requestKey === requestKey)) return { occurrence: fresh, replayed: true };
          throw new Refusal('no_open_exception', 409, facts(fresh));
        }
        const iso = op.at.toISOString();
        const back = fresh.exception?.from;
        const set: Partial<RitualOccurrence> = { version: fresh.version + 1, ...(back ? { stage: back } : {}),
          history: [...fresh.history, entry(op.actor.personId, iso, 'exception_resolved', { requestKey: requestKey!, note, returnedTo: back ?? 'scheduled' })] };
        if (!await tx.update('ritualOccurrences', fresh.id, { version: fresh.version, status: 'scheduled' }, set, back ? ['exception'] : ['stage', 'exception'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(fresh), resolved: true, returnedTo: back ?? 'scheduled', note }));
        return { occurrence: { ...fresh, ...set, ...(back ? {} : { stage: undefined }) }, replayed: false };
      });
    },

    // ---- 4. Record what happened to ONE booking. Only while the ritual is in progress or after it was performed; once per booking. ----
    async recordOutcome(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.outcome.record');
      const o0 = await loadOccurrence(body.occurrence);
      const { o, place } = await actorFor(op, o0, typeof body.occurrence === 'string' ? body.occurrence.slice(0, 64) : undefined, false);
      const outcome = outcomeLabels.map(l => l[0]).find(x => x === body.outcome);
      const requestKey = keyOf(body);
      const bookingId = typeof body.booking === 'string' && uuidPattern.test(body.booking) ? body.booking : null;
      const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 3, 250);
      const bad = !requestKey ? 'request_key_required' : !outcome ? 'invalid_outcome' : !bookingId ? 'invalid_booking' : note === null ? 'invalid_note'
        : (outcome === 'absent' || outcome === 'unfulfilled') && !note ? 'note_required' : null;
      if (bad) return refuse(op, bad, 400, place, o.id, { ...facts(o), field: bad });
      if (!o.slotId || !options.bookings) return refuse(op, 'no_bookings_on_occurrence', 409, place, o.id, facts(o));
      const mine = (await options.bookings.bookingsOf({ slotId: o.slotId, institution: o.institution })).find(b => b.bookingId === bookingId);
      if (!mine) return refuse(op, 'booking_not_on_occurrence', 409, place, o.id, { ...facts(o), booking: bookingId ?? "" });
      if (outcome === 'fulfilled_proxy' && !mine.onBehalfAllowed) return refuse(op, 'proxy_not_allowed_for_booking', 409, place, o.id, { ...facts(o), booking: bookingId ?? "" });
      return guarded(op, place, o.id, async tx => {
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        await activeIn(tx, o.institution, 'rituals', ['suspended']);
        if (fresh.status === 'cancelled') throw new Refusal('occurrence_cancelled', 409, facts(fresh));
        if (fresh.status === 'scheduled' && fresh.stage !== 'in_progress') throw new Refusal('ritual_not_in_progress', 409, facts(fresh));
        const existing = await tx.get('ritualBookingOutcomes', bookingId!);
        if (existing) {
          if (existing.outcome === outcome && existing.by === op.actor.personId) return { outcome: existing, replayed: true };
          throw new Refusal('outcome_already_recorded', 409, { ...facts(fresh), booking: bookingId!, recorded: existing.outcome });
        }
        const doc: RitualBookingOutcome = { id: bookingId!, institution: o.institution, ...(o.jurisdiction ? { jurisdiction: o.jurisdiction } : {}), occurrenceId: o.id, occurrenceNumber: o.number,
          orderId: mine.orderId, slotId: o.slotId!, quantity: mine.quantity, outcome: outcome!, ...(note ? { note } : {}), by: op.actor.personId, role: op.actor.assignment!.role,
          at: op.at.toISOString(), version: 1, ...(op.actor.synthetic ? { synthetic: true as const } : {}) };
        if (await tx.insert('ritualBookingOutcomes', doc) === 'duplicate') throw new Refusal('outcome_already_recorded', 409, { ...facts(fresh), booking: bookingId! });
        await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(fresh), booking: bookingId!, order: mine.orderId, outcome: outcome!, quantity: mine.quantity }));
        return { outcome: doc, replayed: false };
      });
    },

    // ---- 4a. A disrupted occurrence (open exception): settle each booking by itself. No silent moves: a full refund through the refund workflow, or another occurrence of the
    // same seva that the devotee agreed to (how and what was agreed is kept, and the places are set aside there). ----
    async resolveBooking(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.booking.resolve');
      const o0 = await loadOccurrence(body.occurrence);
      const { o, place } = await actorFor(op, o0, typeof body.occurrence === 'string' ? body.occurrence.slice(0, 64) : undefined, true);
      const requestKey = keyOf(body);
      const bookingId = typeof body.booking === 'string' && uuidPattern.test(body.booking) ? body.booking : null;
      const kind = body.resolution === 'refund' || body.resolution === 'alternative' ? body.resolution : null;
      const how = (['phone', 'in_person', 'message'] as const).find(h => h === body.how);
      const agreement = body.agreement === undefined ? undefined : text(body.agreement, 5, 250);
      const reason = text(body.reason, 5, 250);
      const alt = kind === 'alternative' && typeof body.alternative === 'string' && uuidPattern.test(body.alternative) ? await store.get('ritualOccurrences', body.alternative) : null;
      const bad = !requestKey ? 'request_key_required' : !bookingId ? 'invalid_booking' : !kind ? 'invalid_resolution' : !reason ? 'reason_required'
        : kind === 'alternative' && (!how ? 'agreement_how_required' : !agreement ? 'agreement_note_required' : !alt ? 'alternative_not_found' : null) || null;
      if (bad) return refuse(op, bad, 400, place, o.id, { ...facts(o), field: bad });
      if (o.stage !== 'exception') return refuse(op, 'occurrence_not_in_exception', 409, place, o.id, facts(o));
      if (!o.slotId || !options.bookings) return refuse(op, 'no_bookings_on_occurrence', 409, place, o.id, facts(o));
      const mine = (await options.bookings.bookingsOf({ slotId: o.slotId, institution: o.institution })).find(b => b.bookingId === bookingId);
      if (!mine) return refuse(op, 'booking_not_on_occurrence', 409, place, o.id, { ...facts(o), booking: bookingId ?? '' });
      if (await store.get('ritualBookingOutcomes', bookingId!)) {
        const done = await store.get('ritualBookingOutcomes', bookingId!);
        if (done?.resolution?.kind === kind && done.by === op.actor.personId) return { outcome: done, replayed: true };
        return refuse(op, 'booking_already_resolved', 409, place, o.id, { ...facts(o), booking: bookingId ?? '' });
      }
      let resolution: NonNullable<RitualBookingOutcome['resolution']>;
      if (kind === 'refund') {
        const r = await options.bookings.requestRefund({ orderId: mine.orderId, institution: o.institution, reason: `Ritual ${o.number} disrupted: ${reason}`, requestedBy: op.actor.personId, requestedRole: op.actor.assignment!.role, source: 'ritual.exception' });
        if ('error' in r) return refuse(op, r.error, 409, place, o.id, { ...facts(o), booking: bookingId ?? '' });
        resolution = { kind: 'refund', refundId: r.refundId };
      } else {
        if (!alt || alt.institution !== o.institution || alt.itemId !== o.itemId || alt.id === o.id || alt.status !== 'scheduled' || Date.parse(alt.startsAt) <= op.at.getTime() || alt.stage === 'exception')
          return refuse(op, 'alternative_not_suitable', 409, place, o.id, facts(o));
        if (!alt.slotId) return refuse(op, 'alternative_bookings_not_open', 409, place, o.id, { ...facts(o), alternative: alt.number });
        const held = await options.bookings.adjustCapacity({ slotId: alt.slotId, institution: o.institution, by: op.actor.personId, delta: -mine.quantity, reason: `Booking moved from ${o.number}` });
        if (held === 'no_capacity' || held === 'failed') return refuse(op, 'no_capacity_at_alternative', 409, place, o.id, { ...facts(o), alternative: alt.number });
        resolution = { kind: 'alternative', occurrenceId: alt.id, occurrenceNumber: alt.number, day: alt.day, start: alt.start, agreement: { how: how!, note: agreement!, by: op.actor.personId, at: op.at.toISOString() } };
      }
      return guarded(op, place, o.id, async tx => {
        const doc: RitualBookingOutcome = { id: bookingId!, institution: o.institution, ...(o.jurisdiction ? { jurisdiction: o.jurisdiction } : {}), occurrenceId: o.id, occurrenceNumber: o.number,
          orderId: mine.orderId, slotId: o.slotId!, quantity: mine.quantity, outcome: 'unfulfilled', note: kind === 'refund' ? 'Refunded: ' + reason : 'Moved by agreement to ' + (resolution as { occurrenceNumber: string }).occurrenceNumber,
          resolution, by: op.actor.personId, role: op.actor.assignment!.role, at: op.at.toISOString(), version: 1, ...(op.actor.synthetic ? { synthetic: true as const } : {}) };
        if (await tx.insert('ritualBookingOutcomes', doc) === 'duplicate') throw new Refusal('booking_already_resolved', 409, { ...facts(o), booking: bookingId! });
        await tx.append(event(op, 'allowed', place, o.id, { ...facts(o), booking: bookingId!, resolution: kind!, quantity: mine.quantity, ...(resolution.kind === 'alternative' ? { alternative: resolution.occurrenceNumber, how: resolution.agreement.how } : { refund: resolution.refundId }) }));
        return { outcome: doc, replayed: false };
      });
    },

    // ---- 4b. The Executive Officer approves or rejects a recurring or festival series (until then its occurrences take no bookings). ----
    async decideSeries(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.series.decide');
      const s0 = typeof body.series === 'string' && uuidPattern.test(body.series) ? await store.get('ritualSeries', body.series) : null;
      const place = s0 ? { id: s0.institution, jurisdiction: s0.jurisdiction } : undefined;
      await require(op, [...P.read], place ?? null, typeof body.series === 'string' ? body.series.slice(0, 64) : undefined);
      const requestKey = keyOf(body), decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, reason = text(body.reason, 5, 250);
      const bad = !s0 ? 'series_not_found' : !requestKey ? 'request_key_required' : !decision ? 'invalid_decision' : !reason ? 'reason_required' : null;
      if (bad || !s0 || !place) return refuse(op, bad ?? 'series_not_found', bad === 'series_not_found' ? 404 : 400, place, s0?.id, { field: bad ?? 'series' });
      if (op.actor.assignment?.role !== 'executive-officer') return refuse(op, 'executive_officer_only', 403, place, s0.id, { series: s0.number });
      return guarded(op, place, s0.id, async tx => {
        const s = (await tx.get('ritualSeries', s0.id))!;
        if (s.versions?.some(v => v.action === decision + 'd' && v.reason === reason && v.by === op.actor.personId)) return { series: s, replayed: true };
        if (!s.approval) throw new Refusal('series_needs_no_approval', 409, { series: s.number });
        if (s.approval.status !== 'awaiting_eo') throw new Refusal('series_already_decided', 409, { series: s.number, status: s.approval.status });
        const iso = op.at.toISOString();
        const set = { approval: { status: decision === 'approve' ? 'approved' as const : 'rejected' as const, by: op.actor.personId, at: iso, reason: reason! },
          versions: [...(s.versions ?? []), { n: (s.versions?.length ?? 0) + 1, at: iso, by: op.actor.personId, action: decision + 'd', reason: reason! }] };
        if (!await tx.update('ritualSeries', s.id, {}, set)) throw new Retry();
        // A rejected series leaves nothing on the calendar: its rituals (which could take no bookings while it waited) are cancelled with the series' reason.
        let cancelled = 0;
        if (decision === 'reject') for (const id of s.occurrenceIds) {
          const o = await tx.get('ritualOccurrences', id);
          if (!o || o.status !== 'scheduled' || o.slotId) continue;
          const upd = { status: 'cancelled' as const, version: o.version + 1, cancellation: { by: op.actor.personId, role: 'executive-officer', at: iso, category: 'scheduled-in-error', reason: 'Series ' + s.number + ' was not approved: ' + reason! },
            history: [...o.history, entry(op.actor.personId, iso, 'cancelled', { category: 'scheduled-in-error', series: s.number })] };
          if (await tx.update('ritualOccurrences', o.id, { version: o.version, status: 'scheduled' }, upd, ['live'])) cancelled++;
        }
        await tx.append(event(op, 'allowed', place, s.id, { series: s.number, decision: decision!, reason: reason!, occurrences: s.occurrenceIds.length, ...(decision === 'reject' ? { cancelled } : {}) }));
        return { series: { ...s, ...set }, replayed: false };
      });
    },
    async pendingSeries(session: string) {
      const op = await operation(session, 'ritual.series.read');
      const place = op.actor.assignment?.institution ? { id: op.actor.assignment.institution, jurisdiction: op.actor.assignment.jurisdiction } : undefined;
      await require(op, [P.schedule, ...P.read], place ?? null, undefined);
      if (!place) return refuse(op, 'assignment_required', 400, undefined, undefined);
      const all = (await store.find('ritualSeries', { institution: place.id }, 2000)).filter(s => s.approval).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { series: all.map(s => ({ id: s.id, number: s.number, seva: s.itemName, repeat: s.repeat, startDay: s.startDay, until: s.until, occurrences: s.occurrenceIds.length, approval: s.approval, versions: s.versions ?? [], createdBy: s.createdBy })),
        awaiting: all.filter(s => s.approval?.status === 'awaiting_eo').length, canDecide: op.actor.assignment?.role === 'executive-officer' };
    },

    // ---- 5. Who booked and what happened: counts and booking references only (no devotee details). ----
    async bookingsOfOccurrence(session: string, occurrenceId: string) {
      const op = await operation(session, 'ritual.bookings.read');
      const o0 = await loadOccurrence(occurrenceId);
      const place = o0 ? placeOf(o0) : undefined;
      if (o0 && place && !can(op, P.schedule, place) && can(op, P.fulfil, place) && o0.priestId !== op.actor.personId) return refuse(op, 'not_assigned_priest', 409, place, o0.id, facts(o0));
      await require(op, [P.schedule, P.fulfil, ...P.read], place ?? null, occurrenceId.slice(0, 64));
      const o = o0!;
      const list = o.slotId && options.bookings ? await options.bookings.bookingsOf({ slotId: o.slotId, institution: o.institution }) : [];
      const done = new Map((await store.find('ritualBookingOutcomes', { institution: o.institution, occurrenceId: o.id })).map(x => [x.id, x]));
      const movedIn = (await store.find('ritualBookingOutcomes', { institution: o.institution }, 5000)).filter(x => x.resolution?.kind === 'alternative' && x.resolution.occurrenceId === o.id)
        .map(x => ({ bookingId: x.id, quantity: x.quantity, from: x.occurrenceNumber, agreedBy: (x.resolution as { agreement: { how: string } }).agreement.how }));
      const rows = list.map(b => ({ ...b, outcome: done.get(b.bookingId)?.outcome ?? 'unresolved', ...(done.get(b.bookingId)?.note ? { note: done.get(b.bookingId)!.note } : {}) }));
      const count = (k: string) => rows.filter(r => r.outcome === k).reduce((n, r) => n + r.quantity, 0);
      return { occurrence: { id: o.id, number: o.number, status: o.status, stage: o.stage ?? 'scheduled', slotId: o.slotId ?? '', capacity: o.bookingCapacity ?? 0 },
        bookings: rows, movedIn, summary: { confirmed: rows.reduce((n, r) => n + r.quantity, 0), fulfilledInPerson: count('fulfilled_in_person'), proxy: count('fulfilled_proxy'),
          absent: count('absent'), unfulfilled: count('unfulfilled'), unresolved: count('unresolved') } };
    },
  };
}
export type RitualLifecycle = ReturnType<typeof makeRitualLifecycle>;

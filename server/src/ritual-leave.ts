// Phase 8 (Red Team): priest leave and absence, and substitution of the priest of an occurrence.
//
//   leave recorded ──► every scheduled occurrence of that priest in the leave days is listed (with its confirmed devotee bookings)
//   substitution:  the ritual lead proposes a replacement ──► Executive Officer approves when confirmed devotee bookings are affected ──► the lead applies it
//                  through the normal assignment (src/rituals.ts), which re-checks qualification and overlap and keeps the original assignment in the history
//
// Rules (ChatGPT decisions DD-112 onward, provisional pilot): leave blocks the priest's days like an occupied time, so nobody can assign that priest on those days;
// a replacement for an occurrence that has confirmed devotee bookings needs the Executive Officer's approval (an Executive Officer's own proposal is approved
// at once and marked so; the standing rule applies that a requester who holds the Executive Officer seat decides it as the officer, and the record says so); with no confirmed bookings the lead may substitute without approval; nothing is silently reassigned; every step writes an evidence event.
import { createHash, randomUUID } from 'node:crypto';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, addDays, hospitalityCore, istInstant, keyPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, RitualLeave, RitualOccurrence, RitualSubstitution } from './hospitality-store.ts';
import type { RitualBookingLink } from './rituals.ts';
import { personPattern } from './rituals-calendar.ts';
import { ritualsPolicy } from './rituals-policy.ts';

const P = ritualsPolicy.permissions;
const MAX_LEAVE_DAYS = 31;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
export const leaveSlotId = (leaveId: string) => 'leave:' + leaveId;
export type RitualLeaveOptions = HospitalityOptions & { bookings?: RitualBookingLink };

export function makeRitualLeave(store: HospitalityStore, access: FundAccess, options: RitualLeaveOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, activeIn } = core;
  const keyOf = (b: Record<string, unknown>) => typeof b.requestKey === 'string' && keyPattern.test(b.requestKey) ? b.requestKey : null;
  const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
  const isOfficer = (op: Awaited<ReturnType<typeof operation>>) => op.actor.assignment?.role === 'executive-officer';
  const daysOf = (from: string, to: string) => { const out: string[] = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
  const priestDayKey = (personId: string, day: string) => personId + ':' + day;
  async function confirmedOf(o: RitualOccurrence) {
    if (!options.bookings) return 0;
    const found = await options.bookings.affected({ institution: o.institution, itemId: o.itemId, day: o.day, start: o.start, end: o.end, occurrenceId: o.id });
    return found.orders.filter(x => x.status === 'paid').length;
  }
  const subFacts = (s: RitualSubstitution) => ({ substitution: s.number, occurrence: s.occurrenceNumber, status: s.status });
  async function numberFor(tx: Parameters<Parameters<typeof store.transact>[0]>[0], institution: string, prefix: string, code: string) {
    const seq = await tx.nextNumber(institution, prefix);
    return { seq, number: `${code}/${prefix}/${String(seq).padStart(6, '0')}` };
  }

  return {
    // ---- 1. Record a priest's leave: blocks the priest's days and lists the occurrences that now need a replacement. ----
    async recordLeave(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.leave.record');
      const place = op.actor.assignment?.institution ? { id: op.actor.assignment.institution, jurisdiction: op.actor.assignment.jurisdiction } : undefined;
      await require(op, [P.schedule], place ?? null, undefined);
      const requestKey = keyOf(body);
      const person = typeof body.priest === 'string' && personPattern.test(body.priest) ? body.priest : null;
      const from = body.from, to = body.to;
      const reason = text(body.reason, 3, 250);
      const bad = !requestKey ? 'request_key_required' : !person ? 'priest_required' : !validDay(from) || !validDay(to) ? 'invalid_day' : to < from ? 'invalid_range' : daysOf(from, to).length > MAX_LEAVE_DAYS ? 'leave_too_long' : !reason ? 'reason_required' : null;
      if (bad || !place) return refuse(op, bad ?? 'assignment_required', 400, place, undefined, { field: bad ?? 'assignment' });
      const days = daysOf(from as string, to as string);
      const print = fingerprint({ person, from, to, reason });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, place.id, 'rituals');
        const [prior] = await tx.find('ritualLeaves', { institution: place.id, requestKey: requestKey! });
        if (prior) {
          if (prior.fingerprint !== print) throw new Refusal('request_key_reused', 409, { leave: prior.number });
          return { leave: prior, replayed: true };
        }
        const overlap = (await tx.find('ritualLeaves', { institution: place.id, personId: person! })).find(l => l.status === 'recorded' && l.fromDay <= (to as string) && l.toDay >= (from as string));
        if (overlap) throw new Refusal('leave_overlaps', 409, { leave: overlap.number });
        const temple = await options.registry.temple(place.id);
        const { seq, number } = await numberFor(tx, place.id, 'RLV', temple?.registryCode ?? place.id);
        const iso = op.at.toISOString(), id = randomUUID();
        for (const day of days) {
          const key = priestDayKey(person!, day);
          const doc = await tx.get('ritualPriestDays', key);
          const slot = { occurrenceId: leaveSlotId(id), institution: place.id, startsAt: istInstant(day, '00:00').toISOString(), endsAt: istInstant(day, '23:59').toISOString() };
          if (!doc) { if (await tx.insert('ritualPriestDays', { key, personId: person!, day, version: 1, slots: [slot] }) === 'duplicate') throw new Retry(); }
          else if (!await tx.update('ritualPriestDays', key, { version: doc.version }, { slots: [...doc.slots, slot], version: doc.version + 1 })) throw new Retry();
        }
        const leave: RitualLeave = { id, institution: place.id, ...(place.jurisdiction ? { jurisdiction: place.jurisdiction } : {}), number, seq, requestKey: requestKey!, fingerprint: print, personId: person!, fromDay: from as string, toDay: to as string,
          reason: reason!, status: 'recorded', recordedBy: op.actor.personId, recordedAt: iso, history: [entry(op.actor.personId, iso, 'recorded', { from: from as string, to: to as string })], version: 1, ...(op.actor.synthetic ? { synthetic: true as const } : {}) };
        if (await tx.insert('ritualLeaves', leave) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, id, { leave: number, priest: person!, from: from as string, to: to as string, days: days.length }));
        return { leave, replayed: false };
      });
    },

    // ---- 2. End a leave early or cancel it: the days are free again. ----
    async cancelLeave(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.leave.cancel');
      const leave0 = typeof body.leave === 'string' && uuidPattern.test(body.leave) ? await store.get('ritualLeaves', body.leave) : null;
      const place = leave0 ? { id: leave0.institution, jurisdiction: leave0.jurisdiction } : undefined;
      await require(op, [P.schedule], place ?? null, typeof body.leave === 'string' ? body.leave.slice(0, 64) : undefined);
      const requestKey = keyOf(body), reason = text(body.reason, 3, 250);
      if (!leave0 || !place || !requestKey || !reason) return refuse(op, !leave0 ? 'leave_not_found' : !requestKey ? 'request_key_required' : 'reason_required', !leave0 ? 404 : 400, place, leave0?.id);
      return guarded(op, place, leave0.id, async tx => {
        const l = (await tx.get('ritualLeaves', leave0.id))!;
        if (l.status === 'cancelled') return { leave: l, replayed: true };
        for (const day of daysOf(l.fromDay, l.toDay)) {
          const doc = await tx.get('ritualPriestDays', priestDayKey(l.personId, day));
          if (doc && doc.slots.some(x => x.occurrenceId === leaveSlotId(l.id)) && !await tx.update('ritualPriestDays', doc.key, { version: doc.version }, { slots: doc.slots.filter(x => x.occurrenceId !== leaveSlotId(l.id)), version: doc.version + 1 })) throw new Retry();
        }
        const iso = op.at.toISOString();
        const set = { status: 'cancelled' as const, version: l.version + 1, history: [...l.history, entry(op.actor.personId, iso, 'cancelled', { reason })] };
        if (!await tx.update('ritualLeaves', l.id, { version: l.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, l.id, { leave: l.number, cancelled: true, reason: reason! }));
        return { leave: { ...l, ...set }, replayed: false };
      });
    },

    // ---- 3. Which occurrences a leave leaves without a priest, how many confirmed devotee bookings each has, and where its substitution stands. ----
    async affected(session: string, leaveId: string) {
      const op = await operation(session, 'ritual.leave.read');
      const leave = uuidPattern.test(leaveId) ? await store.get('ritualLeaves', leaveId) : null;
      const place = leave ? { id: leave.institution, jurisdiction: leave.jurisdiction } : undefined;
      await require(op, [P.schedule, ...P.read], place ?? null, leaveId.slice(0, 64));
      if (!leave) return refuse(op, 'leave_not_found', 404, undefined, undefined);
      const mine = (await store.find('ritualOccurrences', { institution: leave.institution, priestId: leave.personId }, 2000)).filter(o => o.status === 'scheduled' && o.day >= leave.fromDay && o.day <= leave.toDay).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      const subs = await store.find('ritualSubstitutions', { institution: leave.institution, leaveId: leave.id }, 2000);
      const occurrences = [];
      for (const o of mine) {
        const s = subs.filter(x => x.occurrenceId === o.id).sort((a, b) => b.seq - a.seq)[0];
        occurrences.push({ id: o.id, number: o.number, seva: o.itemName, day: o.day, start: o.start, end: o.end, confirmedBookings: await confirmedOf(o), approvalNeeded: (await confirmedOf(o)) > 0,
          ...(s ? { substitution: { id: s.id, number: s.number, status: s.status, replacement: s.replacementId } } : {}) });
      }
      return { leave, occurrences, summary: { occurrences: occurrences.length, withBookings: occurrences.filter(o => o.confirmedBookings > 0).length, withoutReplacement: occurrences.filter(o => !o.substitution || o.substitution.status === 'rejected' || o.substitution.status === 'withdrawn').length } };
    },

    // ---- 4. Propose a replacement. Confirmed devotee bookings → the Executive Officer decides; otherwise approved at once. ----
    async propose(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.substitution.propose');
      const o = typeof body.occurrence === 'string' && uuidPattern.test(body.occurrence) ? await store.get('ritualOccurrences', body.occurrence) : null;
      const place = o ? placeOf(o) : undefined;
      await require(op, [P.schedule], place ?? null, typeof body.occurrence === 'string' ? body.occurrence.slice(0, 64) : undefined);
      const requestKey = keyOf(body), replacement = typeof body.replacement === 'string' && personPattern.test(body.replacement) ? body.replacement : null;
      const reason = text(body.reason, 5, 250);
      const leaveId = typeof body.leave === 'string' && uuidPattern.test(body.leave) ? body.leave : undefined;
      const bad = !o ? 'occurrence_not_found' : !requestKey ? 'request_key_required' : !replacement ? 'replacement_required' : !reason ? 'reason_required' : null;
      if (bad || !o || !place) return refuse(op, bad ?? 'occurrence_not_found', bad === 'occurrence_not_found' ? 404 : 400, place, o?.id, { field: bad ?? 'occurrence' });
      const confirmed = await confirmedOf(o);
      const print = fingerprint({ o: o.id, replacement, reason, leaveId: leaveId ?? null });
      return guarded(op, place, o.id, async tx => {
        await activeIn(tx, o.institution, 'rituals');
        const [prior] = await tx.find('ritualSubstitutions', { institution: o.institution, requestKey: requestKey! });
        if (prior) {
          if (prior.fingerprint !== print) throw new Refusal('request_key_reused', 409, subFacts(prior));
          return { substitution: prior, replayed: true };
        }
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { occurrence: fresh.number, status: fresh.status });
        if (!fresh.priestId) throw new Refusal('no_priest_to_replace', 409, { occurrence: fresh.number });
        if (fresh.priestId === replacement) throw new Refusal('replacement_is_current_priest', 409, { occurrence: fresh.number });
        if (Date.parse(fresh.startsAt) <= op.at.getTime()) throw new Refusal('occurrence_started', 409, { occurrence: fresh.number });
        const open = (await tx.find('ritualSubstitutions', { institution: o.institution, occurrenceId: o.id })).find(s => s.status === 'awaiting_approval' || s.status === 'approved');
        if (open) throw new Refusal('substitution_already_open', 409, subFacts(open));
        const leave = leaveId ? await tx.get('ritualLeaves', leaveId) : null;
        if (leaveId && (!leave || leave.institution !== o.institution)) throw new Refusal('leave_not_found', 404, { leave: leaveId });
        const temple = await options.registry.temple(o.institution);
        const { seq, number } = await numberFor(tx, o.institution, 'RSB', temple?.registryCode ?? o.institution);
        const iso = op.at.toISOString(), needs = confirmed > 0 && !isOfficer(op);
        const doc: RitualSubstitution = { id: randomUUID(), institution: o.institution, ...(o.jurisdiction ? { jurisdiction: o.jurisdiction } : {}), number, seq, requestKey: requestKey!, fingerprint: print,
          occurrenceId: o.id, occurrenceNumber: o.number, originalId: fresh.priestId, replacementId: replacement!, ...(leaveId ? { leaveId } : {}), reason: reason!, confirmedBookings: confirmed,
          status: needs ? 'awaiting_approval' : 'approved', approval: { required: confirmed > 0, ...(needs ? {} : { by: op.actor.personId, role: op.actor.assignment!.role, at: iso, auto: confirmed > 0 ? 'executive_officer_own_request' : 'no_confirmed_bookings' }) },
          proposedBy: op.actor.personId, proposedAt: iso, history: [entry(op.actor.personId, iso, 'proposed', { confirmedBookings: confirmed })], version: 1, ...(op.actor.synthetic ? { synthetic: true as const } : {}) };
        if (await tx.insert('ritualSubstitutions', doc) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, o.id, { ...subFacts(doc), original: doc.originalId, replacement: replacement!, confirmedBookings: confirmed, approvalRequired: needs }));
        return { substitution: doc, replayed: false };
      });
    },

    // ---- 5. The Executive Officer decides a proposal that affects confirmed devotee bookings. ----
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.substitution.decide');
      const s0 = typeof body.substitution === 'string' && uuidPattern.test(body.substitution) ? await store.get('ritualSubstitutions', body.substitution) : null;
      const place = s0 ? { id: s0.institution, jurisdiction: s0.jurisdiction } : undefined;
      await require(op, [...P.read], place ?? null, typeof body.substitution === 'string' ? body.substitution.slice(0, 64) : undefined);
      const requestKey = keyOf(body), decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, reason = text(body.reason, 5, 250);
      const bad = !s0 ? 'substitution_not_found' : !requestKey ? 'request_key_required' : !decision ? 'invalid_decision' : !reason ? 'reason_required' : null;
      if (bad || !s0 || !place) return refuse(op, bad ?? 'substitution_not_found', bad === 'substitution_not_found' ? 404 : 400, place, s0?.id, { field: bad ?? 'substitution' });
      if (!isOfficer(op)) return refuse(op, 'executive_officer_only', 403, place, s0.id, subFacts(s0));
      return guarded(op, place, s0.id, async tx => {
        const s = (await tx.get('ritualSubstitutions', s0.id))!;
        if (s.history.some(h => h.action === decision + 'd' && h.detail?.requestKey === requestKey)) return { substitution: s, replayed: true };
        if (s.status !== 'awaiting_approval') throw new Refusal('substitution_not_awaiting_approval', 409, subFacts(s));
        const o = (await tx.get('ritualOccurrences', s.occurrenceId))!;
        if (decision === 'approve' && (o.status !== 'scheduled' || o.priestId !== s.originalId || Date.parse(o.startsAt) <= op.at.getTime())) throw new Refusal('occurrence_changed', 409, subFacts(s));
        const iso = op.at.toISOString();
        const set = { status: decision === 'approve' ? 'approved' as const : 'rejected' as const, version: s.version + 1,
          approval: { required: true, by: op.actor.personId, role: op.actor.assignment!.role, at: iso, reason: reason! },
          history: [...s.history, entry(op.actor.personId, iso, decision + 'd', { requestKey: requestKey!, reason: reason!, ...(s.proposedBy === op.actor.personId ? { samePerson: true } : {}) })] };
        if (!await tx.update('ritualSubstitutions', s.id, { version: s.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, s.id, { ...subFacts(s), decision: decision!, reason: reason! }));
        return { substitution: { ...s, ...set }, replayed: false };
      });
    },

    // ---- 6. Withdraw a proposal that has not been applied. ----
    async withdraw(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.substitution.withdraw');
      const s0 = typeof body.substitution === 'string' && uuidPattern.test(body.substitution) ? await store.get('ritualSubstitutions', body.substitution) : null;
      const place = s0 ? { id: s0.institution, jurisdiction: s0.jurisdiction } : undefined;
      await require(op, [P.schedule], place ?? null, typeof body.substitution === 'string' ? body.substitution.slice(0, 64) : undefined);
      const reason = text(body.reason, 3, 250);
      if (!s0 || !place || !reason) return refuse(op, !s0 ? 'substitution_not_found' : 'reason_required', !s0 ? 404 : 400, place, s0?.id);
      return guarded(op, place, s0.id, async tx => {
        const s = (await tx.get('ritualSubstitutions', s0.id))!;
        if (s.status === 'withdrawn') return { substitution: s, replayed: true };
        if (s.status !== 'awaiting_approval' && s.status !== 'approved') throw new Refusal('substitution_closed', 409, subFacts(s));
        const iso = op.at.toISOString();
        const set = { status: 'withdrawn' as const, version: s.version + 1, history: [...s.history, entry(op.actor.personId, iso, 'withdrawn', { reason: reason! })] };
        if (!await tx.update('ritualSubstitutions', s.id, { version: s.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, s.id, { ...subFacts(s), withdrawn: true }));
        return { substitution: { ...s, ...set }, replayed: false };
      });
    },

    // ---- 7. Leaves and open substitutions of the temple (for the lead's and the Executive Officer's pages). ----
    async list(session: string) {
      const op = await operation(session, 'ritual.leave.list');
      const place = op.actor.assignment?.institution ? { id: op.actor.assignment.institution, jurisdiction: op.actor.assignment.jurisdiction } : undefined;
      await require(op, [P.schedule, ...P.read], place ?? null, undefined);
      if (!place) return refuse(op, 'assignment_required', 400, undefined, undefined);
      const leaves = (await store.find('ritualLeaves', { institution: place.id }, 500)).sort((a, b) => b.seq - a.seq);
      const substitutions = (await store.find('ritualSubstitutions', { institution: place.id }, 500)).sort((a, b) => b.seq - a.seq);
      return { leaves, substitutions, awaitingApproval: substitutions.filter(s => s.status === 'awaiting_approval').length, can: { record: can(op, P.schedule, place as never), decide: isOfficer(op) } };
    },
  };
}

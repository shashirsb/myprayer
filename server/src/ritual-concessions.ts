// Phase 8 (Red Team): complimentary and sponsored seva places.
//
//   proposed by the ritual lead ──► approved by the Executive Officer ──► the places leave the sale capacity of the occurrence's slot ──► completed after the ritual
//   (cancelled or withdrawn: the places return)           an Executive Officer's own proposal is approved at once and marked so
//
// Rules (ChatGPT decisions DD-112 onward, provisional pilot): only an Executive Officer can authorise a place without a charge; anyone else is refused; each place names a
// beneficiary (private to the temple) and a reason; the ticket value of the seva is kept for reporting but is NEVER income; a sponsored place is paid by a donation that stays in Fund
// Collection: it is linked by its receipt number, the receipt must be issued and large enough for the places, and one receipt backs one live place only (so the donation is
// never counted twice, and nothing is added to seva sales). Places are bounded by the slot: they cannot exceed what is left for sale.
import { createHash, randomUUID } from 'node:crypto';
import type { FundAccess } from './fund-core.ts';
import type { FundStore } from './funds-store.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, RitualConcession, RitualOccurrence } from './hospitality-store.ts';
import type { RitualBookingLink, RitualCatalogue } from './rituals.ts';
import { ritualsPolicy } from './rituals-policy.ts';

const P = ritualsPolicy.permissions;
const MAX_PLACES = 10;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
export type RitualConcessionOptions = HospitalityOptions & { bookings?: RitualBookingLink; catalogue?: RitualCatalogue };
export const concessionLabels: [RitualConcession['kind'], string][] = [['complimentary', 'Complimentary (by the Executive Officer)'], ['sponsored', 'Sponsored by a donation']];

// The approved tariff of a seva in force on a day: the latest approved revision that has taken effect.
async function tariffOf(catalogue: RitualCatalogue, itemId: string, day: string) {
  const item = await catalogue.item(itemId);
  if (!item || !catalogue.revisions) return null;
  const live = (await catalogue.revisions(item)).filter(t => t.approval && t.effectiveOn <= day).sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn));
  return live[0] ? { id: live[0].id, amountMinor: live[0].amountMinor } : null;
}

export function makeRitualConcessions(store: HospitalityStore, access: FundAccess, options: RitualConcessionOptions, funds?: FundStore) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, placeOf, activeIn } = core;
  const keyOf = (b: Record<string, unknown>) => typeof b.requestKey === 'string' && keyPattern.test(b.requestKey) ? b.requestKey : null;
  const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
  const isOfficer = (op: Awaited<ReturnType<typeof operation>>) => op.actor.assignment?.role === 'executive-officer';
  const facts = (c: RitualConcession) => ({ concession: c.number, occurrence: c.occurrenceNumber, kind: c.kind, status: c.status, quantity: c.quantity });
  // The beneficiary is private: lists for reports never carry it.
  const publicView = ({ beneficiary: _b, ...rest }: RitualConcession) => rest;
  async function reserve(c: RitualConcession, by: string, delta: number, reason: string) {
    if (!c.slotId || !options.bookings) return 'unlimited' as const;
    return options.bookings.adjustCapacity({ slotId: c.slotId, institution: c.institution, by, delta, reason });
  }

  return {
    // ---- 1. Propose: the ritual lead (or the Executive Officer) asks for places without a charge for one occurrence. ----
    async propose(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.concession.propose');
      const o = typeof body.occurrence === 'string' && uuidPattern.test(body.occurrence) ? await store.get('ritualOccurrences', body.occurrence) : null;
      const place = o ? placeOf(o) : undefined;
      await require(op, isOfficer(op) ? [...P.read] : [P.schedule], place ?? null, typeof body.occurrence === 'string' ? body.occurrence.slice(0, 64) : undefined);
      const requestKey = keyOf(body);
      const kind = concessionLabels.map(l => l[0]).find(k => k === body.kind);
      const quantity = typeof body.quantity === 'number' ? body.quantity : /^\d{1,2}$/.test(String(body.quantity ?? '')) ? Number(body.quantity) : NaN;
      // The value of a place is the approved tariff of the seva in force on the day of the ritual; a typed value is ignored (Red Team Lead, Phase 8).
      const priced = o && options.catalogue?.revisions ? await tariffOf(options.catalogue, o.itemId, o.day) : null;
      const value = priced ? priced.amountMinor : NaN;
      const beneficiary = text(body.beneficiary, 3, 80), reason = text(body.reason, 5, 250);
      const receiptNumber = body.receipt === undefined || body.receipt === '' ? undefined : text(body.receipt, 4, 64);
      const bad = !o ? 'occurrence_not_found' : !requestKey ? 'request_key_required' : !kind ? 'invalid_kind' : !(Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_PLACES) ? 'invalid_quantity'
        : !priced ? 'no_approved_tariff' : !beneficiary ? 'beneficiary_required' : !reason ? 'reason_required' : kind === 'sponsored' && !receiptNumber ? 'receipt_required' : receiptNumber === null ? 'invalid_receipt' : null;
      if (bad || !o || !place) return refuse(op, bad ?? 'occurrence_not_found', bad === 'occurrence_not_found' ? 404 : 400, place, o?.id, { field: bad ?? 'occurrence' });
      const receipt = kind === 'sponsored' && funds ? (await funds.find('donations', { institution: o.institution, number: receiptNumber! }, 1))[0] : undefined;
      if (kind === 'sponsored') {
        if (!receipt) return refuse(op, 'receipt_not_found', 404, place, o.id, { occurrence: o.number });
        if (receipt.status !== 'issued') return refuse(op, 'receipt_not_valid', 409, place, o.id, { occurrence: o.number });
        if (receipt.amountMinor - (receipt.returnedMinor ?? 0) < value * quantity) return refuse(op, 'receipt_too_small', 409, place, o.id, { occurrence: o.number, needed: value * quantity });
      }
      const print = fingerprint({ o: o.id, kind, quantity, value, beneficiary, reason, receipt: receiptNumber ?? null });
      const auto = isOfficer(op);
      const result = await guarded(op, place, o.id, async tx => {
        await activeIn(tx, o.institution, 'rituals');
        const [prior] = await tx.find('ritualConcessions', { institution: o.institution, requestKey: requestKey! });
        if (prior) {
          if (prior.fingerprint !== print) throw new Refusal('request_key_reused', 409, facts(prior));
          return { concession: prior, replayed: true };
        }
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { occurrence: fresh.number, status: fresh.status });
        if (Date.parse(fresh.startsAt) <= op.at.getTime()) throw new Refusal('occurrence_started', 409, { occurrence: fresh.number });
        const id = randomUUID();
        if (receipt && (await tx.find('ritualConcessions', { institution: o.institution, receiptLive: receipt.id })).length) throw new Refusal('receipt_already_linked', 409, { receipt: receipt.number });
        const seq = await tx.nextNumber(o.institution, 'RCN');
        const iso = op.at.toISOString();
        const doc: RitualConcession = { id, institution: o.institution, ...(o.jurisdiction ? { jurisdiction: o.jurisdiction } : {}), number: `${o.number.split('/')[0]}/RCN/${String(seq).padStart(6, '0')}`, seq,
          requestKey: requestKey!, fingerprint: print, kind: kind!, occurrenceId: o.id, occurrenceNumber: o.number, ...(fresh.slotId ? { slotId: fresh.slotId } : {}), itemId: o.itemId, itemName: o.itemName,
          quantity, valueMinor: value, tariffId: priced!.id, beneficiary: beneficiary!, reason: reason!, ...(receipt ? { sponsor: { receiptId: receipt.id, receiptNumber: receipt.number, fundId: receipt.fund.id, amountMinor: receipt.amountMinor - (receipt.returnedMinor ?? 0) } } : {}),
          receiptLive: receipt ? receipt.id : 'none:' + id, status: 'awaiting_approval', reserved: false, proposedBy: op.actor.personId, proposedRole: op.actor.assignment!.role, proposedAt: iso,
          history: [entry(op.actor.personId, iso, 'proposed', { kind: kind!, quantity })], version: 1, ...(op.actor.synthetic ? { synthetic: true as const } : {}) };
        if (await tx.insert('ritualConcessions', doc) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, o.id, { ...facts(doc), valueMinor: value, ...(receipt ? { receipt: receipt.number } : {}) }));
        return { concession: doc, replayed: false };
      });
      // An Executive Officer's own proposal is decided at once (the standing rule), and marked so.
      if (auto && !result.replayed && result.concession.status === 'awaiting_approval') return this.decide(session, { concession: result.concession.id, decision: 'approve', reason: 'Executive Officer proposal', requestKey: 'auto-' + result.concession.id.slice(0, 24), auto: true }, true);
      return { concession: publicView(result.concession), replayed: result.replayed };
    },

    // ---- 2. Decide: only an Executive Officer. Approval sets the places aside from the slot's sale capacity. ----
    async decide(session: string, body: Record<string, unknown>, auto = false) {
      const op = await operation(session, 'ritual.concession.decide');
      const c0 = typeof body.concession === 'string' && uuidPattern.test(body.concession) ? await store.get('ritualConcessions', body.concession) : null;
      const place = c0 ? { id: c0.institution, jurisdiction: c0.jurisdiction } : undefined;
      await require(op, [...P.read], place ?? null, typeof body.concession === 'string' ? body.concession.slice(0, 64) : undefined);
      const requestKey = keyOf(body), decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, reason = text(body.reason, 5, 250);
      const bad = !c0 ? 'concession_not_found' : !requestKey ? 'request_key_required' : !decision ? 'invalid_decision' : !reason ? 'reason_required' : null;
      if (bad || !c0 || !place) return refuse(op, bad ?? 'concession_not_found', bad === 'concession_not_found' ? 404 : 400, place, c0?.id, { field: bad ?? 'concession' });
      if (!isOfficer(op)) return refuse(op, 'executive_officer_only', 403, place, c0.id, facts(c0));
      const done = await guarded(op, place, c0.id, async tx => {
        const c = (await tx.get('ritualConcessions', c0.id))!;
        if (c.history.some(h => (h.action === 'approved' || h.action === 'rejected') && h.detail?.requestKey === requestKey)) return { concession: c, replayed: true };
        if (c.status !== 'awaiting_approval') throw new Refusal('concession_not_awaiting_approval', 409, facts(c));
        const o = (await tx.get('ritualOccurrences', c.occurrenceId))!;
        if (decision === 'approve' && (o.status !== 'scheduled' || Date.parse(o.startsAt) <= op.at.getTime())) throw new Refusal('occurrence_changed', 409, facts(c));
        const iso = op.at.toISOString();
        const set: Partial<RitualConcession> = { status: decision === 'approve' ? 'approved' : 'rejected', version: c.version + 1, approval: { by: op.actor.personId, role: op.actor.assignment!.role, at: iso, reason: reason!, ...(auto ? { auto: true } : {}) },
          ...(decision === 'reject' ? { receiptLive: 'none:' + c.id } : {}), history: [...c.history, entry(op.actor.personId, iso, decision + 'd', { requestKey: requestKey!, reason: reason!, ...(auto ? { auto: true } : {}) })] };
        if (!await tx.update('ritualConcessions', c.id, { version: c.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(c), decision: decision!, reason: reason!, ...(auto ? { auto: true } : {}) }));
        return { concession: { ...c, ...set } as RitualConcession, replayed: false };
      });
      if (decision === 'approve' && !done.replayed) {
        const r = await reserve(done.concession, op.actor.personId, -done.concession.quantity, 'Concession ' + done.concession.number);
        if (r === 'no_capacity' || r === 'failed') {
          // No room left for sale: the approval is withdrawn by the same record, never a half-reserved place.
          await store.transact(async tx => {
            const c = (await tx.get('ritualConcessions', done.concession.id))!;
            const iso = op.at.toISOString();
            await tx.update('ritualConcessions', c.id, { version: c.version }, { status: 'rejected' as const, receiptLive: 'none:' + c.id, version: c.version + 1, history: [...c.history, entry(op.actor.personId, iso, 'rejected', { reason: 'no_capacity_left' })] });
          });
          return refuse(op, 'no_capacity_for_places', 409, place, c0.id, facts(done.concession));
        }
        await store.transact(async tx => {
          const c = (await tx.get('ritualConcessions', done.concession.id))!;
          if (!await tx.update('ritualConcessions', c.id, { version: c.version }, { reserved: r === 'saved', version: c.version + 1 })) throw new Retry();
        });
        return { concession: publicView({ ...done.concession, reserved: r === 'saved' }), replayed: false };
      }
      return { concession: publicView(done.concession), replayed: done.replayed };
    },

    // ---- 3. Cancel or withdraw: the places go back on sale; a sponsor receipt is free to back another place (any refund of the donation is a Fund Collection matter). ----
    async cancel(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.concession.cancel');
      const c0 = typeof body.concession === 'string' && uuidPattern.test(body.concession) ? await store.get('ritualConcessions', body.concession) : null;
      const place = c0 ? { id: c0.institution, jurisdiction: c0.jurisdiction } : undefined;
      await require(op, isOfficer(op) ? [...P.read] : [P.schedule], place ?? null, typeof body.concession === 'string' ? body.concession.slice(0, 64) : undefined);
      const requestKey = keyOf(body), reason = text(body.reason, 5, 250);
      if (!c0 || !place || !requestKey || !reason) return refuse(op, !c0 ? 'concession_not_found' : !requestKey ? 'request_key_required' : 'reason_required', !c0 ? 404 : 400, place, c0?.id);
      const done = await guarded(op, place, c0.id, async tx => {
        const c = (await tx.get('ritualConcessions', c0.id))!;
        if (c.status === 'cancelled' || c.status === 'withdrawn') return { concession: c, replayed: true, release: false };
        if (c.status === 'completed' || c.status === 'rejected') throw new Refusal('concession_closed', 409, facts(c));
        const iso = op.at.toISOString(), pending = c.status === 'awaiting_approval';
        const set: Partial<RitualConcession> = { status: pending ? 'withdrawn' : 'cancelled', receiptLive: 'none:' + c.id, version: c.version + 1, history: [...c.history, entry(op.actor.personId, iso, pending ? 'withdrawn' : 'cancelled', { reason: reason! })] };
        if (!await tx.update('ritualConcessions', c.id, { version: c.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(c), cancelled: true, reason: reason! }));
        return { concession: { ...c, ...set } as RitualConcession, replayed: false, release: c.reserved };
      });
      if (done.release) await reserve(done.concession, op.actor.personId, done.concession.quantity, 'Concession ' + done.concession.number + ' cancelled');
      return { concession: publicView(done.concession), replayed: done.replayed };
    },

    // ---- 4. Complete after the ritual was performed (the beneficiary was served). ----
    async complete(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.concession.complete');
      const c0 = typeof body.concession === 'string' && uuidPattern.test(body.concession) ? await store.get('ritualConcessions', body.concession) : null;
      const o = c0 ? await store.get('ritualOccurrences', c0.occurrenceId) : null;
      const place = o ? placeOf(o) : undefined;
      await require(op, [P.schedule, P.fulfil], place ?? null, typeof body.concession === 'string' ? body.concession.slice(0, 64) : undefined);
      const requestKey = keyOf(body);
      if (!c0 || !o || !place || !requestKey) return refuse(op, !c0 ? 'concession_not_found' : 'request_key_required', !c0 ? 404 : 400, place, c0?.id);
      return guarded(op, place, c0.id, async tx => {
        const c = (await tx.get('ritualConcessions', c0.id))!;
        if (c.status === 'completed') return { concession: publicView(c), replayed: true };
        if (c.status !== 'approved') throw new Refusal('concession_not_approved', 409, facts(c));
        const occ = (await tx.get('ritualOccurrences', c.occurrenceId))!;
        if (occ.status !== 'fulfilled') throw new Refusal('ritual_not_performed', 409, facts(c));
        const iso = op.at.toISOString();
        const set: Partial<RitualConcession> = { status: 'completed', completedAt: iso, completedBy: op.actor.personId, version: c.version + 1, history: [...c.history, entry(op.actor.personId, iso, 'completed', { requestKey })] };
        if (!await tx.update('ritualConcessions', c.id, { version: c.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(c), completed: true }));
        return { concession: publicView({ ...c, ...set } as RitualConcession), replayed: false };
      });
    },

    // ---- 5. The register of the temple (private: the Executive Officer and the ritual lead see the beneficiary; the totals never carry it). ----
    async list(session: string, occurrenceId?: string) {
      const op = await operation(session, 'ritual.concession.read');
      const place = op.actor.assignment?.institution ? { id: op.actor.assignment.institution, jurisdiction: op.actor.assignment.jurisdiction } : undefined;
      await require(op, [P.schedule, ...P.read], place ?? null, undefined);
      if (!place) return refuse(op, 'assignment_required', 400, undefined, undefined);
      const all = (await store.find('ritualConcessions', { institution: place.id }, 2000)).filter(c => !occurrenceId || c.occurrenceId === occurrenceId).sort((a, b) => b.seq - a.seq);
      const live = all.filter(c => c.status === 'approved' || c.status === 'completed');
      const total = (kind: RitualConcession['kind']) => ({ places: live.filter(c => c.kind === kind).reduce((n, c) => n + c.quantity, 0), valueMinor: live.filter(c => c.kind === kind).reduce((n, c) => n + c.quantity * c.valueMinor, 0) });
      return { concessions: all, awaitingApproval: all.filter(c => c.status === 'awaiting_approval').length, totals: { complimentary: total('complimentary'), sponsored: total('sponsored'), incomeMinor: 0 }, canDecide: isOfficer(op) };
    },
  };
}
export type { RitualOccurrence };

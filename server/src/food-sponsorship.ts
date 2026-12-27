// Sponsored Annadanam (Red Team Phase 6 round 2, ChatGPT ruling 2026-12-26): a devotee gives to the Annadana fund through Fund Collection and gets the normal donation receipt; the
// administrator links that receipt to one sponsored-Annadanam serving; the kitchen serves; the Executive Officer reviews the fulfilment. The donation and its revenue stay in Fund Collection
// only: this record never creates income, never copies the amount into food sales, and a receipt can be linked to one live service at a time (no duplicate recognition). If the service is
// cancelled the Executive Officer moves the sponsorship to another sponsored serving or releases it (any refund of the donation is a Fund Collection correction, not done here).
import { randomUUID } from 'node:crypto';
import { redactNote, redactText } from './evidence.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess } from './fund-core.ts';
import type { FundStore } from './funds-store.ts';
import type { HistoryEntry, HospitalityStore, MealSponsorship, ServiceSlot } from './hospitality-store.ts';
import { istDay } from './settlement.ts';

const servedOf = (slot: ServiceSlot) => slot.fulfilled + (slot.headcount ?? []).reduce((s, h) => s + h.count, 0);

export function makeFoodSponsorship(store: HospitalityStore, access: FundAccess, options: HospitalityOptions, funds?: FundStore) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, ownTemple, guarded, activeIn, synthetic, policy, can, readAs } = core;
  const P = policy.permissions;
  const readPermissions = [P.configure, P.rates.approve, 'temple.operations.read', ...P.kitchen.read];
  const hist = (by: string, at: string, action: string, detail?: HistoryEntry['detail']): HistoryEntry => ({ at, by, action, ...(detail ? { detail } : {}) });
  const view = (x: MealSponsorship, slot: ServiceSlot | null | undefined) => {
    const served = slot ? servedOf(slot) : 0;
    const service = !slot ? 'missing' : slot.status === 'closed' ? (served > 0 ? 'ended' : 'cancelled') : slot.date < istDay(new Date()) ? 'ended' : 'open';
    return { ...x, served, service, needsAttention: x.status === 'linked' && service === 'cancelled' };
  };
  async function receiptOf(templeId: string, number: string) {
    if (!funds) return null;
    const [r] = await funds.find('donations', { institution: templeId, number }, 1);
    return r ?? null;
  }
  return {
    // Everything the Sponsors card needs: sponsored serving times, the links, and the totals per serving.
    async overview(session: string) {
      const op = await operation(session, 'food.sponsor.read');
      const { temple, place } = await ownTemple(op, readPermissions, true);
      const [links, slots, offerings] = await Promise.all([store.find('mealSponsors', { institution: temple.id }, 2000), store.find('slots', { institution: temple.id }, 4000), store.find('offerings', { institution: temple.id }, 500)]);
      const sponsored = new Set(offerings.filter(o => o.serviceClass === 'sponsored_annadanam').map(o => o.id));
      const sponsoredSlots = slots.filter(s => sponsored.has(s.offeringId)).sort((a, b) => b.date.localeCompare(a.date) || a.start.localeCompare(b.start));
      const byId = new Map(slots.map(s => [s.id, s] as const));
      await store.record(event(op, 'allowed', place, temple.id, { sponsors: links.length }));
      return { temple, personId: op.actor.personId, today: istDay(op.at), slots: sponsoredSlots.slice(0, 200).map(s => ({ id: s.id, offeringName: s.offeringName, date: s.date, start: s.start, end: s.end, status: s.status, served: servedOf(s) })),
        links: links.sort((a, b) => b.linkedAt.localeCompare(a.linkedAt)).map(l => view(l, byId.get(l.slotId))), can: { link: can(op, P.configure, place), review: can(op, P.rates.approve, place, readAs(op)) } };
    },
    async link(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'food.sponsor.link');
      const { temple, place } = await ownTemple(op, [P.configure]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const slot = typeof body.slot === 'string' && uuidPattern.test(body.slot) ? await store.get('slots', body.slot) : null;
      const number = text(body.receipt, 4, 64), reason = text(body.reason, 5, 250);
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, temple.id);
      if (!slot || slot.institution !== temple.id) return refuse(op, 'slot_not_found', 404, place, temple.id);
      const offering = await store.get('offerings', slot.offeringId);
      if (offering?.serviceClass !== 'sponsored_annadanam') return refuse(op, 'not_a_sponsored_service', 409, place, slot.id);
      if (slot.status !== 'open') return refuse(op, 'service_closed', 409, place, slot.id);
      if (!number) return refuse(op, 'receipt_number_required', 400, place, slot.id, { field: 'receipt' });
      if (!reason) return refuse(op, 'reason_required', 400, place, slot.id, { field: 'reason' });
      const receipt = await receiptOf(temple.id, number!);
      if (!receipt) return refuse(op, 'receipt_not_found', 404, place, slot.id);
      if (receipt.status !== 'issued') return refuse(op, 'receipt_not_valid', 409, place, slot.id);
      if (receipt.fund.id !== 'annadana') return refuse(op, 'receipt_not_annadana_fund', 409, place, slot.id);
      const amountMinor = receipt.amountMinor - (receipt.returnedMinor ?? 0);
      if (amountMinor <= 0) return refuse(op, 'receipt_returned', 409, place, slot.id);
      const at = op.at.toISOString();
      return guarded(op, place, slot.id, async tx => {
        await activeIn(tx, temple.id, 'prasada', ['not_requested', 'suspended']);
        const [again] = await tx.find('mealSponsors', { institution: temple.id, requestKey });
        if (again) { if (again.slotId !== slot.id || again.receiptNumber !== receipt.number) throw new Refusal('request_key_reused', 409); return { sponsorship: view(again, slot), replayed: true }; }
        if ((await tx.find('mealSponsors', { institution: temple.id, receiptId: receipt.id, live: true })).length) throw new Refusal('receipt_already_linked', 409);
        const doc: MealSponsorship = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, slotId: slot.id, offeringId: slot.offeringId, offeringName: slot.offeringName, date: slot.date, requestKey: requestKey!,
          receiptId: receipt.id, receiptNumber: receipt.number, fundId: receipt.fund.id, fundName: receipt.fund.name, amountMinor, donorKind: receipt.donorKind, ...(receipt.donorKind === 'named' ? { donorDisplay: receipt.donorDisplay } : {}),
          status: 'linked', live: true, linkedBy: op.actor.personId, linkedAt: at, reason: redactNote(reason!), history: [hist(op.actor.personId, at, 'linked', { receipt: receipt.number })], version: 1, ...synthetic(op) };
        if (await tx.insert('mealSponsors', doc) === 'duplicate') throw new Refusal('receipt_already_linked', 409);
        await tx.append(event(op, 'allowed', place, doc.id, { slot: slot.id, receipt: receipt.number, amountMinor, donorKind: receipt.donorKind }));
        return { sponsorship: view(doc, slot), replayed: false };
      });
    },
    // The Executive Officer reviews a served sponsored service: the meals actually served are recorded beside the donations that paid for it.
    async review(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'food.sponsor.review');
      const { temple, place } = await ownTemple(op, [P.rates.approve], true);
      const slot = typeof body.slot === 'string' && uuidPattern.test(body.slot) ? await store.get('slots', body.slot) : null;
      const note = text(body.reason, 5, 250);
      if (!slot || slot.institution !== temple.id) return refuse(op, 'slot_not_found', 404, place, temple.id);
      if (!note) return refuse(op, 'reason_required', 400, place, slot.id, { field: 'reason' });
      const at = op.at.toISOString();
      return guarded(op, place, slot.id, async tx => {
        const fresh = (await tx.get('slots', slot.id))!;
        if (fresh.status === 'open' && fresh.date >= istDay(op.at)) throw new Refusal('service_not_ended', 409);
        const links = (await tx.find('mealSponsors', { institution: temple.id, slotId: slot.id })).filter(l => l.status === 'linked');
        if (!links.length) throw new Refusal('nothing_to_review', 409);
        if (fresh.status === 'closed' && servedOf(fresh) === 0) throw new Refusal('service_cancelled_move_or_release', 409);
        const served = servedOf(fresh);
        for (const l of links) if (!await tx.update('mealSponsors', l.id, { version: l.version }, { status: 'reviewed' as const, reviewed: { by: op.actor.personId, at, served, note: redactNote(note!) }, version: l.version + 1, history: [...l.history, hist(op.actor.personId, at, 'reviewed', { served })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, slot.id, { slot: slot.id, sponsorships: links.length, served }));
        return { slot: slot.id, reviewed: links.length, served };
      });
    },
    // The service was cancelled or rescheduled: the Executive Officer moves the sponsorship to another sponsored serving (the donation stays where it is).
    async move(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'food.sponsor.move');
      const { temple, place } = await ownTemple(op, [P.rates.approve], true);
      const link = typeof body.sponsorship === 'string' && uuidPattern.test(body.sponsorship) ? await store.get('mealSponsors', body.sponsorship) : null;
      const target = typeof body.slot === 'string' && uuidPattern.test(body.slot) ? await store.get('slots', body.slot) : null;
      const why = text(body.reason, 5, 250);
      if (!link || link.institution !== temple.id) return refuse(op, 'sponsorship_not_found', 404, place, temple.id);
      if (!target || target.institution !== temple.id || target.id === link.slotId) return refuse(op, 'slot_not_found', 404, place, link.id);
      if (!why) return refuse(op, 'reason_required', 400, place, link.id, { field: 'reason' });
      const offering = await store.get('offerings', target.offeringId);
      if (offering?.serviceClass !== 'sponsored_annadanam') return refuse(op, 'not_a_sponsored_service', 409, place, link.id);
      if (target.status !== 'open') return refuse(op, 'service_closed', 409, place, link.id);
      const at = op.at.toISOString();
      return guarded(op, place, link.id, async tx => {
        const cur = (await tx.get('mealSponsors', link.id))!;
        if (cur.status !== 'linked') throw new Refusal('not_linked', 409);
        const next: MealSponsorship = { ...cur, id: randomUUID(), slotId: target.id, offeringId: target.offeringId, offeringName: target.offeringName, date: target.date, requestKey: 'mv-' + randomUUID(), status: 'linked', live: true,
          linkedBy: op.actor.personId, linkedAt: at, reason: redactNote(why!), movedFrom: cur.id, history: [hist(op.actor.personId, at, 'moved_here', { from: cur.slotId })], version: 1 };
        delete next.reviewed; delete next.movedTo; delete next.released;
        if (!await tx.update('mealSponsors', cur.id, { version: cur.version }, { status: 'moved' as const, movedTo: { sponsorship: next.id, slot: target.id, by: op.actor.personId, at, reason: redactNote(why!) }, version: cur.version + 1,
          history: [...cur.history, hist(op.actor.personId, at, 'moved', { to: target.id })] }, ['live'])) throw new Retry();
        if (await tx.insert('mealSponsors', next) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, next.id, { from: cur.slotId, to: target.id, receipt: cur.receiptNumber }));
        return { sponsorship: next };
      });
    },
    // The sponsorship is not going ahead: the Executive Officer releases the link. The receipt is free to be linked again; the donation itself is untouched.
    async release(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'food.sponsor.release');
      const { temple, place } = await ownTemple(op, [P.rates.approve], true);
      const link = typeof body.sponsorship === 'string' && uuidPattern.test(body.sponsorship) ? await store.get('mealSponsors', body.sponsorship) : null;
      const why = text(body.reason, 5, 250);
      if (!link || link.institution !== temple.id) return refuse(op, 'sponsorship_not_found', 404, place, temple.id);
      if (!why) return refuse(op, 'reason_required', 400, place, link.id, { field: 'reason' });
      const at = op.at.toISOString();
      return guarded(op, place, link.id, async tx => {
        const cur = (await tx.get('mealSponsors', link.id))!;
        if (cur.status !== 'linked') throw new Refusal('not_linked', 409);
        if (!await tx.update('mealSponsors', cur.id, { version: cur.version }, { status: 'released' as const, released: { by: op.actor.personId, at, reason: redactNote(why!) }, version: cur.version + 1,
          history: [...cur.history, hist(op.actor.personId, at, 'released')] }, ['live'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, cur.id, { receipt: cur.receiptNumber, released: true }));
        return { sponsorship: cur.id };
      });
    },
  };
}

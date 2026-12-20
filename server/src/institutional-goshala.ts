// Goshala (Module 19, IN-5 and IN-6): a register of animals by temple-unique tag with arrival, shed moves, transfers out and deaths as events (a
// death or transfer is confirmed by a different person), daily feed and produce logs per shed, and sponsorship receipts recorded by the
// accountant (journalled, masked, erased after retention). Veterinary and clinical details are NOT kept: only an external reference to the
// veterinary record, and any clinical field in a request is refused (IN-11).
//     animal: active ─► (death or transfer recorded ─► confirmed by another person) ─► deceased | transferred
import { holdsEo } from './eo-own.ts';
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { maskName, maskPhone } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, Retry, addDays, keyPattern, refPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { InstAnimal, InstAnimalEvent, InstSponsorship } from './institutional-store.ts';
import { speciesLabels, sponsorModeLabels } from './institutional-policy.ts';
import { P, addMonthsToDay, entry, fingerprint, intOf, phonePattern } from './institutional.ts';
import type { Ctx } from './institutional.ts';
import { istDay } from './settlement.ts';
import { upiAmountCheck } from './upi-collect.ts';

const tagPattern = /^[A-Z0-9][A-Z0-9-]{1,19}$/, shedPattern = /^[A-Z0-9][A-Z0-9-]{0,11}$/, vetPattern = /^[A-Za-z0-9][A-Za-z0-9/._-]{3,39}$/;
export const sourceLabels: [string, string][] = [['born', 'Born in the goshala'], ['donated', 'Donated'], ['purchased', 'Purchased'], ['rescued', 'Rescued']];
export const produceKinds: [string, string][] = [['milk', 'Milk (litres)'], ['dung', 'Dung (kg)']];
export const feedItems: [string, string][] = [['green-fodder', 'Green fodder'], ['dry-fodder', 'Dry fodder'], ['concentrate', 'Concentrate feed'], ['jaggery', 'Jaggery'], ['water-additive', 'Mineral mixture']];

export function makeGoshala(ctx: Ctx) {
  const { store, core, numberFor, mine, loadOwn, approver, screen, lineage, post, cashAccount, policyRef } = ctx;
  const { operation, event, refuse, guarded, activeIn, can, synthetic, readAs } = core;
  const aniFacts = (a: Pick<InstAnimal, 'id' | 'number' | 'tag' | 'species'>) => ({ animal: a.id, animalNumber: a.number, tag: a.tag, species: a.species });
  const spnFacts = (x: Pick<InstSponsorship, 'id' | 'number'>) => ({ sponsorship: x.id, sponsorshipNumber: x.number });
  const maskedSponsor = (x: InstSponsorship, full: boolean): InstSponsorship => full ? x : { ...x, sponsor: { name: x.sponsor.name === '(erased)' ? x.sponsor.name : maskName(x.sponsor.name), phone: x.sponsor.phone ? maskPhone(x.sponsor.phone) : '' } };
  const pending = (a: InstAnimal) => a.events.find(e => e.status === 'recorded' && (e.type === 'death' || e.type === 'transfer-out'));

  return {
    async overview(session: string) {
      const op = await operation(session, 'institutional.goshala.read');
      const { temple, place, s } = await mine(op, [...P.read], true);
      const today = istDay(op.at);
      const [animals, feed, produce, sponsorships] = await Promise.all([store.find('instAnimals', { institution: temple.id }, 20000), store.find('instFeed', { institution: temple.id }, 50000),
        store.find('instProduce', { institution: temple.id }, 50000), store.find('instSponsorships', { institution: temple.id }, 20000)]);
      await store.record(event(op, 'allowed', place, temple.id, { animals: animals.length }));
      const sheds = [...new Set(animals.filter(a => a.status === 'active').map(a => a.shed))].sort();
      // Feed gaps (IN-5): a shed with animals and no feed log for a day of the last week (today excluded until the day is over).
      const gaps = s.feedLogDaily ? sheds.flatMap(shed => [1, 2, 3, 4, 5, 6, 7].map(n => addDays(today, -n)).filter(d => !feed.some(f => f.shed === shed && f.day === d) && animals.some(a => a.shed === shed && a.arrivedOn <= d))
        .map(day => ({ shed, day }))) : [];
      const full = ctx.full(op, place);
      return { temple, place, today, personId: op.actor.personId, moduleState: (await core.moduleOf(temple.id, 'goshala')).state, settings: s, species: speciesLabels.filter(([k]) => s.goshalaSpecies.includes(k)), sources: sourceLabels, feedItems, produceKinds,
        sheds, animals: animals.sort((a, b) => a.seq - b.seq).map(a => ({ ...a, pendingEvent: pending(a)?.id ?? null })), feedGaps: gaps,
        feed: feed.filter(f => f.day >= addDays(today, -7)).sort((a, b) => b.day.localeCompare(a.day)), produce: produce.filter(p => p.day >= addDays(today, -7)).sort((a, b) => b.day.localeCompare(a.day)),
        sponsorships: sponsorships.sort((a, b) => b.seq - a.seq).slice(0, 100).map(x => maskedSponsor(x, full)), sponsorModes: sponsorModeLabels.filter(([k]) => s.sponsorModes.includes(k)),
        can: { register: can(op, P.configure, place) || can(op, P.operate, place), operate: can(op, P.operate, place), confirm: can(op, P.approve, place, readAs(op)), sponsor: can(op, P.account, place) } };
    },
    async animal(session: string, id: string) {
      const op = await operation(session, 'institutional.animal.read');
      const { doc: a, place, s } = await loadOwn(op, 'instAnimals', id, [...P.read], true);
      const sponsorships = (await store.find('instSponsorships', { animalId: a.id }, 200)).sort((x, y) => y.seq - x.seq);
      await store.record(event(op, 'allowed', place, a.id, aniFacts(a)));
      const me = op.actor.personId, pend = pending(a);
      return { animal: a, today: istDay(op.at), personId: me, settings: s, sponsorships: sponsorships.map(x => maskedSponsor(x, ctx.full(op, place))), events: await lineage(a.institution, new Set([a.id, ...a.events.map(e => e.id)])),
        can: { event: a.status === 'active' && !pend && (can(op, P.operate, place) || can(op, P.configure, place)),
          confirm: !!pend && pend.by !== me && can(op, P.approve, place, { initiatorPersonId: pend.by, amountMinor: 0 }), confirmHeld: !!pend && can(op, P.approve, place, readAs(op)) } };
    },
    async register(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.animal.register');
      const { temple, place, s } = await mine(op, [P.configure, P.operate]);
      await screen(op, place, body);
      const today = istDay(op.at), requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const tag = typeof body.tag === 'string' && tagPattern.test(body.tag.trim().toUpperCase()) ? body.tag.trim().toUpperCase() : null, species = typeof body.species === 'string' && s.goshalaSpecies.includes(body.species) ? body.species : null;
      const sex = body.sex === 'female' || body.sex === 'male' ? body.sex : null, source = typeof body.source === 'string' && sourceLabels.some(([k]) => k === body.source) ? body.source : null;
      const arrivedOn = validDay(body.arrivedOn) && body.arrivedOn <= today ? body.arrivedOn : null, shed = typeof body.shed === 'string' && shedPattern.test(body.shed.trim().toUpperCase()) ? body.shed.trim().toUpperCase() : null;
      const name = body.name === undefined || body.name === '' ? undefined : text(body.name, 2, 40), vetRef = body.vetRef === undefined || body.vetRef === '' ? undefined : typeof body.vetRef === 'string' && vetPattern.test(body.vetRef.trim()) ? body.vetRef.trim() : null;
      const invalid = !requestKey ? 'request_key_required' : !tag ? 'invalid_tag' : !species ? 'invalid_species' : !sex ? 'invalid_sex' : !source ? 'invalid_source' : !arrivedOn ? 'invalid_arrival_date' : !shed ? 'invalid_shed'
        : name === null ? 'invalid_name' : vetRef === null ? 'invalid_vet_reference' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const print = fingerprint({ tag, species, sex, source, arrivedOn, shed, name: name ?? null, vetRef: vetRef ?? null });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'goshala');
        const [existing] = await tx.find('instAnimals', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.registeredBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { ...aniFacts(existing), replayed: true }));
          return { animal: existing, replayed: true };
        }
        const [taken] = await tx.find('instAnimals', { institution: temple.id, tag });
        if (taken) throw new Refusal('tag_taken', 409, { tag: tag!, animalNumber: taken.number });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, temple.id, 'ANM');
        const ev: InstAnimalEvent = { id: randomUUID(), type: source === 'born' ? 'birth' : 'arrival', day: arrivedOn!, at, by: op.actor.personId, shed: shed!, status: 'confirmed' };
        const a: InstAnimal = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, tag: tag!, species: species!, sex: sex!, ...(name ? { name } : {}), source: source!,
          arrivedOn: arrivedOn!, shed: shed!, ...(vetRef ? { vetRef } : {}), status: 'active', events: [ev], registeredBy: op.actor.personId, registeredAt: at, version: 1, history: [entry(op.actor.personId, at, 'registered', { source: source! })],
          policy: policyRef(await ctx.settingsOf(temple)), ...synthetic(op) };
        if (await tx.insert('instAnimals', a) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, a.id, { ...aniFacts(a), sex: sex!, source: source!, shed: shed!, arrivedOn: arrivedOn!, ...(vetRef ? { vetRef: redactText(vetRef) } : {}) }));
        return { animal: a, replayed: false };
      });
    },
    // A shed move takes effect at once; a death or a transfer out waits for confirmation by a different person when the rule requires it (IN-5).
    async recordEvent(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.animal.event');
      const { doc: a0, place, s } = await loadOwn(op, 'instAnimals', body.animal, [P.operate, P.configure]);
      await screen(op, place, body, a0.id);
      const today = istDay(op.at), type = body.type === 'move' || body.type === 'transfer-out' || body.type === 'death' ? body.type : null;
      const day = validDay(body.day) && body.day <= today && body.day >= a0.arrivedOn ? body.day : null, reason = text(body.reason, 5, 250);
      const to = type === 'move' ? (typeof body.shed === 'string' && shedPattern.test(body.shed.trim().toUpperCase()) ? body.shed.trim().toUpperCase() : null) : type === 'transfer-out' ? text(body.to, 3, 120) : undefined;
      const invalid = a0.status !== 'active' ? 'animal_not_active' : !type ? 'invalid_event_type' : !day ? 'invalid_event_day' : !reason && type !== 'move' ? 'reason_required' : to === null ? 'destination_required' : pending(a0) ? 'event_already_pending' : null;
      if (invalid) return refuse(op, invalid, invalid === 'animal_not_active' || invalid === 'event_already_pending' ? 409 : 400, place, a0.id, { ...aniFacts(a0), field: invalid });
      const needsConfirmation = (type === 'death' && s.deathConfirmedIndependently) || (type === 'transfer-out' && s.transferNeedsApproval);
      return guarded(op, place, a0.id, async tx => {
        await activeIn(tx, a0.institution, 'goshala');
        const a = await tx.get('instAnimals', a0.id);
        if (!a || a.status !== 'active' || pending(a)) throw new Refusal('event_already_pending', 409, aniFacts(a0));
        const at = op.at.toISOString();
        const ev: InstAnimalEvent = { id: randomUUID(), type: type!, day: day!, at, by: op.actor.personId, ...(reason ? { reason } : {}), ...(to && type === 'move' ? { shed: to } : {}), ...(to && type === 'transfer-out' ? { to } : {}),
          status: needsConfirmation ? 'recorded' : 'confirmed' };
        const apply: Partial<InstAnimal> = !needsConfirmation ? (type === 'move' ? { shed: to! } : type === 'death' ? { status: 'deceased' } : { status: 'transferred' }) : {};
        if (!await tx.update('instAnimals', a.id, { version: a.version }, { ...apply, events: [...a.events, ev], version: a.version + 1, history: [...a.history, entry(op.actor.personId, at, 'event_' + type, { day: day! })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, a.id, { ...aniFacts(a), eventId: ev.id, eventType: type!, day: day!, awaitingConfirmation: needsConfirmation, ...(reason ? { reason: redactText(reason) } : {}), ...(type === 'move' ? { fromShed: a.shed, shed: to! } : {}) }));
        return { animal: { ...a, ...apply, events: [...a.events, ev] }, event: ev };
      });
    },
    async confirmEvent(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.animal.confirm');
      const { doc: a0, place } = await loadOwn(op, 'instAnimals', body.animal, [P.approve]);
      const pend = pending(a0);
      if (!pend) return refuse(op, 'no_event_pending', 409, place, a0.id, aniFacts(a0));
      if (pend.by === op.actor.personId && !holdsEo(op.actor, place.id)) return refuse(op, 'confirmer_not_independent', 403, place, a0.id, aniFacts(a0));
      await approver(op, place, { initiator: pend.by, amountMinor: 0, ref: a0.id, reasonSelf: 'confirmer_not_independent' });
      const decision = body.decision === 'confirm' || body.decision === 'reject' ? body.decision : null, note = text(body.reason ?? body.note, 5, 250);
      if (!decision || !note) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place, a0.id, aniFacts(a0));
      return guarded(op, place, a0.id, async tx => {
        await activeIn(tx, a0.institution, 'goshala', ['suspended']);
        const a = await tx.get('instAnimals', a0.id), p = a ? pending(a) : undefined;
        if (!a || !p || p.id !== pend.id) throw new Refusal('no_event_pending', 409, aniFacts(a0));
        const at = op.at.toISOString(), ok = decision === 'confirm';
        const events = a.events.map(e => e.id === p.id ? { ...e, status: ok ? 'confirmed' as const : 'rejected' as const, confirmedBy: op.actor.personId, confirmedAt: at, note } : e);
        const apply: Partial<InstAnimal> = ok ? (p.type === 'death' ? { status: 'deceased' } : { status: 'transferred' }) : {};
        if (!await tx.update('instAnimals', a.id, { version: a.version }, { ...apply, events, version: a.version + 1, history: [...a.history, entry(op.actor.personId, at, 'event_' + decision, { eventType: p.type })] })) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, a.id, { ...aniFacts(a), eventId: p.id, eventType: p.type, decision, recordedBy: p.by, decisionReason: redactText(note) }), action: 'institutional.animal.' + decision });
        return { animal: { ...a, ...apply, events } };
      });
    },

    // ---- Daily feed and produce logs (IN-5) ----
    async logFeed(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.feed.record');
      const { temple, place } = await mine(op, [P.operate]);
      const today = istDay(op.at), day = validDay(body.day) && body.day <= today && body.day >= addDays(today, -3) ? body.day : null;
      const shed = typeof body.shed === 'string' && shedPattern.test(body.shed.trim().toUpperCase()) ? body.shed.trim().toUpperCase() : null, item = typeof body.item === 'string' && feedItems.some(([k]) => k === body.item) ? body.item : null;
      const qty = Number(body.quantityKg);
      const invalid = !day ? 'invalid_day' : !shed ? 'invalid_shed' : !item ? 'invalid_feed_item' : !Number.isFinite(qty) || qty <= 0 || qty > 20000 ? 'invalid_quantity' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      return guarded(op, place, undefined, async tx => {
        await activeIn(tx, temple.id, 'goshala');
        const key = [temple.id, shed, day, item].join('|');
        if (!(await tx.find('instAnimals', { institution: temple.id, shed })).some(a => a.status === 'active')) throw new Refusal('shed_has_no_animals', 409, { shed: shed! });
        const log = { key, id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, shed: shed!, day: day!, item: item!, quantityKg: Math.round(qty * 10) / 10, recordedBy: op.actor.personId, recordedAt: op.at.toISOString(), ...synthetic(op) };
        if (await tx.insert('instFeed', log) === 'duplicate') throw new Refusal('feed_already_logged', 409, { shed: shed!, day: day!, item: item! });
        await tx.append(event(op, 'allowed', place, log.id, { shed: shed!, day: day!, item: item!, quantityKg: log.quantityKg }));
        return { feed: log };
      });
    },
    async logProduce(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.produce.record');
      const { temple, place } = await mine(op, [P.operate]);
      const today = istDay(op.at), day = validDay(body.day) && body.day <= today && body.day >= addDays(today, -3) ? body.day : null;
      const shed = typeof body.shed === 'string' && shedPattern.test(body.shed.trim().toUpperCase()) ? body.shed.trim().toUpperCase() : null, kind = typeof body.kind === 'string' && produceKinds.some(([k]) => k === body.kind) ? body.kind : null;
      const qty = Number(body.quantity);
      const invalid = !day ? 'invalid_day' : !shed ? 'invalid_shed' : !kind ? 'invalid_produce_kind' : !Number.isFinite(qty) || qty <= 0 || qty > 20000 ? 'invalid_quantity' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      return guarded(op, place, undefined, async tx => {
        await activeIn(tx, temple.id, 'goshala');
        const log = { key: [temple.id, shed, day, kind].join('|'), id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, shed: shed!, day: day!, kind: kind!, quantity: Math.round(qty * 10) / 10,
          unit: kind === 'milk' ? 'litres' : 'kg', recordedBy: op.actor.personId, recordedAt: op.at.toISOString(), ...synthetic(op) };
        if (await tx.insert('instProduce', log) === 'duplicate') throw new Refusal('produce_already_logged', 409, { shed: shed!, day: day!, kind: kind! });
        await tx.append(event(op, 'allowed', place, log.id, { shed: shed!, day: day!, kind: kind!, quantity: log.quantity }));
        return { produce: log };
      });
    },

    // ---- Sponsorship receipts (IN-6): the accountant; one numbered receipt and one balanced journal entry per sponsorship. ----
    async sponsor(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.sponsorship.record');
      const { temple, place, s } = await mine(op, [P.account]);
      await screen(op, place, body);
      const today = istDay(op.at), requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const name = text(body.sponsorName, 3, 100), phone = typeof body.sponsorPhone === 'string' && phonePattern.test(body.sponsorPhone.trim()) ? body.sponsorPhone.trim() : null, amount = toPaise(body.amount);
      const mode = typeof body.mode === 'string' && s.sponsorModes.includes(body.mode) ? body.mode : null, reference = typeof body.reference === 'string' && body.reference.trim() ? body.reference.trim() : undefined;
      const months = body.months === undefined || body.months === '' ? s.sponsorPeriodMonths : intOf(body.months);
      const animal = typeof body.animal === 'string' && body.animal !== '' ? (uuidPattern.test(body.animal) ? await store.get('instAnimals', body.animal) : false) : undefined;
      const invalid = !requestKey ? 'request_key_required' : !name ? 'sponsor_name_required' : !phone ? 'invalid_phone' : amount === null || amount < s.sponsorMinMinor || amount > 100_000_000 ? 'invalid_amount' : !mode ? 'payment_mode_required'
        : mode === 'cash' && reference ? 'reference_not_expected_for_cash' : mode !== 'cash' && !(reference && refPattern.test(reference)) ? 'payment_reference_required' : months === null || months < 1 || months > 36 ? 'invalid_period'
        : animal === false || (animal && (animal.institution !== temple.id || animal.status !== 'active')) ? 'animal_not_found' : upiAmountCheck(body, amount!);
      if (invalid) return refuse(op, invalid, invalid === 'animal_not_found' ? 404 : 400, place, undefined, { field: invalid });
      const print = fingerprint({ name, phone, amount, mode, reference: reference ?? null, months, animal: animal ? animal.id : null });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'goshala');
        const [existing] = await tx.find('instSponsorships', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.recordedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { ...spnFacts(existing), replayed: true }));
          return { sponsorship: maskedSponsor(existing, true), replayed: true };
        }
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, temple.id, 'SPN');
        const x: InstSponsorship = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, sponsor: { name: name!, phone: phone! },
          ...(animal ? { animalId: animal.id, animalTag: animal.tag } : {}), amountMinor: amount!, mode: mode!, ...(reference ? { reference } : {}), months: months!, from: today, to: addMonthsToDay(today, months!),
          recordedBy: op.actor.personId, recordedAt: at, version: 1, history: [entry(op.actor.personId, at, 'recorded', { amountMinor: amount! })], policy: policyRef(await ctx.settingsOf(temple)), ...synthetic(op) };
        if (await tx.insert('instSponsorships', x) === 'duplicate') throw new Retry();
        await post(tx, { institution: temple.id, jurisdiction: temple.jurisdiction, sourceKey: 'goshala-sponsorship|' + x.id, kind: 'goshala_sponsorship', by: op.actor.personId, at: op.at, refs: { sponsorship: x.id, sponsorshipNumber: number }, memo: 'Goshala sponsorship ' + number, ...synthetic(op) },
          [[cashAccount(mode!), amount!], ['sponsorIncome', -amount!]]);
        await tx.append(event(op, 'allowed', place, x.id, { ...spnFacts(x), amountMinor: amount!, mode: mode!, months: months!, ...(x.animalTag ? { tag: x.animalTag } : {}), ...(reference ? { reference: redactText(reference) } : {}) }));
        return { sponsorship: maskedSponsor(x, true), replayed: false };
      });
    },
  };
}
export type Goshala = ReturnType<typeof makeGoshala>;

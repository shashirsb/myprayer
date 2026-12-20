// Kalyana mantapa and marriage/cultural programmes (Module 19, IN-1 and IN-2). The executive officer proposes a hall and its tariff; a different
// appointed administrator with a current authority instrument covering the tariff approves it. A programme (marriage, cultural, discourse,
// community function) books one hall for one IST day and time window: bookings of a hall never overlap (with a buffer), are refused on temple
// blackout days (Module 11) and during approved or live festivals (Module 13), and are serialized by a version fence on the hall-day document.
// The accountant records the advance and the balance (recorded offline, journalled with demo account codes); the booking is confirmed when the
// advance is in. A cancellation refunds by the rule in effect (full, share, none) and the accountant records the refund.
//     hall: proposed ─► active (independent approval) ─► tariff revision: pending ─► applied
//     programme: requested ─► confirmed (advance) ─► completed         └─► cancelled (refund due ─► refunded)
import { windowClash } from './ritual-windows.ts';
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { toPaise } from './fund-policy.ts';
import { rupees } from './fund-policy.ts';
import { Refusal, Retry, addDays, daysBetween, keyPattern, refPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { InstHall, InstHallDay, InstPayment, InstProgramme } from './institutional-store.ts';
import { programmeKindLabels } from './institutional-policy.ts';
import { entry, fingerprint, intOf, minutesOf, phonePattern, P, timePattern } from './institutional.ts';
import type { Ctx } from './institutional.ts';
import { institutionalConsent } from './institutional-consent.ts';
import { maskName, maskPhone } from './fund-core.ts';
import { istDay } from './settlement.ts';
import { upiAmountCheck } from './upi-collect.ts';

const codePattern = /^[A-Z0-9][A-Z0-9-]{1,15}$/;
export const paymentModes = ['cash', 'upi', 'bank-transfer', 'cheque'];
const kindLabel = new Map(programmeKindLabels);
export const hallDayKey = (hallId: string, day: string) => hallId + '|' + day;

export function makeMantapa(ctx: Ctx) {
  const { store, core, options, numberFor, mine, loadOwn, approver, screen, lineage, post, cashAccount, policyRef, withdrawCards } = ctx;
  const { operation, event, refuse, guarded, activeIn, can, placeOf, synthetic, readAs } = core;
  const hallFacts = (h: Pick<InstHall, 'id' | 'number' | 'code'>) => ({ hall: h.id, hallNumber: h.number, hallCode: h.code });
  // Facts of a programme for the audit record: never the organiser's name or phone, nor the title of a marriage.
  const prgFacts = (p: InstProgramme) => ({ programme: p.id, programmeNumber: p.number, hall: p.hallId, hallCode: p.hallCode, day: p.day, kind: p.kind });
  const masked = (p: InstProgramme, showFull: boolean): InstProgramme => showFull ? p : { ...p, organiser: { name: p.organiser.name === '(erased)' ? '(erased)' : maskName(p.organiser.name), phone: p.organiser.phone ? maskPhone(p.organiser.phone) : '' },
    title: p.kind === 'marriage' ? 'Marriage' : p.title };
  const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }, buffer: number) => minutesOf(a.start) < minutesOf(b.end) + buffer && minutesOf(b.start) < minutesOf(a.end) + buffer;

  // The refund due on a cancellation on `today` for a booking of `day` (IN-1): full up to refundFullDays before, a share after that, nothing on the day itself.
  const refundFor = (receivedMinor: number, day: string, today: string, s: { refundFullDays: number; refundPartialPercent: number }) => {
    const ahead = daysBetween(today, day);
    return ahead >= s.refundFullDays ? receivedMinor : ahead >= 1 ? Math.floor(receivedMinor * s.refundPartialPercent / 100) : 0;
  };

  // The booking checks shared by a new booking and a reschedule (IN-1, IN-2): kind, lead time, window, blackout, festival, capacity of the day.
  function slotChecks(body: Record<string, unknown>, s: Awaited<ReturnType<Ctx['mine']>>['s'], today: string, hall: InstHall, kindArg?: string) {
    const kind = kindArg ?? (typeof body.kind === 'string' && s.programmeKinds.includes(body.kind) ? body.kind : null);
    const day = validDay(body.day) ? body.day : null;
    const start = typeof body.start === 'string' && timePattern.test(body.start) ? body.start : null, end = typeof body.end === 'string' && timePattern.test(body.end) ? body.end : null;
    const invalid = !kind ? 'invalid_programme_kind' : !day ? 'invalid_day' : !start || !end || minutesOf(end) - minutesOf(start) < 30 ? 'invalid_time_window'
      : minutesOf(end) > s.latestEndHour * 60 ? 'ends_after_curfew' : daysBetween(today, day) < s.hallLeadDays ? 'too_late_to_book' : daysBetween(today, day) > s.hallAdvanceDays ? 'too_far_ahead' : hall.status !== 'active' ? 'hall_not_active' : null;
    return { kind, day, start, end, invalid };
  }
  async function dayConflicts(tx: { get: any; find: any }, op: { at: Date }, hall: InstHall, day: string, start: string, end: string, s: Awaited<ReturnType<Ctx['mine']>>['s'], ignore?: string) {
    const blackout = await tx.get('ritualDays', hall.institution + ':' + day);
    if (s.blockOnBlackout && blackout?.blackout) throw new Refusal('blackout_day', 409, { day, category: blackout.blackout.category });
    // Pre-GCP batch 8 (M11-02): a partial-day blackout window of the calendar day blocks the hours it covers, like a whole-day blackout.
    const window = s.blockOnBlackout ? windowClash(blackout, start, end) : null;
    if (window) throw new Refusal('blackout_window', 409, { day, category: window.category, windowFrom: window.from, windowTo: window.to });
    if (s.blockOnFestival) {
      const festivals = (await tx.find('festivals', { institution: hall.institution })).filter((f: { status: string; startDay: string; endDay: string }) => (f.status === 'approved' || f.status === 'live') && f.startDay <= day && day <= f.endDay);
      if (festivals.length) throw new Refusal('festival_day', 409, { day, festival: festivals[0].number });
    }
    const doc = await tx.get('instHallDays', hallDayKey(hall.id, day)) as InstHallDay | null;
    const entries = (doc?.entries ?? []).filter(e => e.programmeId !== ignore);
    if (entries.length >= s.maxProgrammesPerHallDay) throw new Refusal('hall_day_full', 409, { day, limit: s.maxProgrammesPerHallDay });
    if (entries.some(e => overlaps({ start, end }, e, s.hallBufferMinutes))) throw new Refusal('hall_not_available', 409, { day, hall: hall.code, bufferMinutes: s.hallBufferMinutes });
    return { doc, entries };
  }
  async function writeDay(tx: any, hall: InstHall, day: string, doc: InstHallDay | null, entries: InstHallDay['entries']) {
    if (!doc) { if (await tx.insert('instHallDays', { key: hallDayKey(hall.id, day), institution: hall.institution, hallId: hall.id, day, version: 1, entries }) === 'duplicate') throw new Retry(); }
    else if (!await tx.update('instHallDays', doc.key, { version: doc.version }, { version: doc.version + 1, entries })) throw new Retry();
  }
  const journalRef = (p: InstProgramme, pay: InstPayment) => ({ programme: p.id, programmeNumber: p.number, payment: pay.number });

  return {
    // ---- Temple page: halls, programmes in a window, the day calendar. ----
    async overview(session: string, query: { from?: string | null; to?: string | null } = {}) {
      const op = await operation(session, 'institutional.mantapa.read');
      const { temple, place, s } = await mine(op, [...P.read], true);
      const today = istDay(op.at), from = validDay(query.from) ? query.from : addDays(today, -14), to = validDay(query.to) ? query.to : addDays(today, 120);
      const module = await core.moduleOf(temple.id, 'mantapa');
      const [halls, programmes] = await Promise.all([store.find('instHalls', { institution: temple.id }, 500), store.find('instProgrammes', { institution: temple.id }, 20000)]);
      const showFull = ctx.full(op, place);
      await store.record(event(op, 'allowed', place, temple.id, { halls: halls.length, programmes: programmes.length }));
      return { temple, place, today, from, to, moduleState: module.state, personId: op.actor.personId, settings: s, kinds: programmeKindLabels.filter(([k]) => s.programmeKinds.includes(k)),
        halls: halls.sort((a, b) => a.seq - b.seq),
        programmes: programmes.filter(p => p.day >= from && p.day <= to).sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start)).map(p => masked(p, showFull)),
        can: { propose: can(op, P.configure, place), decide: can(op, P.approve, place, readAs(op)), book: can(op, P.configure, place) || can(op, P.operate, place), account: can(op, P.account, place), operate: can(op, P.operate, place) } };
    },
    async hall(session: string, id: string) {
      const op = await operation(session, 'institutional.hall.read');
      const { doc: h, place, s } = await loadOwn(op, 'instHalls', id, [...P.read], true);
      const programmes = (await store.find('instProgrammes', { hallId: h.id }, 5000)).sort((a, b) => b.day.localeCompare(a.day));
      await store.record(event(op, 'allowed', place, h.id, hallFacts(h)));
      return { hall: h, today: istDay(op.at), personId: op.actor.personId, programmes: programmes.slice(0, 100).map(p => masked(p, ctx.full(op, place))), settings: s,
        events: await lineage(h.institution, new Set([h.id])), can: { decide: (h.status === 'proposed' || !!h.pendingTariff) && h.proposedBy !== op.actor.personId && can(op, P.approve, place, { initiatorPersonId: h.pendingTariff?.proposedBy ?? h.proposedBy, amountMinor: h.pendingTariff?.amountMinor ?? h.tariffMinor }),
          decideHeld: (h.status === 'proposed' || !!h.pendingTariff) && can(op, P.approve, place, readAs(op)), tariff: h.status === 'active' && !h.pendingTariff && can(op, P.configure, place) } };
    },
    async programme(session: string, id: string) {
      const op = await operation(session, 'institutional.programme.read');
      const { doc: p, place, s } = await loadOwn(op, 'instProgrammes', id, [...P.read], true);
      const cards = (await store.find('instCards', { sourceId: p.id }, 50)).sort((a, b) => b.revision - a.revision);
      await store.record(event(op, 'allowed', place, p.id, prgFacts(p)));
      const today = istDay(op.at), showFull = ctx.full(op, place);
      return { programme: masked(p, showFull), today, personId: op.actor.personId, settings: s, cards, balanceMinor: p.tariffMinor - p.receivedMinor, refundOutstandingMinor: p.refundDueMinor - p.refundedMinor,
        refundIfCancelledMinor: p.status === 'confirmed' || p.status === 'requested' ? refundFor(p.receivedMinor, p.day, today, s) : 0, events: await lineage(p.institution, new Set([p.id, ...p.payments.map(x => x.id)])),
        can: { reschedule: (p.status === 'requested' || p.status === 'confirmed') && (can(op, P.configure, place) || can(op, P.operate, place)), cancel: (p.status === 'requested' || p.status === 'confirmed') && (can(op, P.configure, place) || can(op, P.operate, place)),
          pay: (p.status === 'requested' || p.status === 'confirmed' || p.status === 'completed') && can(op, P.account, place), refund: p.refundDueMinor > p.refundedMinor && can(op, P.account, place),
          complete: p.status === 'confirmed' && can(op, P.operate, place), list: p.kind !== 'marriage' && can(op, P.configure, place) } };
    },

    // ---- Hall (IN-1): proposed by the executive officer, approved by a different administrator whose authority covers the tariff. ----
    async proposeHall(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.hall.propose');
      const { temple, place, s } = await mine(op, [P.configure]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null, name = text(body.name, 3, 80);
      const capacity = intOf(body.capacity), tariff = toPaise(body.tariff);
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_code' : !name ? 'name_required' : capacity === null || capacity < 10 || capacity > 20000 ? 'invalid_capacity'
        : tariff === null || tariff < 0 || tariff > 100_000_000 ? 'invalid_tariff' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      await screen(op, place, body);
      const print = fingerprint({ code, name, capacity, tariff });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'mantapa', ['not_requested', 'suspended']);
        const [existing] = await tx.find('instHalls', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.proposedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { ...hallFacts(existing), replayed: true }));
          return { hall: existing, replayed: true };
        }
        const [taken] = await tx.find('instHalls', { institution: temple.id, code });
        if (taken) throw new Refusal('hall_code_taken', 409, { hallCode: code! });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, temple.id, 'HAL');
        const hall: InstHall = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, code: code!, name: name!, capacity: capacity!, tariffMinor: tariff!,
          status: 'proposed', proposedBy: op.actor.personId, proposedAt: at, tariffHistory: [], version: 1, history: [entry(op.actor.personId, at, 'proposed', { tariffMinor: tariff!, capacity: capacity! })], policy: policyRef(await ctx.settingsOf(temple)), ...synthetic(op) };
        void s;
        if (await tx.insert('instHalls', hall) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, hall.id, { ...hallFacts(hall), capacity: capacity!, tariffMinor: tariff!, name: redactText(name!) }));
        return { hall, replayed: false };
      });
    },
    async proposeTariff(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.hall.tariff.propose');
      const { doc: h0, place } = await loadOwn(op, 'instHalls', body.hall, [P.configure]);
      const tariff = toPaise(body.tariff), reason = text(body.reason, 5, 250);
      const invalid = h0.status !== 'active' ? 'hall_not_active' : tariff === null || tariff < 0 || tariff > 100_000_000 || tariff === h0.tariffMinor ? 'invalid_tariff' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, h0.id, { ...hallFacts(h0), field: invalid });
      return guarded(op, place, h0.id, async tx => {
        await activeIn(tx, h0.institution, 'mantapa', ['not_requested', 'suspended']);
        const at = op.at.toISOString();
        const h = await tx.get('instHalls', h0.id);
        if (!h || h.pendingTariff) throw new Refusal('tariff_already_pending', 409, hallFacts(h0));
        if (!await tx.update('instHalls', h.id, { version: h.version }, { version: h.version + 1, pendingTariff: { amountMinor: tariff!, reason: reason!, proposedBy: op.actor.personId, proposedAt: at }, history: [...h.history, entry(op.actor.personId, at, 'tariff_proposed', { amountMinor: tariff! })] })) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, h.id, { ...hallFacts(h), fromMinor: h.tariffMinor, tariffMinor: tariff!, proposalReason: redactText(reason!) }), action: 'institutional.hall.tariff.propose' });
        return { hall: { ...h, pendingTariff: { amountMinor: tariff!, reason: reason!, proposedBy: op.actor.personId, proposedAt: at } } };
      });
    },
    async decideHall(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.hall.decide');
      const { doc: h0, place } = await loadOwn(op, 'instHalls', body.hall, [P.approve]);
      const tariffChange = h0.status === 'active' && !!h0.pendingTariff;
      const amount = tariffChange ? h0.pendingTariff!.amountMinor : h0.tariffMinor, initiator = tariffChange ? h0.pendingTariff!.proposedBy : h0.proposedBy;
      const authority = await approver(op, place, { initiator, amountMinor: amount, ref: h0.id });
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place, h0.id, hallFacts(h0));
      return guarded(op, place, h0.id, async tx => {
        await activeIn(tx, h0.institution, 'mantapa', ['not_requested', 'suspended']);
        const h = await tx.get('instHalls', h0.id);
        if (!h || (h.status === 'proposed') === tariffChange || (h.status !== 'proposed' && !h.pendingTariff)) throw new Refusal('hall_not_awaiting_decision', 409, hallFacts(h0));
        const at = op.at.toISOString(), approved = decision === 'approve', outcome = approved ? 'approved' as const : 'rejected' as const;
        const set: Partial<InstHall> = tariffChange
          ? { version: h.version + 1, ...(approved ? { tariffMinor: amount, tariffHistory: [...h.tariffHistory, { amountMinor: amount, from: at, by: op.actor.personId, authorityReference: authority.authorityReference }] } : {}),
            history: [...h.history, entry(op.actor.personId, at, 'tariff_' + outcome, { amountMinor: amount, ...(authority.own ? { auto: true } : {}) })] }
          : { version: h.version + 1, status: approved ? 'active' : 'rejected', decision: { by: op.actor.personId, at, outcome, note: reason, authorityReference: authority.authorityReference },
            ...(approved ? { tariffHistory: [{ amountMinor: amount, from: at, by: op.actor.personId, authorityReference: authority.authorityReference }] } : {}), history: [...h.history, entry(op.actor.personId, at, outcome, authority.own ? { auto: true } : undefined)] };
        if (!await tx.update('instHalls', h.id, { version: h.version }, set, tariffChange ? ['pendingTariff'] : [])) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, h.id, { ...hallFacts(h), decision, proposedBy: initiator, tariffMinor: amount, authorityReference: redactText(authority.authorityReference ?? ''), decisionReason: redactText(reason) }),
          action: 'institutional.hall.' + (tariffChange ? 'tariff.' : '') + decision });
        return { hall: { ...h, ...set, ...(tariffChange ? { pendingTariff: undefined } : {}) } as InstHall };
      });
    },

    // ---- Programme booking (IN-1, IN-2). ----
    async book(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.programme.book');
      const { doc: h0, place, s, temple } = await loadOwn(op, 'instHalls', body.hall, [P.configure, P.operate]);
      const today = istDay(op.at), c = slotChecks(body, s, today, h0);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const title = text(body.title, 3, 120), organiserName = text(body.organiserName, 3, 100), phone = typeof body.organiserPhone === 'string' && phonePattern.test(body.organiserPhone.trim()) ? body.organiserPhone.trim() : null;
      const guests = intOf(body.guests);
      await screen(op, place, body, h0.id);
      const invalid = !requestKey ? 'request_key_required' : c.invalid ?? (!title ? 'title_required' : !organiserName ? 'organiser_required' : !phone ? 'invalid_phone' : guests === null || guests < 1 || guests > h0.capacity ? 'invalid_guest_count' : null);
      if (invalid) return refuse(op, invalid, 400, place, h0.id, { ...hallFacts(h0), field: invalid });
      const print = fingerprint({ hall: h0.id, day: c.day, start: c.start, end: c.end, kind: c.kind, title, organiserName, phone, guests });
      return guarded(op, place, h0.id, async tx => {
        await activeIn(tx, h0.institution, 'mantapa');
        const [existing] = await tx.find('instProgrammes', { institution: h0.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.requestedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { ...prgFacts(existing), replayed: true }));
          return { programme: masked(existing, true), replayed: true };
        }
        const hall = await tx.get('instHalls', h0.id);
        if (!hall || hall.status !== 'active') throw new Refusal('hall_not_active', 409, hallFacts(h0));
        const { doc, entries } = await dayConflicts(tx, op, hall, c.day!, c.start!, c.end!, s);
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, h0.institution, 'PRG');
        const advance = Math.ceil(hall.tariffMinor * s.advancePercent / 100);
        const p: InstProgramme = { id: randomUUID(), institution: h0.institution, jurisdiction: h0.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, kind: c.kind!, hallId: hall.id, hallCode: hall.code, hallName: hall.name,
          day: c.day!, start: c.start!, end: c.end!, title: title!, organiser: { name: organiserName!, phone: phone! }, expectedGuests: guests!, status: advance === 0 ? 'confirmed' : 'requested', tariffMinor: hall.tariffMinor, advanceDueMinor: advance,
          receivedMinor: 0, refundDueMinor: 0, refundedMinor: 0, payments: [], requestedBy: op.actor.personId, requestedAt: at, version: 1, history: [entry(op.actor.personId, at, 'requested', { hall: hall.code, day: c.day! })], policy: policyRef(await ctx.settingsOf(temple)), ...synthetic(op) };
        // IN-15: the organiser's SMS consent, only when they agreed at the counter (no consent: no SMS about this booking).
        const consentKey = await institutionalConsent(ctx.options.notices, tx, { consent: body.smsConsent, phone: phone!, institution: h0.institution, jurisdiction: h0.jurisdiction, by: op.actor.personId, at, source: 'institutional-programme', ...synthetic(op) });
        if (consentKey) p.consentKey = consentKey;
        await writeDay(tx, hall, c.day!, doc, [...entries, { programmeId: p.id, start: c.start!, end: c.end! }]);
        if (await tx.insert('instProgrammes', p) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, p.id, { ...prgFacts(p), start: p.start, end: p.end, guests: guests!, tariffMinor: p.tariffMinor, advanceDueMinor: advance, smsConsent: !!p.consentKey }));
        return { programme: masked(p, true), replayed: false };
      });
    },
    async reschedule(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.programme.reschedule');
      const { doc: p0, place, s } = await loadOwn(op, 'instProgrammes', body.programme, [P.configure, P.operate]);
      const hall0 = (await store.get('instHalls', p0.hallId))!, today = istDay(op.at), c = slotChecks(body, s, today, hall0, p0.kind), reason = text(body.reason, 5, 250);
      const invalid = p0.status !== 'requested' && p0.status !== 'confirmed' ? 'programme_not_open' : c.invalid ?? (!reason ? 'reason_required' : null);
      if (invalid) return refuse(op, invalid, invalid === 'programme_not_open' ? 409 : 400, place, p0.id, { ...prgFacts(p0), field: invalid });
      return guarded(op, place, p0.id, async tx => {
        await activeIn(tx, p0.institution, 'mantapa');
        const p = await tx.get('instProgrammes', p0.id), hall = await tx.get('instHalls', p0.hallId);
        if (!p || !hall || (p.status !== 'requested' && p.status !== 'confirmed')) throw new Refusal('programme_not_open', 409, prgFacts(p0));
        const { doc, entries } = await dayConflicts(tx, op, hall, c.day!, c.start!, c.end!, s, p.id);
        const at = op.at.toISOString();
        if (p.day === c.day) await writeDay(tx, hall, c.day!, doc, [...entries, { programmeId: p.id, start: c.start!, end: c.end! }]);
        else {
          await writeDay(tx, hall, c.day!, doc, [...entries, { programmeId: p.id, start: c.start!, end: c.end! }]);
          const old = await tx.get('instHallDays', hallDayKey(hall.id, p.day));
          if (old) await writeDay(tx, hall, p.day, old, old.entries.filter(e => e.programmeId !== p.id));
        }
        if (!await tx.update('instProgrammes', p.id, { version: p.version }, { day: c.day!, start: c.start!, end: c.end!, version: p.version + 1, history: [...p.history, entry(op.actor.personId, at, 'rescheduled', { from: p.day, to: c.day! })] })) throw new Retry();
        const stale = await withdrawCards(tx, p.id, 'programme_rescheduled', at, op.actor.personId);
        await tx.append(event(op, 'allowed', place, p.id, { ...prgFacts({ ...p, day: c.day! } as InstProgramme), fromDay: p.day, fromStart: p.start, start: c.start!, end: c.end!, reason: redactText(reason!), cardsWithdrawn: stale }));
        return { programme: masked({ ...p, day: c.day!, start: c.start!, end: c.end! }, true), cardsWithdrawn: stale };
      });
    },
    async cancel(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.programme.cancel');
      const { doc: p0, place, s } = await loadOwn(op, 'instProgrammes', body.programme, [P.configure, P.operate]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, p0.id, prgFacts(p0));
      return guarded(op, place, p0.id, async tx => {
        await activeIn(tx, p0.institution, 'mantapa', ['suspended']);
        const p = await tx.get('instProgrammes', p0.id);
        if (!p || (p.status !== 'requested' && p.status !== 'confirmed')) throw new Refusal('programme_not_open', 409, prgFacts(p0));
        const at = op.at.toISOString(), refundDue = refundFor(p.receivedMinor, p.day, istDay(op.at), s);
        const doc = await tx.get('instHallDays', hallDayKey(p.hallId, p.day)), hall = (await tx.get('instHalls', p.hallId))!;
        if (doc) await writeDay(tx, hall, p.day, doc, doc.entries.filter(e => e.programmeId !== p.id));
        const set = { status: 'cancelled' as const, refundDueMinor: refundDue, cancelled: { by: op.actor.personId, at, reason, refundDueMinor: refundDue }, version: p.version + 1, history: [...p.history, entry(op.actor.personId, at, 'cancelled', { refundDueMinor: refundDue })] };
        if (!await tx.update('instProgrammes', p.id, { version: p.version }, set)) throw new Retry();
        const stale = await withdrawCards(tx, p.id, 'programme_cancelled', at, op.actor.personId);
        await tx.append(event(op, 'allowed', place, p.id, { ...prgFacts(p), receivedMinor: p.receivedMinor, refundDueMinor: refundDue, reason: redactText(reason), cardsWithdrawn: stale }));
        return { programme: masked({ ...p, ...set }, true), refundDueMinor: refundDue, cardsWithdrawn: stale };
      });
    },
    async complete(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.programme.complete');
      const { doc: p0, place } = await loadOwn(op, 'instProgrammes', body.programme, [P.operate]);
      const note = text(body.note, 3, 250) ?? 'Held as planned';
      if (p0.status !== 'confirmed') return refuse(op, 'programme_not_confirmed', 409, place, p0.id, prgFacts(p0));
      if (p0.day > istDay(op.at)) return refuse(op, 'programme_not_yet_held', 409, place, p0.id, prgFacts(p0));
      if (p0.receivedMinor < p0.tariffMinor) return refuse(op, 'balance_outstanding', 409, place, p0.id, { ...prgFacts(p0), balanceMinor: p0.tariffMinor - p0.receivedMinor });
      return guarded(op, place, p0.id, async tx => {
        await activeIn(tx, p0.institution, 'mantapa', ['suspended']);
        const p = await tx.get('instProgrammes', p0.id);
        if (!p || p.status !== 'confirmed') throw new Refusal('programme_not_confirmed', 409, prgFacts(p0));
        const at = op.at.toISOString(), set = { status: 'completed' as const, completed: { by: op.actor.personId, at, note }, version: p.version + 1, history: [...p.history, entry(op.actor.personId, at, 'completed')] };
        if (!await tx.update('instProgrammes', p.id, { version: p.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, p.id, { ...prgFacts(p), note: redactText(note) }));
        return { programme: masked({ ...p, ...set }, true) };
      });
    },

    // ---- Payments (recorded offline) and refunds: the accountant. Each posts one balanced journal entry in the same transaction. ----
    async recordPayment(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.programme.payment');
      const { doc: p0, place } = await loadOwn(op, 'instProgrammes', body.programme, [P.account]);
      const kind = body.kind === 'advance' || body.kind === 'balance' ? body.kind : null, amount = toPaise(body.amount);
      const mode = typeof body.mode === 'string' && paymentModes.includes(body.mode) ? body.mode : null;
      const reference = typeof body.reference === 'string' && body.reference.trim() ? body.reference.trim() : undefined;
      const invalid = !kind ? 'invalid_payment_kind' : amount === null || amount <= 0 ? 'invalid_amount' : !mode ? 'payment_mode_required' : mode === 'cash' && reference ? 'reference_not_expected_for_cash'
        : mode !== 'cash' && !(reference && refPattern.test(reference)) ? 'payment_reference_required' : p0.status === 'cancelled' ? 'programme_cancelled' : upiAmountCheck(body, amount);
      if (invalid) return refuse(op, invalid, 400, place, p0.id, { ...prgFacts(p0), field: invalid });
      return guarded(op, place, p0.id, async tx => {
        await activeIn(tx, p0.institution, 'mantapa');
        const p = await tx.get('instProgrammes', p0.id);
        if (!p || p.status === 'cancelled') throw new Refusal('programme_cancelled', 409, prgFacts(p0));
        if (p.receivedMinor + amount! > p.tariffMinor) throw new Refusal('payment_exceeds_tariff', 409, { ...prgFacts(p), balanceMinor: p.tariffMinor - p.receivedMinor });
        if (kind === 'balance' && p.status === 'requested') throw new Refusal('advance_not_received', 409, prgFacts(p));
        const at = op.at.toISOString(), { number } = await numberFor(tx, p.institution, 'RCP');
        const pay: InstPayment = { id: randomUUID(), number, kind: kind!, amountMinor: amount!, mode: mode!, ...(reference ? { reference } : {}), by: op.actor.personId, at };
        const received = p.receivedMinor + amount!, confirmed = p.status === 'requested' && received >= p.advanceDueMinor;
        const set = { receivedMinor: received, payments: [...p.payments, pay], ...(confirmed ? { status: 'confirmed' as const } : {}), version: p.version + 1, history: [...p.history, entry(op.actor.personId, at, kind + '_recorded', { amountMinor: amount! })] };
        if (!await tx.update('instProgrammes', p.id, { version: p.version }, set)) throw new Retry();
        await post(tx, { institution: p.institution, jurisdiction: p.jurisdiction, sourceKey: 'hall-payment|' + pay.id, kind: 'hall_payment', by: op.actor.personId, at: op.at, refs: journalRef(p, pay), memo: 'Hall hire ' + kind + ' ' + p.number, ...synthetic(op) },
          [[cashAccount(mode!), amount!], ['hallIncome', -amount!]]);
        await tx.append({ ...event(op, 'allowed', place, p.id, { ...prgFacts(p), payment: pay.number, paymentKind: kind!, amountMinor: amount!, mode: mode!, ...(reference ? { reference: redactText(reference) } : {}), receivedMinor: received, confirmed }), action: 'institutional.programme.payment' });
        return { programme: masked({ ...p, ...set }, true), payment: pay, confirmed };
      });
    },
    async recordRefund(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.programme.refund');
      const { doc: p0, place } = await loadOwn(op, 'instProgrammes', body.programme, [P.account]);
      const amount = toPaise(body.amount), mode = typeof body.mode === 'string' && paymentModes.includes(body.mode) ? body.mode : null;
      const reference = typeof body.reference === 'string' && body.reference.trim() ? body.reference.trim() : undefined;
      const invalid = amount === null || amount <= 0 ? 'invalid_amount' : !mode ? 'payment_mode_required' : mode !== 'cash' && !(reference && refPattern.test(reference)) ? 'payment_reference_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, p0.id, { ...prgFacts(p0), field: invalid });
      const gate = options.refundApprovals, twoLevel = !!gate && await gate.required(p0.institution);
      return guarded(op, place, p0.id, async tx => {
        await activeIn(tx, p0.institution, 'mantapa', ['suspended']);
        const p = await tx.get('instProgrammes', p0.id);
        if (!p || p.refundDueMinor - p.refundedMinor < amount!) throw new Refusal('refund_exceeds_due', 409, { ...prgFacts(p0), outstandingMinor: (p?.refundDueMinor ?? 0) - (p?.refundedMinor ?? 0) });
        // Two approvals (finance check, then the Executive Officer) before a hall refund is paid at an EO-final temple.
        const g = gate ? await gate.take(tx, op.actor.personId, { module: 'hall', targetId: p.id, number: p.number, institution: p.institution, jurisdiction: p.jurisdiction, amountMinor: amount! }, twoLevel) : { proceed: true as const };
        if (!g.proceed) { await tx.append({ ...event(op, 'allowed', place, p.id, { ...prgFacts(p), amountMinor: amount!, stage: 'approval_requested' }), action: 'institutional.programme.refund' }); return { programme: masked(p, true), payment: null, awaitingApproval: true }; }
        const at = op.at.toISOString(), { number } = await numberFor(tx, p.institution, 'RCP');
        const pay: InstPayment = { id: randomUUID(), number, kind: 'refund', amountMinor: amount!, mode: mode!, ...(reference ? { reference } : {}), by: op.actor.personId, at };
        const set = { refundedMinor: p.refundedMinor + amount!, payments: [...p.payments, pay], version: p.version + 1, history: [...p.history, entry(op.actor.personId, at, 'refund_recorded', { amountMinor: amount! })] };
        if (!await tx.update('instProgrammes', p.id, { version: p.version }, set)) throw new Retry();
        await post(tx, { institution: p.institution, jurisdiction: p.jurisdiction, sourceKey: 'hall-payment|' + pay.id, kind: 'hall_refund', by: op.actor.personId, at: op.at, refs: journalRef(p, pay), memo: 'Hall hire refund ' + p.number, ...synthetic(op) },
          [['hallIncome', amount!], [cashAccount(mode!), -amount!]]);
        await tx.append({ ...event(op, 'allowed', place, p.id, { ...prgFacts(p), payment: pay.number, amountMinor: amount!, mode: mode!, refundedMinor: set.refundedMinor }), action: 'institutional.programme.refund' });
        return { programme: masked({ ...p, ...set }, true), payment: pay };
      });
    },
  };
}
export type Mantapa = ReturnType<typeof makeMantapa>;
export { kindLabel, rupees };

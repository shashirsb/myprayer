// M03-04 (pre-GCP batch 6): waitlist for full slots (DS-5).
//
// A devotee joins the waitlist of a slot that cannot take their places online (public page, mobile number), or a helpdesk member adds a
// devotee who needs assistance (ticket.issue; marked assisted). Entries are offered places in order: assisted entries first while DS-5
// assistedPriority is on, then in joining order; an entry larger than the places free waits (later, smaller entries are not offered ahead of
// it, so the order stays fair). An offer runs for DS-5 offerMinutes and keeps its places out of the online share; the devotee takes it with
// the entry id and the same mobile number, which makes an ordinary online booking (src/public-tickets.ts) and closes the entry in the same
// transaction. An offer not taken lapses and the next entry is offered. Offers are made by the sweep and whenever a devotee or staff member
// looks at the slot's waitlist. The mobile number is kept as a keyed digest and erased after the slot day plus DS-1 contactRetentionDays.
// SMS notice of an offer depends on the SMS wording and DLT decisions (SH-03): the devotee sees the offer on the status check.
import { createHash, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import { PUBLIC_ACTOR, devoteeCore, maskPhone, phonePattern } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import type { TicketWaitlist } from './devotee-store.ts';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, addDays, keyPattern, uuidPattern } from './hospitality-core.ts';
import type { HospitalityStore } from './hospitality-store.ts';
import type { PublicTickets, TicketLink } from './public-tickets.ts';
import type { RegistryStore } from './registry.ts';
import { localDay, onlineBookable } from './ticketing.ts';
import { publicCutoff } from './slots.ts';

export type WaitlistOptions = DevoteeOptions & { tickets?: TicketLink; publicTickets: PublicTickets };
type TempleRecord = NonNullable<Awaited<ReturnType<RegistryStore['temple']>>>;
const fingerprint = (v: object) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const slotStart = (s: { startsAt: string }) => s.startsAt;

export function makeTicketWaitlist(store: HospitalityStore, access: FundAccess, options: WaitlistOptions) {
  const dc = devoteeCore(store, access, options);
  const link = () => { if (!options.tickets) throw new AccessError(404, 'not_found'); return options.tickets; };
  const pt = options.publicTickets;

  async function templeOf(code: string, action: string) {
    const temple = await dc.byCode(code);
    if (!temple) return dc.publicRefuse(action, 'temple_not_found', 404, null, undefined, { code: code.slice(0, 40) });
    return temple;
  }
  // An entry of this temple whose mobile number matches (the entry id alone is not enough to see or act on it).
  async function ownEntry(temple: TempleRecord, body: Record<string, unknown>, action: string) {
    const w = typeof body.entry === 'string' && uuidPattern.test(body.entry) ? await store.get('ticketWaitlist', body.entry) : null;
    const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '') : '';
    if (!w || w.institution !== temple.id || !w.contactDigest || w.contactDigest !== dc.digest('ticket-phone', phone)) return dc.publicRefuse(action, 'entry_not_found', 404, temple);
    return w;
  }
  const view = (w: TicketWaitlist, position?: number) => ({ entry: w.id, number: w.number, status: w.status, offering: w.offeringName, date: w.slot.date, start: w.slot.start, quantity: w.quantity,
    assisted: w.assisted, ...(position ? { position } : {}), ...(w.status === 'offered' && w.offer ? { offerExpiresAt: w.offer.expiresAt } : {}), ...(w.bookingId ? { booking: w.bookingId } : {}) });
  const ordered = (list: TicketWaitlist[], priority: boolean) => list.sort((a, b) => (priority ? Number(b.assisted) - Number(a.assisted) : 0) || a.seq - b.seq);

  // Lapse running offers past their time and offer places to the next entries. Idempotent; safe to run concurrently (version checks).
  async function promote(slotId: string) {
    const slot = await link().slots.slot(slotId);
    if (!slot) return { offered: 0, lapsed: 0 };
    const s = await dc.templeSettings(slot.institution);
    const now = dc.clock(), at = now.toISOString();
    let offered = 0, lapsed = 0;
    const open = await store.find('ticketWaitlist', { slotId, open: true }, 500);
    const closing = slot.status !== 'open' || publicCutoff(slot) <= at;
    for (const w of open.filter(x => closing || (x.status === 'offered' && (x.offer?.expiresAt ?? '') <= at))) {
      const status = closing ? 'closed' as const : 'lapsed' as const;
      const ok = await store.transact(async tx => {
        if (!await tx.update('ticketWaitlist', w.id, { version: w.version, status: w.status }, { status, version: w.version + 1, history: [...w.history, entry('system:waitlist', at, status)] }, ['open'])) return false;
        await tx.append({ ...dc.publicEvent('ticketing.waitlist.' + (closing ? 'close' : 'lapse'), 'allowed', { id: w.institution, jurisdiction: w.jurisdiction }, w.id, { number: w.number }), actor: 'system:waitlist', actorType: 'service' });
        return true;
      });
      if (ok) lapsed++;
    }
    if (closing || !s.settings.waitlistEnabled) return { offered, lapsed };
    const waiting = ordered((await store.find('ticketWaitlist', { slotId, open: true }, 500)).filter(x => x.status === 'waiting'), s.settings.assistedPriority);
    for (const w of waiting) {
      const free = await pt.onlineFree((await link().slots.slot(slotId))!, at);
      if (free < w.quantity) break;
      const expiresAt = new Date(Math.min(now.getTime() + s.settings.offerMinutes * 60_000, Date.parse(slotStart(slot)))).toISOString();
      const ok = await store.transact(async tx => {
        // The slot's quota fence serializes offers with online bookings of the same slot.
        const fence = await tx.get('ticketQuotas', slotId);
        if (fence) { if (!await tx.update('ticketQuotas', slotId, { version: fence.version }, { version: fence.version + 1, updatedAt: at })) throw new Retry(); }
        else if (await tx.insert('ticketQuotas', { key: slotId, institution: slot.institution, version: 1, updatedAt: at }) === 'duplicate') throw new Retry();
        if (!await tx.update('ticketWaitlist', w.id, { version: w.version, status: 'waiting' }, { status: 'offered', offer: { at, expiresAt }, version: w.version + 1,
          history: [...w.history, entry('system:waitlist', at, 'offered', { expiresAt })] })) return false;
        await tx.append({ ...dc.publicEvent('ticketing.waitlist.offer', 'allowed', { id: w.institution, jurisdiction: w.jurisdiction }, w.id, { number: w.number, quantity: w.quantity, expiresAt, assisted: w.assisted }), actor: 'system:waitlist', actorType: 'service' });
        return true;
      }).catch(e => { if (e instanceof Retry) return false; throw e; });
      if (ok) offered++;
    }
    return { offered, lapsed };
  }
  async function position(w: TicketWaitlist) {
    if (w.status !== 'waiting') return undefined;
    const s = await dc.templeSettings(w.institution);
    const list = ordered((await store.find('ticketWaitlist', { slotId: w.slotId, open: true }, 500)).filter(x => x.status === 'waiting'), s.settings.assistedPriority);
    return list.findIndex(x => x.id === w.id) + 1;
  }

  async function join(temple: TempleRecord, body: Record<string, unknown>, staff?: Awaited<ReturnType<typeof dc.operation>>) {
    const action = staff ? 'ticketing.waitlist.assisted_join' : 'ticketing.waitlist.join';
    const place = { id: temple.id, jurisdiction: temple.jurisdiction };
    const refuse = (reason: string, status: number, record?: string): Promise<never> => staff ? dc.refuse(staff, reason, status, place, record) : dc.publicRefuse(action, reason, status, temple, record);
    const s = await dc.templeSettings(temple.id);
    if (options.production && !s.productionReady) return refuse('devotee_rules_pending', 409);
    if (!s.settings.waitlistEnabled) return refuse('waitlist_not_offered', 409);
    const slot = typeof body.slot === 'string' && uuidPattern.test(body.slot) ? await link().slots.slot(body.slot) : null;
    if (!slot || slot.institution !== temple.id) return refuse('slot_not_found', 404);
    const quantity = typeof body.quantity === 'number' ? body.quantity : typeof body.quantity === 'string' && /^\d{1,2}$/.test(body.quantity) ? Number(body.quantity) : NaN;
    const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '') : '';
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : '';
    const assistance = staff && Array.isArray(body.assistance) ? body.assistance.filter((x): x is string => typeof x === 'string') : [];
    const at = dc.clock().toISOString();
    const invalid = !requestKey ? 'request_key_required' : !Number.isInteger(quantity) || quantity < 1 || quantity > s.settings.maxPerBooking ? 'invalid_quantity'
      : !phonePattern.test(phone) ? 'phone_required' : assistance.some(a => !s.settings.assistedNeeds.includes(a)) ? 'invalid_assistance'
      : slot.status !== 'open' ? 'slot_closed' : publicCutoff(slot) <= at ? 'slot_started' : null;
    if (invalid) return refuse(invalid, invalid === 'slot_closed' || invalid === 'slot_started' ? 409 : 400, slot.id);
    const digest = dc.digest('ticket-phone', phone);
    const print = fingerprint({ slot: slot.id, quantity, digest, assistance });
    const [earlier] = await store.find('ticketWaitlist', { institution: temple.id, requestKey }, 1);
    if (earlier) {
      if (earlier.fingerprint !== print) return refuse('request_key_reused', 409, earlier.id);
      return { ...view(earlier, await position(earlier)), replayed: true };
    }
    // Only a slot that cannot take the places online now (otherwise book).
    if (await pt.onlineFree(slot, at) >= quantity) return refuse('places_available', 409, slot.id);
    const item = await link().items.item(slot.itemId);
    if (!item || !onlineBookable(item)) return refuse('offering_not_online', 409, slot.id);
    const run = async (tx: Parameters<Parameters<typeof store.transact>[0]>[0]) => {
      const open = await tx.find('ticketWaitlist', { slotId: slot.id, open: true });
      if (open.length >= s.settings.waitlistMaxPerSlot) throw new Refusal('waitlist_full', 409);
      const seq = await tx.nextNumber(temple.id, 'WL');
      const w: TicketWaitlist = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, registryCode: temple.registryCode, number: `${temple.registryCode}/WL/${String(seq).padStart(6, '0')}`, seq,
        requestKey, fingerprint: print, slotId: slot.id, itemId: slot.itemId, offeringName: item?.name ?? '', slot: { date: slot.date, start: slot.start, end: slot.end }, quantity,
        contactDigest: digest, contactMasked: maskPhone(phone), assisted: !!staff, ...(assistance.length ? { assistance } : {}), status: 'waiting', open: true,
        createdBy: staff?.actor.personId ?? PUBLIC_ACTOR, createdAt: at, retainUntil: addDays(slot.date, s.settings.contactRetentionDays), version: 1,
        history: [entry(staff?.actor.personId ?? PUBLIC_ACTOR, at, 'joined')], policy: s.policy, ...(staff?.actor.synthetic || temple.id.startsWith('syn-') ? { synthetic: true } : {}) };
      if (await tx.insert('ticketWaitlist', w) === 'duplicate') throw new Refusal('already_waiting', 409);
      const detail = { number: w.number, slotId: slot.id, quantity, assisted: !!staff, ...(assistance.length ? { assistance: assistance.join(',') } : {}) };
      await tx.append(staff ? dc.event(staff, 'allowed', place, w.id, detail) : dc.publicEvent(action, 'allowed', temple, w.id, detail));
      return w;
    };
    const w = await (staff ? dc.guarded(staff, place, slot.id, run) : dc.publicGuarded(action, temple, slot.id, run));
    return { ...view(w, await position(w)), replayed: false };
  }

  return {
    promote,
    async publicJoin(code: string, body: Record<string, unknown>) { return join(await templeOf(code, 'ticketing.waitlist.join'), body); },
    async publicStatus(code: string, body: Record<string, unknown>) {
      const temple = await templeOf(code, 'ticketing.waitlist.status');
      const w0 = await ownEntry(temple, body, 'ticketing.waitlist.status');
      await promote(w0.slotId);
      const w = (await store.get('ticketWaitlist', w0.id))!;
      await store.record(dc.publicEvent('ticketing.waitlist.status', 'allowed', temple, w.id, { number: w.number, status: w.status }));
      return view(w, await position(w));
    },
    async publicLeave(code: string, body: Record<string, unknown>) {
      const action = 'ticketing.waitlist.leave';
      const temple = await templeOf(code, action);
      const w = await ownEntry(temple, body, action);
      if (!w.open) return dc.publicRefuse(action, 'entry_closed', 409, temple, w.id);
      const left = await dc.publicGuarded(action, temple, w.id, async tx => {
        const at = tx.now().toISOString();
        if (!await tx.update('ticketWaitlist', w.id, { version: w.version }, { status: 'left', version: w.version + 1, history: [...w.history, entry(PUBLIC_ACTOR, at, 'left')] }, ['open'])) throw new Retry();
        await tx.append(dc.publicEvent(action, 'allowed', temple, w.id, { number: w.number }));
        return { ...w, status: 'left' as const };
      });
      await promote(w.slotId);
      return view(left);
    },
    // Take a running offer: an online booking of the offered places (paid through the simulator like any online booking).
    async publicAccept(code: string, body: Record<string, unknown>) {
      const action = 'ticketing.waitlist.accept';
      const temple = await templeOf(code, action);
      const w0 = await ownEntry(temple, body, action);
      await promote(w0.slotId);
      const w = (await store.get('ticketWaitlist', w0.id))!;
      if (w.status !== 'offered') return dc.publicRefuse(action, w.status === 'waiting' ? 'not_offered_yet' : 'offer_expired', 409, temple, w.id, { status: w.status });
      const free = Array.isArray(body.free) || typeof body.free === 'object' ? body.free : undefined;
      const r = await pt.book(temple, { slot: w.slotId, paid: typeof body.paid === 'number' || typeof body.paid === 'string' ? body.paid : w.quantity, ...(free ? { free } : {}),
        phone: body.phone, consent: body.consent, requestKey: 'wl-' + w.id.replaceAll('-', '').slice(0, 40), group: w.quantity > 6 ? 'yes' : undefined, leader: body.leader }, undefined, w);
      return { ...r, waitlist: w.number };
    },
    // Staff: add a devotee who needs assistance (ticket.issue at the temple).
    async assistedJoin(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'ticketing.waitlist.assisted_join');
      const institution = op.actor.assignment?.institution;
      const temple = institution ? await options.registry.temple(institution) : null;
      if (!temple) return dc.refuse(op, 'assignment_required', 403);
      await dc.require(op, ['ticket.issue'], { id: temple.id, jurisdiction: temple.jurisdiction }, temple.id);
      return join(temple, body, op);
    },
    // A dashboard read must never promote, expire, reserve or notify.
    async counts(session: string) {
      const op = await dc.operation(session, 'ticketing.waitlist.read');
      const { temple, place } = await dc.ownTemple(op, ['ticket.lookup', 'slot.configure', 'tariff.read']);
      const entries = await store.find('ticketWaitlist', { institution: temple.id, open: true }, 2000);
      const at = op.at.toISOString();
      const slots = entries.length ? await link().slots.slots(temple.id) : [];
      const active = new Set(slots.filter(s => s.status === 'open' && slotStart(s) > at).map(s => s.id));
      const waiting = entries.filter(e => active.has(e.slotId) && e.status === 'waiting').length;
      const offered = entries.filter(e => active.has(e.slotId) && e.status === 'offered' && (e.offer?.expiresAt ?? '') > at).length;
      await store.record(dc.event(op, 'allowed', place, undefined, { waiting, offered }));
      return { waiting, offered };
    },
    // Staff view: open entries of the temple's slots (masked numbers), oldest slot first.
    async board(session: string) {
      const op = await dc.operation(session, 'ticketing.waitlist.read');
      const { temple, place } = await dc.ownTemple(op, ['ticket.lookup', 'slot.configure', 'tariff.read']);
      const list = await store.find('ticketWaitlist', { institution: temple.id }, 2000);
      for (const id of new Set(list.filter(x => x.open).map(x => x.slotId))) await promote(id);
      const fresh = (await store.find('ticketWaitlist', { institution: temple.id }, 2000)).sort((a, b) => a.slot.date.localeCompare(b.slot.date) || a.slot.start.localeCompare(b.slot.start) || a.seq - b.seq);
      await store.record(dc.event(op, 'allowed', place, undefined, { entries: fresh.length }));
      return { entries: fresh.slice(-300).map(w => ({ number: w.number, offering: w.offeringName, date: w.slot.date, start: w.slot.start, quantity: w.quantity, status: w.status, assisted: w.assisted,
        contact: w.contactMasked ?? 'erased', offerExpiresAt: w.offer?.expiresAt, createdBy: w.createdBy })) };
    },
    // Sweep: promote every slot with open entries; erase digests past retention.
    async sweep() {
      const today = localDay(dc.clock()), at = dc.clock().toISOString();
      let offered = 0, lapsed = 0, erased = 0;
      for (const id of new Set((await store.find('ticketWaitlist', { open: true }, 5000)).map(x => x.slotId))) { const r = await promote(id); offered += r.offered; lapsed += r.lapsed; }
      for (const w of (await store.find('ticketWaitlist', {}, 5000)).filter(x => x.contactDigest && x.retainUntil < today)) {
        if (await store.transact(async tx => tx.update('ticketWaitlist', w.id, { version: w.version }, { contactErasedAt: at, version: w.version + 1 }, ['contactDigest', 'contactMasked']))) erased++;
      }
      return { offered, lapsed, erased };
    },
  };
}
export type TicketWaitlistService = ReturnType<typeof makeTicketWaitlist>;

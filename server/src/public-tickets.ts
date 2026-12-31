// M03-01 (pre-GCP batch 6): public darshan and seva booking, ticket recovery, group bookings and free entitlements, from the same slot
// inventory as the counter. M03-04 adds assisted bookings (helpdesk on the devotee's behalf) through the same path.
//
// Booking: a devotee picks an open, eligible slot of a temple on its public page and asks for paid places and free entitlement places (DS-2
// categories, a bounded number per booking). Above the per-booking limit it is a group booking (up to the group limit, with a leader's name).
// Online bookings together may take at most the DS-1 share of the slot's capacity: every online booking of a slot first bumps the slot's quota
// fence and re-counts the live online bookings inside one transaction, so racing bookings cannot pass the share. Then the places are held in
// the shared slot inventory (src/slots.ts createHold: the same capacity check as the counter, so the counter and the public page can never
// sell the same place twice), and an order is opened for the paid places (src/bookings.ts). The synthetic payment provider's authenticated
// callback converts the hold into the counter's own booking and numbered receipt with its signed QR. A booking of free places only is
// confirmed without a payment (bookings.confirmFree). An unpaid hold returns its places at its expiry (DS-1 minutes).
// Recovery: the booking number and the mobile number used find the ticket again; wrong numbers are counted per booking and lock it for an hour
// at the DS-1 limit. The number is stored only as a keyed digest, erased after the visit plus the retention days (sweep).
// Evidence: every public action (allowed and refused) is evidenced on the temple's own chain under the anonymous actor `public:online`; the
// assisted channel is evidenced under the staff member.
import { isActive, readEntry } from './sankalpa.ts';
import { createHash, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { BookingStore, Order, Receipt } from './bookings.ts';
import { PUBLIC_ACTOR, devoteeCore, maskPhone, phonePattern } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import { entitlementLabels } from './devotee-services-policy.ts';
import type { DevoteeSettings } from './devotee-services-policy.ts';
import type { TicketBooking, TicketWaitlist } from './devotee-store.ts';
import type { EvidenceInput } from './evidence.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import { Refusal, Retry, addDays, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx } from './hospitality-store.ts';
import type { Definition } from './offerings.ts';
import { offeringEligibility } from './offerings.ts';
import { qrSvg } from './qr-image.ts';
import type { TempleRecord } from './registry.ts';
import type { Hold, Slot, SlotStore } from './slots.ts';
import { isWholeDay, sankalpaOf, publicCutoff, slotStart, slotTimeLabel } from './slots.ts';
import type { CatalogueItem, Tariff } from './ticketing.ts';
import { localDay, onlineBookable } from './ticketing.ts';

// What the ticket path needs from ticketing (wired by src/hospitality-services.ts from main.ts, dev/demo.ts and the tests).
export type TicketLink = {
  slots: Pick<SlotStore, 'slot' | 'slots' | 'hold' | 'createHold' | 'dueHolds'> & Partial<Pick<SlotStore, 'updateSlot' | 'holds' | 'closeHold'>>;
  expireDue(filter: { slotId?: string }): Promise<number>;
  items: { item(id: string): Promise<CatalogueItem | null>; list(scope: { institution: string; jurisdiction?: string }): Promise<CatalogueItem[]>; revisions(item: CatalogueItem): Promise<Tariff[]> };
  definition(id: string): Promise<Definition | null>;
  bookings: {
    createChannelOrder(hold: Hold, channel: 'online' | 'assisted', by: string, event: EvidenceInput, extra?: Partial<Order>): Promise<Order>;
    simulateOnline(orderId: string, outcome: 'captured' | 'failed'): Promise<{ status: number; body: Record<string, unknown> }>;
    confirmFree(orderId: string, by: string): Promise<{ outcome: string; reason?: string; replayed: boolean }>;
    order(id: string): Promise<Order | null>; receipt(id: string): Promise<Receipt | null>;
    simulatorEnabled: boolean;
  };
  // Reports & Analytics (src/reports.ts) reads issued receipts by period through the same store.
  bookingStore?: Pick<BookingStore, 'ordersForSlot'> & Partial<Pick<BookingStore, 'receipts' | 'receiptsBetween' | 'quantities'>>;
  // M03-03: the refund workflow, for full refunds of paid bookings on slots an emergency closure closes (DS-4).
  refunds?: { requestForTempleCancellation(input: { orderId: string; institution: string; reason: string; requestedBy: string; requestedRole: string; assignmentId?: string; synthetic?: boolean; source: string; origin?: 'ritual.cancellation' | 'devotee.closure' }): Promise<{ refundId: string; created: boolean } | { error: string }> };
  // UPI on the devotee's page: the temple's own Razorpay QR for the booking's order (src/upi-payments.ts; development and tests only so far).
  upi?: () => Pick<import('./upi-payments.ts').UpiPayments, 'startQr' | 'checkOne' | 'link' | 'available' | 'qrImage'> | undefined;
  // SH-03: SMS consent for service updates (number kept only in the consent record).
  notices?: { recordConsentNow(c: { institution: string; jurisdiction?: string; phone: string; purposes: 'service-updates'[]; by: string; at: string; source: string; synthetic?: boolean }): Promise<string> };
};
export type PublicTicketOptions = DevoteeOptions & { tickets?: TicketLink;
  // M03-03: confirmed emergency closures shown on the public page (src/ticket-closures.ts).
  closureNotices?: (templeId: string, date: string) => Promise<{ cause: string; reason: string; from: string; to: string; offerings: string }[]> };

const fingerprint = (v: object) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const intIn = (v: unknown, min: number, max: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,4}$/.test(v.trim()) ? Number(v.trim()) : v === undefined || v === '' ? 0 : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const LOCK_MS = 60 * 60_000;

export function makePublicTickets(store: HospitalityStore, access: FundAccess, options: PublicTicketOptions) {
  const upiShown = (code: string, booking: string) => ({
    upi: 'Scan the QR with any UPI app and pay. Then select Refresh status. The money goes to the temple\'s own bank account.',
    qrSvg: `<img src="/public/temples/${encodeURIComponent(code)}/tickets/upi-qr/${booking}" alt="UPI QR code for this booking" width="240" height="240">` });
  const dc = devoteeCore(store, access, options);
  const link = () => { if (!options.tickets) throw new AccessError(404, 'not_found'); return options.tickets; };

  async function eligibility(item: CatalogueItem, temple: TempleRecord, on: string) {
    const t = link();
    const [tariffs, definition] = await Promise.all([t.items.revisions(item), item.definitionId ? t.definition(item.definitionId) : Promise.resolve(null)]);
    return offeringEligibility({ tenant: item.institution, temple, item, tariffs, definition, now: dc.clock(), on });
  }
  // Places taken by live online bookings of a slot (an unpaid booking past its expiry no longer counts).
  async function onlineUsed(reader: { find: HospitalityTx['find'] }, slotId: string, now: string) {
    return (await reader.find('ticketBookings', { slotId, live: true })).filter(b => b.channel === 'online' && (b.status !== 'awaiting_payment' || b.expiresAt > now))
      .reduce((s, b) => s + b.quantity, 0);
  }
  // M03-04: places offered to waitlisted devotees and not yet taken (their offer still running) are kept out of the online share.
  async function offeredHeld(reader: { find: HospitalityTx['find'] }, slotId: string, now: string, except?: string) {
    return (await reader.find('ticketWaitlist', { slotId, status: 'offered' })).filter(w => w.id !== except && (w.offer?.expiresAt ?? '') > now).reduce((s, w) => s + w.quantity, 0);
  }
  const lapsedOf = async (slot: Slot, now: string) => (await link().slots.dueHolds(now, 1000, slot.id)).reduce((s, h) => s + h.quantity, 0);
  const remainingOf = async (slot: Slot, now: string) => Math.max(0, slot.capacity - slot.held - (slot.booked ?? 0) + await lapsedOf(slot, now));
  const onlineLimit = (slot: Slot, s: DevoteeSettings) => Math.floor(slot.capacity * s.publicSharePercent / 100);

  // Public view of one booking (never the digest; the QR only once confirmed).
  async function view(b: TicketBooking) {
    const receipt = b.receiptId ? await link().bookings.receipt(b.receiptId) : null;
    // Phase 8: a ritual the temple cancelled closes its booking slot; the devotee is told, in plain words, that the service will not happen and a full refund follows.
    const closed = b.status === 'confirmed' && b.slotId ? (await link().slots.slot(b.slotId))?.status === 'closed' : false;
    return { booking: b.id, number: b.number, status: b.status, offering: b.offeringName, kind: b.kind, date: b.slot.date, start: b.slot.start, end: b.slot.end,
      quantity: b.quantity, paidCount: b.paidCount, free: b.free, amountMinor: b.amountMinor, expiresAt: b.expiresAt, ...(b.group ? { group: { size: b.group.size } } : {}),
      ...(b.assistance?.length ? { assistance: b.assistance } : {}), ...(b.reason ? { reason: b.reason } : {}), ...(b.sankalpa ? { sankalpa: b.sankalpa } : {}),
      ...(closed ? { serviceCancelled: true } : {}), ...(receipt && b.status === 'confirmed' ? { receiptNumber: receipt.number, qr: receipt.qr, qrSvg: qrSvg(receipt.qr, 'QR code for ticket ' + receipt.number), receiptStatus: receipt.status ?? 'confirmed' } : {}) };
  }
  // Brings a booking up to date with its order (paid → confirmed; captured too late → failed, refund due; hold lapsed → expired).
  async function refresh(b: TicketBooking): Promise<TicketBooking> {
    if (b.status !== 'awaiting_payment' || !b.orderId) return b;
    const order = await link().bookings.order(b.orderId);
    const now = dc.clock().toISOString();
    const next: Partial<TicketBooking> | null = order?.status === 'paid' ? { status: 'confirmed', receiptId: order.receiptId }
      : order?.status === 'captured_unfulfilled' ? { status: 'failed', reason: order.reason ?? 'captured_unfulfilled' }
      : b.expiresAt <= now ? { status: 'expired', reason: 'payment_not_received' } : null;
    if (!next) return b;
    if (next.receiptId) next.receiptNumber = (await link().bookings.receipt(next.receiptId))?.number;
    const unset = next.status === 'confirmed' ? [] : ['live'];
    const ok = await store.transact(async tx => {
      const done = await tx.update('ticketBookings', b.id, { version: b.version, status: 'awaiting_payment' }, { ...next, version: b.version + 1,
        history: [...b.history, entry('system:ticket-sync', now, next.status!)].slice(-30) }, unset);
      if (done) await tx.append({ ...dc.publicEvent('ticketing.online.' + next.status, 'allowed', { id: b.institution, jurisdiction: b.jurisdiction }, b.id,
        { number: b.number, ...(next.receiptNumber ? { receiptNumber: next.receiptNumber } : {}), ...(next.reason ? { outcome: next.reason } : {}) }), actor: 'system:ticket-sync', actorType: 'service' });
      return done;
    });
    return (ok ? await store.get('ticketBookings', b.id) : await store.get('ticketBookings', b.id)) ?? b;
  }

  // The sankalpa part of a request as sent (for the idempotency fingerprint).
  const sankalpaInput = (body: Record<string, unknown>) => body.sankalpa && typeof body.sankalpa === 'object' ? body.sankalpa : Object.fromEntries(Object.entries(body).filter(([k, v]) => k.startsWith('sk_') && v !== '' && v !== false));
  // Parse paid places, free entitlements and the group fields against DS-1/DS-2.
  function parseRequest(body: Record<string, unknown>, s: DevoteeSettings) {
    const paid = intIn(body.paid ?? body.quantity, 0, 500);
    const rawFree = body.free && typeof body.free === 'object' && !Array.isArray(body.free) ? body.free as Record<string, unknown> : {};
    const free: { category: string; count: number }[] = [];
    for (const [category, v] of Object.entries(rawFree)) {
      const n = intIn(v, 0, 50);
      if (n === null || !entitlementLabels.some(([k]) => k === category)) return { invalid: 'invalid_entitlement' };
      if (n && !s.freeCategories.includes(category)) return { invalid: 'entitlement_not_offered' };
      if (n) free.push({ category, count: n });
    }
    const freeTotal = free.reduce((x, f) => x + f.count, 0);
    if (paid === null) return { invalid: 'invalid_quantity' };
    const quantity = paid + freeTotal;
    const escorts = free.find(f => f.category === 'escort')?.count ?? 0, disabled = free.find(f => f.category === 'disabled')?.count ?? 0;
    const group = body.group === true || body.group === 'yes' || body.group === 'true';
    const leader = text(body.leader, 2, 80);
    const invalid = quantity < 1 ? 'invalid_quantity' : freeTotal > s.maxFreePerBooking ? 'too_many_free_places' : escorts > disabled ? 'escort_without_disabled'
      : quantity > s.groupMax ? 'group_too_large' : quantity > s.maxPerBooking && !group ? 'group_booking_required'
      : group && s.groupLeaderRequired && !leader ? 'group_leader_required' : null;
    if (invalid) return { invalid };
    return { paid, free, quantity, group: group ? { leader: leader ?? '', size: quantity } : undefined };
  }

  // Shared by the public page and the assisted channel. `staff` is the operation of the helpdesk member for an assisted booking.
  async function book(temple: TempleRecord, body: Record<string, unknown>, staff?: Operation, wl?: TicketWaitlist) {
    const t = link();
    const channel: 'online' | 'assisted' = staff ? 'assisted' : 'online';
    const action = staff ? 'ticketing.assisted.book' : 'ticketing.online.book';
    const place = { id: temple.id, jurisdiction: temple.jurisdiction };
    const refuse = (reason: string, status: number, record?: string, detail: EvidenceInput['detail'] = {}): Promise<never> =>
      staff ? dc.refuse(staff, reason, status, place, record, detail) : dc.publicRefuse(action, reason, status, temple, record, detail);
    const s = await dc.templeSettings(temple.id);
    if (options.production && !s.productionReady) return refuse('devotee_rules_pending', 409, undefined, { missing: s.missing.join(',') });
    if (!staff && !s.settings.publicBooking) return refuse('public_booking_closed', 409);
    const slotId = typeof body.slot === 'string' && uuidPattern.test(body.slot) ? body.slot : '';
    const slot = slotId ? await t.slots.slot(slotId) : null;
    // Another temple's slot answers like a missing one.
    if (!slot || slot.institution !== temple.id) return refuse('slot_not_found', 404, undefined, { ref: slotId.slice(0, 40) });
    const parsed = parseRequest(body, s.settings);
    if ('invalid' in parsed) return refuse(parsed.invalid!, 400, slot.id, { field: parsed.invalid! });
    const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '') : '';
    if (!phonePattern.test(phone)) return refuse('phone_required', 400, slot.id);
    const consent = body.consent === true || body.consent === 'yes' || body.consent === 'true';
    const assistance = Array.isArray(body.assistance) ? body.assistance.filter((x): x is string => typeof x === 'string') : [];
    if (assistance.some(a => !s.settings.assistedNeeds.includes(a))) return refuse('invalid_assistance', 400, slot.id);
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : '';
    if (!requestKey) return refuse('request_key_required', 400, slot.id);
    const print = fingerprint({ slot: slot.id, paid: parsed.paid, free: parsed.free, group: parsed.group ?? null, phone: dc.digest('ticket-phone', phone), assistance,
      ...(sankalpaInput(body) ? { sankalpa: sankalpaInput(body) } : {}) });
    const [earlier] = await store.find('ticketBookings', { institution: temple.id, requestKey }, 1);
    if (earlier) {
      if (earlier.fingerprint !== print) return refuse('request_key_reused', 409, earlier.id);
      await store.record(staff ? dc.event(staff, 'allowed', place, earlier.id, { number: earlier.number, replayed: true }) : dc.publicEvent(action, 'allowed', temple, earlier.id, { number: earlier.number, replayed: true }));
      return { ...await view(await refresh(earlier)), replayed: true };
    }
    const now = dc.clock(), at = now.toISOString();
    const startsAt = slotStart(slot);
    if (slot.status !== 'open') return refuse('slot_closed', 409, slot.id);
    if (startsAt <= at) return refuse('slot_started', 409, slot.id);
    if (!staff && publicCutoff(slot) <= at) return refuse('booking_cutoff_passed', 409, slot.id);
    const item = await t.items.item(slot.itemId);
    const elig = item ? await eligibility(item, temple, slot.date) : null;
    if (!item || !elig?.eligible) return refuse('offering_not_eligible', 409, slot.id, { reasons: (elig?.reasons ?? ['offering_not_found']).join(',') });
    // Online booking is per offering: only an item approved for it (and not paused by the EO) is bookable by a devotee. Counters are unaffected.
    if (!staff && !onlineBookable(item)) return refuse('offering_not_online', 409, slot.id);
    const sk = readEntry(item.sankalpa, body);
    if (sk.invalid) return refuse(sk.invalid, 400, slot.id, { field: sk.invalid });
    const tariff = elig.tariff!;
    const id = randomUUID();
    const expiresAt = new Date(Math.min(now.getTime() + s.settings.publicHoldMinutes * 60_000, Date.parse(startsAt))).toISOString();
    const synthetic = staff?.actor.synthetic || temple.id.startsWith('syn-') ? { synthetic: true as const } : {};
    // 1. Reserve the online share (serialized per slot), with a numbered booking record.
    const booking = await (staff ? dc.guarded(staff, place, slot.id, run) : dc.publicGuarded(action, temple, slot.id, run));
    async function run(tx: HospitalityTx) {
      const fence = await tx.get('ticketQuotas', slot!.id);
      if (fence) { if (!await tx.update('ticketQuotas', slot!.id, { version: fence.version }, { version: fence.version + 1, updatedAt: at })) throw new Retry(); }
      else if (await tx.insert('ticketQuotas', { key: slot!.id, institution: temple.id, version: 1, updatedAt: at }) === 'duplicate') throw new Retry();
      if (channel === 'online') {
        const used = await onlineUsed(tx, slot!.id, at) + await offeredHeld(tx, slot!.id, at, wl?.id);
        if (used + parsed.quantity! > onlineLimit(slot!, s.settings)) throw new Refusal('online_share_full', 409, { used, limit: onlineLimit(slot!, s.settings), asked: parsed.quantity! });
      }
      // M03-04: a booking taking up a waitlist offer closes the entry in the same transaction (the offer must still be running).
      if (wl) {
        const cur = await tx.get('ticketWaitlist', wl.id);
        if (!cur || cur.status !== 'offered' || (cur.offer?.expiresAt ?? '') <= at) throw new Refusal('offer_expired', 409);
        if (!await tx.update('ticketWaitlist', cur.id, { version: cur.version, status: 'offered' }, { status: 'booked', bookingId: id, version: cur.version + 1,
          history: [...cur.history, entry(PUBLIC_ACTOR, at, 'booked', { booking: id })] }, ['open'])) throw new Retry();
      }
      const seq = await tx.nextNumber(temple.id, 'WEB');
      const b: TicketBooking = {
        id, institution: temple.id, jurisdiction: temple.jurisdiction, registryCode: temple.registryCode, number: `${temple.registryCode}/WEB/${String(seq).padStart(6, '0')}`, seq,
        requestKey, fingerprint: print, channel, slotId: slot!.id, itemId: item!.id, offeringName: item!.name, kind: item!.kind, slot: { date: slot!.date, start: slot!.start, end: slot!.end },
        quantity: parsed.quantity!, paidCount: parsed.paid!, free: parsed.free!, ...(parsed.group ? { group: parsed.group } : {}), ...(assistance.length ? { assistance } : {}),
        unitAmountMinor: tariff.amountMinor, amountMinor: tariff.amountMinor * parsed.paid!, status: 'reserving', live: true, ...(sk.entry ? { sankalpa: sk.entry } : {}),
        contact: { digest: dc.digest('ticket-phone', phone), masked: maskPhone(phone) }, recovery: { failures: 0 },
        createdBy: staff?.actor.personId ?? PUBLIC_ACTOR, createdAt: at, expiresAt, retainUntil: addDays(slot!.date, s.settings.contactRetentionDays),
        ...(staff ? { counter: staff.actor.assignment?.station ?? 'helpdesk' } : {}), ...(wl ? { waitlistId: wl.id } : {}),
        version: 1, history: [entry(staff?.actor.personId ?? PUBLIC_ACTOR, at, 'reserved')], policy: s.policy, ...synthetic,
      };
      if (await tx.insert('ticketBookings', b) === 'duplicate') throw new Retry();
      const detail = { number: b.number, slotId: slot!.id, quantity: b.quantity, paidCount: b.paidCount, freePlaces: b.quantity - b.paidCount, amountMinor: b.amountMinor,
        group: !!b.group, assisted: channel === 'assisted', ...(assistance.length ? { assistance: assistance.join(',') } : {}), policy: s.policy.source };
      await tx.append(staff ? dc.event(staff, 'allowed', place, b.id, detail) : dc.publicEvent(action, 'allowed', temple, b.id, detail));
      return b;
    }
    // 2. Hold the places in the shared slot inventory (the counter's own capacity check). On refusal the reservation is released.
    const fail = async (reason: string, status = 409): Promise<never> => {
      await store.transact(async tx => {
        await tx.update('ticketBookings', booking.id, { version: booking.version }, { status: 'failed', reason, version: booking.version + 1,
          history: [...booking.history, entry('system:ticket-sync', at, 'failed', { reason })] }, ['live']);
      });
      return refuse(reason, status, booking.id, { number: booking.number });
    };
    await t.expireDue({ slotId: slot.id });
    const free = parsed.free!;
    const hold: Hold = {
      id: randomUUID(), institution: slot.institution, jurisdiction: slot.jurisdiction, slotId: slot.id, itemId: item.id, quantity: booking.quantity, status: 'active',
      requestKey: 'web-' + booking.id.replaceAll('-', '').slice(0, 40), requestDigest: fingerprint({ booking: booking.id }), totalMinor: booking.amountMinor,
      unit: { tariffId: tariff.id, amountMinor: tariff.amountMinor, effectiveOn: tariff.effectiveOn, approvedBy: tariff.approval!.by, approvedAt: tariff.approval!.at,
        rule: 'approved_at_hold_effective_on_or_before_slot_date' },
      slot: { date: slot.date, start: slot.start, end: slot.end },
      offering: { name: item.name, kind: item.kind, source: item.source ?? 'local', ...(item.imageAttachmentRequired ? { imageRequired: true } : {}), ...(isActive(item.sankalpa) ? { sankalpa: sankalpaOf(item.sankalpa) } : {}),
        ...(item.definitionId ? { definitionId: item.definitionId, definitionVersion: item.definitionVersion } : {}) },
      ...(booking.sankalpa ? { sankalpa: booking.sankalpa } : {}),
      createdBy: booking.createdBy, createdAt: at, expiresAt, ...(free.length ? { free } : {}),
    };
    const holdEvent: EvidenceInput = staff ? { ...dc.event(staff, 'allowed', place, hold.id, { slotId: slot.id, quantity: hold.quantity, totalMinor: hold.totalMinor, channel, booking: booking.id }), action: 'ticketing.hold.create' }
      : dc.publicEvent('ticketing.hold.create', 'allowed', temple, hold.id, { slotId: slot.id, quantity: hold.quantity, totalMinor: hold.totalMinor, channel, booking: booking.id });
    const outcome = await t.slots.createHold(hold, holdEvent, dc.clock, item.source === 'statewide' ? item.definitionId : undefined);
    if (outcome.result !== 'saved') {
      const reason = outcome.result === 'sold_out' ? 'slot_sold_out' : outcome.result === 'slot_closed' ? 'slot_closed' : outcome.result === 'slot_started' ? 'slot_started'
        : outcome.result === 'definition_closed' ? 'offering_not_eligible' : outcome.result === 'closed' ? 'ticketing_not_active' : 'hold_refused';
      return fail(reason);
    }
    // 3. The order for the paid places (amount = the hold's frozen total), and free-only bookings confirmed at once.
    const orderEvent: EvidenceInput = staff ? { ...dc.event(staff, 'allowed', place, undefined, { holdId: hold.id, amountMinor: hold.totalMinor, channel, booking: booking.id }), action: 'ticketing.order.create' }
      : dc.publicEvent('ticketing.order.create', 'allowed', temple, undefined, { holdId: hold.id, amountMinor: hold.totalMinor, channel, booking: booking.id });
    let consentKey: string | undefined;
    if (consent && t.notices && s.settings.publicNotices) consentKey = await t.notices.recordConsentNow({ institution: temple.id, jurisdiction: temple.jurisdiction, phone, purposes: ['service-updates'],
      by: staff?.actor.personId ?? PUBLIC_ACTOR, at, source: channel === 'online' ? 'online ticket booking' : 'assisted ticket booking', ...synthetic });
    const order = await t.bookings.createChannelOrder(hold, channel, staff?.actor.personId ?? PUBLIC_ACTOR, orderEvent,
      { ...(staff?.actor.assignment?.station ? { counter: staff.actor.assignment.station } : {}), ...(consentKey ? { notice: { consentKey, phoneMasked: maskPhone(phone) } } : {}) });
    await store.transact(async tx => {
      if (!await tx.update('ticketBookings', booking.id, { version: booking.version }, { status: 'awaiting_payment', holdId: hold.id, orderId: order.id, version: booking.version + 1,
        ...(consentKey ? { contact: { ...booking.contact!, consentKey } } : {}), history: [...booking.history, entry('system:ticket-sync', at, 'held', { hold: hold.id })] })) throw new Error('booking_changed');
    });
    if (order.amountMinor === 0) await t.bookings.confirmFree(order.id, booking.createdBy);
    const fresh = await refresh((await store.get('ticketBookings', booking.id))!);
    return { ...await view(fresh), replayed: false };
  }

  async function templeOf(code: string, action: string) {
    const temple = await dc.byCode(code);
    if (!temple) return dc.publicRefuse(action, 'temple_not_found', 404, null, undefined, { code: code.slice(0, 40) });
    return temple;
  }
  async function ownBooking(temple: TempleRecord, id: unknown, action: string) {
    const b = typeof id === 'string' && uuidPattern.test(id) ? await store.get('ticketBookings', id) : null;
    if (!b || b.institution !== temple.id) return dc.publicRefuse(action, 'booking_not_found', 404, temple);
    return b;
  }

  // M03-04: places a waitlist offer may take now (counter capacity left and online share left, other running offers excluded).
  async function onlineFree(slot: Slot, at: string, except?: string) {
    const s = await dc.templeSettings(slot.institution);
    return Math.max(0, Math.min(await remainingOf(slot, at), onlineLimit(slot, s.settings) - await onlineUsed(store, slot.id, at) - await offeredHeld(store, slot.id, at, except)));
  }

  return {
    ctx: dc,
    refresh, view, book, onlineFree,
    simulator: () => !!options.tickets?.bookings.simulatorEnabled && !options.production,
    // ---- Public (no session) ----
    // Open, eligible slots of one IST day with remaining places, the online places left (DS-1 share) and the free categories offered.
    async availability(code: string, date: unknown, calendar?: string[]) {
      const temple = await dc.byCode(code);
      if (!temple || !options.tickets || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
      const s = await dc.templeSettings(temple.id);
      const now = dc.clock(), at = now.toISOString();
      const out = [];
      const scheduled = new Set<string>();
      // M03-03 effective publication: each offering eligible on the day with its approved tariff in effect that day and the approved changes
      // that take effect within the next 30 days. Offerings not eligible on the day (not approved, out of scope, no approved tariff) are not listed.
      const prices = [];
      for (const item of await link().items.list({ institution: temple.id, jurisdiction: temple.jurisdiction })) {
        if (date < localDay(now)) break;
        if (!onlineBookable(item)) continue;
        // The HTML calendar uses the same catalogue snapshot as today's prices.
        // Only the selected day needs inventory and waitlist counts.
        const t = link();
        const [tariffs, definition] = await Promise.all([t.items.revisions(item), item.definitionId ? t.definition(item.definitionId) : Promise.resolve(null)]);
        const onDay = (on: string) => offeringEligibility({ tenant: item.institution, temple, item, tariffs, definition, now, on });
        const pe = onDay(date);
        if (pe.eligible && pe.tariff) {
          const upcoming = tariffs.filter(t => t.approval && t.effectiveOn > date && t.effectiveOn <= addDays(date, 30) && t.id !== pe.tariff!.id)
            .sort((x, y) => x.effectiveOn.localeCompare(y.effectiveOn)).map(t => ({ effectiveOn: t.effectiveOn, amountMinor: t.amountMinor }));
          prices.push({ name: item.name, kind: item.kind, ...(item.description ? { description: item.description } : {}), ...(item.durationMinutes ? { durationMinutes: item.durationMinutes } : {}),
            amountMinor: pe.tariff.amountMinor, effectiveOn: pe.tariff.effectiveOn, upcoming });
        }
        for (const slot of await t.slots.slots(temple.id, item.id)) {
          if (slot.status !== 'open' || (slot.date !== date && !calendar?.includes(slot.date)) || publicCutoff(slot) <= at) continue;
          if (slot.date !== date) {
            if (!scheduled.has(slot.date) && onDay(slot.date).eligible) scheduled.add(slot.date);
            continue;
          }
          if (!pe.eligible || !pe.tariff) continue;
          scheduled.add(date);
          const remaining = await remainingOf(slot, at);
          const online = Math.max(0, Math.min(remaining, onlineLimit(slot, s.settings) - await onlineUsed(store, slot.id, at) - await offeredHeld(store, slot.id, at)));
          out.push({ slot: slot.id, name: item.name, kind: item.kind, date: slot.date, start: slot.start, end: slot.end, remaining, onlineRemaining: online, amountMinor: pe.tariff.amountMinor, ...(isActive(item.sankalpa) ? { sankalpa: sankalpaOf(item.sankalpa) } : {}) });
        }
      }
      const upiPay = !options.production && !!(await options.tickets.upi?.()?.available(temple.id));
      return { temple: { registryCode: temple.registryCode, name: temple.name }, date, upiPay, open: s.settings.publicBooking && (!options.production || s.productionReady),
        rules: { maxPerBooking: s.settings.maxPerBooking, groupMax: s.settings.groupMax, freeCategories: s.settings.freeCategories, maxFreePerBooking: s.settings.maxFreePerBooking,
          holdMinutes: s.settings.publicHoldMinutes, childAgeLimit: s.settings.childAgeLimit, proofAtGate: s.settings.proofAtGate, policy: s.policy.source },
        ...(calendar ? { scheduled: calendar.filter(day => scheduled.has(day)) } : {}),
        slots: out.sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name)), prices: prices.sort((a, b) => a.name.localeCompare(b.name)),
        closures: options.closureNotices ? await options.closureNotices(temple.id, date) : [] };
    },
    async publicBook(code: string, body: Record<string, unknown>) {
      return book(await templeOf(code, 'ticketing.online.book'), body);
    },
    // Development only: the local payment simulator on the devotee's page (the booking id is the bearer; it is shown only to the devotee).
    async publicPay(code: string, body: Record<string, unknown>) {
      const temple = await templeOf(code, 'ticketing.online.pay');
      const b = await ownBooking(temple, body.booking, 'ticketing.online.pay');
      if (!link().bookings.simulatorEnabled || options.production) return dc.publicRefuse('ticketing.online.pay', 'simulator_not_available', 404, temple, b.id);
      if (b.status !== 'awaiting_payment' || !b.orderId) return { ...await view(await refresh(b)), paid: false };
      const r = await link().bookings.simulateOnline(b.orderId, body.outcome === 'failed' ? 'failed' : 'captured');
      return { ...await view(await refresh((await store.get('ticketBookings', b.id))!)), paid: r.body.outcome === 'booked', callback: r.body.outcome };
    },
    async publicStatus(code: string, body: Record<string, unknown>) {
      const temple = await templeOf(code, 'ticketing.online.status');
      const b = await ownBooking(temple, body.booking, 'ticketing.online.status');
      // A UPI QR still open: ask the gateway once (a missed webhook), then show the QR again if it is still unpaid.
      const upi = options.production ? undefined : options.tickets?.upi?.();
      const open = upi && b.status === 'awaiting_payment' && b.orderId ? await upi.link(b.orderId) : null;
      if (open?.status === 'open') await upi!.checkOne(b.orderId!);
      const now = await refresh((await store.get('ticketBookings', b.id))!);
      return { ...await view(now), ...(open?.status === 'open' && now.status === 'awaiting_payment' ? upiShown(code, now.id) : {}) };
    },
    // Pay by UPI: a single-use QR for exactly the booking's amount, on the temple's own Razorpay account. The booking is confirmed when the
    // gateway reports the payment (webhook, the sweep, or Refresh status).
    async publicUpi(code: string, body: Record<string, unknown>) {
      const action = 'ticketing.online.upi';
      const temple = await templeOf(code, action);
      const b = await ownBooking(temple, body.booking, action);
      const upi = options.production ? undefined : options.tickets?.upi?.();
      if (!upi) return dc.publicRefuse(action, 'upi_not_available', 404, temple, b.id);
      if (b.status !== 'awaiting_payment' || !b.orderId) return view(await refresh(b));
      if (!await upi.available(temple.id)) return dc.publicRefuse(action, 'upi_not_set_up', 409, temple, b.id);
      try { await upi.startQr({ kind: 'ticketing', orderId: b.orderId, by: PUBLIC_ACTOR, ...(b.synthetic ? { synthetic: true } : {}) }); }
      catch (error) { const x = error as { message: string; status?: number }; return dc.publicRefuse(action, x.message, x.status ?? 502, temple, b.id); }
      return { ...await view(b), ...upiShown(code, b.id) };
    },
    // The QR picture's order for a booking of this temple that is still waiting for payment (the booking id is the devotee's bearer).
    async upiOrder(code: string, bookingId: string) {
      const temple = await dc.byCode(code);
      if (!temple || !/^[0-9a-f-]{36}$/.test(bookingId)) return null;
      const b = await store.get('ticketBookings', bookingId);
      return b && b.institution === temple.id && b.status === 'awaiting_payment' && b.orderId ? b.orderId : null;
    },
    // Ticket recovery: booking number + the mobile number given at booking.
    async recover(code: string, body: Record<string, unknown>) {
      const action = 'ticketing.online.recover';
      const temple = await templeOf(code, action);
      const number = typeof body.number === 'string' ? body.number.trim().toUpperCase() : '';
      const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '') : '';
      if (!/^TR-[A-Z0-9-]+-\d{6}\/WEB\/\d{6}$/.test(number) || !phonePattern.test(phone)) return dc.publicRefuse(action, 'invalid_recovery', 400, temple);
      const [b] = await store.find('ticketBookings', { institution: temple.id, number }, 1);
      if (!b || !b.contact) return dc.publicRefuse(action, 'no_match', 404, temple);
      const s = await dc.templeSettings(temple.id);
      const at = dc.clock().toISOString();
      if (b.recovery.lockedUntil && b.recovery.lockedUntil > at) return dc.publicRefuse(action, 'recovery_locked', 429, temple, b.id, { until: b.recovery.lockedUntil });
      if (dc.digest('ticket-phone', phone) !== b.contact.digest) {
        const failures = (b.recovery.lockedUntil ? 0 : b.recovery.failures) + 1;
        const lock = failures >= s.settings.recoveryMaxFailures;
        await store.transact(async tx => {
          // Counted on the booking version read; a concurrent wrong attempt re-reads (no attempt is lost).
          if (!await tx.update('ticketBookings', b.id, { version: b.version }, { recovery: lock ? { failures, lockedUntil: new Date(Date.parse(at) + LOCK_MS).toISOString() } : { failures }, version: b.version + 1 })) throw new Retry();
        }).catch(error => { if (!(error instanceof Retry)) throw error; });
        return dc.publicRefuse(action, lock ? 'recovery_locked' : 'no_match', lock ? 429 : 404, temple, b.id, { failures });
      }
      if (b.recovery.failures) await store.transact(async tx => { await tx.update('ticketBookings', b.id, { version: b.version }, { recovery: { failures: 0 }, version: b.version + 1 }); });
      await store.record(dc.publicEvent(action, 'allowed', temple, b.id, { number: b.number }));
      return view(await refresh((await store.get('ticketBookings', b.id))!));
    },

    // ---- Staff ----
    // M03-04 assisted booking: a helpdesk or counter person books on the devotee's behalf (ticket.issue at a counter of the temple).
    async assistedBook(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'ticketing.assisted.book');
      const institution = op.actor.assignment?.institution;
      const temple = institution ? await options.registry.temple(institution) : null;
      if (!temple) return dc.refuse(op, 'assignment_required', 403);
      await dc.require(op, ['ticket.issue'], { id: temple.id, jurisdiction: temple.jurisdiction }, temple.id);
      return book(temple, body, op);
    },
    // The temple's online and assisted bookings (masked contact), with each slot's online share in use. Ticketing staff and the EO.
    async staffSlots(session: string, waitlist = false) {
      const unavailable = (message: string, next?: 'counter' | 'tickets' | 'waitlist') => ({ message, next, slots: [] });
      const op = await dc.operation(session, 'ticketing.online.read');
      const { temple, place } = await dc.ownTemple(op, ['ticket.lookup', 'slot.configure', 'tariff.read']);
      if (!dc.can(op, 'ticket.issue', place)) return unavailable('Ask a cashier assigned to this temple to help the visitor. Your current role can view records only.');
      if (!options.tickets) return unavailable('Ask the temple administrator to enable ticketing.');
      const s = await dc.templeSettings(temple.id);
      if (options.production && !s.productionReady) return unavailable('Ask the temple administrator to check approval of the visitor booking rules.');
      if (waitlist && !s.settings.waitlistEnabled) return unavailable('This temple does not offer a waitlist.', 'tickets');
      const now = op.at, t = link();
      const result = [];
      for (const item of await t.items.list({ institution: temple.id, jurisdiction: temple.jurisdiction })) {
        if (!onlineBookable(item)) continue;
        const slots = (await t.slots.slots(temple.id, item.id)).filter(s => s.status === 'open' && slotStart(s) > now.toISOString());
        if (!slots.length) continue;
        const [tariffs, definition] = await Promise.all([t.items.revisions(item), item.definitionId ? t.definition(item.definitionId) : Promise.resolve(null)]);
        for (const slot of slots) {
          if (!offeringEligibility({ tenant: item.institution, temple, item, tariffs, definition, now, on: slot.date }).eligible) continue;
          // Assisted sales draw from the whole slot. Waitlisting follows the online allocation.
          const free = waitlist ? await onlineFree(slot, now.toISOString()) : await remainingOf(slot, now.toISOString());
          result.push({ id: slot.id, free, label: slot.date + ' · ' + slotTimeLabel(slot) + (isWholeDay(slot) ? '' : ' IST') + ' · ' + item.name + ' · ' + free + (waitlist ? ' available online' : ' available') });
        }
      }
      if (!result.length) return unavailable('No upcoming visits are open. Ask the temple’s E-ticket administrator to open a future day. For a visit already in progress, check the counter.', 'counter');
      const slots = result.filter(slot => waitlist ? slot.free < s.settings.maxPerBooking : slot.free > 0);
      if (!slots.length) {
        if (waitlist) return unavailable('Places are available for all upcoming visits.', 'tickets');
        if (s.settings.waitlistEnabled) return unavailable('All upcoming visits are full. You can add the visitor to the waitlist.', 'waitlist');
        return unavailable('All upcoming visits are full. Ask the temple’s E-ticket administrator about another day.');
      }
      return { slots: slots.sort((a,b) => a.label.localeCompare(b.label)), message: '', next: undefined };
    },
    async board(session: string, query: { day?: string | null } = {}) {
      const op = await dc.operation(session, 'ticketing.online.read');
      const { temple, place } = await dc.ownTemple(op, ['ticket.lookup', 'slot.configure', 'tariff.read']);
      const at = op.at.toISOString();
      const day = query.day && /^\d{4}-\d{2}-\d{2}$/.test(query.day) ? query.day : null;
      const list = (await store.find('ticketBookings', { institution: temple.id }, 2000)).filter(b => !day || b.slot.date === day).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200);
      const s = await dc.templeSettings(temple.id);
      const slotIds = [...new Set(list.map(b => b.slotId))];
      const shares = [];
      for (const id of slotIds) {
        const slot = await link().slots.slot(id);
        if (slot) shares.push({ slot: id, date: slot.date, start: slot.start, capacity: slot.capacity, online: await onlineUsed(store, id, at), limit: onlineLimit(slot, s.settings) });
      }
      await store.record(dc.event(op, 'allowed', place, undefined, { bookings: list.length }));
      return { temple: { id: temple.id, name: temple.name }, settings: s.settings, sources: s.sources, policy: s.policy, shares,
        bookings: list.map(b => ({ id: b.id, number: b.number, channel: b.channel, status: b.status, offering: b.offeringName, date: b.slot.date, start: b.slot.start, quantity: b.quantity, paidCount: b.paidCount,
          free: b.free, amountMinor: b.amountMinor, group: b.group ? { size: b.group.size } : undefined, assistance: b.assistance ?? [], contact: b.contact?.masked ?? 'erased', receiptNumber: b.receiptNumber, createdBy: b.createdBy })) };
    },
    // Retention: erase recovery digests after their date; settle bookings whose payment window passed.
    async sweep() {
      const now = dc.clock(), at = now.toISOString(), today = localDay(now);
      let erased = 0, settled = 0;
      for (const b of await store.find('ticketBookings', { status: 'awaiting_payment' }, 500)) if (b.expiresAt <= at && (await refresh(b)).status !== 'awaiting_payment') settled++;
      for (const b of (await store.find('ticketBookings', {}, 5000)).filter(x => x.contact && x.retainUntil < today)) {
        const done = await store.transact(async tx => {
          const ok = await tx.update('ticketBookings', b.id, { version: b.version }, { contactErasedAt: at, version: b.version + 1 }, ['contact', 'sankalpa']);
          if (ok) await tx.append({ ...dc.publicEvent('ticketing.online.contact_erase', 'allowed', { id: b.institution, jurisdiction: b.jurisdiction }, b.id, { number: b.number, retainUntil: b.retainUntil }), actor: 'system:retention', actorType: 'service' });
          return ok;
        });
        if (done) erased++;
      }
      return { erased, settled };
    },
  };
}
export type PublicTickets = ReturnType<typeof makePublicTickets>;

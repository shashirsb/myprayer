// M06-01 (pre-GCP batch 6): public room and meal (prasada) booking with synthetic payments and notices (DS-8).
//
// A devotee books rooms (at most DS-8 publicMaxNights nights and publicMaxRooms rooms) or a meal/prasada coupon (at most publicMaxCoupons)
// on the temple's public page. The booking or coupon is made by the module itself (src/accommodation.ts bookPublic, src/prasada.ts
// issuePublic): same inventory, approved rates, module gate and limits as the front desk, evidenced under the anonymous public actor. A
// paid booking or coupon is always paid online: it holds its rooms or places while the payment order is open and is confirmed only by a
// verified capture (src/hospitality-payments.ts); the local simulator stands in for the provider (development only). A free one is
// confirmed at once. With the devotee's consent (DS-8 publicNotices) the number is recorded in the shared consent store and one
// confirmation SMS is queued through the notification outbox once the booking is confirmed (unsubscribe link, delivery-time consent check).
// The devotee sees their booking with its id (shown only to them) and the same mobile number.
import { randomUUID } from 'node:crypto';
import type { Accommodation } from './accommodation.ts';
import { PUBLIC_ACTOR, devoteeCore, phonePattern } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import type { PublicStay } from './devotee-store.ts';
import type { DevoteeNotices } from './devotee-notices.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import { keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { Coupon, HospitalityStore, RoomBooking } from './hospitality-store.ts';
import type { Prasada } from './prasada.ts';
import type { TempleRecord } from './registry.ts';
import { addDays } from './hospitality-core.ts';
import type { StayGovernance } from './stay-governance.ts';
import { testOnlineAreas, testOnlineOpen, testStayGate } from './test-switches.ts';

export type StaysOptions = DevoteeOptions & { accommodation: Accommodation; governance: StayGovernance; prasada: Prasada; notices?: DevoteeNotices;
  // UPI on the temple's own merchant for the online payment order (src/upi-payments.ts kind 'hospitality').
  upi?: () => Pick<import('./upi-payments.ts').UpiPayments, 'startQr' | 'checkOne' | 'link' | 'available' | 'qrImage'> | undefined;
  // Development only: deliver a synthetic provider callback for an order (signed with the local secret).
  simulate?: (orderId: string, outcome: 'captured' | 'failed') => Promise<{ status: number; body: Record<string, unknown> }> };
const rupees = (minor: number) => 'Rs ' + (minor / 100).toFixed(2);

export function makePublicStays(store: HospitalityStore, access: FundAccess, options: StaysOptions) {
  const dc = devoteeCore(store, access, options);
  const publicOp = (action: string): Operation => ({ actor: { personId: PUBLIC_ACTOR } as Operation['actor'], at: dc.clock(), action, correlation: randomUUID() });
  async function templeOf(code: string, action: string) {
    const temple = await dc.byCode(code);
    if (!temple) return dc.publicRefuse(action, 'temple_not_found', 404, null, undefined, { code: code.slice(0, 40) });
    return temple;
  }
  async function precheck(temple: TempleRecord, action: string, which: 'rooms' | 'meals') {
    const s = await dc.templeSettings(temple.id);
    if (options.production && !s.productionReady) return dc.publicRefuse(action, 'devotee_rules_pending', 409, temple);
    if (which === 'rooms' ? !s.settings.publicRooms : !s.settings.publicMeals) return dc.publicRefuse(action, 'public_booking_closed', 409, temple);
    return s;
  }
  const consentOf = async (temple: TempleRecord, phone: string, body: Record<string, unknown>, s: Awaited<ReturnType<typeof dc.templeSettings>>) => {
    const consent = body.consent === true || body.consent === 'yes' || body.consent === 'true';
    if (!consent || !options.notices || !s.settings.publicNotices) return undefined;
    return options.notices.recordConsentNow({ institution: temple.id, jurisdiction: temple.jurisdiction, phone, purposes: ['service-updates'], by: PUBLIC_ACTOR, at: dc.clock().toISOString(),
      source: 'online stay or meal booking', ...(temple.id.startsWith('syn-') ? { synthetic: true } : {}) });
  };
  async function mark(temple: TempleRecord, kind: PublicStay['kind'], target: { id: string; number: string }, phone: string, consentKey?: string) {
    const doc: PublicStay = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, kind, targetId: target.id, number: target.number, phoneKey: dc.digest('stay', phone), ...(consentKey ? { consentKey } : {}),
      createdAt: dc.clock().toISOString(), ...(temple.id.startsWith('syn-') ? { synthetic: true } : {}) };
    await store.transact(async tx => { if (!(await tx.find('publicStays', { targetId: target.id })).length) await tx.insert('publicStays', doc); });
  }
  const upiPort = () => options.production ? undefined : options.upi?.();
  const upiShown = (code: string, id: string) => ({
    upi: 'Scan the QR with any UPI app and pay. Then select Refresh status. The money goes to the temple\'s own bank account.',
    qrSvg: `<img src="/public/temples/${encodeURIComponent(code)}/stays/upi-qr/${id}" alt="UPI QR code for this payment" width="240" height="240">` });
  const roomView = (b: RoomBooking) => ({ kind: 'booking' as const, id: b.id, booking: b.id, number: b.number, status: b.status, roomType: b.roomTypeName, facility: b.facilityName, checkIn: b.checkIn, checkOut: b.checkOut,
    rooms: b.rooms, guests: b.guests, amountMinor: b.amountMinor, ...(b.paymentExpiresAt && b.status === 'awaiting_payment' ? { expiresAt: b.paymentExpiresAt } : {}) });
  const couponView = (c: Coupon) => ({ kind: 'coupon' as const, id: c.id, coupon: c.id, number: c.number, status: c.status, offering: c.offeringName, date: c.date, window: c.window, quantity: c.quantity, amountMinor: c.amountMinor,
    ...(c.paymentExpiresAt && c.status === 'awaiting_payment' ? { expiresAt: c.paymentExpiresAt } : {}) });
  // A devotee's own booking or coupon: the id (shown only to them) and the mobile number given when booking (kept as a keyed digest).
  async function own(temple: TempleRecord, body: Record<string, unknown>, action: string) {
    const kind = body.kind === 'coupon' || typeof body.coupon === 'string' ? 'coupon' as const : 'booking' as const;
    const raw = body.id ?? (kind === 'coupon' ? body.coupon : body.booking);
    const id = typeof raw === 'string' && uuidPattern.test(raw) ? raw : null;
    const [marker] = id ? await store.find('publicStays', { targetId: id }, 1) : [];
    const target = marker && marker.institution === temple.id && marker.kind === kind ? (kind === 'booking' ? await store.get('bookings', id!) : await store.get('coupons', id!)) : null;
    const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '') : '';
    if (!target || !phonePattern.test(phone) || marker.phoneKey !== dc.digest('stay', phone)) return dc.publicRefuse(action, 'booking_not_found', 404, temple);
    return { kind, target, marker };
  }
  // Queue the confirmation notice once the booking or coupon is confirmed (idempotent: dedupe key and the marker).
  async function notify(marker: PublicStay) {
    if (!marker.consentKey || marker.notified || !options.notices) return;
    const target = marker.kind === 'booking' ? await store.get('bookings', marker.targetId) : await store.get('coupons', marker.targetId);
    if (!target || !['confirmed', 'reserved'].includes(target.status)) return;
    const title = marker.kind === 'booking' ? 'Room booking confirmed' : 'Prasada coupon confirmed';
    const body = marker.kind === 'booking' ? `${target.number}: ${(target as RoomBooking).roomTypeName}, ${(target as RoomBooking).checkIn} to ${(target as RoomBooking).checkOut}, ${rupees(target.amountMinor)}.`
      : `${target.number}: ${(target as Coupon).offeringName} on ${(target as Coupon).date} ${(target as Coupon).window}, ${(target as Coupon).quantity} ${(target as Coupon).unit}.`;
    await store.transact(async tx => {
      const cur = (await tx.get('publicStays', marker.id))!;
      if (cur.notified) return;
      const r = await options.notices!.queue(tx, { consentKey: marker.consentKey!, purpose: 'service-updates', module: 'devotee', kind: marker.kind === 'booking' ? 'stay_confirmed' : 'meal_confirmed',
        tag: marker.targetId, title, body, subject: { id: marker.targetId, number: marker.number }, ...(marker.synthetic ? { synthetic: true } : {}) });
      await tx.update('publicStays', marker.id, {}, { notified: String(r) });
    });
  }

  // Phase 5: a kind of room is offered online only after its own approval (administrator asks, EO approves, DC approves; src/stay-governance.ts). Meals wait for Phase 6.
  const onlineRooms = async (temple: TempleRecord) => testOnlineOpen() && !testStayGate() ? null : new Set(await options.governance.onlineRoomTypes(temple.id));
  const mealsOpen = () => true; // each paid item has its own online approval (Phase 6); free items are not online-booking items

  return {
    async info(code: string, from: string | null) {
      const temple = await dc.byCode(code);
      if (!temple) return null;
      const s = await dc.templeSettings(temple.id);
      const gate = await onlineRooms(temple);
      const allRooms = s.settings.publicRooms ? await options.accommodation.publicAvailability(code, from, temple) : null;
      const rooms = allRooms && gate ? { ...allRooms, roomTypes: allRooms.roomTypes.filter(r => gate.has(r.id)) } : allRooms;
      const meals = s.settings.publicMeals && mealsOpen() ? await options.prasada.publicAvailability(code, from, temple) : null;
      return { temple: { registryCode: temple.registryCode, name: temple.name }, rooms, meals, rules: { maxNights: s.settings.publicMaxNights, maxRooms: s.settings.publicMaxRooms, maxCoupons: s.settings.publicMaxCoupons,
        notices: s.settings.publicNotices && !!options.notices, policy: s.policy.source }, simulator: !!options.simulate && !options.production,
        upiPay: !!await upiPort()?.available(temple.id) };
    },
    async bookRoom(code: string, body: Record<string, unknown>) {
      const action = 'accommodation.public.book';
      const temple = await templeOf(code, action);
      const s = await precheck(temple, action, 'rooms');
      const checkIn = typeof body.checkIn === 'string' ? body.checkIn : '', checkOut = typeof body.checkOut === 'string' ? body.checkOut : '';
      const rooms = Number(body.rooms ?? 1);
      const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '') : '';
      const nights = /^\d{4}-\d{2}-\d{2}$/.test(checkIn) && /^\d{4}-\d{2}-\d{2}$/.test(checkOut) ? Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000) : 0;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const invalid = !requestKey ? 'request_key_required' : nights > s.settings.publicMaxNights ? 'too_many_nights' : !Number.isInteger(rooms) || rooms > s.settings.publicMaxRooms ? 'too_many_rooms'
        : !phonePattern.test(phone) ? 'phone_required' : !text(body.name, 2, 80) ? 'guest_name_required' : null;
      if (invalid) return dc.publicRefuse(action, invalid, 400, temple);
      const gate = await onlineRooms(temple);
      if (gate && !(typeof body.roomType === 'string' && gate.has(body.roomType))) return dc.publicRefuse(action, 'not_available_online', 409, temple);
      const consentKey = await consentOf(temple, phone, body, s);
      const r = await options.accommodation.bookPublic(publicOp(action), temple, { roomType: body.roomType, checkIn, checkOut, rooms, guests: body.guests, guest: { name: body.name, phone }, requestKey: 'web-' + requestKey });
      await mark(temple, 'booking', r.booking, phone, consentKey);
      return { ...roomView(r.booking), replayed: r.replayed };
    },
    async bookMeal(code: string, body: Record<string, unknown>) {
      const action = 'prasada.public.book';
      const temple = await templeOf(code, action);
      const s = await precheck(temple, action, 'meals');
      if (!mealsOpen()) return dc.publicRefuse(action, 'not_available_online', 409, temple);
      // The phone page nests "lines.0.quantity" names into an object keyed by position, so accept that as well as a list.
      const basket = Array.isArray(body.lines) ? body.lines : body.lines && typeof body.lines === 'object' ? Object.entries(body.lines as Record<string, unknown>).sort((a, b) => Number(a[0]) - Number(b[0])).map(e => e[1]) : null;
      const quantity = Number(body.quantity);
      const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '') : '';
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const invalid = !requestKey ? 'request_key_required' : !basket && (!Number.isInteger(quantity) || quantity < 1 || quantity > s.settings.publicMaxCoupons) ? 'invalid_quantity' : !phonePattern.test(phone) ? 'phone_required' : null;
      if (invalid) return dc.publicRefuse(action, invalid, 400, temple);
      const consentKey = await consentOf(temple, phone, body, s);
      if (basket) {
        // A basket of several items: one order, one payment, a coupon for each line.
        const lines = (basket as Record<string, unknown>[]).map(l => ({ slot: l?.slot, quantity: Number(l?.quantity) }));
        const o = await options.prasada.issueOrderPublic(publicOp(action), temple, { lines, requestKey: 'web-' + requestKey });
        for (const c of o.coupons) await mark(temple, 'coupon', c, phone, consentKey);
        const views = o.coupons.map(couponView);
        return { order: { number: o.order.orderNumber, totalMinor: o.order.totalMinor }, coupon: views[0]!.id, id: views[0]!.id, number: o.order.orderNumber, status: views[0]!.status, amountMinor: o.order.totalMinor, coupons: views, replayed: o.replayed };
      }
      const r = await options.prasada.issuePublic(publicOp(action), temple, { slot: body.slot, quantity, requestKey: 'web-' + requestKey });
      await mark(temple, 'coupon', r.coupon, phone, consentKey);
      const marker = (await store.find('publicStays', { targetId: r.coupon.id }, 1))[0];
      if (marker) await notify(marker);
      return { ...couponView(r.coupon), replayed: r.replayed };
    },
    // Development only: pay through the local simulator (signed synthetic callback).
    async pay(code: string, body: Record<string, unknown>) {
      const action = 'hospitality.public.pay';
      const temple = await templeOf(code, action);
      const { kind, target, marker } = await own(temple, body, action);
      if (!options.simulate || options.production) return dc.publicRefuse(action, 'simulator_not_available', 404, temple, target.id);
      if (target.status !== 'awaiting_payment' || target.payment?.mode !== 'online') return { ...(kind === 'booking' ? roomView(target as RoomBooking) : couponView(target as Coupon)), paid: false };
      const r = await options.simulate(target.payment.orderId, body.outcome === 'failed' ? 'failed' : 'captured');
      await store.record(dc.publicEvent(action, 'allowed', temple, target.id, { number: target.number, outcome: String(r.body.outcome ?? r.status), simulated: true }));
      await notify(marker);
      const fresh = kind === 'booking' ? roomView((await store.get('bookings', target.id))!) : couponView((await store.get('coupons', target.id))!);
      return { ...fresh, paid: fresh.status === 'confirmed' || fresh.status === 'reserved' };
    },
    async status(code: string, body: Record<string, unknown>) {
      const action = 'hospitality.public.status';
      const temple = await templeOf(code, action);
      const { kind, target: t0, marker } = await own(temple, body, action);
      // A UPI QR still open for this booking or coupon: ask the gateway first (a paid QR confirms it through the payment core).
      const upi = upiPort();
      const link = upi && t0.status === 'awaiting_payment' && t0.payment?.mode === 'online' ? await upi.link(t0.payment.orderId) : null;
      if (link?.status === 'open') await upi!.checkOne(link.orderId);
      const target = link ? (kind === 'booking' ? (await store.get('bookings', t0.id))! : (await store.get('coupons', t0.id))!) : t0;
      await notify(marker);
      await store.record(dc.publicEvent(action, 'allowed', temple, target.id, { number: target.number }));
      const v = kind === 'booking' ? roomView(target as RoomBooking) : couponView(target as Coupon);
      return { ...v, ...(link?.status === 'open' && target.status === 'awaiting_payment' ? upiShown(code, target.id) : {}) };
    },
    // UPI: the temple's own QR for this booking's or coupon's payment order (the payment core confirms it when the gateway says it is paid).
    async upi(code: string, body: Record<string, unknown>) {
      const action = 'hospitality.public.upi';
      const temple = await templeOf(code, action);
      const { kind, target } = await own(temple, body, action);
      const upi = upiPort();
      if (!upi) return dc.publicRefuse(action, 'upi_not_available', 404, temple, target.id);
      const v = kind === 'booking' ? roomView(target as RoomBooking) : couponView(target as Coupon);
      if (target.status !== 'awaiting_payment' || target.payment?.mode !== 'online') return v;
      if (!await upi.available(temple.id)) return dc.publicRefuse(action, 'upi_not_set_up', 409, temple, target.id);
      try { await upi.startQr({ kind: 'hospitality', orderId: target.payment.orderId, by: PUBLIC_ACTOR, ...(target.synthetic ? { synthetic: true } : {}) }); }
      catch (error) { return dc.publicRefuse(action, error instanceof Error && 'status' in error ? error.message : 'upi_not_available', 409, temple, target.id); }
      await store.record(dc.publicEvent(action, 'allowed', temple, target.id, { number: target.number }));
      return { ...v, ...upiShown(code, target.id) };
    },
    async upiAvailable(institution: string) { return !!await upiPort()?.available(institution); },
    // The QR picture for one booking or coupon of this temple (its id is the bearer, as on the devotee's page).
    async upiImage(code: string, id: string) {
      const upi = upiPort();
      const temple = upi && uuidPattern.test(id) ? await dc.byCode(code) : null;
      const [marker] = temple ? await store.find('publicStays', { targetId: id }, 1) : [];
      if (!marker || marker.institution !== temple!.id) return null;
      const target = marker.kind === 'booking' ? await store.get('bookings', id) : await store.get('coupons', id);
      return target?.payment?.mode === 'online' ? upi!.qrImage(target.payment.orderId) : null;
    },
    // M06-03: the devotee tells the temple they will arrive late on the arrival day (shown on the desk's arrivals board).
    async lateNotice(code: string, body: Record<string, unknown>) {
      const action = 'accommodation.public.late_arrival';
      const temple = await templeOf(code, action);
      const { kind, target, marker } = await own(temple, { ...body, coupon: undefined, kind: 'booking' }, action);
      const by = typeof body.arrivalBy === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(body.arrivalBy) ? body.arrivalBy : null;
      if (!by) return dc.publicRefuse(action, 'arrival_time_required', 400, temple, target.id);
      const b = target as RoomBooking;
      if (kind !== 'booking' || b.status !== 'confirmed' || b.checkIn !== new Date(dc.clock().getTime() + 330 * 60_000).toISOString().slice(0, 10))
        return dc.publicRefuse(action, 'late_notice_not_open', 409, temple, target.id, { number: b.number });
      await store.transact(async tx => { await tx.update('publicStays', marker.id, {}, { lateArrival: { by, at: dc.clock().toISOString() } }); });
      await store.record(dc.publicEvent(action, 'allowed', temple, target.id, { number: b.number, arrivalBy: by }));
      return { ...roomView(b), lateBy: by };
    },
    // The signed-in staff member's temple public code (links to the public pages on the devotee services hub; no record is read).
    async codeFor(session: string) {
      const op = await dc.operation(session, 'devotee.hub.read');
      const t = op.actor.assignment?.institution ? await options.registry.temple(op.actor.assignment.institution) : null;
      return t && t.id === op.actor.assignment?.institution ? t.registryCode : null;
    },
    // Sweep: queue confirmations for public bookings confirmed meanwhile (for example by a provider callback).
    async sweep() {
      let queued = 0;
      const since = addDays(new Date(dc.clock()).toISOString().slice(0, 10), -7);
      for (const m of (await store.find('publicStays', {}, 5000)).filter(x => x.consentKey && !x.notified && x.createdAt >= since)) { await notify(m); if ((await store.get('publicStays', m.id))?.notified) queued++; }
      return { queued };
    },
  };
}
export type PublicStays = ReturnType<typeof makePublicStays>;

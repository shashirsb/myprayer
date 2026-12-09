// M14-01 (pre-GCP batch 6): public pre-booking of tonsure appointments and vehicle services (DS-12), with consented SMS confirmations.
//
// The booking itself is made by the amenities module (src/amenities-ops.ts publicBook): same slot places (the walk-in share stays free),
// daily capacity, module gate and approved fees as the counter, evidenced under the anonymous public actor. A tonsure appointment's fee is
// taken at check-in as usual; a paid vehicle service booked online is paid at the counter when performed (payAtCounter). With the devotee's
// consent the number is recorded in the shared consent store and one confirmation SMS is queued (unsubscribe link, delivery-time consent
// check). The devotee sees their booking with its id and the same mobile number (kept as a keyed digest). Token call-outs for the amenity
// desks are on the public display (src/queue-tokens.ts display, area "amenities"), which also shows tonsure appointments being served by
// number only (DS-12 calloutShowsNames is proposed false; names are never shown).
import { randomUUID } from 'node:crypto';
import { PUBLIC_ACTOR, devoteeCore, phonePattern } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import type { DevoteeNotices } from './devotee-notices.ts';
import type { PublicAmenityBooking } from './devotee-store.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import { Refusal, addDays, uuidPattern, validDay } from './hospitality-core.ts';
import type { AmenityAppointment, AmenityServiceBooking, HospitalityStore } from './hospitality-store.ts';
import type { AmenityOps } from './amenities-ops.ts';
import type { TempleRecord } from './registry.ts';
import { istDay } from './settlement.ts';

export type PrebookingOptions = DevoteeOptions & { amenityOps: AmenityOps; notices?: DevoteeNotices };

export function makeAmenityPrebooking(store: HospitalityStore, access: FundAccess, options: PrebookingOptions) {
  const dc = devoteeCore(store, access, options);
  const moduleActive = async (institution: string) => (await dc.moduleOf(institution, 'amenities')).state === 'active';
  const publicOp = (action: string): Operation => ({ actor: { personId: PUBLIC_ACTOR } as Operation['actor'], at: dc.clock(), action, correlation: randomUUID() });
  async function templeOf(code: string, action: string) {
    const temple = await dc.byCode(code);
    if (!temple) return dc.publicRefuse(action, 'temple_not_found', 404, null, undefined, { code: code.slice(0, 40) });
    return temple;
  }
  async function precheck(temple: TempleRecord, action: string, which: 'tonsure' | 'vehicle') {
    const s = await dc.templeSettings(temple.id);
    if (options.production && !s.productionReady) return dc.publicRefuse(action, 'devotee_rules_pending', 409, temple);
    if (which === 'tonsure' ? !s.settings.amenityPublicTonsure : !s.settings.amenityPublicVehicle) return dc.publicRefuse(action, 'public_booking_closed', 409, temple);
    if (!await moduleActive(temple.id)) return dc.publicRefuse(action, 'amenities_module_not_active', 409, temple);
    return s;
  }
  const consentOf = async (temple: TempleRecord, phone: string, body: Record<string, unknown>) => {
    if (!(body.consent === true || body.consent === 'yes' || body.consent === 'true') || !options.notices) return undefined;
    return options.notices.recordConsentNow({ institution: temple.id, jurisdiction: temple.jurisdiction, phone, purposes: ['service-updates'], by: PUBLIC_ACTOR, at: dc.clock().toISOString(),
      source: 'online amenity pre-booking', ...(temple.id.startsWith('syn-') ? { synthetic: true } : {}) });
  };
  const apptView = (a: AmenityAppointment) => ({ kind: 'tonsure' as const, id: a.id, booking: a.id, number: a.number, status: a.status, date: a.day, start: a.start, persons: a.persons });
  const serviceView = (b: AmenityServiceBooking) => ({ kind: 'vehicle' as const, id: b.id, booking: b.id, number: b.number, status: b.status, date: b.day, service: b.serviceName, vehicleClass: b.vehicleClass,
    ...(b.payAtCounter ? { callback: 'Pay at the counter when the service is done' } : {}) });
  // Marker and (with consent) one confirmation SMS, queued with the marker in one transaction (idempotent by target id).
  async function mark(temple: TempleRecord, kind: PublicAmenityBooking['kind'], target: { id: string; number: string }, phone: string, consentKey: string | undefined, title: string, text: string) {
    await store.transact(async tx => {
      if ((await tx.find('publicAmenityBookings', { targetId: target.id })).length) return;
      const doc: PublicAmenityBooking = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, kind, targetId: target.id, number: target.number, phoneKey: dc.digest('amenity', phone),
        ...(consentKey ? { consentKey } : {}), createdAt: dc.clock().toISOString(), ...(temple.id.startsWith('syn-') ? { synthetic: true } : {}) };
      if (consentKey && options.notices) {
        const r = await options.notices.queue(tx, { consentKey, purpose: 'service-updates', module: 'devotee', kind: kind === 'tonsure' ? 'tonsure_booked' : 'vehicle_service_booked', tag: target.id,
          title, body: text, subject: { id: target.id, number: target.number }, ...(doc.synthetic ? { synthetic: true } : {}) });
        doc.notified = String(r);
      }
      await tx.insert('publicAmenityBookings', doc);
    });
  }
  // Refusals raised before the module's own guarded transaction (unknown point or service, rules pending) are evidenced here.
  async function attempt<T>(action: string, temple: TempleRecord, run: () => Promise<T>): Promise<T> {
    try { return await run(); }
    catch (error) { if (error instanceof Refusal) return dc.publicRefuse(action, error.reason, error.status, temple, undefined, error.detail); throw error; }
  }
  const phoneOf = (body: Record<string, unknown>) => typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '') : '';

  return {
    async info(code: string, dayRaw: string | null) {
      const temple = await dc.byCode(code);
      if (!temple) return null;
      const s = await dc.templeSettings(temple.id);
      const today = istDay(dc.clock());
      const active = await moduleActive(temple.id);
      const day = validDay(dayRaw) && dayRaw! >= today ? dayRaw! : today;
      const o = active ? await options.amenityOps.publicBook.options(temple, day) : null;
      return { temple: { registryCode: temple.registryCode, name: temple.name }, day, open: !!o?.ready && (s.settings.amenityPublicTonsure || s.settings.amenityPublicVehicle),
        halls: o && s.settings.amenityPublicTonsure ? o.halls : [], services: o && s.settings.amenityPublicVehicle ? o.services : [],
        rules: { maxPersons: o?.maxPersons ?? 0, lastDay: addDays(today, o?.bookingWindowDays ?? 0), notices: !!options.notices, policy: s.policy.source } };
    },
    async bookTonsure(code: string, body: Record<string, unknown>) {
      const action = 'amenity.public.tonsure';
      const temple = await templeOf(code, action);
      await precheck(temple, action, 'tonsure');
      const phone = phoneOf(body);
      if (!phonePattern.test(phone)) return dc.publicRefuse(action, 'phone_required', 400, temple);
      const consentKey = await consentOf(temple, phone, body);
      const r = await attempt(action, temple, () => options.amenityOps.publicBook.tonsure(publicOp(action), temple, { ...body, phone, walkIn: false,
        requestKey: typeof body.requestKey === 'string' ? 'web-' + body.requestKey : undefined }));
      const a = r.appointment as AmenityAppointment;
      await mark(temple, 'tonsure', a, phone, consentKey, 'Tonsure appointment booked', `${a.number}: ${a.day} at ${a.start} for ${a.persons}. Please come to the tonsure counter in time.`);
      return { ...apptView(a), replayed: r.replayed };
    },
    async bookService(code: string, body: Record<string, unknown>) {
      const action = 'amenity.public.vehicle';
      const temple = await templeOf(code, action);
      await precheck(temple, action, 'vehicle');
      const phone = phoneOf(body);
      if (!phonePattern.test(phone)) return dc.publicRefuse(action, 'phone_required', 400, temple);
      const consent = body.consent === true || body.consent === 'yes' || body.consent === 'true';
      const r = await attempt(action, temple, () => options.amenityOps.publicBook.service(publicOp(action), temple, { ...body, ...(consent && options.notices ? { phone, noticeConsent: true } : { phone: '' }),
        requestKey: typeof body.requestKey === 'string' ? 'web-' + body.requestKey : undefined }));
      const b = r.booking as AmenityServiceBooking;
      await mark(temple, 'vehicle', b, phone, b.notice?.consentKey, 'Vehicle service booked', `${b.number}: ${b.serviceName} on ${b.day} for a ${b.vehicleClass}.${b.payAtCounter ? ' Pay at the counter when the service is done.' : ''}`);
      return { ...serviceView(b), replayed: r.replayed };
    },
    async status(code: string, body: Record<string, unknown>) {
      const action = 'amenity.public.status';
      const temple = await templeOf(code, action);
      const id = typeof body.booking === 'string' && uuidPattern.test(body.booking) ? body.booking : null;
      const [m] = id ? await store.find('publicAmenityBookings', { targetId: id }, 1) : [];
      const phone = phoneOf(body);
      if (!m || m.institution !== temple.id || !phonePattern.test(phone) || m.phoneKey !== dc.digest('amenity', phone)) return dc.publicRefuse(action, 'booking_not_found', 404, temple);
      await store.record(dc.publicEvent(action, 'allowed', temple, m.targetId, { number: m.number }));
      return m.kind === 'tonsure' ? apptView((await store.get('amenityAppointments', m.targetId))!) : serviceView((await store.get('amenityServiceBookings', m.targetId))!);
    },
  };
}
export type AmenityPrebooking = ReturnType<typeof makeAmenityPrebooking>;

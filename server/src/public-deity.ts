// Phase 8: the temple's public page for deity home booking. A devotee asks for a utsava deity to visit their house for one or more days.
//
// Only deities that passed the online-eligibility approval (administrator -> EO -> DC) and are not suspended are offered; the temple-wide online
// switch and the module gate apply (devotee-http.ts, deity-visits.ts). The booking runs through the same rules as the counter (rate, most days,
// one visit per deity per day, 180 days ahead). The page asks only for what the visit needs: name, mobile number (to reach the devotee and to
// find the booking again) and the house address (where the deity goes). Payment is at the temple: the days are held for DEITY_HOLD_HOURS and
// released by the sweep when nobody has paid by then; a counter payment keeps the booking. The devotee sees a booking only with its number and
// the same mobile number, and never an address.
import { randomUUID } from 'node:crypto';
import type { Operation } from './fund-core.ts';
import type { FundAccess } from './fund-core.ts';
import { PUBLIC_ACTOR, devoteeCore, phonePattern } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import { deityPaymentState } from './deity-visits.ts';
import type { DeityVisits } from './deity-visits.ts';
import { keyPattern } from './hospitality-core.ts';
import type { HospitalityStore } from './hospitality-store.ts';

export type PublicDeityOptions = DevoteeOptions & { deityVisits: DeityVisits };

export function makePublicDeity(store: HospitalityStore, access: FundAccess, options: PublicDeityOptions) {
  const dc = devoteeCore(store, access, options);
  const { deityVisits } = options;
  async function templeOf(code: string, action: string) {
    const temple = await dc.byCode(code);
    if (!temple) return dc.publicRefuse(action, 'temple_not_found', 404, null, undefined, { code: code.slice(0, 40) });
    if (options.production && !(await dc.templeSettings(temple.id)).productionReady) return dc.publicRefuse(action, 'devotee_rules_pending', 409, temple);
    return temple;
  }
  return {
    async info(code: string) {
      const temple = await dc.byCode(code);
      if (!temple) return null;
      const i = await deityVisits.publicInfo(temple, dc.clock());
      return { temple: { registryCode: temple.registryCode ?? code, name: temple.name }, ...i };
    },
    async book(code: string, body: Record<string, unknown>) {
      const action = 'ritual.deity.book.public';
      const temple = await templeOf(code, action);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '').replace(/^(\+91|0)/, '') : '';
      if (!requestKey) return dc.publicRefuse(action, 'request_key_required', 400, temple);
      if (!phonePattern.test(phone)) return dc.publicRefuse(action, 'invalid_devotee_phone', 400, temple);
      const op: Operation = { actor: { personId: PUBLIC_ACTOR, ...(temple.id.startsWith('syn-') ? { synthetic: true } : {}) } as Operation['actor'], at: dc.clock(), action, correlation: randomUUID() };
      const place = { id: temple.id, jurisdiction: temple.jurisdiction } as Parameters<DeityVisits['bookAs']>[2];
      // Never take payment, a priest or any other staff field from the public page.
      const r = await deityVisits.bookAs(op, temple, place, { deity: body.deity, from: body.from, to: body.to, name: body.name, phone, address: body.address, occasion: body.occasion, requestKey: 'web-' + requestKey }, true);
      const v = r.visit;
      return { id: v.id, number: v.number, status: v.status, paymentStatus: deityPaymentState(v), ...(v.payment ? {} : { amountDueMinor: v.amountMinor }), deity: v.deityName, from: v.from, to: v.to, days: v.days.length, amountMinor: v.amountMinor, ...(v.holdUntil ? { holdUntil: v.holdUntil } : {}), replayed: r.replayed };
    },
    async status(code: string, body: Record<string, unknown>) {
      const action = 'ritual.deity.status.public';
      const temple = await templeOf(code, action);
      const r = await deityVisits.publicStatus(temple, body.number, body.phone);
      if (!r) return dc.publicRefuse(action, 'booking_not_found', 404, temple);
      await store.record(dc.publicEvent(action, 'allowed', temple, undefined, { number: r.number }));
      return r;
    },
    sweep: () => deityVisits.sweepHolds(),
  };
}
export type PublicDeity = ReturnType<typeof makePublicDeity>;

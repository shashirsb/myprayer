// Shared synthetic world for the accommodation and prasada tests: the demo handler on a fixed clock (10:00 IST), signed-in personas per
// role and temple, module activation through the two-person Ministry decision, and setup helpers that go through the real endpoints.
import assert from 'node:assert/strict';
import { demoAccommodationSupervisor, demoApprover, demoLogin, demoModuleAdmin, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { addDays } from '../src/hospitality-core.ts';
import { istDay } from '../src/settlement.ts';
import { harness } from './demo-harness.ts';

export type T = 'a' | 'b';
// 2027-01-10 10:00 IST.
export const startAt = Date.parse('2027-01-10T04:30:00Z');
export async function hospitalityWorld(options: { env?: Record<string, string>; activate?: { accommodation?: T[]; prasada?: T[]; rituals?: T[]; sanitation?: T[]; governance?: T[]; festivals?: T[]; amenities?: T[]; heritage?: T[]; estate?: T[]; oversight?: T[]; tenders?: T[]; mantapa?: T[]; publications?: T[]; education?: T[]; goshala?: T[]; scholarships?: T[]; affiliates?: T[] }; startAt?: number } = {}) {
  const h = await harness({ startAt: options.startAt ?? startAt, ...(options.env ? { env: options.env } : {}) });
  const minute = () => h.advance(61_000);   // sign-in is throttled to 5 per login per minute
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const approverDist2 = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-2');
  const officer = { a: await h.signIn(demoLogin, 'executive-officer@temple-a'), b: await h.signIn(demoLogin, 'executive-officer@temple-b') };
  const desk = { a: await h.signIn(demoLogin, 'accommodation-worker@temple-a'), b: await h.signIn(demoLogin, 'accommodation-worker@temple-b') };
  minute();
  const rateApprover = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
  const selfRateApprover = await h.signIn(demoLogin, 'appointed-administrator@temple-a');   // the same person as the officer
  const supervisor = await h.signIn(demoAccommodationSupervisor, 'accommodation-supervisor@temple-a');
  const selfSupervisor = await h.signIn(demoLogin, 'accommodation-supervisor@temple-a');
  const kitchen = await h.signIn(demoLogin, 'kitchen-lead@temple-a');
  const server: Record<T, string> = { a: await h.signIn(demoLogin, 'meal-worker@temple-a'), b: '' };
  minute();
  server.b = await h.signIn(demoLogin, 'meal-worker@temple-b');
  const cashier = await h.signIn(demoLogin, 'cashier@temple-a');
  const housekeeper = await h.signIn(demoLogin, 'housekeeper@temple-a');
  const gate = await h.signIn(demoLogin, 'gate-verifier@temple-a');
  const auditor = await h.signIn(demoLogin, 'auditor@temple-a');
  minute();
  const ministryFinance = await h.signIn(demoLogin, 'ministry-finance-reviewer@state');
  const temple = (t: T) => 'syn-temple-' + t;
  const code = (t: T) => h.registryStore.temples.get(temple(t))!.registryCode;
  const today = istDay(h.clock());
  const day = (n: number) => addDays(today, n);
  const setModule = async (t: T, module: 'accommodation' | 'prasada' | 'rituals' | 'sanitation' | 'governance' | 'festivals' | 'amenities' | 'heritage' | 'tenders' | 'oversight' | 'estate' | 'mantapa' | 'publications' | 'education' | 'goshala' | 'scholarships' | 'affiliates', state: string) => {
    const proposed = await h.request('/v1/hospitality/module/propose', operator, { temple: temple(t), module, state, reason: 'Synthetic module change' });
    assert.equal(proposed.status, 201, proposed.text);
    const decided = await h.request('/v1/hospitality/module/decide', approver, { change: proposed.json().change.id, decision: 'approve', reason: 'Synthetic approval' });
    assert.equal(decided.status, 200, decided.text);
  };
  for (const t of options.activate?.accommodation ?? ['a', 'b']) await setModule(t, 'accommodation', 'active');
  for (const t of options.activate?.prasada ?? ['a', 'b']) await setModule(t, 'prasada', 'active');
  for (const t of options.activate?.rituals ?? []) await setModule(t, 'rituals', 'active');
  for (const t of options.activate?.sanitation ?? []) await setModule(t, 'sanitation', 'active');
  for (const t of options.activate?.governance ?? []) await setModule(t, 'governance', 'active');
  for (const t of options.activate?.festivals ?? []) await setModule(t, 'festivals', 'active');
  for (const t of options.activate?.oversight ?? []) await setModule(t, 'oversight', 'active');
  for (const t of options.activate?.tenders ?? []) await setModule(t, 'tenders', 'active');
  for (const t of options.activate?.heritage ?? []) await setModule(t, 'heritage', 'active');
  for (const t of options.activate?.amenities ?? []) await setModule(t, 'amenities', 'active');
  for (const t of options.activate?.estate ?? []) await setModule(t, 'estate', 'active');
  for (const m of ['mantapa', 'publications', 'education', 'goshala', 'scholarships', 'affiliates'] as const) for (const t of options.activate?.[m] ?? []) await setModule(t, m, 'active');
  let k = 0;
  const next = (prefix: string) => prefix + '-key-' + String(++k).padStart(6, '0');
  const ok = async (reply: Promise<{ status: number; text: string; json: () => Record<string, any> }>, status = 201) => {
    const r = await reply;
    assert.equal(r.status, status, r.text);
    return r.json();
  };
  const proposeRate = (t: T, module: string, target: string, amount: string, effectiveFrom = today) =>
    h.request('/v1/hospitality/rates', officer[t], { module, target, amount, effectiveFrom, reason: 'Synthetic rate' });
  const approveRate = (t: T, rate: string) => h.request('/v1/hospitality/rates/decide', rateApprover[t], { rate, decision: 'approve', reason: 'Synthetic approval' });
  // A facility with a paid room type (2 rooms, 3 guests, ₹500 per night approved from today) and a free one (1 room, 4 guests).
  const rooms = async (t: T, units = 2) => {
    const facility = (await ok(h.request('/v1/accommodation/facilities', officer[t], { code: 'GH-' + (++k), name: 'Synthetic guest house' + (k > 2 ? ' ' + k : ''), location: 'North street' }))).facility;
    const paid = (await ok(h.request('/v1/accommodation/room-types', officer[t], { facility: facility.id, code: 'DBL-' + (++k), name: 'Double room', units, maxGuests: 3, charge: 'paid' }))).roomType;
    const free = (await ok(h.request('/v1/accommodation/room-types', officer[t], { facility: facility.id, code: 'DORM-' + (++k), name: 'Pilgrim dormitory', units: 1, maxGuests: 4, charge: 'free' }))).roomType;
    const rate = (await ok(proposeRate(t, 'accommodation', paid.id, '500'))).rate;
    await ok(approveRate(t, rate.id), 200);
    return { facility, paid, free, rate };
  };
  const book = (t: T, roomType: string, fields: Record<string, unknown> = {}, who = desk[t]) => h.request('/v1/accommodation/bookings', who, {
    requestKey: next('acm'), roomType, checkIn: today, checkOut: day(1), rooms: 1, guests: 2, guest: { name: 'Synthetic Pilgrim Rao', phone: '9000012345' },
    payment: { mode: 'cash' }, ...fields });
  // A free offering (limit 5) and a paid one (limit 10, ₹25 approved from today), each with a slot today 06:00–22:00 (capacity 10).
  // Phase 6: a produced batch is served only after someone other than its cook releases it (the officer ticks every check).
  let verifierSession = '';
  // A second person who holds slot.configure (the module's administrator seat at temple A): verifies and decides, never the cook.
  const verifier = async () => { if (!verifierSession) {
    const place = { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1' };
    const a = { ...assignmentFor('module-supervisor', place, h.clock().getTime(), true), id: 'module-supervisor@verifier' };
    h.accounts.get(demoModuleAdmin)!.assignments.push(a); minute();
    verifierSession = await h.signIn(demoModuleAdmin, a.id); } return verifierSession; };
  // Put one paid item online: the EO asks (own ask), the District Commissioner's approver decides.
  let onlineSeq = 0;
  const onlineMeal = async (offering: string, enable = true) => {
    const ask = await ok(h.request('/v1/accommodation/governance/propose', officer.a, { kind: 'online_meal', offering, enable, reason: 'Devotees want to buy this item online', requestKey: 'meal-online-' + (++onlineSeq) + '-' + Date.now() }), 201);
    return ok(h.request('/v1/accommodation/governance/decide', approver, { change: ask.change.id, decision: 'approve', reason: 'Approved for online sale' }), 200);
  };
  const release = async (batch: { id: string }, who?: string, extra: Record<string, unknown> = {}) => ok(h.request('/v1/kitchen/quality', who ?? await verifier(), { batch: batch.id, action: 'release', checks: { 0: 'on', 1: 'on', 2: 'on' }, lab: 'not_required', ...extra }), 200);
  const kitchenSetup = async (t: T = 'a', capacity = 10) => {
    const free = (await ok(h.request('/v1/prasada/offerings', officer[t], { code: 'ANNA-' + (++k), name: 'Anna dana lunch', kind: 'meal', unit: 'plate', charge: 'free', perReservationLimit: 5 }))).offering;
    const paid = (await ok(h.request('/v1/prasada/offerings', officer[t], { code: 'LADDU-' + (++k), name: 'Laddu prasada', kind: 'prasada', unit: 'packet', charge: 'paid', perReservationLimit: 10 }))).offering;
    const rate = (await ok(proposeRate(t, 'prasada', paid.id, '25'))).rate;
    await ok(approveRate(t, rate.id), 200);
    const freeSlot = (await ok(h.request('/v1/prasada/slots', officer[t], { offering: free.id, date: today, start: '06:00', end: '22:00', capacity }))).slot;
    const paidSlot = (await ok(h.request('/v1/prasada/slots', officer[t], { offering: paid.id, date: today, start: '06:00', end: '22:00', capacity }))).slot;
    return { free, paid, rate, freeSlot, paidSlot };
  };
  const issue = (slot: string, quantity: number, fields: Record<string, unknown> = {}, who = server.a) => h.request('/v1/prasada/coupons', who, { requestKey: next('prs'), slot, quantity, ...fields });
  const fulfil = (coupon: string, quantity?: number, fields: Record<string, unknown> = {}, who = server.a) =>
    h.request('/v1/prasada/fulfil', who, { coupon, requestKey: next('srv'), ...(quantity === undefined ? {} : { quantity }), ...fields });
  const hospitalityEvents = async () => (await h.events()).filter(e => /^(accommodation|prasada|hospitality)\./.test(e.action));
  return { h, minute, operator, approver, approverDist2, officer, desk, rateApprover, selfRateApprover, supervisor, selfSupervisor, kitchen, server, cashier, housekeeper, gate, auditor,
    ministryFinance, temple, code, today, day, setModule, next, ok, proposeRate, approveRate, rooms, book, kitchenSetup, issue, fulfil, hospitalityEvents, release, verifier, onlineMeal };
}

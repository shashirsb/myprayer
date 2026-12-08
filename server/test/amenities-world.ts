// Shared world for the Pilgrim Amenities tests (module 14): the hospitality world with the amenities module active at temples A and B, signed-in
// personas and point helpers. Clock: Sunday 2027-01-10 10:00 IST.
//   officer     demo-operator, executive officer (slot.configure: points, fee proposals, services, route drafts)
//   approver    demo-tariff-approver (appointed-administrator: tariff.approve fees, policy.approve disposal, services, routes)
//   attendant   demo-amenity-attendant (cashier at syn-amenity-01; the same person also at syn-amenity-02)
//   attendant2  demo-second-attendant (cashier at syn-amenity-01)          parking  demo-parking-attendant (cashier at syn-parking-01)
//   supervisor  demo-amenity-supervisor (module-supervisor)                barber   demo-barber, barber2 demo-second-barber (ritual-worker)
import { amenityStations, demoAmenityAttendant, demoAmenitySupervisor, demoApprover, demoBarber, demoLogin, demoParkingAttendant, demoRegistryApprover, demoRegistryOperator, demoSecondAttendant, demoSecondBarber } from '../dev/demo.ts';
import { addDays, istInstant } from '../src/hospitality-core.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import type { T } from './hospitality-world.ts';

export type Point = { id: string; code: string; number: string; kind: string; version: number; status: string; capacity: number; occupancy: number; station: string; classes?: Record<string, number>; barbers?: Record<string, string[]> };
export async function amenitiesWorld(options: { activate?: T[] } = {}) {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], amenities: options.activate ?? ['a', 'b'] } });
  const h = w.h, ok = w.ok;
  type Both = { a: string; b: string };
  const p = {} as { officer: Both; approver: Both; self: string; attendant: Both; attendantB2: string; attendant2: Both; parking: Both; supervisor: Both; barber: Both; barber2: Both; auditor: string; cashier: string;
    ministry1: string; ministry2: string; state: string; ruleDecider: string; operator: string; regApprover: string };
  const signAll = async () => {
    w.minute();
    p.officer = w.officer = { a: await h.signIn(demoLogin, 'executive-officer@temple-a'), b: await h.signIn(demoLogin, 'executive-officer@temple-b') };
    p.approver = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
    p.self = await h.signIn(demoLogin, 'appointed-administrator@temple-a');
    w.minute();
    p.attendant = { a: await h.signIn(demoAmenityAttendant, 'cashier@temple-a'), b: await h.signIn(demoAmenityAttendant, 'cashier@temple-b') };
    p.attendantB2 = await h.signIn(demoAmenityAttendant, 'cashier@temple-a@amenity-02');
    p.attendant2 = { a: await h.signIn(demoSecondAttendant, 'cashier@temple-a'), b: await h.signIn(demoSecondAttendant, 'cashier@temple-b') };
    w.minute();
    p.parking = { a: await h.signIn(demoParkingAttendant, 'cashier@temple-a'), b: await h.signIn(demoParkingAttendant, 'cashier@temple-b') };
    p.supervisor = { a: await h.signIn(demoAmenitySupervisor, 'module-supervisor@temple-a'), b: await h.signIn(demoAmenitySupervisor, 'module-supervisor@temple-b') };
    w.minute();
    p.barber = { a: await h.signIn(demoBarber, 'ritual-worker@temple-a'), b: await h.signIn(demoBarber, 'ritual-worker@temple-b') };
    p.barber2 = { a: await h.signIn(demoSecondBarber, 'ritual-worker@temple-a'), b: await h.signIn(demoSecondBarber, 'ritual-worker@temple-b') };
    p.auditor = await h.signIn(demoLogin, 'auditor@temple-a');
    w.minute();
    p.cashier = await h.signIn(demoLogin, 'cashier@temple-a');   // a ticket counter cashier (syn-counter-01): no amenity station
    p.ministry1 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
    p.ministry2 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2');
    p.state = await h.signIn(demoLogin, 'state-oversight-reader@state');
    w.minute();
    p.ruleDecider = await h.signIn(demoLogin, 'registry-approver@state');
    p.operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
    p.regApprover = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
    w.minute();
  };
  await signAll();
  const jump = async (ms: number) => { h.advance(ms); h.resetSessions(); w.minute(); await signAll(); };
  const at = async (dayText: string, hhmm: string) => jump(istInstant(dayText, hhmm).getTime() - h.clock().getTime());
  const day = (n: number) => addDays(w.today, n);
  const req = (path: string, who: string, body?: Record<string, unknown>) => h.request(path, who, body);
  let n = 0;
  // A point registered by the officer (closed), then opened by the supervisor. Defaults: footwear stand at amenity station 01, 06:00–22:00.
  const point = async (fields: Record<string, unknown> = {}, t: T = 'a', open = true) => {
    const kind = (fields.kind as string) ?? 'footwear';
    const created = (await ok(req('/v1/amenities/points', p.officer[t], { requestKey: w.next('amp'), code: kind.slice(0, 2).toUpperCase() + (++n), kind, name: 'Synthetic ' + kind + ' point', location: 'East gate',
      station: amenityStations.counter, capacity: 3, opens: '06:00', closes: '22:00', reason: 'Synthetic registration', ...fields }))).point as Point;
    if (!open) return created;
    return (await ok(req('/v1/amenities/points/status', p.supervisor[t], { point: created.id, status: 'open', reason: 'Synthetic opening' }), 200)).point as Point;
  };
  // A fee proposed by the officer and approved by a different person (tariff approval power).
  const fee = async (pt: Point, unit: string, amount: string, t: T = 'a') => {
    await ok(req('/v1/amenities/fees', p.officer[t], { point: pt.id, unit, amount, reason: 'Synthetic fee' }), 200);
    return (await ok(req('/v1/amenities/fees/decide', p.approver[t], { point: pt.id, decision: 'approve', note: 'Synthetic approval' }), 200)).point as Point;
  };
  const charge = (pt: Point, who: string) => req('/v1/amenities/custody', who, { point: pt.id });
  type Deposit = { id: string; token: string; number: string; status: string; rack: number; pointId: string; items: number; locked?: boolean };
  const deposit = (pt: Point, who = p.attendant.a, fields: Record<string, unknown> = {}) => req('/v1/amenities/deposits', who, { point: pt.id, requestKey: w.next('adp'), items: 2, description: 'Two pairs of sandals', ...fields });
  const deposited = async (pt: Point, who = p.attendant.a, fields: Record<string, unknown> = {}) => { const r = await ok(deposit(pt, who, fields)); return { deposit: r.deposit as Deposit, checkCode: r.checkCode as string }; };
  const reclaim = (token: string, checkCode: string, who = p.attendant.a, fields: Record<string, unknown> = {}) => req('/v1/amenities/deposits/return', who, { token, checkCode, ...fields });
  const view = async (pt: Point, who = p.officer.a, q = '') => ok(req('/v1/amenities/point?id=' + pt.id + q, who), 200);
  // A rule version through the approval workflow, recorded by synthetic accounts as a labelled synthetic fixture.
  const rule = async (id: string, parameters: Record<string, unknown> = {}, jurisdiction = 'syn-dist-1') => {
    const v = (await ok(req('/v1/hospitality/rules/propose', p.operator, { rule: id, jurisdiction, text: 'Synthetic fixture text for ' + id + ' (local verification only).', parameters, reason: 'Synthetic fixture' }))).version;
    await ok(req('/v1/hospitality/rules/review', p.regApprover, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
    return (await ok(req('/v1/hospitality/rules/decide', p.ruleDecider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + id, orderDate: w.today,
      authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }), 200)).version;
  };
  const events = async () => (await h.events()).filter(e => e.action.startsWith('amenity.'));
  return { w, h, ok, p, jump, at, day, req, point, fee, charge, deposit, deposited, reclaim, view, rule, events, signAll };
}
export type AmenitiesWorld = Awaited<ReturnType<typeof amenitiesWorld>>;

// Shared world for the Festival Control tests (module 13): the hospitality world with the festivals module active at temples A and B (prasada at A
// for the meal plan, sanitation at A and B for the sanitation coordination), signed-in personas and plan helpers. Clock: Sunday 2027-01-10 10:00 IST.
//   officer     demo-operator, executive officer (slot.configure: plans)            approver   demo-tariff-approver (policy.approve; appointed-administrator)
//   control     demo-festival-control (module-supervisor: the control room)         marshal    demo-marshal, second demo-second-marshal (crowd-worker)
//   volunteer   demo-volunteer, second demo-second-volunteer (volunteer)
import { demoApprover, demoFestivalControl, demoLogin, demoMarshal, demoRegistryApprover, demoRegistryOperator, demoSecondMarshal, demoSecondVolunteer, demoVolunteer } from '../dev/demo.ts';
import { addDays, istInstant } from '../src/hospitality-core.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import type { T } from './hospitality-world.ts';

const DAY = 86_400_000;
export async function festivalWorld(options: { activate?: { sanitation?: T[]; festivals?: T[] } } = {}) {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: ['a'], sanitation: options.activate?.sanitation ?? [], festivals: options.activate?.festivals ?? ['a', 'b'] } });
  const h = w.h;
  const ok = w.ok;
  type Both = { a: string; b: string };
  const p = {} as { officer: Both; approver: Both; control: Both; marshal: Both; marshal2: Both; volunteer: Both; volunteer2: Both; self: string; ministry1: string; ministry2: string; state: string; ruleDecider: string; operator: string; regApprover: string };
  const signAll = async () => {
    w.minute();
    p.officer = w.officer = { a: await h.signIn(demoLogin, 'executive-officer@temple-a'), b: await h.signIn(demoLogin, 'executive-officer@temple-b') };
    p.approver = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
    p.self = await h.signIn(demoLogin, 'appointed-administrator@temple-a');
    p.control = { a: await h.signIn(demoFestivalControl, 'module-supervisor@temple-a'), b: await h.signIn(demoFestivalControl, 'module-supervisor@temple-b') };
    w.minute();
    p.marshal = { a: await h.signIn(demoMarshal, 'crowd-worker@temple-a'), b: await h.signIn(demoMarshal, 'crowd-worker@temple-b') };
    p.marshal2 = { a: await h.signIn(demoSecondMarshal, 'crowd-worker@temple-a'), b: await h.signIn(demoSecondMarshal, 'crowd-worker@temple-b') };
    p.volunteer = { a: await h.signIn(demoVolunteer, 'volunteer@temple-a'), b: await h.signIn(demoVolunteer, 'volunteer@temple-b') };
    p.volunteer2 = { a: await h.signIn(demoSecondVolunteer, 'volunteer@temple-a'), b: '' };
    w.minute();
    p.ministry1 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
    p.ministry2 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2');
    p.state = await h.signIn(demoLogin, 'state-oversight-reader@state');
    p.ruleDecider = await h.signIn(demoLogin, 'registry-approver@state');
    p.operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
    p.regApprover = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
    w.minute();
  };
  await signAll();
  // Move the clock and sign in again (sessions expire like real ones).
  const jump = async (ms: number) => { h.advance(ms); h.resetSessions(); w.minute(); await signAll(); };
  const minutes = (n: number) => h.advance(n * 60_000);
  // Move to an IST wall-clock time of a day (signing in again).
  const at = async (dayText: string, hhmm: string) => jump(istInstant(dayText, hhmm).getTime() - h.clock().getTime());
  const day = (n: number) => addDays(w.today, n);
  const req = (path: string, who: string, body?: Record<string, unknown>) => h.request(path, who, body);
  const items: Record<string, Record<string, unknown>[]> = {
    zones: [{ code: 'GATE1', name: 'East gate', kind: 'gate', capacity: 600 }, { code: 'HALL1', name: 'Utsava mantapa', kind: 'hall', capacity: 400, accessible: 'true' }, { code: 'Q1', name: 'Darshan queue', kind: 'queue', capacity: 1000 }],
    contacts: [{ desk: 'Control room', name: 'Control room officer', phone: '9000010001', hours: '24 hours' }, { desk: 'Medical aid', name: 'First-aid post', phone: '9000010002', hours: '06:00-22:00' }],
    routes: [{ code: 'RT1', name: 'Step-free route', from: 'East gate', to: 'Sanctum', stepFree: 'true', wheelchairs: 4, assistancePoint: 'Help desk at East gate' }],
    shuttles: [{ code: 'SH1', name: 'Parking shuttle', stops: 'Parking\nEast gate', departures: '07:00\n09:00\n11:00', capacity: 20, accessible: 'true' }],
    counters: [{ code: 'CTR1', name: 'Extra ticket counter', kind: 'ticket', location: 'East gate', from: '06:00', to: '20:00' }],
  };
  const amend = (section: string, fields: Record<string, unknown>, festival: { id: string; version: number }, who = p.officer.a) =>
    req('/v1/festival/plans/amend', who, { festival: festival.id, section, version: festival.version, ...fields });
  // A plan of temple A (default): created, every section filled; the version is returned fresh from the detail read. `start` is days from today.
  const create = async (fields: Record<string, unknown> = {}, who = p.officer.a) => (await ok(req('/v1/festival/plans', who, { requestKey: w.next('fes'), code: 'FES-' + w.next('c').slice(-4), name: 'Synthetic Rathotsava',
    startDay: day(4), endDay: day(5), reason: 'Synthetic annual festival', ...fields }))).festival as Festival;
  type Festival = { id: string; code: string; version: number; status: string; startDay: string; endDay: string; number: string; zones: { code: string }[]; processions: { id: string; name: string }[] };
  const detail = async (id: string, who = p.officer.a) => (await ok(req('/v1/festival/detail?id=' + id, who), 200));
  const fill = async (f: Festival, who = p.officer.a, skip: string[] = []) => {
    let cur = f;
    for (const [section, list] of Object.entries(items)) for (const item of list) {
      if (skip.includes(section)) continue;
      cur = (await ok(amend(section, item, cur, who), 200)).festival;
    }
    return cur;
  };
  const gates = async (f: Festival, perHour = 1000, who = p.officer.a) => {
    let cur = f;
    for (const d of [f.startDay, f.endDay]) cur = (await ok(amend('gates', { zone: 'GATE1', day: d, perHour }, cur, who), 200)).festival;
    return cur;
  };
  const procession = async (f: Festival, fields: Record<string, unknown> = {}, who = p.officer.a) => (await ok(amend('processions', { day: f.startDay, name: 'Ratha yatra', start: '16:00', end: '19:00',
    route: 'East gate\nCar street\nTemple', diversion: 'East gate\nService lane\nTemple', marshal: 'demo-marshal', ...fields }, f, who), 200)).festival as Festival;
  // Complete plan, submitted and approved by a different person.
  const approved = async (fields: Record<string, unknown> = {}, t: 'a' | 'b' = 'a') => {
    const who = p.officer[t];
    let f = await create(fields, who);
    f = await fill(f, who);
    f = await gates(f, 1000, who);
    f = await procession(f, {}, who);
    await ok(req('/v1/festival/plans/submit', who, { festival: f.id, version: f.version }), 200);
    await ok(req('/v1/festival/plans/decide', p.approver[t], { festival: f.id, decision: 'approve', note: 'Synthetic approval' }), 200);
    return (await detail(f.id, who)).festival as Festival;
  };
  const goLive = async (f: Festival, t: 'a' | 'b' = 'a') => { await ok(req('/v1/festival/plans/live', p.control[t], { festival: f.id }), 200); return (await detail(f.id, p.officer[t])).festival as Festival; };
  // Approved, then the clock is at 10:00 of the day before the first day, signed in again; the festival is live.
  const live = async (fields: Record<string, unknown> = {}, t: 'a' | 'b' = 'a') => {
    const f = await approved(fields, t);
    await jump(3 * DAY);
    return goLive(f, t);
  };
  // One festival at each temple, both live.
  const both = async () => {
    const a = await approved({ code: 'FES-A' }, 'a'), b = await approved({ code: 'FES-B' }, 'b');
    await jump(3 * DAY);
    return { a: await goLive(a, 'a'), b: await goLive(b, 'b') };
  };
  const shift = async (f: Festival, fields: Record<string, unknown> = {}, who = p.control.a) => (await ok(req('/v1/festival/shifts', who, { festival: f.id, requestKey: w.next('shf'), day: f.startDay, start: '07:00', end: '12:00',
    postKind: 'zone', postRef: 'GATE1', staffKind: 'crowd-worker', headcount: 2, ...fields }))).shift as { id: string; number: string; assignees: { personId: string }[] };
  const assign = (s: { id: string }, person: string, who = p.control.a) => req('/v1/festival/shifts/assign', who, { shift: s.id, person });
  const count = (f: Festival, zone: string, n: number, who = p.marshal.a, extra: Record<string, unknown> = {}) => req('/v1/festival/counts', who, { festival: f.id, requestKey: w.next('cnt'), zone, count: n, ...extra });
  // A rule version through the approval workflow: proposed by Ministry, reviewed by a different person, recorded by a third as a labelled synthetic fixture.
  const rule = async (id: string, parameters: Record<string, unknown> = {}, jurisdiction = 'syn-dist-1') => {
    const v = (await ok(req('/v1/hospitality/rules/propose', p.operator, { rule: id, jurisdiction, text: 'Synthetic fixture text for ' + id + ' (local verification only).', parameters, reason: 'Synthetic fixture' }))).version;
    await ok(req('/v1/hospitality/rules/review', p.regApprover, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
    return (await ok(req('/v1/hospitality/rules/decide', p.ruleDecider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + id, orderDate: w.today,
      authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }), 200)).version;
  };
  const events = async () => (await h.events()).filter(e => e.action.startsWith('festival.'));
  return { w, h, ok, p, jump, at, minutes, day, req, items, amend, create, detail, fill, gates, procession, rule, approved, goLive, live, both, shift, assign, count, events, signAll };
}
export type FestivalWorld = Awaited<ReturnType<typeof festivalWorld>>;

// Shared world for the Institutional Extensions tests (module 19): the hospitality world with the six capabilities active at temple A (and, by option,
// at temple B), signed-in personas and record helpers. Money fields in request bodies are rupees.
//   officer     demo-operator (executive-officer: slot.configure)      approver    demo-approver (appointed-administrator: policy.approve, authority limit)
//   supervisor  demo-institution-supervisor (module-supervisor)        teacher     demo-priest (ritual-worker)        accountant  demo-sanitation-accountant
//   helpdesk    demo-helpdesk (helpdesk-operator)
import { demoApprover, demoHelpdesk, demoInstitutionSupervisor, demoLogin, demoPriest, demoRegistryApprover, demoRegistryOperator, demoSanitationAccountant, demoSecondPriest } from '../dev/demo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import type { T } from './hospitality-world.ts';

const all = ['mantapa', 'publications', 'education', 'goshala', 'scholarships', 'affiliates'] as const;
export async function institutionalWorld(options: { activate?: Partial<Record<typeof all[number], T[]>>; env?: Record<string, string> } = {}) {
  const activate: Record<string, T[]> = {};
  for (const m of all) activate[m] = options.activate?.[m] ?? ['a'];
  const w = await hospitalityWorld({ ...(options.env ? { env: options.env } : {}), activate: { accommodation: [], prasada: [], ...activate } });
  const h = w.h, ok = w.ok;
  type Both = { a: string; b: string };
  const p = {} as { officer: Both; approver: Both; supervisor: Both; teacher: Both; teacher2: Both; accountant: Both; helpdesk: Both; ministry1: string; ministry2: string; state: string; ruleDecider: string; operator: string; regApprover: string };
  const signAll = async () => {
    w.minute();
    p.officer = { a: await h.signIn(demoLogin, 'executive-officer@temple-a'), b: await h.signIn(demoLogin, 'executive-officer@temple-b') };
    p.approver = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
    p.supervisor = { a: await h.signIn(demoInstitutionSupervisor, 'module-supervisor@temple-a'), b: await h.signIn(demoInstitutionSupervisor, 'module-supervisor@temple-b') };
    w.minute();
    p.teacher = { a: await h.signIn(demoPriest, 'ritual-worker@temple-a'), b: await h.signIn(demoPriest, 'ritual-worker@temple-b') };
    p.teacher2 = { a: await h.signIn(demoSecondPriest, 'ritual-worker@temple-a'), b: '' };
    p.accountant = { a: await h.signIn(demoSanitationAccountant, 'accountant@temple-a'), b: await h.signIn(demoSanitationAccountant, 'accountant@temple-b') };
    p.helpdesk = { a: await h.signIn(demoHelpdesk, 'helpdesk-operator@temple-a'), b: await h.signIn(demoHelpdesk, 'helpdesk-operator@temple-b') };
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
  const jump = async (ms: number) => { h.advance(ms); h.resetSessions(); w.minute(); await signAll(); };
  const day = (n: number) => addDays(w.today, n);
  const req = (path: string, who: string, body?: Record<string, unknown>) => h.request(path, who, body);
  const key = (prefix = 'in') => w.next(prefix);
  // A hall proposed by the officer and activated by the approver.
  const hall = async (fields: Record<string, unknown> = {}, t: 'a' | 'b' = 'a') => {
    const proposed = (await ok(req('/v1/institutional/halls', p.officer[t], { requestKey: key('hal'), code: 'H' + key('c').slice(-4).toUpperCase(), name: 'Synthetic Kalyana Mantapa', capacity: 400, tariff: 20000, ...fields }))).hall;
    return (await ok(req('/v1/institutional/halls/decide', p.approver[t], { hall: proposed.id, decision: 'approve', reason: 'Synthetic approval' }), 200)).hall as Hall;
  };
  type Hall = { id: string; code: string; version: number; status: string; tariffMinor: number };
  const book = (hallDoc: { id: string }, fields: Record<string, unknown> = {}, who = p.officer.a) => req('/v1/institutional/programmes', who, { hall: hallDoc.id, requestKey: key('prg'), kind: 'marriage', day: day(10), start: '09:00', end: '13:00',
    title: 'Synthetic wedding', organiserName: 'Synthetic Organiser', organiserPhone: '9000012345', guests: 120, ...fields });
  const booked = async (hallDoc: { id: string }, fields: Record<string, unknown> = {}, who = p.officer.a) => (await ok(book(hallDoc, fields, who))).programme as { id: string; number: string; status: string; version: number };
  const events = async (prefix = 'institutional.') => (await h.events()).filter(e => e.action.startsWith(prefix));
  // A rule version through the approval workflow as a labelled synthetic fixture.
  const rule = async (id: string, parameters: Record<string, unknown> = {}, jurisdiction = 'syn-dist-1') => {
    const v = (await ok(req('/v1/hospitality/rules/propose', p.operator, { rule: id, jurisdiction, text: 'Synthetic fixture text for ' + id + ' (local verification only).', parameters, reason: 'Synthetic fixture' }))).version;
    await ok(req('/v1/hospitality/rules/review', p.regApprover, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
    return (await ok(req('/v1/hospitality/rules/decide', p.ruleDecider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + id, orderDate: w.today,
      authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }), 200)).version;
  };
  return { w, h, ok, p, jump, day, req, key, hall, book, booked, events, rule, signAll };
}
export type InstitutionalWorld = Awaited<ReturnType<typeof institutionalWorld>>;

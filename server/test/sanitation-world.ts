// Shared world for the cleanliness and sanitation tests (module 12): the hospitality world (accommodation active at A for the room-hold checks)
// with the sanitation module active at temples A and B, signed-in personas and helpers. Clock: Sunday 2027-01-10 10:00 IST.
//   officer      demo-operator, executive officer (areas, checklist drafts)       approver   demo-tariff-approver (policy.approve)
//   supervisor   demo-sanitation-supervisor (module-supervisor: schedule, reinspect, reopen)
//   inspector    demo-sanitation-inspector (module-supervisor)                     cleaner    demo-cleaner, second demo-second-cleaner (housekeeper)
import { demoApprover, demoCleaner, demoModuleAdmin, demoLogin, demoMaintenanceSupervisor, demoSanitationInspector, demoSanitationSupervisor, demoSecondCleaner, demoWorksCertifier } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { syntheticPhoto } from '../dev/sanitation-demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';

type T = 'a' | 'b';
export async function sanitationWorld() {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [], sanitation: ['a', 'b'] } });
  const h = w.h;
  w.minute();
  const officer = w.officer;
  // The sanitation administrator drafts what must wait for an approver; the Executive Officer's own drafts are approved at once (Shashi, 2026-12-20).
  const draftSeat = (login: string, x: T) => { const a = { ...assignmentFor('sanitation-administrator', { institution: w.temple(x), jurisdiction: 'syn-dist-1' }, h.clock().getTime(), true, true), id: 'sanitation-administrator@draft-' + x }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  const drafter = { a: await h.signIn(demoModuleAdmin, draftSeat(demoModuleAdmin, 'a')), b: await h.signIn(demoModuleAdmin, draftSeat(demoModuleAdmin, 'b')) };
  // The drafter who is also an approver (the same-person rule): the sanitation administrator given the approving seat too.
  const approvingSeat = (() => { const a = { ...assignmentFor('appointed-administrator', { institution: w.temple('a'), jurisdiction: 'syn-dist-1' }, h.clock().getTime()), id: 'appointed-administrator@draft-a' }; h.accounts.get(demoModuleAdmin)!.assignments.push(a); return a.id; })();
  const selfDrafter = drafter, selfDraftApprover = await h.signIn(demoModuleAdmin, approvingSeat);
  const approver = w.rateApprover;                                                     // appointed-administrator at A and B (another person)
  const selfApprover = w.selfRateApprover;                                             // demo-operator as appointed-administrator (the drafter)
  const supervisor = { a: await h.signIn(demoSanitationSupervisor, 'sanitation-supervisor@temple-a'), b: await h.signIn(demoSanitationSupervisor, 'sanitation-supervisor@temple-b') };
  const inspector = { a: await h.signIn(demoSanitationInspector, 'sanitation-supervisor@temple-a'), b: await h.signIn(demoSanitationInspector, 'sanitation-supervisor@temple-b') };
  w.minute();
  const cleaner = { a: await h.signIn(demoCleaner, 'cleaning-attendant@temple-a'), b: await h.signIn(demoCleaner, 'cleaning-attendant@temple-b') };
  const second = { a: await h.signIn(demoSecondCleaner, 'cleaning-attendant@temple-a'), b: await h.signIn(demoSecondCleaner, 'cleaning-attendant@temple-b') };
  const maintenance = await h.signIn(demoMaintenanceSupervisor, 'maintenance-supervisor@temple-a');
  w.minute();
  const worker = await h.signIn(demoLogin, 'maintenance-worker@temple-a');
  const certifier = await h.signIn(demoWorksCertifier, 'works-certifier@temple-a');
  const clerk = await h.signIn('demo-asset-custodian', 'asset-custodian@temple-a');
  const ministry1 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
  const ministry2 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2');
  w.minute();
  const state = await h.signIn(demoLogin, 'state-oversight-reader@state');
  const ruleDecider = await h.signIn(demoLogin, 'registry-approver@state');
  const accSupervisor = inspector.a;                                                   // Phase 10: the accommodation supervisor no longer inspects sanitation; this is a second sanitation supervisor
  const t = (x: T) => w.temple(x);
  const ok = w.ok;
  const minutes = (n: number) => h.advance(n * 60_000);
  const choices = async (who = supervisor.a) => (await ok(h.request('/v1/sanitation/choices', who), 200)) as { cleaners: { personId: string; assignmentId: string }[]; crew: { personId: string; assignmentId: string }[]; owners: { personId: string; assignmentId: string; role: string }[] };
  const pick = async (person: string, who = supervisor.a, list: 'cleaners' | 'owners' = 'cleaners', role?: string) => {
    const c = (await choices(who))[list].find(x => x.personId === person && (!role || ('role' in x && x.role === role)))!;
    return c.personId + '|' + c.assignmentId;
  };
  // Checklist drafted by the officer and approved by the appointed administrator.
  const checklist = async (x: T = 'a', code = 'TOILET', items = 'Floors dry and clean; photo\nSoap and water available; critical\nTaps and flush working\nWaste bins emptied') => {
    const c = (await ok(h.request('/v1/sanitation/checklists', drafter[x], { requestKey: w.next('chk'), code, title: 'Synthetic checklist ' + code, items, reason: 'Synthetic first version' }))).checklist;
    return (await ok(h.request('/v1/sanitation/checklists/decide', approver[x], { checklist: c.id, decision: 'approve', note: 'Synthetic approval' }), 200)).checklist;
  };
  const area = async (x: T = 'a', fields: Record<string, unknown> = {}) => (await ok(h.request('/v1/sanitation/areas', officer[x], { requestKey: w.next('area'),
    code: 'AREA-' + w.next('c').slice(-4), name: 'Synthetic toilet block', category: 'toilets', location: 'North gate', checklistCode: 'TOILET', ...fields }))).area;
  const schedule = (areaId: string, fields: Record<string, unknown> = {}, who = supervisor.a) => h.request('/v1/sanitation/rounds', who, { requestKey: w.next('sch'), area: areaId,
    repeat: 'once', date: w.today, times: '10:30', dueMinutes: '60', ...fields });
  const once = async (areaId: string, fields: Record<string, unknown> = {}, who = supervisor.a) => (await ok(schedule(areaId, fields, who))).rounds[0];
  const photo = (q: Record<string, string>, who: string, seed = 1) => h.raw('/v1/sanitation/evidence?' + new URLSearchParams(q).toString(), who, syntheticPhoto(seed));
  const submitBody = (round: { id: string; items: { ref: string }[] }, notDone: Record<string, string> = {}, extra: Record<string, unknown> = {}) => {
    const body: Record<string, unknown> = { round: round.id, requestKey: w.next('sub'), ...extra };
    for (const i of round.items) { if (notDone[i.ref]) body['itemNote.' + i.ref] = notDone[i.ref]; else body['done.' + i.ref] = 'yes'; }
    return body;
  };
  const submit = (round: { id: string; items: { ref: string }[] }, who = cleaner.a, notDone: Record<string, string> = {}, extra: Record<string, unknown> = {}) =>
    h.request('/v1/sanitation/rounds/submit', who, submitBody(round, notDone, extra));
  // Record with the photos the checklist asks for.
  const record = async (round: { id: string; items: { ref: string; photo: boolean }[] }, who = cleaner.a) => {
    for (const i of round.items.filter(x => x.photo)) await ok(photo({ purpose: 'completion', round: round.id, item: i.ref }, who, 3));
    return (await ok(submit(round, who), 200)).round;
  };
  const inspectBody = (round: { id: string; items: { ref: string }[] }, fails: Record<string, Record<string, string>> = {}, extra: Record<string, unknown> = {}) => {
    const body: Record<string, unknown> = { round: round.id, requestKey: w.next('ins'), ...extra };
    for (const i of round.items) {
      body['result.' + i.ref] = fails[i.ref] ? 'fail' : 'pass';
      for (const [key, value] of Object.entries(fails[i.ref] ?? {})) body[key + '.' + i.ref] = value;
    }
    return body;
  };
  const inspect = (round: { id: string; items: { ref: string }[] }, fails: Record<string, Record<string, string>> = {}, who = inspector.a, extra: Record<string, unknown> = {}) =>
    h.request('/v1/sanitation/rounds/inspect', who, inspectBody(round, fails, extra));
  const reinspect = (round: { id: string }, results: Record<string, string>, who = supervisor.a, extra: Record<string, unknown> = {}) => {
    const body: Record<string, unknown> = { round: round.id, requestKey: w.next('rei'), ...extra };
    for (const [ref, r] of Object.entries(results)) { body['result.' + ref] = r; if (r === 'fail') body['itemNote.' + ref] = 'Still not corrected (synthetic)'; }
    return h.request('/v1/sanitation/rounds/reinspect', who, body);
  };
  const complete = (action: string, who = cleaner.a, note = 'Corrected and checked (synthetic)') => h.request('/v1/sanitation/actions/complete', who, { action, note });
  const round = async (id: string, who = supervisor.a) => (await ok(h.request('/v1/sanitation/round?id=' + id, who), 200));
  const events = async () => (await h.events()).filter(e => e.action.startsWith('sanitation.'));
  // A round of a fresh area, recorded by the cleaner at 10:35 (one item, i2 "soap", is critical).
  const recorded = async (fields: Record<string, unknown> = {}) => {
    const a = await area('a', fields);
    const r = await once(a.id, { assignee: await pick('demo-cleaner') });
    minutes(35);
    return { area: a, round: await record(r) };
  };
  return { w, h, t, ok, officer, drafter, selfDrafter, selfDraftApprover, approver, selfApprover, supervisor, inspector, cleaner, second, maintenance, worker, certifier, clerk, ministry1, ministry2, state, ruleDecider, accSupervisor,
    minutes, choices, pick, checklist, area, schedule, once, photo, submit, submitBody, record, inspect, inspectBody, reinspect, complete, round, events, recorded };
}
export type SanitationWorld = Awaited<ReturnType<typeof sanitationWorld>>;

// Shared world for the calendar and ritual fulfilment tests (module 11): the hospitality world with the rituals module active at temples A
// and B, the synthetic seva catalogue fixture, and signed-in personas. Clock: Sunday 2027-01-10 10:00 IST (test/hospitality-world.ts).
import { demoCatalogueReviewer, demoGrantApprover, demoLogin, demoPerson, demoPriest, demoRegistryApprover, demoRegistryOperator, demoSecondPriest, demoVisitingPriest } from '../dev/demo.ts';
import { fixtureSevas } from '../dev/rituals-demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';

export async function ritualWorld() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], rituals: ['a', 'b'] } });
  const h = w.h;
  w.minute();
  const lead = { a: await h.signIn(demoLogin, 'ritual-lead@temple-a'), b: await h.signIn(demoLogin, 'ritual-lead@temple-b') };
  const selfPriest = await h.signIn(demoLogin, 'ritual-worker@temple-a');           // demo-operator as a ritual worker (also the ritual lead)
  const officer = w.officer;                                                          // demo-operator as executive officer of A and B
  const priest = { a: await h.signIn(demoPriest, 'ritual-worker@temple-a'), b: await h.signIn(demoPriest, 'ritual-worker@temple-b') };
  const second = await h.signIn(demoSecondPriest, 'ritual-worker@temple-a');
  const visiting = await h.signIn(demoVisitingPriest, 'ritual-worker@temple-a');
  w.minute();
  const ministry1 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
  const ministry2 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2');
  const state = await h.signIn(demoLogin, 'state-oversight-reader@state');
  const temples = ['a', 'b'].map(t => h.registryStore.temples.get(w.temple(t as 'a' | 'b'))!).map(t => ({ id: t.id, stateScope: t.stateScope, jurisdiction: t.jurisdiction }));
  const fx = fixtureSevas(h.ticketingStore.items, temples, h.clock().toISOString());
  const S = { rudra: fx[w.temple('a')]['Rudrabhisheka (synthetic)'], archane: fx[w.temple('a')]['Sahasranama archane (synthetic)'],
    draft: fx[w.temple('a')]['Kalyanotsava (synthetic, awaiting review)'], darshan: fx[w.temple('a')]['Special darshan (synthetic)'], kumkum: fx[w.temple('b')]['Kumkumarchane (synthetic)'] };
  const schedule = (fields: Record<string, unknown> = {}, who = lead.a) => h.request('/v1/rituals/occurrences', who, { requestKey: w.next('rit'), seva: S.rudra.id, date: '2027-01-11',
    start: '07:00', durationMinutes: '60', ...fields });
  const assign = (occurrence: string, priestId: string, fields: Record<string, unknown> = {}, who = lead.a) => h.request('/v1/rituals/assign', who, { occurrence, priest: priestId, requestKey: w.next('asg'), ...fields });
  const fulfil = (occurrence: string, fields: Record<string, unknown> = {}, who = priest.a) => h.request('/v1/rituals/fulfil', who, { occurrence, requestKey: w.next('ful'), ...fields });
  const cancel = (occurrence: string, fields: Record<string, unknown> = {}, who = lead.a) => h.request('/v1/rituals/cancel', who, { occurrence, requestKey: w.next('cnl'), category: 'scheduled-in-error', reason: 'Scheduled twice by mistake', ...fields });
  const blackout = (day: string, fields: Record<string, unknown> = {}, who = officer.a) => h.request('/v1/rituals/blackouts', who, { requestKey: w.next('blk'), day, category: 'grahana', reason: 'Grahana closure (synthetic)', ...fields });
  const lift = (day: string, fields: Record<string, unknown> = {}, who = officer.a) => h.request('/v1/rituals/blackouts/lift', who, { requestKey: w.next('lft'), day, reason: 'Closure withdrawn (synthetic)', ...fields });
  w.minute();
  // Module 11 scope personas: the Ministry rule and source workflow (proposer, a different reviewer/approver, a third decider with an authority
  // instrument), the jurisdictional catalogue reviewer (temple utsava calendars) and the staff-assignment approver (qualifications).
  const ruleDecider = await h.signIn(demoLogin, 'registry-approver@state');
  const catalogueReviewer = await h.signIn(demoCatalogueReviewer, 'catalogue-reviewer@syn-state@syn-dist-1');
  const grantApprover = { a: await h.signIn(demoGrantApprover, 'grant-approver@temple-a'), b: await h.signIn(demoGrantApprover, 'grant-approver@temple-b') };
  // One CR rule through propose → review → decide (synthetic accounts, so the version is a labelled synthetic fixture, never departmental).
  const rule = async (id: string, parameters: Record<string, unknown> = {}, jurisdiction = 'syn-dist-1') => {
    const v = (await w.ok(h.request('/v1/hospitality/rules/propose', w.operator, { rule: id, jurisdiction, text: 'Synthetic fixture text for ' + id + ' (local verification only).', parameters, reason: 'Synthetic fixture' }))).version;
    await w.ok(h.request('/v1/hospitality/rules/review', w.approver, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
    return (await w.ok(h.request('/v1/hospitality/rules/decide', ruleDecider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + id, orderDate: w.today,
      authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }), 200)).version;
  };
  const events = async () => (await h.events()).filter(e => e.action.startsWith('ritual.'));
  const once = async (fields: Record<string, unknown> = {}, who = lead.a) => (await w.ok(schedule(fields, who))).occurrences[0];
  return { w, h, lead, selfPriest, officer, priest, second, visiting, ministry1, ministry2, state, S, schedule, assign, fulfil, cancel, blackout, lift, events, once, ruleDecider, catalogueReviewer, grantApprover, rule };
}


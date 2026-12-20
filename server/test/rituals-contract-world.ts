// The Calendar and rituals world shared by the role contract (test/rituals-ui-contract.test.ts) and the local screen preview
// (dev/browser/rituals-preview.ts): the ritual world with rituals in every state a screen can show, a deity with a booking, and a signed-in
// session for every role that opens those pages. Synthetic data only.
import { demoApprover, demoModuleAdmin, demoPriest } from '../dev/demo.ts';
import { ritualWorld } from './ritual-world.ts';

export type Names = Map<string, string>;

export async function ritualsContractWorld() {
  const x = await ritualWorld();
  const { w, h, S, lead, priest, officer } = x;
  const n = (names: Names, id: string, label: string) => { names.set(id, '{' + label + '}'); return id; };
  const names: Names = new Map();
  const admin = await h.signIn(demoModuleAdmin, 'rituals-administrator@temple-a');
  const approver = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  w.minute();
  const ok = w.ok;
  // Rituals in each state: no priest, priest assigned, performed, cancelled; a weekly series; a blackout day.
  const open = (await ok(x.schedule({ date: '2027-01-12', start: '07:00' }), 201)).occurrences[0];
  n(names, open.id, 'ritual no priest'); n(names, open.number, 'ritual no priest number');
  const given = (await ok(x.schedule({ date: '2027-01-13', start: '09:00', seva: S.archane.id }), 201)).occurrences[0];
  n(names, given.id, 'ritual with priest');
  await ok(x.assign(given.id, demoPriest), 200);
  const series = await ok(x.schedule({ date: '2027-01-14', start: '06:00', repeat: 'weekly', until: '2027-02-04', weekdays: ['4'] }), 201);
  n(names, series.series.id, 'series');
  const cancelled = (await ok(x.schedule({ date: '2027-01-15', start: '11:00' }), 201)).occurrences[0];
  n(names, cancelled.id, 'ritual cancelled');
  await ok(x.cancel(cancelled.id), 200);
  await ok(x.blackout('2027-01-20'));
  const deity = (await ok(h.request('/v1/deity-visits/deities', admin, { requestKey: w.next('dhd'), name: 'Utsava Srinivasa', rate: '1500', maxDays: '3' }), 201)).deity;
  n(names, deity.id, 'deity');
  await ok(h.request('/v1/deity-visits/deities/decide', approver, { deity: deity.id, outcome: 'approved' }), 200);
  const visit = (await ok(h.request('/v1/deity-visits', admin, { requestKey: w.next('dhb'), deity: deity.id, from: w.day(2), to: w.day(3), name: 'Savitha Rao (synthetic)', phone: '98450 12345',
    address: '12, Temple Road, Manipal 576104', payment: { mode: 'cash' } }), 201)).visit;
  n(names, visit.id, 'visit');
  const sessions: Record<string, string> = { lead: lead.a, otherLead: lead.b, priest: priest.a, secondPriest: x.second, visitingPriest: x.visiting, selfPriest: x.selfPriest, officer: officer.a,
    admin, approver, grantApprover: x.grantApprover.a, ministry: x.ministry1, ministryOther: x.ministry2, state: x.state, registryOperator: w.operator, registryApprover: x.ruleDecider,
    catalogueReviewer: x.catalogueReviewer, ministryApprover: w.approver };
  const records = { open, given, series: series.series, cancelled, deity, visit };
  return { ...x, names, sessions, records, temple: w.temple('a') };
}

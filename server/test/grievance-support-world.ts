// Shared world for the batch 5 devotee-support tests (M10-01 … M10-04): grievances active at temples A and B, the help desk (two people at
// A), grievance officers, the executive officer (temple oversight), the SMS simulator, and helpers that go through the real endpoints.
import assert from 'node:assert/strict';
import { demoGrievanceOfficer, demoHelpdesk, demoLogin, demoSecondGrievanceOfficer } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import type { T } from './hospitality-world.ts';

type Sms = { inspect(institution?: string): { key: string; recipient: string; body: string }[]; script(...steps: string[]): void; messages: Map<string, { body: string; recipient: string }> };
export const english = 'The queue display at the main gate showed the wrong waiting time this morning.';
export const phone = '9876501234';

export async function supportWorld(activate: T[] = ['a', 'b']) {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  const h = w.h;
  for (const t of activate) {
    const proposed = await h.request('/v1/hospitality/module/propose', w.operator, { temple: w.temple(t), module: 'grievances', state: 'active', reason: 'Synthetic module change' });
    assert.equal(proposed.status, 201, proposed.text);
    const decided = await h.request('/v1/hospitality/module/decide', w.approver, { change: proposed.json().change.id, decision: 'approve', reason: 'Synthetic approval' });
    assert.equal(decided.status, 200, decided.text);
  }
  w.minute();
  const desk = { a: await h.signIn(demoHelpdesk, 'helpdesk-operator@temple-a'), b: await h.signIn(demoHelpdesk, 'helpdesk-operator@temple-b') };
  const desk2 = await h.signIn(demoLogin, 'helpdesk-operator@temple-a');              // demo-operator: a second help-desk person at A
  const officer = { a: await h.signIn(demoGrievanceOfficer, 'grievance-officer@temple-a'), b: await h.signIn(demoGrievanceOfficer, 'grievance-officer@temple-b') };
  w.minute();
  const officer2 = await h.signIn(demoSecondGrievanceOfficer, 'grievance-officer@temple-a');
  const eo = w.officer;                                                                 // demo-operator as executive officer at A and B
  const sms = (h as unknown as { ritualDelivery: Sms }).ritualDelivery;
  const lastSms = () => [...sms.messages.values()].at(-1)!.body;   // insertion order (the frozen clock gives equal timestamps)
  const base = (t: T) => '/v1/public/temples/' + encodeURIComponent(w.code(t)) + '/grievances';
  const pub = (t: T, what: string, body: Record<string, unknown>) => h.request(base(t) + '/' + what, '', body);
  const submit = (t: T, fields: Record<string, unknown> = {}) => h.request(base(t), '', { requestKey: w.next('pub'), language: 'en', category: 'darshan', description: english, ...fields });
  const post = (path: string, who: string, body: Record<string, unknown>) => h.request('/v1/grievances/support/' + path, who, { requestKey: w.next('sup'), ...body });
  const caseOf = async (reference: string) => (await h.hospitalityStore.find('grievances', { number: reference }))[0];
  const detail = async (id: string, who = desk.a) => (await w.ok(h.request('/v1/grievances/case?id=' + id, who), 200)).case;
  const assignee = (who = demoGrievanceOfficer, t: T = 'a') => `${who}|grievance-officer@temple-${t}`;
  // Public complaint → assigned → responded → resolved by the given officer; returns the reference, access code and case.
  const resolved = async (fields: Record<string, unknown> = {}, who: { login: string; session: string } = { login: demoGrievanceOfficer, session: officer.a }) => {
    const r = await w.ok(submit('a', fields));
    const c = await caseOf(r.reference);
    let d = await detail(c.id);
    await w.ok(h.request('/v1/grievances/cases/assign', desk.a, { case: c.id, version: d.version, category: d.category, priority: d.priority, assignee: assignee(who.login) }), 200);
    d = await detail(c.id);
    await w.ok(h.request('/v1/grievances/cases/respond', who.session, { case: c.id, version: d.version, requestKey: w.next('grs'), text: 'Thank you. The display is now checked every morning by the supervisor.' }), 200);
    d = await detail(c.id);
    await w.ok(h.request('/v1/grievances/cases/resolve', who.session, { case: c.id, version: d.version, requestKey: w.next('grz'), outcome: 'resolved', summary: 'Display corrected and checked for a week.' }), 200);
    return { reference: r.reference as string, accessCode: r.accessCode as string, case: await caseOf(r.reference) };
  };
  const events = async (prefix = 'grievance.') => (await h.events()).filter(e => e.action.startsWith(prefix));
  return { w, h, desk, desk2, officer, officer2, eo, sms, lastSms, pub, submit, post, caseOf, detail, assignee, resolved, events };
}

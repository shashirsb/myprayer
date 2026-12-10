// SH-05 (pre-GCP batch 11): provisional assistive helpers (grievance triage, duplicate complaints) with labelled local fixtures, scoped access
// and staff review. Synthetic complaints only; clock 2027-01-10 10:00 IST (test/hospitality-world.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoGrievanceOfficer, demoHelpdesk, demoLogin } from '../dev/demo.ts';
import { assistiveDefaults, assistiveFamily } from '../src/assistive-policy.ts';
import { duplicateFixture, evaluateDuplicates, evaluateTriage, redact, triageFixture } from '../src/assistive-model.ts';
import { grievancePolicy } from '../src/grievance-policy.ts';
import { hospitalityWorld } from './hospitality-world.ts';

async function world() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  const h = w.h;
  for (const t of ['a', 'b'] as const) {
    const p = await h.request('/v1/hospitality/module/propose', w.operator, { temple: w.temple(t), module: 'grievances', state: 'active', reason: 'Synthetic module change' });
    await w.ok(h.request('/v1/hospitality/module/decide', w.approver, { change: p.json().change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  }
  w.minute();
  const desk = { a: await h.signIn(demoHelpdesk, 'helpdesk-operator@temple-a'), b: await h.signIn(demoHelpdesk, 'helpdesk-operator@temple-b') };
  const officer = await h.signIn(demoGrievanceOfficer, 'grievance-officer@temple-a');
  const ministry = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
  w.minute();
  const record = async (description: string, who = desk.a) => (await w.ok(h.request('/v1/grievances/cases', who, { requestKey: w.next('grv'), channel: 'help-desk', language: 'en', category: 'other', description }))).case;
  const assist = (path: string, who: string, body: Record<string, unknown>) => h.request('/v1/assist/' + path, who, body);
  return { w, h, desk, officer, ministry, record, assist };
}

test('SH-05: the labelled synthetic sets measure each helper version; AI-1..AI-3 are proposed values with an approver', () => {
  const defaults = new Map(grievancePolicy.categories.map(([id, , , p]) => [id, p]));
  const t = evaluateTriage(defaults), d = evaluateDuplicates(assistiveDefaults.duplicateSimilarityPercent);
  assert.equal(t.cases, triageFixture.length); assert.ok(t.accuracyPercent >= assistiveDefaults.minimumAccuracyPercent, JSON.stringify(t));
  assert.ok(t.accuracyPercent < 100, 'the set includes a case the lexicon gets wrong (cottage booking), reported, not hidden');
  assert.equal(d.cases, duplicateFixture.length); assert.equal(d.accuracyPercent, 100);
  assert.deepEqual(assistiveFamily.ids, ['AI-1', 'AI-2', 'AI-3']);
  assert.ok(assistiveFamily.rules.every(r => r.approver.includes('Commissioner')));
  assert.equal(redact('Call 9876543210 or mail devotee@example.org').includes('987654'), false);
});

test('SH-05: help desk runs helpers on its own temple only; suggestions explain themselves, change nothing, and a person decides', async () => {
  const g = await world(), { w, h } = g;
  const bribe = await g.record('A guard at the east gate demanded a bribe to let us in early. Call me on 9876500111.');
  const wash1 = await g.record('Washrooms near the north gate were not cleaned during the evening rush.');
  const wash2 = await g.record('North gate washrooms not cleaned in the evening rush hours.');
  await g.record('Washrooms near the north gate were not cleaned during the evening rush.', g.desk.b);   // temple B: never compared

  // Scoped access: the grievance officer, temple B's desk and the Ministry may not run helpers on A's complaint.
  for (const who of [g.officer, g.desk.b, g.ministry]) assert.equal((await g.assist('suggest', who, { helper: 'grievance-triage', case: bribe.id })).status, 403);
  assert.equal((await g.assist('suggest', g.desk.a, { helper: 'mind-reader', case: bribe.id })).json().error, 'invalid_helper');

  const tri = await w.ok(g.assist('suggest', g.desk.a, { helper: 'grievance-triage', case: bribe.id }), 201);
  assert.equal(tri.suggestion.suggestion.category, 'staff-conduct'); assert.equal(tri.suggestion.suggestion.priority, 'high');
  assert.ok(tri.suggestion.explanation.some((x: string) => x.includes('bribe')));
  assert.equal(tri.suggestion.helperVersion, 'triage-lexicon-v1'); assert.ok(tri.suggestion.evaluation.accuracyPercent >= 80);
  assert.equal((await w.ok(g.assist('suggest', g.desk.a, { helper: 'grievance-triage', case: bribe.id }), 200)).replayed, true, 'one open suggestion per helper and case');
  // Nothing changed on the case.
  assert.equal((await h.hospitalityStore.get('grievances', bribe.id))!.category, 'other');

  const dup = await w.ok(g.assist('suggest', g.desk.a, { helper: 'grievance-duplicates', case: wash2.id }), 201);
  assert.deepEqual(dup.suggestion.suggestion.duplicates.map((d: { id: string }) => d.id), [wash1.id], 'same temple only');

  // Evidence: helper, version and values, never complaint text or the phone number in it.
  const ev = (await h.events()).filter(e => e.action.startsWith('assist.'));
  const text = JSON.stringify(ev);
  assert.ok(!text.includes('9876500111') && !text.includes('demanded a bribe') && !text.includes('Washrooms'));
  assert.equal(ev.filter(e => e.action === 'assist.suggest' && e.outcome === 'denied' && e.record === bribe.id).length, 3, 'each refused run is evidenced');

  // Staff review (AI-2).
  const sid = tri.suggestion.id;
  assert.equal((await g.assist('review', g.desk.a, { suggestion: sid, decision: 'override', reason: 'Not staff conduct' })).json().error, 'override_value_required');
  assert.equal((await g.assist('review', g.desk.a, { suggestion: sid, decision: 'dismiss' })).json().error, 'reason_required');
  assert.equal((await g.assist('review', g.desk.b, { suggestion: sid, decision: 'accept' })).status, 403);
  const over = await w.ok(g.assist('review', g.desk.a, { suggestion: sid, decision: 'override', category: 'staff-conduct', priority: 'urgent', reason: 'Bribe demands are treated as urgent here' }), 200);
  assert.equal(over.suggestion.status, 'overridden'); assert.equal(over.suggestion.decision.final.priority, 'urgent');
  assert.equal((await g.assist('review', g.desk.a, { suggestion: sid, decision: 'accept' })).json().error, 'suggestion_already_decided');
  assert.equal((await g.assist('review', g.desk.a, { suggestion: dup.suggestion.id, decision: 'accept', duplicateOf: bribe.id })).json().error, 'duplicate_choice_required');
  assert.equal((await w.ok(g.assist('review', g.desk.a, { suggestion: dup.suggestion.id, decision: 'accept', duplicateOf: wash1.id }), 200)).suggestion.decision.final.duplicateOf, wash1.id);

  // Expiry (AI-2: 7 days proposed): an undecided suggestion cannot be decided later; a new run replaces it.
  const old = await w.ok(g.assist('suggest', g.desk.a, { helper: 'grievance-triage', case: wash1.id }), 201);
  h.advance(8 * 86_400_000); h.resetSessions(); w.minute();
  const desk2 = await h.signIn(demoHelpdesk, 'helpdesk-operator@temple-a');
  assert.equal((await g.assist('review', desk2, { suggestion: old.suggestion.id, decision: 'accept' })).json().error, 'suggestion_expired');
  const fresh = await w.ok(g.assist('suggest', desk2, { helper: 'grievance-triage', case: wash1.id }), 201);
  assert.notEqual(fresh.suggestion.id, old.suggestion.id);
  assert.equal((await h.hospitalityStore.get('helperSuggestions', old.suggestion.id))!.status, 'expired');

  // Overview and page.
  const v = await w.ok(h.request('/v1/assist', desk2), 200);
  const t = v.helpers.find((x: { id: string }) => x.id === 'grievance-triage');
  assert.equal(t.overridden, 1); assert.equal(t.passes, true);
  assert.equal(v.helpers.find((x: { id: string }) => x.id === 'grievance-duplicates').accepted, 1);
  const page = await h.request('/temple/assistive-helpers', desk2);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-helper-eval="grievance-triage:\d+:pass"/); assert.match(page.text, /data-ai-rules="pending"/); assert.match(page.text, /Suggestion only/);
});

test('SH-05 (AI-1): an approved synthetic fixture raising the accuracy bar above the measured value refuses the helper', async () => {
  const g = await world(), { w, h } = g;
  const c = await g.record('Washrooms near the north gate were not cleaned during the evening rush.');
  const decider = await h.signIn(demoLogin, 'registry-approver@state');
  const v = (await w.ok(h.request('/v1/hospitality/rules/propose', w.operator, { rule: 'AI-1', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for AI-1 (local verification only).',
    reason: 'Synthetic fixture', parameters: { enabledHelpers: ['grievance-triage', 'grievance-duplicates'], minimumAccuracyPercent: '100' } }))).version;
  await w.ok(h.request('/v1/hospitality/rules/review', w.approver, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
  await w.ok(h.request('/v1/hospitality/rules/decide', decider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/AI-1', orderDate: w.today,
    authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }), 200);
  const r = await g.assist('suggest', g.desk.a, { helper: 'grievance-triage', case: c.id });
  assert.equal(r.status, 409); assert.equal(r.json().error, 'helper_below_accuracy');
  assert.equal((await g.assist('suggest', g.desk.a, { helper: 'grievance-duplicates', case: c.id })).status, 201, 'the duplicate helper measures 100%');
});

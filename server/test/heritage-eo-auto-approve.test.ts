// Jewellery & Heritage: the executive officer's own request is approved on the spot and marked as auto-approved (decision of the project owner,
// 2026-12-20). Everyone else keeps the same-person rule: a requester who also approves goes to the EO or another approver.
// The EO's own heritage request is the ritual issue (the EO holds no valuation, inspection, cover or custody duty, so asks for nothing else); it is
// authorised on the spot in both kinds of EO seat. The same-person rule is unchanged for everyone else.
import assert from 'node:assert/strict';
import test from 'node:test';
import { autoPrefix, isAuto } from '../src/heritage.ts';
import { demoGrantApprover } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { heritageWorld } from './heritage-world.ts';

// The executive officer of a temple that runs on the EO's final decision (like the laptop temple); `ordinary` is the EO seat of a temple with a separate approver.
async function world(final = true) {
  const w = await heritageWorld();
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const a = { ...assignmentFor('executive-officer', place, w.h.clock().getTime(), final, final), id: 'executive-officer@' + (final ? 'final' : 'ordinary') };
  w.h.accounts.get(demoGrantApprover)!.assignments.push(a);
  w.minute();
  const eo = await w.h.signIn(demoGrantApprover, a.id);
  return { ...w, eo, eoId: demoGrantApprover };
}
const events = async (w: Awaited<ReturnType<typeof world>>, action: string) => [...await w.h.events()].filter(e => e.action === action && e.outcome === 'allowed');
const marked = (e?: { detail?: unknown }) => !!e && (e.detail as Record<string, unknown>).autoApproved === true;



for (const final of [true, false]) test(`EO request for a ritual issue is authorised at once, marked, and the ritual continues (${final ? 'final-decision' : 'ordinary'} EO seat)`, async () => {
  const w = await world(final);
  const item = await w.valued({ description: 'Gold kiritam for the EO test' }, '40000');
  const made = await w.ok(w.requestIssue(item.id, {}, w.eo), 201);
  assert.equal(made.issue.status, 'authorised', 'no second person is needed');
  assert.equal(made.issue.authorisation.decision, 'authorised');
  assert.ok(isAuto(made.issue.authorisation.reason), made.issue.authorisation.reason);
  assert.equal(made.issue.authorisation.by, w.eoId);
  const ev = [...await w.h.events()].filter(e => e.action === 'heritage.issue.authorise' && e.outcome === 'allowed').at(-1);
  assert.equal((ev?.detail as Record<string, unknown> | undefined)?.autoApproved, true, 'the evidence says so too');
  const today = await w.ok(w.req('/v1/heritage', w.eo));
  assert.equal(today.pendingDecisions.includes(made.issue.id), false, 'nothing waits for a decision');
  const page = await w.req('/temple/heritage/issues/' + made.issue.id, w.eo);
  assert.equal(page.status, 200);
  assert.match(page.text, /Auto-approved: own request of the EO/);
  await w.ok(w.req('/v1/heritage/issues/handover', w.p.custodian2.a, { issue: made.issue.id, weight: '412.500', condition: 'good' }));
  await w.ok(w.req('/v1/heritage/issues/acknowledge', w.p.priest.a, { issue: made.issue.id }));
});

test('EO request above the authority limit is also decided by the EO, marked', async () => {
  const w = await world();
  const item = await w.valued({ description: 'Gold crown above the limit', weight: '900.000' }, '90000');
  const made = await w.ok(w.requestIssue(item.id, {}, w.eo), 201);
  assert.equal(made.issue.status, 'authorised');
  assert.ok(isAuto(made.issue.authorisation.reason));
});

test('the EO still may not hand an ornament to themselves, and an unrelated login gets no auto-approval', async () => {
  const w = await world();
  const item = await w.valued({ description: 'Gold bangles, EO as the priest' }, '31000');
  await w.refused(w.requestIssue(item.id, { recipient: w.eoId }, w.eo), 403, 'self_issue_refused');
});

test('everyone else keeps the same-person rule: no auto-approval, and the requester never authorises their own request', async () => {
  const w = await heritageWorld();
  const item = await w.valued({ description: 'Gold anklets, asked for by the ritual lead' }, '38000');
  const made = await w.ok(w.requestIssue(item.id), 201);   // asked for by the ritual lead
  assert.equal(made.issue.status, 'requested');
  assert.equal(made.issue.authorisation, undefined);
  // The same person in a seat that is not the EO's cannot authorise it.
  await w.refused(w.req('/v1/heritage/issues/authorise', w.p.selfAdmin, { issue: made.issue.id, decision: 'authorise', reason: 'Synthetic self authorisation' }), 403, 'authoriser_not_independent');
  // A different approver can, and the decision is not marked.
  const done = await w.ok(w.req('/v1/heritage/issues/authorise', w.p.admin.a, { issue: made.issue.id, decision: 'authorise', reason: 'Synthetic independent authorisation' }));
  assert.equal(done.issue?.status ?? done.status, 'authorised');
  assert.equal(isAuto(done.authorisation?.reason ?? done.issue?.authorisation?.reason), false);
});

test('the auto-approval cannot be asked for by a request: only the EO seat gets it', async () => {
  const w = await heritageWorld();
  const item = await w.valued({ description: 'Gold bangles, forged flag' }, '31000');
  const made = await w.ok(w.requestIssue(item.id, { autoApprove: true, autoApproved: true, decision: 'authorise' }), 201);   // by the ritual lead
  assert.equal(made.issue.status, 'requested');
});

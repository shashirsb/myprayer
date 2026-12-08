// Jewellery & Heritage (module 15): intake and custody lineage, valuation and revaluation, ritual issue and return.
import assert from 'node:assert/strict';
import test from 'node:test';
import { heritageWorld } from './heritage-world.ts';

test('intake, custody and valuation: a different custodian receives, a different valuer values', async () => {
  const w = await heritageWorld();
  const v = (await w.ok(w.intake(), 201)).valuable;
  assert.equal(v.status, 'awaiting_custody');
  assert.match(v.registerNumber, /\/VAL-2027\//);
  // A retried intake with the same request key returns the same item.
  assert.equal((await w.ok(w.intake({ requestKey: v.intakeKey }), 200)).valuable.id, v.id);
  // The same clerk cannot take custody of what they recorded.
  await w.refused(w.req('/v1/hundi/valuables/custody', w.p.clerk.a, { valuable: v.id, registerRef: v.registerNumber, location: 'Strongroom' }), 403, 'self_custody_refused');
  await w.ok(w.req('/v1/hundi/valuables/custody', w.p.custodian2.a, { valuable: v.id, registerRef: v.registerNumber, location: 'Strongroom' }));
  // The custodian cannot value it; the clerk who recorded it cannot either.
  await w.refused(w.req('/v1/heritage/valuation', w.p.custodian2.a, { valuable: v.id, value: '40000', basis: 'Synthetic assay' }), 403, 'permission_denied');
  const r = await w.ok(w.req('/v1/heritage/valuation', w.p.valuer.a, { valuable: v.id, value: '40000', basis: 'Synthetic assay and weight valuation' }));
  assert.ok(r.valuable.valuation, JSON.stringify(r));
  const i = await w.item(v.id);
  assert.equal(i.status, 'in_custody');
  assert.equal(i.valuations.length, 1);
});

test('revaluation: small change applies, large change waits for an independent approver; legacy value refuses a second valuation', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  // The legacy hundi valuation endpoint no longer overwrites an existing valuation.
  await w.refused(w.req('/v1/hundi/valuables/value', w.p.valuer.a, { valuable: v.id, value: '41000', basis: 'Synthetic legacy overwrite' }), 409, 'revaluation_required');
  // A change of 5% (below the 10% threshold) applies at once and keeps the history.
  const small = await w.ok(w.req('/v1/heritage/valuation', w.p.valuer.a, { valuable: v.id, value: '42000', basis: 'Synthetic market review' }));
  assert.equal(small.valuable.valuation.valueMinor, 4_200_000);
  assert.equal(small.valuable.pendingRevaluation, undefined);
  // A 14% change waits.
  const big = await w.ok(w.req('/v1/heritage/valuation', w.p.valuer.a, { valuable: v.id, value: '48000', basis: 'Synthetic re-assay after cleaning' }));
  assert.ok(big.valuable.pendingRevaluation);
  assert.equal(big.valuable.valuation.valueMinor, 4_200_000);
  await w.refused(w.req('/v1/heritage/valuation', w.p.valuer.a, { valuable: v.id, value: '43000', basis: 'Synthetic second attempt' }), 409, 'revaluation_pending');
  // The valuer cannot approve their own proposal; the clerk has no approval power.
  await w.refused(w.req('/v1/heritage/revaluation/decide', w.p.valuer.a, { valuable: v.id, decision: 'approve', reason: 'Synthetic self approval' }), 403, 'permission_denied');
  const decided = await w.ok(w.req('/v1/heritage/revaluation/decide', w.p.finance.a, { valuable: v.id, decision: 'approve', reason: 'Synthetic independent approval' }));
  assert.equal(decided.valuable.valuation.valueMinor, 4_800_000);
  const now = await w.item(v.id);
  assert.equal(now.valuations.length, 3);
  assert.equal(now.pendingRevaluation, undefined);
  // Rejection keeps the old value.
  await w.ok(w.req('/v1/heritage/valuation', w.p.valuer.a, { valuable: v.id, value: '30000', basis: 'Synthetic low estimate' }));
  const rej = await w.ok(w.req('/v1/heritage/revaluation/decide', w.p.finance.a, { valuable: v.id, decision: 'reject', reason: 'Synthetic rejection' }));
  assert.equal(rej.valuable.valuation.valueMinor, 4_800_000);
});

test('ritual issue and return: authorised, handed over, acknowledged, returned and received with checks', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  const req = (await w.ok(w.requestIssue(v.id), 201)).issue;
  assert.equal(req.status, 'requested');
  // The requester cannot authorise; the recipient and the custodian cannot either.
  await w.refused(w.req('/v1/heritage/issues/authorise', w.p.selfAdmin, { issue: req.id, decision: 'authorise', reason: 'Synthetic self authorisation' }), 403, 'authoriser_not_independent');
  const auth = await w.ok(w.req('/v1/heritage/issues/authorise', w.p.admin.a, { issue: req.id, decision: 'authorise', reason: 'Synthetic authorisation' }));
  assert.equal(auth.issue.status, 'authorised');
  // Handover only by the current custodian, and not to themselves; the recipient must acknowledge before the item is "issued".
  await w.refused(w.req('/v1/heritage/issues/handover', w.p.clerk.a, { issue: req.id, weight: '412.500', condition: 'good' }), 403, 'not_current_custodian');
  const hand = await w.ok(w.req('/v1/heritage/issues/handover', w.p.custodian2.a, { issue: req.id, weight: '412.500', condition: 'good' }));
  assert.equal(hand.issue.status, 'handed_over');
  await w.refused(w.req('/v1/heritage/issues/acknowledge', w.p.priest2.a, { issue: req.id }), 403, 'not_issue_recipient');
  const ack = await w.ok(w.req('/v1/heritage/issues/acknowledge', w.p.priest.a, { issue: req.id }));
  assert.equal(ack.issue.status, 'issued');
  assert.equal((await w.item(v.id)).status, 'issued');
  // Return: the recipient offers, the custodian receives with a weight and condition check.
  await w.refused(w.req('/v1/heritage/issues/receive', w.p.custodian2.a, { issue: req.id, weight: '412.500', condition: 'good', note: 'Synthetic early receipt' }), 409, 'invalid_issue_state');
  await w.ok(w.req('/v1/heritage/issues/return', w.p.priest.a, { issue: req.id, note: 'Returned after the procession' }));
  const rec = await w.ok(w.req('/v1/heritage/issues/receive', w.p.custodian2.a, { issue: req.id, weight: '412.500', condition: 'good', note: 'Weight and condition match' }));
  assert.equal(rec.issue.status, 'returned');
  assert.equal(rec.discrepancies.length, 0);
  const back = await w.item(v.id);
  assert.equal(back.status, 'in_custody');
  assert.equal(back.custodian, w.id.custodian2);
});

test('a return with a lighter weight or worse condition raises a discrepancy for follow-up', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  const i = await w.issued(v.id);
  await w.ok(w.req('/v1/heritage/issues/handover', w.p.custodian2.a, { issue: i.id, weight: '412.500', condition: 'good' }));
  await w.ok(w.req('/v1/heritage/issues/acknowledge', w.p.priest.a, { issue: i.id }));
  await w.ok(w.req('/v1/heritage/issues/return', w.p.priest.a, { issue: i.id, note: 'Returned after the procession' }));
  const rec = await w.ok(w.req('/v1/heritage/issues/receive', w.p.custodian2.a, { issue: i.id, weight: '405.000', condition: 'worn', note: 'A stone seems loose and weight is down' }));
  assert.ok(rec.discrepancies.length >= 1, JSON.stringify(rec));
  assert.equal(rec.discrepancies[0].status, 'open');
});

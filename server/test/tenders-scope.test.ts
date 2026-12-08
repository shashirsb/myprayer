// Module 16: TW-1 … TW-12 as configurable policy and the production gate; temple scope and tenant isolation; Ministry read-only oversight scoped to the
// jurisdiction; module gating; the public tender notice. Clock: Sunday 2027-01-10 10:00 IST. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { memoryHospitality } from '../dev/hospitality.ts';
import { fixtureTemples, memoryRegistry } from '../dev/registry.ts';
import { assignmentFor, temples } from '../dev/roster.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { tenderRuleIds, tenderRules, tenderSettings, tendersPolicy, validateTenderParameters } from '../src/tenders-policy.ts';
import { rankBids, reportChecksum } from '../src/tenders.ts';
import { tendersWorld } from './tenders-world.ts';

const refusalOf = (r: { json: () => Record<string, any> }) => String(r.json().error ?? '');

test('TW rules: every rule has a proposed value, rationale and approver; parameters are validated; only departmental decisions make production ready', () => {
  assert.deepEqual(tenderRuleIds, Array.from({ length: 12 }, (_, i) => 'TW-' + (i + 1)));
  for (const r of tenderRules) { assert.ok(r.rule.length > 40 && r.rationale.length > 20 && r.approver.length > 3, r.id); }
  const none = tenderSettings([], false);
  assert.equal(none.productionReady, false); assert.deepEqual(none.missing, tenderRuleIds); assert.equal(none.policy.source, 'demo-default');
  assert.ok(Object.values(none.sources).every(s => s.state === 'demo-default'));
  assert.equal('error' in validateTenderParameters('TW-6', { twoSignersAboveMinor: -1 }), true);
  assert.equal('error' in validateTenderParameters('TW-11', { retentionPercent: 90 }), true);
  assert.equal('error' in validateTenderParameters('TW-8', { maxVariationPercent: 10, maxExtensionDays: 180 }), false);
  assert.ok(tendersPolicy.permissions.award === 'tender.award' && tendersPolicy.permissions.evaluate === 'tender.evaluate');
});

test('bid ranking is deterministic and the report checksum changes when any evaluation changes', () => {
  const t = { estimateMinor: 3_000_000, conflicts: [], evaluations: [
    { personId: 'p1', bidId: 'b1', qualified: true, reason: 'ok', at: '2027-01-19T10:00:00Z' }, { personId: 'p2', bidId: 'b1', qualified: true, reason: 'ok', at: '2027-01-19T10:00:00Z' },
    { personId: 'p1', bidId: 'b2', qualified: true, reason: 'ok', at: '2027-01-19T10:00:00Z' }, { personId: 'p2', bidId: 'b2', qualified: false, reason: 'weak', at: '2027-01-19T10:00:00Z' }] };
  const bids = [{ id: 'b1', number: 'B1', vendorId: 'v1', vendorName: 'One', totalMinor: 2_900_000 }, { id: 'b2', number: 'B2', vendorId: 'v2', vendorName: 'Two', totalMinor: 2_000_000 }];
  const ranking = rankBids(t as never, bids, { abnormalLowPercent: 20 });
  assert.equal(ranking.length, 2);
  const first = reportChecksum('TND/1', ranking, t.evaluations as never, []);
  assert.equal(first, reportChecksum('TND/1', ranking, t.evaluations as never, []));
  const changed = [{ ...t.evaluations[0]!, qualified: false }, ...t.evaluations.slice(1)];
  assert.notEqual(first, reportChecksum('TND/1', rankBids({ ...t, evaluations: changed } as never, bids, { abnormalLowPercent: 20 }), changed as never, []));
});

test('rules in effect change the behaviour: a decided TW rule is used with its source and approval reference', async () => {
  const x = await tendersWorld();
  const { ok, req, who, day } = x;
  const before = await ok(req('/v1/tenders', await who.officer()), 200);
  assert.equal(before.sources['TW-1'].state, 'demo-default');
  assert.equal(before.productionReady, false);
  await x.rule('TW-1', { sanctionRequired: true, minBidDays: 3, longBidDays: 15, longBidAboveMinor: 200_000_000, portalAboveMinor: 100_000_000, corrigendumMinDays: 3 });
  const after = await ok(req('/v1/tenders', await who.officer()), 200);
  assert.equal(after.sources['TW-1'].state, 'approved-synthetic-fixture');
  const t = await x.create({ bidDueDay: day(4) });
  await ok(req('/v1/tenders/route', await who.officer(), { tender: t.id }), 200);
  await ok(req('/v1/tenders/sanction', await who.sanction(), { tender: t.id, decision: 'approve', reason: 'Synthetic sanction' }), 200);
  assert.equal((await req('/v1/tenders/publish', await who.officer(), { tender: t.id })).status, 200, 'a 3-day bid period is allowed once TW-1 says so');
  // Invalid parameters and a non-Ministry proposer are refused.
  const m = await x.ministry();
  assert.equal((await req('/v1/hospitality/rules/propose', m.operator, { rule: 'TW-11', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for TW-11 (invalid).', parameters: { retentionPercent: 99 }, reason: 'Synthetic' })).status, 400);
  assert.equal((await req('/v1/hospitality/rules/propose', await who.officer(), { rule: 'TW-11', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for TW-11.', reason: 'Not Ministry' })).status, 403);
});

test('production gate: the module cannot be activated or used in production until every TW rule is decided by the department', async () => {
  const evidence = memoryEvidence();
  const registry = memoryRegistry(evidence, fixtureTemples());
  const store = memoryHospitality(evidence, registry.serial);
  const [A] = temples;
  const actors: Record<string, unknown> = {
    operator: { personId: 'syn-operator', assignment: assignmentFor('registry-operator', { institution: 'syn-state' }), synthetic: true },
    approver: { personId: 'syn-approver', assignment: assignmentFor('registry-approver', { institution: 'syn-state', jurisdiction: A.jurisdiction }), synthetic: true },
    officer: { personId: 'syn-officer', assignment: assignmentFor('procurement-officer', A), synthetic: true },
  };
  const h = makeHospitalityServices(store, { activeActor: async (s: string) => actors[s] as never }, { registry, production: true });
  const change = await h.accommodation.core.proposeModule('operator', { temple: A.institution, module: 'tenders', state: 'active', reason: 'Synthetic production check' });
  const has = (reason: string) => (e: unknown) => String((e as Error).message).includes(reason) || JSON.stringify(e).includes(reason);
  await assert.rejects(h.accommodation.core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic' }), has('tender_rules_pending'));
  await assert.rejects(h.tenders.registerVendor('officer', { requestKey: 'prod-gate-key-0001', name: 'Synthetic Builders', registrationRef: 'SYN-REG-5000', city: 'Mysuru', categories: 'works' }), has('tender_rules_pending'));
  await assert.rejects(h.tenders.createTender('officer', { requestKey: 'prod-gate-key-0002', code: 'TND-PROD' }), () => true);
  const refused = (await evidence.all()).filter(e => e.reason === 'tender_rules_pending');
  assert.ok(refused.length >= 2, 'refusals evidenced');
});

test('tenant isolation: every record is temple-scoped; another temple sees and changes nothing and learns nothing', async () => {
  const x = await tendersWorld();
  const { ok, req, who } = x;
  const a = await x.active({ code: 'TND-1' }, 'a');
  const b = await x.active({ code: 'TND-1' }, 'b');   // the same tender code at temple B (identical names, separate tenants)
  assert.notEqual(a.tender.id, b.tender.id);
  assert.deepEqual((await ok(req('/v1/tenders', await who.officer('a')), 200)).tenders.map((t: { id: string }) => t.id), [a.tender.id]);
  assert.deepEqual((await ok(req('/v1/tenders', await who.officer('b')), 200)).tenders.map((t: { id: string }) => t.id), [b.tender.id]);
  const reads = [['/v1/tenders/detail?id=', a.tender.id], ['/v1/works/contract?id=', a.contract.id], ['/v1/tenders/vendor?id=', a.vendors[0]!]] as const;
  for (const [path, id] of reads) for (const session of [await who.officer('b'), await who.sanction('b'), await who.panel(0, 'TND-1', 'b'), await who.signer(0, 'TND-1', 'b'), await who.vendor(1, 'TND-1', 'b'), await who.certifier('b')]) {
    const r = await req(path + id, session);
    assert.ok(r.status === 403 || r.status === 404, `${path} gave ${r.status}: ${r.text.slice(0, 120)}`);
  }
  const missing = await req('/v1/tenders/detail?id=00000000-0000-4000-8000-000000000000', await who.officer('b'));
  assert.equal(missing.text, (await req('/v1/tenders/detail?id=' + a.tender.id, await who.officer('b'))).text, 'no difference between a record of another temple and none');
  const bBid = (await ok(req('/v1/tenders/detail?id=' + a.tender.id, await who.officer('a')), 200)).bids[0].id;
  const tenderBefore = await x.fresh(a.tender.id, await who.officer('a'));
  const writes: [string, Record<string, unknown>][] = [
    ['/v1/tenders/revise', { tender: a.tender.id, reason: 'Cross-temple revision' }], ['/v1/tenders/cancel', { tender: a.tender.id, reason: 'Cross-temple cancellation' }],
    ['/v1/tenders/bids/withdraw', { bid: bBid, reason: 'Cross-temple withdrawal' }], ['/v1/tenders/award', { tender: a.tender.id, decision: 'reject', reason: 'Cross-temple rejection' }],
    ['/v1/tenders/corrigendum', { tender: a.tender.id, bidDueDay: x.day(30), bidDueTime: '15:00', reason: 'Cross-temple corrigendum' }],
    ['/v1/works/contracts/complete', { contract: a.contract.id, note: 'Cross-temple completion' }], ['/v1/works/contracts/close', { contract: a.contract.id, note: 'Cross-temple closure' }],
    ['/v1/works/amendments', { contract: a.contract.id, requestKey: x.w.next('amd'), kind: 'time', newEndDay: x.day(200), reason: 'Cross-temple extension' }],
    ['/v1/works/measurements', { contract: a.contract.id, requestKey: x.w.next('msr'), itemCode: 'PAINT', quantity: 1, day: x.day(0), location: 'Gate' }],
    ['/v1/works/bills', { contract: a.contract.id, requestKey: x.w.next('bil'), kind: 'running' }],
  ];
  for (const session of [await who.officer('b'), await who.signer(0, 'TND-1', 'b'), await who.engineer('b'), await who.certifier('b'), await who.accountant('b')]) for (const [path, body] of writes) {
    const r = await req(path, session, body);
    assert.ok(r.status === 403 || r.status === 404, `${path} by another temple gave ${r.status}: ${r.text}`);
  }
  const after = await x.fresh(a.tender.id, await who.officer('a'));
  assert.equal(after.version, tenderBefore.version); assert.equal(after.status, 'awarded');
  assert.equal((await x.contractView(a.contract.id, await who.officer('a'))).contract.version, a.contract.version);
  const denied = (await x.events()).filter(e => e.outcome !== 'allowed' && e.institution === 'syn-temple-b');
  assert.ok(denied.length >= writes.length, 'refusals evidenced at the caller\'s temple');
});

test('case-bound people see only their own tender: a panel member or sanctioner of another tender code learns nothing of this one', async () => {
  const x = await tendersWorld();
  const { ok, req, who } = x;
  const t = await x.published({ code: 'TND-1' });
  const other = await x.published({ code: 'TND-2' });
  assert.equal((await req('/v1/tenders/detail?id=' + t.id, await who.panel(0, 'TND-1'))).status, 200);
  assert.equal((await req('/v1/tenders/detail?id=' + t.id, await who.panel(0, 'TND-2'))).status, 403);
  assert.equal((await req('/v1/tenders/detail?id=' + other.id, await who.signer(1, 'TND-1'))).status, 403);
  const own = await ok(req('/v1/tenders', await who.panel(0, 'TND-1')), 200);
  assert.deepEqual(own.tenders.map((r: { id: string }) => r.id), [t.id], 'the overview lists only the tender the person is bound to');
  const vendorSide = await ok(req('/v1/tenders', await who.vendor(0, 'TND-1')), 200);
  assert.deepEqual(vendorSide.tenders.map((r: { id: string }) => r.id), [], 'a vendor sees no tender before it has a contract');
});

test('Ministry oversight is jurisdiction-scoped and read only; it shows counts and amounts, never bids, evaluations or people', async () => {
  const x = await tendersWorld();
  const { ok, req, who } = x;
  const a = await x.active({ code: 'TND-1' }, 'a');
  const m = await x.ministry();
  const one = await ok(req('/v1/ministry/tenders', m.d1), 200);
  assert.deepEqual(one.rows.map((r: { temple: { id: string } }) => r.temple.id).sort(), ['syn-temple-a', 'syn-temple-b']);
  const rowA = one.rows.find((r: { temple: { id: string } }) => r.temple.id === 'syn-temple-a');
  assert.equal(rowA.awarded, 1); assert.equal(rowA.contractsActive, 1);
  const two = await ok(req('/v1/ministry/tenders', m.d2), 200);
  assert.deepEqual(two.rows.map((r: { temple: { id: string } }) => r.temple.id), ['syn-temple-c']);
  const state = await ok(req('/v1/ministry/tenders', m.state), 200);
  assert.equal(state.rows.length, 3);
  const drill = await req('/v1/ministry/tenders/temple?id=syn-temple-a', m.d1);
  assert.equal(drill.status, 200);
  for (const secret of ['demo-tender', 'demo-maintenance', 'Synthetic evaluation', 'DD-', 'BG-SYN', 'SIGN-SYN', 'rates']) assert.ok(!drill.text.includes(secret) && !JSON.stringify(one).includes(secret), 'withheld: ' + secret);
  assert.equal((await req('/v1/ministry/tenders/temple?id=syn-temple-a', m.d2)).status, 403);
  assert.equal((await req('/v1/ministry/tenders/temple?id=syn-temple-c', m.d1)).status, 403);
  for (const [path, body] of [['/v1/tenders', { requestKey: x.w.next('tnd'), code: 'TND-M', title: 'Ministry attempt', scope: 'Ministry attempt at drafting a tender', category: 'works', items: x.items, bidDueDay: x.day(9), bidDueTime: '15:00' }],
    ['/v1/tenders/cancel', { tender: a.tender.id, reason: 'Ministry attempt' }], ['/v1/works/contracts/close', { contract: a.contract.id, note: 'Ministry attempt' }]] as [string, Record<string, unknown>][])
    assert.equal((await req(path, m.d1, body)).status, 403, path);
  assert.equal((await req('/v1/tenders/detail?id=' + a.tender.id, m.d1)).status, 403);
  assert.equal((await req('/v1/works/contract?id=' + a.contract.id, m.d1)).status, 403);
  assert.equal((await req('/v1/ministry/tenders', await who.officer('a'))).status, 403);
});

test('module gating: tenders need the Ministry activation; setup is allowed before it, operations are not', async () => {
  const x = await tendersWorld({ activate: { tenders: ['a'] } });
  const { ok, req, who } = x;
  assert.equal((await ok(req('/v1/tenders', await who.officer('b')), 200)).moduleState, 'not_requested');
  const v = await req('/v1/tenders/vendors', await who.officer('b'), { requestKey: x.w.next('ven'), name: 'Synthetic Builders', registrationRef: 'SYN-REG-3333', city: 'Mysuru', categories: 'works' });
  assert.equal(v.status, 201, 'setup is allowed before activation');
  const t = await x.create({}, 'b');
  await ok(req('/v1/tenders/route', await who.officer('b'), { tender: t.id }), 200);
  await ok(req('/v1/tenders/sanction', await who.sanction('b'), { tender: t.id, decision: 'approve', reason: 'Synthetic sanction' }), 200);
  assert.equal(refusalOf(await req('/v1/tenders/publish', await who.officer('b'), { tender: t.id })), 'tenders_module_not_active');
  const m = await x.ministry();
  const suspend = await ok(req('/v1/hospitality/module/propose', m.operator, { temple: 'syn-temple-a', module: 'tenders', state: 'suspended', reason: 'Synthetic suspension' }));
  await ok(req('/v1/hospitality/module/decide', m.approver, { change: suspend.change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  const ta = await x.published({}, 'a').catch(() => null);
  assert.equal(ta, null);
});

test('the public notice shows published tenders without bids or evaluations, and nothing for a temple without the module', async () => {
  const x = await tendersWorld({ activate: { tenders: ['a'] } });
  const { ok, req, who, h } = x;
  const t = await x.published();
  const code = h.registryStore.temples.get('syn-temple-a')!.registryCode;
  const draft = await x.create({ code: 'TND-2' });
  const v = await x.vendor(1);
  await ok(x.bid(t, v));
  const pub = await req('/v1/public/temples/' + code + '/tenders', '');
  assert.equal(pub.status, 200, pub.text);
  const body = pub.json();
  assert.deepEqual(body.tenders.map((r: { number: string }) => r.number), [t.number], 'only published tenders');
  assert.equal(body.tenders[0].bidsReceived, null, 'the number of bids is shown only after the opening');
  for (const secret of ['rates', 'DD-', 'Synthetic Builders', draft.number, 'demo-tender']) assert.ok(!pub.text.includes(secret), 'withheld: ' + secret);
  const codeB = h.registryStore.temples.get('syn-temple-b')!.registryCode;
  assert.equal((await req('/v1/public/temples/' + codeB + '/tenders', '')).status, 404);
  void who;
});

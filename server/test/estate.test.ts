// Temple property and lease revenue (module 9): register a property → propose a lease → independent approval (self-approval refused) →
// one demand per lease and period → manual receipts with part payment, no double posting and no over-allocation → reconciliation of
// demanded, received, outstanding and overdue against the receipt trail and the journal; temple isolation, Ministry scope without lessee
// details, retries and races, and the audit trail (allowed and refused) linked by record and forwarded to the reporting mart.
// Clock: 2027-01-10 10:00 IST (test/hospitality-world.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoAssetCustodian, demoLogin } from '../dev/demo.ts';
import { reconcile } from '../src/estate.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { upiPaid } from './upi-helper.ts';

async function estateWorld() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], estate: ['a', 'b'] } });
  const h = w.h;
  w.minute();
  const clerk = { a: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a'), b: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-b') };
  const approver = w.rateApprover;                                                     // demo-approver, appointed-administrator at A and B
  const selfClerk = await h.signIn(demoLogin, 'asset-custodian@temple-a');           // demo-operator as estate clerk
  const selfApprover = w.selfRateApprover;                                             // demo-operator as appointed administrator of A
  const accountant = { a: await h.signIn(demoLogin, 'accountant@temple-a'), b: '' };
  w.minute();
  accountant.b = await h.signIn(demoLogin, 'accountant@temple-b');
  const ministry1 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
  const ministry2 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2');
  const finance = w.ministryFinance;
  let ref = 0;
  const property = (fields: Record<string, unknown> = {}, who = clerk.a) => h.request('/v1/estate/properties', who, { requestKey: w.next('prp'), reference: 'SYN-KHATA-' + (++ref),
    name: 'Shop No. ' + ref + ', car street', kind: 'shop', location: 'Car street, south side', areaSqm: '18', ...fields });
  const propose = (prop: string, fields: Record<string, unknown> = {}, who = clerk.a) => h.request('/v1/estate/leases', who, { property: prop, requestKey: w.next('lse'),
    lesseeName: 'Synthetic Flower Stores', lesseeKind: 'organisation', lesseePhone: '9000012345', purpose: 'Flower and pooja shop', rent: '4500', startMonth: '2026-11', termMonths: '12', dueDay: '5', ...fields });
  const decide = (lease: string, decision = 'approve', who = approver.a) => h.request('/v1/estate/leases/decide', who, { lease, decision, reason: 'Approved under the synthetic instrument' });
  const demand = (lease: string, period: string, fields: Record<string, unknown> = {}, who = clerk.a) => h.request('/v1/estate/demands', who, { lease, period, requestKey: w.next('dmd'), ...fields });
  const receipt = (dem: string, amount: string, fields: Record<string, unknown> = {}, who = accountant.a) => h.request('/v1/estate/receipts', who, { demand: dem, amount, mode: 'cash', requestKey: w.next('rrc'), ...fields });
  const events = async () => (await h.events()).filter(e => e.action.startsWith('estate.'));
  const activeLease = async (fields: Record<string, unknown> = {}, who = clerk.a, by = approver.a) => {
    const p = (await w.ok(property({}, who))).property;
    const l = (await w.ok(propose(p.id, fields, who))).lease;
    await w.ok(decide(l.id, 'approve', by), 200);
    return { p, l };
  };
  return { w, h, clerk, approver, selfClerk, selfApprover, accountant, ministry1, ministry2, finance, property, propose, decide, demand, receipt, events, activeLease };
}

test('lease journey: property, lease proposal, independent activation, one demand per period, part payments, reconciliation and the linked audit trail', async () => {
  const x = await estateWorld();
  const { w, h } = x;
  // 1. Property: permanent temple-scoped number and the temple's own reference; the same request replays; the reference is unique per temple.
  const body = { requestKey: 'prp-fixed-key-0001', reference: 'SYN-KHATA-101/1', name: 'Shop No. 1, car street', kind: 'shop', location: 'Car street, south side', areaSqm: '18' };
  const created = await h.request('/v1/estate/properties', x.clerk.a, body);
  assert.equal(created.status, 201, created.text);
  const prop = created.json().property;
  assert.match(prop.number, new RegExp('^' + w.code('a').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/PRP/000001$'));
  assert.equal(prop.status, 'vacant');
  const again = await h.request('/v1/estate/properties', x.clerk.a, body);
  assert.equal(again.status, 200); assert.equal(again.json().property.id, prop.id); assert.equal(again.json().replayed, true);
  assert.equal((await h.request('/v1/estate/properties', x.clerk.a, { ...body, name: 'Other shop' })).json().error, 'request_key_reused');
  assert.equal((await x.property({ reference: 'SYN-KHATA-101/1' })).json().error, 'property_reference_taken');
  assert.equal((await x.property({}, x.accountant.a)).status, 403, 'the accountant does not register property');
  // 2. Lease proposal by the estate clerk: due schedule, still proposed; no demand before activation.
  const lease = (await w.ok(x.propose(prop.id))).lease;
  assert.match(lease.number, /\/LSE\/000001$/); assert.equal(lease.status, 'proposed');
  assert.equal(lease.endMonth, '2027-10'); assert.equal(lease.schedule.length, 12); assert.deepEqual(lease.schedule[0], { period: '2026-11', dueOn: '2026-11-05' });
  assert.equal(lease.lessee.phone, '••••••2345', 'the lessee phone is masked');
  assert.equal((await x.demand(lease.id, '2026-11')).json().error, 'lease_not_active');
  assert.equal((await x.propose(prop.id)).json().error, 'property_has_open_lease');
  for (const [fields, error] of [[{ rent: '0' }, 'invalid_rent'], [{ termMonths: '61' }, 'invalid_term'], [{ dueDay: '30' }, 'invalid_due_day'], [{ startMonth: '2025-06' }, 'invalid_start_month'], [{ lesseeName: '' }, 'lessee_required']] as const) {
    assert.equal((await x.propose(prop.id, fields)).json().error, error);
  }
  // 3. Activation: the clerk and the accountant cannot approve; an approver who proposed it is refused (self-approval); demo-approver approves.
  assert.equal((await x.decide(lease.id, 'approve', x.clerk.a)).status, 403);
  assert.equal((await x.decide(lease.id, 'approve', x.accountant.a)).status, 403);
  const own = (await w.ok(x.propose((await w.ok(x.property({}, x.selfClerk))).property.id, {}, x.selfClerk))).lease;
  const selfDecision = await x.decide(own.id, 'approve', x.selfApprover);
  assert.equal(selfDecision.status, 403); assert.equal(selfDecision.json().error, 'self_review_refused');
  const approved = await w.ok(x.decide(lease.id), 200);
  assert.equal(approved.lease.status, 'active'); assert.equal(approved.lease.decision.by, demoApprover); assert.match(approved.lease.decision.authorityReference, /^SYN-AUTH-/);
  assert.equal((await x.decide(lease.id)).json().error, 'lease_already_decided');
  assert.equal((await w.ok(h.request('/v1/estate/property?id=' + prop.id, x.clerk.a), 200)).property.status, 'leased');
  // 4. Demands: exactly once per lease and period; the same request replays; another request for the same period is refused.
  const d1 = await w.ok(x.demand(lease.id, '2026-11', { requestKey: 'dmd-fixed-key-0001' }));
  assert.match(d1.demand.number, /\/DMD\/000001$/); assert.equal(d1.demand.amountMinor, 450000); assert.equal(d1.demand.dueOn, '2026-11-05');
  const replay = await x.demand(lease.id, '2026-11', { requestKey: 'dmd-fixed-key-0001' });
  assert.equal(replay.status, 200); assert.equal(replay.json().demand.id, d1.demand.id);
  const dup = await x.demand(lease.id, '2026-11');
  assert.equal(dup.status, 409); assert.equal(dup.json().error, 'demand_already_raised');
  assert.equal((await x.demand(lease.id, '2027-02')).json().error, 'period_not_started');
  assert.equal((await x.demand(lease.id, '2027-11')).json().error, 'period_outside_term');
  assert.equal((await x.demand(lease.id, '2026-12', {}, x.accountant.a)).status, 403, 'the accountant does not raise demands');
  const d2 = (await w.ok(x.demand(lease.id, '2026-12'))).demand;
  const d3 = (await w.ok(x.demand(lease.id, '2027-01'))).demand;
  // 5. Receipts: part payment, retry without double posting, over-allocation refused, settle, nothing more accepted.
  const part = await w.ok(x.receipt(d1.demand.id, '2000', { requestKey: 'rrc-fixed-key-0001' }));
  assert.match(part.receipt.number, /\/RRC\/000001$/); assert.equal(part.demand.status, 'part_paid'); assert.equal(part.receipt.outstandingAfterMinor, 250000);
  assert.equal(part.receipt.source, 'synthetic');
  const retried = await x.receipt(d1.demand.id, '2000', { requestKey: 'rrc-fixed-key-0001' });
  assert.equal(retried.status, 200); assert.equal(retried.json().receipt.id, part.receipt.id); assert.equal(retried.json().replayed, true);
  assert.equal((await x.receipt(d1.demand.id, '2100', { requestKey: 'rrc-fixed-key-0001' })).json().error, 'request_key_reused');
  const over = await x.receipt(d1.demand.id, '3000');
  assert.equal(over.status, 409); assert.equal(over.json().error, 'over_allocation');
  assert.equal((await x.receipt(d1.demand.id, '100', { mode: 'upi' })).json().error, 'upi_payment_required');
  assert.equal((await x.receipt(d1.demand.id, '100', { receivedOn: '2027-01-11' })).json().error, 'invalid_received_date');
  assert.equal((await x.receipt(d1.demand.id, '100', {}, x.clerk.a)).status, 403, 'the clerk does not record receipts');
  const settle = await w.ok(x.receipt(d1.demand.id, '2500', { mode: 'upi', reference: await upiPaid(x.h, x.accountant.a, '2500') }));
  assert.equal(settle.demand.status, 'paid'); assert.equal(settle.demand.receivedMinor, 450000);
  assert.equal((await x.receipt(d1.demand.id, '1')).json().error, 'demand_already_paid');
  await w.ok(x.receipt(d2.id, '1000'));
  // 6. Reconciliation: 3 × ₹4,500 demanded, ₹5,500 received, ₹8,000 outstanding, all of it overdue on 2027-01-10 (due dates 5 Nov, 5 Dec, 5 Jan).
  const rec = await w.ok(h.request('/v1/estate/reconciliation', x.accountant.a), 200);
  assert.equal(rec.demandedMinor, 1350000); assert.equal(rec.receivedMinor, 550000); assert.equal(rec.outstandingMinor, 800000);
  assert.equal(rec.overdueMinor, 800000); assert.equal(rec.overdueDemands, 2); assert.equal(rec.oldestDaysPastDue, 36);
  assert.deepEqual(rec.ageing.map((a: { amountMinor: number }) => a.amountMinor), [450000, 350000, 0]);
  assert.deepEqual(rec.books, { receivableMinor: 800000, incomeMinor: 1350000, cashAndBankMinor: 550000, balanced: true, depositsHeldMinor: 0, taxPayableMinor: 0, lateFeeIncomeMinor: 0 });
  assert.equal(rec.reconciled, true, JSON.stringify(rec.exceptions));
  assert.equal(rec.leases.find((l: { id: string }) => l.id === lease.id).outstandingMinor, 800000);
  // Exactly one journal entry per demand and per receipt (the replays posted nothing).
  const journal = await h.hospitalityStore.find('estateJournal', { institution: w.temple('a') });
  assert.equal(journal.length, 6); assert.equal(new Set(journal.map(e => e.sourceKey)).size, 6);
  // The reconciler flags a receipt trail that does not match the demand (defence in depth for imported or altered data).
  const tampered = reconcile([{ ...d3, receivedMinor: 100 }], [], journal.filter(e => e.refs.demand === d3.id), '2027-01-10');
  assert.equal(tampered.reconciled, false); assert.ok(tampered.exceptions.some(e => e.kind === 'receipts_do_not_match_demand'));
  // 7. Lineage: every allowed and refused action is on the evidence chain, linked by record, and forwarded to the mart.
  const ev = await x.events();
  const on = (action: string, record: string, outcome = 'allowed') => ev.filter(e => e.action === action && e.record === record && e.outcome === outcome);
  assert.equal(on('estate.property.register', prop.id).length, 2, 'registration and its replay');
  assert.equal(on('estate.lease.propose', lease.id).length, 1);
  assert.equal(on('estate.lease.approve', lease.id)[0].detail?.proposedBy, demoAssetCustodian);
  assert.equal(on('estate.lease.decide', own.id, 'denied')[0].reason, 'self_review_refused');
  assert.equal(on('estate.demand.raise', lease.id, 'denied').map(e => e.reason).sort().join(','), 'demand_already_raised,lease_not_active,period_not_started,period_outside_term,permission_denied', 'the accountant\'s refused demand included');
  assert.equal(on('estate.receipt.record', d1.demand.id, 'denied').map(e => e.reason).sort().join(','), 'demand_already_paid,invalid_received_date,over_allocation,permission_denied,request_key_reused', '(a UPI receipt without a confirmed payment is refused before the module, as upi.collect.claim); the clerk\'s refused receipt included');
  assert.equal(on('estate.receipt.record', part.receipt.id).length, 2, 'the receipt and its replay');
  const drawer = await w.ok(h.request('/v1/estate/lease?id=' + lease.id, x.clerk.a), 200);
  const actions = new Set(drawer.events.map((e: { action: string }) => e.action));
  for (const a of ['estate.property.register', 'estate.lease.propose', 'estate.lease.approve', 'estate.demand.raise', 'estate.receipt.record']) assert.ok(actions.has(a), a);
  assert.ok(drawer.events.some((e: { outcome: string; reason: string }) => e.outcome === 'denied' && e.reason === 'demand_already_raised'));
  assert.equal(drawer.schedule.filter((s: { raisable: boolean }) => s.raisable).length, 0);
  assert.equal(drawer.reconciliation.reconciled, true);
  const forwarded = await h.reporting.dev.forward();
  assert.equal(forwarded.pending, 0);
  const rows = await h.reporting.rows();
  for (const a of ['estate.property.register', 'estate.lease.approve', 'estate.demand.raise', 'estate.receipt.record']) assert.ok(rows.some(r => r.action === a), 'mart ' + a);
  assert.ok(rows.some(r => r.action === 'estate.receipt.record' && r.outcome === 'denied'));
  // 8. Pages render in the right drawer.
  const page = await h.request('/temple/estate/rent', x.accountant.a);
  assert.equal(page.status, 200); assert.match(page.text, /data-estate-reconciliation="1350000\|550000\|800000\|800000\|reconciled"/); assert.match(page.text, /data-estate-pending/);
  assert.match((await h.request('/temple/estate/leases/' + lease.id, x.approver.a)).text, /data-lease-detail="[^"]+:active"/);
  assert.match((await h.request('/temple/estate/demands/' + d2.id, x.accountant.a)).text, /data-form="receipt-record"/);
  assert.match((await h.request('/temple/estate/leases/' + own.id, x.selfApprover)).text, /data-decide-blocked/);
  assert.match((await h.request('/temple/estate/properties/' + prop.id, x.clerk.a)).text, /data-property-detail="[^"]+:leased"/);
});

test('rejection and authority limits: a rejected lease frees the property; rent above the approver\'s instrument is refused', async () => {
  const x = await estateWorld();
  const { w } = x;
  const prop = (await w.ok(x.property())).property;
  const first = (await w.ok(x.propose(prop.id))).lease;
  const rejected = await w.ok(x.decide(first.id, 'reject'), 200);
  assert.equal(rejected.lease.status, 'rejected'); assert.equal(rejected.lease.open, undefined);
  assert.equal((await x.demand(first.id, '2026-11')).json().error, 'lease_not_active');
  // The property is still vacant and can be proposed again; a monthly rent above the synthetic ₹50,000 instrument cannot be approved by it.
  const big = (await w.ok(x.propose(prop.id, { rent: '60000' }))).lease;
  const limited = await x.decide(big.id);
  assert.equal(limited.status, 403); assert.equal(limited.json().error, 'authority_limit_exceeded');
  assert.equal((await x.events()).filter(e => e.action === 'estate.lease.decide' && e.reason === 'authority_limit_exceeded').length, 1);
});

test('temple isolation and Ministry scope: own records only; jurisdiction-scoped arrears without lessee details', async () => {
  const x = await estateWorld();
  const { w, h } = x;
  const { l } = await x.activeLease();
  const dA = (await w.ok(x.demand(l.id, '2026-11'))).demand;
  await w.ok(x.receipt(dA.id, '1500'));
  const { l: lB } = await x.activeLease({ rent: '3000', startMonth: '2026-12' }, x.clerk.b, x.approver.b);
  await w.ok(x.demand(lB.id, '2026-12', {}, x.clerk.b));
  // Temple B staff see only temple B, and cannot act on temple A records (refused like missing ones).
  const ownB = await w.ok(h.request('/v1/estate', x.clerk.b), 200);
  assert.equal(ownB.leases.length, 1); assert.equal(ownB.leases[0].id, lB.id);
  assert.ok(!JSON.stringify(ownB).includes(l.id));
  assert.equal((await h.request('/v1/estate/lease?id=' + l.id, x.clerk.b)).status, 403);
  assert.equal((await h.request('/v1/estate/demand?id=' + dA.id, x.accountant.b)).status, 403);
  assert.equal((await x.receipt(dA.id, '100', {}, x.accountant.b)).status, 403);
  assert.equal((await x.demand(l.id, '2026-12', {}, x.clerk.b)).status, 403);
  assert.equal((await x.decide(l.id, 'approve', x.approver.b)).status, 403);
  assert.equal((await h.request('/temple/estate/leases/' + l.id, x.clerk.b)).status, 403);
  const refused = (await x.events()).filter(e => e.outcome === 'denied' && e.institution === w.temple('b') && e.reason === 'temple_scope_mismatch');
  assert.ok(refused.length >= 4, 'cross-temple attempts are evidenced in the actor\'s own temple');
  // Temple staff without estate permissions have no page.
  assert.equal((await h.request('/v1/estate', w.gate)).status, 403);
  // Ministry: district 1 sees temples A and B; district 2 does not see A; the state finance reviewer sees both. No lessee names or phones.
  const m1 = await w.ok(h.request('/v1/ministry/estate', x.ministry1), 200);
  const rowA = m1.rows.find((r: { temple: { id: string } }) => r.temple.id === w.temple('a'));
  const rowB = m1.rows.find((r: { temple: { id: string } }) => r.temple.id === w.temple('b'));
  assert.equal(rowA.outstandingMinor, 300000); assert.equal(rowA.overdueMinor, 300000); assert.equal(rowA.oldestDaysPastDue, 66); assert.equal(rowA.reconciled, true);
  assert.equal(rowB.outstandingMinor, 300000); assert.equal(rowB.activeLeases, 1);
  const drill = await w.ok(h.request('/v1/ministry/estate/temple?temple=' + w.temple('a'), x.ministry1), 200);
  assert.equal(drill.leases[0].number, l.number); assert.equal(drill.leases[0].overdueMinor, 300000);
  assert.ok(!/Synthetic Flower Stores|9000012345|2345/.test(JSON.stringify(drill)) && !/Synthetic Flower Stores/.test(JSON.stringify(m1)), 'no lessee details for the Ministry');
  const m2 = await w.ok(h.request('/v1/ministry/estate', x.ministry2), 200);
  assert.ok(!m2.rows.some((r: { temple: { id: string } }) => r.temple.id === w.temple('a')));
  assert.equal((await h.request('/v1/ministry/estate/temple?temple=' + w.temple('a'), x.ministry2)).status, 403);
  const fin = await w.ok(h.request('/v1/ministry/estate', x.finance), 200);
  assert.ok(fin.rows.some((r: { temple: { id: string } }) => r.temple.id === w.temple('a')));
  assert.equal((await h.request('/v1/ministry/estate', x.clerk.a)).status, 403, 'temple staff have no Ministry view');
  assert.equal((await h.request('/v1/estate', x.ministry1)).status, 403, 'the Ministry has no temple register view');
  assert.ok((await x.events()).some(e => e.action === 'estate.oversight.temple.read' && e.outcome === 'denied'));
  // Ministry pages.
  assert.match((await h.request('/ministry/estate', x.ministry1)).text, /data-ministry-estate-table/);
  assert.match((await h.request('/ministry/estate/temples/' + w.temple('a'), x.ministry1)).text, /data-ministry-temple-leases/);
  assert.equal((await h.request('/ministry/estate/temples/' + w.temple('a'), x.ministry2)).status, 403);
});

test('retries and concurrency: one property per key, one open lease per property, one demand per period, no over-allocation under racing receipts', async () => {
  const x = await estateWorld();
  const { w, h } = x;
  const body = { requestKey: 'prp-race-key-0001', reference: 'SYN-RACE-1', name: 'Race shop', kind: 'shop', location: 'Car street' };
  const [p1, p2] = await Promise.all([h.request('/v1/estate/properties', x.clerk.a, body), h.request('/v1/estate/properties', x.clerk.a, body)]);
  assert.deepEqual([p1.status, p2.status].sort(), [200, 201]); assert.equal(p1.json().property.id, p2.json().property.id);
  const prop = p1.json().property;
  // Concurrent proposals with different keys: exactly one open lease.
  const proposals = await Promise.all([1, 2, 3].map(() => x.propose(prop.id)));
  assert.deepEqual(proposals.map(p => p.status).sort(), [201, 409, 409]);
  const lease = proposals.find(p => p.status === 201)!.json().lease;
  // Concurrent approvals: one decision.
  const [a1, a2] = await Promise.all([x.decide(lease.id), x.decide(lease.id)]);
  assert.deepEqual([a1.status, a2.status].sort(), [200, 409]);
  // Concurrent demands for one period with different keys: exactly one demand and one journal entry.
  const demands = await Promise.all([1, 2, 3, 4].map(() => x.demand(lease.id, '2026-11')));
  assert.deepEqual(demands.map(d => d.status).sort(), [201, 409, 409, 409]);
  const dem = demands.find(d => d.status === 201)!.json().demand;
  // Concurrent receipts of ₹2,000 against ₹4,500: at most two are accepted; the rest are refused; the total never exceeds the demand.
  const racing = await Promise.all([1, 2, 3, 4, 5].map(() => x.receipt(dem.id, '2000')));
  const accepted = racing.filter(r => r.status === 201);
  assert.equal(accepted.length, 2, racing.map(r => r.status + ':' + (r.json().error ?? '')).join(' '));
  assert.ok(racing.filter(r => r.status !== 201).every(r => r.status === 409 && ['over_allocation', 'concurrent_change_retry'].includes(r.json().error)));
  // The same receipt submitted twice at once (same key): one receipt.
  const key = { requestKey: 'rrc-race-key-0001' };
  const [s1, s2] = await Promise.all([x.receipt(dem.id, '500', key), x.receipt(dem.id, '500', key)]);
  assert.deepEqual([s1.status, s2.status].sort(), [200, 201]); assert.equal(s1.json().receipt.id, s2.json().receipt.id);
  const final = await w.ok(h.request('/v1/estate/demand?id=' + dem.id, x.accountant.a), 200);
  assert.equal(final.demand.receivedMinor, 450000); assert.equal(final.demand.status, 'paid'); assert.equal(final.receipts.length, 3);
  const rec = await w.ok(h.request('/v1/estate/reconciliation', x.accountant.a), 200);
  assert.equal(rec.reconciled, true, JSON.stringify(rec.exceptions)); assert.equal(rec.outstandingMinor, 0);
  assert.equal((await h.hospitalityStore.find('estateJournal', { institution: w.temple('a') })).length, 4, 'one demand entry and three receipt entries');
});

test('rent demand with a missing or unrelated lease remains readable without a receipt form', async () => {
  const x = await estateWorld();
  const { h, w } = x;
  const { l } = await x.activeLease();
  const d = (await w.ok(x.demand(l.id, '2026-11'))).demand;
  const { l: other } = await x.activeLease({ lesseeName: 'Unrelated tenant' }, x.clerk.b, x.approver.b);
  for (const leaseId of ['unlinked-import', other.id]) {
    await h.hospitalityStore.transact(async tx => {
      assert.ok(await tx.update('rentDemands', d.id, {}, { leaseId }));
    });
    const detail = await w.ok(h.request('/v1/estate/demand?id=' + d.id, x.accountant.a), 200);
    assert.equal(detail.lease, null);
    assert.equal(detail.can.receipt, false);
    const page = await h.request('/temple/estate/demands/' + d.id, x.accountant.a);
    assert.equal(page.status, 200);
    assert.match(page.text, /Lease details unavailable/);
    assert.doesNotMatch(page.text, /Unrelated tenant|data-form="receipt-record"/);
  }
});

// Regression (Shashi, 2026-12-20): the card named the approver, but the approver saw no button and the bell said nothing, because the rent was above the
// limit on their authority order. The named approver must always either have the decision on the lease page and in the bell, or be told exactly why not.
test('the named lease approver sees the decision and the bell count, or is told the rent is above their limit', async () => {
  const x = await estateWorld();
  const { w, h } = x;
  const bell = async (who: string) => {
    const page = await h.request('/temple', who);
    const scope = page.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const reply = await h.once('/temple/workload?approvals=1', who, undefined, { 'x-work-scope': scope });
    assert.equal(reply.status, 200);
    return reply.json().approvals as { label?: string; title?: string; href: string }[];
  };
  const prop = (await w.ok(x.property())).property;
  const normal = (await w.ok(x.propose(prop.id))).lease;                       // ₹4,500 a month: inside the synthetic ₹50,000 order
  // 1. Inside the limit: the approver's lease page has the approve and reject forms, Property today has the decision, and the bell counts it.
  const lease = await h.request('/temple/estate/leases/' + normal.id, x.approver.a);
  assert.equal(lease.status, 200);
  assert.match(lease.text, /data-estate-decision/); assert.match(lease.text, /name="decision" value="approve"/); assert.doesNotMatch(lease.text, /data-over-limit/);
  assert.match(JSON.stringify(await bell(x.approver.a)), new RegExp(normal.id));
  assert.match((await h.request('/temple/estate', x.approver.a)).text, /data-estate-decision|data-estate-decide/);
  // 2. The proposer (clerk) is never counted and never gets the button.
  assert.doesNotMatch(JSON.stringify(await bell(x.clerk.a)), new RegExp(normal.id));
  assert.doesNotMatch((await h.request('/temple/estate/leases/' + normal.id, x.clerk.a)).text, /name="decision" value="approve"/);
  await w.ok(x.decide(normal.id), 200);
  // 3. Above the limit: no approve form (the service would refuse), but the lease page, Property today and the bell all say so.
  const prop2 = (await w.ok(x.property())).property;
  const big = (await w.ok(x.propose(prop2.id, { rent: '60000' }))).lease;
  const bigPage = await h.request('/temple/estate/leases/' + big.id, x.approver.a);
  assert.match(bigPage.text, /data-over-limit/); assert.match(bigPage.text, /above your approval limit/i); assert.doesNotMatch(bigPage.text, /name="decision" value="approve"/);
  assert.match(bigPage.text, /₹50,000\.00 a month/);
  assert.match((await h.request('/temple/estate', x.approver.a)).text, new RegExp(`data-estate-over-limit="${big.number.replace(/[/]/g, '\\/')}"`));
  const items = await bell(x.approver.a);
  assert.ok(items.some(i => i.href.includes(big.id)), 'the bell lists the lease above the limit');
  assert.equal((await x.decide(big.id)).json().error, 'authority_limit_exceeded');
});

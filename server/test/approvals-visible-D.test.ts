// EO approvals are visible, part D (2026-12-20): calendar and rituals, property and leases (everything but the plain lease decision), users and roles, modules.
// For each approval a worker or administrator can raise, the Executive Officer of an EO-final temple finds the control on the item page, the item in the module's own
// page and in the approval bell, the counts agree, and the EO can really decide it. Amounts are above ₹50,000 where the item has one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoAccessAdmin, demoModuleAdmin, demoCleaner, demoContractor, demoFinanceApprover, demoLogin, demoPriest, demoSanitationAccountant, demoSecondCounter } from '../dev/demo.ts';
import { eoWorld, withEo } from './eo-world.ts';
import { lifecycleWorld } from './estate-world.ts';
import { ritualWorld } from './ritual-world.ts';

test('Rituals: a seva rate and a priest pay statement above ₹50,000 wait for the EO (page, bell, item), and the EO can decide both', async () => {
  const x = await ritualWorld();
  const { w, h, officer, lead } = x;
  const e = await withEo(w);
  const req = (path: string, who: string, body?: Record<string, unknown>) => h.request(path, who, body);
  // Rate: proposed by the module's officer (another person than the EO).
  const rate = (await w.ok(req('/v1/ritual-ops/rates', officer.a, { requestKey: w.next('rrt'), seva: x.S.rudra.id, amount: '5000', effectiveFrom: '2027-01-01', reason: 'Synthetic rate for local verification' }))).rate;
  const page = await h.request('/temple/ritual-operations', e.eo);
  assert.match(page.text, /rate-decide/, 'the EO sees Approve/Decline for the rate on the ritual operations page');
  assert.equal((await e.bell()).filter(i => i.href.includes(rate.id)).length, 1, 'the bell lists the rate');
  assert.equal((await e.work()).approvals.filter(i => i.href.includes(rate.id)).length, 1);
  assert.equal((await req('/v1/ritual-ops/rates/decide', e.eo, { rate: rate.id, outcome: 'approved', note: 'Approved by the EO' })).json().rate.status, 'approved');
  assert.equal((await e.bell()).filter(i => i.href.includes(rate.id)).length, 0);
  // Statement: 11 rituals of ₹5,000 in January, prepared by the accountant in February.
  const occ: string[] = [];
  for (let i = 0; i < 11; i++) {
    const o = await x.once({ date: '2027-01-11', start: String(5 + i).padStart(2, '0') + ':00' });
    assert.equal((await x.assign(o.id, demoPriest)).status, 200);
    occ.push(o.id);
  }
  h.advance(24 * 3_600_000 + 5 * 3_600_000); h.resetSessions(); w.minute();
  const priest = await h.signIn(demoPriest, 'ritual-worker@temple-a');
  for (const id of occ) assert.equal((await x.fulfil(id, {}, priest)).status, 200);
  h.advance(22 * 86_400_000); h.resetSessions(); w.minute();
  const acc = await h.signIn(demoSanitationAccountant, 'accountant@temple-a');
  const st = (await w.ok(req('/v1/ritual-ops/statements', acc, { requestKey: w.next('prm'), priest: demoPriest, month: '2027-01' }))).statement;
  assert.ok(st.amountMinor > 5_000_000, 'the statement is above ₹50,000: ' + st.amountMinor);
  const e2 = await withEo(w);
  const item = await h.request('/temple/ritual-operations/statements/' + st.id, e2.eo);
  assert.match(item.text, /statement-decide/, 'the EO sees Approve/Reject on the statement');
  assert.match((await h.request('/temple/ritual-operations', e2.eo)).text, /statement-decide/);
  assert.equal((await e2.bell()).filter(i => i.href.includes(st.id)).length, 1, 'the bell lists the statement');
  assert.equal((await e2.work()).approvals.filter(i => i.href.includes(st.id)).length, 1);
  assert.equal((await req('/v1/ritual-ops/statements/decide', e2.eo, { statement: st.id, outcome: 'approved', note: 'Checked against the register' })).json().statement.status, 'approved');
  assert.equal((await e2.bell()).filter(i => i.href.includes(st.id)).length, 0);
});

test('Rituals: a priest qualification recorded by staff waits for the EO to verify (page, bell, item), and the EO can verify it', async () => {
  const x = await ritualWorld();
  const { w, h } = x;
  const e = await withEo(w);
  w.minute();
  const recorder = await h.signIn(demoLogin, 'access-administrator@temple-a');
  const q = (await w.ok(h.request('/v1/rituals/qualifications', recorder, { requestKey: w.next('qal'), person: demoPriest, code: 'agama-shaiva', evidence: 'SYN-CERT-1' }))).qualification;
  const page = await h.request('/temple/rituals/qualifications', e.eo);
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, /data-form="qualification-verify-/, 'the EO sees Verify on the qualifications page');
  assert.equal((await e.bell()).filter(i => i.href.includes('qualification')).length, 1, JSON.stringify(await e.bell()));
  assert.equal((await e.work()).approvals.filter(i => i.href.includes('qualification')).length, 1);
  await w.ok(h.request('/v1/rituals/qualifications/verify', e.eo, { qualification: q.id }), 200);
});

// ---- Property and leases ----
// A lease of ₹1,00,000 a month, proposed by the clerk and approved by the EO, so every later record is above ₹50,000.
async function bigLease(x: Awaited<ReturnType<typeof lifecycleWorld>>, eo: string, fields: Record<string, unknown> = {}) {
  const p = await x.property();
  const l = (await x.w.ok(x.h.request('/v1/estate/leases', x.clerk.a, { property: p.id, requestKey: x.w.next('lse'), lesseeName: 'SR Enterprise', lesseeKind: 'organisation', purpose: 'Parking',
    rent: '100000', startMonth: '2026-01', termMonths: '24', dueDay: '5', ...fields }))).lease;
  await x.w.ok(x.h.request('/v1/estate/leases/decide', eo, { lease: l.id, decision: 'approve', reason: 'Approved by the EO' }), 200);
  return { p, l };
}
// What the EO must find for a lifecycle record: the decision control on the record page, the record in the bell and in the work list, and a working decision.
async function seenByEo(x: Awaited<ReturnType<typeof lifecycleWorld>>, e: Awaited<ReturnType<typeof withEo>>, record: { id: string }, control: RegExp, decide: () => Promise<{ status: number; text: string }>) {
  const view = (await x.h.request('/v1/estate/record?id=' + record.id, e.eo)).json();
  assert.equal(view.can.decide, true, 'the record page offers the decision to the EO');
  const page = await x.h.request('/temple/estate/records/' + record.id, e.eo);
  assert.match(page.text, control, 'the decision control is on the record page');
  assert.equal((await e.bell()).filter(i => i.href.includes(record.id)).length, 1, 'the bell lists it: ' + JSON.stringify(await e.bell()));
  assert.equal((await e.work()).approvals.filter(i => i.href.includes(record.id)).length, 1, 'the work list has it');
  const r = await decide();
  assert.equal(r.status, 200, r.text);
  assert.equal((await e.bell()).filter(i => i.href.includes(record.id)).length, 0, 'decided, so gone from the bell');
}

test('Property: a lease renewal and a rent revision above ₹50,000 wait for the EO (record page, bell) and the EO can approve them', async () => {
  const x = await lifecycleWorld();
  const e = await withEo(x.w);
  const { h, w, post } = x;
  const ending = (await bigLease(x, e.eo, { startMonth: '2026-03', termMonths: '12' })).l;
  const renewal = (await w.ok(post('/v1/estate/renewals', x.clerk.a, { lease: ending.id, months: '12', rent: '108000', reason: 'Renewal for another year at 8 %' }))).record;
  await seenByEo(x, e, renewal, /renewal-approve/, () => h.request('/v1/estate/renewals/decide', e.eo, { renewal: renewal.id, decision: 'approve', reason: 'Renewal approved' }));
  const running = (await bigLease(x, e.eo)).l;
  const revision = (await w.ok(post('/v1/estate/revisions', x.clerk.a, { lease: running.id, fromMonth: '2027-02', rent: '110000', reason: 'Market revision of 10 %' }))).record;
  await seenByEo(x, e, revision, /revision-approve/, () => h.request('/v1/estate/revisions/decide', e.eo, { revision: revision.id, decision: 'approve', reason: 'Revision approved' }));
});

test('Property: a lease closure request waits for the EO (record page, bell) and the EO can approve it', async () => {
  const x = await lifecycleWorld();
  const e = await withEo(x.w);
  const { h, w, post } = x;
  const { l } = await bigLease(x, e.eo);
  const closure = (await w.ok(post('/v1/estate/closures', x.clerk.a, { lease: l.id, kind: 'surrender', lastMonth: '2027-01', reason: 'Lessee surrenders the shop' }))).closure;
  await seenByEo(x, e, closure, /closure-approve/, () => h.request('/v1/estate/closures/decide', e.eo, { closure: closure.id, decision: 'approve', reason: 'Surrender accepted' }));
});

test('Property: an auction with a bid above ₹50,000 and a reported encroachment wait for the EO (record page, bell) and the EO can decide them', async () => {
  const x = await lifecycleWorld();
  const e = await withEo(x.w);
  const { h, w, post } = x;
  const p = await x.property();
  const auction = (await w.ok(post('/v1/estate/auctions', x.clerk.a, { property: p.id, reserveRent: '100000', startMonth: '2027-02', termMonths: '11', closesOn: '2027-01-20', purpose: 'Pooja articles shop' }))).record;
  for (const [name, amount] of [['Synthetic Bidder One', '100000'], ['Synthetic Bidder Two', '106000']]) await w.ok(post('/v1/estate/auctions/bids', x.clerk.a, { auction: auction.id, bidderName: name, amount, bidderPhone: '9000011111' }));
  await seenByEo(x, e, auction, /auction-approve/, () => h.request('/v1/estate/auctions/close', e.eo, { auction: auction.id, decision: 'close', reason: 'Highest bid accepted' }));
  const p2 = await x.property();
  const enc = (await w.ok(post('/v1/estate/encroachments', x.clerk.a, { property: p2.id, location: 'North compound wall', description: 'A tea stall built against the north wall', extentSqm: '6', photoHash: 'b'.repeat(64) }))).encroachment;
  await seenByEo(x, e, enc, /encroachment-resolve/, () => h.request('/v1/estate/encroachments/resolve', e.eo, { encroachment: enc.id, outcome: 'removed', reason: 'The stall was removed' }));
});

test('Property: a security deposit refund above ₹50,000 waits for the EO (refunds page, bell) after the finance check, and the EO can approve it', async () => {
  const x = await lifecycleWorld();
  const e = await withEo(x.w);
  const { h, w, post } = x;
  const { l } = await bigLease(x, e.eo);
  const dep = (await w.ok(post('/v1/estate/deposits', x.clerk.a, { lease: l.id }))).deposit;
  await w.ok(post('/v1/estate/deposits/receive', x.accountant, { deposit: dep.id, mode: 'bank-transfer', reference: 'SYN-NEFT-DEP-9' }));
  const closure = (await w.ok(post('/v1/estate/closures', x.clerk.a, { lease: l.id, kind: 'surrender', lastMonth: '2026-12', reason: 'Lessee surrenders the shop' }))).closure;
  await w.ok(h.request('/v1/estate/closures/decide', e.eo, { closure: closure.id, decision: 'approve', reason: 'Surrender accepted' }), 200);
  w.minute();
  const first = await w.ok(h.request('/v1/estate/deposits/refund', x.accountant2, { deposit: dep.id, requestKey: w.next('ref'), mode: 'bank-transfer', reference: 'SYN-NEFT-REF-9' }), 201);
  assert.equal(first.awaitingApproval, true);
  const [approval] = await h.hospitalityStore.find('refundApprovals', { institution: 'syn-temple-a' }, 10);
  assert.ok(approval.amountMinor > 5_000_000, 'above ₹50,000');
  w.minute();
  const checker = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  await w.ok(h.request('/v1/refund-approvals/check', checker, { approval: approval.id }), 200);
  const bell = (await e.bell()).filter(i => i.href.includes(approval.id));
  assert.equal(bell.length, 1, 'the bell lists the refund: ' + JSON.stringify(await e.bell()));
  assert.equal((await e.work()).approvals.filter(i => i.href.includes(approval.id)).length, 1);
  const page = await h.request('/temple/hospitality-accounts', e.eo);
  assert.match(page.text, /refund-approval-approve/, 'Approve refund is on the accounts page');
  await w.ok(h.request('/v1/refund-approvals/decide', e.eo, { approval: approval.id, decision: 'approve' }), 200);
  assert.equal((await e.bell()).filter(i => i.href.includes(approval.id)).length, 0);
});

// ---- Users and roles ----
test('Users and roles: a roster request for a new role waits for the EO (staff page, bell, counts agree) and the EO can approve it', async () => {
  const e = await eoWorld();
  const { h } = e, w = e;
  w.minute();
  const admin = await h.signIn(demoAccessAdmin, 'access-administrator@temple-a');
  const sent = await h.request('/v1/roster/propose', admin, { key: 'roster-visible-d', account: demoSecondCounter, role: 'volunteer', permissions: ['visitor.directions'], validUntil: new Date(h.clock().getTime() + 86400000).toISOString() });
  assert.equal(sent.status, 200, sent.text);
  const request = sent.json().requestId as string, link = encodeURIComponent(request);
  const page = await h.request('/temple/staff', e.eo);
  assert.match(page.text, /data-form="roster-approve"/, 'the EO sees Approve on the staff page');
  assert.ok(page.text.includes('name="request" value="' + request + '"'));
  assert.equal((await e.bell()).filter(i => i.href.includes(link)).length, 1, 'the bell lists the request');
  assert.equal((await e.work()).approvals.filter(i => i.href.includes(link)).length, 1);
  assert.equal(await h.workCount(e.eo, 'Pending user approvals', '/temple'), 1, 'the count on the staff page agrees with the bell');
  assert.equal((await h.request('/v1/roster/approve', e.eo, { request })).json().state, 'approved');
  assert.equal((await e.bell()).filter(i => i.href.includes(link)).length, 0);
});

test('Users and roles: an officer replacement and an offboarding request wait for the EO (identity page, bell) and the EO can approve both', async () => {
  const e = await eoWorld();
  const { h } = e, w = e;
  w.minute();
  const admin = await h.signIn(demoAccessAdmin, 'access-administrator@temple-a');
  const id = (path: string, who: string, body: Record<string, unknown> = {}) => h.request('/v1/identity/' + path, who, body);
  const s = (await w.ok(id('successions', admin, { requestKey: w.next('suc'), outgoing: demoContractor, assignment: 'works-contractor@temple-a', incoming: demoCleaner, kind: 'staff_transfer',
    effectiveOn: w.today, orderReference: 'SYN-GO-TRF-001', reason: 'Synthetic transfer of the maintenance worker to another temple' }), 201)).succession;
  const o = (await w.ok(id('offboardings', admin, { requestKey: w.next('ofb'), person: demoCleaner, assignment: 'housekeeper@temple-a', reason: 'suspension', note: 'Synthetic suspension pending inquiry' }), 201)).offboarding;
  const review = (await w.ok(id('reviews', e.auditor, { requestKey: w.next('rev') }), 201)).review;
  const page = await h.request('/temple/identity-lifecycle', e.eo);
  assert.match(page.text, /succession-decide/, 'the EO sees the replacement decision');
  assert.match(page.text, /offboarding-approve/, 'the EO sees the offboarding approval');
  const bell = await e.bell();
  assert.match(page.text, /data-form="review-decide|review-item|reviews\/decide/, 'the EO can decide review items on the page');
  for (const item of [s, o, review]) assert.equal(bell.filter(i => i.href.includes(item.id)).length, 1, 'the bell lists ' + item.id);
  assert.equal((await e.work()).approvals.filter(i => i.href.includes(s.id) || i.href.includes(o.id) || i.href.includes(review.id)).length, 3);
  await w.ok(id('successions/decide', e.eo, { succession: s.id, decision: 'approve', note: 'Order checked' }), 200);
  await w.ok(id('offboardings/approve', e.eo, { offboarding: o.id, note: 'Confirmed with the access administrator' }), 200);
  assert.equal((await e.bell()).filter(i => i.href.includes(s.id) || i.href.includes(o.id)).length, 0);
});

// ---- Modules ----
for (const [to, active] of [['active', false], ['suspended', true]] as const) test('Modules: a request to ' + (to === 'active' ? 'open' : 'close') + ' a module waits for the EO (Modules page, bell, counts agree) and the EO can approve it', async () => {
  const e = await eoWorld(active ? { activate: { festivals: ['a'] } } : {});
  const { h } = e, w = e;
  w.minute();
  const admin = await h.signIn(demoModuleAdmin, 'festival-administrator@temple-a');
  const r = (await w.ok(h.request('/v1/modules/requests', admin, { requestKey: w.next('mr'), module: 'festivals', to, reason: 'Synthetic: festival season ' + (active ? 'is over' : 'is near') }), 201)).request;
  const page = await h.request('/temple/modules', e.eo);
  assert.equal(page.status, 200);
  assert.match(page.text, new RegExp('data-ma-eo="festivals:' + to + '"'), 'the Modules page shows the request to the EO');
  assert.ok(page.text.includes('name="request" value="' + r.id + '"'));
  assert.match(page.text, /module-request-eo-approve/);
  const bell = (await e.bell()).filter(i => i.href.startsWith('/temple/modules'));
  assert.deepEqual(bell.map(i => i.href), ['/temple/modules#ma-eo-festivals']);
  assert.equal((await e.work()).approvals.filter(i => i.href.startsWith('/temple/modules')).length, 1);
  assert.match(page.text, /data-ma-count="Waiting for you:1"/, 'the page counts one waiting for the EO, as the bell does');
  assert.equal((await h.request('/v1/modules/requests/eo', e.eo, { request: r.id, outcome: 'approve', note: 'Synthetic: checked, please do it' })).status, 200);
  assert.equal((await e.bell()).filter(i => i.href.startsWith('/temple/modules')).length, 0);
});

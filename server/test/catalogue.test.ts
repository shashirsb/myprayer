// Darshan/seva publication paths and the single eligibility rule (synthetic data, in-memory demo stores).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoCataloguePublisher, demoCatalogueReviewer, demoLogin, demoPerson } from '../dev/demo.ts';
import { verifyChain } from '../src/evidence.ts';
import { localDay } from '../src/ticketing.ts';
import { currentSubmission } from '../src/offerings.ts';
import { harness } from './demo-harness.ts';

const today = () => localDay(new Date());
const tomorrow = () => localDay(new Date(Date.now() + 86400_000));
type H = Awaited<ReturnType<typeof harness>>;

async function world() {
  const h = await harness();
  await h.enable('syn-temple-a', 'active', ['darshan', 'seva']);
  await h.enable('syn-temple-b', 'configuring', ['darshan', 'seva']);
  await h.enable('syn-temple-b', 'active', ['darshan', 'seva']);
  const officer = { a: await h.signIn(demoLogin, 'executive-officer@temple-a'), b: await h.signIn(demoLogin, 'executive-officer@temple-b') };
  const admin = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
  const reviewer = { d1: await h.signIn(demoCatalogueReviewer, 'catalogue-reviewer@syn-state@syn-dist-1'), d2: await h.signIn(demoCatalogueReviewer, 'catalogue-reviewer@syn-state@syn-dist-2') };
  const publisher = await h.signIn(demoCataloguePublisher, 'catalogue-publisher@syn-state');
  const code = (t: 'a' | 'b') => h.registryStore.temples.get('syn-temple-' + t)!.registryCode;
  const priced = async (t: 'a' | 'b', item: string, amount: string, effectiveOn = today()) => {
    const proposed = await h.request('/v1/ticketing/tariffs', officer[t], { item, amount, effectiveOn, reason: 'Synthetic rate' });
    assert.equal(proposed.status, 201, proposed.text);
    const approved = await h.request('/v1/ticketing/tariffs/approve', admin[t], { tariff: proposed.json().tariff.id, reason: 'Synthetic decision' });
    assert.equal(approved.status, 200, approved.text);
    return proposed.json().tariff.id as string;
  };
  const local = async (t: 'a' | 'b', name: string, kind = 'seva') => {
    const created = await h.request('/v1/ticketing/items', officer[t], { name, kind });
    assert.equal(created.status, 201, created.text);
    return created.json().item.id as string;
  };
  const submit = (t: 'a' | 'b', item: string) => h.request('/v1/catalogue/offerings/submit', officer[t], { item, reason: 'Synthetic submission' });
  // A reviewer decides the submission it is looking at; by default the one pending now.
  const decide = (cookie: string, item: string, decision: string, submission = currentSubmission(h.ticketingStore.items.get(item)!) ?? 'none') =>
    h.request('/v1/catalogue/offerings/review', cookie, { item, decision, submission, reason: 'Synthetic review' });
  const publicList = async (t: 'a' | 'b') => (await h.request('/v1/public/temples/' + code(t) + '/offerings')).json().offerings as { name: string; amountMinor: number; statewideCode?: string }[];
  return { h, officer, admin, reviewer, publisher, code, priced, local, submit, decide, publicList };
}

test('statewide path: a scoped publisher publishes versioned definitions; each temple adopts its own instance with its own price; withdrawal unlists all', async () => {
  const w = await world();
  const { h } = w;
  const body = { code: 'SW-SARVA-DARSHAN', name: 'Sarva darshan', kind: 'darshan', reason: 'Synthetic statewide definition' };
  assert.equal((await h.request('/v1/catalogue/definitions', w.officer.a, body)).status, 403, 'temple staff cannot publish');
  assert.equal((await h.request('/v1/catalogue/definitions', w.reviewer.d1, body)).status, 403, 'a reviewer cannot publish');
  const published = await h.request('/v1/catalogue/definitions', w.publisher, body);
  assert.equal(published.status, 201);
  const definition = published.json().definition as string;
  assert.equal((await h.request('/v1/catalogue/definitions', w.publisher, body)).json().error, 'definition_code_taken');
  const otherState = await h.signIn(demoCataloguePublisher, 'catalogue-publisher@ka-state-demo');
  assert.equal((await h.request('/v1/catalogue/definitions', otherState, { definition, name: 'Hijack', reason: 'Other state' })).status, 404, 'another state cannot revise');
  const revised = await h.request('/v1/catalogue/definitions', w.publisher, { definition, name: 'Sarva darshan (general)', reason: 'Synthetic revision' });
  assert.deepEqual([revised.status, revised.json().version], [201, 2]);

  // Same definition, two independent temple-owned instances and prices.
  const adoptA = await h.request('/v1/catalogue/offerings/adopt', w.officer.a, { definition });
  const adoptB = await h.request('/v1/catalogue/offerings/adopt', w.officer.b, { definition });
  assert.deepEqual([adoptA.status, adoptB.status], [201, 201]);
  const itemA = adoptA.json().item, itemB = adoptB.json().item;
  assert.notEqual(itemA.id, itemB.id);
  assert.deepEqual([itemA.institution, itemB.institution, itemA.definitionVersion], ['syn-temple-a', 'syn-temple-b', 2]);
  assert.equal((await h.request('/v1/catalogue/offerings/adopt', w.officer.a, { definition })).json().error, 'definition_already_adopted');
  assert.deepEqual(await w.publicList('a'), [], 'adopted but no tariff yet');
  await w.priced('a', itemA.id, '50');
  assert.deepEqual((await w.publicList('a')).map(o => [o.name, o.amountMinor, o.statewideCode]), [['Sarva darshan (general)', 5000, 'SW-SARVA-DARSHAN']]);
  assert.deepEqual(await w.publicList('b'), [], 'temple A\'s price never lists temple B');
  await w.priced('b', itemB.id, '75');
  assert.deepEqual((await w.publicList('b')).map(o => o.amountMinor), [7500]);
  assert.deepEqual((await w.publicList('a')).map(o => o.amountMinor), [5000]);
  // A statewide instance needs no local review; a local submission of it is refused.
  assert.equal((await w.submit('a', itemA.id)).json().error, 'invalid_offering_submission');

  const withdrawn = await h.request('/v1/catalogue/definitions/withdraw', w.publisher, { definition, reason: 'Synthetic withdrawal' });
  assert.equal(withdrawn.status, 200);
  assert.deepEqual([await w.publicList('a'), await w.publicList('b')], [[], []]);
  const drawer = await h.request('/temple?area=tariff&view=catalogue&item=' + itemA.id, w.officer.a);
  assert.match(drawer.text, /data-reason="definition_not_applicable"/);
  assert.match(drawer.text, /50\.00 · Effective/, 'the temple keeps its own records after withdrawal');
  assert.equal((await h.request('/v1/catalogue/offerings/adopt', w.officer.a, { definition })).status, 404);
  const all = await h.events();
  const published2 = all.filter(e => e.action === 'catalogue.definition.publish' && e.outcome === 'allowed').map(e => [e.institution, e.detail?.version, e.detail?.beforeVersion]);
  assert.deepEqual(published2, [['syn-state', 1, 0], ['syn-state', 2, 1]]);
  assert.ok(all.some(e => e.action === 'catalogue.definition.withdraw' && e.outcome === 'allowed' && e.detail?.afterStatus === 'withdrawn'));
  assert.equal(verifyChain(all).ok, true);
});

test('local path: EO drafts and submits; an independent in-district reviewer approves or rejects for that temple only; pending and rejected never list', async () => {
  const w = await world();
  const { h } = w;
  // Identical local names in two temples, different prices.
  const a = await w.local('a', 'Common Seva'), b = await w.local('b', 'Common Seva');
  await w.priced('a', a, '10');
  await w.priced('b', b, '99');
  const itemPage = async (id:string,actor:string) => (await h.request('/temple/catalogue/items/'+id,actor)).text;
  const adminPage = await itemPage(a,w.admin.a);
  assert.match(adminPage,/data-offering-step="3"[^]*Tariff approved[^]*Executive Officer[^]*Submit for Ministry review/);
  assert.doesNotMatch(adminPage,/action="\/v1\/catalogue\/offerings\/submit"/);
  const officerPage = await itemPage(a,w.officer.a);
  assert.equal(officerPage.match(/action="\/v1\/catalogue\/offerings\/submit"/g)?.length,1);
  assert.deepEqual([await w.publicList('a'), await w.publicList('b')], [[], []], 'draft offerings never list, even with a price');
  assert.match((await h.request('/temple?area=tariff&view=catalogue&item=' + a, w.officer.a)).text, /data-reason="offering_not_approved"/);
  assert.equal((await w.decide(w.reviewer.d1, a, 'approve', '00000000-0000-4000-8000-000000000000')).json().error, 'offering_not_submitted', 'nothing to decide before submission');
  assert.equal((await w.submit('a', a)).status, 200);
  assert.equal((await w.submit('b', b)).status, 200);
  assert.match(await itemPage(a,w.officer.a),/data-offering-step="4"[^]*Review queue[^]*Catalogue Reviewer/);
  assert.equal((await w.submit('a', a)).json().error, 'invalid_offering_submission', 'already submitted');
  assert.deepEqual([await w.publicList('a'), await w.publicList('b')], [[], []], 'pending offerings never list');

  // Queue: only temples in the reviewer's jurisdiction; names and kinds only, never prices.
  const queue1 = await h.request('/ministry?module=catalogue', w.reviewer.d1);
  assert.equal(queue1.text.match(/Common Seva/g)?.length, 2);
  const detail = await h.request('/ministry?module=catalogue&offering=' + a, w.reviewer.d1);
  assert.equal(detail.status, 200);
  assert.doesNotMatch(detail.text, /₹|amountMinor|Synthetic rate/, 'no price or tariff text in the reviewer view');
  assert.doesNotMatch((await h.request('/ministry?module=catalogue', w.reviewer.d2)).text, /Common Seva/);
  assert.equal((await h.request('/ministry?module=catalogue&offering=' + a, w.reviewer.d2)).status, 404);

  assert.equal((await w.decide(w.reviewer.d2, a, 'approve')).status, 403, 'reviewer from another district');
  const selfReviewer = await h.signIn(demoLogin, 'catalogue-reviewer@state@dist-1');
  assert.equal((await w.decide(selfReviewer, a, 'approve')).status, 403, 'the submitter cannot review its own offering');
  assert.equal((await w.decide(w.officer.a, a, 'approve')).status, 403, 'temple staff cannot review');
  const [first, second] = await Promise.all([w.decide(w.reviewer.d1, a, 'approve'), w.decide(w.reviewer.d1, a, 'reject')]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409], 'one decision only');
  const approvedFirst = first.status === 200;
  assert.equal((await w.decide(w.reviewer.d1, b, 'reject')).status, 200);
  assert.deepEqual((await w.publicList('a')).map(o => [o.name, o.amountMinor]), approvedFirst ? [['Common Seva', 1000]] : []);
  assert.deepEqual(await w.publicList('b'), [], 'a rejected offering never lists; temple A\'s approval does not apply to B');
  assert.match(await itemPage(b,w.officer.b),/Check the rejection reason and resubmit/);
  // Rejected: the EO resubmits; history is kept.
  assert.equal((await w.submit('b', b)).status, 200);
  assert.equal((await w.decide(w.reviewer.d1, b, 'approve')).status, 200);
  assert.deepEqual((await w.publicList('b')).map(o => [o.name, o.amountMinor]), [['Common Seva', 9900]]);
  assert.match(await itemPage(b,w.officer.b),/data-offering-step="5"[^]*Publicly listed/);
  const itemB = h.ticketingStore.items.get(b)!;
  assert.deepEqual(itemB.review!.history.map(e => e.action), ['submit', 'reject', 'submit', 'approve']);
  const all = await h.events();
  const decisions = all.filter(e => e.action.startsWith('ticketing.offering.') && e.outcome === 'allowed' && e.institution === 'syn-temple-b').map(e => e.action);
  assert.deepEqual(decisions, ['ticketing.offering.submit', 'ticketing.offering.reject', 'ticketing.offering.submit', 'ticketing.offering.approve']);
  const approval = all.find(e => e.action === 'ticketing.offering.approve' && e.outcome === 'allowed' && e.institution === 'syn-temple-b')!;
  assert.equal(approval.actor, demoCatalogueReviewer);
  assert.match(String(approval.detail?.authorityReference), /SYN-AUTH-catalogue-reviewer/);
  assert.ok(all.some(e => e.action === 'ticketing.offering.approve' && e.reason === 'self_approval' && e.actor === demoPerson));
  assert.ok(all.some(e => e.action === 'ticketing.offering.approve' && e.reason === 'temple_scope_mismatch' && e.detail?.assignmentInstitution === 'syn-state'));
  assert.equal(verifyChain(all).ok, true);
});

test('eligibility: order-independent offering and tariff approvals; future tariff, inactive module and disabled kind each keep an offering unlisted', async () => {
  const w = await world();
  const { h } = w;
  // Order 1: tariff approved first, offering second. Order 2: offering approved first, tariff second.
  const first = await w.local('a', 'Tariff first'), second = await w.local('a', 'Offering first');
  await w.priced('a', first, '20');
  assert.deepEqual(await w.publicList('a'), []);
  await w.submit('a', first);
  await w.decide(w.reviewer.d1, first, 'approve');
  await w.submit('a', second);
  await w.decide(w.reviewer.d1, second, 'approve');
  assert.deepEqual((await w.publicList('a')).map(o => o.name), ['Tariff first']);
  await w.priced('a', second, '30');
  assert.deepEqual((await w.publicList('a')).map(o => o.name).sort(), ['Offering first', 'Tariff first']);

  const later = await w.local('a', 'Future rate');
  await w.submit('a', later);
  await w.decide(w.reviewer.d1, later, 'approve');
  await w.priced('a', later, '40', tomorrow());
  assert.ok(!(await w.publicList('a')).some(o => o.name === 'Future rate'), 'an approved tariff that is not yet effective');
  assert.match((await h.request('/temple?area=tariff&view=catalogue&item=' + later, w.officer.a)).text, /data-reason="no_effective_tariff"/);

  // Module and kind: the same approved offerings stop listing when the module is suspended or the kind is removed.
  await h.enable('syn-temple-a', 'active', ['darshan']);
  assert.deepEqual(await w.publicList('a'), [], 'seva no longer enabled');
  await h.enable('syn-temple-a', 'active', ['darshan', 'seva']);
  assert.equal((await w.publicList('a')).length, 2);
  await h.enable('syn-temple-a', 'suspended', ['darshan', 'seva']);
  assert.deepEqual(await w.publicList('a'), []);
  assert.match((await h.request('/temple?area=tariff&view=catalogue&item=' + first, w.officer.a)).text, /data-reason="module_not_active"/);
  assert.equal((await h.request('/v1/public/temples/TR-NOPE-000001/offerings')).status, 404);
  assert.equal((await h.request('/v1/public/temples/' + encodeURIComponent('<x>') + '/offerings')).status, 404);
});

test('legacy items start unreviewed and unlisted, can be submitted and approved; nothing is published silently', async () => {
  const w = await world();
  const { h } = w;
  // An item exactly as the tariff slice stored it: no source, no review.
  const legacy = { id: '33333333-3333-4333-8333-333333333333', institution: 'syn-temple-a', jurisdiction: 'syn-dist-1', kind: 'seva' as const, name: 'Legacy seva' };
  h.ticketingStore.items.set(legacy.id, legacy);
  await w.priced('a', legacy.id, '15');
  assert.deepEqual(await w.publicList('a'), [], 'an approved tariff does not publish a legacy item');
  assert.match((await h.request('/temple?area=tariff&view=catalogue&item=' + legacy.id, w.officer.a)).text, /data-review-status="unreviewed"/);
  assert.equal((await w.submit('a', legacy.id)).status, 200);
  assert.equal((await w.decide(w.reviewer.d1, legacy.id, 'approve')).status, 200);
  assert.deepEqual((await w.publicList('a')).map(o => [o.name, o.amountMinor]), [['Legacy seva', 1500]]);
  const submitted = (await h.events()).find(e => e.action === 'ticketing.offering.submit' && e.record === legacy.id)!;
  assert.equal(submitted.detail?.beforeStatus, 'unreviewed');
});

test('two-temple isolation for offerings: cross-tenant reads, writes, reviews and exports refused or empty; denial metadata carries no other-temple field', async () => {
  const w = await world();
  const { h } = w;
  const a = await w.local('a', 'Common Seva'), b = await w.local('b', 'Common Seva');
  const tariffB = await w.priced('b', b, '99');
  await w.priced('a', a, '10');
  // Writes by reference to the other temple answer exactly like a missing item.
  const foreign = await h.request('/v1/catalogue/offerings/submit', w.officer.a, { item: b, reason: 'Cross' });
  const missing = await h.request('/v1/catalogue/offerings/submit', w.officer.a, { item: '00000000-0000-0000-0000-000000000000', reason: 'Cross' });
  assert.deepEqual([foreign.status, foreign.text], [missing.status, missing.text]);
  assert.equal((await h.request('/temple?area=tariff&view=catalogue&item=' + b, w.officer.a)).status, 404);
  assert.equal(h.ticketingStore.items.get(b)!.review!.status, 'draft');
  // A body naming the other temple cannot redirect an adoption.
  const published = await h.request('/v1/catalogue/definitions', w.publisher, { code: 'SW-COMMON', name: 'Common darshan', kind: 'darshan', reason: 'Synthetic' });
  const adopted = await h.request('/v1/catalogue/offerings/adopt', w.officer.a, { definition: published.json().definition, institution: 'syn-temple-b' });
  assert.equal(adopted.json().item.institution, 'syn-temple-a');
  // Public surfaces are keyed by registry code and show only that temple.
  assert.ok(!(await w.publicList('a')).some(o => o.amountMinor === 9900));

  for (const [mine, theirs] of [['a', 'b'], ['b', 'a']] as const) {
    const auditor = await h.signIn(demoLogin, 'auditor@temple-' + mine);
    // Prices are matched as the structured evidence field: bare digits also occur inside random IDs and hashes.
    const secrets = theirs === 'a' ? ['syn-temple-a', a, '"amountMinor":1000'] : ['syn-temple-b', b, tariffB, '"amountMinor":9900'];
    for (const url of ['/v1/audit/events', '/v1/audit/pack']) {
      const text = (await h.request(url, auditor)).text;
      for (const secret of secrets) assert.ok(!text.includes(secret), `${url} for temple ${mine} exposes ${secret}`);
    }
  }
  const crossed = (await h.events()).filter(e => e.action === 'ticketing.offering.submit' && e.detail?.crossTenant);
  assert.equal(crossed.length, 1);
  assert.deepEqual([crossed[0].institution, crossed[0].record ?? null], ['syn-temple-a', null]);
});

test('stale decisions: an approval or rejection of an earlier submission never acts on a later resubmission, and is refused and audited', async () => {
  const w = await world();
  const { h } = w;
  const item = await w.local('a', 'Resubmitted seva');
  await w.priced('a', item, '12');
  for (const stale of ['approve', 'reject'] as const) {
    assert.equal((await w.submit('a', item)).status, 200);
    const first = currentSubmission(h.ticketingStore.items.get(item)!)!;
    assert.equal((await w.decide(w.reviewer.d1, item, 'reject', first)).status, 200);
    assert.equal((await w.submit('a', item)).status, 200);
    const second = currentSubmission(h.ticketingStore.items.get(item)!)!;
    assert.notEqual(first, second);
    // A decision prepared on the first submission arrives after the resubmission.
    const late = await w.decide(w.reviewer.d1, item, stale, first);
    assert.deepEqual([late.status, late.json().error], [409, 'offering_submission_changed'], stale);
    const now = h.ticketingStore.items.get(item)!.review!;
    assert.deepEqual([now.status, now.submission], ['submitted', second], stale + ': the new submission stays pending');
    assert.deepEqual(await w.publicList('a'), []);
    const events = await h.events();
    assert.ok(!events.some(e => e.outcome === 'allowed' && e.action.startsWith('ticketing.offering.') && e.action !== 'ticketing.offering.submit' && e.approvals?.includes(first) && e.seq > events.find(x => x.id === second)!.seq), stale);
    const refusal = events.filter(e => e.reason === 'offering_submission_changed').at(-1)!;
    assert.deepEqual([refusal.outcome, refusal.detail?.submission, refusal.detail?.currentSubmission], ['denied', first, second]);
    // Decide the current one so the loop can resubmit.
    assert.equal((await w.decide(w.reviewer.d1, item, 'reject', second)).status, 200);
  }
  assert.equal((await w.submit('a', item)).status, 200);
  assert.equal((await w.decide(w.reviewer.d1, item, 'approve')).status, 200);
  const decision = (await h.events()).filter(e => e.action === 'ticketing.offering.approve' && e.outcome === 'allowed').at(-1)!;
  const review = h.ticketingStore.items.get(item)!.review!;
  assert.deepEqual(decision.approvals, [review.history.at(-1)!.submission]);
  assert.equal(review.history.at(-1)!.submission, review.history.at(-2)!.eventId, 'the decision names the submission it decided');
  assert.equal((await h.request('/v1/catalogue/offerings/review', w.reviewer.d1, { item, decision: 'approve', reason: 'No submission named' })).status, 400);
});

test('ministry queue respects scope: a reviewer sees and decides only temples in its jurisdiction', async () => {
  const w = await world();
  const { h } = w;
  const c = h.registryStore.temples.get('syn-temple-c')!;
  assert.equal(c.jurisdiction, 'syn-dist-2');
  const a = await w.local('a', 'District one seva');
  await w.submit('a', a);
  assert.match((await h.request('/ministry?module=catalogue', w.reviewer.d1)).text, /District one seva/);
  assert.doesNotMatch((await h.request('/ministry?module=catalogue', w.reviewer.d2)).text, /District one seva/);
  const decided = await w.decide(w.reviewer.d2, a, 'reject');
  assert.equal(decided.status, 403);
  assert.equal(h.ticketingStore.items.get(a)!.review!.status, 'submitted');
  assert.equal((await w.decide(w.reviewer.d1, a, 'approve')).status, 200);
  const detail = '/ministry/catalogue/offerings/' + a;
  const receipt = await h.request(detail, w.reviewer.d1);
  assert.equal(receipt.status, 200);
  assert.match(receipt.text, /Approved by Ministry/);
  assert.doesNotMatch(receipt.text, /Approve offering<\/button>/);
  assert.equal((await h.request(detail, w.reviewer.d2)).status, 404);
});

export type { H };

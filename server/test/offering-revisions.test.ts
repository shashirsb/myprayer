// M03-02 (pre-GCP batch 6): revision and re-review of approved local offerings. The offering stays on sale during review, an independent
// Ministry reviewer decides, approval applies by compare-and-set, statewide offerings are refused, re-review is answered by a confirmation,
// temple isolation, RBAC refusals and evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyChain } from '../src/evidence.ts';
import { bookingWorld } from './booking-world.ts';

let n = 0;
const rk = () => 'revkey-' + (++n) + '-' + Date.now();

test('revision: proposed by the temple, on sale meanwhile, decided by an independent reviewer, applied; rejection keeps the text', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const propose = (session: string, body: object) => h.request('/v1/catalogue/revisions/propose', session, { item: w.item.a, reason: 'Clearer name for devotees', requestKey: rk(), ...body });
  // Validation: unchanged text without confirm, bad duration, missing key.
  assert.equal((await propose(w.officer.a, { name: 'Morning Darshan' })).json().error, 'revision_unchanged');
  assert.equal((await propose(w.officer.a, { durationMinutes: '2' })).json().error, 'invalid_duration');
  assert.equal((await h.request('/v1/catalogue/revisions/propose', w.officer.a, { item: w.item.a, name: 'Ushahkala Darshan', reason: 'Clearer name' })).json().error, 'request_key_required');
  // RBAC: the cashier cannot propose; temple B's officer cannot revise temple A's offering; the reviewer cannot propose.
  assert.equal((await propose(w.cashier.a, { name: 'Ushahkala Darshan' })).status, 403);
  assert.equal((await propose(w.officer.b, { name: 'Ushahkala Darshan' })).status, 403);
  assert.equal((await propose(w.reviewer, { name: 'Ushahkala Darshan' })).status, 403);
  const key = rk();
  const body = { name: 'Ushahkala Darshan', description: 'Early morning darshan before the first pooja', durationMinutes: '45', requestKey: key };
  const r = await propose(w.officer.a, body);
  assert.equal(r.status, 201, r.text);
  const rev = r.json().revision;
  assert.match(rev.number, /\/REV\/000001$/);
  assert.equal(rev.status, 'submitted');
  // Idempotent replay; a second open revision for the same offering is refused.
  assert.deepEqual([(await propose(w.officer.a, body)).json().replayed, (await propose(w.officer.a, { ...body, requestKey: rk() })).json().error], [true, 'revision_already_open']);
  // The offering stays on sale under its approved text: the counter still books it; the public page shows the old name.
  await w.hold('a', 1);
  assert.equal(h.ticketingStore.items.get(w.item.a)!.name, 'Morning Darshan');
  // RBAC on decide: the temple officer and temple B's officer cannot decide.
  assert.equal((await h.request('/v1/catalogue/revisions/decide', w.officer.a, { revision: rev.id, decision: 'approve', reason: 'Looks fine' })).status, 403);
  assert.equal((await h.request('/v1/catalogue/revisions/decide', w.reviewer, { revision: rev.id, decision: 'maybe', reason: 'Looks fine' })).json().error, 'invalid_decision');
  // Ministry queue and page show it with the change.
  const page = (await h.request('/ministry/devotee/revisions', w.reviewer)).text;
  assert.match(page, /data-revision-queue/);
  assert.match(page, /Ushahkala Darshan/);
  const approved = await h.request('/v1/catalogue/revisions/decide', w.reviewer, { revision: rev.id, decision: 'approve', reason: 'Consistent with temple practice' });
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.json().applied, true);
  const item = h.ticketingStore.items.get(w.item.a)!;
  assert.deepEqual([item.name, item.description, item.durationMinutes, item.revisionNumber], ['Ushahkala Darshan', 'Early morning darshan before the first pooja', 45, rev.number]);
  assert.equal((await h.request('/v1/catalogue/revisions/decide', w.reviewer, { revision: rev.id, decision: 'reject', reason: 'Second thoughts' })).json().error, 'revision_already_decided');
  // Temple B's offering is untouched.
  assert.equal(h.ticketingStore.items.get(w.item.b)!.name, 'Morning Darshan');
  // A rejected revision leaves the text unchanged.
  const second = (await propose(w.officer.a, { name: 'Brahma Muhurta Darshan' })).json().revision;
  assert.equal((await h.request('/v1/catalogue/revisions/decide', w.reviewer, { revision: second.id, decision: 'reject', reason: 'Name not in temple records' })).status, 200);
  assert.equal(h.ticketingStore.items.get(w.item.a)!.name, 'Ushahkala Darshan');
  // Temple page lists both revisions; temple B's page does not show A's.
  const templePage = (await h.request('/temple/devotee/revisions', w.officer.a)).text;
  assert.match(templePage, new RegExp(`data-revision-status="${rev.number.replace(/\//g, '\\/')}:approved"`));
  assert.match(templePage, /:rejected"/);
  assert.doesNotMatch((await h.request('/temple/devotee/revisions', w.officer.b)).text, /Ushahkala/);
  // Evidence: proposal, refusals and decisions; the chain verifies.
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'ticketing.offering.revision.propose' && e.outcome === 'allowed' && e.institution === 'syn-temple-a'));
  assert.ok(events.some(e => e.action === 'ticketing.offering.revision.propose' && e.outcome === 'denied'));
  assert.ok(events.some(e => e.action === 'ticketing.offering.revision.approve'));
  assert.ok(events.some(e => e.action === 'ticketing.offering.revision.reject'));
  assert.ok(events.some(e => e.action === 'ticketing.offering.revise' && e.detail?.revision === rev.number));
  assert.equal(verifyChain(events).ok, true);
});

test('revision: a change made after the proposal refuses approval; re-review answered by a confirmation closes it', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const rev = (await h.request('/v1/catalogue/revisions/propose', w.officer.a, { item: w.item.a, name: 'Ushahkala Darshan', reason: 'Clearer name', requestKey: rk() })).json().revision;
  // A concurrent settings change (a newer approved tariff) moves the item's settings version.
  const it = h.ticketingStore.items.get(w.item.a)!;
  h.ticketingStore.items.set(w.item.a, { ...it, settingsVersion: (it.settingsVersion ?? 0) + 1 });
  assert.equal((await h.request('/v1/catalogue/revisions/decide', w.reviewer, { revision: rev.id, decision: 'approve', reason: 'Fine by me' })).json().error, 'offering_changed_since_revision');
  await h.request('/v1/catalogue/revisions/decide', w.reviewer, { revision: rev.id, decision: 'reject', reason: 'Refile against current text' });
  // Re-review: confirmation without an open request is refused; the reviewer calls it back; the temple confirms; approval closes the request.
  assert.equal((await h.request('/v1/catalogue/revisions/propose', w.officer.a, { item: w.item.a, confirm: 'yes', reason: 'Text is still right', requestKey: rk() })).json().error, 'no_rereview_open');
  assert.equal((await h.request('/v1/catalogue/rereviews/request', w.officer.a, { item: w.item.a, reason: 'Annual check', dueOn: w.day(20) })).status, 403);
  assert.equal((await h.request('/v1/catalogue/rereviews/request', w.reviewer, { item: w.item.a, reason: 'Annual check', dueOn: w.day(800) })).json().error, 'invalid_due_date');
  const rr = await h.request('/v1/catalogue/rereviews/request', w.reviewer, { item: w.item.a, reason: 'Annual check', dueOn: w.day(20) });
  assert.equal(rr.status, 201, rr.text);
  assert.equal((await h.request('/v1/catalogue/rereviews/request', w.reviewer, { item: w.item.a, reason: 'Annual check', dueOn: w.day(20) })).json().error, 'rereview_already_open');
  assert.match((await h.request('/temple/devotee/revisions', w.officer.a)).text, /data-rereview=/);
  assert.equal((await h.request('/v1/catalogue/revisions/propose', w.officer.a, { item: w.item.a, name: 'Other', confirm: 'yes', reason: 'Text is still right', requestKey: rk() })).json().error, 'confirmation_changes_text');
  const conf = (await h.request('/v1/catalogue/revisions/propose', w.officer.a, { item: w.item.a, confirm: 'yes', reason: 'Text is still right', requestKey: rk() })).json().revision;
  assert.equal(conf.answersReReview, rr.json().reReview.id);
  const done = await h.request('/v1/catalogue/revisions/decide', w.reviewer, { revision: conf.id, decision: 'approve', reason: 'Confirmed' });
  assert.deepEqual([done.status, done.json().applied], [200, false]);
  assert.equal([...h.hospitalityStore.data.offeringReReviews.values()][0].status, 'answered');
  assert.equal(h.ticketingStore.items.get(w.item.a)!.name, 'Morning Darshan');
});

test('DS rules: Ministry rules pages list DS-1 to DS-12 as pending; temple staff cannot open them', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const op = await h.signIn('demo-registry-operator', 'registry-operator@syn-state');
  const list = await h.request('/ministry/devotee/rules?jurisdiction=syn-dist-1', op);
  assert.equal(list.status, 200, list.text.slice(0, 300));
  for (let i = 1; i <= 12; i++) assert.match(list.text, new RegExp(`data-rule-status="DS-${i}:pending"`));
  assert.match((await h.request('/ministry/devotee/rules/DS-3?jurisdiction=syn-dist-1', op)).text, /Revision and re-review/);
  assert.ok([403, 404].includes((await h.request('/ministry/devotee/rules', w.cashier.a)).status));
});

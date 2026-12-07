// Module 6 governance: guest ID capture (policy gate on HX-3, synthetic fixture only in development, minimum fields, sealed storage,
// masking, reveal with reason, retention purge, never in evidence, telemetry, slips or pages), printed booking and prasada slips
// (counter and printer routing, one original, idempotent request keys, printer failure and uncertain outcomes, independent reprint
// approval, DUPLICATE copies, isolation) and the pilot rules HX-1 … HX-8 (versioned proposal, separate review, recorded departmental
// decision with order reference by a third person, production activation gate). Synthetic only; the department's decisions in these
// tests are fixtures, never real orders.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoAccommodationSupervisor, demoLogin, demoRegistryApprover, demoRegistryOperator, demoTicketingSupervisor } from '../dev/demo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { hospitalityWorld } from './hospitality-world.ts';

const tokenOf = (cookie: string) => cookie.split('=')[1];
const NUMBER = 'SYN90417262';

async function guestWorld() {
  const w = await hospitalityWorld();
  const r = await w.rooms('a', 2);
  const booking = (await w.ok(w.book('a', r.paid.id))).booking;
  const capture = (fields: Record<string, unknown> = {}, who = w.desk.a) => w.h.request('/v1/accommodation/guest-id', who, { booking: booking.id, docType: 'synthetic-id-card',
    number: NUMBER, purposeAcknowledged: 'yes', ...fields });
  return { w, r, booking, capture };
}

test('guest ID: minimum fields under the fixture policy; synthetic numbers only; sealed and masked; one record per booking', async () => {
  const { w, booking, capture } = await guestWorld();
  assert.equal((await capture({ docType: 'passport' })).json().error, 'doc_type_not_allowed');
  assert.equal((await capture({ number: 'ABCD123456' })).json().error, 'synthetic_fixture_only');
  assert.equal((await capture({ number: '12' })).json().error, 'invalid_id_number');
  assert.equal((await capture({ purposeAcknowledged: undefined })).json().error, 'purpose_acknowledgement_required');
  for (const who of [w.server.a, w.housekeeper, w.auditor]) assert.equal((await capture({}, who)).status, 403);
  const saved = await w.ok(capture());
  assert.deepEqual([saved.record.masked, saved.record.ruleVersion, saved.record.purpose], ['synthetic-id-card · ••••7262', 'fixture', 'guest_registration']);
  assert.equal(JSON.stringify(saved).includes(NUMBER), false, 'the response never carries the number');
  assert.equal((await capture()).status, 200, 'the same capture replays');
  assert.equal((await capture({ number: 'SYN00000001' })).json().error, 'guest_id_already_captured');
  const [stored] = await w.h.hospitalityStore.find('guestIds', { bookingId: booking.id });
  assert.ok(stored.sealed.data && !JSON.stringify(stored).includes(NUMBER), 'stored sealed, not in clear');
  assert.equal(stored.retainUntil, w.day(1 + 30));
  // The number appears nowhere else: evidence, telemetry rows, pages.
  const drawer = await w.h.request('/temple/accommodation/bookings/' + booking.id, w.desk.a);
  assert.match(drawer.text, /••••7262/);
  assert.ok(!drawer.text.includes(NUMBER));
  await w.h.reporting.dev.forward();
  const everywhere = JSON.stringify(await w.h.events()) + JSON.stringify(await w.h.reporting.rows());
  assert.ok(!everywhere.includes(NUMBER) && !everywhere.includes('90417262'));
  assert.ok((await w.h.events()).some(e => e.action === 'accommodation.guest_id.capture' && e.detail?.docType === 'synthetic-id-card'));
});

test('guest ID: reveal needs room.guest.id.reveal and a reason (evidenced without the value); other temples are refused; retention erases it', async () => {
  const { w, booking, capture } = await guestWorld();
  await w.ok(capture());
  assert.equal((await w.h.request('/v1/accommodation/guest-id/reveal', w.desk.a, { booking: booking.id, reason: 'Police verification request' })).status, 403);
  assert.equal((await w.h.request('/v1/accommodation/guest-id/reveal', w.supervisor, { booking: booking.id, reason: 'short' })).json().error, 'reason_required');
  const shown = await w.ok(w.h.request('/v1/accommodation/guest-id/reveal', w.supervisor, { booking: booking.id, reason: 'Police verification request (synthetic)' }), 200);
  assert.equal(shown.value, NUMBER);
  const supervisorB = await w.h.signIn(demoAccommodationSupervisor, 'accommodation-supervisor@temple-b');
  assert.equal((await w.h.request('/v1/accommodation/guest-id/reveal', supervisorB, { booking: booking.id, reason: 'Cross-temple attempt' })).status, 403);
  const reveal = (await w.h.events()).filter(e => e.action === 'accommodation.guest_id.reveal');
  assert.ok(reveal.some(e => e.outcome === 'allowed') && reveal.some(e => e.outcome === 'denied'));
  assert.ok(!JSON.stringify(reveal).includes(NUMBER));
  // Retention: check-out date + 30 days. The sweep erases the sealed value once.
  w.h.advance(33 * 86_400_000);
  const [first, second] = [await w.h.hospitality.sweep(), await w.h.hospitality.sweep()];
  assert.deepEqual([first.purged.purged, second.purged.purged], [1, 0]);
  const [stored] = await w.h.hospitalityStore.find('guestIds', { bookingId: booking.id });
  assert.deepEqual([stored.status, stored.sealed.data, stored.last4], ['purged', '', '']);
  w.h.resetSessions();
  const supervisor = await w.h.signIn(demoAccommodationSupervisor, 'accommodation-supervisor@temple-a');
  assert.equal((await w.h.request('/v1/accommodation/guest-id/reveal', supervisor, { booking: booking.id, reason: 'After retention period' })).json().error, 'guest_id_erased');
});

test('guest ID: outside development live capture is refused until HX-3 is approved; an approved HX-3 sets the document types, retention and check-in rule', async () => {
  const { w, r, booking } = await guestWorld();
  const live = makeHospitalityServices(w.h.hospitalityStore, w.h.access, { clock: w.h.clock, registry: w.h.registryStore, guestIdKey: Buffer.alloc(32, 7) });
  await assert.rejects(live.guestIds.capture(tokenOf(w.desk.a), { booking: booking.id, docType: 'synthetic-id-card', number: NUMBER, purposeAcknowledged: 'yes' }),
    (e: Error) => e.message === 'guest_id_policy_pending');
  // Recorded departmental decision for HX-3 in district syn-dist-1 (fixture order, synthetic).
  await approveRule(w, 'HX-3', 'Guest ID: synthetic card only, purpose guest registration, kept 15 days after check-out, mandatory at check-in.',
    { idCapture: 'true', docTypes: ['synthetic-id-card'], retentionDays: '15', purpose: 'guest_registration', mandatoryAtCheckIn: 'true' });
  const policy = await live.guestIds.policyFor(w.temple('a'));
  assert.deepEqual([policy?.version, policy?.retentionDays, policy?.mandatoryAtCheckIn, policy?.fixture], ['HX-3v1', 15, true, false]);
  // The demo's services see the approved rule first: check-in now needs an ID.
  assert.equal((await w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: booking.id })).json().error, 'guest_id_required');
  const saved = await w.ok(w.h.request('/v1/accommodation/guest-id', w.desk.a, { booking: booking.id, docType: 'synthetic-id-card', number: NUMBER, purposeAcknowledged: 'yes' }));
  assert.deepEqual([saved.record.ruleVersion, saved.record.retainUntil], ['HX-3v1', w.day(1 + 15)]);
  await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: booking.id }), 200);
  // Temple C (district 2) has no approved HX-3: its policy stays pending outside development.
  assert.equal(await live.guestIds.policyFor('syn-temple-c'), null);
  void r;
});

// The full path for one rule: proposer (registry-operator), a different reviewer, and a third person with an authority instrument.
async function approveRule(w: Awaited<ReturnType<typeof hospitalityWorld>>, rule: string, text: string, parameters: Record<string, unknown> = {}) {
  const proposer = await w.h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const reviewer = await w.h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const decider = await w.h.signIn(demoLogin, 'registry-approver@state');
  const v = (await w.ok(w.h.request('/v1/hospitality/rules/propose', proposer, { rule, jurisdiction: 'syn-dist-1', text, parameters, reason: 'Synthetic proposal' }))).version;
  await w.ok(w.h.request('/v1/hospitality/rules/review', reviewer, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
  return (await w.ok(w.h.request('/v1/hospitality/rules/decide', decider, { version: v.id, outcome: 'approved', orderReference: 'SYN-ORDER-' + rule, orderDate: w.today,
    authority: 'Synthetic department (fixture)', note: 'Synthetic recorded decision' }), 200)).version;
}

test('pilot rules: proposal, separate review and a recorded decision by a third person; unconfirmed rules stay pending; production activation is gated', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  const proposer = await w.h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const reviewer = await w.h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const decider = await w.h.signIn(demoLogin, 'registry-approver@state');
  const text = 'Room check-in from 12:00 and check-out by 11:00 IST; early check-in on request only (synthetic text).';
  assert.equal((await w.h.request('/v1/hospitality/rules/propose', w.officer.a, { rule: 'HX-1', jurisdiction: 'syn-dist-1', text, reason: 'Not Ministry' })).status, 403);
  assert.equal((await w.h.request('/v1/hospitality/rules/propose', proposer, { rule: 'HX-9', jurisdiction: 'syn-dist-1', text, reason: 'Unknown rule' })).json().error, 'invalid_rule');
  const v1 = (await w.ok(w.h.request('/v1/hospitality/rules/propose', proposer, { rule: 'HX-1', jurisdiction: 'syn-dist-1', text, parameters: { checkIn: '12:00' }, reason: 'Pilot district proposal' }))).version;
  assert.equal((await w.h.request('/v1/hospitality/rules/propose', proposer, { rule: 'HX-1', jurisdiction: 'syn-dist-1', text, reason: 'Second open version' })).json().error, 'rule_version_already_open');
  assert.equal((await w.h.request('/v1/hospitality/rules/decide', decider, { version: v1.id, outcome: 'approved', orderReference: 'SYN-1', orderDate: w.today, authority: 'Synthetic', note: 'Too early' })).json().error, 'rule_not_reviewed');
  const selfReview = await w.h.signIn(demoLogin, 'registry-approver@state');
  void selfReview;
  await w.ok(w.h.request('/v1/hospitality/rules/review', reviewer, { version: v1.id, recommendation: 'approve', note: 'Matches the draft circular' }), 200);
  assert.equal((await w.h.request('/v1/hospitality/rules/decide', reviewer, { version: v1.id, outcome: 'approved', orderReference: 'SYN-1', orderDate: w.today, authority: 'Synthetic', note: 'Reviewer deciding' })).status, 403);
  assert.equal((await w.h.request('/v1/hospitality/rules/decide', decider, { version: v1.id, outcome: 'approved', orderReference: 'SYN-1', orderDate: w.day(3), authority: 'Synthetic', note: 'Future order' })).json().error, 'invalid_order_date');
  const decided = (await w.ok(w.h.request('/v1/hospitality/rules/decide', decider, { version: v1.id, outcome: 'approved', orderReference: 'SYN-ORDER-HX-1', orderDate: w.today,
    authority: 'Synthetic department (fixture)', note: 'Recorded as issued' }), 200)).version;
  assert.deepEqual([decided.status, decided.decision.orderReference, decided.decision.by], ['approved', 'SYN-ORDER-HX-1', 'demo-operator']);
  const page = await w.h.request('/ministry/hospitality/rules?jurisdiction=syn-dist-1', proposer);
  assert.equal(page.status, 200);
  assert.match(page.text, /Approved v1/);
  assert.equal((page.text.match(/Pending departmental decision/g) ?? []).length, 7, 'seven rules remain visibly pending');
  assert.equal((await w.h.request('/ministry/hospitality/rules/HX-1?jurisdiction=syn-dist-1', reviewer)).status, 200);
  // Production gate: activation of a module outside development needs all eight rules approved for the temple's district.
  const prod = makeHospitalityServices(w.h.hospitalityStore, w.h.access, { clock: w.h.clock, registry: w.h.registryStore, production: true });
  const propose = () => prod.accommodation.core.proposeModule(tokenOf(w.operator), { temple: w.temple('a'), module: 'accommodation', state: 'active', reason: 'Production activation' });
  const change = await propose();
  await assert.rejects(prod.accommodation.core.decideModule(tokenOf(w.approver), { change: change.id, decision: 'approve', reason: 'Go live' }), (e: Error) => e.message === 'pilot_rules_pending');
  for (const rule of ['HX-2', 'HX-3', 'HX-4', 'HX-5', 'HX-6', 'HX-7', 'HX-8']) await approveRule(w, rule, `Synthetic recorded text for ${rule}, fixture only, not a real departmental order.`);
  const active = await prod.accommodation.core.decideModule(tokenOf(w.approver), { change: change.id, decision: 'approve', reason: 'Go live after all rules' });
  assert.equal(active.status, 'approved');
  // A later approved version supersedes the earlier one.
  const v2 = await approveRule(w, 'HX-1', 'Revised synthetic text for HX-1: check-out by 10:00 IST (fixture).');
  assert.equal(v2.version, 2);
  assert.equal((await w.h.hospitalityStore.get('rules', v1.id))!.status, 'superseded');
  const events = (await w.h.events()).filter(e => e.action.startsWith('hospitality.rules.'));
  assert.ok(events.some(e => e.action === 'hospitality.rules.approve' && e.outcome === 'allowed'));
  assert.ok(events.some(e => e.outcome === 'denied'));
});

test('slips: one original per booking at a counter printer; idempotent; failure before paper retries; uncertain needs an approved reprint; DUPLICATE copies', async () => {
  const w = await hospitalityWorld();
  const r = await w.rooms('a', 2);
  const b = (await w.ok(w.book('a', r.paid.id))).booking;
  const print = (fields: Record<string, unknown> = {}, who = w.desk.a) => w.h.request('/v1/hospitality/slips/print', who, { kind: 'booking', target: b.id, counter: 'syn-counter-01', printer: 'syn-printer-01', requestKey: 'slip-key-000001', ...fields });
  assert.equal((await print({ printer: 'syn-printer-02' })).json().error, 'printer_not_assigned');
  assert.equal((await print({ counter: 'syn-counter-99' })).json().error, 'counter_not_assigned');
  assert.equal((await print({}, w.housekeeper)).status, 403);
  w.h.testPrinter.script('syn-printer-01', 'jam_before_paper');
  const jammed = await w.ok(print());
  assert.equal(jammed.job.status, 'failed_no_paper');
  const retried = await w.ok(w.h.request('/v1/hospitality/slips/retry', w.desk.a, { job: jammed.job.id, counter: 'syn-counter-01', printer: 'syn-printer-01' }), 200);
  assert.equal(retried.job.status, 'printed');
  const doc = w.h.testPrinter.latest(retried.job.id)!.document;
  assert.match(doc, new RegExp(b.number.replaceAll('/', '\\/')));
  assert.ok(!doc.includes('9000012345') && !doc.includes('Synthetic Pilgrim Rao'), 'no phone or full name on the slip');
  assert.equal((await print()).status, 200, 'same key replays');
  assert.equal((await print({ requestKey: 'slip-key-000002' })).json().error, 'original_already_printed');
  // Reprint: requested with a reason, approved by a different room.block.approve holder, used once.
  const req = await w.ok(w.h.request('/v1/hospitality/slips/reprints', w.desk.a, { kind: 'booking', target: b.id, reason: 'Guest lost the slip' }));
  assert.equal((await w.h.request('/v1/hospitality/slips/reprints', w.desk.a, { kind: 'booking', target: b.id, reason: 'Another reason' })).json().error, 'reprint_already_requested');
  assert.equal((await w.h.request('/v1/hospitality/slips/reprints/print', w.desk.a, { reprint: req.reprint.id, counter: 'syn-counter-01', printer: 'syn-printer-01', requestKey: 'rps-key-000001' })).json().error, 'reprint_not_approved');
  assert.equal((await w.h.request('/v1/hospitality/slips/reprints/decide', w.selfSupervisor, { reprint: req.reprint.id, outcome: 'approved', reason: 'Self approval' })).status, 403);
  assert.equal((await w.h.request('/v1/hospitality/slips/reprints/decide', w.desk.a, { reprint: req.reprint.id, outcome: 'approved', reason: 'No permission' })).status, 403);
  await w.ok(w.h.request('/v1/hospitality/slips/reprints/decide', w.supervisor, { reprint: req.reprint.id, outcome: 'approved', reason: 'Guest identity checked at desk' }), 200);
  const dup = await w.ok(w.h.request('/v1/hospitality/slips/reprints/print', w.desk.a, { reprint: req.reprint.id, counter: 'syn-counter-01', printer: 'syn-printer-01', requestKey: 'rps-key-000001' }));
  assert.deepEqual([dup.job.copy, dup.job.source, dup.job.status], [2, 'reprint', 'printed']);
  assert.match(w.h.testPrinter.latest(dup.job.id)!.document, /DUPLICATE \(COPY 2\)/);
  assert.equal((await w.h.request('/v1/hospitality/slips/reprints/print', w.desk.a, { reprint: req.reprint.id, counter: 'syn-counter-01', printer: 'syn-printer-01', requestKey: 'rps-key-000002' })).json().error, 'reprint_already_used');
  // Uncertain outcome on another booking: never retried; a reprint is the way forward.
  const b2 = (await w.ok(w.book('a', r.paid.id))).booking;
  w.h.testPrinter.script('syn-printer-01', 'no_response');
  const unsure = await w.ok(w.h.request('/v1/hospitality/slips/print', w.desk.a, { kind: 'booking', target: b2.id, counter: 'syn-counter-01', printer: 'syn-printer-01', requestKey: 'slip-key-000003' }));
  assert.equal(unsure.job.status, 'uncertain');
  assert.equal((await w.h.request('/v1/hospitality/slips/retry', w.desk.a, { job: unsure.job.id, counter: 'syn-counter-01', printer: 'syn-printer-01' })).json().error, 'outcome_uncertain_reprint_required');
  const events = (await w.h.events()).filter(e => e.action.startsWith('hospitality.slip.'));
  assert.ok(events.some(e => e.action === 'hospitality.slip.print.dispatch' && e.outcome === 'denied' && e.reason === 'printer_outcome_unknown'));
});

test('slips: prasada coupons print at the cashier station after the face check; other counters, unpaid coupons and other temples are refused', async () => {
  const w = await hospitalityWorld();
  const k = await w.kitchenSetup('a', 10);
  const c = (await w.ok(w.issue(k.paidSlot.id, 2, { payment: { mode: 'cash' } }, w.cashier))).coupon;
  const print = (fields: Record<string, unknown> = {}, who = w.cashier) => w.h.request('/v1/hospitality/slips/print', who, { kind: 'coupon', target: c.id, printer: 'syn-printer-01', requestKey: 'cpn-key-000001', ...fields });
  assert.equal((await print({ counter: 'syn-counter-02' })).json().error, 'counter_mismatch');
  assert.equal((await print()).status, 403, 'a fresh face check for the station is needed');
  await w.h.stepUp(w.cashier, 'print:syn-counter-01');
  const done = await w.ok(print());
  assert.equal(done.job.status, 'printed');
  assert.match(w.h.testPrinter.latest(done.job.id)!.document, /PRASADA COUPON/);
  // A coupon awaiting online payment cannot be printed.
  const held = (await w.ok(w.issue(k.paidSlot.id, 1, { payment: { mode: 'online' } }, w.cashier))).coupon;
  assert.equal((await w.h.request('/v1/hospitality/slips/print', w.cashier, { kind: 'coupon', target: held.id, printer: 'syn-printer-01', requestKey: 'cpn-key-000002' })).json().error, 'slip_not_printable');
  // Coupon reprints are approved by a ticket.reprint.approve holder (ticketing supervisor), not the requester.
  const req = await w.ok(w.h.request('/v1/hospitality/slips/reprints', w.cashier, { kind: 'coupon', target: c.id, reason: 'Printer smudged the number' }));
  const ticketingSupervisor = await w.h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  await w.ok(w.h.request('/v1/hospitality/slips/reprints/decide', ticketingSupervisor, { reprint: req.reprint.id, outcome: 'rejected', reason: 'Number still readable' }), 200);
  assert.equal((await w.h.request('/v1/hospitality/slips/reprints/print', w.cashier, { reprint: req.reprint.id, printer: 'syn-printer-01', requestKey: 'rps-key-000003' })).json().error, 'reprint_not_approved');
  // Temple B counter staff cannot print or request temple A slips.
  const cashierB = await w.h.signIn(demoLogin, 'cashier@temple-b');
  assert.equal((await w.h.request('/v1/hospitality/slips/print', cashierB, { kind: 'coupon', target: c.id, printer: 'syn-printer-01', requestKey: 'cpn-key-000009' })).status, 403);
  assert.equal((await w.h.request('/v1/hospitality/slips/reprints', cashierB, { kind: 'coupon', target: c.id, reason: 'Cross temple' })).status, 403);
  const drawer = await w.h.request('/temple/prasada/coupons/' + c.id, w.cashier);
  assert.match(drawer.text, /data-slip-job="1:printed"/);
});

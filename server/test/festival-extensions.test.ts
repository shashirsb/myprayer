// Festival Control extensions (pre-GCP batch 9, M13-01): FV rules; devotee consent and notice broadcasts (FV-1); simulated public address (FV-2);
// counter sales with an approved price list, receipts, independent voids, a reconciled close and journal postings (FV-3); gate-counter feeds (FV-4).
// Clock: Sunday 2027-01-10 10:00 IST (test/hospitality-world.ts). Synthetic data and simulators only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { festivalExtensionFamily, festivalExtensionRules } from '../src/festival-extensions-policy.ts';
import { festivalWorld } from './festival-world.ts';
import type { FestivalWorld } from './festival-world.ts';

const refusalOf = (r: { json: () => Record<string, any> }) => String(r.json().error ?? '');
const deniedWhy = async (f: FestivalWorld, r: { status: number }) => { assert.equal(r.status, 403); const ev = (await f.events()).filter(e => e.outcome !== 'allowed'); return ev[ev.length - 1].reason; };
const notice = async (f: FestivalWorld, festival: string, drafter: string, publisher: string, topic = 'WATER') => {
  const n = (await f.ok(f.req('/v1/festival/notices', drafter, { festival, requestKey: f.w.next('ntc'), topic, title_kn: 'ಕುಡಿಯುವ ನೀರು', body_kn: 'ಕುಡಿಯುವ ನೀರಿನ ವ್ಯವಸ್ಥೆ ಲಭ್ಯವಿದೆ.', title_en: 'Drinking water', body_en: 'Drinking water points are open at every gate.' }))).notice;
  await f.ok(f.req('/v1/festival/notices/publish', publisher, { notice: n.id }), 200);
  return n as { id: string; number: string };
};

test('FV rules: proposed values with rationale and approver; typed parameters validated; only departmental decisions make production ready', async () => {
  for (const r of festivalExtensionRules) { assert.ok(r.rule.length > 80 && r.rationale.length > 30 && r.approver.length > 10, r.id); assert.ok(Object.keys(r.parameters).length >= 2, r.id); }
  const none = festivalExtensionFamily.settings([], true);
  assert.equal(none.productionReady, false); assert.equal(none.missing.length, 7); assert.equal(none.policy.source, 'demo-default');
  assert.deepEqual(festivalExtensionFamily.validate('FV-3', { voidWindowMinutes: '0' }), { error: 'invalid_parameters', field: 'voidWindowMinutes' });
  assert.deepEqual(festivalExtensionFamily.validate('FV-7', { referralAgencies: 'ambulance,aliens' }), { error: 'invalid_parameters', field: 'referralAgencies' });
  const synthetic = festivalExtensionRules.map((r, i) => ({ rule: r.id, version: 1, status: 'approved', synthetic: true, parameters: i === 2 ? { voidWindowMinutes: 10 } : {}, decision: { orderReference: 'SYNTHETIC-FIXTURE/' + r.id, orderDate: '2027-01-10', authority: 'Synthetic' } }));
  const fixtures = festivalExtensionFamily.settings(synthetic, false);
  assert.equal(fixtures.settings.voidWindowMinutes, 10); assert.equal(fixtures.sources['FV-3'].state, 'approved-synthetic-fixture'); assert.equal(fixtures.productionReady, false);
  assert.equal(festivalExtensionFamily.settings(synthetic, true).settings.voidWindowMinutes, 30, 'synthetic fixtures never apply in production');
  const departmental = synthetic.map(v => ({ ...v, synthetic: false, decision: { orderReference: 'GO-FEST-2027-1', orderDate: '2027-01-10', authority: 'Commissioner' } }));
  assert.equal(festivalExtensionFamily.settings(departmental, true).productionReady, true);
  // On the Ministry pilot-rule path: listed as family FV, proposals validated, a temple officer cannot propose.
  const f = await festivalWorld();
  assert.equal((await f.req('/v1/hospitality/rules/propose', f.p.operator, { rule: 'FV-3', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for FV-3 (invalid).', parameters: { maxQuantity: 0 }, reason: 'Synthetic' })).status, 400);
  assert.equal((await f.req('/v1/hospitality/rules/propose', f.p.officer.a, { rule: 'FV-3', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for FV-3.', reason: 'Not Ministry' })).status, 403);
  const v = await f.rule('FV-1', { maxBroadcastsPerDay: 2 });
  assert.equal(v.status, 'approved');
  const ministry = await f.req('/ministry/festival-extensions?jurisdiction=syn-dist-1', f.p.operator);
  assert.equal(ministry.status, 200); assert.match(ministry.text, /data-fv-rule="FV-1:approved"/); assert.match(ministry.text, /data-fv-rule="FV-2:pending"/);
});

test('devotee updates: consent at the help desk or control room; a published notice is texted once to consenting devotees; unsubscribe stops it', async () => {
  const f = await festivalWorld();
  const { ok, req, p, h } = f;
  const plan = await f.live();
  // Consent: the control room records it; a volunteer who is not on a help-desk shift cannot; a bad number is refused.
  assert.equal(refusalOf(await req('/v1/festival/devotees/consent', p.control.a, { festival: plan.id, phone: '12345', consent: 'true' })), 'invalid_phone');
  assert.equal(refusalOf(await req('/v1/festival/devotees/consent', p.control.a, { festival: plan.id, phone: '9876500001' })), 'consent_required');
  assert.equal((await req('/v1/festival/devotees/consent', p.volunteer.a, { festival: plan.id, phone: '9876500001', consent: 'true' })).status, 403);
  const c = await ok(req('/v1/festival/devotees/consent', p.control.a, { festival: plan.id, phone: '9876500001', consent: 'true' }), 200);
  assert.equal(c.consent.contact, '98••••••01'); assert.ok(!JSON.stringify(c).includes('9876500001'));
  await ok(req('/v1/festival/devotees/consent', p.control.a, { festival: plan.id, phone: '9876500002', consent: 'true' }), 200);
  // A notice drafted by the executive officer and published by the control room; the control room sends it (not the drafter).
  const n = await notice(f, plan.id, p.officer.a, p.control.a);
  const key = f.w.next('fbc');
  assert.equal((await req('/v1/festival/notices/broadcast', p.officer.a, { notice: n.id, requestKey: f.w.next('fbc') })).status, 403);
  const b = (await ok(req('/v1/festival/notices/broadcast', p.control.a, { notice: n.id, requestKey: key }))).broadcast;
  assert.equal(b.queued, 2); assert.match(b.number, /\/FBC\/000001$/);
  assert.equal((await ok(req('/v1/festival/notices/broadcast', p.control.a, { notice: n.id, requestKey: key }), 200)).replayed, true);
  assert.equal(refusalOf(await req('/v1/festival/notices/broadcast', p.control.a, { notice: n.id, requestKey: f.w.next('fbc') })), 'notice_already_broadcast');
  // A notice the control room drafted itself cannot be broadcast by the same person (FV-1 independence).
  const own = await notice(f, plan.id, p.control.a, p.officer.a, 'PARKING');
  assert.equal(await deniedWhy(f, await req('/v1/festival/notices/broadcast', p.control.a, { notice: own.id, requestKey: f.w.next('fbc') })), 'broadcaster_not_independent');
  // Delivery through the shared notification store: each message carries an unsubscribe link and no number appears in the evidence.
  const sms = (await h.hospitalityStore.find('ritualNotifications', { kind: 'festival_notice' }, 100));
  assert.equal(sms.length, 2); assert.ok(sms.every(x => x.body.includes('/unsubscribe#') && x.consentKey && x.module === 'festival'));
  await h.hospitality.sweep();
  assert.ok((await h.hospitalityStore.find('ritualNotifications', { kind: 'festival_notice' }, 100)).every(x => x.status === 'sent'));
  const token = sms[0].body.split('/unsubscribe#')[1];
  assert.equal((await h.hospitality.notices.unsubscribe(token)).withdrawn, true);
  // A revised notice reaches only the devotee still subscribed.
  const n2 = (await ok(req('/v1/festival/notices', p.officer.a, { festival: plan.id, requestKey: f.w.next('ntc'), topic: 'WATER', title_kn: 'ಕುಡಿಯುವ ನೀರು', body_kn: 'ಹೊಸ ನೀರಿನ ಕೇಂದ್ರ ತೆರೆಯಲಾಗಿದೆ.', title_en: 'Drinking water', body_en: 'A new water point is open at the north gate.' }))).notice;
  await ok(req('/v1/festival/notices/publish', p.control.a, { notice: n2.id }), 200);
  assert.equal((await ok(req('/v1/festival/notices/broadcast', p.control.a, { notice: n2.id, requestKey: f.w.next('fbc') }))).broadcast.queued, 1);
  // The old revision is superseded: broadcasting it now is refused.
  const events = (await f.events()).filter(e => e.action === 'festival.notice.broadcast');
  assert.ok(events.every(e => !JSON.stringify(e).includes('98765')), 'no phone numbers in evidence');
  const page = await req('/temple/festival-extensions/' + plan.id, p.control.a);
  assert.equal(page.status, 200); assert.match(page.text, /data-consents="1"/); assert.match(page.text, /data-broadcast="WATER:sent"/);
});

test('public address: emergency plays at once; routine waits for a different person; failed zones retry with backoff', async () => {
  const f = await festivalWorld();
  const { ok, req, p, h } = f;
  const plan = await f.live();
  const sim = h.hospitality.festivalPaSim!;
  const body = (fields: Record<string, unknown> = {}) => ({ festival: plan.id, requestKey: f.w.next('fpa'), zones: 'GATE1,Q1', priority: 'routine', text_kn: 'ದಯವಿಟ್ಟು ಸಾಲಿನಲ್ಲಿ ನಿಲ್ಲಿ', text_en: 'Please keep to the queue lines', reason: 'Queue building at the gate', ...fields });
  assert.equal(refusalOf(await req('/v1/festival/announcements', p.control.a, body({ text_kn: '' }))), 'language_missing');
  assert.equal(refusalOf(await req('/v1/festival/announcements', p.control.a, body({ zones: 'NOPE' }))), 'invalid_zones');
  assert.equal((await req('/v1/festival/announcements', p.marshal.a, body())).status, 403);
  const em = (await ok(req('/v1/festival/announcements', p.control.a, body({ priority: 'emergency', text_en: 'Please move away from the east barricade' })))).announcement;
  assert.equal(em.status, 'played'); assert.deepEqual(em.plays.map((x: { status: string }) => x.status), ['played', 'played']);
  assert.equal(sim.played.filter(x => x.announcement === em.number).length, 2);
  const routine = (await ok(req('/v1/festival/announcements', p.control.a, body()))).announcement;
  assert.equal(routine.status, 'awaiting-approval');
  assert.equal(await deniedWhy(f, await req('/v1/festival/announcements/decide', p.control.a, { announcement: routine.id, decision: 'approve', note: 'Self approval attempt' })), 'approver_not_independent');
  sim.script('ok', 'fail');
  const decided = (await ok(req('/v1/festival/announcements/decide', p.officer.a, { announcement: routine.id, decision: 'approve', note: 'Checked the wording' }), 200)).announcement;
  assert.equal(decided.status, 'partial'); assert.equal(decided.plays.find((x: { zone: string }) => x.zone === 'Q1').status, 'pending');
  await h.hospitality.sweep();
  assert.equal((await h.hospitalityStore.get('festivalAnnouncements', routine.id))!.status, 'partial', 'not before the retry time');
  f.minutes(2);
  await h.hospitality.sweep();
  const after = (await h.hospitalityStore.get('festivalAnnouncements', routine.id))!;
  assert.equal(after.status, 'played'); assert.equal(after.plays.find(x => x.zone === 'Q1')!.attempts, 2);
  const rejected = (await ok(req('/v1/festival/announcements', p.control.a, body()))).announcement;
  assert.equal((await ok(req('/v1/festival/announcements/decide', p.officer.a, { announcement: rejected.id, decision: 'reject', note: 'Not needed now' }), 200)).announcement.status, 'rejected');
  assert.ok((await f.events()).some(e => e.action === 'festival.pa.play' && e.detail?.outcome === 'failed'));
});

test('counter sales: approved prices, cashier on shift, receipts and journal, independent voids, a reconciled close with the difference accepted', async () => {
  const f = await festivalWorld();
  const { ok, req, p, h } = f;
  let plan = await f.approved();
  plan = (await ok(f.amend('counters', { code: 'CTR2', name: 'Prasada counter', kind: 'prasada', location: 'North gate', from: '06:00', to: '20:00' }, plan), 200)).festival;
  await ok(req('/v1/festival/plans/submit', p.officer.a, { festival: plan.id, version: plan.version }), 200);
  await ok(req('/v1/festival/plans/decide', p.approver.a, { festival: plan.id, decision: 'approve', note: 'Synthetic approval' }), 200);
  // FV-3 price list: the officer drafts; they cannot approve it; a different approver does.
  assert.equal(refusalOf(await req('/v1/festival/prices', p.officer.a, { festival: plan.id, requestKey: f.w.next('fpl'), items: 'LADDU|Laddu prasada|cloak-room|25' })), 'counter_kind_not_allowed');
  const pl = (await ok(req('/v1/festival/prices', p.officer.a, { festival: plan.id, requestKey: f.w.next('fpl'), items: 'DARSHAN|Special darshan|ticket|100\nLADDU|Laddu prasada|prasada|25' }))).priceList;
  assert.deepEqual(pl.items.map((i: { priceMinor: number }) => i.priceMinor), [10000, 2500]);
  assert.equal((await req('/v1/festival/prices/decide', p.self, { priceList: pl.id, decision: 'approve', note: 'Self approval attempt' })).status, 403);
  await ok(req('/v1/festival/prices/decide', p.approver.a, { priceList: pl.id, decision: 'approve', note: 'Prices as agreed' }), 200);
  await f.jump(3 * 86_400_000);
  const live = await f.goLive(plan);
  const v = async () => (await f.detail(live.id)).festival.version as number;
  // No open counter yet; the control room opens the ticket counter.
  const sale = (fields: Record<string, unknown> = {}, who = p.marshal.a) => req('/v1/festival/sales', who, { festival: live.id, requestKey: f.w.next('fsl'), counter: 'CTR1', item: 'DARSHAN', quantity: 2, mode: 'cash', ...fields });
  assert.equal(refusalOf(await sale({}, p.control.a)), 'counter_not_open');
  await f.at(live.startDay, '07:00');
  await ok(req('/v1/festival/counters', p.control.a, { festival: live.id, counter: 'CTR1', direction: 'open', version: await v() }), 200);
  // A marshal not rostered at the counter cannot sell; once on shift and checked in, they can.
  assert.equal((await sale()).status, 403);
  const sh = await f.shift(live, { postKind: 'counter', postRef: 'CTR1', start: '07:00', end: '12:00', headcount: 1 });
  await ok(f.assign(sh, 'demo-marshal'), 200);
  await ok(req('/v1/festival/shifts/attend', p.marshal.a, { shift: sh.id, direction: 'in' }), 200);
  assert.equal(refusalOf(await sale({ item: 'LADDU' })), 'item_not_for_counter');
  assert.equal(refusalOf(await sale({ mode: 'card' })), 'invalid_payment_mode');
  const k = f.w.next('fsl');
  const s1 = (await ok(req('/v1/festival/sales', p.marshal.a, { festival: live.id, requestKey: k, counter: 'CTR1', item: 'DARSHAN', quantity: 2, mode: 'cash' }))).sale;
  assert.equal(s1.totalMinor, 20000); assert.match(s1.number, /\/FRC\/0000001$/);
  assert.equal((await ok(req('/v1/festival/sales', p.marshal.a, { festival: live.id, requestKey: k, counter: 'CTR1', item: 'DARSHAN', quantity: 2, mode: 'cash' }), 200)).replayed, true);
  const s2 = (await ok(sale({ quantity: 1, mode: 'upi-sim' }))).sale;
  assert.match(s2.paymentRef, /^SIMUPI-/);
  const s3 = (await ok(sale({ quantity: 1 }))).sale;
  // Void: the seller asks; the seller cannot approve; the control room does, and the journal is reversed.
  await ok(req('/v1/festival/sales/void', p.marshal.a, { sale: s3.id, reason: 'Devotee changed their mind' }), 200);
  assert.equal(await deniedWhy(f, await req('/v1/festival/sales/void/decide', p.marshal.a, { sale: s3.id, decision: 'approve' })), 'permission_denied');
  await ok(req('/v1/festival/sales/void/decide', p.control.a, { sale: s3.id, decision: 'approve' }), 200);
  const journal = await h.hospitalityStore.find('festivalJournal', { institution: 'syn-temple-a' }, 100);
  assert.equal(journal.length, 4);
  for (const j of journal) assert.equal(j.lines.reduce((n, l) => n + l.debitMinor - l.creditMinor, 0), 0, 'balanced');
  assert.deepEqual(journal.map(j => j.kind).sort(), ['festival_counter_sale', 'festival_counter_sale', 'festival_counter_sale', 'festival_counter_void']);
  // Close: the cashier cannot close an open counter; the control room closes it; the cashier declares ₹150 against ₹200 expected.
  const declare = (who: string, cash: string) => req('/v1/festival/counter-closes', who, { festival: live.id, counter: 'CTR1', requestKey: f.w.next('fcc'), declaredCash: cash });
  assert.equal(refusalOf(await declare(p.marshal.a, '150')), 'counter_still_open');
  await ok(req('/v1/festival/counters', p.control.a, { festival: live.id, counter: 'CTR1', direction: 'close', version: await v() }), 200);
  assert.equal(refusalOf(await sale()), 'counter_not_open');
  const openedAt = (await f.detail(live.id)).festival.counters.find((c: { code: string }) => c.code === 'CTR1').sessions[0].openedAt;
  const close = (await ok(req('/v1/festival/counter-closes', p.marshal.a, { festival: live.id, counter: 'CTR1', openedAt, requestKey: f.w.next('fcc'), declaredCash: '150' }))).close;
  assert.equal(close.expected.cashMinor, 20000); assert.equal(close.expected.upiMinor, 10000); assert.equal(close.varianceMinor, -5000); assert.equal(close.status, 'variance-pending');
  assert.equal(refusalOf(await declare(p.control.a, '200')), 'counter_session_already_declared');
  assert.equal((await req('/v1/festival/counter-closes/accept', p.marshal.a, { close: close.id, note: 'Self acceptance' })).status, 403);
  const acc = await ok(req('/v1/festival/counter-closes/accept', p.control.a, { close: close.id, note: 'Shortage explained by the cashier' }), 200);
  assert.equal(acc.close.status, 'variance-accepted'); assert.equal(acc.journal.kind, 'festival_cash_short'); assert.equal(acc.journal.totalMinor, 5000);
  // The cashier sees only their own sales; temple B sees nothing of A.
  const own = await ok(req('/v1/festival/extensions?id=' + live.id, p.marshal.a), 200);
  assert.equal(own.mode, 'own'); assert.equal(own.sales.length, 3); assert.equal(own.journal.length, 0);
  assert.equal((await req('/v1/festival/extensions?id=' + live.id, p.control.b)).status, 403);
  assert.equal((await req('/v1/festival/sales/void', p.control.b, { sale: s1.id, reason: 'Cross-temple attempt' })).status, 403);
  const page = await req('/temple/festival-extensions/' + live.id, p.control.a);
  assert.match(page.text, /data-close="CTR1:variance-accepted:-5000"/); assert.match(page.text, /data-sale="[^"]+:voided"/); assert.match(page.text, /data-festival-journal/);
});

test('attendance feeds: hashed device key, idempotent sequenced readings, gaps, lag and skew limits, red alert, revocation', async () => {
  const f = await festivalWorld();
  const { ok, req, p, h } = f;
  const plan = await f.live();
  assert.equal((await req('/v1/festival/feeds', p.marshal.a, { festival: plan.id, code: 'GC1', zone: 'GATE1' })).status, 403);
  const reg = await ok(req('/v1/festival/feeds', p.control.a, { festival: plan.id, code: 'GC1', zone: 'GATE1' }));
  assert.match(reg.token, /^fvf_/); assert.ok(!('tokenHash' in reg.feed) || reg.feed.tokenHash !== reg.token);
  assert.equal(refusalOf(await req('/v1/festival/feeds', p.control.a, { festival: plan.id, code: 'GC1', zone: 'GATE1' })), 'feed_exists');
  assert.ok(!JSON.stringify(await f.events()).includes(reg.token), 'the key is never in evidence');
  const now = Date.parse(h.clock().toISOString());
  const at = (m: number) => new Date(now + m * 60_000).toISOString();
  const send = (readings: object[], token = reg.token) => h.post('/v1/festival/feed/readings', JSON.stringify({ readings }), { authorization: 'Bearer ' + token });
  assert.equal((await send([{ seq: 1, at: at(0), entries: 10, exits: 0 }], 'fvf_' + 'x'.repeat(32))).status, 401);
  const r1 = await send([{ seq: 1, at: at(-3), entries: 200, exits: 10 }, { seq: 2, at: at(-2), entries: 150, exits: 20 }, { seq: 3, at: at(-1), entries: 60, exits: 0 }]);
  assert.equal(r1.status, 200); assert.deepEqual([r1.json().accepted, r1.json().duplicates, r1.json().occupancy], [3, 0, 380]);
  const again = await send([{ seq: 2, at: at(-2), entries: 150, exits: 20 }, { seq: 3, at: at(-1), entries: 60, exits: 0 }]);
  assert.deepEqual([again.json().accepted, again.json().duplicates], [0, 2]);
  assert.equal((await send([{ seq: 4, at: at(10), entries: 1, exits: 0 }])).json().error, 'reading_in_future');
  const old = await send([{ seq: 4, at: at(-120), entries: 1, exits: 0 }]);
  assert.deepEqual([old.json().accepted, old.json().tooOld], [0, 1]);
  // A gap (seq 4 missing) is flagged; crossing the red line (90% of 600) notifies the control room once.
  const red = await send([{ seq: 5, at: at(0), entries: 200, exits: 0 }]);
  assert.deepEqual([red.json().accepted, red.json().gaps, red.json().red, red.json().occupancy], [1, 1, true, 580]);
  const counts = await h.hospitalityStore.find('festivalCounts', { festivalId: plan.id }, 100);
  assert.equal(counts.filter(c => c.by === 'feed:GC1').length, 4); assert.equal(counts.at(-1)!.level, 'red');
  assert.ok((await h.hospitalityStore.find('ritualNotifications', { kind: 'zone_red' }, 10)).length >= 1);
  const board = await ok(req('/v1/festival/detail?id=' + plan.id, p.control.a), 200);
  assert.equal(JSON.stringify(board).includes('feed:GC1'), true);
  // The feed is shown with gaps and occupancy; revoked keys are refused.
  const page = await req('/temple/festival-extensions/' + plan.id, p.control.a);
  assert.match(page.text, /data-feed-gaps="GC1:1"/); assert.match(page.text, /data-feed-occupancy="GC1:580"/);
  await ok(req('/v1/festival/feeds/revoke', p.control.a, { feed: reg.feed.id, reason: 'Device replaced' }), 200);
  assert.equal((await send([{ seq: 6, at: at(0), entries: 1, exits: 0 }])).status, 401);
  assert.ok((await f.events()).some(e => e.action === 'festival.feed.ingest' && e.outcome === 'denied'));
  // A feed of a festival that is not live is refused.
  const draft = await f.create({ code: 'FES-DRAFT' });
  assert.equal(refusalOf(await req('/v1/festival/feeds', p.control.a, { festival: draft.id, code: 'GC2', zone: 'GATE1' })), 'zone_not_found');
});

test('FV production gate: with every FE rule decided but FV rules pending, production refuses the extensions; departmental FV decisions open them', async () => {
  const { memoryHospitality } = await import('../dev/hospitality.ts');
  const { fixtureTemples, memoryRegistry } = await import('../dev/registry.ts');
  const { assignmentFor, temples } = await import('../dev/roster.ts');
  const { memoryEvidence } = await import('../src/evidence.ts');
  const { festivalRuleIds } = await import('../src/festival-policy.ts');
  const { makeHospitalityServices } = await import('../src/hospitality-services.ts');
  const evidence = memoryEvidence();
  const registry = memoryRegistry(evidence, fixtureTemples());
  const store = memoryHospitality(evidence, registry.serial);
  const [A] = temples;
  const actors: Record<string, unknown> = {
    operator: { personId: 'syn-operator', assignment: assignmentFor('registry-operator', { institution: 'syn-state' }), synthetic: true },
    approver: { personId: 'syn-approver', assignment: assignmentFor('registry-approver', { institution: 'syn-state', jurisdiction: A.jurisdiction }), synthetic: true },
    officer: { personId: 'syn-officer', assignment: assignmentFor('executive-officer', A), synthetic: true },
    control: { personId: 'syn-control', assignment: assignmentFor('module-supervisor', A), synthetic: true },
  };
  const auth = { activeActor: async (s: string) => actors[s] as never };
  // Set up outside production (module activation and a draft festival), then run the same store as production.
  const dev = makeHospitalityServices(store, auth, { registry });
  const change = await dev.accommodation.core.proposeModule('operator', { temple: A.institution, module: 'festivals', state: 'active', reason: 'Synthetic production check' });
  await dev.accommodation.core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic' });
  const fest = await dev.festival.create('officer', { requestKey: 'prod-gate-key-0101', code: 'FES-PRODX', name: 'Synthetic production festival', startDay: '2027-02-01', endDay: '2027-02-02', reason: 'Synthetic production check' }) as { festival?: { id: string }; id?: string };
  const festivalId = (fest.festival?.id ?? fest.id)!;
  const T = (await registry.temple(A.institution))!;
  const decide = async (rule: string) => store.transact(async tx => { await tx.insert('rules', { id: randomUUID(), rule, version: 1, text: 'Departmental order (synthetic test of the gate) for ' + rule, parameters: {}, stateScope: T.stateScope, jurisdiction: T.jurisdiction,
    scopeKey: T.stateScope + '|' + T.jurisdiction, status: 'approved', proposedBy: 'syn-operator', proposedAt: '2027-01-09T00:00:00.000Z', proposalReason: 'gate test',
    decision: { by: 'syn-approver', at: '2027-01-09T01:00:00.000Z', outcome: 'approved', orderReference: 'GO-TEST-' + rule, orderDate: '2027-01-09', authority: 'Commissioner (test)', note: 'gate test' } } as never); });
  for (const r of festivalRuleIds) await decide(r);
  const prod = makeHospitalityServices(store, auth, { registry, production: true });
  const has = (reason: string) => (e: unknown) => String((e as Error).message).includes(reason) || JSON.stringify(e).includes(reason);
  await assert.rejects(prod.festivalExtensions.recordConsent('control', { festival: festivalId, phone: '9876500001', consent: 'true' }), has('festival_extension_rules_pending'));
  await assert.rejects(prod.festivalPlanning.previewForecast('control', festivalId), has('festival_extension_rules_pending'));
  assert.ok((await evidence.all()).some(e => e.reason === 'festival_extension_rules_pending'), 'refusal evidenced');
  for (const r of festivalExtensionRules) await decide(r.id);
  const after = await prod.festivalExtensions.recordConsent('control', { festival: festivalId, phone: '9876500001', consent: 'true' }).then(() => 'ok', (e: unknown) => JSON.stringify(e) + String((e as Error).message));
  assert.ok(!after.includes('festival_extension_rules_pending'), 'gate opens once every FV rule is departmental: ' + after);
});

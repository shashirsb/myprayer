// EO approvals are visible, part E1 (2026-12-20, "the EO decides everything"): at an EO-final one-line temple the Executive Officer also decides
// room deposit deductions, lost property releases and support restrictions, amenity claims and disputes, and festival announcements and counter voids.
// Each item is raised by someone other than the EO; the EO finds the control on the item page, the item on the module's page, in the bell and in the
// work list (counts agree), and can decide it through the API. The person who raised it never sees it as theirs to decide.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isAuthorityPermission, oneLineEoDecisions, roleTemplate } from '../src/roles.ts';
import { eoWorld, withEo } from './eo-world.ts';
import { amenitiesWorld } from './amenities-world.ts';
import { festivalWorld } from './festival-world.ts';
import { phone, supportWorld } from './grievance-support-world.ts';

let n = 0;
const rk = () => 'e1-' + (++n) + '-' + Date.now();

test('Room deposits: a deduction recorded by the desk waits for the EO (stay desk page, bell, work list) and the EO can decide it', async () => {
  const e = await eoWorld({ activate: { accommodation: ['a', 'b'], prasada: ['a'] } });
  const { h } = e;
  const r = await e.rooms('a', 2);
  const booking = (await e.ok(e.book('a', r.paid.id))).booking;
  await e.ok(h.request('/v1/accommodation/deposits/collect', e.desk.a, { booking: booking.id, mode: 'cash', requestKey: rk() }));
  const pend = await e.ok(h.request('/v1/accommodation/deposits/checkout', e.desk.a, { booking: booking.id, linenReturned: 1, damage: 150, note: 'Broken lamp shade' }), 200);
  assert.equal(pend.deposit.status, 'deduction_pending');
  const dep = pend.deposit.id as string;
  const page = await h.request('/temple/devotee/stay-desk', e.eo);
  assert.equal(page.status, 200, page.text.slice(0, 300));
  assert.match(page.text, /data-form="deposit-decide"|deposit-decide/, 'the stay desk page has the decision control');
  assert.ok(page.text.includes(dep), 'the stay desk page lists the deposit');
  assert.equal((await e.bell()).filter(i => i.href.includes(dep)).length, 1, 'the bell lists it: ' + JSON.stringify(await e.bell()));
  assert.equal((await e.work()).approvals.filter(i => i.href.includes(dep)).length, 1, 'the work list lists it');
  const row = (await e.work()).rows.find(x => x.label === 'Deposit deductions to decide');
  assert.ok(row, 'the module row exists');
  assert.equal(row.count, (await e.bell()).filter(i => /^Deposit deduction/.test(i.label)).length, 'the module count agrees with the bell');
  // The desk worker who recorded it never sees it as theirs to decide.
  assert.equal((await h.request('/v1/accommodation/deposits/decide', e.desk.a, { deposit: dep, decision: 'approve', note: 'Own work' })).status, 403);
  assert.equal((await h.request('/v1/accommodation/deposits/decide', e.eo, { deposit: dep, decision: 'approve', note: 'x' })).json().error, 'note_required');
  const done = await e.ok(h.request('/v1/accommodation/deposits/decide', e.eo, { deposit: dep, decision: 'approve', note: 'Lamp shade and linen checked' }), 200);
  assert.equal(done.deposit.status, 'settled');
  assert.equal((await e.bell()).filter(i => i.href.includes(dep)).length, 0, 'decided, so gone from the bell');
  assert.equal((await e.work()).approvals.filter(i => i.href.includes(dep)).length, 0);
});

test('Help desk: a valuable waiting for a second person and a public source block wait for the EO (support page, bell, work list), and the EO can decide both', async () => {
  const x = await supportWorld();
  const { w, h } = x;
  const e = await withEo(w);
  // The desk checks the owner of a valuable: the second person is the EO.
  const ring = (await w.ok(x.post('found-items', x.desk.a, { description: 'Gold ring with a red stone', category: 'jewellery', foundAt: 'Main shrine steps', storage: 'Strong room tray 2', estimatedRupees: '20000' }))).item;
  const pending = (await w.ok(x.post('found-items/claim', x.desk.a, { item: ring.id, claimantName: 'Synthetic Owner Rao', claimantPhone: phone, descriptionMatched: 'yes', identityKind: 'photo-identity-seen', identityChecked: 'yes' }), 200)).item;
  assert.equal(pending.status, 'release_pending');
  // A public complaint whose source the desk asks to block.
  const first = await w.ok(x.submit('a'));
  const c = await x.caseOf(first.reference);
  const block = (await w.ok(x.post('blocks', x.desk.a, { case: c.id, reason: 'Repeated abusive submissions from this source' }))).block;
  assert.equal(block.status, 'proposed');
  const view = (await w.ok(h.request('/v1/grievances/support/record?id=' + ring.id, e.eo), 200));
  assert.equal(view.can.release, true, 'the item page offers the release to the EO');
  const itemPage = await h.request('/temple/grievances/support/' + ring.id, e.eo);
  assert.equal(itemPage.status, 200, itemPage.text.slice(0, 300));
  assert.match(itemPage.text, /found-release/, 'the item page has the hand-over control');
  const blockPage = await h.request('/temple/grievances/support/' + block.id, e.eo);
  assert.match(blockPage.text, /block-approve/, 'the block page has the decision control');
  const list = await h.request('/temple/grievances/support', e.eo);
  assert.equal(list.status, 200);
  assert.ok(list.text.includes(ring.id) && list.text.includes(block.id), 'the support page lists both');
  for (const id of [ring.id, block.id]) {
    assert.equal((await e.bell()).filter(i => i.href.includes(id)).length, 1, 'the bell lists ' + id + ': ' + JSON.stringify(await e.bell()));
    assert.equal((await e.work()).approvals.filter(i => i.href.includes(id)).length, 1);
  }
  const row = (await e.work()).rows.find(r => r.label === 'Lost property and blocks to decide');
  assert.ok(row, 'the module row exists');
  assert.equal(row.count, 2);
  assert.equal(row.count, (await e.bell()).filter(i => /^(Lost property to hand over|Block a public source)/.test(i.label)).length, 'the count agrees with the bell');
  // Nothing else of the help desk: the EO cannot record a found item.
  assert.equal((await x.post('found-items', e.eo, { description: 'Umbrella', category: 'other', foundAt: 'East gate', storage: 'Locker 1' })).status, 403);
  assert.equal((await x.post('found-items/release', x.desk.a, { item: ring.id })).json().error, 'self_review_refused', 'the person who checked the owner never releases');
  assert.equal((await w.ok(x.post('found-items/release', e.eo, { item: ring.id }), 200)).item.status, 'handed_over');
  assert.equal((await w.ok(x.post('blocks/decide', e.eo, { block: block.id, decision: 'approve', reason: 'Checked the repeated cases' }), 200)).block.status, 'active');
  for (const id of [ring.id, block.id]) assert.equal((await e.bell()).filter(i => i.href.includes(id)).length, 0, 'decided, so gone');
});

test('Help desk: the EO gains no help-desk power, only the decisions', async () => {
  const x = await supportWorld();
  const { w } = x;
  const e = await withEo(w);
  const first = await w.ok(x.submit('a'));
  const c = await x.caseOf(first.reference);
  // The EO holds no help-desk power, so cannot propose; a block proposed by the demo operator (the EO of the other seat) is the EO's own work only for that person.
  assert.equal((await x.post('blocks', e.eo, { case: c.id, reason: 'Repeated abusive submissions from this source' })).status, 403);
  const block = (await w.ok(x.post('blocks', x.desk.a, { case: c.id, reason: 'Repeated abusive submissions from this source' }))).block;
  assert.equal((await e.bell()).filter(i => i.href.includes(block.id)).length, 1);
});

test('Amenities: a lost-token claim, a lost-pass claim and a disputed handover count wait for the EO (point pages, bell, work list), and the EO can decide all three', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req, h, w } = x;
  const e = await withEo(w);
  // Lost token: a deposit locked by wrong codes, the attendant records the claim.
  const pt = await x.point({ kind: 'baggage', capacity: 5 });
  await ok(x.charge(pt, p.attendant.a), 200);
  const { deposit: d, checkCode } = await x.deposited(pt, p.attendant.a, { items: 1, description: 'One blue suitcase' });
  const wrong = checkCode === '0000' ? '1111' : '0000';
  for (let i = 0; i < 3; i++) await x.reclaim(d.token, wrong);
  await ok(req('/v1/amenities/deposits/lost', p.attendant.a, { deposit: d.id, description: 'Blue suitcase with a red tag', idNote: 'Synthetic photo identity seen' }), 200);
  // Disputed handover: the custodian offers a count of 4 on the racks of 1; the other attendant counts again.
  const ho = (await ok(req('/v1/amenities/handovers', p.attendant.a, { point: pt.id, count: 4, requestKey: w.next('aho') }))).handover;
  assert.equal((await ok(req('/v1/amenities/handovers/accept', p.attendant2.a, { handover: ho.id, count: 1 }), 200)).handover.status, 'disputed');
  // Lost pass at a parking lot.
  const lot = await x.point({ kind: 'parking', station: 'syn-parking-01', classes: 'car:2', capacity: undefined });
  await x.fee(lot, 'car', '30');
  const parked = await ok(req('/v1/amenities/parking', p.parking.a, { point: lot.id, vehicleClass: 'car', plate: 'KA 01 AB 1234', requestKey: w.next('apk'), payment: { mode: 'cash' } }));
  await ok(req('/v1/amenities/parking/lost', p.parking.a, { point: lot.id, plate: 'KA01AB1234', note: 'Owner showed the vehicle papers' }), 200);

  const page = async (path: string) => { const r = await h.request(path, e.eo); assert.equal(r.status, 200, path + ' ' + r.text.slice(0, 200)); return r.text; };
  assert.match(await page('/temple/amenities/' + pt.id + '/lost'), /amenity-lost-decide/, 'the lost-token page has the decision control');
  assert.match(await page('/temple/amenities/' + pt.id + '/custody'), /amenity-handover-resolve/, 'the custody page has the resolve control');
  assert.match(await page('/temple/amenities/' + lot.id + '/parking'), /amenity-lost-pass-decide/, 'the parking page has the decision control');
  const home = await page('/temple/amenities');
  assert.match(home, /data-amenity-waiting="[3-9]"/, 'the amenities page lists what waits for the EO');
  const bell = await e.bell();
  const mine = bell.filter(i => /^(Lost-token claim|Lost-pass claim|Handover counts)/.test(i.label));
  assert.equal(mine.length, 3, 'the bell lists the three: ' + JSON.stringify(bell.map(i => i.label)));
  assert.equal((await e.work()).approvals.filter(i => /^(Lost-token claim|Lost-pass claim|Handover counts)/.test(i.label)).length, 3, 'the work list lists the three');
  const row = (await e.work()).rows.find(r => r.label === 'Amenity claims and counts to decide');
  assert.ok(row, 'the module row exists');
  assert.equal(row.count, 3);
  // What else the EO gained: nothing of the supervisor's other work (opening points, rosters, custody takeover).
  assert.equal((await req('/v1/amenities/points/status', e.eo, { point: pt.id, status: 'closed', reason: 'The EO closing a point' })).status, 403);
  assert.equal((await req('/v1/amenities/handovers/takeover', e.eo, { point: pt.id, person: 'x|y', count: 1, reason: 'Not the EO job', requestKey: w.next('aho') })).status, 403);
  // The attendant who recorded the claim never decides; the EO does.
  assert.equal((await req('/v1/amenities/deposits/lost/decide', p.attendant.a, { deposit: d.id, decision: 'approve', note: 'Own claim' })).status, 403);
  assert.equal((await ok(req('/v1/amenities/deposits/lost/decide', e.eo, { deposit: d.id, decision: 'approve', note: 'Description matches the record' }), 200)).deposit.status, 'released');
  assert.equal((await ok(req('/v1/amenities/handovers/resolve', e.eo, { handover: ho.id, note: 'Recounted with both attendants: 1 item on the racks' }), 200)).handover.status, 'resolved');
  assert.equal((await ok(req('/v1/amenities/parking/lost/decide', e.eo, { pass: parked.pass.id, decision: 'approve', note: 'Papers match the registration' }), 200)).pass.status, 'exited');
  assert.equal((await e.bell()).filter(i => /^(Lost-token claim|Lost-pass claim|Handover counts)/.test(i.label)).length, 0, 'decided, so gone from the bell');
  assert.equal((await e.work()).approvals.filter(i => /^(Lost-token claim|Lost-pass claim|Handover counts)/.test(i.label)).length, 0);
});

test('Festivals: a PA announcement, a notice draft and a counter void wait for the EO (festival pages, bell, work list), and the EO can decide all three', async () => {
  const f = await festivalWorld();
  const { ok, req, p, h, w } = f;
  // An approved plan with a price list, live, one counter open with a marshal on shift who sells and asks to void.
  let plan = await f.approved();
  plan = (await ok(f.amend('counters', { code: 'CTR2', name: 'Prasada counter', kind: 'prasada', location: 'North gate', from: '06:00', to: '20:00' }, plan), 200)).festival;
  await ok(req('/v1/festival/plans/submit', p.officer.a, { festival: plan.id, version: plan.version }), 200);
  await ok(req('/v1/festival/plans/decide', p.approver.a, { festival: plan.id, decision: 'approve', note: 'Synthetic approval' }), 200);
  const pl = (await ok(req('/v1/festival/prices', p.officer.a, { festival: plan.id, requestKey: w.next('fpl'), items: 'DARSHAN|Special darshan|ticket|100\nLADDU|Laddu prasada|prasada|25' }))).priceList;
  await ok(req('/v1/festival/prices/decide', p.approver.a, { priceList: pl.id, decision: 'approve', note: 'Prices as agreed' }), 200);
  await f.jump(3 * 86_400_000);
  const live = await f.goLive(plan);
  await f.at(live.startDay, '07:00');
  await ok(req('/v1/festival/counters', p.control.a, { festival: live.id, counter: 'CTR1', direction: 'open', version: (await f.detail(live.id)).festival.version }), 200);
  const sh = await f.shift(live, { postKind: 'counter', postRef: 'CTR1', start: '07:00', end: '12:00', headcount: 1 });
  await ok(f.assign(sh, 'demo-marshal'), 200);
  await ok(req('/v1/festival/shifts/attend', p.marshal.a, { shift: sh.id, direction: 'in' }), 200);
  const sale = (await ok(req('/v1/festival/sales', p.marshal.a, { festival: live.id, requestKey: w.next('fsl'), counter: 'CTR1', item: 'DARSHAN', quantity: 1, mode: 'cash' }))).sale;
  await ok(req('/v1/festival/sales/void', p.marshal.a, { sale: sale.id, reason: 'Devotee changed their mind' }), 200);
  // A routine announcement and a notice draft by the control room.
  const routine = (await ok(req('/v1/festival/announcements', p.control.a, { festival: live.id, requestKey: w.next('fpa'), zones: 'GATE1,Q1', priority: 'routine', text_kn: 'ದಯವಿಟ್ಟು ಸಾಲಿನಲ್ಲಿ ನಿಲ್ಲಿ', text_en: 'Please keep to the queue lines', reason: 'Queue building at the gate' }))).announcement;
  assert.equal(routine.status, 'awaiting-approval');
  const notice = (await ok(req('/v1/festival/notices', p.control.a, { festival: live.id, requestKey: w.next('ntc'), topic: 'WATER', title_kn: 'ಕುಡಿಯುವ ನೀರು', body_kn: 'ಕುಡಿಯುವ ನೀರಿನ ವ್ಯವಸ್ಥೆ ಲಭ್ಯವಿದೆ.', title_en: 'Drinking water', body_en: 'Drinking water points are open at every gate.' }))).notice;
  const e = await withEo(w);
  const ext = await h.request('/temple/festival-extensions/' + live.id, e.eo);
  assert.equal(ext.status, 200, ext.text.slice(0, 300));
  assert.match(ext.text, /festival-pa-decide/, 'the festival page has the announcement decision');
  assert.ok(ext.text.includes(routine.id) && ext.text.includes(sale.id), 'the festival page lists the announcement and the sale');
  assert.match(ext.text, /festival-void-decide/, 'the festival page has the void decision');
  const main = await h.request('/temple/festivals/' + live.id + '/notices', e.eo);
  assert.equal(main.status, 200, main.text.slice(0, 300));
  assert.match(main.text, /festival-notice-publish/, 'the notices page has the publish control');
  assert.ok(main.text.includes(notice.id), 'the notices page lists the draft');
  const mine = (list: { label: string }[]) => list.filter(i => /^(Festival announcement|Counter void|Festival notice) /.test(i.label));
  assert.equal(mine(await e.bell()).length, 3, 'the bell lists the three: ' + JSON.stringify((await e.bell()).map(i => i.label)));
  assert.equal(mine((await e.work()).approvals).length, 3, 'the work list lists the three');
  const row = (await e.work()).rows.find(r => r.label === 'Festival notices, announcements and voids to decide');
  assert.ok(row, 'the module row exists');
  assert.equal(row.count, 3);
  // Nothing else of the control room: the EO cannot go live or draft a notice.
  assert.equal((await req('/v1/festival/notices', e.eo, { festival: live.id, requestKey: w.next('ntc'), topic: 'WATER', title_kn: 'ಕುಡಿಯುವ ನೀರು', body_kn: 'ಕುಡಿಯುವ ನೀರಿನ ವ್ಯವಸ್ಥೆ ಲಭ್ಯವಿದೆ.', title_en: 'x', body_en: 'y' })).status, 403);
  assert.equal((await req('/v1/festival/shifts', e.eo, { festival: live.id, requestKey: w.next('shf'), day: live.startDay, start: '07:00', end: '12:00', postKind: 'zone', postRef: 'GATE1', staffKind: 'crowd-worker', headcount: 2 })).status, 403);
  // The control-room person who drafted never decides their own work; the EO does.
  assert.equal((await req('/v1/festival/announcements/decide', p.control.a, { announcement: routine.id, decision: 'approve', note: 'Own draft' })).status, 403);
  assert.equal((await ok(req('/v1/festival/announcements/decide', e.eo, { announcement: routine.id, decision: 'approve', note: 'Checked the wording' }), 200)).announcement.status.length > 0, true);
  assert.equal((await ok(req('/v1/festival/sales/void/decide', e.eo, { sale: sale.id, decision: 'approve' }), 200)).sale.status, 'voided');
  assert.equal((await ok(req('/v1/festival/notices/publish', e.eo, { notice: notice.id }), 200)).notice.status, 'published');
  assert.equal(mine(await e.bell()).length, 0, 'decided, so gone from the bell');
  assert.equal(mine((await e.work()).approvals).length, 0);
});

test('Templates: only the EO of an EO-final one-line temple holds the four decisions; no other role or EO template does', () => {
  const has = (role: string, eoFinal: boolean, singleLine: boolean) => oneLineEoDecisions.filter(p => roleTemplate(role, eoFinal, singleLine).includes(p));
  assert.deepEqual(has('executive-officer', true, true), oneLineEoDecisions);
  assert.deepEqual(has('executive-officer', true, false), [], 'an EO-final temple with two lines keeps the old list');
  assert.deepEqual(has('executive-officer', false, false), [], 'a temple that is not EO-final keeps the old list');
  for (const role of ['accommodation-supervisor']) assert.deepEqual(has(role, false, false), ['room.charge.dispute'], role + ' keeps its own');
  for (const role of ['helpdesk-operator', 'module-supervisor', 'appointed-administrator', 'finance-approver', 'cashier', 'accountant', 'auditor'])
    for (const [f, l] of [[false, false], [true, false], [true, true]] as const) assert.deepEqual(has(role, f, l), [], role + ' has none of the new permissions');
  // None needs an authority instrument.
  assert.deepEqual(oneLineEoDecisions.filter(isAuthorityPermission), []);
});

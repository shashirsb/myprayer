// Deity Home Booking (Calendar & Rituals): deities and day rates (EO-side approval), per-day booking with no double booking, payment, send out,
// bring back, problems, cancellation and refunds, other temples, and the pages. Clock: Sunday 2027-01-10 10:00 IST (test/hospitality-world.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoModuleAdmin } from '../dev/demo.ts';
import { hospitalityRoutes } from '../src/hospitality-http.ts';
import { visitDays } from '../src/deity-visits.ts';
import { roleTemplate } from '../src/roles.ts';
import { templeWork, workload } from '../src/workload.ts';
import { ritualWorld } from './ritual-world.ts';

async function world() {
  const x = await ritualWorld();
  const { w, h } = x;
  const admin = { a: await h.signIn(demoModuleAdmin, 'rituals-administrator@temple-a'), b: await h.signIn(demoModuleAdmin, 'rituals-administrator@temple-b') };
  const approver = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  w.minute();
  const req = (path: string, who: string, body?: Record<string, unknown>) => h.request(path, who, body);
  const addDeity = (fields: Record<string, unknown> = {}, who = admin.a) => req('/v1/deity-visits/deities', who, { requestKey: w.next('dhd'), name: 'Utsava Srinivasa', rate: '1500', maxDays: '3', ...fields });
  const book = (deity: string, fields: Record<string, unknown> = {}, who = admin.a) => req('/v1/deity-visits', who, { requestKey: w.next('dhb'), deity, from: w.day(1), to: w.day(3),
    name: 'Savitha Rao (synthetic)', phone: '98450 12345', address: '12, Temple Road, Manipal 576104', payment: { mode: 'cash' }, ...fields });
  // A deity with an approved rate (admin adds, the appointed administrator approves).
  const deity = async (fields: Record<string, unknown> = {}) => {
    const d = (await w.ok(addDeity(fields), 201)).deity;
    await w.ok(req('/v1/deity-visits/deities/decide', approver, { deity: d.id, outcome: 'approved' }), 200);
    return d as { id: string; name: string };
  };
  return { ...x, admin, approver, req, addDeity, book, deity };
}

test('deities and day rates: the administrator adds, the approver decides, nobody approves their own rate; other roles refused', async () => {
  const x = await world();
  const { w, req, admin, approver, priest, addDeity, book } = x;
  assert.equal((await addDeity({ rate: '0' })).json().error, 'invalid_rate');
  assert.equal((await addDeity({ maxDays: '0' })).json().error, 'invalid_max_days');
  assert.equal((await addDeity({}, priest.a)).status, 403, 'a priest does not set rates');
  const d = (await w.ok(addDeity(), 201)).deity;
  assert.equal(d.rateMinor, undefined);
  assert.equal(d.pending.rateMinor, 150000);
  assert.equal((await addDeity({ name: 'utsava srinivasa' })).json().error, 'deity_name_taken');
  assert.equal((await book(d.id)).json().error, 'deity_rate_not_approved', 'not bookable before the rate is approved');
  assert.equal((await req('/v1/deity-visits/deities/decide', admin.a, { deity: d.id, outcome: 'approved' })).status, 403);
  const ok = (await w.ok(req('/v1/deity-visits/deities/decide', approver, { deity: d.id, outcome: 'approved' }), 200)).deity;
  assert.equal(ok.rateMinor, 150000);
  assert.equal(ok.maxDays, 3);
  // A rate change waits; bookings meanwhile use the approved rate. A rejected change leaves the old rate.
  await w.ok(req('/v1/deity-visits/deities/rate', admin.a, { deity: d.id, rate: '1800', maxDays: '2' }), 200);
  assert.equal((await req('/v1/deity-visits/deities/rate', admin.a, { deity: d.id, rate: '1900', maxDays: '2' })).json().error, 'rate_change_waiting');
  const v = (await w.ok(book(d.id), 201)).visit;
  assert.equal(v.amountMinor, 3 * 150000);
  const rejected = (await w.ok(req('/v1/deity-visits/deities/decide', approver, { deity: d.id, outcome: 'rejected', note: 'Keep the old rate' }), 200)).deity;
  assert.equal(rejected.rateMinor, 150000);
  assert.equal(rejected.pending, undefined);
  // Paused deities cannot be booked.
  await w.ok(req('/v1/deity-visits/deities/status', admin.a, { deity: d.id, status: 'paused' }), 200);
  assert.equal((await book(d.id, { from: w.day(10), to: w.day(10) })).json().error, 'deity_paused');
  // Another temple's deity is not found there.
  assert.equal((await book(d.id, {}, admin.b)).json().error, 'deity_not_found');
  assert.equal((await req('/v1/deity-visits/deities/status', admin.b, { deity: d.id, status: 'active' })).status, 403);
});

test('booking: both days count, one visit per deity per day, limits and validation; retries replay', async () => {
  const x = await world();
  const { w, req, book, deity, priest } = x;
  assert.deepEqual(visitDays('2027-01-30', '2027-02-01'), ['2027-01-30', '2027-01-31', '2027-02-01']);
  const d = await deity();
  const key = w.next('dhb');
  const first = (await w.ok(book(d.id, { requestKey: key }), 201)).visit;
  assert.deepEqual(first.days, [w.day(1), w.day(2), w.day(3)]);
  assert.equal(first.amountMinor, 450000);
  assert.equal(first.status, 'paid');
  assert.match(first.number, /\/DHB\/000001$/);
  assert.equal((await book(d.id, { requestKey: key })).json().replayed, true);
  assert.equal((await book(d.id, { requestKey: key, name: 'Someone else' })).json().error, 'request_key_reused');
  // Overlap refused (even one day); the next day is free.
  assert.equal((await book(d.id, { from: w.day(3), to: w.day(4) })).json().error, 'deity_already_booked');
  const next = (await w.ok(book(d.id, { from: w.day(4), to: w.day(4), payment: { mode: 'later' } }, priest.a), 201)).visit;
  assert.equal(next.status, 'booked', 'a priest can book; pay later leaves it unpaid');
  assert.equal(next.amountMinor, 150000);
  // Another deity is free on the same days.
  const other = await deity({ name: 'Utsava Ganapati', rate: '1000', maxDays: '2' });
  await w.ok(book(other.id, { from: w.day(1), to: w.day(2) }), 201);
  assert.equal((await book(other.id, { from: w.day(5), to: w.day(7) })).json().error, 'too_many_days');
  assert.equal((await book(d.id, { from: w.day(-1), to: w.day(0) })).json().error, 'visit_in_past');
  assert.equal((await book(d.id, { from: w.day(9), to: w.day(8) })).json().error, 'invalid_to');
  assert.equal((await book(d.id, { from: w.day(9), to: w.day(9), phone: '12345' })).json().error, 'invalid_devotee_phone');
  assert.equal((await book(d.id, { from: w.day(9), to: w.day(9), address: 'short' })).json().error, 'invalid_address');
  assert.equal((await book(d.id, { from: w.day(9), to: w.day(9), payment: { mode: 'upi' } })).json().error, 'payment_reference_required');
  assert.equal((await book(d.id, { from: w.day(200), to: w.day(200) })).json().error, 'visit_too_far_ahead');
  const upi = (await w.ok(book(d.id, { from: w.day(9), to: w.day(9), payment: { mode: 'upi', reference: 'UPI-SYN-0001' } }), 201)).visit;
  assert.equal(upi.payment.reference, 'UPI-SYN-0001');
});

test('a visit from booking to return: pay, send out only when paid, bring back, problems go to the EO', async () => {
  const x = await world();
  const { w, req, book, deity, priest, officer, admin } = x;
  const d = await deity();
  const v = (await w.ok(book(d.id, { from: w.day(0), to: w.day(1), payment: { mode: 'later' } }), 201)).visit;
  const send = (fields: Record<string, unknown> = {}, who = priest.a) => req('/v1/deity-visits/send', who, { visit: v.id, carriedBy: 'Venkataramana Bhatta', items: 'Kavacha, two lamps', condition: 'Good', ...fields });
  assert.equal((await send()).json().error, 'visit_not_paid');
  assert.equal((await req('/v1/deity-visits/pay', admin.a, { visit: v.id, payment: { mode: 'cash', amount: '100' } })).json().error, 'charge_changed');
  await w.ok(req('/v1/deity-visits/pay', admin.a, { visit: v.id, payment: { mode: 'cash' } }), 200);
  assert.equal((await req('/v1/deity-visits/pay', admin.a, { visit: v.id, payment: { mode: 'cash' } })).json().error, 'visit_status_changed');
  assert.equal((await send({ items: '' })).json().error, 'invalid_items');
  const out = (await w.ok(send(), 200)).visit;
  assert.equal(out.status, 'out');
  const back = (fields: Record<string, unknown> = {}) => req('/v1/deity-visits/return', priest.a, { visit: v.id, receivedBy: 'Lakshmi', conditionOk: 'yes', condition: 'Good', allBack: 'no', ...fields });
  assert.equal((await back()).json().error, 'problem_note_required');
  const returned = (await w.ok(back({ note: 'One lamp is missing' }), 200)).visit;
  assert.equal(returned.status, 'returned');
  assert.equal(returned.returned.issue, true);
  // The priest cannot settle; the EO does.
  assert.equal((await req('/v1/deity-visits/settle', priest.a, { visit: v.id, note: 'Devotee returned the lamp' })).status, 403);
  const settled = (await w.ok(req('/v1/deity-visits/settle', officer.a, { visit: v.id, note: 'Devotee returned the lamp next day' }), 200)).visit;
  assert.ok(settled.returned.settled);
  // Evidence for each step.
  const actions = (await x.h.events()).filter(e => e.action.startsWith('ritual.deity.') && e.outcome === 'allowed').map(e => e.action);
  for (const a of ['ritual.deity.add', 'ritual.deity.book', 'ritual.deity.pay', 'ritual.deity.send', 'ritual.deity.return', 'ritual.deity.issue.settle']) assert.ok(actions.includes(a), a);
});

test('cancel frees the days; a paid visit is refunded only when the EO approves, never by the person who cancelled', async () => {
  const x = await world();
  const { w, req, book, deity, priest, officer, admin } = x;
  const d = await deity();
  const v = (await w.ok(book(d.id), 201)).visit;
  assert.equal((await req('/v1/deity-visits/cancel', priest.a, { visit: v.id, reason: 'Devotee changed the date' })).status, 403, 'a priest does not cancel');
  // A request that names another temple than the one the person works in is refused outright, never done at the working temple.
  const forged = await req('/v1/deity-visits/cancel', admin.a, { visit: v.id, reason: 'Devotee changed the date', institution: 'kar-tm999999' });
  assert.equal(forged.status, 409); assert.equal(forged.json().error, 'temple_mismatch');
  assert.equal((await req('/v1/rituals/occurrences', admin.a, { temple: 'kar-tm999999' })).status, 409);
  const c = (await w.ok(req('/v1/deity-visits/cancel', admin.a, { visit: v.id, reason: 'Devotee changed the date' }), 200)).visit;
  assert.equal(c.cancel.refund.status, 'pending');
  assert.equal(c.cancel.refund.amountMinor, 450000);
  await w.ok(book(d.id), 201);   // the same days are free again
  assert.equal((await req('/v1/deity-visits/refund', admin.a, { visit: v.id, outcome: 'approved' })).status, 403);
  const r = (await w.ok(req('/v1/deity-visits/refund', officer.a, { visit: v.id, outcome: 'approved' }), 200)).visit;
  assert.equal(r.cancel.refund.status, 'approved');
  assert.equal((await req('/v1/deity-visits/refund', officer.a, { visit: v.id, outcome: 'approved' })).json().error, 'nothing_to_decide');
  // An unpaid visit cancels with no refund.
  const u = (await w.ok(book(d.id, { from: w.day(5), to: w.day(5), payment: { mode: 'later' } }), 201)).visit;
  const cu = (await w.ok(req('/v1/deity-visits/cancel', admin.a, { visit: u.id, reason: 'Not needed any more' }), 200)).visit;
  assert.equal(cu.cancel.refund, undefined);
});

test('pages: desk, book, visit and deities render per role; every form posts to a known route; menu entry', async () => {
  const x = await world();
  const { w, req, book, deity, priest, officer, admin, approver } = x;
  const d = await deity();
  await w.ok(x.addDeity({ name: 'Utsava Lakshmi', rate: '1200' }), 201);
  const v = (await w.ok(book(d.id), 201)).visit;
  const actionsOf = (html: string) => [...html.matchAll(/<form[^>]*method="post"[^>]*>|<form[^>]*action="[^"]*"[^>]*method="post"[^>]*>/g)].map(m => /action="([^"]+)"/.exec(m[0])![1]);
  const page = async (path: string, who: string, status = 200) => {
    const r = await req(path, who);
    assert.equal(r.status, status, path + ' ' + r.text.slice(0, 300));
    for (const a of actionsOf(r.text)) assert.ok(Object.hasOwn(hospitalityRoutes, a), 'unknown form action ' + a + ' on ' + path);
    return r.text;
  };
  const desk = await page('/temple/deity-visits', admin.a);
  assert.match(desk, /Which deity is free/);
  assert.match(desk, /data-state="paid"/);
  assert.match(desk, /href="\/temple\/deity-visits"/, 'menu entry under Calendar & Rituals');
  assert.match(await page('/temple/deity-visits/book', admin.a), /data-form="deity-book"/);
  assert.match(await page('/temple/deity-visits/book?deity=' + d.id + '&from=' + w.day(5), priest.a), /data-form="deity-book"/);
  const visit = await page('/temple/deity-visits/visits/' + v.id, priest.a);
  assert.match(visit, /data-form="deity-send"/);
  assert.doesNotMatch(visit, /data-form="deity-cancel"/, 'a priest does not cancel');
  assert.match(await page('/temple/deity-visits/visits/' + v.id, admin.a), /data-form="deity-cancel"/);
  // The receipt: a page of its own in the e-ticket layout, for anyone at the temple who can open the visit; none before payment.
  assert.match(await page('/temple/deity-visits/visits/' + v.id, admin.a), new RegExp('href="/temple/deity-visits/visits/' + v.id + '/receipt"'));
  const receipt = await page('/temple/deity-visits/visits/' + v.id + '/receipt', priest.a);
  for (const part of [/href="\/staff\/print.css"/, /class="ticket receipt"/, /data-a4-print/, /Savitha Rao/, /12, Temple Road/, /₹4,500/, /Cash · /, new RegExp('data-qr-content="' + v.number + '"')]) assert.match(receipt, part);
  assert.doesNotMatch(receipt, /98450|data-receipt-cancelled/);
  await page('/temple/deity-visits/visits/' + v.id + '/receipt', admin.b, 404);
  const unpaid = (await w.ok(book(d.id, { from: w.day(6), to: w.day(6), payment: { mode: 'later' } }), 201)).visit;
  assert.equal((await x.h.once('/temple/deity-visits/visits/' + unpaid.id + '/receipt', admin.a)).location, '/temple/deity-visits/visits/' + unpaid.id);
  assert.doesNotMatch(await page('/temple/deity-visits/visits/' + unpaid.id, admin.a), /data-dhb-receipt/);
  // Reservation is not payment: the unpaid visit says what is outstanding; the paid one links its receipt; an unpaid cancellation has no refund.
  const unpaidPage = await page('/temple/deity-visits/visits/' + unpaid.id, admin.a);
  assert.match(unpaidPage, /data-payment-state="due_at_temple"/); assert.match(unpaidPage, /outstanding\. This is a reservation, not a payment/);
  const paidPage = await page('/temple/deity-visits/visits/' + v.id, admin.a);
  assert.match(paidPage, /data-payment-state="paid"/); assert.match(paidPage, /data-receipt-number/);
  await w.ok(req('/v1/deity-visits/cancel', admin.a, { visit: unpaid.id, reason: 'Devotee did not come to pay' }), 200);
  const cancelledUnpaid = await page('/temple/deity-visits/visits/' + unpaid.id, admin.a);
  assert.match(cancelledUnpaid, /data-payment-state="released_unpaid"/); assert.match(cancelledUnpaid, /data-no-refund/); assert.doesNotMatch(cancelledUnpaid, /Refund ₹/);
  const gone = (await w.ok(book(d.id, { from: w.day(8), to: w.day(8) }), 201)).visit;
  await w.ok(req('/v1/deity-visits/cancel', admin.a, { visit: gone.id, reason: 'Devotee changed the date' }), 200);
  assert.match(await page('/temple/deity-visits/visits/' + gone.id + '/receipt', admin.a), /CANCELLED · refund waiting for the Executive Officer/);
  const deities = await page('/temple/deity-visits/deities', admin.a);
  assert.match(deities, /data-form="deity-add"/);
  assert.doesNotMatch(deities, /data-form="deity-rate-approve"/);
  assert.match(await page('/temple/deity-visits/deities', approver), /data-form="deity-rate-approve"/);
  await page('/temple/deity-visits', officer.a);
  await page('/temple/deity-visits/visits/' + v.id, admin.b, 404);
});

test('the approval bell tells the approver about day rates, refunds and problems on return, and clears once decided', async () => {
  const x = await world();
  const { w, h, req, addDeity, book, admin, approver, officer, priest } = x;
  const deityItems = async (who: string) => (await h.bell(who)).filter(i => i.href.startsWith('/temple/deity-visits'));
  const d = (await w.ok(addDeity(), 201)).deity;
  const [rate] = await deityItems(approver);
  assert.equal(rate.label, 'Deity day rate · Utsava Srinivasa');
  assert.equal(rate.href, '/temple/deity-visits/deities#approval-' + d.id);
  assert.match((await req(rate.href.split('#')[0], approver)).text, new RegExp('deity-rate-approve[^]*' + d.id));
  assert.deepEqual(await deityItems(admin.a), [], 'never the person who asked');
  await w.ok(req('/v1/deity-visits/deities/decide', approver, { deity: d.id, outcome: 'approved' }), 200);
  assert.deepEqual(await deityItems(approver), []);
  // A cancelled paid visit: the refund waits for the EO.
  const v = (await w.ok(book(d.id), 201)).visit;
  assert.deepEqual(await deityItems(officer.a), []);
  await w.ok(req('/v1/deity-visits/cancel', admin.a, { visit: v.id, reason: 'Devotee changed the date' }), 200);
  const [refund] = await deityItems(officer.a);
  assert.match(refund.label, /^Deity visit refund · /);
  assert.match((await req(refund.href, officer.a)).text, /data-form="deity-refund"/);
  await w.ok(req('/v1/deity-visits/refund', officer.a, { visit: v.id, outcome: 'approved' }), 200);
  // Something missing on return.
  const out = (await w.ok(book(d.id, { from: w.day(0), to: w.day(0) }), 201)).visit;
  await w.ok(req('/v1/deity-visits/send', priest.a, { visit: out.id, carriedBy: 'Venkataramana Bhatta', items: 'Two lamps', condition: 'Good' }), 200);
  await w.ok(req('/v1/deity-visits/return', priest.a, { visit: out.id, receivedBy: 'Lakshmi', conditionOk: 'yes', condition: 'Good', allBack: 'no', note: 'One lamp is missing' }), 200);
  assert.deepEqual((await deityItems(officer.a)).map(i => i.label), ['Problem on return · Utsava Srinivasa']);
  await w.ok(req('/v1/deity-visits/settle', officer.a, { visit: out.id, note: 'Devotee returned the lamp' }), 200);
  assert.deepEqual(await deityItems(officer.a), []);
});

test('where the Executive Officer decides rates (EO-final temples), the bell lists deity day rates and refunds from others only', async () => {
  const visit = (id: string, by: string) => ({ id, number: 'SYN/DHB/' + id, cancel: { by, refund: { status: 'pending', amountMinor: 150000 } } });
  const overview = { me: 'eo', today: '2027-01-10', moduleActive: true, can: { approveRates: true, approveRefunds: true, move: false },
    deities: [{ id: 'd1', name: 'Utsava Murthy', pending: { rateMinor: 150000, maxDays: 3, by: 'admin' } }, { id: 'd2', name: 'Kai Murthy', pending: { rateMinor: 100000, maxDays: 1, by: 'eo' } }, { id: 'd3', name: 'Decided', rateMinor: 1 }],
    visits: [visit('1', 'admin'), visit('2', 'eo')] };
  const items = async (role: string) => {
    const nav = [{ id: 'rituals', label: 'Calendar & Rituals', icon: 'calendar', match: [], links: [{ label: 'Deity Home Booking', href: '/temple/deity-visits' }] }] as unknown as Parameters<typeof workload>[0];
    const board = workload(nav, new Map(), role, true);
    templeWork(board.read, { deityVisits: { overview: async () => overview }, ritualOps: { overview: async () => ({ can: {} }) }, amenityOps: { overview: async () => ({ points: [], services: [], can: {}, personId: 'eo', mode: 'office' }) }, accounts: { overview: async () => ({ can: { decideRefund: false }, gateApprovals: [], refundApprovals: [], maps: [], exceptions: [], unsettled: [], unexported: 0 }) } } as unknown as Parameters<typeof templeWork>[1], 'session', roleTemplate(role, true).filter(p => role !== 'executive-officer' || ['tariff.approve', 'refund.approve'].includes(p)));
    const v = await board.collect();
    assert.equal(v.incomplete, false);
    return v.approvals.map(a => a.href);
  };
  assert.deepEqual((await items('executive-officer')).sort(), ['/temple/deity-visits/deities#approval-d1', '/temple/deity-visits/visits/1']);
  assert.deepEqual(await items('ritual-worker'), []);
});

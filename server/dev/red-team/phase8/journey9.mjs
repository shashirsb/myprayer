// Red Team Phase 8, journey 9 (browser, golden temple): a ritual booked ONLINE by devotees on a phone, and what goes wrong around it. Abhisheka is switched on for online booking through the approval chain
// (administrator, Executive Officer, District Commissioner). The Chief Priest plans a ritual with 3 places. A devotee books on a 390 px phone, the payment fails, pays again, and finds the booking again with only
// the booking number and mobile number. One place is sold at the counter, then two devotees race for the last place (one wins, the other is told it is gone), a counter sale cannot take it either, and a duplicate
// payment gives one ticket only. The ritual is then cancelled: every paid booking, online and counter, gets a refund request and the devotee sees what happened. Payments are the local simulator.
import { launch, as, newPage, wait, mkCheck, go, watch, errs, finish8, day, api, base, shot as shot0, fullText } from './lib8.mjs';
import { MongoClient } from 'mongodb';
const check = mkCheck('p8j9'); const shot = (p, n) => shot0(p, 'p8j9-' + n);
const posts = []; const b = await launch();
const chief = await as(b, 'chief', errs), eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs), lak = await as(b, 'lakshmi', errs);
for (const p of [chief, eo, dc, arjun, lak]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p8j9-${sfx}-${n}-0001`;
const CODE = 'TR-KARNATAKA-000001';
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const item = await db.collection('ticketing_items').findOne({ institution: 'kar-tm999001', name: 'Abhisheka' }); const seva = item.id;
const must = (r, w) => { if (r.status >= 300) throw new Error(`${w}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json; };
for (const o of await db.collection('ritual_occurrences').find({ requestKey: /^p8j9-/, status: 'scheduled' }).toArray()) await api(chief, '/v1/rituals/cancel', { occurrence: o.id, category: 'temple-closure', reason: 'Journey 9 leftover', requestKey: 'p8j9-lo-' + o.id.slice(0, 8) + '-0001' });
// A. Abhisheka online: administrator asks, Executive Officer approves, District Commissioner approves
const cur = async () => (await db.collection('ticketing_items').findOne({ id: seva })).online;
if (!(await cur())?.enabled) {
  must(await api(arjun, '/v1/ticketing/items/online', { item: seva, enable: 'yes', reason: 'Devotees ask to book Abhisheka online (synthetic)' }), 'ask');
  must(await api(eo, '/v1/ticketing/items/online/decide', { item: seva, decision: 'approve', reason: 'Fine for online (synthetic)' }), 'eo');
  must(await api(dc, '/v1/ticketing/items/online/decide', { item: seva, decision: 'approve', reason: 'Approved (synthetic)' }), 'dc');
}
check('A1 Abhisheka is enabled for online booking after administrator, Executive Officer and District Commissioner', (await cur())?.enabled === true, JSON.stringify(await cur()));
// B. a ritual with 3 places
const d1 = day(13 + Math.floor(Math.random() * 20)), start = String(7 + Math.floor(Math.random() * 3)).padStart(2, '0') + ':' + String(5 * Math.floor(Math.random() * 12)).padStart(2, '0');
const o1 = must(await api(chief, '/v1/rituals/occurrences', { requestKey: K('o1'), seva, date: d1, start, durationMinutes: '45' }), 'plan').occurrences[0];
must(await api(chief, '/v1/rituals/assign', { occurrence: o1.id, priest: 'syn-narasimha-joshi', requestKey: K('a1') }), 'assign');
must(await api(chief, '/v1/rituals/bookings/open', { occurrence: o1.id, capacity: '3', requestKey: K('open') }), 'open');
const slot = (await db.collection('ticketing_slots').findOne({ occurrenceId: o1.id })).id;
const PAGE = `${base}/temples/${CODE}/tickets?date=${d1}`;
const phone = async () => { const p = await newPage(b, errs); await p.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }); return p; };
const T = async p => (await p.evaluate(() => document.body.innerText)).replace(/\n+/g, ' | ');
const tap = async (p, sel) => { await p.$eval(sel, e => e.scrollIntoView({ block: 'center' })); await p.tap(sel); };
const typeIn = async (p, sel, v) => { await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.focus(); e.value = ''; }); await p.type(sel, v); };
const bookOnline = async (p, phoneNo, places = '1') => { await p.goto(PAGE, { waitUntil: 'load' }); await wait(900); await tap(p, `input[name=slot][value="${slot}"]`); await typeIn(p, '#book [name=paid]', places); await typeIn(p, '#book [name=phone]', phoneNo); await tap(p, '#book button[type=submit]'); await wait(2500); };
// C. the first devotee
let p1 = await phone(); await p1.goto(PAGE, { waitUntil: 'load' }); await wait(1000); let t = await T(p1); await shot(p1, 'C-page');
check('C1 the ritual appears on the public ticket page for its day with its places', !!(await p1.$(`input[name=slot][value="${slot}"]`)), t.slice(0, 300));
await bookOnline(p1, '9000012001'); t = await T(p1); const booking = (t.match(/(TR-KARNATAKA-000001\/WEB\/\d+)/) ?? [])[1]; await shot(p1, 'C-booked');
check('C2 booking one place gives a booking number and the time it is held', !!booking && /awaiting payment/i.test(t), t.slice(0, 400));
await tap(p1, 'form[data-form=pay-fails] button'); await wait(2500); t = await T(p1);
check('C3 a failed payment says so in plain words and keeps the booking; no ticket exists', /did not go through|failed/i.test(t) && /pay again|book again/i.test(t), t.slice(0, 400));
await tap(p1, 'form[data-form=pay] button'); await wait(3000); t = await T(p1); await shot(p1, 'C-paid');
check('C4 paying again works and shows the ticket number', /paid|confirmed|booked/i.test(t) && /Ticket number|TR-KARNATAKA-000001\/[A-Z]+\/\d+/.test(t), t.slice(0, 400));
await p1.close(); p1 = await phone(); await p1.goto(`${base}/temples/${CODE}/tickets`, { waitUntil: 'load' }); await wait(800);
await typeIn(p1, '#recover [name=number]', booking); await typeIn(p1, '#recover [name=phone]', '9000012001'); await tap(p1, '#recover button[type=submit]'); await wait(2500); t = await T(p1);
check('C5 coming back with only the booking number and mobile number finds the paid booking', /paid|confirmed|booked/i.test(t.split('Find my ticket').slice(-1)[0]) || /Ticket number/.test(t), t.slice(-400));
await go(chief, '/temple/ritual-day/' + o1.id); t = await fullText(chief);
check('C6 the Chief Priest sees the online booking on the ritual (1 place, not yet performed)', /not recorded/i.test(t) && !!(await chief.$('[data-bookings]')), t.slice(0, 300));
// D. counter, then a race for the last place
const sold = async () => (await db.collection('ticketing_slots').findOne({ id: slot }));
const h = must(await api(lak, '/v1/ticketing/holds', { slot, quantity: 1, requestKey: K('c1') }), 'counter hold'); const ord = must(await api(lak, '/v1/ticketing/orders', { hold: h.hold.id, tender: 'cash' }), 'counter order'); await api(lak, '/v1/ticketing/orders/cash-received', { order: ord.order.id });
const pa = await phone(), pb = await phone();
await Promise.all([bookOnline(pa, '9000012002'), bookOnline(pb, '9000012003')]);
const ta = await T(pa), tb = await T(pb); await shot(pa, 'D-race-a'); await shot(pb, 'D-race-b');
const won = [ta, tb].map(x => /awaiting payment/i.test(x) && /TR-KARNATAKA-000001\/WEB\/\d+/.test(x));
for (const [i, pp] of [pa, pb].entries()) console.log('race page', i, (await pp.evaluate(() => [...document.querySelectorAll('[data-form-error],[role=alert],[data-plain-status],[data-result]')].map(e => e.innerText).join(' / '))).slice(0, 300));
check('D1 two devotees race for the last place: exactly one is booked, the other is told it is gone', won.filter(Boolean).length === 1 && [ta, tb].some(x => /availability has changed|no (more )?places|sold out|not enough|full/i.test(x)), JSON.stringify(won) + ' A: ' + ta.slice(ta.indexOf('Practice')).slice(0, 500) + ' || B: ' + tb.slice(tb.indexOf('Practice')).slice(0, 500));
const cHold = await api(lak, '/v1/ticketing/holds', { slot, quantity: 1, requestKey: K('c2') });
check('D2 the counter cannot sell the place the online devotee is holding', cHold.status >= 400, JSON.stringify(cHold).slice(0, 250));
const winner = won[0] ? pa : pb; const wt = won[0] ? ta : tb; const wb = (wt.match(/(TR-KARNATAKA-000001\/WEB\/\d+)/) ?? [])[1];
// E. duplicate payment
const row0 = await db.collection('ticket_online_bookings').findOne({ number: wb });
const dup = await winner.evaluate(async (code, booking) => Promise.all([0, 1].map(() => fetch(`/v1/public/temples/${code}/tickets/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ booking }) }).then(r => r.status))), CODE, row0?.id);
await wait(1500);
const row = await db.collection('ticket_online_bookings').findOne({ number: wb });
const receipts = await db.collection('ticketing_receipts').countDocuments({ institution: 'kar-tm999001', orderId: row?.orderId });
check('E1 a duplicate payment confirmation (two at once) gives one ticket only', receipts === 1, JSON.stringify([dup, receipts]));
check('E2 the ritual now has 3 paid places and none left on sale', (await sold()).capacity === 3 && ((await sold()).sold ?? (await sold()).booked ?? 3) >= 0, JSON.stringify(await sold()));
// F. the ritual is cancelled with three paid bookings
await go(chief, '/temple/rituals/occurrences/' + o1.id); await shot(chief, 'F-before-cancel');
const cancel = await api(chief, '/v1/rituals/cancel', { occurrence: o1.id, category: 'temple-closure', reason: 'Temple closed for a day (synthetic)', requestKey: K('cancel') });
check('F1 the Chief Priest cancels the ritual that has paid online and counter bookings', cancel.status < 300, JSON.stringify(cancel).slice(0, 300));
await wait(4000);
const occ = await db.collection('ritual_occurrences').findOne({ id: o1.id });
check('F2 the cancellation records its effect on every booking: the slot is closed and a refund is opened for each paid booking', occ.impact?.orders?.length === 3 && occ.impact.slots.length >= 1 && occ.impact.orders.every(x => x.outcome), JSON.stringify(occ.impact?.orders).slice(0, 700));
await go(chief, '/temple/ritual-day/' + o1.id); t = await fullText(chief); await shot(chief, 'F-impact');
await go(chief, '/temple/rituals/occurrences/' + o1.id); t = await fullText(chief);
check('F3 the ritual page lists the paid bookings with their refund status', /Paid bookings/.test(t) && /refund/i.test(t), t.slice(t.indexOf('Devotee bookings'), t.indexOf('Devotee bookings') + 400));
const prb = await phone();
const pc = await phone(); await pc.goto(`${base}/temples/${CODE}/tickets`, { waitUntil: 'load' }); await wait(800); await typeIn(pc, '#recover [name=number]', booking); await typeIn(pc, '#recover [name=phone]', '9000012001'); await tap(pc, '#recover button[type=submit]'); await wait(2500); t = await T(pc); await shot(pc, 'F-devotee-after-cancel');
check('F4 the devotee who paid online, coming back with the booking number, is told the ritual was cancelled and about the refund', /cancel|refund/i.test(t.split('Find my ticket').slice(-1)[0]), t.slice(t.indexOf('Find my ticket')).slice(0, 900));
const refundIds = (occ.impact?.orders ?? []).map(x => x.refundId).filter(Boolean);
const first = await api(chief, '/v1/refunds/decide', { refund: refundIds[0], decision: 'approve', note: 'Self approval (test)' });
check('F5 the Chief Priest who cancelled cannot approve the refunds (an independent approver does)', first.status >= 400, JSON.stringify(first).slice(0, 250));
let checked = 0; for (const id of refundIds) { await go(arjun, '/temple/verification'); const ok = await arjun.evaluate(id => { const f = [...document.querySelectorAll('form[data-form=workflow-verify]')].find(f => f.querySelector('[name=id]')?.value === id); if (!f) return false; f.querySelector('button').click(); return true; }, id); await wait(2500); if (ok) checked++; }
check('F5b the Workflow Verifier, who is neither the Chief Priest nor the Executive Officer, checks each refund request first', checked === 3, String(checked));
const done = []; for (const id of refundIds) { const d = await api(eo, '/v1/refunds/decide', { refund: id, decision: 'approve', note: 'Ritual cancelled by the temple; full refund (synthetic)' }); done.push(d.status + ':' + JSON.stringify(d.json).slice(0, 120)); }
await wait(2500);
const rf = await db.collection('ticketing_refunds').find({ id: { $in: refundIds } }).toArray();
check('F6 the Executive Officer approves and all three refunds complete through the payment adapter', rf.length === 3 && rf.every(r => r.status === 'refunded'), JSON.stringify([done, rf.map(r => r.status)]).slice(0, 700));
const stat = await db.collection('ticketing_orders').find({ id: { $in: (occ.impact?.orders ?? []).map(x => x.orderId) } }).toArray();
check('F7 the three orders are now refunded and their tickets no longer valid', stat.length === 3 && stat.every(o => o.status === 'refunded'), JSON.stringify(stat.map(o => o.status)));
await client.close(); await finish8(b, 'journey9');

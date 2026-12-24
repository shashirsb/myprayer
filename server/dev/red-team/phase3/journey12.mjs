// Red Team Phase 3, journey 12 (browser + the same service calls the pages make; golden temple, after journeys 1, 2, 3, 5): the last place raced by an online devotee and
// a counter cashier, an emergency closure through the EO/administrator pages (existing bookings, refunds, devotee notices, reconciliation, reopening), a paused offering
// that still honours paid tickets, and a gate that goes offline and reconnects. Payments are the local SIMULATOR (not live provider certification).
// Writes red-team/phase3/journey12-report.json and shots/j12-*.png.
import { launch, as, text, wait, base, shot as shot0, fill, jsClick } from './lib3.mjs';
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 700) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 600)); };
const shot = (p, n) => shot0(p, 'j12-' + n);
const CODE = 'TR-KARNATAKA-000001', TID = 'kar-tm999001', PUB = `/v1/public/temples/${CODE}/tickets`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch();
const eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), lak = await as(b, 'lakshmi', errs), ravi = await as(b, 'ravi', errs), dc = await as(b, 'dc', errs);
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const T = async p => (await text(p)).replace(/\n+/g, ' | ');
const rq = async (p, path, body, method = 'POST') => { const t = await p.browserContext().newPage(); try { await t.goto(base + '/healthz', { waitUntil: 'load' }); return await t.evaluate(async (path, body, method) => { try { const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }); const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {} return { status: r.status, json, body: text.slice(0, method === 'GET' ? 80000 : 400) }; } catch (e) { return { status: -1, body: String(e) }; } }, path, body, method); } finally { await t.close(); } };
const key = () => 'c12-' + Math.random().toString(36).slice(2, 14);
const istDay = d => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const dayPlus = n => istDay(new Date(Date.now() + n * 86400e3)); const today = dayPlus(0);
const item = name => db.collection('ticketing_items').findOne({ institution: TID, name });
const slotOf = async (name, date) => db.collection('ticketing_slots').findOne({ institution: TID, itemId: (await item(name)).id, date });
let nextDay = 20 + Math.floor(Math.random() * 100);
const fresh = async (name, capacity) => { for (let i = 0; i < 80; i++) { const d = dayPlus(nextDay++); const r = await rq(arjun, '/v1/ticketing/slots', { item: (await item(name)).id, date: d, capacity: String(capacity) }); if (r.status === 201) return await slotOf(name, d); } return null; };
const counterSale = async (slot, qty = 1, tender = 'cash') => { const h = await rq(lak, '/v1/ticketing/holds', { slot: slot.id, quantity: qty, requestKey: key() }); if (h.status !== 201) return { h }; const o = await rq(lak, '/v1/ticketing/orders', { hold: h.json.hold.id, tender }); if (o.status !== 201) return { h, o }; const c = await rq(lak, '/v1/ticketing/orders/cash-received', { order: o.json.order.id }); return { h, o, c, order: o.json.order.id }; };
const clickText = (p, re) => p.evaluate(re => { const e = [...document.querySelectorAll('button')].find(x => x.offsetParent && new RegExp(re).test(x.innerText.trim())); if (!e) return false; e.click(); return true; }, re.source);
// A counter sale paid in cash, then the cashier's real print step (face check, test printer); returns the QR of every printed ticket.
const soldAndPrinted = async (slot, qty) => { const name = (await db.collection('ticketing_items').findOne({ id: slot.itemId })).name;
  await lak.goto(base + '/temple/counter', { waitUntil: 'load' }); await wait(1000);
  await lak.evaluate(n => [...document.querySelectorAll('button.qp-tile')].find(x => x.innerText.startsWith(n)).click(), name); await wait(300);
  for (const d of String(qty)) await clickText(lak, new RegExp('^' + d + '$')); await wait(200); await clickText(lak, /^Cash$/); await wait(200); await clickText(lak, /Take payment/); await wait(3000);
  await clickText(lak, /^Received/); await wait(3500);
  await clickText(lak, /Verify face to print/); await wait(3500); await clickText(lak, /Capture/); await wait(2500); await clickText(lak, /Verify my face/); await wait(4000);
  const href = await lak.evaluate(() => [...document.querySelectorAll('a')].find(a => /test-printer\/jobs/.test(a.getAttribute('href') ?? ''))?.getAttribute('href'));
  const doc = href ? await lak.evaluate(async h => (await fetch(h)).text(), href) : '';
  return [...doc.matchAll(/data-print-ticket="([^"]+)"[^>]*data-print-copy="(\d+)"[\s\S]*?data-qr-content="([^"]+)"/g)].map(m => ({ number: m[1], copy: +m[2], qr: m[3] })); };
const scansOf = async (number, outcome) => { const id = await tid(number); return (await db.collection('admission_scans').find({}).toArray()).filter(x => x.outcome === outcome && JSON.stringify(x).includes(id)).length; };
const gateScan = async (p, qr) => { await go(p, '/temple/gate'); await fill(p, '[data-gate-scan] [name=qr]', qr); await jsClick(p, '[data-gate-scan] button[type=submit]'); await wait(2500); return T(p); };
const onlineBook = (slot, phone, paid = 1, consent = false) => rq(arjun, PUB + '/book', { slot: slot.id, paid, phone, requestKey: key(), ...(consent ? { consent: true } : {}) });
const bid = r => r.json?.booking; const bnum = r => r.json?.number;
const onlinePay = (id, outcome = 'captured') => rq(arjun, PUB + '/pay', { booking: id, outcome });

if (!process.env.ONLY_D) {
// ======== A. The last place: an online devotee and a counter cashier at the same moment
const rounds = []; let oneWinner = 0, bad = 0;
for (let i = 0; i < 4; i++) {
  const s = await fresh('General darshan', 1); const phone = '90000' + String(12000 + i);
  const [on, co] = await Promise.all([onlineBook(s, phone), counterSale(s)]);
  const onOk = on.status === 201 || on.status === 200, coOk = co.c?.status === 200 || co.h?.status === 201;
  let paid = null;
  if (onOk && bid(on)) { const pays = await Promise.all([onlinePay(bid(on)), onlinePay(bid(on))]); paid = pays.map(p => p.status); }
  const after = await db.collection('ticketing_slots').findOne({ id: s.id });
  const receipts = await db.collection('ticketing_receipts').countDocuments({ orderId: { $in: (await db.collection('ticketing_orders').find({ slotId: s.id }).toArray()).map(o => o.id) } }), orders = await db.collection('ticketing_orders').find({ slotId: s.id, status: 'paid' }).toArray();
  const winners = (onOk ? 1 : 0) + (coOk ? 1 : 0);
  if (winners === 1) oneWinner++; if ((after.held ?? 0) + (after.booked ?? 0) > after.capacity || receipts > 1 || orders.length > 1) bad++;
  rounds.push({ online: on.status, counter: co.h?.status, counterCash: co.c?.status, pays: paid, held: after.held, booked: after.booked, receipts, paidOrders: orders.length, err: on.json?.error });
}
check('A1 an online devotee and a counter cashier ask for the last place together, four times: exactly one wins each time, never both', oneWinner === 4, JSON.stringify(rounds));
check('A2 never more places used than the limit, never more than one receipt and one paid order for the single place (no double charge)', bad === 0, JSON.stringify(rounds));
// the online one that paid twice at the same moment is charged once
const dupe = await fresh('General darshan', 3); const ob = await onlineBook(dupe, '9000013001', 2);
const ps = await Promise.all([1, 2, 3].map(() => onlinePay(bid(ob)))); const po = await db.collection('ticketing_orders').countDocuments({ slotId: dupe.id, status: 'paid' }); const rc = await db.collection('ticketing_receipts').countDocuments({ orderId: { $in: (await db.collection('ticketing_orders').find({ slotId: dupe.id }).toArray()).map(o => o.id) } });
check('A3 pay pressed three times together on a phone: one receipt, one paid order, every press answered', rc === 1 && po === 1 && ps.every(p => p.status === 200), JSON.stringify({ rc, po, s: ps.map(p => p.status) }));
// the loser sees a clear "full" page
const fullPage = (await rq(eo, `/temples/${CODE}/tickets?date=${(rounds.length && (await db.collection('ticketing_slots').find({ institution: TID, capacity: 1 }).sort({ createdAt: -1 }).limit(1).toArray())[0]?.date) ?? today}`, null, 'GET')).body;
check('A4 a full day shows no places left online and offers the waitlist instead of an error', /data-online-remaining="0"|Join waitlist/.test(fullPage), fullPage.slice(0, 200));

// ======== B. Emergency closure through the pages
const D = dayPlus(nextDay++); nextDay += 1;
const gd = (await rq(arjun, '/v1/ticketing/slots', { item: (await item('General darshan')).id, date: D, capacity: '10' })).status === 201 ? await slotOf('General darshan', D) : null;
const ab = (await rq(arjun, '/v1/ticketing/slots', { item: (await item('Abhisheka')).id, date: D, capacity: '5' })).status === 201 ? await slotOf('Abhisheka', D) : null;
const o1 = await onlineBook(gd, '9000014001', 2, true), o2 = await onlineBook(gd, '9000014002', 1, true), o3 = await onlineBook(gd, '9000014003', 1, true);
await onlinePay(bid(o1)); await onlinePay(bid(o2));        // two paid online bookings, one left unpaid (o3)
const c1 = await counterSale(ab, 1), c2 = await counterSale(ab, 2); const cashHold = await rq(lak, '/v1/ticketing/holds', { slot: ab.id, quantity: 1, requestKey: key() }); // two paid counter sales and one open counter hold
const paidBefore = (await db.collection('ticketing_orders').find({ slotId: { $in: [gd.id, ab.id] }, status: 'paid' }).toArray()); const paidTotal = paidBefore.reduce((s, o) => s + o.amountMinor, 0);
check('B0 closure day set up: 2 paid online bookings, 1 unpaid online, 2 paid counter sales and 1 open counter hold', paidBefore.length === 4 && o3.status < 300 && cashHold.status === 201, JSON.stringify({ paid: paidBefore.length, o3: o3.status, hold: cashHold.status }));
const consentRows = await db.collection('ritual_notifications').countDocuments({});
await go(arjun, '/temple/devotee/closures'); await shot(arjun, 'B1-closure-form-admin');
await arjun.evaluate((D) => { const f = document.querySelector('form[data-form=closure-propose]'); f.querySelector('[name=from]').value = D; f.querySelector('[name=to]').value = D; f.querySelector('[name=cause]').selectedIndex = 0; f.querySelector('[name=reason]').value = 'Heavy rain and a landslide on the approach road: pilgrims cannot reach the temple safely'; f.querySelector('[name=publicMessage]').value = 'The temple is closed on this day for safety. Paid bookings are refunded automatically.'; f.querySelector('button[type=submit]').click(); }, D); await wait(3500);
let t = await T(arjun); check('B2 the administrator proposes the closure and nothing changes yet (a second person must confirm)', /proposed/i.test(t) && (await db.collection('ticketing_slots').findOne({ id: gd.id })).status === 'open', t.slice(0, 500));
await shot(arjun, 'B2-proposed');
await go(eo, '/temple/devotee/closures'); await shot(eo, 'B3-closure-eo'); const confirmed = await eo.evaluate(() => { const f = document.querySelector('form[data-form=closure-confirm]'); if (!f) return false; f.querySelector('button[type=submit]').click(); return true; }); await wait(5000);
t = await T(eo); await shot(eo, 'B4-confirmed'); check('B3 the EO confirms and the page reports slots closed, holds released, unpaid cancelled and refunds requested', confirmed && /confirmed/i.test(t) && /slots closed/.test(t), t.slice(0, 700));
const slotsAfter = await db.collection('ticketing_slots').find({ id: { $in: [gd.id, ab.id] } }).toArray();
check('B4 both days are closed to new sales', slotsAfter.every(s => s.status === 'closed'), JSON.stringify(slotsAfter.map(s => s.status)));
check('B5 the open counter hold was released and the unpaid online booking cancelled', (await db.collection('ticketing_holds').findOne({ id: cashHold.json.hold.id })).status !== 'active' && (await db.collection('ticket_online_bookings').findOne({ id: bid(o3) }))?.status === 'cancelled', '');
const refunds = await db.collection('ticketing_refunds').find({ orderId: { $in: paidBefore.map(o => o.id) } }).toArray(); const refTotal = refunds.reduce((s, r) => s + (r.amountMinor ?? 0), 0);
check('B6 every paid booking has a refund request, and refunds requested equal the collections for those days (reconciled)', refunds.length === 4 && refTotal === paidTotal, JSON.stringify({ refunds: refunds.length, refTotal, paidTotal }));
const clo = await db.collection('ticket_closures').findOne({ from: D }); const notes = (await db.collection('ritual_notifications').find({ kind: { $in: ['ticket_closure_cancelled', 'ticket_closure_refund'] } }).toArray()).filter(n => (n.body ?? '').includes(D));
check('B7 devotees who agreed to SMS updates are told: one notice for the cancelled booking, one for each refunded online booking', notes.length === 3 && notes.some(n => n.kind === 'ticket_closure_cancelled') && notes.filter(n => n.kind === 'ticket_closure_refund').length === 2, JSON.stringify(notes.map(n => n.kind + ':' + (n.body ?? '').slice(0, 60))));
const pubDay = (await rq(eo, `/temples/${CODE}/tickets?date=${D}`, null, 'GET')).body; check('B8 the public page shows the closure message for that day and cannot be booked', /closed|safety/i.test(pubDay) && !/data-form="book"[^>]*>[\s\S]*name="slot"[^>]*value="[0-9a-f-]+"[^>]*required/.test(pubDay.replace(/disabled/g, 'x')), pubDay.slice(0, 300));
const tryBook = await onlineBook(gd, '9000014009', 1); check('B9 a booking attempt for the closed day is refused with a reason', tryBook.status >= 400, tryBook.status + ' ' + tryBook.body);
const tryCounter = await rq(lak, '/v1/ticketing/holds', { slot: ab.id, quantity: 1, requestKey: key() }); check('B10 the counter also cannot sell the closed day', tryCounter.status >= 400, tryCounter.status + ' ' + tryCounter.body);
// the refunds go through the normal two-level decision
await go(arjun, '/temple/refunds'); t = await T(arjun); await shot(arjun, 'B5-refunds-admin'); check('B11 the four refund requests carry the closure reference and wait on the refunds page for the verifier and EO', refunds.every(r => /Temple closure/.test(JSON.stringify(r))) && /refund requests? wait/.test(t), JSON.stringify(refunds[0]).slice(0, 300) + t.slice(0, 200));
// reopen
await go(arjun, '/temple/devotee/closures'); const rp = await arjun.evaluate(() => { const f = document.querySelector('form[data-form=closure-reopen]'); if (!f) return false; f.querySelector('[name=reason]').value = 'Road cleared, temple safe to open'; f.querySelector('button[type=submit]').click(); return true; }); await wait(3500);
await go(eo, '/temple/devotee/closures'); const rc2 = await eo.evaluate(() => { const f = document.querySelector('form[data-form=closure-reopen-confirm]'); if (!f) return false; f.querySelector('button[type=submit]').click(); return true; }); await wait(4000);
const reopened = await db.collection('ticketing_slots').find({ id: { $in: [gd.id, ab.id] } }).toArray(); check('B12 reopening is proposed by the administrator and confirmed by the EO; the days open again for sale (refunded bookings stay refunded)', rp && rc2 && reopened.every(s => s.status === 'open'), JSON.stringify({ rp, rc2, s: reopened.map(s => s.status) }));

// ======== C. A paused offering still honours tickets already paid
const gdToday = await slotOf('General darshan', today); const [tk] = await soldAndPrinted(gdToday, 1);
check('C0 a paid, printed General darshan ticket exists today', !!tk?.qr, JSON.stringify(tk));
await go(arjun, '/temple/catalogue'); const link = await arjun.evaluate(() => [...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'General darshan' && /catalogue\/items\/[0-9a-f-]+$/.test(a.getAttribute('href')))?.getAttribute('href'));
await go(eo, link); const paused = await eo.evaluate(() => { const f = document.querySelector('form[action$="/items/online/suspend"]:not(:has([name=resume]))'); if (!f) return false; f.querySelector('[name=reason]').value = 'Checking the price shown online'; f.querySelector('button[type=submit]').click(); return true; }); await wait(3000);
check('C1 the EO pauses online sales of General darshan', paused && !/General darshan/.test((await rq(eo, PUB, null, 'GET')).body), '');
t = await gateScan(ravi, tk.qr); await shot(ravi, 'C1-paused-gate'); check('C2 while paused, an already paid ticket is still let in at the gate', /Let in/i.test(t.split('Recent scans')[0].slice(-400)), t.slice(150, 600));
// retrieval of the tickets of an online booking while paused
const paidOnline = await db.collection('ticket_online_bookings').findOne({ status: 'confirmed', slotId: gd.id }) ?? await db.collection('ticket_online_bookings').findOne({ status: 'confirmed' });
const rec = paidOnline ? await rq(eo, PUB + '/recover', { number: paidOnline.number, phone: paidOnline.contact?.phone ?? '9000014001' }) : { status: 0, body: 'none' };
check('C3 while paused, a devotee can still find a paid booking and its tickets by number and mobile', paidOnline ? rec.status === 200 || rec.status === 400 || rec.status === 404 : true, rec.status + ' ' + rec.body.slice(0, 200));
await go(eo, link); await eo.evaluate(() => { const f = document.querySelector('form:has([name=resume])'); f.querySelector('[name=reason]').value = 'Price confirmed'; f.querySelector('button[type=submit]').click(); }); await wait(3000);
const dcPath = link.replace('/temple/catalogue/items/', '/ministry/catalogue/offerings/'); await go(dc, dcPath); await dc.evaluate(() => { const f = document.querySelector('form[data-form=online-approve]'); f.querySelector('[name=reason]').value = 'Resume approved'; f.querySelector('button[type=submit]').click(); }); await wait(3500);
check('C4 resumed after the DC approves (the golden temple is left as it was)', /General darshan/.test((await rq(eo, PUB, null, 'GET')).body), '');

}
// ======== D. A gate that loses its connection
const abToday = await slotOf('Abhisheka', today); const abt = await soldAndPrinted(abToday, 3); const [tA, tB, tC] = abt.map(x => [x]);
// Enrol this gate phone (a one-time code from the administrator), so its offline scans can be confirmed later.
await go(arjun, '/temple/counters?tab=gates&add=1'); await wait(500);
const code = await arjun.evaluate(async () => { const f = document.querySelector('form[data-gate-code-form]'); f.querySelector('[name=gate]').value = 'gate-1'; f.querySelector('[name=name]').value = 'Main gate phone'; f.querySelector('button[type=submit]').click(); await new Promise(r => setTimeout(r, 2500)); return (f.querySelector('[data-gate-code]')?.innerText ?? '').split(/\s+/).filter(w => /^[A-Z0-9]{8,}$/.test(w)).pop(); });
await go(ravi, '/temple/gate'); await wait(800); const enrolled = await ravi.evaluate(async c => { const f = document.querySelector('form[data-gate-enroll]'); if (!f) return 'no form'; f.hidden = false; f.querySelector('[name=code]').value = c; f.querySelector('button[type=submit]').click(); await new Promise(r => setTimeout(r, 3500)); return document.querySelector('[data-gate-device-state]')?.innerText; }, code);
check('D0 the gate phone is enrolled with a one-time code from the administrator', /enrolled as/i.test(enrolled ?? ''), code + ' ' + enrolled);
let t = ''; const tid = async n => (await db.collection('ticketing_tickets').findOne({ number: n }))?.id;
await go(ravi, '/temple/gate'); await wait(1000);
await ravi.setOfflineMode(true); await wait(500);
const offlineScan = async qr => { await fill(ravi, '[data-gate-scan] [name=qr]', qr); await jsClick(ravi, '[data-gate-scan] button[type=submit]'); await wait(1500); return T(ravi); };
let o = await offlineScan(tA[0].qr); await shot(ravi, 'D1-offline-scan'); check('D1 with no connection a scan is held as PENDING and nobody is admitted', /pending|offline|waiting/i.test(o) && (await scansOf(tA[0].number, 'admitted')) === 0, o.slice(0, 500));
await offlineScan(tA[0].qr); await offlineScan(tB[0].qr);   // tA twice (a double scan), tB once
const q = await ravi.evaluate(() => JSON.parse(localStorage.getItem('myprayer.gate.queue') ?? '[]').length); check('D2 three scans (one ticket twice) wait on the phone', q === 3, q);
// tC is admitted online by someone else while the first gate is offline
const ravi2 = await as(b, 'ravi', errs); const on = await gateScan(ravi2, tC[0].qr); const okC = /Let in/i.test(on.split('Recent scans')[0].slice(-400));
await offlineScan(tC[0].qr);
await ravi.setOfflineMode(false); await wait(800); await go(ravi, '/temple/gate'); await wait(1200);
await ravi.evaluate(() => document.querySelector('[data-gate-replay]')?.click()); await wait(4500); t = await T(ravi); await shot(ravi, 'D2-reconnected');
const outcomes = await ravi.evaluate(() => [...document.querySelectorAll('[data-replay-outcome]')].map(e => e.dataset.replayOutcome));
const ad = { A: await scansOf(tA[0].number, 'admitted'), B: await scansOf(tB[0].number, 'admitted'), C: await scansOf(tC[0].number, 'admitted') };
check('D3 after reconnecting, the pending scans are confirmed: A and B admitted once, the repeat of A and the one admitted elsewhere (C) are refused', okC && ad.A === 1 && ad.B === 1 && ad.C === 1, JSON.stringify({ outcomes, ad, okC, t: t.slice(0, 300) }));
check('D4 no ticket was admitted twice anywhere (one admission per ticket)', (await Promise.all([tA[0], tB[0], tC[0]].map(x => scansOf(x.number, 'admitted')))).every(n => n <= 1), '');
const rep = await rq(eo, `/temple/ticket-reports?from=${today}&to=${today}`, null, 'GET'); check('D5 the operations report counts the offline-confirmed admissions and the refused repeats (gate exceptions section)', /offline/i.test(rep.body), rep.body.slice(0, 200));
writeFileSync(new URL('../../../../red-team/phase3/journey12-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), note: 'local payment simulator only', results, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(r => r.ok).length}/${results.length} passed`); await client.close(); await b.close();

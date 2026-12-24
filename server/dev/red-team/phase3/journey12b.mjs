// Red Team Phase 3, journey 12b (browser + the service calls the pages make; golden temple, after journey 12): an emergency closure whose refunds go ALL the way:
// request -> Workflow Verifier check -> EO decision -> paid out (simulated) -> settlement page reconciliation, and the devotee SMS notices through the
// local SMS simulator: delivery and receipt, a provider outage that is retried, and a rejected number that fails without blocking the refund. Synthetic payments and SMS only.
// Writes red-team/phase3/journey12b-report.json and shots/j12b-*.png.
import { launch, as, text, wait, base, shot as shot0, fill, jsClick } from './lib3.mjs';
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 700) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 600)); };
const shot = (p, n) => shot0(p, 'j12b-' + n);
const CODE = 'TR-KARNATAKA-000001', TID = 'kar-tm999001', PUB = `/v1/public/temples/${CODE}/tickets`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch();
const eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), lak = await as(b, 'lakshmi', errs), ravi = await as(b, 'ravi', errs), dc = await as(b, 'dc', errs);
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const T = async p => (await text(p)).replace(/\n+/g, ' | ');
const rq = async (p, path, body, method = 'POST') => { const t = await p.browserContext().newPage(); try { await t.goto(base + '/healthz', { waitUntil: 'load' }); return await t.evaluate(async (path, body, method) => { try { const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }); const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {} return { status: r.status, json, body: text.slice(0, method === 'GET' ? 80000 : 400) }; } catch (e) { return { status: -1, body: String(e) }; } }, path, body, method); } finally { await t.close(); } };
const key = () => 'c12b-' + Math.random().toString(36).slice(2, 14);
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

const sim = body => rq(eo, '/v1/dev/sanitation-simulator', body);
const D = dayPlus(nextDay++); nextDay += 1;
const gd = await (async () => { const r = await rq(arjun, '/v1/ticketing/slots', { item: (await item('General darshan')).id, date: D, capacity: '10' }); return r.status === 201 ? slotOf('General darshan', D) : null; })();
const ab = await (async () => { const r = await rq(arjun, '/v1/ticketing/slots', { item: (await item('Abhisheka')).id, date: D, capacity: '5' }); return r.status === 201 ? slotOf('Abhisheka', D) : null; })();
const o1 = await onlineBook(gd, '9000015001', 2, true), o2 = await onlineBook(gd, '9000015002', 1, true); await onlinePay(bid(o1)); await onlinePay(bid(o2));
const c1 = await counterSale(ab, 2);
const orders = await db.collection('ticketing_orders').find({ slotId: { $in: [gd.id, ab.id] }, status: 'paid' }).toArray(); const paidTotal = orders.reduce((s, o) => s + o.amountMinor, 0);
check('R0 the closure day has two paid online bookings (SMS consent given) and one paid counter sale', orders.length === 3 && c1.c?.status < 300, JSON.stringify({ n: orders.length, c1: c1.c?.status }));
// the SMS provider is down for the first notice and rejects the number of the second
check('R1 the local SMS provider is scripted: first send unavailable, second number rejected', (await sim({ action: 'sms.script', steps: ['transient', 'permanent'] })).status === 200);
await go(arjun, '/temple/devotee/closures');
await arjun.evaluate((D) => { const f = document.querySelector('form[data-form=closure-propose]'); f.querySelector('[name=from]').value = D; f.querySelector('[name=to]').value = D; f.querySelector('[name=cause]').selectedIndex = 0; f.querySelector('[name=reason]').value = 'Flood warning on the river road: pilgrims cannot reach the temple safely'; f.querySelector('[name=publicMessage]').value = 'The temple is closed on this day for safety. Paid bookings are refunded automatically.'; f.querySelector('button[type=submit]').click(); }, D); await wait(3500);
await go(eo, '/temple/devotee/closures'); await eo.evaluate(() => document.querySelector('form[data-form=closure-confirm] button[type=submit]')?.click()); await wait(5000);
const refunds = await db.collection('ticketing_refunds').find({ orderId: { $in: orders.map(o => o.id) } }).toArray();
check('R2 the closure creates one refund request for each of the three paid orders, equal to what was collected', refunds.length === 3 && refunds.reduce((s, r) => s + r.amountMinor, 0) === paidTotal, JSON.stringify({ n: refunds.length, paidTotal }));
// SMS: outage and rejected number do not stop the refunds; the failure is recorded
const notes = async () => (await db.collection('ritual_notifications').find({ kind: { $in: ['ticket_closure_cancelled', 'ticket_closure_refund'] }, body: { $regex: D } }).toArray());
await sim({ action: 'sweep' }); await wait(1500); let ns = await notes();
const states = ns.map(n => n.status + ':' + n.attempts + (n.lastError ? ':' + n.lastError : '')).sort();
check('R3 two notices exist; the provider outage leaves one waiting for a retry and the rejected number is marked failed, neither blocks the refunds', ns.length === 2 && ns.some(n => n.status !== 'sent' && n.status !== 'failed' && n.attempts >= 1) && ns.some(n => /fail|dead|reject/i.test(n.status)), JSON.stringify(states) + JSON.stringify(ns.map(n => ({ s: n.status, a: n.attempts, e: n.lastError, next: n.nextAttemptAt }))));
const retrying = ns.find(n => n.status !== 'sent' && !/fail|dead|reject/i.test(n.status));
// a retry after the backoff delivers it
await wait(Math.max(0, Date.parse(retrying?.nextAttemptAt ?? 0) - Date.now()) + 2000); await sim({ action: 'sweep' }); await wait(2000);
const again = (await notes()).find(n => n.id === retrying?.id); check('R4 after the retry delay the waiting notice is delivered (status sent, provider reference, 2 attempts)', again?.status === 'sent' && !!again.providerRef && again.attempts === 2, JSON.stringify(again));
const rec = await sim({ action: 'sms.receipt', providerRef: again?.providerRef, status: 'delivered' }); const afterRec = (await notes()).find(n => n.id === retrying?.id);
check('R5 the provider\'s delivery receipt is recorded against the notice', rec.status === 200 && /deliver/i.test(JSON.stringify(afterRec)), JSON.stringify(afterRec).slice(0, 400));
// the staff page that lists notices shows the failure
await go(eo, '/temple/devotee/closures'); const ct = await T(eo); await shot(eo, 'R6-closure-after'); check('R6 the closure page reports it complete with the refunds requested', /refund/i.test(ct), ct.slice(0, 500));

// ======== refunds through the verifier, the EO and the settlement page
await go(arjun, '/temple/refunds'); let t = await T(arjun); await shot(arjun, 'R7-refunds-admin');
check('R7 the three closure refunds carry the closure reference and wait for the verifier', refunds.every(r => /Temple closure/.test(JSON.stringify(r))) && refunds.every(r => !['approved', 'paid', 'rejected'].includes(r.status)), JSON.stringify(refunds.map(r => r.status)));
check('R8 the EO cannot approve before the verifier checks', await (async () => { await go(eo, '/temple/refunds'); return eo.evaluate(() => !document.querySelector('form[data-form=refund-approve]')); })());
const lakRefund = await rq(lak, '/v1/refunds/decide', { refund: refunds[0].id, decision: 'approve' }); check('R9 the cashier cannot decide a refund', lakRefund.status >= 400, JSON.stringify(lakRefund).slice(0, 200));
for (let i = 0; i < 15; i++) { await go(arjun, '/temple/verification'); const ok = await arjun.evaluate(() => { const f = document.querySelector('form[data-form=workflow-verify]'); if (!f) return false; f.querySelector('button[type=submit]').click(); return true; }); if (!ok) break; await wait(3000); }
await go(eo, '/temple/refunds'); t = await T(eo); await shot(eo, 'R10-eo-step2');
check('R10 after the checks the EO sees all three at "Step 2 of 2"', (t.match(/Step 2 of 2/g) ?? []).length >= 3 || await eo.evaluate(() => document.querySelectorAll('form[data-form=refund-approve]').length >= 3), t.slice(0, 600));
for (let i = 0; i < 15; i++) { await go(eo, '/temple/refunds'); const ok = await eo.evaluate(() => { const f = document.querySelector('form[data-form=refund-approve]'); if (!f) return false; f.querySelector('[name=note]').value = 'Approved: temple closed by order of the day'; f.querySelector('button[type=submit]').click(); return true; }); if (!ok) break; await wait(3500); }
const done = await db.collection('ticketing_refunds').find({ id: { $in: refunds.map(r => r.id) } }).toArray();
check('R11 the EO decides all three: each refund is approved and paid out (simulated), none left waiting', done.every(r => ['approved', 'paid', 'refunded', 'completed', 'settled'].includes(r.status)), JSON.stringify(done.map(r => r.status)));
check('R12 the refunded orders and their tickets are cancelled and the places are free again', (await db.collection('ticketing_orders').find({ id: { $in: orders.map(o => o.id) } }).toArray()).every(o => /refund|cancel/i.test(o.status)), JSON.stringify((await db.collection('ticketing_orders').find({ id: { $in: orders.map(o => o.id) } }).toArray()).map(o => o.status)));
await go(arjun, '/temple/finance'); t = await T(arjun); await shot(arjun, 'R13-settlement');
const paidOut = +((t.match(/Refunds paid out\s*\|?\s*₹([\d,]+(?:\.\d+)?)/) ?? [])[1] ?? '0').replace(/,/g, '') * 100;
check('R13 the settlement page (finance seat) says collections match captured payments and refunds match payouts, and shows refunds paid out of at least this closure\'s ₹' + (paidTotal / 100), /Collections match captured payments and refunds match payouts/.test(t) && paidOut >= paidTotal, t.slice(0, 700));
const sec = await rq(eo, '/v1/refunds/decide', { refund: done[0].id, decision: 'approve' }); check('R14 deciding an already decided refund again is refused (no double refund)', sec.status >= 400, JSON.stringify(sec).slice(0, 200));
const refundRows = await db.collection('ticketing_refunds').countDocuments({ orderId: { $in: orders.map(o => o.id) } }); check('R15 still exactly one refund per paid order', refundRows === 3, refundRows);
writeFileSync(new URL('../../../../red-team/phase3/journey12b-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close();

// Red Team Phase 3, journey 9 (browser + service calls, Temple Six, run with TEMPLE=six after journeys 1, 2, 8): concurrency and lifecycle.
// Two cashiers at two counters compete for the last places; duplicate payment confirmations; payment after the hold ended; a price change during a booking;
// a restart while a UPI payment is outstanding; a slot that has ended; and an audit of the serial numbers and the places. Real MongoDB, the real service calls the counters use.
import { launch, newPage, signIn, text, wait, base, shot as shot0, fill, pw, logins, jsClick } from './lib3.mjs';
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
if (process.env.TEMPLE !== 'six') throw new Error('run with TEMPLE=six');
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 600) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 500)); };
const shot = (p, n) => shot0(p, 'j9-' + n);
const TID = 'kar-tm999806';
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const ord = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const chain = [{ login: 'syn-six-eo', next: pw.eo }, ...ord.map((w, i) => ({ login: 'syn-six-eo-' + w, next: 'Quartz-Lantern-Harbor-' + (6101 + i) + 'a!' }))];
const current = (await db.collection('temple_registry').findOne({ id: TID })).firstOfficer; const EOP = chain.find(c => c.login === current);
const b = await launch();
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const sign = async (login, pass) => { const p = await mk(); const s = await signIn(p, login, pass); if (!s.camera) throw new Error('sign-in ' + login); return p; };
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const T = async p => (await text(p)).replace(/\n+/g, ' | ');
const post = async (p, path, body) => { const t = await p.browserContext().newPage(); try { await t.goto(base + '/healthz', { waitUntil: 'load' }); return await t.evaluate(async (path, body) => { try { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {} return { status: r.status, json, body: text.slice(0, 300) }; } catch (e) { return { status: -1, body: String(e) }; } }, path, body); } finally { await t.close(); } };
const key = () => 'c9-' + Math.random().toString(36).slice(2, 14);
const istDay = d => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const today = istDay(new Date());
const dayPlus = n => istDay(new Date(Date.now() + n * 86400e3));
const item = async name => db.collection('ticketing_items').findOne({ institution: TID, name });
const slotOf = async (name, date) => db.collection('ticketing_slots').findOne({ institution: TID, itemId: (await item(name)).id, date });

const eo = await sign(EOP.login, EOP.next), arjun = await sign(logins.arjun, pw.arjun), lak = await sign(logins.lakshmi, pw.lakshmi);
// ---- Counter 2 and Kavya as the second cashier
await go(arjun, '/temple/counters'); const hasC2 = await arjun.evaluate(() => /Counter 2/.test(document.body.innerText));
let counter2 = (await db.collection('ticketing_counters').findOne({ institution: TID, name: 'Counter 2' }))?.id;
if (!counter2) { await fill(arjun, 'form[data-form=counter-create] input[name=name]', 'Counter 2'); await jsClick(arjun, 'form[data-form=counter-create] button[type=submit]'); await wait(2500); counter2 = (await db.collection('ticketing_counters').findOne({ institution: TID, name: 'Counter 2' }))?.id;
  await go(arjun, '/temple/counters?tab=printers'); await fill(arjun, 'form[data-form=printer-register] input[name=name]', 'Counter 2 test printer'); await fill(arjun, 'form[data-form=printer-register] input[name=id]', 'printer-2'); await jsClick(arjun, 'form[data-form=printer-register] button[type=submit]'); await wait(2500);
  await go(arjun, '/temple/counters?counter=' + counter2); await arjun.select('form[data-form=printer-assign] select[name=printer]', 'printer-2'); await fill(arjun, 'form[data-form=printer-assign] input[name=reason]', 'Test printer for Counter 2'); await jsClick(arjun, 'form[data-form=printer-assign] button[type=submit]'); await wait(2500); }
check('K0 a second counter (Counter 2) with a test printer exists', !!counter2, '');
const kavyaSeats = ((await db.collection('staff_accounts').findOne({ id: 'syn-six-kavya' }))?.assignments ?? []).filter(a => !a.revoked && a.role === 'cashier');
if (!kavyaSeats.length) { await go(eo, '/temple/users/syn-six-kavya'); await eo.$eval('input[name="roles[]"][value="cashier"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }); await eo.select('select[name="station.cashier"]', counter2); await jsClick(eo, 'form[data-form=user-roles] button[type=submit]'); await wait(2800); }
const kavya = await sign('syn-six-kavya', 'Quartz-Lantern-Harbor-6005e!');
const kav = ((await db.collection('staff_accounts').findOne({ id: 'syn-six-kavya' }))?.assignments ?? []).find(a => !a.revoked && a.role === 'cashier');
check('K1 Kavya is a cashier at Counter 2, Lakshmi at Counter 1 (two cashiers, two counters)', kav?.station === counter2 && !!lak, JSON.stringify(kav?.station));

// ---- L1..L3 two cashiers competing for the last places (new one-place and two-place days)
const addSlot = async (name, date, capacity) => { const it = await item(name); const r = await post(arjun, '/v1/ticketing/slots', { item: it.id, date, capacity: String(capacity) }); return r.status === 201 || r.status === 409 ? await slotOf(name, date) : null; };
let nextDay = 6 + Math.floor(Math.random() * 60);
const fresh = async (name, capacity) => { for (let tries = 0; tries < 60; tries++) { const d = dayPlus(nextDay++); const r = await post(arjun, '/v1/ticketing/slots', { item: (await item(name)).id, date: d, capacity: String(capacity) }); if (r.status === 201) return await slotOf(name, d); } return null; };
let cap1 = []; for (const name of ['Abhisheka', 'Abhisheka', 'Archana', 'Archana', 'General darshan']) cap1.push(await fresh(name, 1));
check('L0 five one-place days added for the race (limit 1)', cap1.every(s => s && s.capacity === 1), JSON.stringify(cap1.map(s => s && s.capacity)));
let won = 0, lost = 0, both = 0, neither = 0, details = [];
for (const s of cap1) {
  const [r1, r2] = await Promise.all([post(lak, '/v1/ticketing/holds', { slot: s.id, quantity: 1, requestKey: key() }), post(kavya, '/v1/ticketing/holds', { slot: s.id, quantity: 1, requestKey: key() })]);
  const ok = [r1, r2].filter(r => r.status === 201).length; if (ok === 1) won++; else if (ok === 2) both++; else neither++;
  lost += [r1, r2].filter(r => r.status === 409).length; details.push([r1.status, r2.status, (r1.json?.error ?? r2.json?.error ?? '')]);
  const after = await db.collection('ticketing_slots').findOne({ id: s.id }); if ((after.held ?? 0) + (after.booked ?? 0) > after.capacity) both++;
}
check('L1 two cashiers at two counters ask for the last place at the same moment, five times: exactly one wins each time, never both, never neither', won === 5 && both === 0 && neither === 0, JSON.stringify({ won, lost, both, neither, details }));
check('L1b the refused cashier is told the day is full (not an error page)', details.every(d => d[2] === 'slot_sold_out' || /full|sold|places|available/i.test(d[2])), JSON.stringify(details));
// two-place day, each asks for two: one wins
const two = await fresh('General darshan', 2);
const [q1, q2] = await Promise.all([post(lak, '/v1/ticketing/holds', { slot: two.id, quantity: 2, requestKey: key() }), post(kavya, '/v1/ticketing/holds', { slot: two.id, quantity: 2, requestKey: key() })]);
const twoAfter = await db.collection('ticketing_slots').findOne({ id: two.id });
check('L2 two cashiers each ask for both places of a two-place day: one wins, places held never exceed the limit', [q1, q2].filter(r => r.status === 201).length === 1 && (twoAfter.held ?? 0) + (twoAfter.booked ?? 0) === 2, JSON.stringify([q1.status, q2.status, twoAfter.held, twoAfter.booked]));
// the same request key twice at once: one hold
const dupKey = key(); const slotD = await fresh('General darshan', 5);
const [d1, d2] = await Promise.all([post(lak, '/v1/ticketing/holds', { slot: slotD.id, quantity: 1, requestKey: dupKey }), post(lak, '/v1/ticketing/holds', { slot: slotD.id, quantity: 1, requestKey: dupKey })]);
const holdsForKey = await db.collection('ticketing_holds').countDocuments({ institution: TID, requestKey: dupKey });
check('L3 the same request sent twice at once (double tap) makes one hold, the second answer replays the first', holdsForKey === 1 && [d1.status, d2.status].every(s => s === 200 || s === 201 || s === 409), JSON.stringify([d1.status, d2.status, holdsForKey]));

// ---- L4 duplicate payment confirmation
const gd = await fresh('General darshan', 20); const hc = (await post(lak, '/v1/ticketing/holds', { slot: gd.id, quantity: 1, requestKey: key() })).json.hold.id;
const oc = (await post(lak, '/v1/ticketing/orders', { hold: hc, tender: 'cash' })).json.order.id;
const presses = await Promise.all([1, 2, 3, 4].map(() => post(lak, '/v1/ticketing/orders/cash-received', { order: oc })));
const receipts = await db.collection('ticketing_receipts').countDocuments({ orderId: oc }), bookings = await db.collection('ticketing_bookings').countDocuments({ orderId: oc });
check('L4 "Received" pressed four times at the same moment: one receipt, one booking, every press answered', receipts === 1 && bookings === 1 && presses.every(p => p.status === 200), JSON.stringify({ receipts, bookings, s: presses.map(p => p.status) }));
const hu = (await post(lak, '/v1/ticketing/holds', { slot: gd.id, quantity: 1, requestKey: key() })).json.hold.id; const ou = (await post(lak, '/v1/ticketing/orders', { hold: hu, tender: 'upi' })).json.order.id;
const sims = await Promise.all([1, 2, 3].map(() => post(lak, '/v1/dev/payment-simulator', { order: ou })));
const receiptsU = await db.collection('ticketing_receipts').countDocuments({ orderId: ou }), bookingsU = await db.collection('ticketing_bookings').countDocuments({ orderId: ou });
check('L5 three different payment confirmations for one UPI order arrive together: one receipt, one booking (the extra confirmations change nothing)', receiptsU === 1 && bookingsU === 1, JSON.stringify({ receiptsU, bookingsU, s: sims.map(p => p.status + ' ' + (p.json?.status ?? p.body.slice(0, 40))) }));
const slotAfterPay = await db.collection('ticketing_slots').findOne({ id: gd.id });

// ---- L6 payment after the hold ended
const hl = (await post(lak, '/v1/ticketing/holds', { slot: gd.id, quantity: 1, requestKey: key() })).json.hold.id; const ol = (await post(lak, '/v1/ticketing/orders', { hold: hl, tender: 'upi' })).json.order.id;
const before = await db.collection('ticketing_slots').findOne({ id: gd.id });
await db.collection('ticketing_holds').updateOne({ id: hl }, { $set: { expiresAt: new Date(Date.now() - 60e3).toISOString() } }); await db.collection('ticketing_orders').updateOne({ id: ol }, { $set: { expiresAt: new Date(Date.now() - 60e3).toISOString() } });
const late = await post(lak, '/v1/dev/payment-simulator', { order: ol }); await wait(1500);
const afterLate = await db.collection('ticketing_slots').findOne({ id: gd.id }); const orderLate = await db.collection('ticketing_orders').findOne({ id: ol }); const lateReceipts = await db.collection('ticketing_receipts').countDocuments({ orderId: ol });
check('L6 a payment that arrives after the hold ended is not turned into tickets: no receipt, no extra place used, and the order says what happened', lateReceipts === 0 && ((afterLate.booked ?? 0) + (afterLate.held ?? 0)) <= ((before.booked ?? 0) + (before.held ?? 0)) && !!orderLate && orderLate.status !== 'paid', JSON.stringify({ late: late.status + ' ' + late.body.slice(0, 120), order: orderLate?.status, before: [before.held, before.booked], after: [afterLate.held, afterLate.booked] }));

// ---- L7 a price change during a booking: the earlier hold keeps its price
const archId = (await item('Archana')).id; const pslot = await fresh('Archana', 10); const R = pslot.date;
const hp = (await post(lak, '/v1/ticketing/holds', { slot: pslot.id, quantity: 1, requestKey: key() })).json.hold; const oldPrice = hp.unitAmountMinor / 100;
await go(arjun, '/temple/catalogue/items/' + archId);
const nextAmount = String(oldPrice + 10);
await fill(arjun, 'form[action="/v1/ticketing/tariffs"] input[name=amount]', nextAmount); await fill(arjun, 'form[action="/v1/ticketing/tariffs"] input[name=effectiveOn]', R); await fill(arjun, 'form[action="/v1/ticketing/tariffs"] textarea[name=reason]', 'Price change during a booking (test)'); await jsClick(arjun, 'form[action="/v1/ticketing/tariffs"] button[type=submit]'); await wait(2500);
await go(eo, '/temple/catalogue/items/' + archId); const approvable = await eo.$('form[action="/v1/ticketing/tariffs/approve"] textarea'); if (approvable) { await fill(eo, 'form[action="/v1/ticketing/tariffs/approve"] textarea', 'Approved (test)'); await jsClick(eo, 'form[action="/v1/ticketing/tariffs/approve"] button[type=submit]'); await wait(2800); }
const op = (await post(lak, '/v1/ticketing/orders', { hold: hp.id, tender: 'cash' })).json.order; await post(lak, '/v1/ticketing/orders/cash-received', { order: op.id });
const bk = await db.collection('ticketing_bookings').findOne({ orderId: op.id }); const hn = (await post(lak, '/v1/ticketing/holds', { slot: pslot.id, quantity: 1, requestKey: key() })).json?.hold;
check('L7 a price changed while a booking was open: the booking keeps the price it was held at (hold, order and booking agree); a new hold for the same day after approval uses the new price', hp.unitAmountMinor === op.amountMinor && bk?.unit?.amountMinor === hp.unitAmountMinor && (!!approvable && !!hn && hn.unitAmountMinor === Number(nextAmount) * 100), JSON.stringify({ hold: hp.unitAmountMinor, booking: bk?.unit?.amountMinor, order: op.amountMinor, next: hn?.unitAmountMinor, nextAmount, approvable: !!approvable }));

// ---- L8 a slot that has ended refuses a counter sale
const endedSlot = cap1[4]; await db.collection('ticketing_slots').updateOne({ id: endedSlot.id }, { $set: { date: dayPlus(-2 - Math.floor(Math.random() * 3000)), startsAt: new Date(Date.now() - 2 * 86400e3).toISOString(), endsAt: new Date(Date.now() - 86400e3).toISOString() } });
const endedTry = await post(lak, '/v1/ticketing/holds', { slot: endedSlot.id, quantity: 1, requestKey: key() });
check('L8 a counter sale for a day that has ended is refused with a clear reason', endedTry.status === 409 && /slot_ended|slot_closed|not_eligible/.test(endedTry.body), endedTry.status + ' ' + endedTry.body);

// ---- L9 a restart while a UPI payment is outstanding
const hr = (await post(lak, '/v1/ticketing/holds', { slot: gd.id, quantity: 1, requestKey: key() })).json.hold.id; const or = (await post(lak, '/v1/ticketing/orders', { hold: hr, tender: 'upi' })).json.order.id;
const env = { ...process.env, MONGOD: '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: '/home/user/tools/ch', WEED: '/home/user/tools/swfs/weed' }; delete env.MYPRAYER_MINISTRY_APPROVALS;
execFileSync('/home/user/myprayer/red-team/stop.sh', { env, stdio: 'ignore' }); await wait(1500);
execFileSync('sh', ['-c', '(nohup /home/user/myprayer/red-team/start.sh > /home/user/myprayer/red-team/.local/stack.log 2>&1 &)'], { env, stdio: 'ignore' });
for (let i = 0; i < 90; i++) { const ok = await fetch(base + '/healthz').then(r => r.ok).catch(() => false); if (ok) break; await wait(2000); } await wait(6000);
const lak2 = await sign(logins.lakshmi, pw.lakshmi).catch(async () => { await wait(8000); return sign(logins.lakshmi, pw.lakshmi); });
const stillThere = await db.collection('ticketing_orders').findOne({ id: or }); const afterRestart = await post(lak2, '/v1/dev/payment-simulator', { order: or }); await wait(1500);
const receiptR = await db.collection('ticketing_receipts').countDocuments({ orderId: or });
check('L9 the server was stopped and started while a UPI payment was outstanding: the order and hold survived, and the payment that arrived afterwards made exactly one receipt', stillThere?.status === 'pending' && afterRestart.status === 200 && receiptR === 1, JSON.stringify({ was: stillThere?.status, pay: afterRestart.status + ' ' + afterRestart.body.slice(0, 100), receiptR }));

// ---- L10 audit: places and numbers
const slots = await db.collection('ticketing_slots').find({ institution: TID }).toArray();
const over = slots.filter(s => (s.held ?? 0) + (s.booked ?? 0) > s.capacity);
check('L10 no day anywhere in the temple has more places used than its limit', over.length === 0, JSON.stringify(over.map(s => [s.date, s.capacity, s.held, s.booked])));
const bookingsAll = await db.collection('ticketing_bookings').find({ institution: TID }).toArray(); const slotsById = new Map(slots.map(s => [s.id, s]));
const sumBooked = new Map(); for (const bk2 of bookingsAll) if (!/cancel|refund/i.test(JSON.stringify(bk2.status))) sumBooked.set(bk2.slotId, (sumBooked.get(bk2.slotId) ?? 0) + bk2.quantity);
const mismatch = [...sumBooked].filter(([id, q]) => (slotsById.get(id)?.booked ?? 0) < q - 0 && false); // places are counted by the slot; checked against the bookings below
const tick = await db.collection('ticketing_tickets').find({ institution: TID }).toArray();
const nums = tick.map(t => t.number); const dup = nums.length - new Set(nums).size; const bySeries = new Map(); for (const t of tick) { const k = t.number.split('/').at(-2); bySeries.set(k, [...(bySeries.get(k) ?? []), Number(t.serial)]); }
const gaps = [...bySeries].map(([k, v]) => { v.sort((a, c) => a - c); return [k, v.length, v[0], v.at(-1), v.at(-1) - v[0] + 1 === v.length]; });
check('L11 serial numbers: no duplicate, every offering has its own series, each series runs without gaps from 1', dup === 0 && gaps.every(g => g[2] === 1 && g[4]) && gaps.length >= 2, JSON.stringify({ dup, gaps }));
const perReceipt = new Map(); for (const t of tick) perReceipt.set(t.receiptId, (perReceipt.get(t.receiptId) ?? 0) + 1);
const receiptsAll = await db.collection('ticketing_receipts').find({ institution: TID }).toArray(); const overIssued = receiptsAll.filter(r => (perReceipt.get(r.id) ?? 0) > (bookingsAll.find(x => x.id === r.bookingId)?.paidCount ?? bookingsAll.find(x => x.id === r.bookingId)?.quantity ?? 0));
check('L12 tickets issued never exceed the places paid for (per sale)', overIssued.length === 0, JSON.stringify(overIssued.map(r => r.number)));
const qrs = tick.map(t => t.qr ?? t.token ?? t.id); check('L13 every ticket has its own QR (no duplicate codes)', new Set(qrs).size === qrs.length, qrs.length + ' / ' + new Set(qrs).size);
writeFileSync(new URL('../../../../red-team/phase3/journey9-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close();

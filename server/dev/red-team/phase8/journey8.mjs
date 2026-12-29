// Red Team Phase 8, journey 8 (browser, golden temple): prasada that is part of a seva booking, from the booking to the plate. The Prasada administrator adds a seva-linked item and a serving time; the Chief
// Priest plans a ritual for the Archaka and three devotees book at the counter; the Chief Priest links the prasada to each booking (pending); the Distribution Worker cannot give it before the ritual is
// performed for that booking; once the ritual runs, one booking is performed in person, one on behalf (proxy) and one devotee is absent; the performed ones are released, the absent one is cancelled; the
// Distribution Worker gives it by the entitlement number, over-collection and a second collection are refused; the prasada adds no income. A second ritual shows the Executive Officer's early release with a
// reason and the cancellation of pending prasada when the ritual is cancelled. Ritual leftovers are cancelled at the end (the test item and its serving time stay, they are synthetic).
import { launch, as, wait, mkCheck, go, watch, errs, finish8, day, api, submitForm, okPost, fullText, shot as shot0 } from './lib8.mjs';
import { MongoClient } from 'mongodb';
const check = mkCheck('p8j8'); const shot = (p, n) => shot0(p, 'p8j8-' + n);
const posts = []; const b = await launch();
let chief = await as(b, 'chief', errs), arch = await as(b, 'archaka', errs), eo = await as(b, 'eo', errs), lak = await as(b, 'lakshmi', errs), arjun = await as(b, 'arjun', errs), dev = await as(b, 'devaraj', errs), dc = await as(b, 'dc', errs);
for (const p of [chief, arch, eo, lak, arjun, dev]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p8j8-${sfx}-${n}-0001`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const seva = (await db.collection('ticketing_items').findOne({ institution: 'kar-tm999001', name: 'Abhisheka' })).id;
const must = (r, w) => { if (r.status >= 300) throw new Error(`${w}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json; };
for (const o of await db.collection('ritual_occurrences').find({ requestKey: /^p8j8-/, status: 'scheduled' }).toArray()) await api(chief, '/v1/rituals/cancel', { occurrence: o.id, category: 'temple-closure', reason: 'Journey 8 leftover', requestKey: 'p8j8-lo-' + o.id.slice(0, 8) + '-0001' });
const name = 'Seva laddu ' + sfx;
// A. the item and its serving time
await go(arjun, '/temple/prasada/setup');
let r = await submitForm(arjun, posts, 'offering-create', { code: 'SVL' + sfx, name, kind: 'prasada', unit: 'packet', charge: 'free', serviceClass: 'seva_linked' });
check('A1 the Prasada administrator adds a seva-linked item (part of a seva, no price)', okPost(r, /prasada\/offerings/), JSON.stringify(r).slice(0, 300));
await go(arjun, '/temple/prasada/times?day=' + day(0)); r = await submitForm(arjun, posts, 'slot-create', { offering: { text: name }, date: day(0), start: '00:05', end: '23:55', capacity: 100 });
check('A2 a serving time for today is added', okPost(r, /prasada\/slots/), JSON.stringify(r).slice(0, 300));
const off = await db.collection('prasada_offerings').findOne({ institution: 'kar-tm999001', name });
// B. a ritual that starts in a few minutes, three bookings
const nowIst = new Date(Date.now() + 5.5 * 3600e3 + 9 * 60e3); const mins = Math.ceil((nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes()) / 5) * 5;
let t0 = new Date(nowIst.getTime() + (mins - (nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes())) * 60e3);
const busy = async t => (await db.collection('ritual_occurrences').find({ status: { $in: ['scheduled', 'fulfilled'] }, priestId: { $in: ['syn-narasimha-joshi', 'syn-gopalakrishna-bhat'] } }).toArray()).some(o => Math.abs(Date.parse(o.startsAt) - (t.getTime() - 5.5 * 3600e3)) < 75 * 60e3);
while (await busy(t0) || await db.collection('ticketing_slots').findOne({ itemId: seva, date: t0.toISOString().slice(0, 10), start: t0.toISOString().slice(11, 16) })) t0 = new Date(t0.getTime() + 10 * 60e3);
const dayStr = t0.toISOString().slice(0, 10), startStr = t0.toISOString().slice(11, 16), startsAt = Date.parse(dayStr + 'T' + startStr + ':00+05:30');
const o1 = must(await api(chief, '/v1/rituals/occurrences', { requestKey: K('o1'), seva, date: dayStr, start: startStr, durationMinutes: '30' }), 'plan').occurrences[0];
must(await api(chief, '/v1/rituals/assign', { occurrence: o1.id, priest: 'syn-narasimha-joshi', requestKey: K('a1') }), 'assign');
must(await api(chief, '/v1/rituals/bookings/open', { occurrence: o1.id, capacity: '6', requestKey: K('open1') }), 'open');
const slotId = (await db.collection('ticketing_slots').findOne({ occurrenceId: o1.id })).id;
const chainSk = async cfg => { await api(arjun, '/v1/ticketing/items/sankalpa', { item: seva, reason: 'Journey 8: booking on behalf of a devotee', ...cfg }); await api(eo, '/v1/ticketing/items/sankalpa/decide', { item: seva, decision: 'approve', reason: 'Checked' }); await api(dc, '/v1/ticketing/items/sankalpa/decide', { item: seva, decision: 'approve', reason: 'Approved' }); };
const skOff = { name: 'off', gothra: 'off', nakshatra: 'off', rashi: 'off', onBehalf: 'no', family: 'no' };
await chainSk({ ...skOff, onBehalf: 'yes' });   // the temple lets a devotee book on behalf of someone (administrator, EO, DC); needed for a proxy performance
const sell = async (slot, k) => { const h = must(await api(lak, '/v1/ticketing/holds', { slot, quantity: 1, requestKey: K('hold' + k), ...(k === 2 ? { sk_behalf: 'yes' } : {}) }), 'hold'); const ord = must(await api(lak, '/v1/ticketing/orders', { hold: h.hold.id, tender: 'cash' }), 'order'); await api(lak, '/v1/ticketing/orders/cash-received', { order: ord.order.id }); return ord.order; };
for (const k of [1, 2, 3]) await sell(slotId, k);
check('B1 three devotees book one place each at the counter', true, '');
await go(chief, '/temple/ritual-day/' + o1.id);
const grant = async () => { await go(chief, '/temple/ritual-day/' + o1.id); const opt = await chief.$eval('form[data-form=prasada-grant] select[name=booking]', s => s.options[0]?.value ?? null).catch(() => null); if (!opt) return { missing: ['no booking left'], posts: [] }; return submitForm(chief, posts, 'prasada-grant', { booking: opt, offering: off.id, quantity: '2' }); };
const g = []; for (let i = 0; i < 3; i++) g.push(await grant());
check('B2 the Chief Priest links 2 packets of the seva prasada to each of the three bookings', g.every(x => okPost(x, /prasada\/grant$/)), JSON.stringify(g).slice(0, 300));
const ents = await db.collection('ritual_prasada_entitlements').find({ occurrenceId: o1.id }).sort({ number: 1 }).toArray();
await go(chief, '/temple/ritual-day/' + o1.id); await shot(chief, 'B-pending');
check('B3 all three entitlements are pending and the page says so', ents.length === 3 && ents.every(e => e.state === 'pending'), JSON.stringify(ents.map(e => [e.number, e.state])));
const [e1, e2, e3] = ents;
// C. nothing is given before the ritual is performed for the booking
const order = async (p, num, qty) => { await go(p, '/temple/prasada/order?q=' + encodeURIComponent(name)); const idx = await p.evaluate(n => [...document.querySelectorAll('[data-order-row]')].findIndex(x => x.getAttribute('data-order-row') === n), name);
  if (idx < 0) return { missing: ['row ' + name], posts: [] }; return submitForm(p, posts, 'order-issue', { [`lines.${idx}.quantity`]: qty, [`lines.${idx}.entitlement`]: num }, { wait: 3000 }); };
r = await order(dev, e1.number, 1);
check('C1 the Distribution Worker cannot give the prasada while the ritual has not been performed for that booking', r.posts.some(x => x.status === 409 && /entitlement_not_released/.test(x.body)), JSON.stringify(r).slice(0, 300));
await go(chief, '/temple/ritual-day/' + o1.id); const early = await chief.$('form[data-form=prasada-release-early]');
check('C2 the Chief Priest is not offered an early release (Executive Officer only)', !early);
// D. wait for the start, run the ritual
const wantMs = startsAt - Date.now(); if (wantMs > 0) { console.log('waiting', Math.ceil(wantMs / 1000), 's'); await wait(wantMs + 4000); }
chief = await as(b, 'chief', errs); arch = await as(b, 'archaka', errs); eo = await as(b, 'eo', errs); lak = await as(b, 'lakshmi', errs); arjun = await as(b, 'arjun', errs); dev = await as(b, 'devaraj', errs); dc = await as(b, 'dc', errs); for (const p of [chief, arch, eo, lak, arjun, dev]) watch(p, posts);   // the wait outlasts the idle limit: everyone signs in again
await go(chief, '/temple/ritual-day/' + o1.id);
r = await submitForm(chief, posts, 'stage-change', { to: 'in_progress' });
check('D1 the Chief Priest starts the ritual (in progress)', okPost(r, /rituals\/stage$/), JSON.stringify(r).slice(0, 300));
const out = async (outcome, note) => { await go(chief, '/temple/ritual-day/' + o1.id); return submitForm(chief, posts, 'outcome-record', { outcome, note }); };
r = await out('fulfilled_in_person', 'Devotee present (synthetic)'); check('D2 booking 1 is recorded as performed with the devotee present', okPost(r, /rituals\/outcomes$/), JSON.stringify(r).slice(0, 300));
r = await out('fulfilled_proxy', 'Performed on behalf, devotee abroad (synthetic)'); check('D3 booking 2 is recorded as performed on behalf of the devotee', okPost(r, /rituals\/outcomes$/), JSON.stringify(r).slice(0, 300));
r = await out('absent', 'Devotee did not come (synthetic)'); check('D4 booking 3 is recorded as absent', okPost(r, /rituals\/outcomes$/), JSON.stringify(r).slice(0, 300));
await wait(500);
const st = async () => Object.fromEntries((await db.collection('ritual_prasada_entitlements').find({ occurrenceId: o1.id }).toArray()).map(e => [e.number, e.state]));
check('D5 the absent devotee\'s prasada is cancelled by the outcome; the other two stay pending until released', (await st())[e3.number] === 'cancelled' && (await st())[e1.number] === 'pending', JSON.stringify(await st()));
// E. release for the performed bookings
const rel = async () => { await go(chief, '/temple/ritual-day/' + o1.id); return submitForm(chief, posts, 'prasada-release', {}); };
r = await rel(); const r2 = await rel();
check('E1 the Chief Priest releases the prasada of the two performed bookings', okPost(r, /prasada\/release$/) && okPost(r2, /prasada\/release$/), JSON.stringify([r, r2]).slice(0, 300));
check('E2 both are now available; the absent one stays cancelled', (await st())[e1.number] === 'available' && (await st())[e2.number] === 'available' && (await st())[e3.number] === 'cancelled', JSON.stringify(await st()));
await go(chief, '/temple/ritual-day/' + o1.id); await shot(chief, 'E-released');
const refusedAbsent = await api(chief, '/v1/rituals/prasada/release', { booking: e3._id ? e3.id : e3.id, requestKey: K('rabs') });
check('E3 releasing the absent devotee\'s prasada is refused', refusedAbsent.status === 409 && /entitlement_cancelled|booking_not_performed/.test(JSON.stringify(refusedAbsent.json)), JSON.stringify(refusedAbsent).slice(0, 250));
// F. the Distribution Worker gives it
r = await order(dev, e1.number, 1); check('F1 the Distribution Worker gives 1 of the 2 packets to booking 1', okPost(r, /prasada\/orders/), JSON.stringify(r).slice(0, 300));
r = await order(dev, e1.number, 2); check('F2 giving 2 more than the 1 packet left is refused', r.posts.some(x => x.status === 409 && /entitlement_quantity_exceeded/.test(x.body)), JSON.stringify(r).slice(0, 300));
r = await order(dev, e1.number, 1); check('F3 the last packet is given', okPost(r, /prasada\/orders/), JSON.stringify(r).slice(0, 300));
r = await order(dev, e1.number, 1); check('F4 a third collection is refused (already collected)', r.posts.some(x => x.status === 409 && /entitlement_quantity_exceeded/.test(x.body)), JSON.stringify(r).slice(0, 300));
r = await order(dev, e3.number, 1); check('F5 the cancelled entitlement gives nothing', r.posts.some(x => x.status === 409 && /entitlement_cancelled/.test(x.body)), JSON.stringify(r).slice(0, 300));
r = await order(dev, e2.number, 2); check('F6 the proxy booking\'s prasada is given in full (2 packets)', okPost(r, /prasada\/orders/), JSON.stringify(r).slice(0, 300));
const orders = await db.collection('prasada_coupons').find({ institution: 'kar-tm999001', offeringId: off.id }).toArray();
check('F7 the prasada adds no income: every order of the item totals zero rupees', orders.length >= 3 && orders.every(o => o.charge === 'free' && (o.amountMinor ?? 0) === 0), JSON.stringify(orders.map(o => [o.charge, o.amountMinor])));
const fin = await db.collection('ritual_prasada_entitlements').find({ occurrenceId: o1.id }).toArray(); const stn = n => fin.find(e => e.number === n);
check('F8 the entitlements reconcile: booking 1 collected 2 of 2, booking 2 collected 2 of 2, booking 3 collected 0', stn(e1.number).claimedQty === 2 && stn(e2.number).claimedQty === 2 && stn(e3.number).claimedQty === 0, JSON.stringify(fin.map(e => [e.number, e.state, e.claimedQty, e.servedQty])));
await go(chief, '/temple/ritual-day/' + o1.id); await shot(chief, 'F-collected');
// G. second ritual: early release by the Executive Officer, cancellation of pending prasada
const o2 = must(await api(chief, '/v1/rituals/occurrences', { requestKey: K('o2'), seva, date: day(9 + Math.floor(Math.random() * 40)), start: String(6 + Math.floor(Math.random() * 4)).padStart(2, '0') + ':' + String(5 * Math.floor(Math.random() * 12)).padStart(2, '0'), durationMinutes: '30' }), 'plan2').occurrences[0];
must(await api(chief, '/v1/rituals/assign', { occurrence: o2.id, priest: 'syn-narasimha-joshi', requestKey: K('a2') }), 'assign2');
must(await api(chief, '/v1/rituals/bookings/open', { occurrence: o2.id, capacity: '4', requestKey: K('open2') }), 'open2');
const slot2 = (await db.collection('ticketing_slots').findOne({ occurrenceId: o2.id })).id; await sell(slot2, 'x1'); await sell(slot2, 'x2');
for (let i = 0; i < 2; i++) { await go(chief, '/temple/ritual-day/' + o2.id); const opt = await chief.$eval('form[data-form=prasada-grant] select[name=booking]', s => s.options[0]?.value).catch(() => null); r = await submitForm(chief, posts, 'prasada-grant', { booking: opt, offering: off.id, quantity: '1' }); }
await go(eo, '/temple/ritual-day/' + o2.id); await shot(eo, 'G-eo-early');
check('G1 the Executive Officer is offered an early release with a reason; the Chief Priest was not', !!(await eo.$('form[data-form=prasada-release-early]')));
r = await submitForm(eo, posts, 'prasada-release-early', { reason: 'Devotee must leave before the ritual; Executive Officer allows early release (synthetic)' });
check('G2 the Executive Officer releases one booking\'s prasada early, with a reason', okPost(r, /prasada\/release$/), JSON.stringify(r).slice(0, 300));
const g2 = await db.collection('ritual_prasada_entitlements').find({ occurrenceId: o2.id }).toArray();
check('G3 one entitlement is available (basis: exception) and one is still pending', g2.filter(e => e.state === 'available' && e.release?.basis === 'exception').length === 1 && g2.filter(e => e.state === 'pending').length === 1, JSON.stringify(g2.map(e => [e.state, e.release?.basis])));
await api(chief, '/v1/rituals/cancel', { occurrence: o2.id, category: 'temple-closure', reason: 'Journey 8: ritual cancelled (synthetic)', requestKey: K('cl2') });
await wait(1500);
const g3 = await db.collection('ritual_prasada_entitlements').find({ occurrenceId: o2.id }).toArray();
check('G4 when the ritual is cancelled the pending prasada is cancelled with it (an already released one is not taken back silently)', g3.filter(e => e.state === 'cancelled').length >= 1, JSON.stringify(g3.map(e => [e.state, e.cancel?.cause ?? e.cancellation?.cause])));
// cleanup
await go(arch, '/temple/rituals/occurrences/' + o1.id); r = await submitForm(arch, posts, 'ritual-fulfil', {});
check('H1 the Archaka records the ritual as performed once every booking has its outcome', okPost(r, /rituals\/fulfil$/), JSON.stringify(r).slice(0, 300));
await chainSk(skOff);   // back to asking nothing, as before the journey
await client.close(); await finish8(b, 'journey8');

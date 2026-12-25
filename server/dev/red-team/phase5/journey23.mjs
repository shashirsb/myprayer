// Red Team Phase 5 final corrections, journey 23 (browser, golden temple): the four scenarios ChatGPT asked to see in a browser.
// A. partial dormitory check-out: one group leaves, the other group's beds stay taken and cannot be given away.
// B. reschedule to free dates works; reschedule onto taken dates is refused and nothing changes.
// C. emergency closure: a stay is moved to another kind of room at the SAME total price (no extra charge, no duplicate room), and a move at a different price is refused.
// Needs journeys 1 to 8. A payment reversal after settlement needs the Accounting module (not switched on at the golden temple on purpose): see REPORT.md for the unit tests that cover it.
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { launch, as, text, wait, base, shot as shot0, fill, istDay } from './lib5.mjs';
const results = [], errs = []; const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const shot = (p, n) => shot0(p, 'j23-' + n);
const SFX = process.env.SFX ?? '', OFF = Number(process.env.OFF ?? 0), d = n => istDay(new Date(Date.now() + (n + OFF) * 86400e3)); let n = 0;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam'); const G = 'kar-tm999001';
const b = await launch(); const lakshmi = await as(b, 'lakshmi', errs), eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), dc = await as(b, 'dc', errs);
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); }); for (const p of [eo, arjun]) watch(p);
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2600); return posts.slice(); };
const set = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const api = async (p, path, data) => { if (p !== dc) { await p.goto(base + '/temple', { waitUntil: 'load' }); await wait(300); } return p.evaluate(async (path, data) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), credentials: 'same-origin' }); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch {} return { status: r.status, json: j, text: t.slice(0, 600) }; }, path, data); };
const typeId = async name => (await db.collection('accommodation_room_types').findOne({ institution: G, name }))?.id;
const book = (type, from, to, rooms = 1, guests = 1) => api(lakshmi, '/v1/accommodation/bookings', { requestKey: 'j23-' + SFX + Date.now() + '-' + (++n), roomType: type, checkIn: from, checkOut: to, rooms, guests, guest: { name: 'Synthetic J23 Guest ' + n, phone: '98765' + String(50000 + n + Math.floor(Math.random() * 900)) }, payment: { mode: 'cash' } });
const id = r => r.json.booking?.id;
const getB = i => db.collection('accommodation_bookings').findOne({ id: i });
// ---- A. dormitory: two groups, one leaves
const dorm = await typeId('Dormitory'); await db.collection('accommodation_rooms').updateMany({ institution: G, roomTypeId: dorm }, { $set: { status: 'ready' } });
const today = istDay(new Date()), tomorrow = istDay(new Date(Date.now() + 86400e3));
const free = await db.collection('accommodation_rooms').find({ institution: G, roomTypeId: dorm }).toArray(); const labels = free.map(r => r.label).sort();
const g1 = await book(dorm, today, tomorrow, 2, 2), g2 = await book(dorm, today, tomorrow, 3, 3);
check('A1 two groups book the dormitory by the bed (2 beds and 3 beds)', g1.status === 201 && g2.status === 201, JSON.stringify([g1.text.slice(0, 120), g2.text.slice(0, 120)]));
const c1 = await api(lakshmi, '/v1/accommodation/bookings/check-in', { booking: id(g1), roomLabels: labels.slice(0, 2).join(',') }), c2 = await api(lakshmi, '/v1/accommodation/bookings/check-in', { booking: id(g2), roomLabels: labels.slice(2, 5).join(',') });
check('A2 both groups are checked in to their own beds', c1.status === 200 && c2.status === 200, JSON.stringify([c1.text.slice(0, 160), c2.text.slice(0, 160)]));
const out1 = await api(lakshmi, '/v1/accommodation/bookings/check-out', { booking: id(g1) }); const rooms = await db.collection('accommodation_rooms').find({ institution: G, roomTypeId: dorm }).toArray(); const st = l => rooms.find(r => r.label === l)?.status;
check('A3 the first group leaves: its two beds go to cleaning, the other group\'s three beds stay occupied', out1.status === 200 && labels.slice(0, 2).every(l => st(l) !== 'occupied' && st(l) !== 'ready') && labels.slice(2, 5).every(l => st(l) === 'occupied'), JSON.stringify(labels.slice(0, 5).map(l => [l, st(l)])));
const steal = await api(lakshmi, '/v1/accommodation/bookings', { requestKey: 'j23-steal-' + SFX + Date.now(), roomType: dorm, checkIn: today, checkOut: tomorrow, rooms: 1, guests: 1, guest: { name: 'Synthetic J23 Late Guest', phone: '9876555555' }, payment: { mode: 'cash' } }); const stealId = id(steal);
const ci3 = stealId ? await api(lakshmi, '/v1/accommodation/bookings/check-in', { booking: stealId, roomLabels: labels[2] }) : { status: 0, text: steal.text };
check('A4 a new guest cannot be put in a bed the staying group still holds, and the staying group is untouched', ci3.status >= 400 && (await getB(id(g2))).status === 'checked_in', JSON.stringify([ci3.status, ci3.text.slice(0, 160)]));
if (stealId) await api(lakshmi, '/v1/accommodation/bookings/cancel', { booking: stealId, reason: 'Synthetic: test guest removed' });
await api(lakshmi, '/v1/accommodation/bookings/check-out', { booking: id(g2) });
// ---- set-up for B and C: a kind of room with one unit at the Vishnu Pilgrim Lodge, at the same price as Standard (300)
const facLodge = (await db.collection('accommodation_facilities').find({ institution: G }).toArray()).find(f => /Lodge/.test(f.name)); const stdId = await typeId('Standard');
const TW = 'Twin ' + (SFX || Date.now() % 100000);
await go(arjun, '/temple/accommodation/setup'); await arjun.$eval('form[data-form=roomtype-create] select[name=facility]', (s, name) => { const o = [...s.options].find(o => o.text.includes(name)); s.value = o.value; }, facLodge.name);
await fill(arjun, 'form[data-form=roomtype-create] input[name=name]', TW); await fill(arjun, 'form[data-form=roomtype-create] input[name=units]', '1'); await fill(arjun, 'form[data-form=roomtype-create] input[name=maxGuests]', '2'); await click(arjun, 'form[data-form=roomtype-create] button[type=submit]');
await go(arjun, '/temple/accommodation/setup'); await arjun.$eval('form[data-form=rate-propose] select[name=target]', (s, nme) => { const o = [...s.options].find(o => o.text.startsWith(nme)); s.value = o.value; }, TW); await fill(arjun, 'form[data-form=rate-propose] input[name=amount]', '300'); await fill(arjun, 'form[data-form=rate-propose] input[name=effectiveFrom]', today); await fill(arjun, 'form[data-form=rate-propose] [name=reason]', 'Opening synthetic price'); await click(arjun, 'form[data-form=rate-propose] button[type=submit]');
await go(eo, '/temple/accommodation'); await click(eo, 'form[data-form=rate-approve] button[type=submit]');
const tw = await typeId(TW);
check('S0 a one-unit kind of room "' + TW + '" at 300 a night exists at the other guest house', !!tw, TW);
// ---- B. reschedule
const bS = await book(tw, d(30), d(31)), bT = await book(tw, d(33), d(34));
check('B0 two stays of the one-unit kind are booked on different nights', bS.status === 201 && bT.status === 201, JSON.stringify([bS.text.slice(0, 120), bT.text.slice(0, 120)]));
const rs1 = await api(lakshmi, '/v1/accommodation/bookings/reschedule', { booking: id(bT), checkIn: d(36), checkOut: d(37), reason: 'Synthetic: guest asked for later dates' }); const T1 = await getB(id(bT));
check('B1 moving the second stay to free nights works: new dates, same price, one booking', rs1.status === 200 && T1.checkIn === d(36) && T1.checkOut === d(37) && T1.amountMinor === 30000, JSON.stringify([rs1.status, rs1.text.slice(0, 200), T1.checkIn]));
const rs2 = await api(lakshmi, '/v1/accommodation/bookings/reschedule', { booking: id(bT), checkIn: d(30), checkOut: d(31), reason: 'Synthetic: try the taken night' }); const T2 = await getB(id(bT));
check('B2 moving it onto nights already taken is refused and nothing changes', rs2.status === 409 && T2.checkIn === d(36), JSON.stringify([rs2.status, rs2.text.slice(0, 160), T2.checkIn]));
// ---- C. closure with a same-price move at Saraswathy: Standard stays (300) can move to the Twin (300); a Basic move would differ
const C1 = await book(stdId, d(55), d(56), 1, 2), C2 = await book(stdId, d(55), d(56), 1, 2);
check('C0 two Standard stays (300) exist in the days to be closed', C1.status === 201 && C2.status === 201, JSON.stringify([C1.text.slice(0, 100), C2.text.slice(0, 100)]));
await go(arjun, '/temple/accommodation/closures'); await arjun.$eval('form[data-form=stay-closure] select[name=facility]', s => { const o = [...s.options].find(o => o.text.includes('Saraswathy')); s.value = o.value; });
await set(arjun, 'form[data-form=stay-closure] [name=from]', d(55)); await set(arjun, 'form[data-form=stay-closure] [name=to]', d(56)); await set(arjun, 'form[data-form=stay-closure] [name=reason]', 'Synthetic water supply cut, rooms unusable');
let r = await click(arjun, 'form[data-form=stay-closure] button[type=submit]'); check('C1 the administrator asks to close the guest house for the night', r.some(x => x.status < 300 && /propose/.test(x.url)), JSON.stringify(r));
await go(eo, '/temple/accommodation/closures'); await set(eo, 'form[data-form=stay-change-approve] [name=reason]', 'Water cut confirmed'); r = await click(eo, 'form[data-form=stay-change-approve] button[type=submit]');
check('C2 the Executive Officer approves the closure', r.some(x => x.status < 300 && /decide/.test(x.url)), JSON.stringify(r));
const before = await db.collection('accommodation_bookings').countDocuments({ institution: G }); await go(arjun, '/temple/accommodation/closures');
const pick = await arjun.evaluate(tw => { const forms = [...document.querySelectorAll('form[data-form=closure-reassign]')]; const f = forms.find(f => [...f.querySelectorAll('select[name=roomType] option')].some(o => o.text.includes(tw))); if (!f) return false; f.setAttribute('data-pick', '1'); const s = f.querySelector('select[name=roomType]'); s.value = [...s.options].find(o => o.text.includes(tw)).value; s.dispatchEvent(new Event('change', { bubbles: true })); return [...s.options].find(o => o.text.includes(tw)).text; }, TW);
check('C3 the page offers the same-price kind of room for a stay and does not call it a price difference', !!pick && !/price differs/.test(pick), String(pick));
const basicNote = await arjun.evaluate(() => [...document.querySelectorAll('form[data-form=closure-reassign] select[name=roomType] option')].map(o => o.text).find(t => /Basic/.test(t)) ?? '');
check('C3b a kind of room at a different price is offered with its price difference named (and refused when chosen, journey 13 D1)', /price differs/.test(basicNote), basicNote);
await set(arjun, 'form[data-pick] [name=reason]', 'Guest agreed to the other building'); r = await click(arjun, 'form[data-pick] button[type=submit]'); await shot(arjun, 'C-reassigned');
const moved = (await db.collection('accommodation_bookings').find({ institution: G, roomTypeId: tw }).toArray()).filter(x => x.checkIn === d(55));
check('C4 the stay moved to the Twin at the same total (300): one booking, no extra charge, no second booking made', r.some(x => x.status < 300 && /closures\/resolve/.test(x.url)) && moved.length === 1 && moved[0].amountMinor === 30000 && (await db.collection('accommodation_bookings').countDocuments({ institution: G })) === before, JSON.stringify([r, moved.map(x => x.amountMinor), before]));
const stillStd = await getB(id(C1)), stillStd2 = await getB(id(C2)); const left = [stillStd, stillStd2].filter(x => x.roomTypeId === stdId && x.status === 'confirmed');
check('C5 the other Standard stay is still confirmed and untouched until it is resolved by name', left.length === 1, JSON.stringify([stillStd.status, stillStd2.status]));
await go(arjun, '/temple/accommodation/closures'); await set(arjun, 'form[data-form=closure-cancel] [name=reason]', 'Guest chose a refund'); r = await click(arjun, 'form[data-form=closure-cancel] button[type=submit]');
await go(eo, '/temple/accommodation/closures'); await set(eo, 'form[data-form=closure-reopen] [name=reason]', 'Water back').catch(() => {}); r = await click(eo, 'form[data-form=closure-reopen] button[type=submit]').catch(() => []);
const cl = await db.collection('stay_changes').findOne({ institution: G, kind: 'closure', 'payload.from': d(55), requestKey: { $exists: true } }, { sort: { proposedAt: -1 } }); const cx = await getB(id(stillStd.roomTypeId === stdId && stillStd.status !== 'confirmed' ? C1 : C2));
check('C6 the last stay is cancelled with a refund and the Executive Officer opens the guest house again (this closure carries a reopened record)', !!cl?.payload?.reopened && cx.status === 'cancelled' && cx.cancelled?.refundDueMinor === 30000, JSON.stringify([cl?.payload?.reopened, cx.status, cx.cancelled?.refundDueMinor]));
writeFileSync(new URL('../../../../red-team/phase5/journey23-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close(); await client.close();

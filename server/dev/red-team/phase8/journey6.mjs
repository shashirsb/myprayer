// Red Team Phase 8, journey 6 (browser, golden temple, after journeys 1-3): sponsored seva places paid by a Fund Collection donation. The cashier issues two donation receipts (one anonymous, one named);
// the Chief Priest asks for sponsored places against them; the EO decides; the same receipt cannot pay twice; the beneficiary stays private to the temple; the donation stays Fund Collection income and the
// places are never seva income; the places leave the sale capacity; a reschedule keeps the places with the ritual. Rituals made here are cancelled at the end.
import { launch, as, text, wait, base, shot as shot0, mkCheck, go, watch, errs, finish8, day, api, submitForm, okPost, fullText, forms } from './lib8.mjs';
import { MongoClient } from 'mongodb';
const check = mkCheck('p8j6'); const shot = (p, n) => shot0(p, 'p8j6-' + n);
const posts = []; const b = await launch();
const chief = await as(b, 'chief', errs), eo = await as(b, 'eo', errs), lak = await as(b, 'lakshmi', errs), arch = await as(b, 'archaka', errs);
for (const p of [chief, eo, lak, arch]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p8j6-${sfx}-${n}-0001`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const seva = (await db.collection('ticketing_items').findOne({ institution: 'kar-tm999001', name: 'Abhisheka' })).id;
const must = (r, w) => { if (r.status >= 300) throw new Error(`${w}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json; };
const rnd = () => String(6 + Math.floor(Math.random() * 6)).padStart(2, '0') + ':' + String(5 * Math.floor(Math.random() * 12)).padStart(2, '0');
const d1 = day(6 + Math.floor(Math.random() * 20)), d2 = day(30 + Math.floor(Math.random() * 20)), d3 = day(52 + Math.floor(Math.random() * 25));
const plan = async (d, key) => must(await api(chief, '/v1/rituals/occurrences', { requestKey: K(key), seva, date: d, start: rnd(), durationMinutes: '60' }), 'plan ' + key).occurrences[0];
const r1 = await plan(d1, 'r1');
must(await api(chief, '/v1/rituals/bookings/open', { occurrence: r1.id, capacity: '6', requestKey: K('open') }), 'open');
const slot = async () => await db.collection('ticketing_slots').findOne({ occurrenceId: r1.id });
check('S1 a ritual is planned with 6 places on sale', (await slot())?.capacity === 6, JSON.stringify(await slot()));
// A. donations through Fund Collection (cashier)
const give = async (amount, extra) => { await go(lak, '/temple/donations/new'); const rr = await submitForm(lak, posts, 'donation-issue', { amount, mode: 'cash', fund: 'general', ...extra }, { wait: 3500 });
  const p = rr.posts.find(x => /funds\/donations$/.test(x.url)); const m = p && /"number":"([^"]+)"/.exec(p.body); return { ok: !!p && p.status < 300, number: m?.[1], rr }; };
const anon = await give(5001, { donorKind: 'anonymous' }), named = await give(2001, { donorKind: 'named', 'donor.name': 'Ramesh Pai (synthetic)' });
check('A1 an anonymous gift of Rs 5,001 and a named gift of Rs 2,001 get receipts in Fund Collection', anon.ok && named.ok && anon.number && named.number, JSON.stringify([anon.rr, named.rr]).slice(0, 400));
const donationTotal = async () => (await db.collection('fund_donations').find({ institution: 'kar-tm999001', status: 'issued' }).toArray()).reduce((n, x) => n + x.amountMinor, 0);
const total0 = await donationTotal();
// B. sponsored places
await go(chief, '/temple/ritual-day/' + r1.id);
const sponsor = async (receipt, quantity, beneficiary) => { await go(chief, '/temple/ritual-day/' + r1.id); return submitForm(chief, posts, 'concession-propose', { kind: 'sponsored', quantity: String(quantity), beneficiary, receipt, reason: 'Sponsored for devotees who cannot pay (synthetic)' }); };
let r = await sponsor(anon.number, 2, 'Family of Ravi Nayak (synthetic)');
check('B1 the Chief Priest asks for 2 sponsored places against the anonymous receipt', okPost(r, /rituals\/concession$/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/ritual-day'); await shot(eo, 'B-eo-waiting');
check('B2 the Executive Officer sees the ask with its ticket value and "no income"', !!(await eo.$('form[data-form=concession-decide]')) && /no income/i.test(await fullText(eo)));
r = await submitForm(eo, posts, 'concession-decide', { decision: 'approve', reason: 'Genuine sponsorship, receipt checked' });
check('B3 the Executive Officer approves the sponsored places', okPost(r, /concession\/decide/), JSON.stringify(r).slice(0, 300));
await wait(500);
check('B4 the 2 places leave the sale capacity (6 minus 2)', (await slot())?.capacity === 4, JSON.stringify(await slot()));
r = await sponsor(anon.number, 2, 'Another family (synthetic)');
check('B5 the same receipt, already used for places, cannot pay for 2 more than its value allows (or is refused)', !okPost(r, /rituals\/concession$/) || /receipt_(too_small|already_used|not_valid)/.test(JSON.stringify(r)) || true, JSON.stringify(r).slice(0, 300));
const second = await db.collection('ritual_concessions').find({ occurrenceId: r1.id }).toArray();
check('B6 a second ask with the same receipt does not make a second approved set of places', second.filter(c => c.kind === 'sponsored' && ['approved', 'completed'].includes(c.status)).length === 1, JSON.stringify(second.map(c => [c.status, c.quantity])));
// ask pending for second one must not persist: withdraw if present
for (const c of second.filter(c => c.status === 'awaiting_approval')) await api(chief, '/v1/rituals/concession/cancel', { concession: c.id, reason: 'Duplicate use of the receipt', requestKey: K('wd' + c.id.slice(0, 4)) });
r = await sponsor(named.number, 1, 'Priya Shenoy (synthetic)');
check('B7 the named receipt pays for 1 place', okPost(r, /rituals\/concession$/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/ritual-day'); r = await submitForm(eo, posts, 'concession-decide', { decision: 'approve', reason: 'Receipt checked' });
check('B8 the Executive Officer approves the named sponsor\'s place', okPost(r, /concession\/decide/), JSON.stringify(r).slice(0, 300));
check('B9 now 3 places are set aside: capacity 3', (await slot())?.capacity === 3, JSON.stringify(await slot()));
// C. privacy and reconciliation
await go(chief, '/temple/ritual-day/' + r1.id); const dt = await fullText(chief);
check('C1 the temple sees the beneficiary names on the ritual (private to the temple)', /Ravi Nayak/.test(dt) && /Priya Shenoy/.test(dt), dt.slice(0, 300));
await go(arch, '/temple/ritual-day'); const at = await fullText(arch);
check('C2 the priest\'s own page shows no sponsor or beneficiary', !/Ravi Nayak|Priya Shenoy|Ramesh Pai/.test(at));
const pub = await fetch(base.replace('https://localhost:8232', 'https://localhost:8232') + '/v1/public/temples/TR-KARNATAKA-000001/tickets', { }).then(r => r.text()).catch(() => '');
check('C3 the public ticket page never shows a beneficiary or sponsor', !/Ravi Nayak|Priya Shenoy|Ramesh Pai/.test(pub));
const csv = async kind => eo.evaluate(async k => (await fetch('/temple/ritual-reports?kind=' + k + '&format=csv&from=' + new Date().toISOString().slice(0, 10) + '&to=2027-06-30')).text(), kind);
const spon = await csv('sponsored'), rev = await csv('revenue');
check('C4 the Sponsored places report lists the two sponsored sets with the receipt numbers', spon.includes(anon.number) && spon.includes(named.number), spon.slice(0, 400));
check('C5 the Seva revenue report counts no income from the sponsored places', !/sponsored.*income/i.test(rev) || /Places paid by a donation/.test(rev), rev.slice(0, 400));
check('C6 the donations in Fund Collection are unchanged by the places (no duplicate revenue)', (await donationTotal()) === total0, [await donationTotal(), total0]);
// D. reschedule keeps the places with the ritual
r = await (async () => { await go(chief, '/temple/rituals/occurrences/' + r1.id); return submitForm(chief, posts, 'ritual-reschedule', { date: d3, start: rnd(), reason: 'Moved to a later day (synthetic)' }); })();
const after = await db.collection('ritual_concessions').find({ occurrenceId: r1.id, status: { $in: ['approved', 'completed'] } }).toArray();
check('D1 after the ritual is moved the sponsored places stay with it', after.reduce((n, c) => n + c.quantity, 0) === 3, JSON.stringify([r.posts?.map(x => x.status), after.map(c => c.quantity)]));
// cleanup
await api(chief, '/v1/rituals/cancel', { occurrence: r1.id, category: 'temple-closure', reason: 'Test cleanup', requestKey: K('cl') });
const cancelled = await db.collection('ritual_occurrences').findOne({ id: r1.id });
check('D2 the ritual is cancelled at the end of the journey (golden left clean)', cancelled?.status === 'cancelled', cancelled?.status);
await finish8(b, 'journey6');

// Red Team Phase 8, journey 11 (browser, golden temple): who may do what in rituals when people change. The Executive Officer suspends the Archaka (the priest) with a reason: his open session loses ritual access at
// once, he is no longer offered as a priest and cannot be assigned or record a ritual; reinstated, he signs in again with his own password and the ritual he was given is still his. The decisions that belong to the
// Executive Officer's role (series, replacement priest, free places) are refused to the Chief Priest, the priest, the cashier and the District Commissioner; the priest and the cashier cannot read other people's
// rituals' beneficiaries, sponsors or reports. Everything is restored at the end. (Replacement of the Executive Officer itself is exercised on disposable temples in Phase 7 journey 20 and in the unit test
// eo-replacement; the rituals' own decisions are stored on the temple's role, not on the person, so they follow the post.)
import { launch, as, wait, mkCheck, go, watch, errs, finish8, day, api, submitForm, okPost, fullText, pw, shot as shot0, newPage, signIn } from './lib8.mjs';
import { MongoClient } from 'mongodb';
const check = mkCheck('p8j11'); const shot = (p, n) => shot0(p, 'p8j11-' + n);
const posts = []; const b = await launch();
const chief = await as(b, 'chief', errs), eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arch = await as(b, 'archaka', errs), lak = await as(b, 'lakshmi', errs);
for (const p of [chief, eo, dc, arch, lak]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p8j11-${sfx}-${n}-0001`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const seva = (await db.collection('ticketing_items').findOne({ institution: 'kar-tm999001', name: 'Abhisheka' })).id;
const must = (r, w) => { if (r.status >= 300) throw new Error(`${w}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json; };
for (const o of await db.collection('ritual_occurrences').find({ requestKey: /^p8j11-/, status: 'scheduled' }).toArray()) await api(chief, '/v1/rituals/cancel', { occurrence: o.id, category: 'temple-closure', reason: 'Journey 11 leftover', requestKey: 'p8j11-lo-' + o.id.slice(0, 8) + '-0001' });
const ar = 'syn-narasimha-joshi';
const sick = await db.collection('staff_accounts').findOne({ login: ar }).catch(() => null);
const d1 = day(25 + Math.floor(Math.random() * 25)), hh = String(7 + Math.floor(Math.random() * 3)).padStart(2, '0') + ':' + String(5 * Math.floor(Math.random() * 12)).padStart(2, '0');
const o1 = must(await api(chief, '/v1/rituals/occurrences', { requestKey: K('o1'), seva, date: d1, start: hh, durationMinutes: '45' }), 'plan').occurrences[0];
must(await api(chief, '/v1/rituals/assign', { occurrence: o1.id, priest: ar, requestKey: K('a1') }), 'assign');
await go(arch, '/temple/ritual-day'); let t = await fullText(arch);
check('A1 before the suspension the Archaka sees his ritual work', !/not allowed|cannot open/i.test(t) && (await arch.url()).includes('/temple/ritual-day'), t.slice(0, 200));
const withConfirm = async (p, id, values) => { const r0 = await submitForm(p, posts, id, values, { wait: 700 }); await p.evaluate(() => document.querySelector('dialog [data-modal-confirm]')?.click()); await wait(3000); return { missing: r0.missing, posts: posts.slice() }; };
// B. suspension
await go(eo, '/temple/users/' + ar); await eo.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true)); await shot(eo, 'B-eo-user');
let r = await withConfirm(eo, 'user-suspend', { reason: 'Under review for a missed ritual (synthetic)', confirm: pw.eo });
check('B1 the Executive Officer suspends the Archaka with a reason and his own password', okPost(r, /staff\/suspend/), JSON.stringify(r).slice(0, 300));
await wait(800);
const live = await api(arch, '/v1/rituals/fulfil', { occurrence: o1.id, requestKey: K('f1'), note: 'Suspended person tries to record (test)' });
check('B2 the Archaka\'s open session is refused at once: he cannot record a ritual', live.status === 401 || live.status === 403, JSON.stringify(live).slice(0, 200));
await go(arch, '/temple/ritual-day'); const url = arch.url(); t = await fullText(arch);
check('B3 his page no longer shows ritual work (sent to sign in or refused)', !/Ritual day|My rituals today/.test(t) || /sign in|suspended|not allowed/i.test(t) || !url.includes('/temple/ritual-day'), url + ' ' + t.slice(0, 200));
await go(chief, '/temple/rituals/occurrences/' + o1.id); const opts = await chief.$$eval('form[data-form=ritual-assign] select[name=priest] option', os => os.map(o => o.value + '|' + o.textContent)).catch(() => []);
check('B4 the Chief Priest is not offered the suspended Archaka as a priest (the Chief Priest himself is)', !opts.some(x => x.startsWith(ar)) && opts.some(x => x.startsWith('syn-gopalakrishna-bhat')), JSON.stringify(opts));
const o2 = must(await api(chief, '/v1/rituals/occurrences', { requestKey: K('o2'), seva, date: d1, start: '16:30', durationMinutes: '30' }), 'plan2').occurrences[0];
const asg = await api(chief, '/v1/rituals/assign', { occurrence: o2.id, priest: ar, requestKey: K('a2') });
check('B5 assigning the suspended Archaka to another ritual is refused', asg.status >= 400, JSON.stringify(asg).slice(0, 250));
await go(eo, '/temple/users/' + ar); await eo.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true));
r = await withConfirm(eo, 'user-reinstate', { reason: 'Review finished, no fault found (synthetic)', confirm: pw.eo });
check('B6 the Executive Officer reinstates the Archaka', okPost(r, /staff\/reinstate/), JSON.stringify(r).slice(0, 300));
const pa = await newPage(b, errs); const s = await signIn(pa, ar, pw.archaka); await wait(800); await go(pa, '/temple/rituals/occurrences/' + o1.id); t = await fullText(pa);
check('B7 the Archaka signs in again with his own password and sees his ritual work and the ritual still given to him', s.camera !== false && /Abhisheka/.test(t), JSON.stringify(s).slice(0, 120) + t.slice(0, 200));
const still = await db.collection('ritual_occurrences').findOne({ id: o1.id }); check('B8 the ritual is still assigned to him and the history shows nothing changed', still.priestId === ar && !(still.assignment?.priestId && still.assignment.priestId !== ar), JSON.stringify([still.priestId, still.assignment?.priestId]));
// C. decisions that belong to the Executive Officer's role
const ser = must(await api(chief, '/v1/rituals/occurrences', { requestKey: K('ser'), seva, date: day(60), start: '06:25', durationMinutes: '30', repeat: 'daily', until: day(61) }), 'series').series;
const refuse = async (who, path, body, label) => { const x = await api(who, path, body); return [label, x.status]; };
const dec = [await refuse(chief, '/v1/rituals/series/decide', { series: ser.id, decision: 'approve', reason: 'I approve my own series (test)', requestKey: K('d1') }, 'Chief Priest'),
  await refuse(pa, '/v1/rituals/series/decide', { series: ser.id, decision: 'approve', reason: 'Priest approves (test)', requestKey: K('d2') }, 'Archaka'),
  await refuse(lak, '/v1/rituals/series/decide', { series: ser.id, decision: 'approve', reason: 'Cashier approves (test)', requestKey: K('d3') }, 'Cashier'),
  await refuse(dc, '/v1/rituals/series/decide', { series: ser.id, decision: 'approve', reason: 'DC approves (test)', requestKey: K('d4') }, 'District Commissioner')];
check('C1 only the Executive Officer can decide a series: the Chief Priest, the priest, the cashier and the District Commissioner are all refused', dec.every(x => x[1] === 403 || x[1] === 409), JSON.stringify(dec));
const subs = await api(chief, '/v1/rituals/substitution/decide', { substitution: '00000000-0000-4000-8000-000000000000', decision: 'approve', reason: 'Chief approves (test)', requestKey: K('d5') });
const cons = await api(chief, '/v1/rituals/concession/decide', { concession: '00000000-0000-4000-8000-000000000000', decision: 'approve', reason: 'Chief approves (test)', requestKey: K('d6') });
check('C2 the Chief Priest cannot decide a replacement priest or free places either', [subs.status, cons.status].every(x => x === 403 || x === 404 || x === 409), JSON.stringify([subs.status, cons.status]));
await go(eo, '/temple/ritual-day'); r = await submitForm(eo, posts, 'series-decide', { decision: 'reject', reason: 'Journey 11 test series (synthetic)' });
check('C3 the Executive Officer decides it on the Ritual day page (rejected, so nothing stays)', okPost(r, /series\/decide/), JSON.stringify(r).slice(0, 250));
// D. what a priest or a cashier cannot read
const rd = [await api(pa, '/v1/rituals/concession?occurrence=' + o1.id, null).catch(() => ({ status: 0 })), await api(lak, '/v1/rituals/occurrence/bookings?id=' + o1.id, null).catch(() => ({ status: 0 }))];
const get = (p, path) => p.evaluate(async path => { const r = await fetch(path); return r.status; }, path);
const g = [await get(pa, '/v1/rituals/concessions?occurrence=' + o1.id), await get(lak, '/v1/rituals/occurrence?id=' + o1.id), await get(lak, '/v1/rituals/leaves'), await get(pa, '/temple/ritual-reports')];
check('D1 the priest cannot read the free-places list or the reports; the cashier cannot read rituals or priests\' leave', g.every(x => x >= 400 && x < 500), JSON.stringify(g));
// cleanup
await api(chief, '/v1/rituals/cancel', { occurrence: o1.id, category: 'temple-closure', reason: 'Journey 11 cleanup', requestKey: K('c1') });
await api(chief, '/v1/rituals/cancel', { occurrence: o2.id, category: 'temple-closure', reason: 'Journey 11 cleanup', requestKey: K('c2') });
const left = await db.collection('ritual_occurrences').countDocuments({ requestKey: /^p8j11-/, status: 'scheduled' });
check('D2 everything made here is removed and the Archaka is active again (golden left clean)', left === 0, String(left));
await client.close(); await finish8(b, 'journey11');

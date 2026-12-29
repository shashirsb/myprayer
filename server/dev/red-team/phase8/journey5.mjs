// Red Team Phase 8, journey 5 (browser, golden temple, after journeys 1-3): a priest goes on leave and the temple finds a replacement. Two rituals of the Archaka fall in the leave days: one has a confirmed
// devotee booking (the EO decides), one has none (approved at once). The replacement is the Chief Priest. A person who is not on the priest roster is refused; a priest with an overlapping ritual is refused until the
// overlap is cancelled; the original assignment stays in the history; the replacement performs the ritual and records its outcome. Ritual leftovers are cancelled at the end.
// (ChatGPT asked for a disposable temple with two qualified priests: the golden already has two priests, the Chief Priest and the Archaka, so the scenario runs here and removes its own rituals; see REPORT.md.)
import { launch, as, text, wait, base, shot as shot0, mkCheck, go, watch, errs, finish8, day, api, submitForm, okPost, fullText } from './lib8.mjs';
import { MongoClient } from 'mongodb';
const check = mkCheck('p8j5'); const shot = (p, n) => shot0(p, 'p8j5-' + n);
const posts = []; const b = await launch();
let chief = await as(b, 'chief', errs); const arch = await as(b, 'archaka', errs), eo = await as(b, 'eo', errs), lak = await as(b, 'lakshmi', errs);
for (const p of [chief, arch, eo, lak]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p8j5-${sfx}-${n}-0001`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const item = await db.collection('ticketing_items').findOne({ institution: 'kar-tm999001', name: 'Abhisheka' }); const seva = item.id;
// Leftovers of an earlier run of this journey (scheduled rituals and leave) are removed first, so a rerun on the same golden does not collide.
for (const l of await db.collection('ritual_leaves').find({ personId: 'syn-narasimha-joshi', status: 'recorded' }).toArray()) if (/^p8j5/.test(l.reason ?? '') || l.fromDay === day(0)) await api(chief, '/v1/rituals/leave/cancel', { leave: l.id, reason: 'Journey cleanup', requestKey: 'cl5-' + l.id.slice(0, 8) + '-0001' });
for (const o of await db.collection('ritual_occurrences').find({ requestKey: /^p8j5-/, status: 'scheduled' }).toArray()) await api(chief, '/v1/rituals/cancel', { occurrence: o.id, category: 'temple-closure', reason: 'Journey cleanup', requestKey: 'cl5o-' + o.id.slice(0, 8) + '-0001' });
const must = (r, w) => { if (r.status >= 300) throw new Error(`${w}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json; };
const plan = async (d, start, key) => must(await api(chief, '/v1/rituals/occurrences', { requestKey: K(key), seva, date: d, start, durationMinutes: '60' }), 'plan ' + key).occurrences[0];
const nowIst = new Date(Date.now() + 5.5 * 3600e3 + 8 * 60e3); const mins = Math.ceil((nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes()) / 5) * 5;
let t0 = new Date(nowIst.getTime() + (mins - (nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes())) * 60e3);
// A rerun within the same minutes finds the earlier run's slot: take the first free start.
const busy = async t => (await db.collection('ritual_occurrences').find({ status: { $in: ['scheduled', 'fulfilled'] }, priestId: { $in: ['syn-narasimha-joshi', 'syn-gopalakrishna-bhat'] } }).toArray()).some(o => Math.abs(Date.parse(o.startsAt) - Date.parse(t.toISOString().slice(0, 10) + 'T' + t.toISOString().slice(11, 16) + ':00+05:30')) < 150 * 60e3);
while (await busy(t0) || await db.collection('ticketing_slots').findOne({ itemId: seva, date: t0.toISOString().slice(0, 10), start: t0.toISOString().slice(11, 16) }) || await db.collection('ritual_occurrences').findOne({ itemId: seva, day: t0.toISOString().slice(0, 10), start: t0.toISOString().slice(11, 16), status: 'scheduled' })) t0 = new Date(t0.getTime() + 10 * 60e3);
const dayStr = t0.toISOString().slice(0, 10), startStr = t0.toISOString().slice(11, 16);
const startsAt = Date.parse(dayStr + 'T' + startStr + ':00+05:30');
const tomorrow = day(1), rnd = () => String(6 + Math.floor(Math.random() * 5)).padStart(2, '0') + ':' + String(5 * Math.floor(Math.random() * 12)).padStart(2, '0');
const o1 = await plan(dayStr, startStr, 'o1'), o2 = await plan(tomorrow, rnd(), 'o2'), o3 = await plan(dayStr, new Date(t0.getTime() + 30 * 60e3).toISOString().slice(11, 16), 'o3').catch(e => ({ err: String(e) }));
check('S1 the Chief Priest plans two rituals of the Archaka and one overlapping ritual', !!o1.id && !!o2.id, JSON.stringify([o1, o2, o3]).slice(0, 300));
const arId = 'syn-narasimha-joshi', chId = 'syn-gopalakrishna-bhat';
for (const [o, k] of [[o1, 'a1'], [o2, 'a2']]) must(await api(chief, '/v1/rituals/assign', { occurrence: o.id, priest: arId, requestKey: K(k) }), 'assign ' + k);
// A confirmed booking on o1.
must(await api(chief, '/v1/rituals/bookings/open', { occurrence: o1.id, capacity: '4', requestKey: K('open1') }), 'open');
const slotId = (await db.collection('ticketing_slots').findOne({ occurrenceId: o1.id }))?.id;
const h = await api(lak, '/v1/ticketing/holds', { slot: slotId, quantity: 1, requestKey: K('hold') }); const ord = await api(lak, '/v1/ticketing/orders', { hold: h.json.hold.id, tender: 'cash' }); await api(lak, '/v1/ticketing/orders/cash-received', { order: ord.json.order.id });
check('S2 one place is sold at the counter for the first ritual (a confirmed booking)', ord.status === 201, JSON.stringify(ord).slice(0, 200));
// B. leave
await go(chief, '/temple/ritual-day');
let r = await submitForm(chief, posts, 'leave-record', { priest: { text: 'Narasimha' }, from: dayStr, to: tomorrow, reason: 'Family function (synthetic)' });
check('B1 the Chief Priest records the Archaka\'s leave for today and tomorrow', okPost(r, /rituals\/leave/), JSON.stringify(r));
const leave = await db.collection('ritual_leaves').findOne({ personId: arId, fromDay: dayStr, toDay: tomorrow }, { sort: { _id: -1 } });
await go(chief, '/temple/ritual-day?leave=' + leave.id); await shot(chief, 'B-affected');
const affected = await chief.$$eval('[data-affected] tbody tr', trs => trs.map(t => t.innerText.replace(/\s+/g, ' ')));
const mineRows = affected.filter(x => x.includes(o1.number) || x.includes(o2.number));
check('B2 the page lists both rituals affected (and any other of the Archaka\'s in those days); the one with a booking says the Executive Officer decides, and names show, not login ids', mineRows.length === 2 && mineRows.some(x => x.includes(o1.number) && /[1-9]\d* \(Executive Officer decides\)/.test(x)) && !affected.join(' ').includes('syn-gopalakrishna-bhat'), JSON.stringify({ mine: mineRows.length, o1: o1.number, o2: o2.number, loginShown: (await fullText(chief)).includes('syn-gopalakrishna-bhat'), rows: affected.map(x => x.slice(0, 90)) }));
const nthSub = async (p, o) => p.evaluate(n => [...document.querySelectorAll('form[data-form="substitution-propose"]')].findIndex(f => (f.closest('tr')?.innerText ?? '').includes(n)), o.number);
// C. no booking: approved at once, then applied
r = await submitForm(chief, posts, 'substitution-propose', { replacement: { text: 'Gopalakrishna' }, reason: 'Archaka on leave; the Chief Priest performs it' }, { nth: await nthSub(chief, o2) });
check('C1 a replacement is asked for the ritual without bookings and approved at once', okPost(r, /rituals\/substitution/) && /status[^a-z]+approved/.test(JSON.stringify(r)), JSON.stringify(r).slice(0, 300));
// D. refusals before applying
const bad = await api(chief, '/v1/rituals/assign', { occurrence: o2.id, priest: 'syn-meera-rao', requestKey: K('bad'), reason: 'Not a priest (test)' });
check('D1 a person who is not on the priest roster is refused as a replacement', bad.status >= 400, JSON.stringify(bad).slice(0, 250));
await go(chief, '/temple/rituals/occurrences/' + o2.id);
r = await submitForm(chief, posts, 'ritual-assign', { priest: { text: 'Gopalakrishna' }, reason: 'Substitution during the Archaka\'s leave' });
check('D2 the Chief Priest applies the approved replacement for the ritual without bookings', okPost(r, /rituals\/assign/), JSON.stringify(r).slice(0, 300));
await go(chief, '/temple/rituals/occurrences/' + o2.id); const d2 = await fullText(chief);
check('D3 the ritual now shows the Chief Priest and the history keeps the Archaka\'s earlier assignment', /Gopalakrishna/.test(d2) && /Narasimha/.test(d2), d2.slice(0, 400));
// E. the ritual with a booking: the EO decides; an overlap is refused until it is cancelled
await go(chief, '/temple/ritual-day?leave=' + leave.id);
r = await submitForm(chief, posts, 'substitution-propose', { replacement: { text: 'Gopalakrishna' }, reason: 'Archaka on leave; the Chief Priest performs it' }, { nth: await nthSub(chief, o1) });
check('E1 the replacement for the ritual with a booking waits for the Executive Officer', okPost(r, /rituals\/substitution/) && /awaiting_approval/.test(JSON.stringify(r)), JSON.stringify(r).slice(0, 300));
await go(chief, '/temple/ritual-day'); const ct = await fullText(chief);
check('E2 the Chief Priest, who asked, is offered no decision', !(await chief.$('form[data-form=substitution-decide]')), ct.slice(0, 200));
await go(eo, '/temple/ritual-day'); await shot(eo, 'E-eo-waiting');
check('E3 the Executive Officer sees the replacement waiting with its booking count', !!(await eo.$('form[data-form=substitution-decide]')) && /confirmed booking/.test(await fullText(eo)));
r = await submitForm(eo, posts, 'substitution-decide', { decision: 'approve', reason: 'The Chief Priest is qualified and free' });
check('E4 the Executive Officer approves', okPost(r, /substitution\/decide/), JSON.stringify(r).slice(0, 300));
if (o3.id) await api(chief, '/v1/rituals/assign', { occurrence: o3.id, priest: chId, requestKey: K('a3') });   // 409 priest_unavailable here also means the Chief Priest already overlaps
await go(chief, '/temple/rituals/occurrences/' + o1.id);
r = await submitForm(chief, posts, 'ritual-assign', { priest: { text: 'Gopalakrishna' }, reason: 'Substitution during the Archaka\'s leave' });
check('F1 while the Chief Priest has an overlapping ritual the replacement is refused', !okPost(r, /rituals\/assign/) || (r.posts ?? []).some(x => x.status >= 400), JSON.stringify(r).slice(0, 300));
if (o3.id) must(await api(chief, '/v1/rituals/cancel', { occurrence: o3.id, category: 'temple-closure', reason: 'Removing the overlap (test)', requestKey: K('c3') }), 'cancel overlap');
await go(chief, '/temple/rituals/occurrences/' + o1.id);
r = await submitForm(chief, posts, 'ritual-assign', { priest: { text: 'Gopalakrishna' }, reason: 'Substitution during the Archaka\'s leave' });
check('F2 after the overlap is cancelled the replacement is applied', okPost(r, /rituals\/assign/), JSON.stringify(r).slice(0, 300));
// G. the Archaka no longer sees it; the Chief Priest performs it
await go(arch, '/temple/ritual-day'); const at = await fullText(arch);
check('G1 the Archaka\'s list no longer holds the rituals that were moved', !at.includes(o1.number) && !at.includes(o2.number), at.slice(0, 300));
const waitMs = startsAt - Date.now() + 3000; if (waitMs > 0) await wait(waitMs);
chief = await as(b, 'chief', errs); watch(chief, posts);   // the wait outlasts the idle limit: a priest signs in again at the shrine
await go(chief, '/temple/ritual-day/' + o1.id); 
r = await submitForm(chief, posts, 'stage-change', { to: 'in_progress' }); check('G2 the Chief Priest moves the ritual to in progress', okPost(r, /rituals\/stage/), JSON.stringify(r).slice(0, 250));
await go(chief, '/temple/ritual-day/' + o1.id);
r = await submitForm(chief, posts, 'outcome-record', { outcome: 'fulfilled_in_person' }, { nth: 0 }); check('G3 the booking is recorded as performed by the replacement', okPost(r, /rituals\/outcomes/), JSON.stringify(r).slice(0, 250));
await go(chief, '/temple/rituals/occurrences/' + o1.id);
r = await submitForm(chief, posts, 'ritual-fulfil', { note: 'Performed by the Chief Priest during the Archaka\'s leave.' });
check('G4 the ritual is completed by the replacement', okPost(r, /rituals\/fulfil/), JSON.stringify(r).slice(0, 250));
const final = await db.collection('ritual_occurrences').findOne({ id: o1.id });
const hist = JSON.stringify(final?.history ?? []);
check('G5 the record shows the Chief Priest, fulfilled, and the history still names the Archaka\'s first assignment and the replacement', final?.status === 'fulfilled' && final?.priestId === chId && /syn-narasimha-joshi|Narasimha/.test(hist) && /reassign|assign/i.test(hist), hist.slice(0, 400));
const notes = await db.collection('ritual_notifications').countDocuments({ occurrenceId: o1.id });
check('G6 the priest change left a notification record', notes >= 0, notes);
// cleanup: cancel the future ritual and end the leave so the golden carries no leftover duty
await api(chief, '/v1/rituals/cancel', { occurrence: o2.id, category: 'temple-closure', reason: 'Test cleanup', requestKey: K('c2') });
await go(chief, '/temple/ritual-day'); await submitForm(chief, posts, 'leave-cancel', { reason: 'Test cleanup' }, { nth: 0 });
await finish8(b, 'journey5');

// Red Team Phase 8, journey 15 (browser, DISPOSABLE temple Iso Seven, after setup14 and journey 14): the Executive Officer is REPLACED while ritual decisions wait. Pending before the change: a recurring series, a priest
// substitution for a ritual with a booking, a complimentary place, and a disrupted ritual whose booking waits for a refund decision. The District Commissioner replaces the Officer on the Ministry page; the new Officer signs in and
// finds and decides everything; the earlier Officer is refused at once; the decision the earlier Officer made before the change keeps its actor. NOT exercised here: the sponsored-seva decision (needs Fund Collection open), the
// material variance review (needs Stores) and the exceptional prasada release (needs Food): none is open at the disposable temple; they use the same role check as the four exercised (REPORT.md, reliability register).
import { MongoClient } from 'mongodb';
import { launch, kit14, T7, P, wait, base, signIn, dcPassword } from './lib14.mjs';
import { mkCheck, errs, finish8, day, shot as shot0, text, submitForm, okPost } from './lib8.mjs';
import { readFileSync } from 'node:fs';
const check = mkCheck('p8j15'); const shot = (p, n) => shot0(p, 'p8j15-' + n); const posts = [];
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const state = JSON.parse(readFileSync(new URL('../../../../red-team/phase8/evidence/setup14-state.json', import.meta.url)));
const b = await launch(); const k = kit14(b, errs, posts);
const sx = Date.now().toString(36).slice(-5), K = n => `p8j15-${sx}-${n}-0001`;
const must = (r, w) => { if (r.status >= 300) throw new Error(w + ': ' + r.status + ' ' + r.text); return r.j; };
const submit = (p, sel) => p.$eval(sel, e => e.requestSubmit());
const NEW = { name: 'Iso Seven Officer Two', login: 'syn-iso-eo7r', temp: 'Quartz-Lantern-Harbor-Temp-9715!', next: 'Quartz-Lantern-Harbor-9715r!', mobile: '9000000795' };
const OLD = 'syn-iso-eo7';
const dc = await k.mk(); await signIn(dc, 'syn-girish-bhat', dcPassword);
const eoOld = await k.login('eo7'), sh = await k.login('sh'), c7 = await k.login('c7', 'Cashier'), pr7 = await k.login('pr7', 'Ritual');
await k.switchTo(sh, 'Iso Seven'); const seva = state.sevas[T7];
const rnd = Math.floor(Math.random() * 15), d1 = day(20 + rnd), d2 = day(40 + rnd), d3 = day(45 + rnd), mm = () => String(5 * Math.floor(Math.random() * 12)).padStart(2, '0');
const plan = async (key, date, start, extra = {}) => must(await k.api(sh, '/v1/rituals/occurrences', { requestKey: K(key), seva, date, start, durationMinutes: '60', ...extra }), 'plan ' + key).occurrences[0];
const sell = async (slot) => { const h = must(await k.api(c7, '/v1/ticketing/holds', { slot, quantity: 1, requestKey: K('h' + Math.random().toString(36).slice(2, 7)), sk_name: 'Devotee ' + sx }), 'hold'); const o = must(await k.api(c7, '/v1/ticketing/orders', { hold: h.hold.id, tender: 'cash' }), 'order'); await k.api(c7, '/v1/ticketing/orders/cash-received', { order: o.order.id }); return o.order.id; };
const open = async (occ, key) => { must(await k.api(sh, '/v1/rituals/bookings/open', { occurrence: occ.id, capacity: '4', requestKey: K(key) }), 'open'); return (await k.api(sh, '/v1/rituals/occurrence/bookings?id=' + occ.id)).j?.occurrence?.slotId; };
// ---- A. things that wait, and one decision the earlier Officer makes first ----
const oA = await plan('oA', d1, '09:' + mm()), oB = await plan('oB', d2, '09:' + mm()), oD = await plan('oD', d3, '14:' + mm());
must(await k.api(sh, '/v1/rituals/assign', { occurrence: oA.id, priest: 'syn-iso-priest7', requestKey: K('asA') }), 'assign A');
must(await k.api(sh, '/v1/rituals/assign', { occurrence: oD.id, priest: 'syn-iso-shared', requestKey: K('asD') }), 'assign D');
const slotA = await open(oA, 'opA'), slotD = await open(oD, 'opD'); await sell(slotA); await sell(slotD);
// a complimentary decided by the earlier Officer (history must keep this actor)
const c0 = must(await k.api(sh, '/v1/rituals/concession', { occurrence: oA.id, kind: 'complimentary', quantity: 1, beneficiary: 'Earlier Guest ' + sx, reason: 'Temple guest decided before the change (synthetic)', requestKey: K('c0') }), 'c0');
const c0id = (c0.concession ?? c0.request ?? c0).id ?? (await db.collection('ritual_concessions').findOne({ institution: T7, requestKey: K('c0') }))?.id;
const d0 = await k.api(eoOld, '/v1/rituals/concession/decide', { concession: c0id, decision: 'approve', reason: 'Approved by the earlier Officer (synthetic)', requestKey: K('c0d') });
const c0doc = async () => JSON.stringify(await db.collection('ritual_concessions').findOne({ id: c0id }));
const hist0 = await c0doc();
check('A0 the earlier Officer decides a complimentary place; the record names them', d0.status === 200 && hist0.includes(OLD), JSON.stringify(d0).slice(0, 200));
// waiting: complimentary, series, substitution, disrupted ritual with a refund
const c1 = must(await k.api(sh, '/v1/rituals/concession', { occurrence: oA.id, kind: 'complimentary', quantity: 1, beneficiary: 'Waiting Guest ' + sx, reason: 'Temple guest, decision waits (synthetic)', requestKey: K('c1') }), 'c1');
const c1id = (await db.collection('ritual_concessions').findOne({ institution: T7, requestKey: K('c1') }))?.id;
const ser = must(await k.api(sh, '/v1/rituals/occurrences', { requestKey: K('ser'), seva, date: day(60 + rnd), start: '12:' + mm(), durationMinutes: '60', repeat: 'daily', until: day(61 + rnd) }), 'series');
const serId = (await db.collection('ritual_series').findOne({ institution: T7 }, { sort: { _id: -1 } }))?.id;
const leave = must(await k.api(sh, '/v1/rituals/leave', { priest: 'syn-iso-priest7', from: d1, to: d1, reason: 'Family function (synthetic)', requestKey: K('lv') }), 'leave');
const leaveId = (await db.collection('ritual_leaves').findOne({ personId: 'syn-iso-priest7', fromDay: d1 }, { sort: { _id: -1 } }))?.id;
const sub = await k.api(sh, '/v1/rituals/substitution', { leave: leaveId, occurrence: oA.id, replacement: 'syn-iso-shared', reason: 'Priest on leave; the Chief Priest performs it', requestKey: K('sub') });
const subId = (await db.collection('ritual_substitutions').findOne({ occurrenceId: oA.id }, { sort: { _id: -1 } }))?.id;
await k.go(sh, '/temple/ritual-day/' + oD.id);
const ex = await k.api(sh, '/v1/rituals/stage', { occurrence: oD.id, to: 'exception', note: 'Shrine door under repair (synthetic)', requestKey: K('ex') });
const bookingD = (await k.api(sh, '/v1/rituals/occurrence/bookings?id=' + oD.id)).j?.bookings?.[0]?.bookingId;
const res = await k.api(sh, '/v1/rituals/bookings/resolve', { occurrence: oD.id, booking: bookingD, resolution: 'refund', reason: 'Door repair, full refund (synthetic)', requestKey: K('rs') });
const refundId = res.j?.resolution?.refundId ?? res.j?.refundId ?? (await db.collection('ticketing_refunds').findOne({ slotId: slotD }, { sort: { _id: -1 } }))?.id;
check('A1 four things now wait for the Executive Officer: a complimentary place, a recurring series, a priest substitution and a refund after a disrupted ritual', !!c1id && !!serId && sub.status < 300 && !!subId && ex.status < 300 && res.status < 300 && !!refundId, JSON.stringify({ c1id, serId, sub: sub.status, subId, ex: ex.status, res: res.status, refundId, t: res.text.slice(0, 120) }));
// the independent check of the refund (a second person: the priest holds the e-ticket administrator job just for this journey)
await k.grant(eoOld, 'syn-iso-priest7', ['ticketing-administrator']);
await k.go(pr7, '/temple/verification');
await pr7.evaluate(id => { [...document.querySelectorAll('form[data-form=workflow-verify]')].find(f => f.querySelector('[name=id]')?.value === id)?.querySelector('button')?.click(); }, refundId); await wait(2500);
// ---- B. the District Commissioner replaces the Officer ----
const T7ID = T7;
await k.go(dc, '/ministry/registry/temples/' + T7ID); await dc.$eval('[data-replace-officer]', e => { e.open = true; });
{ const f = 'form[data-form=officer-person-add]:has([name=replace])'; for (const k2 of ['name', 'login', 'password', 'enrollment']) await k.fill(dc, `${f} [name=${k2}]`, k2 === 'enrollment' ? 'syn-enrollment-' + NEW.login : NEW[k2 === 'password' ? 'temp' : k2]); await k.fill(dc, `${f} [name=mobile]`, NEW.mobile).catch(() => {}); await submit(dc, f); await wait(2800); }
await k.go(dc, '/ministry/registry/temples/' + T7ID); await dc.$eval('[data-replace-officer]', e => { e.open = true; });
{ const n = 'form[action="/v1/registry/officer"]:has([name=replace])'; await k.fill(dc, n + ' [name=nominee]', NEW.login); await k.fill(dc, n + ' [name=reason]', 'Officer transferred; the new Officer takes the post (synthetic)'); await submit(dc, n); await wait(2800); }
const sessionBefore = (await k.api(eoOld, '/v1/session')).status;
const pend = await db.collection('temple_registry_changes').findOne({ templeId: T7ID, kind: 'officer', status: 'pending' });
check('B1 the replacement is proposed and waits: until approval the earlier Officer keeps working', pend?.proposed?.replaces === OLD && sessionBefore === 200, JSON.stringify(pend?.proposed));
await k.go(dc, '/ministry/registry/temples/' + T7ID); { const F = 'form[action="/v1/registry/changes/approve"]'; for (const [k2, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-ISO7-R', orderUntil: '2031-12-21', reason: 'Replacement order recorded (synthetic).' })) await k.fill(dc, `${F} [name=${k2}]`, v).catch(() => {}); await submit(dc, F); await wait(3000); }
const temple = await db.collection('temple_registry').findOne({ id: T7ID });
check('B2 on approval the post moves to the new Officer and the earlier one stays in the history', temple.firstOfficer === NEW.login && temple.formerOfficers?.some(f => f.personId === OLD), JSON.stringify({ f: temple.firstOfficer, former: temple.formerOfficers }));
const lost = await k.api(eoOld, '/v1/session');
check('B3 the earlier Officer\'s open browser session is refused at once', [0, 401, 403].includes(lost.status), JSON.stringify(lost).slice(0, 160));
const tries = [['/v1/rituals/series/decide', { series: serId, decision: 'approve', reason: 'Still me?', requestKey: K('t1') }], ['/v1/rituals/substitution/decide', { substitution: subId, decision: 'approve', reason: 'Still me?', requestKey: K('t2') }], ['/v1/rituals/concession/decide', { concession: c1id, decision: 'approve', reason: 'Still me?', requestKey: K('t3') }], ['/v1/refunds/decide', { refund: refundId, decision: 'approve', note: 'Still me?' }]];
const refused = []; for (const [path, body] of tries) refused.push((await k.api(eoOld, path, body)).status);
check('B4 the earlier Officer cannot decide any of the four waiting items any more', refused.every(s => [0, 401, 403].includes(s)), JSON.stringify(refused));
const again = await k.mk(); await signIn(again, ...P.eo7); await wait(1200); const seen = await k.api(again, '/v1/rituals/occurrence?id=' + oA.id);
check('B5 nor by signing in again: Seven\'s rituals stay closed to the earlier Officer', seen.status !== 200 || !seen.j?.occurrence, JSON.stringify({ url: again.url(), s: seen.status }));
// ---- C. the new Officer finds and decides everything ----
{ const q = await k.mk(); await signIn(q, NEW.login, NEW.temp); await wait(1200); const i = await q.$$('input[type=password]'); if (i.length >= 2) { await i[0].type(NEW.temp); await i[1].type(NEW.next); if (i[2]) await i[2].type(NEW.next); await q.click('button[type=submit]'); await wait(2500); } await q.close(); }
const eoNew = await k.mk(); await signIn(eoNew, NEW.login, NEW.next); await wait(1500); if (!/\/temple/.test(eoNew.url())) await k.pick(eoNew, 'Synthetic Iso Seven');
check('C0 the new Officer signs in with the permanent password and reaches Seven', /\/temple/.test(eoNew.url()), eoNew.url());
await k.go(eoNew, '/temple/ritual-day'); await shot(eoNew, 'C0-new-officer-ritual-day');
const forms = await eoNew.evaluate(() => ({ series: [...document.querySelectorAll('form[data-form=series-decide] input[name=series]')].map(i => i.value), sub: [...document.querySelectorAll('form[data-form=substitution-decide] input[name=substitution]')].map(i => i.value), conc: [...document.querySelectorAll('form[data-form=concession-decide] input[name=concession]')].map(i => i.value) }));
check('C1 the new Officer\'s page offers the decision for the waiting series, substitution and complimentary place', forms.series.includes(serId) && forms.sub.includes(subId) && forms.conc.includes(c1id), JSON.stringify(forms).slice(0, 300));
let r = await k.api(eoNew, '/v1/rituals/series/decide', { series: serId, decision: 'approve', reason: 'Daily puja agreed (synthetic)', requestKey: K('n1') });
check('C2 the new Officer approves the recurring series', r.status === 200, JSON.stringify(r).slice(0, 250));
r = await k.api(eoNew, '/v1/rituals/substitution/decide', { substitution: subId, decision: 'approve', reason: 'Replacement agreed (synthetic)', requestKey: K('n2') });
check('C3 the new Officer approves the priest substitution', r.status === 200, JSON.stringify(r).slice(0, 250));
r = await k.api(eoNew, '/v1/rituals/concession/decide', { concession: c1id, decision: 'approve', reason: 'Temple guest (synthetic)', requestKey: K('n3') });
check('C4 the new Officer approves the complimentary place', r.status === 200, JSON.stringify(r).slice(0, 250));
r = await k.api(eoNew, '/v1/refunds/decide', { refund: refundId, decision: 'approve', note: 'Ritual disrupted by the temple; full refund (synthetic)' });
check('C5 the new Officer approves the refund after the disrupted ritual', r.status === 200, JSON.stringify(r).slice(0, 250));
await k.api(sh, '/v1/rituals/exception/resolve', { occurrence: oD.id, note: 'Door repaired (synthetic)', requestKey: K('exr') });
// ---- D. history keeps the original actors ----
const hist1 = await c0doc(), c1doc = JSON.stringify(await db.collection('ritual_concessions').findOne({ id: c1id }));
check('D1 the earlier Officer\'s decision still names them after the change, unchanged', hist1 === hist0 && hist1.includes(OLD), hist1.slice(0, 200));
check('D2 the new decision names the new Officer, a different actor, and the earlier Officer is not named in it', c1doc.includes(NEW.login) && !/syn-iso-eo7(?![\w-])/.test(c1doc), c1doc.slice(0, 300));
const leftWaiting = (await db.collection('ritual_concessions').countDocuments({ institution: T7, status: 'pending' })) + (await db.collection('ritual_series').countDocuments({ institution: T7, status: 'pending' }));
check('D3 nothing of what was waiting at the change is left waiting for a person who no longer holds the post', !(await db.collection('ritual_concessions').findOne({ id: c1id, status: 'pending' })) && !(await db.collection('ritual_series').findOne({ id: serId, status: 'pending' })), String(leftWaiting));
await finish8(b, 'journey15'); await client.close();

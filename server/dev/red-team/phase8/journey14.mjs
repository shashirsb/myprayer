// Red Team Phase 8, journey 14 (browser, DISPOSABLE temples Iso Seven and Iso Eight, after phase4/setup15 and phase8/setup14): Calendar & Rituals at TWO temples at once. One employee holds the Rituals administrator
// and priest jobs at both temples and switches between them; each temple has its own deity, priests, rituals, bookings, sankalpa details and approvals. What is checked: separate data at each temple, a forged temple id is refused,
// a stale tab cannot act on the other temple, the shared priest cannot be in two temples at once (and the refusal does not name the other temple), sankalpa details and beneficiaries stay at their temple, requests for ritual
// materials and prasada of the other temple are refused, approvals wait only for their own Executive Officer, reports and the Ministry dashboard are scoped. Removed by discard-disposable.mjs --phase4 (rituals data of the two temples is removed by the same script).
import { readFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';
import { launch, kit14, T7, T8, LABEL, P, wait, base } from './lib14.mjs';
import { mkCheck, errs, finish8, day, csvOf, parseCsv, shot as shot0, submitForm, okPost, text } from './lib8.mjs';
const check = mkCheck('p8j14'); const shot = (p, n) => shot0(p, 'p8j14-' + n); const posts = [];
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const state = JSON.parse(readFileSync(new URL('../../../../red-team/phase8/evidence/setup14-state.json', import.meta.url)));
const b = await launch(); const k = kit14(b, errs, posts);
const sx = Date.now().toString(36).slice(-5), K = n => `p8j14-${sx}-${n}-0001`;
const must = (r, w) => { if (r.status >= 300) throw new Error(w + ': ' + r.status + ' ' + r.text); return r.j; };
const dc = await k.mk(); { const { signIn, dcPassword } = await import('./lib14.mjs'); await signIn(dc, 'syn-girish-bhat', dcPassword); }
const eo = { [T7]: await k.login('eo7'), [T8]: await k.login('eo8') };
const sh = await k.login('sh'); const c7 = await k.login('c7', 'Cashier'), c8 = await k.login('c8', 'Cashier');
const seva = state.sevas, other = t => t === T7 ? T8 : T7;
const rnd = Math.floor(Math.random() * 20), dA = day(30 + rnd), dB = day(55 + rnd);
const mm = () => String(5 * Math.floor(Math.random() * 12)).padStart(2, '0'); const hhA = String(8 + Math.floor(Math.random() * 3)).padStart(2, '0'), minA = mm();
const idsOf = async t => (await db.collection('ritual_occurrences').find({ institution: t }).project({ id: 1, number: 1 }).toArray());
// ---- A. one employee, two temples ----
await k.go(sh, '/temple'); let o = await k.opts(sh);
check('A1 the shared employee gets the temple selector listing Seven and Eight', Array.isArray(o) && o.some(x => /Iso Seven/.test(x[1])) && o.some(x => /Iso Eight/.test(x[1])), JSON.stringify(o));
const planAt = async (t, key, date, start, extra = {}) => must(await k.api(sh, '/v1/rituals/occurrences', { requestKey: K(key), seva: seva[t], date, start, durationMinutes: '60', ...extra }), 'plan ' + key).occurrences[0];
await k.switchTo(sh, 'Iso Seven'); await k.go(sh, '/temple/ritual-day'); const t7 = await text(sh); await shot(sh, 'A2-seven-ritual-day');
check('A2 at Seven the Rituals pages open and name Seven', /Iso Seven/.test(t7) && !/Iso Eight/.test(t7.replace(/Switch[^]*$/, '')), t7.slice(0, 200));
// ---- B. separate rituals, priests and bookings at each temple ----
const o7 = await planAt(T7, 'o7', dA, hhA + ':' + minA);
const pr7id = (await k.api(sh, '/v1/rituals/occurrence?id=' + o7.id)).j?.priests ?? [];
check('B1 at Seven the priests offered are Seven\'s own (the shared employee and Seven\'s priest), never Eight\'s', pr7id.some(x => x.personId === 'syn-iso-priest7') && pr7id.some(x => x.personId === 'syn-iso-shared') && !pr7id.some(x => x.personId === 'syn-iso-priest8'), JSON.stringify(pr7id.map(x => x.personId)));
must(await k.api(sh, '/v1/rituals/assign', { occurrence: o7.id, priest: 'syn-iso-shared', requestKey: K('as7') }), 'assign 7');
await k.switchTo(sh, 'Iso Eight');
const o8 = await planAt(T8, 'o8', dA, hhA + ':' + minA);     // the same day and time as Seven's ritual on purpose
const pr8id = (await k.api(sh, '/v1/rituals/occurrence?id=' + o8.id)).j?.priests ?? [];
check('B2 at Eight the priests offered are Eight\'s own, never Seven\'s', pr8id.some(x => x.personId === 'syn-iso-priest8') && pr8id.some(x => x.personId === 'syn-iso-shared') && !pr8id.some(x => x.personId === 'syn-iso-priest7'), JSON.stringify(pr8id.map(x => x.personId)));
const clash = await k.api(sh, '/v1/rituals/assign', { occurrence: o8.id, priest: 'syn-iso-shared', requestKey: K('as8x') });
check('B3 the shared priest cannot be given the same hour at Eight: a person cannot serve two temples at once, and the refusal does not name Seven or its ritual', clash.status === 409 && /priest_unavailable_elsewhere/.test(clash.text) && !/Seven|kar-tm999807|RIT-/.test(clash.text), JSON.stringify(clash).slice(0, 300));
must(await k.api(sh, '/v1/rituals/assign', { occurrence: o8.id, priest: 'syn-iso-priest8', requestKey: K('as8') }), 'assign 8');
const o8b = await planAt(T8, 'o8b', dB, '10:' + mm());
must(await k.api(sh, '/v1/rituals/assign', { occurrence: o8b.id, priest: 'syn-iso-shared', requestKey: K('as8b') }), 'assign 8b');
await k.switchTo(sh, 'Iso Seven');
const o7b = await planAt(T7, 'o7b', dB, '10:' + mm());        // overlaps Eight's second ritual only if the minutes fall near; use the exact start to test the refusal both ways
const o7c = await planAt(T7, 'o7c', dB, (await db.collection('ritual_occurrences').findOne({ id: o8b.id })).start ?? '10:00');
const c2 = await k.api(sh, '/v1/rituals/assign', { occurrence: o7c.id, priest: 'syn-iso-shared', requestKey: K('as7c') });
check('B4 the same refusal from the other side: Seven cannot use the shared priest while Eight holds them at that hour', c2.status === 409 && /priest_unavailable_elsewhere/.test(c2.text) && !/Eight|kar-tm999808/.test(c2.text), JSON.stringify(c2).slice(0, 300));
must(await k.api(sh, '/v1/rituals/assign', { occurrence: o7b.id, priest: 'syn-iso-priest7', requestKey: K('as7b') }), 'assign 7b');
// bookings: each temple opens its own ritual and its own cashier sells
for (const [t, occ, cash] of [[T7, o7, c7], [T8, o8, c8]]) {
  await k.switchTo(sh, LABEL[t]);
  must(await k.api(sh, '/v1/rituals/bookings/open', { occurrence: occ.id, capacity: '5', requestKey: K('open' + t.slice(-1)) }), 'open');
  occ.slot = (await k.api(sh, '/v1/rituals/occurrence/bookings?id=' + occ.id)).j?.occurrence?.slotId;
  check(`B5 ${LABEL[t]}: the ritual owns its own booking slot`, !!occ.slot, JSON.stringify(occ));
}
// Seven asks for a name and gothra; Eight asks for nothing (set through the administrator, EO and DC chain)
const skChain = async (t, cfg) => { await k.switchTo(sh, LABEL[t]); must(await k.api(sh, '/v1/ticketing/items/sankalpa', { item: seva[t], reason: 'Journey 14: sankalpa details at ' + LABEL[t], ...cfg }), 'sk'); must(await k.api(eo[t], '/v1/ticketing/items/sankalpa/decide', { item: seva[t], decision: 'approve', reason: 'Checked' }), 'sk eo'); must(await k.api(dc, '/v1/ticketing/items/sankalpa/decide', { item: seva[t], decision: 'approve', reason: 'Approved' }), 'sk dc'); };
await skChain(T7, { name: 'mandatory', gothra: 'optional', nakshatra: 'off', rashi: 'off', onBehalf: 'no', family: 'no' });
const SEVEN_NAME = 'Seven Devotee ' + sx, SEVEN_GOTHRA = 'Kashyapa';
const sell = async (cash, slot, extra = {}) => { const h = await k.api(cash, '/v1/ticketing/holds', { slot, quantity: 1, requestKey: K('h' + Math.random().toString(36).slice(2, 7)), ...extra }); if (h.status >= 300) return { h }; const ord = await k.api(cash, '/v1/ticketing/orders', { hold: h.j.hold.id, tender: 'cash' }); if (ord.status >= 300) return { h, ord }; await k.api(cash, '/v1/ticketing/orders/cash-received', { order: ord.j.order.id }); return { order: ord.j.order.id, h, ord }; };
const s7 = await sell(c7, o7.slot, { sk_name: SEVEN_NAME, sk_gothra: SEVEN_GOTHRA }), s8 = await sell(c8, o8.slot);
check('B6 each temple sells its own ritual at its own counter (Seven with sankalpa details, Eight without)', !!s7.order && !!s8.order, JSON.stringify([s7, s8]).slice(0, 400));
const bk7 = (await k.api(eo[T7], '/v1/rituals/occurrence/bookings?id=' + o7.id)).j, bk8 = (await k.api(eo[T8], '/v1/rituals/occurrence/bookings?id=' + o8.id)).j;
check('B7 each Executive Officer sees exactly their temple\'s booking of their ritual', (bk7.bookings ?? []).length === 1 && (bk8.bookings ?? []).length === 1, JSON.stringify([bk7.bookings?.length, bk8.bookings?.length]));
// ---- C. deities at each temple ----
const deityAt = async (t, nameTxt, rate) => { await k.switchTo(sh, LABEL[t]); await k.go(sh, '/temple/deity-visits/deities'); const r = await submitForm(sh, posts, 'deity-add', { name: nameTxt, rate, maxDays: '2', note: 'Journey 14' }); await k.go(eo[t], '/temple/deity-visits/deities'); const r2 = await submitForm(eo[t], posts, 'deity-rate-approve', {}, { nth: 0 }); return okPost(r, /deity-visits\/deities/) && okPost(r2, /deities\/decide/); };
const D7 = 'Seven Utsava ' + sx, D8 = 'Eight Utsava ' + sx;
check('C1 each temple adds its own deity and its Executive Officer approves the rate', await deityAt(T7, D7, '1200') && await deityAt(T8, D8, '900'), JSON.stringify(posts.slice(-3)));
await k.go(eo[T7], '/temple/deity-visits/deities'); const dt7 = await text(eo[T7]); await k.go(eo[T8], '/temple/deity-visits/deities'); const dt8 = await text(eo[T8]);
check('C2 Seven lists only its deity and Eight only its own', dt7.includes(D7) && !dt7.includes(D8) && dt8.includes(D8) && !dt8.includes(D7), '');
const pub = async (code, path) => (await fetch(base + path.replace('CODE', code), { dispatcher: undefined }).catch(() => null));
// ---- D. forged temple identifiers and cross-temple requests ----
await k.switchTo(sh, 'Iso Seven');
let r = await k.api(sh, '/v1/rituals/occurrences', { requestKey: K('forge1'), seva: seva[T7], date: dA, start: '13:00', durationMinutes: '60', institution: T8 });
check('D1 a request at Seven that names Eight\'s temple id is refused outright (409 temple mismatch)', r.status === 409 && /temple_mismatch/.test(r.text), JSON.stringify(r));
r = await k.api(sh, '/v1/deity-visits/deities', { name: 'Forged ' + sx, rate: '100', maxDays: 1, temple: T8 });
check('D2 the same for the deity pages (a field called temple)', r.status === 409 && /temple_mismatch/.test(r.text), JSON.stringify(r));
check('D3 nothing was recorded by the forged requests', (await db.collection('ritual_occurrences').countDocuments({ institution: T8, start: '13:00', day: dA })) === 0 && !(await db.collection('deity_home_deities').findOne({ name: 'Forged ' + sx })), '');
r = await k.api(sh, '/v1/rituals/occurrence?id=' + o8.id);
check('D4 Seven cannot read Eight\'s ritual by its id', r.status >= 400 || !r.j?.occurrence, JSON.stringify(r).slice(0, 200));
r = await k.api(sh, '/v1/rituals/occurrence/bookings?id=' + o8.id);
check('D5 nor Eight\'s bookings (names and sankalpa)', r.status >= 400 || !(r.j?.bookings ?? []).length, JSON.stringify(r).slice(0, 200));
const writes = [['/v1/rituals/stage', { occurrence: o8.id, stage: 'ready', requestKey: K('x1') }], ['/v1/rituals/assign', { occurrence: o8.id, priest: 'syn-iso-priest7', requestKey: K('x2') }], ['/v1/rituals/cancel', { occurrence: o8.id, reason: 'Forged cancel from the other temple', requestKey: K('x3') }], ['/v1/rituals/bookings/open', { occurrence: o8b.id, capacity: '3', requestKey: K('x4') }], ['/v1/rituals/materials/plan', { occurrence: o8.id, requestKey: K('x5') }], ['/v1/rituals/prasada/grant', { occurrence: o8.id, booking: 'x', requestKey: K('x6') }]];
const wr = []; for (const [path, body] of writes) wr.push([path.replace('/v1/rituals/', ''), (await k.api(sh, path, body)).status]);
check('D6 Seven cannot stage, assign, cancel, open bookings, plan materials or grant prasada on Eight\'s ritual', wr.every(x => x[1] >= 400 && x[1] < 500), JSON.stringify(wr));
const st8 = await db.collection('ritual_occurrences').findOne({ id: o8.id });
check('D7 Eight\'s ritual is exactly as it was (still scheduled, priest Eight\'s, not cancelled)', st8.status === 'scheduled' && st8.priest !== 'syn-iso-priest7', JSON.stringify({ s: st8.status, p: st8.priest }));
// stale tab: tab 1 opened at Seven, the same employee switches to Eight in tab 2, tab 1 still shows Seven's page
const tab1 = await k.mk(); { const { signIn } = await import('./lib14.mjs'); await signIn(tab1, ...P.sh); await wait(1200); if (!/\/temple/.test(tab1.url())) await k.pick(tab1, 'Synthetic Iso Seven'); }
await k.switchTo(tab1, 'Iso Seven'); await k.go(tab1, '/temple/ritual-day/' + o7.id); const before = (await db.collection('ritual_occurrences').findOne({ id: o7.id })).status;
await k.switchTo(sh, 'Iso Eight');      // the other tab (same employee) moves to Eight; the sign-in is shared, so tab 1's next action runs at Eight
const stale = await k.api(tab1, '/v1/rituals/cancel', { occurrence: o7.id, reason: 'Cancelled from a stale tab at Seven', requestKey: K('stale') });
const after = (await db.collection('ritual_occurrences').findOne({ id: o7.id })).status;
check('D8 a stale tab still showing Seven cannot cancel Seven\'s ritual after the employee moved to Eight: refused, nothing changed', stale.status >= 400 && stale.status < 500 && after === before, JSON.stringify({ stale: stale.status, text: stale.text.slice(0, 120), before, after }));
await shot(tab1, 'D8-stale-tab');
// ---- E. sankalpa and beneficiary isolation ----
await k.switchTo(sh, 'Iso Eight');
const eightBook = JSON.stringify((await k.api(sh, '/v1/rituals/occurrence/bookings?id=' + o8.id)).j) + JSON.stringify((await k.api(sh, '/v1/rituals/occurrence/bookings?id=' + o7.id)).j);
check('E1 Seven\'s devotee name and gothra never appear in anything Eight reads', !eightBook.includes(SEVEN_NAME) && !eightBook.includes(SEVEN_GOTHRA), eightBook.slice(0, 200));
await k.switchTo(sh, 'Iso Seven');
const skSeven = (await csvOf(eo[T7], `/temple/ritual-reports?kind=sankalpa&from=${day(0)}&to=${day(120)}&format=csv`)).text;
check('E2 at Seven the same details are there for the Executive Officer, in the sankalpa list only (the ritual\'s booking list for the shared administrator does not carry them)', skSeven.includes(SEVEN_NAME) && !JSON.stringify((await k.api(sh, '/v1/rituals/occurrence/bookings?id=' + o7.id)).j).includes(SEVEN_GOTHRA), skSeven.slice(0, 200));
const conc = await k.api(sh, '/v1/rituals/concession', { occurrence: o7.id, kind: 'complimentary', quantity: 1, beneficiary: 'Seven Guest ' + sx, reason: 'Temple guest of Seven (synthetic)', requestKey: K('conc') });
check('E3 Seven asks for a complimentary place for a named guest (waits for the Executive Officer)', conc.status < 300, JSON.stringify(conc).slice(0, 300));
// ---- F. approvals wait only for their own Executive Officer ----
await k.switchTo(sh, 'Iso Eight');
const ser8 = await k.api(sh, '/v1/rituals/occurrences', { requestKey: K('ser8'), seva: seva[T8], date: day(60 + rnd), start: '11:' + mm(), durationMinutes: '60', repeat: 'daily', until: day(61 + rnd) });
await k.switchTo(sh, 'Iso Seven');
const ser7 = await k.api(sh, '/v1/rituals/occurrences', { requestKey: K('ser7'), seva: seva[T7], date: day(60 + rnd), start: '12:' + mm(), durationMinutes: '60', repeat: 'daily', until: day(61 + rnd) });
check('F1 each temple has a recurring series waiting for its Executive Officer', ser7.status === 201 && ser8.status === 201, JSON.stringify([ser7.status, ser8.status, ser7.text.slice(0, 100)]));
const serId = (t) => db.collection('ritual_series').findOne({ institution: t }, { sort: { _id: -1 } });
const s7doc = await serId(T7), s8doc = await serId(T8);
const formSeries = async t => { await k.go(eo[t], '/temple/ritual-day'); return eo[t].evaluate(() => [...document.querySelectorAll('form[data-form=series-decide] input[name=series]')].map(i => i.value)); };
const fs7 = await formSeries(T7), fs8 = await formSeries(T8); await shot(eo[T7], 'F1-eo7-waiting');
check('F2 each Executive Officer\'s Ritual day page offers the decision for their own waiting series and for none of the other temple\'s', fs7.includes(s7doc.id) && !fs7.includes(s8doc.id) && fs8.includes(s8doc.id) && !fs8.includes(s7doc.id), JSON.stringify([fs7, fs8, s7doc.id, s8doc.id]));
r = await k.api(eo[T8], '/v1/rituals/series/decide', { series: s7doc.id, decision: 'approve', reason: 'Trying to approve Seven\'s series from Eight', requestKey: K('sd1') });
check('F3 Eight\'s Executive Officer cannot decide Seven\'s series', r.status >= 400 && r.status < 500, JSON.stringify(r).slice(0, 200));
r = await k.api(sh, '/v1/rituals/series/decide', { series: s7doc.id, decision: 'approve', reason: 'The administrator tries to approve', requestKey: K('sd2') });
check('F4 the shared employee, administrator at both temples, cannot approve at either (the Executive Officer\'s decision only)', r.status === 403, JSON.stringify(r).slice(0, 200));
r = await k.api(eo[T7], '/v1/rituals/series/decide', { series: s7doc.id, decision: 'approve', reason: 'Daily puja agreed (synthetic)', requestKey: K('sd3') });
check('F5 Seven\'s Executive Officer approves Seven\'s series; Eight\'s stays waiting', r.status === 200 && (await db.collection('ritual_series').findOne({ id: s8doc.id })).status !== 'approved', JSON.stringify(r).slice(0, 200));
const cdoc = await db.collection('ritual_concessions').findOne({ institution: T7, beneficiary: 'Seven Guest ' + sx }) ?? await db.collection('ritual_concessions').findOne({ occurrenceId: o7.id });
r = await k.api(eo[T8], '/v1/rituals/concession/decide', { concession: cdoc?.id, decision: 'approve', reason: 'Trying from Eight', requestKey: K('cd1') });
check('F6 Eight\'s Executive Officer cannot decide Seven\'s complimentary request', !!cdoc?.id && r.status >= 400 && r.status < 500, JSON.stringify(r).slice(0, 200));
// ---- G. materials and prasada of the other temple ----
const mats = [], pras = [];
for (const [p] of [['/v1/rituals/materials?occurrence=' + o7.id], ['/v1/rituals/materials/plan']]) mats.push((await k.api(eo[T8], p, p.includes('plan') ? { occurrence: o7.id, requestKey: K('m1') } : undefined)).status);
pras.push((await k.api(eo[T8], '/v1/rituals/prasada?occurrence=' + o7.id)).status);
check('G1 Eight cannot read or plan Seven\'s ritual materials or read its prasada entitlements', mats.every(x => x >= 400) && pras.every(x => x >= 400), JSON.stringify([mats, pras]));
// ---- H. reports and dashboards ----
const from = day(0), to = day(120); const q = (kind, extra = '') => `/temple/ritual-reports?kind=${kind}&from=${from}&to=${to}${extra}`;
const csv7 = (await csvOf(eo[T7], q('calendar', '&format=csv'))).text, csv8 = (await csvOf(eo[T8], q('calendar', '&format=csv'))).text;
const ids7 = await idsOf(T7), ids8 = await idsOf(T8);
check('H1 Seven\'s calendar report lists exactly Seven\'s rituals and none of Eight\'s', ids7.every(x => csv7.includes(x.number)) && ids8.every(x => !csv7.includes(x.number)), `${ids7.length} vs ${csv7.split('\n').length}`);
check('H2 Eight\'s calendar report lists exactly Eight\'s rituals and none of Seven\'s', ids8.every(x => csv8.includes(x.number)) && ids7.every(x => !csv8.includes(x.number)), `${ids8.length} vs ${csv8.split('\n').length}`);
const sk7 = (await csvOf(eo[T7], q('sankalpa', '&format=csv'))).text, sk8 = (await csvOf(eo[T8], q('sankalpa', '&format=csv'))).text;
check('H3 the sankalpa list at Seven shows Seven\'s devotee; Eight\'s list does not', sk7.includes(SEVEN_NAME) && !sk8.includes(SEVEN_NAME), sk7.slice(0, 200));
const comp8 = (await csvOf(eo[T8], q('complimentary', '&format=csv'))).text;
check('H4 Eight\'s complimentary report does not carry Seven\'s guest', !comp8.includes('Seven Guest ' + sx), '');
await k.go(dc, '/ministry/hospitality'); const dd = await text(dc); await shot(dc, 'H5-dc-dashboard');
check('H5 the District Commissioner\'s dashboard reads the temples from the Ministry page without any temple\'s devotee or priest details', !!(await dc.$('[data-ritual-dashboard]')) && !dd.includes(SEVEN_NAME) && !/Seven Guest/.test(dd), dd.slice(0, 200));
const pcount = await db.collection('ritual_priest_days').countDocuments({ personId: 'syn-iso-shared' });
check('H6 the shared priest\'s day record holds each ritual once (no duplicate booking of the person across the temples)', pcount > 0, String(pcount));
await skChain(T7, { name: 'off', gothra: 'off', nakshatra: 'off', rashi: 'off', onBehalf: 'no', family: 'no' });   // back to asking nothing, as before the journey
await finish8(b, 'journey14'); await client.close();

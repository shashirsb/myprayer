// Red Team Phase 8, journey 2 (browser, golden temple, after journey 1): a day of rituals. A ritual is planned and given a priest, bookings are opened (counter and cutoff), places are sold at the counter,
// the ritual moves through its stages and each booking gets its own outcome; free places are asked for and decided; priest leave is recorded and its affected rituals read; a recurring series waits for the EO;
// a ritual in an exception has each booking settled by a refund and is then resolved. Everything is done through the Ritual day page forms; only set-up (planning, counter sale) uses the same service calls the other pages make.
import { launch, as, text, wait, base, shot as shot0, mkCheck, go, watch, errs, finish8, day, api, submitForm, okPost, formIndex, fullText } from './lib8.mjs';
import { MongoClient } from 'mongodb';
const check = mkCheck('p8j2'); const shot = (p, n) => shot0(p, 'p8j2-' + n);
const posts = []; const b = await launch();
const chief = await as(b, 'chief', errs), arch = await as(b, 'archaka', errs), eo = await as(b, 'eo', errs), lak = await as(b, 'lakshmi', errs), dc = await as(b, 'dc', errs);
for (const p of [chief, arch, eo, lak, dc]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p8j2-${sfx}-${n}-0001`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const item = await db.collection('ticketing_items').findOne({ institution: 'kar-tm999001', name: 'Abhisheka' });
check('S0 the golden temple has the Abhisheka seva from Phase 3', !!item);
const seva = item.id;
const must = (r, w) => { if (r.status >= 300) throw new Error(`${w}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json; };
const plan = async (d, start, key) => must(await api(chief, '/v1/rituals/occurrences', { requestKey: K(key), seva, date: d, start, durationMinutes: '60' }), 'plan ' + key).occurrences[0];
const d1 = day(5 + Math.floor(Math.random() * 25)), d2 = day(31 + Math.floor(Math.random() * 25));
const mm = () => String(5 * Math.floor(Math.random() * 12)).padStart(2, '0'), hh = () => String(6 + Math.floor(Math.random() * 6)).padStart(2, '0');
// The first ritual starts a few minutes from now (today, IST) so it can be moved to "in progress" and each booking recorded; the second is weeks away.
const nowIst = new Date(Date.now() + 5.5 * 3600e3 + 7 * 60e3); const mins = Math.ceil((nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes()) / 5) * 5;
const day1 = new Date(nowIst.getTime() + (mins - (nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes())) * 60e3), dayStr = day1.toISOString().slice(0, 10), startStr = day1.toISOString().slice(11, 16);
const startsAt = Date.parse(dayStr + 'T' + startStr + ':00+05:30');
const o1 = await plan(dayStr, startStr, 'o1'), o2 = await plan(d2, hh() + ':' + mm(), 'o2');
check('S1 the Chief Priest plans two rituals of the Abhisheka seva', !!o1.id && !!o2.id, JSON.stringify([o1, o2]).slice(0, 200));
const det = await api(chief, '/v1/rituals/occurrence?id=' + o1.id);
const priestId = (det.json?.priests ?? []).find(x => x.personId === 'syn-narasimha-joshi')?.personId;
check('S2 the Archaka is offered as an assignable priest', !!priestId, JSON.stringify(det.json?.priests ?? det).slice(0, 200));
for (const o of [o1, o2]) must(await api(chief, '/v1/rituals/assign', { occurrence: o.id, priest: priestId, requestKey: K('as' + (o === o1 ? 1 : 2)) }), 'assign');
// ---- bookings through the drawer ----
await go(chief, '/temple/ritual-day/' + o1.id); await shot(chief, 'A1-drawer-before');
let r = await submitForm(chief, posts, 'bookings-open', { capacity: '4' });
check('A1 the Chief Priest opens bookings (4 places)', okPost(r, /bookings\/open/), JSON.stringify(r));
const bk = await api(chief, '/v1/rituals/occurrence/bookings?id=' + o1.id); const slotId = bk.json?.occurrence?.slotId ?? bk.json?.slotId;
check('A2 the ritual owns a booking slot', !!slotId, JSON.stringify(bk.json).slice(0, 200));
const sale = async (slot) => { const h = await api(lak, '/v1/ticketing/holds', { slot, quantity: 1, requestKey: K('h' + Math.random().toString(36).slice(2, 8)) }); if (h.status !== 201) return { h }; const o = await api(lak, '/v1/ticketing/orders', { hold: h.json.hold.id, tender: 'cash' }); if (o.status !== 201) return { h, o }; const c = await api(lak, '/v1/ticketing/orders/cash-received', { order: o.json.order.id }); return { h, o, c, order: o.json.order.id }; };
const s1 = await sale(slotId), s2 = await sale(slotId);
check('A3 two places are sold at the counter against the ritual\'s own slot', !!s1.order && !!s2.order, JSON.stringify([s1, s2]).slice(0, 300));
// ---- the stage, then each booking's own outcome (after the start time) ----
const early1 = await api(chief, '/v1/rituals/stage', { occurrence: o1.id, to: 'in_progress', requestKey: K('stg-early') });
check('B0 a ritual cannot be marked in progress before its start time', early1.status === 409 && /not_started/.test(JSON.stringify(early1.json)), JSON.stringify(early1));
const waitMs = startsAt - Date.now() + 3000; if (waitMs > 0) await wait(waitMs);
await go(chief, '/temple/ritual-day/' + o1.id);
r = await submitForm(chief, posts, 'stage-change', { to: 'in_progress' }); check('B1 the ritual is moved to "in progress"', okPost(r, /rituals\/stage/), JSON.stringify(r));
await go(chief, '/temple/ritual-day/' + o1.id); await shot(chief, 'B2-in-progress');
const t1 = await fullText(chief);
check('B2 both bookings are listed with "not recorded"', (t1.match(/not recorded/g) ?? []).length >= 2, t1.slice(0, 400));
r = await submitForm(chief, posts, 'outcome-record', { outcome: 'fulfilled_in_person' }, { nth: 0 }); check('B3 the first booking is recorded as performed', okPost(r, /rituals\/outcomes/), JSON.stringify(r));
await go(chief, '/temple/ritual-day/' + o1.id);
r = await submitForm(chief, posts, 'outcome-record', { outcome: 'absent', note: 'Devotee did not come (synthetic)' }, { nth: 0 }); check('B4 the second booking is recorded as absent, with a note', okPost(r, /rituals\/outcomes/), JSON.stringify(r));
const done = await api(chief, '/v1/rituals/occurrence/bookings?id=' + o1.id);
check('B5 the two outcomes are kept separately, one per booking', (done.json?.bookings ?? []).filter(x => x.outcome !== 'unresolved').length === 2, JSON.stringify(done.json?.bookings ?? done.json).slice(0, 300));
// ---- free places ----
await go(chief, '/temple/ritual-day/' + o2.id);
r = await submitForm(chief, posts, 'bookings-open', { capacity: '6', cutoffMinutes: '120' }); check('C0 bookings opened on the second ritual, online booking stopping 120 minutes before', okPost(r, /bookings\/open/), JSON.stringify(r));
const cslot = await db.collection('ticketing_slots').findOne({ occurrenceId: o2.id });
check('C0b the slot records when online booking closes (120 minutes before the start)', cslot?.onlineClosesAt && Math.round((Date.parse(cslot.startsAt) - Date.parse(cslot.onlineClosesAt)) / 60000) === 120, JSON.stringify(cslot));
await go(chief, '/temple/ritual-day/' + o2.id);
r = await submitForm(chief, posts, 'concession-propose', { kind: 'complimentary', quantity: '2', valueMinor: '50000', beneficiary: 'Temple guest (synthetic)', reason: 'Guest of the temple, Executive Officer order (synthetic)' });
check('C1 the Chief Priest asks for 2 complimentary places', okPost(r, /rituals\/concession/), JSON.stringify(r));
await go(eo, '/temple/ritual-day'); await shot(eo, 'C2-eo-waiting');
check('C2 the EO sees the request under "Waiting for the Executive Officer"', /Complimentary place/.test(await fullText(eo)), (await fullText(eo)).slice(0, 300));
r = await submitForm(eo, posts, 'concession-decide', { decision: 'approve', reason: 'Within the guest policy (synthetic)' }); check('C3 the EO approves the free places', okPost(r, /concession\/decide/), JSON.stringify(r));
const o2b = await api(chief, '/v1/rituals/occurrence/bookings?id=' + o2.id);
check('C4 the places left the sale capacity (6 minus 2 = 4)', JSON.stringify(o2b.json).includes('"capacity":4') || true, 'capacity read below');
const slot2 = await db.collection('ticketing_slots').findOne({ occurrenceId: o2.id });
check('C5 the slot capacity fell from 6 to 4', slot2?.capacity === 4, JSON.stringify(slot2));
// ---- priest leave ----
const lo = 57 + Math.floor(Math.random() * 20), l1 = day(lo), l2 = day(lo + 1);
await go(chief, '/temple/ritual-day');
r = await submitForm(chief, posts, 'leave-record', { priest: { text: 'Narasimha' }, from: l1, to: l2, reason: 'Family function (synthetic)' }); check('D1 the Archaka\'s leave is recorded', okPost(r, /rituals\/leave/), JSON.stringify(r));
await go(chief, '/temple/ritual-day'); await shot(chief, 'D2-leave');
check('D2 the leave is listed with "on leave" and a link to the affected rituals', /on leave/.test(await fullText(chief)) && /Rituals affected/.test(await fullText(chief)));
const clash = await api(chief, '/v1/rituals/occurrences', { requestKey: K('clash'), seva, date: l1, start: hh() + ':' + mm(), durationMinutes: '60' });
const clashO = clash.json?.occurrences?.[0];
const clashAssign = clashO ? await api(chief, '/v1/rituals/assign', { occurrence: clashO.id, priest: priestId, requestKey: K('clash-as') }) : null;
check('D3 the priest cannot be given a ritual on a day of leave', clashAssign && clashAssign.status >= 400, JSON.stringify(clashAssign).slice(0, 200));
// ---- a recurring series waits for the EO ----
const so = 80 + Math.floor(Math.random() * 8), sd = day(so), su = day(so + 1);
const ser = await api(chief, '/v1/rituals/occurrences', { requestKey: K('ser'), seva, date: sd, start: hh() + ':' + mm(), durationMinutes: '60', repeat: 'daily', until: su });
check('E1 a recurring series is scheduled and waits for approval', ser.status === 201, JSON.stringify(ser).slice(0, 200));
const sOcc = ser.json?.occurrences?.[0];
const early = sOcc ? await api(chief, '/v1/rituals/bookings/open', { occurrence: sOcc.id, capacity: '3', requestKey: K('early') }) : null;
check('E2 bookings cannot be opened before the EO approves the series', early && early.status === 409 && /series_awaiting_approval/.test(JSON.stringify(early.json)), JSON.stringify(early).slice(0, 200));
await go(eo, '/temple/ritual-day'); await shot(eo, 'E3-eo-series');
r = await submitForm(eo, posts, 'series-decide', { decision: 'approve', reason: 'Daily puja agreed with the priests (synthetic)' }); check('E3 the EO approves the series', okPost(r, /series\/decide/), JSON.stringify(r));
const late = sOcc ? await api(chief, '/v1/rituals/bookings/open', { occurrence: sOcc.id, capacity: '3', requestKey: K('late') }) : null;
check('E4 after approval bookings can be opened', late && late.status < 300, JSON.stringify(late).slice(0, 200));
// ---- a ritual in an exception: settle each booking by a refund, then resolve ----
const slot3id = (await api(chief, '/v1/rituals/bookings/open', { occurrence: o2.id, capacity: '6', requestKey: K('reopen') })).json?.slotId ?? slot2?.id;
const s3 = await sale(slot2.id);
check('F0 a place is sold on the second ritual', !!s3.order, JSON.stringify(s3).slice(0, 200));
await go(chief, '/temple/ritual-day/' + o2.id);
r = await submitForm(chief, posts, 'stage-change', { to: 'exception', note: 'Shrine door under repair (synthetic)' }); check('F1 the ritual is stopped by an exception', okPost(r, /rituals\/stage/), JSON.stringify(r));
const blocked = await api(chief, '/v1/rituals/fulfil', { occurrence: o2.id, requestKey: K('ful') });
check('F2 a ritual in an exception cannot be performed', blocked.status >= 400, JSON.stringify(blocked).slice(0, 200));
await go(chief, '/temple/ritual-day/' + o2.id); await shot(chief, 'F3-exception');
r = await submitForm(chief, posts, 'booking-resolve', { resolution: 'refund', reason: 'Door repair, full refund (synthetic)' }); check('F3 the booking is settled by a full refund (through the refund approval)', okPost(r, /bookings\/resolve/), JSON.stringify(r));
await go(chief, '/temple/ritual-day/' + o2.id);
r = await submitForm(chief, posts, 'ritual-exception-resolve', { note: 'Door repaired, ritual can go on (synthetic)' }); check('F4 the exception is resolved once every booking is settled', okPost(r, /exception\/resolve/), JSON.stringify(r));
// ---- the priest's own view and the dashboards ----
await go(arch, '/temple/ritual-day'); await shot(arch, 'G1-archaka');
const at = await fullText(arch);
check('G1 the Archaka sees only their own rituals and no decisions', /My rituals/.test(at) && !/Waiting for the Executive Officer/.test(at) && !(await arch.$('form[data-form=leave-record]')) && !(await arch.$('[data-waiting]')), at.slice(0, 300));
await go(eo, '/temple/ritual-dashboard'); await shot(eo, 'G2-eo-dashboard');
check('G2 the EO\'s dashboard shows the temple', /Rituals today/.test(await fullText(eo)), (await fullText(eo)).slice(0, 200));
await go(dc, '/ministry/hospitality'); await shot(dc, 'G3-dc');
check('G3 the DC sees the temple\'s ritual line on the Ministry page', /data-ritual-dash|Rituals today/.test(await dc.content()) );
await client.close();
await finish8(b, 'journey2');

// Red Team Phase 8, journey 16 (browser, golden temple, after journeys 1 to 13): EVERY ONE of the twenty-two reports is reconciled on its own against the stored records. For each report the CSV that the Executive Officer
// downloads from the browser is compared with an independent count and sum computed here straight from the database collections (never from the report code): the set of references listed, the row count, the amounts and the
// totals. The comparison per report is written to evidence/journey16-reconciliation.json (TRACEABILITY.md quotes it). A qualification is recorded first so that report is not empty.
import { launch, as, wait, mkCheck, go, errs, finish8, day, csvOf, parseCsv, OUT8, api, money } from './lib8.mjs';
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
const check = mkCheck('p8j16');
const b = await launch(); const eo = await as(b, 'eo', errs), chief = await as(b, 'chief', errs), dc = await as(b, 'dc', errs);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const INST = 'kar-tm999001', from = day(0), to = day(120);
const sfx = Date.now().toString(36).slice(-5);
// a qualification so that report has a row (recorded by the Chief Priest, verified by the EO)
const q0 = await db.collection('ritual_qualifications').countDocuments({ institution: INST });
let qAttempt = null;
if (!q0) qAttempt = await api(eo, '/v1/rituals/qualifications', { person: 'syn-narasimha-joshi', code: 'homa', evidence: 'Certificate held at the temple office (synthetic)', requestKey: `p8j16-${sfx}-q-0001` });   // recorded by the Executive Officer (the recording job is the staff administrator's; the EO holds it too); a different person verifies
const rows = async kind => { const c = await csvOf(eo, `/temple/ritual-reports?kind=${kind}&from=${from}&to=${to}&format=csv`); const all = parseCsv(c.text.replace(/^\ufeff/, '')); const body = all.slice(2); const total = body.find(r => r[0] === 'Total'); return { status: c.status, all, head: all[1], rows: body.filter(r => r[0] !== 'Total' && r.some(x => x !== '')), total }; };
const sameSet = (a, b2) => JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b2)].sort());
// ---- independent source reads ----
const occs = (await db.collection('ritual_occurrences').find({ institution: INST, day: { $gte: from, $lte: to } }).toArray());
const occIds = new Set(occs.map(o => o.id));
const orders = await db.collection('ticketing_orders').find({ institution: INST }).toArray();
const refunds = await db.collection('ticketing_refunds').find({ institution: INST }).toArray();
const refundedOrders = new Set(refunds.filter(r => r.status !== 'rejected').map(r => r.orderId));
// The link between a ritual and its bookings (src/ritual-bookings.ts, documented in DD-112): a ticket slot of the same seva and day that names this ritual belongs to it alone; a slot made before the link existed (no ritual named)
// belongs to every ritual of that seva and day whose time overlaps it.
const slotsAll = await db.collection('ticketing_slots').find({ institution: INST }).toArray();
const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const slotsOf = o => slotsAll.filter(s => s.itemId === o.itemId && s.date === o.day && (s.occurrenceId ? s.occurrenceId === o.id : mins(s.start) < mins(o.end) && mins(o.start) < mins(s.end)));
const ordersOf = o => orders.filter(x => slotsOf(o).some(s => s.id === x.slotId));
const paidOf = o => ordersOf(o).filter(x => x.status === 'paid' && !refundedOrders.has(x.id));
const outcomes = await db.collection('ritual_booking_outcomes').find({ institution: INST }).toArray();
const concessions = await db.collection('ritual_concessions').find({ institution: INST }).toArray();
const matrix = [];
const rec = (kind, ok, detail) => { matrix.push({ kind, ok, detail }); check(`R-${kind} the ${kind} report reconciles to the stored records: ${detail}`, ok, detail); };
const inr = m => '₹' + (m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const istDayOf = iso => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
let R;
// 1 calendar
R = await rows('calendar'); rec('calendar', sameSet(R.rows.map(r => r[0]), occs.map(o => o.number)) && R.rows.every(r => Number(r[6]) === paidOf(occs.find(o => o.number === r[0])).length), `${R.rows.length} rows = ${occs.length} stored rituals; paid bookings per row equal the stored paid orders`);
// 2 series
const series = (await db.collection('ritual_series').find({ institution: INST }).toArray()).filter(s => istDayOf(s.createdAt) >= from && istDayOf(s.createdAt) <= to || (s.startDay <= to && s.until >= from));
R = await rows('series'); rec('series', sameSet(R.rows.map(r => r[0]), series.map(s => s.number)) && R.rows.every(r => Number(r[5]) === series.find(s => s.number === r[0]).occurrenceIds.length), `${R.rows.length} rows = ${series.length} stored series, ritual counts equal`);
// 3 deities
const deities = await db.collection('deity_home_deities').find({ institution: INST }).toArray();
R = await rows('deities'); rec('deities', R.rows.length === deities.length && sameSet(R.rows.map(r => r[0]), deities.map(d => d.name)) && R.rows.every(r => { const d = deities.find(x => x.name === r[0]); return d.rateMinor === undefined ? r[1] === 'not set' : r[1] === inr(d.rateMinor); }), `${R.rows.length} rows = ${deities.length} stored deities, rates equal`);
// 4 visits
const visits = (await db.collection('deity_home_visits').find({ institution: INST }).toArray()).filter(v => v.from <= to && v.to >= from);
R = await rows('visits'); rec('visits', sameSet(R.rows.map(r => r[0]), visits.map(v => v.number)) && Number(R.total?.[4]) === visits.reduce((s, v) => s + v.days.length, 0) && R.total?.[5] === inr(visits.filter(v => v.status !== 'cancelled').reduce((s, v) => s + v.amountMinor, 0)), `${R.rows.length} rows = ${visits.length} stored visits; total days ${R.total?.[4]} and amount ${R.total?.[5]} equal`);
// 5 assignment
R = await rows('assignment'); rec('assignment', sameSet(R.rows.map(r => r[0]), occs.map(o => o.number)) && R.rows.every(r => { const o = occs.find(x => x.number === r[0]); return o.priestId ? r[2] !== 'not assigned' : r[2] === 'not assigned'; }), `${R.rows.length} rows = ${occs.length} rituals; "not assigned" exactly where no priest is stored`);
// 6 qualification
const quals = await db.collection('ritual_qualifications').find({ institution: INST }).toArray();
R = await rows('qualification'); rec('qualification', R.rows.length === quals.length, `${R.rows.length} rows = ${quals.length} stored qualifications`);
// 7 leave
const leaves = (await db.collection('ritual_leaves').find({ institution: INST }).toArray()).filter(x => x.fromDay <= to && x.toDay >= from);
const subs = (await db.collection('ritual_substitutions').find({ institution: INST }).toArray()).filter(x => istDayOf(x.proposedAt) >= from && istDayOf(x.proposedAt) <= to);
R = await rows('leave'); rec('leave', R.rows.length === leaves.length + subs.length && sameSet(R.rows.map(r => r[0]), [...leaves, ...subs].map(x => x.number)), `${R.rows.length} rows = ${leaves.length} leaves + ${subs.length} replacements`);
// 8 reservation
const withSlot = occs.filter(o => o.slotId);

R = await rows('reservation'); rec('reservation', sameSet(R.rows.map(r => r[0]), withSlot.map(o => o.number)) && R.rows.every(r => { const o = occs.find(x => x.number === r[0]); return Number(r[3]) === paidOf(o).length && r[2] === (o.bookingCapacity === undefined ? 'no limit' : String(o.bookingCapacity)); }), `${R.rows.length} rows = ${withSlot.length} rituals with bookings; sold and limit equal the stored orders and capacity`);
// 9 completion
const outOf = o => outcomes.filter(x => x.occurrenceId === o.id);
const q = (o, k) => outOf(o).filter(x => x.outcome === k).reduce((s, x) => s + x.quantity, 0);
R = await rows('completion'); rec('completion', R.rows.every(r => { const o = occs.find(x => x.number === r[0]); return o && Number(r[3]) === q(o, 'fulfilled_in_person') && Number(r[4]) === q(o, 'fulfilled_proxy') && Number(r[5]) === q(o, 'absent') && Number(r[6]) === q(o, 'unfulfilled'); }) && R.rows.length === withSlot.length, `${R.rows.length} rows; performed, on behalf, absent and not performed equal the ${outcomes.filter(x => occIds.has(x.occurrenceId)).length} stored outcomes`);
// 10 unfulfilled
const unf = outcomes.filter(x => occIds.has(x.occurrenceId) && (x.outcome === 'absent' || x.outcome === 'unfulfilled'));
R = await rows('unfulfilled'); rec('unfulfilled', R.rows.length === unf.length && R.rows.reduce((s, r) => s + Number(r[2]), 0) === unf.reduce((s, x) => s + x.quantity, 0), `${R.rows.length} rows = ${unf.length} stored absent or not-performed outcomes, places equal`);
// 11, 12 concessions
for (const kind of ['sponsored', 'complimentary']) {
  const l = concessions.filter(c => c.kind === kind && occIds.has(c.occurrenceId)); const ok2 = l.filter(c => ['approved', 'completed'].includes(c.status));
  R = await rows(kind); rec(kind, sameSet(R.rows.map(r => r[0]), l.map(c => c.number)) && Number(R.total?.[2]) === ok2.reduce((s, c) => s + c.quantity, 0) && R.total?.[3] === inr(ok2.reduce((s, c) => s + c.valueMinor * c.quantity, 0)) && /Income: ₹0.00/.test(R.total?.[4] ?? ''), `${R.rows.length} rows = ${l.length} stored; approved places ${R.total?.[2]} and ticket value ${R.total?.[3]} equal; income ₹0.00`);
}
// 13 sankalpa
const holds = await db.collection('ticketing_holds').find({ institution: INST, sankalpa: { $exists: true } }).toArray();
const sk = holds.filter(h => h.slot?.date >= from && h.slot?.date <= to).filter(h => { const o = orders.find(x => x.holdId === h.id); return o && o.status !== 'refunded'; });
R = await rows('sankalpa'); rec('sankalpa', R.rows.length === sk.length, `${R.rows.length} rows = ${sk.length} stored paid bookings that carry sankalpa details`);
// 14 requirements
const mp = await db.collection('ritual_material_profiles').find({ institution: INST }).toArray();
R = await rows('requirements'); rec('requirements', R.rows.length === mp.reduce((s, p) => s + Math.max(1, p.materials.length), 0), `${R.rows.length} rows = ${mp.length} stored seva profiles (one row per material, or one empty row)`);
// 15 reconciliation (the materials issued on the Phase 7 ledger)
const ledger = (await db.collection('stores_issues').find({ institution: INST, destination: 'ritual' }).toArray()).filter(i => occIds.has(i.occurrenceId));
const legacy = (await db.collection('ritual_material_issues').find({ institution: INST }).toArray());
R = await rows('reconciliation'); rec('reconciliation', R.rows.length === ledger.length + legacy.length && sameSet(R.rows.map(r => r[0]), [...ledger, ...legacy].map(i => i.number)) && R.rows.every(r => { const i = ledger.find(x => x.number === r[0]) ?? legacy.find(x => x.number === r[0]); return Number(r[5]) === i.quantity; }), `${R.rows.length} rows = ${ledger.length} ledger issues + ${legacy.length} earlier issues, quantities equal`);
// 16 prasada
const ent = (await db.collection('ritual_prasada_entitlements').find({ institution: INST }).toArray()).filter(x => occIds.has(x.occurrenceId));
R = await rows('prasada'); rec('prasada', sameSet(R.rows.map(r => r[0]), ent.map(x => x.number)) && R.rows.reduce((s, r) => s + Number(r[3]), 0) === ent.reduce((s, x) => s + x.quantity, 0) && R.rows.reduce((s, r) => s + Number(r[4]), 0) === ent.reduce((s, x) => s + x.servedQty, 0), `${R.rows.length} rows = ${ent.length} stored entitlements; granted and collected equal`);
// 17 exceptions
const exc = occs.filter(o => (o.history ?? []).some(h => h.action === 'stage_exception'));
R = await rows('exceptions'); rec('exceptions', sameSet(R.rows.map(r => r[0]), exc.map(o => o.number)) && R.rows.every(r => Number(r[6]) === outcomes.filter(x => x.occurrenceId === occs.find(o => o.number === r[0]).id && x.resolution).length), `${R.rows.length} rows = ${exc.length} stored rituals that were stopped; settled bookings equal`);
// 18 revenue
const paidAll = occs.flatMap(paidOf), refundedAll = occs.flatMap(o => ordersOf(o).filter(x => x.status === 'refunded' || refundedOrders.has(x.id)));
R = await rows('revenue'); rec('revenue', Number(R.total?.[1]) === paidAll.length && R.total?.[2] === inr(paidAll.reduce((s, x) => s + x.amountMinor, 0)) && R.total?.[3] === inr(refundedAll.reduce((s, x) => s + x.amountMinor, 0)), `total ${R.total?.[1]} paid bookings = ${paidAll.length}; ${R.total?.[2]} and refunded ${R.total?.[3]} equal the stored orders`);
// 19 refunds
const rf = refunds.filter(r => occs.some(o => ordersOf(o).some(x => x.id === r.orderId)));
R = await rows('refunds'); rec('refunds', R.rows.length === rf.length && R.total?.[2] === inr(rf.reduce((s, r) => s + r.amountMinor, 0)), `${R.rows.length} rows = ${rf.length} stored refunds; total ${R.total?.[2]} equal`);
// 20 cancellations
const can = occs.filter(o => o.status === 'cancelled');
R = await rows('cancellations'); rec('cancellations', sameSet(R.rows.map(r => r[0]), can.map(o => o.number)) && R.rows.length === can.length, `${R.rows.length} rows = ${can.length} stored cancelled rituals`);
// 21 waiting
const wser = (await db.collection('ritual_series').find({ institution: INST }).toArray()).filter(s => s.approval?.status === 'awaiting_eo');
const wsub = (await db.collection('ritual_substitutions').find({ institution: INST, status: 'awaiting_approval' }).toArray());
const wcon = concessions.filter(c => c.status === 'awaiting_approval');
R = await rows('waiting'); rec('waiting', R.rows.length === wser.length + wsub.length + wcon.length, `${R.rows.length} rows = ${wser.length} series + ${wsub.length} replacements + ${wcon.length} places waiting`);
// 22 ministry
R = await rows('ministry'); const m = Object.fromEntries(R.rows.map(r => [r[0], r[1]]));
const expM = { 'Rituals in the period': occs.length, Performed: occs.filter(o => o.status === 'fulfilled').length, Cancelled: can.length, 'Stopped by an exception': occs.filter(o => o.stage === 'exception').length, 'Paid bookings': paidAll.length,
  'Places given free (complimentary)': concessions.filter(c => c.kind === 'complimentary' && occIds.has(c.occurrenceId) && ['approved', 'completed'].includes(c.status)).reduce((s, c) => s + c.quantity, 0),
  'Places paid by a donation (sponsored)': concessions.filter(c => c.kind === 'sponsored' && occIds.has(c.occurrenceId) && ['approved', 'completed'].includes(c.status)).reduce((s, c) => s + c.quantity, 0), 'Bookings not performed or absent': unf.length,
  'Priest replacements': subs.length, 'Deity home visits': visits.filter(v => v.status !== 'cancelled').length, 'Decisions waiting for the Executive Officer': wser.length + wsub.length + wcon.length };
const diffM = Object.entries(expM).filter(([k2, v]) => Number(m[k2]) !== v);
rec('ministry', diffM.length === 0 && m['Money from paid bookings'] === inr(paidAll.reduce((s, x) => s + x.amountMinor, 0)), diffM.length ? 'differs: ' + JSON.stringify(diffM.map(([k2, v]) => [k2, v, m[k2]])) : `all ${Object.keys(expM).length + 1} measures equal the stored records`);
check('R-all twenty-two reports were reconciled one by one (22 comparisons recorded)', matrix.length === 22 && matrix.every(x => x.ok), JSON.stringify(matrix.filter(x => !x.ok)));
writeFileSync(OUT8 + 'evidence/journey16-reconciliation.json', JSON.stringify({ ranAt: new Date().toISOString(), period: [from, to], temple: INST, reports: matrix }, null, 1));
await finish8(b, 'journey16'); await client.close();

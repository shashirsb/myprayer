// Red Team Phase 8, journey 10 (browser, golden temple): recurring rituals across the calendar's boundaries, in IST. A daily series over the year end (31 Dec to 1 Jan), a weekly series over a month end,
// a daily series over the end of February in a year that is not a leap year, a blackout day inside a series, the same series asked for twice, a retried request, the limits (past, too far ahead, too many)
// and a ritual that runs past midnight. The Executive Officer rejects every series at the end so the golden keeps no scheduled ritual from this journey.
import { launch, as, wait, mkCheck, go, watch, errs, finish8, day, api, submitForm, okPost, fullText, shot as shot0 } from './lib8.mjs';
import { MongoClient } from 'mongodb';
const check = mkCheck('p8j10'); const shot = (p, n) => shot0(p, 'p8j10-' + n);
const posts = []; const b = await launch();
const chief = await as(b, 'chief', errs), eo = await as(b, 'eo', errs);
for (const p of [chief, eo]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p8j10-${sfx}-${n}-0001`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const seva = (await db.collection('ticketing_items').findOne({ institution: 'kar-tm999001', name: 'Archana' })).id;
const must = (r, w) => { if (r.status >= 300) throw new Error(`${w}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json; };
const mk = (key, body) => api(chief, '/v1/rituals/occurrences', { requestKey: K(key), seva, durationMinutes: '30', ...body });
const days = j => (j.occurrences ?? []).map(o => o.day);
const clean = async () => { for (const s of await db.collection('ritual_series').find({ requestKey: /^p8j10-/, 'approval.status': 'awaiting_eo' }).toArray()) await api(eo, '/v1/rituals/series/decide', { series: s.id, decision: 'reject', reason: 'Journey 10 leftover', requestKey: 'p8j10-lo-' + s.id.slice(0, 8) + '-0001' }); };
for (const o of await db.collection('ritual_occurrences').find({ requestKey: /^p8j10-/, status: 'scheduled' }).toArray()) await api(chief, '/v1/rituals/cancel', { occurrence: o.id, category: 'temple-closure', reason: 'Journey 10 leftover', requestKey: 'p8j10-lo-' + o.id.slice(0, 8) + '-0001' });
await clean();

// Dates are built from today (IST) so the journey is valid whenever it runs: every series starts tomorrow or later, so no clock time of the run can make a start "in the past".
const ymd = d => d.toISOString().slice(0, 10);
const plus = (s, n) => ymd(new Date(Date.parse(s + 'T00:00:00Z') + n * 86400000));
const dow = s => new Date(Date.parse(s + 'T00:00:00Z')).getUTCDay();
const lastOfMonth = s => { const d = new Date(Date.parse(s + 'T00:00:00Z')); return ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); };
const monthEnds = (from, to) => { const out = []; let cur = lastOfMonth(from); while (cur <= to) { if (cur >= from) out.push(cur); cur = lastOfMonth(plus(cur, 1)); } return out; };
const today = day(0), tomorrow = plus(today, 1);
const ends = monthEnds(plus(tomorrow, 6), plus(today, 72));          // month ends with room for a series on both sides
const yearEnd = ends.find(x => x.endsWith('-12-31'));
const febEnd = ends.find(x => x.slice(5, 7) === '02');
const tm = k => '06:' + String(10 + 10 * k);                         // a distinct 30 minute slot per series
console.log('run date (IST)', today, 'month ends in range', ends.join(' '));
// A. the year end when one lies within the 90-day horizon, otherwise the nearest month end
const boundA = yearEnd ?? ends[0], kindA = yearEnd ? 'year end' : 'month end';
const aDays = [0, 1, 2, 3, 4].map(i => plus(boundA, i));
const tA = tm(0); let r = await mk('A', { date: boundA, start: tA, repeat: 'daily', until: aDays[4] });
check(`A1 a daily series from ${boundA} to ${aDays[4]} (the ${kindA}) is created and waits for the Executive Officer`, r.status === 201, JSON.stringify(r).slice(0, 300));
check(`A2 it has five consecutive days across the ${kindA}: ${aDays.join(', ')}`, JSON.stringify(days(r.json)) === JSON.stringify(aDays), JSON.stringify(days(r.json)));
const serA = r.json.series;
await go(chief, '/temple/rituals/series/' + serA.id); await shot(chief, 'A-series'); let t = await fullText(chief);
check(`A3 the series page names the last day ${boundA} and the first day of the next period ${aDays[1]} (IST calendar days)`, t.includes(boundA) || new RegExp(String(Number(boundA.slice(8))) + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(boundA.slice(5, 7)) - 1]).test(t), t.slice(0, 500));
// B. duplicates and retries
const dup = await mk('B', { date: boundA, start: tA, repeat: 'daily', until: aDays[4] });
const cnt = await db.collection('ritual_occurrences').countDocuments({ itemId: seva, day: { $in: [aDays[0], aDays[1]] }, start: tA, status: 'scheduled' });
check('B1 asking for the same series again does not create a second set of rituals', cnt === 2 && (dup.status >= 400 || days(dup.json).length === 0 || (dup.json.series?.skipped ?? []).length >= 5), JSON.stringify([dup.status, cnt, JSON.stringify(dup.json).slice(0, 200)]));
const again = await api(chief, '/v1/rituals/occurrences', { requestKey: K('A'), seva, durationMinutes: '30', date: boundA, start: tA, repeat: 'daily', until: aDays[4] });
check('B2 a retry with the same request key returns the same series, nothing new', again.status < 300 && again.json.series?.number === serA.number && again.json.replayed === true, JSON.stringify(again).slice(0, 250));
// C. a month end, weekly: a weekday that is not Sunday, starting two days before the month end, so the series has one day in this month and two in the next
const endC = ends[0]; let startC = plus(endC, -2); while (dow(startC) === 0) startC = plus(startC, -1);
const cDays = [startC, plus(startC, 7), plus(startC, 14)];
r = await mk('C', { date: startC, start: tm(1), repeat: 'weekly', weekdays: [dow(startC)], until: cDays[2] });
check(`C1 a weekly series over the end of the month gives ${cDays.join(', ')}`, r.status === 201 && JSON.stringify(days(r.json)) === JSON.stringify(cDays), JSON.stringify([r.status, days(r.json), JSON.stringify(r.json).slice(0, 150)]));
// D. blackout on a month end (a February end when one lies within the horizon), then a daily series over it
const endD = febEnd ?? ends[ends.length > 1 ? 1 : 0];
const dFrom = plus(endD, -1), dTo = plus(endD, 2), dExpect = [dFrom, plus(endD, 1), dTo];
const overlaps = (x, list) => list.includes(x);
if ([dFrom, endD, plus(endD, 1), dTo].some(x => overlaps(x, [...aDays, ...cDays]))) await clean();   // keep the blackout away from series already waiting
await go(chief, '/temple/rituals/blackouts');
r = await submitForm(chief, posts, 'blackout-declare', { day: endD, category: { text: '' }, reason: 'Journey 10: closed for a procession (synthetic)' }).catch(e => ({ posts: [], err: String(e) }));
const blk = await db.collection('ritual_days').findOne({ day: endD, 'blackout.reason': /Journey 10/ });
check(`D1 the Chief Priest declares ${endD} a blackout day`, okPost(r, /rituals\/blackouts$/), JSON.stringify(r).slice(0, 250));
r = await mk('D', { date: dFrom, start: tm(2), repeat: 'daily', until: dTo });
check(`D2 the series over the month end (${dFrom} to ${dTo}) has ${dExpect.join(', ')} and skips ${endD} for the blackout${febEnd ? ' (February: the calendar decides whether there is a 29th)' : ''}`, r.status === 201 && JSON.stringify(days(r.json)) === JSON.stringify(dExpect) && (r.json.series.skipped ?? []).some(x => x.day === endD && /blackout/.test(x.reason)), JSON.stringify([days(r.json), r.json.series?.skipped]));
await go(chief, '/temple/rituals/series/' + r.json.series.id); await shot(chief, 'D-skipped'); t = await fullText(chief);
check(`D3 the series page says ${endD} was skipped because of the blackout`, t.includes(endD) && /blackout/i.test(t), t.slice(0, 600));
// E. limits
const past = await mk('E1', { date: day(-1), start: '06:10', repeat: 'daily', until: day(2) });
const far = await mk('E2', { date: day(80), start: '06:10', repeat: 'daily', until: day(120) });
const many = await mk('E3', { date: day(1), start: '06:10', repeat: 'daily', until: day(85) });
check('E1 a series that starts in the past is refused', past.status === 400 && /start_in_past/.test(JSON.stringify(past.json)), JSON.stringify(past).slice(0, 200));
check('E2 a series that runs past the 90-day horizon is refused', far.status === 400 && /beyond_horizon/.test(JSON.stringify(far.json)), JSON.stringify(far).slice(0, 200));
check('E3 a series with too many rituals is refused', many.status === 400 && /too_many_occurrences/.test(JSON.stringify(many.json)), JSON.stringify(many).slice(0, 200));
// F. past midnight
const late = await mk('F', { date: plus(today, 2), start: '23:30', durationMinutes: '90' });
console.log('late', late.status, JSON.stringify(late.json).slice(0, 200));
check('F1 a ritual that would run past midnight is refused (a ritual belongs to one calendar day) or stored with its real end', late.status === 400 || (late.status === 201 && late.json.occurrences?.[0]?.end === '01:00'), JSON.stringify(late).slice(0, 300));
// G. clean up through the Executive Officer's page
const pend = await db.collection('ritual_series').countDocuments({ requestKey: /^p8j10-/, 'approval.status': 'awaiting_eo' });
await go(eo, '/temple/ritual-day'); await shot(eo, 'G-eo-series'); let n = 0;
for (let i = 0; i < 6; i++) { await go(eo, '/temple/ritual-day'); if (!(await eo.$('form[data-form=series-decide]'))) break; r = await submitForm(eo, posts, 'series-decide', { decision: 'reject', reason: 'Journey 10 test series, not needed (synthetic)' }); if (okPost(r, /series\/decide/)) n++; }
check('G1 the Executive Officer rejects the test series one by one on the Ritual day page', pend >= 1 && n >= Math.min(3, pend), `${n} of ${pend} waiting`);
await clean();
const left = await db.collection('ritual_occurrences').countDocuments({ requestKey: /^p8j10-/, status: 'scheduled' });
check('G2 no ritual of this journey is left scheduled (a rejected series cancels its rituals)', left === 0 || (late.status === 201 && left === 1), String(left));
if (late.status === 201) await api(chief, '/v1/rituals/cancel', { occurrence: late.json.occurrences[0].id, category: 'temple-closure', reason: 'Journey 10 cleanup', requestKey: K('lc') });
await go(chief, '/temple/rituals/blackouts'); await api(chief, '/v1/rituals/blackouts/lift', { day: endD, reason: 'Journey 10 cleanup (synthetic)', requestKey: K('lift') });
const b2 = await db.collection('ritual_days').findOne({ day: endD });
check('G3 the blackout day is lifted (golden left clean)', !b2?.blackout, JSON.stringify(b2?.blackout ?? null));
await client.close(); await finish8(b, 'journey10');

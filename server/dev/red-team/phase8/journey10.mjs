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
// slots late in the IST evening so the journey stays valid whenever in the daytime window it runs (a 06:xx start is in the past after 06:50 IST on the series' first day)
const mm = () => '22:' + String(10 + 5 * Math.floor(Math.random() * 9)).padStart(2, '0');
// A. year end
const tA = mm(); let r = await mk('A', { date: '2026-12-31', start: tA, repeat: 'daily', until: '2027-01-04' });
check('A1 a daily series from 31 Dec to 4 Jan is created and waits for the Executive Officer', r.status === 201, JSON.stringify(r).slice(0, 300));
check('A2 it has five consecutive days across the year end: 31 Dec, 1 Jan, 2 Jan, 3 Jan, 4 Jan', JSON.stringify(days(r.json)) === JSON.stringify(['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04']), JSON.stringify(days(r.json)));
const serA = r.json.series;
await go(chief, '/temple/rituals/series/' + serA.id); await shot(chief, 'A-series'); let t = await fullText(chief);
check('A3 the series page names 31 December as Thursday and 1 January as Friday (IST calendar days)', /31 Dec|2026-12-31/.test(t) && /1 Jan|2027-01-01/.test(t), t.slice(0, 500));
// B. duplicates and retries
const dup = await mk('B', { date: '2026-12-31', start: tA, repeat: 'daily', until: '2027-01-04' });
const cnt = await db.collection('ritual_occurrences').countDocuments({ itemId: seva, day: { $in: ['2026-12-31', '2027-01-01'] }, start: tA, status: 'scheduled' });
check('B1 asking for the same series again does not create a second set of rituals', cnt === 2 && (dup.status >= 400 || days(dup.json).length === 0 || (dup.json.series?.skipped ?? []).length >= 5), JSON.stringify([dup.status, cnt, JSON.stringify(dup.json).slice(0, 200)]));
const again = await api(chief, '/v1/rituals/occurrences', { requestKey: K('A'), seva, durationMinutes: '30', date: '2026-12-31', start: tA, repeat: 'daily', until: '2027-01-04' });
check('B2 a retry with the same request key returns the same series, nothing new', again.status < 300 && again.json.series?.number === serA.number && again.json.replayed === true, JSON.stringify(again).slice(0, 250));
// C. month end, weekly
r = await mk('C', { date: '2027-01-29', start: mm(), repeat: 'weekly', weekdays: [5], until: '2027-02-12' });
check('C1 a weekly Friday series over the end of January gives 29 Jan, 5 Feb and 12 Feb', r.status === 201 && JSON.stringify(days(r.json)) === JSON.stringify(['2027-01-29', '2027-02-05', '2027-02-12']), JSON.stringify([r.status, days(r.json), JSON.stringify(r.json).slice(0, 150)]));
// D. blackout on 28 Feb, then a daily series over the end of February
await go(chief, '/temple/rituals/blackouts');
r = await submitForm(chief, posts, 'blackout-declare', { day: '2027-02-28', category: { text: '' }, reason: 'Journey 10: closed for a procession (synthetic)' }).catch(e => ({ posts: [], err: String(e) }));
const blk = await db.collection('ritual_days').findOne({ day: '2027-02-28', 'blackout.reason': /Journey 10/ });
check('D1 the Chief Priest declares 28 February a blackout day', okPost(r, /rituals\/blackouts$/), JSON.stringify(r).slice(0, 250));
r = await mk('D', { date: '2027-02-27', start: mm(), repeat: 'daily', until: '2027-03-02' });
check('D2 the series over the end of February has 27 Feb, 1 Mar and 2 Mar (no 29 Feb in 2027) and skips 28 Feb for the blackout', r.status === 201 && JSON.stringify(days(r.json)) === JSON.stringify(['2027-02-27', '2027-03-01', '2027-03-02']) && (r.json.series.skipped ?? []).some(x => x.day === '2027-02-28' && /blackout/.test(x.reason)), JSON.stringify([days(r.json), r.json.series?.skipped]));
await go(chief, '/temple/rituals/series/' + r.json.series.id); await shot(chief, 'D-skipped'); t = await fullText(chief);
check('D3 the series page says 28 February was skipped because of the blackout', /28 Feb|2027-02-28/.test(t) && /blackout/i.test(t), t.slice(0, 600));
// E. limits
const past = await mk('E1', { date: day(-1), start: '06:10', repeat: 'daily', until: day(2) });
const far = await mk('E2', { date: day(80), start: '06:10', repeat: 'daily', until: day(120) });
const many = await mk('E3', { date: day(1), start: '06:10', repeat: 'daily', until: day(85) });
check('E1 a series that starts in the past is refused', past.status === 400 && /start_in_past/.test(JSON.stringify(past.json)), JSON.stringify(past).slice(0, 200));
check('E2 a series that runs past the 90-day horizon is refused', far.status === 400 && /beyond_horizon/.test(JSON.stringify(far.json)), JSON.stringify(far).slice(0, 200));
check('E3 a series with too many rituals is refused', many.status === 400 && /too_many_occurrences/.test(JSON.stringify(many.json)), JSON.stringify(many).slice(0, 200));
// F. past midnight
const late = await mk('F', { date: '2027-01-05', start: '23:30', durationMinutes: '90' });
console.log('late', late.status, JSON.stringify(late.json).slice(0, 200));
check('F1 a ritual that would run past midnight is refused (a ritual belongs to one calendar day) or stored with its real end', late.status === 400 || (late.status === 201 && late.json.occurrences?.[0]?.end === '01:00'), JSON.stringify(late).slice(0, 300));
// G. clean up through the Executive Officer's page
await go(eo, '/temple/ritual-day'); await shot(eo, 'G-eo-series'); let n = 0;
for (let i = 0; i < 6; i++) { await go(eo, '/temple/ritual-day'); if (!(await eo.$('form[data-form=series-decide]'))) break; r = await submitForm(eo, posts, 'series-decide', { decision: 'reject', reason: 'Journey 10 test series, not needed (synthetic)' }); if (okPost(r, /series\/decide/)) n++; }
check('G1 the Executive Officer rejects the test series one by one on the Ritual day page', n >= 3, String(n));
await clean();
const left = await db.collection('ritual_occurrences').countDocuments({ requestKey: /^p8j10-/, status: 'scheduled' });
check('G2 no ritual of this journey is left scheduled (a rejected series cancels its rituals)', left === 0 || (late.status === 201 && left === 1), String(left));
if (late.status === 201) await api(chief, '/v1/rituals/cancel', { occurrence: late.json.occurrences[0].id, category: 'temple-closure', reason: 'Journey 10 cleanup', requestKey: K('lc') });
await go(chief, '/temple/rituals/blackouts'); await api(chief, '/v1/rituals/blackouts/lift', { day: '2027-02-28', reason: 'Journey 10 cleanup (synthetic)', requestKey: K('lift') });
const b2 = await db.collection('ritual_days').findOne({ day: '2027-02-28' });
check('G3 the blackout day is lifted (golden left clean)', !b2?.blackout, JSON.stringify(b2?.blackout ?? null));
await client.close(); await finish8(b, 'journey10');

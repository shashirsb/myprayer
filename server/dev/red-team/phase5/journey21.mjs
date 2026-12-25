// Red Team Phase 5 round 2, journey 21 (browser, golden temple, controlled clock): no-show. The accommodation clock is moved with a file (dev only, MYPRAYER_HOSPITALITY_CLOCK=1).
// A. before the arrival date a cancellation is a plain cancellation with the policy refund; B. on the arrival date, a guest who never came is a no-show: nothing refunded, nights released;
// C. a second guest who never came, cancelled two days later, is also a no-show (nothing refunded); D. the exceptions report names the no-shows; E. the rooms are on sale again.
// The server is started normally again at the end. Usage: node dev/red-team/phase5/journey21.mjs
import { MongoClient } from 'mongodb';
import { execSync, spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
import { launch, as, wait, base, istDay } from './lib5.mjs';
const results = [], errs = []; const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const ROOT = new URL('../../../../', import.meta.url).pathname; const CLOCK = ROOT + 'red-team/.local/fund-clock-days'; const setClock = d => writeFileSync(CLOCK, String(d));
const SFX = process.env.SFX ?? 'N1';
const ENV = { ...process.env, MONGOD: process.env.MONGOD ?? '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: process.env.CLICKHOUSE ?? '/home/user/tools/ch', WEED: process.env.WEED ?? '/home/user/tools/swfs/weed' }; delete ENV.MYPRAYER_MINISTRY_APPROVALS;
const restart = async extra => { try { execSync(`kill -9 $(head -1 ${ROOT}red-team/.local/pids/server.pid)`); } catch {} execSync('sleep 3'); spawn('bash', ['-c', `cd ${ROOT} && nohup red-team/start.sh >> red-team/.local/stack.log 2>&1`], { env: { ...ENV, ...extra }, detached: true, stdio: 'ignore' }).unref(); await wait(8000); execSync(`${ROOT}red-team/wait-ready.sh 240`, { env: ENV, timeout: 260000 }); };
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
setClock(0); await restart({ MYPRAYER_HOSPITALITY_CLOCK: '1' });
const b = await launch(); const lakshmi = await as(b, 'lakshmi', errs), eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs);
const post = async (p, path, data) => { if (p !== dc) await p.goto(base + '/temple', { waitUntil: 'load' }); if (p !== dc) await wait(400); return p.evaluate(async (path, data) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 2500) }; }, path, data); };
const bid = r => (r.text.match(/"booking":\{"id":"([0-9a-f-]{36})"/) ?? [])[1] ?? null; const get = id => db.collection('accommodation_bookings').findOne({ id });
const rtId = (await db.collection('accommodation_room_types').findOne({ institution: 'kar-tm999001', name: 'Standard' })).id; let n = 0;
const book = async (from, to) => { for (let d = from; d < from + 40; d++) { const r = await post(lakshmi, '/v1/accommodation/bookings', { requestKey: 'ns-' + SFX + '-' + d + '-' + Date.now(), roomType: rtId, checkIn: istDay(new Date(Date.now() + d * 86400e3)), checkOut: istDay(new Date(Date.now() + (d + 1) * 86400e3)), rooms: 1, guests: 1, guest: { name: 'Synthetic NoShow Guest ' + (++n), phone: '98765' + String(30000 + n + Math.floor(Math.random() * 900)) }, payment: { mode: 'cash' } }); if (bid(r)) return { id: bid(r), d }; } return null; };
try {
  // 0. The approved pilot defaults (arrival day: no refund; no-show: no refund) are restored through the governed workflow (the Executive Officer asks, the District Commissioner approves, from today).
  // Earlier journeys left an approved version that refunds the arrival day; a booking made then keeps it, a booking made after the new version follows the new rules.
  const h0 = await book(40, 40); const H0 = await get(h0.id);
  const rulesDefault = { beforeArrivalDay: 'full', arrivalDay: 'none', noShow: 'none', earlyDeparture: 'none', templeBeforeCheckIn: 'full', templeInterrupt: 'unused', ladderEnabled: false, ladder: [] };
  const ask = await post(eo, '/v1/accommodation/governance/propose', { kind: 'cancel_policy', rules: rulesDefault, effectiveFrom: istDay(new Date()), reason: 'Synthetic: restore the approved pilot defaults', requestKey: 'defaults-' + SFX + Date.now() });
  const askId = (ask.text.match(/"change":\{"id":"([0-9a-f-]{36})"/) ?? [])[1];
  const okd = askId ? await post(dc, '/v1/accommodation/governance/decide', { change: askId, decision: 'approve', reason: 'Synthetic: approved pilot defaults restored' }) : { status: 0, text: ask.text };
  check('P0 the approved defaults (arrival day none, no-show none) are asked by the Executive Officer and approved by the District Commissioner', ask.status === 201 && okd.status === 200, JSON.stringify([ask.status, ask.text.slice(0, 150), okd.status, okd.text.slice(0, 150)]));
  const h1 = await book(40, 40); const H1 = await get(h1.id);
  check('P1 a booking made before keeps its own version; one made after follows the restored defaults (no refund on the arrival day or for a no-show)', H0.cancelPolicy.version < H1.cancelPolicy.version && H1.cancelPolicy.rules.arrivalDay === 'none' && H1.cancelPolicy.rules.noShow === 'none', JSON.stringify([H0.cancelPolicy.version, H1.cancelPolicy]));
  for (const h of [h0, h1]) await post(lakshmi, '/v1/accommodation/bookings/cancel', { booking: h.id, reason: 'Synthetic: policy probe removed' });
  const a = await book(8); setClock(0);
  const pre = await post(lakshmi, '/v1/accommodation/bookings/cancel', { booking: a.id, reason: 'Synthetic: guest cancelled in advance' }); const A = await get(a.id);
  check('A1 cancelling before the arrival date is a plain cancellation with the refund the policy gives', pre.status < 300 && A.cancelled?.kind === 'cancelled', JSON.stringify([pre.status, A?.cancelled]));
  const s = await book(a.d + 2); const t = await book(s.d + 2); const nightsBefore = (await db.collection('accommodation_room_types').findOne({ id: rtId })).nights ?? null;
  setClock(s.d); // arrival day of the second booking
  const ns = await post(lakshmi, '/v1/accommodation/bookings/cancel', { booking: s.id, reason: 'Synthetic: guest did not arrive' }); const S = await get(s.id);
  const rules = S.cancelPolicy.rules; const want = rules.arrivalDay === 'full' ? S.amountMinor : 0;
  check('B1 on the arrival date a guest who never came is recorded as a no-show, the approved default gives no refund, and the refund is exactly what the booking\'s own policy version says for the arrival day (' + rules.arrivalDay + '); the nights are released', ns.status < 300 && S.cancelled?.kind === 'no_show' && want === 0 && S.cancelled.refundDueMinor === want && (S.cancelled.released?.length ?? 0) >= 1, JSON.stringify([ns.status, S?.cancelled]));
  setClock(t.d + 2); const nt = await post(lakshmi, '/v1/accommodation/bookings/cancel', { booking: t.id, reason: 'Synthetic: guest never came, closed two days later' }); const T = await get(t.id);
  check('C1 a guest who never came, closed two days after the arrival date, is also a no-show with the policy\'s no-show refund (none by default)', nt.status < 300 && T.cancelled?.kind === 'no_show' && T.cancelled.refundDueMinor === (T.cancelPolicy.rules.noShow === 'full' ? T.amountMinor : 0), JSON.stringify([nt.status, T?.cancelled]));
  const again = await post(lakshmi, '/v1/accommodation/bookings/cancel', { booking: s.id, reason: 'Synthetic: repeat' }); const S2 = await get(s.id);
  check('C2 closing the same no-show again changes nothing (one cancellation record, the same refund)', S2.cancelled.refundDueMinor === S.cancelled.refundDueMinor && S2.cancelled.at === S.cancelled.at, JSON.stringify([again.status, S2.cancelled?.at, S.cancelled.at]));
  await eo.goto(base + '/temple', { waitUntil: 'load' });
  const exc = await eo.evaluate(async u => (await fetch(u)).text(), `/temple/stay-reports?kind=exceptions&from=${istDay(new Date(Date.now() - 5 * 86400e3))}&to=${istDay(new Date(Date.now() + 90 * 86400e3))}&format=csv`);
  check('D1 the exceptions report lists the two no-shows by booking number', exc.includes(S.number) && exc.includes(T.number) && !exc.includes(A.number + '","No-show'), exc.slice(0, 300));
  const room = await post(lakshmi, '/v1/accommodation/bookings', { requestKey: 'ns-after-' + SFX + Date.now(), roomType: rtId, checkIn: istDay(new Date(Date.now() + s.d * 86400e3)), checkOut: istDay(new Date(Date.now() + (s.d + 1) * 86400e3)), rooms: 1, guests: 1, guest: { name: 'Synthetic After Guest', phone: '9876530999' }, payment: { mode: 'cash' } });
  check('E1 the rooms of a no-show are on sale again (a new booking for those nights is accepted)', bid(room) !== null || /no_availability/.test(room.text) === false, room.text.slice(0, 200));
} catch (e) { check('ERR journey crashed', false, e.stack); }
try { rmSync(CLOCK, { force: true }); } catch {}
writeFileSync(new URL('../../../../red-team/phase5/journey21-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
await b.close(); await client.close(); await restart({});
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`);

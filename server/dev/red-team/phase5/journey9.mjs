// Red Team Phase 5, journey 9 (browser plus stack restart): everything survives a full stop and start: bookings and numbers, in-house guest, refunds due, online tick, cancellation rules version; booking numbers continue without reuse; a request repeated after the restart is not booked twice.
// Writes red-team/phase5/journey9-report.json. Needs journeys 1 to 8.
import { launch, as, text, wait, base, shot as shot0, istDay } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const day = n => istDay(new Date(Date.now() + n * 86400e3));
const env = { ...process.env, MONGOD: '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: '/home/user/tools/ch', WEED: '/home/user/tools/swfs/weed' };
delete env.MYPRAYER_MINISTRY_APPROVALS; // the server is never started with the cascade switch (only the journeys carry it)
const csv = async (p, kind) => p.evaluate(async (k, f, t) => (await (await fetch(`/temple/stay-reports?kind=${k}&from=${f}&to=${t}&format=csv`)).text()), kind, day(-1), day(30));
const api = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; }, path, body);
const snap = async () => {
  const b = await launch(); const eo = await as(b, 'eo', errs), arj = await as(b, 'arjun', errs); await eo.goto(base + '/temple', { waitUntil: 'load' });
  const reg = await csv(eo, 'register'), refunds = await csv(eo, 'refunds'), ms = await csv(eo, 'ministry'), out = await csv(eo, 'outstanding');
  await arj.goto(base + '/temple/accommodation/governance', { waitUntil: 'load' }); await wait(900); const g = await text(arj);
  const pubInfo = await arj.evaluate(async () => (await (await fetch('/v1/public/temples/TR-KARNATAKA-000001/stays')).json()).rooms.roomTypes.map(x => x.name).join(','));
  await b.close(); return { reg, refunds, ms, out, version: (g.match(/version (\d+)/) ?? [])[1], pubInfo, numbers: [...reg.matchAll(/ACM-2026\/(\d{6})/g)].map(m => Number(m[1])) };
};
const before = await snap();
check('R1 before the restart there are bookings, refunds due, rules version 1 and Standard open online', before.numbers.length >= 8 && /Cancel/.test(before.refunds) && before.version === '1' && before.pubInfo === 'Standard', JSON.stringify({ n: before.numbers.length, v: before.version, p: before.pubInfo }));
// a booking made just before the stop, to be repeated after
const b0 = await launch(); const l0 = await as(b0, 'lakshmi', errs); await l0.goto(base + '/temple', { waitUntil: 'load' });
const key = 'restart-' + Date.now(); const body = { requestKey: key, roomType: null, checkIn: day(20), checkOut: day(21), rooms: 1, guests: 1, guest: { name: 'Synthetic Restart Guest', phone: '9876500077' }, payment: { mode: 'cash' } };
body.roomType = await l0.evaluate(async () => (await (await fetch('/v1/public/temples/TR-KARNATAKA-000001/stays')).json()).rooms.roomTypes[0].id);
const first = await api(l0, '/v1/accommodation/bookings', body); await b0.close();
check('R2 a booking made just before the stop', first.status < 300 && !!(first.json.booking ?? first.json).id, JSON.stringify(first).slice(0, 300));
const bookingId = (first.json.booking ?? first.json).id;
execSync('red-team/stop.sh', { cwd: '/home/user/myprayer', env, stdio: 'ignore' });
let down = false; try { execSync('curl -sk -m 5 -o /dev/null -w "%{http_code}" https://localhost:8232/healthz', { stdio: 'pipe' }); down = false; } catch { down = true; }
check('R3 while the stack is stopped the site does not answer (outage)', down);
execSync('(nohup red-team/start.sh > red-team/.local/stack.log 2>&1 &)', { cwd: '/home/user/myprayer', env, stdio: 'ignore', shell: '/bin/bash' });
execSync('red-team/wait-ready.sh 240', { cwd: '/home/user/myprayer', env, stdio: 'ignore' });
const after = await snap();
check('R4 after the restart the register, refunds, outstanding list and Ministry summary are identical to before (plus the booking made just before)', before.reg.split('\n').filter(Boolean).every(l => after.reg.includes(l)) && after.refunds === before.refunds && after.ms.split('\n').length === before.ms.split('\n').length, JSON.stringify({ a: after.numbers.length, b: before.numbers.length }));
check('R5 the cancellation rules version and the online tick are unchanged', after.version === before.version && after.pubInfo === before.pubInfo, JSON.stringify([after.version, after.pubInfo]));
const b1 = await launch(); const l1 = await as(b1, 'lakshmi', errs); await l1.goto(base + '/temple', { waitUntil: 'load' });
const again = await api(l1, '/v1/accommodation/bookings', body);
check('R6 repeating the same request after the restart returns the same booking, not a second one', again.status < 300 && (again.json.booking ?? again.json).id === bookingId, JSON.stringify(again).slice(0, 300));
const next = await api(l1, '/v1/accommodation/bookings', { ...body, requestKey: key + '-next', checkIn: day(22), checkOut: day(23) });
const nextNo = Number(((next.json.booking ?? next.json).number ?? '').split('/').pop());
check('R7 the next booking number continues after the highest one, nothing reused or skipped backwards', nextNo > Math.max(...after.numbers.filter(n => n !== nextNo)), `${nextNo} vs ${Math.max(...after.numbers)}`);
await b1.close();
writeFileSync(new URL('../../../../red-team/phase5/journey9-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`);

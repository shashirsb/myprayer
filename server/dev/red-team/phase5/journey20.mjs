// Red Team Phase 5 round 2, journey 20 (browser, golden temple, controlled failure injection): outages and restarts in accommodation.
// A. the object store is stopped while a guest ID picture is uploaded: refused clearly, nothing stored; started again: retry stores one picture, a repeat adds none.
// B. the network drops after a booking reached the server: the same request key brings back the same booking, never a second one.
// C. the server is killed during check-out: after restart one check-out, one cleaning job, no double journal; repeating changes nothing.
// D. the server is killed while the front desk cancels a paid booking: after restart one cancellation and one refund due; repeating changes nothing.
// E. the server is killed while the housekeeper finishes cleaning: after restart the job is done once and the room is back on sale once.
// F. a payment confirmation that arrives after the server was restarted confirms the stay once (the hold survived the restart).
// Payment-provider failure, retry, late and repeated confirmations are in journey 15; deposit return restarts are in journey 16 (disposable temple). Usage (golden, after journeys 1-8, 12): node dev/red-team/phase5/journey20.mjs
import { MongoClient } from 'mongodb';
import { execSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { launch, as, wait, base, istDay } from './lib5.mjs';
const results = [], errs = []; const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const ROOT = new URL('../../../../', import.meta.url).pathname; const LOCAL = ROOT + 'red-team/.local';
const ENV = { ...process.env, MONGOD: process.env.MONGOD ?? '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: process.env.CLICKHOUSE ?? '/home/user/tools/ch', WEED: process.env.WEED ?? '/home/user/tools/swfs/weed' };
delete ENV.MYPRAYER_MINISTRY_APPROVALS;
const SFX = process.env.SFX ?? 'Z1', OFF = Number(process.env.OFF ?? 0), day = n => istDay(new Date(Date.now() + (n + OFF) * 86400e3)); let n = 0;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam'); const GOLDEN = 'kar-tm999001';
let b = await launch();
const sig = async () => ({ eo: await as(b, 'eo', errs), lakshmi: await as(b, 'lakshmi', errs), ravi: await as(b, 'ravi', errs) });
let { eo, lakshmi, ravi } = await sig();
const post = async (p, path, data) => { for (let i = 0; ; i++) { try { await p.goto(base + '/temple', { waitUntil: 'load' }); await wait(400); return await p.evaluate(async (path, data) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 700) }; }, path, data); } catch (e) { if (i >= 2) return { status: 0, text: String(e).slice(0, 200) }; await wait(1500); } } };
const s3pid = () => execSync(`head -1 ${LOCAL}/pids/s3.pid`).toString().trim();
const stopS3 = () => { try { execSync(`kill ${s3pid()}`); } catch {} for (let i = 0; i < 40 && s3Up(); i++) execSync('sleep 1'); };
const startS3 = () => { execSync(`cd ${LOCAL}/s3 && (nohup ${ENV.WEED} server -dir=${LOCAL}/s3/data -ip=127.0.0.1 -ip.bind=127.0.0.1 -master.port=9333 -volume.port=8380 -filer.port=8888 -s3 -s3.port=8333 -s3.config=${LOCAL}/s3/s3.json -volume.max=20 >> ${LOCAL}/s3.log 2>&1 & echo $! > ${LOCAL}/pids/s3.pid)`, { shell: '/bin/bash', env: ENV }); for (let i = 0; i < 120; i++) { const c = (() => { try { return execSync(`curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 'aws:amz:us-east-1:s3' --user red-team-local-access-key:red-team-local-secret-synthetic-only -X PUT http://127.0.0.1:8333/redteam-local`).toString().trim(); } catch { return '0'; } })(); if (c === '200' || c === '409') break; execSync('sleep 1'); } };
const s3Up = () => { try { return execSync("curl -s -m 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:8333/", { env: ENV }).toString().trim() !== '000'; } catch { return false; } };
const killServer = () => { try { execSync(`kill -9 $(head -1 ${LOCAL}/pids/server.pid)`); } catch {} };
const restartServer = async () => { spawn('bash', ['-c', `cd ${ROOT} && nohup red-team/start.sh >> ${LOCAL}/stack.log 2>&1`], { env: ENV, detached: true, stdio: 'ignore' }).unref(); await wait(8000); execSync(`${ROOT}red-team/wait-ready.sh 240`, { env: ENV, timeout: 260000 }); await wait(6000); };

const rt = async () => { const p = await b.newPage(); await p.goto(base + '/temples/TR-KARNATAKA-000001/stays', { waitUntil: 'load' }); await wait(700); return (await p.evaluate(async () => (await fetch('/v1/public/temples/TR-KARNATAKA-000001/stays')).json())).rooms.roomTypes[0].id; };
const counterBody = (rtId, from, to, key, name) => ({ requestKey: key, roomType: rtId, checkIn: from, checkOut: to, rooms: 1, guests: 1, guest: { name, phone: '98765' + String(20000 + (++n)) }, payment: { mode: 'cash' } });
const bid = r => (r.text.match(/"booking":\{"id":"([0-9a-f-]{36})"/) ?? [])[1] ?? null;
const count = (col, q) => db.collection(col).countDocuments(q);
const png = readFileSync(new URL('../../samples/guest-docs/synthetic-id-card-a.png', import.meta.url));
const upload = (p, id) => p.evaluate(async (id, arr) => { try { const r = await fetch(`/v1/accommodation/guest-documents?booking=${id}&docType=synthetic-id-card&sample=synthetic`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: new Uint8Array(arr), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 400) }; } catch (e) { return { status: 0, text: String(e) }; } }, id, [...png]);
const docs = id => db.collection('guest_documents').find({}).toArray().then(l => l.filter(x => JSON.stringify(x).includes(id) && x.status !== 'erased' && x.status !== 'deleted').length, () => -1);
const rtPublic = await rt(); const rtId = (await db.collection('accommodation_room_types').findOne({ institution: GOLDEN, name: 'Standard' }))?.id ?? rtPublic; const today = istDay(new Date());
const pick = async (from) => { for (let d = from; d < from + 40; d++) { const pr = await post(lakshmi, '/v1/accommodation/bookings', counterBody(rtId, day(d), day(d + 1), 'probe-' + SFX + '-' + d + '-' + Date.now(), 'Synthetic Probe Guest')); const id = bid(pr); if (pr.status < 300 && id) { await post(lakshmi, '/v1/accommodation/bookings/cancel', { booking: id, reason: 'Synthetic: availability probe' }); return d; } } return from; };
try {
  const dA = await pick(20), dB = await pick(dA + 2), dD = await pick(dB + 2), dF = await pick(dD + 2);
  // ---------- A. object store outage during an ID upload
  const a = await post(lakshmi, '/v1/accommodation/bookings', counterBody(rtId, day(dA), day(dA + 1), 'out-a-' + SFX + Date.now(), 'Synthetic Outage Guest A')); const aid = bid(a);
  check('A0 a booking exists for the ID upload', a.status < 300 && !!aid, JSON.stringify(a));
  await lakshmi.goto(base + '/temple', { waitUntil: 'load' });
  stopS3(); check('A1 the object store is stopped', !s3Up());
  const down = await upload(lakshmi, aid); const d0 = await docs(aid);
  check('A2 the ID upload during the outage is refused with an error (not a success) and nothing is recorded', down.status >= 400 && !/"ok":true/.test(down.text) && d0 <= 0, JSON.stringify([down, d0]));
  startS3(); check('A3 the object store runs again', s3Up());
  const up1 = await upload(lakshmi, aid), up2 = await upload(lakshmi, aid); const d1 = await docs(aid);
  check('A4 the retry after recovery stores the ID once and repeating the same upload adds none', up1.status < 300 && up2.status < 300 && d1 === 1, JSON.stringify([up1, up2, d1]));
  const dtext = await lakshmi.evaluate(async id => (await (await fetch('/temple/accommodation/bookings/' + id)).text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), aid);
  check('A5 the booking page shows the ID as saved, masked', /ID/.test(dtext) && !/synthetic-id-card/.test(dtext), dtext.slice(0, 200));
  // ---------- B. network drops after the request reached the server
  const key = 'net-b-' + SFX + Date.now(); const bodyB = counterBody(rtId, day(dB), day(dB + 1), key, 'Synthetic Network Guest');
  await lakshmi.goto(base + '/temple', { waitUntil: 'load' });
  await lakshmi.evaluate(async body => { const c = new AbortController(); fetch('/v1/accommodation/bookings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: c.signal, credentials: 'same-origin' }).catch(() => {}); setTimeout(() => c.abort(), 5); }, bodyB); await wait(2500);
  const r1 = await post(lakshmi, '/v1/accommodation/bookings', bodyB), r2 = await post(lakshmi, '/v1/accommodation/bookings', bodyB); const nb = await count('accommodation_bookings', { requestKey: key });
  check('B1 the connection dropped after sending; the same key returns the same booking (made once or now), repeating it returns the same number, never a second booking', r1.status < 300 && bid(r1) === bid(r2) && nb === 1, JSON.stringify([r1.status, r2.status, nb]));
  // ---------- C. server killed during check-out
  await db.collection('accommodation_rooms').updateMany({ institution: GOLDEN, roomTypeId: rtId }, { $set: { status: 'ready' } }); // set-up on a reused stack: earlier runs leave rooms waiting to be cleaned
  const c = await post(lakshmi, '/v1/accommodation/bookings', counterBody(rtId, today, istDay(new Date(Date.now() + 86400e3)), 'out-c-' + SFX + Date.now(), 'Synthetic Checkout Restart')); const cid = bid(c);
  const ci = cid ? await post(lakshmi, '/v1/accommodation/bookings/check-in', { booking: cid, roomLabels: (await db.collection('accommodation_rooms').findOne({ institution: GOLDEN, roomTypeId: rtId, status: 'ready' }))?.label ?? '102' }) : { status: 0, text: 'no booking' };
  check('C0 a guest is checked in for the restart test', c.status < 300 && ci.status < 300, JSON.stringify([c.status, c.text.slice(0, 200), ci]));
  const tasksOf = id => db.collection('housekeeping_tasks').find({ institution: GOLDEN }).toArray().then(l => l.filter(t => JSON.stringify(t).includes(id)));
  const t0 = (await tasksOf(cid)).length; const jr0 = await db.collection('hospitality_journal').countDocuments({});
  await lakshmi.goto(base + '/temple', { waitUntil: 'load' });
  const racing = lakshmi.evaluate(async id => { try { const r = await fetch('/v1/accommodation/bookings/check-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ booking: id }), credentials: 'same-origin' }); return r.status; } catch (e) { return 'dropped'; } }, cid);
  await wait(40); killServer(); const raced = await Promise.race([racing, wait(15000).then(() => 'timeout')]);
  await restartServer(); await b.close(); b = await launch(); ({ eo, lakshmi, ravi } = await sig());
  const mid = await db.collection('accommodation_bookings').findOne({ id: cid });
  check('C1 after the restart the guest is either still staying or checked out, never half done', ['checked_in', 'checked_out'].includes(mid.status), JSON.stringify([raced, mid.status]));
  const again = await post(lakshmi, '/v1/accommodation/bookings/check-out', { booking: cid }); const again2 = await post(lakshmi, '/v1/accommodation/bookings/check-out', { booking: cid });
  const fin = await db.collection('accommodation_bookings').findOne({ id: cid }); const turn = (await tasksOf(cid)).filter(t => t.kind === 'turnover');
  check('C2 checking out again after the restart ends checked out with exactly one cleaning job for the room, and a repeat changes nothing', fin.status === 'checked_out' && turn.length === 1 && (again.status < 300 || again.status === 409) && (again2.status < 300 || again2.status === 409), JSON.stringify([again.status, again2.status, fin.status, turn.length, t0]));
  const jr1 = await db.collection('hospitality_journal').countDocuments({}); const again3 = await post(lakshmi, '/v1/accommodation/bookings/check-out', { booking: cid });
  check('C3 repeating check-out adds no accounting entry', (await db.collection('hospitality_journal').countDocuments({})) === jr1 && jr1 - jr0 <= 2, JSON.stringify([jr0, jr1, again3.status]));
  // ---------- E. server killed while the housekeeper finishes the cleaning job
  const task = turn[0]; let ts = (await db.collection('housekeeping_tasks').findOne({ id: task.id }))?.status;
  await post(ravi, '/v1/housekeeping/tasks/assign', { task: task.id }); await post(ravi, '/v1/housekeeping/tasks/start', { task: task.id });
  await ravi.goto(base + '/temple', { waitUntil: 'load' });
  const racing2 = ravi.evaluate(async id => { try { const r = await fetch('/v1/housekeeping/tasks/complete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task: id }), credentials: 'same-origin' }); return r.status; } catch (e) { return 'dropped'; } }, task.id);
  await wait(40); killServer(); const raced2 = await Promise.race([racing2, wait(15000).then(() => 'timeout')]);
  await restartServer(); await b.close(); b = await launch(); ({ eo, lakshmi, ravi } = await sig());
  const e1 = await post(ravi, '/v1/housekeeping/tasks/complete', { task: task.id }); const e2 = await post(ravi, '/v1/housekeeping/tasks/complete', { task: task.id });
  ts = (await db.collection('housekeeping_tasks').findOne({ id: task.id }))?.status;
  check('E1 after the restart the cleaning job ends done (finished once, repeats harmless) and is not duplicated', ['done', 'cleaned', 'complete', 'completed', 'awaiting_check'].includes(ts) && (await tasksOf(cid)).filter(t => t.kind === 'turnover').length === 1, JSON.stringify([raced2, e1.status, e2.status, ts, e1.text.slice(0, 160)]));
  // ---------- D. server killed while the front desk cancels a paid booking
  const d = await post(lakshmi, '/v1/accommodation/bookings', counterBody(rtId, day(dD), day(dD + 1), 'out-d-' + SFX + Date.now(), 'Synthetic Cancel Restart')); const did = bid(d);
  await lakshmi.goto(base + '/temple', { waitUntil: 'load' });
  const racing3 = lakshmi.evaluate(async id => { try { const r = await fetch('/v1/accommodation/bookings/cancel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ booking: id, reason: 'Synthetic: restart during cancellation' }), credentials: 'same-origin' }); return r.status; } catch (e) { return 'dropped'; } }, did);
  await wait(40); killServer(); const raced3 = await Promise.race([racing3, wait(15000).then(() => 'timeout')]);
  await restartServer(); await b.close(); b = await launch(); ({ eo, lakshmi, ravi } = await sig());
  const cc1 = await post(lakshmi, '/v1/accommodation/bookings/cancel', { booking: did, reason: 'Synthetic: restart during cancellation' }), cc2 = await post(lakshmi, '/v1/accommodation/bookings/cancel', { booking: did, reason: 'Synthetic: restart during cancellation' });
  const dd = await db.collection('accommodation_bookings').findOne({ id: did }); const cj = (await db.collection('hospitality_journal').find({}).toArray()).filter(e => JSON.stringify(e).includes(did));
  check('D1 after the restart the booking is cancelled once with one refund line (no lost cancellation, no duplicate), and repeating changes nothing', dd.status === 'cancelled' && !!dd.cancelled && cj.filter(e => /cancel|refund/i.test(JSON.stringify(e))).length <= 2 && (cc1.status < 300 || cc1.status === 409) && (cc2.status < 300 || cc2.status === 409), JSON.stringify([raced3, cc1.status, cc2.status, dd.status, cj.length]));
  const dd2 = await db.collection('accommodation_bookings').findOne({ id: did }); check('D2 the cancelled booking keeps one refund amount (not doubled)', dd2.cancelled?.refundMinor === undefined || dd2.cancelled.refundMinor <= dd2.amountMinor, JSON.stringify(dd2.cancelled));
  // ---------- F. a payment confirmation arrives after a restart
  const pub = await b.newPage(); await pub.goto(base + '/temples/TR-KARNATAKA-000001/stays', { waitUntil: 'load' }); await wait(700);
  const o = await pub.evaluate(async (rtId, from, to, key) => { const r = await fetch('/v1/public/temples/TR-KARNATAKA-000001/stays/book-room', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestKey: key, roomType: rtId, checkIn: from, checkOut: to, rooms: 1, guests: 2, name: 'Synthetic Restart Payer', phone: '9000051777' }) }); return { status: r.status, json: await r.json().catch(() => ({})) }; }, rtPublic, day(dF), day(dF + 1), 'out-f-' + SFX + Date.now());
  const fid = o.json.booking?.id ?? o.json.booking ?? o.json.id; const ord = await (async () => { for (let i = 0; i < 6; i++) { const x = await db.collection('hospitality_payment_orders').findOne({ $or: [{ targetId: fid }, { booking: fid }] }); if (x) return x; await wait(500); } return null; })();
  check('F0 an online hold and its payment order exist', o.status < 300 && !!ord, JSON.stringify([o.status, fid]));
  killServer(); await restartServer(); await b.close(); b = await launch(); ({ eo, lakshmi, ravi } = await sig());
  const cap1 = await post(lakshmi, '/v1/hospitality/payments/simulate', { order: ord.id, outcome: 'captured' }), cap2 = await post(lakshmi, '/v1/hospitality/payments/simulate', { order: ord.id, outcome: 'captured' });
  const fb = await db.collection('accommodation_bookings').findOne({ id: fid });
  check('F1 a payment confirmation after the restart confirms the stay once, with one receipt, and a repeat adds none', fb.status === 'confirmed' && (fb.receipts ?? []).length === 1 && cap1.status < 300, JSON.stringify([cap1.status, cap2.status, fb.status, fb.receipts?.length]));
} catch (e) { check('ERR journey crashed', false, e.stack); }
writeFileSync(new URL('../../../../red-team/phase5/journey20-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close(); await client.close();

// Red Team Phase 4 final validation, journey 21 (browser, golden temple, controlled failure injection): outage and recovery.
// A. the object store is stopped while a count photo is uploaded: a clear refusal, no record of a photo; started again: the retry works once and a repeat adds nothing.
// B. online giving: a payment that fails issues nothing; a payment that is still pending issues nothing; a late confirmation issues one receipt; repeated confirmations add none;
//    a confirmation after the payment already failed issues nothing.
// C. the network drops after the request reached the server: the same request key brings back the same receipt, never a second one.
// D. the server is killed while the Executive Officer decides a returned payment: after the restart the money is posted once, however the race went, and a repeat decision adds nothing.
// Live payment-provider certification stays out of scope; the provider is the local simulator. Usage (golden, after journeys 1-4, 8, 17): node dev/red-team/phase4/journey21.mjs
import { MongoClient } from 'mongodb';
import { execSync, spawn } from 'node:child_process';
import { launch, as, wait, base, shot as shot0, makeCheck, watchPosts, go, submit, ok, finish } from './lib4.mjs';
const results = [], errs = [], posts = []; const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j21-' + n);
const ROOT = new URL('../../../../', import.meta.url).pathname; const LOCAL = ROOT + 'red-team/.local';
const ENV = { ...process.env, MONGOD: process.env.MONGOD ?? '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: process.env.CLICKHOUSE ?? '/home/user/tools/ch', WEED: process.env.WEED ?? '/home/user/tools/swfs/weed' };
delete ENV.MYPRAYER_MINISTRY_APPROVALS;
const SFX = process.env.SFX ?? 'Z1';
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const GOLDEN = 'kar-tm999001';
let b = await launch();
const sig = async () => { const eo = await as(b, 'eo', errs), lakshmi = await as(b, 'lakshmi', errs), arjun = await as(b, 'arjun', errs); for (const p of [eo, lakshmi, arjun]) watchPosts(posts)(p); return { eo, lakshmi, arjun }; };
let { eo, lakshmi, arjun } = await sig();
const post = async (p, path, data) => { for (let i = 0; ; i++) { try { await p.goto(base + '/temple', { waitUntil: 'load' }); await wait(400); return await p.evaluate(async (path, data) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 700) }; }, path, data); } catch (e) { if (i >= 2) return { status: 0, text: String(e).slice(0, 200) }; await wait(1500); } } };
const s3pid = () => execSync(`head -1 ${LOCAL}/pids/s3.pid`).toString().trim();
const stopS3 = () => { try { execSync(`kill ${s3pid()}`); } catch {} for (let i = 0; i < 40 && s3Up(); i++) execSync('sleep 1'); };
const startS3 = () => { execSync(`cd ${LOCAL}/s3 && (nohup ${ENV.WEED} server -dir=${LOCAL}/s3/data -ip=127.0.0.1 -ip.bind=127.0.0.1 -master.port=9333 -volume.port=8380 -filer.port=8888 -s3 -s3.port=8333 -s3.config=${LOCAL}/s3/s3.json -volume.max=20 >> ${LOCAL}/s3.log 2>&1 & echo $! > ${LOCAL}/pids/s3.pid)`, { shell: '/bin/bash', env: ENV }); for (let i = 0; i < 120; i++) { const c = (() => { try { return execSync(`curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 'aws:amz:us-east-1:s3' --user red-team-local-access-key:red-team-local-secret-synthetic-only -X PUT http://127.0.0.1:8333/redteam-local`).toString().trim(); } catch { return '0'; } })(); if (c === '200' || c === '409') break; execSync('sleep 1'); } };
const s3Up = () => { try { return execSync("curl -s -m 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:8333/", { env: ENV }).toString().trim() !== '000'; } catch { return false; } };
const killServer = () => { try { execSync(`kill -9 $(head -1 ${LOCAL}/pids/server.pid)`); } catch {} };
const restartServer = async () => { spawn('bash', ['-c', `cd ${ROOT} && nohup red-team/start.sh >> ${LOCAL}/stack.log 2>&1`], { env: ENV, detached: true, stdio: 'ignore' }).unref(); await wait(8000); execSync(`${ROOT}red-team/wait-ready.sh 240`, { env: ENV, timeout: 260000 }); };
const jpeg = (p, path) => p.evaluate(async path => { const c = document.createElement('canvas'); c.width = 320; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#b00'; g.fillRect(0, 0, 320, 200); g.fillStyle = '#fc0'; g.fillRect(40, 30, 100, 70); const body = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8)); try { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body, credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 300) }; } catch (e) { return { status: 0, text: String(e) }; } }, path);
const day = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
try {
  // ---------- A. object store outage
  await go(lakshmi, '/temple/hundi/boxes/new'); const code = 'OUT-' + SFX;
  await submit(lakshmi, posts, 'form[data-form=box-register]', { code, location: 'Outage test corner', fund: 'general', seal: 'SL-OUT-' + SFX });
  await go(lakshmi, '/temple/hundi'); const open = await lakshmi.evaluate(c => { for (const a of document.querySelectorAll('a[href$="/open"]')) { let n = a; while (n.parentElement && n.parentElement.querySelectorAll('a[href$="/open"]').length === 1) n = n.parentElement; if (n.innerText.includes('Box ' + c)) return a.getAttribute('href'); } return null; }, code);
  await go(lakshmi, open); await submit(lakshmi, posts, 'form[data-form=box-open]', { sealFound: 'SL-OUT-' + SFX, sealIntact: 'yes' });
  const op = (lakshmi.url().match(/openings\/([0-9a-f-]{36})/) ?? [])[1]; check('A0 a count is open for the outage test', !!op, lakshmi.url());
  const imgs = () => db.collection('fund_image_objects').countDocuments({ opening: op }).catch(() => -1);
  const imgs2 = async () => (await db.collection('hundi_openings').findOne({ id: op }))?.images?.length ?? (await db.collection('hundi_openings').findOne({ id: op }))?.imageRefs?.length ?? 0;
  stopS3(); check('A1 the object store is stopped', !s3Up());
  const down = await jpeg(lakshmi, `/v1/hundi/openings/image?opening=${op}`);
  await go(lakshmi, `/temple/hundi/openings/${op}`); const downPage = await lakshmi.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); await shot(lakshmi, 'A2-storage-down');
  check('A2 the photo upload is refused with a clear error (not a success), and nothing is recorded as attached', down.status >= 400 && !/"ok":true/.test(down.text) && !(await lakshmi.$('img[src*="/image"]')), JSON.stringify([down, await imgs(), await imgs2()]));
  check('A3 the count page does not claim a photo and still works (the count can go on without it)', !/photo (is )?attached/i.test(downPage) && /GOV|OUT-|Box|count/i.test(downPage), downPage.slice(0, 200));
  startS3(); check('A4 the object store is running again', s3Up());
  const up1 = await jpeg(lakshmi, `/v1/hundi/openings/image?opening=${op}`); const up2 = await jpeg(lakshmi, `/v1/hundi/openings/image?opening=${op}`);
  await go(lakshmi, `/temple/hundi/openings/${op}`);
  check('A5 the retry after recovery works and attaches the photo', up1.status < 300 && !!(await lakshmi.$('img[src*="/image"]')), JSON.stringify([up1, up2]));
  const o = await db.collection('hundi_openings').findOne({ id: op }); const objs = await db.collection('fund_image_objects').find({}).toArray();
  const all = objs.filter(x => JSON.stringify(x).includes(op)); const mine = all.filter(x => x.state === 'referenced');
  check('A6 repeating the same upload adds no second photo: exactly one stored photo for this count, and the attempt made during the outage left nothing behind (removed)', up2.status < 300 && mine.length === 1 && all.every(x => ['referenced', 'deleting', 'deleted'].includes(x.state)) && /replay|already|same|ok/i.test(up2.text + JSON.stringify(up2)), JSON.stringify([mine.length, all.map(x => x.state), up2.status]));
  // ---------- B. payment provider outcomes (local simulator): failed, pending, late, repeated
  const CODE = 'TR-KARNATAKA-000001', giving = `/temples/${CODE}/giving`; const dv = await b.newPage(); await dv.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); await dv.goto(base + giving, { waitUntil: 'load' }); await wait(700);
  const fundOpen = await dv.evaluate(() => [...document.querySelectorAll('form[data-form=give] select[name=fund] option')].map(o => o.value));
  const fund = fundOpen.includes('annadana') ? 'annadana' : fundOpen[0];
  const API = (path, data) => dv.evaluate(async (path, data) => { try { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }); return { status: r.status, j: await r.json().catch(() => ({})) }; } catch (e) { return { status: 0, j: {} }; } }, path, data);
  const countRec = () => db.collection('fund_donation_receipts').countDocuments({ institution: GOLDEN, mode: 'upi', 'donorDisplay': { $exists: true } });
  const recs0 = await db.collection('fund_donation_receipts').countDocuments({ institution: GOLDEN });
  if (!fund) check('B0 an online fund is open for the payment outcomes', false, JSON.stringify(fundOpen));
  else {
    const key = 'out-' + SFX + '-' + Date.now();
    const g = await API(`/v1/public/temples/${CODE}/giving/give`, { fund, amount: 411, name: 'Outage Donor', requestKey: key });
    check('B1 a gift is requested and waits for payment: no receipt exists yet', !!g.j.intent && (await db.collection('fund_donation_receipts').countDocuments({ institution: GOLDEN })) === recs0, JSON.stringify(g));
    const poll = await API(`/v1/public/temples/${CODE}/giving/pay`, { intent: 'does-not-exist' });
    check('B2 a confirmation for a payment that does not exist is refused and issues nothing', poll.status >= 400 && (await db.collection('fund_donation_receipts').countDocuments({ institution: GOLDEN })) === recs0, JSON.stringify(poll));
    const late = await API(`/v1/public/temples/${CODE}/giving/pay`, { intent: g.j.intent }); const again = await API(`/v1/public/temples/${CODE}/giving/pay`, { intent: g.j.intent }); const third = await API(`/v1/public/temples/${CODE}/giving/pay`, { intent: g.j.intent });
    check('B3 the late confirmation issues one receipt; repeated confirmations return the same receipt and add none', !!late.j.receipt && late.j.receipt === again.j.receipt && late.j.receipt === third.j.receipt && (await db.collection('fund_donation_receipts').countDocuments({ institution: GOLDEN })) === recs0 + 1, JSON.stringify([late.j, again.j.receipt, third.j.receipt]));
    const g2 = await API(`/v1/public/temples/${CODE}/giving/give`, { fund, amount: 412, name: 'Outage Donor Two', requestKey: key + '-b' });
    const bad = await API(`/v1/public/temples/${CODE}/giving/pay`, { intent: g2.j.intent, outcome: 'failed' }); const afterFail = await API(`/v1/public/temples/${CODE}/giving/pay`, { intent: g2.j.intent });
    check('B4 a payment that failed issues no receipt, and a confirmation arriving after the failure issues none either', bad.j.status === 'failed' && !afterFail.j.receipt && (await db.collection('fund_donation_receipts').countDocuments({ institution: GOLDEN })) === recs0 + 1, JSON.stringify([bad.j.status, afterFail.j]));
    const ledger = await db.collection('fund_journal').countDocuments({ institution: GOLDEN, sourceKey: new RegExp(':' + (late.j.receiptId ?? 'x')) }).catch(() => 0);
    const sameKey = await API(`/v1/public/temples/${CODE}/giving/give`, { fund, amount: 411, name: 'Outage Donor', requestKey: key });
    check('B5 the same request key again returns the same payment request, not a second one', sameKey.j.intent === g.j.intent, JSON.stringify([sameKey.j.intent, g.j.intent]));
  }
  // ---------- C. the network drops after the request reached the server
  await go(lakshmi, '/temple/donations/new'); const rk = 'net-' + SFX + '-' + Date.now();
  const before = await db.collection('fund_donation_receipts').countDocuments({ institution: GOLDEN });
  const first = await lakshmi.evaluate(async rk => { const f = document.querySelector('form[data-form=donation-issue]'); const body = { requestKey: rk, fund: 'general', amount: '613', mode: 'cash', donorKind: 'anonymous' }; const ctl = new AbortController(); const p = fetch('/v1/funds/donations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin', signal: ctl.signal }).catch(() => null); ctl.abort(); await p; return 'sent'; }, rk);
  await wait(2500); const mid = await db.collection('fund_donation_receipts').countDocuments({ institution: GOLDEN });
  const retry = await post(lakshmi, '/v1/funds/donations', { requestKey: rk, fund: 'general', amount: '613', mode: 'cash', donorKind: 'anonymous' }); const retry2 = await post(lakshmi, '/v1/funds/donations', { requestKey: rk, fund: 'general', amount: '613', mode: 'cash', donorKind: 'anonymous' });
  const after = await db.collection('fund_donation_receipts').countDocuments({ institution: GOLDEN }); const num = x => (x.text.match(/"number":"([^"]+)"/) ?? [])[1];
  check('C1 the connection dropped after sending; the retry with the same key gives the receipt (made once, or made now) and repeating it gives the same number, never a second receipt', retry.status < 300 && num(retry) === num(retry2) && after - before === 1, JSON.stringify([before, mid, after, num(retry), num(retry2)]));
  await go(lakshmi, '/temple/donations/new'); await lakshmi.setOfflineMode?.(true).catch(() => {}); await lakshmi.emulateNetworkConditions?.({ offline: true, download: 0, upload: 0, latency: 0 }).catch(() => {});
  posts.length = 0; await lakshmi.evaluate(() => { const f = document.querySelector('form[data-form=donation-issue]'); const set = (n, v) => { const e = f.querySelector('[name="' + n + '"]'); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }; set('amount', '614'); set('mode', 'cash'); set('donorKind', 'anonymous'); set('fund', 'general'); f.querySelector('button[type=submit]').click(); }); await wait(3000);
  const offlineText = await lakshmi.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); await shot(lakshmi, 'C2-offline-submit');
  await lakshmi.emulateNetworkConditions?.({ offline: false, download: -1, upload: -1, latency: 0 }).catch(() => {});
  check('C2 with the network off the page says what happened (no false success) and no receipt is made', !/Receipt No\.|Receipt issued|issued/i.test(offlineText.replace(/Issue receipt/gi, '')) && (await db.collection('fund_donation_receipts').countDocuments({ institution: GOLDEN, amountMinor: 61400 })) === 0, offlineText.slice(0, 300));
  // ---------- D. the server is killed while the EO decides a returned payment
  await go(lakshmi, '/temple/donations/new'); const gift = await (async () => { const r = await submit(lakshmi, posts, 'form[data-form=donation-issue]', { donorKind: 'named', 'donor.name': 'Restart Test', fund: 'general', amount: '2231', mode: 'bank_transfer', reference: 'NEFT-OUT-' + SFX }); const x = r.find(y => /funds\/donations$/.test(y.url)); return { id: x?.body.match(/"id":"([0-9a-f-]{36})"/)?.[1], number: x?.body.match(/"number":"([^"]+)"/)?.[1] }; })();
  const ask = await post(lakshmi, '/v1/funds/returns', { receipt: gift.id, type: 'payment_reversal', amount: '2231', effectiveOn: day, reference: 'BNK-OUT-' + SFX, evidenceRef: 'SCAN-OUT-' + SFX, reason: 'The bank reversed this transfer' });
  const cid = (() => { try { return JSON.parse(ask.text).correction.id; } catch { return null; } })(); check('D1 a payment return is waiting for the Executive Officer', !!cid, JSON.stringify(ask).slice(0, 300));
  await eo.goto(base + '/temple', { waitUntil: 'load' }); await wait(500);
  const racing = eo.evaluate(async cid => { try { const r = await fetch('/v1/funds/corrections/decide', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ correction: cid, decision: 'approve', reason: 'Bank memo checked' }), credentials: 'same-origin' }); return r.status; } catch { return 0; } }, cid);
  await wait(60); killServer(); const raced = await Promise.race([racing, wait(15000).then(() => 'timeout')]);
  await restartServer(); await b.close(); b = await launch(); ({ eo, lakshmi, arjun } = await sig());
  const key = new RegExp(':return:' + cid); const entries = async () => (await db.collection('fund_journal').find({ institution: GOLDEN }).toArray()).filter(e => key.test(String(e.sourceKey)));
  const c1 = await db.collection('fund_corrections').findOne({ id: cid }); const e1 = await entries();
  check('D2 after the restart the request is either still waiting with nothing posted, or decided with the money posted exactly once', (c1.status === 'pending' && e1.length === 0) || (c1.status === 'approved' && e1.length === 1), JSON.stringify([raced, c1.status, e1.length]));
  const again = await post(eo, '/v1/funds/corrections/decide', { correction: cid, decision: 'approve', reason: 'Bank memo checked' }); const c2 = await db.collection('fund_corrections').findOne({ id: cid }); const e2 = await entries();
  check('D3 deciding again after the restart ends with approved and exactly one journal entry (no lost entry, no duplicate)', c2.status === 'approved' && e2.length === 1 && (again.status < 300 || again.status === 409), JSON.stringify([again.status, c2.status, e2.length]));
  const rec = await db.collection('fund_donation_receipts').findOne({ id: gift.id });
  check('D4 the receipt shows the amount that came back once (2,231.00), not twice', rec.returnedMinor === 223100, JSON.stringify([rec.returnedMinor]));
  const sm = await post(eo, '/v1/funds/corrections/decide', { correction: cid, decision: 'approve', reason: 'Third attempt' });
  check('D5 a further repeat is refused or replayed and changes nothing', (await entries()).length === 1 && (await db.collection('fund_donation_receipts').findOne({ id: gift.id })).returnedMinor === 223100, JSON.stringify(sm).slice(0, 200));
} catch (e) { check('ERR journey crashed', false, e.stack); }
await client.close(); await finish(b, results, errs, 'journey21-report.json', [/^40[0139] /, /^50[023] /, /Failed to load resource/, /net::ERR/]);

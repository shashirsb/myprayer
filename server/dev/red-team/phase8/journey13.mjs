// Red Team Phase 8, journey 13 (browser, golden temple): the server is killed hard (no clean shutdown) in the middle of two things, and what was recorded must still be there and must not be done twice. (1) Ritual material: the
// storekeeper has issued rice to the priest; the server dies; after the restart the same issue request is repeated (as a retrying browser would) and moves nothing more, and the priest, the storekeeper and the
// Chief Priest finish the lifecycle to a closed, reconciled request. (2) An online booking waits for payment; the server dies; after the restart the devotee pays once and gets one ticket; the ritual is then cancelled
// and the refund goes through its approvals. The stack is back and answering at the end (the replay checks it before the next journey).
import { execSync, spawn } from 'node:child_process';
import { launch, as, newPage, wait, mkCheck, go, watch, errs, finish8, day, api, base, shot as shot0, fullText, submitForm, okPost } from './lib8.mjs';
import { MongoClient } from 'mongodb';
const check = mkCheck('p8j13'); const shot = (p, n) => shot0(p, 'p8j13-' + n);
const ROOT = new URL('../../../../', import.meta.url).pathname;
const posts = []; const b = await launch();
const chief = await as(b, 'chief', errs), arch = await as(b, 'archaka', errs), keeper = await as(b, 'sunita', errs), eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs);
for (const p of [chief, arch, keeper, eo]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p8j13-${sfx}-${n}-0001`;
const CODE = 'TR-KARNATAKA-000001';
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const item = await db.collection('ticketing_items').findOne({ institution: 'kar-tm999001', name: 'Abhisheka' }); const seva = item.id;
const rice = await db.collection('stores_lots').findOne({ institution: 'kar-tm999001', supplierLot: 'P7-RICE-1' });
const must = (r, w) => { if (r.status >= 300) throw new Error(`${w}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json; };
const alive = async () => { try { return /ok/.test(execSync(`curl -sk -m 4 ${base}/healthz`).toString()); } catch { return false; } };
const crash = async () => { try { execSync(`kill -9 $(head -1 ${ROOT}red-team/.local/pids/server.pid)`); } catch {} await wait(3000);
  const env = { ...process.env, MONGOD: process.env.MONGOD ?? '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: process.env.CLICKHOUSE ?? '/home/user/tools/ch', WEED: process.env.WEED ?? '/home/user/tools/swfs/weed' }; delete env.MYPRAYER_MINISTRY_APPROVALS;
  spawn('bash', ['-c', `cd ${ROOT} && nohup red-team/start.sh >> red-team/.local/stack.log 2>&1`], { env, detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 80; i++) { await wait(3000); if (await alive()) { await wait(2500); return true; } } return false; };
for (const o of await db.collection('ritual_occurrences').find({ requestKey: /^p8j13-/, status: 'scheduled' }).toArray()) await api(chief, '/v1/rituals/cancel', { occurrence: o.id, category: 'temple-closure', reason: 'Journey 13 leftover', requestKey: 'p8j13-lo-' + o.id.slice(0, 8) + '-0001' });
await go(chief, '/temple/ritual-operations'); await submitForm(chief, posts, 'material-set', { seva: { text: 'Abhisheka' }, ingredient: { text: 'Rice' }, perPerformance: '1000' });
const d1 = day(35 + Math.floor(Math.random() * 20)), hh = String(7 + Math.floor(Math.random() * 3)).padStart(2, '0') + ':' + String(5 * Math.floor(Math.random() * 12)).padStart(2, '0');
const o1 = must(await api(chief, '/v1/rituals/occurrences', { requestKey: K('o1'), seva, date: d1, start: hh, durationMinutes: '45' }), 'plan').occurrences[0];
must(await api(chief, '/v1/rituals/assign', { occurrence: o1.id, priest: 'syn-narasimha-joshi', requestKey: K('a1') }), 'assign');
must(await api(chief, '/v1/rituals/bookings/open', { occurrence: o1.id, capacity: '3', requestKey: K('open') }), 'open');
const onHand0 = (await db.collection('stores_lots').findOne({ id: rice.id })).onHand;
// A. material, with a crash after the issue
const mr = must(await api(chief, '/v1/rituals/materials/plan', { occurrence: o1.id, requestKey: K('mp') }), 'mr').request;
must(await api(keeper, '/v1/rituals/materials/reserve', { materialRequest: mr.id }), 'reserve');
const issueBody = { materialRequest: mr.id, line: '1', storesLot: rice.id, quantity: '1000', requestKey: K('iss') };
const i1 = must(await api(keeper, '/v1/rituals/materials/issue', issueBody), 'issue');
check('A1 the storekeeper issues 1,000 g of rice to the priest', i1.issue?.quantity === 1000 && (await db.collection('stores_lots').findOne({ id: rice.id })).onHand === onHand0 - 1000, JSON.stringify(i1).slice(0, 200));
// B. an online booking waits for payment at the same time
const PAGE = `${base}/temples/${CODE}/tickets?date=${d1}`;
const slot = (await db.collection('ticketing_slots').findOne({ occurrenceId: o1.id })).id;
const ph = await newPage(b, errs); await ph.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } });
const tap = async sel => { await ph.$eval(sel, e => e.scrollIntoView({ block: 'center' })); await ph.tap(sel); };
const typeIn = async (sel, v) => { await ph.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.focus(); e.value = ''; }); await ph.type(sel, v); };
await ph.goto(PAGE, { waitUntil: 'load' }); await wait(900); await tap(`input[name=slot][value="${slot}"]`); await typeIn('#book [name=paid]', '1'); await typeIn('#book [name=phone]', '9000013001'); await tap('#book button[type=submit]'); await wait(2500);
const booking = ((await ph.evaluate(() => document.body.innerText)).match(/(TR-KARNATAKA-000001\/WEB\/\d+)/) ?? [])[1];
check('B1 a devotee books one place online and the booking waits for payment', !!booking, booking);
// C. the crash
const up = await crash();
check('C1 the server was killed without a clean shutdown and came back', up);
// D. after the restart
const lotNow = (await db.collection('stores_lots').findOne({ id: rice.id })).onHand;
const chief2 = await as(b, 'chief', errs), keeper2 = await as(b, 'sunita', errs), arch2 = await as(b, 'archaka', errs), eo2 = await as(b, 'eo', errs); for (const p of [chief2, arch2, keeper2, eo2]) watch(p, posts);
let again = await api(keeper2, '/v1/rituals/materials/issue', issueBody), tries = 1;
while (again.status === 503 && tries < 6) { await wait(4000); again = await api(keeper2, '/v1/rituals/materials/issue', issueBody); tries++; }  // right after a hard restart the first answers may be 503 (service starting); a retrying client then gets the repeat answer
check('D1 repeating the same issue request after the restart is answered as a repeat and moves no more rice', again.status === 200 && again.json.replayed === true && (await db.collection('stores_lots').findOne({ id: rice.id })).onHand === lotNow && lotNow === onHand0 - 1000, JSON.stringify([tries, again]).slice(0, 250));
await go(keeper2, '/temple/ritual-materials/' + o1.id); const t = await fullText(keeper2);
check('D2 the materials page after the restart still shows the issue and who must confirm it', /Issued to the priest|partly|Waiting for the priest/i.test(t), t.slice(0, 300));
const iss = await db.collection('stores_issues').findOne({ occurrenceId: o1.id });
must(await api(arch2, '/v1/rituals/materials/acknowledge', { issue: iss.id, receivedQty: '1000' }), 'ack');
must(await api(arch2, '/v1/rituals/materials/consume', { materialRequest: mr.id, line: '1', quantity: '900', requestKey: K('cons') }), 'consume');
must(await api(arch2, '/v1/rituals/materials/waste', { materialRequest: mr.id, line: '1', quantity: '100', reason: 'Spilled at the shrine (synthetic)', requestKey: K('wst') }), 'waste');
const closeR = await api(chief2, '/v1/rituals/materials/close', { materialRequest: mr.id });
check('D3 the priest confirms, uses 900 g and wastes 100 g; the request closes with every gram explained', closeR.status === 200 && closeR.json.request?.status === 'closed', JSON.stringify(closeR).slice(0, 250));
check('D4 the ledger agrees: 1,000 g left Stores once (on hand = before minus 1,000)', (await db.collection('stores_lots').findOne({ id: rice.id })).onHand === onHand0 - 1000, String((await db.collection('stores_lots').findOne({ id: rice.id })).onHand));
// E. the devotee pays after the restart
const ph2 = await newPage(b, errs); await ph2.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } });
await ph2.goto(PAGE, { waitUntil: 'load' });
const row = await db.collection('ticket_online_bookings').findOne({ number: booking });
const pay = await ph2.evaluate(async (code, id) => { const r = await fetch(`/v1/public/temples/${code}/tickets/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ booking: id }) }); return { status: r.status, body: (await r.text()).slice(0, 200) }; }, CODE, row?.id);
await wait(2000);
const receipts = await db.collection('ticketing_receipts').countDocuments({ institution: 'kar-tm999001', orderId: row?.orderId });
check('E1 after the restart the devotee pays once and gets exactly one ticket', pay.status < 300 && receipts === 1, JSON.stringify([pay, receipts]));
// F. cancel the ritual and refund
const cancel = await api(chief2, '/v1/rituals/cancel', { occurrence: o1.id, category: 'temple-closure', reason: 'Journey 13 cleanup, full refund (synthetic)', requestKey: K('cl') });
await wait(4000);
const occ = await db.collection('ritual_occurrences').findOne({ id: o1.id }); const refundIds = (occ.impact?.orders ?? []).map(x => x.refundId).filter(Boolean);
check('F1 the ritual is cancelled and a refund is opened for the one paid booking', cancel.status < 300 && refundIds.length === 1, JSON.stringify([cancel.status, refundIds]));
const arjun2 = await as(b, 'arjun', errs); await go(arjun2, '/temple/verification');
await arjun2.evaluate(id => { [...document.querySelectorAll('form[data-form=workflow-verify]')].find(f => f.querySelector('[name=id]')?.value === id)?.querySelector('button')?.click(); }, refundIds[0]); await wait(2500);
const dec = await api(eo2, '/v1/refunds/decide', { refund: refundIds[0], decision: 'approve', note: 'Ritual cancelled; full refund (synthetic)' }); await wait(2000);
const rf = await db.collection('ticketing_refunds').findOne({ id: refundIds[0] });
check('F2 checked by the Workflow Verifier and approved by the Executive Officer, the refund completes', dec.status < 300 && rf?.status === 'refunded', JSON.stringify([dec.status, rf?.status]));
await go(chief2, '/temple/ritual-operations'); await submitForm(chief2, posts, 'material-set', { seva: { text: 'Abhisheka' }, ingredient: { text: 'Rice' }, perPerformance: '0' });
const prof = await db.collection('ritual_material_profiles').findOne({ institution: 'kar-tm999001', itemId: seva });
check('G1 the standard material is removed and the stack answers (golden left clean)', !(prof?.materials ?? []).length && await alive(), JSON.stringify(prof?.materials));
await client.close(); await finish8(b, 'journey13');

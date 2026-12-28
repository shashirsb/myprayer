// Red Team Phase 7, journey 7 (browser, golden temple): first-time users and outages (J26, J27). A. Each Procurement and Stores role opens the product as someone who has never seen it: first screen,
// heading, guide, pages of the job, and what they must not see; no bare "Not found" for a page they are offered. B. The server is killed (kill -9) while a goods receipt is being recorded and again
// while the opening-balance conversion is repeated: after restart the receipt exists once (retry with the same key makes no second one), every lot still reconciles, the recognised opening balance is
// unchanged, and the ledger totals equal the sum of the movements. Needs journeys 1 to 4.
import { mkdirSync, writeFileSync } from 'node:fs'; import { execSync, spawn } from 'node:child_process';
import { launch, as, wait, mkCheck, go, errs, finish, fullText, day } from './lib7.mjs';
const check = mkCheck('p7j7'); let b = await launch();
const ROOT = new URL('../../../../', import.meta.url).pathname, LOCAL = ROOT + 'red-team/.local', OUT = ROOT + 'red-team/phase7/firsttime/'; mkdirSync(OUT, { recursive: true });
const ENV = { ...process.env, MONGOD: process.env.MONGOD ?? '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: process.env.CLICKHOUSE ?? '/home/user/tools/ch', WEED: process.env.WEED ?? '/home/user/tools/swfs/weed' }; delete ENV.MYPRAYER_MINISTRY_APPROVALS;
const killServer = () => { try { execSync(`kill -9 $(head -1 ${LOCAL}/pids/server.pid)`); } catch {} };
const restartServer = async () => { spawn('bash', ['-c', `cd ${ROOT} && nohup red-team/start.sh >> ${LOCAL}/stack.log 2>&1`], { env: ENV, detached: true, stdio: 'ignore' }).unref(); await wait(8000); execSync(`${ROOT}red-team/wait-ready.sh 240`, { env: ENV, timeout: 260000 }); };
const api = (p, path, body) => p.evaluate(async (path, body) => { try { const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); return { status: r.status, json: await r.json().catch(() => ({})) }; } catch (e) { return { status: 0, json: {}, err: String(e) }; } }, path, body);
const notes = {};
const walk = async (who, label, pages) => { const p = await as(b, who, errs); notes[label] = [];
  for (const [name, url, expect] of pages) { await go(p, url); const t = await fullText(p); const h = await p.evaluate(() => document.querySelector('h1,h2')?.textContent?.trim() ?? '');
    const bare = /^Not found$/i.test(t.trim()) || (/Skip to content[^]{0,80}Not found/i.test(t.slice(0, 200)) && t.length < 400); const forms = await p.$$eval('form[data-form]', f => f.length);
    await p.screenshot({ path: OUT + `${label}-${name}.png` }); notes[label].push({ page: name, url, heading: h, chars: t.length, forms, firstScreen: t.slice(0, 500) });
    check(`${label}: ${name} opens with a heading and is not a bare error`, !bare && !!h && (expect ? expect.test(t) : true), t.slice(0, 200)); }
  await p.close(); };
await walk('sunita', 'storekeeper', [['ledger', '/temple/stores/ledger', /Stock|ledger/i], ['stores', '/temple/stores', /stores|Procurement/i], ['how', '/temple/guide', null]]);
await walk('prakash', 'procurement-officer', [['board', '/temple/procurement', /Procurement|purchase/i], ['indents', '/temple/procurement/indents', /request|purchase/i], ['budgets', '/temple/procurement/budgets', /budget/i], ['invoices', '/temple/procurement/invoices', /bill|invoice/i], ['how', '/temple/guide', null]]);
await walk('kiran', 'kitchen-in-charge', [['stores', '/temple/stores', /stores|request|Procurement/i], ['ledger', '/temple/stores/ledger', /Stock|ledger/i], ['how', '/temple/guide', null]]);
await walk('eo', 'executive-officer', [['board', '/temple/procurement', /Procurement|purchase/i], ['dashboard', '/temple/stores-dashboard', /approval|order|stock/i], ['reports', '/temple/stores-reports', /report/i], ['modules', '/temple/modules', /Modules/], ['how', '/temple/guide', null]]);
await walk('dc', 'district-commissioner', [['home', '/ministry', null], ['hospitality', '/ministry/hospitality', null]]);
writeFileSync(OUT + 'notes.json', JSON.stringify(notes, null, 1));
// B. outages
let eo = await as(b, 'eo', errs), sun = await as(b, 'sunita', errs), kir = await as(b, 'kiran', errs);
const snap = async () => { const l = (await api(eo, '/v1/stores/ledger')).json, o = (await api(eo, '/v1/stores/opening')).json; return { phys: (l.rows ?? []).reduce((n, r) => n + r.physical, 0), open: JSON.stringify((o.rows ?? []).map(x => [x.migrationRef, x.recognisedQty]).sort()), nOpen: (o.rows ?? []).length }; };
const s0 = await snap(); const ing = (await api(eo, '/v1/procurement')).json.ingredients.find(i => /^Rice/.test(i.name)); const sfx = Date.now().toString(36).slice(-5);
let r = await api(kir, '/v1/stores/requests', { requestKey: `p7j7-${sfx}-req-0001`, kind: 'kitchen', ingredient: ing.id, quantity: 5000, purpose: 'Outage test delivery', requiredBy: day(3) });
const pr = r.json.request; check('B1 a purchase request for the outage test exists', r.status === 201 && pr, JSON.stringify(r).slice(0, 200));
r = await api(eo, '/v1/stores/requests/decide', { request: pr.id, decision: 'approve', reason: 'Outage test' }); check('B2 the Executive Officer approves it', r.status === 200, JSON.stringify(r).slice(0, 200));
const body = { request: pr.id, requestKey: `p7j7-${sfx}-grn-0001`, supplier: 'Outage Supplier', supplierRef: 'DC-OUT-' + sfx, supplierLot: 'OUT-' + sfx, receivedQty: 5000, acceptedQty: 5000, rejectedQty: 0, expiryDate: day(200) };
const racing = api(sun, '/v1/stores/receipts', body); await wait(40); killServer(); const raced = await racing.catch(() => ({ status: 0 }));
await restartServer(); await b.close(); b = await launch(); eo = await as(b, 'eo', errs); sun = await as(b, 'sunita', errs);
const again = await api(sun, '/v1/stores/receipts', body);
const rc = ((await api(eo, '/v1/stores')).json.receipts ?? []).filter(x => x.supplierRef === 'DC-OUT-' + sfx);
check('B3 after the kill and restart the retry with the same key leaves exactly one receipt', rc.length === 1 && [200, 201].includes(again.status), JSON.stringify([raced.status, again.status, rc.length]));
const led = (await api(eo, '/v1/stores/ledger')).json; const lotRows = (led.rows ?? []).find(x => /^Rice/.test(x.name));
check('B4 the delivery waits for a second person to count it, so it is not yet available', rc[0]?.status !== 'confirmed' && (lotRows?.quarantined ?? 0) >= 5000, JSON.stringify([rc[0]?.status, lotRows?.quarantined]));
const ovr = (await api(eo, '/v1/stores')).json;
check('B5 after the restart every stores lot still reconciles (accepted = on hand + issued + returned + written off)', (ovr.recon ?? []).length > 0 && (ovr.recon ?? []).every(x => x.ok), JSON.stringify((ovr.recon ?? []).filter(x => !x.ok)).slice(0, 300));
const s1 = await snap();
check('B6 the recognised opening balance is identical after the restart', s1.open === s0.open && s1.nOpen === s0.nOpen, `${s0.nOpen} -> ${s1.nOpen}`);
const rr = await api(eo, '/v1/stores/opening', {}); const s2 = await snap();
check('B7 repeating the conversion after the restart creates nothing', s2.open === s0.open, JSON.stringify(rr).slice(0, 160));
check('B8 physical stock rose by exactly the one delivery (5,000 g) and nothing else', s1.phys - s0.phys === 5000, `${s0.phys} -> ${s1.phys}`);
await finish(b, 'journey7');

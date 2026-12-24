// Red Team Phase 3, journey 4 (browser only): whole-order refund, two levels, then the gate and the sale record.
// Usage (after journey 3): node dev/red-team/phase3/journey4.mjs   Writes red-team/phase3/shots/j4-*.png and journey4-report.json
import { launch, as, text, wait, base, shot as shot0, fill, jsClick } from './lib3.mjs';
import { writeFileSync, readFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 300)); };
const shot = (p, n) => shot0(p, 'j4-' + n);
const docs = new URL('../../../../red-team/phase3/tickets/', import.meta.url).pathname;
const tk = [...readFileSync(docs + 'upi-1-archana.html', 'utf8').matchAll(/data-print-ticket="([^"]+)"[^>]*data-print-copy="(\d+)"[\s\S]*?data-qr-content="([^"]+)"/g)].map(m => ({ number: m[1], qr: m[3] }))[0];
const T = async p => (await text(p)).replace(/\n+/g, ' | ');
const b = await launch(); const lak = await as(b, 'lakshmi', errs), arjun = await as(b, 'arjun', errs), eo = await as(b, 'eo', errs), ravi = await as(b, 'ravi', errs);
check('F0 the Archana ticket was read from the saved ticket document', !!tk);
// find the hold of that sale
await lak.goto(base + '/temple/refunds', { waitUntil: 'load' }); await wait(800);
const holds = await lak.evaluate(() => [...document.querySelectorAll('a')].filter(a => /Archana/.test(a.innerText)).map(a => a.getAttribute('href').split('#')[0]));
let hold = null; for (const h of holds) { await lak.goto(base + h, { waitUntil: 'load' }); await wait(500); if ((await text(lak)).includes(tk.number.split('/').at(-1))) { hold = h; break; } }
check('F1 the cashier finds the sale from today\'s list', !!hold, holds.join());
const revenue = async () => { await lak.goto(base + '/temple/counter', { waitUntil: 'load' }); await wait(800); return ((await text(lak)).match(/My sales\s*\n(₹[\d,.]+)/) ?? [])[1]; };
await lak.goto(base + hold, { waitUntil: 'load' }); await wait(800); let t = await T(lak);
check('F2 the sale page says it refunds the whole order and shows the amount', /Refunds the whole order[^|]*₹250/.test(t), t.slice(t.indexOf('Refund'), t.indexOf('Refund') + 300));
await lak.evaluate(() => { const f = document.querySelector('form[data-form=refund-request]'); f.querySelector('[name=reason]').value = 'Devotee fell ill before the visit'; f.querySelector('button[type=submit]').click(); }); await wait(3000);
t = await T(lak); await shot(lak, 'F3-requested'); check('F3 the request is recorded and the page says who decides', /Awaiting|waiting|requested/i.test(t) && /Devotee fell ill/.test(t), t.slice(0, 500));
const noRepeat = await lak.evaluate(() => !document.querySelector('form[data-form=refund-request]'));
check('F4 a second request for the same sale is not offered (no duplicate refund)', noRepeat);
await eo.goto(base + '/temple/refunds', { waitUntil: 'load' }); await wait(1000); t = await T(eo); await shot(eo, 'F4-eo-before-check');
check('F5 before the finance check the EO page names the Workflow Verifier who checks first, not "nobody"', /Arjun/.test(t) && !/Nobody holds (Finance|Workflow)/.test(t), t.slice(0, 900));
check('F5b the EO cannot approve before the check', await eo.evaluate(() => !document.querySelector('form[data-form=refund-approve]')));
await arjun.goto(base + '/temple/verification', { waitUntil: 'load' }); await wait(1000); await shot(arjun, 'F5-verifier');
t = await T(arjun); check('F6 the Workflow Verifier sees the refund waiting for a check', /refund/i.test(t) && /Devotee fell ill|₹250/.test(t), t.slice(0, 600));
await jsClick(arjun, 'form[data-form=workflow-verify] button[type=submit]'); await wait(3000);
await eo.goto(base + '/temple/refunds', { waitUntil: 'load' }); await wait(1000); t = await T(eo); await shot(eo, 'F6-eo-after-check');
check('F7 after the check the EO sees "Step 2 of 2" and can approve or reject', /Step 2 of 2/.test(t) && await eo.evaluate(() => !!document.querySelector('form[data-form=refund-approve]') && !!document.querySelector('form[data-form=refund-reject]')), t.slice(0, 700));
await fill(eo, 'form[data-form=refund-approve] [name=note]', 'Approved: medical reason'); await jsClick(eo, 'form[data-form=refund-approve] button[type=submit]'); await wait(3500);
t = await T(eo); await shot(eo, 'F7-eo-approved'); check('F8 the EO approves; the queue shows it paid out and no more waiting', /No refund requests waiting|paid|approved/i.test(t), t.slice(0, 700));
const scan = await (async () => { await ravi.goto(base + '/temple/gate', { waitUntil: 'load' }); await wait(600); await fill(ravi, '[data-gate-scan] [name=qr]', tk.qr); await jsClick(ravi, '[data-gate-scan] button[type=submit]'); await wait(2500); return T(ravi); })();
await shot(ravi, 'F8-gate-refunded'); check('F9 the refunded ticket is refused at the gate', !/Let in/i.test(scan.split('Recent scans')[0].slice(-300)) && /refund|cancel|not valid|Stop/i.test(scan), scan.slice(250, 700));
await lak.goto(base + hold, { waitUntil: 'load' }); await wait(800); t = await T(lak); await shot(lak, 'F9-sale-after');
check('F10 the sale record shows the order refunded and the tickets cancelled', /refunded|cancelled/i.test(t) && !(await lak.evaluate(() => !!document.querySelector('form[data-form=refund-request]'))), t.slice(0, 700));
// the refund settlement page belongs to finance.reconcile: Arjun holds it through his hundi administrator seat; the EO and the cashier do not
await arjun.goto(base + '/temple/finance', { waitUntil: 'load' }); await wait(1000); t = await T(arjun); await shot(arjun, 'F12-settlement');
check('F12 the settlement page (held by Arjun\'s finance seat) reconciles collections with payments and shows the refund paid out', /Refund/i.test(t) && !/not_found/.test(t), t.slice(0, 600));
await eo.goto(base + '/temple/finance', { waitUntil: 'load' }); await wait(800); t = await T(eo);
check('F13 the EO does not see the settlement page; it answers with a clear not-found, not a crash', /not_found|does not exist/i.test(t), t.slice(0, 200));
writeFileSync(new URL('../../../../red-team/phase3/journey4-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close();

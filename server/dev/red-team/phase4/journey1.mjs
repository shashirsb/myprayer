// Red Team Phase 4, journey 1 (browser only): enable Fund Collection through the real chain: administrator asks, EO approves, DC approves; sent back, declined and
// duplicate asks on the way. Usage (golden stack with E-ticketing): node dev/red-team/phase4/journey1.mjs   Writes red-team/phase4/shots/j1-*.png, journey1-report.json
import { launch, as, text, wait, base, shot as shot0, fill } from './lib4.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 300)); };
const shot = (p, n) => shot0(p, 'j1-' + n);
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 200) }); });
const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs);
for (const p of [eo, dc, arjun, lakshmi]) watch(p);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2500); return posts.slice(); };
const full = !process.env.RESUME;   // RESUME=1 continues after the decline; RESUME=after only checks the open state
const ask = async reason => { await go(arjun, '/temple/modules'); await arjun.evaluate(() => [...document.querySelectorAll('[data-ma-ask=funds] summary')].forEach(s => s.click()));
  const reasonSel = '[data-ma-ask=funds] form [name=reason]'; if (await arjun.$(reasonSel)) await fill(arjun, reasonSel, reason);
  return click(arjun, '[data-ma-ask=funds] button[type=submit]'); };
const moduleState = async p => { await go(p, '/temple/modules'); return p.evaluate(() => { const row = [...document.querySelectorAll('[data-module-catalogue] tr, table tr')].find(r => /Donations and hundi/.test(r.innerText)); return row ? row.innerText.replace(/\s+/g, ' ') : ''; }); };

var r, st; const after = process.env.RESUME === 'after'; if (full) {
// A. Before: nothing of Fund Collection is open; a worker cannot ask.
st = await moduleState(arjun); await shot(arjun, 'A0-before');
check('A1 Donations and hundi is not open and the administrator is offered "Ask to open"', /Not open/.test(st) && /Ask to open/.test(st), st);
await go(lakshmi, '/temple/modules');
check('A2 a worker (Lakshmi) is not offered "Ask to open" for Donations and hundi', !(await lakshmi.$('[data-ma-ask=funds]')));
await go(arjun, '/temple'); check('A3 no donation or hundi pages are in the administrator menu yet', !(await arjun.$('a[href^="/temple/donations"], a[href^="/temple/hundi"]')));
// B. Ask, sent back by the EO, ask again, approved by the EO, declined by the DC, ask again, approved by both.
r = await ask('We need to collect donations and count the hundi at this temple.'); await shot(arjun, 'B1-asked');
check('B1 the Hundi administrator asks to open Donations and hundi', r.some(x => x.status < 300 && /modules\/requests/.test(x.url)), JSON.stringify(r));
await go(arjun, '/temple/modules'); check('B2 the page now shows the ask waiting for the EO and no second ask form (duplicate prevented)', !(await arjun.$('[data-ma-ask=funds] form')) && /Waiting for the EO|waiting for/i.test(await moduleState(arjun)), await moduleState(arjun));
await go(eo, '/temple/modules'); await shot(eo, 'B3-eo-sees-ask');
check('B3 the EO sees the ask with the administrator\'s name', /Arjun Hegde/.test(await text(eo)) && !!(await eo.$('[data-ma-eo="funds:active"]')));
await eo.evaluate(() => [...document.querySelectorAll('[data-ma-eo="funds:active"] summary')].forEach(s => s.click()));
await fill(eo, '[data-ma-eo="funds:active"] form[data-form=module-request-eo-back] textarea[name=note]', 'Please say which counter will take donations first.');
r = await click(eo, '[data-ma-eo="funds:active"] form[data-form=module-request-eo-back] button[type=submit]');
check('B4 the EO sends it back with a reason', r.some(x => x.status < 300 && /requests\/eo/.test(x.url)), JSON.stringify(r));
await go(arjun, '/temple/modules'); await shot(arjun, 'B5-sent-back'); st = await moduleState(arjun);
check('B5 the administrator sees it was sent back and can ask again', /Ask to open/.test(st), st);
r = await ask('Counter 1 will take donations; the hundi is counted by the same team.');
check('B6 the administrator asks again', r.some(x => x.status < 300 && /modules\/requests/.test(x.url)), JSON.stringify(r));
await go(eo, '/temple/modules');
await fill(eo, '[data-ma-eo="funds:active"] form[data-form=module-request-eo-approve] textarea[name=note]', 'Checked. Please open Donations and hundi.');
r = await click(eo, '[data-ma-eo="funds:active"] form[data-form=module-request-eo-approve] button[type=submit]');
check('B7 the EO approves and sends it to the DC', r.some(x => x.status < 300 && /requests\/eo/.test(x.url)), JSON.stringify(r));
check('B8 the module is still not open (EO alone cannot open it)', /With the District Commissioner/.test(await moduleState(arjun)) && !(await arjun.$('a[href^="/temple/donations"]')), await moduleState(arjun));
await go(dc, '/ministry/modules'); await shot(dc, 'B9-dc-decision'); const dcText = await text(dc);
check('B9 the DC sees the ask with the EO\'s approval and the administrator\'s name', /Donations and hundi/.test(dcText) && /Meera Rao/.test(dcText) && /Arjun Hegde/.test(dcText), dcText.slice(0, 400));
const decline = 'form[data-form=module-request-decline]';
if (await dc.$(decline)) { await fill(dc, decline + ' [name=note]', 'Please confirm the counting witnesses first.'); r = await click(dc, decline + ' button[type=submit]'); }
check('B10 the DC declines with a reason', r.some(x => x.status < 300 && /requests\/(handle|dc|decide)|modules\/requests/.test(x.url)), JSON.stringify(r));
check('B11 still not open after the decline', /Not open/.test(await moduleState(arjun)) || /Ask to open/.test(await moduleState(arjun)), await moduleState(arjun));
}
if (!after) {
r = await ask('Witnesses will be the EO and the accountant; please open it.');
check('B12 the administrator asks again after the decline', r.some(x => x.status < 300 && /modules\/requests/.test(x.url)), JSON.stringify(r));
await go(eo, '/temple/modules');
await fill(eo, '[data-ma-eo="funds:active"] form[data-form=module-request-eo-approve] textarea[name=note]', 'Witnesses named. Please open it.');
r = await click(eo, '[data-ma-eo="funds:active"] form[data-form=module-request-eo-approve] button[type=submit]');
check('B13 the EO approves again', r.some(x => x.status < 300 && /requests\/eo/.test(x.url)), JSON.stringify(r));
await go(dc, '/ministry/modules');
const approve = 'form[data-form=module-request-approve]';
const noteSel = approve + ' [name=note]'; if (await dc.$(noteSel)) await fill(dc, noteSel, 'Approved.');
r = await click(dc, approve + ' button[type=submit]');
check('B14 the DC approves and the module opens at once', r.some(x => x.status < 300 && /modules\/requests/.test(x.url)), JSON.stringify(r));
}
st = await moduleState(arjun); await shot(arjun, 'B15-open');
check('B15 Donations and hundi now shows Open', /Open/.test(st) && !/Not open/.test(st), st);
// C. After: the administrator sees the module; nothing else opened; the Ministry registry-operator route was not needed.
await go(arjun, '/temple'); const links = await arjun.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')));
check('C1 the administrator now has Donations and hundi pages', links.some(h => /^\/temple\/(donations|hundi)/.test(h)), JSON.stringify(links.filter(h => /temple/.test(h)).slice(0, 30)));
st = await moduleState(arjun); check('C2 Accommodation, Food and prasada and the other modules are still not open', /Accommodation[\s\S]*Not open/.test(await text(arjun)) , st);
await go(arjun, '/temple/donations'); await shot(arjun, 'C3-administrator-donations'); const t = await text(arjun);
check('C3 the Donations page opens and says what to do next (guided setup)', /Donations/.test(t) && t.length > 300, t.slice(0, 300));
await go(lakshmi, '/temple'); await shot(lakshmi, 'C4-worker-home');
check('C4 a worker without a fund role does not get the donation pages', !(await lakshmi.$('a[href^="/temple/donations/new"]')));
const unexpected = errs.filter(e => !/favicon|ERR_ABORTED|403 https:\/\/localhost:8232\/temple\/modules/.test(String(e)));
check('D1 no unexpected console or network errors', unexpected.length === 0, JSON.stringify(unexpected.slice(0, 3)));
await b.close();
writeFileSync(new URL('../../../../red-team/phase4/journey1-report.json', import.meta.url), JSON.stringify({ results, errs: unexpected }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${unexpected.length} unexpected console/network errors`);

// Red Team Phase 3, journey 1 (browser only): enable E-ticketing through the real request path, then set up tickets, prices, days, counter and cashier.
// Usage (golden stack with Phase 1+2 workforce, no module open): node dev/red-team/phase3/journey1.mjs   Writes red-team/phase3/shots/j1-*.png and journey1-report.json
import { launch, as, newPage, signIn, text, wait, base, shot as shot0, fill, pw, logins, jsClick } from './lib3.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 400) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 200)); };
const shot = (p, n) => shot0(p, 'j1-' + n);
const istDay = d => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const today = istDay(new Date()), tomorrow = istDay(new Date(Date.now() + 86400e3));
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 200) }); });
const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs);
for (const p of [eo, dc, arjun, lakshmi]) watch(p);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
const click = async (p, sel) => { posts.length = 0; await p.click(sel); await wait(2500); return posts.slice(); };
const lastPost = () => posts.at(-1) ?? {};
const itemLink = (p, name) => p.evaluate(n => { const a = [...document.querySelectorAll('a')].find(a => a.innerText.trim() === n && /catalogue\/items\/[0-9a-f-]+$/.test(a.getAttribute('href'))); return a?.getAttribute('href'); }, name);

// ---- A. Activation through the real request path
await go(lakshmi, '/temple/modules'); await shot(lakshmi, 'A0-worker-modules');
check('A1 a worker (Lakshmi) is not offered "Ask to open"', !(await lakshmi.evaluate(() => [...document.querySelectorAll('summary')].some(s => /Ask to open/.test(s.textContent)))));
await go(arjun, '/temple/modules'); await arjun.evaluate(() => [...document.querySelectorAll('summary')].find(e => /Ask to open/.test(e.textContent)).click()); await shot(arjun, 'A1-admin-asks');
let r = await click(arjun, '[data-ma-ask=ticketing] button[type=submit]'); check('A2 E-ticket administrator asks to open E-tickets (goes to the EO)', r.some(x => x.status < 300 && /modules\/requests/.test(x.url)), JSON.stringify(r));
await go(arjun, '/temple/modules');
await shot(arjun, 'A2-waiting-for-eo');
await go(eo, '/temple/modules'); await shot(eo, 'A3-eo-waiting');
check('A4 the EO sees the request, who asked and why', /Arjun Hegde/.test(await text(eo)) && /Waiting for you/.test(await text(eo)));
r = await click(eo, 'form[data-form=module-request-eo-approve] button[type=submit]'); check('A5 EO approves and sends to the DC', r.some(x => x.status < 300 && /requests\/eo/.test(x.url)), JSON.stringify(r));
await go(dc, '/ministry/modules'); const dcText = await text(dc); await shot(dc, 'A4-dc-decision');
check('A6 DC sees the request with the EO\'s approval', /asks to open E-tickets/.test(dcText) && /Meera Rao/.test(dcText));
check('A7 DC page names the person who asked (Arjun Hegde, E-ticket administrator)', /ASKED BY\s*\n?\s*\S*\s*\n?\s*Arjun Hegde/i.test(dcText) || /Arjun Hegde/.test(dcText), 'DC page says: ' + (dcText.match(/ASKED BY[\s\S]{0,80}/i) ?? [''])[0].replace(/\n/g, ' | '));
r = await click(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('A8 DC approves; module opens at once', r.some(x => x.status < 300 && /requests\/handle/.test(x.url)) , JSON.stringify(r));
await go(arjun, '/temple'); await shot(arjun, 'A5-admin-home-open');
check('A9 E-tickets setup menu is now available to the administrator', await arjun.evaluate(() => !!document.querySelector('a[href="/temple/catalogue"]')));
await go(lakshmi, '/temple'); check('A10 the hundi counter still sees only hundi (nothing of E-tickets leaks into her desk)', !/E-ticket|darshan/i.test(await text(lakshmi).then(t => t.replace(/Services not open yet[\s\S]*/, ''))), 'desk mentions e-tickets');

// ---- B. Counter and cashier (counter first, then the role at that counter)
await go(arjun, '/temple/counters'); await fill(arjun, 'form[data-form=counter-create] input[name=name]', 'Counter 1'); r = await click(arjun, 'form[data-form=counter-create] button[type=submit]');
const counterId = (r.find(x => /counters\/create/.test(x.url))?.body.match(/"id":"(counter-[^"]+)"/) ?? [])[1];
check('B1 administrator creates Counter 1', !!counterId, JSON.stringify(r)); await shot(arjun, 'B1-counter-created');
await go(arjun, '/temple/counters?tab=printers'); await fill(arjun, 'form[data-form=printer-register] input[name=name]', 'Counter 1 test printer'); await fill(arjun, 'form[data-form=printer-register] input[name=id]', 'printer-1');
r = await click(arjun, 'form[data-form=printer-register] button[type=submit]'); check('B1b administrator registers a test printer (simulated; physical printing is deferred)', r.some(x => x.status < 300 && /devices\/printers/.test(x.url)), JSON.stringify(r));
await go(arjun, '/temple/counters?counter=' + counterId); await arjun.select('form[data-form=printer-assign] select[name=printer]', 'printer-1'); await fill(arjun, 'form[data-form=printer-assign] input[name=reason]', 'Test printer for Counter 1');
posts.length = 0; await jsClick(arjun, 'form[data-form=printer-assign] button[type=submit]'); await wait(2500); check('B1c administrator puts the printer on Counter 1', posts.some(x => x.status < 300 && /printers\/assign/.test(x.url)), JSON.stringify(posts)); await shot(arjun, 'B1c-counter-with-printer');
await go(eo, '/temple/users/' + logins.lakshmi);
await eo.$eval('input[name="roles[]"][value="cashier"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
await eo.select('select[name="station.cashier"]', counterId); r = await click(eo, 'form[data-form=user-roles] button[type=submit]');
check('B2 EO gives Lakshmi the Cashier job at Counter 1 (works at once, EO-final temple)', r.some(x => x.status < 300 && /users\/roles/.test(x.url)), JSON.stringify(r)); await shot(eo, 'B2-cashier-granted');
await go(lakshmi, '/temple'); await shot(lakshmi, 'B3-cashier-home');

// ---- C. Tickets, prices, Ministry approval, days
const offerings = [{ name: 'General darshan', kind: 'darshan', amount: '50' }, { name: 'Archana', kind: 'seva', amount: '250' }, { name: 'Abhisheka', kind: 'seva', amount: '500' }];
for (const o of offerings) {
  await go(arjun, '/temple/catalogue/new'); await fill(arjun, 'input[name=name]', o.name); await arjun.select('select[name=kind]', o.kind);
  r = await click(arjun, 'form[action="/v1/ticketing/items"] button[type=submit]'); check(`C1 ${o.name}: administrator adds the ticket`, r.some(x => x.status < 300 && /ticketing\/items/.test(x.url)), JSON.stringify(r));
  const itemUrl = arjun.url().replace(base, '');
  await fill(arjun, 'form[action="/v1/ticketing/tariffs"] input[name=amount]', o.amount); await fill(arjun, 'form[action="/v1/ticketing/tariffs"] input[name=effectiveOn]', today);
  await fill(arjun, 'form[action="/v1/ticketing/tariffs"] textarea[name=reason]', 'Opening price for ' + o.name);
  r = await click(arjun, 'form[action="/v1/ticketing/tariffs"] button[type=submit]'); check(`C2 ${o.name}: administrator proposes ₹${o.amount}`, r.some(x => x.status < 300 && /tariffs/.test(x.url)), JSON.stringify(r));
  check(`C3 ${o.name}: the administrator is not offered an approve form for their own price`, !(await arjun.$('form[action="/v1/ticketing/tariffs/approve"]')));
  await go(eo, '/temple/catalogue'); { const t = await text(eo); check(`C3b ${o.name}: the EO's catalogue page points at the price waiting for approval`, new RegExp('Approve the ₹' + o.amount).test(t), t.replace(/\n+/g, ' | ').slice(60, 330)); if (o.name === 'General darshan') await shot(eo, 'C0-eo-catalogue-with-pending-price'); }
  await go(eo, itemUrl); await fill(eo, 'form[action="/v1/ticketing/tariffs/approve"] textarea', 'Checked the amount and date; approved');
  if (o.name === 'General darshan') await shot(eo, 'C1-eo-approve-price');
  r = await click(eo, 'form[action="/v1/ticketing/tariffs/approve"] button[type=submit]'); check(`C4 ${o.name}: EO approves the price`, r.some(x => x.status < 300 && /tariffs\/approve/.test(x.url)), JSON.stringify(r));
  await go(arjun, itemUrl); { const t = await text(arjun);
    check(`C5 ${o.name}: the administrator is not offered a Send-to-Ministry form the EO-final rule would refuse, and is told who sends it`, !(await arjun.$('form[action*="offerings/submit"]')) && /Executive Officer|Meera Rao/.test(t), t.replace(/\n+/g, ' | ').slice(0, 300)); if (o.name === 'General darshan') await shot(arjun, 'C0b-admin-after-price-approved'); }
  await go(eo, itemUrl); await fill(eo, 'form[action*="offerings/submit"] textarea', 'Price approved; please review the offering');
  r = await click(eo, 'form[action*="offerings/submit"] button[type=submit]'); check(`C6 ${o.name}: EO sends it to the Ministry`, r.some(x => x.status < 300 && /offerings\/submit/.test(x.url)), JSON.stringify(r));
  await go(dc, '/ministry/catalogue'); const href = await dc.evaluate(n => [...document.querySelectorAll('a')].find(a => /catalogue\/offerings\//.test(a.getAttribute('href')) && a.innerText.includes(n))?.href, o.name);
  await go(dc, href); if (o.name === 'General darshan') await shot(dc, 'C2-dc-approve-offering');
  posts.length = 0; r = await dc.evaluate(() => { const f = document.querySelector('form[action*="offerings/review"] input[value=approve]').form; f.querySelector('textarea').value = 'Checked; approved for this temple'; f.querySelector('button[type=submit]').click(); }).catch(() => null); await wait(2500);
  check(`C7 ${o.name}: DC approves the offering`, posts.some(x => x.status < 300 && /offerings\/review/.test(x.url)), JSON.stringify(posts.slice(-2)));
  for (const [i, d] of [today, tomorrow].entries()) {
    await go(arjun, itemUrl + '/slots'); await fill(arjun, 'form[data-form=slot-create] input[name=date]', d); if (i === 0) await fill(arjun, 'form[data-form=slot-create] input[name=capacity]', '20');
    r = await click(arjun, 'form[data-form=slot-create] button[type=submit]'); check(`C8 ${o.name}: day ${d} added${i === 0 ? ' (limit 20)' : ' (no limit)'}`, r.some(x => x.status < 300 && /slots/.test(x.url)), JSON.stringify(r)); }
  if (o.name === 'General darshan') await shot(arjun, 'C3-days');
}
await go(arjun, '/temple/catalogue'); await shot(arjun, 'C4-catalogue');
writeFileSync(new URL('../../../../red-team/phase3/journey1-report' + (process.env.TEMPLE === 'six' ? '-six' : '') + '.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();

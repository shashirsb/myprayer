// Red Team Phase 3, journey 5 (browser only): Online booking. Temple switch (EO asks, DC approves) and a switch per offering (administrator, EO, DC).
// Usage (after journey 2): node dev/red-team/phase3/journey5.mjs   Writes red-team/phase3/shots/j5-*.png and journey5-report.json
import { launch, as, text, wait, base, shot as shot0, fill, jsClick } from './lib3.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 300)); };
const shot = (p, n) => shot0(p, 'j5-' + n);
const code = 'TR-KARNATAKA-000001';
const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs), lak = await as(b, 'lakshmi', errs);
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const T = async p => (await text(p)).replace(/\n+/g, ' | ');
const pub = (p, path) => p.evaluate(async path => { const r = await fetch(path, { headers: { accept: 'text/html,application/json' } }); return { status: r.status, body: (await r.text()).slice(0, 4000) }; }, path);
const itemLink = (p, name) => p.evaluate(n => { const a = [...document.querySelectorAll('a')].find(a => a.innerText.trim() === n && /catalogue\/items\/[0-9a-f-]+$/.test(a.getAttribute('href'))); return a?.getAttribute('href'); }, name);
const submitForm = (p, sel, reason) => p.evaluate((sel, reason) => { const f = document.querySelector(sel); if (!f) return false; const r = f.querySelector('[name=reason]'); if (r) r.value = reason; f.querySelector('button[type=submit]').click(); return true; }, sel, reason);

// ---- A. Temple switch
let r = await pub(eo, `/temples/${code}/tickets`); await shot(eo, 'A0');
check('A1 Online booking is off by default: the public page says it is not open (no generic error)', r.status === 409 && /Online booking is not open/.test(r.body) && /temple counter/.test(r.body), r.status + r.body.slice(0, 200));
r = await pub(eo, `/v1/public/temples/${code}/tickets`); check('A2 the public API refuses with a clear reason', r.status === 409 && /online_booking_not_open/.test(r.body), r.status + r.body);
await go(arjun, '/temple/modules'); let t = await T(arjun);
check('A3 the E-ticket administrator cannot switch Online booking (no Ask form for it)', !(await arjun.evaluate(() => [...document.querySelectorAll('form')].some(f => /onlinebooking/.test(f.innerHTML)))), t.slice(0, 200));
await go(lak, '/temple/modules'); check('A4 a worker cannot either', !(await lak.evaluate(() => [...document.querySelectorAll('form')].some(f => /onlinebooking/.test(f.innerHTML)))));
await go(eo, '/temple/modules'); t = await T(eo);
check('A5 the EO sees Online booking: no administrator, the EO asks and the District Commissioner decides', /Online booking/.test(t) && /no administrator for this module/.test(t) && /Girish Bhat/.test(t), t.slice(t.indexOf('Online booking'), t.indexOf('Online booking') + 400));
await shot(eo, 'A1-eo-modules');
await eo.evaluate(() => { const f = [...document.querySelectorAll('form')].find(f => /onlinebooking/.test(f.innerHTML)); f.closest('details')?.setAttribute('open', ''); }); 
await submitForm(eo, 'form:has([name=module][value=onlinebooking])', 'We are ready to let devotees book online.'); await wait(3000);
await go(dc, '/ministry/modules'); t = await T(dc); await shot(dc, 'A2-dc-sees-request');
check('A6 the DC sees the Online booking request with who asked', /Online booking/.test(t) && /Meera Rao/.test(t), t.slice(0, 600));
const hasForm = await dc.evaluate(() => [...document.querySelectorAll('form[data-form=module-request-approve]')].length);
check('A7 the DC has an approve action', hasForm >= 1);
await dc.evaluate(() => { const f = [...document.querySelectorAll('form[data-form=module-request-approve]')].find(f => /onlinebooking|Online booking/i.test(f.closest('tr,li,section,div')?.innerText ?? '')) ?? document.querySelector('form[data-form=module-request-approve]'); const rr = f.querySelector('[name=reason]'); if (rr) rr.value = 'Approved for online booking'; f.querySelector('button[type=submit]').click(); }); await wait(3500);
r = await pub(eo, `/temples/${code}/tickets`); await shot(eo, 'A3');
check('A8 after the DC approves the public page opens, but no ticket is offered yet (every offering starts as counter only)', r.status === 200 && !/General darshan|Archana|Abhisheka/.test(r.body), r.status + ' ' + r.body.slice(0, 300));

// ---- B. Per-offering switch
await go(arjun, '/temple/catalogue'); const hrefs = {}; for (const n of ['General darshan', 'Archana', 'Abhisheka']) hrefs[n] = await itemLink(arjun, n);
check('B0 the three offerings are found', Object.values(hrefs).every(Boolean), JSON.stringify(hrefs));
await go(arjun, hrefs['General darshan']); t = await T(arjun); await shot(arjun, 'B1-admin-item');
check('B1 the offering shows "Counter only" and the administrator may ask for online booking', /Counter only/.test(t) && await arjun.evaluate(() => !!document.querySelector('form[action$="/items/online"]')), t.slice(t.indexOf('Online booking'), t.indexOf('Online booking') + 300));
await submitForm(arjun, 'form[action$="/items/online"]', 'Devotees ask for this darshan online'); await wait(3000); await go(arjun, hrefs['General darshan']); t = await T(arjun);
check('B2 it now says approval is pending and who decides next', /Online approval pending/.test(t) && /Waiting for the Executive Officer/.test(t), t.slice(t.indexOf('Online booking'), t.indexOf('Online booking') + 400));
check('B3 the administrator cannot approve their own request', !(await arjun.evaluate(() => !!document.querySelector('form[action$="/items/online/decide"]'))));
r = await pub(eo, `/v1/public/temples/${code}/tickets`); check('B4 a pending request changes nothing: still not offered online', !/General darshan/.test(r.body), r.body.slice(0, 200));
await go(eo, hrefs['General darshan']); t = await T(eo); await shot(eo, 'B2-eo-item');
check('B5 the EO sees the request and can approve or reject it', await eo.evaluate(() => !!document.querySelector('form[action$="/items/online/decide"]')), t.slice(t.indexOf('Online booking'), t.indexOf('Online booking') + 300));
await submitForm(eo, 'form[action$="/items/online/decide"]:has([value=approve])', 'Fine for online'); await wait(3000); await go(eo, hrefs['General darshan']); t = await T(eo);
check('B6 after the EO the request waits for the District Commissioner', /Waiting for the District Commissioner/.test(t), t.slice(t.indexOf('Online booking'), t.indexOf('Online booking') + 300));
r = await pub(eo, `/v1/public/temples/${code}/tickets`); check('B7 still not offered online until the DC approves', !/General darshan/.test(r.body));
const dcPath = hrefs['General darshan'].replace('/temple/catalogue/items/', '/ministry/catalogue/offerings/');
await go(dc, dcPath); t = await T(dc); await shot(dc, 'B3-dc-item');
check('B8 the DC sees the online booking request with the EO\'s approval', /Online booking request/.test(t) && /Approved by the Executive Officer/.test(t), t.slice(0, 600));
await submitForm(dc, 'form[data-form=online-approve]', 'Approved'); await wait(3500);
r = await pub(eo, `/v1/public/temples/${code}/tickets`); const open = JSON.parse(r.body.startsWith('{') ? r.body : '{}');
await go(eo, hrefs['General darshan']); t = await T(eo); await shot(eo, 'B4-enabled');
check('B9 after the DC approves the item shows "Online enabled"', /Online enabled/.test(t), t.slice(t.indexOf('Online booking'), t.indexOf('Online booking') + 200));
const api = await pub(eo, `/v1/public/temples/${code}/tickets?date=${new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)}`);
check('B10 General darshan is offered online and Archana and Abhisheka are not', /General darshan/.test(api.body) && !/Archana|Abhisheka/.test(api.body), api.body.slice(0, 400));
// ---- C. Pause and resume
await submitForm(eo, 'form[action$="/items/online/suspend"]:not(:has([name=resume]))', 'Wrong price shown online'); await wait(3000);
await go(eo, hrefs['General darshan']); t = await T(eo); await shot(eo, 'C1-paused');
check('C1 the EO pauses online sales of this one offering at once', /Online paused/.test(t), t.slice(t.indexOf('Online booking'), t.indexOf('Online booking') + 300));
const api2 = await pub(eo, `/v1/public/temples/${code}/tickets`); check('C2 it disappears from the public list immediately', !/General darshan/.test(api2.body), api2.body.slice(0, 200));
await submitForm(eo, 'form:has([name=resume])', 'Price corrected'); await wait(3000);
await go(dc, dcPath); t = await T(dc); check('C3 resuming needs the DC: the DC sees a resume request', /Resume online booking/.test(t), t.slice(0, 400));
await submitForm(dc, 'form[data-form=online-approve]', 'Resume approved'); await wait(3500);
const api3 = await pub(eo, `/v1/public/temples/${code}/tickets`); check('C4 after the DC approves, it is offered online again', /General darshan/.test(api3.body), api3.body.slice(0, 200));
writeFileSync(new URL('../../../../red-team/phase3/journey5-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close();

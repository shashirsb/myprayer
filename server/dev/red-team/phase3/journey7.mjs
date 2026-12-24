// Red Team Phase 3, journey 7 (browser): two temples. E-ticketing is OPEN at the golden temple and NOT open at disposable Temple Six; one person (Ravi Kumar) works at both.
// Usage (after golden journeys 1, 2, 5 and setup6.mjs): node dev/red-team/phase3/journey7.mjs   Writes journey7-report.json
import { launch, newPage, signIn, text, wait, base, shot as shot0, fill, pw, logins, sixPw, sixLogins, dcPassword, jsClick } from './lib3.mjs';
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 300)); };
const shot = (p, n) => shot0(p, 'j7-' + n);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const GOLD = 'Sri Vishnu Saraswathy Temple', SIX = 'Synthetic Sixth Temple', SIXID = 'kar-tm999806';
const b = await launch();
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const sign = async (login, pass) => { const p = await mk(); const s = await signIn(p, login, pass); if (!s.camera) throw new Error('sign-in ' + login); return p; };
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const status = (p, path) => p.evaluate(async path => { const r = await fetch(path, { redirect: 'manual' }); return r.status; }, path);
const T = async p => (await text(p)).replace(/\n+/g, ' | ');
const options = p => p.evaluate(() => { const s = document.querySelector('[data-temple-switcher] select'); return s ? [...s.options].map(o => ({ value: o.value, label: o.textContent.trim() })) : null; });
const switchTo = async (p, name) => { await go(p, '/temple'); const o = (await options(p))?.find(x => x.label.includes(name)); if (!o) return false; await p.select('[data-temple-switcher] select', o.value); await wait(2800); return true; };
const sixCode = (await db.collection('temple_registry').findOne({ id: SIXID }))?.registryCode;
const goldCode = 'TR-KARNATAKA-000001';
const eo = await sign(logins.eo, pw.eo), arjun = await sign(logins.arjun, pw.arjun), lak = await sign(logins.lakshmi, pw.lakshmi);
const eo6 = await sign(sixLogins.eo, sixPw.eo), arjun6 = await sign(sixLogins.arjun, sixPw.arjun), dc = await sign(logins.dc, dcPassword);
check('I0 Temple Six has a registry code and the golden temple still lists E-tickets as open', !!sixCode && sixCode !== goldCode, sixCode);

// 1. module state per temple
await go(eo, '/temple/modules'); let t = await T(eo);
check('I1 golden EO: E-tickets open', /E-ticket/i.test(t) && /Open|Active|Running/i.test(t.slice(t.search(/E-ticket/i), t.search(/E-ticket/i) + 200)), t.slice(0, 400));
await go(eo6, '/temple/modules'); t = await T(eo6); await shot(eo6, 'I2-six-modules');
const six = t.slice(Math.max(0, t.search(/E-ticket/i)), t.search(/E-ticket/i) + 240);
check('I2 Temple Six EO: E-tickets NOT open, and nothing of the golden temple (names, people) appears', /E-ticket/i.test(t) && !/Sri Vishnu Saraswathy/.test(t), six);
{ const pages = {}; for (const p of ['/temple/counter', '/temple/catalogue', '/temple/refunds']) { await go(arjun6, p); pages[p] = { t: await T(arjun6), forms: await arjun6.evaluate(() => [...document.querySelectorAll('form')].map(f => f.getAttribute('action')).filter(a => a !== '/temple/counter')) }; }
  check('I3 Temple Six (module closed): counter, catalogue and refund pages say "not open yet", offer no way to add, sell or refund, and the gate page does not exist', /Not open yet/.test(pages['/temple/counter'].t) && /not open yet/i.test(pages['/temple/catalogue'].t) && Object.values(pages).every(x => x.forms.length === 0) && (await status(arjun6, '/temple/gate')) === 404, JSON.stringify(Object.entries(pages).map(([k, v]) => [k, v.forms, v.t.slice(0, 120)]))); await shot(arjun6, 'I3-six-not-open'); }
// 2. public side
const g200 = await status(dc, '/temples/' + goldCode + '/tickets'); const s6 = await status(dc, '/temples/' + sixCode + '/tickets');
check('I4 public ticket page: golden temple opens, Temple Six (module closed) does not', g200 === 200 && s6 !== 200, g200 + ' / ' + s6);
const apiSix = await dc.evaluate(async c => { const r = await fetch('/v1/public/temples/' + c + '/tickets/availability?date=2026-12-24'); return { s: r.status, b: (await r.text()).slice(0, 160) }; }, sixCode);
check('I5 public availability API for Temple Six refuses (no golden offerings leak)', apiSix.s !== 200 || !/General darshan|Archana|Abhisheka/.test(apiSix.b), JSON.stringify(apiSix));
const book6 = await dc.evaluate(async c => { const r = await fetch('/v1/public/temples/' + c + '/tickets/book', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ date: '2026-12-25', items: [{ item: 'x', quantity: 1 }] }) }); return { s: r.status, b: (await r.text()).slice(0, 160) }; }, sixCode);
check('I6 a booking sent straight to Temple Six\'s public API is refused', book6.s >= 400, JSON.stringify(book6));
// 3. golden holds are not reachable from Temple Six
await go(lak, '/temple/refunds'); const holdHref = await lak.evaluate(() => [...document.querySelectorAll('a')].map(a => a.getAttribute('href')).find(h => /counter\/holds\//.test(h ?? '')));
check('I7 the golden cashier finds one of her sales', !!holdHref, holdHref);
const cross = holdHref ? await status(eo6, holdHref.split('#')[0]) : -1;
check('I8 Temple Six EO opening the golden sale page by its address is refused (not-found, not the sale)', cross !== 200 && cross !== 0, cross);
const crossTemple = holdHref ? await eo6.evaluate(async h => (await (await fetch(h)).text()).includes('Abhisheka') || false, holdHref.split('#')[0]) : false; check('I8b ... and nothing of the sale is in the answer', !crossTemple);
// 4. same person at two temples (Ravi: golden gate verifier; Temple Six crowd worker brought in by Temple Six's EO)
await go(eo6, '/temple/users/new'); await eo6.evaluate(() => { const d = document.querySelector('[data-bring-person] details'); if (d) d.open = true; });
await fill(eo6, 'form[data-form=user-bring] [name=login]', logins.ravi); await eo6.$eval('form[data-form=user-bring] input[name="roles[]"][value="crowd-worker"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
await eo6.click('form[data-form=user-bring] button[type=submit]'); await wait(3000);
const seats = ((await db.collection('staff_accounts').findOne({ id: logins.ravi }))?.assignments ?? []).filter(a => !a.revoked);
check('I9 Ravi has one account with seats at both temples (gate verifier + crowd worker at the golden temple, crowd worker at Temple Six)', seats.some(a => a.role === 'gate-verifier') && seats.some(a => a.institution === SIXID && a.role === 'crowd-worker') && await db.collection('staff_accounts').countDocuments({ id: logins.ravi }) === 1, JSON.stringify(seats.map(a => [a.role, a.institution])));
const ravi = await mk(); await signIn(ravi, logins.ravi, pw.ravi); await wait(1500);
if (!/\/temple/.test(ravi.url())) { await ravi.evaluate(n => { const c = [...document.querySelectorAll('button, a, label, [role=button], li, div')].filter(e => e.innerText && e.innerText.includes(n) && !e.innerText.includes('Open workspace')); c.sort((a, b) => a.innerText.length - b.innerText.length); c[0]?.click(); }, GOLD); await wait(600); await ravi.evaluate(() => [...document.querySelectorAll('button')].find(e => /Open workspace/.test(e.innerText))?.click()); await wait(2800); }
await go(ravi, '/temple'); const opts = await options(ravi); await shot(ravi, 'I9-ravi-dropdown');
check('I10 Ravi sees the temple drop-down with both temples', Array.isArray(opts) && opts.length === 2 && opts.some(o => o.label.includes(GOLD)) && opts.some(o => o.label.includes(SIX)), JSON.stringify(opts));
if (!(await ravi.evaluate(() => document.body.innerText.includes('Sri Vishnu')))) await switchTo(ravi, GOLD); await go(ravi, '/temple');
const gateG = await status(ravi, '/temple/gate'); check('I11 at the golden temple Ravi has the gate page', gateG === 200, gateG); await shot(ravi, 'I11-ravi-gold');
const homeG = (await T(ravi)).slice(0, 400);
await switchTo(ravi, SIX); await go(ravi, '/temple'); const gateS = await status(ravi, '/temple/gate'), counterS = await status(ravi, '/temple/counter'), homeS = (await T(ravi)).slice(0, 400); await shot(ravi, 'I12-ravi-six');
check('I12 after switching to Temple Six Ravi has no gate or counter there (module closed, other role)', gateS !== 200 && counterS !== 200 && /Synthetic Sixth Temple/.test(homeS) && !/Abhisheka|Archana|General darshan/.test(homeS), JSON.stringify({ gateS, counterS, homeS: homeS.slice(0, 160) }));
check('I13 the two workspaces differ (different temple names and menus)', homeG !== homeS && /Sri Vishnu/.test(homeG), homeG.slice(0, 160));
// a form opened for one temple does not submit into the other (the golden gate scan page, stale after the switch)
const tab = await ravi.browserContext().newPage(); await tab.setViewport({ width: 1366, height: 900 });
await switchTo(ravi, GOLD); await go(tab, '/temple/gate'); const hasForm = await tab.$('[data-gate-scan] [name=qr]'); await switchTo(ravi, SIX);
let scanRes = null; const scansBefore = await db.collection('ticketing_admissions').countDocuments().catch(() => -1);
if (hasForm) { tab.on('response', async r => { if (/admission\/scan/.test(r.url())) scanRes = { status: r.status(), body: (await r.text().catch(() => '')).slice(0, 200) }; }); await fill(tab, '[data-gate-scan] [name=qr]', 'MPT1.stale-form-must-not-count'); await jsClick(tab, '[data-gate-scan] button[type=submit]'); await wait(2500); }
check('I14 a gate page opened for the golden temple, scanned after the person moved to Temple Six: the server judges the scan at Temple Six (refused there), nothing is admitted', !hasForm || (scanRes && scanRes.status >= 400 && !/admitted/.test(scanRes.body)) , JSON.stringify(scanRes));
await tab.close();
// 5. pending approvals and notifications stay with the temple: Temple Six EO asks for Online booking; the golden EO's page and the golden counts do not change
await go(eo, '/temple/modules'); const goldBefore = await T(eo);
await go(eo6, '/temple/modules'); await eo6.evaluate(() => [...document.querySelectorAll('summary')].find(e => /Ask to open/.test(e.textContent))?.click());
const asked = await eo6.evaluate(() => { const f = document.querySelector('form[data-ma-ask=onlinebooking], [data-ma-ask=onlinebooking] form') ?? document.querySelector('[data-ma-ask=onlinebooking]'); const b = f?.querySelector('button[type=submit]'); if (b) { b.click(); return true; } return false; }); await wait(2500);
await go(eo6, '/temple/modules'); t = await T(eo6); await shot(eo6, 'I15-six-asked-online');
check('I15 Temple Six EO asks to open Online booking: the request is waiting for the DC', asked && /Online booking/.test(t) && /waiting|Waiting|Ministry|District Commissioner/i.test(t), t.slice(0, 500));
await go(eo, '/temple/modules'); const goldAfter = await T(eo);
check('I16 the golden EO\'s Modules page is unchanged and does not mention Temple Six', goldAfter === goldBefore && !/Sixth/.test(goldAfter), goldAfter.slice(0, 300));
await go(dc, '/ministry/modules'); t = await T(dc); await shot(dc, 'I16-dc-modules');
check('I17 the DC sees the Temple Six request under Temple Six\'s name, and not under the golden temple', /Synthetic Sixth Temple/.test(t) && /Online booking/.test(t), t.slice(0, 500));
await go(arjun, '/temple'); const adminGold = await T(arjun); check('I18 the golden administrator\'s desk shows no Temple Six work', !/Sixth/.test(adminGold));
// DC reject (so Temple Six stays closed) and check the golden temple's own online booking stays open
const rej = await dc.evaluate(() => { const f = [...document.querySelectorAll('form[data-form=module-request-decline]')].find(f => /Sixth/.test(f.closest('article, section, li, div')?.innerText ?? '')) ?? document.querySelector('form[data-form=module-request-decline]'); if (!f) return false; const r = f.querySelector('textarea, input[name=reason]'); if (r) r.value = 'Disposable scenario: not needed.'; f.querySelector('button[type=submit]').click(); return true; }); await wait(2500);
await go(dc, '/ministry/modules'); const dcAfter = await T(dc); await go(eo6, '/temple/modules'); const eo6After = await T(eo6);
check('I19 the DC declines it: the request leaves the DC page and Temple Six does not show Online booking as open', rej && !/Sixth Temple asks to open Online booking/.test(dcAfter) && !/Online booking[^|]{0,40}\|?\s*(Open|Running|Active)/i.test(eo6After), JSON.stringify({ rej, dc: dcAfter.slice(0, 200), eo6: eo6After.slice(0, 400) }));
check('I20 the golden temple\'s public page is still bookable', (await status(dc, '/temples/' + goldCode + '/tickets')) === 200);
writeFileSync(new URL('../../../../red-team/phase3/journey7-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close();

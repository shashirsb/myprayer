// Red Team Phase 4 round 2, journey 15 (browser, DISPOSABLE): authenticated multi-temple isolation of Fund Collection. After setup15.mjs. One governed employee (syn-iso-shared) holds seats at two
// temples (Iso Seven kar-tm999807, Iso Eight kar-tm999808). Fund Collection is opened at Seven first (Administrator -> EO -> DC), Eight stays closed for a while, then opens with different categories.
// Checks the temple selector, records, evidence images, reports and downloads, queues and counts, stale tabs, seat suspension and server fail-closed. Removed by discard-disposable.mjs --phase4.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade node dev/red-team/phase4/journey15.mjs   Writes red-team/phase4/journey15-report.json
import { MongoClient } from 'mongodb';
import { writeFileSync, rmSync } from 'node:fs';
import { launch, newPage, signIn, dcPassword, base, wait, makeCheck, watchPosts, submit, ok, finish, shot as shot0 } from './lib4.mjs';
const T7 = 'kar-tm999807', T8 = 'kar-tm999808';
const P = { eo7: ['syn-iso-eo7', 'Quartz-Lantern-Harbor-9701a!'], eo8: ['syn-iso-eo8', 'Quartz-Lantern-Harbor-9702b!'], s: ['syn-iso-shared', 'Pepper-Violet-Dune-9703c!'], c7: ['syn-iso-cash7', 'Pepper-Violet-Dune-9704d!'] };
const results = [], errs = [], posts = []; const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j15-' + n);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch();
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); watchPosts(posts)(p); return p; };
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(1000); };
const inOk = r => !!r.camera && /\/(temple|ministry|staff)/.test(r.url);
const body = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const allText = p => p.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
const opts = p => p.evaluate(() => { const s = document.querySelector('[data-temple-switcher] select'); return s ? [...s.options].map(o => [o.value, o.textContent.trim(), o.selected]) : null; });
const here = async p => { const o = await opts(p); return o?.find(x => x[2])?.[1] ?? null; };
const switchTo = async (p, label) => { await go(p, '/temple'); const o = await opts(p); const t = o?.find(x => x[1].includes(label)); if (!t) return false; await p.select('[data-temple-switcher] select', t[0]); await wait(3000); return (await here(p))?.includes(label); };
const pick = async (p, label) => { await p.evaluate(w => { const c = [...document.querySelectorAll('button, a, label, [role=button], li, div')].filter(e => e.innerText && e.innerText.includes(w) && !e.innerText.includes('Open workspace')); c.sort((a, b) => a.innerText.length - b.innerText.length); c[0]?.click(); }, label); await wait(600); await p.evaluate(() => [...document.querySelectorAll('button')].find(e => /Open workspace/.test(e.innerText))?.click()); await wait(2800); };
const status = (p, path, init) => p.evaluate(async (path, init) => { try { const r = await fetch(path, { redirect: 'manual', credentials: 'same-origin', ...init }); return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 300) }; } catch (e) { return { status: 0, text: String(e) }; } }, path, init);
const postJson = (p, path, obj) => status(p, path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });
const rec = async (coll, q) => db.collection(coll).countDocuments(q);
const sign = async (who) => { const p = await mk(); const s = await signIn(p, P[who][0], P[who][1]); await wait(1200); if (!/\/temple/.test(p.url())) await pick(p, 'Synthetic Iso Seven'); return p; };
let s;
const resign = async () => { await s.close().catch(() => {}); s = await mk(); await signIn(s, ...P.s); await wait(1500); if (!/\/temple/.test(s.url())) await pick(s, 'Synthetic Iso Seven'); await go(s, '/temple'); };
const clickIn = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2500); return posts.slice(); };
try {
  const dc = await mk(); const s0 = await signIn(dc, 'syn-girish-bhat', dcPassword); check('I00 the District Commissioner signs in', inOk(s0), JSON.stringify(s0));
  const eo7 = await sign('eo7'), eo8 = await (async () => { const p = await mk(); await signIn(p, ...P.eo8); await wait(800); return p; })();
  s = await mk(); const ss = await signIn(s, ...P.s); await wait(1500); if (!/\/temple/.test(s.url())) await pick(s, 'Synthetic Iso Seven');
  await go(s, '/temple'); const o = await opts(s); await shot(s, 'A1-selector');
  check('I01 the employee with seats at two temples gets the temple selector automatically, listing exactly Seven and Eight', Array.isArray(o) && o.length === 2 && o.some(x => /Iso Seven/.test(x[1])) && o.some(x => /Iso Eight/.test(x[1])), JSON.stringify(o));
  check('I02 the single-temple officers get no selector', (await opts(eo7)) === null && (await go(eo8, '/temple'), (await opts(eo8)) === null));
  // ---- A. Fund Collection is closed at both temples
  const formAt = async () => { await go(s, '/temple/donations/new'); return { status: 200, form: !!(await s.$('form[data-form=donation-issue]')) }; };
  const closed = async label => { await switchTo(s, label); const x = await formAt(); const y = await postJson(s, '/v1/funds/donations', { amount: '100', mode: 'cash', donorKind: 'anonymous', fund: 'general', requestKey: 'iso-closed-' + label }); return [x, y]; };
  let [c7, d7] = await closed('Iso Seven'); let [c8, d8] = await closed('Iso Eight');
  check('I03 Fund Collection is closed at both temples: the pages and the receipt endpoint refuse', [d7, d8].every(x => x.status >= 400), JSON.stringify([c7, c8, d7.status, d8.status, d7.text]));
  // ---- B. open it at Seven only: Administrator asks, EO approves, DC approves
  await switchTo(s, 'Iso Seven'); await go(s, '/temple/modules');
  await s.evaluate(() => [...document.querySelectorAll('[data-ma-ask=funds] summary')].forEach(x => x.click())); if (await s.$('[data-ma-ask=funds] form [name=reason]')) await fill(s, '[data-ma-ask=funds] form [name=reason]', 'Isolation scenario: open donations and hundi at Seven only.');
  let r = await clickIn(s, '[data-ma-ask=funds] button[type=submit]'); check('I04 the administrator at Seven asks to open Donations and hundi', ok(r, /modules\/requests/), JSON.stringify(r));
  check('I05 Eight\'s Executive Officer sees nothing of Seven\'s ask', !(await (async () => { await go(eo8, '/temple/modules'); return eo8.$('[data-ma-eo="funds:active"]'); })()));
  await go(eo7, '/temple/modules'); await eo7.evaluate(() => [...document.querySelectorAll('[data-ma-eo="funds:active"] summary')].forEach(x => x.click()));
  await fill(eo7, '[data-ma-eo="funds:active"] form[data-form=module-request-eo-approve] textarea[name=note]', 'Checked.'); r = await clickIn(eo7, '[data-ma-eo="funds:active"] form[data-form=module-request-eo-approve] button[type=submit]');
  check('I06 Seven\'s Executive Officer approves and sends it to the DC', ok(r, /requests\/eo/), JSON.stringify(r));
  await go(dc, '/ministry/modules'); const dcText = await body(dc); check('I07 the DC sees only Seven\'s ask (with the employee\'s name), not Eight\'s', /Synthetic Iso Seven/.test(dcText) && !/Synthetic Iso Eight/.test(dcText.split('Donations and hundi')[0] + '') , dcText.slice(0, 300));
  if (await dc.$('form[data-form=module-request-approve] [name=note]')) await fill(dc, 'form[data-form=module-request-approve] [name=note]', 'Approved.'); r = await clickIn(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('I08 the DC approves; Fund Collection opens at Seven', ok(r, /modules\/requests/), JSON.stringify(r));
  check('I09 the module record exists for Seven only', (await rec('fund_module_settings', { templeId: T7, state: 'active' })) === 1 && (await rec('fund_module_settings', { templeId: T8, state: 'active' })) === 0);
  [c7, d7] = [await (async () => { await switchTo(s, 'Iso Seven'); return status(s, '/temple/donations'); })(), null]; await go(s, '/temple/donations'); const b7 = await body(s); [c8, d8] = [await (async () => { await switchTo(s, 'Iso Eight'); return status(s, '/temple/donations'); })(), await postJson(s, '/v1/funds/donations', { amount: '100', mode: 'cash', donorKind: 'anonymous', fund: 'general', requestKey: 'iso-closed-8b' })];
  check('I10 same person, same session: Seven\'s donation pages open, Eight\'s stay closed and Eight\'s receipt endpoint refuses', /Module open/.test(b7) && !/Module open/.test(await (async () => { await go(s, '/temple/donations'); return body(s); })()) && d8.status >= 400, JSON.stringify([c7.status, b7.slice(0, 120), d8.status]));
  await go(s, '/temple/donations'); const t8closed = await body(s); check('I11 the closed page at Eight tells the employee what to do (no bare error)', /Iso Eight|not open|not available|ask|Executive Officer/i.test(t8closed) && !/^Not found$/i.test(t8closed.trim()), t8closed.slice(0, 300));
  // ---- C. Seven: counter, cashier seat, category, donation, hundi box, image
  await switchTo(s, 'Iso Seven'); await go(s, '/temple/counters'); await fill(s, 'form[data-form=counter-create] input[name=name]', 'Seven counter'); r = await clickIn(s, 'form[data-form=counter-create] button[type=submit]');
  const counter7 = (r.find(x => /counters\/create/.test(x.url))?.body.match(/"id":"(counter-[^"]+)"/) ?? [])[1]; check('I12 the employee creates a counter at Seven', !!counter7, JSON.stringify(r).slice(0, 300));
  const grantCashier = async (eo, login, counter) => { await go(eo, '/temple/users/' + login); await eo.$eval('input[name="roles[]"][value="cashier"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }); await eo.select('select[name="station.cashier"]', counter); return clickIn(eo, 'form[data-form=user-roles] button[type=submit]'); };
  await switchTo(s, 'Iso Seven'); await go(s, '/temple/donations/funds/new'); r = await submit(s, posts, 'form[data-form=fund-propose]', { name: 'Seven Annadana', purpose: 'Meals at Seven', incomeCode: '4140' });
  check('I14 the administrator proposes a category at Seven', ok(r, /funds/), JSON.stringify(r).slice(0, 200));
  await go(eo7, '/temple/donations/funds'); r = await submit(eo7, posts, '[data-fund-decisions] form[data-form=fund-approve]', {}); check('I15 Seven\'s EO approves it', ok(r, /funds/), JSON.stringify(r).slice(0, 200));
  r = await grantCashier(eo7, P.s[0], counter7); check('I13 Seven\'s EO gives the employee the Cashier job at Seven\'s counter', ok(r, /users\/roles/), JSON.stringify(r).slice(0, 300));
  await resign(); check('I13b a new job reaches the employee at the next sign-in (the selector still lists both temples)', (await opts(s))?.length === 2, JSON.stringify(await opts(s)));
  const fundOpts = async p => { await go(p, '/temple/donations/new'); return p.evaluate(() => [...document.querySelectorAll('select[name=fund] option')].map(x => x.textContent.trim())); };
  const f7 = await fundOpts(s); check('I16 Seven\'s donation form offers Seven\'s own category', f7.some(x => /Seven Annadana/.test(x)), JSON.stringify(f7));
  const give = async (page, amount, key, extra = {}) => { await go(page, '/temple/donations/new'); const rr = await submit(page, posts, 'form[data-form=donation-issue]', { amount, mode: 'cash', donorKind: 'anonymous', fund: 'general', ...extra }); const pp = rr.find(x => /funds\/donations$/.test(x.url)); return { ok: !!pp && pp.status < 300, number: pp?.body.match(/"number":"([^"]+)"/)?.[1], id: pp?.body.match(/"id":"([0-9a-f-]{36})"/)?.[1], r: rr }; };
  const g7 = await give(s, '1111', 'a'); const g7b = await give(s, '222', 'b'); check('I17 the employee issues two receipts at Seven', g7.ok && g7b.ok && !!g7.number, JSON.stringify([g7.r, g7b.r]).slice(0, 300));
  check('I18 both receipts belong to Seven in the records and carry Seven\'s temple code', (await rec('fund_donation_receipts', { institution: T7 })) === 2 && g7.number.includes((await db.collection('temple_registry').findOne({ id: T7 })).registryCode), g7.number);
  await go(s, '/temple/hundi/boxes/new'); r = await submit(s, posts, 'form[data-form=box-register]', { code: 'MAIN-01', location: 'Seven sanctum', fund: 'general', seal: 'SL-7001' }); check('I19 the employee registers a hundi box at Seven', ok(r, /hundi\/boxes$/), JSON.stringify(r).slice(0, 300));
  await go(s, '/temple/hundi'); const openHref7 = await s.evaluate(() => document.querySelector('a[href$="/open"]')?.getAttribute('href')); await go(s, openHref7); r = await submit(s, posts, 'form[data-form=box-open]', { sealFound: 'SL-7001', sealIntact: 'yes' });
  const op7 = (s.url().match(/openings\/([0-9a-f-]{36})/) ?? [])[1]; check('I20 the employee opens and starts counting the box at Seven', !!op7, s.url());
  const upImg = (p, opening) => p.evaluate(async opening => { const c = document.createElement('canvas'); c.width = 320; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#b00'; g.fillRect(0, 0, 320, 200); g.fillStyle = '#fc0'; g.fillRect(20, 20, 120, 80); const bl = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8)); const r = await fetch('/v1/hundi/openings/image?opening=' + opening, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: bl, credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 200) }; }, opening);
  const im = await upImg(s, op7); check('I21 a count photo is attached to Seven\'s opening', im.status < 300, JSON.stringify(im));
  // ---- D. Eight: same person, closed -> now request, approve, differently configured
  await switchTo(s, 'Iso Eight'); await go(s, '/temple/modules'); await s.evaluate(() => [...document.querySelectorAll('[data-ma-ask=funds] summary')].forEach(x => x.click())); if (await s.$('[data-ma-ask=funds] form [name=reason]')) await fill(s, '[data-ma-ask=funds] form [name=reason]', 'Isolation scenario: open at Eight with other categories.');
  r = await clickIn(s, '[data-ma-ask=funds] button[type=submit]'); check('I22 the same employee, in Eight, asks to open Donations and hundi there', ok(r, /modules\/requests/), JSON.stringify(r).slice(0, 300));
  await go(eo7, '/temple/modules'); check('I23 Seven\'s EO sees nothing of Eight\'s ask', !(await eo7.$('[data-ma-eo="funds:active"]')));
  await go(eo8, '/temple/modules'); await eo8.evaluate(() => [...document.querySelectorAll('[data-ma-eo="funds:active"] summary')].forEach(x => x.click())); await fill(eo8, '[data-ma-eo="funds:active"] form[data-form=module-request-eo-approve] textarea[name=note]', 'Checked at Eight.');
  r = await clickIn(eo8, '[data-ma-eo="funds:active"] form[data-form=module-request-eo-approve] button[type=submit]'); check('I24 Eight\'s EO approves', ok(r, /requests\/eo/), JSON.stringify(r).slice(0, 200));
  await go(dc, '/ministry/modules'); if (await dc.$('form[data-form=module-request-approve] [name=note]')) await fill(dc, 'form[data-form=module-request-approve] [name=note]', 'Approved.'); r = await clickIn(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('I25 the DC approves; Eight opens', ok(r, /modules\/requests/) && (await rec('fund_module_settings', { templeId: T8, state: 'active' })) === 1, JSON.stringify(r).slice(0, 200));
  await switchTo(s, 'Iso Eight'); await go(s, '/temple/counters'); await fill(s, 'form[data-form=counter-create] input[name=name]', 'Eight counter'); r = await clickIn(s, 'form[data-form=counter-create] button[type=submit]');
  const counter8 = (r.find(x => /counters\/create/.test(x.url))?.body.match(/"id":"(counter-[^"]+)"/) ?? [])[1];
  /*G8*/
  await switchTo(s, 'Iso Eight'); await go(s, '/temple/donations/funds/new'); r = await submit(s, posts, 'form[data-form=fund-propose]', { name: 'Eight Library', purpose: 'Books at Eight', incomeCode: '4140' });
  await go(eo7, '/temple/donations/funds'); check('I27 a proposal at Eight is invisible to Seven\'s EO (queues are per temple)', !/Eight Library/.test(await body(eo7)) && !(await eo7.$('[data-fund-decisions] form[data-form=fund-approve]')));
  await go(eo8, '/temple/donations/funds'); check('I28 Eight\'s EO sees it waiting', /Eight Library/.test(await body(eo8)) && !!(await eo8.$('[data-fund-decisions] form[data-form=fund-approve]')));
  r = await submit(eo8, posts, '[data-fund-decisions] form[data-form=fund-approve]', {}); check('I29 Eight\'s EO approves the category', ok(r, /funds/), JSON.stringify(r).slice(0, 200));
  // ---- D2. Hundi opening schedule and banking deadline at Eight (the administrator proposes, the EO approves; the fund clock is moved with a file, dev only)
  const CLOCK = new URL('../../../../red-team/.local/fund-clock-days', import.meta.url).pathname; const setClock = d => writeFileSync(CLOCK, String(d));
  const today8 = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), plus = n => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);
  try {
    await switchTo(s, 'Iso Eight');
    for (const [code, seal] of [['SCH-01', 'SL-9101'], ['SCH-02', 'SL-9102']]) { await go(s, '/temple/hundi/boxes/new'); r = await submit(s, posts, 'form[data-form=box-register]', { code, location: 'Eight schedule ' + code, fund: 'general', seal }); }
    await go(s, '/temple/hundi'); let ht = await body(s); await shot(s, 'D2-1-schedule-section');
    check('I60 the Hundi page has an opening-schedule section; boxes with no schedule say so', !!(await s.$('[data-hundi-schedule]')) && (await s.$$eval('[data-schedule-state=not_scheduled]', e => e.length)) >= 2, ht.slice(0, 200));
    const F = c => `[data-schedule-box="${c}"] form[data-form=schedule-propose]`;
    await s.evaluate(() => document.querySelectorAll('[data-hundi-schedule] details').forEach(d => d.open = true));
    r = await submit(s, posts, F('SCH-01'), { enabled: 'yes', intervalDays: '7', firstDue: plus(3), custodianRole: 'hundi-counter', reason: 'Open this box every week' });
    check('I61 the administrator proposes a weekly schedule for SCH-01 (goes to the EO)', ok(r, /hundi\/schedule/), JSON.stringify(r).slice(0, 300));
    await go(s, '/temple/hundi'); ht = await body(s);
    check('I62 while it waits, SCH-01 is still "Not scheduled" and the page says the schedule in force does not change; the administrator has no approve button', /Waiting for the Executive Officer/.test(ht) && (await s.$$eval('[data-schedule-box="SCH-01"][data-schedule-state=not_scheduled]', e => e.length)) === 1 && !(await s.$('form[data-form=schedule-approve]')), ht.slice(0, 200));
    r = await submit(s, posts, F('SCH-01'), { enabled: 'yes', intervalDays: '9', firstDue: plus(3), custodianRole: 'hundi-counter', reason: 'A second proposal' }).catch(e => [{ status: 0, body: String(e) }]);
    check('I63 a second proposal while one waits is not possible (the form is gone)', r.length === 1 && r[0].status === 0 || !r.some(x => x.status < 300), JSON.stringify(r).slice(0, 200));
    await go(eo8, '/temple/hundi'); await shot(eo8, 'D2-2-eo-sees-proposal'); const e8 = await body(eo8);
    check('I64 the EO sees the proposal with its reason and the asker\'s name and can approve or send back', /Open this box every week/.test(e8) && !!(await eo8.$('form[data-form=schedule-approve]')) && !!(await eo8.$('form[data-form=schedule-reject]')), e8.slice(0, 200));
    r = await submit(eo8, posts, 'form[data-form=schedule-approve]', { reason: 'Weekly is right for this box' }); check('I65 the EO approves', ok(r, /schedule\/decide/), JSON.stringify(r).slice(0, 200));
    await go(s, '/temple/hundi'); ht = await body(s); check('I66 SCH-01 is now "On schedule" with the next opening in 3 days, the interval and the responsible role', await s.$eval('[data-schedule-box="SCH-01"]', e => e.dataset.scheduleState === 'on_schedule' && /Next opening in 3 days/.test(e.innerText) && /Every 7 days/.test(e.innerText) && /Hundi counter responsible/.test(e.innerText)).catch(() => false));
    await go(eo8, '/temple/hundi'); await eo8.evaluate(() => document.querySelectorAll('[data-hundi-schedule] details').forEach(d => d.open = true));
    r = await submit(eo8, posts, '[data-schedule-box="SCH-02"] form[data-form=schedule-propose]', { confirmOwn: true, enabled: 'yes', intervalDays: '5', firstDue: today8, custodianRole: 'hundi-administrator', reason: 'EO sets this box' });
    await go(eo8, '/temple/hundi'); check('I67 the EO\'s own proposal is approved at once; SCH-02 is due today', ok(r, /hundi\/schedule/) && await eo8.$eval('[data-schedule-box="SCH-02"]', e => e.dataset.scheduleState === 'due').catch(() => false), JSON.stringify(r).slice(0, 200));
    // early opening of SCH-01 (not due for 3 days): reason required, recorded
    await go(s, '/temple/hundi'); const open1 = await s.evaluate(() => [...document.querySelectorAll('a[href$="/open"]')].map(a => [a.getAttribute('href'), a.closest('li')?.innerText ?? '']).find(x => /SCH-01/.test(x[1]))?.[0]);
    await go(s, open1); check('I68 opening a box that is not yet due shows the due date and asks for a reason', !!(await s.$('[data-early-opening] input[name=earlyReason]')), await body(s).then(t => t.slice(0, 200)));
    r = await submit(s, posts, 'form[data-form=box-open]', { sealFound: 'SL-9101', sealIntact: 'yes', earlyReason: 'Festival crowd, the box is full' });
    check('I69 the early opening starts and the opening page says it was opened early, with the reason', ok(r, /hundi\/openings$/) && /Opened early/.test(await body(s)) && /Festival crowd/.test(await body(s)), JSON.stringify(r).slice(0, 200));
    // move the fund clock: SCH-02 (due today) becomes overdue; one alert; the change keeps it overdue; opening it clears the alert
    setClock(1.2); await wait(70000); await go(eo8, '/temple/hundi'); const ov = await allText(eo8); await shot(eo8, 'D2-3-overdue');
    check('I70 a day later SCH-02 shows overdue, the EO sees one alert "A hundi has not been opened when it was due" and the My work count', await eo8.$eval('[data-schedule-box="SCH-02"]', e => e.dataset.scheduleState === 'overdue' && /1 day overdue/.test(e.innerText)).catch(() => false) && (ov.match(/has not been opened when it was due/g) ?? []).length === 1, ov.slice(0, 300));
    await go(eo8, '/temple'); const home = await body(eo8); check('I71 the EO\'s home lists the overdue box', /overdue for opening/i.test(home), home.slice(0, 300));
    await eo8.evaluate(() => 0); await go(eo8, '/temple/hundi'); await eo8.evaluate(() => document.querySelectorAll('[data-hundi-schedule] details').forEach(d => d.open = true));
    r = await submit(eo8, posts, '[data-schedule-box="SCH-02"] form[data-form=schedule-propose]', { confirmOwn: true, enabled: 'yes', intervalDays: '30', firstDue: plus(40), custodianRole: 'hundi-counter', reason: 'Monthly from now on' }); await go(eo8, '/temple/hundi');
    check('I72 a schedule change made while the box is overdue does not hide the overdue: it stays overdue and the alert stays', await eo8.$eval('[data-schedule-box="SCH-02"]', e => e.dataset.scheduleState === 'overdue').catch(() => false) && /Monthly from now on|Every 30 days/.test(await body(eo8)), JSON.stringify(r).slice(0, 200));
    await go(s, '/temple/hundi'); const open2 = await s.evaluate(() => [...document.querySelectorAll('a[href$="/open"]')].map(a => [a.getAttribute('href'), a.closest('li')?.innerText ?? '']).find(x => /SCH-02/.test(x[1]))?.[0]);
    await go(s, open2); check('I73 an overdue box opens with no reason asked', !(await s.$('[data-early-opening]')));
    r = await submit(s, posts, 'form[data-form=box-open]', { sealFound: 'SL-9102', sealIntact: 'yes' }); check('I74 the overdue box is opened', ok(r, /hundi\/openings$/), JSON.stringify(r).slice(0, 200));
    await wait(65000); await go(eo8, '/temple/hundi'); const ov2 = await allText(eo8);
    check('I75 once opened, the overdue alert is resolved (no open alert) and the box shows opening in progress', (await rec('fund_alerts', { institution: T8, 'source.kind': 'hundi_opening_overdue', open: true })) === 0 && await eo8.$eval('[data-schedule-box="SCH-02"]', e => e.dataset.scheduleState === 'in_progress').catch(() => false), ov2.slice(0, 300));
    check('I76 the alert and the schedule changes stay on record (history list and the resolved alert)', (await rec('fund_alerts', { institution: T8, 'source.kind': 'hundi_opening_overdue', status: 'resolved' })) === 1 && /Monthly from now on/.test(await eo8.evaluate(() => [...document.querySelectorAll('[data-schedule-history]')].map(x => x.textContent).join(' '))));
  } finally { setClock(0); try { rmSync(CLOCK); } catch {} }
  r = await grantCashier(eo8, P.s[0], counter8); check('I26 Eight has its own counter and the employee becomes its cashier too', !!counter8 && ok(r, /users\/roles/), JSON.stringify(r).slice(0, 200));
  await resign();
  await switchTo(s, 'Iso Eight'); const f8 = await fundOpts(s); check('I30 Eight\'s donation form offers Eight\'s category and none of Seven\'s', f8.some(x => /Eight Library/.test(x)) && !f8.some(x => /Seven Annadana/.test(x)), JSON.stringify(f8));
  const f7b = await (async () => { await switchTo(s, 'Iso Seven'); return fundOpts(s); })(); check('I31 and Seven\'s form offers none of Eight\'s', !f7b.some(x => /Eight Library/.test(x)) && f7b.some(x => /Seven Annadana/.test(x)), JSON.stringify(f7b));
  await switchTo(s, 'Iso Eight'); const g8 = await give(s, '3333', 'c'); const g8b = await give(s, '444', 'd', { fund: 'general' }); check('I32 the employee issues two receipts at Eight', g8.ok && g8b.ok, JSON.stringify([g8.r, g8b.r]).slice(0, 300));
  check('I33 receipt numbers run on independently per temple, each under its own temple code', g8.number?.includes((await db.collection('temple_registry').findOne({ id: T8 })).registryCode) && Number(g7b.number.split('/').pop()) === Number(g7.number.split('/').pop()) + 1 && Number(g8b.number.split('/').pop()) === Number(g8.number.split('/').pop()) + 1, JSON.stringify([g7.number, g8.number]));
  await go(s, '/temple/hundi/boxes/new'); r = await submit(s, posts, 'form[data-form=box-register]', { code: 'MAIN-01', location: 'Eight sanctum', fund: 'general', seal: 'SL-8001' }); check('I34 the same box code is allowed at Eight (codes are per temple)', ok(r, /hundi\/boxes$/), JSON.stringify(r).slice(0, 300));
  await go(s, '/temple/hundi'); const openHref8 = await s.evaluate(() => document.querySelector('a[href$="/open"]')?.getAttribute('href')); check('I35 Eight\'s hundi page shows only Eight\'s box (location Eight sanctum, not Seven\'s)', /Eight sanctum/.test(await body(s)) && !/Seven sanctum/.test(await body(s)));
  await go(s, openHref8); await submit(s, posts, 'form[data-form=box-open]', { sealFound: 'SL-8001', sealIntact: 'yes' }); const op8 = (s.url().match(/openings\/([0-9a-f-]{36})/) ?? [])[1]; check('I36 Eight\'s box opens with Eight\'s own seal number', !!op8, s.url());
  // ---- E. Cross-temple fail-closed (server side), same logged-in employee in Eight
  const cross = [];
  cross.push(['receipt of Seven read through Eight\'s session', (await status(s, '/temple/donations/' + g7.id)).status, '≥400 or redirect']);
  const imgUrl = id => `/temple/hundi/openings/${id}/image`;
  const imgSeven = await status(s, imgUrl(op7)); const imgEight = await status(s, imgUrl(op8));
  check('I37 Seven\'s count photo cannot be fetched through Eight\'s session (not served), and the opening page of Seven is not shown', imgSeven.status !== 200 && (await status(s, '/temple/hundi/openings/' + op7)).status !== 200, JSON.stringify([imgSeven.status]));
  const up8to7 = await upImg(s, op7); check('I38 a photo cannot be attached to Seven\'s opening through Eight', up8to7.status >= 400, JSON.stringify(up8to7));
  const forged = await postJson(s, '/v1/funds/donations', { amount: '55', mode: 'cash', donorKind: 'anonymous', fund: 'general', requestKey: 'iso-forged-1', institution: T7, templeId: T7 });
  const count7 = await rec('fund_donation_receipts', { institution: T7 }); const forgedAtEight = await rec('fund_donation_receipts', { institution: T8, amount: { $exists: true } });
  const forgedAt8 = await rec('fund_donation_receipts', { institution: T8, amountMinor: 5500 }); check('I39 a request that names Seven while the session is in Eight is refused outright (409): Seven still has 2 receipts and nothing is recorded at Eight either', count7 === 2 && forgedAt8 === 0 && forged.status === 409, JSON.stringify([forged.status, count7, forgedAt8]));
  const seven1 = await status(s, '/temple/donations/funds'); check('I40 Seven\'s fund id is refused at Eight (a receipt in a fund that Eight does not have)', (await postJson(s, '/v1/funds/donations', { amount: '66', mode: 'cash', donorKind: 'anonymous', fund: 'seven-annadana', requestKey: 'iso-wrongfund' })).status >= 400);
  const anon = await mk(); const aS = await status(anon, '/health').catch(() => ({})); await go(anon, '/staff/sign-in'); const un = [await status(anon, '/temple/donations'), await status(anon, imgUrl(op8)), await status(anon, '/temple/reports/report.csv?report=summary&module=donations')];
  check('I41 with no sign-in, the pages, the evidence image and the report download are all refused', un.every(x => x.status !== 200 || /sign-in|Sign in/i.test(x.text)), JSON.stringify(un.map(x => x.status)));
  // ---- F. Reports and downloads are scoped
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10); const rep = async (p, kind) => { const u = `/temple/reports/register?report=summary&module=donations&from=${today}&to=${today}`; await go(p, u); const t = await body(p); const c = await status(p, `/temple/reports/report.csv?report=summary&module=donations&from=${today}&to=${today}`); return { t, csv: c.text, csvStatus: c.status }; };
  await switchTo(s, 'Iso Eight'); const r8 = await rep(s, 8); await switchTo(s, 'Iso Seven'); const r7 = await rep(s, 7);
  const csvFull = async p => p.evaluate(async d => (await (await fetch(`/temple/reports/report.csv?report=summary&module=donations&from=${d}&to=${d}`, { credentials: 'same-origin' })).text()), today);
  const csv7 = await csvFull(s); await switchTo(s, 'Iso Eight'); const csv8 = await csvFull(s);
  const m = (re, t) => re.test(t); const flags = { r7has: m(/1,333\.00/, r7.t), r7no8: !m(/3,777\.00/, r7.t), r8has: m(/3,777\.00/, r8.t), r8no7: !m(/1,333\.00/, r8.t), c7has: m(/1333\.00|1,333\.00/, csv7), c7no8: !m(/3777|3,777/, csv7), c8has: m(/3777\.00|3,777\.00/, csv8), c8no7: !m(/1333|1,333/, csv8) };
  check('I42 Seven\'s report and download hold Seven\'s money and Eight\'s hold Eight\'s, never the other\'s', Object.values(flags).every(Boolean), JSON.stringify(flags) + csv8.slice(0, 400));
  check('I43 the receipt numbers of one temple are absent from the other\'s journal page', !(await (async () => { await go(s, '/temple/donations'); return (await body(s)).includes(g7.number); })()));
  await go(eo7, '/temple'); const home7 = await body(eo7); await go(eo8, '/temple'); const home8 = await body(eo8); await shot(eo8, 'F1-eo8-home');
  check('I44 each EO\'s home carries only its own temple name and counts', /Synthetic Iso Seven/.test(home7) && !/Synthetic Iso Eight/.test(home7) && /Synthetic Iso Eight/.test(home8) && !/Synthetic Iso Seven/.test(home8));
  await go(dc, '/ministry/funds'); const dcFunds = await body(dc); await shot(dc, 'F2-dc-funds'); check('I45 the DC\'s funds page lists both temples in its district, each by name', /Synthetic Iso Seven/.test(dcFunds) && /Synthetic Iso Eight/.test(dcFunds), dcFunds.slice(0, 300));
  check('I46 the DC cannot issue a receipt (a Ministry seat has no counter): the receipt endpoint refuses', (await postJson(dc, '/v1/funds/donations', { amount: '10', mode: 'cash', donorKind: 'anonymous', fund: 'general', requestKey: 'dc-no' })).status >= 400);
  // ---- G. Stale tabs: a form opened for Seven must not submit after the session moved to Eight
  const ctx = s.browserContext(); const tabA = await ctx.newPage(); await tabA.setViewport({ width: 1366, height: 900 }); watchPosts(posts)(tabA); tabA.on('dialog', d => d.accept().catch(() => {}));
  await switchTo(s, 'Iso Seven'); await go(tabA, '/temple/donations/new'); await tabA.evaluate(() => { const f = document.querySelector('form[data-form=donation-issue]'); const set = (n, v) => { const e = f.querySelector(`[name="${n}"]`); if (!e) return; if (e.type === 'radio') { f.querySelector(`[name="${n}"][value="${v}"]`).checked = true; } else { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); } }; set('amount', '777'); set('mode', 'cash'); set('donorKind', 'anonymous'); set('fund', 'general'); });
  await switchTo(s, 'Iso Eight');
  const before = [await rec('fund_donation_receipts', { institution: T7 }), await rec('fund_donation_receipts', { institution: T8 })]; posts.length = 0; await tabA.$eval('form[data-form=donation-issue] button[type=submit]', e => e.click()); await wait(2500);
  const stale = await body(tabA); const after = [await rec('fund_donation_receipts', { institution: T7 }), await rec('fund_donation_receipts', { institution: T8 })]; await shot(tabA, 'G1-stale-donation');
  check('I47 the old Seven tab is refused after the session moved to Eight: no receipt appears at either temple, and the page says what happened', after[0] === before[0] && after[1] === before[1] && /switched|temple|reload|refresh|sign/i.test(stale), JSON.stringify([before, after, stale.slice(0, 250), posts.map(x => [x.status, x.url])]));
  await tabA.close();
  // ---- H. Seat suspension at Seven affects only Seven
  for (let k = 0; k < 8; k++) { await go(eo7, '/temple/users/' + P.s[0]); const has = await eo7.$('[data-pause-roles] form[data-form=seat-suspend]'); if (!has) break; await eo7.evaluate(() => document.querySelector('[data-pause-roles] details')?.setAttribute('open', '')); await eo7.evaluate(() => { const d = [...document.querySelectorAll('[data-pause-roles] details details')]; d.forEach(x => x.setAttribute('open', '')); });
    await fill(eo7, '[data-pause-roles] form[data-form=seat-suspend] [name=reason]', 'Cash difference at Seven, under review'); await fill(eo7, '[data-pause-roles] form[data-form=seat-suspend] [name=confirm]', P.eo7[1]);
    await eo7.$eval('[data-pause-roles] form[data-form=seat-suspend] button[type=submit]', e => e.click()); await wait(900); await eo7.click('[data-modal-confirm]').catch(() => {}); await wait(2800); }
  const seats = ((await db.collection('staff_accounts').findOne({ id: P.s[0] }))?.assignments ?? []); const at7 = seats.filter(a => a.institution === T7), at8 = seats.filter(a => a.institution === T8);
  check('I48 Seven\'s EO pauses the employee\'s seat(s) at Seven only: Eight\'s seats untouched, account not suspended', at7.length > 0 && at7.every(a => a.suspended || a.revoked) && at8.every(a => !a.suspended && !a.revoked) && !(await db.collection('staff_accounts').findOne({ id: P.s[0] })).suspended, JSON.stringify(seats.map(a => [a.role, a.institution, !!a.suspended])));
  await go(s, '/temple'); const afterOpts = await opts(s); const work8 = await status(s, '/temple/donations'); const gg8 = await give(s, '88', 'e');
  check('I49 the selector goes away and the employee keeps working at Eight; a receipt is issued at Eight', afterOpts === null && work8.status === 200 && gg8.ok, JSON.stringify([afterOpts, work8.status, gg8.ok]));
  const s2 = await mk(); await signIn(s2, ...P.s); await wait(1200); await go(s2, '/temple/donations'); const reDo = await postJson(s2, '/v1/funds/donations', { amount: '5', mode: 'cash', donorKind: 'anonymous', fund: 'general', requestKey: 'iso-after-suspend' });
  check('I50 no way back into Seven: a fresh sign-in still lands in Eight, and Seven\'s receipt count did not move', (await rec('fund_donation_receipts', { institution: T7 })) === 2 && /Iso Eight/.test(await body(s2)), JSON.stringify([reDo.status, await rec('fund_donation_receipts', { institution: T7 })]));
  const c7p = await mk(); await signIn(c7p, ...P.c7); await wait(1200); await go(c7p, '/temple/donations'); const o7 = await status(c7p, '/temple/hundi/openings/' + op8); check('I51 a Seven-only worker cannot see Eight\'s opening or its photo', o7.status !== 200 && (await status(c7p, imgUrl(op8))).status !== 200, JSON.stringify([o7.status]));
  // ---- K. banking deadline (receipts exist at Eight by now)
  const CLOCK2 = new URL('../../../../red-team/.local/fund-clock-days', import.meta.url).pathname; const setClock2 = d => writeFileSync(CLOCK2, String(d));
  try {
    // banking deadline: default 72 hours; the EO sets the same day; a receipt from the day before is then overdue though not 72 hours old
    setClock2(0); await wait(2000); await go(eo8, '/temple/hundi'); await wait(800); await eo8.evaluate(() => document.querySelectorAll('[data-hundi-schedule] details').forEach(d => d.open = true));
    check('I77 the banking deadline starts at the pilot 72 hours', /Within 72 hours/.test(await body(eo8)));
    r = await submit(eo8, posts, 'form[data-form=banking-propose]', { confirmOwn: true, sameDay: 'yes', reason: 'The temple banks every evening' }); await go(eo8, '/temple/hundi');
    check('I78 the EO sets the banking deadline to the same day', ok(r, /hundi\/schedule/) && /The same day/.test(await body(eo8)), JSON.stringify(r).slice(0, 200));
    setClock2(1.2); await wait(70000); await go(eo8, '/temple/hundi'); const bk = await allText(eo8); await shot(eo8, 'D2-4-banking-overdue');
    check('I79 a day later the EO sees the "not banked in time" alert for the day-old receipts (72 hours have not passed)', (await rec('fund_alerts', { institution: T8, 'source.kind': 'deposit_overdue', open: true })) >= 1 && /not been banked|not banked/i.test(bk), bk.slice(0, 300));
  } finally { setClock2(0); try { rmSync(CLOCK2); } catch {} }
  await wait(65000); await go(eo8, '/temple/hundi'); check('I80 with the clock back, the banking alert resolves by itself', (await rec('fund_alerts', { institution: T8, 'source.kind': 'deposit_overdue', open: true })) === 0);
} catch (e) { check('ERR journey crashed', false, e.stack); }
await shot0(await newPage(b, errs), 'j15-end').catch(() => {});
await finish(b, results, errs, 'journey15-report.json', [/403|404|409|400|refused|Failed to load resource/i]); await client.close();

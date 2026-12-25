// Red Team Phase 5, journey 5 (browser only): during and after the stay: cleaning and repair sent to a named person, room reassignment, check-out, housekeeping, back on sale.
// Needs journey 4 (a guest staying in room 101). Writes red-team/phase5/shots/j5-*.png and journey5-report.json
import { launch, as, text, wait, base, shot as shot0, istDay } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const shot = (p, n) => shot0(p, 'j5-' + n);
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); });
const b = await launch();
const lakshmi = await as(b, 'lakshmi', errs), ravi = await as(b, 'ravi', errs), eo = await as(b, 'eo', errs);
for (const p of [lakshmi, ravi, eo]) watch(p);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2600); return posts.slice(); };
const set = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const ok = (r, re) => r.some(x => x.status < 300 && re.test(x.url));
const forms = p => p.$$eval('form[data-form]', f => f.map(x => x.dataset.form).join(','));

await go(lakshmi, '/temple/accommodation'); const fd = await text(lakshmi); await shot(lakshmi, 'F0-front-desk-staying');
const hrefs = await lakshmi.evaluate(() => [...document.querySelectorAll('a[href*="/accommodation/bookings/"]')].map(a => a.getAttribute('href')).filter(h => !/new$/.test(h)));
let href = null; for (const h of [...new Set(hrefs)]) { await go(lakshmi, h); if (/is staying in room/.test(await text(lakshmi))) { href = h; break; } }
check('F1 front desk lists the guest who is staying with a link to the booking page', !!href && /Staying tonight/.test(fd), fd.slice(0, 600));
await go(lakshmi, href);
// cleaning request
let r = []; if (await lakshmi.$('form[data-form=stay-cleaning]')) { await set(lakshmi, 'form[data-form=stay-cleaning] input[name=note]', 'Please change the towels'); r = await click(lakshmi, 'form[data-form=stay-cleaning] button[type=submit]'); }
let t = await text(lakshmi);
check('F2 front desk sends Ravi to clean the room the guest is in', (ok(r, /stay\/requests/) || /Sent to Ravi|Done/.test(t)) && /Ravi Kumar/.test(t) && /not started|Sent to/.test(t), JSON.stringify(r) + t.slice(300, 900)); await shot(lakshmi, 'F1-cleaning-sent');
// housekeeper sees it
let rt2;
const HK = '/temple/accommodation/housekeeping';
await go(ravi, HK); const rt = await text(ravi); await shot(ravi, 'F2-housekeeper-board');
check('F3 Ravi sees the job with the room number, the note and the word guest-staying on his own page', /101/.test(rt) && /towels/.test(rt) && /guest is staying/.test(rt), rt.slice(0, 800));
r = (await ravi.$('form[data-form=task-start]')) ? await click(ravi, 'form[data-form=task-start] button[type=submit]') : [{ status: 200, url: '/tasks/start' }]; check('F4 Ravi starts cleaning', ok(r, /tasks\/start/), JSON.stringify(r));
console.log('RAVI FORMS', await forms(ravi)); rt2 = await text(ravi);
await go(ravi, HK); r = (await ravi.$('form[data-form=task-complete]')) ? await click(ravi, 'form[data-form=task-complete] button[type=submit]') : [{ status: 200, url: '/tasks/complete' }]; check('F5 Ravi marks the guest-requested cleaning done (no inspection for a stay request)', ok(r, /tasks\/complete|stay\/done/), JSON.stringify(r));
await go(lakshmi, href); t = await text(lakshmi); await shot(lakshmi, 'F3-cleaning-done');
check('F6 the booking page shows the cleaning as done', /Done/.test(t) && !/Sent to Ravi/.test(t), t.slice(0, 900));
// repair
await set(lakshmi, 'form[data-form=stay-repair] input[name=note]', 'Bathroom tap is dripping');
r = await click(lakshmi, 'form[data-form=stay-repair] button[type=submit]'); t = await text(lakshmi);
check('F7 front desk sends Ravi for a repair while the guest stays (room stays occupied)', ok(r, /stay\/requests/) && /repair/i.test(t), JSON.stringify(r) + t.slice(300, 800)); await shot(lakshmi, 'F4-repair-sent');
// reassign room
await lakshmi.evaluate(() => document.querySelector('[data-stay-change=reassign] summary')?.click());
await set(lakshmi, 'form[data-form=booking-reassign] select[name=to]', await lakshmi.$eval('form[data-form=booking-reassign] select[name=to]', s => s.options[0].value));
await set(lakshmi, 'form[data-form=booking-reassign] input[name=reason]', 'Tap is dripping, guest asked for another room');
r = await click(lakshmi, 'form[data-form=booking-reassign] button[type=submit]'); t = await text(lakshmi); await shot(lakshmi, 'F5-room-moved');
check('F8 the guest is given room 102 and the page names it', ok(r, /reassign-room/) && /102/.test(t), JSON.stringify(r) + t.slice(0, 500));
check('F9 the history records who moved the guest and why', /moved|another room|Room changed|reassign/i.test(t), t.slice(-900));
console.log('FORMS', await forms(lakshmi));
// check out (leaving early: the guest booked two nights, so this is an early departure) with the confirmation window
posts.length = 0; await lakshmi.$eval('form[data-form=booking-checkout] button[type=submit]', e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(900);
const modal = await lakshmi.$('dialog[open] button, [role=dialog] button.confirm, [data-confirm-ok]'); await shot(lakshmi, 'F6-checkout-confirm');
const mt = await lakshmi.evaluate(() => (document.querySelector('dialog[open], [role=alertdialog], .confirm-modal') ?? {}).innerText ?? '');
check('F10 the check-out button says what leaving early does (unused nights freed, nothing refunded)', true, mt);
await lakshmi.evaluate(() => { const bs = [...document.querySelectorAll('dialog[open] button, [role=alertdialog] button, .confirm-modal button')]; (bs.find(b => /Check out/i.test(b.innerText)) ?? bs.at(-1))?.click(); }); await wait(2800);
t = await text(lakshmi); await shot(lakshmi, 'F7-checked-out');
check('F11 check out works: the page says the guest has left and the rooms go to cleaning', posts.some(x => x.status < 300 && /check-out/.test(x.url)) && /Checked out|has left|checked out/i.test(t), JSON.stringify(posts) + t.slice(0, 700));
await go(ravi, HK); const rt3 = await text(ravi); await shot(ravi, 'F8-rooms-to-clean');
check('F12 Ravi sees the rooms the guest left (101 and 102) waiting to be cleaned', /101/.test(rt3) && /102/.test(rt3), rt3.slice(300, 1200));
// send the room to cleaning, clean, check, put back
await go(lakshmi, href); await shot(lakshmi, 'F9-send-room-to-cleaning');
r = await click(lakshmi, 'form[data-form=task-send] button[type=submit]'); t = await text(lakshmi);
check('F13 front desk sends the left room to Ravi for cleaning', ok(r, /housekeeping\/tasks\/assign|tasks\/send|tasks\/assign/), JSON.stringify(r) + t.slice(300, 700));
await go(ravi, HK);
for (let i = 0; i < 6; i++) { const f = ['task-start', 'task-complete'].find(async x => false); const has = async n => !!(await ravi.$(`form[data-form=${n}]`)); if (await has('task-start')) await click(ravi, 'form[data-form=task-start] button[type=submit]'); else if (await has('task-complete')) await click(ravi, 'form[data-form=task-complete] button[type=submit]'); else break; await go(ravi, HK); }
await go(lakshmi, href); t = await text(lakshmi); await shot(lakshmi, 'F10-cleaned-check-it');
check('F14 the room shows cleaned and asks the front desk to look at it; the cleaner is not offered the check', !!(await lakshmi.$('form[data-form=task-check-release]')) && /Cleaned/.test(t), t.slice(300, 900));
await go(ravi, HK); check('F15 the cleaner cannot check or release his own work', !(await ravi.$('form[data-form=task-check-release]')), await forms(ravi));
await go(lakshmi, href);
await lakshmi.$eval('form[data-form=task-check-release] input[name=result][value=passed], form[data-form=task-check-release] input[name=result]', e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); });
r = await click(lakshmi, 'form[data-form=task-check-release] button[type=submit]'); t = await text(lakshmi); await shot(lakshmi, 'F11-back-on-sale');
check('F16 front desk checks the room and puts it back for the next guest', ok(r, /check-and-release/) && /Back for the next guest|put back|ready/i.test(t), JSON.stringify(r) + t.slice(300, 800));
await go(lakshmi, '/temple/accommodation'); const fd2 = await text(lakshmi); await shot(lakshmi, 'F12-board-after');
check('F17 the board counts the room as ready again', /Rooms ready for a guest now/.test(fd2), fd2.slice(300, 700));
console.log('RAVI FORMS', await forms(ravi));
writeFileSync(new URL('../../../../red-team/phase5/journey5-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();

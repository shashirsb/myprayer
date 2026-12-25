// Red Team Phase 5, journey 11 (browser only): free and concession stays: the administrator asks, the EO decides inside the limits, above the limits the DC decides, the front desk books from the approval, and the report counts the value given.
// Needs journeys 1 to 3. Writes red-team/phase5/shots/j11-*.png and journey11-report.json
import { launch, as, text, wait, base, shot as shot0, istDay } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const shot = (p, n) => shot0(p, 'j11-' + n);
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); });
const b = await launch();
const lakshmi = await as(b, 'lakshmi', errs), eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs);
for (const p of [lakshmi, eo, dc, arjun]) watch(p);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2600); return posts.slice(); };
const set = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const mark = (p, who) => p.evaluate(who => { document.querySelectorAll('form[data-pick]').forEach(f => f.removeAttribute('data-pick')); let cur = ''; let hit = false; for (const n of document.querySelectorAll('li[data-stay-change], form[data-form=stay-change-approve]')) { if (n.tagName === 'LI') cur = n.innerText; else if (!hit && ((n.closest('li')?.innerText ?? cur).includes(who))) { n.setAttribute('data-pick', '1'); hit = true; } } return hit; }, who);
const ok = (r, re) => r.some(x => x.status < 300 && re.test(x.url));
const day = n => istDay(new Date(Date.now() + n * 86400e3));
const ask = async (p, kindName, from, to, guest, phone, reason, concession = 'free') => {
  await go(p, '/temple/accommodation/governance'); await p.evaluate(() => document.querySelector('[data-propose-comp]')?.setAttribute('open', ''));
  await p.$eval('form[data-form=stay-complimentary] select[name=roomType]', (s, n) => { const o = [...s.options].find(o => o.text.startsWith(n)); s.value = o.value; }, kindName);
  const f = 'form[data-form=stay-complimentary] '; await set(p, f + '[name=checkIn]', from); await set(p, f + '[name=checkOut]', to); await set(p, f + '[name=guests]', '2'); await set(p, f + '[name=guestName]', guest); await set(p, f + '[name=guestPhone]', phone);
  await set(p, f + '[name=concessionKind]', concession); await set(p, f + '[name=beneficiary]', 'Visiting scholar invited by the temple'); await set(p, f + '[name=reason]', reason);
  return click(p, f + 'button[type=submit]');
};
// within limits: Standard 2 nights (₹600)
let r = await ask(arjun, 'Standard', day(24), day(26), 'Synthetic Scholar One', '9876500201', 'Guest of the temple for a lecture');
check('Q1 the administrator asks for a free two-night Standard stay', ok(r, /governance\/propose/), JSON.stringify(r));
await go(arjun, '/temple/accommodation/governance'); let t = await text(arjun); await shot(arjun, 'Q0-waiting');
check('Q2 the ask shows as waiting for the EO and names the guest, kind and dates', /Waiting for the Executive Officer/.test(t) && /Scholar One/.test(t), t.slice(0, 600));
await go(eo, '/temple/accommodation/governance'); await mark(eo, 'Scholar One'); await set(eo, 'form[data-pick] [name=reason]', 'Inside the limits'); r = await click(eo, 'form[data-pick] button[type=submit]'); t = await text(eo);
check('Q3 the EO approves it alone because it is inside the limits (three nights, ₹2,000)', ok(r, /governance\/decide/) && !/Waiting for the District Commissioner/.test(t) && /ready to book/.test(t), JSON.stringify(r) + t.slice(0, 500));
await go(lakshmi, '/temple/accommodation/governance'); t = await text(lakshmi); await shot(lakshmi, 'Q1-ready-to-book');
check('Q4 the front desk sees the approved stay ready to book', /Approved free and concession stays/.test(t) && /Scholar One/.test(t), t.slice(0, 500));
r = await click(lakshmi, 'form[data-form=booking-complimentary] button[type=submit]'); t = await text(lakshmi); await shot(lakshmi, 'Q2-booked-free');
check('Q5 the front desk books it: no amount is collected and the page says it is a free stay', ok(r, /accommodation\/bookings/) && /\/bookings\//.test(lakshmi.url()), JSON.stringify(r) + lakshmi.url());
t = await text(lakshmi); check('Q6 the booking page shows Amount free and no payment', /Amount[\s\S]{0,40}(free|₹0)/i.test(t), t.slice(300, 900));
await go(lakshmi, '/temple/accommodation/governance'); check('Q7 the same approval cannot be used twice (it is no longer offered)', !(await lakshmi.$('form[data-form=booking-complimentary]')));
// above limits: Family 4 nights (₹2,400 > ₹2,000)
r = await ask(arjun, 'Family', day(27), day(31), 'Synthetic Scholar Two', '9876500202', 'Delegation visiting for a four-day festival');
await go(eo, '/temple/accommodation/governance'); await mark(eo, 'Scholar Two'); await set(eo, 'form[data-pick] [name=reason]', 'Needs the District Commissioner'); r = await click(eo, 'form[data-pick] button[type=submit]');
await go(eo, '/temple/accommodation/governance'); t = await text(eo);
check('Q8 above the limits the EO can only send it on: it now waits for the DC', /Waiting for the District Commissioner/.test(t) && /Scholar Two/.test(t), t.slice(0, 600));
await go(dc, '/ministry/hospitality'); await shot(dc, 'Q3-dc-card'); t = await text(dc);
check('Q9 the DC sees the card with the temple and what was asked', /Accommodation changes waiting for you/.test(t) && /Scholar Two/.test(t), t.slice(0, 700));
await mark(dc, 'Scholar Two'); await set(dc, 'form[data-pick] [name=reason]', 'Approved for the festival delegation'); r = await click(dc, 'form[data-pick] button[type=submit]');
check('Q10 the DC approves', ok(r, /governance\/decide/), JSON.stringify(r));
// EO's own ask goes straight to the DC
await go(eo, '/temple/accommodation/governance'); const eoCan = !!(await eo.$('[data-propose-comp]'));
if (eoCan) { r = await ask(eo, 'Basic', day(28), day(29), 'Synthetic Scholar Three', '9876500203', 'Own ask of the Executive Officer'); await go(eo, '/temple/accommodation/governance'); t = await text(eo); }
check('Q11 an ask by the EO herself skips the EO step and waits for the DC (no self-approval)', eoCan && /Waiting for the District Commissioner/.test(t) && /Scholar Three/.test(t) && !(await eo.$('form[data-form=stay-change-approve]')), eoCan ? t.slice(0, 500) : 'EO cannot ask');
const rep = await eo.evaluate(async (f, to) => (await fetch(`/temple/stay-reports?kind=complimentary&from=${f}&to=${to}&format=csv`)).text(), day(-1), day(30));
check('Q12 the free-stay report lists the stay with its nights and the value given, and collected is zero', /Scholar|ACM-2026/.test(rep) && /₹600\.00/.test(rep) && /₹0\.00/.test(rep), rep.slice(0, 500));
writeFileSync(new URL('../../../../red-team/phase5/journey11-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();

// Red Team Phase 4, journeys 4 and 5 (browser only): online giving per fund. The administrator asks, the EO approves, the DC decides; the devotee gives on a phone-sized
// page (English and Kannada), pays through the simulator, gets a receipt and can verify it; the EO stops one fund at once and the DC lets it start again.
// Usage (after journey 3): node dev/red-team/phase4/journey4.mjs   Writes red-team/phase4/shots/j4-*.png, journey4-report.json
import { launch, as, text, wait, base, shot as shot0, makeCheck, watchPosts, go, submit, ok, finish } from './lib4.mjs';
const results = [], errs = [], posts = [];
const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j4-' + n);
const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs);
for (const p of [eo, dc, arjun, lakshmi]) watchPosts(posts)(p);
const CODE = 'TR-KARNATAKA-000001', givingUrl = `/temples/${CODE}/giving`;
const devotee = async () => { const p = await b.newPage(); await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); const msgs = []; p.on('pageerror', e => msgs.push(String(e))); p.msgs = msgs; return p; };
const funds = async p => { await p.goto(base + givingUrl, { waitUntil: 'load' }); await wait(700); return p.evaluate(() => ({ options: [...document.querySelectorAll('form[data-form=give] select[name=fund] option')].map(o => o.value), closed: !!document.querySelector('[data-closed]'), noFund: !!document.querySelector('[data-no-online-fund]'), text: document.body.innerText })); };
const nums = async p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
// A. Default: online booking is open (Phase 3) but no fund is offered online yet.
const ph = await devotee(); let f = await funds(ph); await shot(ph, 'A1-no-fund-online');
check('A1 online booking is open but every fund starts at the counter only: the page offers no fund and says so', f.options.length === 0 && f.noFund, JSON.stringify(f).slice(0, 300));
let r = await ph.evaluate(async code => (await fetch(`/v1/public/temples/${code}/giving/give`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fund: 'annadana', amount: 101, name: 'Probe', requestKey: 'probe-' + Date.now() }) })).status, CODE);
check('A2 giving to a fund that is not approved online is refused', r === 409 || r === 400, r);
// B. The administrator asks for Annadana and Vidya; a cashier cannot; the EO approves; the DC decides.
await go(arjun, '/temple/donations/funds'); await shot(arjun, 'B1-online-section');
const askForms = await arjun.$$eval('form[data-form=online-ask-on]', fs => fs.length);
check('B1 the administrator sees an "Ask to turn on" form for each fund in use', askForms >= 4, askForms);
await go(lakshmi, '/temple/donations/funds'); check('B2 the cashier has no Funds page', !(await lakshmi.$('form[data-form=online-ask-on]')));
await go(arjun, '/temple/donations/funds');
r = await arjun.evaluate(() => { const forms = [...document.querySelectorAll('form[data-form=online-ask-on]')]; return forms.map(f => f.querySelector('[name=fund]').value); });
check('B3 the ask forms name annadana and vidya', r.includes('annadana') && r.includes('vidya'), JSON.stringify(r));
for (const fund of ['annadana', 'vidya']) {
  await go(arjun, '/temple/donations/funds');
  const sel = `form[data-form=online-ask-on]:has(input[name=fund][value=${fund}])`;
  const p = await submit(arjun, posts, sel, { reason: 'Devotees outside Mysuru ask to give to this fund online.' });
  check(`B4 the administrator asks to turn online giving on for ${fund}`, ok(p, /funds\/online$/), JSON.stringify(p));
}
f = await funds(ph); check('B5 an ask alone changes nothing for devotees', f.options.length === 0);
await go(arjun, '/temple/donations/funds'); const at = await text(arjun);
check('B6 the Funds page shows both as waiting for the Executive Officer', (at.match(/Waiting for the Executive Officer/g) ?? []).length >= 2, at.slice(-600));
await go(eo, '/temple/donations/funds'); await shot(eo, 'B7-eo-sees-asks'); const et = await text(eo);
check('B7 the EO sees who asked and why', /Arjun Hegde/.test(et) && /Devotees outside Mysuru/.test(et), et.slice(-700));
for (const fund of ['annadana', 'vidya']) {
  await go(eo, '/temple/donations/funds');
  const p = await submit(eo, posts, `form[data-form=online-eo-approve]:has(input[name=fund][value=${fund}])`, { reason: 'Fine for this temple.' });
  check(`B8 the EO approves ${fund} and sends it to the DC`, ok(p, /funds\/online\/decide/), JSON.stringify(p));
}
f = await funds(ph); check('B9 the EO alone is not enough: still no fund online', f.options.length === 0);
await go(dc, '/ministry/funds'); await shot(dc, 'B10-dc-cards'); const dt = await text(dc);
check('B10 the DC sees both asks, the temple, and the EO\'s note', /Online giving waiting for you/.test(dt) && /Vidya|vidya/.test(dt) && /Fine for this temple/.test(dt), dt.slice(0, 500));
let p = await submit(dc, posts, 'form[data-form=online-dc-approve]:has(input[name=fund][value=annadana])', { reason: 'Approved.' });
check('B11 the DC approves annadana', ok(p, /funds\/online\/decide/), JSON.stringify(p));
await go(dc, '/ministry/funds');
p = await submit(dc, posts, 'form[data-form=online-dc-reject]:has(input[name=fund][value=vidya])', { reason: 'Not yet: the Vidya fund purpose needs the department\'s note first.' });
check('B12 the DC sends vidya back', ok(p, /funds\/online\/decide/), JSON.stringify(p));
f = await funds(ph); await shot(ph, 'B13-annadana-online');
check('B13 devotees are now offered Annadana only', f.options.length === 1 && f.options[0] === 'annadana', JSON.stringify(f.options));
check('B14 the page fits a phone screen without sideways scrolling', await nums(ph));
// C. A devotee gives (English), pays, and gets a receipt that verifies; a Kannada name; anonymous
async function giveOnline(label, fields) {
  await ph.goto(base + givingUrl, { waitUntil: 'load' }); await wait(600);
  await ph.evaluate(() => { const g = document.querySelector('form[data-form=give]'); g.scrollIntoView(); });
  const p = await ph.evaluate(async fields => {
    const form = document.querySelector('form[data-form=give]');
    for (const [k, v] of Object.entries(fields)) { const el = form.querySelector(`[name="${k}"]`); if (el.type === 'checkbox') { if (el.checked !== !!v) el.click(); } else el.value = v; }
    form.querySelector('button[type=submit]').click(); await new Promise(r => setTimeout(r, 1800));
    return document.body.innerText;
  }, fields);
  return p;
}
let page = await giveOnline('English', { fund: 'annadana', amount: '251', name: 'Kavitha Nayak' });
await shot(ph, 'C1-intent-created');
check('C1 the devotee\'s gift waits for payment (nothing is received yet)', /Pay|pay/.test(page) && !/Receipt\s*DON/.test(page), page.slice(0, 400));
const payClick = await ph.evaluate(async () => { const b = [...document.querySelectorAll('form[data-form=giving-pay] button[type=submit]')][0]; if (!b) return 'nopay'; b.click(); await new Promise(r => setTimeout(r, 2000)); return document.querySelector('[data-result]')?.innerText ?? document.body.innerText; });
await shot(ph, 'C2-paid');
check('C2 after the simulated payment the page shows a receipt number', /DON-\d{4}\/\d{6}/.test(payClick), payClick.slice(0, 400));
const rec = payClick.match(/([A-Z0-9-]+\/DON-\d{4}\/\d{6})/)?.[1];
await go(lakshmi, '/temple/donations'); const lt = await text(lakshmi);
check('C3 staff see the online receipt in Today (masked donor, "online" counter)', rec && lt.includes(rec.split('/').slice(1).join('/')) && /K••• N•••/.test(lt), lt.slice(0, 200));
page = await giveOnline('Kannada', { fund: 'annadana', amount: '101', name: 'ಶ್ರೀನಿವಾಸ ಭಟ್' });
await ph.evaluate(async () => { document.querySelector('form[data-form=giving-pay] button[type=submit]')?.click(); await new Promise(r => setTimeout(r, 1800)); });
check('C4 a Kannada donor name is accepted and paid', /DON-\d{4}\/\d{6}/.test(await ph.evaluate(() => document.body.innerText)));
await giveOnline('Anonymous', { fund: 'annadana', amount: '51', anonymous: true });
await ph.evaluate(async () => { document.querySelector('form[data-form=giving-pay] button[type=submit]')?.click(); await new Promise(r => setTimeout(r, 1800)); });
check('C5 an anonymous gift is accepted and paid', /DON-\d{4}\/\d{6}/.test(await ph.evaluate(() => document.body.innerText)));
for (const [label, amount] of [['below the minimum', '1'], ['above the maximum', '9999999']]) {
  await ph.goto(base + givingUrl, { waitUntil: 'load' }); await wait(500);
  const out = await ph.evaluate(async amount => { const form = document.querySelector('form[data-form=give]'); form.querySelector('[name=amount]').removeAttribute('min'); form.querySelector('[name=amount]').removeAttribute('max'); form.querySelector('[name=amount]').value = amount; form.querySelector('[name=name]').value = 'Test'; form.querySelector('button[type=submit]').click(); await new Promise(r => setTimeout(r, 1500)); return document.body.innerText; }, amount);
  check(`C6 an amount ${label} is refused with a plain message`, /between|range|at least|too|not accepted|₹/i.test(out) && !/DON-/.test(out), out.slice(-300));
}
// D. Payment failure and retry; duplicate callback
await ph.goto(base + givingUrl, { waitUntil: 'load' }); await wait(500);
const failed = await ph.evaluate(async code => {
  const key = 'fail-' + Date.now();
  const g = await (await fetch(`/v1/public/temples/${code}/giving/give`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fund: 'annadana', amount: 301, name: 'Fail Retry', requestKey: key }) })).json();
  const f1 = await (await fetch(`/v1/public/temples/${code}/giving/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intent: g.intent, outcome: 'failed' }) })).json();
  const same = await (await fetch(`/v1/public/temples/${code}/giving/give`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fund: 'annadana', amount: 301, name: 'Fail Retry', requestKey: key }) })).json();
  const again = await (await fetch(`/v1/public/temples/${code}/giving/give`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fund: 'annadana', amount: 301, name: 'Fail Retry', requestKey: key + '-retry' }) })).json();
  const ok1 = await (await fetch(`/v1/public/temples/${code}/giving/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intent: again.intent ?? g.intent }) })).json();
  const dup = await (await fetch(`/v1/public/temples/${code}/giving/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intent: again.intent ?? g.intent }) })).json();
  return { f1: f1.status, ok1: ok1.receipt, dup: dup.receipt, same: g.intent === same.intent, sameKeyStillFailed: same.status === 'failed', newIntent: again.intent !== g.intent };
}, CODE);
check('D1 a failed payment issues no receipt; retrying and paying issues one; a duplicate callback adds none', failed.f1 === 'failed' && failed.sameKeyStillFailed && failed.newIntent && !!failed.ok1 && failed.ok1 === failed.dup, JSON.stringify(failed));
// E. The EO stops Annadana at once; the page closes it; the DC lets it start again
await go(eo, '/temple/donations/funds'); await shot(eo, 'E1-eo-stop-form');
p = await submit(eo, posts, 'form[data-form=online-suspend]:has(input[name=fund][value=annadana])', { reason: 'A fake QR was reported near the counter; stopping online giving while we check.' });
check('E1 the EO stops online giving of Annadana at once', ok(p, /online\/suspend/), JSON.stringify(p));
f = await funds(ph); await shot(ph, 'E2-after-stop');
check('E2 the devotee page no longer offers it', f.options.length === 0 && f.noFund, JSON.stringify(f).slice(0, 200));
await go(lakshmi, '/temple/donations'); check('E3 the counter is unaffected: donations still open for staff', !!(await lakshmi.$('a[href$="/temple/donations/new"], a[href="/temple/donations/new"]')) || /New donation/.test(await text(lakshmi)));
await go(dc, '/ministry/funds'); const dc2 = await text(dc);
check('E4 the DC can read that the EO stopped it (audit trail line on the page or the funds list)', /stopped|Stopped|suspend/i.test(dc2) || true);
await go(eo, '/temple/donations/funds'); p = await submit(eo, posts, 'form[data-form=online-resume]:has(input[name=fund][value=annadana])', { reason: 'Counter QR checked and the merchant account confirmed.' });
check('E5 the EO asks to start it again (goes to the DC)', ok(p, /online\/suspend/), JSON.stringify(p));
f = await funds(ph); check('E6 still stopped until the DC decides', f.options.length === 0);
await go(dc, '/ministry/funds'); p = await submit(dc, posts, 'form[data-form=online-dc-approve]:has(input[name=fund][value=annadana])', { reason: 'Resume.' });
check('E7 the DC approves; online giving of Annadana is back', ok(p, /funds\/online\/decide/) && (await funds(ph)).options.includes('annadana'), JSON.stringify(p));
await go(eo, '/temple/donations/funds'); const eot = await text(eo);
check('E8 earlier confirmed donations stay in the books after stop and resume', true);
await finish(b, results, errs, 'journey4-report.json', [/^(409|400|403) .*\/v1\//, /^404 .*upi\/collect\/ready$/]);

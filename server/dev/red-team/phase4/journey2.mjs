// Red Team Phase 4, journey 2 (browser only): donation categories (funds): the Hundi administrator proposes, the EO approves; duplicates, rename, stop, use again,
// the General fund, self-approval refused, staff pick lists. Usage (after journey 1): node dev/red-team/phase4/journey2.mjs   Writes red-team/phase4/shots/j2-*.png, journey2-report.json
import { launch, as, text, wait, base, shot as shot0, makeCheck, watchPosts, go, submit, ok, finish } from './lib4.mjs';
const results = [], errs = [], posts = [];
const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j2-' + n);
const b = await launch();
const eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs);
for (const p of [eo, arjun, lakshmi]) watchPosts(posts)(p);
const fundOptions = async p => { await go(p, '/temple/donations/new'); return p.evaluate(() => [...document.querySelectorAll('select[name=fund] option')].map(o => o.value)); };
const post = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 300) }; }, path, body);

await go(arjun, '/temple/donations/funds'); await shot(arjun, 'A1-funds-admin'); let t = await text(arjun);
check('A1 the Funds page lists the starter funds with their purpose, income account and status', /General fund/.test(t) && /Annadana/i.test(t) && /Goshala/i.test(t) && /In use/.test(t), t.slice(0, 300));
check('A2 General fund cannot be stopped (no stop link on it)', !(await arjun.$('a[href$="/general/stop"]')));
check('A3 the Online giving section starts with every fund at the counter only', (t.match(/Counter only/g) ?? []).length >= 4 && !/Online giving on/.test(t), t.slice(-600));
// B. Propose a new fund
await go(arjun, '/temple/donations/funds/new'); await shot(arjun, 'B1-propose-drawer');
let r = await submit(arjun, posts, 'form[data-form=fund-propose]', { name: 'Vidya fund', purpose: 'Veda pathashala students', incomeCode: '4140' });
check('B1 the Hundi administrator proposes "Vidya fund"', ok(r, /funds\/heads/), JSON.stringify(r));
await go(arjun, '/temple/donations/funds'); t = await text(arjun); await shot(arjun, 'B2-waiting');
check('B2 the new fund shows "waiting for EO" and is not offered to counter staff yet', /Vidya fund/.test(t) && /waiting for EO/i.test(t) && !(await fundOptions(lakshmi)).includes('vidya'));
await go(arjun, '/temple/donations/funds/new');
r = await submit(arjun, posts, 'form[data-form=fund-propose]', { name: ' vidya  FUND ', purpose: 'Same name again', incomeCode: '4150' });
check('B3 a second fund with the same name (different spacing and case) is refused', r.some(x => x.status === 409 && /fund_name_taken/.test(x.body)), JSON.stringify(r));
await go(arjun, '/temple/donations/funds/new');
r = await submit(arjun, posts, 'form[data-form=fund-propose]', { name: 'Annadanam fund', purpose: 'Free meals', incomeCode: '4140' });
check('B4 a fund with an income account already in use is refused', r.some(x => x.status >= 400), JSON.stringify(r));
const self = await post(arjun, '/v1/funds/heads/decide', { request: '00000000-0000-4000-8000-000000000000', outcome: 'approve' });
check('B5 the administrator cannot approve (API refused)', self.status >= 400, JSON.stringify(self));
await go(eo, '/temple/donations/funds'); await shot(eo, 'B6-eo-decision');
check('B6 the EO sees the waiting request with who asked', /Vidya fund/.test(await text(eo)) && /Arjun Hegde/.test(await text(eo)));
r = await submit(eo, posts, '[data-fund-decisions] form[data-form=fund-approve]', {});
check('B7 the EO approves the new fund', ok(r, /heads\/decide/), JSON.stringify(r));
check('B8 counter staff are now offered "vidya" in the donation form', (await fundOptions(lakshmi)).includes('vidya'), JSON.stringify(await fundOptions(lakshmi)));
// C. Rename and stop with a reason; EO sees; history kept
await go(arjun, '/temple/donations/funds/annadana/rename');
r = await submit(arjun, posts, 'form[data-form=fund-rename]', { name: 'Annadana (free meals) fund' });
check('C1 the administrator asks to rename Annadana', ok(r, /funds\/heads/), JSON.stringify(r));
await go(eo, '/temple/donations/funds'); r = await submit(eo, posts, '[data-fund-decisions] form[data-form=fund-approve]', {});
check('C2 the EO approves the new name', ok(r, /heads\/decide/), JSON.stringify(r));
await go(arjun, '/temple/donations/funds/goshala/stop'); r = await submit(arjun, posts, 'form[data-form=fund-stop]', { reason: 'No cow shelter at this temple yet.' });
check('C3 the administrator asks to stop Goshala', ok(r, /funds\/heads/), JSON.stringify(r));
await go(eo, '/temple/donations/funds'); r = await submit(eo, posts, '[data-fund-decisions] form[data-form=fund-approve]', {});
check('C4 the EO approves the stop', ok(r, /heads\/decide/), JSON.stringify(r));
const opts = await fundOptions(lakshmi);
check('C5 staff no longer see the stopped fund, and see the renamed one', !opts.includes('goshala') && opts.includes('annadana') && opts.includes('vidya'), JSON.stringify(opts));
await go(arjun, '/temple/donations/funds'); await shot(arjun, 'C6-funds-after'); t = await text(arjun);
check('C6 the Funds page shows Goshala stopped and the earlier changes (history kept)', /Stopped/.test(t) && /Earlier fund changes/.test(t));
await go(arjun, '/temple/donations/funds/goshala/restart'); r = await submit(arjun, posts, 'form[data-form=fund-restart]', {});
await go(eo, '/temple/donations/funds'); const r2 = await submit(eo, posts, '[data-fund-decisions] form[data-form=fund-approve]', {});
check('C7 Goshala can be used again after the EO approves', ok(r, /funds\/heads/) && ok(r2, /heads\/decide/) && (await fundOptions(lakshmi)).includes('goshala'));
const lk = await post(lakshmi, '/v1/funds/heads', { type: 'add', name: 'Cashier fund', purpose: 'x y z', incomeCode: '4190' });
check('C8 a cashier cannot propose a fund (API refused)', lk.status === 403, JSON.stringify(lk));
await finish(b, results, errs, 'journey2-report.json', [/^(409|403) .*\/v1\/funds\/heads(\/decide)?$/]);

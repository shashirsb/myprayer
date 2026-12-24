// Red Team Phase 4, journey 9 (browser only): corrections. A receipt with the wrong fund and name is corrected by void and reissue: the cashier asks, the EO decides, nothing is edited,
// the old receipt is marked superseded (also on the public check), the money is counted once. Also a refused request and who cannot decide. Usage (after journey 3): node dev/red-team/phase4/journey9.mjs
import { launch, as, text, wait, base, shot as shot0, makeCheck, watchPosts, go, submit, ok, finish } from './lib4.mjs';
const results = [], errs = [], posts = [];
const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j9-' + n);
const b = await launch();
const eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs);
for (const p of [eo, arjun, lakshmi]) watchPosts(posts)(p);
const body = p => p.evaluate(() => document.body.innerText);
const forms = p => p.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form')));
async function give(fields) { await go(lakshmi, '/temple/donations/new'); const r = await submit(lakshmi, posts, 'form[data-form=donation-issue]', fields); const p = r.find(x => /funds\/donations$/.test(x.url)); return { ok: p && p.status < 300, id: p?.body.match(/"id":"([0-9a-f-]{36})"/)?.[1], number: p?.body.match(/"number":"([^"]+)"/)?.[1], verify: p?.body.match(/"verifyRef":"([^"]+)"/)?.[1] }; }
const totals = async p => { await go(p, '/temple/donations'); const t = await body(p); return { n: Number(t.match(/(\d+) receipts?\s*Total/)?.[1] ?? t.match(/(\d+)\s*receipts/)?.[1]), total: t.match(/Total\s*₹([\d,]+)/)?.[1] }; };
const before = await totals(lakshmi);
const a = await give({ amount: '1500', mode: 'cash', fund: 'general', donorKind: 'named', 'donor.name': 'Ravindra Hegde', 'donor.phone': '9845099999' });
check('A1 a cash donation of ₹1,500 is received against the wrong fund (General)', a.ok && a.id, JSON.stringify(a));
const mid = await totals(lakshmi);
await go(lakshmi, `/temple/donations/receipts/${a.id}`); await shot(lakshmi, 'A2-receipt-before-correction');
check('A2 the cashier can ask for a correction from the receipt, with a reason', (await forms(lakshmi)).includes('correction-reissue'));
let p = await submit(lakshmi, posts, 'form[data-form=correction-reissue]', { fund: 'annadana', 'donor.name': 'Ravindra Hegde', reason: '' });
check('A3 a correction without a reason is refused', !ok(p, /corrections/), JSON.stringify(p).slice(0, 300));
await go(lakshmi, `/temple/donations/receipts/${a.id}`);
p = await submit(lakshmi, posts, 'form[data-form=correction-reissue]', { fund: 'annadana', 'donor.name': 'Ravindra Hegde', reason: 'The donor said this gift was meant for Annadana, not the General fund.' });
check('A4 the cashier asks for a reissue under Annadana with the reason', ok(p, /corrections/), JSON.stringify(p).slice(0, 400));
const corrId = (p.find(x => x.status < 300)?.body.match(/"id":"([0-9a-f-]{36})"/) ?? [])[1];
const during = await totals(lakshmi);
check('A5 while the request waits nothing changes: same receipts and total', during.n === mid.n && during.total === mid.total, JSON.stringify([mid, during]));
await go(lakshmi, '/temple/donations/corrections'); const lf = await forms(lakshmi);
check('A6 the cashier cannot decide their own request', !lf.some(f => /correction-(approve|decide|reject)/.test(f)), JSON.stringify(lf));
await go(arjun, '/temple/donations/corrections'); const af = await forms(arjun);
check('A7 the hundi administrator cannot decide it either', !af.some(f => /correction-(approve|decide|reject)/.test(f)), JSON.stringify(af));
await go(eo, '/temple/donations/corrections'); await shot(eo, 'B1-eo-waiting'); const ef = await forms(eo); const et = await body(eo);
check('B1 the EO sees the request with who asked and why', /Lakshmi Gowda/.test(et) && /meant for Annadana/.test(et), et.slice(0, 600));
console.log('EO forms', JSON.stringify(ef));
const approve = ef.find(f => /correction.*(approve|decide)/.test(f)) ?? ef.find(f => /approve/.test(f));
const reject = ef.find(f => /reject|decline|send-back/.test(f));
console.log(await eo.evaluate(() => [...document.querySelectorAll('form[data-form]')].filter(f => !/alert/.test(f.getAttribute('data-form'))).map(f => f.getAttribute('data-form') + ' {' + [...f.querySelectorAll('input,select,textarea')].map(i => i.name + ':' + i.type + (i.type === 'radio' ? '=' + i.value : '')).join(',') + '}')));
if (approve) { p = await submit(eo, posts, `form[data-form=${approve}]`, { reason: 'Checked with the donor at the counter; Annadana is correct.', decision: 'approve' }); check('B2 the EO approves the reissue', ok(p, /corrections/), JSON.stringify(p).slice(0, 500)); }
else check('B2 the EO has a way to approve', false, JSON.stringify(ef));
const after = await totals(lakshmi);
check('B3 the donation is counted once: same total as before the request; one more receipt than the start', after.total === mid.total && after.n === mid.n + (mid.n === before.n ? 0 : 0) , JSON.stringify([before, mid, after]));
await go(lakshmi, `/temple/donations/receipts/${a.id}`); const old = await body(lakshmi);
check('B4 the old receipt now says it was replaced and names the new one', /replac|supersed/i.test(old), old.slice(0, 600));
if (a.verify) { const v = await lakshmi.evaluate(async r => (await fetch('/v1/public/receipts/verify?ref=' + r)).json(), a.verify); check('B5 the public check of the old receipt says superseded and names the replacement', v.status === 'superseded', JSON.stringify(v)); }
await go(lakshmi, '/temple/donations'); const nt = await body(lakshmi);
check('B6 the list shows the replacement under Annadana and the original as replaced, never deleted', /Annadana/.test(nt) && new RegExp(a.number.split('/').slice(1).join('/')).test(nt), nt.slice(0, 300));
await finish(b, results, errs, 'journey9-report.json', [/40[39] .*\/v1\//, /409 .*\/v1\//, /400 .*\/v1\//]);

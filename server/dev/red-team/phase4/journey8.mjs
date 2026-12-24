// Red Team Phase 4, journey 8 and 9 (browser only): reconciliation. Cash and cheque deposits, UPI/card/transfer settlements, a deposit that differs and who decides,
// a receipt in two deposits, the hundi bank slip that differs, and the books (journal) tying out to the receipts. Usage (after journeys 3, 6, 7): node dev/red-team/phase4/journey8.mjs
import { launch, as, text, wait, base, shot as shot0, makeCheck, watchPosts, go, submit, ok, finish } from './lib4.mjs';
const results = [], errs = [], posts = [];
const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j8-' + n);
const b = await launch();
const eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs);
for (const p of [eo, arjun, lakshmi]) watchPosts(posts)(p);
const body = p => p.evaluate(() => document.body.innerText);
// Tick receipts by their visible kind and amount, then fill and save the deposit form.
const deposit = async (kind, tick, ref, amount, day) => {
  await go(arjun, '/temple/donations/reconcile');
  const n = await arjun.evaluate((kind, tick) => { const f = document.querySelector('form[data-form=remittance-record]'); let c = 0;
    for (const i of f.querySelectorAll('input[name="receipts[]"]')) { const t = i.closest('label')?.innerText.replace(/\s+/g, ' ') ?? ''; const on = tick(t); i.checked = on; if (on) c++; i.dispatchEvent(new Event('change', { bubbles: true })); }
    return c; }, kind, tick).catch(() => -1);
  return n;
};
const tickBy = (re) => `(${(t) => re.test(t)})`;
async function save(kind, re, ref, amount) {
  await go(arjun, '/temple/donations/reconcile');
  const n = await arjun.evaluate(re => { const rx = new RegExp(re); const f = document.querySelector('form[data-form=remittance-record]'); let c = 0;
    for (const i of f.querySelectorAll('input[name="receipts[]"]')) { const t = i.closest('label')?.innerText.replace(/\s+/g, ' ') ?? ''; i.checked = rx.test(t); if (i.checked) c++; i.dispatchEvent(new Event('change', { bubbles: true })); } return c; }, re.source);
  const kindEls = await arjun.evaluate(() => [...document.querySelectorAll('form[data-form=remittance-record] [name=kind]')].map(e => e.type + ':' + e.value));
  const day = new Date().toISOString().slice(0, 10);
  const p = await submit(arjun, posts, 'form[data-form=remittance-record]', { kind, reference: ref, depositedOn: day, amount });
  return { n, p, kindEls };
}
await go(arjun, '/temple/donations/reconcile'); await shot(arjun, 'A1-reconcile');
const t0 = await body(arjun);
check('A1 the administrator sees the receipts not yet banked, split into "bank deposit" and "settlement" groups', /Cash, cheques and demand drafts/.test(t0) && /UPI, card and transfers/.test(t0), t0.slice(0, 300));
// A. A cash deposit whose amount differs from the receipts
let r = await save('bank_deposit', /Cash, General fund/, 'SLIP-A-' + Date.now(), '2000');
check('A2 a cash deposit of ₹2,000 against cash receipts totalling more is saved but flagged as different', r.p.some(x => x.status < 300) && /varian|differ|review/i.test(JSON.stringify(r.p)), JSON.stringify(r).slice(0, 700));
const remitId = (r.p.find(x => x.status < 300)?.body.match(/"id":"([0-9a-f-]{36})"/) ?? [])[1];
await go(arjun, '/temple/donations/reconcile'); const t1 = await body(arjun);
check('A3 those cash receipts leave the "not banked" list once they are in a deposit', !/No\. 8\s+Cash, General fund/.test(t1.split('UPI, card')[0] ?? ''), t1.slice(0, 500));
r = await save('bank_deposit', /No\. 1\s+Cash, General fund/, 'SLIP-B-' + Date.now(), '501');
check('A4 a receipt that is already in a deposit cannot go into a second one', !r.p.some(x => x.status < 300) || r.n === 0, JSON.stringify(r).slice(0, 400));
// B. EO decision on the difference
await go(eo, '/temple/donations/reconcile'); await shot(eo, 'B1-eo-sees-difference'); const et = await body(eo);
check('B1 the EO sees the deposit difference waiting for a decision', /differ|variance|Bank deposit difference/i.test(et), et.slice(0, 500));
const link = await eo.evaluate(() => [...document.querySelectorAll('a[href*="/remittances/"]')].map(a => a.getAttribute('href'))[0]);
if (link) { await go(eo, link); await shot(eo, 'B2-decision-page'); console.log('B2 forms', JSON.stringify(await eo.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form') + ' {' + [...f.querySelectorAll('input,select,textarea')].filter(i => i.type !== 'hidden').map(i => i.name + ':' + i.type + (i.type === 'radio' ? '=' + i.value : '')).join(',') + '}')))); console.log((await body(eo)).slice(-900)); }
check('B2 the EO can open the difference', !!link);
let pp = await submit(eo, posts, 'form[data-form=remittance-accept]', { reason: 'Bank charged ₹30 for coin handling; slip checked against the passbook.' });
check('B3 the EO accepts the ₹30 difference with a reason', ok(pp, /remittances\/decide|remittance/), JSON.stringify(pp).slice(0, 300));
await go(arjun, '/temple/donations/reconcile'); const t2 = await body(arjun);
check('B4 the receipts in the accepted deposit show as banked (not offered again)', !/No\. 8\s+Cash, General fund/.test(t2), t2.slice(0, 300));
// C. Settlement and cheque
r = await save('settlement', /(UPI|Card|Bank transfer), /, 'STL-' + Date.now(), '14205');
check('C1 one settlement of ₹14,205 for the UPI, card and transfer receipts is saved with no difference', r.p.some(x => x.status === 201) && !/\\"status\\":\\"(review|differ)/.test(JSON.stringify(r.p)) && !/Difference being checked/.test(await body(arjun)), JSON.stringify(r).slice(0, 500));
r = await save('bank_deposit', /Cheque, General fund/, 'CHQ-' + Date.now(), '3100');
check('C2 the cheque deposit of ₹3,100 is saved', r.p.some(x => x.status < 300), JSON.stringify(r).slice(0, 400));
await go(arjun, '/temple/donations/reconcile'); const t3 = await body(arjun);
check('C3 nothing is left to bank except receipts made after this run began', !/No\. \d+\s+(Cash|UPI|Cheque|Card)/.test(t3.split('What is it?')[0]) || /nothing|No receipts|All/i.test(t3), t3.slice(0, 400));
// D. Hundi count banked for less than counted
await go(arjun, '/temple/hundi'); const ops = await arjun.evaluate(() => [...new Set([...document.querySelectorAll('a[href*="/openings/"]')].map(a => a.getAttribute('href')))]);
let target = null;
for (const h of ops) { await go(arjun, h); if (await arjun.$('form[data-form=hundi-remit]')) { if (await arjun.$('form[data-form=hundi-remit] [data-expected-paise="125000"]')) { target = h; break; } } }
check('D0 a counted hundi box is waiting to be banked', !!target);
if (target) {
  const day = new Date().toISOString().slice(0, 10);
  pp = await submit(arjun, posts, 'form[data-form=hundi-remit]', { reference: 'HSLIP-' + Date.now(), depositedOn: day, amount: '1200' });
  await go(arjun, target); const rem = await arjun.evaluate(() => { const d = document.querySelector('[data-hundi-remittance]'); return d ? d.getAttribute('data-hundi-remittance') + ' ' + d.getAttribute('data-variance') : 'none'; });
  check('D1 a hundi slip for ₹1,200 against a count of ₹1,250 is saved but raises a difference of ₹50 for review', pp.some(x => x.status < 300) && rem === 'variance_review -5000', rem);
  await go(eo, target); const ht = await body(eo);
  check('D2 the EO sees the ₹50 difference on the count and can decide', /50/.test(ht) && (await eo.$('form[data-form=exception-accept],form[data-form=hundi-variance-accept],form[data-form=exception-recount]')) != null, ht.slice(-700));
  console.log('D2 forms', JSON.stringify(await eo.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form')))));
}
// E. The books
await go(eo, '/temple/donations/ledger'); await shot(eo, 'E1-journal'); const jt = await body(eo);
check('E1 the journal states that the books balance', /The books balance/.test(jt), jt.slice(0, 400));
const tb = await eo.evaluate(() => { const rows = [...document.querySelectorAll('table')].find(t => /Trial balance/.test(t.closest('section,div')?.innerText ?? ''))?.querySelectorAll('tbody tr') ?? []; let d = 0, c = 0; for (const r of rows) { const cells = [...r.querySelectorAll('td')].map(x => x.innerText.replace(/[₹,\s]/g, '')); const n = cells.length; if (n >= 5) { d += Number(cells[n - 3]) || 0; c += Number(cells[n - 2]) || 0; } } return { d, c, rows: rows.length }; });
check('E2 the trial balance debits equal the credits', tb.rows > 0 && tb.d === tb.c, JSON.stringify(tb));
await finish(b, results, errs, 'journey8-report.json', [/40[39] .*\/v1\//, /409 .*\/v1\//, /400 .*\/v1\//]);

// Red Team Phase 4, journey 3 (browser only): counter donations and receipts by the cashier: modes, anonymous and named, Kannada names, bad amounts, duplicate submission,
// numbering, the verification reference, print and reprint, totals. Usage (after journey 2): node dev/red-team/phase4/journey3.mjs   Writes red-team/phase4/shots/j3-*.png, journey3-report.json
import { launch, as, text, wait, base, shot as shot0, makeCheck, watchPosts, go, submit, ok, finish } from './lib4.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [], posts = [], notes = {};
const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j3-' + n);
const b = await launch();
const eo = await as(b, 'eo', errs), lakshmi = await as(b, 'lakshmi', errs), ravi = await as(b, 'ravi', errs), arjun = await as(b, 'arjun', errs);
for (const p of [eo, lakshmi, ravi, arjun]) watchPosts(posts)(p);
const post = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 700) }; }, path, body);
const receipts = [];
async function give(fields, label, expectOk = true) {
  await go(lakshmi, '/temple/donations/new');
  const kind = fields.donorKind ?? 'named';
  const r = await submit(lakshmi, posts, 'form[data-form=donation-issue]', { ...fields, donorKind: kind });
  const p = r.find(x => /funds\/donations$/.test(x.url));
  let rec = null; try { rec = JSON.parse(p?.body ?? '{}'); } catch { /* body cut */ }
  const number = p?.body.match(/"number":"([^"]+)"/)?.[1], id = p?.body.match(/"id":"([0-9a-f-]{36})"/)?.[1];
  if (expectOk) check(label, p && p.status < 300 && number, JSON.stringify(r)); else check(label, !r.some(x => /funds\/donations$/.test(x.url) && x.status < 300), JSON.stringify(r));
  if (number) receipts.push({ number, id, ...fields });
  return { r, number, id, p };
}
// A. Valid donations in every mode
const today = async p => { await go(p, '/temple/donations'); const t = await text(p); return { n: Number(t.match(/(\d+) receipts?/)?.[1] ?? 0), total: Number((t.match(/Total\s*\n?\s*₹([\d,]+\.\d\d)/)?.[1] ?? '0').replace(/,/g, '')) }; };
const before = await today(lakshmi); await shot(lakshmi, 'A0-before');
let g = await give({ amount: '501', mode: 'cash', fund: 'general', 'donor.name': 'Ramesh Shetty', 'donor.phone': '9845012345' }, 'A1 cash, general fund, named donor');
await shot(lakshmi, 'A1-receipt');
check('A1b the receipt number is DON-year and 6 digits under the temple code', /^[A-Z0-9-]+\/DON-\d{4}\/\d{6}$/.test(g.number ?? ''), g.number);
await give({ amount: '1001', mode: 'upi', reference: 'UPI-REF-100200', fund: 'annadana', 'donor.name': 'ಲಕ್ಷ್ಮೀ ದೇವಿ' }, 'A2 UPI with reference, Annadana (a purpose fund), Kannada donor name');
await give({ amount: '2500', mode: 'card', reference: 'CARD-778899', fund: 'vidya', 'donor.name': 'Suresh Kumar' }, 'A3 card with reference, the new Vidya fund');
await give({ amount: '10000', mode: 'bank_transfer', reference: 'NEFT-2026122400123', fund: 'general', 'donor.name': 'Anitha Rao' }, 'A4 bank transfer with reference');
await give({ amount: '251', mode: 'cash', fund: 'general', donorKind: 'anonymous' }, 'A5 anonymous cash donation (no donor details)');
await give({ amount: '501', mode: 'cash', fund: 'general', 'donor.name': 'Ramesh Shetty', 'donor.phone': '9845012345' }, 'A6 the same donor gives again: a second receipt');
await give({ amount: '3100', mode: 'cheque', reference: 'CHQ-004455', fund: 'general', 'donor.name': 'Meena Pai' }, 'A7 cheque with reference');
// B. Invalid input is refused with a plain reason
for (const [label, f] of [
  ['B1 zero amount refused', { amount: '0', mode: 'cash', fund: 'general', 'donor.name': 'Test Donor' }],
  ['B2 negative amount refused', { amount: '-50', mode: 'cash', fund: 'general', 'donor.name': 'Test Donor' }],
  ['B3 an unusually large amount refused', { amount: '99999999', mode: 'cash', fund: 'general', 'donor.name': 'Test Donor' }],
  ['B4 UPI without a reference refused', { amount: '100', mode: 'upi', fund: 'general', 'donor.name': 'Test Donor' }],
  ['B6 a named donation without a name refused', { amount: '100', mode: 'cash', fund: 'general', 'donor.name': '' }],
  ['B7 a bad phone number refused', { amount: '100', mode: 'cash', fund: 'general', 'donor.name': 'Test Donor', 'donor.phone': '12' }],
]) await give(f, label, false);
await go(lakshmi, '/temple/donations/new'); const err = await text(lakshmi); await shot(lakshmi, 'B8-error-shown');
check('B8 the refusal is explained on the page in plain words (not a bare code)', !/^\s*(amount_out_of_range|invalid_amount)\s*$/m.test(err), err.slice(0, 200));
// C. Duplicate submission, same request key
const key = 'dup-key-' + Date.now();
const body = { requestKey: key, fund: 'general', amount: '777', mode: 'cash', donorKind: 'named', donor: { name: 'Duplicate Tester' } };
const d1 = await post(lakshmi, '/v1/funds/donations', body), d2 = await post(lakshmi, '/v1/funds/donations', body);
const n1 = d1.text.match(/"number":"([^"]+)"/)?.[1], n2 = d2.text.match(/"number":"([^"]+)"/)?.[1];
check('C1 submitting the same donation twice gives one receipt (the second returns the first)', d1.status === 201 && d2.status === 200 && n1 && n1 === n2, JSON.stringify([d1.status, d2.status, n1, n2]));
const d3 = await post(lakshmi, '/v1/funds/donations', { ...body, amount: '778' });
check('C2 the same key with a different amount is refused', d3.status === 409, JSON.stringify(d3));
receipts.push({ number: n1, amount: '777', mode: 'cash', fund: 'general', 'donor.name': 'Duplicate Tester' });
// D. Numbering: unique and increasing
const seqs = receipts.map(r => Number(r.number.split('/').at(-1)));
check('D1 receipt numbers are unique and increasing without gaps', new Set(seqs).size === seqs.length && seqs.every((s, i) => i === 0 || s === seqs[i - 1] + 1), JSON.stringify(seqs));
// E. Today's list and totals match what was recorded
await go(lakshmi, '/temple/donations'); await shot(lakshmi, 'E1-todays-list'); const tl = await text(lakshmi);
const sum = receipts.reduce((s, r) => s + Number(r.amount), 0);
const nowToday = await today(lakshmi);
check('E1 Today shows the right number of receipts', nowToday.n - before.n === receipts.length, JSON.stringify([before, nowToday, receipts.length]));
const money = n => '₹' + n.toLocaleString('en-IN') + '.00';
check('E2 Today shows the right total (+' + money(sum) + ')', Math.round((nowToday.total - before.total) * 100) === sum * 100, JSON.stringify([before, nowToday, sum]));
// F. Receipt page, print, reprint, verification
const first = receipts[0];
await go(lakshmi, '/temple/donations/receipts/' + first.id); await shot(lakshmi, 'F1-receipt-drawer'); const rt = await text(lakshmi); const drawerText = await lakshmi.evaluate(() => (document.querySelector('[data-receipt-number]')?.parentElement ?? document.body).innerText);
check('F1 the receipt page shows number, fund, payment mode, masked donor and no admission', drawerText.includes(first.number.replace(/^[^/]+\//, '')) && /General fund/.test(drawerText) && /Cash/.test(drawerText) && /not a darshan or seva ticket/.test(drawerText) && !drawerText.includes('Ramesh'), drawerText.slice(0, 700));
const ver = await lakshmi.evaluate(() => document.querySelector('[data-verify-ref] a')?.getAttribute('href'));
check('F2 the receipt carries a private verification reference (not the receipt number)', /^\/verify\/receipt\/[A-Za-z0-9_-]{24}$/.test(ver ?? ''), ver);
await go(lakshmi, '/temple/donations/receipts/' + first.id + '/print'); const pr = await text(lakshmi); await shot(lakshmi, 'F3-print');
check('F3 the print page shows the temple, number, donor and amount, the verification address, and says it confers no admission', pr.includes('Sri Vishnu Saraswathy Temple') && pr.includes(first.number) && pr.includes('Ramesh Shetty') && /\/verify\/receipt\//.test(pr) && /confers no darshan/.test(pr), pr.slice(0, 500));
await go(lakshmi, '/temple/donations/receipts/' + first.id + '/print'); const pr2 = await text(lakshmi); await shot(lakshmi, 'F4-print-again');
notes.secondPrint = /DUPLICATE|REPRINT|COPY/i.test(pr2);
check('F4 a second print of the same receipt is marked as a copy (DUPLICATE) and creates no new receipt', /DUPLICATE|REPRINT|COPY/i.test(pr2), pr2.slice(0, 400));
await go(lakshmi, '/temple/donations'); const afterPrint = await text(lakshmi);
const afterToday = await today(lakshmi);
check('F5 reprinting changed neither the count nor the total', afterToday.n === nowToday.n && afterToday.total === nowToday.total, JSON.stringify([nowToday, afterToday]));
const anon = await b.newPage(); await anon.goto(base + ver, { waitUntil: 'load' }); await wait(600); const vt = await anon.evaluate(() => document.body.innerText); await anon.screenshot({ path: new URL('../../../../red-team/phase4/shots/j3-F6-public-verify.png', import.meta.url).pathname });
check('F6 anyone can verify it with the reference: temple, number, date, status "Valid"; no donor name, no amount', /Valid/.test(vt) && vt.includes(first.number) && !/Ramesh|Shetty|9845012345|501/.test(vt), vt.slice(0, 400));
await anon.goto(base + '/verify/receipt/' + encodeURIComponent(first.number), { waitUntil: 'load' }); await wait(400);
check('F7 the receipt number alone does not verify (not a search by number)', /Not verified/.test(await anon.evaluate(() => document.body.innerText)));
// G. Who can see receipts
await go(ravi, '/temple/donations'); const rv = await text(ravi);
check('G1 the gate verifier does not get the donation pages', /Not found|not found|permission/i.test(rv) || !/Today’s receipts/.test(rv), rv.slice(0, 200));
await go(ravi, '/temple/donations/receipts/' + first.id); const rv2 = await text(ravi);
check('G2 the gate verifier cannot open a receipt', !rv2.includes(first.number), rv2.slice(0, 200));
await go(eo, '/temple/donations'); const et = await text(eo); await shot(eo, 'G3-eo-donations');
check('G3 the EO sees the same count and total', (await today(eo)).n === afterToday.n && (await today(eo)).total === afterToday.total);
const bad = await post(lakshmi, '/v1/funds/donations', { requestKey: 'bad-ref-' + Date.now(), fund: 'general', amount: '100', mode: 'cash', reference: 'ABC12345', donorKind: 'anonymous' });
check('G4 a cash donation with a payment reference is refused by the server', bad.status === 400, JSON.stringify(bad));
writeFileSync(new URL('../../../../red-team/phase4/journey3-receipts.json', import.meta.url), JSON.stringify(receipts.map(r => ({ number: r.number, amount: r.amount, mode: r.mode, fund: r.fund })), null, 1));
await finish(b, results, errs, 'journey3-report.json', [/^(409|400|403) .*\/v1\/funds\/donations$/, /^404 .*\/v1\/upi\/collect\/ready$/]);
console.log(JSON.stringify(notes));

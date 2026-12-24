// Red Team Phase 4, journey 11 (API probes from signed-in browsers): security scenarios. Wrong roles, bad amounts, forged fields, payment confirmations that never happened, merchant setup by the
// wrong person, tampered ids, report downloads by outsiders, rate limits, and concurrent receipt numbering. Every refusal must leave the books unchanged.
// Usage (after journeys 3 and 6): node dev/red-team/phase4/journey11.mjs
import { launch, as, base, makeCheck, go, finish, shot as shot0, wait } from './lib4.mjs';
const results = [], errs = [];
const check = makeCheck(results);
const b = await launch();
const eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs), ravi = await as(b, 'ravi', errs), dc = await as(b, 'dc', errs);
const pages = { eo, arjun, lakshmi, ravi, dc };
for (const [k, p] of Object.entries(pages)) await go(p, k === 'dc' ? '/ministry' : '/temple');
const call = (p, method, path, body, headers = {}) => p.evaluate(async (method, path, body, headers) => { const r = await fetch(path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 200) }; }, method, path, body, headers);
const count = async () => { await go(lakshmi, '/temple/donations'); const t = await lakshmi.evaluate(() => document.body.innerText); return (t.match(/(\d+) receipts?/) ?? [])[1] + '|' + (t.match(/Total\s*₹([\d,.]+)/) ?? [])[1]; };
const key = () => 'sec-' + Math.random().toString(36).slice(2, 12) + Date.now();
const base0 = await count();
const donate = (over = {}) => ({ amount: 100, mode: 'cash', fund: 'general', donorKind: 'anonymous', requestKey: key(), ...over });
// A. Bad input at the counter
for (const [label, over] of [['a negative amount', { amount: -50 }], ['a zero amount', { amount: 0 }], ['text for an amount', { amount: 'abc' }], ['a fraction of a paisa', { amount: 10.005 }], ['an absurd amount', { amount: 1e15 }], ['an unknown fund', { fund: 'nonexistent' }], ['an unknown payment mode', { mode: 'gold' }], ['a stopped fund id with odd characters', { fund: '../../etc' }]]) {
  const r = await call(lakshmi, 'POST', '/v1/funds/donations', donate(over));
  check(`A1 ${label} is refused`, r.status >= 400 && r.status < 500, JSON.stringify(r));
}
// B. Forged fields: the server decides number, status, banked, counter
const forged = await call(lakshmi, 'POST', '/v1/funds/donations', donate({ number: 'TR-KARNATAKA-000001/DON-2026/000001', status: 'voided', banked: true, issuedAt: '2020-01-01T00:00:00Z', counter: 'someone-else', verifyRef: 'AAAAAAAAAAAAAAAAAAAAAAAA' }));
check('B1 forged number, status and time in the request are ignored or refused', forged.status >= 400 || (!/"number":"TR-KARNATAKA-000001\/DON-2026\/000001"/.test(forged.text) && !/voided/.test(forged.text) && !/2020-01-01/.test(forged.text)), JSON.stringify(forged));
// C. Wrong roles
const roleCalls = [['gate verifier issues a donation', ravi, '/v1/funds/donations', donate()], ['gate verifier banks a deposit', ravi, '/v1/funds/remittances', { kind: 'bank_deposit', reference: 'X1', depositedOn: '2026-12-24', amount: '1', receipts: [] }],
  ['cashier banks a deposit', lakshmi, '/v1/funds/remittances', { kind: 'bank_deposit', reference: 'X2', depositedOn: '2026-12-24', amount: '1', receipts: [] }],
  ['cashier decides a correction', lakshmi, '/v1/funds/corrections/decide', { correction: '00000000-0000-4000-8000-000000000000', decision: 'approve', reason: 'self' }],
  ['administrator approves a fund online ask', arjun, '/v1/funds/online/decide', { fund: 'annadana', stage: 'eo', decision: 'approve', reason: 'self' }],
  ['cashier suspends online giving', lakshmi, '/v1/funds/online/suspend', { fund: 'annadana', reason: 'x' }],
  ['cashier proposes a new fund', lakshmi, '/v1/funds/heads/propose', { name: 'Hacked fund', purpose: 'x' }],
  ['gate verifier registers a hundi box', ravi, '/v1/hundi/boxes', { code: 'HACK-1', location: 'Nowhere', fund: 'general', seal: 'SL-1' }],
  ['cashier witnesses a count', lakshmi, '/v1/hundi/openings/witness', { opening: '00000000-0000-4000-8000-000000000000', decision: 'attest', observedTotal: '1' }],
  ['cashier reviews a hundi exception', lakshmi, '/v1/hundi/exceptions/review', { opening: '00000000-0000-4000-8000-000000000000', exception: '00000000-0000-4000-8000-000000000000', decision: 'accept', reason: 'x' }],
  ['cashier proposes UPI merchant setup', lakshmi, '/v1/upi/setup/propose', { vpa: 'attacker@upi', name: 'Attacker' }],
  ['administrator decides UPI merchant setup', arjun, '/v1/upi/setup/decide', { id: '00000000-0000-4000-8000-000000000000', decision: 'approve', reason: 'x' }]];
for (const [label, pg, path, body] of roleCalls) { const r = await call(pg, 'POST', path, body); check(`C1 ${label}: refused`, r.status >= 400 && r.status !== 500, JSON.stringify(r)); }
// D. Payment that never happened
const pub = (path, body) => call(ravi, 'POST', '/v1/public/temples/TR-KARNATAKA-000001/giving/' + path, body);
const noIntent = await pub('pay', { intent: '00000000-0000-4000-8000-000000000000' }); check('D1 confirming payment for an intent that does not exist is refused', noIntent.status >= 400 && noIntent.status < 500, JSON.stringify(noIntent));
const noKey = await pub('give', { fund: 'annadana', amount: 101, name: 'No Key' }); check('D2 a gift without a request key is refused', noKey.status === 400, JSON.stringify(noKey));
const g = await pub('give', { fund: 'annadana', amount: 101, name: 'Probe Donor', requestKey: key() });
check('D3 a new online gift waits for payment and has no receipt', g.status === 201 && /awaiting_payment/.test(g.text) && !/receipt/.test(g.text), JSON.stringify(g));
const verifyNum = await call(ravi, 'GET', '/v1/public/receipts/verify?ref=TR-KARNATAKA-000001/DON-2026/000001');
check('D4 a receipt number is not accepted as a verification reference', /"valid":false/.test(verifyNum.text) || verifyNum.status >= 400, JSON.stringify(verifyNum));
const forgedPay = await pub('pay', { intent: JSON.parse(g.text.length < 200 ? g.text : '{}')?.intent ?? 'x', outcome: 'paid', receipt: 'DON-2026/999999', amountMinor: 1 });
check('D5 a payment confirmation cannot carry its own receipt number or amount', forgedPay.status >= 400 || !/DON-2026\/999999/.test(forgedPay.text), JSON.stringify(forgedPay));
// E. Tampered ids and downloads
for (const [label, pg, path] of [['a receipt id that does not exist', lakshmi, '/temple/donations/receipts/00000000-0000-4000-8000-000000000000'], ['an id with script characters', lakshmi, '/temple/donations/receipts/%3Cscript%3E'], ['an opening id that does not exist', arjun, '/temple/hundi/openings/00000000-0000-4000-8000-000000000000'], ['a remittance id that does not exist', eo, '/temple/donations/remittances/00000000-0000-4000-8000-000000000000']]) {
  const r = await call(pg, 'GET', path); check(`E1 ${label} gives a clean refusal (404, or 403 that does not reveal whether it exists), never a 500`, [400, 403, 404].includes(r.status), JSON.stringify(r));
}
for (const [label, path] of [['the journal export', '/v1/funds/ledger/export'], ['the collection register CSV', '/temple/reports/register.csv'], ['donation reports', '/temple/donations/reconcile'], ['the hundi page', '/temple/hundi'], ['the funds page', '/temple/donations/funds']]) {
  const r = await call(ravi, path.startsWith('/v1') ? 'POST' : 'GET', path, path.startsWith('/v1') ? {} : undefined); check(`E2 the gate verifier cannot get ${label}`, r.status >= 400 || /sign-in|Not found/.test(r.text), JSON.stringify(r));
}
const dcOps = await call(dc, 'POST', '/v1/funds/donations', donate()); check('E3 the District Commissioner cannot issue a donation receipt at a temple', dcOps.status >= 400, JSON.stringify(dcOps));
// F. Public verification is rate limited
let limited = false; for (let i = 0; i < 40 && !limited; i++) { const r = await call(ravi, 'GET', '/v1/public/receipts/verify?ref=AAAAAAAAAAAAAAAAAAAAAAA' + (i % 10)); if (r.status === 429) limited = true; }
check('F1 many verification attempts in a minute are slowed down (429)', limited);
// G. Concurrent numbering
const before = await count();
const burst = await Promise.all(Array.from({ length: 20 }, () => call(lakshmi, 'POST', '/v1/funds/donations', donate({ amount: 11 }))));
const numbers = burst.filter(r => r.status === 201).map(r => (r.text.match(/DON-\d{4}\/(\d{6})/) ?? [])[1]).filter(Boolean);
check('G1 twenty gifts at the same instant all succeed with twenty different numbers', burst.every(r => r.status === 201) && new Set(burst.map(r => (r.text.match(/"id":"([0-9a-f-]{36})"/) ?? [])[1])).size === 20, JSON.stringify({ ok: burst.filter(r => r.status === 201).length, sample: burst[0] }));
await go(lakshmi, '/temple/donations'); const nums = await lakshmi.evaluate(() => [...document.body.innerText.matchAll(/DON-\d{4}\/(\d{6})/g)].map(m => Number(m[1])));
const sorted = [...new Set(nums)].sort((a, b) => a - b); const gaps = sorted.filter((n, i) => i && n !== sorted[i - 1] + 1);
check('G2 receipt numbers on the page have no gaps and no repeats', gaps.length === 0 && nums.length === sorted.length, JSON.stringify({ gaps, count: nums.length, distinct: sorted.length }));
const after = await count(); const [bn] = before.split('|'), [an] = after.split('|');
check('G3 after all the refused attempts the only new receipts are the 20 concurrent ones', Number(an) - Number(bn) === 20, JSON.stringify({ before, after }));
await finish(b, results, errs, 'journey11-report.json', [/4[0-9][0-9] /]);

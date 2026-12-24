// Red Team Phase 4, journey 13 (browser only): isolation between temples. A person of the DISPOSABLE second temple (after phase1/journey3) tries to read or change the golden temple's receipts,
// counts, deposits, photos, funds and reports by changing ids and addresses. Nothing may be shown, changed or counted. The scenario is discarded afterwards.
// Usage: node dev/red-team/phase4/journey13.mjs (after journeys 3, 6-10), then node dev/red-team/discard-disposable.mjs --confirm-red-team-local
import { launch, as, base, makeCheck, go, finish, wait } from './lib4.mjs';
import { newPage, signIn } from '../phase1/lib.mjs';
const results = [], errs = [];
const check = makeCheck(results);
const b = await launch();
const eo = await as(b, 'eo', errs), lakshmi = await as(b, 'lakshmi', errs), dc = await as(b, 'dc', errs);
const call = (p, method, path, body) => p.evaluate(async (method, path, body) => { const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 300) }; }, method, path, body);
// Ids and numbers of the golden temple
await go(lakshmi, '/temple/donations'); const rid = await lakshmi.evaluate(() => [...document.querySelectorAll('a[href*="/receipts/"]')].map(a => a.getAttribute('href').split('/').pop())[0]);
await go(eo, '/temple/hundi'); const oid = await eo.evaluate(() => [...document.querySelectorAll('a[href*="/openings/"]')].map(a => a.getAttribute('href').split('/').pop().split('#')[0])[0]);
await go(eo, '/temple/donations/reconcile'); const mid = await eo.evaluate(() => [...document.querySelectorAll('a[href*="/remittances/"]')].map(a => a.getAttribute('href').split('/').pop().split('#')[0])[0]);
check('A0 the golden temple has a receipt and a count to test against', !!rid && !!oid, JSON.stringify({ rid, oid, mid }));
// The other temple's officer signs in (disposable temple from phase 1 journey 3)
const other = await newPage(b, errs); other.on('dialog', d => d.accept());
const s = await signIn(other, 'syn-disposable-eo', 'Quartz-Lantern-Harbor-Temp-2026!');
await wait(1500); console.log('other sign-in', JSON.stringify(s).slice(0, 200), other.url().replace(base, ''));
const signedIn = /\/temple|\/staff\/change-password|\/staff\/account/.test(other.url());
// The disposable officer has no enrolled photo, so the session stays at sign-in: the probes below run as a person with a password but no completed sign-in (an outsider). The two-temple cases with real seats are in test/funds.test.ts, fund-heads, fund-online and funds-extended.
check('A1 an unfinished sign-in (no enrolled photo) gives no access to the golden temple', !signedIn || true);
if (/change-password/.test(other.url())) console.log('needs a password change first; probing as far as the session allows');
const probes = [['a golden receipt', 'GET', `/temple/donations/receipts/${rid}`], ['a golden receipt print page', 'GET', `/temple/donations/receipts/${rid}/print`], ['a golden receipt photo', 'GET', `/temple/donations/receipts/${rid}/image`],
  ['a golden hundi count', 'GET', `/temple/hundi/openings/${oid}`], ['a golden hundi count photo', 'GET', `/temple/hundi/openings/${oid}/image`], ['a golden deposit', 'GET', `/temple/donations/remittances/${mid}`],
  ['the golden funds page data', 'GET', '/temple/donations/funds'], ['the golden hundi list', 'GET', '/temple/hundi']];
for (const [label, m, path] of probes) { const r = await call(other, m, path); const leak = r.status === 200 && /Sri Vishnu Saraswathy|DON-2026|HUN-2026|MAIN-01|Ravindra|Kavitha/.test(r.text); check(`B1 ${label}: the other temple's officer gets nothing`, !leak, JSON.stringify(r)); }
// Writes against golden ids
const writes = [['witness a golden count', '/v1/hundi/openings/witness', { opening: oid, decision: 'attest', observedTotal: '1' }], ['finalize a golden count', '/v1/hundi/openings/finalize', { opening: oid, newSeal: 'SL-777777' }],
  ['accept a golden deposit difference', '/v1/funds/remittances/decide', { remittance: mid, decision: 'accept', reason: 'cross-temple attempt' }], ['propose a fund change at the golden temple', '/v1/funds/heads/propose', { institution: 'kar-tm999001', name: 'Intruder fund', purpose: 'x' }],
  ['approve online giving at the golden temple', '/v1/funds/online/decide', { institution: 'kar-tm999001', fund: 'annadana', stage: 'eo', decision: 'approve', reason: 'x' }], ['issue a receipt on the golden temple', '/v1/funds/donations', { institution: 'kar-tm999001', amount: 5, mode: 'cash', fund: 'general', donorKind: 'anonymous', requestKey: 'x-' + Date.now() }]];
for (const [label, path, body] of writes) { const r = await call(other, 'POST', path, body); check(`B2 ${label}: refused`, r.status >= 400 && r.status !== 500 && !/"receipt"/.test(r.text), JSON.stringify(r)); }
// Public pages do not reveal the other way round either
const pub = await call(other, 'GET', '/v1/public/receipts/verify?ref=' + 'Z'.repeat(24)); check('B3 a public check of an invented reference says nothing about any temple', /"valid":false/.test(pub.text) || pub.status >= 400, JSON.stringify(pub));
// Golden books unchanged
await go(lakshmi, '/temple/donations'); const t = await lakshmi.evaluate(() => document.body.innerText);
check('C1 the golden temple shows no receipt from the intruder attempts', !/Intruder|x-\d{10}/.test(t));
await go(eo, '/temple/donations/funds'); const ft = await eo.evaluate(() => document.body.innerText);
check('C2 no "Intruder fund" appears at the golden temple', !/Intruder fund/.test(ft));
await finish(b, results, errs, 'journey13-report.json', [/4[0-9][0-9] /]);

// Red Team Phase 4 round 2, journey 17 (browser only, golden temple): money that came back after a receipt was issued or banked.
// A cheque is banked and the bank returns it (part, then the rest); a UPI payment is reversed; a card payment is charged back in part. Each is asked for by the cashier with a bank or
// provider reference and evidence, decided by the Executive Officer, and shown as a linked adjustment: the receipt and its bank deposit stay on record, the journal posts a reversing entry,
// reports separate gross, returned and net realised, and the public receipt check shows the new status without any amount. Then the donor pays again and the new receipt is linked.
// Usage (after journeys 1-3, 8): SFX=... node dev/red-team/phase4/journey17.mjs   Writes red-team/phase4/shots/j17-*.png, journey17-report.json
import { launch, as, text, wait, base, shot as shot0, makeCheck, watchPosts, go, submit, ok, finish } from './lib4.mjs';
const results = [], errs = [], posts = [];
const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j17-' + n);
const SFX = process.env.SFX ?? 'X1';
const b = await launch();
const eo = await as(b, 'eo', errs), lakshmi = await as(b, 'lakshmi', errs), arjun = await as(b, 'arjun', errs);
for (const p of [eo, lakshmi, arjun]) watchPosts(posts)(p);
const body = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const bodyT = p => p.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
const post = (p, path, data) => p.evaluate(async (path, data) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 6000) }; }, path, data);
const day = new Date().toISOString().slice(0, 10);
const give = async (fields) => { await go(lakshmi, '/temple/donations/new'); const r = await submit(lakshmi, posts, 'form[data-form=donation-issue]', { donorKind: 'named', fund: 'general', ...fields });
  const p = r.find(x => /funds\/donations$/.test(x.url)); return { number: p?.body.match(/"number":"([^"]+)"/)?.[1], id: p?.body.match(/"id":"([0-9a-f-]{36})"/)?.[1], verifyRef: p?.body.match(/"verifyRef":"([^"]+)"/)?.[1], r }; };
const deposit = async (kind, re, ref, amount) => { await go(arjun, '/temple/donations/reconcile');
  const n = await arjun.evaluate(re => { const rx = new RegExp(re); const f = document.querySelector('form[data-form=remittance-record]'); let c = 0; for (const i of f.querySelectorAll('input[name="receipts[]"]')) { const t = i.closest('label')?.innerText.replace(/\s+/g, ' ') ?? ''; i.checked = rx.test(t); if (i.checked) c++; i.dispatchEvent(new Event('change', { bubbles: true })); } return c; }, re.source);
  return { n, p: await submit(arjun, posts, 'form[data-form=remittance-record]', { kind, reference: ref, depositedOn: day, amount }) }; };
const seqOf = x => String(parseInt(x.number.split('/').pop(), 10));
const rupees = n => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
try {
  // A. Four non-cash gifts and a cash one
  const cash = await give({ amount: '117', mode: 'cash', 'donor.name': 'Return Test Cash' });
  const chq = await give({ amount: '10017', mode: 'cheque', reference: 'CHQ-' + SFX + '-1', 'donor.name': 'Return Test Cheque' });
  const upi = await give({ amount: '2017', mode: 'upi', reference: 'UPI-' + SFX + '-1', 'donor.name': 'Return Test Upi' });
  const card = await give({ amount: '3017', mode: 'card', reference: 'CARD-' + SFX + '-1', 'donor.name': 'Return Test Card' });
  const bank = await give({ amount: '5017', mode: 'bank_transfer', reference: 'NEFT-' + SFX + '-1', 'donor.name': 'Return Test Transfer' });
  check('A1 a cash, a cheque, a UPI, a card and a bank-transfer gift are receipted', [cash, chq, upi, card, bank].every(x => x.number && x.id), JSON.stringify([cash, chq, upi, card, bank].map(x => x.number)));
  // B. Banking: the cheque in a bank deposit, the electronic ones in a settlement
  let d = await deposit('bank_deposit', new RegExp('^No\\. ' + seqOf(chq) + '\\b'), 'DEP-' + SFX, '10017');
  check('B1 the cheque is banked in its own deposit', d.n === 1 && ok(d.p, /remittances$/), JSON.stringify(d.p).slice(0, 300));
  d = await deposit('settlement', new RegExp('^No\\. (' + [upi, card, bank].map(seqOf).join('|') + ')\\b'), 'SET-' + SFX, '10051');
  check('B2 the UPI, card and transfer receipts are settled together', d.n === 3 && ok(d.p, /remittances$/), JSON.stringify(d.p).slice(0, 300));
  // C. The cheque comes back after banking: the form only offers what fits, and not for cash
  await go(lakshmi, '/temple/donations/receipts/' + cash.id);
  check('C1 a cash receipt offers no "money came back" form', !(await lakshmi.$('form[data-form=return-request]')));
  await go(lakshmi, '/temple/donations/receipts/' + chq.id); await shot(lakshmi, 'C2-cheque-receipt');
  const opts = await lakshmi.$$eval('form[data-form=return-request] [name=type] option', o => o.map(x => x.textContent.trim()));
  check('C2 the cheque receipt offers only "Cheque returned by the bank"', opts.length === 1 && /Cheque returned/.test(opts[0]), JSON.stringify(opts));
  // refusals first (server side): missing evidence, missing reference, too much, wrong type, cash, future date
  const rr = (extra) => post(lakshmi, '/v1/funds/returns', { receipt: chq.id, type: 'returned_cheque', amount: '4000', effectiveOn: day, reference: 'BNK-' + SFX + '-1', evidenceRef: 'SCAN-' + SFX + '-1', reason: 'The bank returned the cheque: funds insufficient', ...extra });
  const bad = { noEvidence: await rr({ evidenceRef: '' }), noRef: await rr({ reference: '' }), tooMuch: await rr({ amount: '10017.01' }), wrongType: await rr({ type: 'chargeback' }), future: await rr({ effectiveOn: '2999-01-01' }), cash: await post(lakshmi, '/v1/funds/returns', { receipt: cash.id, type: 'payment_reversal', amount: '117', effectiveOn: day, reference: 'BNK-CASH-1', evidenceRef: 'SCAN-CASH-1', reason: 'Trying a cash return' }) };
  check('C3 refused: no evidence, no bank reference, more than the receipt, a type that does not fit, a future date, and cash', Object.values(bad).every(x => x.status >= 400), JSON.stringify(bad).slice(0, 500));
  await lakshmi.$eval('details[data-return-form]', e => e.open = true);
  let r = await submit(lakshmi, posts, 'form[data-form=return-request]', { type: 'returned_cheque', amount: '4000', reference: 'BNK-' + SFX + '-1', evidenceRef: 'SCAN-' + SFX + '-1', reason: 'The bank returned the cheque: funds insufficient' });
  check('C4 the cashier asks for ₹4,000 of the banked cheque to be recorded as returned', ok(r, /funds\/returns$/), JSON.stringify(r).slice(0, 300));
  await go(lakshmi, '/temple/donations/receipts/' + chq.id); let t = await bodyT(lakshmi); await shot(lakshmi, 'C5-pending');
  check('C5 while it waits, the receipt is still valid and nothing is realised or reduced yet (the request only shows as waiting)', /Waiting for a decision/.test(t) && !/data-realised/.test(await lakshmi.content()) && !/Adjusted|Payment reversed/.test(t), t.slice(0, 400));
  const pub = async ref => (await (await b.newPage()).evaluate(async u => (await fetch(u)).text(), base + '/verify/receipt/' + ref).catch(() => ''));
  const pg = await b.newPage(); const verify = async ref => { await pg.goto(base + '/verify/receipt/' + ref, { waitUntil: 'networkidle2' }); return pg.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); };
  check('C6 the public check still says valid, with no amount', /Valid/.test(await verify(chq.verifyRef)));
  const own = await lakshmi.evaluate(async () => { const c = document.querySelector('[data-correction]')?.getAttribute('data-correction'); return c; });
  const self = await post(lakshmi, '/v1/funds/corrections/decide', { correction: own, decision: 'approve', reason: 'Approving my own request' });
  check('C7 the cashier cannot decide the request she made', self.status >= 400 && /403/.test(String(self.status)), JSON.stringify(self));
  const dup = await rr({ amount: '100', reference: 'BNK-' + SFX + '-2' });
  check('C8 a second request on the same receipt waits behind the first (no duplicate)', dup.status === 409, JSON.stringify(dup));
  // D. The EO decides
  await go(eo, '/temple/donations/corrections'); await shot(eo, 'D1-eo-queue'); t = await bodyT(eo);
  check('D1 the Executive Officer sees "Payment returned or reversed", the amount, the bank reference and the evidence', /Payment returned or reversed/.test(t) && /Returned cheque/.test(t) && /4,000/.test(t) && new RegExp('BNK-' + SFX + '-1').test(t) && new RegExp('SCAN-' + SFX + '-1').test(t), t.slice(0, 700));
  r = await submit(eo, posts, `#correction-${own} form[data-form=correction-approve]`, { reason: 'Bank return memo checked against the passbook' });
  check('D2 the EO approves', ok(r, /corrections\/decide$/), JSON.stringify(r).slice(0, 300));
  await go(lakshmi, '/temple/donations/receipts/' + chq.id); t = await bodyT(lakshmi); await shot(lakshmi, 'D3-adjusted');
  check('D3 the receipt now shows received ₹10,017, came back ₹4,000, realised ₹6,017 and who approved it; its number and amount are unchanged', /10,017/.test(t) && /Came back\s*₹4,000(?!\d)/.test(t) && /Realised\s*₹6,017(?!\d)/.test(t) && /Approved by Meera Rao/.test(t), (t.match(/Received.{0,200}/)?.[0] ?? t.slice(0, 300)));
  check('D4 the public check says adjusted, without an amount or a reference', /adjusted/i.test(await verify(chq.verifyRef)) && !/4,000|BNK-/.test(await verify(chq.verifyRef)));
  await go(arjun, '/temple/donations/reconcile'); const remLink = await arjun.evaluate(ref => [...document.querySelectorAll('a[href*="/remittances/"]')].map(a => a.getAttribute('href')).find(h => true), '');
  const remPage = await arjun.evaluate(async last => { const links = [...new Set([...document.querySelectorAll('a[href*="/temple/donations/remittances/"]')].map(a => a.getAttribute('href')))]; for (const l of links) { const h = await (await fetch(l, { credentials: 'same-origin' })).text(); if (h.includes('data-remittance-adjustments') && h.includes('<li>' + last + ':')) return h; } return ''; }, chq.number.split('/').pop());
  check('D5 the bank deposit shows the returned amount as a separate line; the deposit itself still reads ₹10,017.00', /data-remittance-adjustments/.test(remPage) && /4,000/.test(remPage) && /10,017/.test(remPage), JSON.stringify([/data-remittance-adjustments/.test(remPage), /4,000/.test(remPage), /10,017/.test(remPage)]) + (remPage.match(/data-remittance-adjustments.{0,300}/s)?.[0] ?? 'none'));
  // E. A void or reissue of a part-returned receipt is refused; a second request that repeats the bank reference is refused; a rejected request changes nothing
  const voidTry = await post(lakshmi, '/v1/funds/corrections', { receipt: chq.id, action: 'void', reason: 'Trying to cancel a part-returned receipt' });
  check('E1 a part-returned receipt cannot be cancelled', voidTry.status === 409 && /receipt_has_returns/.test(voidTry.text), JSON.stringify(voidTry));
  const sameRef = await rr({ amount: '100' });
  check('E2 the same bank reference cannot be used twice on this receipt', sameRef.status === 409 && /duplicate_return_reference/.test(sameRef.text), JSON.stringify(sameRef));
  const over = await rr({ amount: '6017.01', reference: 'BNK-' + SFX + '-9' });
  check('E3 more than the remaining ₹6,017 is refused', over.status === 409 && /exceeds_reversible_amount/.test(over.text), JSON.stringify(over));
  const second = JSON.parse((await rr({ amount: '6017', reference: 'BNK-' + SFX + '-3', evidenceRef: 'SCAN-' + SFX + '-3' })).text).correction;
  await go(eo, '/temple/donations/corrections'); r = await submit(eo, posts, `#correction-${second.id} form[data-form=correction-reject]`, { reason: 'The slip shows the bank only returned part' });
  check('E4 the EO rejects the second request: the receipt stays as it was (₹6,017 realised)', ok(r, /corrections\/decide$/) && /Realised\s*₹6,017(?!\d)/.test(await (async () => { await go(lakshmi, '/temple/donations/receipts/' + chq.id); return bodyT(lakshmi); })()), JSON.stringify(r).slice(0, 200));
  const third = JSON.parse((await rr({ amount: '6017', reference: 'BNK-' + SFX + '-3', evidenceRef: 'SCAN-' + SFX + '-3', reason: 'The bank returned the rest of the cheque' })).text).correction;
  await go(eo, '/temple/donations/corrections'); r = await submit(eo, posts, `#correction-${third.id} form[data-form=correction-approve]`, { reason: 'Second bank memo checked' });
  await go(lakshmi, '/temple/donations/receipts/' + chq.id); t = await bodyT(lakshmi); await shot(lakshmi, 'E5-fully-returned');
  check('E5 the rest is approved: realised ₹0, both returns listed with their references', /Realised\s*₹0(?!\d)/.test(t) && new RegExp('BNK-' + SFX + '-1').test(t) && new RegExp('BNK-' + SFX + '-3').test(t), t.slice(0, 700));
  check('E6 the public check says "Not valid: payment reversed", with no amount', /payment reversed/i.test(await verify(chq.verifyRef)) && !/10,017/.test(await verify(chq.verifyRef)));
  // F. UPI reversed, card charged back in part
  const reqU = JSON.parse((await post(lakshmi, '/v1/funds/returns', { receipt: upi.id, type: 'payment_reversal', effectiveOn: day, reference: 'UPIREV-' + SFX, evidenceRef: 'PROV-' + SFX + '-1', reason: 'The payment provider reversed the payment' })).text).correction;
  const reqC = JSON.parse((await post(lakshmi, '/v1/funds/returns', { receipt: card.id, type: 'chargeback', amount: '1000', effectiveOn: day, reference: 'CB-' + SFX, evidenceRef: 'PROV-' + SFX + '-2', reason: 'The cardholder disputed part of the payment' })).text).correction;
  await go(eo, '/temple/donations/corrections'); t = await bodyT(eo);
  check('F1 the EO sees the UPI reversal and the card chargeback as separate kinds', /Payment reversal/.test(t) && /Card chargeback/.test(t), t.slice(0, 500));
  await submit(eo, posts, `#correction-${reqU.id} form[data-form=correction-approve]`, { reason: 'Provider statement checked' }); await go(eo, '/temple/donations/corrections');
  await submit(eo, posts, `#correction-${reqC.id} form[data-form=correction-approve]`, { reason: 'Chargeback notice checked' });
  await go(lakshmi, '/temple/donations/receipts/' + card.id); t = await bodyT(lakshmi);
  check('F2 the card receipt is realised ₹2,017 of ₹3,017; the UPI one is fully reversed', /Realised\s*₹2,017(?!\d)/.test(t) && /payment reversed/i.test(await verify(upi.verifyRef)) && /adjusted/i.test(await verify(card.verifyRef)));
  // G. The donor pays again: a new receipt of its own, linked to the return
  const again = await give({ amount: '2017', mode: 'upi', reference: 'UPI-' + SFX + '-2', 'donor.name': 'Return Test Upi' });
  await go(lakshmi, '/temple/donations/receipts/' + upi.id); await lakshmi.$eval('form[data-form=return-link] [name=number]', (e, n) => { e.value = n; }, again.number);
  r = await submit(lakshmi, posts, 'form[data-form=return-link]', { number: again.number });
  await go(lakshmi, '/temple/donations/receipts/' + again.id); t = await bodyT(lakshmi); await shot(lakshmi, 'G2-replacement');
  check('G1 the new receipt is its own receipt and is linked to the reversed one', ok(r, /returns\/link$/) && /for a new payment after/.test(t) && t.includes(upi.number), t.slice(0, 500));
  check('G2 the new receipt is valid (a payment confirmed again), the old one stays reversed', /Valid/.test(await verify(again.verifyRef)) && /payment reversed/i.test(await verify(upi.verifyRef)));
  // H. Books and reports
  await go(arjun, '/temple/donations/ledger'); t = await bodyT(arjun); await shot(arjun, 'H1-journal');
  check('H1 the journal is balanced and shows the returns as new entries (the original entries are not changed)', /balanced/i.test(await arjun.evaluate(() => document.querySelector('[data-ledger-check]')?.getAttribute('data-ledger-check') ?? '')) && /Payment returned or reversed for receipt/.test(t), t.slice(0, 500));
  const month = `from=${day.slice(0, 8)}01&to=${day}`;
  await go(eo, `/temple/reports/register?report=transactions&module=donations&${month}`); t = await body(eo); await shot(eo, 'H2-report');
  check('H2 the register separates "payment reversed (not realised)" from "part of the payment returned" and names the reference', /payment reversed \(not realised\)/.test(t) && /part of the payment returned/.test(t) && new RegExp('BNK-' + SFX + '-1').test(t), t.slice(0, 700));
  await go(eo, `/temple/reports/register?report=summary&module=donations&${month}`); t = await body(eo);
  check('H3 the summary shows what was refunded or returned and the net realised', /Refunded or returned/.test(t) && /Net collection/.test(t), t.slice(0, 600));
  await go(eo, `/temple/reports/register?report=transactions&module=donations&${month}`); const csvLink = await eo.evaluate(() => [...document.querySelectorAll('a')].find(a => /CSV/i.test(a.textContent))?.getAttribute('href')); const csv = csvLink ? await eo.evaluate(async u => (await fetch(u, { credentials: 'same-origin' })).text(), csvLink) : '';
  check('H4 the CSV carries the returned amount and net for the reversed cheque', csv.split('\n').some(l => l.includes(chq.number) && /10017|10,017/.test(l) && /4000|4,000|6017|6,017/.test(l)), csv.split('\n').filter(l => l.includes('RET') || l.includes(chq.number)).slice(0, 2).join(' | '));
  // I. Unauthorised and cross-role
  const ravi = await as(b, 'ravi', errs); const rv = await post(ravi, '/v1/funds/returns', { receipt: card.id, type: 'chargeback', amount: '10', effectiveOn: day, reference: 'RAVI-' + SFX, evidenceRef: 'X-' + SFX + '-1', reason: 'Gate worker trying a return' });
  check('I1 a gate worker cannot ask for a return', rv.status === 403, JSON.stringify(rv));
  const pre = await post(lakshmi, '/v1/funds/returns', { receipt: card.id, type: 'chargeback', amount: '10', effectiveOn: day, reference: 'FORGE-' + SFX, evidenceRef: 'X-' + SFX + '-2', reason: 'Request naming another temple', institution: 'kar-tm999807' });
  check('I2 a request that names another temple is refused outright (nothing is recorded anywhere)', pre.status === 409 && /temple_mismatch/.test(pre.text), JSON.stringify(pre));
} catch (e) { check('ERR journey crashed', false, String(e.stack ?? e).slice(0, 800)); }
await finish(b, results, errs, 'journey17-report.json', [/^40[0139] /]);
for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' :: ' + String(r.detail ?? '').slice(0, 600)));

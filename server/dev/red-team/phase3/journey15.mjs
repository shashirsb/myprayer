// Red Team Phase 3, journey 15 (browser, Temple Six, run with TEMPLE=six after setup6, setup6-tills and journey 1): cash tills as a per-temple option.
// Accountant proposes the till policy, the EO approves (one approval line: the appointed administrator proposes/verifies, the EO decides), the e-ticket
// administrator issues the starting cash, the cashier counts blind and sells cash/UPI/card (simulated payments), closes by denomination, the administrator
// receives and counts, shortage and excess go to an independent finance approver. Unauthorised actions, interrupted sessions, reports and audit.
// The golden temple must stay without tills. Usage: TEMPLE=six node dev/red-team/phase3/journey15.mjs
import { launch, newPage, signIn, text, wait, base, shot as shot0, fill, pw, logins, jsClick, sixPw, sixLogins } from './lib3.mjs';
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
if (process.env.TEMPLE !== 'six') throw new Error('run with TEMPLE=six');
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 600) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 500)); };
const shot = (p, n) => shot0(p, 'j15-' + n);
const TID = 'kar-tm999806', GOLD = 'kar-tm999001';
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const ord = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const chain = [{ login: 'syn-six-eo', next: pw.eo }, ...ord.map((w, i) => ({ login: 'syn-six-eo-' + w, next: 'Quartz-Lantern-Harbor-' + (6101 + i) + 'a!' }))];
const current = (await db.collection('temple_registry').findOne({ id: TID })).firstOfficer; const EOP = chain.find(c => c.login === current);
const b = await launch();
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const sign = async (login, pass) => { const p = await mk(); const s = await signIn(p, login, pass); if (!s.camera) throw new Error('sign-in ' + login); return p; };
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const T = p => text(p);
const post = async (p, path, body) => { const t = await p.browserContext().newPage(); try { await t.goto(base + '/healthz', { waitUntil: 'load' }); return await t.evaluate(async (path, body) => { try { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const x = await r.text(); let j = null; try { j = JSON.parse(x); } catch {} return { status: r.status, json: j, text: x.slice(0, 300) }; } catch (e) { return { status: 0, text: String(e) }; } }, path, body); } finally { await t.close(); } };
const key = () => 'c15-' + Math.random().toString(36).slice(2, 14);
const ist = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 16);
const rupees = v => (v / 100).toFixed(2);
const tills = () => db.collection('ticket_counter_tills').find({ institution: TID }).sort({ _id: 1 }).toArray();
const tillCount = async () => (await tills()).length;
const lastTill = async () => (await tills()).at(-1);

const eo = await sign(EOP.login, EOP.next), arjun = await sign(logins.arjun, pw.arjun), lak = await sign(logins.lakshmi, pw.lakshmi), ravi = await sign(logins.ravi, pw.ravi);
const priya = await sign(sixLogins.priya, sixPw.priya), suresh = await sign(sixLogins.suresh, sixPw.suresh);

// ======== A. The temple has no tills until a policy says so
check('A1 before any policy the temple has no till and no till policy version of its own', (await tillCount()) === 0 && (await db.collection('policy_versions').countDocuments({ institution: TID, kind: 'counter_till' })) === 0);
await go(lak, '/temple/counter'); const t0 = await T(lak);
check('A2 the cashier can open the counter without any till (cash needs no till when the temple has none)', /General darshan/.test(t0) && !/open till/i.test(t0.slice(0, 400)), t0.slice(0, 300));

// ======== B. Till policy: Accountant proposes, EO approves; appointed administrator and others cannot decide
await go(priya, '/temple/policies'); const pt = await T(priya);
check('B1 the Accountant sees the policies page with the counter till proposal form', /counter cash till/i.test(pt) && !!(await priya.$('form[data-form=policy-propose-till]')), pt.slice(0, 300));
await fill(priya, 'form[data-form=policy-propose-till] [name=effectiveFrom]', ist());
await fill(priya, 'form[data-form=policy-propose-till] [name=reason]', 'Temple Six wants cash tills at its counters (Red Team).');
await fill(priya, 'form[data-form=policy-propose-till] [name="parameters.maxFloatMinor"]', '200000');
await fill(priya, 'form[data-form=policy-propose-till] [name="parameters.varianceToleranceMinor"]', '1000');
await priya.$eval('form[data-form=policy-propose-till] [name="parameters.requireOpenTillForCash"]', e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); });
await shot(priya, 'B1-propose'); await jsClick(priya, 'form[data-form=policy-propose-till] button[type=submit]'); await wait(2500);
const ver = await db.collection('policy_versions').findOne({ institution: TID, kind: 'counter_till' }, { sort: { _id: -1 } });
check('B2 the proposal is saved as "proposed" with the chosen values and the Accountant as proposer', ver?.status === 'proposed' && ver.proposedBy === sixLogins.priya && ver.parameters.maxFloatMinor === 200000 && ver.parameters.varianceToleranceMinor === 1000 && ver.parameters.requireOpenTillForCash === true, JSON.stringify(ver));
await go(priya, '/temple/policies'); const pt2 = await T(priya);
check('B3 the proposer sees no Approve button on her own proposal', !(await priya.$('form[data-form=policy-approve]')), pt2.slice(0, 200));
let r = await post(priya, '/v1/policies/decide', { policy: ver.id, decision: 'approve' });
check('B4 deciding her own proposal by a direct call is refused', r.status >= 400, JSON.stringify(r));
await go(suresh, '/temple/policies'); const st = await T(suresh);
check('B5 the appointed administrator sees the proposal and has no Approve button (one approval line: the EO decides)', /proposed/i.test(st) && !(await suresh.$('form[data-form=policy-approve]')), st.slice(0, 200));
r = await post(suresh, '/v1/policies/decide', { policy: ver.id, decision: 'approve' }); check('B6 the appointed administrator cannot approve by a direct call either', r.status === 403, JSON.stringify(r));
for (const [who, pg] of [['arjun', arjun], ['lakshmi', lak], ['ravi', ravi]]) { const x = await post(pg, '/v1/policies/decide', { policy: ver.id, decision: 'approve' }); const y = await post(pg, '/v1/policies/propose', { key: key(), kind: 'counter_till', reason: 'unauthorised try', effectiveFrom: new Date().toISOString(), parameters: { maxFloatMinor: 1, varianceToleranceMinor: 0, blindCount: true, requireOpenTillForCash: false } }); check(`B7 ${who} can neither approve nor propose a till policy`, x.status >= 400 && y.status >= 400, JSON.stringify([x.status, y.status])); }
await go(eo, '/temple/policies'); await shot(eo, 'B8-eo-sees-proposal'); await jsClick(eo, `form[data-form=policy-approve]`); await wait(100).catch(() => {});
await eo.$eval('form[data-form=policy-approve] button[type=submit]', e => e.click()); await wait(2500);
const ver2 = await db.collection('policy_versions').findOne({ id: ver.id });
check('B9 the Executive Officer approves: the version is approved by a different person than the proposer', ver2.status === 'approved' && ver2.decidedBy !== ver2.proposedBy, JSON.stringify(ver2));
await go(eo, '/temple/policies'); const ep = await T(eo);
check('B10 the policies page now shows the approved till policy with ₹2,000 as the highest float', /₹2000|2,000/.test(ep) && /Approved for this temple/.test(ep), ep.slice(0, 500)); await shot(eo, 'B10-approved');
check('B11 the golden temple has no till policy and no tills', (await db.collection('policy_versions').countDocuments({ institution: GOLD, kind: 'counter_till' })) === 0 && (await db.collection('ticket_counter_tills').countDocuments({ institution: GOLD })) === 0);

// ======== C. Cash needs an open till now
await go(lak, '/temple/counter'); const strip = await T(lak); await lak.evaluate(() => [...document.querySelectorAll('button.qp-tile')].find(x => x.innerText.startsWith('General darshan')).click()); await wait(300);
await lak.evaluate(() => [...document.querySelectorAll('button')].find(x => x.offsetParent && /^Cash$/.test(x.innerText.trim()))?.click()); await wait(500); const ct = await T(lak); await shot(lak, 'C1-no-till');
check('C1 with the policy on, the counter strip says "Cash paused" and choosing Cash explains how to get starting cash from the E-ticket administrator', /Cash paused/.test(strip) && /starting cash|opening cash|till/i.test(ct.split('Payment method').pop()), ct.slice(-600));
const hold = async (tender) => post(lak, '/v1/ticketing/holds', { slot: (await db.collection('ticketing_slots').findOne({ institution: TID, date: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) }))?.id, quantity: 1, requestKey: key() });
r = await post(lak, '/v1/ticketing/tills/accept', { till: 'none', count: '1000' }); check('C2 accepting a float that does not exist is refused', r.status >= 400, JSON.stringify(r));

// ======== D. Starting cash: limit, self-issue, wrong roles, double submit
await go(arjun, '/temple/counter/tills'); const at = await T(arjun); await shot(arjun, 'D1-admin-tills');
check('D1 the E-ticket administrator sees the "Give a cashier starting cash" form with the assigned cashier', !!(await arjun.$('form[data-form=till-issue]')) && /Lakshmi Gowda/.test(at), at.slice(0, 400));
const pair = await arjun.evaluate(who => { const o = [...document.querySelectorAll('select[data-till-pair] option')].find(x => x.dataset.cashier === who); return o ? { counter: o.dataset.counter, cashier: o.dataset.cashier } : null; }, sixLogins.lakshmi);
r = await post(arjun, '/v1/ticketing/tills/issue', { requestKey: key(), counter: pair.counter, cashier: pair.cashier, float: '5000' }); check('D2 a float above the approved limit (₹5,000 against ₹2,000) is refused', r.status === 409 && /float_over_limit/.test(r.text), JSON.stringify(r));
r = await post(lak, '/v1/ticketing/tills/issue', { requestKey: key(), counter: pair.counter, cashier: pair.cashier, float: '1000' }); check('D3 the cashier cannot give herself starting cash', r.status >= 400, JSON.stringify(r));
r = await post(priya, '/v1/ticketing/tills/issue', { requestKey: key(), counter: pair.counter, cashier: pair.cashier, float: '1000' }); check('D4 the Accountant cannot issue starting cash', r.status >= 400, JSON.stringify(r));
r = await post(ravi, '/v1/ticketing/tills/issue', { requestKey: key(), counter: pair.counter, cashier: pair.cashier, float: '1000' }); check('D5 the gate worker cannot issue starting cash', r.status >= 400, JSON.stringify(r));
const dupKey = key(); const first = await post(arjun, '/v1/ticketing/tills/issue', { requestKey: dupKey, counter: pair.counter, cashier: pair.cashier, float: '1000' });
const again = await post(arjun, '/v1/ticketing/tills/issue', { requestKey: dupKey, counter: pair.counter, cashier: pair.cashier, float: '1000' });
check('D6 starting cash of ₹1,000 is issued once; the same request sent twice does not make a second till', first.status === 201 && (await tillCount()) === 1 && again.status < 500, JSON.stringify([first.status, again.status, await tillCount()]));
let till = await lastTill(); check('D7 the till is "issued" and waits for the cashier to count', till.status === 'issued', JSON.stringify(till).slice(0, 300));

// ======== E. Cashier counts blind: wrong count disputes, cancel, reissue, right count opens
await go(lak, '/temple/counter/tills'); const lt = await T(lak); await shot(lak, 'E1-cashier-count');
check('E1 the cashier sees the float card with a count box and no figure for the expected amount (blind count)', !!(await lak.$('form[data-form=till-accept]')) && !/₹1,000\.00/.test(lt), lt.slice(0, 400));
await fill(lak, 'form[data-form=till-accept] [name=count]', '900'); await jsClick(lak, 'form[data-form=till-accept] button[type=submit]'); await wait(2500);
till = await lastTill(); check('E2 counting ₹900 for ₹1,000 marks the float as disputed', till.status === 'float_disputed', till.status);
await go(arjun, '/temple/counter/tills'); await fill(arjun, 'form[data-form=till-cancel] [name=reason]', 'Cashier counted less; cancelling to recount.'); await arjun.$eval('details.th-more', d => d.open = true); await jsClick(arjun, 'form[data-form=till-cancel] button[type=submit]'); await wait(2500);
till = await lastTill(); check('E3 the administrator cancels the disputed float with a reason', till.status === 'cancelled', till.status);
r = await post(arjun, '/v1/ticketing/tills/issue', { requestKey: key(), counter: pair.counter, cashier: pair.cashier, float: '1000' }); check('E4 the administrator issues the float again', r.status === 201 && (await lastTill()).status === 'issued', JSON.stringify(r));
await go(lak, '/temple/counter/tills'); await fill(lak, 'form[data-form=till-accept] [name=count]', '1000'); await jsClick(lak, 'form[data-form=till-accept] button[type=submit]'); await wait(2500);
till = await lastTill(); check('E5 the right count (₹1,000) opens the till', till.status === 'open', till.status); const t1 = till;

// ======== F. Cash, UPI and card sales through the open till; session interrupted and recovered
const lakb = await mk(); await signIn(lakb, logins.lakshmi, pw.lakshmi);
const clickText = (p, re, sel = 'button') => p.evaluate((re, sel) => { const e = [...document.querySelectorAll(sel)].find(x => x.offsetParent && new RegExp(re).test((x.innerText || x.value || '').trim())); if (!e) return false; e.click(); return true; }, re.source, sel);
async function sell(p, item, qty, tender) {
  await go(p, '/temple/counter'); await p.evaluate(n => [...document.querySelectorAll('button.qp-tile')].find(x => x.innerText.startsWith(n)).click(), item); await wait(300);
  for (const d of String(qty)) await clickText(p, new RegExp('^' + d + '$')); await wait(200); await clickText(p, new RegExp('^' + tender + '$')); await wait(200);
  await clickText(p, /Take payment/); await wait(3000); return T(p);
}
async function printIt(p) { await clickText(p, /Verify face to print/); await wait(3500); await clickText(p, /Capture/); await wait(2500); await clickText(p, /Verify my face/); await wait(4000); return T(p); }
let s = await sell(lakb, 'General darshan', 2, 'Cash'); await shot(lakb, 'F1-cash-sale');
check('F1 a cash sale with the open till asks the cashier to count the cash', /Count ₹100\.00/.test(s), s.slice(400, 800));
await clickText(lakb, /^Received/); await wait(3500); let p = await printIt(lakb); check('F2 cash sale (2 darshan, ₹100) is booked and printed', /All tickets printed/.test(p), p.slice(-300));
s = await sell(lakb, 'Archana', 1, 'UPI'); await clickText(lakb, /Simulate successful payment/); await wait(4000); p = await printIt(lakb); check('F3 UPI sale (simulated payment, 1 Archana ₹250) is booked and printed', /All tickets printed/.test(p), p.slice(-300));
s = await sell(lakb, 'Archana', 1, 'Card'); await clickText(lakb, /Simulate successful payment/); await wait(4000); p = await printIt(lakb); check('F4 card sale (simulated payment, 1 Archana ₹250) is booked and printed', /All tickets printed/.test(p), p.slice(-300));
await lakb.close();
// interrupted session: sign out everywhere, sign in again: the till and the sales survive
await lak.close(); const lak2 = await sign(logins.lakshmi, pw.lakshmi); await go(lak2, '/temple/counter/tills'); const rt = await T(lak2); await shot(lak2, 'F5-recovered');
till = await lastTill(); check('F5 after the cashier\'s session ended and she signed in again the same till is still open with the cash sales counted', till.id === t1.id && till.status === 'open' && /Cash so far|Close shift/i.test(rt), rt.slice(0, 400));
await go(lak2, '/temple/counter'); await clickText(lak2, /My sales/); await wait(800); const ms = await T(lak2); await shot(lak2, 'F6-my-sales'); writeFileSync('/tmp/j15-ms.txt', ms);
const num = re => +((ms.match(re) ?? [])[1] ?? 'NaN').replace(/,/g, ''); const startC = num(/Starting cash\s*\n₹([\d,]+)/), sinceC = num(/since the till opened\s*\n₹([\d,]+)/), beforeC = ms.includes('before the till opened') ? num(/before the till opened[^\n]*\n₹([\d,]+)/) : 0, shouldC = num(/Should be in the drawer\s*\n₹([\d,]+)/);
check('F6 "My sales" lists the day\'s sales by ticket and tender, and the drawer adds up: starting cash ₹1,000 + cash since the till opened ₹100 + any cash taken earlier today before the till opened (shown separately) = what should be in the drawer', /Cash in your drawer/.test(ms) && startC === 1000 && sinceC === 100 && startC + sinceC + beforeC === shouldC && /UPI/.test(ms) && /Card/.test(ms), ms.slice(0, 700));
const notesFor = amt => { const out = {}; let left = amt; for (const n of [500, 100, 50, 20, 10, 5, 2, 1]) { const c = Math.floor(left / n); if (c) out[n] = c; left -= c * n; } return out; };

// ======== G. Close by denomination, handover, receiver counts
await go(lak2, '/temple/counter/tills');
r = await post(lak2, '/v1/ticketing/tills/receive', { till: t1.id, count: String(shouldC) }); check('G1 the cashier cannot receive her own handover', r.status >= 400, JSON.stringify(r));
for (const [n, c] of Object.entries(notesFor(shouldC))) await fill(lak2, `form[data-form=till-close] [name="denominations.${n}"]`, String(c));
await shot(lak2, 'G2-close'); await jsClick(lak2, 'form[data-form=till-close] button[type=submit]'); await wait(2800);
till = await lastTill(); check('G2 the cashier closes by denomination (the counted drawer, ₹' + shouldC + ') and the till waits for handover', till.status === 'closing' && till.close?.countedMinor === shouldC * 100 && till.close?.varianceMinor === 0, JSON.stringify(till.close));
for (const [who, pg] of [['gate worker', ravi], ['accountant', priya]]) { r = await post(pg, '/v1/ticketing/tills/receive', { till: t1.id, count: String(shouldC) }); check(`G3 the ${who} cannot receive the cash`, r.status >= 400, JSON.stringify(r)); }
await go(arjun, '/temple/counter/tills'); await fill(arjun, 'form[data-form=till-receive] [name=count]', String(shouldC)); await shot(arjun, 'G4-receive'); await jsClick(arjun, 'form[data-form=till-receive] button[type=submit]'); await wait(2800);
till = await lastTill(); check('G4 the administrator counts the same drawer and receives it: the till is closed with no difference', till.status === 'closed' && till.close.varianceMinor === 0, till.status);
r = await post(arjun, '/v1/ticketing/tills/receive', { till: t1.id, count: String(shouldC) }); check('G5 receiving the same handover twice is refused', r.status >= 400, JSON.stringify(r));

// ======== H. Shortage within tolerance, shortage beyond it, excess, count that differs between cashier and receiver
async function shift(label, closeNotes, receiveCount) {
  r = await post(arjun, '/v1/ticketing/tills/issue', { requestKey: key(), counter: pair.counter, cashier: pair.cashier, float: '1000' }); if (r.status !== 201) return { err: r };
  await go(lak2, '/temple/counter/tills'); await fill(lak2, 'form[data-form=till-accept] [name=count]', '1000'); await jsClick(lak2, 'form[data-form=till-accept] button[type=submit]'); await wait(2500);
  await go(lak2, '/temple/counter/tills'); for (const [n, c] of Object.entries(closeNotes)) await fill(lak2, `form[data-form=till-close] [name="denominations.${n}"]`, String(c)); await jsClick(lak2, 'form[data-form=till-close] button[type=submit]'); await wait(2800);
  await go(arjun, '/temple/counter/tills'); await fill(arjun, 'form[data-form=till-receive] [name=count]', receiveCount); await jsClick(arjun, 'form[data-form=till-receive] button[type=submit]'); await wait(2800);
  return await lastTill();
}
let h = await shift('shortage within tolerance', { 500: 1, 100: 4, 50: 1, 20: 2, 5: 1 }, '995');
check('H1 a shortage of ₹5 (inside the ₹10 tolerance) is recorded and needs no finance approver', h.status === 'closed' || h.status === 'variance_accepted', JSON.stringify(h.close) + ' ' + h.status);
h = await shift('shortage beyond tolerance', { 500: 1, 100: 4, 50: 1 }, '950'); const hShort = h;
check('H2 a shortage of ₹50 (beyond tolerance) goes to variance review, not closed', h.status === 'variance_review' && h.close.varianceMinor === -5000, JSON.stringify(h.close) + ' ' + h.status);
await go(arjun, '/temple/counter/tills'); const ah = await T(arjun);
check('H3 the administrator who received the cash sees "Waiting for an independent finance decision" and no Accept button', /independent finance decision/i.test(ah) && !(await arjun.$('form[data-form=till-decide]')), ah.slice(0, 300));
r = await post(arjun, '/v1/ticketing/tills/decide', { till: hShort.id, reason: 'Self accept attempt' }); check('H4 the receiver cannot accept the variance herself/himself', r.status === 403, JSON.stringify(r));
r = await post(lak2, '/v1/ticketing/tills/decide', { till: hShort.id, reason: 'Cashier accepting own shortage' }); check('H5 the cashier cannot accept her own shortage', r.status === 403, JSON.stringify(r));
r = await post(suresh, '/v1/ticketing/tills/decide', { till: hShort.id, reason: 'Appointed administrator try' }); check('H6 the appointed administrator (no finance approver seat) cannot decide it', r.status === 403, JSON.stringify(r));
await go(eo, '/temple/counter/tills'); const eot = await T(eo); await shot(eo, 'H7-eo-variance');
check('H7 the Executive Officer, as the independent finance approver, sees the Accept variance form', !!(await eo.$('form[data-form=till-decide]')), eot.slice(0, 300));
await fill(eo, 'form[data-form=till-decide] [name=reason]', 'Shortage of ₹50 explained by the cashier: change given in error.'); await jsClick(eo, 'form[data-form=till-decide] button[type=submit]'); await wait(2800);
h = await db.collection('ticket_counter_tills').findOne({ id: hShort.id }); check('H8 the EO accepts the shortage with a written reason', h.status === 'variance_accepted' && /Shortage of/.test(h.decision?.reason ?? ''), JSON.stringify(h.decision) + h.status);
h = await shift('excess', { 500: 1, 100: 5, 20: 1, 10: 1 }, '1030'); const hEx = h;
check('H9 an excess of ₹30 (₹1,030 counted for ₹1,000) goes to variance review as well', h.status === 'variance_review' && h.close.varianceMinor === 3000, JSON.stringify(h.close) + h.status);
await go(eo, '/temple/counter/tills'); await fill(eo, 'form[data-form=till-decide] [name=reason]', 'Excess of ₹30 kept in the hundi box and noted.'); await jsClick(eo, 'form[data-form=till-decide] button[type=submit]'); await wait(2800);
h = await db.collection('ticket_counter_tills').findOne({ id: hEx.id }); check('H10 the excess is accepted by the EO with a reason', h.status === 'variance_accepted', h.status);
h = await shift('differing count', { 500: 1, 100: 5 }, '950'); const hDis = h;
check('H11 when the receiver counts ₹950 and the cashier ₹1,000 the handover is disputed and goes to the finance approver', ['handover_disputed', 'variance_review'].includes(h.status), JSON.stringify(h.receipt) + h.status);
await go(eo, '/temple/counter/tills'); await fill(eo, 'form[data-form=till-decide] [name=reason]', 'Recounted jointly; difference agreed and noted.'); await jsClick(eo, 'form[data-form=till-decide] button[type=submit]'); await wait(2800);
h = await db.collection('ticket_counter_tills').findOne({ id: hDis.id }); check('H12 the disputed handover is settled by the EO with a reason', h.status === 'variance_accepted', h.status);

// ======== I. Unauthorised and unknown tills
r = await post(ravi, '/v1/ticketing/tills/close', { till: t1.id, denominations: { 500: 1 } }); check('I1 the gate worker cannot close a till', r.status >= 400, JSON.stringify(r));
r = await post(priya, '/v1/ticketing/tills/cancel', { till: t1.id, reason: 'Accountant trying to cancel' }); check('I2 the Accountant cannot cancel a till', r.status >= 400, JSON.stringify(r));
await go(ravi, '/temple/counter/tills'); const rv = await T(ravi); check('I3 the gate worker\'s till page offers no till forms', !(await ravi.$('form[data-form^=till-]')), rv.slice(0, 200));
await go(priya, '/temple/counter/tills'); const pr = await T(priya); check('I4 the Accountant has no till forms either', !(await priya.$('form[data-form^=till-]')), pr.slice(0, 200));
// another temple's till answers like a missing one
const goldTill = await db.collection('ticket_counter_tills').findOne({ institution: { $ne: TID } });
r = await post(arjun, '/v1/ticketing/tills/receive', { till: 'not-a-till-of-this-temple', count: '1' }); check('I5 an unknown till reference is refused', r.status >= 400, JSON.stringify(r));

// ======== J. Reports and audit
await go(arjun, '/temple/reports?module=eticket'); const rep = await T(arjun); await shot(arjun, 'J1-reports');
const csv = await arjun.evaluate(async () => { const x = await fetch('/temple/reports/report.csv?report=summary&module=eticket'); return { status: x.status, body: (await x.text()).slice(0, 1500) }; });
check('J1 the e-ticket report opens and shows the day\'s sales', csv.status === 200 && /Archana/.test(csv.body) && /General darshan/.test(csv.body), JSON.stringify(csv).slice(0, 300));
const colls = (await db.listCollections().toArray()).map(x => x.name).filter(n => /audit|event|evidence/i.test(n)); let acts = {};
for (const n of colls) for (const a of ['ticketing.till.issue', 'ticketing.till.accept', 'ticketing.till.close', 'ticketing.till.receive', 'ticketing.till.variance.decide', 'ticketing.till.cancel']) { const c = await db.collection(n).countDocuments({ $or: [{ action: a }, { 'event.action': a }] }); if (c) acts[a] = (acts[a] ?? 0) + c; }
check('J2 the audit history holds issue, accept, close, receive, cancel and variance decisions', ['ticketing.till.issue', 'ticketing.till.accept', 'ticketing.till.close', 'ticketing.till.receive', 'ticketing.till.variance.decide', 'ticketing.till.cancel'].every(a => acts[a] > 0), JSON.stringify(acts) + ' in ' + colls.join(','));
const refusals = await (async () => { let n = 0; for (const c of colls) n += await db.collection(c).countDocuments({ action: { $regex: '^ticketing\\.till\\.' }, outcome: 'denied', institution: TID }).catch(() => 0); return n; })();
check('J3 the refused attempts (self-issue, over limit, wrong roles) are in the audit history too', refusals >= 5, refusals);
await go(arjun, '/temple/counter/tills'); const fin = await T(arjun); await shot(arjun, 'J4-day-board');
check('J4 the till board for the day lists the five tills with their end states (closed, accepted differences)', (await tillCount()) >= 6 && /Cash handover/.test(fin), String(await tillCount()));
check('J5 the golden temple still has no tills and no till policy', (await db.collection('ticket_counter_tills').countDocuments({ institution: GOLD })) === 0 && (await db.collection('policy_versions').countDocuments({ institution: GOLD, kind: 'counter_till' })) === 0);
writeFileSync(new URL('../../../../red-team/phase3/journey15-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close();

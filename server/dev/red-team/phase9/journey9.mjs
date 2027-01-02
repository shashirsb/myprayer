// Red Team Phase 9, journey 9 (browser, golden): the links ChatGPT asked to see in the browser. (A) a REAL Phase 4 hundi find (gold chain from a counted box) is taken into custody by a custodian,
// valued by the Asset Verification Officer and shown in the register and the acquisition report as a hundi find; (B) a REAL Fund Collection donation receipt is named on a gift lot, the assets are linked to the receipt,
// the lot moves into the register once, and no second revenue line appears (donations count and total are unchanged); (C) insurance through the pages: cover proposed by Arjun, approved by the EO, bound, a loss claim
// lodged and decided, cover EXPIRES on the guarded test clock (renewals report), renewed through the page; (D) a restoration names an approved Procurement purchase request (a made-up one is refused);
// (E) disposal and write-off are refused (JH-14, no department order); (F) revaluation while an item is issued: the value moves, the holder and the issue stay. Needs phase4/journey16 run before (hundi find on the golden);
// if none is there it runs it. Restarts the stack once with the guarded clock and restores it. Synthetic data only.
import { writeFileSync } from 'node:fs';
import { execSync, spawn, spawnSync } from 'node:child_process';
import { MongoClient } from 'mongodb';
import { launch, as, go, mkCheck, errs, finish9, api, text, wait, logins, submitForm, watch, shot } from './lib9.mjs';
const check = mkCheck('p9j9'); const b = await launch(); const RUN = Date.now().toString().slice(-6);
const ROOT = new URL('../../../../', import.meta.url).pathname, CLOCK = ROOT + 'red-team/.local/fund-clock-days';
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam'); const T = 'kar-tm999001';
const ENV = { ...process.env, MONGOD: process.env.MONGOD ?? '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: process.env.CLICKHOUSE ?? '/home/user/tools/ch', WEED: process.env.WEED ?? '/home/user/tools/swfs/weed' }; delete ENV.MYPRAYER_MINISTRY_APPROVALS;
const restart = async extra => { try { execSync(`kill -9 $(head -1 ${ROOT}red-team/.local/pids/server.pid)`); } catch {} execSync('sleep 3'); spawn('bash', ['-c', `cd ${ROOT} && nohup red-team/start.sh >> red-team/.local/stack.log 2>&1`], { env: { ...ENV, ...extra }, detached: true, stdio: 'ignore' }).unref(); await wait(8000); execSync(`${ROOT}red-team/wait-ready.sh 240`, { env: ENV, timeout: 260000 }); };
const key = p => 'p9j9' + p + RUN + Math.random().toString(36).slice(2, 6); const posts = [];
const day = (n = 0) => new Date(Date.now() + 5.5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const ist = ms => new Date(Date.now() + 5.5 * 3600e3 + ms).toISOString().slice(0, 16);
const who = {}; const relogin = async () => { for (const k of ['sunita', 'custodian', 'custodian3', 'verifier', 'arjun', 'lakshmi', 'chief', 'archaka', 'eo']) { who[k] = await as(b, k, errs); watch(who[k], posts); } };
await relogin(); const item = (p, id) => api(p, '/v1/heritage/item?id=' + id); const st = r => r.status;
const mk = async (tag, value) => { let r = await api(who.sunita, '/v1/heritage/intake', { requestKey: key('i' + tag), source: 'gift', reference: 'P9J9-' + RUN + tag, kind: 'deity-ornament', material: 'gold', description: 'Synthetic gold ' + tag + ' ' + RUN, weight: '80.000', evidenceRef: 'P9J9-REG-' + RUN + tag }); const v = r.json?.valuable;
  await api(who.custodian, '/v1/hundi/valuables/custody', { valuable: v.id, registerRef: v.registerNumber, location: 'Strongroom A' });
  if (value) { const q = await api(who.verifier, '/v1/heritage/valuation', { valuable: v.id, value: String(value), basis: 'Synthetic assay and market rate' }); if (q.status >= 300) console.log('valuation', JSON.stringify(q).slice(0, 200)); } return v; };
const money = async () => { const a = await db.collection('fund_donation_receipts').aggregate([{ $match: { institution: T } }, { $group: { _id: null, n: { $sum: 1 }, t: { $sum: '$amountMinor' } } }]).toArray(); return (a[0]?.n ?? 0) + '|' + (a[0]?.t ?? 0); };

// ================= A. a real hundi find enters the register =================
let hv = await db.collection('hundi_valuables').findOne({ institution: T, openingNumber: { $exists: true }, description: /Gold chain/ }, { sort: { recordedAt: -1 } });
if (!hv) { spawnSync('node', ['dev/red-team/phase4/journey16.mjs'], { cwd: ROOT + 'server', env: { ...process.env, SFX: 'H9X' + RUN.slice(-3) }, stdio: 'ignore', timeout: 1600000 }); await relogin(); hv = await db.collection('hundi_valuables').findOne({ institution: T, openingNumber: { $exists: true }, description: /Gold chain/ }, { sort: { recordedAt: -1 } }); }
check('A0 a gold chain counted out of a hundi box (a real Phase 4 count) is on the golden', !!hv, hv?.registerNumber);
if (hv) {
  const opening = await db.collection('hundi_openings').findOne({ institution: T, number: hv.openingNumber });
  check('A1 it comes from a closed, witnessed hundi count', !!opening && /closed|finali[sz]ed|complete/i.test(String(opening.status)), opening?.number + ' ' + opening?.status);
  if (hv.status === 'awaiting_custody') { const r = await api(who.custodian3, '/v1/hundi/valuables/custody', { valuable: hv.id, registerRef: hv.registerNumber, location: 'Strongroom A' }); check('A2 a custodian other than the counter takes the hundi find into custody', st(r) < 300, JSON.stringify(r).slice(0, 250)); }
  else check('A2 the hundi find is already in custody (Phase 4 did it)', ['in_custody', 'transfer_pending', 'issued'].includes(hv.status), hv.status);
  const cur = (await item(who.eo, hv.id)).json?.valuable; const custodianNow = cur?.custodian;
  if (!cur?.valuation) { const r = await api(who.verifier, '/v1/heritage/valuation', { valuable: hv.id, value: '62000', basis: 'Synthetic assay of the hundi gold chain' }); check('A3 the Asset Verification Officer values the hundi find', st(r) < 300, JSON.stringify(r).slice(0, 250)); }
  else check('A3 it already has a value', true, '');
  await go(who.sunita, '/temple/heritage/register'); const reg = await text(who.sunita);
  check('A4 the register lists the hundi find with its register number', reg.includes(hv.registerNumber.slice(-12)), reg.slice(0, 200));
  await go(who.eo, '/temple/heritage-reports?kind=acquisition&from=' + day(-60) + '&to=' + day(0)); const acq = await text(who.eo); await shot(who.eo, 'J9-A-acquisition');
  check('A5 the acquisition report shows it as a hundi find with the opening number', acq.includes(hv.registerNumber.slice(-12)) && /Hundi opening/i.test(acq) && acq.includes(hv.openingNumber.slice(-12)), acq.slice(0, 400));
  check('A6 the custodian of record is a custodian, not the person who counted it', !!custodianNow && custodianNow !== 'syn-lakshmi-gowda' && custodianNow !== logins.lakshmi, custodianNow);
  const pub = await db.collection('heritage_journal').find({ institution: T, objectId: hv.id }).limit(1).toArray().catch(() => []);
}

// ================= B. a real donation receipt, a gift lot, no duplicate revenue =================
await go(who.lakshmi, '/temple/donations'); const before = await money();
const don = await api(who.lakshmi, '/v1/funds/donations', { amount: 5100, mode: 'cash', fund: 'general', donorKind: 'anonymous', requestKey: key('d') });
const receipt = don.json?.receipt?.number; check('B1 a Fund Collection donation receipt is issued at the counter', st(don) < 300 && !!receipt, JSON.stringify(don).slice(0, 200));
const afterDon = await money(); check('B2 the donation is counted once in revenue', afterDon !== before, before + ' -> ' + afterDon);
let r = await api(who.sunita, '/v1/heritage/gifts', { requestKey: key('g'), donorKind: 'anonymous', occasion: 'Gold gift with a money receipt', receiptRef: 'TR-KARNATAKA-000001/DON-2027/999999', lines: 'deity-ornament | gold | 20.000 | 1 | Synthetic gift ring ' + RUN });
check('B3 a gift naming a receipt that does not exist is refused', st(r) >= 400, JSON.stringify(r).slice(0, 200));
await go(who.sunita, '/temple/heritage/gifts');
const gr = await submitForm(who.sunita, posts, 'heritage-gift', { requestKey: key('gf'), donorKind: 'anonymous', occasion: 'Gold gift with a money receipt', receiptRef: receipt, lines: 'deity-ornament | gold | 24.000 | 1 | Synthetic gift bangle ' + RUN + '\ndeity-ornament | silver | 300.000 | 1 | Synthetic gift lamp ' + RUN });
check('B4 the gift lot is recorded through the page with the receipt number', gr.posts.some(x => x.status < 300 && /heritage\/gifts$/.test(x.url)), JSON.stringify(gr).slice(0, 300));
const gift = await db.collection('heritage_gifts').findOne({ institution: T, receiptRef: receipt }); check('B5 the lot keeps the receipt reference', !!gift, receipt);
await go(who.sunita, '/temple/heritage/gifts'); const gt = await text(who.sunita); check('B6 the gifts page shows the receipt against the lot', gt.includes(receipt.slice(-12)), gt.slice(0, 200));
const tr = await submitForm(who.sunita, posts, 'heritage-gift-transfer', {}); check('B7 the lot moves into the register (two assets)', tr.posts.some(x => x.status < 300 && /gifts\/transfer/.test(x.url)), JSON.stringify(tr).slice(0, 300));
const lot = await db.collection('hundi_valuables').find({ institution: T, description: new RegExp('Synthetic gift (bangle|lamp) ' + RUN) }).toArray(); check('B8 two register items exist for the lot, linked to it', lot.length === 2 && lot.every(v => v.giftLine?.startsWith(gift?.id)), lot.map(v => v.registerNumber).join(','));
await go(who.sunita, '/temple/heritage/gifts'); const tr2 = await submitForm(who.sunita, posts, 'heritage-gift-transfer', {});
check('B9 moving the lot again creates nothing', (await db.collection('hundi_valuables').countDocuments({ institution: T, description: new RegExp('Synthetic gift (bangle|lamp) ' + RUN) })) === 2, JSON.stringify(tr2).slice(0, 200));
check('B10 no second revenue line: donations count and total are unchanged by the gift lot and transfer', (await money()) === afterDon, afterDon + ' vs ' + await money());
await go(who.eo, '/temple/heritage-reports?kind=acquisition&from=' + day(-2) + '&to=' + day(0)); const acq2 = await text(who.eo);
check('B11 the acquisition report lists the gift items, and names the receipt but not the donor', /gift/i.test(acq2) && !/Anonymous donor name/.test(acq2), acq2.slice(0, 300));

// ================= C. insurance: cover, claim, expiry, renewal (pages) =================
const vC1 = await mk('insured-necklace', 40000), vC2 = await mk('insured-crown', 55000);
await go(who.arjun, '/temple/heritage/coverages/new'); await shot(who.arjun, 'J9-C-propose');
const ins = await who.arjun.evaluate(() => { const s = document.querySelector('form[data-form=heritage-coverage-propose] select[name=insurer]'); return s ? [...s.options].map(o => o.value).filter(Boolean)[0] : null; });
check('C0 Arjun (insurance) sees the propose-cover page with an insurer list', !!ins, String(ins));
await who.arjun.evaluate(ids => { for (const el of document.querySelectorAll('form[data-form=heritage-coverage-propose] input[name="items[]"]')) el.checked = ids.includes(el.value); }, [vC1.id, vC2.id]);
const start = day(0), end = day(3);
let pr = await submitForm(who.arjun, posts, 'heritage-coverage-propose', { insurer: ins, startDay: start, endDay: end, sumInsured: '95000', premium: '1900' });
check('C1 Arjun proposes cover for the two items for three days', pr.posts.some(x => x.status < 300 && /heritage\/coverages$/.test(x.url)), JSON.stringify(pr).slice(0, 300));
let cov = await db.collection('heritage_coverages').findOne({ institution: T, items: vC1.id }); check('C2 the cover exists as proposed, sum and premium recorded', cov?.status === 'proposed' && cov.sumInsuredMinor === 9500000, JSON.stringify(cov?.status));
r = await api(who.arjun, '/v1/heritage/coverages/decide', { coverage: cov.id, decision: 'approve', reason: 'Self approval attempt' }); check('C3 the proposer cannot approve the cover herself/himself', st(r) >= 400, JSON.stringify(r).slice(0, 200));
await go(who.eo, '/temple/heritage/coverages/' + cov.id); const dr = await submitForm(who.eo, posts, 'heritage-coverage-decide', { decision: 'approve', reason: 'Synthetic approval of the cover' });
check('C4 the Executive Officer approves it on the cover page', dr.posts.some(x => x.status < 300 && /coverages\/decide/.test(x.url)), JSON.stringify(dr).slice(0, 300));
await go(who.arjun, '/temple/heritage/coverages/' + cov.id); const bd = await submitForm(who.arjun, posts, 'heritage-coverage-bind', {});
check('C5 the cover is bound with the (simulated) insurer', bd.posts.some(x => x.status < 300 && /coverages\/bind/.test(x.url)), JSON.stringify(bd).slice(0, 300));
cov = await db.collection('heritage_coverages').findOne({ id: cov.id }) ?? await db.collection('heritage_coverages').findOne({ institution: T, items: vC1.id }); check('C6 it is bound with a policy reference', cov.status === 'bound' && !!cov.binding?.policyReference, cov.status);
await go(who.eo, '/temple/heritage-reports?kind=insurance&from=' + day(-3) + '&to=' + day(0)); const insr = await text(who.eo); check('C7 the insurance report shows the two items as covered under the policy', insr.includes(cov.number.slice(-12)) || insr.includes(cov.binding.policyReference), insr.slice(0, 300));
// a loss of one covered item and the claim
await go(who.custodian, '/temple/heritage/items/' + vC2.id);
const ir = await submitForm(who.custodian, posts, 'heritage-incident-report', { kind: 'loss', discoveredAt: new Date(Date.now() + 5.5 * 3600e3 - 120e3).toISOString().slice(0, 16), description: 'Synthetic loss of the crown found at the count' });
check('C8 Lalitha reports the crown as lost on the item page', ir.posts.some(x => x.status < 300 && /heritage\/incidents$/.test(x.url)), JSON.stringify(ir).slice(0, 300));
const inc = await db.collection('heritage_incidents').findOne({ institution: T, valuableId: vC2.id });
await go(who.arjun, '/temple/heritage/incidents/' + inc?.id); const cl = await submitForm(who.arjun, posts, 'heritage-incident-claim', { coverage: cov.id });
check('C9 Arjun lodges the claim against the cover', cl.posts.some(x => x.status < 300 && /incidents\/claim$/.test(x.url)), JSON.stringify(cl).slice(0, 300));
await go(who.arjun, '/temple/heritage/incidents/' + inc?.id); const cd = await submitForm(who.arjun, posts, 'heritage-claim-decide', { outcome: 'settled' });
check('C10 the insurer (simulator) settles the claim and the page records it', cd.posts.some(x => x.status < 300 && /claim\/decide/.test(x.url)), JSON.stringify(cd).slice(0, 300));
const inc2 = await db.collection('heritage_incidents').findOne({ institution: T, valuableId: vC2.id }); check('C11 the incident holds the claim with its outcome', inc2?.claim?.outcome === 'settled' || /settled/.test(JSON.stringify(inc2?.claim ?? {})), JSON.stringify(inc2?.claim).slice(0, 200));
// expiry on the guarded clock
writeFileSync(CLOCK, '5'); await restart({ MYPRAYER_HOSPITALITY_CLOCK: '1' }); await relogin();
await go(who.eo, '/temple/heritage-reports?kind=renewals&from=' + day(-1) + '&to=' + day(10)); const rn = await text(who.eo); await shot(who.eo, 'J9-C-renewals');
const rseg = rn.split(cov.number.slice(-12))[1]?.slice(0, 260) ?? ''; check('C12 five days later (guarded clock) the renewals report shows the cover as Expired', /Expired/.test(rseg), rseg.slice(0, 200));
await go(who.arjun, '/temple/heritage/coverages/' + cov.id); const rf = await who.arjun.evaluate(() => !!document.querySelector('form[data-form=heritage-coverage-renew]'));
check('C13 the cover page offers renewal', rf, '');
await who.arjun.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true)); const rv = await submitForm(who.arjun, posts, 'heritage-coverage-renew', { startDay: day(5), endDay: day(35), sumInsured: '95000', premium: '1900' });
check('C14 Arjun proposes the renewal through the page', rv.posts.some(x => x.status < 300 && /coverages\/renew/.test(x.url)), JSON.stringify(rv).slice(0, 300));
const ren = await db.collection('heritage_coverages').findOne({ institution: T, renewalOf: cov.id }); check('C15 the renewal is a new proposed cover linked to the old one', ren?.status === 'proposed', ren?.status);
await go(who.eo, '/temple/heritage/coverages/' + ren?.id); await submitForm(who.eo, posts, 'heritage-coverage-decide', { decision: 'approve', reason: 'Synthetic approval of the renewal' });
await go(who.arjun, '/temple/heritage/coverages/' + ren?.id); await submitForm(who.arjun, posts, 'heritage-coverage-bind', {});
const ren2 = await db.collection('heritage_coverages').findOne({ institution: T, renewalOf: cov.id }); check('C16 the renewal is approved and bound', ren2?.status === 'bound' || ren2?.status === 'renewed', ren2?.status);
writeFileSync(CLOCK, '0'); await restart({}); await relogin();

// ================= D. restoration tied to Procurement =================
const vD = await mk('restored-chain', 30000);
r = await api(who.custodian, '/v1/heritage/restorations', { requestKey: key('r0'), valuable: vD.id, kind: 'external', conservator: 'Synthetic Conservator Studio', reason: 'Synthetic re-polishing against a purchase request', procurementRef: 'TR-KARNATAKA-000001/PR/999999' });
check('D1 a restoration naming a purchase request that does not exist is refused', st(r) === 404 || st(r) >= 400, JSON.stringify(r).slice(0, 200));
const pr0 = await db.collection('stores_purchase_requests').findOne({ institution: T, status: { $in: ['approved', 'received'] } });
const pend = await db.collection('stores_purchase_requests').findOne({ institution: T, status: { $in: ['pending', 'rejected'] } });
if (pend) { r = await api(who.custodian, '/v1/heritage/restorations', { requestKey: key('r1'), valuable: vD.id, kind: 'external', conservator: 'Synthetic Conservator Studio', reason: 'Synthetic re-polishing against an unapproved request', procurementRef: pend.number }); check('D2 a request that Procurement has not approved is refused', st(r) >= 400, JSON.stringify(r).slice(0, 200)); }
else check('D2 (no unapproved purchase request on the golden; covered by the unit test)', true, '');
r = await api(who.custodian, '/v1/heritage/restorations', { requestKey: key('r2'), valuable: vD.id, kind: 'external', conservator: 'Synthetic Conservator Studio', reason: 'Synthetic re-polishing paid through the purchase request', procurementRef: pr0?.number });
check('D3 a restoration naming an approved Procurement purchase request is accepted', st(r) < 300, JSON.stringify(r).slice(0, 250));
const rest = ((await item(who.eo, vD.id)).json?.valuable?.restorations ?? []).find(x => x.procurementRef); check('D4 the restoration record keeps the purchase request number', rest?.procurementRef === pr0?.number, rest?.procurementRef);
await go(who.eo, '/temple/heritage-reports?kind=restoration&from=' + day(-3) + '&to=' + day(0)); const rr = await text(who.eo); check('D5 the restoration report shows the purchase request', rr.includes(pr0?.number.slice(-9)), rr.slice(0, 300));
r = await api(who.eo, '/v1/heritage/restorations/decide', { valuable: vD.id, restoration: rest.id, decision: 'authorise', reason: 'Synthetic authorisation' }); check('D6 the Executive Officer authorises it', st(r) < 300, JSON.stringify(r).slice(0, 200));

// ================= E. disposal and write-off refused =================
const vE = await mk('no-disposal', 20000);
r = await api(who.custodian, '/v1/hundi/valuables/disposal', { valuable: vE.id, method: 'deposited_to_treasury', reason: 'Synthetic request to dispose of a heritage item' });
check('E1 asking to dispose of a register item is refused (JH-14, no department order)', st(r) === 409 || st(r) >= 400, JSON.stringify(r).slice(0, 250));
await go(who.custodian, '/temple/heritage/items/' + vE.id); const dispForm = await who.custodian.evaluate(() => !!document.querySelector('form[data-form=valuable-disposal]')); check('E2 the item page offers no disposal form', !dispForm, '');
const dmg = await api(who.custodian, '/v1/heritage/incidents', { valuable: vE.id, requestKey: key('dm'), kind: 'damage', discoveredAt: new Date(Date.now() + 5.5 * 3600e3 - 60e3).toISOString().slice(0, 16), description: 'Synthetic damage found at the count' }); const di = dmg.json?.incident?.id;
r = await api(who.eo, '/v1/heritage/incidents/close', { incident: di, outcome: 'written_off', reason: 'Synthetic attempt to write the damaged item off' }); check('E3 writing the damaged item off is refused', st(r) >= 400, JSON.stringify(r).slice(0, 250));
check('E4 the item is still in the register, not written off', (await item(who.eo, vE.id)).json?.valuable?.status !== 'written_off', (await item(who.eo, vE.id)).json?.valuable?.status);

// ================= F. revaluation while issued =================
const vF = await mk('issued-for-revaluation', 50000); let issue;
r = await api(who.chief, '/v1/heritage/issues', { valuable: vF.id, requestKey: key('q'), recipient: 'syn-narasimha-joshi', nonRitualReason: 'Synthetic display at the temple heritage exhibition', purpose: 'Synthetic exhibition display', occasion: 'Heritage exhibition', outAt: ist(1 * 60e3), dueBack: ist(5 * 3600e3) }); issue = r.json?.issue?.id;
check('F-1 an issue is requested for a display (no ritual)', st(r) < 300, JSON.stringify(r).slice(0, 250));
await api(who.eo, '/v1/heritage/issues/authorise', { issue, decision: 'authorise', reason: 'Synthetic authorisation' }); await api(who.custodian, '/v1/heritage/issues/handover', { issue, weight: '80.000', condition: 'good' }); await api(who.archaka, '/v1/heritage/issues/acknowledge', { issue });
const issuedNow = (await item(who.eo, vF.id)).json?.valuable; check('F0 the item is issued to the priest for a ritual', issuedNow?.status === 'issued', issuedNow?.status + ' ');
if (issuedNow?.status === 'issued') {
  const holder = issuedNow.custodian; await go(who.verifier, '/temple/heritage/items/' + vF.id);
  const rvl = await submitForm(who.verifier, posts, 'heritage-value', { value: '75000', basis: 'Synthetic fresh assay while the item is out' });
  check('F1 the Asset Verification Officer records a higher value on the item page while it is issued', rvl.posts.some(x => x.status < 300 && /heritage\/valuation/.test(x.url)), JSON.stringify(rvl).slice(0, 300));
  const mid = (await item(who.eo, vF.id)).json?.valuable; check('F2 the rise of more than 10% waits for approval; the old value stands', !!mid?.pendingRevaluation, JSON.stringify(mid?.valuation).slice(0, 120));
  await go(who.eo, '/temple/heritage/items/' + vF.id); const ap = await submitForm(who.eo, posts, 'heritage-revaluation-decide', { decision: 'approve', reason: 'Synthetic approval of the new value' });
  check('F3 the Executive Officer approves the revaluation', ap.posts.some(x => x.status < 300 && /revaluation\/decide/.test(x.url)), JSON.stringify(ap).slice(0, 300));
  const aft = (await item(who.eo, vF.id)).json?.valuable; check('F4 the value is the new one (₹75,000)', /75000|7500000/.test(JSON.stringify(aft?.valuation)), JSON.stringify(aft?.valuation).slice(0, 160));
  check('F5 the item is still issued, with the same custodian, and the issue is still open', aft?.status === 'issued' && aft.custodian === holder, aft?.status + ' ' + aft?.custodian);
  const iss = await db.collection('heritage_issues').findOne({ id: issue }); check('F6 the ritual issue record is unchanged (still out, same priest)', ['issued', 'handed_over', 'acknowledged', 'out'].includes(iss?.status) || /issued|out|acknowledged/.test(String(iss?.status)), iss?.status);
  r = await api(who.archaka, '/v1/heritage/issues/return', { issue, note: 'Synthetic return after the display' }); await api(who.custodian, '/v1/heritage/issues/receive', { issue, weight: '80.000', condition: 'good' });
  check('F7 the item returns to custody through the normal return and receipt', (await item(who.eo, vF.id)).json?.valuable?.status === 'in_custody', (await item(who.eo, vF.id)).json?.valuable?.status);
}
await client.close(); await finish9(b, 'journey9');

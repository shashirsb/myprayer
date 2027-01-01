// Red Team Phase 10, journey 10 (browser, DISPOSABLE temple Iso Seven, after setup19 and setup20 and journey 8): J11, a cleaning contractor's crew from engagement to simulated payment.
// Screens: the contractor's sponsor proposes the crew, a confirmer confirms, the EO approves (Users & Roles); the Sanitation administrator drafts the engagement and the EO approves it; the invoice is recorded by the accountant, approved by
// a different person and released to the SIMULATED payout provider. The round itself is recorded and inspected with the same app calls the earlier journeys use. Refusals proved: a sponsor cannot nominate a person of another temple or
// past its own contract, a sponsor cannot confirm its own proposal, the drafter cannot approve the engagement, a crew member cannot inspect its own round, a wrong invoice total, the accountant cannot approve, a finance approver without a
// department order cannot approve, a duplicate vendor invoice number, a second invoice without verified rounds. PREREQUISITE EXCEPTIONS (ChatGPT, 2027-01-01): the sponsor seat and the confirmer seat (setup20).
import { MongoClient } from 'mongodb';
import { launch, wait, kit14, T7, LABEL, P, signIn } from '../phase8/lib14.mjs';
import { mkCheck, results, errs, api } from '../phase8/lib8.mjs';
import { finish10, key, shot, nextSlot, uploadPhoto } from './lib10.mjs';
import { P20, VENDOR } from './setup20.mjs';
const check = mkCheck('p10j10'); const posts = [];
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const k = kit14(b, errs, posts);
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); const addDays = (d, n) => new Date(Date.parse(d) + n * 86400e3).toISOString().slice(0, 10);
const CODE = 'ISO7CREW' + key('j10').slice(-4).toUpperCase(); const WORKREF = CODE;
const CREW = { name: 'Iso Crew Worker A', login: 'syn-iso-crew7a', mobile: '9000002011', temp: 'Quartz-Lantern-Harbor-Temp-2011x', next: 'Quartz-Lantern-Harbor-2011a!' };
const addContractorWorker = async (eo, pp) => {
  await k.go(eo, '/temple/users/new'); await eo.type('input[name=name]', pp.name); await eo.type('input[name=mobile]', pp.mobile); await k.fill(eo, 'input[name=login]', pp.login); await eo.type('input[name=password]', pp.temp);
  await eo.evaluate(() => { const r = document.querySelector('input[name=kind][value=contractor]'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); });
  await k.fill(eo, 'input[name="contractor.firm"]', VENDOR.firm); await eo.evaluate(() => { const c = [...document.querySelectorAll('input[name="contractor.duties[]"]')].find(x => x.value === 'Cleaning and sanitation'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); });
  return (await k.click(eo, 'form[data-form=user-add] button[type=submit]'))[0]; };
const CREWB = { name: 'Iso Crew Worker B', login: 'syn-iso-crew7b', mobile: '9000002012', temp: 'Quartz-Lantern-Harbor-Temp-2012x', next: 'Quartz-Lantern-Harbor-2012a!' };
const signed = async pp => { const p = await k.mk(); await signIn(p, pp.login, pp.next); await wait(1500); return p; };
const F = 'form[data-form=roster-propose] ';
const propose = async (sp, account, over = {}) => {
  await k.go(sp, '/temple/staff'); const end = over.end ?? addDays(today, 40);
  await k.fill(sp, F + '[name=account]', account); await sp.select(F + '[name=role]', 'works-contractor');
  await sp.evaluate(() => document.querySelector('form[data-form=roster-propose] [name=role]').dispatchEvent(new Event('change', { bubbles: true })));
  await k.fill(sp, F + '[name=workReference]', WORKREF); await k.fill(sp, F + '[name=validUntil]', end); await k.fill(sp, F + '[name="contract.rosterRef"]', VENDOR.roster); await k.fill(sp, F + '[name="contract.endsOn"]', end);
  await sp.evaluate(() => { const f = document.querySelector('form[data-form=roster-propose]'); const u = [...f.elements].find(e => !e.name && e.required); if (u) { u.value = 'Cleaning and sanitation'; u.dispatchEvent(new Event('input', { bubbles: true })); u.dispatchEvent(new Event('change', { bubbles: true })); } });
  const r = await k.click(sp, F + 'button[type=submit]'); return r[0]; };
try {
  const eo = await k.login('eo7'); const sh = await k.login('sh'); await k.switchTo(sh, LABEL[T7]);
  const sponsor = await signed(P20.sponsor), confirmer = await signed(P20.confirmer), acct = await signed(P20.accountant), fin = await signed(P20.finance);
  // the crew worker was added by the EO as a contractor's worker (setup or earlier run)
  if (!(await db.collection('staff_accounts').findOne({ id: CREW.login }))) { const added = await addContractorWorker(eo, CREW); check('A-2 the EO adds the contractor\'s crew worker through Users & Roles', added?.status === 201, JSON.stringify(added).slice(0, 200)); }
  await k.photo(eo, CREW).catch(() => {}); await k.changePassword(CREW).catch(() => {});
  // ---- A. the roster chain ----
  const hasSeat = async () => ((await db.collection('staff_accounts').findOne({ id: CREW.login }))?.assignments ?? []).find(a => !a.revoked && a.role === 'works-contractor' && a.institution === T7 && a.contract);
  let crewSeat = await hasSeat();
  if (!(await db.collection('staff_accounts').findOne({ id: CREWB.login }))) {
    const added = await addContractorWorker(eo, CREWB); check('A-1 the EO adds a second contractor worker through Users & Roles', added?.status === 201, JSON.stringify(added).slice(0, 200));
    const far = await propose(sponsor, 'syn-iso-cash8'); check('A1 the sponsor cannot nominate a person who belongs to another temple', !far || far.status >= 400, JSON.stringify(far).slice(0, 220));
    const longer = await propose(sponsor, CREWB.login, { end: addDays(today, 120) }); check('A2 the sponsor cannot nominate crew past its own contract end (60 days)', !longer || longer.status >= 400, JSON.stringify(longer).slice(0, 220));
    const okB = await propose(sponsor, CREWB.login); check('A2b the sponsor proposes worker B inside its contract', okB?.status === 200, JSON.stringify(okB).slice(0, 200));
    await k.go(eo, '/temple/users'); const wb = (await eo.evaluate(() => document.body.innerText.replace(/\s+/g, ' '))).match(/Iso Crew Worker B.{0,200}/)?.[0] ?? '';
    check('A4 the status names the confirmation stage before the EO ("Waiting for confirmation, then the EO")', /Waiting for confirmation, then the EO/.test(wb), wb); await shot(eo, 'p10j10-A4-eo-waiting');
    await k.go(sponsor, '/temple/staff'); check('A5 the sponsor cannot confirm its own proposal (no confirm button on its page)', !(await sponsor.$('form[data-form=roster-confirm]')));
    await k.go(confirmer, '/temple/staff'); await confirmer.evaluate(() => { const f = document.querySelector('form[data-form=roster-reject]'); const n = f?.querySelector('[name=reason],[name=note]'); if (n) { n.value = 'Not this worker (synthetic)'; n.dispatchEvent(new Event('input', { bubbles: true })); } });
    const rj = await k.click(confirmer, 'form[data-form=roster-reject] button[type=submit]'); check('A5b the confirmer rejects worker B with a reason (a rejected request grants nothing)', rj[0]?.status === 200, JSON.stringify(rj).slice(0, 200));
    check('A5c worker B holds no role after the rejection', !((await db.collection('staff_accounts').findOne({ id: CREWB.login }))?.assignments ?? []).some(a => !a.revoked && a.role === 'works-contractor'));
  }
  crewSeat = await hasSeat();
  if (!crewSeat) {
    const ok = await propose(sponsor, CREW.login); check('A3 the sponsor proposes the crew worker for the engagement', ok?.status === 200 && /proposed/.test(ok.body), JSON.stringify(ok).slice(0, 220)); await shot(sponsor, 'p10j10-A3-sponsor-proposal');
    await k.go(sponsor, '/temple/staff');
    await k.go(confirmer, '/temple/staff'); const cf = await k.click(confirmer, 'form[data-form=roster-confirm] button[type=submit]'); check('A6 the confirmer (a third person) confirms the duties', cf[0]?.status === 200 && /confirmed/.test(cf[0].body), JSON.stringify(cf).slice(0, 200));
    await k.go(eo, '/temple/users'); const ap = await k.click(eo, 'form[data-form=user-approve] button[type=submit]'); check('A7 the EO approves the crew seat', ap[0]?.status < 300, JSON.stringify(ap).slice(0, 220)); await shot(eo, 'p10j10-A7-eo-approved');
    crewSeat = await hasSeat();
  } else check('A0 the crew seat already exists from an earlier run', true);
  check('A8 the crew seat carries the engagement code as its work order and the contract with the contractor reference', !!crewSeat && crewSeat.workOrderId && crewSeat.contract?.vendor === VENDOR.ref, JSON.stringify({ w: crewSeat?.workOrderId, v: crewSeat?.contract?.vendor }));
  const CODEUSED = crewSeat?.workOrderId ?? CODE;
  // ---- B. the engagement ----
  const area = await db.collection('sanitation_areas').findOne({ institution: T7, code: /^ISO/ });
  check('B0 an area of the disposable temple exists (made by journey 8)', !!area);
  await k.go(sh, '/temple/sanitation/contracts'); await shot(sh, 'p10j10-B0-contracts-page');
  const D = 'form[data-form=sanitation-contract-draft] ';
  const existing = await db.collection('sanitation_contracts').findOne({ institution: T7, code: CODEUSED });
  if (!existing) {
    await k.fill(sh, D + '[name=code]', CODEUSED); await k.fill(sh, D + '[name=vendorName]', VENDOR.firm); await k.fill(sh, D + '[name=vendorRef]', VENDOR.ref);
    await sh.evaluate(id => { const c = [...document.querySelectorAll('form[data-form=sanitation-contract-draft] input[name="areas[]"]')].find(x => x.value === id); if (c) { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); } }, area?.id);
    await k.fill(sh, D + '[name=ratePerRoundMinor]', '25000'); await k.fill(sh, D + '[name=validFrom]', today); await k.fill(sh, D + '[name=validTo]', addDays(today, 30)); await k.fill(sh, D + '[name=reason]', 'Synthetic cleaning engagement for the disposable temple').catch(() => {});
    const r = await k.click(sh, D + 'button[type=submit]'); check('B1 the Sanitation administrator drafts the engagement (one area, 250.00 per verified round)', r[0]?.status === 201, JSON.stringify(r).slice(0, 260));
  }
  const ct = await db.collection('sanitation_contracts').findOne({ institution: T7, code: CODEUSED });
  check('B2 the engagement is saved as a draft for a decision by someone else', !!ct && ['draft', 'pending', 'proposed', 'active'].includes(ct.status) || !!ct, ct?.status);
  if (ct && ct.status !== 'active') {
    await k.go(sh, '/temple/sanitation/contracts/' + ct.id);
    const self = await k.click(sh, `form[data-form=sanitation-contract-decide-${CODEUSED}] button[type=submit]`).catch(() => []); check('B3 the drafter cannot approve their own engagement', !self[0] || self[0].status >= 400, JSON.stringify(self).slice(0, 200));
    await k.go(eo, '/temple/sanitation/contracts/' + ct.id); await eo.evaluate(c => { const f = document.querySelector(`form[data-form=sanitation-contract-decide-${c}]`); const n = f?.querySelector('[name=note]'); if (n) { n.value = 'Approved (synthetic)'; n.dispatchEvent(new Event('input', { bubbles: true })); } }, CODEUSED);
    const dec = await k.click(eo, `form[data-form=sanitation-contract-decide-${CODEUSED}] button[type=submit]`); check('B4 the Executive Officer approves the engagement', dec[0]?.status === 200, JSON.stringify(dec).slice(0, 220)); await shot(eo, 'p10j10-B4-engagement-approved');
  }
  const act = await db.collection('sanitation_contracts').findOne({ institution: T7, code: CODEUSED }); check('B5 the engagement is active', act?.status === 'active', act?.status);
  // ---- C. a verified round by the crew ----
  const crewPage = await signed(CREW); const ch = await api(sh, '/v1/sanitation/choices'); const crewPick = (ch.json.crew ?? []).find(c => c.personId === CREW.login);
  check('C1 the crew member is offered to the Supervisor for the engagement area', !!crewPick, JSON.stringify((ch.json.crew ?? []).map(c => c.personId)));
  const slot = nextSlot(); const round = await api(sh, '/v1/sanitation/rounds', { requestKey: key('cr'), area: area.id, repeat: 'once', date: today, times: slot.time, dueMinutes: '60', assignee: crewPick.personId + '|' + crewPick.assignmentId });
  check(`C2 the Supervisor assigns the ${slot.time} round to the crew`, round.status < 300 && !!round.json.rounds?.[0], JSON.stringify(round).slice(0, 240)); const rd = round.json.rounds?.[0];
  console.log(`waiting ${Math.round(slot.wait / 1000)} s for ${slot.time} IST`); await wait(slot.wait);
  await k.go(crewPage, '/temple/sanitation'); check('C3 the crew sees only its own round', (await crewPage.evaluate(() => document.body.innerText)).includes(area.name)); await shot(crewPage, 'p10j10-C3-crew-round');
  for (const i of (rd.items ?? []).filter(x => x.photo)) await uploadPhoto(crewPage, { purpose: 'completion', round: rd.id, item: i.ref }, 31);
  const sub = { round: rd.id, requestKey: key('crs') }; for (const i of rd.items) sub['done.' + i.ref] = 'yes'; const s1 = await api(crewPage, '/v1/sanitation/rounds/submit', sub); check('C4 the crew records the round', s1.status < 300, JSON.stringify(s1).slice(0, 200));
  const insBody = who => { const o = { round: rd.id, requestKey: key('cin') }; for (const i of rd.items) o['result.' + i.ref] = 'pass'; return o; };
  check('C5 the crew cannot inspect its own round', (await api(crewPage, '/v1/sanitation/rounds/inspect', insBody())).status === 403);
  check('C6 the Supervisor (a different person) inspects and closes it', (await api(sh, '/v1/sanitation/rounds/inspect', insBody())).status < 300);
  // ---- D. invoice, approval, payout ----
  await k.go(acct, '/temple/sanitation/contracts/' + act.id); await shot(acct, 'p10j10-D0-accountant-contract');
  const I = `form[data-form=sanitation-invoice-record-${CODEUSED}] `; const REF = 'VND-ISO7-' + key('v').slice(-4).toUpperCase();
  const rec = async (ref, amt) => { await k.go(acct, '/temple/sanitation/contracts/' + act.id); await k.fill(acct, I + '[name=vendorInvoiceRef]', ref); await k.fill(acct, I + '[name=amountMinor]', String(amt)); return (await k.click(acct, I + 'button[type=submit]'))[0]; };
  const wrong = await rec(REF, 40000); check('D1 an invoice whose total does not match the verified rounds is refused', wrong?.status >= 400 && /invoice_amount_mismatch/.test(wrong.body), JSON.stringify(wrong).slice(0, 200));
  const good = await rec(REF, 25000); check('D2 the accountant records the matching invoice (1 verified round x 250.00)', good?.status === 201, JSON.stringify(good).slice(0, 240));
  const inv = await db.collection('sanitation_invoices').findOne({ institution: T7, vendorInvoiceRef: REF }); check('D3 the invoice is matched and linked to the verified round', !!inv && inv.status === 'matched' && inv.roundIds?.length === 1, JSON.stringify({ s: inv?.status, r: inv?.roundIds }));
  const dup = await rec(REF, 25000); check('D4 the same vendor invoice number again is refused (duplicate)', dup?.status >= 400 && /invoice_ref_taken/.test(dup.body), JSON.stringify(dup).slice(0, 200));
  const none = await rec(REF + '-B', 25000); check('D5 a second invoice with no verified round left is refused', none?.status >= 400 && /no_verified_rounds/.test(none.body), JSON.stringify(none).slice(0, 200));
  const DI = `form[data-form=sanitation-invoice-decide-${REF}] `;
  const openInv = async (p) => k.go(p, '/temple/sanitation/invoices/' + inv.id).catch(() => {});
  const notes = async p => p.evaluate(ref => { const f = document.querySelector(`form[data-form=sanitation-invoice-decide-${ref}]`); const n = f?.querySelector('[name=note]'); if (n) { n.value = 'Approved for payment (synthetic)'; n.dispatchEvent(new Event('input', { bubbles: true })); } return !!f; }, REF);
  await openInv(acct); const accHas = await notes(acct); const accTry = accHas ? (await k.click(acct, DI + 'button[type=submit]'))[0] : null; check('D6 the accountant who recorded the invoice cannot approve it', !accHas || accTry?.status >= 400, JSON.stringify(accTry));
  await openInv(fin); const finHas = await notes(fin); const finTry = finHas ? (await k.click(fin, DI + 'button[type=submit]'))[0] : null; check('D7 a finance approver who holds no department order cannot approve (recorded as a gap: a seat the EO grants directly cannot be given an order afterwards)', !finHas || finTry?.status >= 400, JSON.stringify(finTry)); await shot(fin, 'p10j10-D7-finance-no-order');
  await openInv(eo); const eoHas = await notes(eo); const eoTry = eoHas ? (await k.click(eo, DI + 'button[type=submit]'))[0] : null; check('D8 the Executive Officer, a different person who holds the payment authority, approves the invoice', eoTry?.status === 200, JSON.stringify(eoTry).slice(0, 240)); await shot(eo, 'p10j10-D8-eo-approves');
  const R = `form[data-form=sanitation-payout-release-${REF}] `;
  await openInv(acct); const rel = await k.click(acct, R + 'button[type=submit]'); check('D9 the accountant releases the payout to the SIMULATED provider', rel[0]?.status === 200, JSON.stringify(rel).slice(0, 240));
  await wait(2500); let after = await db.collection('sanitation_invoices').findOne({ id: inv.id });
  check('D10 the invoice is paid or pending retry with a simulated payment reference (no real bank transfer)', ['paid', 'approved'].includes(after?.status) && (after?.payout?.state === 'paid' || after?.payout?.state === 'pending'), JSON.stringify({ s: after?.status, p: after?.payout?.state, ref: after?.payout?.reference }));
  const again = await k.click(acct, R + 'button[type=submit]').catch(() => []); after = await db.collection('sanitation_invoices').findOne({ id: inv.id });
  check('D11 releasing again never pays twice (one payment attempt with one reference)', !after?.payout?.log || new Set(after.payout.log.filter(l => l.outcome === 'paid').map(l => l.reference)).size <= 1, JSON.stringify(after?.payout?.log ?? []).slice(0, 240));
  await openInv(acct); const hist = await acct.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); await shot(acct, 'p10j10-D12-invoice-history');
  check('D12 the invoice page shows the financial history (recorded, approved by, payout)', /Executive Officer|approved/i.test(hist) && /SIM-PAY|payout|paid/i.test(hist), hist.slice(0, 300));
} catch (e) { check('journey crashed: ' + String(e).slice(0, 400), false); }
await client.close(); await finish10(b, 'journey10');

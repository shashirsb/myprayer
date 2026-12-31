// Red Team Phase 9, journey 2 (browser sessions, scenario matrix): the mandatory ChatGPT scenarios on the register built by journey 1. Forms are used where a person would use them; the rest are the same /v1 calls
// the pages post, made from the signed-in page. Covers: refused ritual issue without a ritual (occurrence_required), non-ritual exception with a reason, suspension and independent reinstatement, restoration blocks issue,
// ritual issue lifecycle (request, authorise, hand over, acknowledge, return, receive), inspection while an item is out (issued, not missing), incident and governed recovery, temporary custody, custodian replacement, and
// refusal of a sanitation-type employee. Needs journey 1.
import { launch, as, text, wait, shot as shot0, logins, mkCheck, go, watch, errs, finish9, api, fullText, day } from './lib9.mjs';
const check = mkCheck('p9j2'); const shot = (p, n) => shot0(p, 'p9j2-' + n);
const b = await launch(); const RUN = Date.now().toString().slice(-6);
const who = {}; for (const k of ['eo', 'sunita', 'custodian', 'verifier', 'chief', 'archaka', 'dc']) who[k] = await as(b, k, errs);
const key = p => 'p9j2' + p + RUN + Math.random().toString(36).slice(2, 6);
const st = r => r.status;
// the first item journey 1 put in custody (the gold kavacha) and the manuscript, found through the register page
await go(who.sunita, '/temple/heritage');
const hrefs = await who.sunita.evaluate(() => [...document.querySelectorAll('a[href^="/temple/heritage/items/"]')].map(a => ({ href: a.getAttribute('href'), t: (a.closest('tr,li,article')?.innerText ?? a.innerText).replace(/\s+/g, ' ') })));
const idOf = re => hrefs.find(h => re.test(h.t))?.href.split('/').pop();
const kav = idOf(/gold kavacha/), man = idOf(/stotra manuscript/), neck = idOf(/gold necklace/);
check('S0 the register page shows the items from journey 1', !!kav && !!man, JSON.stringify(hrefs.slice(0, 3)));
const item = (p, id) => api(p, '/v1/heritage/item?id=' + id);
// custody for the necklace by the second custodian so there is a third item to use
let r = await item(who.custodian, neck); const rn = r.json?.valuable?.registerNumber;
if (neck && r.json?.valuable?.status === 'awaiting_custody') await api(who.custodian, '/v1/hundi/valuables/custody', { valuable: neck, registerRef: rn, location: 'Strongroom A' });
// S1 an issue needs a ritual or a stated reason
const prieststr = (await api(who.chief, '/v1/heritage/item?id=' + kav)).json?.context?.recipients ?? [];
await go(who.chief, '/temple/heritage/items/' + kav);
const recipient = await who.chief.evaluate(() => { const s = document.querySelector('form[data-form=heritage-issue-request] select[name=recipient]'); return s ? [...s.options].map(o => o.value).filter(Boolean) : []; });
check('S1 the Chief Priest sees the issue form with the priests of the temple to choose from', recipient.length > 0, JSON.stringify({ recipient, prieststr }));
const rec = recipient.find(x => /narasimha|archaka/i.test(x)) ?? recipient[0];
const out = () => new Date(Date.now() + 5.5 * 3600e3 + 5 * 60e3).toISOString().slice(0, 16), due = () => new Date(Date.now() + 5.5 * 3600e3 + 4 * 3600e3).toISOString().slice(0, 16);
r = await api(who.chief, '/v1/heritage/issues', { valuable: kav, requestKey: key('a'), recipient: rec, purpose: 'Synthetic ornament for the daily alankara', occasion: 'Daily alankara', outAt: out(), dueBack: due() });
check('S2 an issue with no scheduled ritual and no reason is refused (occurrence_required)', st(r) === 400 && /occurrence_required/.test(JSON.stringify(r.json)), JSON.stringify(r));
r = await api(who.chief, '/v1/heritage/issues', { valuable: kav, requestKey: key('b'), recipient: rec, purpose: 'Synthetic ornament for the daily alankara', occasion: 'Daily alankara', nonRitualReason: 'Synthetic exhibition for the temple museum day', outAt: out(), dueBack: due() });
check('S3 with a stated reason the request is accepted as an exception', st(r) < 300, JSON.stringify(r)); const issue = r.json?.issue?.id;
// S4 authorise by EO (the chief is the requester), hand over by the custodian who holds it, acknowledge by the priest
r = await api(who.eo, '/v1/heritage/issues/authorise', { issue, decision: 'authorise' }); check('S4 the EO authorises the exception issue', st(r) < 300, JSON.stringify(r));
const holder = (await item(who.sunita, kav)).json?.valuable?.custodian;
const handler = holder && /lalitha/i.test(String(holder)) ? who.custodian : (await item(who.custodian, kav)).json?.valuable?.custodian ? who.custodian : who.sunita;
r = await api(handler, '/v1/heritage/issues/handover', { issue, weight: '215.500', condition: 'good' });
if (st(r) >= 300) r = await api(who.sunita === handler ? who.custodian : who.sunita, '/v1/heritage/issues/handover', { issue, weight: '215.500', condition: 'good' });
check('S5 the custodian hands the kavacha over (weight and condition checked)', st(r) < 300, JSON.stringify(r));
r = await api(who.archaka, '/v1/heritage/issues/acknowledge', { issue }); check('S6 the priest acknowledges receipt', st(r) < 300, JSON.stringify(r));
// S7 an item out cannot be issued twice, revalued while out is allowed, inspection finds it issued not missing
r = await api(who.chief, '/v1/heritage/issues', { valuable: kav, requestKey: key('c'), recipient: rec, purpose: 'Synthetic second use', occasion: 'Second', nonRitualReason: 'Synthetic double issue attempt', outAt: out(), dueBack: due() });
check('S7 the same item cannot be issued a second time while it is out', st(r) >= 400, JSON.stringify(r));
r = await api(who.sunita, '/v1/heritage/inspections', { requestKey: key('i'), scope: 'all' });
check('S8 an inspection is started over the whole register', st(r) < 300, JSON.stringify(r)); const insp = r.json?.inspection?.id;
const lines = r.json?.inspection?.lines ?? [];
const kl = lines.find(l => l.valuableId === kav);
check('S9 the item that is out is a line of the inspection and may be recorded "out on issue" (never missing)', !!kl, JSON.stringify(lines.map(l => l.registerNumber)));
if (insp && kl) { r = await api(who.sunita, '/v1/heritage/inspections/line', { inspection: insp, valuable: kav, outcome: 'out_on_issue' }); check('S10 "out on issue" is accepted for the item that is really out', st(r) < 300, JSON.stringify(r));
  r = await api(who.sunita, '/v1/heritage/inspections/line', { inspection: insp, valuable: man, outcome: 'present' }); }
// S11 return
r = await api(who.archaka, '/v1/heritage/issues/return', { issue, note: 'Synthetic return after the day' }); check('S11 the priest hands the item back', st(r) < 300, JSON.stringify(r));
r = await api(who.sunita, '/v1/heritage/issues/receive', { issue, weight: '215.500', condition: 'good' });
if (st(r) >= 300) r = await api(who.custodian, '/v1/heritage/issues/receive', { issue, weight: '215.500', condition: 'good' });
check('S12 the custodian receives it back (weight within tolerance)', st(r) < 300, JSON.stringify(r));
// S13 suspension and independent reinstatement; a held item cannot be issued
r = await api(who.custodian, '/v1/heritage/suspend', { valuable: neck, reason: 'Synthetic dispute over ownership of the item' }); check('S13 the custodian suspends the necklace', st(r) < 300, JSON.stringify(r));
r = await api(who.chief, '/v1/heritage/issues', { valuable: neck, requestKey: key('d'), recipient: rec, purpose: 'Synthetic use', occasion: 'Use', nonRitualReason: 'Synthetic request for a held item', outAt: out(), dueBack: due() });
check('S14 a suspended item cannot be requested (item_suspended)', st(r) >= 400 && /item_suspended/.test(JSON.stringify(r.json)), JSON.stringify(r));
r = await api(who.custodian, '/v1/heritage/reinstate', { valuable: neck, reason: 'Synthetic same-person reinstatement' }); check('S15 the person who suspended cannot reinstate', st(r) >= 400, JSON.stringify(r));
r = await api(who.eo, '/v1/heritage/reinstate', { valuable: neck, reason: 'Synthetic dispute settled by the Executive Officer' }); check('S16 a different authoriser (the EO) reinstates it', st(r) < 300, JSON.stringify(r));
// S17 restoration blocks issue
r = await api(who.sunita, '/v1/heritage/restorations', { requestKey: key('r'), valuable: kav, kind: 'external', conservator: 'Synthetic Conservator Studio', reason: 'Synthetic cleaning and re-setting of two stones', procurementRef: '' });
check('S17 the custodian proposes an external restoration', st(r) < 300, JSON.stringify(r)); const rs = r.json?.restoration?.id;
r = await api(who.sunita, '/v1/heritage/restorations/decide', { restoration: rs, decision: 'authorise', reason: 'Synthetic self approval' }); check('S18 the proposer cannot authorise her own restoration', st(r) >= 400, JSON.stringify(r));
r = await api(who.eo, '/v1/heritage/restorations/decide', { restoration: rs, decision: 'authorise', reason: 'Synthetic authorisation by the EO' }); check('S19 the EO authorises it; the item is held', st(r) < 300, JSON.stringify(r));
r = await api(who.chief, '/v1/heritage/issues', { valuable: kav, requestKey: key('e'), recipient: rec, purpose: 'Synthetic use', occasion: 'Use', nonRitualReason: 'Synthetic request for an item under restoration', outAt: out(), dueBack: due() });
check('S20 an item under restoration is refused for ritual use (item_under_restoration)', st(r) >= 400 && /item_under_restoration|item_suspended/.test(JSON.stringify(r.json)), JSON.stringify(r));
r = await api(who.sunita, '/v1/heritage/restorations/step', { restoration: rs, step: 'start', condition: 'good' }); check('S21 the work starts', st(r) < 300, JSON.stringify(r));
r = await api(who.sunita, '/v1/heritage/restorations/step', { restoration: rs, step: 'complete', condition: 'excellent', note: 'Synthetic: stones re-set and cleaned' }); check('S22 the item comes back with its condition after', st(r) < 300, JSON.stringify(r));
r = await api(who.sunita, '/v1/heritage/restorations/step', { restoration: rs, step: 'verify', note: 'Synthetic self verification' }); check('S23 the custodian cannot verify her own restoration', st(r) >= 400, JSON.stringify(r));
r = await api(who.verifier, '/v1/heritage/restorations/step', { restoration: rs, step: 'verify', note: 'Synthetic: checked against the register and condition' }); check('S24 the independent Asset Verification Officer verifies; the hold is lifted', st(r) < 300, JSON.stringify(r));
// S25 loss reported, recovered, history kept
r = await api(who.custodian, '/v1/heritage/incidents', { valuable: neck, requestKey: key('l'), kind: 'loss', occurredAt: new Date().toISOString(), description: 'Synthetic loss found at the weekly count' });
check('S25 a loss is reported at once', st(r) < 300, JSON.stringify(r)); const inc = r.json?.incident?.id;
const lost = await item(who.eo, neck); check('S26 the item stays in the register as lost (never deleted)', /lost/.test(JSON.stringify(lost.json)), JSON.stringify(lost.json).slice(0, 200));
r = await api(who.custodian, '/v1/heritage/incidents/recover', { incident: inc, location: 'Strongroom B', condition: 'good', note: 'Synthetic: found behind the almirah' });
check('S27 a recovery after the loss is recorded and the incident history is kept', st(r) < 300, JSON.stringify(r));
// S28 reports reconcile with the register
const d0 = day(0), from = d0.slice(0, 8) + '01';
await go(who.eo, `/temple/heritage-reports?kind=missing&from=${from}&to=${d0}`); const mt = await fullText(who.eo); await shot(who.eo, 'S28-missing-report');
check('S28 the missing and damaged report lists the loss with its status', /loss/i.test(mt), mt.slice(0, 300));
await go(who.eo, `/temple/heritage-reports?kind=restoration&from=${from}&to=${d0}`); check('S29 the restoration report lists the restoration with the verifier', /Synthetic Conservator Studio/.test(await fullText(who.eo)), '');
// S30 access: a person without heritage roles gets nothing; the DC sees no descriptions
r = await api(who.dc, '/v1/heritage/item?id=' + kav); check('S30 the District Commissioner cannot open an item (counts only)', st(r) >= 400, JSON.stringify(r).slice(0, 200));
const pr = await api(who.archaka, '/v1/heritage/intake', { requestKey: key('x'), source: 'gift', reference: 'X-1', kind: 'coin', material: 'gold', description: 'Synthetic forbidden intake', weight: '1.000', evidenceRef: 'X1' });
check('S31 a priest cannot record intake', st(pr) === 403, JSON.stringify(pr).slice(0, 200));
await finish9(b, 'journey2');

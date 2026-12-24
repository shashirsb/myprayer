// Red Team Phase 4 round 2, journey 16 (browser only, golden temple): hundi custody of non-cash offerings and the recovery of an interrupted count.
// The EO gives Arjun and Ravi the asset-custodian job (the real Users page). A count is started and saved part-way ("Save and finish later"), the counter signs in again and finishes it;
// gold, foreign currency, silver and a cheque are listed as individual items; the witness signs; nothing closes without a witness; the box is resealed; each item has its own register entry and
// custody record; the custodian takes it in, hands it to a second custodian who accepts (acknowledged handover); a self-handover and a wrong person are refused; two boxes keep their own histories.
// Usage (after journeys 1-3, 6): SFX=... node dev/red-team/phase4/journey16.mjs   Writes red-team/phase4/shots/j16-*.png, journey16-report.json
import { launch, as, text, wait, base, shot as shot0, makeCheck, watchPosts, go, submit, ok, finish, faceCheck } from './lib4.mjs';
const results = [], errs = [], posts = [];
const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j16-' + n);
const SFX = process.env.SFX ?? '';
const b = await launch();
const eo = await as(b, 'eo', errs);
for (const p of [eo]) watchPosts(posts)(p);
const openingOf = p => (p.url().match(/openings\/([0-9a-f-]{36})/) ?? [])[1];
const post = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 300) }; }, path, body);
const boxLink = (pg, code) => pg.evaluate(code => { for (const a of document.querySelectorAll('a[href$="/open"]')) { let n = a; while (n.parentElement && n.parentElement.querySelectorAll('a[href$="/open"]').length === 1) n = n.parentElement; if (new RegExp('Box ' + code + '(?![A-Z0-9-])').test(n.innerText)) return a.getAttribute('href'); } return null; }, code);
try {
  // A. The EO gives the custodian job to Arjun (administrator) and Ravi (gate): two people who can take items in and hand them on
  for (const login of ['syn-arjun-hegde', 'syn-ravi-kumar']) {
    await go(eo, '/temple/users/' + login);
    const has = await eo.$eval('input[name="roles[]"][value="asset-custodian"]', e => e.checked).catch(() => null);
    if (has === false) { await eo.$eval('input[name="roles[]"][value="asset-custodian"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }); posts.length = 0; await eo.$eval('form[data-form=user-roles] button[type=submit]', e => e.click()); await wait(3000); }
    await go(eo, '/temple/users/' + login); check('A1 the EO gives ' + login + ' the custodian job through the Users page', await eo.$eval('input[name="roles[]"][value="asset-custodian"]', e => e.checked).catch(() => false));
  }
  const arjun = await as(b, 'arjun', errs), ravi = await as(b, 'ravi', errs); let lakshmi = await as(b, 'lakshmi', errs);
  for (const p of [arjun, ravi, lakshmi]) watchPosts(posts)(p);
  // B. Two boxes with their own histories; an interrupted count
  await go(lakshmi, '/temple/hundi/boxes/new'); let r = await submit(lakshmi, posts, 'form[data-form=box-register]', { code: 'ITEM-01' + SFX, location: 'North gate', fund: 'general', seal: 'SL-61001' + SFX });
  await go(lakshmi, '/temple/hundi/boxes/new'); r = await submit(lakshmi, posts, 'form[data-form=box-register]', { code: 'ITEM-02' + SFX, location: 'South gate', fund: 'general', seal: 'SL-62001' + SFX });
  check('B1 two more boxes are registered (their own seals and places)', ok(r, /hundi\/boxes$/), JSON.stringify(r).slice(0, 200));
  await go(lakshmi, '/temple/hundi'); const open1 = await boxLink(lakshmi, 'ITEM-01' + SFX); await go(lakshmi, open1);
  r = await submit(lakshmi, posts, 'form[data-form=box-open]', { sealFound: 'SL-61001' + SFX, sealIntact: 'yes' }); const op1 = openingOf(lakshmi); check('B2 box ITEM-01 is opened and counting starts', !!op1, lakshmi.url());
  await go(lakshmi, `/temple/hundi/openings/${op1}`);
  await lakshmi.evaluate(() => { const f = document.querySelector('form[data-form=hundi-count]'); const set = (n, v) => { const e = f.querySelector(`[name="${n}"]`); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }; set('lines.n500', '2'); set('lines.c5', '8'); f.querySelector('.fund-finds, details.fund-finds')?.setAttribute('open', '');
    const sel = f.querySelector('[name="finds.1.category"]'); sel.value = 'gold'; sel.dispatchEvent(new Event('change', { bubbles: true })); set('finds.1.description', 'Gold chain with a pendant'); set('finds.1.quantity', '1'); set('finds.1.weightGrams', '12.5'); });
  posts.length = 0; await lakshmi.$eval('[data-save-draft]', e => e.click()); await wait(2500);
  check('B3 "Save and finish later" keeps a part-way count (no witness is asked yet)', posts.some(x => x.status < 300 && /openings\/count/.test(x.url)) && !/awaiting_witness/.test(posts.map(x => x.body).join(' ')), JSON.stringify(posts).slice(0, 300));
  await lakshmi.close(); lakshmi = await as(b, 'lakshmi', errs); watchPosts(posts)(lakshmi);
  await go(lakshmi, `/temple/hundi/openings/${op1}`);
  const resumed = await lakshmi.evaluate(() => ({ n500: document.querySelector('[name="lines.n500"]')?.value, c5: document.querySelector('[name="lines.c5"]')?.value, desc: document.querySelector('[name="finds.1.description"]')?.value, cat: document.querySelector('[name="finds.1.category"]')?.value }));
  check('B4 after signing in again the counter finds the saved part-way count (notes, coins and the gold item) and carries on', resumed.n500 === '2' && resumed.c5 === '8' && /Gold chain/.test(resumed.desc ?? '') && resumed.cat === 'gold', JSON.stringify(resumed));
  await go(eo, `/temple/hundi/openings/${op1}`); const eoSees = await eo.evaluate(() => document.body.innerText);
  check('B5 the EO sees the box as still being counted and no witness form (a saved draft is not a count)', !(await eo.$('form[data-form=hundi-witness]')) && /counting|Counting/.test(eoSees), eoSees.slice(0, 200));
  // C. Finish with gold and foreign money as individual items
  await go(lakshmi, `/temple/hundi/openings/${op1}`);
  await lakshmi.evaluate(() => document.querySelector('.fund-finds')?.setAttribute('open', ''));
  r = await submit(lakshmi, posts, 'form[data-form=hundi-count]', { 'lines.n500': '2', 'lines.c5': '8', 'finds.1.category': 'gold', 'finds.1.description': 'Gold chain with a pendant', 'finds.1.quantity': '1', 'finds.1.weightGrams': '12.5', 'finds.2.category': 'foreign_currency', 'finds.2.description': 'Twenty US dollar notes and five Singapore dollar notes', 'finds.2.quantity': '25' });
  check('C1 the count is sent with money ₹1,040, a gold chain and foreign notes as separate items', ok(r, /openings\/count$/) && /awaiting_witness/.test(r[0]?.body ?? ''), JSON.stringify(r).slice(0, 400));
  await go(lakshmi, `/temple/hundi/openings/${op1}`); const ct = await lakshmi.evaluate(() => [document.querySelector('[data-finds]')?.innerText ?? 'NO FINDS LIST', document.querySelector('[data-count-total]')?.innerText ?? 'NO TOTAL'].join(' | ')); await shot(lakshmi, 'C2-count-with-items');
  check('C2 the count page lists each item with its quantity and the gold weight, apart from the money', /Gold chain/.test(ct) && /12\.5 g/.test(ct) && /Twenty US dollar/.test(ct) && /1,040/.test(ct), ct.slice(0, 500));
  // D. Nothing closes without an independent witness
  const noFin = await post(lakshmi, '/v1/hundi/openings/finalize', { opening: op1, newSeal: 'SL-61002' + SFX });
  check('D1 the box cannot be resealed and closed with no witness (server refuses)', noFin.status >= 400, JSON.stringify(noFin));
  await go(arjun, `/temple/hundi/openings/${op1}`); if ((await arjun.evaluate(() => document.querySelector('[data-step-up]')?.getAttribute('data-step-up-state') ?? 'none')) !== 'none') await faceCheck(arjun);
  r = await submit(arjun, posts, 'form[data-form=hundi-witness]', { observedTotal: '1040', decision: 'attest' }); check('D2 an independent person (the administrator, after a face check) signs as witness', ok(r, /openings\/witness$/), JSON.stringify(r).slice(0, 300));
  const again = await post(arjun, '/v1/hundi/openings/witness', { opening: op1, decision: 'attest', observedTotal: '1040' }); check('D3 the same person cannot witness twice, and the counter cannot witness their own count', again.status >= 400 && (await post(lakshmi, '/v1/hundi/openings/witness', { opening: op1, decision: 'attest', observedTotal: '1040' })).status >= 400, JSON.stringify(again));
  await go(lakshmi, `/temple/hundi/openings/${op1}`); r = await submit(lakshmi, posts, 'form[data-form=hundi-finalize]', { newSeal: 'SL-61002' + SFX }); check('D4 the counter reseals with a new seal number and the count closes', ok(r, /openings\/finalize$/), JSON.stringify(r).slice(0, 300));
  await go(lakshmi, '/temple/hundi'); const boxText = await lakshmi.evaluate(() => document.body.innerText); const box2 = await boxLink(lakshmi, 'ITEM-02' + SFX);
  check('D5 ITEM-01 shows the new seal and ITEM-02 is untouched (still sealed with its own seal and place)', /SL-61002/.test(boxText) && /SL-62001/.test(boxText) && !!box2, boxText.slice(0, 300));
  // E. Individual items waiting for custody; the counter and the person who recorded them cannot take them in
  await go(arjun, '/temple/hundi'); const vt = await arjun.evaluate(() => document.body.innerText); await shot(arjun, 'E1-items-waiting');
  check('E1 the Hundi page lists the two items waiting for a custodian, each on its own line', /Gold chain with a pendant/.test(vt) && /Twenty US dollar/.test(vt), vt.slice(0, 600));
  const valuableIds = await arjun.evaluate(() => [...document.querySelectorAll('[data-valuable]')].map(e => e.getAttribute('data-valuable')));
  check('E2 each item has its own record number', valuableIds.length >= 2 && new Set(valuableIds).size === valuableIds.length, JSON.stringify(valuableIds));
  const first = valuableIds[0];
  const lakCustody = await post(lakshmi, '/v1/hundi/valuables/custody', { valuable: first, registerRef: 'REG-1', location: 'Strong room' }); check('E3 the counter cannot take the item into custody (no custodian job)', lakCustody.status === 403, JSON.stringify(lakCustody));
  // F. Take into custody, hand over with acknowledgement
  const item = async (p, id) => { await go(p, '/temple/hundi/valuables/' + id); return p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); };
  await go(arjun, '/temple/hundi/valuables/' + first);
  r = await submit(arjun, posts, 'form[data-form=valuable-custody]', { registerRef: 'REG-G-' + (SFX || '1'), location: 'Strongroom shelf 2' }); check('F1 Arjun (custodian) takes the gold chain into custody with a register reference and a place', ok(r, /valuables\/custody$/), JSON.stringify(r).slice(0, 300));
  let it = await item(arjun, first); await shot(arjun, 'F2-in-custody'); console.log(JSON.stringify([...(await arjun.evaluate(() => [...document.querySelectorAll('form')].map(f => (f.dataset.form || f.action) + ':' + [...f.elements].map(e => e.name).filter(Boolean).join('/'))))]));
  check('F2 the item page shows it is in custody, who has it, where, and the history of how it got there', /Strongroom shelf 2/.test(it) && /Arjun Hegde/.test(it) && /Lakshmi Gowda/.test(it) && /Gold chain/.test(it), it.slice(0, 500));
  check('F3 the person who recorded the find cannot become its custodian even later (server)', (await post(lakshmi, '/v1/hundi/valuables/transfer', { valuable: first, to: 'syn-lakshmi-gowda', reason: 'No', location: 'x' })).status >= 400);
  const self = await post(arjun, '/v1/hundi/valuables/transfer', { valuable: first, to: 'syn-arjun-hegde', reason: 'to myself', location: 'Strongroom' }); check('F4 handing it to yourself is refused', self.status >= 400, JSON.stringify(self));
  const wrong = await post(arjun, '/v1/hundi/valuables/transfer', { valuable: first, to: 'syn-lakshmi-gowda', reason: 'wrong person', location: 'Strongroom' });
  check('F5 handing it to someone who is not an authorised custodian is refused (and nothing moves)', wrong.status >= 400 && /Arjun Hegde/.test(await item(arjun, first)), JSON.stringify(wrong));
  const tr = await post(arjun, '/v1/hundi/valuables/transfer', { valuable: first, to: 'syn-ravi-kumar', reason: 'Handing the gold to the second custodian for the weekly check', location: 'Strongroom shelf 3' });
  check('F6 Arjun hands the gold to Ravi, a named custodian: it is pending until Ravi accepts', tr.status < 300, JSON.stringify(tr));
  it = await item(arjun, first); check('F7 until accepted it still shows Arjun as keeper and "handover pending" for Ravi', /Arjun Hegde/.test(it) && /Ravi Kumar/.test(it) && /pending|waiting|handover/i.test(it), it.slice(0, 400));
  const wrongAccept = await post(lakshmi, '/v1/hundi/valuables/transfer/accept', { valuable: first, decision: 'accept' }); check('F8 only the named recipient can accept (Lakshmi cannot)', wrongAccept.status >= 400, JSON.stringify(wrongAccept));
  await go(ravi, '/temple/hundi/valuables/' + first); r = await submit(ravi, posts, 'form[data-form=valuable-accept]', {}); check('F9 Ravi signs that he received it', ok(r, /transfer\/accept$/), JSON.stringify(r).slice(0, 300));
  it = await item(arjun, first); await shot(arjun, 'F10-handed-over'); check('F10 the keeper is now Ravi, with Arjun\'s handover and Ravi\'s receipt both in the history with times', /Ravi Kumar/.test(it) && /Strongroom shelf 3/.test(it) && (it.match(/Ravi Kumar/g) ?? []).length >= 2, it.slice(0, 600));
  // the second item (foreign currency) is taken by Ravi and the first count's acknowledgement shows both
  const second = valuableIds[1]; await go(ravi, '/temple/hundi/valuables/' + second); r = await submit(ravi, posts, 'form[data-form=valuable-custody]', { registerRef: 'REG-F-' + (SFX || '1'), location: 'Strongroom shelf 1' }); check('F11 Ravi takes the foreign notes into custody', ok(r, /valuables\/custody$/), JSON.stringify(r).slice(0, 200));
  await go(arjun, '/temple/hundi/valuables'); const reg = await arjun.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); await shot(arjun, 'F12-register');
  check('F12 the valuables register lists both items, each with its own number, where it is and who keeps it', /Gold chain/.test(reg) && /Twenty US dollar/.test(reg) && /Ravi Kumar/.test(reg) && /VAL-/.test(reg), reg.slice(0, 600));
  // G. The second box has its own history: silver and a cheque, a different witness (the EO), its own seal and items
  await go(lakshmi, '/temple/hundi'); const open2 = await boxLink(lakshmi, 'ITEM-02' + SFX); await go(lakshmi, open2);
  r = await submit(lakshmi, posts, 'form[data-form=box-open]', { sealFound: 'SL-62001' + SFX, sealIntact: 'yes' }); const op2 = openingOf(lakshmi); check('G1 ITEM-02 is opened separately (its own opening number)', !!op2 && op2 !== op1, lakshmi.url());
  await go(lakshmi, `/temple/hundi/openings/${op2}`); await lakshmi.evaluate(() => document.querySelector('.fund-finds')?.setAttribute('open', ''));
  r = await submit(lakshmi, posts, 'form[data-form=hundi-count]', { 'lines.n100': '5', 'finds.1.category': 'silver', 'finds.1.description': 'Silver lamp pair', 'finds.1.quantity': '2', 'finds.1.weightGrams': '300', 'finds.2.category': 'cheque_or_instrument', 'finds.2.description': 'Cheque for the temple, payee name written', 'finds.2.quantity': '1', 'finds.2.evidenceRef': 'PHOTO-77' });
  check('G2 silver and a cheque are listed as separate items next to ₹500 of notes', ok(r, /openings\/count$/), JSON.stringify(r).slice(0, 300));
  await go(eo, `/temple/hundi/openings/${op2}`); if ((await eo.evaluate(() => document.querySelector('[data-step-up]')?.getAttribute('data-step-up-state') ?? 'none')) !== 'none') await faceCheck(eo);
  r = await submit(eo, posts, 'form[data-form=hundi-witness]', { observedTotal: '500', decision: 'attest' }); check('G3 the EO witnesses it', ok(r, /openings\/witness$/), JSON.stringify(r).slice(0, 200));
  await go(lakshmi, `/temple/hundi/openings/${op2}`); r = await submit(lakshmi, posts, 'form[data-form=hundi-finalize]', { newSeal: 'SL-62002' + SFX }); check('G4 ITEM-02 is resealed with its own new seal', ok(r, /openings\/finalize$/), JSON.stringify(r).slice(0, 200));
  await go(arjun, '/temple/hundi'); const openTable = await arjun.evaluate(() => [...document.querySelectorAll('[data-hundi-openings] tr')].map(r => r.textContent.replace(/\s+/g, ' ')).filter(t => /ITEM-0/.test(t)));
  check('G5 the list of counts shows the two boxes as two separate counts with their own totals (₹1,040 and ₹500), not one lump', openTable.length >= 2 && openTable.some(t => /ITEM-01/.test(t) && /1,040/.test(t)) && openTable.some(t => /ITEM-02/.test(t) && /500/.test(t)), JSON.stringify(openTable).slice(0, 400));
  const vt2 = await arjun.evaluate(() => document.body.innerText); check('G6 the new silver and cheque items wait for a custodian, apart from the gold already in custody', /Silver lamp pair/.test(vt2) && /Cheque for the temple/.test(vt2) && !/Take: Gold chain/.test(vt2), vt2.slice(0, 400));
} catch (e) { check('ERR journey crashed', false, e.stack); }
await finish(b, results, errs, 'journey16-report.json', [/403|404|409|400|refused|Failed to load resource/i]);

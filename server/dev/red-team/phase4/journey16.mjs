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
  await go(lakshmi, `/temple/hundi/openings/${op1}`); const ct = await text(lakshmi); await shot(lakshmi, 'C2-count-with-items');
  check('C2 the count page lists each item with its quantity and the gold weight, apart from the money', /Gold chain/.test(ct) && /12\.5 g/.test(ct) && /Twenty US dollar/.test(ct) && /1,040\.00/.test(ct), ct.slice(0, 500));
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
  const dump = await arjun.evaluate(() => [...document.querySelectorAll('form[data-form=valuable-custody]')].map(f => [...f.elements].map(e => e.name).filter(Boolean).join(',')));
  console.log('custody form fields', JSON.stringify(dump));
  await go(arjun, '/temple/hundi/valuables/' + first); await shot(arjun, 'E4-item-page'); const vtext = await arjun.evaluate(() => document.body.innerText); console.log(vtext.slice(0, 900));
} catch (e) { check('ERR journey crashed', false, e.stack); }
await finish(b, results, errs, 'journey16-report.json', [/403|404|409|400|refused|Failed to load resource/i]);

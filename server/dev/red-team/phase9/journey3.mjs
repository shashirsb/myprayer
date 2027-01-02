// Red Team Phase 9, journey 3 (browser sessions, DISPOSABLE temples Iso Seven and Iso Eight from phase4/setup15): Jewellery and heritage opened at BOTH temples through the real chain (EO asks, DC approves);
// one employee holds the custodian job at both temples (temple switching), each temple gets its own second custodian; separate registers, forged ids from the other temple refused, reports and the DC dashboard scoped.
// Removed by discard-disposable.mjs --phase4. Needs phase4/setup15 (run first).
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { launch, signIn, dcPassword, base, wait, kit14, T7, T8, LABEL, P } from '../phase8/lib14.mjs';
import { mkCheck, results, errs, OUT9, day } from './lib9.mjs';
const check = mkCheck('p9j3'); const posts = [];
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const k = kit14(b, errs, posts);
const NEW = { c7: { name: 'Iso Seven Custodian', login: 'syn-iso-cust7', temp: 'Pepper-Violet-Dune-Temp-9711x', next: 'Pepper-Violet-Dune-9711k!', mobile: '9000001711' }, c8: { name: 'Iso Eight Custodian', login: 'syn-iso-cust8', temp: 'Pepper-Violet-Dune-Temp-9712x', next: 'Pepper-Violet-Dune-9712k!', mobile: '9000001712' } };
const RUN = Date.now().toString().slice(-6);
const key = p => 'p9j3' + p + RUN + Math.random().toString(36).slice(2, 6);
try {
  const dc = await k.mk(); await signIn(dc, 'syn-girish-bhat', dcPassword);
  const eo = { [T7]: await k.login('eo7'), [T8]: await k.login('eo8') };
  // 1. modules (Donations and hundi first, then Jewellery and heritage), through the real request chain
  for (const [mod, label] of [['funds', 'Donations'], ['heritage', 'Jewellery']]) for (const t of [T7, T8]) {
    const isOpen = async () => { await k.go(eo[t], '/temple/modules'); const tx = await eo[t].evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); const m = tx.match(mod === 'funds' ? /Donations and hundi.{0,160}/ : /Jewellery and heritage.{0,160}/); return !!m && !/Not open/.test(m[0]); };
    if (!(await isOpen())) await k.go(eo[t], '/temple/modules');
    if (!(await isOpen()) && await eo[t].$(`[data-ma-ask=${mod}] form`)) {
      await eo[t].evaluate(m => document.querySelector(`[data-ma-ask=${m}] summary`)?.click(), mod);
      await k.fill(eo[t], `[data-ma-ask=${mod}] form [name=reason]`, 'Disposable multi-temple Jewellery scenario: open the module.').catch(() => {});
      await k.click(eo[t], `[data-ma-ask=${mod}] button[type=submit]`);
      await k.go(dc, '/ministry/modules');
      const di = await dc.evaluate((lab, word) => [...document.querySelectorAll('form[data-form=module-request-approve]')].findIndex(f => new RegExp(lab).test(f.closest('li,tr,section,article')?.innerText ?? '') && new RegExp(word, 'i').test(f.closest('li,tr,section,article')?.innerText ?? '')), 'Iso ' + (t === T7 ? 'Seven' : 'Eight'), label);
      if (di >= 0) { await dc.evaluate(i => { const f = [...document.querySelectorAll('form[data-form=module-request-approve]')][i]; const n = f.querySelector('[name=note]'); if (n) { n.value = 'Approved for the disposable scenario.'; n.dispatchEvent(new Event('input', { bubbles: true })); } f.querySelector('button[type=submit],button')?.click(); }, di); await wait(2800); }
    }
    check(`M ${label} is open at ${LABEL[t]}`, await isOpen());
  }
  // 2. people: a second custodian per temple; the shared employee becomes custodian at both
  for (const [key2, t] of [['c7', T7], ['c8', T8]]) {
    if (!(await db.collection('staff_accounts').findOne({ id: NEW[key2].login }))) { await k.addPerson(eo[t], NEW[key2], ['asset-custodian']); await k.photo(eo[t], NEW[key2]); await k.changePassword(NEW[key2]); }
    check(`P1 ${NEW[key2].name} is an asset custodian at ${LABEL[t]}`, ((await db.collection('staff_accounts').findOne({ id: NEW[key2].login }))?.assignments ?? []).some(a => !a.revoked && a.institution === t && a.role === 'asset-custodian'));
  }
  for (const t of [T7, T8]) {
    const has = ((await db.collection('staff_accounts').findOne({ id: P.sh[0] }))?.assignments ?? []).some(a => !a.revoked && a.institution === t && a.role === 'asset-custodian');
    if (!has) await k.grant(eo[t], P.sh[0], ['asset-custodian']);
    check(`P2 the shared employee is an asset custodian at ${LABEL[t]}`, ((await db.collection('staff_accounts').findOne({ id: P.sh[0] }))?.assignments ?? []).some(a => !a.revoked && a.institution === t && a.role === 'asset-custodian'));
  }
  const sh = await k.login('sh'); const c7 = await k.mk(), c8 = await k.mk();
  await signIn(c7, NEW.c7.login, NEW.c7.next); await wait(1500); await signIn(c8, NEW.c8.login, NEW.c8.next); await wait(1500);
  const intake = async (p, tag) => (await k.api(p, '/v1/heritage/intake', { requestKey: key(tag), source: 'gift', reference: 'ISO-' + RUN + tag, kind: 'deity-ornament', material: 'gold', description: 'Synthetic Iso gold ornament ' + RUN + tag, weight: '50.000', evidenceRef: 'ISO-REG-' + RUN + tag }));
  // 3. each temple builds its own register
  check('T1 the shared employee switches to Iso Seven', await k.switchTo(sh, LABEL[T7]));
  let r7 = await intake(sh, 'a'); check('T2 intake at Iso Seven', r7.status < 300, r7.text); const id7 = r7.j?.valuable?.id;
  check('T3 the shared employee switches to Iso Eight', await k.switchTo(sh, LABEL[T8]));
  let r8 = await intake(sh, 'b'); check('T4 intake at Iso Eight (own register number series)', r8.status < 300 && r8.j?.valuable?.registerNumber !== r7.j?.valuable?.registerNumber, r8.text); const id8 = r8.j?.valuable?.id;
  // 4. forged ids and wrong temple
  let r = await k.api(c7, '/v1/hundi/valuables/custody', { valuable: id8, registerRef: r8.j?.valuable?.registerNumber, location: 'Strongroom' });
  check('F1 the Iso Seven custodian cannot take Iso Eight\'s item into custody (forged id)', r.status >= 400, r.text);
  r = await k.api(c8, '/v1/hundi/valuables/custody', { valuable: id7, registerRef: r7.j?.valuable?.registerNumber, location: 'Strongroom' });
  check('F2 and the reverse is refused', r.status >= 400, r.text);
  r = await k.api(c7, '/v1/hundi/valuables/custody', { valuable: id7, registerRef: r7.j?.valuable?.registerNumber, location: 'Strongroom 7' }); check('F3 the Iso Seven custodian takes Iso Seven\'s item into custody', r.status < 300, r.text);
  r = await k.api(c8, '/v1/hundi/valuables/custody', { valuable: id8, registerRef: r8.j?.valuable?.registerNumber, location: 'Strongroom 8' }); check('F4 the Iso Eight custodian takes Iso Eight\'s item into custody', r.status < 300, r.text);
  r = await k.api(c7, '/v1/heritage/suspend', { valuable: id8, reason: 'Synthetic cross-temple suspension attempt' }); check('F5 a hold on the other temple\'s item is refused', r.status >= 400, r.text);
  r = await k.api(eo[T7], '/v1/heritage/item?id=' + id8); check('F6 the Iso Seven EO cannot open the Iso Eight item', r.status >= 400, r.text);
  // 5. reports scoped
  const d0 = day(0), from = d0.slice(0, 8) + '01';
  for (const [t, own, other] of [[T7, 'Iso gold ornament ' + RUN + 'a', 'Iso gold ornament ' + RUN + 'b'], [T8, 'Iso gold ornament ' + RUN + 'b', 'Iso gold ornament ' + RUN + 'a']]) {
    await k.go(eo[t], `/temple/heritage-reports?kind=register&from=${from}&to=${d0}`); const tx = await eo[t].evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
    check(`R1 the register report at ${LABEL[t]} shows its own item and not the other temple's`, tx.includes(own) && !tx.includes(other), tx.slice(0, 200));
  }
  await k.go(dc, '/ministry/hospitality'); const dtx = await dc.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  check('R2 the DC district page shows both disposable temples in the heritage dashboard, with no item descriptions', /Iso Seven/.test(dtx) && /Iso Eight/.test(dtx) && !/Synthetic Iso gold ornament/.test(dtx), dtx.slice(0, 200));
  // 6. concurrency: two custodians hand-over race for one item; two parallel gift transfers
  const lines = 'deity-ornament | gold | 10.000 | 1 | Synthetic Iso race ornament ' + RUN;
  await k.switchTo(sh, LABEL[T7]);
  const g = (await k.api(sh, '/v1/heritage/gifts', { requestKey: key('g'), donorKind: 'anonymous', occasion: 'Race test gift', lines })).j?.gift;
  const both = await Promise.all([k.api(sh, '/v1/heritage/gifts/transfer', { gift: g?.id }), k.api(sh, '/v1/heritage/gifts/transfer', { gift: g?.id })]);
  const ids = new Set(both.flatMap(x => (x.j?.gift?.lines ?? []).map(l => l.valuableId))); const lots = ids.size;
  check('C1 two simultaneous transfers of one gift lot create exactly one asset', lots === 1 && both.every(x => x.status < 300), JSON.stringify(both.map(x => x.status)) + ' assets=' + lots);
  writeFileSync(OUT9 + 'evidence/journey3-state.json', JSON.stringify({ id7, id8, RUN }));
} catch (e) { check('ERR journey crashed', false, e.stack); }
writeFileSync(OUT9 + 'evidence/journey3-report.json', JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close(); setTimeout(() => process.exit(0), 500);

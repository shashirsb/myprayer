// Red Team Phase 9, journey 4 (browser, DISPOSABLE temple Iso Eight, after phase4/setup15 and phase9 journey 3): the Executive Officer is REPLACED while heritage decisions wait. Before the change the earlier Officer decides
// one restoration (history must keep that actor); waiting: a second restoration and a suspended item to reinstate. The District Commissioner replaces the Officer; the earlier Officer is refused at once; the new Officer finds and
// decides everything; the earlier decision keeps its actor. Needs phase4/setup15 and journey 3 (custodians). Removed by discard-disposable.mjs --phase4.
import { MongoClient } from 'mongodb';
import { launch, kit14, T8, P, wait, signIn, dcPassword } from '../phase8/lib14.mjs';
import { mkCheck, errs, OUT9, results } from './lib9.mjs';
import { writeFileSync } from 'node:fs';
const check = mkCheck('p9j4'); const posts = [];
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const k = kit14(b, errs, posts);
const RUN = Date.now().toString().slice(-6), K = n => 'p9j4' + RUN + n + Math.random().toString(36).slice(2, 5);
const submit = (p, sel) => p.$eval(sel, e => e.requestSubmit());
const OLD = 'syn-iso-eo8', NEW = { name: 'Iso Eight Officer Two', login: 'syn-iso-eo8r', temp: 'Quartz-Lantern-Harbor-Temp-9816!', next: 'Quartz-Lantern-Harbor-9816r!', mobile: '9000000896' };
const C8 = { login: 'syn-iso-cust8', next: 'Pepper-Violet-Dune-9712k!' };
try {
  const dc = await k.mk(); await signIn(dc, 'syn-girish-bhat', dcPassword);
  const eoOld = await k.login('eo8', 'Synthetic Iso Eight'), sh = await k.login('sh'); const c8 = await k.mk(); await signIn(c8, C8.login, C8.next); await wait(1500);
  await k.switchTo(sh, 'Iso Eight');
  // three items in custody of the Iso Eight custodian
  const ids = [];
  for (const n of ['x', 'y', 'z']) {
    const r = await k.api(sh, '/v1/heritage/intake', { requestKey: K('i' + n), source: 'gift', reference: 'ISO8-' + RUN + n, kind: 'deity-ornament', material: 'silver', description: 'Synthetic Iso Eight silver ornament ' + RUN + n, weight: '80.000', evidenceRef: 'ISO8-REG-' + RUN + n });
    const c = await k.api(c8, '/v1/hundi/valuables/custody', { valuable: r.j?.valuable?.id, registerRef: r.j?.valuable?.registerNumber, location: 'Strongroom 8' });
    if (r.status < 300 && c.status < 300) ids.push(r.j.valuable.id);
  }
  check('A0 three items are in custody at Iso Eight', ids.length === 3, JSON.stringify(ids));
  const [x, y, z] = ids;
  // the earlier Officer decides one restoration before the change
  const p1 = await k.api(c8, '/v1/heritage/restorations', { requestKey: K('r1'), valuable: x, kind: 'internal', reason: 'Synthetic polishing of the ornament before the festival' });
  const r1 = p1.j?.restoration?.id; const d1 = await k.api(eoOld, '/v1/heritage/restorations/decide', { valuable: x, restoration: r1, decision: 'authorise', reason: 'Authorised by the earlier Officer (synthetic)' });
  const hist0 = JSON.stringify((await db.collection('valuables').findOne({ id: x }))?.restorations ?? (await k.api(eoOld, '/v1/heritage/item?id=' + x)).j?.valuable?.restorations);
  check('A1 the earlier Officer authorises a restoration; the record names them', p1.status < 300 && d1.status < 300 && hist0.includes(OLD), JSON.stringify({ p1: p1.status, d1: d1.status, t: d1.text.slice(0, 120) }));
  // waiting: a second restoration proposal, and a suspension waiting to be lifted
  const p2 = await k.api(c8, '/v1/heritage/restorations', { requestKey: K('r2'), valuable: y, kind: 'external', conservator: 'Synthetic Conservator', reason: 'Synthetic re-gilding that waits for the Officer' }); const r2 = p2.j?.restoration?.id;
  const sp = await k.api(c8, '/v1/heritage/suspend', { valuable: z, reason: 'Synthetic doubt about ownership, waits for the Officer' });
  check('A2 two things now wait for the Executive Officer: a restoration to authorise and a suspended item to reinstate', p2.status < 300 && sp.status < 300 && !!r2, JSON.stringify({ p2: p2.status, sp: sp.status }));
  // ---- B. the DC replaces the Officer ----
  await k.go(dc, '/ministry/registry/temples/' + T8); await dc.$eval('[data-replace-officer]', e => { e.open = true; });
  { const f = 'form[data-form=officer-person-add]:has([name=replace])'; for (const k2 of ['name', 'login', 'password', 'enrollment']) await k.fill(dc, `${f} [name=${k2}]`, k2 === 'enrollment' ? 'syn-enrollment-' + NEW.login : NEW[k2 === 'password' ? 'temp' : k2]); await k.fill(dc, `${f} [name=mobile]`, NEW.mobile).catch(() => {}); await submit(dc, f); await wait(2800); }
  await k.go(dc, '/ministry/registry/temples/' + T8); await dc.$eval('[data-replace-officer]', e => { e.open = true; });
  { const n = 'form[action="/v1/registry/officer"]:has([name=replace])'; await k.fill(dc, n + ' [name=nominee]', NEW.login); await k.fill(dc, n + ' [name=reason]', 'Officer transferred; the new Officer takes the post (synthetic)'); await submit(dc, n); await wait(2800); }
  const before = (await k.api(eoOld, '/v1/session')).status;
  check('B1 until approval the earlier Officer keeps working', before === 200, before);
  await k.go(dc, '/ministry/registry/temples/' + T8); { const F = 'form[action="/v1/registry/changes/approve"]'; for (const [k2, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-ISO8-R', orderUntil: '2031-12-21', reason: 'Replacement order recorded (synthetic).' })) await k.fill(dc, `${F} [name=${k2}]`, v).catch(() => {}); await submit(dc, F); await wait(3000); }
  const temple = await db.collection('temple_registry').findOne({ id: T8 });
  check('B2 on approval the post moves to the new Officer; the earlier one stays in the history', temple.firstOfficer === NEW.login && temple.formerOfficers?.some(f => f.personId === OLD), JSON.stringify({ f: temple.firstOfficer }));
  const lost = await k.api(eoOld, '/v1/session'); check('B3 the earlier Officer\'s open session is refused at once', [0, 401, 403].includes(lost.status), lost.status);
  const t1 = await k.api(eoOld, '/v1/heritage/restorations/decide', { valuable: y, restoration: r2, decision: 'authorise', reason: 'Still me? (synthetic)' });
  const t2 = await k.api(eoOld, '/v1/heritage/reinstate', { valuable: z, reason: 'Still me? synthetic reinstatement' });
  check('B4 the earlier Officer can no longer decide either waiting item', [0, 401, 403].includes(t1.status) && [0, 401, 403].includes(t2.status), JSON.stringify([t1.status, t2.status]));
  // ---- C. the new Officer finds and decides everything ----
  { const q = await k.mk(); await signIn(q, NEW.login, NEW.temp); await wait(1200); const i = await q.$$('input[type=password]'); if (i.length >= 2) { await i[0].type(NEW.temp); await i[1].type(NEW.next); if (i[2]) await i[2].type(NEW.next); await q.click('button[type=submit]'); await wait(2500); } await q.close(); }
  const eoNew = await k.mk(); await signIn(eoNew, NEW.login, NEW.next); await wait(1500); if (!/\/temple/.test(eoNew.url())) await k.pick(eoNew, 'Synthetic Iso Eight');
  check('C0 the new Officer signs in and reaches Iso Eight', /\/temple/.test(eoNew.url()), eoNew.url());
  await k.go(eoNew, '/temple/heritage/restorations'); const forms = await eoNew.evaluate(() => [...document.querySelectorAll('form[data-form=heritage-restoration-decide] input[name=restoration]')].map(i => i.value));
  check('C1 the new Officer\'s page offers the decision on the waiting restoration', forms.includes(r2), JSON.stringify(forms));
  let r = await k.api(eoNew, '/v1/heritage/restorations/decide', { valuable: y, restoration: r2, decision: 'authorise', reason: 'Re-gilding agreed (synthetic)' }); check('C2 the new Officer authorises the restoration', r.status < 300, r.text.slice(0, 200));
  r = await k.api(eoNew, '/v1/heritage/reinstate', { valuable: z, reason: 'Ownership settled; reinstated by the new Officer (synthetic)' }); check('C3 the new Officer reinstates the suspended item', r.status < 300, r.text.slice(0, 200));
  // ---- D. history keeps the original actors ----
  const hist1 = JSON.stringify((await k.api(eoNew, '/v1/heritage/item?id=' + x)).j?.valuable?.restorations);
  const histY = JSON.stringify((await k.api(eoNew, '/v1/heritage/item?id=' + y)).j?.valuable?.restorations);
  check('D1 the earlier Officer\'s decision still names them, unchanged', hist1.includes(OLD) && hist1 === JSON.stringify((await k.api(eoNew, '/v1/heritage/item?id=' + x)).j?.valuable?.restorations), hist1.slice(0, 200));
  check('D2 the new decision names the new Officer only', histY.includes(NEW.login) && !histY.includes(OLD + '"'), histY.slice(0, 300));
} catch (e) { check('ERR journey crashed', false, e.stack); }
writeFileSync(OUT9 + 'evidence/journey4-report.json', JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close(); setTimeout(() => process.exit(0), 500);

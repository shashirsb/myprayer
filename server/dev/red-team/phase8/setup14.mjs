// Red Team Phase 8, set-up for journeys 14 and 15 (browser, DISPOSABLE temples Iso Seven and Iso Eight, after phase4/setup15): Calendar & Rituals is opened at BOTH temples through the real chain (the Executive Officer asks,
// the District Commissioner approves); each temple gets a priest and a cashier with a counter; the one shared employee is given the Rituals administrator and priest jobs at both temples; each temple gets its own Abhisheka-like
// seva (price approved by its Executive Officer, offering approved by the District Commissioner). Idempotent. Removed by discard-disposable.mjs --phase4. Writes evidence/setup14-report.json.
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { launch, signIn, dcPassword, base, wait, kit14, T7, T8, LABEL, P, NEWP } from './lib14.mjs';
import { mkCheck, results, errs, OUT8 } from './lib8.mjs';
const check = mkCheck('p8s14'); const posts = [];
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const k = kit14(b, errs, posts); const MODS = null;
const must = (r, w) => { if (r.status >= 300) throw new Error(w + ': ' + r.status + ' ' + r.text); return r.j; };
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
try {
  const dc = await k.mk(); await signIn(dc, 'syn-girish-bhat', dcPassword);
  const eo = { [T7]: await k.login('eo7'), [T8]: await k.login('eo8') };
  const sh = await k.login('sh');
  // 1. Calendar & Rituals and E-tickets opened at both temples (the seva price and the counter sale need E-tickets)
  const MOD = { rituals: /Calendar and rituals[^]{0,160}?Open/, ticketing: /E-tickets, darshan and seva[^]{0,160}?Open/ };
  for (const t of [T7, T8]) for (const mod of ['ticketing', 'rituals']) {
    await k.go(eo[t], '/temple/modules');
    const isOpen = async () => { await k.go(eo[t], '/temple/modules'); const tx = await eo[t].evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); const m = tx.match(mod === 'rituals' ? /Calendar and rituals.{0,200}/ : /E-tickets, darshan and seva.{0,200}/); return !!m && /\bOpen\b/.test(m[0].replace(/Not open/g, '')) && !/Not open/.test(m[0].slice(0, 160)); };
    if (!(await isOpen()) && await eo[t].$(`[data-ma-ask=${mod}] form`)) {
      await eo[t].evaluate(m => document.querySelector(`[data-ma-ask=${m}] summary`)?.click(), mod);
      await k.fill(eo[t], `[data-ma-ask=${mod}] form [name=reason]`, 'Disposable multi-temple Rituals scenario: open the module.').catch(() => {});
      await k.click(eo[t], `[data-ma-ask=${mod}] button[type=submit]`);
      await k.go(dc, '/ministry/modules');
      const word = mod === 'rituals' ? 'Ritual|Calendar' : 'E-ticket|ticket';
      const di = await dc.evaluate((lab, word) => [...document.querySelectorAll('form[data-form=module-request-approve]')].findIndex(f => new RegExp(lab).test(f.closest('li,tr,section,article')?.innerText ?? '') && new RegExp(word, 'i').test(f.closest('li,tr,section,article')?.innerText ?? '')), 'Iso ' + (t === T7 ? 'Seven' : 'Eight'), word);
      if (di >= 0) { await dc.evaluate(i => { const f = [...document.querySelectorAll('form[data-form=module-request-approve]')][i]; const n = f.querySelector('[name=note]'); if (n) { n.value = 'Approved for the disposable scenario.'; n.dispatchEvent(new Event('input', { bubbles: true })); } f.querySelector('button[type=submit],button').click(); }, di); await wait(3000); }
    }
    check(`S1 ${mod === 'rituals' ? 'Calendar & Rituals' : 'E-tickets'} is open at ${LABEL[t]}`, await isOpen());
  }
  // 2. people: a priest per temple, a cashier at Eight
  for (const [key, t, roles] of [['pr7', T7, ['ritual-worker']], ['pr8', T8, ['ritual-worker']], ['c8', T8, ['hundi-counter']]]) {
    if (!(await db.collection('staff_accounts').findOne({ id: NEWP[key].login }))) { await k.addPerson(eo[t], NEWP[key], roles); await k.photo(eo[t], NEWP[key]); await k.changePassword(NEWP[key]); }
    const acc = await db.collection('staff_accounts').findOne({ id: NEWP[key].login });
    check(`S2 ${NEWP[key].name} exists with the job at ${LABEL[t]}`, acc?.assignments?.some(a => a.institution === t && !a.revoked), JSON.stringify(acc?.assignments?.map(a => [a.role, a.institution])));
  }
  // 3. the shared employee: Rituals administrator and priest at both temples
  for (const t of [T7, T8]) {
    const seats = ((await db.collection('staff_accounts').findOne({ id: P.sh[0] }))?.assignments ?? []).filter(a => !a.revoked && a.institution === t).map(a => a.role);
    const need = ['rituals-administrator', 'ritual-worker'].filter(r => !seats.includes(r));
    if (need.length) await k.grant(eo[t], P.sh[0], need);
    const after = ((await db.collection('staff_accounts').findOne({ id: P.sh[0] }))?.assignments ?? []).filter(a => !a.revoked && a.institution === t).map(a => a.role);
    check(`S3 the shared employee is Rituals administrator and priest at ${LABEL[t]}`, after.includes('rituals-administrator') && after.includes('ritual-worker'), JSON.stringify(after));
  }
  // 4. counters and cashiers (the shared employee is the ticketing administrator at both temples)
  const counters = {};
  for (const t of [T7, T8]) {
    await k.switchTo(sh, LABEL[t]);
    let c = await db.collection('counters').findOne({ institution: t, name: 'Iso ritual counter' }) ?? await db.collection('counters').findOne({ institutionId: t, name: 'Iso ritual counter' });
    if (!c) { const r = await k.api(sh, '/v1/counters/create', { name: 'Iso ritual counter' }); if (r.status < 300) c = r.j.counter; check(`S4 a counter is registered at ${LABEL[t]}`, r.status < 300, r.text); }
    counters[t] = c?.id;
    const cashier = t === T7 ? P.c7[0] : P.c8[0];
    const has = ((await db.collection('staff_accounts').findOne({ id: cashier }))?.assignments ?? []).some(a => !a.revoked && a.institution === t && a.role === 'cashier');
    if (!has && counters[t]) await k.grant(eo[t], cashier, ['cashier'], counters[t]);
    check(`S4b the cashier at ${LABEL[t]} holds the cashier job at the counter`, ((await db.collection('staff_accounts').findOne({ id: cashier }))?.assignments ?? []).some(a => !a.revoked && a.institution === t && a.role === 'cashier'), counters[t]);
  }
  // 5. one seva per temple, priced and approved
  const sevas = {};
  for (const t of [T7, T8]) {
    await k.switchTo(sh, LABEL[t]);
    const name = 'Iso Abhisheka ' + (t === T7 ? 'Seven' : 'Eight');
    let item = await db.collection('ticketing_items').findOne({ institution: t, name });
    if (!item) { item = must(await k.api(sh, '/v1/ticketing/items', { name, kind: 'seva' }), 'item').item; }
    if (item.review?.status !== 'approved') {
      let tf = (await db.collection('ticketing_tariffs').findOne({ itemId: item.id }))?.id;
      if (!tf) tf = must(await k.api(sh, '/v1/ticketing/tariffs', { item: item.id, amount: t === T7 ? '400' : '600', effectiveOn: today, reason: 'Opening price (disposable scenario)' }), 'tariff').tariff.id;
      if (!(await db.collection('ticketing_tariffs').findOne({ id: tf, approval: { $exists: true } }))) must(await k.api(eo[t], '/v1/ticketing/tariffs/approve', { tariff: tf, reason: 'Amount and date checked' }), 'tariff approve');
      let cur = await db.collection('ticketing_items').findOne({ id: item.id });
      if (cur.review?.status !== 'submitted') { must(await k.api(eo[t], '/v1/catalogue/offerings/submit', { item: item.id, reason: 'Price approved; please review the offering' }), 'submit'); cur = await db.collection('ticketing_items').findOne({ id: item.id }); }
      must(await k.api(dc, '/v1/catalogue/offerings/review', { item: item.id, decision: 'approve', submission: cur.review.submission, reason: 'Checked; approved for the disposable temple' }), 'review');
    }
    item = await db.collection('ticketing_items').findOne({ id: item.id }); sevas[t] = item.id;
    check(`S5 ${name} is an approved seva with a price at ${LABEL[t]}`, item?.review?.status === 'approved', JSON.stringify(item?.review));
  }
  writeFileSync(OUT8 + 'evidence/setup14-state.json', JSON.stringify({ at: new Date().toISOString(), counters, sevas }, null, 1));
} catch (e) { check('ERR setup crashed', false, e.stack); }
writeFileSync(OUT8 + 'evidence/setup14-report.json', JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close(); setTimeout(() => process.exit(0), 500);

// Red Team Phase 10, set-up for journey 8 (browser, DISPOSABLE temples Iso Seven and Iso Eight, after phase4/setup15): Cleanliness and sanitation is opened at BOTH temples through the real chain (the shared employee,
// who holds the Sanitation administrator job at both, asks; the Executive Officer approves; the District Commissioner approves). Idempotent. Removed by discard-disposable.mjs --phase4.
import { MongoClient } from 'mongodb';
import { launch, signIn, dcPassword, wait, kit14, T7, T8, LABEL, P } from '../phase8/lib14.mjs';
import { mkCheck, results, errs } from '../phase8/lib8.mjs';
import { OUT10 } from './lib10.mjs';
import { writeFileSync } from 'node:fs';
const check = mkCheck('p10s19'); const posts = [];
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const k = kit14(b, errs, posts);
const seatsOf = async t => ((await db.collection('staff_accounts').findOne({ id: P.sh[0] }))?.assignments ?? []).filter(a => !a.revoked && a.institution === t).map(a => a.role);
try {
  const dc = await k.mk(); await signIn(dc, 'syn-girish-bhat', dcPassword);
  const eo = { [T7]: await k.login('eo7'), [T8]: await k.login('eo8') };
  // 1. the shared employee holds the Sanitation administrator job at both temples (the EO grants it)
  for (const t of [T7, T8]) {
    if (!(await seatsOf(t)).includes('sanitation-administrator')) await k.grant(eo[t], P.sh[0], ['sanitation-administrator']);
    check(`S1 the shared employee is Sanitation administrator at ${LABEL[t]}`, (await seatsOf(t)).includes('sanitation-administrator'), JSON.stringify(await seatsOf(t)));
  }
  // 2. the module is requested by the administrator and approved through the chain at both temples
  const sh = await k.login('sh');
  const isOpen = async t => { await k.go(eo[t], '/temple/modules'); const tx = await eo[t].evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); const m = tx.match(/Cleanliness and sanitation.{0,220}/i); return !!m && /\bOpen\b/.test(m[0]) && !/not open|Closed/i.test(m[0].slice(0, 80)); };
  for (const t of [T7, T8]) {
    if (!(await isOpen(t))) {
      await k.switchTo(sh, LABEL[t]); await k.go(sh, '/temple/modules');
      if (await sh.$('[data-ma-ask=sanitation] form')) {
        await sh.evaluate(() => document.querySelector('[data-ma-ask=sanitation] summary')?.click());
        await k.fill(sh, '[data-ma-ask=sanitation] form [name=reason]', 'Disposable two-temple Cleanliness scenario: open the module.').catch(() => {});
        await k.click(sh, '[data-ma-ask=sanitation] button[type=submit]');
      }
      await k.go(eo[t], '/temple/modules');
      const f = await eo[t].$('form[data-form=module-request-eo-approve]');
      if (f) { await eo[t].evaluate(el => { const n = el.querySelector('[name=note]'); if (n) { n.value = 'Forwarded (synthetic).'; n.dispatchEvent(new Event('input', { bubbles: true })); } el.querySelector('button[type=submit],button').click(); }, f); await wait(2500); }
      await k.go(dc, '/ministry/modules');
      const di = await dc.evaluate(() => [...document.querySelectorAll('form[data-form=module-request-approve]')].findIndex(f => /Iso (Seven|Eight)/.test(f.closest('li,tr,section,article')?.innerText ?? '') && /sanitation|cleanliness/i.test(f.closest('li,tr,section,article')?.innerText ?? '')));
      if (di >= 0) { await dc.evaluate(i => { const f = [...document.querySelectorAll('form[data-form=module-request-approve]')][i]; const n = f.querySelector('[name=note]'); if (n) { n.value = 'Approved for the disposable scenario.'; n.dispatchEvent(new Event('input', { bubbles: true })); } f.querySelector('button[type=submit],button').click(); }, di); await wait(3000); }
    }
    check(`S2 Cleanliness and sanitation is open at ${LABEL[t]}`, await isOpen(t));
  }
} catch (e) { check('setup crashed: ' + String(e).slice(0, 300), false); }
writeFileSync(OUT10 + 'evidence/setup19-report.json', JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 20) }, null, 1));
console.log(results.filter(x => !x.ok).map(x => 'FAIL ' + x.name).join('\n')); console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close(); setTimeout(() => process.exit(0), 500);

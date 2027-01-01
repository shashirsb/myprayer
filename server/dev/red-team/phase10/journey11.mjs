// Red Team Phase 10, journey 11 (browser, DISPOSABLE temple Iso Eight, after setup19): J01, the approval path for the Cleanliness and sanitation module with a sent-back and a declined request.
// The shared employee (Sanitation administrator) asks to close the module; the Executive Officer sends it back with a reason; the administrator asks again; the EO forwards; the District Commissioner declines with a reason;
// the administrator asks a third time; the EO forwards, the DC approves and the module is closed (its pages stop working); the same chain then opens it again. What is checked: each reason is shown to the person who has to fix it,
// nobody can skip a stage, the history keeps every request with its decision and reason, and the module is in the state the last decision says. The module is left open.
import { MongoClient } from 'mongodb';
import { launch, wait, kit14, T8, LABEL, signIn, dcPassword } from '../phase8/lib14.mjs';
import { mkCheck, results, errs } from '../phase8/lib8.mjs';
import { finish10, shot } from './lib10.mjs';
const check = mkCheck('p10j11'); const posts = [];
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const k = kit14(b, errs, posts);
const txt = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const ask = async (sh, to, reason) => {
  await k.switchTo(sh, LABEL[T8]); await k.go(sh, '/temple/modules');
  await sh.evaluate(() => document.querySelector('[data-ma-ask=sanitation] summary')?.click());
  await k.fill(sh, '[data-ma-ask=sanitation] form [name=reason]', reason);
  return (await k.click(sh, '[data-ma-ask=sanitation] button[type=submit]'))[0]; };
const isOpen = async () => { const d = await db.collection('hospitality_module_settings').findOne({ institution: T8, module: 'sanitation' }) ?? await db.collection('hospitality_module_settings').findOne({ templeId: T8, module: 'sanitation' }); return (d?.state ?? d?.status) === 'active'; };
const eoDecide = async (eo, outcome, note) => {
  await k.go(eo, '/temple/modules'); const form = outcome === 'approve' ? 'module-request-eo-approve' : 'module-request-eo-back';
  if (outcome !== 'approve') await eo.evaluate(() => document.querySelectorAll('details.decide-back').forEach(d => { d.open = true; }));
  const has = await eo.evaluate((f, note) => { const el = [...document.querySelectorAll(`form[data-form=${f}]`)].find(x => /anitation/i.test(x.closest('section,li,tr,article')?.innerText ?? '')) ?? document.querySelector(`form[data-form=${f}]`); if (!el) return false; const n = el.querySelector('[name=note]'); n.value = note; n.dispatchEvent(new Event('input', { bubbles: true })); el.dataset.pick = '1'; return true; }, form, note);
  if (!has) return null; return (await k.click(eo, `form[data-form=${form}][data-pick="1"] button[type=submit], form[data-form=${form}] button[type=submit]`))[0]; };
const dcDecide = async (dc, outcome, note) => {
  await k.go(dc, '/ministry/modules'); const form = outcome === 'approve' ? 'module-request-approve' : 'module-request-decline';
  await dc.evaluate(() => document.querySelectorAll('details.decide-back').forEach(d => { d.open = true; }));
  const idx = await dc.evaluate((f, note) => { const fs = [...document.querySelectorAll(`form[data-form=${f}]`)]; const i = fs.findIndex(x => /Iso Eight/.test(x.closest('li,tr,section,article')?.innerText ?? '') && /sanitation|cleanliness/i.test(x.closest('li,tr,section,article')?.innerText ?? '')); if (i < 0) return -1; const n = fs[i].querySelector('[name=note]'); if (n) { n.value = note; n.dispatchEvent(new Event('input', { bubbles: true })); } fs[i].dataset.pick = '1'; return i; }, form, note);
  if (idx < 0) return null; return (await k.click(dc, `form[data-form=${form}][data-pick="1"] button[type=submit]`))[0]; };
try {
  const dc = await k.mk(); await signIn(dc, 'syn-girish-bhat', dcPassword);
  const eo = await k.login('eo8'); const sh = await k.login('sh'); await k.switchTo(sh, LABEL[T8]);
  // a request left pending by an earlier run is declined first so the journey starts from a clean state
  await k.go(dc, '/ministry/modules'); while (await dc.$('form[data-form=module-request-decline]')) { const left = await dcDecide(dc, 'decline', 'Cleared before the journey starts (synthetic).'); if (!left) break; }
  check('A0 the module is open at Iso Eight to start with', await isOpen());
  // 1. asked, sent back by the EO
  const r1 = await ask(sh, 'close', 'Closing for the festival week (synthetic scenario, first attempt).'); check('A1 the administrator asks to close the module', r1?.status < 300, JSON.stringify(r1).slice(0, 200));
  await k.go(eo, '/temple/modules'); check('A2 the EO sees the request waiting for them', /Waiting for you/.test(await txt(eo))); await shot(eo, 'p10j11-A2-eo-waiting');
  const back = await eoDecide(eo, 'back', 'Please say which days and who covers the cleaning (synthetic).'); check('A3 the EO sends it back with a reason', back?.status < 300, JSON.stringify(back).slice(0, 200));
  await k.switchTo(sh, LABEL[T8]); await k.go(sh, '/temple/modules'); const t1 = await txt(sh); check('A4 the administrator sees the EO\'s reason and the module is still open', /The EO sent it back/.test(t1) && /which days and who covers/.test(t1) && await isOpen(), t1.slice(0, 200)); await shot(sh, 'p10j11-A4-sent-back');
  // 2. asked again, forwarded, declined by the DC
  const r2 = await ask(sh, 'close', 'Closing 3 to 9 March for the festival week; the contractor covers the grounds (synthetic, second attempt).'); check('B1 the administrator asks again with the details', r2?.status < 300, JSON.stringify(r2).slice(0, 200));
  const fw = await eoDecide(eo, 'approve', 'Checked. Please close it.'); check('B2 the EO approves and sends it to the District Commissioner', fw?.status < 300, JSON.stringify(fw).slice(0, 200));
  check('B3 the module is still open while the request is with the DC (nobody can skip a stage)', await isOpen());
  const dn = await dcDecide(dc, 'decline', 'Festival week needs cleaning at full strength; do not close (synthetic).'); check('B4 the District Commissioner declines with a reason', dn?.status < 300, JSON.stringify(dn).slice(0, 200)); await shot(dc, 'p10j11-B4-dc-declined');
  await k.switchTo(sh, LABEL[T8]); await k.go(sh, '/temple/modules'); const t2 = await txt(sh); check('B5 the temple sees the DC\'s reason and the module is still open', /District Commissioner declined/.test(t2) && /full strength/.test(t2) && await isOpen(), t2.slice(0, 220));
  // 3. asked a third time and approved: the module closes
  const r3 = await ask(sh, 'close', 'Closing after the festival: the contract crew takes over from April (synthetic, third attempt).'); check('C1 the administrator asks a third time', r3?.status < 300, JSON.stringify(r3).slice(0, 200));
  check('C2 the EO forwards it', (await eoDecide(eo, 'approve', 'Checked after the festival plan.'))?.status < 300);
  const ok = await dcDecide(dc, 'approve', 'Approved to close after the festival (synthetic).'); check('C3 the District Commissioner approves', ok?.status < 300, JSON.stringify(ok).slice(0, 200));
  await k.switchTo(sh, LABEL[T8]); await k.go(sh, '/temple/modules'); const closedNow = !(await sh.$('[data-ma-ask=sanitation] form[data-form=module-close-request]'));
  check('C4 the module is closed (the ask control now offers to open it)', closedNow && !!(await sh.$('[data-ma-ask=sanitation] form[data-form=module-open-request]')));
  await k.go(sh, '/temple/sanitation'); check('C5 the cleaning pages are not available while the module is closed', /Not found|not open|closed|no longer/i.test(await txt(sh)) || sh.url().includes('/modules'), (await txt(sh)).slice(0, 120));
  // 4. the same chain opens it again
  const o1 = await ask(sh, 'open', 'Festival week is over: open the module again (synthetic).'); check('D1 the administrator asks to open it again', o1?.status < 300, JSON.stringify(o1).slice(0, 200));
  check('D2 the EO forwards it', (await eoDecide(eo, 'approve', 'Checked. Please open it again.'))?.status < 300);
  check('D3 the District Commissioner approves', (await dcDecide(dc, 'approve', 'Approved to open again (synthetic).'))?.status < 300);
  check('D4 the module is open again and the cleaning pages work', await isOpen()); await k.go(sh, '/temple/sanitation'); check('D5 the Today page loads', /Cleanliness and sanitation/.test(await txt(sh)));
  // 5. history
  const colls = (await db.listCollections().toArray()).map(c => c.name).filter(n => /module.*request/i.test(n)); const reqs = colls.length ? await db.collection(colls[0]).find({ institution: T8, module: 'sanitation' }).toArray() : [];
  const byEo = reqs.filter(x => x.status === 'declined' && x.declined?.eo).length, byDc = reqs.filter(x => x.status === 'declined' && x.declined && !x.declined.eo).length;
  const changes = (await db.collection('hospitality_module_changes').find({ module: 'sanitation' }).toArray()).filter(x => JSON.stringify(x).includes(T8) && /approved/.test(String(x.status ?? x.state)));
  check('E1 the history keeps every request with its outcome: sent back by the EO, declined by the District Commissioner, and the approved changes (open, close, open again)', byEo >= 1 && byDc >= 1 && changes.length >= 3, JSON.stringify({ colls, byEo, byDc, approvedChanges: changes.length, statuses: reqs.map(x => x.status) }));
  const withNotes = reqs.filter(x => x.declined?.note || x.eoNote || x.decision?.note || x.note).length; check('E2 each decision keeps its reason', withNotes >= 3, JSON.stringify(reqs.map(x => Object.keys(x).filter(y => /note|declin|decision|eo/i.test(y)))).slice(0, 300));
} catch (e) { check('journey crashed: ' + String(e).slice(0, 400), false); }
await client.close(); await finish10(b, 'journey11');

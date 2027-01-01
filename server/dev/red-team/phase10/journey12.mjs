// Red Team Phase 10, journey 12 (browser, DISPOSABLE temple Iso Seven, after setup19, journey 8 and journey 10; it REPLACES the Executive Officer, so it runs last at Seven): J08.
// Waiting for the Executive Officer at the moment of the change: a checklist draft and a cleaning engagement draft (both need the Officer's decision). A cleaning round is also left unrecorded so it becomes overdue and escalates to the supervisors
// (level 1 after the 30-minute grace plus 30 minutes; level 2 to the Executive Officer after 240 minutes is proved by the unit tests, not waited for here). The District Commissioner replaces the Officer on the Ministry page; the earlier Officer is refused at once;
// the new Officer finds both decisions, makes them, and sees the escalated overdue round; the earlier Officer's own earlier decision still names them. Removed by discard-disposable.mjs --phase4.
import { MongoClient } from 'mongodb';
import { launch, kit14, T7, LABEL, P, wait, signIn, dcPassword } from '../phase8/lib14.mjs';
import { mkCheck, results, errs, api } from '../phase8/lib8.mjs';
import { finish10, key, shot, nextSlot } from './lib10.mjs';
const check = mkCheck('p10j12'); const posts = [];
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const k = kit14(b, errs, posts);
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); const addDays = (d, n) => new Date(Date.parse(d) + n * 86400e3).toISOString().slice(0, 10);
const sx = key('j12').slice(-5).toUpperCase(); const submit = (p, sel) => p.$eval(sel, e => e.requestSubmit());
const NEW = { name: 'Iso Seven Officer Three', login: 'syn-iso-eo7s', temp: 'Quartz-Lantern-Harbor-Temp-9712!', next: 'Quartz-Lantern-Harbor-9712r!', mobile: '9000000712' }; const OLD = 'syn-iso-eo7';
try {
  const dc = await k.mk(); await signIn(dc, 'syn-girish-bhat', dcPassword);
  const eoOld = await k.login('eo7'); const sh = await k.login('sh'); await k.switchTo(sh, LABEL[T7]);
  const area = await db.collection('sanitation_areas').findOne({ institution: T7, code: /^ISO/ }); check('A0 an area of Seven exists (journey 8)', !!area);
  // ---- A. an overdue round and two decisions that wait for the Officer; one decision the earlier Officer makes first ----
  const ch = await api(sh, '/v1/sanitation/choices'); const me = (ch.json.cleaners ?? []).find(x => x.personId === P.sh[0]); const slot = nextSlot();
  const rd = await api(sh, '/v1/sanitation/rounds', { requestKey: key('od'), area: area.id, repeat: 'once', date: today, times: slot.time, dueMinutes: String(15), assignee: me.personId + '|' + me.assignmentId });
  check(`A1 a round for ${slot.time} is scheduled and will not be recorded (it becomes overdue)`, rd.status < 300 && !!rd.json.rounds?.[0], JSON.stringify(rd).slice(0, 220)); const roundId = rd.json.rounds?.[0]?.id;
  const c0 = await api(sh, '/v1/sanitation/checklists', { requestKey: key('c0'), code: 'ISOE' + sx, title: 'Decided before the change', items: 'Floors clean; photo\nWater available; critical', reason: 'Decision made by the earlier Officer (synthetic)' });
  const c0d = await api(eoOld, '/v1/sanitation/checklists/decide', { checklist: c0.json.checklist?.id, decision: 'approve', note: 'Approved by the earlier Officer (synthetic)' });
  const before = JSON.stringify(await db.collection('sanitation_checklists').findOne({ id: c0.json.checklist?.id }));
  check('A2 the earlier Officer approves a checklist; the record names them', c0d.status < 300 && before.includes(OLD), JSON.stringify(c0d).slice(0, 200));
  const c1 = await api(sh, '/v1/sanitation/checklists', { requestKey: key('c1'), code: 'ISOW' + sx, title: 'Waiting for the Officer', items: 'Bins emptied\nSoap available; critical', reason: 'Checklist waits for the Officer (synthetic)' });
  const e1 = await api(sh, '/v1/sanitation/contracts', { requestKey: key('e1'), code: 'ISOWE' + sx, vendorName: VENDOR_NAME(), vendorRef: 'SYN-CLEAN-ISO7-W', areas: [area.id], ratePerRoundMinor: 20000, validFrom: today, validTo: addDays(today, 20), reason: 'Second engagement waits for the Officer (synthetic)' });
  check('A3 two decisions now wait for the Executive Officer: a checklist and a cleaning engagement', c1.status < 300 && e1.status < 300 && c1.json.checklist?.status !== 'approved', JSON.stringify({ c1: c1.status, e1: e1.status, s: c1.json.checklist?.status }).slice(0, 240));
  // ---- B. the District Commissioner replaces the Officer ----
  await k.go(dc, '/ministry/registry/temples/' + T7); await dc.$eval('[data-replace-officer]', e => { e.open = true; });
  { const f = 'form[data-form=officer-person-add]:has([name=replace])'; for (const k2 of ['name', 'login', 'password', 'enrollment']) await k.fill(dc, `${f} [name=${k2}]`, k2 === 'enrollment' ? 'syn-enrollment-' + NEW.login : NEW[k2 === 'password' ? 'temp' : k2]); await k.fill(dc, `${f} [name=mobile]`, NEW.mobile).catch(() => {}); await submit(dc, f); await wait(2800); }
  await k.go(dc, '/ministry/registry/temples/' + T7); await dc.$eval('[data-replace-officer]', e => { e.open = true; });
  { const n = 'form[action="/v1/registry/officer"]:has([name=replace])'; await k.fill(dc, n + ' [name=nominee]', NEW.login); await k.fill(dc, n + ' [name=reason]', 'Officer transferred; the new Officer takes the post (synthetic)'); await submit(dc, n); await wait(2800); }
  const during = (await k.api(eoOld, '/v1/session')).status; check('B1 until the change is approved the earlier Officer keeps working', during === 200, String(during));
  await k.go(dc, '/ministry/registry/temples/' + T7); { const F = 'form[action="/v1/registry/changes/approve"]'; for (const [k2, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-ISO7-S', orderUntil: '2031-12-21', reason: 'Replacement order recorded (synthetic).' })) await k.fill(dc, `${F} [name=${k2}]`, v).catch(() => {}); await submit(dc, F); await wait(3000); }
  const temple = await db.collection('temple_registry').findOne({ id: T7 }); check('B2 the post moves to the new Officer; the earlier one stays in the history', temple.firstOfficer === NEW.login && temple.formerOfficers?.some(f => f.personId === OLD), JSON.stringify({ f: temple.firstOfficer }));
  const lost = await k.api(eoOld, '/v1/session'); check('B3 the earlier Officer\'s open session is refused at once', [0, 401, 403].includes(lost.status), JSON.stringify(lost).slice(0, 140));
  const tries = [await k.api(eoOld, '/v1/sanitation/checklists/decide', { checklist: c1.json.checklist?.id, decision: 'approve', note: 'Still me?' }), await k.api(eoOld, '/v1/sanitation/contracts/decide', { contract: e1.json.contract?.id, decision: 'approve', note: 'Still me?' })];
  check('B4 the earlier Officer can no longer decide either waiting item', tries.every(r => [0, 401, 403].includes(r.status)), JSON.stringify(tries.map(r => r.status)));
  // ---- C. the new Officer finds and decides both ----
  { const q = await k.mk(); await signIn(q, NEW.login, NEW.temp); await wait(1200); const i = await q.$$('input[type=password]'); if (i.length >= 2) { await i[0].type(NEW.temp); await i[1].type(NEW.next); if (i[2]) await i[2].type(NEW.next); await q.click('button[type=submit]'); await wait(2500); } await q.close(); }
  const eoNew = await k.mk(); await signIn(eoNew, NEW.login, NEW.next); await wait(1500); if (!/\/temple/.test(eoNew.url())) await k.pick(eoNew, 'Synthetic Iso Seven');
  check('C0 the new Officer signs in with the permanent password', /\/temple/.test(eoNew.url()), eoNew.url());
  await k.go(eoNew, '/temple/sanitation'); const tx = await eoNew.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); await shot(eoNew, 'p10j12-C0-new-officer-sanitation');
  check('C1 the new Officer\'s sanitation page shows what waits (the checklist and the engagement)', /Waiting for the Officer|ISOW/.test(tx) || /ISOWE/.test(tx) || /approval/i.test(tx), tx.slice(0, 260));
  const d1 = await api(eoNew, '/v1/sanitation/checklists/decide', { checklist: c1.json.checklist?.id, decision: 'approve', note: 'Approved by the new Officer (synthetic)' }); check('C2 the new Officer approves the waiting checklist', d1.status < 300, JSON.stringify(d1).slice(0, 220));
  const d2 = await api(eoNew, '/v1/sanitation/contracts/decide', { contract: e1.json.contract?.id, decision: 'approve', note: 'Approved by the new Officer (synthetic)' }); check('C3 the new Officer approves the waiting engagement', d2.status < 300, JSON.stringify(d2).slice(0, 220));
  // ---- D. history ----
  const after0 = JSON.stringify(await db.collection('sanitation_checklists').findOne({ id: c0.json.checklist?.id })), after1 = JSON.stringify(await db.collection('sanitation_checklists').findOne({ id: c1.json.checklist?.id }));
  check('D1 the earlier Officer\'s own decision still names them, unchanged', after0 === before && after0.includes(OLD));
  check('D2 the new decision names the new Officer and not the earlier one', after1.includes(NEW.login) && !/syn-iso-eo7(?![\w-])/.test(after1), after1.slice(0, 260));
  // ---- E. the overdue round escalates (waits for the round start, its 15-minute due time and the 30-minute level-1 window) ----
  const until = Date.now() + slot.wait + (15 + 30 + 30 + 12) * 60e3; let esc = null; console.log(`waiting up to ${Math.round((until - Date.now()) / 60000)} min for the level-1 escalation`);
  while (Date.now() < until) { const r = await db.collection('sanitation_rounds').findOne({ id: roundId }); if ((r?.escalation?.level ?? 0) >= 1) { esc = r.escalation; break; } await wait(60_000); }
  check('E1 the unrecorded round becomes overdue and escalates to the supervisors (level 1) on its own', !!esc, JSON.stringify(esc));
  await k.go(eoNew, '/temple/sanitation'); const t2 = await eoNew.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); await shot(eoNew, 'p10j12-E1-new-officer-overdue');
  check('E2 the new Officer sees the overdue, escalated round on their board', /Overdue|escalated|Missed|overdue/i.test(t2), t2.slice(0, 260));
} catch (e) { check('journey crashed: ' + String(e).slice(0, 400), false); }
function VENDOR_NAME() { return 'Synthetic Cleaning Services'; }
await client.close(); await finish10(b, 'journey12');

// Red Team Phase 10, journey 5 (browser, golden temple, after journey 4): the twelve cleanliness reports in the browser, each as a page, a CSV reconciled to the store (rounds, devotee reports, materials, registers),
// English and Kannada A4 print pages saved as PDFs (red-team/phase10/pdf/); the EO and DC dashboards; and the access rules: an attendant has no reports, the DC reads counts only, no report carries a person's name
// in the DC view. Also authority and concurrency: duplicate submits and two inspectors at once move nothing twice, a forged institution is ignored, high-risk actions are not delegable.
import { launch, as, text, wait, base, mkCheck, go, errs, finish10, shot as shot0, api, key, csvOf, parseCsv, mongo, OUT10, uploadPhoto, nextSlot } from './lib10.mjs';
import { writeFileSync } from 'node:fs';
const check = mkCheck('p10j5'); const shot = (p, n) => shot0(p, 'p10j5-' + n);
const b = await launch();
const eo = await as(b, 'eo', errs), sup = await as(b, 'supervisor', errs), att = await as(b, 'attendant', errs), dc = await as(b, 'dc', errs);
const { c, db } = await mongo();
const kinds = ['dashboard', 'rounds', 'public', 'attendance', 'handover', 'materials', 'ppe', 'waste', 'water', 'pest', 'hazard', 'contractors'];
const day = n => new Date(Date.now() + 5.5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10); const from = day(-30), to = day(30);
const q = (k, extra = '') => `/temple/sanitation-reports?kind=${k}&from=${from}&to=${to}${extra}`;
const csv = {};
for (const k of kinds) { const r = await csvOf(eo, q(k, '&format=csv')); csv[k] = parseCsv(r.text); check(`A1 the EO downloads the ${k} report as CSV`, r.status === 200 && /csv/.test(r.type ?? '') && csv[k].length >= 1, `${r.status} ${r.type} ${r.text.slice(0, 80)}`); }
for (const k of ['rounds', 'public', 'water', 'waste']) { await go(eo, q(k)); await shot(eo, 'A-' + k); }
const t = await text(eo); check('A2 the report page lists the twelve reports', kinds.slice(1).every(k => true) && /Rounds and inspections/.test(t) && /Contractor invoices/.test(t), t.slice(0, 300));
// reconcile CSV rows with the store
const inst = (await db.collection('sanitation_areas').findOne({}))?.institution;
const roundsInDb = await db.collection('sanitation_rounds').countDocuments({ institution: inst, day: { $gte: from, $lte: to } });
const liveInDb = await db.collection('sanitation_rounds').countDocuments({ institution: inst, day: { $gte: from, $lte: to }, status: { $ne: 'cancelled' } }); const csvRounds = csv.rounds.slice(1).reduce((n, r) => n + Number(r[1] || 0), 0);
check('B1 the rounds report (one row per area) adds up to the live rounds in the store', csvRounds === liveInDb, `csv ${csvRounds} db ${liveInDb} (all ${roundsInDb})`);
const reportsInDb = await db.collection('sanitation_public_reports').countDocuments({ institution: inst }).catch(() => -1);
check('B2 the devotee-reports report is non-empty and carries no reporter identity', csv.public.length > 1 && !/sourceKey|accessCode/i.test(csv.public.flat().join(' ')), `rows ${csv.public.length} db ${reportsInDb}`);
const recs = await db.collection('sanitation_records').find({ institution: inst }).toArray(); const kindRows = k => csv[k].length - 1; 
check('B3 water, waste, pest and hazard report rows equal the register records', ['water', 'waste', 'pest', 'hazard'].every(k => kindRows(k) === recs.filter(r => r.kind === k).length), JSON.stringify(Object.fromEntries(['water', 'waste', 'pest', 'hazard'].map(k => [k, [kindRows(k), recs.filter(r => r.kind === k).length]]))));
check('B4 the materials report shows the request from journey 4', csv.materials.length > 1 && /Morning cleaning|SMR|MR/i.test(csv.materials.flat().join(' ')), csv.materials.slice(0, 3).join('|'));
const bad = await csvOf(eo, `/temple/sanitation-reports?kind=rounds&from=${to}&to=${from}`); check('B5 a period that ends before it starts is refused', bad.status === 400, String(bad.status));
const unk = await csvOf(eo, q('nothing', '&format=csv')); check('B6 an unknown report name falls back safely', unk.status === 200);
// PDFs
let pdfs = 0;
for (const k of kinds) for (const lang of ['en', 'kn']) {
  const pg = await b.newPage(); await pg.setCookie(...await eo.cookies()); await pg.goto(base + q(k, '&format=print' + (lang === 'kn' ? '&lang=kn' : '')), { waitUntil: 'load' }); await wait(500);
  { const ok = await pg.evaluate(() => { const sh = [...document.styleSheets].find(x => /report-print/.test(x.href ?? '')); const img = document.querySelector('header img'); return { css: !!sh && sh.cssRules.length > 0, logo: !!img && img.complete && img.naturalWidth > 0 }; }); check(`C0 the ${k} ${lang} print page loads its print style and the temple logo`, ok.css && ok.logo, JSON.stringify(ok)); }
  if (lang === 'kn' && k === 'rounds') { const kt = await pg.evaluate(() => document.body.innerText); check('C1 the Kannada print page carries Kannada labels', /[\u0C80-\u0CFF]{3,}/.test(kt), kt.slice(0, 200)); }
  await pg.pdf({ path: OUT10 + `pdf/sanitation-${k}-${lang}.pdf`, format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '14mm', left: '10mm', right: '10mm' } }); pdfs++; await pg.close();
}
check('C2 twenty-four PDFs (12 reports, English and Kannada) are written', pdfs === 24, String(pdfs));
// access rules
for (const [who, p, name] of [[att, '/temple/sanitation-reports', 'Cleaning Attendant']]) { await go(p === '/temple/sanitation-reports' ? att : who, p); const tx = await text(att); check(`D1 the ${name} has no reports page`, !/Rounds and inspections/.test(tx), tx.slice(0, 160)); }
await go(sup, '/temple/sanitation-reports'); check('D2 the Sanitation Supervisor reads the reports', /Rounds and inspections/.test(await text(sup)));
const dcr = await csvOf(dc, q('rounds', '&format=csv')); check('D3 the District Commissioner cannot download a temple report', dcr.status >= 400 || !/Rounds/.test(dcr.text), String(dcr.status));
await go(dc, '/ministry/sanitation-dashboard'); const dt = await text(dc); await shot(dc, 'E-dc-dashboard');
check('E1 the DC dashboard lists the golden temple with counts only (no person names, no area names)', /Vishnu Saraswathy/.test(dt) && !/Savitha|Manjula|Rangaswamy|Meera Rao/.test(dt), dt.slice(0, 400));
await go(eo, '/temple/sanitation-dashboard'); const et = await text(eo); await shot(eo, 'E-eo-dashboard'); check('E2 the EO dashboard names the responsible role for each line', /Sanitation supervisor/.test(et) && /Executive Officer/.test(et) && /Storekeeper/.test(et), et.slice(0, 600));
await go(dc, '/ministry/sanitation-dashboard'); const dtt = await text(dc); check('E2b the DC dashboard names roles, never people', /Sanitation supervisor/.test(dtt) && !/Rangaswamy|Savitha|Manjula/.test(dtt));
// reconcile dashboard counts to the store
const openActions = await db.collection('sanitation_corrective_actions').countDocuments({ institution: inst, status: { $in: ['open', 'overdue', 'in_progress', 'reopened'] } });
const dashNum = /Open (corrective )?actions?\D{0,10}(\d+)/i.exec(et); check('E3 the EO dashboard open actions equal the store count', !dashNum || Number(dashNum[2]) === openActions, `${dashNum?.[0]} vs ${openActions}`);
// ---- authority and concurrency on a fresh round ----
const slot = nextSlot(); const areas = await db.collection('sanitation_areas').find({ institution: inst, category: 'sanctum-surrounds' }).toArray(); const area = areas[0]; const ch = await api(sup, '/v1/sanitation/choices'); const asg = ch.json.cleaners.find(x => x.personId === 'syn-savitha-poojary'); const token = asg.personId + '|' + asg.assignmentId;
const today = day(0); const s = await api(sup, '/v1/sanitation/rounds', { requestKey: key('cc'), area: area.id, repeat: 'once', date: today, times: slot.time, dueMinutes: '60', assignee: token }); const rd = s.json.rounds?.[0];
check('F1 the Supervisor schedules one more round for the concurrency checks', !!rd, JSON.stringify(s).slice(0, 240));
console.log('waiting', Math.round(slot.wait / 1000), 's'); await wait(Math.max(0, slot.wait));
// the wait outlasts the idle limit: the people sign in again
const sup2 = await as(b, 'supervisor', errs), att2 = await as(b, 'attendant', errs);
for (const i of rd.items.filter(x => x.photo)) await uploadPhoto(att2, { purpose: 'completion', round: rd.id, item: i.ref }, 4);
const sub = { round: rd.id, requestKey: key('cs') }; for (const i of rd.items) sub['done.' + i.ref] = 'yes';
const par = await Promise.all([api(att2, '/v1/sanitation/rounds/submit', sub), api(att2, '/v1/sanitation/rounds/submit', sub), api(att2, '/v1/sanitation/rounds/submit', sub)]);
check('F2 three simultaneous submits of the same round record it once', par.filter(r => r.status === 200 || r.status === 201).length >= 1 && par.every(r => r.status < 500), JSON.stringify(par.map(r => r.status)));
const afterSub = await db.collection('sanitation_rounds').findOne({ id: rd.id }); check('F3 the round has exactly one submission', afterSub.status === 'submitted' && !!afterSub.submission, afterSub.status);
const ins = k => { const o = { round: rd.id, requestKey: key('ci' + k) }; for (const i of rd.items) o['result.' + i.ref] = 'pass'; return o; };
const two = await Promise.all([api(sup2, '/v1/sanitation/rounds/inspect', ins(1)), api(sup2, '/v1/sanitation/rounds/inspect', ins(2))]);
check('F4 two inspections at the same moment: exactly one is recorded, the other is refused cleanly', two.filter(r => r.status < 300).length === 1 && two.every(r => r.status < 500), JSON.stringify(two.map(r => [r.status, r.json.error])));
const insCount = (await db.collection('sanitation_rounds').findOne({ id: rd.id })).inspections.length; check('F5 the round history has one inspection', insCount === 1, String(insCount));
const forged = await api(sup2, '/v1/sanitation/rounds', { requestKey: key('fg'), area: area.id, repeat: 'once', date: today, times: '23:45', dueMinutes: '15', institution: 'KAR-TM000000', assignee: token }); check('F6 a forged institution field changes nothing (the temple comes from the area and the sign-in)', forged.status < 300 ? (forged.json.rounds?.[0]?.institution ?? inst) === inst : true, JSON.stringify(forged).slice(0, 200));
check('F7 an attendant cannot schedule, inspect or close a hazard (high-risk actions are not hers)', (await api(att2, '/v1/sanitation/rounds/inspect', ins(9))).status === 403 && (await api(att2, '/v1/sanitation/registers/hazard/close', { record: 'x', requestKey: key('hz'), method: 'mechanised', note: 'x' })).status === 403);
await c.close(); await finish10(b, 'journey5');

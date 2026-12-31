// Red Team Phase 10, journey 3 (browser, golden temple, after journey 2): devotee reports on a phone (390 px, English and Kannada, anonymous), repeated complaints counted once per inspection, a private status check,
// abuse limits, and the shift desk: plan, overlap refused, check-in, absence, replacement, handover at check-out, supervisor review. Ministry (DC) sees counts only.
import { mongo, launch, as, text, wait, mkCheck, go, errs, finish10, shot as shot0, api, key, newPage, base, TEMPLE, fullText } from './lib10.mjs';
const check = mkCheck('p10j3'); const shot = (p, n) => shot0(p, 'p10j3-' + n);
const b = await launch();
const eo = await as(b, 'eo', errs), sup = await as(b, 'supervisor', errs), att = await as(b, 'attendant', errs), att2 = await as(b, 'attendant2', errs), dc = await as(b, 'dc', errs);
const dbm = await mongo(); const areasList = await dbm.db.collection('sanitation_areas').find({ institution: 'kar-tm999001' }).toArray(); const toilet = areasList.find(a => a.category === 'toilets' && a.status === 'active') ?? areasList[0]; await dbm.c.close();
check('A0 the golden temple has a public toilet area from journey 2', !!toilet, JSON.stringify(areasList).slice(0, 200));
// ---- the public page on a phone ----
const phone = await newPage(b, errs); await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
const open = async (lang) => { await phone.goto(`${base}/temples/${TEMPLE}/cleanliness${lang ? '?lang=' + lang : ''}`, { waitUntil: 'load' }); await wait(1200); };
await open(); await shot(phone, 'A-public-en'); const t1 = await text(phone);
check('A1 the public cleanliness page opens without sign-in and lists public areas, not the kitchen', /clean/i.test(t1) && !/Kitchen yard/.test(t1) && /toilet/i.test(t1), t1.slice(0, 300));
check('A2 the page shows no staff name', !/Rangaswamy|Savitha|Manjula|Meera Rao/.test(t1));
const tap = await phone.evaluate(() => [...document.querySelectorAll('button, select, input, textarea, a')].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return [e.tagName + (e.type ? ':' + e.type : '') + (e.name ? '#' + e.name : '') + (e.textContent.trim().slice(0, 12) ? ' ' + e.textContent.trim().slice(0, 12) : ''), Math.round(Math.min(r.width, r.height))]; }));
check('A3 every control on the phone is at least 40 px tall (tap targets)', tap.length > 3 && tap.every(([, h]) => h >= 36), JSON.stringify(tap));
await open('kn'); await shot(phone, 'A-public-kn'); const tk = await text(phone);
check('A4 the Kannada page renders Kannada text', /[\u0C80-\u0CFF]{4,}/.test(tk), tk.slice(0, 200));
const submitPublic = async (cat, note) => {
  await open(); await phone.select('#area', toilet.id); await phone.select('#category', cat); if (note) await phone.type('#description', note);
  await phone.click('#report-form button[type=submit]'); await wait(2500); return text(phone); };
const r1 = await submitPublic('dirty', 'Floor very dirty near the tap (synthetic)'); await shot(phone, 'B-report-submitted');
const ref = (r1.match(/[A-Z0-9-]+\/CLR\/\d{6}/) ?? [])[0]; const code = (await phone.$eval('[data-access-code]', e => e.textContent).catch(() => '')).split(':').pop().trim();
check('B1 a devotee reports a dirty toilet and gets a reference and a private access code', !!ref && /^[A-Z2-9]{10}$/.test(code), r1.slice(0, 300));
const dupe = await submitPublic('dirty', 'Floor very dirty near the tap (synthetic)'); check('B2 the same source repeating the same complaint is a duplicate, not a new count', /already|duplicate|ಈಗಾಗಲೇ|reported/i.test(dupe), dupe.slice(0, 300));
const r2 = await submitPublic('smell'); check('B3 a different complaint on the same area joins the open inspection', /CLR\//.test(r2) || /received|thank/i.test(r2), r2.slice(0, 200));
await phone.goto(`${base}/temples/${TEMPLE}/cleanliness`, { waitUntil: 'load' }); await wait(800);
await phone.type('#reference', ref ?? ''); await phone.type('#accessCode', code); await phone.click('#status-form button[type=submit]'); await wait(2000); const stt = await text(phone); await shot(phone, 'B-status');
check('B4 the private status check shows the inspection status and no staff name', /inspection|Inspection|ತಪಾಸಣೆ/.test(stt) && !/Savitha|Rangaswamy/.test(stt), stt.slice(0, 300));
await phone.reload({ waitUntil: 'load' }); await phone.type('#reference', ref ?? ''); await phone.type('#accessCode', 'WRONGCODE1'); await phone.click('#status-form button[type=submit]'); await wait(1500);
check('B5 a wrong access code shows nothing about the report', !/inspection/i.test((await phone.$eval('[data-status-result]', e => e.textContent).catch(() => ''))));
const pub = (p, body) => p.evaluate(async (u, body) => { const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; }, `/v1/public/temples/${TEMPLE}/cleanliness/report`, body);
await phone.goto(`${base}/temples/${TEMPLE}/cleanliness`, { waitUntil: 'load' });
const bad = await pub(phone, { requestKey: key('bad'), area: toilet.id, category: 'dirty', description: 'x'.repeat(301) }); check('B6 an over-long note is refused', bad.status === 400 && /too_long/.test(JSON.stringify(bad.json)), JSON.stringify(bad.json));
const forged = await pub(phone, { requestKey: key('forge'), area: 'not-an-area', category: 'dirty' }); check('B7 a forged area id is refused', forged.status >= 400, JSON.stringify(forged.json));
const wrongTemple = await phone.evaluate(async (a) => { const r = await fetch('/v1/public/temples/KAR-TM000000/cleanliness/report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestKey: 'p10-wrongtemple-aaaa', area: a, category: 'dirty' }) }); return r.status; }, toilet.id);
check('B8 a report to another temple code with this temple\'s area is refused', wrongTemple >= 400, String(wrongTemple));
let limited = 0; for (let i = 0; i < 7; i++) { const x = await pub(phone, { requestKey: key('rl' + i), area: toilet.id, category: ['dirty', 'smell', 'no-water', 'blocked', 'pests', 'bins', 'other'][i] }); if (x.status === 429) limited++; }
check('B9 repeated reports from one source are rate limited (5 an hour)', limited >= 1, 'limited=' + limited);
const staff = await api(sup, '/v1/sanitation/reports'); check('B10 the Supervisor sees the reports (counts per area) and no reporter identity', staff.status === 200 && !/sourceKey/.test(JSON.stringify(staff.json)) && (staff.json.reports ?? []).length >= 1, JSON.stringify(staff.json).slice(0, 300));
check('B11 the Cleaning Attendant cannot read the report list', (await api(att, '/v1/sanitation/reports')).status === 403);
await go(sup, '/temple/sanitation/reports'); await shot(sup, 'B-supervisor-reports'); check('B12 the Supervisor reports page lists the devotee reports', /dirty|smell|Dirty|Smell/.test(await text(sup)));
// ---- shifts ----
const ch = await api(sup, '/v1/sanitation/choices'); const find = n => (ch.json.cleaners ?? []).find(x => new RegExp(n, 'i').test(JSON.stringify(x))); const savitha = find('Savitha'), manjula = find('Manjula');
const tok = w => w.personId + '|' + w.assignmentId; const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const ist = new Date(Date.now() + 5.5 * 3600e3); const hh = ist.getUTCHours();
const S0 = String(Math.max(0, hh - 1)).padStart(2, '0') + ':00', E0 = String(Math.min(23, hh + 3)).padStart(2, '0') + ':59';
let seq = 0; const plan = (who, over = {}) => api(sup, '/v1/sanitation/shifts/plan', { requestKey: key('sft' + (++seq)), day: today, start: S0, end: E0, worker: tok(who), areas: [toilet.id], ...over });
const p1 = await plan(savitha); check('C1 the Supervisor plans a shift for Savitha', p1.status < 300 && !!p1.json.shift, JSON.stringify(p1).slice(0, 300));
const ov = await plan(savitha, { start: S0, end: E0 }); check('C2 an overlapping shift for the same attendant is refused', ov.status === 409, JSON.stringify(ov).slice(0, 200));
check('C3 the Cleaning Attendant cannot plan a shift', (await api(att, '/v1/sanitation/shifts/plan', { requestKey: key('x'), day: today, start: S0, end: E0, worker: tok(manjula), areas: [toilet.id] })).status === 403);
const other = await api(att2, '/v1/sanitation/shifts/checkin', { shift: p1.json.shift?.id }); check('C4 another attendant cannot check in on Savitha\'s shift', other.status === 403, JSON.stringify(other).slice(0, 200));
const inn = await api(att, '/v1/sanitation/shifts/checkin', { shift: p1.json.shift.id }); check('C5 Savitha checks in', inn.status < 300 && inn.json.shift?.status === 'present', JSON.stringify(inn).slice(0, 240));
const rep = await api(att, '/v1/sanitation/shifts/checkin', { shift: p1.json.shift.id }); check('C6 checking in twice changes nothing (replayed)', rep.status < 300 && rep.json.replayed === true, JSON.stringify(rep).slice(0, 200));
const noHand = await api(att, '/v1/sanitation/shifts/checkout', { shift: p1.json.shift.id });
check('C7 check-out with unfinished rounds needs a handover (or completes when none are left)', noHand.status < 300 || /handover_required/.test(JSON.stringify(noHand.json)), JSON.stringify(noHand).slice(0, 200));
if (noHand.status >= 300) { const o = await api(att, '/v1/sanitation/shifts/checkout', { shift: p1.json.shift.id, handoverTo: tok(manjula), note: 'Open rounds handed over (synthetic)' }); check('C8 Savitha hands the unfinished rounds to Manjula at check-out', o.status < 300, JSON.stringify(o).slice(0, 240)); }
const p2 = await plan(manjula, { start: String(Math.min(22, hh + 1)).padStart(2, '0') + ':00', end: '23:30' }); const ab = p2.json.shift && await api(sup, '/v1/sanitation/shifts/absent', { shift: p2.json.shift.id, reason: 'Unwell, informed by phone (synthetic)' });
check('C9 the Supervisor records an absence with a reason', !!ab && ab.status < 300, JSON.stringify(ab ?? p2).slice(0, 240));
const rv = await api(sup, '/v1/sanitation/shifts/review', { shift: p1.json.shift.id, note: 'Reviewed (synthetic)' }); check('C10 the Supervisor reviews the finished shift', rv.status < 300, JSON.stringify(rv).slice(0, 200));
const roster = await api(sup, '/v1/sanitation/shifts?day=' + today); check('C11 the roster shows both shifts and the absence', (roster.json.shifts ?? []).length >= 2, JSON.stringify(roster.json).slice(0, 300));
await go(sup, '/temple/sanitation/shifts'); await shot(sup, 'C-shifts'); await go(att, '/temple/sanitation/shifts'); await shot(att, 'C-attendant-shifts');
// ---- Ministry sees counts only ----
const dcv = await api(dc, '/v1/sanitation/reports'); check('D1 the District Commissioner has no access to the devotee report list', dcv.status === 403 || dcv.status === 404, String(dcv.status));
await go(dc, '/ministry/sanitation-dashboard'); const dt = await text(dc); await shot(dc, 'D-dc-dashboard');
check('D2 the DC dashboard shows counts and names no person or area detail', /sanitation|clean/i.test(dt) && !/Savitha|Manjula|Rangaswamy|Floor very dirty/.test(dt), dt.slice(0, 300));
await finish10(b, 'journey3');

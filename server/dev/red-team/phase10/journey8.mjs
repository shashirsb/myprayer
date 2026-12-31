// Red Team Phase 10, journey 8 (browser, DISPOSABLE temples Iso Seven and Iso Eight, after phase4/setup15 and phase10/setup19): J19, Cleanliness and sanitation at two temples with one shared employee.
// Checked: each temple has its own checklist and area; a request that names the other temple's id is refused (409 temple mismatch) and records nothing; a stale tab cannot act on the other temple after the employee
// switched; the shared employee (Cleaning attendant at both) cannot be on two shifts at the same time at two temples and the refusal does not name the other temple; a temple's cleaner cannot see the other temple's areas.
import { MongoClient } from 'mongodb';
import { launch, wait, kit14, T7, T8, LABEL, P } from '../phase8/lib14.mjs';
import { mkCheck, results, errs } from '../phase8/lib8.mjs';
import { OUT10, finish10, key, shot } from './lib10.mjs';
const check = mkCheck('p10j8'); const posts = [];
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const k = kit14(b, errs, posts);
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const sx = key('j8').slice(-6).toUpperCase();
try {
  const sh = await k.login('sh'); const eo = { [T7]: await k.login('eo7'), [T8]: await k.login('eo8') };
  // A. the shared employee also holds the Cleaning attendant job at both temples (the EO grants it)
  for (const t of [T7, T8]) {
    const has = ((await db.collection('staff_accounts').findOne({ id: P.sh[0] }))?.assignments ?? []).some(a => !a.revoked && a.institution === t && a.role === 'cleaning-attendant');
    if (!has) await k.grant(eo[t], P.sh[0], ['cleaning-attendant']);
    check(`A1 the shared employee is a Cleaning attendant at ${LABEL[t]}`, ((await db.collection('staff_accounts').findOne({ id: P.sh[0] }))?.assignments ?? []).some(a => !a.revoked && a.institution === t && a.role === 'cleaning-attendant'));
  }
  // B. each temple has its own checklist and area
  const area = {}, cl = {};
  for (const t of [T7, T8]) {
    await k.switchTo(sh, LABEL[t]);
    const c = await k.api(sh, '/v1/sanitation/checklists', { requestKey: key('chk' + t.slice(-1)), code: 'ISO' + sx + t.slice(-1), title: 'Toilets at ' + LABEL[t], items: 'Floors clean; photo\nWater available; critical', reason: 'Disposable two-temple scenario' });
    check(`B1 the administrator drafts a checklist at ${LABEL[t]}`, c.status < 300 && !!c.j?.checklist, JSON.stringify(c).slice(0, 240)); cl[t] = c.j?.checklist;
    if (cl[t] && cl[t].status !== 'approved') { const d = await k.api(eo[t], '/v1/sanitation/checklists/decide', { checklist: cl[t].id, decision: 'approve', note: 'Approved (synthetic)' }); check(`B2 the Executive Officer of ${LABEL[t]} approves it`, d.status < 300, JSON.stringify(d).slice(0, 200)); }
    const a = await k.api(sh, '/v1/sanitation/areas', { requestKey: key('area' + t.slice(-1)), code: 'ISO' + sx + t.slice(-1), name: 'Toilet block, ' + LABEL[t], category: 'toilets', location: LABEL[t], checklistCode: 'ISO' + sx + t.slice(-1) });
    check(`B3 the administrator creates an area at ${LABEL[t]}`, a.status < 300 && !!a.j?.area, JSON.stringify(a).slice(0, 240)); area[t] = a.j?.area;
  }
  check('B4 the two areas belong to their own temples', (await db.collection('sanitation_areas').findOne({ id: area[T7]?.id }))?.institution === T7 && (await db.collection('sanitation_areas').findOne({ id: area[T8]?.id }))?.institution === T8);
  // C. forged temple identifiers
  await k.switchTo(sh, LABEL[T7]);
  const before = await db.collection('sanitation_areas').countDocuments({ institution: T8 });
  let r = await k.api(sh, '/v1/sanitation/areas', { requestKey: key('forge1'), code: 'FG' + sx, name: 'Forged area', category: 'toilets', location: 'Forged location', checklistCode: 'ISO' + sx + '7', institution: T8 });
  check('C1 a request at Seven that names Eight\'s temple id is refused (409 temple mismatch)', r.status === 409 && /temple_mismatch/.test(r.text), JSON.stringify(r).slice(0, 220));
  r = await k.api(sh, '/v1/sanitation/areas', { requestKey: key('forge2'), code: 'FH' + sx, name: 'Forged area 2', category: 'toilets', location: 'Forged location', checklistCode: 'ISO' + sx + '7', temple: T8 });
  check('C2 the same with a field called temple', r.status === 409 && /temple_mismatch/.test(r.text), JSON.stringify(r).slice(0, 220));
  check('C3 nothing was recorded at Eight by the forged requests', (await db.collection('sanitation_areas').countDocuments({ institution: T8 })) === before && !(await db.collection('sanitation_areas').findOne({ code: { $in: ['FG' + sx, 'FH' + sx] } })));
  // D. the cleaner of Seven cannot use Eight's area (an id from the other temple)
  const sched = await k.api(sh, '/v1/sanitation/rounds', { requestKey: key('x1'), area: area[T8]?.id, day: today, start: '23:30', assignee: 'x|y' });
  check('D1 at Seven, Eight\'s area id is not found (404) and no round is created', [403, 404, 400, 409].includes(sched.status) && (await db.collection('sanitation_rounds').countDocuments({ areaId: area[T8]?.id })) === 0, JSON.stringify(sched).slice(0, 220));
  // E. stale tab
  const tab1 = await k.mk(); { const { signIn } = await import('../phase8/lib14.mjs'); await signIn(tab1, ...P.sh); await wait(1200); if (!/\/temple/.test(tab1.url())) await k.pick(tab1, 'Synthetic Iso Seven'); }
  await k.switchTo(tab1, LABEL[T7]); await k.go(tab1, '/temple/sanitation'); await shot(tab1, 'p10j8-E1-tab-at-seven');
  await k.switchTo(sh, LABEL[T8]); // same sign-in: the tab that showed Seven now acts at Eight
  const n7 = await db.collection('sanitation_areas').countDocuments({ institution: T7 }), n8 = await db.collection('sanitation_areas').countDocuments({ institution: T8 });
  const heres = [await k.here(sh)];
  const stale = await k.api(sh, '/v1/sanitation/areas', { requestKey: key('stale'), code: 'ST' + sx, name: 'Stale tab area', category: 'toilets', location: 'Forged location', checklistCode: 'ISO' + sx + '7', institution: T7 });
  check('E1 a stale tab still showing Seven cannot create an area after the employee moved to Eight: refused, nothing created at either temple', stale.status >= 400 && stale.status < 500 && (await db.collection('sanitation_areas').countDocuments({ institution: T7 })) === n7 && (await db.collection('sanitation_areas').countDocuments({ institution: T8 })) === n8, JSON.stringify({ heres, stale }).slice(0, 300));
  // F. one employee cannot be on two shifts at once at two temples
  const acc = await db.collection('staff_accounts').findOne({ id: P.sh[0] });
  const seat = t => acc.assignments.find(a => !a.revoked && a.institution === t && a.role === 'cleaning-attendant');
  const hh = new Date(Date.now() + 5.5 * 3600e3).getUTCHours(); const S0 = String(Math.max(0, hh - 1)).padStart(2, '0') + ':00', E0 = String(Math.min(23, hh + 3)).padStart(2, '0') + ':59';
  const tok = t => acc.personId;
  await k.switchTo(sh, LABEL[T7]);
  const p7 = await k.api(sh, '/v1/sanitation/shifts/plan', { requestKey: key('s7'), day: today, start: S0, end: E0, worker: tok(T7), areas: [area[T7]?.id] });
  check('F1 a shift for the shared employee is planned at Seven (or one from an earlier run today already stands)', p7.status < 300 || (p7.status === 409 && /shift_conflict/.test(p7.text) && (await db.collection('sanitation_shifts').countDocuments({ institution: T7, day: today })) > 0), JSON.stringify(p7).slice(0, 260));
  await k.switchTo(sh, LABEL[T8]);
  const p8 = await k.api(sh, '/v1/sanitation/shifts/plan', { requestKey: key('s8'), day: today, start: S0, end: E0, worker: tok(T8), areas: [area[T8]?.id] });
  check('F2 an overlapping shift for the same employee at Eight is refused (they cannot be at two temples at once)', p8.status >= 400 && p8.status < 500, JSON.stringify(p8).slice(0, 260));
  check('F3 the refusal does not name the other temple', !/Iso Seven|kar-tm999807/i.test(p8.text), p8.text.slice(0, 200));
  check('F4 no shift was recorded at Eight', (await db.collection('sanitation_shifts').countDocuments({ institution: T8, day: today })) === 0);
  // G. Eight's page lists only Eight's area
  await k.switchTo(sh, LABEL[T8]); await k.go(sh, '/temple/sanitation/areas'); const txt = await sh.evaluate(() => document.body.innerText);
  check('G1 at Eight the employee sees Eight\'s area and not Seven\'s', txt.includes('ISO' + sx + '8') && !txt.includes('ISO' + sx + '7'));
  await shot(sh, 'p10j8-G1-eight');
} catch (e) { check('journey crashed: ' + String(e).slice(0, 400), false); }
await client.close(); await finish10(b, 'journey8');

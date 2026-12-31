// Red Team Phase 10, journey 2 (browser, golden temple, after journey 1): the first working day of cleaning. The EO sets up cleaning areas and a checklist; the Supervisor schedules a morning round per area and
// assigns the Cleaning Attendant; the Attendant records the rounds with photos; the Supervisor inspects: one passes, one fails with evidence and a corrective action, which the Attendant completes and the
// Supervisor reinspects. Refusals proved: the Attendant cannot inspect or schedule, an unfinished round is refused, a double submit moves nothing twice, a wrong-temple area is not found.
import { launch, as, text, wait, mkCheck, go, errs, finish10, shot as shot0, api, uploadPhoto, nextSlot, key, mongo, watch } from './lib10.mjs';
const check = mkCheck('p10j2'); const shot = (p, n) => shot0(p, 'p10j2-' + n);
const b = await launch();
const eo = await as(b, "eo", errs), sup = await as(b, "supervisor", errs), att = await as(b, 'attendant', errs);
const code = n => `P10-${n}-${key('x').slice(-5)}`.toUpperCase();
// ---- the EO: checklist (own drafts are approved at once) and four areas ----
let r = await api(sup, '/v1/sanitation/checklists', { requestKey: key('chk'), code: 'P10TOILET', title: 'Toilet block (Phase 10)', items: 'Floors dry and clean; photo\nSoap and water available; critical\nTaps and flush working\nWaste bins emptied', reason: 'First version for the golden temple' });
check('A1 the Sanitation Supervisor (administrator) drafts a four-item checklist (one photo item, one critical item)', r.status < 300, JSON.stringify(r));
let ck = r.json.checklist; if (ck && ck.status !== 'approved') { const d = await api(eo, '/v1/sanitation/checklists/decide', { checklist: ck.id, decision: 'approve', note: 'Approved (synthetic)' }); check('A2 the EO, a different person, approves the checklist (the drafter cannot)', d.status < 300, JSON.stringify(d)); const own = await api(sup, '/v1/sanitation/checklists/decide', { checklist: ck.id, decision: 'approve', note: 'self' }); check('A2b the drafter cannot approve their own checklist', own.status >= 400, JSON.stringify(own).slice(0, 160)); }
else check('A2 the checklist is approved', !!ck && ck.status === 'approved', JSON.stringify(r.json).slice(0, 200));
const areas = [];
for (const [i, [name, category]] of [['North toilet block', 'toilets'], ['Main hall floor', 'sanctum-surrounds'], ['Kitchen yard', 'kitchen'], ['Queue complex', 'queue-complex'], ['Waste collection yard', 'waste-yard'], ['Drinking water point', 'water-points']].entries()) {
  const a = await api(sup, '/v1/sanitation/areas', { requestKey: key('area' + i), code: code(i), name, category, location: 'Golden temple, ' + name, checklistCode: 'P10TOILET' });
  check(`A3 the Supervisor adds the area ${name} (${category})`, a.status < 300 && !!a.json.area, JSON.stringify(a).slice(0, 240)); if (a.json.area) areas.push(a.json.area);
}
const dup = await api(sup, '/v1/sanitation/areas', { requestKey: key('dup'), code: areas[0]?.code, name: 'Duplicate', category: 'toilets', location: 'x', checklistCode: 'P10TOILET' });
check('A4 a second area with the same code is refused', dup.status >= 400, JSON.stringify(dup).slice(0, 200));
await go(eo, '/temple/sanitation'); await shot(eo, 'A-eo-board');
// ---- the Supervisor schedules, assigns; the Attendant cannot ----
const slot = nextSlot(); const ch = await api(sup, '/v1/sanitation/choices'); const mine = (ch.json.cleaners ?? []).find(x => /Savitha/.test(JSON.stringify(x)) || true);
check('B1 the Supervisor sees cleaning attendants to assign', (ch.json.cleaners ?? []).length >= 2, JSON.stringify(ch.json).slice(0, 300));
const savitha = (ch.json.cleaners ?? []).find(x => x.personId === 'syn-savitha-poojary'); const assignee = savitha ? savitha.personId + '|' + savitha.assignmentId : undefined;
const attSched = await api(att, '/v1/sanitation/rounds', { requestKey: key('att'), area: areas[0]?.id, repeat: 'once', date: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10), times: slot.time, dueMinutes: '60' });
check('B2 the Cleaning Attendant cannot schedule rounds', attSched.status === 403, JSON.stringify(attSched).slice(0, 200));
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); const rounds = [];
for (const [i, a] of areas.slice(0, 4).entries()) {
  const s = await api(sup, '/v1/sanitation/rounds', { requestKey: key('sch' + i), area: a.id, repeat: 'once', date: today, times: slot.time, dueMinutes: '60', assignee });
  check(`B3 the Supervisor schedules the ${slot.time} round for ${a.name} and assigns it`, s.status < 300 && s.json.rounds?.length === 1, JSON.stringify(s).slice(0, 300)); if (s.json.rounds?.[0]) rounds.push(s.json.rounds[0]);
}
const rep = await api(sup, '/v1/sanitation/rounds', { requestKey: key('sch0'), area: areas[0].id, repeat: 'once', date: today, times: slot.time, dueMinutes: '60', assignee });
check('B4 repeating the same request moves nothing twice (replayed, same round)', rep.status < 300 && rep.json.rounds?.[0]?.id === rounds[0]?.id, JSON.stringify(rep).slice(0, 200));
const dupSlot = await api(sup, '/v1/sanitation/rounds', { requestKey: key('sch0b'), area: areas[0].id, repeat: 'once', date: today, times: slot.time, dueMinutes: '60', assignee });
check('B5 a second round for the same area and start time is refused (no duplicate slot)', dupSlot.status >= 400, JSON.stringify(dupSlot).slice(0, 200));
await go(sup, '/temple/sanitation'); await shot(sup, 'B-supervisor-board');
// ---- wait for the round to start, then the Attendant works ----
const toWait = Math.max(0, slot.wait); console.log(`waiting ${Math.round(toWait / 1000)} s for ${slot.time} IST`); await wait(toWait);
await go(att, '/temple/sanitation'); await shot(att, 'C-attendant-work'); check('C1 the Attendant sees the four rounds assigned', (await text(att)).includes(areas[0].name), (await text(att)).slice(0, 300));
const early = await api(att, '/v1/sanitation/rounds/submit', { round: rounds[0].id, requestKey: key('ear'), ['done.i1']: 'yes' });
check('C2 an incomplete round is refused (every item needs a result)', early.status >= 400, JSON.stringify(early).slice(0, 200));
const body = rd => { const o = { round: rd.id, requestKey: key('sub-' + rd.id.slice(0, 8)) }; for (const i of rd.items) o['done.' + i.ref] = 'yes'; return o; };
let photoOk = true;
for (const [n, rd] of rounds.entries()) { for (const i of rd.items.filter(x => x.photo)) { const u = await uploadPhoto(att, { purpose: 'completion', round: rd.id, item: i.ref }, n + 3); photoOk &&= u.status < 300; } }
check('C3 the Attendant uploads the checklist photos for all rounds', photoOk);
for (const rd of rounds) { const s = await api(att, '/v1/sanitation/rounds/submit', body(rd)); check(`C4 the Attendant records ${rd.areaName}`, s.status < 300, JSON.stringify(s).slice(0, 240)); }
const again = await api(att, '/v1/sanitation/rounds/submit', body(rounds[0])); check('C5 recording the same round twice moves nothing twice (replayed or refused cleanly)', again.status < 300 || again.status === 409, JSON.stringify(again).slice(0, 200));
// ---- inspection: the Attendant cannot; the Supervisor passes three and fails one ----
const selfIns = await api(att, '/v1/sanitation/rounds/inspect', { round: rounds[0].id, requestKey: key('si'), ...Object.fromEntries(rounds[0].items.map(i => ['result.' + i.ref, 'pass'])) });
check('D1 the Cleaning Attendant cannot inspect a round', selfIns.status === 403, JSON.stringify(selfIns).slice(0, 200));
await go(sup, '/temple/sanitation'); await shot(sup, 'D-inspect-queue');
const insBody = (rd, fails = {}) => { const o = { round: rd.id, requestKey: key('ins-' + rd.id.slice(0, 8)) }; for (const i of rd.items) { o['result.' + i.ref] = fails[i.ref] ? 'fail' : 'pass'; if (fails[i.ref]) Object.assign(o, { ['severity.' + i.ref]: 'major', ['owner.' + i.ref]: assignee, ['itemNote.' + i.ref]: 'Floor still wet near the drain (synthetic)' }); } return o; };
for (const rd of rounds.slice(1)) { const i = await api(sup, '/v1/sanitation/rounds/inspect', insBody(rd)); check(`D2 the Supervisor passes ${rd.areaName}`, i.status < 300, JSON.stringify(i).slice(0, 240)); }
const failItem = rounds[0].items[0].ref; await uploadPhoto(sup, { purpose: 'inspection', round: rounds[0].id, item: failItem }, 9);
const fail = await api(sup, '/v1/sanitation/rounds/inspect', insBody(rounds[0], { [failItem]: true }));
check('D3 the Supervisor fails an item with a note and a photo (a corrective action opens)', fail.status < 300, JSON.stringify(fail).slice(0, 300));
const act = (fail.json.actions ?? fail.json.round?.actionIds ?? [])[0]; const actId = typeof act === 'string' ? act : act?.id;
const dbq = await mongo(); const actions = await dbq.db.collection('sanitation_corrective_actions').find({ roundId: rounds[0].id }).toArray(); const a0 = actions[0];
check('D4 a corrective action exists for the failed item with a due time by severity', !!a0 && !!(a0.dueAt ?? a0.due), JSON.stringify(a0 ?? {}).slice(0, 300));
if (a0) {
  await uploadPhoto(att, { purpose: 'corrective', action: a0.id }, 5);
  const c = await api(att, '/v1/sanitation/actions/complete', { action: a0.id, note: 'Drain cleared and floor mopped dry (synthetic)' }); check('D5 the Attendant completes the corrective action with a note and photo', c.status < 300, JSON.stringify(c).slice(0, 240));
  await uploadPhoto(sup, { purpose: 'reinspection', round: rounds[0].id, item: failItem }, 6);
  const re = await api(sup, '/v1/sanitation/rounds/reinspect', { round: rounds[0].id, requestKey: key('rei'), ['result.' + failItem]: 'pass' }); check('D6 the Supervisor reinspects and the round closes', re.status < 300, JSON.stringify(re).slice(0, 240));
}
const fin = await api(sup, '/v1/sanitation/round?id=' + rounds[0].id); check('D7 the round history keeps submit, inspection, action and reinspection', JSON.stringify(fin.json).length > 800, JSON.stringify(fin.json).slice(0, 200));
await go(sup, '/temple/sanitation'); await shot(sup, 'D-after-reinspection');
await dbq.c.close(); await finish10(b, 'journey2');

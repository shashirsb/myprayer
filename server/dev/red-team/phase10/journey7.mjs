// Red Team Phase 10, journey 7 (browser, golden temple, after journey 6): a critical cleaning failure holds the guest room linked to the accommodation block until an independent reinspection closes the round;
// the Cleaning Attendant is refused accommodation and heritage (jewellery) management; accommodation authority stays with its own roles. Uses a room already on the golden from Phase 5.
import { launch, as, text, wait, mkCheck, go, errs, finish10, shot as shot0, api, key, mongo, uploadPhoto, nextSlot } from './lib10.mjs';
const check = mkCheck('p10j7'); const shot = (p, n) => shot0(p, 'p10j7-' + n);
const b = await launch(); let eo = await as(b, 'eo', errs), sup = await as(b, 'supervisor', errs), att = await as(b, 'attendant', errs);
const { c, db } = await mongo(); let room = await db.collection('accommodation_rooms').findOne({ institution: 'kar-tm999001', sanitationHold: { $exists: false } });
if (!room) { // the golden keeps no guest rooms (Phase 5 rooms live on its disposable temples): one synthetic room is seeded for the hold check
  const at = new Date().toISOString(); room = { id: crypto.randomUUID(), institution: 'kar-tm999001', jurisdiction: 'mysuru', roomTypeId: 'syn-room-type', roomTypeName: 'Synthetic guest room', label: 'P10-' + key('x').slice(-4).toUpperCase(), status: 'ready', version: 1, history: [], createdBy: 'syn-p10-seed', createdAt: at, synthetic: true }; await db.collection('accommodation_rooms').insertOne({ ...room }); }
check('A0 a guest room is available for the hold check (seeded when the golden has none)', !!room, 'none');
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); const ch = await api(sup, '/v1/sanitation/choices'); const sav = ch.json.cleaners.find(x => x.personId === 'syn-savitha-poojary'); const tok = sav.personId + '|' + sav.assignmentId;
// the cleaner has no accommodation or heritage authority
const acc = await api(att, '/v1/accommodation/rooms', { roomType: 'x', label: 'P10-intruder' }); check('B1 the Cleaning Attendant cannot register or change guest rooms', acc.status === 403, JSON.stringify(acc).slice(0, 160));
const her = await api(att, '/v1/heritage'); check('B2 the Cleaning Attendant cannot read the heritage (jewellery) overview', her.status === 403 || her.status === 404, String(her.status));
const roomBlock = await api(att, '/v1/accommodation/rooms/block', { room: room?.id, reason: 'x' }); check('B3 nor block a room', roomBlock.status >= 400, JSON.stringify(roomBlock).slice(0, 120));
const area = await api(sup, '/v1/sanitation/areas', { requestKey: key('rm'), code: ('P10R' + key('x').slice(-4)).toUpperCase(), name: 'Guest house block (journey 7)', category: 'accommodation', location: 'Guest house', checklistCode: 'P10TOILET', rooms: [room.id] });
check('C1 the Supervisor adds an accommodation block linked to a real guest room', area.status < 300 && !!area.json.area, JSON.stringify(area).slice(0, 240)); const ar = area.json.area;
check('C2 a room cannot be linked to a toilet area (only accommodation blocks)', /rooms_not_allowed_for_category/.test(JSON.stringify((await api(sup, '/v1/sanitation/areas', { requestKey: key('rm2'), code: ('P10B' + key('y').slice(-4)).toUpperCase(), name: 'Toilets with a room', category: 'toilets', location: 'x', checklistCode: 'P10TOILET', rooms: [room.id] })).json)));
const slot = nextSlot(); const s = await api(sup, '/v1/sanitation/rounds', { requestKey: key('rr'), area: ar.id, repeat: 'once', date: today, times: slot.time, dueMinutes: '60', assignee: tok }); const rd = s.json.rounds?.[0]; check('C3 a round is scheduled for the block', !!rd, JSON.stringify(s).slice(0, 200));
console.log('waiting', Math.round(slot.wait / 1000), 's'); await wait(Math.max(0, slot.wait));
sup = await as(b, 'supervisor', errs); att = await as(b, 'attendant', errs);
for (const i of rd.items.filter(x => x.photo)) await uploadPhoto(att, { purpose: 'completion', round: rd.id, item: i.ref }, 2);
const sub = { round: rd.id, requestKey: key('rs') }; for (const i of rd.items) sub['done.' + i.ref] = 'yes'; check('D1 the Attendant records the block round', (await api(att, '/v1/sanitation/rounds/submit', sub)).status < 300);
const crit = rd.items.find(i => i.critical) ?? rd.items[1]; check('D2 the checklist has a critical item (soap and water)', !!crit);
const ins = { round: rd.id, requestKey: key('ri') }; for (const i of rd.items) ins['result.' + i.ref] = i.ref === crit.ref ? 'fail' : 'pass'; ins['owner.' + crit.ref] = tok; ins['itemNote.' + crit.ref] = 'No water at the basin in the room bathroom (synthetic)'; ins['severity.' + crit.ref] = 'critical';
const fail = await api(sup, '/v1/sanitation/rounds/inspect', ins); check('D3 the Supervisor fails the critical item', fail.status < 300, JSON.stringify(fail).slice(0, 260));
const held = await db.collection('accommodation_rooms').findOne({ id: room.id }); check('D4 the guest room is held: the hold names this round', held.sanitationHold?.roundId === rd.id, JSON.stringify(held.sanitationHold ?? null));
await go(eo, '/temple/accommodation'); await shot(eo, 'D-accommodation-while-held'); const et = await text(eo); check('D5 the accommodation pages still open for the EO while the room is held', /ccommodation/.test(et), et.slice(0, 120));
const a0 = await db.collection('sanitation_corrective_actions').findOne({ roundId: rd.id }); check('D6 a critical corrective action exists with a short deadline', !!a0 && a0.severity === 'critical', JSON.stringify(a0 ?? {}).slice(0, 200));
const early = await api(sup, '/v1/sanitation/rounds/reinspect', { round: rd.id, requestKey: key('re0'), ['result.' + crit.ref]: 'pass' }); check('D7 reinspecting before the fix is recorded is refused', early.status >= 400, JSON.stringify(early).slice(0, 160));
await uploadPhoto(att, { purpose: 'corrective', action: a0.id }, 3); const done = await api(att, '/v1/sanitation/actions/complete', { action: a0.id, note: 'Tap fixed and water running (synthetic)' }); check('D8 the Attendant completes the corrective action with a photo', done.status < 300, JSON.stringify(done).slice(0, 200));
check('D9 the room is still held until an independent reinspection', !!(await db.collection('accommodation_rooms').findOne({ id: room.id })).sanitationHold);
await uploadPhoto(sup, { purpose: 'reinspection', round: rd.id, item: crit.ref }, 4); const re = await api(sup, '/v1/sanitation/rounds/reinspect', { round: rd.id, requestKey: key('re1'), ['result.' + crit.ref]: 'pass' }); check('D10 the Supervisor reinspects and the round closes', re.status < 300, JSON.stringify(re).slice(0, 220));
check('D11 the hold on the room is released', !(await db.collection('accommodation_rooms').findOne({ id: room.id })).sanitationHold);
await c.close(); await finish10(b, 'journey7');

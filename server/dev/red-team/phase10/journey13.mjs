// Red Team Phase 10, journey 13 (browser, DISPOSABLE temple Iso Seven, after journey 12): J14. The guest room is created through the Phase 5 accommodation screens (guest house, kind of room, room number, price approved by the Officer).
// A critical cleaning failure then holds that room: a new same-day booking is refused in the browser (later reservations are still taken; the hold bites when a room is allocated); a verified corrective action plus an independent reinspection releases the hold and the booking is accepted.
// Uses the Officer who took the post in journey 12 (syn-iso-eo7s). Removed by discard-disposable.mjs --phase4.
import { MongoClient } from 'mongodb';
import { launch, kit14, T7, LABEL, P, wait, signIn, dcPassword } from '../phase8/lib14.mjs';
import { mkCheck, errs, api } from '../phase8/lib8.mjs';
import { finish10, key, shot, nextSlot, uploadPhoto } from './lib10.mjs';
const check = mkCheck('p10j13'); const posts = [];
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const k = kit14(b, errs, posts);
const istDay = n => new Date(Date.now() + 5.5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10); const sx = key('j13').slice(-5).toUpperCase();
const ATT = { name: 'Iso Attendant Seven', login: 'syn-iso-att7', mobile: '9000002071', temp: 'Quartz-Lantern-Harbor-Temp-2071x', next: 'Quartz-Lantern-Harbor-2071a!' };
const EO = ['syn-iso-eo7s', 'Quartz-Lantern-Harbor-9712r!'];
const setv = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
try {
  const dc = await k.mk(); await signIn(dc, 'syn-girish-bhat', dcPassword);
  const eo = await k.mk(); await signIn(eo, ...EO); await wait(1500); if (!/\/temple/.test(eo.url())) await k.pick(eo, 'Synthetic Iso Seven');
  let sh = await k.login('sh'); await k.switchTo(sh, LABEL[T7]);
  // ---- A. the Accommodation module at Seven: administrator asks, Officer forwards, Commissioner opens ----
  await k.grant(eo, P.sh[0], ['accommodation-administrator', 'accommodation-worker']);
  const open = async () => { await k.go(sh, '/temple/modules'); return !!(await sh.$('[data-ma-ask=accommodation] form[data-form=module-close-request]')); };
  if (!(await open())) {
    await sh.evaluate(() => document.querySelector('[data-ma-ask=accommodation] summary')?.click()); await k.fill(sh, '[data-ma-ask=accommodation] form [name=reason]', 'Guest rooms for the hold scenario (synthetic)').catch(() => {}); await k.click(sh, '[data-ma-ask=accommodation] button[type=submit]');
    await k.go(eo, '/temple/modules'); await k.click(eo, 'form[data-form=module-request-eo-approve] button[type=submit]').catch(() => {});
    await k.go(dc, '/ministry/modules');
    const di = await dc.evaluate(() => [...document.querySelectorAll('form[data-form=module-request-approve]')].findIndex(f => /Iso Seven/.test(f.closest('li,tr,section,article')?.innerText ?? '') && /ccommodation/i.test(f.closest('li,tr,section,article')?.innerText ?? '')));
    if (di >= 0) { await dc.evaluate(i => { const f = [...document.querySelectorAll('form[data-form=module-request-approve]')][i]; const n = f.querySelector('[name=note]'); if (n) { n.value = 'Approved (synthetic).'; n.dispatchEvent(new Event('input', { bubbles: true })); } f.querySelector('button[type=submit]').click(); }, di); await wait(3000); }
  }
  check('A1 Accommodation is open at Iso Seven through the normal chain', await open());
  // ---- B. the room is made through the Phase 5 screens ----
  const FAC = 'Hold House ' + sx, RT = 'Hold single ' + sx, LBL = 'H' + sx.slice(0, 3);
  await k.go(sh, '/temple/accommodation/setup');
  let r = await k.fill(sh, 'form[data-form=facility-create] input[name=name]', FAC).then(() => k.fill(sh, 'form[data-form=facility-create] input[name=location]', 'Next to the Seven gate')).then(() => k.click(sh, 'form[data-form=facility-create] button[type=submit]'));
  check('B1 the administrator adds a guest house on the setup screen', r.some(x => x.status < 300 && /facilities/.test(x.url)), JSON.stringify(r).slice(0, 200));
  await k.go(sh, '/temple/accommodation/setup'); await sh.$eval('form[data-form=roomtype-create]', (form, f) => { const s = form.querySelector('select[name=facility]'); if (!s) return; const o = [...s.options].find(o => o.text.includes(f)); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); }, FAC);
  await k.fill(sh, 'form[data-form=roomtype-create] input[name=name]', RT); await k.fill(sh, 'form[data-form=roomtype-create] input[name=units]', '1'); await k.fill(sh, 'form[data-form=roomtype-create] input[name=maxGuests]', '2');
  r = await k.click(sh, 'form[data-form=roomtype-create] button[type=submit]'); check('B2 a kind of room with one room is added', r.some(x => x.status < 300 && /room-types/.test(x.url)), JSON.stringify(r).slice(0, 200));
  await k.go(sh, '/temple/accommodation/setup'); await sh.$eval('form[data-form=rooms-add] select[name=roomType]', (s, n) => { const o = [...s.options].find(o => o.text.startsWith(n)); s.value = o.value; }, RT); await k.fill(sh, 'form[data-form=rooms-add] input[name=labels], form[data-form=rooms-add] textarea[name=labels]', LBL);
  r = await k.click(sh, 'form[data-form=rooms-add] button[type=submit]'); check('B3 the room number is added', r.some(x => x.status < 300 && /rooms\/bulk/.test(x.url)), JSON.stringify(r).slice(0, 200));
  await k.go(sh, '/temple/accommodation/setup'); await sh.$eval('form[data-form=rate-propose] select[name=target]', (s, n) => { const o = [...s.options].find(o => o.text.startsWith(n)); s.value = o.value; }, RT);
  await k.fill(sh, 'form[data-form=rate-propose] input[name=amount]', '300'); await k.fill(sh, 'form[data-form=rate-propose] input[name=effectiveFrom]', istDay(0)); await k.fill(sh, 'form[data-form=rate-propose] [name=reason]', 'Opening synthetic price');
  r = await k.click(sh, 'form[data-form=rate-propose] button[type=submit]'); check('B4 a price is proposed', r.some(x => x.status < 300 && /rates/.test(x.url)), JSON.stringify(r).slice(0, 200));
  await k.go(eo, '/temple/accommodation'); r = await k.click(eo, 'form[data-form=rate-approve] button[type=submit]'); check('B5 the Officer approves the price', r.some(x => x.status < 300 && /rates\/decide/.test(x.url)), JSON.stringify(r).slice(0, 200));
  const rt = await db.collection('accommodation_room_types').findOne({ institution: T7, name: RT }); const room = await db.collection('accommodation_rooms').findOne({ institution: T7, roomTypeId: rt?.id, label: LBL });
  check('B6 the room exists and is ready', !!room, JSON.stringify(room ?? {}).slice(0, 200));
  const book = async (name, from, to) => { await k.go(sh, '/temple/accommodation/bookings/new'); await setv(sh, '[name="guest.name"]', name); await setv(sh, '[name="guest.phone"]', '98765' + String(Math.floor(10000 + Math.random() * 89999))); await setv(sh, '[name=guests]', '2'); await setv(sh, '[name=checkIn]', from); await setv(sh, '[name=checkOut]', to);
    await sh.$$eval('input[name=roomType]', (els, rtName) => { const e = els.find(x => x.closest('label,li,div')?.innerText.includes(rtName)) ?? els[0]; e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); }, RT);
    const rr = await k.click(sh, 'form[data-form=booking-create] button[type=submit]'); return { rr, url: sh.url(), text: await sh.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400)) }; };
  const d1 = istDay(3), d2 = istDay(4), d3 = istDay(0), d4 = istDay(1); // the hold withdraws the room from SAME-DAY sales (availability counts ready rooms); a later reservation of the room type is still taken and the hold bites at room allocation
  const first = await book('Synthetic Hold Guest One ' + sx, d1, d2); check('C1 before any cleaning failure a booking for the room is accepted in the browser', first.rr.some(x => x.status < 300 && /accommodation\/bookings/.test(x.url)) && /bookings\//.test(first.url), JSON.stringify(first).slice(0, 260));
  // ---- D. cleaning: an accommodation block linked to the room; an attendant records; the supervisor fails a critical item ----
  await k.addPerson(eo, ATT, ['cleaning-attendant']).catch(() => {}); await k.photo(eo, ATT).catch(() => {}); await k.changePassword(ATT).catch(() => {});
  const mkAtt = async () => { const a = await k.mk(); await signIn(a, ATT.login, ATT.next); await wait(1500); if (!/\/temple/.test(a.url())) await k.pick(a, 'Synthetic Iso Seven'); return a; }; let att = await mkAtt();
  const cl = await api(sh, '/v1/sanitation/checklists', { requestKey: key('hc'), code: 'HOLD' + sx, title: 'Guest room checks', items: 'Room swept and bed made; photo\nWater at the basin; critical', reason: 'Guest room checklist (synthetic)' });
  const dcl = await api(eo, '/v1/sanitation/checklists/decide', { checklist: cl.json.checklist?.id, decision: 'approve', note: 'Approved (synthetic)' }); check('D1 the checklist is drafted by the administrator and approved by the Officer', cl.status < 300 && dcl.status < 300, JSON.stringify([cl.status, dcl.status]));
  const ar = await api(sh, '/v1/sanitation/areas', { requestKey: key('ha'), code: 'HOLDA' + sx, name: 'Hold House block ' + sx, category: 'accommodation', location: FAC, checklistCode: 'HOLD' + sx, rooms: [room.id] }); check('D2 an accommodation block is linked to the room', ar.status < 300 && !!ar.json.area, JSON.stringify(ar).slice(0, 240));
  const ch = await api(sh, '/v1/sanitation/choices'); const me = (ch.json.cleaners ?? []).find(x => x.personId === ATT.login); check('D3 the attendant is offered for assignment', !!me, JSON.stringify((ch.json.cleaners ?? []).map(x => x.personId)));
  const slot = nextSlot(); const s = await api(sh, '/v1/sanitation/rounds', { requestKey: key('hr'), area: ar.json.area.id, repeat: 'once', date: istDay(0), times: slot.time, dueMinutes: '60', assignee: me.personId + '|' + me.assignmentId }); const rd = s.json.rounds?.[0];
  check(`D4 a ${slot.time} round is assigned to the attendant`, !!rd, JSON.stringify(s).slice(0, 200)); console.log('waiting', Math.round(slot.wait / 1000), 's'); await wait(Math.max(0, slot.wait)); sh = await k.login('sh'); await k.switchTo(sh, LABEL[T7]); att = await mkAtt(); // idle pages are reloaded during the long wait, so both sign in afresh
  for (const i of rd.items.filter(x => x.photo)) await uploadPhoto(att, { purpose: 'completion', round: rd.id, item: i.ref }, 41);
  const sub = { round: rd.id, requestKey: key('hs') }; for (const i of rd.items) sub['done.' + i.ref] = 'yes'; check('D5 the attendant records the round', (await api(att, '/v1/sanitation/rounds/submit', sub)).status < 300);
  const crit = rd.items.find(i => i.critical); const ins = { round: rd.id, requestKey: key('hi') }; for (const i of rd.items) ins['result.' + i.ref] = i.ref === crit.ref ? 'fail' : 'pass'; ins['owner.' + crit.ref] = me.personId + '|' + me.assignmentId; ins['itemNote.' + crit.ref] = 'No water at the basin (synthetic)'; ins['severity.' + crit.ref] = 'critical';
  const fail = await api(sh, '/v1/sanitation/rounds/inspect', ins); check('D6 the supervisor fails the critical item', fail.status < 300, JSON.stringify(fail).slice(0, 240));
  check('D7 the room is held and the hold names the round', (await db.collection('accommodation_rooms').findOne({ id: room.id }))?.sanitationHold?.roundId === rd.id);
  // ---- E. while held: the browser booking is refused ----
  const held = await book('Synthetic Hold Guest Two ' + sx, d3, d4); await shot(sh, 'p10j13-E1-booking-refused-while-held');
  check('E1 a new booking for the held room is refused in the browser and no booking page opens', !held.rr.some(x => x.status < 300 && /accommodation\/bookings/.test(x.url)) && !/bookings\/[0-9a-f-]{8}/.test(held.url), JSON.stringify(held).slice(0, 300));
  check('E2 nothing was recorded for the refused booking', !(await db.collection('accommodation_bookings').findOne({ institution: T7, 'guest.name': 'Synthetic Hold Guest Two ' + sx })));
  const tryApi = await api(sh, '/v1/accommodation/bookings', { requestKey: key('hb'), roomType: rt.id, checkIn: d3, checkOut: d4, rooms: 1, guests: 1, guest: { name: 'Synthetic Hold Guest Api', phone: '9876500731' }, payment: { mode: 'cash' } });
  check('E3 the same booking by the service is refused too', tryApi.status >= 400 && tryApi.status !== 500, JSON.stringify(tryApi).slice(0, 220));
  // ---- F. release: corrective action verified and independent reinspection ----
  const a0 = await db.collection('sanitation_corrective_actions').findOne({ roundId: rd.id }); check('F1 a critical corrective action exists', a0?.severity === 'critical');
  await uploadPhoto(att, { purpose: 'corrective', action: a0.id }, 42); check('F2 the attendant completes the corrective action with a photo', (await api(att, '/v1/sanitation/actions/complete', { action: a0.id, note: 'Tap fixed (synthetic)' })).status < 300);
  check('F3 the room stays held until the independent reinspection', !!(await db.collection('accommodation_rooms').findOne({ id: room.id })).sanitationHold);
  await uploadPhoto(sh, { purpose: 'reinspection', round: rd.id, item: crit.ref }, 43); const re = await api(sh, '/v1/sanitation/rounds/reinspect', { round: rd.id, requestKey: key('hre'), ['result.' + crit.ref]: 'pass' }); check('F4 the supervisor reinspects and the round closes', re.status < 300, JSON.stringify(re).slice(0, 220));
  check('F5 the hold is released', !(await db.collection('accommodation_rooms').findOne({ id: room.id })).sanitationHold);
  const after = await book('Synthetic Hold Guest Three ' + sx, d3, d4); await shot(sh, 'p10j13-F6-booking-after-release');
  check('F6 the same booking is now accepted in the browser', after.rr.some(x => x.status < 300 && /accommodation\/bookings/.test(x.url)) && /bookings\//.test(after.url), JSON.stringify(after).slice(0, 260));
} catch (e) { check('journey crashed: ' + String(e).slice(0, 400), false); }
await client.close(); await finish10(b, 'journey13');

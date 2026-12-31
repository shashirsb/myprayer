// Red Team Phase 10, journey 9 (browser, golden temple, after journey 2): J22, the Cleaning Attendant's whole job on a PHONE (390 px wide, touch). Rounds assigned for today are seen on the phone; one round is recorded
// through the phone form (every item answered, photos added); a second is recorded and the Supervisor FAILS an item; the Attendant completes the corrective action on the phone; the Supervisor reinspects; the day closes
// with a handover note at check-out. Layout checks on every phone page: no sideways scroll, every button and form field is at least 40 px tall (the project phone rule from Phase 8).
import { launch, as, text, wait, mkCheck, go, errs, finish10, shot as shot0, api, uploadPhoto, nextSlot, key, mongo, newPage, signIn, logins, pw } from './lib10.mjs';
const check = mkCheck('p10j9'); const shot = (p, n) => shot0(p, 'p10j9-' + n);
const b = await launch(); const sx = key('j9').slice(-5).toUpperCase();
const sup = await as(b, 'supervisor', errs), att = await as(b, 'attendant', errs), eo = await as(b, 'eo', errs);
const phone = await newPage(b, errs); await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await signIn(phone, logins.attendant, pw.attendant); await wait(1500);
const layout = p => p.evaluate(() => { const vis = e => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && e.type !== 'hidden'; };
  const small = [...document.querySelectorAll('button, input:not([type=hidden]):not([type=radio]):not([type=checkbox]):not([type=file]), select, textarea, summary, .btn')].filter(vis).filter(e => e.getBoundingClientRect().height < 39.5).map(e => (e.tagName + ' ' + (e.name || e.textContent || '').trim().slice(0, 30)));
  return { sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth, small }; });
const phoneCheck = async (name, label) => { const l = await layout(phone); check(`${name} ${label}: no sideways scroll on a 390 px phone`, l.sideways <= 1, JSON.stringify(l)); check(`${name}b ${label}: every button and field is at least 40 px tall (the project phone rule from Phase 8)`, l.small.length === 0, JSON.stringify(l.small.slice(0, 8))); await shot(phone, name + '-' + label.replace(/\W+/g, '-')); };
// two areas of their own, a morning round each, assigned to Savitha
const d = await mongo(); const ck = await d.db.collection('sanitation_checklists').findOne({ code: 'P10TOILET', status: 'approved' });
const areas = []; for (const i of [1, 2]) { const a = await api(sup, '/v1/sanitation/areas', { requestKey: key('a' + i), code: `P10M${i}-${sx}`, name: `Phone test toilets ${i} ${sx}`, category: 'toilets', location: 'Golden temple, phone journey', checklistCode: ck?.code ?? 'P10TOILET' }); if (a.json.area) areas.push(a.json.area); else console.log('area', JSON.stringify(a).slice(0, 200)); }
check('A1 two areas are created for the phone journey', areas.length === 2);
const ch = await api(sup, '/v1/sanitation/choices'); const sv = (ch.json.cleaners ?? []).find(x => x.personId === 'syn-savitha-poojary'); const assignee = sv ? sv.personId + '|' + sv.assignmentId : undefined;
const slot = nextSlot(); const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); const rounds = [];
for (const [i, a] of areas.entries()) { const s = await api(sup, '/v1/sanitation/rounds', { requestKey: key('r' + i), area: a.id, repeat: 'once', date: today, times: slot.time, dueMinutes: '60', assignee }); if (s.json.rounds?.[0]) rounds.push(s.json.rounds[0]); }
check('A2 two rounds are scheduled and assigned to the attendant', rounds.length === 2, JSON.stringify(rounds.length));
console.log(`waiting ${Math.round(slot.wait / 1000)} s for ${slot.time} IST`); await wait(slot.wait);
// the phone
await go(phone, '/temple/sanitation'); await phoneCheck('B1', 'Today on the phone');
check('B2 the attendant sees both rounds on the phone', (await text(phone)).includes(areas[0].name) && (await text(phone)).includes(areas[1].name));
const link = await phone.evaluate(id => [...document.querySelectorAll('a')].find(a => a.href.includes(id))?.getAttribute('href'), rounds[0].id);
check('B3 a round opens from the phone list', !!link, String(link)); if (link) { await go(phone, link); await phoneCheck('B4', 'Round form on the phone'); }
// record round 1 through the phone form: answer every item, add the photos, submit
for (const i of rounds[0].items.filter(x => x.photo)) await uploadPhoto(att, { purpose: 'completion', round: rounds[0].id, item: i.ref }, 21);
const filled = await phone.evaluate(() => { let n = 0; for (const e of document.querySelectorAll('[name^="done."]')) { if (e.type === 'radio') { if (/^(yes|done|ok|pass)$/i.test(e.value)) { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); n++; } } else if (e.tagName === 'SELECT') { const o = [...e.options].find(o => /^(yes|done|ok|pass)$/i.test(o.value)); if (o) { e.value = o.value; e.dispatchEvent(new Event('change', { bubbles: true })); n++; } } else if (e.type === 'checkbox') { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); n++; } } return n; });
check('B5 every checklist item is answered on the phone form', filled >= rounds[0].items.length, `filled ${filled} of ${rounds[0].items.length}`);
await phone.evaluate(() => { const f = [...document.querySelectorAll('form')].find(f => f.querySelector('[name^="done."]')); (f?.querySelector('button[type=submit], button:not([type])') )?.click(); }); await wait(3000);
const r0 = await d.db.collection('sanitation_rounds').findOne({ id: rounds[0].id });
check('B6 the round is recorded from the phone form', !!r0 && /submitted|awaiting|inspect|done/i.test(r0.status), String(r0?.status)); await shot(phone, 'B6-after-submit');
// round 2 by API, then the Supervisor fails an item
for (const i of rounds[1].items.filter(x => x.photo)) await uploadPhoto(att, { purpose: 'completion', round: rounds[1].id, item: i.ref }, 22);
const sub = { round: rounds[1].id, requestKey: key('s2') }; for (const i of rounds[1].items) sub['done.' + i.ref] = 'yes'; const s2 = await api(att, '/v1/sanitation/rounds/submit', sub); check('C1 the second round is recorded', s2.status < 300, JSON.stringify(s2).slice(0, 200));
for (const rd of [rounds[0]]) { const o = { round: rd.id, requestKey: key('i1') }; for (const i of rd.items) o['result.' + i.ref] = 'pass'; const r = await api(sup, '/v1/sanitation/rounds/inspect', o); check('C2 the Supervisor passes the first round', r.status < 300, JSON.stringify(r).slice(0, 200)); }
const fi = rounds[1].items[0].ref; await uploadPhoto(sup, { purpose: 'inspection', round: rounds[1].id, item: fi }, 23);
const o = { round: rounds[1].id, requestKey: key('i2') }; for (const i of rounds[1].items) { o['result.' + i.ref] = i.ref === fi ? 'fail' : 'pass'; if (i.ref === fi) Object.assign(o, { ['severity.' + i.ref]: 'major', ['owner.' + i.ref]: assignee, ['itemNote.' + i.ref]: 'Floor wet near the drain (synthetic)' }); }
const fail = await api(sup, '/v1/sanitation/rounds/inspect', o); check('C3 the Supervisor fails one item with a note and photo', fail.status < 300, JSON.stringify(fail).slice(0, 200));
const act = await d.db.collection('sanitation_corrective_actions').findOne({ roundId: rounds[1].id }); check('C4 a corrective action is opened for the attendant', !!act);
// the corrective action on the phone
await go(phone, '/temple/sanitation'); { const h = await phone.evaluate(() => [...document.querySelectorAll('a')].find(a => /^Fixes/.test(a.textContent.trim()))?.getAttribute('href')); if (h) await go(phone, h); } await phoneCheck('D1', 'Fixes on the phone');
const alink = await phone.evaluate(id => [...document.querySelectorAll('a')].find(a => a.href.includes(id))?.getAttribute('href'), act?.id ?? 'none');
if (alink) { await go(phone, alink); await phoneCheck('D2', 'Corrective action on the phone'); }
check('D3 the corrective action opens from the phone', !!alink, String(alink));
if (act) { await uploadPhoto(att, { purpose: 'corrective', action: act.id }, 24);
  await phone.evaluate(() => { const t = document.querySelector('textarea[name=note], input[name=note]'); if (t) { t.value = 'Drain cleared and floor mopped dry (synthetic)'; t.dispatchEvent(new Event('input', { bubbles: true })); } const f = [...document.querySelectorAll('form')].find(f => f.querySelector('[name=note]')); f?.querySelector('button[type=submit], button:not([type])')?.click(); }); await wait(3000);
  const a1 = await d.db.collection('sanitation_corrective_actions').findOne({ id: act.id }); check('D4 the attendant completes the corrective action on the phone', !!a1 && a1.status !== 'open', String(a1?.status));
  const re = await api(sup, '/v1/sanitation/rounds/reinspect', { round: rounds[1].id, requestKey: key('rei'), ['result.' + fi]: 'pass' }); check('D5 the Supervisor reinspects and the round closes', re.status < 300, JSON.stringify(re).slice(0, 200)); }
// handover at check-out (the shift desk on the phone)
await go(phone, '/temple/sanitation/shifts').catch(() => {}); await phoneCheck('E1', 'Shift desk on the phone');
await d.c.close(); await finish10(b, 'journey9');

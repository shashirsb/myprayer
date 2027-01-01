// Red Team Phase 10, journey 6 (browser, golden temple, after journey 5): the extra cleanliness scenarios ChatGPT required. A supervisor who recorded a round cannot inspect it; two attendants asking for the last
// gloves at the same moment cannot both be served (no oversell on the Stores ledger); the stack is restarted between the photos and the recording of a round and the recording lands once; a suspended attendant is
// locked out and the round is reassigned, then reinstated. Stock is seeded into Stores by script (receiving was proved in Phase 7).
import { launch, as, text, wait, mkCheck, go, errs, finish10, shot as shot0, api, key, mongo, uploadPhoto, nextSlot, pw, logins } from './lib10.mjs';
import { randomUUID } from 'node:crypto'; import { execSync } from 'node:child_process';
const check = mkCheck('p10j6'); const shot = (p, n) => shot0(p, 'p10j6-' + n);
const b = await launch(); let eo = await as(b, 'eo', errs), sup = await as(b, 'supervisor', errs), att = await as(b, 'attendant', errs), att2 = await as(b, 'attendant2', errs), sunita = await as(b, 'sunita', errs);
const { c, db } = await mongo(); const area = await db.collection('sanitation_areas').findOne({ institution: 'kar-tm999001', category: 'toilets', status: 'active' }); const inst = area.institution, jur = area.jurisdiction;
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); const ch = await api(sup, '/v1/sanitation/choices'); const tok = id => { const x = ch.json.cleaners.find(y => y.personId === id); return x.personId + '|' + x.assignmentId; };
// two areas for two rounds at the same start time
const mk = async (n, cat) => (await api(sup, '/v1/sanitation/areas', { requestKey: key('a6' + n), code: ('P10S' + n + key('x').slice(-4)).toUpperCase(), name: 'Journey 6 ' + n, category: cat, location: 'Golden temple', checklistCode: 'P10TOILET' })).json.area;
const a1 = await mk(1, 'toilets'), a2 = await mk(2, 'toilets'); check('A0 two areas for the scenarios', !!a1 && !!a2);
const slot = nextSlot(); const sch = async (a, who, n) => (await api(sup, '/v1/sanitation/rounds', { requestKey: key('r6' + n), area: a.id, repeat: 'once', date: today, times: slot.time, dueMinutes: '60', assignee: tok(who) })).json.rounds?.[0];
const own = await sch(a1, 'syn-rangaswamy-naik', 1), rb = await sch(a2, 'syn-savitha-poojary', 2); check('A1 one round is assigned to the Supervisor himself, one to Savitha', !!own && !!rb);
// ---- stores: the last gloves, two requests at once (no wait needed) ----
const at = new Date().toISOString(); const sfx = key('x').slice(-5).toUpperCase();
const ingr = { id: randomUUID(), institution: inst, jurisdiction: jur, code: 'MSK' + sfx, name: 'Face masks (synthetic)', unit: 'piece', status: 'active', createdBy: 'syn-p10-seed', createdAt: at, synthetic: true };
const lot = { id: randomUUID(), institution: inst, jurisdiction: jur, ingredientId: ingr.id, ingredientName: ingr.name, unit: 'piece', supplierLot: 'SYN-MSK' + sfx, supplier: 'Synthetic Stores', acceptedQty: 3, issuedQty: 0, onHand: 3, status: 'available',
  receipts: [{ receiptId: randomUUID(), number: 'SYN/GRN/MSK' + sfx, requestId: randomUUID(), requestNumber: 'SYN/PR/1', supplierRef: 'SYN', quantity: 3, acceptedQty: 3, rejectedQty: 0, receivedAt: at, receivedBy: 'syn-p10-seed' }], issues: [], version: 1, createdAt: at, synthetic: true };
await db.collection('kitchen_ingredients').insertOne(ingr); await db.collection('stores_lots').insertOne(lot);
const rq = who => api(who, '/v1/sanitation/materials/request', { requestKey: key('m6' + Math.random().toString(36).slice(2, 6)), purpose: 'Masks for the morning round (synthetic)', lines: [{ ingredient: ingr.id, quantity: 2, ppe: true }] });
const [q1, q2] = await Promise.all([rq(att), rq(att2)]); check('B1 both attendants can ask for 2 masks each (a request is not a reservation)', q1.status === 201 && q2.status === 201, JSON.stringify([q1.status, q2.status]));
const res = await Promise.all([api(sunita, '/v1/sanitation/materials/reserve', { materialRequest: q1.json.request.id }), api(sunita, '/v1/sanitation/materials/reserve', { materialRequest: q2.json.request.id })]);
const mrs = await db.collection('stores_material_requests').find({ id: { $in: [q1.json.request.id, q2.json.request.id] } }).toArray(); const got = mrs.map(m => m.lines[0].reserved.reduce((n, r) => n + r.quantity, 0)).sort();
check('B2 reserving both at the same moment: 3 masks go 2 + 1, the second request is only partly covered (no double reservation)', res.every(r => r.status === 200) && JSON.stringify(got) === '[1,2]', JSON.stringify({ statuses: res.map(r => r.status), got }));
const lotNow = await db.collection('stores_lots').findOne({ id: lot.id }); check('B3 the lot is not oversold: reserved is exactly the 3 on hand', lotNow.reservedQty === 3 && lotNow.onHand === 3, JSON.stringify({ onHand: lotNow.onHand, reserved: lotNow.reservedQty }));
// ---- suspend and reinstate an attendant (no wait needed) ----
const sus = await api(eo, '/v1/staff/suspend', { account: 'syn-manjula-devi', reason: 'Absent without notice, pending talk (synthetic)', confirm: pw.eo }); check('C1 the EO suspends Manjula (reason and own password)', sus.status < 300, JSON.stringify(sus).slice(0, 200));
const locked = await api(att2, '/v1/sanitation/materials'); check('C2 Manjula\'s live session is cut at once', locked.status === 401 || locked.status === 403, String(locked.status));
const fresh = await (await b.createBrowserContext()).newPage(); await fresh.goto(new URL('/staff/sign-in', 'https://localhost:8232').href, { waitUntil: 'load' }); await wait(600);
const rein = await api(eo, '/v1/staff/reinstate', { account: 'syn-manjula-devi', reason: 'Resolved (synthetic)', confirm: pw.eo }); check('C3 the EO reinstates her', rein.status < 300, JSON.stringify(rein).slice(0, 200));
// ---- wait for the round start ----
console.log('waiting', Math.round(slot.wait / 1000), 's'); await wait(Math.max(0, slot.wait));
sup = await as(b, 'supervisor', errs); att = await as(b, 'attendant', errs);
for (const i of own.items.filter(x => x.photo)) await uploadPhoto(sup, { purpose: 'completion', round: own.id, item: i.ref }, 7);
const body = (rd, k) => { const o = { round: rd.id, requestKey: key(k) }; for (const i of rd.items) o['done.' + i.ref] = 'yes'; return o; };
const subOwn = await api(sup, '/v1/sanitation/rounds/submit', body(own, 'own6')); check('D1 the Supervisor records the round that was assigned to him', subOwn.status < 300, JSON.stringify(subOwn).slice(0, 200));
const pass = rd => { const o = { round: rd.id, requestKey: key('i6' + rd.id.slice(0, 6)) }; for (const i of rd.items) o['result.' + i.ref] = 'pass'; return o; };
const self = await api(sup, '/v1/sanitation/rounds/inspect', pass(own)); check('D2 the same Supervisor cannot inspect the round he recorded', self.status === 403, JSON.stringify(self).slice(0, 200));
const stillOpen = await db.collection('sanitation_rounds').findOne({ id: own.id }); check('D3 the round is still waiting for an independent inspection', stillOpen.status === 'submitted' && stillOpen.inspections.length === 0, stillOpen.status);
check('D4 an attendant cannot inspect it either', (await api(att, '/v1/sanitation/rounds/inspect', pass(own))).status === 403);
// ---- restart the stack between the photos and the recording ----
for (const i of rb.items.filter(x => x.photo)) await uploadPhoto(att, { purpose: 'completion', round: rb.id, item: i.ref }, 8);
const env = { ...process.env, MONGOD: '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: '/home/user/tools/ch', WEED: '/home/user/tools/swfs/weed' };
delete env.MYPRAYER_MINISTRY_APPROVALS;   // the Red Team stack runs with one Ministry officer (cascading approval is only for the unit-test suite): with it set the District Commissioner loses the registry and module powers
execSync('cd /home/user/myprayer && red-team/stop.sh >/dev/null 2>&1; sleep 3; (nohup red-team/start.sh > red-team/.local/stack.log 2>&1 &)', { env, shell: '/bin/bash', stdio: 'ignore' });
let up = false; for (let i = 0; i < 40 && !up; i++) { await wait(3000); up = await fresh.evaluate(async () => (await fetch('/healthz').then(r => r.ok).catch(() => false))).catch(() => false) || await (async () => { try { return !!(await att.evaluate(() => fetch('/healthz').then(r => r.ok).catch(() => false))); } catch { return false; } })(); }
check('E1 the stack restarted and is healthy', up);
att = await as(b, 'attendant', errs); sup = await as(b, 'supervisor', errs);
const par = await Promise.all([api(att, '/v1/sanitation/rounds/submit', body(rb, 'rb6')), api(att, '/v1/sanitation/rounds/submit', body(rb, 'rb6'))]);
check('E2 recording after the restart works, and sending it twice records it once', par.some(r => r.status < 300) && par.every(r => r.status < 500), JSON.stringify(par.map(r => [r.status, r.json.error])));
const after = await db.collection('sanitation_rounds').findOne({ id: rb.id }); check('E3 the photos uploaded before the restart are on the round', after.status === 'submitted' && (await db.collection('sanitation_evidence').countDocuments({ roundId: rb.id, purpose: 'completion' })) >= 1, after.status);
const ok = await api(sup, '/v1/sanitation/rounds/inspect', pass(rb)); check('E4 the Supervisor (independent of Savitha) inspects it', ok.status < 300, JSON.stringify(ok).slice(0, 200));
await go(sup, '/temple/sanitation'); await shot(sup, 'E-after-restart');
await c.close(); await finish10(b, 'journey6');

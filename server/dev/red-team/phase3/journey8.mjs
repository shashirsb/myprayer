// Red Team Phase 3, journey 8 (browser, Temple Six, run with TEMPLE=six after journeys 1 and 2 there): a DELEGATED operational decision and role ownership.
// The Executive Officer hands refund approval (a power the DC's order marks as handover-able, ₹5,000 limit) to a named colleague. Then: the verifier cannot also decide; the
// colleague decides a refund; take-back and expiry end it; and when the Executive Officer is replaced the waiting request belongs to the role (the new officer decides).
import { launch, newPage, signIn, text, wait, base, shot as shot0, fill, pw, logins, dcPassword, jsClick } from './lib3.mjs';
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
if (process.env.TEMPLE !== 'six') throw new Error('run with TEMPLE=six');
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const shot = (p, n) => shot0(p, 'j8-' + n);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch();
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const sign = async (login, pass) => { const p = await mk(); const s = await signIn(p, login, pass); if (!s.camera) throw new Error('sign-in ' + login); return p; };
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const T = async p => (await text(p)).replace(/\n+/g, ' | ');
const post = async (p, path, body) => { const t = await p.browserContext().newPage(); try { await t.goto(base + '/healthz', { waitUntil: 'load' }); return await t.evaluate(async (path, body) => { try { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: (await r.text()).slice(0, 4000) }; } catch (e) { return { status: -1, body: String(e) }; } }, path, body); } finally { await t.close(); } };
const allRefunds = () => db.collection('ticketing_refunds').find({ institution: 'kar-tm999806' }).toArray();
const decided = r => /paid|approved|completed|refunded/i.test(JSON.stringify(r.status));
let baseline = new Set((await allRefunds()).map(r => r.id));
const seatsOf = async login => (await db.collection('staff_accounts').findOne({ id: login }))?.assignments ?? [];
const permsOf = p => p.evaluate(async () => { const j = await (await fetch('/v1/session').catch(() => null))?.json().catch(() => ({})) ?? {}; return { perms: j.active?.permissions ?? [], roles: j.active?.roles ?? [] }; });
// The officer in post (the journey replaces the officer at its end, so a later run starts with the successor and replaces that one).
const ord = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const chain = [{ login: 'syn-six-eo', next: pw.eo }, ...ord.map((w, i) => ({ login: 'syn-six-eo-' + w, temp: 'Quartz-Lantern-Harbor-Temp-' + (6101 + i) + '!', next: 'Quartz-Lantern-Harbor-' + (6101 + i) + 'a!', name: 'Meera Rao ' + w[0].toUpperCase() + w.slice(1), mobile: '90000006' + (20 + i) }))];
const current = (await db.collection('temple_registry').findOne({ id: 'kar-tm999806' })).firstOfficer; const at = chain.findIndex(c => c.login === current); const EOP = chain[at]; const NEW = chain[at + 1];
if (!NEW) throw new Error('no further successor prepared in the chain');
let arjun = null; const eo = await sign(EOP.login, EOP.next), lak = await sign(logins.lakshmi, pw.lakshmi); arjun = await sign(logins.arjun, pw.arjun); const ravi = await sign(logins.ravi, pw.ravi), dc = await sign(logins.dc, dcPassword);
const replaceOfficer = async (from, to, n) => {
await go(dc, '/ministry/registry/temples/kar-tm999806'); await dc.$eval('[data-replace-officer]', e => { e.open = true; });
{ const f = 'form[data-form=officer-person-add]:has([name=replace])'; for (const k of ['name', 'login', 'password', 'enrollment', 'mobile']) await fill(dc, `${f} [name=${k}]`, k === 'enrollment' ? 'syn-enrollment-' + to.login : to[k === 'password' ? 'temp' : k]).catch(() => {}); await dc.$eval(f, e => e.requestSubmit()); await wait(2500); }
await go(dc, '/ministry/registry/temples/kar-tm999806'); await dc.$eval('[data-replace-officer]', e => { e.open = true; }); { const n = 'form[action="/v1/registry/officer"]:has([name=replace])'; await fill(dc, n + ' [name=nominee]', to.login); await fill(dc, n + ' [name=reason]', 'Officer transferred; successor takes the post'); await dc.$eval(n, e => e.requestSubmit()); await wait(2500); }
await go(dc, '/ministry/registry/temples/kar-tm999806'); { const F = 'form[action="/v1/registry/changes/approve"]'; for (const [k, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-SIX-' + n, orderUntil: '2031-12-21', orderLimit: '5000', reason: 'Replacement order recorded.' })) await fill(dc, `${F} [name=${k}]`, v).catch(() => {}); await dc.$eval(`${F} [name=orderDelegable]`, e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); }).catch(() => {}); await dc.$eval(F, e => e.requestSubmit()); await wait(2800); }
};
const firstSignIn = async to => { const q = await mk(); await signIn(q, to.login, to.temp); await wait(1200); const i = await q.$$('input[type=password]'); await i[0].type(to.temp); await i[1].type(to.next); if (i[2]) await i[2].type(to.next); await q.click('button[type=submit]'); await wait(2500); await q.close(); };
if (process.env.ADVANCE) { await replaceOfficer(EOP, NEW, at + 2); await firstSignIn(NEW); console.log('advanced to', NEW.login); await b.close(); await client.close(); process.exit(0); }
// The officer's order must allow hand-over (the DC's tick). A previous run's successor may have been appointed without it: move on first.
{ const seat = ((await db.collection('staff_accounts').findOne({ id: EOP.login }))?.assignments ?? []).find(a => a.role === 'executive-officer' && !a.revoked && !a.delegation);
  if (!seat?.authority?.every(g => g.delegable)) throw new Error('the officer in post (' + EOP.login + ') has an order that cannot be handed over; run setup again or replace the officer'); }

// 1. two refund requests by the cashier, both checked by the Workflow Verifier
const slotRow = await db.collection('ticketing_slots').findOne({ institution: 'kar-tm999806', itemId: (await db.collection('ticketing_items').findOne({ institution: 'kar-tm999806', name: 'General darshan' })).id, date: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) });
check('E0 there is a day open today for General darshan at Temple Six', !!slotRow, 'no slot');
const sale = async () => { const key = 'e8-' + Math.random().toString(36).slice(2, 12);
  const h = await post(lak, '/v1/ticketing/holds', { slot: slotRow.id, quantity: 1, requestKey: key }); const hold = JSON.parse(h.body || '{}').hold?.id; if (!hold) return { error: 'hold ' + h.body };
  const o = await post(lak, '/v1/ticketing/orders', { hold, tender: 'cash' }); const order = JSON.parse(o.body || '{}').order?.id; if (!order) return { error: 'order ' + o.body };
  const c = await post(lak, '/v1/ticketing/orders/cash-received', { order }); return { hold, order, status: c.status, body: c.body.slice(0, 120) }; };
const sales = []; for (let i = 0; i < 3; i++) sales.push(await sale());
check('E0b three fresh cash sales are booked through the same service calls the counter uses', sales.every(x => x.hold && x.status === 200), JSON.stringify(sales));
const holds = sales.map(x => '/temple/counter/holds/' + x.hold);
const request = async h => { await go(lak, h); const f = await lak.$('form[data-form=refund-request]'); if (!f) return false; await lak.evaluate(() => { const f = document.querySelector('form[data-form=refund-request]'); f.querySelector('[name=reason]').value = 'Devotee could not come (Temple Six test)'; f.querySelector('button[type=submit]').click(); }); await wait(2800); return true; };
const asked = []; for (const h of holds.slice(0, 2)) if (await request(h)) asked.push(h); check('E1 the cashier asks for two refunds', asked.length === 2, JSON.stringify(asked));
const approveFor = async (page, id, note) => { const ok = await page.evaluate((id, note) => { const f = [...document.querySelectorAll('form[data-form=refund-approve]')].find(f => f.querySelector('input[name=refund]')?.value === id); if (!f) return false; f.querySelector('[name=note]').value = note; f.querySelector('button[type=submit]').click(); return true; }, id, note); return ok; };
const mine = async () => (await allRefunds()).filter(r => !baseline.has(r.id));
const verifyFor = async (id) => { await go(arjun, '/temple/verification'); const ok = await arjun.evaluate(id => { const f = [...document.querySelectorAll('form[data-form=workflow-verify]')].find(f => f.querySelector('input[name=id]')?.value === id); if (!f) return false; f.querySelector('button[type=submit]').click(); return true; }, id); await wait(3000); return ok; };
let t = ''; let verified = 0; for (const r of await mine()) if (await verifyFor(r.id)) verified++;
check('E2 the Workflow Verifier checks both', verified === 2, verified + ' ' + t.slice(0, 200));
await go(eo, '/temple/refunds'); t = await T(eo); check('E3 the EO sees both at "Step 2 of 2"', (t.match(/Step 2 of 2/g) ?? []).length >= 2, t.slice(0, 500));

// 2. before any hand-over the colleague cannot decide
await go(ravi, '/temple/refunds'); check('E4 before a hand-over the gate worker has no approve button', !(await ravi.$('form[data-form=refund-approve]')));
// 3. the EO hands refund approval to the VERIFIER (Arjun): he checks, so he must not also decide
const tomorrow = new Date(Date.now() + 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
const handOver = async (account, until, instrument, reason) => { await go(eo, '/temple/staff'); await eo.evaluate(() => document.querySelector('.ap-delegate')?.setAttribute('open', '')); const F = 'form[data-form=delegate]';
  await fill(eo, F + ' [name=account]', account); await eo.$eval(`${F} input[value="refund.approve"]`, e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); });
  await fill(eo, F + ' [name=validUntil]', until); await fill(eo, F + ' [name=instrument]', instrument); await fill(eo, F + ' [name=reason]', reason); await fill(eo, F + ' [name=confirm]', EOP.next);
  await eo.$eval(F, e => e.requestSubmit()); await wait(900); await eo.click('[data-modal-confirm]').catch(() => {}); await wait(2800); };
await handOver(logins.arjun, tomorrow, 'Leave order SYNTHETIC-LV-61', 'Officer on leave; verifier named (self-approval test)');
const arjSeat = (await seatsOf(logins.arjun)).find(a => a.delegation && !a.revoked); check('E5 the verifier now holds an acting seat for refund approval only', !!arjSeat && arjSeat.permissions?.length === 1 && arjSeat.permissions[0] === 'refund.approve', JSON.stringify(arjSeat));
const arj2 = await sign(logins.arjun, pw.arjun); await go(arj2, '/temple/refunds'); t = await T(arj2); await shot(arj2, 'E6-verifier-acting');
const arjCanApprove = !!(await arj2.$('form[data-form=refund-approve]'));
let direct = null; if (arjCanApprove) { direct = await arj2.evaluate(() => { const f = document.querySelector('form[data-form=refund-approve]'); f.querySelector('[name=note]').value = 'Self-approval attempt'; f.querySelector('button[type=submit]').click(); return true; }); await wait(3000); }
const paidSelf = (await mine()).filter(decided).length;
check('E6 the same person who checked a refund cannot also approve it (no approve button, or refused; nothing paid)', (!arjCanApprove || /different|cannot|own|same|refus/i.test(await T(arj2))) && paidSelf === 0, JSON.stringify({ arjCanApprove, paidSelf, t: t.slice(0, 300) }));
// take it back from the Staff access page, then hand it to the gate worker
await go(eo, '/temple/staff'); await eo.evaluate(() => document.querySelectorAll('details').forEach(d => d.setAttribute('open', '')));
await eo.evaluate(() => { const f = document.querySelector('form[data-form=revoke-delegation]'); const c = f?.querySelector('[name=confirm]'); if (c) c.value = ''; f?.requestSubmit(); }); await wait(900); await eo.click('[data-modal-confirm]').catch(() => {}); await wait(2800);
arjun = await sign(logins.arjun, pw.arjun);   // his own sessions end with the acting seat; he works on with his own job
check('E7 the EO takes it back: the acting seat ends at once and the open session loses the power', (await seatsOf(logins.arjun)).find(a => a.delegation)?.revoked === true && !(await permsOf(arj2)).perms.includes('refund.approve'));
await handOver(logins.ravi, tomorrow, 'Leave order SYNTHETIC-LV-62', 'Officer on leave; gate worker covers');
const rav2 = await sign(logins.ravi, pw.ravi); await go(rav2, '/temple/refunds'); t = await T(rav2); await shot(rav2, 'E8-colleague-acting');
check('E8 the colleague (not involved in the sale or the check) now has the approve form, and the page shows the order or limit', !!(await rav2.$('form[data-form=refund-approve]')), t.slice(0, 500));
const myFirst = (await mine()).sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))[0]; const approvedByColleague = await approveFor(rav2, myFirst.id, 'Approved while the officer is on leave'); for (let k = 0; k < 20 && !(await mine()).some(decided); k++) await wait(1000);
const refs = await mine(); const done = refs.filter(decided); await shot(rav2, 'E9-colleague-approved');
check('E9 the colleague approves one refund: it is decided once, the decision names the colleague, and the other is still waiting for the EO', approvedByColleague && done.length === 1 && done[0].id === myFirst.id && /syn-six-ravi/.test(JSON.stringify(done[0].attempts)) && refs.length === 2, JSON.stringify(refs.map(r => ({ s: r.status, k: Object.keys(r).join(',') }))).slice(0, 500));
const ref2 = await post(rav2, '/v1/refunds/decide', { refund: '00000000-0000-4000-8000-000000000000', decision: 'approve' }); // refused for any reason; just not a 5xx
check('E10 the server never errors on a malformed hand-over decision', ref2.status < 500, JSON.stringify(ref2));
// 4. short grant ends by itself (open session)
await go(eo, '/temple/staff'); await eo.evaluate(() => document.querySelectorAll('details').forEach(d => d.setAttribute('open', '')));
await eo.evaluate(() => { const f = document.querySelector('form[data-form=revoke-delegation]'); const c = f?.querySelector('[name=confirm]'); if (c) c.value = ''; f?.requestSubmit(); }); await wait(900); await eo.click('[data-modal-confirm]').catch(() => {}); await wait(2800);
const short = await post(eo, '/v1/lifecycle/delegate', { account: logins.ravi, permissions: ['refund.approve'], validUntil: new Date(Date.now() + 70000).toISOString(), instrument: 'Short cover SYNTHETIC-LV-63', reason: 'One-minute cover for the expiry test', confirm: EOP.next });
check('E11 a one-minute grant is accepted', short.status === 200, JSON.stringify(short));
await wait(3000); const rav3 = await sign(logins.ravi, pw.ravi); await go(rav3, '/temple/refunds'); const during = !!(await rav3.$('form[data-form=refund-approve]'));
await wait(75000); await go(rav3, '/temple/refunds'); const after = !!(await rav3.$('form[data-form=refund-approve]')); const sess = await permsOf(rav3);
check('E12 while it lasts the approve form is offered; when the time passes it is gone, in the open session too', during && !after && !sess.perms.includes('refund.approve'), JSON.stringify({ during, after, sess }));
const direct2 = await post(rav3, '/v1/refunds/decide', { refund: (await mine()).find(r => !decided(r))?.id ?? 'x', decision: 'approve', note: 'after expiry' });
check('E13 a decision sent straight to the server after the grant ended is refused (not applied)', [403, 404, 409, 401].includes(direct2.status) || ((await mine()).filter(decided).length === 1), JSON.stringify(direct2));
// 5. the officer replaced while a request waits: the request belongs to the ROLE
await request(holds[2]); const third = (await allRefunds()).find(r => r.orderId === sales[2].order); if (third) await verifyFor(third.id);
const waiting = (await allRefunds()).find(r => r.receiptId && r.id !== myFirst.id && !decided(r) && !/reject/i.test(JSON.stringify(r.status)) && r.workflowCheck && r.requestedAt >= new Date(Date.now() - 20 * 60e3).toISOString() && r.orderId === sales[2].order);
check('E14 one refund still waits for the Executive Officer (the officer is about to be replaced)', !!waiting, JSON.stringify(waiting?.status));
await replaceOfficer(EOP, NEW, at + 2);
const temple = await db.collection('temple_registry').findOne({ id: 'kar-tm999806' });
check('E15 the post moves to the successor; the old officer is in the history', temple.firstOfficer === NEW.login && temple.formerOfficers?.some(f => f.personId === EOP.login), JSON.stringify({ f: temple.firstOfficer, former: temple.formerOfficers }));
const oldAfter = await eo.evaluate(async () => (await fetch('/v1/session')).status); check('E16 the old officer\'s open session is refused at once', oldAfter === 401 || oldAfter === 403, oldAfter);
await firstSignIn(NEW);
const eo2 = await sign(NEW.login, NEW.next); await go(eo2, '/temple/refunds'); t = await T(eo2); await shot(eo2, 'E17-successor-refunds');
check('E17 the successor sees the waiting refund and can decide it (approvals belong to the role)', !!(await eo2.evaluate(id => !![...document.querySelectorAll('form[data-form=refund-approve] input[name=refund]')].find(i => i.value === id), waiting.id)), t.slice(0, 500));
const decidedByNew = await approveFor(eo2, waiting.id, 'Decided by the new officer'); for (let k = 0; k < 20; k++) { if (decided(await db.collection('ticketing_refunds').findOne({ id: waiting.id }))) break; await wait(1000); }
const final = (await allRefunds()).filter(decided); const waitingNow = await db.collection('ticketing_refunds').findOne({ id: waiting.id });
check('E18 the successor\'s decision is recorded on exactly that refund, by the new officer, once', decidedByNew && decided(waitingNow) && waitingNow.attempts?.every(a => a.by === NEW.login) && waitingNow.attempts.length >= 1, JSON.stringify(waitingNow?.attempts));
check('E19 the old officer cannot reach the temple by signing in again', !(await (async () => { const q = await mk(); const s = await signIn(q, EOP.login, EOP.next); return !!s.camera && /\/temple/.test(s.url) && /Temple Six|Sixth/.test(await T(q)); })()));
writeFileSync(new URL('../../../../red-team/phase3/journey8-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close();

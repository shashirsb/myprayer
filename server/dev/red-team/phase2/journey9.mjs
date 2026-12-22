// Red Team Phase 2 journey 9 (browser, DISPOSABLE): delegation end to end. The department's order for the Executive Officer says whether the powers may
// be handed over (a tick the DC sets when approving the appointment, off by default). The officer then hands a decision power (refund approval) to a named
// colleague through the Staff access page; the colleague signs in and holds it next to their own job, cannot pass it on, cannot touch role approvals
// (those never leave the officer), loses it the moment it is taken back and by itself when it ends. No module is enabled in a disposable temple, so
// exercising an actual refund decision is covered by the server tests (amount limit, own request, expiry) and by each module's own regression. Disposable temple kar-tm999793; removed again by
// dev/red-team/discard-disposable.mjs. The short-expiry grant uses the same endpoint the page uses (the page's date field starts tomorrow).
// Writes red-team/phase2/journey9-report.json.
import { MongoClient } from 'mongodb';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, newPage, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
const OUT = new URL('../../../../red-team/phase2/shots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const log = []; let pass = 0, fail = 0;
const check = (id, name, ok, info = '') => { (ok ? pass++ : fail++); log.push({ id, name, ok: !!ok, info: ok ? '' : String(info).slice(0, 500) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ' :: ' + String(info).slice(0, 500)}`); };
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const errs = [];
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const inOk = r => !!r.camera && /\/(temple|ministry|staff)/.test(r.url);
const body = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const submit = (p, sel) => p.$eval(sel, e => e.requestSubmit());
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(1000); };
const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' });
const post = async (p, path, bodyObj) => { await p.goto(base + '/temple', { waitUntil: 'load' }); await wait(700); return p.evaluate(async (path, bodyObj) => { try { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bodyObj) }); return { status: r.status, body: (await r.text()).slice(0, 300) }; } catch (e) { return { status: -1, body: String(e) }; } }, path, bodyObj); };
const seatsOf = async login => (await db.collection('staff_accounts').findOne({ id: login }))?.assignments ?? [];
const ID = 'kar-tm999793';
const T = { name: 'Synthetic Delegation Temple', official_kn: 'ಪರೀಕ್ಷಾ ನಿಯೋಗ ದೇವಾಲಯ', itms: 'TM999793', internal_tid: '999793', source_url: 'https://itms.kar.nic.in/synthetic/TM999793', muzrai_grade: 'C',
  main_deity_normalized: 'Ganesha', main_swamy_en: 'Synthetic delegation', district: 'Mysuru', taluk: 'Mysuru', revenue_village: 'Synthetic Village 6',
  address_verified: '6 Delegation Road, Mysuru (fictional)', address_raw_itms: '6 Delegation Road, Mysuru', pincode: '570002', reason: 'Disposable Red Team delegation scenario' };
const P = {
  eo: { name: 'Delegating Officer', login: 'syn-deleg-eo', temp: 'Quartz-Lantern-Harbor-Temp-9001!', next: 'Quartz-Lantern-Harbor-9001a!', mobile: '9000000991' },
  admin: { name: 'Delegation Administrator', login: 'syn-deleg-admin', temp: 'Marble-Falcon-River-Temp-9002!', next: 'Marble-Falcon-River-9002b!', mobile: '9000000992' },
  acting: { name: 'Acting Colleague', login: 'syn-deleg-acting', temp: 'Pepper-Violet-Dune-Temp-9003x', next: 'Pepper-Violet-Dune-9003c!', mobile: '9000000993' },
  p1: { name: 'Delegation Pending One', login: 'syn-deleg-pend1', temp: 'Saffron-Harbor-Quill-Temp-9004!', mobile: '9000000994' },
  p2: { name: 'Delegation Pending Two', login: 'syn-deleg-pend2', temp: 'Saffron-Harbor-Quill-Temp-9005!', mobile: '9000000995' },
  p3: { name: 'Delegation Pending Three', login: 'syn-deleg-pend3', temp: 'Saffron-Harbor-Quill-Temp-9006!', mobile: '9000000996' },
};
const changePassword = async (login, temp, next) => { const q = await mk(); await signIn(q, login, temp); await wait(1200); const i = await q.$$('input[type=password]'); await i[0].type(temp); await i[1].type(next); if (i[2]) await i[2].type(next);
  await q.click('button[type=submit]'); await wait(2500); await q.close(); };
const photo = async (page, name, login) => { // the EO adds a controlled fixture photo on the person's page (this stack has no live face model)
  await go(page, '/temple/users');
  const href = await page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, name);
  if (!href) return false; await go(page, href); if (await page.$('[data-has-photo]')) return href;
  const jpg = `/tmp/face-${login}.jpg`; const sp = await b.newPage(); await sp.setViewport({ width: 480, height: 480 });
  await sp.setContent(`<body style="margin:0;background:#e8c9a0"><div style="width:480px;height:480px;position:relative"><div style="position:absolute;left:140px;top:90px;width:200px;height:260px;border-radius:50%;background:#${Math.abs([...login].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)).toString(16).padStart(6, '0').slice(0, 6)}"></div></div></body>`);
  await sp.screenshot({ path: jpg, type: 'jpeg', quality: 90 }); await sp.close();
  const input = await page.$('[data-staff-photo] input[type=file]'); await input.uploadFile(jpg); await wait(900); await page.click('[data-photo-save]'); await wait(2500); return href; };
const addPerson = async (page, pp, roles) => { await go(page, '/temple/users/new'); await page.type('input[name=name]', pp.name); await page.type('input[name=mobile]', pp.mobile);
  await fill(page, 'input[name=login]', pp.login); await page.type('input[name=password]', pp.temp);
  for (const r of roles) await page.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.click('form[data-form=user-add] button[type=submit]'); await wait(2800); };
const personHref = async (page, name) => { await go(page, '/temple/users'); return page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, name); };
const reqOf = async login => db.collection('staff_roster_requests').find({ $or: [{ subjectAccountId: login }, { subject: login }] }).sort({ _id: -1 }).toArray();
const byName = n => Object.values(P).find(x => x.name === n);
const idOf = async n => (await reqOf(byName(n).login))[0]?.id;
const FORM = id => `form[data-form=user-approve] input[name=request][value="${id}"], form[data-form=roster-approve] input[name=request][value="${id}"]`;
const hasCard = async (page, name, path = '/temple/users') => { await go(page, path); const id = await idOf(name); return !!id && page.evaluate(sel => !!document.querySelector(sel), FORM(id)); };
const decideCard = async (page, name, path = '/temple/users') => { await go(page, path); const id = await idOf(name);
  const ok = await page.evaluate(sel => { const i = document.querySelector(sel); const f = i?.closest('form'); if (!f) return false; f.requestSubmit(); return true; }, FORM(id));
  if (ok) { await wait(900); await page.click('[data-modal-confirm]').catch(() => {}); await wait(2800); } return ok; };
try {
  const dc = await mk(); const s = await signIn(dc, 'syn-girish-bhat', dcPassword); check('D00', 'The DC signs in', inOk(s), JSON.stringify(s));
  // 1. temple and officer; the order is recorded with the "may be handed over" tick and a per-decision limit
  await go(dc, '/ministry/registry/onboard'); for (const [k, v] of Object.entries(T)) await fill(dc, `form [name=${k}]`, v); await dc.click('form button[type=submit]'); await wait(2500);
  await fill(dc, 'form[action="/v1/registry/changes/approve"] [name=reason]', 'Disposable delegation scenario: checked.'); await submit(dc, 'form[action="/v1/registry/changes/approve"]'); await wait(2500);
  await go(dc, '/ministry/registry/temples/' + ID); { const f = 'form[action="/v1/staff/accounts"]:not(:has([name=replace]))'; for (const k of ['name', 'login', 'password', 'enrollment', 'mobile']) await fill(dc, `${f} [name=${k}]`, k === 'enrollment' ? 'syn-enrollment-' + P.eo.login : k === 'password' ? P.eo.temp : P.eo[k]); await submit(dc, f); await wait(2500); }
  await go(dc, '/ministry/registry/temples/' + ID); { const n = 'form[action="/v1/registry/officer"]:not(:has([name=replace]))'; await fill(dc, n + ' [name=nominee]', P.eo.login); await fill(dc, n + ' [name=reason]', 'Disposable delegation EO'); await submit(dc, n); await wait(2500); }
  await go(dc, '/ministry/registry/temples/' + ID); const F = 'form[action="/v1/registry/changes/approve"]';
  const tickBox = await dc.$(`${F} [name=orderDelegable]`); check('D01', 'The DC\'s order form has the "may be handed over" tick, and it is off by default', !!tickBox && !(await tickBox.evaluate(e => e.checked)));
  for (const [k, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-DELEG-1', orderUntil: '2031-12-21', orderLimit: '5000', reason: 'Disposable order recorded.' })) await fill(dc, `${F} [name=${k}]`, v).catch(() => {});
  await dc.$eval(`${F} [name=orderDelegable]`, e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); }); await shot(dc, 'd01-order-with-handover-tick'); await submit(dc, F); await wait(2800);
  const eoSeat = (await seatsOf(P.eo.login)).find(a => a.role === 'executive-officer' && !a.revoked);
  check('D02', 'The EO\'s decisions carry the order, the ₹5,000 limit, and are marked handover-able; the officer-only ones stay as they were', !!eoSeat?.authority?.length && eoSeat.authority.every(g => g.delegable === true && g.maximumAmountMinor === 500000 && g.reference === 'SYNTHETIC-GO-DELEG-1'), JSON.stringify(eoSeat?.authority?.slice(0, 2)));
  const changePw = async pp => { const q = await mk(); await signIn(q, pp.login, pp.temp); await wait(1200); const i = await q.$$('input[type=password]'); await i[0].type(pp.temp); await i[1].type(pp.next); if (i[2]) await i[2].type(pp.next); await q.click('button[type=submit]'); await wait(2500); await q.close(); };
  await changePw(P.eo);
  const eo = await mk(); const se = await signIn(eo, P.eo.login, P.eo.next); check('D03', 'The officer signs in', inOk(se), JSON.stringify(se));
  // 2. people: an administrator (will send requests) and a colleague (will act)
  await addPerson(eo, P.admin, ['staff-administrator', 'hundi-administrator']); await addPerson(eo, P.acting, ['hundi-counter']);
  await photo(eo, P.admin.name, P.admin.login); await photo(eo, P.acting.name, P.acting.login); await changePw(P.admin); await changePw(P.acting);
  const adm = await mk(); const sd = await signIn(adm, P.admin.login, P.admin.next); check('D04', 'The administrator signs in', inOk(sd), JSON.stringify(sd));
  await addPerson(adm, P.p1, ['hundi-counter']); await addPerson(adm, P.p2, ['hundi-counter']); await addPerson(adm, P.p3, ['hundi-counter']);
  check('D05', 'Three requests wait for the Executive Officer role', await hasCard(eo, P.p1.name) && await hasCard(eo, P.p2.name) && await hasCard(eo, P.p3.name));
  // 3. before any delegation the colleague cannot decide
  const act = await mk(); const sa = await signIn(act, P.acting.login, P.acting.next); check('D06', 'The colleague signs in', inOk(sa), JSON.stringify(sa));
  check('D07', 'Before a delegation the colleague has no approve button', !(await hasCard(act, P.p1.name, '/temple/staff')));
  const r1 = (await reqOf(P.p1.login))[0]; const direct0 = await post(act, '/v1/roster/approve', { request: r1?.id ?? String(r1?._id) });
  check('D08', 'And the same request refused when sent straight to the server', direct0.status === 403, JSON.stringify(direct0));
  // 4. the officer hands a decision power (refund approval, which the DC's order marks as handover-able, with its limit) to the colleague through the Staff access page
  await go(eo, '/temple/staff'); await eo.evaluate(() => document.querySelector('.ap-delegate')?.setAttribute('open', ''));
  const boxes = await eo.$$eval('form[data-form=delegate] input[name="permissions[]"]', e => e.map(x => x.value));
  check('D09', 'The hand-over form offers the officer\'s own powers, but never the power to decide who gets a role (that stays with the officer)', boxes.includes('refund.approve') && !boxes.includes('staff.assignment.approve'), JSON.stringify(boxes));
  const F2 = 'form[data-form=delegate]'; await fill(eo, F2 + ' [name=account]', P.acting.login); await eo.$eval(`${F2} input[value="refund.approve"]`, e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); });
  const tomorrow = new Date(Date.now() + 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
  await fill(eo, F2 + ' [name=validUntil]', tomorrow); await fill(eo, F2 + ' [name=instrument]', 'Leave order SYNTHETIC-LV-9'); await fill(eo, F2 + ' [name=reason]', 'Officer attending a district meeting'); await fill(eo, F2 + ' [name=confirm]', P.eo.next);
  await shot(eo, 'd09-handover-form'); await submit(eo, F2); await wait(900); await eo.click('[data-modal-confirm]').catch(() => {}); await wait(2800);
  const given = (await seatsOf(P.acting.login)).find(a => a.delegation && !a.revoked);
  check('D10', 'The colleague holds an acting seat: only that power, ending tomorrow, with the officer\'s order and the ₹5,000 limit, the reason, and the officer named; it cannot be handed on', !!given && given.permissions.length === 1 && given.permissions[0] === 'refund.approve' && given.delegation.reason === 'Officer attending a district meeting' && given.authority?.length === 1 && given.authority.every(g => g.maximumAmountMinor === 500000 && g.delegable === false && g.reference === 'SYNTHETIC-GO-DELEG-1'), JSON.stringify(given));
  // 5. the colleague signs in: the acting job is listed with the officer's name, the power is in force; role approval is NOT among the powers
  const permsOf = async page => page.evaluate(async () => { const r = await fetch('/v1/session'); const j = await r.json(); return { status: r.status, perms: j.active?.permissions ?? [], roles: j.active?.roles ?? [], jobs: (j.assignments ?? []).map(a => a.role) }; });
  const act2 = await mk(); const sa2 = await signIn(act2, P.acting.login, P.acting.next); check('D11', 'The colleague signs in again (the acting seat joins the working seat)', inOk(sa2), JSON.stringify(sa2));
  await go(act2, '/temple'); const sess = await permsOf(act2); await shot(act2, 'd11-acting-jobs');
  check('D12', 'The colleague now holds the handed-over power next to the own job, and the job list shows the acting role', sess.perms.includes('refund.approve') && sess.roles.includes('executive-officer') && sess.roles.includes('hundi-counter'), JSON.stringify(sess));
  const r1b = (await reqOf(P.p1.login))[0]; const stillNo = await post(act2, '/v1/roster/approve', { request: r1b.id });
  check('D13', 'Role requests are still not the colleague\'s to decide: refused by the server and no approve button on the page', stillNo.status === 403 && !(await hasCard(act2, P.p1.name, '/temple/staff')), JSON.stringify(stillNo));
  check('D14', 'The officer still sees and decides the waiting requests (nothing was taken from the officer)', await hasCard(eo, P.p2.name) && await decideCard(eo, P.p1.name) && !!(await db.collection('staff_accounts').findOne({ id: P.p1.login }))?.assignments?.some(a => !a.revoked && a.role === 'hundi-counter'));
  // 6. limits: no passing it on; no other work of the officer
  const again = await post(act2, '/v1/lifecycle/delegate', { account: P.admin.login, permissions: ['refund.approve'], validUntil: tomorrow + 'T12:00:00+05:30', instrument: 'Passing on', reason: 'Trying to pass it on', confirm: P.acting.next });
  check('D15', 'The colleague cannot pass the power on to anyone', again.status === 403, JSON.stringify(again));
  const remove = await post(act2, '/v1/users/remove', { account: P.admin.login, confirm: P.acting.next });
  check('D16', 'The colleague cannot do the officer\'s other work (removing a person is refused)', remove.status === 403, JSON.stringify(remove));
  const handRole = await post(eo, '/v1/lifecycle/delegate', { account: P.admin.login, permissions: ['staff.assignment.approve'], validUntil: tomorrow + 'T12:00:00+05:30', instrument: 'Role approvals', reason: 'Trying to hand over role approvals', confirm: P.eo.next });
  check('D17', 'The officer cannot hand over the decision on who gets a role either (refused by the server)', handRole.status === 403 && /permission_not_handed_over/.test(handRole.body), JSON.stringify(handRole));
  // 7. taking it back works at once
  await go(eo, '/temple/staff'); await eo.evaluate(() => document.querySelectorAll('details').forEach(d => d.setAttribute('open', '')));
  const tb = await eo.evaluate(() => { const f = [...document.querySelectorAll('form[data-form=revoke-delegation]')][0]; if (!f) return false; const c = f.querySelector('[name=confirm]'); if (c) c.value = ''; f.requestSubmit(); return true; });
  await wait(900); await eo.click('[data-modal-confirm]').catch(() => {}); await wait(2800);
  const after = (await seatsOf(P.acting.login)).find(a => a.delegation);
  check('D18', 'The officer takes it back from the Staff access page: the acting seat ends at once', tb && after?.revoked === true, JSON.stringify([tb, after?.revoked]));
  const gone = await permsOf(act2).catch(e => ({ status: -1, err: String(e) })); await go(act2, '/temple').catch(() => {});
  const gone2 = await permsOf(act2).catch(e => ({ status: -1, err: String(e) }));
  check('D19', 'The colleague\'s already-open session loses the power straight away (no new sign-in needed)', !(gone2.perms ?? []).includes('refund.approve') && !(gone2.roles ?? []).includes('executive-officer'), JSON.stringify([gone, gone2]));
  const actW = await mk(); const sw = await signIn(actW, P.acting.login, P.acting.next); await go(actW, '/temple'); const own = await permsOf(actW);
  check('D20', 'The colleague still works as their own role', inOk(sw) && own.roles.includes('hundi-counter') && !own.perms.includes('refund.approve'), JSON.stringify(own));
  // 8. a short grant ends by itself
  const short = await post(eo, '/v1/lifecycle/delegate', { account: P.acting.login, permissions: ['refund.approve'], validUntil: new Date(Date.now() + 70000).toISOString(), instrument: 'Short cover SYNTHETIC-LV-10', reason: 'One-minute cover for the expiry test', confirm: P.eo.next });
  check('D21', 'A second, very short grant is accepted (same endpoint as the page)', short.status === 200, JSON.stringify(short));
  await wait(2000); const act3 = await mk(); await signIn(act3, P.acting.login, P.acting.next); await go(act3, '/temple'); const during = await permsOf(act3); check('D22', 'While it lasts the colleague holds the power', during.perms.includes('refund.approve'), JSON.stringify(during));
  await wait(75000);
  await go(act3, '/temple'); const afterEnd = await permsOf(act3); const rep = await mk(); await signIn(rep, P.eo.login, P.eo.next); await go(rep, '/temple/people-reports?kind=delegations'); const rt = await body(rep);
  check('D23', 'When the end time passes the power is gone by itself, in an open session too', !afterEnd.perms.includes('refund.approve') && !afterEnd.roles.includes('executive-officer'), JSON.stringify(afterEnd));
  check('D24', 'The Delegations report lists both grants with who covered for whom and why', /Acting Colleague/.test(rt) && /Delegating Officer/.test(rt) && /district meeting/.test(rt), rt.slice(0, 400));
  // 9. the officer decides what remains; everything recorded
    const audit = (await db.collection('staff_evidence').find({}).toArray()).filter(e => /delegation_(granted|revoked)/.test(JSON.stringify(e)));
  const kinds = new Set(audit.map(e => /delegation_granted/.test(JSON.stringify(e)) ? 'granted' : 'revoked'));
  check('D25', 'The grants and the take-back are in the audit trail', kinds.has('granted') && kinds.has('revoked') && audit.length >= 3, audit.length);
} catch (e) { check('ERR', 'journey crashed', false, e.stack); }
writeFileSync(new URL('../../../../red-team/phase2/journey9-report.json', import.meta.url), JSON.stringify({ pass, fail, log, errors: errs.slice(0, 40) }, null, 1));
console.log(`\n${pass} passed, ${fail} failed`); await client.close(); await b.close(); process.exit(fail ? 1 : 0);

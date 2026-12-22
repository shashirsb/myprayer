// Red Team Phase 2 journey 11 (browser, DISPOSABLE): a person moves between temples with one reference (offer, accept from the effective date, reject, withdraw), and simultaneous requests make no duplicates. The department's order for the Executive Officer says whether the powers may
// Two disposable temples (kar-tm999795 origin, kar-tm999796 destination); removed again by dev/red-team/discard-disposable.mjs. Writes red-team/phase2/journey11-report.json.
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
const post = (p, path, bodyObj) => p.evaluate(async (path, bodyObj) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bodyObj) }); return { status: r.status, body: (await r.text()).slice(0, 300) }; }, path, bodyObj);
const seatsOf = async login => (await db.collection('staff_accounts').findOne({ id: login }))?.assignments ?? [];
const mkT = (n, itms, name) => ({ name, official_kn: 'ಪರೀಕ್ಷಾ ವರ್ಗಾವಣೆ ದೇವಾಲಯ ' + n, itms, internal_tid: itms.slice(2), source_url: 'https://itms.kar.nic.in/synthetic/' + itms, muzrai_grade: 'C',
  main_deity_normalized: 'Ganesha', main_swamy_en: 'Synthetic transfer ' + n, district: 'Mysuru', taluk: 'Mysuru', revenue_village: 'Synthetic Village ' + (7 + n),
  address_verified: n + ' Transfer Road, Mysuru (fictional)', address_raw_itms: n + ' Transfer Road, Mysuru', pincode: '570002', reason: 'Disposable Red Team transfer scenario ' + n });
const T1 = { id: 'kar-tm999795', ...mkT(1, 'TM999795', 'Synthetic Transfer Origin') }, T2 = { id: 'kar-tm999796', ...mkT(2, 'TM999796', 'Synthetic Transfer Destination') };
const P = {
  a: { name: 'Origin Officer', login: 'syn-xfer-eo-a', temp: 'Quartz-Lantern-Harbor-Temp-9301!', next: 'Quartz-Lantern-Harbor-9301a!', mobile: '9000001301' },
  b: { name: 'Destination Officer', login: 'syn-xfer-eo-b', temp: 'Quartz-Lantern-Harbor-Temp-9302!', next: 'Quartz-Lantern-Harbor-9302b!', mobile: '9000001302' },
  w1: { name: 'Transfer Worker One', login: 'syn-xfer-w1', temp: 'Pepper-Violet-Dune-Temp-9303x', next: 'Pepper-Violet-Dune-9303c!', mobile: '9000001303' },
  w2: { name: 'Transfer Worker Two', login: 'syn-xfer-w2', temp: 'Pepper-Violet-Dune-Temp-9304x', mobile: '9000001304' },
  w3: { name: 'Transfer Worker Three', login: 'syn-xfer-w3', temp: 'Pepper-Violet-Dune-Temp-9305x', mobile: '9000001305' },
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

const startedAt = new Date(Date.now() - 5000); const tomorrow = new Date(Date.now() + 86400000 + 5.5 * 3600000).toISOString().slice(0, 10), today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const regCode = async id => (await db.collection('temple_registry').findOne({ id }))?.registryCode;
const transfers = async () => db.collection('staff_transfers').find({ fromInstitution: T1.id }).sort({ offeredAt: 1 }).toArray();
const offerForm = async (page, p, code, roles, date, reason, pw) => { await go(page, '/temple/transfers'); await page.evaluate(() => document.querySelector('[data-offer-transfer]')?.setAttribute('open', ''));
  const F = 'form[data-form=transfer-offer]'; await fill(page, F + ' [name=account]', p.login); await fill(page, F + ' [name=toTemple]', code);
  for (const r of roles) await page.$eval(`${F} input[value="${r}"]`, e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); });
  await fill(page, F + ' [name=effectiveDate]', date); await fill(page, F + ' [name=reason]', reason); await fill(page, F + ' [name=confirm]', pw); await submit(page, F); await wait(900); await page.click('[data-modal-confirm]').catch(() => {}); await wait(2800); };
const formOn = async (page, state, kind) => page.evaluate(({ state, kind }) => { const c = [...document.querySelectorAll('[data-transfer]')].find(x => x.dataset.transferState === state); return !!c?.querySelector(`form[data-form=${kind}]`); }, { state, kind });
try {
  const dc = await mk(); const s = await signIn(dc, 'syn-girish-bhat', dcPassword); check('X00', 'The DC signs in', inOk(s), JSON.stringify(s));
  const onboard = async t => { await go(dc, '/ministry/registry/onboard'); for (const [k, v] of Object.entries(t)) if (k !== 'id') await fill(dc, `form [name=${k}]`, v); await dc.click('form button[type=submit]'); await wait(2500);
    await fill(dc, 'form[action="/v1/registry/changes/approve"] [name=reason]', 'Disposable transfer scenario: checked.'); await submit(dc, 'form[action="/v1/registry/changes/approve"]'); await wait(2500); };
  const makeEo = async (t, pp, ref) => { await go(dc, '/ministry/registry/temples/' + t.id); { const f = 'form[action="/v1/staff/accounts"]:not(:has([name=replace]))'; for (const k of ['name', 'login', 'password', 'enrollment', 'mobile']) await fill(dc, `${f} [name=${k}]`, k === 'enrollment' ? 'syn-enrollment-' + pp.login : k === 'password' ? pp.temp : pp[k]); await submit(dc, f); await wait(2500); }
    await go(dc, '/ministry/registry/temples/' + t.id); { const n = 'form[action="/v1/registry/officer"]:not(:has([name=replace]))'; await fill(dc, n + ' [name=nominee]', pp.login); await fill(dc, n + ' [name=reason]', 'Disposable transfer EO'); await submit(dc, n); await wait(2500); }
    await go(dc, '/ministry/registry/temples/' + t.id); const F = 'form[action="/v1/registry/changes/approve"]'; for (const [k, v] of Object.entries({ orderReference: ref, orderUntil: '2031-12-21', reason: 'Order recorded.' })) await fill(dc, `${F} [name=${k}]`, v).catch(() => {}); await submit(dc, F); await wait(2800); };
  await onboard(T1); await onboard(T2); await makeEo(T1, P.a, 'SYNTHETIC-GO-XFER-1'); await makeEo(T2, P.b, 'SYNTHETIC-GO-XFER-2');
  const q = async pp => { const z = await mk(); await signIn(z, pp.login, pp.temp); await wait(1200); const i = await z.$$('input[type=password]'); await i[0].type(pp.temp); await i[1].type(pp.next); if (i[2]) await i[2].type(pp.next); await z.click('button[type=submit]'); await wait(2500); await z.close(); };
  await q(P.a); await q(P.b);
  const ea = await mk(), eb = await mk(); const sa = await signIn(ea, P.a.login, P.a.next), sb = await signIn(eb, P.b.login, P.b.next);
  check('X01', 'Both officers sign in (one per temple)', inOk(sa) && inOk(sb), JSON.stringify([sa, sb]));
  for (const pp of [P.w1, P.w2, P.w3]) await addPerson(ea, pp, ['hundi-counter']);
  await photo(ea, P.w1.name, P.w1.login); await q(P.w1);
  const codeB = await regCode(T2.id); check('X02', 'Origin has three workers; the destination has a registry code', !!codeB && (await seatsOf(P.w1.login)).length === 1, codeB);
  // 1. offer with an effective date in the future: nothing changes, the destination sees it but cannot accept yet
  await offerForm(ea, P.w1, codeB, ['hundi-counter'], tomorrow, 'Posted to the destination temple from tomorrow', P.a.next);
  const t1 = (await transfers())[0];
  check('X03', 'The origin\'s officer offers the transfer: one reference, state "offered", nothing about the person changes yet', !!t1 && /^TR-/.test(t1.id) && t1.state === 'offered' && !(await seatsOf(P.w1.login))[0].revoked && (await seatsOf(P.w1.login)).length === 1, JSON.stringify(t1));
  await shot(ea, 'x03-offer-waiting');
  await go(eb, '/temple/transfers'); await wait(800); const bt = await eb.evaluate(() => document.body.textContent.replace(/\s+/g, ' ')); await shot(eb, 'x04-destination-sees-offer');
  check('X04', 'The destination\'s officer sees the same reference, the person, the origin and the date, with "can be accepted from" and a Reject option but no Accept yet', bt.includes(t1.id) && bt.includes(P.w1.name) && bt.includes('Synthetic Transfer Origin') && /can be accepted from/i.test(bt) && !(await formOn(eb, 'offered', 'transfer-accept')) && await formOn(eb, 'offered', 'transfer-reject'), JSON.stringify({ id: bt.includes(t1.id), name: bt.includes(P.w1.name), origin: bt.includes('Synthetic Transfer Origin'), from: /can be accepted from/i.test(bt), acc: await formOn(eb, 'offered', 'transfer-accept'), rej: await formOn(eb, 'offered', 'transfer-reject') }) + bt.slice(bt.indexOf('Transfers between temples') + 100, bt.indexOf('Transfers between temples') + 700));
  const early = await post(eb, '/v1/transfers/decide', { transfer: t1.id, decision: 'accept', confirm: P.b.next });
  check('X05', 'Accepting early is refused by the server too', early.status === 409 && /not_yet_effective/.test(early.body), JSON.stringify(early));
  const own = await post(ea, '/v1/transfers/decide', { transfer: t1.id, decision: 'accept', confirm: P.a.next });
  check('X06', 'The origin cannot accept its own offer', own.status === 404 || own.status === 403, JSON.stringify(own));
  // 2. two offers for the same person at the same moment: exactly one
  const dup = await Promise.all([post(ea, '/v1/transfers/offer', { account: P.w1.login, toTemple: codeB, roles: ['hundi-counter'], effectiveDate: tomorrow, reason: 'Duplicate offer one', confirm: P.a.next }), post(ea, '/v1/transfers/offer', { account: P.w1.login, toTemple: codeB, roles: ['hundi-counter'], effectiveDate: tomorrow, reason: 'Duplicate offer two', confirm: P.a.next })]);
  check('X07', 'Two offers for the same person at the same moment are refused (one transfer is already open)', dup.every(d => d.status === 409) && (await transfers()).length === 1, JSON.stringify(dup));
  // 3. withdraw, then offer again effective today
  await go(ea, '/temple/transfers'); await fill(ea, '[data-transfer-state=offered] form[data-form=transfer-withdraw] [name=confirm]', P.a.next); await submit(ea, '[data-transfer-state=offered] form[data-form=transfer-withdraw]'); await wait(900); await ea.click('[data-modal-confirm]').catch(() => {}); await wait(2800);
  check('X08', 'The origin withdraws the offer: state "withdrawn", the person unchanged', (await transfers())[0].state === 'withdrawn' && !(await seatsOf(P.w1.login))[0].revoked);
  await offerForm(ea, P.w1, codeB, ['hundi-counter'], today, 'Posted to the destination temple today', P.a.next);
  const t2 = (await transfers()).find(t => t.state === 'offered'); check('X09', 'A new offer, effective today, gets its own reference', !!t2 && t2.id !== t1.id && t2.effectiveDate === today, JSON.stringify(t2));
  // 4. the destination rejects a second person's offer with a reason
  await offerForm(ea, P.w2, codeB, ['hundi-counter'], today, 'Second person to move', P.a.next);
  await go(eb, '/temple/transfers'); const t3 = (await transfers()).find(t => t.accountId === P.w2.login && t.state === 'offered');
  await eb.evaluate(id => document.querySelectorAll('[data-transfer="' + id + '"] details').forEach(d => d.setAttribute('open', '')), t3.id);
  const RJ = `[data-transfer="${t3.id}"] form[data-form=transfer-reject]`; await fill(eb, RJ + ' [name=note]', 'No vacancy at this temple'); await fill(eb, RJ + ' [name=confirm]', P.b.next); await submit(eb, RJ); await wait(900); await eb.click('[data-modal-confirm]').catch(() => {}); await wait(2800);
  const rej = (await transfers()).find(t => t.id === t3.id); check('X10', 'The destination rejects it with a reason: state "rejected", the person unchanged', rej.state === 'rejected' && /No vacancy/.test(rej.decisionNote ?? '') && !(await seatsOf(P.w2.login))[0].revoked && (await seatsOf(P.w2.login)).length === 1, JSON.stringify(rej));
  // 5. two accepts at the same moment: exactly one completes, no duplicate seats
  const sess1 = await mk(); await signIn(sess1, P.w1.login, P.w1.next); await go(sess1, '/temple');
  const acc2 = await Promise.all([post(eb, '/v1/transfers/decide', { transfer: t2.id, decision: 'accept', confirm: P.b.next }), post(eb, '/v1/transfers/decide', { transfer: t2.id, decision: 'accept', confirm: P.b.next })]);
  await wait(1500); const seats = await seatsOf(P.w1.login); const done = (await transfers()).find(t => t.id === t2.id);
  check('X11', 'Two accepts at the same moment: one wins; the person has one seat at the destination and none running at the origin', acc2.filter(a => a.status === 200).length === 1 && done.state === 'completed' &&
    seats.filter(a => a.institution === T2.id && !a.revoked).length === 1 && seats.filter(a => a.institution === T1.id && !a.revoked).length === 0, JSON.stringify([acc2, seats.map(a => [a.institution, a.role, !!a.revoked])]));
  check('X12', 'Same identity: one account; the old seat is ended (history kept), the new seat is at the destination', (await db.collection('staff_accounts').countDocuments({ id: P.w1.login })) === 1 && seats.length === 2);
  const tx = p => p.evaluate(() => document.body.textContent.replace(/\s+/g, ' ')); await go(ea, '/temple/transfers'); await wait(800); const at = await tx(ea); await go(eb, '/temple/transfers'); await wait(800); const bt2 = await tx(eb); await shot(eb, 'x12-completed-both-sides');
  check('X13', 'Both temples list the completed transfer under the same reference; the rejected and the withdrawn ones stay listed', [at, bt2].every(t => t.includes(t2.id) && /Completed/.test(t)) && at.includes(t1.id) && /Withdrawn/.test(at) && /Rejected/.test(at), JSON.stringify({ a: at.includes(t2.id), b: bt2.includes(t2.id), ac: /Completed/.test(at), bc: /Completed/.test(bt2), w: at.includes(t1.id), wd: /Withdrawn/.test(at), rj: /Rejected/.test(at) }) + at.slice(at.indexOf('Leaving this temple'), at.indexOf('Leaving this temple') + 400));
  const wp = await mk(); const sw = await signIn(wp, P.w1.login, P.w1.next); await wait(1200); await go(wp, '/temple'); const wt = await body(wp);
  check('X14', 'The moved worker now signs in to the destination temple only', inOk(sw) && wt.includes('Synthetic Transfer Destination') && !wt.includes('Synthetic Transfer Origin'), wt.slice(0, 200));
  const live = await sess1.evaluate(async () => (await fetch('/temple/hundi', { redirect: 'manual' })).status).catch(() => -1); check('X15', 'The worker\'s session that was open at the origin no longer works there', live !== 200, live);
  const ev = (await db.collection('staff_evidence').find({}).toArray()).filter(e => /transfer_(offered|withdrawn|rejected|completed)/.test(JSON.stringify(e))); const kinds = new Set(ev.map(e => /transfer_[a-z]+/.exec(JSON.stringify(e))[0]));
  check('X16', 'Offer, withdrawal, rejection and completion are all in the audit trail', ['transfer_offered', 'transfer_withdrawn', 'transfer_rejected', 'transfer_completed'].every(k => kinds.has(k)), [...kinds].join(','));
  // 6. concurrent role grants through the browser: two tabs give the same person the same role at the same moment
  const tab2 = await ea.browserContext().newPage(); await tab2.setViewport({ width: 1366, height: 900 });
  const href = await personHref(ea, P.w3.name); await go(ea, href); await go(tab2, href);
  const tick = page => page.$eval('form[data-form=user-roles] input[name="roles[]"][value="crowd-worker"]', e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); });
  await tick(ea); await tick(tab2); await Promise.all([submit(ea, 'form[data-form=user-roles]'), submit(tab2, 'form[data-form=user-roles]')]); await wait(3500);
  const w3 = (await seatsOf(P.w3.login)).filter(a => a.role === 'crowd-worker' && !a.revoked); const reqs = await db.collection('staff_roster_requests').find({ subjectAccountId: P.w3.login, role: 'crowd-worker', createdAt: { $gte: startedAt } }).toArray();
  check('X17', 'Two tabs giving the same person the same role at the same moment: one seat, no duplicate', w3.length === 1 && reqs.filter(r => r.state !== 'rejected').length <= 1, JSON.stringify([w3.length, reqs.map(r => r.state)]));
  await shot(ea, 'x17-concurrent-grant'); await tab2.close();
} catch (e) { check('ERR', 'journey crashed', false, e.stack); }
writeFileSync(new URL('../../../../red-team/phase2/journey11-report.json', import.meta.url), JSON.stringify({ pass, fail, log, errors: errs.slice(0, 40) }, null, 1));
console.log(`\n${pass} passed, ${fail} failed`); await client.close(); await b.close(); process.exit(fail ? 1 : 0);

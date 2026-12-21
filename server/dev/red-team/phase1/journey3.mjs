// Red Team Phase 1, part C (run after journey.mjs and journey2.mjs on the same stack): a DISPOSABLE scenario with two extra synthetic temples,
// driven through the browser, for the ITMS identifier rules: duplicate current code, duplicate historical code, an authorised correction,
// historical lookup, concurrent conflicting corrections, unchanged employee assignments and transaction references, and authenticated
// document verification (current, previous version, unknown, unauthorised). The scenario is discarded afterwards by discard-disposable.mjs.
// Usage: node dev/red-team/phase1/journey3.mjs        Writes red-team/phase1/journey3-report.json.
import { MongoClient } from 'mongodb';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { launch, newPage, signIn, dcPassword, base, wait, out } from './lib.mjs';
const text = p => p.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
const results = [], errors = [];
const must = (c, m) => { if (!c) throw new Error(m); };
const check = async (name, fn) => { try { const detail = await fn(); results.push({ name, ok: true, ...(detail ? { detail } : {}) }); console.log('PASS', name); }
  catch (e) { results.push({ name, ok: false, error: String(e.message).slice(0, 600) }); console.log('FAIL', name, '-', String(e.message).slice(0, 400)); } };
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const browser = await launch();
const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const submit = (p, sel) => p.$eval(sel, e => e.requestSubmit());
const formError = (p, sel) => p.$eval(sel + ' [data-form-error]', e => e.innerText.trim()).catch(() => '');
const post = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.text() }; }, path, body);
const get = (p, path) => p.evaluate(async path => { const r = await fetch(path); return { status: r.status, body: await r.text() }; }, path);
const go = async (p, path) => { const r = await p.goto(base + path, { waitUntil: 'load' }); await wait(900); return r; };
const shot = (p, n) => p.screenshot({ path: `${out}${n}.png`, fullPage: true });
const dc = await newPage(browser, errors); dc.on('dialog', d => d.accept());
const golden = { name: 'Sri Vishnu Saraswathy Temple', itms: 'TM999001' };
const disposable = (n, itms, name) => ({ name, official_kn: 'ಪರೀಕ್ಷಾ ತಾತ್ಕಾಲಿಕ ದೇವಾಲಯ ' + n, itms, internal_tid: itms.slice(2), source_url: 'https://itms.kar.nic.in/synthetic/' + itms, muzrai_grade: 'C',
  main_deity_normalized: 'Ganesha', main_swamy_en: 'Synthetic disposable ' + n, district: 'Mysuru', taluk: 'Mysuru', revenue_village: 'Synthetic Village ' + n,
  address_verified: n + ' Disposable Road, Mysuru (fictional)', address_raw_itms: n + ' Disposable Road, Mysuru', pincode: '570002', reason: 'Disposable Red Team scenario: temple ' + n, jurisdiction: 'mysuru' });
const d1 = disposable(1, 'TM999777', 'Synthetic Disposable Temple One'), d2 = disposable(2, 'TM999780', 'Synthetic Disposable Temple Two');
const id1 = 'kar-tm999777', id2 = 'kar-tm999780';
const eo1 = { name: 'Disposable Officer', login: 'syn-disposable-eo', password: 'Quartz-Lantern-Harbor-Temp-2026!', enrollment: 'syn-enrollment-syn-disposable-eo', mobile: '9000000777', email: 'disposable.eo@example.org' };
const onboard = async (data) => { await go(dc, '/ministry/registry/onboard'); for (const [k, v] of Object.entries(data)) if (k !== 'jurisdiction') await fill(dc, `form [name=${k}]`, v);
  await dc.click('form button[type=submit]'); await wait(2500); };
const approveChange = async () => { const F = 'form[action="/v1/registry/changes/approve"]'; await fill(dc, F + ' [name=reason]', 'Disposable scenario: checked and approved.'); await submit(dc, F); await wait(2500); };
const doc = id => db.collection('temple_registry').findOne({ id });
const pdfRef = async (p, kind, id, name) => { const r = await p.evaluate(async path => { const r = await fetch(path); const b = new Uint8Array(await r.arrayBuffer()); return { status: r.status, b64: btoa(String.fromCharCode(...b)) }; }, `/v1/registry/documents/${kind}?temple=${id}`);
  must(r.status === 200, kind + ' ' + r.status); const f = '/tmp/' + name + '.pdf'; writeFileSync(f, Buffer.from(r.b64, 'base64')); return /MT-(RA|EO)(-[0-9A-F]{5}){4}/.exec(execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }).replace(/\s*\n\s*/g, ''))?.[0]; };

await check('C00 Start state is the golden environment (1 temple, 1 DC, 1 EO) and the DC signs in', async () => {
  const r = await signIn(dc, 'syn-girish-bhat', dcPassword); must(r.camera, 'sign-in'); must(await db.collection('temple_registry').countDocuments() === 1 && await db.collection('staff_accounts').countDocuments() >= 2, 'not the golden state')  /* the golden workforce of Phase 2 may be present (5 people) */; });
await check('C01 Two disposable temples are onboarded through the form, each approved by the DC (Temple One also gets an Executive Officer)', async () => {
  await onboard(d1); await approveChange(); await onboard(d2); await approveChange();
  must(await db.collection('temple_registry').countDocuments() === 3, 'count'); const t1 = await doc(id1), t2 = await doc(id2); must(t1.itmsCodes?.[0] === 'TM999777' && t2.itmsCodes?.[0] === 'TM999780', 'itmsCodes missing');
  await go(dc, '/ministry/registry/temples/' + id1); const f = 'form[action="/v1/staff/accounts"]'; for (const k of ['name', 'login', 'password', 'enrollment', 'mobile', 'email']) await fill(dc, `${f} [name=${k}]`, eo1[k]); await submit(dc, f); await wait(2500);
  await go(dc, '/ministry/registry/temples/' + id1); const n = 'form[action="/v1/registry/officer"]'; await fill(dc, n + ' [name=nominee]', eo1.login); await fill(dc, n + ' [name=reason]', 'Disposable first EO'); await submit(dc, n); await wait(2500);
  await go(dc, '/ministry/registry/temples/' + id1); const F = 'form[action="/v1/registry/changes/approve"]'; for (const [k, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-DISPOSABLE-1', orderUntil: '2031-12-21', reason: 'Disposable order recorded.' })) await fill(dc, `${F} [name=${k}]`, v);
  await submit(dc, F); await wait(2500); must((await doc(id1)).firstOfficer === eo1.login, 'EO not appointed'); await shot(dc, 'c01-disposable-temples'); });
let before;
await check('C02 A duplicate CURRENT ITMS code is refused at onboarding (form and server) and creates nothing', async () => {
  const pre = await db.collection('temple_registry').countDocuments();
  const r = await post(dc, '/v1/registry/temples', { ...d1, state: 'KAR', name: 'Another Temple Same Code' }); must(r.status === 409 && /itms_code_taken/.test(r.body), r.status + ' ' + r.body);
  const g = await post(dc, '/v1/registry/temples', { ...d1, state: 'KAR', itms: golden.itms, name: 'Golden Clone' }); must(g.status === 409, 'golden ' + g.status);
  must(await db.collection('temple_registry').countDocuments() === pre && await db.collection('temple_registry_changes').countDocuments({ status: 'pending' }) === 0, 'something was created'); return r.body; });
await check('C03 Baseline: the disposable EO signs in and sees his temple; his assignments and the change records are captured', async () => {
  { // Phase 2 rule: a temporary password only leads to choosing a permanent one (done once, the first time the disposable EO signs in)
    if (eo1.password.includes('Temp')) { const q = await newPage(browser, errors); await signIn(q, eo1.login, eo1.password); await wait(1200); const i = await q.$$('input[type=password]'); await i[0].type(eo1.password); await i[1].type('Quartz-Lantern-Harbor-2026!'); await i[2].type('Quartz-Lantern-Harbor-2026!'); await q.click('button[type=submit]'); await wait(2500); await q.close(); eo1.password = 'Quartz-Lantern-Harbor-2026!'; } }
  const p = await newPage(browser, errors); const r = await signIn(p, eo1.login, eo1.password); must(r.camera && /\/temple$/.test(r.url), JSON.stringify(r)); await p.close();
  const acc = await db.collection('staff_accounts').findOne({ id: eo1.login }); const changes = (await db.collection('temple_registry_changes').find({ templeId: id1 }).sort({ proposedAt: 1 }).toArray()).map(c => ({ id: c.id, kind: c.kind, templeId: c.templeId, status: c.status }));
  before = { assignments: acc.assignments.map(a => ({ id: a.id, role: a.role, institution: a.institution, authority: a.authority?.map(x => x.reference) })), changes, registryCode: (await doc(id1)).registryCode, ackRef: await pdfRef(dc, 'acknowledgement', id1, 'd1-ack-v1') };
  must(before.assignments.length === 1 && before.assignments[0].institution === id1 && before.changes.length === 2 && before.ackRef, JSON.stringify(before)); return before; });
await check('C04 DC corrects Temple One\'s ITMS code through the Temple details form (separate approve step); platform ID and registry code do not move, the old code is kept', async () => {
  await go(dc, '/ministry/registry/profile/' + id1); const F = 'form[data-form=amend-propose]'; await fill(dc, F + ' [name=itms]', 'TM999778'); await fill(dc, F + ' [name=reason]', 'Corrected from the synthetic ITMS sheet.'); await submit(dc, F); await wait(2500);
  must((await doc(id1)).itms === 'TM999777', 'changed before approval'); const A = 'form[data-form=amend-approve]'; await fill(dc, A + ' [name=reason]', 'Checked against the synthetic ITMS sheet.'); await submit(dc, A); await wait(2500);
  const t = await doc(id1); must(t.itms === 'TM999778' && t.temple_id === 'KAR-TM999778' && t.id === id1 && t.registryCode === before.registryCode, JSON.stringify({ itms: t.itms, temple_id: t.temple_id, id: t.id, code: t.registryCode }));
  must(t.itmsCodes.includes('TM999777') && t.itmsCodes.includes('TM999778'), 'history ' + t.itmsCodes); must(t.source_system.itms_code === 'TM999778', 'source particulars not consistent');
  await go(dc, '/ministry/registry/profile/' + id1); const page = await text(dc); must(/Platform ID \(permanent\)/.test(page) && /Former ITMS codes/.test(page) && /TM999777/.test(page) && /KAR-TM999778/.test(page), 'page labels'); await shot(dc, 'c04-after-correction'); });
await check('C05 A duplicate HISTORICAL ITMS code is refused: onboarding a new temple with it, and correcting Temple Two to it', async () => {
  const pre = await db.collection('temple_registry').countDocuments();
  const r = await post(dc, '/v1/registry/temples', { ...d1, state: 'KAR', itms: 'TM999777', name: 'Reuses a retired code' }); must(r.status === 409 && /itms_code_taken/.test(r.body), r.status + ' ' + r.body);
  await go(dc, '/ministry/registry/profile/' + id2); const F = 'form[data-form=amend-propose]'; await fill(dc, F + ' [name=itms]', 'TM999777'); await fill(dc, F + ' [name=reason]', 'Trying to reuse a former code.'); await submit(dc, F); await wait(2200);
  const msg = await formError(dc, F); must(msg.length > 0 && /already|used|taken|belongs/i.test(msg), 'no clear message: ' + msg);
  must((await doc(id2)).itms === 'TM999780' && await db.collection('temple_registry').countDocuments() === pre && await db.collection('temple_registry_changes').countDocuments({ status: 'pending' }) === 0, 'state changed'); return msg; });
await check('C06 Historical lookup: the former code points to Temple One (not current), the current code to Temple One (current), an unused code to nothing', async () => {
  await go(dc, '/ministry/registry/profile/' + id1 + '?itms=TM999777'); let t = await text(dc); must(/Former code/.test(t) && /Synthetic Disposable Temple One/.test(t) && /TM999778/.test(t) && /kar-tm999777/.test(t), 'former: ' + t.slice(t.indexOf('Former code') - 100, t.indexOf('Former code') + 300)); await shot(dc, 'c06-former-code-lookup');
  await go(dc, '/ministry/registry/profile/' + id1 + '?itms=TM999778'); t = await text(dc); must(/Current code/.test(t), 'current');
  await go(dc, '/ministry/registry/profile/' + id1 + '?itms=TM111111'); t = await text(dc); must(/No temple you may read has used the ITMS code TM111111/.test(t), 'unused'); });
await check('C07 The EO\'s assignments and every transaction reference are unchanged by the correction; he still signs in and sees his temple', async () => {
  const p = await newPage(browser, errors); const r = await signIn(p, eo1.login, eo1.password); must(r.camera && /\/temple$/.test(r.url), JSON.stringify(r));
  await go(p, '/temple/profile'); const t = await text(p); must(/Synthetic Disposable Temple One/.test(t) && /KAR-TM999778/.test(t), 'EO profile view'); await p.close();
  const acc = await db.collection('staff_accounts').findOne({ id: eo1.login }); const after = acc.assignments.map(a => ({ id: a.id, role: a.role, institution: a.institution, authority: a.authority?.map(x => x.reference) }));
  must(JSON.stringify(after) === JSON.stringify(before.assignments), 'assignments changed: ' + JSON.stringify(after));
  const changes = (await db.collection('temple_registry_changes').find({ templeId: id1, kind: { $ne: 'amendment' } }).sort({ proposedAt: 1 }).toArray()).map(c => ({ id: c.id, kind: c.kind, templeId: c.templeId, status: c.status }));
  must(JSON.stringify(changes) === JSON.stringify(before.changes), 'transaction references changed'); must(await db.collection('temple_registry_changes').countDocuments({ templeId: id1, kind: 'amendment', status: 'approved' }) === 1, 'amendment record'); });
await check('C08 Concurrent conflicting corrections: both temples ask for TM999790 and both approvals run at the same moment; exactly one wins', async () => {
  const dcB = await newPage(browser, errors); dcB.on('dialog', d => d.accept()); await signIn(dcB, 'syn-girish-bhat', dcPassword);
  const ask = async (id) => { const r = await post(dc, '/v1/registry/amendments', { temple: id, itms: 'TM999790', reason: 'Concurrent correction test' }); must(r.status === 201, id + ' ' + r.status + ' ' + r.body); return JSON.parse(r.body).change; };
  const c1 = await ask(id1), c2 = await ask(id2);
  const [a, b] = await Promise.all([post(dc, '/v1/registry/changes/approve', { change: c1, reason: 'Concurrent approve 1' }), post(dcB, '/v1/registry/changes/approve', { change: c2, reason: 'Concurrent approve 2' })]);
  const statuses = [a.status, b.status].sort(); must(statuses[0] === 200 && statuses[1] === 409, 'statuses ' + statuses + ' ' + a.body + ' ' + b.body);
  const holders = await db.collection('temple_registry').countDocuments({ itmsCodes: 'TM999790' }); must(holders === 1, 'holders ' + holders);
  const loser = a.status === 409 ? c1 : c2; must(JSON.parse(a.status === 409 ? a.body : b.body).error === 'itms_code_taken', 'loser reason'); await post(dc, '/v1/registry/changes/reject', { change: loser, reason: 'Lost the race; rejected to clear the queue.' }); await dcB.close();
  must(await db.collection('temple_registry_changes').countDocuments({ status: 'pending' }) === 0, 'pending left'); return { statuses, winner: a.status === 200 ? id1 : id2 }; });
await check('C09 Document verification: a current reference, a previous-version reference after the amendment, an unknown reference and an unauthorised reader', async () => {
  const winner = await db.collection('temple_registry').findOne({ itmsCodes: 'TM999790' }); const w = winner.id;
  const ref = await pdfRef(dc, 'acknowledgement', w, 'w-ack'); must(ref, 'no reference');
  await go(dc, '/ministry/registry/profile/' + w + '?verify=' + encodeURIComponent(ref)); let t = await text(dc); must(/data-verify-result/.test(await dc.content()) && /Current/.test(t) && /Temple Registration Acknowledgement/.test(t), 'current: ' + t.slice(0, 300)); await shot(dc, 'c09-verify-current');
  const r = await post(dc, '/v1/registry/amendments', { temple: w, pincode: '570003', reason: 'Disposable address correction' }); must(r.status === 201, r.body);
  const ok = await post(dc, '/v1/registry/changes/approve', { change: JSON.parse(r.body).change, reason: 'Checked' }); must(ok.status === 200, ok.body);
  await go(dc, '/ministry/registry/profile/' + w + '?verify=' + encodeURIComponent(ref)); t = await text(dc); must(/Previous version/.test(t) && /previous version/.test(t) && /570002/.test(t), 'previous: ' + t.slice(0, 300)); await shot(dc, 'c09-verify-previous');
  await go(dc, '/ministry/registry/profile/' + w + '?verify=MT-RA-AAAAA-BBBBB-CCCCC-DDDDD'); t = await text(dc); must(/No matching authorised record/.test(t), 'unknown');
  // The golden temple's Executive Officer is not authorised to read a disposable temple's document: same answer as for an unknown reference.
  const p = await newPage(browser, errors); await signIn(p, 'syn-meera-rao', 'Synthetic-EO-Pass-2026!'); const v = await get(p, '/v1/registry/documents/verify?ref=' + ref); must(v.status === 200 && JSON.parse(v.body).status === 'unknown' && !/Disposable|570002/.test(v.body), 'leak: ' + v.body);
  const direct = await get(p, '/v1/registry/documents/acknowledgement?temple=' + w); must(direct.status >= 400, 'direct download ' + direct.status);
  const anon = await (await newPage(browser, errors)).evaluate(async ref => { const r = await fetch('/v1/registry/documents/verify?ref=' + ref); return r.status; }, ref).catch(() => 0); await p.close();
  const anonPage = await newPage(browser, errors); const res = await anonPage.goto(base + '/v1/registry/documents/verify?ref=' + ref, { waitUntil: 'load' }); const body = await anonPage.evaluate(() => document.body.innerText); must(res.status() >= 400 || !/Acknowledgement|Disposable/.test(body), 'anonymous saw document: ' + body.slice(0, 200)); await anonPage.close();
  return { reference: ref, anonymousStatus: res.status(), anon }; });
await check('C10 Every disposable action is in the audit trail (onboarding, correction, lookup, verification, refusals)', async () => {
  const actions = await db.collection('staff_evidence').distinct('action'); for (const a of ['registry.document.verify', 'registry.itms.lookup', 'registry.temple.amendment.propose']) must(actions.includes(a), 'no ' + a);
  must(await db.collection('staff_evidence').countDocuments({ action: 'registry.document.verify', outcome: 'denied' }) >= 2, 'denied verifications not audited'); });
console.log(JSON.stringify({ results: results.length, passed: results.filter(r => r.ok).length, errors }));
writeFileSync(new URL('../../../../red-team/phase1/journey3-report.json', import.meta.url).pathname, JSON.stringify({ at: new Date().toISOString(), results, errors: errors.slice(0, 40) }, null, 1));
await browser.close(); await client.close();

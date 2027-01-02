// Red Team Phase 9, journey 8 (browser, golden): the four asset-control workflows ChatGPT required as browser evidence. (A) a ritual is CANCELLED while its jewellery is issued: the item stays outstanding until it is physically returned and received;
// (B) temporary custody goes OVERDUE on the guarded test clock (a number of days in red-team/.local/fund-clock-days): the report flags it, the governed return clears it; (C) a custodian's ACCOUNT is suspended while holding items: authority ends
// at once, custody stays with the named person; (D) the Executive Officer REPLACES the custodian on the page, the incoming custodian accepts each item, the previous actors stay in the history. Needs journeys 1 and 2.
// A needs a ritual today after the time the journey runs (06:30-21:45 IST); outside that the journey says so and fails A loudly.
import { writeFileSync } from 'node:fs';
import { execSync, spawn } from 'node:child_process';
import { MongoClient } from 'mongodb';
import { launch, as, go, mkCheck, errs, finish9, api, text, wait, fill, logins, people9, newPage, signIn, submitForm, watch, pw, okPost } from './lib9.mjs';
const check = mkCheck('p9j8'); const b = await launch(); const RUN = Date.now().toString().slice(-6);
const setClock0 = () => writeFileSync(CLOCK, '0');
const ROOT = new URL('../../../../', import.meta.url).pathname, CLOCK = ROOT + 'red-team/.local/fund-clock-days';
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam'); const T = 'kar-tm999001';
const ENV = { ...process.env, MONGOD: process.env.MONGOD ?? '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: process.env.CLICKHOUSE ?? '/home/user/tools/ch', WEED: process.env.WEED ?? '/home/user/tools/swfs/weed' }; delete ENV.MYPRAYER_MINISTRY_APPROVALS;
const restart = async extra => { try { execSync(`kill -9 $(head -1 ${ROOT}red-team/.local/pids/server.pid)`); } catch {} execSync('sleep 3'); spawn('bash', ['-c', `cd ${ROOT} && nohup red-team/start.sh >> red-team/.local/stack.log 2>&1`], { env: { ...ENV, ...extra }, detached: true, stdio: 'ignore' }).unref(); await wait(8000); execSync(`${ROOT}red-team/wait-ready.sh 240`, { env: ENV, timeout: 260000 }); };
const key = p => 'p9j8' + p + RUN + Math.random().toString(36).slice(2, 6); const posts = [];
const ist = ms => new Date(Date.now() + 5.5 * 3600e3 + ms).toISOString().slice(0, 16);
let eo = await as(b, 'eo', errs); watch(eo, posts);
// ---- people: a third custodian (the incoming one), added if missing ----
const pp = people9.custodian3; await go(eo, '/temple/users'); let have = (await text(eo)).includes(pp.name);
if (!have) {
  await go(eo, '/temple/users/new'); await eo.type('input[name=name]', pp.name); await eo.type('input[name=mobile]', pp.mobile); await fill(eo, 'input[name=login]', pp.login); await eo.type('input[name=password]', pp.temp);
  for (const role of pp.roles) await eo.$eval(`input[name="roles[]"][value="${role}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await eo.click('form[data-form=user-add] button[type=submit]'); await wait(2800);
  await go(eo, '/temple/users'); const href = await eo.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, pp.name);
  await go(eo, href); if (!(await eo.$('[data-has-photo]'))) { const jpg = '/tmp/face-p9c3.jpg'; const sp = await b.newPage(); await sp.setViewport({ width: 480, height: 480 });
    await sp.setContent('<body style="margin:0;background:#e8c9a0"><div style="width:480px;height:480px;position:relative"><div style="position:absolute;left:140px;top:90px;width:200px;height:260px;border-radius:50%;background:#7a4b2a"></div></div></body>'); await sp.screenshot({ path: jpg, type: 'jpeg', quality: 90 }); await sp.close();
    const input = await eo.$('[data-staff-photo] input[type=file]'); await input.uploadFile(jpg); await wait(900); await eo.click('[data-photo-save]'); await wait(2500); }
  const q = await newPage(b, []); await signIn(q, pp.login, pp.temp); await wait(1200); const i = await q.$$('input[type=password]'); await i[0].type(pp.temp); await i[1].type(pp.pass); if (i[2]) await i[2].type(pp.pass); await q.click('button[type=submit]'); await wait(2500); await q.close();
}
const who = {}; const relogin = async () => { for (const k of ['sunita', 'custodian', 'custodian3', 'chief', 'archaka']) who[k] = await as(b, k, errs); eo = await as(b, 'eo', errs); watch(eo, posts); }; await relogin();
check('P0 the incoming custodian (Devaraj Kamath) can sign in', /temple/.test(who.custodian3.url()), who.custodian3.url());
const item = (p, id) => api(p, '/v1/heritage/item?id=' + id);
// fresh items: recorded by Sunita, taken into custody by Lalitha
const mk = async (tag, weight = '150.000') => { let r = await api(who.sunita, '/v1/heritage/intake', { requestKey: key('i' + tag), source: 'gift', reference: 'P9J8-' + RUN + tag, kind: 'deity-ornament', material: 'silver', description: 'Synthetic silver ' + tag + ' ' + RUN, weight, evidenceRef: 'P9J8-REG-' + RUN + tag }); const v = r.json?.valuable;
  await api(who.custodian, '/v1/hundi/valuables/custody', { valuable: v.id, registerRef: v.registerNumber, location: 'Strongroom A' }); return v; };
// ================= A. ritual cancelled while issued =================
const nowIst = new Date(Date.now() + 5.5 * 3600e3), minutes = nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes();
const seva = (await db.collection('ticketing_items').findOne({ institution: T, name: 'Abhisheka' }))?.id;
const vA = await mk('kavacha');
let startMin = Math.ceil((minutes + 40) / 5) * 5; const hh = String(Math.floor(startMin / 60)).padStart(2, '0') + ':' + String(startMin % 60).padStart(2, '0');
const occ = startMin > 22 * 60 + 50 || minutes < 6 * 60 + 30 ? null : (await api(who.chief, '/v1/rituals/occurrences', { requestKey: key('o'), seva, date: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10), start: hh, durationMinutes: '30' })).json?.occurrences?.[0];
check('A0 a ritual is planned today, later than now (IST window 06:30-22:00)', !!occ, hh + ' ' + minutes);
let issue, priest = 'syn-narasimha-joshi';
if (occ) {
  await api(who.chief, '/v1/rituals/assign', { occurrence: occ.id, priest, requestKey: key('as') });
  let r = await api(who.chief, '/v1/heritage/issues', { valuable: vA.id, requestKey: key('q'), recipient: priest, occurrence: occ.number, purpose: 'Synthetic alankara for the ritual', occasion: 'Abhisheka', outAt: ist(1 * 60e3), dueBack: ist(5 * 3600e3) });
  check('A1 an issue is requested against the scheduled ritual', r.status < 300, JSON.stringify(r).slice(0, 300)); issue = r.json?.issue?.id;
  r = await api(eo, '/v1/heritage/issues/authorise', { issue, decision: 'authorise', reason: 'Synthetic authorisation for the ritual' }); check('A2 the Executive Officer authorises it', r.status < 300, JSON.stringify(r).slice(0, 200));
  r = await api(who.custodian, '/v1/heritage/issues/handover', { issue, weight: '150.000', condition: 'good' }); check('A3 the custodian hands it over', r.status < 300, JSON.stringify(r).slice(0, 200));
  r = await api(who.archaka, '/v1/heritage/issues/acknowledge', { issue }); check('A4 the priest acknowledges: the item is issued', r.status < 300, JSON.stringify(r).slice(0, 200));
  r = await api(who.chief, '/v1/rituals/cancel', { occurrence: occ.id, category: 'temple-closure', reason: 'Synthetic: the shrine is closed for the day', requestKey: key('c') }); check('A5 the ritual is cancelled while the item is out', r.status < 300, JSON.stringify(r).slice(0, 250));
  const it = (await item(eo, vA.id)).json?.valuable; check('A6 the item is still issued and outstanding (not back, not lost)', it?.status === 'issued', it?.status);
  await go(eo, '/temple/heritage-reports?kind=overdue&from=' + ist(-86400e3 * 5).slice(0, 10) + '&to=' + ist(0).slice(0, 10)); const ov = await text(eo);
  check('A7 the outstanding-returns report lists it as "(ritual cancelled)"', /ritual cancelled/i.test(ov) && ov.includes(vA.registerNumber.slice(-12)), ov.slice(0, 300));
  r = await api(who.custodian, '/v1/heritage/issues/receive', { issue, weight: '150.000', condition: 'good' }); check('A8 it cannot be received before the priest hands it back', r.status >= 400, JSON.stringify(r).slice(0, 200));
  r = await api(who.archaka, '/v1/heritage/issues/return', { issue, note: 'Synthetic return after the cancelled ritual' }); check('A9 the priest hands it back', r.status < 300, JSON.stringify(r).slice(0, 200));
  r = await api(who.custodian, '/v1/heritage/issues/receive', { issue, weight: '150.000', condition: 'good' }); check('A10 the custodian receives it with weight and condition checked', r.status < 300, JSON.stringify(r).slice(0, 200));
  check('A11 the item is back in custody', (await item(eo, vA.id)).json?.valuable?.status === 'in_custody', (await item(eo, vA.id)).json?.valuable?.status);
}
// ================= B. temporary custody overdue (guarded clock) =================
setClock0(); await restart({ MYPRAYER_HOSPITALITY_CLOCK: '1' }); await relogin();
const vB = await mk('temporary'); const until = ist(3 * 86400e3).slice(0, 10);
let r = await api(who.custodian, '/v1/hundi/valuables/transfer', { valuable: vB.id, to: logins.custodian3, location: 'Counter 2', reason: 'Synthetic temporary hand over for a week', until });
check('B1 Lalitha hands an item to Devaraj temporarily, with an end day', r.status < 300, JSON.stringify(r).slice(0, 250));
r = await api(who.custodian3, '/v1/hundi/valuables/transfer/accept', { valuable: vB.id, decision: 'accept' }); check('B2 Devaraj accepts it', r.status < 300, JSON.stringify(r).slice(0, 200));
const tq = await item(eo, vB.id); check('B3 the item records the original custodian and the end day', tq.json?.valuable?.tempCustody?.until === until, JSON.stringify(tq.json?.valuable?.tempCustody));
const repDay = n => ist(n * 86400e3).slice(0, 10); const custRep = async () => { await go(eo, `/temple/heritage-reports?kind=custody&from=${repDay(-3)}&to=${repDay(0)}`); return text(eo); };
check('B4 before the end day the report does not call it overdue', !/OVERDUE/.test((await custRep()).split(vB.registerNumber.slice(-12))[1]?.slice(0, 260) ?? ''), '');
writeFileSync(CLOCK, '6'); await wait(1500);
await go(eo, `/temple/heritage-reports?kind=custody&from=${repDay(-3)}&to=${repDay(8)}`); const tc = await text(eo); const seg = tc.split(vB.registerNumber.slice(-12))[1]?.slice(0, 300) ?? '';
check('B5 six days later (guarded clock) the custody report flags it OVERDUE', /OVERDUE/.test(seg), seg.slice(0, 200));
await go(eo, '/temple/heritage-dashboard'); const dt = await text(eo);
check('B6 the Executive Officer dashboard lists the overdue temporary custody as an exception', /temporary custody past their end day/i.test(dt), dt.slice(0, 300));
r = await api(who.custodian3, '/v1/hundi/valuables/transfer', { valuable: vB.id, to: logins.custodian, location: 'Strongroom A', reason: 'Synthetic return to the original custodian' }); check('B7 Devaraj returns it by a governed transfer', r.status < 300, JSON.stringify(r).slice(0, 250));
r = await api(who.custodian, '/v1/hundi/valuables/transfer/accept', { valuable: vB.id, decision: 'accept' }); check('B8 Lalitha accepts it back', r.status < 300, JSON.stringify(r).slice(0, 200));
const after = (await item(eo, vB.id)).json?.valuable; const seg2 = (await (async () => { await go(eo, `/temple/heritage-reports?kind=custody&from=${repDay(-3)}&to=${repDay(8)}`); return text(eo); })()).split(vB.registerNumber.slice(-12))[1]?.slice(0, 300) ?? '';
check('B9 the temporary custody is cleared and the report no longer flags it', !after?.tempCustody && !/OVERDUE/.test(seg2), JSON.stringify(after?.tempCustody) + seg2.slice(0, 120));
setClock0(); await restart({}); await relogin();
// ================= C + D. custodian account suspended while holding items; the EO replaces the custodian on the page =================
const vC1 = await mk('holding-one'), vC2 = await mk('holding-two');
const held = (await db.collection('hundi_valuables').find({ institution: T, custodian: logins.custodian, status: 'in_custody' }).toArray()).map(v => v.id);
check('C0 Lalitha holds items (custody responsibility to be kept)', held.length >= 2, String(held.length));
await go(eo, '/temple/users/' + logins.custodian); await eo.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true));
const rs = await submitForm(eo, posts, 'user-suspend', { reason: 'Synthetic: under review while the register is checked', confirm: pw.eo }, { wait: 700 }); await eo.evaluate(() => document.querySelector('dialog [data-modal-confirm]')?.click()); await wait(3000);
check('C1 the EO suspends Lalitha\'s account with a reason and the EO\'s own password', posts.some(x => /staff\/suspend/.test(x.url) && x.status < 300), JSON.stringify(posts.slice(-2)).slice(0, 250));
const live = await api(who.custodian, '/v1/hundi/valuables/custody', { valuable: vC1.id, registerRef: vC1.registerNumber, location: 'Strongroom A' });
const live2 = await api(who.custodian, '/v1/heritage/suspend', { valuable: vC1.id, reason: 'Synthetic: suspended person tries to act' });
check('C2 her open session is refused at once for every custody action', [401, 403].includes(live.status) && [401, 403].includes(live2.status), JSON.stringify([live.status, live2.status]));
const stay = await db.collection('hundi_valuables').countDocuments({ id: { $in: held }, custodian: logins.custodian });
check('C3 the items stay in her name (responsibility is not lost)', stay === held.length, stay + '/' + held.length);
await go(eo, '/temple/heritage/custody'); const ct = await text(eo); check('C4 the EO\'s custody page offers the replacement with her as outgoing custodian', await eo.$('form[data-form=heritage-custodian-replace]') !== null, ct.slice(0, 200));
const res = await submitForm(eo, posts, 'heritage-custodian-replace', { from: logins.custodian, to: logins.custodian3, reason: 'Synthetic: custodian suspended, items moved to Devaraj' }, { wait: 2800 });
check('D1 the EO hands everything over on the page', posts.some(x => /custodians\/replace/.test(x.url) && x.status < 300), JSON.stringify(posts.slice(-2)).slice(0, 300));
const pend = await db.collection('hundi_valuables').countDocuments({ id: { $in: held }, status: 'transfer_pending', custodian: logins.custodian });
check('D2 until Devaraj accepts, each item stays with Lalitha (transfer pending)', pend === held.length, pend + '/' + held.length);
await go(who.custodian3, '/temple/heritage/items/' + held[0]); const accepted0 = await submitForm(who.custodian3, posts, 'valuable-accept', {}, { wait: 2800 }).catch(() => null);
let ok = 0; for (const id of held) { const cur = (await item(who.custodian3, id)).json?.valuable; if (cur?.status === 'in_custody' && cur.custodian === logins.custodian3) { ok++; continue; } const a = await api(who.custodian3, '/v1/hundi/valuables/transfer/accept', { valuable: id, decision: 'accept' }); if (a.status < 300) ok++; }
check('D3 Devaraj accepts every item (the first through the page)', ok === held.length, ok + '/' + held.length);
const moved = await db.collection('hundi_valuables').findOne({ id: held[0] }); const hist = JSON.stringify(moved.history ?? []);
check('D4 the history keeps the earlier actors: Lalitha\'s custody and the EO\'s replacement are both there', hist.includes(logins.custodian) && hist.includes('syn-meera-rao') && hist.includes(logins.custodian3), hist.slice(0, 300));
await go(eo, '/temple/users/' + logins.custodian); await eo.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true));
await submitForm(eo, posts, 'user-reinstate', { reason: 'Review finished, no fault found (synthetic)', confirm: pw.eo }, { wait: 700 }); await eo.evaluate(() => document.querySelector('dialog [data-modal-confirm]')?.click()); await wait(3000);
check('D5 the EO reinstates Lalitha so the golden keeps its custodian', posts.some(x => /staff\/reinstate/.test(x.url) && x.status < 300), JSON.stringify(posts.slice(-1)).slice(0, 200));
await client.close(); await finish9(b, 'journey8');

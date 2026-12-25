// Red Team Phase 5, journey 17 (browser, DISPOSABLE temple kar-tm999809): who may decide Accommodation changes when powers are handed over, taken back, expire, and when people leave.
// After phase4/setup19.mjs (an Executive Officer whose Ministry order may be handed over and caps each decision at Rs 5,000, an administrator, two cashiers). Checks: an acting seat for another power cannot
// decide stay changes, a hand-over of the room-approval power decides within the cap and not above it, never the person's own ask, taken back, expired, a worker suspended during an active stay
// (the stay finishes in other hands), and the Executive Officer replaced while Accommodation asks wait. Removed by discard-disposable.mjs --phase4.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade node dev/red-team/phase5/journey17.mjs   Writes red-team/phase5/journey17-report.json
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { launch, newPage, signIn, dcPassword, base, wait, makeCheck, watchPosts, submit, ok, shot as shot0 } from '../phase4/lib4.mjs';
import { istDay } from './lib5.mjs';
const ID = 'kar-tm999809';
const P = {
  a: ['syn-gov-eo-a', 'Quartz-Lantern-Harbor-9901a!'], admin: ['syn-gov-admin', 'Marble-Falcon-River-9903c!'], c1: ['syn-gov-cash1', 'Pepper-Violet-Dune-9904d!'], c2: ['syn-gov-cash2', 'Pepper-Violet-Dune-9905e!'],
  b: { name: 'Governance Officer B', login: 'syn-gov-eo-b', temp: 'Quartz-Lantern-Harbor-Temp-9902!', next: 'Quartz-Lantern-Harbor-9902b!', mobile: '9000001902' },
};
const results = [], errs = [], posts = []; const check = makeCheck(results); const shot = (p, n) => shot0(p, 'p5-j17-' + n);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch();
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); watchPosts(posts)(p); return p; };
const inOk = r => !!r.camera && /\/(temple|ministry|staff)/.test(r.url);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(1000); };
const body = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const post0 = (p, path, data) => p.evaluate(async (path, data) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 700) }; }, path, data);
const post = async (p, path, data) => { for (let i = 0; ; i++) { try { await p.goto(base + '/temple', { waitUntil: 'load' }); await wait(500); return await post0(p, path, data); } catch (e) { if (i >= 2) return { status: 0, text: String(e).slice(0, 200) }; await wait(1800); } } };
const sess = p => p.evaluate(async () => { try { const r = await fetch('/v1/session', { credentials: 'same-origin' }); const j = await r.json().catch(() => ({})); return { status: r.status, perms: j.active?.permissions ?? [], roles: j.active?.roles ?? [] }; } catch (e) { return { status: 0, perms: [], roles: [] }; } });
const sign = async who => { const p = await mk(); const s = await signIn(p, ...(Array.isArray(who) ? who : [who.login, who.next])); await wait(1200); return { p, s }; };
const clickModal = async p => { await wait(700); await p.click('[data-modal-confirm]').catch(() => {}); await wait(2500); };
const clickIn = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2600); return posts.slice(); };
const day = n => istDay(new Date(Date.now() + n * 86400e3)); const tag = Date.now().toString(36).slice(-4);
const chg = id => db.collection('stay_changes').findOne({ id });
const grant = async (eo, login, roles) => { await go(eo, '/temple/users/' + login); for (const r of roles) await eo.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }).catch(() => {}); return clickIn(eo, 'form[data-form=user-roles] button[type=submit]'); };
const propose = async (p, extra) => post(p, '/v1/accommodation/governance/propose', { kind: 'complimentary', requestKey: 'p5j17-' + tag + Math.random().toString(36).slice(2, 7), ...extra });
const cid = r => (r.text.match(/"change":\{"id":"([0-9a-f-]{36})"/) ?? [])[1];
const decide = (p, id, decision = 'approve') => post(p, '/v1/accommodation/governance/decide', { change: id, decision, reason: 'Checked against the order and the limits' });
try {
  const dc = await mk(); const s0 = await signIn(dc, 'syn-girish-bhat', dcPassword); check('N00 the District Commissioner signs in', inOk(s0), JSON.stringify(s0));
  const A = await sign(P.a), AD = await sign(P.admin), C1 = await sign(P.c1), C2 = await sign(P.c2); let eo = A.p, ad = AD.p, c1 = C1.p, c2 = C2.p;
  check('N01 the officer, the administrator and both cashiers sign in', [A, AD, C1, C2].every(x => inOk(x.s)), JSON.stringify([A, AD, C1, C2].map(x => x.s.url)));
  // set up Accommodation at this temple through the real chain
  let r = await grant(eo, P.admin[0], ['accommodation-administrator']); check('N02 the officer gives the administrator the Accommodation administrator job', ok(r, /users\/roles/), JSON.stringify(r));
  r = await grant(eo, P.c1[0], ['accommodation-worker']); r = await grant(eo, P.c2[0], ['accommodation-worker']);
  ad = (await sign(P.admin)).p; await go(ad, '/temple/modules'); await ad.evaluate(() => document.querySelector('[data-ma-ask=accommodation] summary')?.click()); r = await clickIn(ad, '[data-ma-ask=accommodation] button[type=submit]'); check('N03 the administrator asks to open Accommodation', ok(r, /modules\/requests/), JSON.stringify(r));
  await go(eo, '/temple/modules'); await clickIn(eo, 'form[data-form=module-request-eo-approve] button[type=submit]'); await go(dc, '/ministry/modules'); r = await clickIn(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('N04 the officer and the DC open it', ok(r, /requests\/handle/), JSON.stringify(r));
  await go(ad, '/temple/accommodation/setup');
  await submit(ad, posts, 'form[data-form=facility-create]', { name: 'Governance House', location: 'Governance Road' }); await go(ad, '/temple/accommodation/setup'); await submit(ad, posts, 'form[data-form=roomtype-create]', { name: 'Gov double', units: '4', maxGuests: '2' });
  await go(ad, '/temple/accommodation/setup'); await ad.$eval('form[data-form=rooms-add] select[name=roomType]', x => { const o = [...x.options].find(o => o.text.startsWith('Gov double')); x.value = o.value; }); await submit(ad, posts, 'form[data-form=rooms-add]', { labels: 'G1,G2,G3,G4' });
  await go(ad, '/temple/accommodation/setup'); await ad.$eval('form[data-form=rate-propose] select[name=target]', x => { const o = [...x.options].find(o => o.text.startsWith('Gov double')); x.value = o.value; }); r = await submit(ad, posts, 'form[data-form=rate-propose]', { amount: '1000', effectiveFrom: day(0), reason: 'Opening synthetic price' });
  await go(eo, '/temple/accommodation'); r = await clickIn(eo, 'form[data-form=rate-approve] button[type=submit]'); check('N05 the administrator sets up a guest house and a ₹1,000 price; the officer approves it', ok(r, /rates\/decide/), JSON.stringify(r));
  const rt = await db.collection('accommodation_room_types').findOne({ institution: ID, name: 'Gov double' });
  const comp = (nights, rooms, who, extra = {}) => propose(who, { roomType: rt.id, rooms, guests: rooms, checkIn: day(20), checkOut: day(20 + nights), guestName: 'Synthetic Guest ' + tag, guestPhone: '9876500' + String(800 + Math.floor(Math.random() * 99)), beneficiary: 'Synthetic scholar group', concessionKind: 'free', reason: 'Visiting scholar, synthetic test', ...extra });
  // A. an acting seat for another power does not decide Accommodation asks
  const q1 = cid(await comp(1, 1, ad)); check('N06 the administrator asks for a one-night free stay (₹1,000, inside the officer\'s limits)', !!q1, 'no id');
  let del = await post(eo, '/v1/lifecycle/delegate', { account: P.c2[0], permissions: ['adjustment.approve'], validUntil: new Date(Date.now() + 3 * 3600e3).toISOString(), instrument: 'Cover ' + tag, reason: 'Cover for return decisions only', confirm: P.a[1] });
  c2 = (await sign(P.c2)).p; let t = await decide(c2, q1);
  check('N07 a hand-over of a different power (return approval) does not let her decide a stay ask: refused, still waiting', del.status === 200 && t.status === 403 && (await chg(q1))?.status === 'proposed', JSON.stringify([del.status, t]));
  // B. the right power, within the cap
  await go(eo, '/temple/staff'); await eo.evaluate(() => document.querySelectorAll('details').forEach(d => d.setAttribute('open', ''))); await eo.evaluate(() => { const f = document.querySelector('form[data-form=revoke-delegation]'); const c = f?.querySelector('[name=confirm]'); if (c) c.value = ''; f?.requestSubmit(); }); await clickModal(eo);
  const boxes = await (async () => { await go(eo, '/temple/staff'); await eo.evaluate(() => document.querySelector('.ap-delegate')?.setAttribute('open', '')); return eo.$$eval('form[data-form=delegate] input[name="permissions[]"]', e => e.map(x => x.value)); })();
  check('N08 the hand-over form offers the room-approval power', boxes.includes('room.block.approve'), JSON.stringify(boxes));
  del = await post(eo, '/v1/lifecycle/delegate', { account: P.c2[0], permissions: ['room.block.approve'], validUntil: new Date(Date.now() + 3 * 3600e3).toISOString(), instrument: 'Leave ' + tag, reason: 'Officer on leave; she decides Accommodation asks', confirm: P.a[1] });
  c2 = (await sign(P.c2)).p; let ss = await sess(c2); check('N09 after signing in again she holds the room-approval power next to her front desk job', del.status === 200 && ss.perms.includes('room.block.approve'), JSON.stringify([del.status, ss]));
  t = await decide(c2, q1); const d1 = await chg(q1); check('N10 she decides the ₹1,000 ask: approved, and the record names her, not the officer', t.status === 200 && d1?.status === 'approved' && /gov-cash2/.test(JSON.stringify(d1.eo ?? '')), JSON.stringify([t.status, d1?.status, d1?.eo]));
  // C. above the cap: 6 nights x 2 rooms x ₹1,000 = ₹12,000 > ₹5,000 cap; also above the officer's own comp limits so it needs the DC after the EO stage
  const q2 = cid(await comp(6, 2, ad)); t = await decide(c2, q2); check('N11 a ₹12,000 ask is above the order\'s ₹5,000 cap: refused for her, it stays waiting', !!q2 && t.status === 403 && (await chg(q2))?.status === 'proposed', JSON.stringify([q2, t]));
  // D. her own ask
  const q3 = cid(await comp(1, 1, c2)); t = q3 ? await decide(c2, q3) : { status: -1, text: 'she cannot ask' };
  check('N12 she cannot decide an ask of her own (she is not an administrator, so she cannot even ask: refused either way)', !q3 || t.status === 403, JSON.stringify([q3, t]));
  // E. taken back
  await go(eo, '/temple/staff'); await eo.evaluate(() => document.querySelectorAll('details').forEach(d => d.setAttribute('open', ''))); const tb = await eo.evaluate(() => { const f = document.querySelector('form[data-form=revoke-delegation]'); if (!f) return false; const c = f.querySelector('[name=confirm]'); if (c) c.value = ''; f.requestSubmit(); return true; }); await clickModal(eo);
  const q4 = cid(await comp(1, 1, ad)); t = await decide(c2, q4); ss = await sess(c2); check('N13 the officer takes the hand-over back: her open session can no longer decide, and the power is gone from her list', tb && !(t.status >= 200 && t.status < 300) && !ss.perms.includes('room.block.approve') && (await chg(q4))?.status === 'proposed', JSON.stringify([tb, t, ss]));
  // F. expiry
  const short = await post(eo, '/v1/lifecycle/delegate', { account: P.c2[0], permissions: ['room.block.approve'], validUntil: new Date(Date.now() + 80000).toISOString(), instrument: 'Short cover ' + tag, reason: 'One-minute cover for the expiry test', confirm: P.a[1] });
  c2 = (await sign(P.c2)).p; ss = await sess(c2); check('N14 a very short hand-over works while it lasts', short.status === 200 && ss.perms.includes('room.block.approve'), JSON.stringify([short.status, ss.perms.slice(0, 6)]));
  const wait80 = 85000 - (Date.now() - Number(new Date(JSON.parse(short.text).validUntil ?? Date.now()))); await wait(Math.max(0, 90000 - 0)); t = await decide(c2, q4);
  check('N15 after it ends she is refused (the ask stays waiting)', !(t.status >= 200 && t.status < 300) && (await chg(q4))?.status === 'proposed', JSON.stringify(t));
  // G. a worker is suspended during an active stay; the stay finishes in other hands
  await go(c1, '/temple/accommodation/bookings/new'); await fill(c1, '[name="guest.name"]', 'Synthetic Active Stay ' + tag); await fill(c1, '[name="guest.phone"]', '9876500811'); await fill(c1, '[name=guests]', '2'); await fill(c1, '[name=checkIn]', day(0)); await fill(c1, '[name=checkOut]', day(1));
  await c1.$$eval('input[name=roomType]', els => { els[0].checked = true; els[0].dispatchEvent(new Event('change', { bubbles: true })); }); r = await clickIn(c1, 'form[data-form=booking-create] button[type=submit]'); const stayUrl = c1.url();
  check('N16 the first cashier (front desk) books a stay for today', ok(r, /accommodation\/bookings/) && /bookings\//.test(stayUrl), JSON.stringify(r));
  await fill(c1, 'form[data-form=guest-id-capture] input[name=number]', 'SYN-ID-9099'); await c1.$eval('form[data-form=guest-id-capture] input[name=purposeAcknowledged]', e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); }); await clickIn(c1, 'form[data-form=guest-id-capture] button[type=submit]');
  await c1.$$eval('[data-room-pick] input[type=checkbox]', els => { const e = els[0]; if (e) { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); } }); r = await clickIn(c1, 'form[data-form=booking-checkin] button[type=submit]'); check('N17 and checks the guest in', ok(r, /check-in/), JSON.stringify(r));
  await go(eo, '/temple/users/' + P.c1[0]); await fill(eo, 'form[data-form=user-suspend] [name=reason]', 'Cash difference under review'); await fill(eo, 'form[data-form=user-suspend] [name=confirm]', P.a[1]); await eo.$eval('form[data-form=user-suspend]', e => e.requestSubmit()); await clickModal(eo);
  const before = await db.collection('accommodation_bookings').countDocuments({ institution: ID });
  posts.length = 0; const st = await post(c1, '/v1/accommodation/bookings/check-out', { booking: stayUrl.split('/').pop() });
  check('N18 the suspended worker is refused at once on the open page, nothing changes on the stay', st.status >= 400 && (await db.collection('accommodation_bookings').findOne({ id: stayUrl.split('/').pop() })).status === 'checked_in', JSON.stringify(st));
  const rs = await sign(P.c1); check('N19 she cannot sign in while suspended', !/\/temple/.test(rs.s.url), JSON.stringify(rs.s).slice(0, 140));
  c2 = (await sign(P.c2)).p; const co = await post(c2, '/v1/accommodation/bookings/check-out', { booking: stayUrl.split('/').pop() }); check('N20 the second front desk worker checks the guest out: the stay is not stranded', co.status === 200, JSON.stringify(co));
  await go(eo, '/temple/users/' + P.c1[0]); await fill(eo, 'form[data-form=user-reinstate] [name=reason]', 'Review finished'); await fill(eo, 'form[data-form=user-reinstate] [name=confirm]', P.a[1]); await eo.$eval('form[data-form=user-reinstate]', e => e.requestSubmit()); await clickModal(eo);
  // H. the Executive Officer is replaced with asks waiting
  const wait1 = cid(await comp(1, 1, ad)); const clos = cid(await post(ad, '/v1/accommodation/governance/propose', { kind: 'closure', requestKey: 'p5j17c-' + tag, facility: (await db.collection('accommodation_facilities').findOne({ institution: ID }))?.id, from: day(40), to: day(42), reason: 'Synthetic roof work' }));
  check('N21 two asks wait for the Executive Officer role (a free stay and a closure)', !!wait1 && !!clos, JSON.stringify([wait1, clos]));
  const Tid = ID; await go(dc, '/ministry/registry/temples/' + Tid); await dc.$eval('[data-replace-officer]', e => { e.open = true; });
  { const f = 'form[data-form=officer-person-add]:has([name=replace])'; for (const k of ['name', 'login', 'password', 'enrollment', 'mobile']) await fill(dc, `${f} [name=${k}]`, k === 'enrollment' ? 'syn-enrollment-' + P.b.login + tag : k === 'password' ? P.b.temp : P.b[k]).catch(() => {}); await dc.$eval(f, e => e.requestSubmit()); await wait(2500); }
  await go(dc, '/ministry/registry/temples/' + Tid); await dc.$eval('[data-replace-officer]', e => { e.open = true; }); { const n = 'form[action="/v1/registry/officer"]:has([name=replace])'; await fill(dc, n + ' [name=nominee]', P.b.login); await fill(dc, n + ' [name=reason]', 'Officer A transferred; officer B takes the post'); await dc.$eval(n, e => e.requestSubmit()); await wait(2500); }
  await go(dc, '/ministry/registry/temples/' + Tid); { const Fm = 'form[action="/v1/registry/changes/approve"]'; for (const [k, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-GOV-A2', orderUntil: '2031-12-21', orderLimit: '20000', reason: 'Replacement order recorded; limit 20,000 per decision.' })) await fill(dc, `${Fm} [name=${k}]`, v).catch(() => {}); await dc.$eval(`${Fm} [name=orderDelegable]`, e => { e.checked = false; }).catch(() => {}); await dc.$eval(Fm, e => e.requestSubmit()); await wait(2800); }
  const sA = (await sess(eo)).status; const dA = await decide(eo, wait1);
  check('N22 officer A\'s open session is refused at once, and a decision sent with it is refused', (sA === 401 || sA === 403 || sA === 0) && !(dA.status >= 200 && dA.status < 300) && (await chg(wait1))?.status === 'proposed', JSON.stringify([sA, dA]));
  { const q = await mk(); await signIn(q, P.b.login, P.b.temp); await wait(1200); const i = await q.$$('input[type=password]'); if (i.length >= 2) { await i[0].type(P.b.temp); await i[1].type(P.b.next); if (i[2]) await i[2].type(P.b.next); await q.click('button[type=submit]'); await wait(2500); } await q.close(); }
  const B = await sign(P.b); const eoB = B.p; check('N23 officer B signs in as the Executive Officer', inOk(B.s) && /\/temple/.test(B.s.url), JSON.stringify(B.s));
  await go(eoB, '/temple/accommodation/governance'); const bq = await body(eoB); await shot(eoB, 'H1-new-eo-queue'); check('N24 officer B sees the free stay that was waiting, with who asked', /Synthetic Guest/.test(bq) && /Waiting for the Executive Officer/.test(bq), bq.slice(0, 300));
  t = await decide(eoB, wait1); const dB = await chg(wait1); check('N25 B decides it; the record names B', t.status === 200 && /gov-eo-b/.test(JSON.stringify(dB?.eo ?? '')), JSON.stringify([t.status, dB?.eo]));
  t = await decide(eoB, clos); check('N26 B also decides the closure that was waiting (the closure becomes active)', t.status === 200 && (await chg(clos))?.status === 'approved', JSON.stringify([t.status, (await chg(clos))?.status]));
  const d1b = await chg(q1); check('N27 the earlier decision of the acting cashier keeps her name', /gov-cash2/.test(JSON.stringify(d1b?.eo ?? '')), JSON.stringify(d1b?.eo));
} catch (e) { check('ERR journey crashed', false, e.stack); }
writeFileSync(new URL('../../../../red-team/phase5/journey17-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close();

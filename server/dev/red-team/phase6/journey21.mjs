// Red Team Phase 6 round 2, journey 21 (browser, DISPOSABLE temple kar-tm999809): who may decide Food and Prasada asks when powers are handed over, taken back, expire, when a worker is suspended and when the
// Executive Officer is replaced with asks waiting. After phase4/setup19.mjs (an Executive Officer whose Ministry order may be handed over and caps each decision at Rs 5,000, an administrator, two cashiers).
// Food is opened at that temple through the real chain (Administrator -> EO -> DC). Removed by discard-disposable.mjs --phase4. Usage: MYPRAYER_MINISTRY_APPROVALS=cascade node dev/red-team/phase6/journey21.mjs
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { launch, newPage, signIn, dcPassword, base, wait, makeCheck, watchPosts, submit, ok, shot as shot0 } from '../phase4/lib4.mjs';
import { istDay } from '../phase5/lib5.mjs';
const ID = 'kar-tm999809';
const P = {
  a: ['syn-gov-eo-a', 'Quartz-Lantern-Harbor-9901a!'], admin: ['syn-gov-admin', 'Marble-Falcon-River-9903c!'], c1: ['syn-gov-cash1', 'Pepper-Violet-Dune-9904d!'], c2: ['syn-gov-cash2', 'Pepper-Violet-Dune-9905e!'],
  b: { name: 'Governance Officer B', login: 'syn-gov-eo-b', temp: 'Quartz-Lantern-Harbor-Temp-9902!', next: 'Quartz-Lantern-Harbor-9902b!', mobile: '9000001902' },
};
const results = [], errs = [], posts = []; const check = makeCheck(results); const shot = (p, n) => shot0(p, 'p6-j21-' + n);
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
const rate = (p, target, amount, extra = {}) => post(p, '/v1/hospitality/rates', { module: 'prasada', target, amount, effectiveFrom: day(1), reason: 'Price for the counter (synthetic)', requestKey: 'p6j21-' + tag + Math.random().toString(36).slice(2, 7), ...extra });
const rid = r => (r.text.match(/"rate":\{[^}]*?"id":"([0-9a-f-]{36})"/) ?? r.text.match(/"id":"([0-9a-f-]{36})"/) ?? [])[1];
const decideRate = (p, id, decision = 'approve') => post(p, '/v1/hospitality/rates/decide', { rate: id, decision, reason: 'Checked against the order and the limits' });
const rateRec = id => db.collection('hospitality_rate_revisions').findOne({ id });
try {
  const dc = await mk(); const s0 = await signIn(dc, 'syn-girish-bhat', dcPassword); check('N00 the District Commissioner signs in', inOk(s0), JSON.stringify(s0));
  const A = await sign(P.a), AD = await sign(P.admin), C1 = await sign(P.c1), C2 = await sign(P.c2); let eo = A.p, ad = AD.p, c1 = C1.p, c2 = C2.p;
  check('N01 the officer, the administrator and both workers sign in', [A, AD, C1, C2].every(x => inOk(x.s)), JSON.stringify([A, AD, C1, C2].map(x => x.s.url)));
  let r = await grant(eo, P.admin[0], ['prasada-administrator']); check('N02 the officer gives the administrator the Prasada administrator job', ok(r, /users\/roles/), JSON.stringify(r));
  r = await grant(eo, P.c1[0], ['meal-worker']); r = await grant(eo, P.c2[0], ['meal-worker']);
  ad = (await sign(P.admin)).p; await go(ad, '/temple/modules'); await ad.evaluate(() => document.querySelector('[data-ma-ask=prasada] summary')?.click()); r = await clickIn(ad, '[data-ma-ask=prasada] button[type=submit]'); check('N03 the administrator asks to open Food and prasada', ok(r, /modules\/requests/), JSON.stringify(r));
  await go(eo, '/temple/modules'); await clickIn(eo, 'form[data-form=module-request-eo-approve] button[type=submit]'); await go(dc, '/ministry/modules'); r = await clickIn(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('N04 the officer and the DC open it', ok(r, /requests\/handle/), JSON.stringify(r));
  const itemName = 'Gov laddu ' + tag; const mk1 = await post(ad, '/v1/prasada/offerings', { code: 'GOV' + tag.toUpperCase(), name: itemName, kind: 'prasada', unit: 'piece', charge: 'paid', serviceClass: 'paid_prasada', perReservationLimit: 4 });
  const off = JSON.parse(mk1.text).offering; check('N05 the administrator adds a paid item (no price yet)', mk1.status === 201 && !!off?.id, JSON.stringify(mk1).slice(0, 300));
  // A. the right job to ask, a wrong power handed over
  const q1 = rid(await rate(ad, off.id, '40')); check('N06 the administrator asks for a price of ₹40 (goes to the Executive Officer)', !!q1, 'no id');
  let del = await post(eo, '/v1/lifecycle/delegate', { account: P.c2[0], permissions: ['adjustment.approve'], validUntil: new Date(Date.now() + 3 * 3600e3).toISOString(), instrument: 'Cover ' + tag, reason: 'Cover for return decisions only', confirm: P.a[1] });
  c2 = (await sign(P.c2)).p; let t = await decideRate(c2, q1);
  check('N07 a hand-over of a different power (return approval) does not let her decide a price: refused, still waiting', del.status === 200 && t.status === 403 && (await rateRec(q1))?.status === 'pending', JSON.stringify([del.status, t, (await rateRec(q1))?.status]));
  // B. the right power within the cap
  await go(eo, '/temple/staff'); await eo.evaluate(() => document.querySelectorAll('details').forEach(d => d.setAttribute('open', ''))); await eo.evaluate(() => { const f = document.querySelector('form[data-form=revoke-delegation]'); const c = f?.querySelector('[name=confirm]'); if (c) c.value = ''; f?.requestSubmit(); }); await clickModal(eo);
  const boxes = await (async () => { await go(eo, '/temple/staff'); await eo.evaluate(() => document.querySelector('.ap-delegate')?.setAttribute('open', '')); return eo.$$eval('form[data-form=delegate] input[name="permissions[]"]', e => e.map(x => x.value)); })();
  check('N08 the hand-over form offers the price-approval power', boxes.includes('tariff.approve'), JSON.stringify(boxes));
  del = await post(eo, '/v1/lifecycle/delegate', { account: P.c2[0], permissions: ['tariff.approve'], validUntil: new Date(Date.now() + 3 * 3600e3).toISOString(), instrument: 'Leave ' + tag, reason: 'Officer on leave; she decides prices', confirm: P.a[1] });
  c2 = (await sign(P.c2)).p; let ss = await sess(c2); check('N09 after signing in again she holds the price-approval power next to her serving job', del.status === 200 && ss.perms.includes('tariff.approve'), JSON.stringify([del.status, del.text.slice(0, 200), ss.perms.slice(0, 8)]));
  t = await decideRate(c2, q1); const d1 = await rateRec(q1); check('N10 she decides the ₹40 price: approved, and the record names her, not the officer', t.status === 200 && d1?.status === 'approved' && /gov-cash2/.test(JSON.stringify(d1)), JSON.stringify([t.status, t.text.slice(0, 200), d1?.status]));
  // D. her own ask
  const q3 = rid(await rate(c2, off.id, '41', { effectiveFrom: day(3) })); t = q3 ? await decideRate(c2, q3) : { status: -1, text: 'she cannot ask' };
  check('N12 she cannot decide a price she asked for herself (she may not even ask: refused either way)', !q3 || t.status === 403, JSON.stringify([q3, t.status]));
  // E. taken back
  await go(eo, '/temple/staff'); await eo.evaluate(() => document.querySelectorAll('details').forEach(d => d.setAttribute('open', ''))); const tb = await eo.evaluate(() => { const f = document.querySelector('form[data-form=revoke-delegation]'); if (!f) return false; const c = f.querySelector('[name=confirm]'); if (c) c.value = ''; f.requestSubmit(); return true; }); await clickModal(eo);
  const q4 = rid(await rate(ad, off.id, '42', { effectiveFrom: day(4) })); t = await decideRate(c2, q4); ss = await sess(c2); check('N13 the officer takes the hand-over back: her open session can no longer decide, and the power is gone', tb && !(t.status >= 200 && t.status < 300) && !ss.perms.includes('tariff.approve') && (await rateRec(q4))?.status === 'pending', JSON.stringify([tb, t.status, ss.perms.slice(0, 8)]));
  // F. expiry
  const short = await post(eo, '/v1/lifecycle/delegate', { account: P.c2[0], permissions: ['tariff.approve'], validUntil: new Date(Date.now() + 80000).toISOString(), instrument: 'Short cover ' + tag, reason: 'One-minute cover for the expiry test', confirm: P.a[1] });
  c2 = (await sign(P.c2)).p; ss = await sess(c2); check('N14 a very short hand-over works while it lasts', short.status === 200 && ss.perms.includes('tariff.approve'), JSON.stringify([short.status, ss.perms.slice(0, 6)]));
  await wait(90000); t = await decideRate(c2, q4); check('N15 after it ends she is refused (the price stays waiting)', !(t.status >= 200 && t.status < 300) && (await rateRec(q4))?.status === 'pending', JSON.stringify([t.status, t.text.slice(0, 160)]));
  // C. above the cap: handed over again, she decides the waiting ₹42 price, then is refused a ₹6,000 price (the order's cap is ₹5,000 per decision)
  del = await post(eo, '/v1/lifecycle/delegate', { account: P.c2[0], permissions: ['tariff.approve'], validUntil: new Date(Date.now() + 3 * 3600e3).toISOString(), instrument: 'Leave again ' + tag, reason: 'Officer on leave again', confirm: P.a[1] });
  c2 = (await sign(P.c2)).p; t = await decideRate(c2, q4); check('N15b handed over again, she decides the waiting ₹42 price (inside the cap)', del.status === 200 && t.status === 200 && (await rateRec(q4))?.status === 'approved', JSON.stringify([del.status, t.status, t.text.slice(0, 120)]));
  // C2. what a hand-over never covers (Phase 6 round 3): reprint a coupon, take a payment back, give complimentary food. Still holding the price power, the acting seat is refused each; the officer's own seat is not.
  const slotAt = async (item, hour) => JSON.parse((await post(ad, '/v1/prasada/slots', { offering: item, date: day(1), start: hour + ':00', end: hour + ':45', capacity: 10 })).text).slot?.id;
  const sSlot = await slotAt(off.id, '07'); const sale = await post(c1, '/v1/prasada/orders', { requestKey: 'p6j21-nd-' + tag, lines: [{ slot: sSlot, quantity: 1 }], payment: { mode: 'cash' } }); const cpn = (sale.text.match(/"coupons":\[\{"id":"([0-9a-f-]{36})"/) ?? sale.text.match(/"coupon":\{"id":"([0-9a-f-]{36})"/) ?? [])[1];
  check('N27 a cashier sells a paid coupon at the counter (for the reprint and reversal checks)', sale.status < 300 && !!cpn, JSON.stringify(sale).slice(0, 300));
  const rp = await post(c2, '/v1/prasada/coupons/reprint', { coupon: cpn, reason: 'Torn at the counter (synthetic)' }); const rv = await post(c2, '/v1/prasada/coupons/reverse', { coupon: cpn, reason: 'Wrong item sold (synthetic)' });
  const cDoc = await db.collection('prasada_coupons').findOne({ id: cpn });
  check('N28 the acting seat, holding the price power, is refused a reprint and a payment reversal (403), and the coupon is untouched', rp.status === 403 && rv.status === 403 && cDoc?.status === 'reserved' && !cDoc?.paymentReversed && !(cDoc?.reprints?.length), JSON.stringify([rp.status, rp.text.slice(0, 120), rv.status, rv.text.slice(0, 120)]));
  const cOff = JSON.parse((await post(ad, '/v1/prasada/offerings', { code: 'CMP' + tag, name: 'Complimentary box ' + tag, kind: 'prasada', unit: 'box', charge: 'paid', serviceClass: 'complimentary', perReservationLimit: 2 })).text).offering; const cq = rid(await rate(ad, cOff?.id, '10', { effectiveFrom: day(0) })); const cd = await decideRate(eo, cq);
  const cSlot = await slotAt(cOff?.id, '09'); const lines = [{ slot: cSlot, quantity: 1, entitlement: 'CONCESSION-' + tag }];
  const cmpActing = await post(c2, '/v1/prasada/orders', { requestKey: 'p6j21-cm1-' + tag, lines }); const cmpOwn = await post(eo, '/v1/prasada/orders', { requestKey: 'p6j21-cm2-' + tag, lines });
  check('N29 the acting seat is refused complimentary food (403, nothing recorded), the officer\'s own seat is given it', cd.status === 200 && cmpActing.status === 403 && (await db.collection('prasada_coupons').countDocuments({ 'entitlement.reference': 'CONCESSION-' + tag })) === 1 && cmpOwn.status < 300, JSON.stringify([cd.status, cmpActing.status, cmpActing.text.slice(0, 100), cmpOwn.status, cmpOwn.text.slice(0, 160)]));
  const myCpn = (cmpOwn.text.match(/"coupons":\[\{"id":"([0-9a-f-]{36})"/) ?? [])[1];
  const rpEo = await post(eo, '/v1/prasada/coupons/reprint', { coupon: cpn, reason: 'Torn at the counter (synthetic)' }); const rvEo = await post(eo, '/v1/prasada/coupons/reverse', { coupon: cpn, reason: 'Wrong item sold (synthetic)' });
  check('N30 the officer\'s own seat can reprint and reverse (the acts are not simply closed to everyone)', rpEo.status === 200 && rvEo.status === 200, JSON.stringify([rpEo.status, rpEo.text.slice(0, 160), rvEo.status, rvEo.text.slice(0, 160)]));
  const q2 = rid(await rate(ad, off.id, '6000', { effectiveFrom: day(2) })); t = await decideRate(c2, q2); check('N11 a ₹6,000 price is above the order\'s ₹5,000 cap: refused for her, it stays waiting', !!q2 && t.status === 403 && (await rateRec(q2))?.status === 'pending', JSON.stringify([q2, t.status, t.text.slice(0, 160)]));
  // G. a distribution worker is suspended: her open page is refused at once and the other worker is unaffected
  const probe = { coupon: '00000000-0000-4000-8000-000000000000', quantity: 1 };
  const pre = await post(c1, '/v1/prasada/fulfil', probe); check('N16 before suspension the worker\'s request reaches the serving check (refused for a made-up coupon, not for her session)', pre.status !== 401 && pre.status !== 0, JSON.stringify(pre));
  await go(eo, '/temple/users/' + P.c1[0]); await fill(eo, 'form[data-form=user-suspend] [name=reason]', 'Cash difference under review'); await fill(eo, 'form[data-form=user-suspend] [name=confirm]', P.a[1]); await eo.$eval('form[data-form=user-suspend]', e => e.requestSubmit()); await clickModal(eo);
  const post1 = await post(c1, '/v1/prasada/fulfil', probe); check('N17 after suspension her open session is refused at once', post1.status === 401 || post1.status === 403, JSON.stringify(post1));
  const rs = await sign(P.c1); check('N18 she cannot sign in while suspended', !/\/temple/.test(rs.s.url), JSON.stringify(rs.s).slice(0, 140));
  const other = await post(c2, '/v1/prasada/fulfil', probe); check('N19 the other worker is not affected (her request still reaches the serving check)', other.status !== 401 && other.status !== 0, JSON.stringify(other));
  await go(eo, '/temple/users/' + P.c1[0]); await fill(eo, 'form[data-form=user-reinstate] [name=reason]', 'Review finished'); await fill(eo, 'form[data-form=user-reinstate] [name=confirm]', P.a[1]); await eo.$eval('form[data-form=user-reinstate]', e => e.requestSubmit()); await clickModal(eo);
  // H. the Executive Officer is replaced with asks waiting
  const w1 = q2; // the ₹6,000 ask is still waiting (one open ask per item); the new officer's order allows ₹20,000
  const w2 = cid(await post(ad, '/v1/accommodation/governance/propose', { kind: 'online_meal', requestKey: 'p6j21o-' + tag, offering: off.id, enable: true, reason: 'Sell this online (synthetic)' }));
  check('N20 two asks wait for the Executive Officer role (a price and "sell online")', !!w1 && !!w2, JSON.stringify([w1, w2]));
  const Tid = ID; await go(dc, '/ministry/registry/temples/' + Tid); await dc.$eval('[data-replace-officer]', e => { e.open = true; });
  { const f = 'form[data-form=officer-person-add]:has([name=replace])'; for (const k of ['name', 'login', 'password', 'enrollment', 'mobile']) await fill(dc, `${f} [name=${k}]`, k === 'enrollment' ? 'syn-enrollment-' + P.b.login + tag : k === 'password' ? P.b.temp : P.b[k]).catch(() => {}); await dc.$eval(f, e => e.requestSubmit()); await wait(2500); }
  await go(dc, '/ministry/registry/temples/' + Tid); await dc.$eval('[data-replace-officer]', e => { e.open = true; }); { const n = 'form[action="/v1/registry/officer"]:has([name=replace])'; await fill(dc, n + ' [name=nominee]', P.b.login); await fill(dc, n + ' [name=reason]', 'Officer A transferred; officer B takes the post'); await dc.$eval(n, e => e.requestSubmit()); await wait(2500); }
  await go(dc, '/ministry/registry/temples/' + Tid); { const Fm = 'form[action="/v1/registry/changes/approve"]'; for (const [k, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-GOV-F2', orderUntil: '2031-12-21', orderLimit: '20000', reason: 'Replacement order recorded; limit 20,000 per decision.' })) await fill(dc, `${Fm} [name=${k}]`, v).catch(() => {}); await dc.$eval(`${Fm} [name=orderDelegable]`, e => { e.checked = false; }).catch(() => {}); await dc.$eval(Fm, e => e.requestSubmit()); await wait(2800); }
  const sA = (await sess(eo)).status; const dA = await decideRate(eo, w1);
  check('N21 officer A\'s open session is refused at once, and a decision sent with it is refused', (sA === 401 || sA === 403 || sA === 0) && !(dA.status >= 200 && dA.status < 300) && (await rateRec(w1))?.status === 'pending', JSON.stringify([sA, dA.status]));
  { const q = await mk(); await signIn(q, P.b.login, P.b.temp); await wait(1200); const i = await q.$$('input[type=password]'); if (i.length >= 2) { await i[0].type(P.b.temp); await i[1].type(P.b.next); if (i[2]) await i[2].type(P.b.next); await q.click('button[type=submit]'); await wait(2500); } await q.close(); }
  const B = await sign(P.b); const eoB = B.p; check('N22 officer B signs in as the Executive Officer', inOk(B.s) && /\/temple/.test(B.s.url), JSON.stringify(B.s));
  await go(eoB, '/temple/prasada/setup'); const bq = await body(eoB); await shot(eoB, 'H1-new-eo-queue'); check('N23 officer B sees the price and the "sell online" ask that were waiting, with who asked', /Gov laddu/.test(bq) && /Waiting for the Executive Officer|Approve|Turn down/.test(bq), bq.slice(0, 300));
  t = await decideRate(eoB, w1); const dB = await rateRec(w1); check('N24 B decides the price; the record names B', t.status === 200 && /gov-eo-b/.test(JSON.stringify(dB ?? '')), JSON.stringify([t.status, t.text.slice(0, 160)]));
  t = await decide(eoB, w2); check('N25 B also decides the "sell online" ask that was waiting (it goes on to the District Commissioner)', t.status === 200 && ['eo_approved', 'approved'].includes((await chg(w2))?.status), JSON.stringify([t.status, (await chg(w2))?.status]));
  const d1b = await rateRec(q1); check('N26 the earlier decision of the acting worker keeps her name', /gov-cash2/.test(JSON.stringify(d1b ?? '')), JSON.stringify(d1b?.decidedBy ?? d1b?.eo ?? ''));
} catch (e) { check('ERR journey crashed', false, e.stack); }
writeFileSync(new URL('../../../../red-team/phase6/journey21-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close();

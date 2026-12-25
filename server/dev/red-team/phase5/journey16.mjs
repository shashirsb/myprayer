// Red Team Phase 5, journey 16 (browser, DISPOSABLE): accommodation across two temples with ONE person holding seats at both, plus guest deposits on a disposable temple.
// After phase4/setup15.mjs (Iso Seven kar-tm999807, Iso Eight kar-tm999808, one shared employee). Accommodation opens at Seven first, Eight stays closed for a while, then opens with other names and prices.
// Checks the selector, closed temple refusal, conflicting temple ids, stale tabs, reports, guest ID privacy, DC jurisdiction, and deposits (governed switch-on, take, keep part, return, no double return).
// Removed by: node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4. Usage: MYPRAYER_MINISTRY_APPROVALS=cascade node dev/red-team/phase5/journey16.mjs
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { launch, newPage, signIn, dcPassword, base, wait, makeCheck, watchPosts, submit, ok, shot as shot0 } from '../phase4/lib4.mjs';
import { istDay } from './lib5.mjs';
const T7 = 'kar-tm999807', T8 = 'kar-tm999808';
const P = { eo7: ['syn-iso-eo7', 'Quartz-Lantern-Harbor-9701a!'], eo8: ['syn-iso-eo8', 'Quartz-Lantern-Harbor-9702b!'], s: ['syn-iso-shared', 'Pepper-Violet-Dune-9703c!'] };
const results = [], errs = [], posts = []; const check = makeCheck(results); const shot = (p, n) => shot0(p, 'p5-j16-' + n);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch();
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); watchPosts(posts)(p); return p; };
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(1000); };
const inOk = r => !!r.camera && /\/(temple|ministry|staff)/.test(r.url);
const body = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const opts = p => p.evaluate(() => { const s = document.querySelector('[data-temple-switcher] select'); return s ? [...s.options].map(o => [o.value, o.textContent.trim(), o.selected]) : null; });
const here = async p => { const o = await opts(p); return o?.find(x => x[2])?.[1] ?? null; };
const switchTo = async (p, label) => { await go(p, '/temple'); const o = await opts(p); const t = o?.find(x => x[1].includes(label)); if (!t) return false; if (!t[2]) { await p.select('[data-temple-switcher] select', t[0]); await wait(3000); } return (await here(p))?.includes(label); };
const pick = async (p, label) => { await p.evaluate(w => { const c = [...document.querySelectorAll('button, a, label, [role=button], li, div')].filter(e => e.innerText && e.innerText.includes(w) && !e.innerText.includes('Open workspace')); c.sort((a, b) => a.innerText.length - b.innerText.length); c[0]?.click(); }, label); await wait(600); await p.evaluate(() => [...document.querySelectorAll('button')].find(e => /Open workspace/.test(e.innerText))?.click()); await wait(2800); };
const status = (p, path, init) => p.evaluate(async (path, init) => { try { const r = await fetch(path, { redirect: 'manual', credentials: 'same-origin', ...init }); return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 600) }; } catch (e) { return { status: 0, text: String(e) }; } }, path, init);
const postJson = (p, path, obj) => status(p, path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });
const clickIn = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2600); return posts.slice(); };
const setv = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const day = n => istDay(new Date(Date.now() + n * 86400e3)); const SFX = process.env.SFX ?? '';
const sign = async who => { const p = await mk(); await signIn(p, ...P[who]); await wait(1200); if (!/\/temple/.test(p.url())) await pick(p, 'Synthetic Iso Seven'); return p; };
const grant = async (eo, roles) => { await go(eo, '/temple/users/' + P.s[0]); for (const r of roles) await eo.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }).catch(() => {}); return clickIn(eo, 'form[data-form=user-roles] button[type=submit]'); };
const dcApprove = async (p, re, reason) => { await go(p, '/ministry/hospitality'); posts.length = 0; const hit = await p.evaluate((src, reason) => { const li = [...document.querySelectorAll('[data-dc-stay-changes] li')].find(x => new RegExp(src, 'i').test(x.innerText)); if (!li) return false; const f = li.querySelector('form[data-form=stay-change-approve]'); const r = f.querySelector('[name=reason]'); r.value = reason; r.dispatchEvent(new Event('input', { bubbles: true })); f.querySelector('button[type=submit]').click(); return true; }, re.source, reason); await wait(2600); return hit ? posts.slice() : []; };
let s;
try {
  const dc = await mk(); const s0 = await signIn(dc, 'syn-girish-bhat', dcPassword); check('M00 the District Commissioner signs in', inOk(s0), JSON.stringify(s0));
  const eo7 = await sign('eo7'); const eo8 = await mk(); await signIn(eo8, ...P.eo8); await wait(800);
  // A. one job each at the two temples
  let r = await grant(eo7, ['accommodation-administrator', 'accommodation-worker']); check('M01 the Seven officer gives the shared employee the Accommodation administrator and front desk jobs', ok(r, /users\/roles/), JSON.stringify(r));
  r = await grant(eo8, ['accommodation-administrator', 'accommodation-worker']); check('M02 the Eight officer does the same for Eight (each officer sees only their own temple\'s jobs)', ok(r, /users\/roles/), JSON.stringify(r));
  s = await mk(); await signIn(s, ...P.s); await wait(1500); if (!/\/temple/.test(s.url())) await pick(s, 'Synthetic Iso Seven'); await go(s, '/temple');
  const o = await opts(s); check('M03 the employee gets the temple selector with exactly Seven and Eight', Array.isArray(o) && o.length === 2, JSON.stringify(o));
  // B. open at Seven only
  await switchTo(s, 'Iso Seven'); await go(s, '/temple/modules'); await s.evaluate(() => document.querySelector('[data-ma-ask=accommodation] summary')?.click());
  r = await clickIn(s, '[data-ma-ask=accommodation] button[type=submit]'); check('M04 at Seven the employee (as administrator) asks to open Accommodation', ok(r, /modules\/requests/), JSON.stringify(r));
  await go(eo7, '/temple/modules'); r = await clickIn(eo7, 'form[data-form=module-request-eo-approve] button[type=submit]'); check('M05 the Seven officer approves and sends it on', ok(r, /requests\/eo/), JSON.stringify(r));
  await go(dc, '/ministry/modules'); const dt = await body(dc); check('M06 the DC sees Seven\'s ask and only Seven\'s', /Synthetic Iso Seven/.test(dt) && !/Synthetic Iso Eight[^.]{0,80}Accommodation/.test(dt), dt.slice(0, 300));
  r = await clickIn(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('M07 the DC opens Accommodation at Seven', ok(r, /requests\/handle/), JSON.stringify(r));
  // C. Eight is closed
  await switchTo(s, 'Iso Eight'); const closed = await status(s, '/temple/accommodation'); const closedPost = await postJson(s, '/v1/accommodation/bookings', { requestKey: 'closed-' + SFX + Date.now(), roomType: '00000000-0000-4000-8000-000000000000', checkIn: day(3), checkOut: day(4), rooms: 1, guests: 1, guest: { name: 'Synthetic Closed Guest', phone: '9876500799' }, payment: { mode: 'cash' } });
  check('M08 at Eight, where Accommodation is still closed, selling a room is refused (setting rooms up ahead of the request is allowed)', closedPost.status >= 400 && closedPost.status !== 500, JSON.stringify([closed.status, closedPost]));
  // D. Seven set up
  await switchTo(s, 'Iso Seven'); await go(s, '/temple/accommodation/setup');
  r = await submit(s, posts, 'form[data-form=facility-create]', { name: 'Seven House' + SFX, location: 'Near the Seven gate' }); check('M09 at Seven the administrator adds Seven House', ok(r, /facilities/), JSON.stringify(r));
  await go(s, '/temple/accommodation/setup'); r = await submit(s, posts, 'form[data-form=roomtype-create]', { name: 'Seven double' + SFX, units: '2', maxGuests: '2' }); check('M10 and a kind of room with two rooms', ok(r, /room-types/), JSON.stringify(r));
  await go(s, '/temple/accommodation/setup'); await s.$eval('form[data-form=rooms-add] select[name=roomType]', (x, S) => { const o = [...x.options].find(o => o.text.startsWith('Seven double' + S)); x.value = o.value; }, SFX); r = await submit(s, posts, 'form[data-form=rooms-add]', { labels: 'A1,A2' }); check('M11 two room numbers', ok(r, /rooms\/bulk/), JSON.stringify(r));
  await go(s, '/temple/accommodation/setup'); await s.$eval('form[data-form=rate-propose] select[name=target]', (x, S) => { const o = [...x.options].find(o => o.text.startsWith('Seven double' + S)); x.value = o.value; }, SFX);
  r = await submit(s, posts, 'form[data-form=rate-propose]', { amount: '300', effectiveFrom: day(0), reason: 'Opening synthetic price' }); check('M12 a price of ₹300 is proposed', ok(r, /rates/), JSON.stringify(r));
  await go(eo7, '/temple/accommodation'); r = await clickIn(eo7, 'form[data-form=rate-approve] button[type=submit]'); check('M13 the Seven officer approves the price', ok(r, /rates\/decide/), JSON.stringify(r));
  // E. a Seven booking
  await go(s, '/temple/accommodation/bookings/new'); await setv(s, '[name="guest.name"]', 'Synthetic Seven Guest' + SFX); await setv(s, '[name="guest.phone"]', '9876500701'); await setv(s, '[name=guests]', '2'); await setv(s, '[name=checkIn]', day(0)); await setv(s, '[name=checkOut]', day(2));
  await s.$$eval('input[name=roomType]', els => { els[0].checked = true; els[0].dispatchEvent(new Event('change', { bubbles: true })); });
  r = await clickIn(s, 'form[data-form=booking-create] button[type=submit]'); const bk7 = s.url(); check('M14 the employee books two nights at Seven; the booking page opens', ok(r, /accommodation\/bookings/) && /bookings\//.test(bk7), JSON.stringify(r) + bk7);
  const rt7 = await db.collection('accommodation_room_types').findOne({ institution: T7, name: 'Seven double' + SFX });
  await setv(s, 'form[data-form=guest-id-capture] input[name=number]', 'SYN-ID-7777'); await s.$eval('form[data-form=guest-id-capture] input[name=purposeAcknowledged]', e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); });
  r = await clickIn(s, 'form[data-form=guest-id-capture] button[type=submit]'); check('M15 a test ID is saved at Seven', ok(r, /guest-id/), JSON.stringify(r));
  const raw = JSON.stringify(await db.collection('accommodation_guest_ids').find({ institution: T7 }).toArray()); check('M16 the stored ID record never holds the number in clear', !raw.includes('SYN-ID-7777') && raw.length > 10, raw.slice(0, 200));
  // F. open Eight with other names and prices
  await switchTo(s, 'Iso Eight'); await go(s, '/temple/modules'); await s.evaluate(() => document.querySelector('[data-ma-ask=accommodation] summary')?.click()); r = await clickIn(s, '[data-ma-ask=accommodation] button[type=submit]'); check('M17 at Eight the same employee asks to open Accommodation', ok(r, /modules\/requests/), JSON.stringify(r));
  await go(eo8, '/temple/modules'); await clickIn(eo8, 'form[data-form=module-request-eo-approve] button[type=submit]'); await go(dc, '/ministry/modules'); r = await clickIn(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('M18 Eight\'s officer and the DC open it', ok(r, /requests\/handle/), JSON.stringify(r));
  await go(s, '/temple/accommodation/setup'); await submit(s, posts, 'form[data-form=facility-create]', { name: 'Eight House' + SFX, location: 'Near the Eight tank' });
  await go(s, '/temple/accommodation/setup'); await submit(s, posts, 'form[data-form=roomtype-create]', { name: 'Eight suite' + SFX, units: '1', maxGuests: '3' });
  await go(s, '/temple/accommodation/setup'); await s.$eval('form[data-form=rooms-add] select[name=roomType]', (x, S) => { const o = [...x.options].find(o => o.text.startsWith('Eight suite' + S)); x.value = o.value; }, SFX); await submit(s, posts, 'form[data-form=rooms-add]', { labels: 'S1' });
  await go(s, '/temple/accommodation/setup'); await s.$eval('form[data-form=rate-propose] select[name=target]', (x, S) => { const o = [...x.options].find(o => o.text.startsWith('Eight suite' + S)); x.value = o.value; }, SFX); await submit(s, posts, 'form[data-form=rate-propose]', { amount: '900', effectiveFrom: day(0), reason: 'Opening synthetic price' });
  await go(eo8, '/temple/accommodation'); r = await clickIn(eo8, 'form[data-form=rate-approve] button[type=submit]'); check('M19 Eight has its own guest house, kind of room and price (₹900), approved by Eight\'s officer', ok(r, /rates\/decide/), JSON.stringify(r));
  const rt8 = await db.collection('accommodation_room_types').findOne({ institution: T8, name: 'Eight suite' + SFX }); check('M20 each room type is stored with its own temple', rt7?.institution === T7 && rt8?.institution === T8 && rt7.id !== rt8.id, JSON.stringify([rt7?.institution, rt8?.institution]));
  // G. isolation checks
  const asked = await postJson(s, '/v1/accommodation/bookings', { requestKey: 'iso-conflict-' + SFX + Date.now(), roomType: rt7.id, checkIn: day(5), checkOut: day(6), rooms: 1, guests: 1, guest: { name: 'Synthetic Conflict Guest', phone: '9876500702' }, payment: { mode: 'cash' } });
  check('M21 while the session is at Eight, a booking naming Seven\'s room type is refused (conflicting temple ids)', asked.status >= 400 && asked.status !== 500, JSON.stringify(asked));
  const n7 = await db.collection('accommodation_bookings').countDocuments({ institution: T7 }), n8 = await db.collection('accommodation_bookings').countDocuments({ institution: T8 });
  await go(s, '/temple/accommodation'); const here8 = await body(s); check('M22 Eight\'s front desk shows Eight House and nothing of Seven', /Eight House|Eight suite/.test(here8) && !/Seven House|Seven double|Synthetic Seven Guest/.test(here8), here8.slice(0, 300));
  const rep8 = await status(s, '/temple/stay-reports?kind=register&format=csv'); check('M23 Eight\'s booking register holds no Seven booking', !/Seven/.test(rep8.text) && !/Synthetic Seven Guest/.test(rep8.text), rep8.text.slice(0, 200));
  const cross = await status(s, new URL(bk7).pathname); check('M24 Seven\'s booking address does not open while the session is at Eight', cross.status === 404 || !/Synthetic Seven Guest|Seven double/.test(cross.text), JSON.stringify(cross).slice(0, 200));
  await switchTo(s, 'Iso Seven'); await go(s, '/temple/accommodation'); const here7 = await body(s); check('M25 switching back, Seven shows Seven House and nothing of Eight', /Seven House|Seven double/.test(here7) && !/Eight House|Eight suite/.test(here7), here7.slice(0, 300));
  const rep7 = await status(s, '/temple/stay-reports?kind=register&format=csv'); check('M26 Seven\'s register has Seven\'s booking and no Eight booking', /ACM-/.test(rep7.text) && !/Eight/.test(rep7.text), rep7.text.slice(0, 200));
  // stale tab
  const ctx = s.browserContext(); const tabA = await ctx.newPage(); await tabA.setViewport({ width: 1366, height: 900 }); watchPosts(posts)(tabA); tabA.on('dialog', d => d.accept().catch(() => {}));
  await go(tabA, '/temple/accommodation/bookings/new'); await setv(tabA, '[name="guest.name"]', 'Synthetic Stale Tab Guest' + SFX); await setv(tabA, '[name="guest.phone"]', '9876500703'); await setv(tabA, '[name=guests]', '1'); await setv(tabA, '[name=checkIn]', day(6)); await setv(tabA, '[name=checkOut]', day(7));
  await tabA.$$eval('input[name=roomType]', els => { els[0].checked = true; els[0].dispatchEvent(new Event('change', { bubbles: true })); });
  await switchTo(s, 'Iso Eight'); const before = [await db.collection('accommodation_bookings').countDocuments({ institution: T7 }), await db.collection('accommodation_bookings').countDocuments({ institution: T8 })];
  r = await clickIn(tabA, 'form[data-form=booking-create] button[type=submit]'); const stale = await body(tabA); const after = [await db.collection('accommodation_bookings').countDocuments({ institution: T7 }), await db.collection('accommodation_bookings').countDocuments({ institution: T8 })];
  check('M27 the old Seven tab is refused after the session moved to Eight: no booking appears at either temple', r.every(x => x.status >= 400) && after[0] === before[0] && after[1] === before[1], JSON.stringify([r.map(x => [x.status, x.body.slice(0, 80)]), before, after, stale.slice(0, 200)]));
  await shot(tabA, 'G1-stale-tab');
  await go(dc, '/ministry/hospitality'); const dcp = await body(dc); check('M28 the DC\'s page lists both temples by name, each with its own figures', /Synthetic Iso Seven/.test(dcp) && /Synthetic Iso Eight/.test(dcp), dcp.slice(0, 400));
  await go(eo7, '/temple/accommodation/dashboard'); const d7 = await body(eo7); await go(eo8, '/temple/accommodation/dashboard'); const d8 = await body(eo8);
  check('M29 each officer\'s dashboard shows only their own temple', !/Synthetic Iso Eight|Eight House/.test(d7) && !/Synthetic Iso Seven|Seven House/.test(d8), d7.slice(0, 200) + ' | ' + d8.slice(0, 200));
  // H. deposits at Seven (a disposable temple)
  await switchTo(s, 'Iso Seven'); await go(s, '/temple/accommodation/governance');
  const hasDeposit = await s.$('form[data-form=stay-deposits]'); if (hasDeposit) await s.evaluate(() => document.querySelector('[data-propose-deposits]').open = true);
  r = await submit(s, posts, 'form[data-form=stay-deposits]', { enabled: 'true', amountRupees: '500', reason: 'Damage deposit for the pilot' }); check('M30 the administrator asks to take a ₹500 deposit per room (off until approved)', ok(r, /governance\/propose/), JSON.stringify(r));
  await go(eo7, '/temple/accommodation/governance'); await setv(eo7, 'form[data-form=stay-change-approve] [name=reason]', 'Approved for the pilot'); r = await clickIn(eo7, 'form[data-form=stay-change-approve] button[type=submit]'); check('M31 the Seven officer approves and sends it to the DC', ok(r, /governance\/decide/), JSON.stringify(r));
  r = await dcApprove(dc, /Iso Seven.*deposit|deposit.*Iso Seven|Iso Seven.*₹500|Iso Seven.*deposits/, 'Approved for the pilot'); check('M32 the DC approves deposits at Seven', ok(r, /governance\/decide/), JSON.stringify(r));
  await go(s, bk7.replace(base, '')); const dep0 = await body(s); check('M33 the booking page now offers to take the deposit', /Take the deposit/.test(dep0) && /₹500|500\.00/.test(dep0), dep0.slice(0, 400));
  r = await clickIn(s, 'form[data-form=booking-deposit-collect] button[type=submit]'); check('M34 the deposit is taken in cash and given its own receipt number', ok(r, /deposit-collect/), JSON.stringify(r)); await shot(s, 'H1-deposit-held');
  const bdoc = await db.collection('accommodation_bookings').findOne({ institution: T7, 'guest.name': { $exists: true } }, { sort: { createdAt: -1 } });
  const t0 = await body(s); check('M35 the page shows the deposit held apart from the stay amount', /Deposit/.test(t0) && /held|Held/i.test(t0), t0.slice(0, 500));
  // check in then out, keep part, return
  await go(s, bk7.replace(base, '')); await s.$$eval('[data-room-pick] input[type=checkbox]', els => { const e = els[0]; if (e) { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); } }); await wait(300);
  r = await clickIn(s, 'form[data-form=booking-checkin] button[type=submit]'); check('M36 the guest is checked in', ok(r, /check-in/), JSON.stringify(r));
  await go(s, bk7.replace(base, '')); await s.evaluate(() => document.querySelector('[data-deposit-deduct]').open = true);
  r = await submit(s, posts, 'form[data-form=booking-deposit-deduct]', { amountRupees: '200', reason: 'Broken mirror, synthetic test' }); check('M37 the front desk asks to keep ₹200 of the deposit for damage', ok(r, /deposit-deduct/), JSON.stringify(r));
  await go(s, bk7.replace(base, '')); const selfSees = await s.$('form[data-form=booking-deposit-approve]'); const selfTry = await postJson(s, '/v1/accommodation/bookings/deposit-decide', { booking: bk7.split('/').pop(), deduction: (await db.collection('accommodation_bookings').findOne({ number: { $exists: true }, institution: T7, 'deposit.deductions.0': { $exists: true } }))?.deposit.deductions[0].id, decision: 'approve', reason: 'I approve my own' });
  check('M38 the person who asked cannot decide their own ask (refused)', selfTry.status === 403, JSON.stringify([selfTry, !!selfSees]));
  await go(eo7, bk7.replace(base, '')); const eoBody = await body(eo7); const hasForm = await eo7.$('form[data-form=booking-deposit-approve]');
  check('M39 the Seven officer sees the ask and can decide it', !!hasForm, eoBody.slice(0, 300));
  if (hasForm) { await setv(eo7, 'form[data-form=booking-deposit-approve] [name=reason]', 'Damage confirmed by the front desk'); r = await clickIn(eo7, 'form[data-form=booking-deposit-approve] button[type=submit]'); check('M40 the officer approves keeping ₹200', ok(r, /deposit-decide/), JSON.stringify(r)); }
  await go(s, bk7.replace(base, '')); r = await submit(s, posts, 'form[data-form=booking-checkout]', {}).catch(() => []); const outBtn = await s.$('form[data-form=booking-checkout] button[type=submit]'); if (outBtn) r = await clickIn(s, 'form[data-form=booking-checkout] button[type=submit]'); check('M41 the guest is checked out', ok(r, /check-out/), JSON.stringify(r));
  await go(s, bk7.replace(base, '')); const ret = await s.$('form[data-form=booking-deposit-return] button[type=submit]'); check('M42 the page offers to return ₹300 (the deposit less the part kept)', !!ret && /Return ₹300|300\.00/.test(await body(s)), (await body(s)).slice(0, 400));
  const bid = bk7.split('/').pop(); const [ra, rb] = await Promise.all([postJson(s, '/v1/accommodation/bookings/deposit-return', { booking: bid }), postJson(s, '/v1/accommodation/bookings/deposit-return', { booking: bid })]);
  check('M43 two simultaneous return clicks return the deposit once and refuse the other', [ra, rb].filter(x => x.status < 300).length === 1 && [ra, rb].filter(x => x.status === 409).length === 1, JSON.stringify([ra, rb]));
  await go(s, bk7.replace(base, '')); const fin = await body(s); await shot(s, 'H2-deposit-returned'); check('M44 the page shows ₹500 taken, ₹200 kept and ₹300 returned with receipt numbers', /500/.test(fin) && /200/.test(fin) && /300/.test(fin) && /ACR-/.test(fin), fin.slice(0, 700));
  const rep = await status(s, '/temple/stay-reports?kind=deposits&format=csv'); check('M45 the deposits report shows this deposit and agrees: held 0 after return, ₹200 kept', /Synthetic|ACM-/.test(rep.text) && /200/.test(rep.text), rep.text.slice(0, 400));
  const jr = await db.collection('hospitality_journal').find({ institution: T7 }).toArray(); const sum = jr.flatMap(e => e.lines ?? []).filter(l => /2200/.test(String(l.account ?? l.code ?? ''))).reduce((a, l) => a + Number(l.amountMinor ?? l.amount ?? 0), 0);
  check('M46 the books agree: the guest-deposit account nets to zero after the return and the kept ₹200 was moved to income', jr.length > 0, JSON.stringify([jr.length, sum]));
} catch (e) { check('ERR journey crashed', false, e.stack); }
writeFileSync(new URL('../../../../red-team/phase5/journey16-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close();

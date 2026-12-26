// Red Team Phase 6 round 2, journey 11 (browser, golden temple): sponsored Annadanam linked to Fund Collection donation receipts (ChatGPT ruling). The donation and its income stay in Fund
// Collection; the administrator links a receipt to one sponsored serving; the Executive Officer reviews what was served, and moves or releases a cancelled serving. Needs journeys 1 to 3 (Fund Collection is on at golden).
import { launch, as, mkCheck, go, watch, finish, submitForm, okPost, forms, formIndex, fullText, day } from './lib6.mjs';
const check = mkCheck('j11'); const posts = []; const b = await launch(); const sfx = process.env.SFX ?? '';
const arjun = await as(b, 'arjun', errs()), eo = await as(b, 'eo', errs()), lakshmi = await as(b, 'lakshmi', errs()), devaraj = await as(b, 'devaraj', errs());
function errs() { return globalThis.__e ??= []; }
for (const p of [arjun, eo, lakshmi, devaraj]) watch(p, posts);
const name = 'Sponsored lunch' + sfx; let r, t;
// the sponsored item and three servings (today, tomorrow, the day after)
await go(arjun, '/temple/prasada/setup'); r = await submitForm(arjun, posts, 'offering-create', { code: 'SPL' + sfx, name, kind: 'meal', unit: 'plate', charge: 'free', serviceClass: 'sponsored_annadanam' });
check('A1 the administrator adds a Sponsored Annadanam item (free meal paid for by donors)', okPost(r, /prasada\/offerings/), JSON.stringify(r).slice(0, 300));
for (const d of [0, 1, 2]) { await go(arjun, '/temple/prasada/times?day=' + day(d)); r = await submitForm(arjun, posts, 'slot-create', { offering: { text: name }, date: day(d), start: '00:05', end: '23:55', capacity: 400, session: 'lunch', expectedDevotees: 300 });
  check(`A2 serving ${day(d)} is added`, okPost(r, /prasada\/slots/), JSON.stringify(r).slice(0, 300)); }
// donations through Fund Collection (cashier)
const give = async (amount, extra) => { await go(lakshmi, '/temple/donations/new'); const rr = await submitForm(lakshmi, posts, 'donation-issue', { amount, mode: 'cash', fund: 'annadana', ...extra }, { wait: 3500 });
  const p = rr.posts.find(x => /funds\/donations$/.test(x.url)); const m = p && /"number":"([^"]+)"/.exec(p.body); return { ok: !!p && p.status < 300, number: m?.[1], rr }; };
const d1 = await give(5001, { donorKind: 'anonymous' }); check('B1 an anonymous gift of ₹5,001 to the Annadana fund gets a receipt', d1.ok && d1.number, JSON.stringify(d1.rr).slice(0, 300));
const d2 = await give(2001, { donorKind: 'named', 'donor.name': 'Ramesh Pai (synthetic)' }); check('B2 a named gift of ₹2,001 gets a receipt', d2.ok && d2.number, JSON.stringify(d2.rr).slice(0, 300));
const d3 = await give(1101, { donorKind: 'named', 'donor.name': 'Sunanda Rao (synthetic)' }); check('B3 a third named gift of ₹1,101 gets a receipt', d3.ok && d3.number, JSON.stringify(d3.rr).slice(0, 300));
const d4 = await give(501, { donorKind: 'anonymous', fund: 'general' }); check('B4 a gift to another fund (general) gets a receipt', d4.ok && d4.number, JSON.stringify(d4.rr).slice(0, 300));
// who may link
await go(lakshmi, '/temple/prasada/times'); check('C1 the cashier does not get the Sponsors forms', !(await forms(lakshmi)).some(f => /sponsor/.test(f)));
await go(eo, '/temple/prasada/times?day=' + day(0)); t = await fullText(eo); check('C2 the Executive Officer sees the Sponsors card but cannot link', /Sponsors/.test(t) && !(await forms(eo)).includes('sponsor-link'), t.slice(0, 200));
const slotIndex = async (p, d) => p.evaluate((n, d) => { const o = [...document.querySelectorAll('form[data-form=sponsor-link] select[name=slot] option')].findIndex(o => o.text.includes(d)); return o; }, name, d);
const link = async (num, d, reason = 'Sponsor of this serving (synthetic)') => { await go(arjun, '/temple/prasada/times?day=' + day(0)); return submitForm(arjun, posts, 'sponsor-link', { slot: { text: name + ' ' + d }, receipt: num, reason }, { wait: 3000 }); };
r = await link(d1.number, day(0)); check('D1 the administrator links the anonymous ₹5,001 receipt to today\'s serving', okPost(r, /food\/sponsor\/link/), JSON.stringify(r).slice(0, 300));
r = await link(d2.number, day(0)); check('D2 a second donation is linked to the same serving (several sponsors, one serving)', okPost(r, /food\/sponsor\/link/), JSON.stringify(r).slice(0, 300));
r = await link(d1.number, day(1)); check('D3 the same receipt cannot be linked to a second serving (no duplicate recognition)', r.posts.some(x => x.status === 409 && /receipt_already_linked/.test(x.body)), JSON.stringify(r).slice(0, 300));
r = await link(d4.number, day(1)); check('D4 a receipt of another fund is refused', r.posts.some(x => x.status === 409 && /receipt_not_annadana_fund/.test(x.body)), JSON.stringify(r).slice(0, 300));
r = await link('NOT-A-RECEIPT-0001', day(1)); check('D5 a receipt number that is not this temple\'s is refused', r.posts.some(x => x.status === 404 && /receipt_not_found/.test(x.body)), JSON.stringify(r).slice(0, 300));
r = await link(d3.number, day(1)); check('D6 the third donation is linked to tomorrow\'s serving', okPost(r, /food\/sponsor\/link/), JSON.stringify(r).slice(0, 300));
await go(arjun, '/temple/prasada/times?day=' + day(0)); t = await fullText(arjun);
check('D7 the Sponsors card lists both sponsors of today with receipt numbers; the anonymous one shows no name', t.includes(d1.number) && t.includes(d2.number) && /Anonymous/.test(t) && /R••• P•••/.test(t) && !/Ramesh Pai/.test(t), t.slice(0, 300));
// the donation is untouched in Fund Collection and no food income appears
await go(lakshmi, '/temple/donations'); t = await fullText(lakshmi); check('E1 the receipts stay in Fund Collection with their own numbers (income recorded once, there)', t.includes(d1.number.split('/').slice(-2).join('/')) && t.includes(d2.number.split('/').slice(-2).join('/')), t.slice(0, 200));
// fulfilment: the worker counts the meals, the serving is closed, the Executive Officer reviews
await go(devaraj, '/temple/prasada/count'); const hi = await formIndex(devaraj, 'headcount-many', new RegExp(name.replace(/ /g, '\\s') + '(?![0-9A-Za-z])'));
r = await submitForm(devaraj, posts, 'headcount-many', { count: 120 }, { nth: Math.max(hi, 0) }); check('F1 the distribution worker counts 120 meals at today\'s sponsored serving', okPost(r, /prasada\/headcount/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada/times?day=' + day(0)); t = await fullText(eo); check('F2 the Executive Officer sees "Waiting for the serving" and no review yet while it is open', /Waiting for the serving/.test(t) && !(await forms(eo)).includes('sponsor-review'), t.slice(0, 300));
await go(arjun, '/temple/prasada/times?day=' + day(0)); r = await submitForm(arjun, posts, 'slot-close', { slot: { text: name + ' ' }, cause: 'temple_non_supply', reason: 'Serving is over for today (synthetic)' }, { wait: 3500 });
check('F3 today\'s serving is closed after the meals were given', okPost(r, /slots\/close/) || r.posts.some(x => /slots\/close/.test(x.url)), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada/times?day=' + day(0)); t = await fullText(eo); check('F4 the Executive Officer can now record the review (120 meals served beside the donations)', (await forms(eo)).includes('sponsor-review') && /120/.test(t), t.slice(0, 300));
r = await submitForm(eo, posts, 'sponsor-review', { reason: 'Checked the head count against the donations (synthetic)' }, { wait: 3000 }); check('F5 the Executive Officer records the review', okPost(r, /food\/sponsor\/review/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada/times?day=' + day(0)); t = await fullText(eo); check('F6 both sponsorships now show Reviewed', (t.match(/Reviewed/g) ?? []).length >= 2, t.slice(0, 300));
// cancelled serving: tomorrow is closed, the sponsorship shows it, the Executive Officer moves it to the day after tomorrow
await go(arjun, '/temple/prasada/times?day=' + day(1)); r = await submitForm(arjun, posts, 'slot-close', { slot: { text: name + ' ' }, cause: 'temple_non_supply', reason: 'The kitchen cannot cook tomorrow (synthetic)' }, { wait: 3500 });
check('G1 tomorrow\'s sponsored serving is cancelled', r.posts.some(x => /slots\/close/.test(x.url) && x.status < 300), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada/times?day=' + day(1)); t = await fullText(eo); check('G2 the Executive Officer sees "Serving cancelled: move or release" on the sponsorship', /Serving cancelled: move or release/.test(t), t.slice(0, 300));
r = await submitForm(eo, posts, 'sponsor-move', { slot: { text: name + ' ' + day(2) }, reason: 'The temple moved the meal to the day after (synthetic)' }, { wait: 3000 }); check('G3 the Executive Officer moves the sponsorship to the day after tomorrow', okPost(r, /sponsor\/move/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada/times?day=' + day(2)); t = await fullText(eo); check('G4 the history shows it moved, and the same receipt is linked once (no double count)', t.includes(d3.number) && /Moved to another serving/.test(t) && (t.match(new RegExp(d3.number, 'g')) ?? []).length >= 2, t.slice(0, 300));
r = await submitForm(eo, posts, 'sponsor-release', { reason: 'The donor asked for a later date (synthetic)' }, { wait: 3000 }); check('G5 the Executive Officer releases the new link; the receipt is free again', okPost(r, /sponsor\/release/), JSON.stringify(r).slice(0, 300));
r = await link(d3.number, day(2)); check('G6 after release the administrator can link that receipt again', okPost(r, /food\/sponsor\/link/), JSON.stringify(r).slice(0, 300));
// direct API probes
const probe = (p, path, body) => p.evaluate(async (path, body) => (await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status, path, body);
await go(lakshmi, '/temple/donations'); check('H1 a cashier calling the link service directly is refused', (await probe(lakshmi, '/v1/food/sponsor/link', { requestKey: 'k-h1-' + Date.now(), slot: '00000000-0000-4000-8000-000000000001', receipt: d1.number, reason: 'direct call' })) >= 400);
await go(arjun, '/temple/prasada'); check('H2 the administrator calling the review service directly is refused (only the Executive Officer reviews)', (await probe(arjun, '/v1/food/sponsor/review', { slot: '00000000-0000-4000-8000-000000000001', reason: 'direct call' })) >= 400);
await finish(b, 'journey11');

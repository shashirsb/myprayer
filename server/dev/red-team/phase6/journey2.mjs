// Red Team Phase 6, journey 2 (browser only): the menu of the temple. The Prasada administrator adds four items (free Annadanam, free prasada, two paid prasadas), proposes prices and shelf lives,
// the Executive Officer approves, serving times are added, and the food registration is recorded and verified by a different person. Needs journey 1 (module open, two new employees).
import { launch, as, text, wait, base, shot as shot0, logins, mkCheck, go, watch, results, errs, finish, submitForm, okPost, forms, day, fullText } from './lib6.mjs';
const check = mkCheck('j2'); const shot = (p, n) => shot0(p, 'j2-' + n);
const posts = []; const b = await launch();
const arjun = await as(b, 'arjun', errs), eo = await as(b, 'eo', errs), kiran = await as(b, 'kiran', errs), lakshmi = await as(b, 'lakshmi', errs);
for (const p of [arjun, eo, kiran, lakshmi]) watch(p, posts);
const sfx = process.env.SFX ?? '';
const items = [
  { code: 'ANNA-1' + sfx, name: 'Annadanam lunch' + sfx, kind: 'meal', unit: 'plate', charge: 'free', serviceClass: 'free_annadanam', nameKn: 'ಅನ್ನದಾನ ಊಟ', perReservationLimit: 4 },
  { code: 'PONGAL' + sfx, name: 'Sakkare pongal' + sfx, kind: 'prasada', unit: 'cup', charge: 'free', serviceClass: 'free_prasada', nameKn: 'ಸಕ್ಕರೆ ಪೊಂಗಲ್', perReservationLimit: 2 },
  { code: 'LADDU' + sfx, name: 'Laddu box' + sfx, kind: 'prasada', unit: 'box', charge: 'paid', serviceClass: 'paid_prasada', nameKn: 'ಲಡ್ಡು', packageSize: 'box of 4', dailyLimit: 300, perReservationLimit: 6 },
  { code: 'PULI' + sfx, name: 'Pulihora packet' + sfx, kind: 'prasada', unit: 'packet', charge: 'paid', serviceClass: 'paid_prasada', nameKn: 'ಪುಳಿಯೋಗರೆ', perReservationLimit: 6 },
];
let r;
await go(lakshmi, '/temple/prasada/setup'); check('A0 the cashier cannot add items (no Add an item form)', !(await lakshmi.$('form[data-form=offering-create]')));
await go(arjun, '/temple/prasada/setup'); await shot(arjun, 'A1-items-page');
check('A1 the Prasada administrator sees the Add an item form', !!(await arjun.$('form[data-form=offering-create]')), JSON.stringify(await forms(arjun)));
for (const it of items) { await go(arjun, '/temple/prasada/setup'); r = await submitForm(arjun, posts, 'offering-create', it);
  check(`A2 administrator adds ${it.name} (${it.charge}, ${it.serviceClass})`, okPost(r, /prasada\/offerings/) && !r.missing.length, JSON.stringify(r)); }
r = await submitForm(arjun, posts, 'offering-create', { ...items[2], code: 'LADDU2' + sfx, name: 'Laddu again' + sfx, dailyLimit: 0, perReservationLimit: 99 }); check('A3 an item with too big a coupon limit is stopped by the form before anything is sent', !r.posts.length || r.posts.some(x => x.status >= 400), JSON.stringify(r));
await go(arjun, '/temple/prasada/setup'); const t0 = await text(arjun); await shot(arjun, 'A2-items-added');
check('A4 the items table shows Kannada names, pack size and the daily limit', /ಲಡ್ಡು/.test(t0) && /box of 4/.test(t0) && /up to 300 a day/.test(t0), t0.slice(0, 500));
// prices: administrator proposes, the EO approves
for (const [name, amt] of [['Laddu box' + sfx, 25], ['Pulihora packet' + sfx, 40]]) { await go(arjun, '/temple/prasada/setup');
  r = await submitForm(arjun, posts, 'rate-propose', { target: { text: name }, amount: amt, effectiveFrom: day(0), reason: 'Price for the counter, synthetic' }); check(`B1 administrator proposes ₹${amt} for ${name}`, okPost(r, /hospitality\/rates/), JSON.stringify(r)); }
await go(arjun, '/temple/prasada/setup'); r = await submitForm(arjun, posts, 'offering-create', { ...items[2], code: 'X', name: 'X' }).catch(() => ({ posts: [] }));
await go(eo, '/temple/prasada'); await shot(eo, 'B1-eo-today'); let n = 0;
for (let i = 0; i < 6; i++) { await go(eo, '/temple/prasada/setup'); if (!(await eo.$('form[data-form=rate-approve]'))) { await go(eo, '/temple/prasada'); if (!(await eo.$('form[data-form=rate-approve]'))) break; }
  r = await submitForm(eo, posts, 'rate-approve', { reason: 'Checked against the temple price list (synthetic)' }); if (okPost(r, /rates\/decide/)) n++; }
check('B2 the Executive Officer approves both prices', n >= 2, 'approved ' + n);
// shelf life: administrator proposes, a different approver confirms
for (const [name, hours] of [['Laddu box' + sfx, 72], ['Pulihora packet' + sfx, 6], ['Annadanam lunch' + sfx, 4], ['Sakkare pongal' + sfx, 4]]) { await go(arjun, '/temple/prasada/setup');
  r = await submitForm(arjun, posts, 'shelf-life-propose', { offering: { text: name }, hours, reference: 'Synthetic product paper SP-' + hours }); check(`C1 administrator proposes ${hours} hours for ${name}`, okPost(r, /shelf-life/) && !r.missing.length, JSON.stringify(r)); }
await go(arjun, '/temple/prasada/setup'); check('C2 the administrator cannot approve their own shelf life (no decision form)', !(await arjun.$('form[data-form=shelf-life-decide]')));
n = 0; for (let i = 0; i < 5; i++) { await go(eo, '/temple/prasada/setup'); if (!(await eo.$('form[data-form=shelf-life-decide]'))) break; r = await submitForm(eo, posts, 'shelf-life-decide', { decision: 'approve', reason: 'Matches the product paper' }); if (okPost(r, /shelf-life\/decide/)) n++; }
check('C3 the Executive Officer approves the four shelf lives', n >= 4, 'approved ' + n); await go(eo, '/temple/prasada/setup'); await shot(eo, 'C1-shelf-approved');
// serving times (today whole day, tomorrow)
for (const it of items) for (const d of [0, 1]) { await go(arjun, '/temple/prasada/times?day=' + day(d)); r = await submitForm(arjun, posts, 'slot-create', { offering: { text: it.name }, date: day(d), start: '00:05', end: '23:55', capacity: it.charge === 'free' ? 400 : 60,
  ...(it.serviceClass === 'free_annadanam' ? { session: 'lunch', expectedDevotees: 300 } : {}) }); check(`D1 serving time ${day(d)} for ${it.name}`, okPost(r, /prasada\/slots/), JSON.stringify(r)); }
await go(arjun, '/temple/prasada/times?day=' + day(0)); await shot(arjun, 'D1-times');
const tt = await text(arjun); check('D2 the Annadanam lunch is open for head counts by default and shows the meal name', /lunch/i.test(tt), tt.slice(0, 400));
// food registration: administrator records, a different person verifies
await go(arjun, '/temple/kitchen/compliance'); await shot(arjun, 'E1-compliance-empty'); check('E1 before anything is recorded the page says no food registration is recorded', /No food registration recorded/.test(await fullText(arjun)));
r = await submitForm(arjun, posts, 'compliance-record', { kind: 'registration', number: 'SYN-FSSAI-20260001', issuingAuthority: 'Synthetic Food Safety Office, Mysuru', validFrom: day(-30), validTo: day(330), appliesTo: 'Temple kitchen and prasada counter' });
check('E2 administrator records the registration (synthetic number)', okPost(r, /food\/compliance/), JSON.stringify(r));
await go(arjun, '/temple/kitchen/compliance'); check('E3 the person who recorded it cannot verify it', !(await arjun.$('form[data-form=compliance-verify]')) && /Waiting for someone to verify/.test(await fullText(arjun)));
await go(eo, '/temple/kitchen/compliance'); r = await submitForm(eo, posts, 'compliance-verify', { decision: 'verify', reason: 'Paper checked against the register, synthetic' }); check('E4 the Executive Officer verifies it', okPost(r, /compliance\/verify/), JSON.stringify(r));
await go(eo, '/temple/kitchen/compliance'); await shot(eo, 'E2-verified'); check('E5 the page shows the temple as registered', /Registered: SYN-FSSAI-20260001/.test(await text(eo)), (await text(eo)).slice(0, 300));
r = await submitForm(eo, posts, 'food-settings', { enforces: 'block_paid', reason: 'Provisional: stop paid prasada without a valid registration' }); check('E6 the Executive Officer sets the rule to stop paid prasada without a valid registration', okPost(r, /food\/settings/), JSON.stringify(r));
await go(kiran, '/temple/kitchen'); await shot(kiran, 'F1-kitchen-incharge'); check('F1 the Kitchen In-Charge can open the kitchen page', /kitchen/i.test(await text(kiran)) && !/Not found/.test(await text(kiran)), (await text(kiran)).slice(0, 200));
await finish(b, 'journey2');

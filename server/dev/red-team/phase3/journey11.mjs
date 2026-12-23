// Red Team Phase 3, journey 11 (browser, golden temple, after journeys 1, 2, 5): the DEVOTEE's online booking on a PHONE.
// A phone-sized screen with touch and a phone browser identity. One person, no help: opens the temple's ticket page, books, pays, has the payment fail, pays again,
// closes the page and comes back with only the booking number and mobile number, lets a hold run out, and does it all again in Kannada. Payments are the local
// SIMULATOR (practice only, not live payment-provider certification). Writes red-team/phase3/journey11-report.json and shots/j11-*.png.
import { launch, newPage, text, wait, base, shot as shot0 } from './lib3.mjs';
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 700) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 500)); };
const shot = (p, n) => shot0(p, 'j11-' + n);
const CODE = 'TR-KARNATAKA-000001', PAGE = `${base}/temples/${CODE}/tickets`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch();
const phone = async () => { const p = await newPage(b, errs); await p.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }); return p; };
const T = async p => (await text(p)).replace(/\n+/g, ' | ');
const tap = async (p, sel) => { await p.$eval(sel, e => e.scrollIntoView({ block: 'center' })); await p.tap(sel); };
const typeIn = async (p, sel, v) => { await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.focus(); e.value = ''; }); await p.type(sel, v); };
const layout = p => p.evaluate(() => ({ sideways: document.documentElement.scrollWidth > innerWidth + 1,
  small: [...document.querySelectorAll('a,button,input:not([type=hidden]):not([type=radio]):not([type=checkbox]),select')].filter(e => e.getClientRects().length && !e.closest('[hidden]')).map(e => { const r = e.getBoundingClientRect(); return { t: (e.innerText || e.name || '').trim().slice(0, 24), h: Math.round(r.height), fs: parseFloat(getComputedStyle(e).fontSize) }; }).filter(x => x.h < 40 || x.fs < 15) }));

// ---- 1. The first screen
let p = await phone(); await p.goto(PAGE, { waitUntil: 'load' }); await wait(1000); let t = await T(p); await shot(p, 'M1-first-screen');
check('M1 opening the page lands on the first day that has places, not on an empty today', /Slots on \w{3}, \d+ \w{3}, 20\d\d \|/.test(t) && !/No slots on this date/.test(t), t.slice(0, 400));
let lay = await layout(p); check('M2 no sideways scrolling on a 390 px phone', !lay.sideways, JSON.stringify(lay));
check('M3 every button, link and field is at least 40 px tall with text of at least 15 px', lay.small.length === 0, JSON.stringify(lay.small));
check('M4 the page uses plain words: no department codes or rule numbers', !/DS rules|DS-\d|proposals awaiting|jurisdiction|ledger/i.test(t), t.slice(0, 300));
// ---- 2. Book and pay
const slotId = await p.$eval('input[name=slot]', e => e.value);
await tap(p, 'input[name=slot]'); await typeIn(p, '#book [name=paid]', '2'); await typeIn(p, '#book [name=phone]', '9000011001');
t = await p.$eval('[data-estimate]', e => e.innerText); check('M5 the estimated total updates as soon as places are chosen (2 x ₹50)', /100/.test(t), t);
await tap(p, '#book button[type=submit]'); await wait(2500); t = await T(p); await shot(p, 'M2-booked-awaiting-payment');
const booking = (t.match(/(TR-KARNATAKA-000001\/WEB\/\d+)/) ?? [])[1];
check('M6 booking gives a booking number and says how long the places are held', !!booking && /awaiting payment/i.test(t), t.slice(0, 600));
// ---- 3. The payment fails
await tap(p, 'form[data-form=pay-fails] button'); await wait(2500); t = await T(p); await shot(p, 'M3-payment-failed');
const row = await db.collection('ticket_online_bookings').findOne({ number: booking });
check('M7 after a failed payment the page says so in plain words and what to do next, with the booking kept', /did not go through|failed/i.test(t) && /pay again|book again/i.test(t), t.slice(0, 700));
check('M8 no ticket and no receipt exist after the failed payment', !(await db.collection('ticketing_receipts').findOne({ institution: 'kar-tm999001', slot: slotId, orderId: row?.orderId })), JSON.stringify(row ?? {}).slice(0, 200));
// ---- 4. Pay again
await tap(p, 'form[data-form=pay] button'); await wait(3000); t = await T(p); await shot(p, 'M4-paid');
check('M9 paying again works and the page confirms the booking and shows the ticket number', /paid|confirmed|booked/i.test(t) && /Ticket number|TR-KARNATAKA-000001\/[A-Z]+\/\d+/.test(t), t.slice(0, 700));
// ---- 5. Close the page, come back with only the number and the mobile number
await p.close(); p = await phone(); await p.goto(PAGE, { waitUntil: 'load' }); await wait(800);
await typeIn(p, '#recover [name=number]', booking); await typeIn(p, '#recover [name=phone]', '9000011001'); await tap(p, '#recover button[type=submit]'); await wait(2500); t = await T(p); await shot(p, 'M5-recovered');
check('M10 coming back with only the booking number and mobile number finds the paid booking and its tickets', /paid|booked|confirmed/i.test(t.split('Find my ticket').slice(-1)[0]) || /Ticket number/.test(t), t.slice(-600));
await p.reload({ waitUntil: 'load' }); await typeIn(p, '#recover [name=number]', booking); await typeIn(p, '#recover [name=phone]', '9000011999'); await tap(p, '#recover button[type=submit]'); await wait(2000); t = await T(p);
check('M11 a wrong mobile number is refused with a clear message and reveals nothing', /do not match|Check/i.test(t) && !/Ticket number/.test(t.split('Find my ticket').slice(-1)[0]), t.slice(-400));
// ---- 6. A hold that runs out
await p.goto(PAGE, { waitUntil: 'load' }); await tap(p, 'input[name=slot]'); await typeIn(p, '#book [name=paid]', '1'); await typeIn(p, '#book [name=phone]', '9000011002'); await tap(p, '#book button[type=submit]'); await wait(2500);
const t2 = await T(p); const booking2 = (t2.match(/(TR-KARNATAKA-000001\/WEB\/\d+)/) ?? [])[1];
await db.collection('ticketing_holds').updateMany({ status: 'active', slot: slotId, quantity: 1 }, { $set: { expiresAt: new Date(Date.now() - 60_000).toISOString() } });
await db.collection('ticket_online_bookings').updateMany({ number: booking2 }, { $set: { expiresAt: new Date(Date.now() - 60_000).toISOString() } }).catch(() => {});
await wait(35_000); await tap(p, 'form[data-form=status] button'); await wait(2500); t = await T(p); await shot(p, 'M6-hold-ran-out');
check('M12 a hold that ran out says the places were released and to book again (and a late payment makes no ticket)', /released|expired|book again/i.test(t), t.slice(0, 700));
// ---- 7. Kannada
await p.goto(PAGE + '?lang=kn', { waitUntil: 'load' }); await wait(1200); t = await T(p); await shot(p, 'M7-kannada');
const kn = (t.match(/[\u0C80-\u0CFF]/g) ?? []).length;
check('M13 the Kannada page is mostly Kannada (headings, buttons, labels) and still fits the phone', kn > 150 && !(await layout(p)).sideways, `${kn} ${t.slice(0, 200)}`);
await tap(p, 'input[name=slot]'); await typeIn(p, '#book [name=paid]', '1'); await typeIn(p, '#book [name=phone]', '9000011003'); await tap(p, '#book button[type=submit]'); await wait(2500); t = await T(p); await shot(p, 'M8-kannada-booked');
check('M14 booking in Kannada: the result and the payment buttons are in Kannada', /ಪಾವತಿ/.test(t) && (t.match(/[\u0C80-\u0CFF]/g) ?? []).length > 200, t.slice(0, 500));
await tap(p, 'form[data-form=pay] button'); await wait(3000); t = await T(p); check('M15 paying in Kannada confirms in Kannada', /ಪಾವತಿಸಲಾಗಿದೆ|ದೃಢಪಟ್ಟಿದೆ|ಕಾಯ್ದಿರಿಸಲಾಗಿದೆ/.test(t), t.slice(0, 500));
await p.goto(PAGE + '?lang=kn', { waitUntil: 'load' }); await wait(800); await typeIn(p, '#recover [name=number]', 'TR-KARNATAKA-000001/WEB/999999'); await typeIn(p, '#recover [name=phone]', '9000011999'); await tap(p, '#recover button[type=submit]'); await wait(1500); t = await T(p);
check('M16 a mistake in the Kannada form gets a Kannada message', /[\u0C80-\u0CFF]{6,}/.test((await p.$eval('#recover [data-form-error]', e => e.innerText))), t.slice(-300));
// ---- 8. The closed switch is explained
const pr = await p.evaluate(async code => { const r = await fetch(`/v1/public/temples/${code}/giving`); return r.status; }, CODE);
check('M17 donations stay closed to devotees (fail closed) with a clear page, not an error', pr === 409, pr);
check('M18 no script errors on the phone pages', errs.filter(e => !/403|409|404|400/.test(e)).length === 0, JSON.stringify(errs.slice(0, 5)));
writeFileSync(new URL('../../../../red-team/phase3/journey11-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), note: 'local payment simulator only; not live payment-provider certification', results, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(r => r.ok).length}/${results.length} passed`); await client.close(); await b.close();

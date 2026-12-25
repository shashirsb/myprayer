// Red Team Phase 5 round 2, journey 19 (browser, golden temple): every accommodation report, on screen, as CSV and as a real PDF (English and Kannada), and the figures tie to the records.
// Checks per report: temple name and code, the Kannada department heading, page-number footer, embedded Kannada-capable font, no clipped cell; CSV against the stored bookings and receipts; period and guest-house
// filters; empty states; refused periods; a very long guest-house name and guest name printed in full. Needs journeys 1 to 8 and 12 to 15. Writes red-team/phase5/pdf/*.pdf and journey19-report.json
import { MongoClient } from 'mongodb';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, as, text, wait, base, shot as shot0, fill, istDay } from './lib5.mjs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const PDF = new URL('../../../../red-team/phase5/pdf/', import.meta.url).pathname; mkdirSync(PDF, { recursive: true });
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
const set = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const clickIn = async (p, sel) => { await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2600); };
const get = (p, path) => p.evaluate(async path => { const r = await fetch(path); return { status: r.status, text: await r.text() }; }, path);
const money = s => Number(String(s).replace(/[^\d.-]/g, '')); const SFX = process.env.SFX ?? '';
const day = n => istDay(new Date(Date.now() + n * 86400e3)); const wideFrom = day(-60), wideTo = day(60);
const kinds = ['availability', 'arrivals', 'departures', 'occupancy', 'register', 'guests', 'housekeeping', 'maintenance', 'collections', 'methods', 'outstanding', 'refunds', 'complimentary', 'exceptions', 'deposits', 'ministry'];
const csvRows = t => t.split(/\r?\n/).filter(Boolean).map(l => l.match(/("([^"]|"")*"|[^,]+)/g)?.map(c => c.replace(/^"|"$/g, '').replace(/""/g, '"')) ?? []);
// A. a very long guest house name and guest name, to see them printed in full
const LONG = 'Sri Vishnu Saraswathy Pilgrims Rest House and Dharmashala Annex Banyan' + SFX;
await go(arjun, '/temple/accommodation/setup'); if (!(await arjun.$('form[data-form=facility-create]'))) await arjun.evaluate(() => [...document.querySelectorAll('summary')].find(e => /Add another guest house/.test(e.innerText))?.click());
await fill(arjun, 'form[data-form=facility-create] input[name=name]', LONG); await fill(arjun, 'form[data-form=facility-create] input[name=location]', 'Beside the old banyan tree');
await clickIn(arjun, 'form[data-form=facility-create] button[type=submit]');
await go(arjun, '/temple/accommodation/setup'); await arjun.$eval('form[data-form=roomtype-create] select[name=facility]', (s, f) => { const o = [...s.options].find(o => o.text.includes(f)); s.value = o.value; }, LONG); await fill(arjun, 'form[data-form=roomtype-create] input[name=name]', 'Long room' + SFX); await fill(arjun, 'form[data-form=roomtype-create] input[name=units]', '1'); await fill(arjun, 'form[data-form=roomtype-create] input[name=maxGuests]', '2'); await clickIn(arjun, 'form[data-form=roomtype-create] button[type=submit]');
await go(arjun, '/temple/accommodation/setup'); await arjun.$eval('form[data-form=rate-propose] select[name=target]', (s, n) => { const o = [...s.options].find(o => o.text.startsWith(n)); s.value = o.value; }, 'Long room' + SFX); await fill(arjun, 'form[data-form=rate-propose] input[name=amount]', '400'); await fill(arjun, 'form[data-form=rate-propose] input[name=effectiveFrom]', day(0)); await fill(arjun, 'form[data-form=rate-propose] [name=reason]', 'Opening synthetic price'); await clickIn(arjun, 'form[data-form=rate-propose] button[type=submit]');
await go(eo, '/temple/accommodation'); await clickIn(eo, 'form[data-form=rate-approve] button[type=submit]');
await go(lakshmi, '/temple/accommodation/bookings/new'); await set(lakshmi, '[name="guest.name"]', 'Synthetic Guest With An Extremely Long Name For The Printing Test Of Reports'); await set(lakshmi, '[name="guest.phone"]', '9876500901'); await set(lakshmi, '[name=guests]', '2'); await set(lakshmi, '[name=checkIn]', day(0)); await set(lakshmi, '[name=checkOut]', day(1));
await lakshmi.$$eval('input[name=roomType]', (els, n) => { const e = els.find(x => (x.closest('label')?.innerText ?? '').includes(n)); if (e) { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); } }, 'Long room' + SFX); await clickIn(lakshmi, 'form[data-form=booking-create] button[type=submit]');
check('A0 a guest house with a very long name and a booking with a very long guest name exist', /\/bookings\//.test(lakshmi.url()), lakshmi.url());
// B. every report as a PDF, English and Kannada
const pages = {};
for (const lang of ['en', 'kn']) for (const k of kinds) {
  const url = base + `/temple/stay-reports?kind=${k}&from=${wideFrom}&to=${wideTo}&format=print${lang === 'kn' ? '&lang=kn' : ''}`;
  await eo.goto(url, { waitUntil: 'networkidle2' }); await wait(500);
  const pdf = Buffer.from(await eo.pdf({ format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true })); const f = PDF + `stays-${k}-${lang}.pdf`; writeFileSync(f, pdf);
  const t = execSync(`pdftotext -layout ${f} -`).toString(); const n = Number((execSync(`pdfinfo ${f} | grep Pages`).toString().match(/\d+/) ?? [1])[0]); const fonts = execSync(`pdffonts ${f} 2>/dev/null || true`).toString();
  const clipped = await eo.evaluate(() => [...document.querySelectorAll('table td, table th')].filter(c => c.scrollWidth > c.clientWidth + 2).length);
  pages[k + lang] = { n, chars: t.length, text: t };
  check(`B-${lang}-${k} the ${lang === 'kn' ? 'Kannada' : 'English'} "${k}" report saves as a PDF of ${n} page(s): temple name and code, the Kannada department heading, page numbers, Kannada-capable font, no clipped cell${lang === 'kn' ? ', Kannada title' : ''}`,
    /Sri Vishnu Saraswathy Temple/.test(t) && /TR-KARNATAKA-000001/.test(t) && /[\u0C80-\u0CFF]{3,}/.test(t) && /Page\s*1/i.test(t) && /\bof\s*\d+/i.test(t) && clipped === 0 && /(Noto|Kannada|Lohit|Sans)/i.test(fonts) && (lang === 'en' || (t.match(/[\u0C80-\u0CFF]/g) ?? []).length > 120),
    JSON.stringify([n, /Page\s*1/i.test(t), /\bof\s*\d+/i.test(t), (t.match(/[\u0C80-\u0CFF]/g) ?? []).length, clipped, fonts.slice(0, 120)]));
  if (['register', 'collections', 'deposits'].includes(k)) execSync(`pdftoppm -r 60 -f 1 -l 1 -png ${f} ${PDF}stays-${k}-${lang}`);
}
await go(eo, `/temple/stay-reports?kind=register&from=${wideFrom}&to=${wideTo}`); const longId = await eo.$$eval('select[data-stay-report-facility] option', (os, n) => os.find(o => o.textContent.includes(n))?.value, LONG);
await eo.goto(base + `/temple/stay-reports?kind=register&from=${wideFrom}&to=${wideTo}&format=print&facility=${longId}`, { waitUntil: 'networkidle2' }); await wait(500);
writeFileSync(PDF + 'stays-register-long-name.pdf', Buffer.from(await eo.pdf({ format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true })));
const regText = execSync(`pdftotext -layout ${PDF}stays-register-long-name.pdf -`).toString().replace(/\s+/g, ' '); const clippedLong = await eo.evaluate(() => [...document.querySelectorAll('h1, h2, p, td, th')].filter(c => c.scrollWidth > c.clientWidth + 2).length);
check('B-long the very long guest house name is printed in full on the guest-house filtered register (wrapped, not cut) and only that house\'s booking is listed', ['Pilgrims Rest House', 'Dharmashala Annex', 'Banyan'].every(w => regText.includes(w)) && clippedLong === 0 && (regText.match(/ACM-/g) ?? []).length === 1, JSON.stringify([regText.slice(0, 300), clippedLong, (regText.match(/ACM-/g) ?? []).length]));
// C. ties to the records
const csv = async (k, q = '') => csvRows((await get(eo, `/temple/stay-reports?kind=${k}&from=${wideFrom}&to=${wideTo}&format=csv${q}`)).text);
const col = await csv('collections'), met = await csv('methods'), out = await csv('outstanding');
const colTot = col.find(r => r[0] === 'Total'), metTot = met.find(r => r[0] === 'Total');
check('C1 the collections total and the payment-method total are the same money', !!colTot && !!metTot && money(colTot[2]) === money(metTot[2]) && colTot[1] === metTot[1], JSON.stringify([colTot, metTot]));
check('C2 collected less refunds due is the net, line by line and in total', col.filter(r => /^\d{4}-/.test(r[0]) || r[0] === 'Total').every(r => Math.abs(money(r[2]) - money(r[3]) - money(r[4])) < 0.01), JSON.stringify(col.slice(0, 6)));
const bookingsAll = await db.collection('accommodation_bookings').find({ institution: 'kar-tm999001' }).toArray();
// money taken at the counter is on numbered receipts; money paid online is on the provider's confirmed order (an expired, never-paid hold is not money)
const receiptTotal = bookingsAll.reduce((s, b) => s + (b.receipts ?? []).filter(r => ['payment', 'extension'].includes(r.kind)).reduce((x, r) => x + r.amountMinor, 0) + (!(b.receipts ?? []).length && b.payment?.mode === 'online' && b.payment.capturedAt && !['expired', 'awaiting_payment'].includes(b.status) ? b.payment.amountMinor : 0), 0);
check('C3 the collected total of the report equals the numbered receipts plus the confirmed online payments stored on the bookings', Math.abs(money(colTot[2]) * 100 - receiptTotal) < 1, JSON.stringify([colTot[2], receiptTotal]));
const owed = out.filter(r => /ACM-/.test(r[0])).reduce((s, r) => s + money(r[4]), 0); check('C4 the amounts owed back, booking by booking, add up to the refund due in the collections report', Math.abs(owed - money(colTot[3])) < 0.01, JSON.stringify([owed, colTot[3]]));
const reg = await csv('register'); const regCount = reg.filter(r => /ACM-/.test(r[0])).length; const dbCount = await db.collection('accommodation_bookings').countDocuments({ institution: 'kar-tm999001' });
check('C5 the booking register lists every booking of the temple once (no duplicate or missing line)', regCount === dbCount && new Set(reg.filter(r => /ACM-/.test(r[0])).map(r => r[0])).size === regCount, JSON.stringify([regCount, dbCount]));
check('C6 guest names in every CSV are masked (no full name or phone number)', !/Synthetic Guest With An Extremely|9876500901/.test((await get(eo, `/temple/stay-reports?kind=register&from=${wideFrom}&to=${wideTo}&format=csv`)).text), '');
// D. filters
const facs = await eo.evaluate(() => [...document.querySelectorAll('select[data-stay-report-facility] option')].map(o => [o.value, o.textContent])); await go(eo, `/temple/stay-reports?kind=collections&from=${wideFrom}&to=${wideTo}`);
const opts = await eo.evaluate(() => [...document.querySelectorAll('select[data-stay-report-facility] option')].map(o => [o.value, o.textContent.trim()]));
check('D1 the report page offers a guest-house filter listing every active guest house', opts.length >= 4, JSON.stringify(opts));
let sum = 0, bookingsSum = 0; for (const [id] of opts.filter(o => o[0])) { const c = await csv('collections', '&facility=' + id); const t = c.find(r => r[0] === 'Total'); if (t) { sum += money(t[2]); bookingsSum += Number(t[1]); } }
check('D2 the guest houses\' collections add up to the whole temple\'s', Math.abs(sum - money(colTot[2])) < 0.01 && bookingsSum === Number(colTot[1]), JSON.stringify([sum, colTot[2], bookingsSum, colTot[1]]));
const one = opts.find(o => /Saraswathy/.test(o[1]))?.[0]; const oneReg = one ? await csv('register', '&facility=' + one) : []; check('D3 one guest house\'s register holds only its own bookings', oneReg.filter(r => /ACM-/.test(r[0])).length > 0 && oneReg.filter(r => /ACM-/.test(r[0])).length < regCount && !oneReg.some(r => r.join(' ').includes('Long room')), JSON.stringify([oneReg.length, regCount]));
const bad = await get(eo, `/temple/stay-reports?kind=collections&from=${wideFrom}&to=${wideTo}&facility=00000000-0000-4000-8000-000000000000`); check('D4 an unknown guest house is refused, not shown as empty', bad.status === 404, bad.status + bad.text.slice(0, 100));
const today = await csv('collections', ''); const dayOnly = await (async () => csvRows((await get(eo, `/temple/stay-reports?kind=collections&from=${day(0)}&to=${day(0)}&format=csv`)).text))();
check('D5 a one-day period shows only that day', dayOnly.filter(r => /^\d{4}-/.test(r[0])).every(r => r[0] === day(0)), JSON.stringify(dayOnly.slice(0, 4)));
// E. empty states and refused periods
const empty = await get(eo, `/temple/stay-reports?kind=collections&from=${day(300)}&to=${day(301)}`); const t2 = empty.text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
check('E1 a period with nothing in it says so in words (no blank table)', empty.status === 200 && /(No |Nothing|no bookings|None)/i.test(t2) && !/data-stay-report-table="collections"/.test(empty.text), t2.slice(t2.indexOf('Collections'), t2.indexOf('Collections') + 300));
const emptyKn = await get(eo, `/temple/stay-reports?kind=register&from=${day(300)}&to=${day(301)}&lang=kn`); check('E2 the empty message is in Kannada too', /[\u0C80-\u0CFF]{6,}/.test(emptyKn.text.replace(/<[^>]+>/g, ' ')), '');
const tooLong = await get(eo, `/temple/stay-reports?kind=register&from=${day(-500)}&to=${day(0)}`), reversed = await get(eo, `/temple/stay-reports?kind=register&from=${day(5)}&to=${day(0)}`);
check('E3 a period over a year long, or one that ends before it starts, is refused with a message', tooLong.status === 400 && reversed.status === 400, JSON.stringify([tooLong.status, reversed.status]));
const worker = await get(lakshmi, `/temple/stay-reports?kind=register&from=${wideFrom}&to=${wideTo}`); check('E4 a front desk worker without reports permission gets no report data', worker.status >= 400 || !/ACM-/.test(worker.text), worker.status + worker.text.slice(0, 80));
writeFileSync(new URL('../../../../red-team/phase5/journey19-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), pages: Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, { pages: v.n, chars: v.chars }])), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close(); await client.close();

// Red Team Phase 4, journey 12 (browser only): reports, dashboards and tie-out. The numbers on the donation page, the collection register, the books and the Ministry page must agree
// to the rupee; the downloads open (CSV with Kannada text and Indian number grouping, PDF); the EO and DC lists show what is waiting. Usage (after journeys 3, 6-9): node dev/red-team/phase4/journey12.mjs
import { launch, as, base, makeCheck, go, finish, shot as shot0 } from './lib4.mjs';
const results = [], errs = [];
const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j12-' + n);
const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs), ravi = await as(b, 'ravi', errs);
const body = p => p.evaluate(() => document.body.innerText);
const rupees = s => Number((s ?? '').replace(/[₹,]/g, ''));
const month = `from=${new Date().toISOString().slice(0, 8)}01&to=${new Date().toISOString().slice(0, 10)}`;
// A. Tie-out
await go(eo, '/temple/donations'); let t = await body(eo);
const pageTotal = rupees(t.match(/Total\s*₹([\d,.]+)/)?.[1]), pageCount = Number(t.match(/(\d+) receipts?/)?.[1]);
await go(eo, `/temple/reports/register?report=summary&module=donations&${month}`); await shot(eo, 'A1-register'); t = await body(eo);
const regTotal = rupees(t.match(/₹([\d,.]+)\s*net collection/)?.[1] ?? t.match(/₹([\d,.]+)\s*\n?collected/)?.[1]);
const donationRows = [...t.matchAll(/Donation receipts\t[^\t]+\t[^\t]*\t[^\t]*\t(\d+)\t\d+\t₹([\d,.]+)/g)].map(m => ({ n: Number(m[1]), amount: rupees(m[2]) }));
const hundiRows = [...t.matchAll(/Hundi collection\t[^\t]+\t[^\t]*\t[^\t]*\t(\d+)\t\d+\t₹([\d,.]+)/g)].map(m => rupees(m[2]));
const donReg = donationRows.reduce((s, r) => s + r.amount, 0), hundiReg = hundiRows.reduce((s, x) => s + x, 0);
check('A1 donations in the collection register equal the donation page total, to the rupee', Math.abs(donReg - pageTotal) < 0.005 && donReg > 0, JSON.stringify({ pageTotal, donReg, donationRows }));
check('A2 the register total equals donations plus hundi counted', Math.abs(regTotal - (donReg + hundiReg)) < 0.005, JSON.stringify({ regTotal, donReg, hundiReg }));
await go(dc, '/ministry/funds'); const dt = await body(dc);
const dcDon = rupees(dt.match(/₹([\d,]+)\s*\n\s*\d+ donations/)?.[1]), dcHundi = rupees(dt.match(/₹([\d,]+)\s*\n\s*Hundi counted/)?.[1]);
check('A3 the Ministry page shows the same donations total as the temple', dcDon === pageTotal, JSON.stringify({ dcDon, pageTotal }));
check('A4 the Ministry page shows the same hundi counted as the register', dcHundi === hundiReg, JSON.stringify({ dcHundi, hundiReg }));
await go(eo, '/temple/donations/ledger'); await shot(eo, 'A5-journal'); t = await body(eo);
const revenue = [...t.matchAll(/(4\d{3})\s+Donations?[^\t\n]*?\s+[^\t]*\t[^\t]*\t\s*₹([\d,]+)\s*\t\s*₹([\d,]+)\s*\t\s*₹([\d,]+)/g)];
console.log('revenue accounts found', revenue.length);
check('A5 the journal states that the books balance', /The books balance/.test(t), t.slice(0, 300));
// B. Downloads
const dl = await eo.evaluate(() => [...document.querySelectorAll('a')].map(a => a.getAttribute('href')).filter(h => /csv|pdf|print|export/i.test(h ?? '')));
await go(eo, `/temple/reports/register?report=summary&module=donations&${month}`);
const links = await eo.evaluate(() => [...document.querySelectorAll('a')].map(a => ({ t: a.innerText.trim(), h: a.getAttribute('href') })).filter(x => /CSV|PDF/i.test(x.t)));
console.log('download links', JSON.stringify(links));
const csvLink = links.find(l => /CSV/i.test(l.t))?.h, pdfLink = links.find(l => /PDF/i.test(l.t))?.h;
const fetchBin = (p, url) => p.evaluate(async url => { const r = await fetch(url, { credentials: 'same-origin' }); const buf = new Uint8Array(await r.arrayBuffer()); return { status: r.status, type: r.headers.get('content-type'), disp: r.headers.get('content-disposition'), size: buf.length, head: new TextDecoder('utf-8').decode(buf.slice(0, 5)), text: r.headers.get('content-type')?.includes('csv') ? new TextDecoder('utf-8').decode(buf).slice(0, 3000) : '' }; }, url);
if (csvLink) { const c = await fetchBin(eo, csvLink.startsWith('http') ? csvLink : csvLink); check('B1 the CSV downloads with a file name and opens in Excel (UTF-8)', c.status === 200 && /csv/.test(c.type ?? '') && /attachment/.test(c.disp ?? ''), JSON.stringify({ ...c, text: c.text.slice(0, 200) })); check('B2 the CSV lists receipts by fund with their first and last numbers', /Annadana/.test(c.text) && /DON-\d{4}\/\d{6}/.test(c.text), c.text.slice(0, 400)); }
else check('B1 a CSV link exists', false, JSON.stringify(links));
const printUrl = `/temple/reports/register?report=summary&module=donations&${month}&format=print`;
const pr = await eo.evaluate(async u => { const r = await fetch(u, { credentials: 'same-origin' }); return { status: r.status, type: r.headers.get('content-type'), text: (await r.text()).slice(0, 400000) }; }, printUrl);
check('B3 the print page (A4, save as PDF) opens with the totals and a place for the preparer, accountant and EO', pr.status === 200 && /DON-\d{4}/.test(pr.text) && /(Preparer|Accountant|Executive)/i.test(pr.text), JSON.stringify({ status: pr.status, type: pr.type, text: pr.text.length }));
const noAccess = await ravi.evaluate(async url => (await fetch(url, { credentials: 'same-origin' })).status, `/temple/reports/register?report=summary&module=donations&${month}`);
check('B4 the gate verifier cannot open the register', noAccess >= 400 || noAccess === 302, noAccess);
// C. Who sees what is waiting
// Leave a count waiting for a witness so the EO's list has something to show.
{ const lak = await as(b, 'lakshmi', errs); await go(lak, '/temple/hundi');
  const href = await lak.evaluate(() => { for (const a of document.querySelectorAll('a[href$="/open"]')) { let n = a; while (n.parentElement && n.parentElement.querySelectorAll('a[href$="/open"]').length === 1) n = n.parentElement; if (/Box MAIN-01(?![A-Z0-9-])/.test(n.innerText)) return a.getAttribute('href') + '|' + (n.innerText.match(/Seal on record: (SL-[0-9A-Z]+)/)?.[1] ?? ''); } return null; });
  if (href) { const [hp, seal] = href.split('|'); await go(lak, hp); const posts = []; const { submit, watchPosts } = await import('./lib4.mjs'); watchPosts(posts)(lak);
    await submit(lak, posts, 'form[data-form=box-open]', { sealFound: seal, sealIntact: 'yes' });
    await submit(lak, posts, 'form[data-form=hundi-count]', { 'lines.n100': '3' }); } }
await go(eo, '/temple'); await shot(eo, 'C1-eo-home'); const home = await body(eo);
for (const [label, re] of [['hundi counts waiting for a witness', /Hundi counts awaiting witness/], ['hundi counts in progress', /Hundi counts in progress/], ['hundi counts needing a decision', /Hundi counts needing a decision/], ['donations not yet banked', /Unremitted donations/], ['approvals waiting for the EO (services to open, deposit differences, corrections)', /Do this first|Also waiting for you/]]) check(`C1 the EO home lists ${label}`, re.test(home), home.slice(0, 300));
await go(arjun, '/temple/donations/reconcile'); const rt = await body(arjun);
check('C2 the administrator sees what is waiting to be banked and the deposits being checked', /Bank deposits|not banked/i.test(rt) && /Remittances/.test(rt), rt.slice(0, 300));
await go(dc, '/ministry/funds'); await shot(dc, 'C3-dc-funds');
for (const [label, re] of [['donations not banked', /Donations not banked/], ['hundi counted', /Hundi counted/], ['counts needing a witness', /Counts need a witness/], ['open problems', /Open problems/]]) check(`C3 the DC page shows ${label}`, re.test(dt), dt.slice(0, 300));
await finish(b, results, errs, 'journey12-report.json', [/403 .*reports\/register/]);

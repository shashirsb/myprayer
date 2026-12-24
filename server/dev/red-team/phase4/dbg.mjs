import { launch, as, go } from './lib4.mjs';
const b = await launch(); const eo = await as(b, 'eo', []), dc = await as(b, 'dc', []);
await go(eo, '/temple/donations'); let t = await eo.evaluate(() => document.body.innerText); console.log('PAGE', t.match(/(\d+) receipts[\s\S]{0,40}/)?.[0].replace(/\n/g, ' '), (t.match(/Total\s*₹[\d,.]+/) ?? [])[0], 'voided rows', (t.match(/Replaced|Voided|Cancelled/g) ?? []).length);
await go(eo, '/temple/reports/register?report=summary&module=donations&from=2026-12-01&to=2026-12-24'); t = await eo.evaluate(() => document.body.innerText); console.log('REG', t.match(/(\d+)\s*transactions/)?.[0], t.match(/₹[\d,.]+\s*collected/)?.[0]);
await go(eo, '/temple/reports/register?report=detail&module=donations&from=2026-12-01&to=2026-12-24'); t = await eo.evaluate(() => document.body.innerText); console.log('DETAIL', t.match(/(\d+)\s*transactions/)?.[0], (t.match(/void|replaced|cancel/gi) ?? []).length);
await go(dc, '/ministry/funds'); t = await dc.evaluate(() => document.body.innerText); console.log('DC', t.match(/₹[\d,]+\s*\n\s*\d+ donations/)?.[0].replace(/\n/g, ' '));
await go(eo, '/temple/donations/ledger'); t = await eo.evaluate(() => document.body.innerText); console.log('JOURNAL', (t.match(/[34]\d{3}\s[^\n]*\n[^\n]*Donation[^\n]*\n[^\n]*/g) ?? []).slice(0, 4), t.match(/Donation income[\s\S]{0,80}/)?.[0].replace(/\n/g, ' '));
await b.close();

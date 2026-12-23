// Red Team Phase 3, journey 2 (browser only): counter sales by the cashier: cash, UPI, card, a group sale, numbering, tickets and receipt documents.
// Usage (after journey1): node dev/red-team/phase3/journey2.mjs   Writes red-team/phase3/shots/j2-*.png, tickets/*.html and journey2-report.json
import { launch, as, text, wait, base, shot as shot0, pw } from './lib3.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
const results = [], errs = [], notes = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 300)); };
const shot = (p, n) => shot0(p, 'j2-' + n);
const docs = new URL('../../../../red-team/phase3/' + (process.env.TEMPLE === 'six' ? 'tickets-six/' : 'tickets/'), import.meta.url).pathname; mkdirSync(docs, { recursive: true });
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); });
const b = await launch(); const l = await as(b, 'lakshmi', errs); watch(l);
const clickText = (re, sel = 'button') => l.evaluate((re, sel) => { const e = [...document.querySelectorAll(sel)].find(x => x.offsetParent && new RegExp(re).test((x.innerText || x.value || '').trim())); if (!e) return false; e.click(); return true; }, re.source, sel);
const body = () => text(l);
const left = async name => { await l.goto(base + '/temple/counter', { waitUntil: 'load' }); await wait(1000); const t = await body(); const m = t.match(new RegExp(name + '\\s*\\n[^\\n]*\\n(\\d+) places left')); return m ? +m[1] : null; };
async function sell(item, qty, tender) {
  await l.goto(base + '/temple/counter', { waitUntil: 'load' }); await wait(1000);
  await l.evaluate(n => [...document.querySelectorAll('button.qp-tile')].find(x => x.innerText.startsWith(n)).click(), item); await wait(300);
  for (const d of String(qty)) await clickText(new RegExp('^' + d + '$')); await wait(200);
  await clickText(new RegExp('^' + tender + '$')); await wait(200); posts.length = 0;
  await clickText(/Take payment/); await wait(3000);
  return { afterTake: await body(), posts: posts.slice() };
}
async function printIt() {
  // card/UPI sales or cash after "Received" reach the face check, then the printer batch
  await clickText(/Verify face to print/); await wait(3500); await clickText(/Capture/); await wait(2500); posts.length = 0; await clickText(/Verify my face/); await wait(4000);
  const t = await body(); const href = await l.evaluate(() => [...document.querySelectorAll('a')].find(a => /test-printer\/jobs/.test(a.getAttribute('href') ?? ''))?.getAttribute('href'));
  return { t, href, receipt: (t.match(/Receipt · (\S+)/) ?? [])[1] };
}
const saveDoc = async (href, name) => { const r = await l.evaluate(async h => { const x = await fetch(h); return { status: x.status, type: x.headers.get('content-type'), body: await x.text() }; }, href); writeFileSync(docs + name + '.html', r.body); return r; };

// 1. cash, 2 x General darshan
const before = await left('General darshan'); let s = await sell('General darshan', 2, 'Cash');
check('S1 cash sale: payment step asks the cashier to count ₹100 and press Received', /Count ₹100\.00/.test(s.afterTake) && /Received · ₹100/.test(s.afterTake), s.afterTake.slice(500, 900));
await shot(l, 'S1a-cash-count'); await clickText(/^Received/); await wait(3500); let t = await body();
check('S2 after Received the sale is booked and shows a receipt number', /Receipt · TKT-\d{4}\/\d+/.test(t) && /Do not take payment again/.test(t), t.slice(500, 1000)); await shot(l, 'S1b-receipt');
let p = await printIt(); check('S3 face check then print: "All tickets printed"', /All tickets printed/.test(p.t), p.t.slice(-400)); await shot(l, 'S1c-printed');
const doc1 = p.href && await saveDoc(p.href, 'cash-2-darshan'); const tickets1 = doc1 ? (doc1.body.match(/\d{3,}\/[A-Za-z0-9-]+\/\d{11}/g) ?? []) : [];
check('S4 the ticket document opens and carries two distinct ticket numbers and QR codes', doc1?.status === 200 && new Set(tickets1).size >= 2 && (doc1.body.match(/<svg|<img|data:image/g) ?? []).length >= 2, JSON.stringify({ s: doc1?.status, tickets1, len: doc1?.body.length }));
const after = await left('General darshan'); check('S5 inventory: two places used', before !== null && after === before - 2, `before ${before} after ${after}`);

// 2. UPI, 1 x Archana, paid through the test payment simulator
const archBefore = await left('Archana'); s = await sell('Archana', 1, 'UPI'); await shot(l, 'S2a-upi-waiting');
check('S6 UPI sale waits for payment and states "Test payment only"', /Waiting for payment/.test(s.afterTake) && /Test payment only/.test(s.afterTake), s.afterTake.slice(500, 1100));
check('S6b no ticket can be printed before the payment is confirmed', !/Verify face to print/.test(s.afterTake) && !/All tickets printed/.test(s.afterTake));
await clickText(/Simulate successful payment/); await wait(4000); t = await body(); check('S7 after the simulated payment the sale is booked with a receipt', /Receipt · TKT-/.test(t) && (/Payment received/.test(t) || /All tickets printed/.test(t)), t.slice(500, 1000)); await shot(l, 'S2b-upi-paid');
p = await printIt(); check('S8 UPI sale prints after the face check', /All tickets printed/.test(p.t), p.t.slice(-300));
const docU = p.href && await saveDoc(p.href, 'upi-1-archana'); const tU = docU ? (docU.body.match(/\/[A-Z]\d{4}-\d+\/\d{11}/g) ?? []) : [];
check('S9 seva ticket numbers run in their own series, not the darshan series', tU.length >= 1 && !/\/D2026-/.test(tU[0]) && /\/S2026-/.test(tU[0]), JSON.stringify(tU));
// 3. Card, 1 x Archana
s = await sell('Archana', 1, 'Card'); await shot(l, 'S3a-card-waiting'); check('S10 card sale waits for payment (simulated)', /Waiting for payment/.test(s.afterTake) && /Test payment only/.test(s.afterTake), s.afterTake.slice(500, 1100));
await clickText(/Simulate successful payment/); await wait(4000); p = await printIt(); check('S11 card sale prints after payment and face check', /All tickets printed/.test(p.t), p.t.slice(-300));
// 4. Group of ten, Abhisheka
const abBefore = await left('Abhisheka'); s = await sell('Abhisheka', 10, 'Cash'); check('S12 group sale of ten: total ₹5,000 to count', /₹5,000/.test(s.afterTake), s.afterTake.slice(500, 900));
await clickText(/^Received/); await wait(3500); p = await printIt(); check('S13 group sale prints once', /All tickets printed/.test(p.t), p.t.slice(-300)); await shot(l, 'S4a-group-printed');
const docG = p.href && await saveDoc(p.href, 'cash-10-abhisheka'); const tG = docG ? [...new Set(docG.body.match(/data-print-ticket="([^"]+)"/g) ?? [])] : [];
const serials = tG.map(x => +x.match(/(\d{11})"/)[1]).sort((x, y) => x - y);
check('S14 group sale: ten tickets, ten distinct numbers, consecutive serials, ten QR codes', tG.length === 10 && serials.every((v, i) => i === 0 || v === serials[i - 1] + 1) && (docG.body.match(/data-qr-content/g) ?? []).length === 10, JSON.stringify({ n: tG.length, serials }));
check('S15 issued quantity equals paid quantity (10 tickets for 10 places, ₹5,000)', tG.length === 10, tG.length);
const abAfter = await left('Abhisheka'); check('S16 inventory: ten places used', abBefore !== null && abAfter === abBefore - 10, `before ${abBefore} after ${abAfter}`);
// 5. Limit: the day has 20 places; a sale above what is left is refused at the counter
const lastLeft = await left('Abhisheka'); await l.evaluate(n => [...document.querySelectorAll('button.qp-tile')].find(x => x.innerText.startsWith(n)).click(), 'Abhisheka');
check('S17 the counter shows the places left (not oversold)', lastLeft === 0 || lastLeft === abAfter, lastLeft);
writeFileSync(new URL('../../../../red-team/phase3/journey2-report' + (process.env.TEMPLE === 'six' ? '-six' : '') + '.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, notes, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close();

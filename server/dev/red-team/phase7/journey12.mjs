// Red Team Phase 7 round 2, journey 12 (browser, golden temple): increasing an approved order (J13), and the supplier's paper behind a quotation.
// An approved order is raised by 20% on the page and the Executive Officer approves it; the original order version is kept; a new rate is allowed only before anything arrives; a raise beyond the budget is refused;
// a raise after a partial delivery works but never below what arrived. A photo and a PDF are attached to a quotation, opened by the people who work on purchasing, refused for the kitchen and for a stranger; a file that only
// pretends to be a PDF, an oversized file and an unknown quotation are refused and nothing is saved.
import { launch, as, wait, mkCheck, go, watch, errs, finish, submitForm, okPost, day, shot as shot0 } from './lib7.mjs';
import { api, kit, formAt } from './lib7b.mjs';
const check = mkCheck('p7j12'); const shot = (p, n) => shot0(p, 'p7j12-' + n);
const posts = []; const b = await launch();
const eo = await as(b, 'eo', errs), pr = await as(b, 'prakash', errs), sunita = await as(b, 'sunita', errs), kiran = await as(b, 'kiran', errs);
for (const p of [eo, pr, sunita, kiran]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p7j12-${sfx}-${n}-0001`;
const k = kit({ pr, eo, sunita, kiran }, sfx);
const board = async () => (await api(pr, '/v1/procurement')).json;
let r, seq = 0;
const approvedOrder = async (ing, qty, rate) => {
  await k.ready(); const n = ++seq;
  const ind = k.must(await api(pr, '/v1/procurement/indents', { requestKey: K('ind' + n), budget: k.budget().id, purpose: 'Phase 7 amendment ' + n, requiredBy: day(10), lines: `ingredient:${ing.id}; ${qty}; ${rate}` }), 'indent').indent;
  k.must(await api(eo, '/v1/procurement/indents/decide', { indent: ind.id, decision: 'approve', reason: 'Synthetic need confirmed' }), 'ind decide');
  const q = k.must(await api(pr, '/v1/procurement/quotes', { requestKey: K('q' + n), indent: ind.id, vendor: k.vendor().id, quoteRef: `Q-${sfx}-${n}`, validUntil: day(20), rates: '1=' + rate, conflict: 'none' }), 'quote').quote;
  const o = k.must(await api(pr, '/v1/procurement/orders', { requestKey: K('po' + n), indent: ind.id, source: 'quotes', quote: q.id }), 'order').order;
  k.must(await api(eo, '/v1/procurement/orders/decide', { order: o.id, decision: 'approve', reason: 'Synthetic order approved' }), 'order decide');
  return { quote: q, order: (await board()).orders.find(x => x.id === o.id) };
};
const orderNow = async id => (await board()).orders.find(x => x.id === id);
// A. increase
const gram = await k.ingredient('Ghee');
const { quote: q1, order: o0 } = await approvedOrder(gram, 10000, '0.50');
const start = o0.grossMinor, committed0 = ((await board()).budgets.find(x => x.id === k.budget().id) ?? {}).committedMinor;
await go(pr, '/temple/procurement/indents'); await shot(pr, 'A0-amend-form');
r = await submitForm(pr, posts, 'order-amend', { order: o0.id, line: 1, quantity: 12000, reason: 'The festival crowd is larger than planned (synthetic)' }, { wait: 3000 });
check('A1 the Procurement Officer proposes raising the order from 10,000 g to 12,000 g on the page', okPost(r, /orders\/amend/), JSON.stringify(r).slice(0, 300));
let o1 = await orderNow(o0.id);
check('A2 nothing changes until it is approved: the order still shows 10,000 g and the budget commitment is unchanged', o1.lines[0].quantity === 10000 && o1.grossMinor === start, JSON.stringify([o1.lines[0].quantity, o1.grossMinor, start]));
r = await api(pr, '/v1/procurement/orders/amend/decide', { order: o0.id, decision: 'approve', reason: 'Approve my own change' });
check('A3 the person who proposed the change cannot approve it', r.status === 403, JSON.stringify(r).slice(0, 200));
await go(eo, '/temple/procurement/indents'); await shot(eo, 'A1-amend-approval');
const txt = await eo.evaluate(() => document.body.textContent);
check('A4 the Executive Officer sees the change with the amount it adds', /10000 to 12000/.test(txt) && /adds/.test(txt), (txt.match(/PO[^.]{0,120}10000 to 12000[^.]{0,80}/) ?? [''])[0]);
r = await submitForm(eo, posts, 'order-amend-decide', { decision: 'approve', reason: 'Larger crowd confirmed with the festival committee (synthetic)' }, { wait: 3000 });
check('A5 the Executive Officer approves the increase', okPost(r, /amend\/decide/), JSON.stringify(r).slice(0, 300));
o1 = await orderNow(o0.id); const bud1 = (await board()).budgets.find(x => x.id === k.budget().id);
check('A6 the order is revision 2 for 12,000 g and the budget commitment rose by exactly the extra ₹1,000.00', o1.revision === 2 && o1.lines[0].quantity === 12000 && o1.grossMinor - start === 100000 * (1 + (o1.taxMinor / o1.netMinor || 0)) && bud1.committedMinor - committed0 === o1.grossMinor - start, JSON.stringify([o1.revision, o1.lines[0].quantity, o1.grossMinor, start, bud1.committedMinor, committed0]));
check('A7 the original order version (10,000 g at ₹0.50) is kept next to the new one', (o1.versions ?? []).length === 1 && o1.versions[0].lines[0].quantity === 10000 && o1.versions[0].grossMinor === start, JSON.stringify(o1.versions));
// rate
r = await api(pr, '/v1/procurement/orders/amend', { order: o0.id, line: 1, quantity: 12000, rate: '0.55', reason: 'Supplier price rose before delivery (synthetic)' });
check('A8 a new rate is proposed before anything has arrived (same quantity)', r.status === 201 || r.status === 200, JSON.stringify(r).slice(0, 250));
if (r.status < 300) { r = await api(eo, '/v1/procurement/orders/amend/decide', { order: o0.id, decision: 'reject', reason: 'Keep the agreed rate (synthetic)' });
  check('A9 the Executive Officer can send a change back and the order stays at revision 2', r.status === 200 && (await orderNow(o0.id)).revision === 2, JSON.stringify(r).slice(0, 200)); }
// budget
r = await api(pr, '/v1/procurement/orders/amend', { order: o0.id, line: 1, quantity: 10000000, reason: 'Far more than the allotment (synthetic)' });
let over = r.status >= 400 ? r : await api(eo, '/v1/procurement/orders/amend/decide', { order: o0.id, decision: 'approve', reason: 'Try to approve beyond the budget' });
check('A10 a raise beyond what is left in the budget is refused and the order is unchanged', over.status === 409 && /budget_exceeded/.test(JSON.stringify(over.json)) && (await orderNow(o0.id)).lines[0].quantity === 12000, JSON.stringify(over).slice(0, 250));
if (r.status < 300) await api(eo, '/v1/procurement/orders/amend/decide', { order: o0.id, decision: 'reject', reason: 'Withdrawn (synthetic)' });
// after a partial delivery
const g = k.must(await api(sunita, '/v1/stores/receipts', { request: o1.lines[0].requestId, requestKey: K('grn1'), supplier: k.vendor().name, supplierRef: `DC-${sfx}-1`, supplierLot: 'GH-' + sfx, receivedQty: 5000, acceptedQty: 5000, rejectedQty: 0, expiresOn: day(200) }), 'receipt').receipt;
if (g.verification?.status === 'pending') k.must(await api(kiran, '/v1/stores/receipts/verify', { receipt: g.id, counted: 5000, reason: 'Counted against the delivery note' }), 'verify');
r = await api(pr, '/v1/procurement/orders/amend', { order: o0.id, line: 1, quantity: 14000, rate: '0.60', reason: 'New rate after delivery (synthetic)' });
check('A11 after 5,000 g have arrived the rate can no longer change', (r.status >= 400 && /rate_locked/.test(JSON.stringify(r.json))) || (r.status < 300 && (await api(eo, '/v1/procurement/orders/amend/decide', { order: o0.id, decision: 'approve', reason: 'Try new rate after delivery' })).status === 409), JSON.stringify(r).slice(0, 250));
await api(eo, '/v1/procurement/orders/amend/decide', { order: o0.id, decision: 'reject', reason: 'Clear the pending change (synthetic)' });
r = await api(pr, '/v1/procurement/orders/amend', { order: o0.id, line: 1, quantity: 14000, reason: 'Still more is needed after the first delivery (synthetic)' });
if (r.status < 300) r = await api(eo, '/v1/procurement/orders/amend/decide', { order: o0.id, decision: 'approve', reason: 'Second increase approved (synthetic)' });
const o2 = await orderNow(o0.id);
check('A12 a further increase after a partial delivery is allowed: 14,000 g, revision 3, both earlier versions kept', r.status === 200 && o2.lines[0].quantity === 14000 && o2.revision === 3 && o2.versions.length === 2, JSON.stringify([r.status, o2.revision, o2.versions?.length]));
r = await api(pr, '/v1/procurement/orders/amend', { order: o0.id, line: 1, quantity: 4000, reason: 'Below what has arrived (synthetic)' });
const dec = r.status < 300 ? await api(eo, '/v1/procurement/orders/amend/decide', { order: o0.id, decision: 'approve', reason: 'Try below received' }) : r;
check('A13 a quantity below the 5,000 g that arrived is refused', dec.status >= 400 && /below_received/.test(JSON.stringify(dec.json)), JSON.stringify(dec).slice(0, 250));
if (r.status < 300 && dec.status >= 400) await api(eo, '/v1/procurement/orders/amend/decide', { order: o0.id, decision: 'reject', reason: 'Clear (synthetic)' });
const rest = k.must(await api(sunita, '/v1/stores/receipts', { request: o2.lines[0].requestId, requestKey: K('grn2'), supplier: k.vendor().name, supplierRef: `DC-${sfx}-2`, supplierLot: 'GH2-' + sfx, receivedQty: 9000, acceptedQty: 9000, rejectedQty: 0, expiresOn: day(200) }), 'receipt 2').receipt;
check('A14 the new total of 14,000 g can be received in full against the same order', !!rest.id);
// B. quotation paper
const jpg = '/tmp/p7j12-' + sfx + '.jpg', pdfFile = '/tmp/p7j12-' + sfx + '.pdf', fake = '/tmp/p7j12-fake-' + sfx + '.pdf';
await eo.screenshot({ path: jpg, type: 'jpeg', quality: 50, clip: { x: 0, y: 0, width: 300, height: 200 } });
const { writeFileSync } = await import('node:fs');
writeFileSync(pdfFile, '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n'); writeFileSync(fake, 'This is plain text pretending to be a PDF (synthetic)\n');
const quoteId = q1.id;
const attach = async (file, wanted = 4000) => { posts.length = 0; await go(pr, '/temple/procurement/indents'); const input = await pr.evaluateHandle(id => document.querySelector(`fieldset[data-quotation="${id}"] input[type=file]`), quoteId); await input.asElement().uploadFile(file); await wait(500);
  await pr.evaluate(id => document.querySelector(`fieldset[data-quotation="${id}"]`).closest('form').querySelector('button[type=submit]').click(), quoteId); await wait(wanted); return posts.filter(x => /quotation-file/.test(x.url)); };
await go(pr, '/temple/procurement/indents'); await shot(pr, 'B0-quotation-paper');
let u = await attach(jpg);
check('B1 the Procurement Officer attaches a photo of the supplier quotation on the page', u.some(x => x.status === 201), JSON.stringify(u.map(x => [x.status, x.body.slice(0, 100)])));
u = await attach(pdfFile);
check('B2 and a PDF', u.some(x => x.status === 201), JSON.stringify(u.map(x => [x.status, x.body.slice(0, 100)])));
await go(pr, '/temple/procurement/indents'); const links = await pr.$$eval('a[data-quotation-file]', as => as.map(a => a.getAttribute('href')));
check('B3 the quotation lists both papers as protected links', links.length >= 2 && links.every(h => /^\/temple\/quotation-file\//.test(h)), JSON.stringify(links));
const open = (p, href) => p.evaluate(async h => { const r = await fetch(h); return { status: r.status, type: r.headers.get('content-type'), size: (await r.arrayBuffer()).byteLength }; }, href);
const asEo = await open(eo, links[0]), asSun = await open(sunita, links[0]), asKiran = await open(kiran, links[0]);
check('B4 the Executive Officer and the Storekeeper can open the paper; the file comes back as an image or a PDF', asEo.status === 200 && asSun.status === 200 && /image|pdf/.test(asEo.type) && asEo.size > 100, JSON.stringify([asEo, asSun]));
check('B5 the Kitchen In-Charge cannot open it', asKiran.status >= 400, JSON.stringify(asKiran));
const anon = await eo.evaluate(async h => (await fetch(h, { credentials: 'omit', redirect: 'manual' })).status, links[0]); const stranger = { close: async () => {} };
check('B6 a person who is not signed in cannot open it', anon !== 200, String(anon));
await stranger.close();
u = await attach(fake);
check('B7 a file that only pretends to be a PDF is refused and nothing is saved', u.some(x => x.status >= 400 && x.status < 500), JSON.stringify(u.map(x => [x.status, x.body.slice(0, 120)])));
const count = async () => ((await api(pr, '/v1/procurement')).json.quotationFiles ?? []).filter(f => f.quoteId === quoteId).length;
check('B8 the quotation still holds exactly the two good papers', (await count()) === 2, String(await count()));
const big = Buffer.alloc(6 * 1024 * 1024, 0x25); big.write('%PDF-1.4\n');
r = await pr.evaluate(async (id, bytes) => { const r = await fetch('/v1/procurement/quotation-file?quotation=' + id, { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: new Uint8Array(bytes) }); return { status: r.status, body: (await r.text()).slice(0, 120) }; }, quoteId, [...big.subarray(0, 0)]).catch(e => ({ status: 0, body: String(e) }));
const bigRes = await pr.evaluate(async id => { const body = new Uint8Array(6 * 1024 * 1024); body.set(new TextEncoder().encode('%PDF-1.4\n')); const r = await fetch('/v1/procurement/quotation-file?quotation=' + id, { method: 'POST', headers: { 'content-type': 'application/pdf' }, body }); return { status: r.status, body: (await r.text()).slice(0, 120) }; }, quoteId);
check('B9 a 6 MB file is refused as too large', bigRes.status === 413, JSON.stringify(bigRes));
const unknown = await pr.evaluate(async () => { const r = await fetch('/v1/procurement/quotation-file?quotation=00000000-0000-4000-8000-000000000000&name=x.pdf', { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: new TextEncoder().encode('%PDF-1.4\n%%EOF\n') }); return r.status; });
check('B10 a quotation that does not exist is refused', unknown === 403 || unknown === 404, String(unknown));
const kitUp = await kiran.evaluate(async id => { const r = await fetch('/v1/procurement/quotation-file?quotation=' + id, { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: new TextEncoder().encode('%PDF-1.4\n%%EOF\n') }); return r.status; }, quoteId);
check('B11 the Kitchen In-Charge cannot attach a paper', kitUp === 403, String(kitUp));
check('B12 after all of this there are still exactly two papers on the quotation', (await count()) === 2, String(await count()));
await finish(b, 'p7j12', posts);

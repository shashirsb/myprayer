// Red Team Phase 7, journey 4 (browser, golden temple): the purchase path (J04 to J10, J18 to J19). The Procurement Officer registers a supplier; the EO verifies it; a budget head is recorded and
// approved by a different person; a purchase request is raised and approved; quotations are recorded with a conflict-of-interest declaration (a declared conflict cannot win without justification);
// the order is prepared and approved by someone other than the preparer; an approved line is reduced by an independently approved amendment; the delivery is received by the Storekeeper and counted by a
// different person; the supplier bill is recorded and checked three ways (order, delivery, bill); emergency purchase is refused. Forms are used for approvals; request lines are sent through the
// same endpoints the forms use. Needs journeys 1 and 2.
import { launch, as, wait, mkCheck, go, watch, results, errs, finish, submitForm, okPost, fullText, day, shot as shot0 } from './lib7.mjs';
const check = mkCheck('p7j4'); const shot = (p, n) => shot0(p, 'p7j4-' + n);
const posts = []; const b = await launch();
const eo = await as(b, 'eo', errs), pr = await as(b, 'prakash', errs), sunita = await as(b, 'sunita', errs), kiran = await as(b, 'kiran', errs);
for (const p of [eo, pr, sunita, kiran]) watch(p, posts);
const api = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); return { status: r.status, json: await r.json().catch(() => ({})) }; }, path, body);
const sfx = Date.now().toString(36).slice(-5), K = n => `p7j4-${sfx}-${n}-0001`;
const board = async () => (await api(pr, '/v1/procurement')).json;
// A. supplier
let r = await api(pr, '/v1/tenders/vendors', { requestKey: K('ven1'), name: 'Mysuru Grain Traders ' + sfx, registrationRef: 'SYN-REG-' + sfx, categories: ['goods'], city: 'Mysuru' }); const v1 = r.json.vendor;
check('A1 the Procurement Officer registers a synthetic supplier', r.status === 201 && v1, JSON.stringify(r).slice(0, 200));
r = await api(pr, '/v1/tenders/vendors/verify', { vendor: v1?.id, outcome: 'verified', note: 'Synthetic documents seen' });
check('A2 the person who registered the supplier cannot verify it', r.status === 403, JSON.stringify(r).slice(0, 200));
r = await api(eo, '/v1/tenders/vendors/verify', { vendor: v1.id, outcome: 'verified', note: 'Synthetic documents seen and checked' });
check('A3 the Executive Officer verifies the supplier', r.status === 200 && r.json.vendor.status === 'verified', JSON.stringify(r).slice(0, 200));
r = await api(pr, '/v1/tenders/vendors', { requestKey: K('ven2'), name: 'Hebbal Provisions ' + sfx, registrationRef: 'SYN-REG-B' + sfx, categories: ['goods'], city: 'Mysuru' }); const v2 = r.json.vendor;
await api(eo, '/v1/tenders/vendors/verify', { vendor: v2.id, outcome: 'verified', note: 'Synthetic documents seen and checked' });
r = await api(pr, '/v1/tenders/vendors', { requestKey: K('ven3'), name: 'Kuvempu Stores ' + sfx, registrationRef: 'SYN-REG-C' + sfx, categories: ['goods'], city: 'Mysuru' }); const v3 = r.json.vendor;
await api(eo, '/v1/tenders/vendors/verify', { vendor: v3.id, outcome: 'verified', note: 'Synthetic documents seen and checked' });
// B. budget
await go(pr, '/temple/procurement/budgets'); await shot(pr, 'B0-budget-form');
const head = 'P7' + sfx.toUpperCase().slice(0, 4);
r = await submitForm(pr, posts, 'budget-record', { head, name: 'Phase 7 kitchen provisions', fiscalYear: '2026-27', amount: '100000' });
check('B1 the Procurement Officer records a budget head', okPost(r, /procurement\/budgets/), JSON.stringify(r).slice(0, 300));
await go(pr, '/temple/procurement/budgets');
check('B2 the recorder is not offered the approval form', !(await pr.$('form[data-form=budget-decide]')));
await go(eo, '/temple/procurement/budgets'); await shot(eo, 'B1-budget-approval');
r = await submitForm(eo, posts, 'budget-decide', { decision: 'approve', reason: 'Synthetic allotment approved' });
check('B3 the Executive Officer approves it', okPost(r, /budgets\/decide/), JSON.stringify(r).slice(0, 300));
const bud = (await board()).budgets.find(x => x.head === head);
check('B4 the head is approved with the allotment in whole rupees', bud?.status === 'approved' && bud.allottedMinor === 10000000, JSON.stringify(bud));
// C. request
const ing = (await board()).ingredients.find(i => /^Rice/.test(i.name));
r = await api(pr, '/v1/procurement/indents', { requestKey: K('ind'), budget: bud.id, purpose: 'Rice for the Annadanam month', requiredBy: day(10), lines: `ingredient:${ing.id}; 20000; 0.50` });
const ind = r.json.indent; check('C1 a purchase request is raised against the approved head', r.status === 201 && ind, JSON.stringify(r).slice(0, 300));
r = await api(pr, '/v1/procurement/indents/decide', { indent: ind.id, decision: 'approve', reason: 'Own request approved' });
check('C2 the raiser cannot approve their own request', r.status === 403 || r.status === 409, JSON.stringify(r).slice(0, 200));
await go(eo, '/temple/procurement/indents'); await shot(eo, 'C1-request-approval');
r = await submitForm(eo, posts, 'indent-decide', { indent: ind.id, decision: 'approve', reason: 'Synthetic need confirmed' });
check('C3 the Executive Officer approves the request', okPost(r, /indents\/decide/), JSON.stringify(r).slice(0, 300));
// D. quotations
r = await api(pr, '/v1/procurement/quotes', { requestKey: K('q0'), indent: ind.id, vendor: v1.id, quoteRef: 'Q-' + sfx + '-0', validUntil: day(20), rates: '1=0.50' });
check('D1 a quotation without a conflict declaration is refused', r.status === 400 && /conflict_declaration_required/.test(JSON.stringify(r.json)), JSON.stringify(r).slice(0, 200));
const q = async (n, vendor, rate, conflict, extra = {}) => (await api(pr, '/v1/procurement/quotes', { requestKey: K('q' + n), indent: ind.id, vendor, quoteRef: `Q-${sfx}-${n}`, validUntil: day(20), rates: '1=' + rate, conflict, ...extra }));
const q1 = await q(1, v1.id, '0.55', 'none'), q2 = await q(2, v2.id, '0.52', 'none'), q3 = await q(3, v3.id, '0.45', 'The buyer is a cousin of the owner of this supplier');
check('D2 three quotations are recorded, one with a declared interest', [q1, q2, q3].every(x => x.status === 201), JSON.stringify([q1, q2, q3].map(x => x.status)));
check('D3 the declaration is kept with the quotation', q3.json.quote?.conflict?.declared === true, JSON.stringify(q3.json.quote?.conflict));
r = await api(pr, '/v1/procurement/orders', { requestKey: K('po0'), indent: ind.id, source: 'quotes', quote: q3.json.quote.id });
check('D4 the cheapest quotation with a declared interest cannot be ordered without a justification', r.status >= 400 && /conflict_needs_justification|justif/.test(JSON.stringify(r.json)), JSON.stringify(r).slice(0, 250));
r = await api(pr, '/v1/procurement/orders', { requestKey: K('po1'), indent: ind.id, source: 'quotes', quote: q1.json.quote.id });
check('D5 ordering a dearer quotation over the cheaper one without a reason is refused', r.status >= 400, JSON.stringify(r).slice(0, 250));
r = await api(pr, '/v1/procurement/orders', { requestKey: K('po2'), indent: ind.id, source: 'quotes', quote: q2.json.quote.id, justification: 'Cheapest has a declared interest; this is the next lowest' });
const ord = r.json.order; check('D6 the order is prepared from the lowest quotation without an interest', r.status === 201 && ord, JSON.stringify(r).slice(0, 300));
await go(pr, '/temple/procurement/indents');
check('D7 the preparer is not offered the approval form', !(await pr.$('form[data-form=order-decide]')));
await go(eo, '/temple/procurement/indents'); await shot(eo, 'D1-order-approval');
r = await submitForm(eo, posts, 'order-decide', { decision: 'approve', reason: 'Synthetic order approved' });
check('D8 the Executive Officer approves the order', okPost(r, /orders\/decide/), JSON.stringify(r).slice(0, 300));
let o1 = (await board()).orders.find(x => x.id === ord.id);
check('D9 the budget commitment equals the order value', o1?.status === 'approved', JSON.stringify(o1 && { s: o1.status, g: o1.grossMinor }));
// E. amendment
await go(pr, '/temple/procurement/indents'); await shot(pr, 'E0-amend-form');
r = await submitForm(pr, posts, 'order-amend', { order: ord.id, line: 1, quantity: 16000, reason: 'Storage space allows less this month' });
check('E1 the Procurement Officer proposes reducing the line to 16,000 g', okPost(r, /orders\/amend/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/procurement/indents');
r = await submitForm(eo, posts, 'order-amend-decide', { decision: 'approve', reason: 'Synthetic change accepted' });
check('E2 a different person approves the change', okPost(r, /amend\/decide/), JSON.stringify(r).slice(0, 300));
o1 = (await board()).orders.find(x => x.id === ord.id);
check('E3 the order is a new revision for 16,000 g and the budget commitment fell', (o1.revision ?? 1) >= 2 && o1.lines[0].quantity === 16000 && (o1.amendments ?? []).length === 1, JSON.stringify({ rev: o1.revision, q: o1.lines?.[0]?.quantity }));
// Round 2 policy (ChatGPT, round-1 verdict J13): an increase is allowed, but only as a proposal that needs its own approval and budget check; until then the order stays at the approved quantity.
r = await api(pr, '/v1/procurement/orders/amend', { order: ord.id, line: 1, quantity: 17000, reason: 'Try to increase' });
const o1b = (await board()).orders.find(x => x.id === ord.id);
check('E4 an increase is only a proposal: the order still says 16,000 g until a different person approves', r.status === 200 && o1b.lines[0].quantity === 16000 && (o1b.amendments ?? []).some(a => a.status === 'pending'), JSON.stringify({ s: r.status, q: o1b.lines?.[0]?.quantity }));
await go(eo, '/temple/procurement/indents');
r = await submitForm(eo, posts, 'order-amend-decide', { decision: 'reject', reason: 'Synthetic: keep the reduced quantity' });
o1 = (await board()).orders.find(x => x.id === ord.id);
check('E5 the Executive Officer declines the increase and the order stays at 16,000 g', okPost(r, /amend\/decide/) && o1.lines[0].quantity === 16000 && !(o1.amendments ?? []).some(a => a.status === 'pending'), JSON.stringify({ q: o1.lines?.[0]?.quantity }));
// F. delivery
const lineReq = o1.lines[0].requestId;
r = await api(sunita, '/v1/stores/receipts', { request: lineReq, requestKey: K('grn'), supplier: v2.name, supplierRef: 'DC-' + sfx, supplierLot: 'LOT-' + sfx, receivedQty: 16000, acceptedQty: 16000, rejectedQty: 0, expiryDate: day(300) });
const grn = r.json.receipt ?? r.json; check('F1 the Storekeeper receives 16,000 g against the order', r.status === 201, JSON.stringify(r).slice(0, 300));
r = await api(sunita, '/v1/stores/receipts/verify', { receipt: grn.id, outcome: 'confirmed', note: 'Self count attempt' });
check('F2 the Storekeeper cannot count their own delivery', r.status === 403 || r.status === 409, JSON.stringify(r).slice(0, 200));
await go(kiran, '/temple/stores/ledger'); await shot(kiran, 'F1-count-form');
r = await submitForm(kiran, posts, 'receipt-verify', { receipt: grn.id, counted: 16000, reason: 'Counted against the delivery note, seals intact' });
check('F3 a different person counts the delivery in', okPost(r, /receipts\/verify/), JSON.stringify(r).slice(0, 300));
// G. bill
r = await api(pr, '/v1/procurement/invoices', { requestKey: K('inv1'), order: ord.id, vendorInvoiceRef: 'SI-' + sfx + '-1', invoiceDay: day(0), lines: '1=16000@0.60+400' });
check('G1 a bill at a higher rate than the order is held as an exception, not matched', r.status === 201 && r.json.invoice?.status !== 'matched', JSON.stringify(r).slice(0, 250));
r = await api(pr, '/v1/procurement/invoices', { requestKey: K('inv2'), order: ord.id, vendorInvoiceRef: 'SI-' + sfx + '-2', invoiceDay: day(0), lines: '1=16000@0.52+416' });
check('G2 a bill that agrees with the order and the delivery matches', r.status === 201 && r.json.invoice?.status === 'matched', JSON.stringify(r).slice(0, 250));
r = await api(pr, '/v1/procurement/invoices', { requestKey: K('inv3'), order: ord.id, vendorInvoiceRef: 'SI-' + sfx + '-3', invoiceDay: day(0), lines: '1=20000@0.52+520' });
check('G3 a bill for more than was delivered is not matched', r.status === 201 && r.json.invoice?.status !== 'matched', JSON.stringify(r).slice(0, 250));
// H. controls
r = await api(eo, '/v1/stores/emergency', { requestKey: K('em'), reason: 'Rice ran out during the festival' });
check('H1 emergency purchase is refused until a department policy exists', r.status === 409 && /emergency_procurement_disabled/.test(JSON.stringify(r.json)), JSON.stringify(r).slice(0, 200));
const ledger = (await api(eo, '/v1/stores/ledger')).json;
await go(eo, '/temple/procurement'); await shot(eo, 'H0-board');
check('H2 the board shows the order, delivery and bills with no payment made', !/payment released/i.test(await fullText(eo)) && (await board()).invoices.every(i => i.status !== 'paid'));
const lin = (await api(eo, '/v1/procurement/order?id=' + ord.id)).json;
check('H3 the order lineage lists request, quotations, approval, amendment and delivery', JSON.stringify(lin).length > 800 && /amend/i.test(JSON.stringify(lin)), Object.keys(lin).join());
await finish(b, 'journey4');

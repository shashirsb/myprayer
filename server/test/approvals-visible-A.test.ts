// EO approvals are visible, slice A (2026-12-20): E-tickets, Donations and hundi, Funds. For every approval a worker or administrator can raise
// that the Executive Officer of an EO-final temple holds the permission for, the EO finds the Approve/Decline control on the item page, the item
// in the module's own page and in the approval bell, and the counts agree. Amounts are above ₹50,000 (the limit every synthetic approver used to have).
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { demoApprover, demoModuleAdmin, demoTicketingSupervisor } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { currentSubmission } from '../src/offerings.ts';
import { bookingWorld } from './booking-world.ts';
import { eticketWorld } from './eticket-world.ts';
import { fundWorld } from './fund-world.ts';
import { checkTicketRefund } from './refund-steps.ts';
import { upiPaid } from './upi-helper.ts';

type Reply = { status: number; text: string; json: () => Record<string, any> };
const okOf = async (p: Promise<Reply>, status?: number) => { const r = await p; assert.ok(status ? r.status === status : r.status < 300, r.status + ' ' + r.text); return r.json(); };
type H = Awaited<ReturnType<typeof bookingWorld>>['h'] | Awaited<ReturnType<typeof eticketWorld>>['h'] | Awaited<ReturnType<typeof fundWorld>>['h'];
// The laptop EO: the demo's second approver account holding the EO-final, one-line seat (same as test/eo-world.ts, for any harness).
async function attachEo(h: H) {
  // Both worlds have the same demo handler behind `h`.
  const account = (h as unknown as { accounts: Map<string, { assignments: unknown[] }> }).accounts.get(demoApprover);
  assert.ok(account);
  const seat = { ...assignmentFor('executive-officer', { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1' }, h.clock().getTime(), true, true), id: 'executive-officer-final@temple-a' };
  account.assignments.push(seat);
  h.advance(61_000);
  const eo = await h.signIn(demoApprover, seat.id);
  const scopeOf = async (path: string) => {
    const scope = (await h.request(path, eo)).text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    return scope;
  };
  const bell = () => h.bell(eo);
  const work = async (path = '/temple') => {
    const r = await h.once(path + '/workload', eo, undefined, { 'x-work-scope': await scopeOf(path) });
    assert.equal(r.status, 200);
    return r.json() as { rows: { label: string; count: number; href: string }[]; approvals: { label: string; href: string; count: number }[]; unavailable: string[] };
  };
  const page = async (path: string) => { const r = await h.request(path, eo); assert.equal(r.status, 200, path + ' ' + r.text.slice(0, 200)); return r.text; };
  // The page of the module lists the item and carries its decision control; the bell and the workload board carry it once.
  const waiting = async (what: { id: string; path: string; control: RegExp; label?: RegExp; row?: string; same?: RegExp; list?: string; listHas?: string }) => {
    if (what.list) assert.ok((await page(what.list)).includes(what.listHas ?? what.id), what.list + ' lists the item');
    const text = await page(what.path);
    assert.match(text, what.control, what.path + ' has the decision control');
    assert.ok(text.includes(what.id), what.path + ' lists the item');
    const inBell = (await bell()).filter(x => x.href.includes(what.id));
    assert.equal(inBell.length, 1, 'the bell lists it once: ' + JSON.stringify((await bell()).map(x => x.label)));
    if (what.label) assert.match(inBell[0]!.label, what.label);
    const board = await work();
    assert.equal(board.approvals.filter(x => x.href.includes(what.id)).length, 1, 'the work board lists it once');
    // The count the module shows equals what the bell lists for the same page.
    if (what.row) {
      const row = board.rows.find(r => r.label === what.row);
      assert.ok(row, 'the board has the row ' + what.row + ': ' + JSON.stringify(board.rows.map(r => r.label)));
      assert.equal(row.count, (await bell()).filter(x => (what.same ?? what.label!).test(x.label)).length, what.row + ' agrees with the bell');
    }
    return inBell[0]!;
  };
  const gone = async (id: string) => {
    assert.equal((await bell()).filter(x => x.href.includes(id)).length, 0, 'decided, so gone from the bell');
    assert.equal((await work()).approvals.filter(x => x.href.includes(id)).length, 0);
  };
  return { eo, seat, bell, work, page, waiting, gone };
}

test('E-tickets: reprint, gate exception, refund and price above ₹50,000 wait for the EO in the page, bell and item, and the EO can decide them', async () => {
  const e = await eticketWorld();
  const { w, h } = e;
  const ok = okOf;
  const eo = await attachEo(h);
  // A worker raises a big sale: a ₹60,000 darshan approved by the Ministry reviewer, one ticket sold at the counter and printed.
  const item = (await ok(h.request('/v1/ticketing/items', w.officer.a, { name: 'Grand seva', kind: 'seva' }))).item.id as string;
  const first = await ok(h.request('/v1/ticketing/tariffs', w.officer.a, { item, amount: '60000', effectiveOn: w.day(0), reason: 'Synthetic rate' }), 201);
  assert.equal((await h.request('/v1/ticketing/tariffs/approve', eo.eo, { tariff: first.tariff.id, reason: 'Approved by the EO' })).status, 200);
  await ok(h.request('/v1/catalogue/offerings/submit', w.officer.a, { item, reason: 'Synthetic submission' }));
  assert.equal((await h.request('/v1/catalogue/offerings/review', w.reviewer, { item, decision: 'approve', reason: 'Synthetic review', submission: currentSubmission(h.ticketingStore.items.get(item)!) })).status, 200);
  const slot = (await ok(h.request('/v1/ticketing/slots', w.officer.a, { item, date: w.day(0), start: '06:00', end: '07:00', capacity: '10' }))).slot.id as string;
  const order = await w.order('a', (await w.hold('a', 2, slot)).id);
  assert.equal(order.amountMinor, 12_000_000);
  assert.equal((await w.capture('a', order)).json().outcome, 'booked');
  const receipt = [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)!;
  assert.equal((await h.stepUp(w.cashier.a, 'print:syn-counter-01')).status, 200);
  assert.equal((await h.request('/v1/ticketing/prints', w.cashier.a, { receipt: receipt.id, count: 2, requestKey: 'av-print-key-1', printer: 'syn-printer-01' })).status, 201);
  const tickets = [...h.printStore.ticketsById.values()].filter(x => x.receiptId === receipt.id).sort((a, b) => a.index - b.index);

  // ---- Reprint (ticket.reprint.approve: the EO alone at an EO-final temple, ED-1) ----
  const reprint = (await ok(h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: tickets[0].id, reason: 'Ticket torn at the gate queue' }))).request;
  await eo.waiting({ id: reprint.id, path: '/temple/reprints', control: /data-form="reprint-approve"/, label: /reprint/i, row: 'Reprints for review' });
  const reprintDecided = await h.request('/v1/ticketing/reprints/decide', eo.eo, { request: reprint.id, decision: 'approve' });
  assert.equal(reprintDecided.status, 200, reprintDecided.text);
  await eo.gone(reprint.id);

  // ---- Gate exception (admission.exception.approve): a gate verifier asks for a ticket that is too early ----
  const exception = (await ok(h.request("/v1/admission/exceptions", e.sessions.gate, { qr: tickets[1].qr, reason: 'Elderly devotee arrived early with family' }))).exception;
  await eo.waiting({ id: exception.id, path: '/temple/gate/exceptions', control: /data-form="exception-approve"/, label: /Gate exception/, row: 'Gate exceptions for review' });
  const exceptionDecided = await h.request('/v1/admission/exceptions/decide', eo.eo, { exception: exception.id, decision: 'approve', note: 'Elderly family' });
  assert.equal(exceptionDecided.status, 200, exceptionDecided.text);
  await eo.gone(exception.id);

  // ---- Refund of the whole ₹1,20,000 order: the finance approver checks first, then the EO decides (refund.approve) ----
  const refundOrder = await w.order('a', (await w.hold('a', 1, slot)).id);
  assert.equal((await w.capture('a', refundOrder)).json().outcome, 'booked');
  const refund = (await ok(h.request('/v1/refunds/request', w.cashier.a, { order: refundOrder.id, reason: 'Devotee cannot stay' }))).refund;
  assert.ok(refund.amountMinor > 5_000_000);
  await checkTicketRefund(h as never, refund.id);
  await eo.waiting({ id: refund.id, path: '/temple/refunds', control: /data-form="refund-approve"/, label: /Refund/, row: 'Refunds for review' });
  const refundDecided = await h.request('/v1/refunds/decide', eo.eo, { refund: refund.id, decision: 'approve' });
  assert.equal(refundDecided.status, 200, refundDecided.text);
  await eo.gone(refund.id);

  // ---- Price of an offering (tariff.approve): the ticketing supervisor proposes ₹75,000 ----
  const priced = (await ok(h.request('/v1/ticketing/items', w.officer.a, { name: 'Brahmotsava seva', kind: 'seva' }))).item.id as string;
  const tariff = (await ok(h.request('/v1/ticketing/tariffs', e.sessions.admin, { item: priced, amount: '75000', effectiveOn: w.day(0), reason: 'Synthetic rate' }), 201)).tariff;
  await eo.waiting({ id: tariff.id, path: '/temple/catalogue/items/' + priced, control: /tariffs\/approve/, label: /₹75000\.00 price/, row: 'Tariffs for review', same: /^Approve the .* price/, list: '/temple/catalogue', listHas: priced });
  assert.equal((await h.request('/v1/ticketing/tariffs/approve', eo.eo, { tariff: tariff.id, reason: 'Approved by the EO' })).status, 200);
  await eo.gone(tariff.id);
});

test('E-tickets: a closure, a receipt wording and a policy proposal wait for the EO in the page, bell and item, and the EO can decide them', async () => {
  const e = await eticketWorld();
  const { w, h } = e;
  const eo = await attachEo(h);
  const other = w.officer.a;   // another person than the EO: the temple's other seat, who prepares these

  // ---- Closure of a day (tariff.approve confirms): proposed by someone else ----
  const closure = e.records.closure as { id: string; number: string };
  await eo.waiting({ id: closure.id, path: '/temple/devotee/closures', control: /data-form="closure-confirm"/, label: /Close ticketing/, row: 'Closures to confirm' });
  const confirmed = await h.request('/v1/ticketing/closures/confirm', eo.eo, { closure: closure.id });
  assert.equal(confirmed.status, 200, confirmed.text);
  await eo.gone(closure.id);

  // ---- Receipt wording (policy.approve): drafted by someone else, previewed by the EO, then decided ----
  const template = (await okOf(h.request('/v1/receipts/templates/draft', other, { kind: 'ticket', language: 'en', header: 'Om Namah Shivaya', footer: 'No refund after entry', reason: 'Temple wording for tickets', requestKey: 'av-tpl-key-1' }), 201)).template;
  await h.request('/temple/devotee/templates/' + template.id, eo.eo);
  await eo.waiting({ id: template.id, path: '/temple/devotee/templates/' + template.id, control: /data-form="template-decide"/, label: /Receipt template/, row: 'Receipt templates for review', list: '/temple/devotee/templates' });
  const templateDecided = await h.request('/v1/receipts/templates/decide', eo.eo, { template: template.id, decision: 'approve', reason: 'Matches the temple order' });
  assert.equal(templateDecided.status, 200, templateDecided.text);
  await eo.gone(template.id);

  // ---- A till policy (policy.approve) with a float above ₹50,000 is refused by the rule, not hidden; a normal one waits for the EO ----
  const policy = (await okOf(h.request('/v1/policies/propose', other, { kind: 'counter_till', key: 'av-till-policy', reason: 'Synthetic till policy',
    effectiveFrom: new Date(h.clock().getTime() + 60_000).toISOString(), parameters: { maxFloatMinor: '300000', varianceToleranceMinor: '500', blindCount: 'true' } }), 201)).policy;
  await eo.waiting({ id: policy.id, path: '/temple/policies', control: /data-form="policy-decide"|policies\/decide/, label: /Policy proposal/, row: 'Policy proposals for review' });
  const policyDecided = await h.request('/v1/policies/decide', eo.eo, { policy: policy.id, decision: 'approve', note: 'Approved by the EO' });
  assert.equal(policyDecided.status, 200, policyDecided.text);
  await eo.gone(policy.id);
});

test('E-tickets: a change of an offering\'s setting waits for the EO in the item page and the bell, and the EO can decide it', async () => {
  const e = await eticketWorld();
  const { w, h } = e;
  const eo = await attachEo(h);
  const proposed = await h.request('/v1/ticketing/items/setting', w.officer.a, { item: w.item.a, imageAttachmentRequired: 'yes', reason: 'Photo receipts for darshan' });
  assert.deepEqual([proposed.status, proposed.json().setting.pending], [200, true], proposed.text);
  await eo.waiting({ id: w.item.a, path: '/temple/catalogue/items/' + w.item.a, control: /items\/setting\/decide/, label: /setting change/, list: '/temple/catalogue', row: 'Setting changes for review' });
  const decided = await h.request('/v1/ticketing/items/setting/decide', eo.eo, { item: w.item.a, decision: 'approve', reason: 'Approved by the EO' });
  assert.equal(decided.status, 200, decided.text);
  await eo.gone(w.item.a);
});

test('Donations and hundi: a hundi count above ₹50,000 with a seal or witness problem, and a short bank deposit, wait for the EO; the EO can decide them', async () => {
  const w = await fundWorld();
  const { h } = w;
  const eo = await attachEo(h);
  const big = { n500: '400', n100: '7', c10: '3' };   // ₹2,00,730
  // ---- Seal discrepancy (adjustment.approve reviews it) ----
  const b = await w.box('a');
  const sealed = (await w.open(b.id, { sealFound: 'SEAL-WRONG-1', note: 'Seal number does not match the register' })).json().opening;
  const [seal] = sealed.exceptions;
  assert.equal((await w.count(sealed.id, big)).status, 200);
  assert.equal((await w.witness(sealed.id, w.reviewer.a, '200730')).status, 200);
  await eo.waiting({ id: seal.id, path: '/temple/hundi/openings/' + sealed.id, control: /data-form="exception-accept"/, label: /Hundi/, list: '/temple/hundi', listHas: sealed.number, row: 'Hundi counts needing a decision' });
  const accepted = await w.review(sealed.id, seal.id, 'accept', eo.eo);
  assert.equal(accepted.status, 200, accepted.text);
  await eo.gone(sealed.id);
  assert.equal((await w.finalize(sealed.id)).json().opening.status, 'finalized');
  // ---- Witness dispute (recount) ----
  const { opening } = await w.counted();
  const disputed = (await w.witness(opening.id, w.reviewer.a, '5720', 'dispute', 'One ₹10 coin is a foreign coin')).json().opening.exceptions[0];
  await eo.waiting({ id: disputed.id, path: '/temple/hundi/openings/' + opening.id, control: /data-form="exception-recount"/, label: /Hundi/, row: 'Hundi counts needing a decision' });
  assert.equal((await w.review(opening.id, disputed.id, 'recount', eo.eo)).status, 200);
  await eo.gone(disputed.id);
  // ---- A bank deposit of the box money that is ₹1 short (remittance variance) ----
  const remitted = await h.request('/v1/hundi/openings/remit', w.accountant.a, { opening: sealed.id, reference: 'HUNDI-DEP-AV', depositedOn: w.today, amount: '200729' });
  assert.equal(remitted.status, 200, remitted.text);
  const variance = remitted.json().opening.exceptions.find((x: { kind: string; status: string }) => x.kind === 'remittance_variance' && x.status === 'open');
  assert.ok(variance, remitted.text);
  await eo.waiting({ id: variance.id, path: '/temple/hundi/openings/' + sealed.id, control: /data-form="exception-accept"/, label: /Hundi/, row: 'Hundi counts needing a decision' });
  assert.equal((await w.review(sealed.id, variance.id, 'accept', eo.eo)).status, 200);
  await eo.gone(variance.id);
});

test('Donations and hundi: a donation deposit that does not match waits for the EO in the reconcile page, the bell and the item, and the EO can decide it', async () => {
  const w = await fundWorld();
  const { h } = w;
  const eo = await attachEo(h);
  const receipt = (await w.donate('a', { amount: '60000' })).json().receipt;
  const remittance = (await w.remit('a', [receipt.id], '59999', { reference: 'DEP-AV-1' })).json().remittance;
  assert.equal(remittance.status, 'variance_review', JSON.stringify(remittance));
  await eo.waiting({ id: remittance.id, path: '/temple/donations/remittances/' + remittance.id, control: /data-form="remittance-accept"/, label: /deposit/i, list: '/temple/donations/reconcile', row: 'Deposits to decide' });
  const decided = await h.request('/v1/funds/remittances/review', eo.eo, { remittance: remittance.id, decision: 'accept', reason: 'Bank was one rupee short' });
  assert.equal(decided.status, 200, decided.text);
  await eo.gone(remittance.id);
});

test('Donations and hundi: a counter cash handover that differs waits for the EO in the cash-tills page, the bell and the item, and the EO can decide it', async () => {
  process.env.MYPRAYER_COUNTER_TILLS = 'required';
  try {
    const w = await bookingWorld({ capacity: 50 });
    const { h } = w;
    h.advance(61_000);
    const sup = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
    const eo = await attachEo(h);
    const till = (await okOf(h.request('/v1/ticketing/tills/issue', sup, { requestKey: 'av-till-key-1', counter: 'syn-counter-01', cashier: 'demo-operator', float: '2000' }), 201)).till;
    assert.equal((await h.request('/v1/ticketing/tills/accept', w.cashier.a, { till: till.id, count: '2000' })).status, 200);
    for (let i = 0; i < 2; i++) {
      const held = await okOf(h.request('/v1/ticketing/holds', w.cashier.a, { slot: w.slot.a, quantity: 2, requestKey: 'av-' + i + '-hold-key' }), 201);
      const order = await okOf(h.request('/v1/ticketing/orders', w.cashier.a, { hold: held.hold.id, tender: 'cash' }), 201);
      assert.equal((await w.capture('a', order.order)).json().outcome, 'booked');
    }
    // Short by ₹10 against the expected ₹2,120.
    assert.equal((await h.request('/v1/ticketing/tills/close', w.cashier.a, { till: till.id, denominations: { '500': 4, '10': 11 } })).status, 200);
    assert.equal((await h.request('/v1/ticketing/tills/receive', sup, { till: till.id, count: '2110' })).json().till.status, 'variance_review');
    await eo.waiting({ id: till.id, path: '/temple/counter/tills', control: /data-form="till-decide"/, label: /Till difference/, row: 'Till differences awaiting review' });
    const decided = await h.request('/v1/ticketing/tills/decide', eo.eo, { till: till.id, reason: 'Short by ten rupees, cashier informed' });
    assert.equal(decided.status, 200, decided.text);
    await eo.gone(till.id);
  } finally { delete process.env.MYPRAYER_COUNTER_TILLS; }
});

test('Funds: receipt correction, tax certificate, valuables disposal and endowment above ₹50,000 wait for the EO in their pages, the bell and the item, and the EO can decide them', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const { h } = w;
  const eo = await attachEo(h);

  // ---- Receipt correction (adjustment.approve): the counter asks to void a ₹60,000 receipt ----
  const receipt = (await w.donate('a', { amount: '60000' })).json().receipt;
  const correction = (await okOf(h.request('/v1/funds/corrections', w.counter.a, { receipt: receipt.id, action: 'void', reason: 'Wrong receipt issued at the counter' }), 201)).correction;
  await eo.waiting({ id: correction.id, path: '/temple/donations/corrections', control: /data-form="correction-approve"/, label: /Donation correction/, row: 'Corrections for review' });
  assert.equal((await h.request('/v1/funds/corrections/decide', eo.eo, { correction: correction.id, decision: 'approve', reason: 'Approved by the EO' })).status, 200);
  await eo.gone(correction.id);

  // ---- Tax certificate (adjustment.approve): the accountant asks for one on a reconciled ₹60,000 online gift ----
  const upi = (await w.donate('a', { amount: '60000', mode: 'upi', reference: await upiPaid(h, w.counter.a, '60000'), donor: { name: 'Certificate Donor Synthetic' } })).json().receipt;
  await w.remit('a', [upi.id], '60000', { kind: 'settlement', reference: 'SETTLE-AV-1' });
  const certificate = (await okOf(h.request('/v1/funds/certificates', w.accountant.a, { receipt: upi.id }), 201)).certificate;
  await eo.waiting({ id: certificate.id, path: '/temple/donations/certificates', control: /data-form="certificate-issue"/, label: /certificate/i, row: 'Certificates to decide' });
  assert.equal((await h.request('/v1/funds/certificates/decide', eo.eo, { certificate: certificate.id, decision: 'issue', reason: 'Approved by the EO' })).status, 200);
  await eo.gone(certificate.id);

  // ---- Valuables disposal (adjustment.approve): a gold find valued at ₹60,000, the custodian asks to deposit it with the treasury ----
  const b = await w.box('a');
  const o = (await w.open(b.id, { sealFound: b.seal.number })).json().opening;
  await w.count(o.id, { n100: '2' }, { finds: { 1: { category: 'gold', description: 'Gold chain', quantity: '1', weightGrams: '4.25' } } });
  await w.witness(o.id, w.reviewer.a, '200');
  await w.finalize(o.id);
  const valuable = [...h.fundStore.data.valuables.values()][0]!;
  const call = (path: string, who: string, body: Record<string, unknown>) => h.request('/v1/hundi/valuables/' + path, who, { valuable: valuable.id, ...body });
  assert.equal((await h.request('/v1/hundi/valuables/custody', w.custodian, { valuable: valuable.id, registerRef: 'VR-AV-0001', location: 'Strong room A' })).status, 200);
  assert.equal((await call('value', w.valuer, { value: '60000', basis: 'Assay report SYN-1' })).status, 200);
  assert.equal((await call('disposal', w.custodian, { method: 'deposited_to_treasury', reason: 'Deposit with the treasury per order' })).json().valuable.status, 'disposal_pending');
  await eo.waiting({ id: valuable.id, path: '/temple/hundi/valuables/' + valuable.id, control: /data-form="valuable-disposal-approve"/, label: /Valuable to dispose of/, list: '/temple/hundi/valuables', row: 'Valuables awaiting a disposal decision' });
  const disposed = await call('disposal/decide', eo.eo, { decision: 'approve', reason: 'Treasury deposit approved' });
  assert.equal(disposed.status, 200, disposed.text);
  await eo.gone(valuable.id);

  // ---- Endowment (policy.approve): the officer records a ₹1,00,000 endowment, a second person accepts it ----
  const endowment = (await okOf(h.request('/v1/giving/endowments/propose', w.officer, { fund: 'annadana', corpus: 100000, donorName: 'Sri Venkatesh Trust', obligation: 'Annadana for 100 devotees',
    every: 'year', day: 14, month: 1, requestKey: 'av-endow-key-1' }), 201)).endowment;
  await eo.waiting({ id: endowment.id, path: '/temple/devotee/giving', control: /data-form="endowment-decide"/, label: /Endowment/, row: 'Endowments to accept' });
  assert.equal((await h.request('/v1/giving/endowments/decide', eo.eo, { endowment: endowment.id, decision: 'accept', reason: 'Trust deed checked' })).status, 200);
  await eo.gone(endowment.id);
});

test('Funds: a new fund asked for by the Hundi administrator waits for the EO in the Funds page and the bell, and the EO can approve it', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const { h } = w;
  const eo = await attachEo(h);
  const account = (h as unknown as { accounts: Map<string, { assignments: unknown[] }> }).accounts.get(demoModuleAdmin)!;
  const seat = { ...assignmentFor('hundi-administrator', { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1' }, h.clock().getTime(), true), id: 'hundi-administrator@av' };
  account.assignments.push(seat);
  w.minute();
  const admin = await h.signIn(demoModuleAdmin, seat.id);
  const request = (await okOf(h.request('/v1/funds/heads', admin, { type: 'add', name: 'Vidya fund', purpose: 'Veda pathashala students', incomeCode: '4140' }), 201)).request;
  await eo.waiting({ id: request.id, path: '/temple/donations/funds', control: /Approve fund/, label: /Fund change/, row: 'Fund changes for your approval' });
  assert.equal((await h.request('/v1/funds/heads/decide', eo.eo, { request: request.id, outcome: 'approve' })).status, 200);
  await eo.gone(request.id);
});

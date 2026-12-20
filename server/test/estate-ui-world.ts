// The Property and leases world shared by the role contract (test/estate-ui-contract.test.ts) and the local screen preview: a test temple with one
// record in every state a property, lease, rent demand, receipt, deposit, renewal, closure, revision, charge, notice, encroachment, auction,
// bank statement or export screen can show, and a signed-in session for every role that opens those pages. Synthetic data only.
// Clock (test/hospitality-world.ts): 2027-01-10 10:00 IST.
import { demoAssetCustodian, demoContractor, demoGrantApprover, demoLogin, demoSanitationAccountant } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { upiPaid } from './upi-helper.ts';

export type Names = Map<string, string>;

export async function estateUiWorld() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], estate: ['a', 'b'] } });
  const { h, ok } = w;
  w.minute();
  const clerk = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');                  // the estate clerk
  const clerkB = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-b');
  const administrator = w.rateApprover.a;                                                         // appointed administrator: approves leases
  const administratorB = w.rateApprover.b;
  const selfClerk = await h.signIn(demoLogin, 'asset-custodian@temple-a');                       // the officer's own login as estate clerk
  const selfAdministrator = w.selfRateApprover;                                                   // the same person as the officer, as administrator
  const accountant = await h.signIn(demoLogin, 'accountant@temple-a');
  w.minute();
  const accountant2 = await h.signIn(demoSanitationAccountant, 'accountant@temple-a');
  const accountantB = await h.signIn(demoLogin, 'accountant@temple-b');
  const contractor = await h.signIn(demoContractor, 'works-contractor@temple-a');
  w.minute();
  const ministryReviewer = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
  const names: Names = new Map();
  const n = (id: string, label: string) => { names.set(id, '{' + label + '}'); return id; };
  const post = (path: string, who: string, body: Record<string, unknown>) => h.request(path, who, { requestKey: w.next('k'), ...body });
  let ref = 0;
  const property = async (label: string, fields: Record<string, unknown> = {}, who = clerk) => {
    const p = (await ok(h.request('/v1/estate/properties', who, { requestKey: w.next('prp'), reference: 'SYN-LC-' + (++ref), name: 'Shop No. ' + ref + ', car street', kind: 'shop',
      location: 'Car street, south side', ...fields }))).property;
    n(p.id, 'property ' + label); return p;
  };
  const lease = async (label: string, fields: Record<string, unknown> = {}, decide: 'approve' | 'reject' | null = 'approve', prop?: { id: string }) => {
    const p = prop ?? await property(label);
    const l = (await ok(h.request('/v1/estate/leases', clerk, { property: p.id, requestKey: w.next('lse'), lesseeName: 'Synthetic Flower Stores', lesseeKind: 'organisation',
      purpose: 'Flower shop', rent: '4500', startMonth: '2026-11', termMonths: '12', dueDay: '5', ...fields }))).lease;
    if (decide) await ok(h.request('/v1/estate/leases/decide', administrator, { lease: l.id, decision: decide, reason: decide === 'approve' ? 'Approved under the synthetic instrument' : 'Rent below the temple rate' }), 200);
    n(l.id, 'lease ' + label); return { p, l };
  };
  const demand = async (label: string, lease: string, period: string) => { const d = (await ok(post('/v1/estate/demands', clerk, { lease, period }))).demand; n(d.id, 'demand ' + label); return d; };
  const receive = async (label: string, demandId: string, amount: string, fields: Record<string, unknown> = {}) => {
    const r = (await ok(post('/v1/estate/receipts', accountant, { demand: demandId, amount, mode: 'cash', ...fields }))).receipt; n(r.id, 'receipt ' + label); return r;
  };

  // ---- Properties and leases in every state. ----
  const empty = await property('empty', { name: 'Paddy field behind the tank', kind: 'agricultural-land', location: 'Survey 9, east of the tank', areaSqm: '4000' });
  const proposed = await lease('proposed', { lesseeName: 'Synthetic Tea Stall', lesseeKind: 'individual', lesseePhone: '9000011111' }, null);
  const rejected = await lease('rejected', { lesseeName: 'Synthetic Bangle Shop' }, 'reject');
  const own = await lease('own proposal', { lesseeName: 'Synthetic Sweet Stall' }, null);                  // proposed by the clerk; the officer's own login is checked separately

  // The main active lease: November paid, December part paid, January outstanding; deed, deposit, notice and revision.
  const main = await lease('main', { startMonth: '2026-01', termMonths: '24', lesseePhone: '9000022222' });
  const dOld = await demand('october paid', main.l.id, '2026-10');
  const rOld = await receive('october', dOld.id, '4500');
  const dNov = await demand('november part paid', main.l.id, '2026-11'); const upiRef = await upiPaid(h, accountant, '2000'); const rPart = await receive('november part', dNov.id, '2000', { mode: 'upi', reference: upiRef, receivedOn: '2027-01-04' });
  const dDec = await demand('december overdue', main.l.id, '2026-12');
  const dJan = await demand('january due', main.l.id, '2027-01');
  const fee = (await ok(post('/v1/estate/charges/late-fee', clerk, { demand: dDec.id }))).charge; n(fee.id, 'late fee');
  const tax = (await ok(post('/v1/estate/charges/tax', clerk, { demand: dJan.id }))).charge; n(tax.id, 'tax');
  const deed = (await ok(post('/v1/estate/deeds', clerk, { lease: main.l.id, deedNumber: 'SYN-DEED-1', executedOn: '2026-01-02', registrationOffice: 'Synthetic sub-registrar', registrationNumber: 'SYN-REG-77', stampDuty: '2700', documentHash: 'a'.repeat(64) }))).deed; n(deed.id, 'deed');
  const depositWaiting = (await ok(post('/v1/estate/deposits', clerk, { lease: main.l.id }))).deposit; n(depositWaiting.id, 'deposit asked');
  const notice = (await ok(post('/v1/estate/notices', clerk, { kind: 'arrears', lease: main.l.id }))).notice; n(notice.id, 'notice');
  await ok(post('/v1/estate/notices/delivery', clerk, { notice: notice.id, step: 'dispatch', mode: 'registered-post', reference: 'SYN-RPAD-0001' }));
  const revision = (await ok(post('/v1/estate/revisions', clerk, { lease: main.l.id, fromMonth: '2027-02', rent: '4900', reason: 'Market revision of 8 %' }))).record; n(revision.id, 'revision proposed');
  // Rent printed (original then duplicate) and a bank statement, an export.
  const printed = (await ok(h.request('/v1/estate/receipts/print', accountant, { receipt: rPart.id, requestKey: w.next('prt') }))).print;
  await ok(post('/v1/estate/receipts/print', accountant, { receipt: rPart.id, reason: 'Lessee lost the original' }));
  const lines = [{ date: '2027-01-05', amount: '2000', reference: upiRef, narration: 'UPI lessee' }, { date: '2027-01-06', amount: '300', reference: 'SYN-UNKNOWN-1', narration: 'Unidentified credit' }];
  const statement = (await ok(post('/v1/estate/bank/statements', accountant, { statementRef: 'SYN-STMT-JAN', lines }))).statement; n(statement.id, 'statement');
  const exported = await h.request('/v1/estate/exports', accountant, { requestKey: w.next('exp') });

  // A lease with its deposit held, deed missing, a renewal proposed, and a closure proposed.
  const renewing = await lease('renewal proposed', { startMonth: '2026-02', termMonths: '12', lesseeName: 'Synthetic Bookstall' });
  const renewal = (await ok(post('/v1/estate/renewals', clerk, { lease: renewing.l.id, months: '12', rent: '4860', reason: 'Renewal for another year at 8 %' }))).record; n(renewal.id, 'renewal proposed');
  const dep = (await ok(post('/v1/estate/deposits', clerk, { lease: renewing.l.id }))).deposit; n(dep.id, 'deposit held');
  await ok(post('/v1/estate/deposits/receive', accountant, { deposit: dep.id, mode: 'bank-transfer', reference: 'SYN-NEFT-DEP-1' }));
  const closing = await lease('closure proposed', { lesseeName: 'Synthetic Photo Studio' });
  const closure = (await ok(post('/v1/estate/closures', selfClerk, { lease: closing.l.id, kind: 'surrender', lastMonth: '2027-01', reason: 'Lessee surrenders the shop' }))).closure; n(closure.id, 'closure proposed');
  const closed = await lease('closed', { lesseeName: 'Synthetic Cycle Stand', startMonth: '2026-10', termMonths: '6' });
  const closedRec = (await ok(post('/v1/estate/closures', selfClerk, { lease: closed.l.id, kind: 'surrender', lastMonth: '2027-01', reason: 'Cycle stand moved' }))).closure; n(closedRec.id, 'closure approved');
  await ok(h.request('/v1/estate/closures/decide', administrator, { closure: closedRec.id, decision: 'approve', reason: 'Surrender accepted' }), 200);

  // Auctions: open, closed with a winner, failed.
  const auctionProp = await property('auction open', { name: 'Pooja articles shop', location: 'Temple entrance' });
  const auction = (await ok(post('/v1/estate/auctions', clerk, { property: auctionProp.id, reserveRent: '5000', startMonth: '2027-02', termMonths: '11', closesOn: '2027-01-20', purpose: 'Pooja articles shop' }))).record; n(auction.id, 'auction open');
  await ok(post('/v1/estate/auctions/bids', clerk, { auction: auction.id, bidderName: 'Synthetic Bidder One', amount: '5200', bidderPhone: '9000033333' }));
  const wonProp = await property('auction won', { name: 'Coconut stall' });
  const won = (await ok(post('/v1/estate/auctions', clerk, { property: wonProp.id, reserveRent: '3000', startMonth: '2027-02', termMonths: '11', closesOn: '2027-01-20', purpose: 'Coconut stall' }))).record; n(won.id, 'auction won');
  await ok(post('/v1/estate/auctions/bids', clerk, { auction: won.id, bidderName: 'Synthetic Bidder Two', amount: '3300' }));
  await ok(post('/v1/estate/auctions/bids', clerk, { auction: won.id, bidderName: 'Synthetic Bidder Three', amount: '3600' }));
  await ok(h.request('/v1/estate/auctions/close', administrator, { auction: won.id, decision: 'close', reason: 'Highest bid accepted' }), 200);
  const failedProp = await property('auction failed', { name: 'Flower stall by the gate' });
  const failedAuction = (await ok(post('/v1/estate/auctions', clerk, { property: failedProp.id, reserveRent: '3000', startMonth: '2027-02', termMonths: '11', closesOn: '2027-01-20', purpose: 'Flower stall' }))).record; n(failedAuction.id, 'auction failed');
  await ok(post('/v1/estate/auctions/bids', clerk, { auction: failedAuction.id, bidderName: 'Synthetic Lone Bidder', amount: '3100' }));
  await ok(h.request('/v1/estate/auctions/close', administrator, { auction: failedAuction.id, decision: 'close', reason: 'Closing day reached' }), 200);

  // Encroachment with a notice.
  const enc = (await ok(post('/v1/estate/encroachments', clerk, { property: empty.id, location: 'North compound wall', description: 'A tea stall built against the north wall', extentSqm: '6', photoHash: 'b'.repeat(64) }))).encroachment; n(enc.id, 'encroachment');
  const encNotice = (await ok(post('/v1/estate/notices', clerk, { kind: 'encroachment', encroachment: enc.id }))).notice; n(encNotice.id, 'encroachment notice');

  // ---- The roles a live temple runs on (EO-final, like the laptop temple), and the people with no estate work. ----
  w.minute();
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true, true), id: role + '@final' }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  const finalOfficer = await h.signIn(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));
  w.minute();
  const sessions: Record<string, string> = {
    administrator, officer: w.officer.a, finalOfficer, clerk, clerkB, selfClerk, selfAdministrator, administratorB, accountant, accountant2, accountantB,
    contractor, auditor: w.auditor, cashier: w.cashier, gate: w.gate, reporter: w.kitchen, worker: w.desk.a, supervisor: w.supervisor,
    operator: w.operator, approver: w.approver, ministryFinance: w.ministryFinance, ministryReviewer,
  };
  const records = { empty, proposed, rejected, own, main, dOld, dNov, dDec, dJan, rOld, rPart, fee, tax, deed, depositWaiting, dep, notice, revision, renewing, renewal, closing, closure, closed,
    closedRec, auctionProp, auction, won, wonProp, failedAuction, enc, encNotice, statement, printed, exported: exported.status === 201 || exported.status === 200 };
  return { w, h, names, sessions, records, post, temple: w.temple('a'), code: w.code('a') };
}

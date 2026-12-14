// SH-01 (pre-GCP batch 11): shared bank-statement reconciliation across the module journals. A real estate UPI rent receipt and synthetic
// fixture entries in the hospitality, procurement, amenity and institutional journals are matched to a synthetic statement: reference matches,
// a duplicate bank transaction, an amount difference, an amount-and-date suggestion, a late settlement matched on a second pass, a reversed pair
// left out, a movement missing in the bank; reviews by another person; temple isolation and evidence. Clock 2027-01-10 10:00 IST.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { bankDefaults, bankFamily } from '../src/bank-settlement-policy.ts';
import type { HospitalityJournalEntry } from '../src/hospitality-store.ts';
import { lifecycleWorld } from './estate-world.ts';
import { upiPaid } from './upi-helper.ts';

type J = 'journal' | 'amenityJournal' | 'procJournal' | 'instJournal';
async function world() {
  const x = await lifecycleWorld();
  const { w, h } = x;
  const book = async (kind: J, day: string, bank: [string, number], refs: Record<string, string>, memo: string, extra: Partial<HospitalityJournalEntry> = {}, institution = 'syn-temple-a') => {
    const [code, signed] = bank;
    const e: HospitalityJournalEntry = { id: randomUUID(), institution, jurisdiction: institution === 'syn-temple-a' ? 'syn-dist-1' : 'syn-dist-2', sourceKey: 'synthetic:' + randomUUID(), kind: 'synthetic_fixture', module: 'shared',
      businessDay: day, postedAt: day + 'T05:00:00.000Z', postedBy: 'system:test', lines: [{ account: code, name: 'Bank (fixture)', debitMinor: Math.max(signed, 0), creditMinor: Math.max(-signed, 0) },
        { account: '9999-DEMO', name: 'Contra (fixture)', debitMinor: Math.max(-signed, 0), creditMinor: Math.max(signed, 0) }], totalMinor: Math.abs(signed), refs, memo, mapVersion: 'test', synthetic: true, ...extra };
    await h.hospitalityStore.transact(async tx => { await tx.insert(kind, e); });
    return e;
  };
  const bank = (path: string, who: string, body: Record<string, unknown> = {}) => h.request('/v1/bank/' + path, who, body);
  const lines = async (statement: string) => (await h.hospitalityStore.find('bankLines', { statementId: statement })).sort((a, b) => a.n - b.n);
  return { ...x, book, bank, lines };
}

test('SH-01: one statement is matched across module journals; duplicates, differences, suggestions and late settlements are handled; another person reviews', async () => {
  const x = await world();
  const { w, h } = x;
  // Real money: a UPI rent receipt in the estate journal.
  const { l } = await x.lease({ startMonth: '2027-01', termMonths: '6' });
  const d = await x.demand(l.id, '2027-01');
  const receipt = (await w.ok(x.post('/v1/estate/receipts', x.accountant, { demand: d.id, amount: '4500', mode: 'upi', reference: await upiPaid(x.h, x.accountant, '4500'), receivedOn: w.today }))).receipt;
  // Synthetic fixture movements in other journals.
  const deposit = await x.book('journal', '2027-01-08', ['HSP-1200', 120_000], { reference: 'DEP-001' }, 'Bank deposit DEP-001');
  const supplier = await x.book('procJournal', '2027-01-09', ['1110-DEMO', -50_000], { reference: 'NEFT-PO-7' }, 'Supplier payment');
  const amenity = await x.book('amenityJournal', '2027-01-09', ['1110-DEMO', 30_000], { batch: 'AMN-55' }, 'Amenity fees settled');
  const original = await x.book('instJournal', '2027-01-07', ['1110-DEMO', 20_000], { reference: 'INST-9' }, 'Mantapa advance');
  await x.book('instJournal', '2027-01-08', ['1110-DEMO', -20_000], { reference: 'INST-9' }, 'Reversal', { kind: 'reversal', sourceKey: 'reversal|' + original.sourceKey });
  const stale = await x.book('journal', '2027-01-02', ['HSP-1200', 99_900], { reference: 'DEP-OLD' }, 'Bank deposit DEP-OLD');
  await x.book('journal', '2027-01-08', ['HSP-1200', 120_000], { reference: 'DEP-001' }, 'Temple B deposit', {}, 'syn-temple-b');

  const csv = ['date,dir,amount,reference,txn,narration', '2027-01-08,CR,1200,DEP-001,TXN-1,CASH DEPOSIT', '2027-01-08,CR,1200,DEP-001,TXN-1,CASH DEPOSIT (repeated)',
    `2027-01-10,CR,4500,${receipt.number},TXN-2,UPI RENT`, '2027-01-09,DR,499,NEFT-PO-7,TXN-3,NEFT', '2027-01-10,CR,300,BANKNARR-9,TXN-4,BY CLG', '2027-01-10,CR,777,LATE-SET-1,TXN-5,PG SETTLEMENT'].join('\n');
  const body = { requestKey: w.next('bst'), statementRef: 'SYN-STMT-2027-01-A', lines: csv };
  // Validation and RBAC: the estate clerk does not reconcile the bank; a bad line is refused with its number.
  assert.equal((await x.bank('statements', x.clerk.a, body)).status, 403);
  const bad = await x.bank('statements', x.accountant, { ...body, requestKey: w.next('bst'), lines: '2027-01-11,CR,1,X-1' });
  assert.equal(bad.json().error, 'invalid_line'); assert.equal(bad.status, 400);
  const imported = await w.ok(x.bank('statements', x.accountant, body), 201);
  assert.match(imported.statement.number, /\/BST\/000001$/);
  assert.equal(imported.statement.creditsMinor, 120_000 * 2 + 450_000 + 30_000 + 77_700); assert.equal(imported.statement.debitsMinor, 49_900);
  const st = imported.statement.id;
  assert.deepEqual((await x.lines(st)).map(y => y.n + ':' + y.status), ['1:matched', '2:duplicate', '3:matched', '4:amount_mismatch', '5:suggested', '6:unmatched']);
  const [l1, l2, l3, l4, l5, l6] = await x.lines(st);
  assert.equal(l1.match!.entryId, deposit.id); assert.equal(l3.match!.journal, 'estateJournal'); assert.equal(l4.candidate!.entryId, supplier.id);
  assert.equal(l5.match!.entryId, amenity.id); assert.equal(l5.match!.how, 'amount_date');
  // Replay and re-import.
  assert.equal((await w.ok(x.bank('statements', x.accountant, body), 200)).replayed, true);
  assert.equal((await x.bank('statements', x.accountant, { ...body, requestKey: w.next('bst') })).json().error, 'statement_already_imported');

  // Reviews: never the importer; another accountant confirms, excludes and matches by hand.
  const self = await x.bank('lines/review', x.accountant, { line: l5.id, action: 'confirm', reason: 'Clearing narration' });
  assert.equal(self.status, 403); assert.equal(self.json().error, 'self_review_refused');
  assert.equal((await x.bank('lines/review', x.accountantB, { line: l5.id, action: 'confirm', reason: 'Clearing narration' })).status, 403, 'temple B cannot review temple A lines');
  assert.equal((await x.bank('lines/review', x.accountant2, { line: l5.id, action: 'confirm' })).json().error, 'reason_required');
  assert.equal((await w.ok(x.bank('lines/review', x.accountant2, { line: l5.id, action: 'confirm', reason: 'BY CLG is the amenity settlement batch AMN-55' }), 200)).line.status, 'matched');
  assert.equal((await w.ok(x.bank('lines/review', x.accountant2, { line: l2.id, action: 'exclude', reason: 'Same bank transaction sent twice in the file' }), 200)).line.status, 'excluded');
  assert.equal((await x.bank('lines/review', x.accountant2, { line: l1.id, action: 'exclude', reason: 'Not allowed on a matched line' })).json().error, 'invalid_line_state');
  // A movement already matched cannot be matched again by hand.
  assert.equal((await x.bank('lines/review', x.accountant2, { line: l4.id, action: 'match', target: 'journal:' + deposit.id, reason: 'Wrong target' })).status, 409);
  const fixed = await w.ok(x.bank('lines/review', x.accountant2, { line: l4.id, action: 'match', target: 'procJournal:' + supplier.id, reason: 'Bank charged ₹1 less; vendor credit note follows' }), 200);
  assert.equal(fixed.line.status, 'matched'); assert.equal(fixed.line.match.how, 'manual');
  const ev = (await h.events()).filter(e => e.action === 'bank.line.review' && e.outcome === 'allowed');
  assert.equal(ev.at(-1)!.detail!.differenceMinor, -100);

  // Late event: the payment-gateway settlement is recorded after the statement arrived; a second pass matches it.
  const late = await x.book('journal', '2027-01-10', ['HSP-1200', 77_700], { settlement: randomUUID(), reference: 'LATE-SET-1' }, 'Provider settlement LATE-SET-1');
  const again = await w.ok(x.bank('rematch', x.accountant), 200);
  assert.deepEqual(again.changed, { matched: 1 });
  assert.equal((await x.lines(st)).find(y => y.n === 6)!.match!.entryId, late.id);
  assert.equal(l6.status, 'unmatched');

  // A second statement repeating a bank transaction already seen is a duplicate; a second line for an already matched movement stays unmatched.
  const second = await w.ok(x.bank('statements', x.accountant, { requestKey: w.next('bst'), statementRef: 'SYN-STMT-2027-01-B', lines: `2027-01-10,CR,4500,${receipt.number},TXN-2,UPI RENT\n2027-01-10,CR,1200,DEP-001,TXN-9,CASH DEPOSIT` }), 201);
  assert.deepEqual((await x.lines(second.statement.id)).map(y => y.status), ['duplicate', 'unmatched']);

  // Overview: by journal, missing in the bank (after BK-2's 3 days), reversed pair left out; temple B sees none of A's statements.
  const v = await w.ok(h.request('/v1/bank?statement=' + st, x.accountant2), 200);
  assert.deepEqual(v.missingInBank.map((m: { entryId: string }) => m.entryId), [stale.id]);
  assert.equal(v.reversedPairs, 2);
  assert.equal(v.byJournal.find((j: { journal: string }) => j.journal === 'estateJournal').matched, 1);
  assert.equal(v.counts.matched, 5); assert.equal(v.counts.duplicate, 1); assert.equal(v.counts.excluded, 1);
  const b = await w.ok(h.request('/v1/bank', x.accountantB), 200);
  assert.equal(b.statements.length, 0); assert.equal(b.unmatchedMovements.length, 1, 'temple B sees only its own movement');
  // Page.
  const page = await h.request('/temple/bank-reconciliation/statements/' + st, x.accountant2);
  assert.equal(page.status, 200, page.text.slice(0, 300));
  assert.match(page.text, /data-line-status="4:matched"/); assert.match(page.text, /data-bk-rules="pending"/);
  // Evidence never carries the narration.
  const all = JSON.stringify((await h.events()).filter(e => e.action.startsWith('bank.')));
  assert.ok(!all.includes('CASH DEPOSIT') && !all.includes('PG SETTLEMENT'));
});

test('SH-01 rules BK-1..BK-3 are proposed values with an approver; the defaults are development-only', () => {
  assert.deepEqual(bankFamily.ids, ['BK-1', 'BK-2', 'BK-3']);
  assert.ok(bankFamily.rules.every(r => r.approver.includes('Commissioner') && r.rationale.length > 20));
  assert.equal(bankDefaults.matchToleranceMinor, 0); assert.equal(bankDefaults.reviewerIndependent, true);
});

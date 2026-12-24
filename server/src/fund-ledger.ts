// Double-entry posting for fund collection (integer paise). Each business event posts one balanced journal entry inside the same
// transaction as the event and its evidence, keyed by a source key that is unique per temple: a retried or migrated posting never doubles.
// Corrections never edit an entry: they post its exact reversal (lines mirrored, `reversalOf` set) and, for a reissue, a new entry.
// Account codes come from the temple's fund policy (pilot codes pending the departmental chart of accounts, FC-1 / FX-1).
import { randomUUID } from 'node:crypto';
import { ledgerNames } from './fund-policy.ts';
import type { FundPolicy, LedgerKey, PaymentMode } from './fund-policy.ts';
import type { DonationReceipt, FundTx, HundiOpening, JournalEntry, JournalLine, Remittance } from './funds-store.ts';

export class LedgerInvariant extends Error {}
type Account = { account: string; name: string; fund?: string };
const acct = (p: FundPolicy, key: LedgerKey, fund?: string): Account => ({ account: p.ledger.accounts[key], name: ledgerNames[key], ...(fund ? { fund } : {}) });
const fundAcct = (p: FundPolicy, fund: { id: string; name: string }): Account => ({ account: p.ledger.fundIncome[fund.id] ?? p.ledger.fundIncome.general, name: 'Donations: ' + fund.name, fund: fund.id });
// Where a donation sits until it is remitted: counter cash, instruments in hand, or a settlement receivable.
export const holdingKey = (mode: PaymentMode): LedgerKey => mode === 'cash' ? 'cashOnHand' : mode === 'cheque' || mode === 'demand_draft' ? 'instrumentsInHand' : 'settlementReceivable';
const dr = (a: Account, amount: number): JournalLine => ({ ...a, debitMinor: amount, creditMinor: 0 });
const cr = (a: Account, amount: number): JournalLine => ({ ...a, debitMinor: 0, creditMinor: amount });
// A signed amount on an account: positive is a debit.
const signed = (a: Account, amount: number) => amount >= 0 ? dr(a, amount) : cr(a, -amount);

export type Draft = Omit<JournalEntry, 'id' | 'totalMinor' | 'lines' | 'policy'> & { lines: JournalLine[]; policy: FundPolicy };
// Merge lines per account/fund and side, drop zero lines, and check the balance. An unbalanced entry is a programming error: it throws and
// the whole transaction (business write and evidence) rolls back.
export function balanced(draft: Draft): Omit<JournalEntry, 'id'> | null {
  const merged = new Map<string, JournalLine>();
  for (const l of draft.lines) {
    if (!Number.isSafeInteger(l.debitMinor) || !Number.isSafeInteger(l.creditMinor) || l.debitMinor < 0 || l.creditMinor < 0) throw new LedgerInvariant('ledger_invalid_amount');
    const net = l.debitMinor - l.creditMinor;
    if (!net) continue;
    const k = l.account + '|' + (l.fund ?? '');
    const m = merged.get(k);
    const total = (m ? m.debitMinor - m.creditMinor : 0) + net;
    merged.set(k, { account: l.account, name: l.name, ...(l.fund ? { fund: l.fund } : {}), debitMinor: Math.max(total, 0), creditMinor: Math.max(-total, 0) });
  }
  const lines = [...merged.values()].filter(l => l.debitMinor || l.creditMinor);
  const debit = lines.reduce((s, l) => s + l.debitMinor, 0), credit = lines.reduce((s, l) => s + l.creditMinor, 0);
  if (debit !== credit) throw new LedgerInvariant('ledger_unbalanced');
  if (!lines.length) return null;   // nothing to post (e.g. an empty box)
  const { policy, ...rest } = draft;
  return { ...rest, lines, totalMinor: debit, policy: { version: policy.version, source: policy.source } };
}
// Insert inside the caller's transaction. 'duplicate' means this business event is already posted (a retry or a re-run migration).
export async function post(tx: FundTx, draft: Draft): Promise<JournalEntry | 'duplicate' | null> {
  const body = balanced(draft);
  if (!body) return null;
  const entry: JournalEntry = { id: randomUUID(), ...body };
  return await tx.insert('journal', entry) === 'duplicate' ? 'duplicate' : entry;
}
// The exact mirror of a posted entry (if it exists).
export async function reverse(tx: FundTx, institution: string, originalKey: string, base: Omit<Draft, 'lines' | 'reversalOf' | 'policy'>, policy: FundPolicy) {
  const [original] = await tx.find('journal', { institution, sourceKey: originalKey });
  if (!original) return null;
  return post(tx, { ...base, policy, reversalOf: original.id, lines: original.lines.map(l => ({ ...l, debitMinor: l.creditMinor, creditMinor: l.debitMinor })) });
}

type Base = { institution: string; jurisdiction?: string; postedAt: string; postedBy: string; businessDay: string; synthetic?: boolean; migrated?: true };
const meta = (b: Base) => ({ institution: b.institution, ...(b.jurisdiction ? { jurisdiction: b.jurisdiction } : {}), postedAt: b.postedAt, postedBy: b.postedBy,
  businessDay: b.businessDay, ...(b.synthetic ? { synthetic: true } : {}), ...(b.migrated ? { migrated: true as const } : {}) });

// ---- Posting rules (one function per business event) ----
export const postings = {
  donationIssue: (p: FundPolicy, r: DonationReceipt, b: Base): Draft => ({ ...meta(b), policy: p, sourceKey: `donation:${r.id}:issue`, kind: 'donation.issue',
    refs: { receipt: r.id, number: r.number }, memo: `Donation receipt ${r.number}`,
    lines: [dr(acct(p, holdingKey(r.mode)), r.amountMinor), cr(fundAcct(p, r.fund), r.amountMinor)] }),
  // Remittance: bank receives the deposited amount; the holding accounts are cleared by the receipts' total; the difference waits in suspense.
  remittanceRecord: (p: FundPolicy, rem: Remittance, receipts: DonationReceipt[], b: Base): Draft => ({ ...meta(b), policy: p, sourceKey: `remittance:${rem.id}:record`,
    kind: 'donation.remittance', refs: { remittance: rem.id, reference: rem.reference }, memo: `Remittance ${rem.reference} (${receipts.length} receipts)`,
    lines: [dr(acct(p, 'bank'), rem.amountMinor), ...receipts.map(r => cr(acct(p, holdingKey(r.mode)), r.amountMinor)), signed(acct(p, 'varianceSuspense'), -rem.varianceMinor)] }),
  // An accepted variance leaves suspense for the accepted-variance account (income if more was deposited, a shortfall otherwise).
  varianceAccept: (p: FundPolicy, sourceKey: string, varianceMinor: number, refs: Record<string, string>, memo: string, b: Base): Draft => ({ ...meta(b), policy: p, sourceKey,
    kind: 'variance.accept', refs, memo, lines: [signed(acct(p, 'varianceSuspense'), varianceMinor), signed(acct(p, 'varianceAccepted'), -varianceMinor)] }),
  // A payment that came back (returned cheque, reversed payment, chargeback): income falls by the amount; the money leaves where it sits now (the bank once banked).
  paymentReturn: (p: FundPolicy, r: DonationReceipt, amountMinor: number, correctionId: string, banked: boolean, b: Base): Draft => ({ ...meta(b), policy: p,
    sourceKey: `donation:${r.id}:return:${correctionId}`, kind: 'donation.return', refs: { receipt: r.id, number: r.number, correction: correctionId },
    memo: `Payment returned or reversed for receipt ${r.number}`, lines: [dr(fundAcct(p, r.fund), amountMinor), cr(acct(p, banked ? 'bank' : holdingKey(r.mode)), amountMinor)] }),
  hundiFinalize: (p: FundPolicy, o: HundiOpening, b: Base): Draft => ({ ...meta(b), policy: p, sourceKey: `hundi:${o.id}:finalize`, kind: 'hundi.finalize',
    refs: { opening: o.id, number: o.number }, memo: `Hundi count ${o.number} (box ${o.boxCode})`,
    lines: [dr(acct(p, 'hundiCash'), o.count?.totalMinor ?? 0), cr(acct(p, 'hundiIncome', o.fund.id), o.count?.totalMinor ?? 0)] }),
  // An approved count adjustment: income and custody move by the delta; with a recorded remittance the difference moves to suspense.
  hundiAdjust: (p: FundPolicy, o: HundiOpening, deltaMinor: number, correctionId: string, remitted: boolean, b: Base): Draft => ({ ...meta(b), policy: p,
    sourceKey: `hundi:${o.id}:adjust:${correctionId}`, kind: 'hundi.adjustment', refs: { opening: o.id, number: o.number, correction: correctionId },
    memo: `Count adjustment of ${o.number}`, lines: [signed(acct(p, 'hundiCash'), deltaMinor), signed(acct(p, 'hundiIncome', o.fund.id), -deltaMinor),
      ...(remitted ? [signed(acct(p, 'varianceSuspense'), deltaMinor), signed(acct(p, 'hundiCash'), -deltaMinor)] : [])] }),
  hundiRemit: (p: FundPolicy, o: HundiOpening, rem: Remittance, countedMinor: number, b: Base): Draft => ({ ...meta(b), policy: p, sourceKey: `hundi:${o.id}:remit:${rem.id}`,
    kind: 'hundi.remittance', refs: { opening: o.id, number: o.number, remittance: rem.id, reference: rem.reference }, memo: `Hundi deposit ${rem.reference} for ${o.number}`,
    lines: [dr(acct(p, 'bank'), rem.amountMinor), cr(acct(p, 'hundiCash'), countedMinor), signed(acct(p, 'varianceSuspense'), -(rem.amountMinor - countedMinor))] }),
};

// Trial balance: per account (and fund) net balances; debits equal credits whenever every entry balanced.
export function trialBalance(entries: JournalEntry[]) {
  const rows = new Map<string, { account: string; name: string; fund?: string; debitMinor: number; creditMinor: number }>();
  for (const e of entries) for (const l of e.lines) {
    const k = l.account + '|' + (l.fund ?? '');
    const r = rows.get(k) ?? { account: l.account, name: l.name, ...(l.fund ? { fund: l.fund } : {}), debitMinor: 0, creditMinor: 0 };
    r.debitMinor += l.debitMinor; r.creditMinor += l.creditMinor; rows.set(k, r);
  }
  const list = [...rows.values()].map(r => ({ ...r, balanceMinor: r.debitMinor - r.creditMinor })).sort((a, b) => a.account.localeCompare(b.account) || (a.fund ?? '').localeCompare(b.fund ?? ''));
  const debit = list.reduce((s, r) => s + r.debitMinor, 0), credit = list.reduce((s, r) => s + r.creditMinor, 0);
  return { rows: list, debitMinor: debit, creditMinor: credit, balanced: debit === credit && entries.every(e => e.lines.reduce((s, l) => s + l.debitMinor - l.creditMinor, 0) === 0) };
}

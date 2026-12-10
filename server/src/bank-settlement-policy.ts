// Shared bank-statement reconciliation rules BK-1 … BK-3 (SH-01, pre-GCP batch 11). Every value is a PROPOSED engineering default with a
// rationale and the approver the department must name; none is approved. Family BK on the pilot-rule path (src/rule-family.ts); production
// refuses statement imports and reviews (`bank_rules_pending`) until each rule has a departmental approved version for the temple's district.
import { ruleFamily } from './rule-family.ts';
import type { FamilyRule } from './rule-family.ts';

// The temple journals whose bank lines the reconciliation reads, with the account codes that mean "bank" in each (demo account codes, FX-1).
export const bankJournalLabels: [string, string][] = [['journal', 'Accommodation, prasada and shared (deposits, provider settlements)'], ['amenityJournal', 'Pilgrim amenities (fees, refunds)'],
  ['estateJournal', 'Estate and leases (rent, deposits, charges)'], ['instJournal', 'Institutional extensions (mantapa, sponsorships, scholarships)'], ['procJournal', 'Procurement and maintenance payments'],
  ['heritageJournal', 'Heritage claims and write-offs']];
export type BankSettings = {
  matchToleranceMinor: number; suggestByAmountAndDate: boolean; dateWindowDays: number;      // BK-1
  reviewerIndependent: boolean; missingAfterDays: number;                                   // BK-2
  journals: string[];                                                                       // BK-3
};
const commissioner = 'the Commissioner, Hindu Religious Institutions and Charitable Endowments, with the department\'s finance controller (or the officers the department names)';
export const bankDefaults: BankSettings = {
  matchToleranceMinor: 0, suggestByAmountAndDate: true, dateWindowDays: 2,
  reviewerIndependent: true, missingAfterDays: 3,
  journals: bankJournalLabels.map(([k]) => k),
};
export const bankRules: FamilyRule<BankSettings>[] = [
  { id: 'BK-1', title: 'Matching bank lines to the books',
    rule: 'A statement line is matched automatically to a posted bank movement of the temple in the same direction when its reference appears on the movement and the amounts agree within the tolerance. When no reference matches, a single movement with the same amount within the date window may be suggested; a suggestion counts only after a person confirms it.',
    rationale: 'References make matches certain; amount-and-date suggestions catch narrations the bank shortened, but only a person may accept them.', approver: commissioner,
    parameters: { matchToleranceMinor: { label: 'Tolerance (paise)', type: 'int', min: 0, max: 10000 }, suggestByAmountAndDate: { label: 'Suggest by amount and date', type: 'bool' },
      dateWindowDays: { label: 'Date window (days)', type: 'int', min: 0, max: 7 } } },
  { id: 'BK-2', title: 'Exceptions and their review',
    rule: 'Unmatched lines, amount differences, duplicates and suggestions are reviewed by a person other than the one who imported the statement, with a reason. Book movements not seen in the bank after the set number of days are listed as missing in the bank.',
    rationale: 'The person who loads the statement should not also clear its exceptions; money the books expect but the bank never shows needs follow-up.', approver: commissioner,
    parameters: { reviewerIndependent: { label: 'Reviewer differs from the importer', type: 'bool' }, missingAfterDays: { label: 'Missing in the bank after (days)', type: 'int', min: 1, max: 30 } } },
  { id: 'BK-3', title: 'Journals reconciled',
    rule: 'The listed journals of the temple are read for movements on the bank account. Estate statements imported in the estate office (M09-03) remain the estate module\'s own matching to receipts; this reconciliation covers the temple\'s bank account as a whole.',
    rationale: 'One bank account receives every module\'s money; reconciling it module by module leaves gaps and double counts.', approver: commissioner,
    parameters: { journals: { label: 'Journals read', type: 'list', options: bankJournalLabels, minItems: 1 } } },
];
export const bankFamily = ruleFamily('BK', 'bank-bk-v1', bankRules, bankDefaults);

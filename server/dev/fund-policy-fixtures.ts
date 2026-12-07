// Project fixtures for fund-collection policy (synthetic temples only). Temples not listed use the pilot defaults in src/fund-policy.ts.
// Synthetic Temple B shows a stricter configuration: two independent witnesses per hundi count and a smaller donation ceiling.
// Every rule here is illustrative and listed for departmental confirmation (src/fund-policy.ts `pendingConfirmation`).
import type { FundPolicy } from '../src/fund-policy.ts';

export const fundPolicyFixtures: Record<string, Partial<FundPolicy>> = {
  'syn-temple-b': {
    version: 'funds-fixture-syn-temple-b-v1',
    donation: { modes: ['cash', 'upi', 'card', 'cheque', 'demand_draft', 'bank_transfer'], minAmountMinor: 100, maxAmountMinor: 20_000_000, referenceRequired: ['upi', 'card', 'cheque', 'demand_draft', 'bank_transfer'], donorPhoneRequired: false },
    hundi: { witnessesRequired: 2, witnessPermissions: ['temple.operations.read', 'finance.reconcile', 'adjustment.approve'], witnessStepUp: true, reviewerPermission: 'adjustment.approve', varianceToleranceMinor: 0 },
  },
};

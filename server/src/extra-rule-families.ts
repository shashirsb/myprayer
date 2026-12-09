// Rule families added in pre-GCP batch 7 on the shared pilot-rule path (src/pilot-rules.ts): MA (asset lifecycle, src/assets-lifecycle-policy.ts),
// IA (identity and access reviews, src/access-reviews-policy.ts) and RG (temple registry identity and modules, src/registry-policy.ts).
import { assetLifecycleFamily } from './assets-lifecycle-policy.ts';
import type { RuleFamilyDef } from './rule-family.ts';

export const extraFamilies: RuleFamilyDef[] = [assetLifecycleFamily as unknown as RuleFamilyDef];

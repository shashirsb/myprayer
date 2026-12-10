// Rule families added in pre-GCP batch 7 on the shared pilot-rule path (src/pilot-rules.ts): MA (asset lifecycle, src/assets-lifecycle-policy.ts),
// GA (governance automation, src/governance-automation-policy.ts), IA (identity lifecycle and access reviews, src/identity-lifecycle-policy.ts), RG (temple registry identity and modules, src/registry-policy.ts) and OP (oversight packs, disclosures and privileged review, src/oversight-packs-policy.ts).
import { assetLifecycleFamily } from './assets-lifecycle-policy.ts';
import { bankFamily } from './bank-settlement-policy.ts';
import { assistiveFamily } from './assistive-policy.ts';
import { governanceAutomationFamily } from './governance-automation-policy.ts';
import { identityLifecycleFamily } from './identity-lifecycle-policy.ts';
import { oversightPackFamily } from './oversight-packs-policy.ts';
import { registryFamily } from './registry-policy.ts';
import { ritualOpsFamily } from './ritual-ops-policy.ts';
import { sanitationInsightFamily } from './sanitation-insights-policy.ts';
import type { RuleFamilyDef } from './rule-family.ts';
// Pre-GCP batch 9: FV (festival control extensions, src/festival-extensions-policy.ts).
import { festivalExtensionFamily } from './festival-extensions-policy.ts';

export const extraFamilies: RuleFamilyDef[] = [assetLifecycleFamily, governanceAutomationFamily, identityLifecycleFamily, oversightPackFamily, registryFamily, festivalExtensionFamily,
  // Pre-GCP batch 8: RX (ritual operations, src/ritual-ops-policy.ts) and SX (sanitation reporting, src/sanitation-insights-policy.ts).
  ritualOpsFamily, sanitationInsightFamily,
  bankFamily, assistiveFamily /* SH-01, SH-05: batch 11 */] as unknown as RuleFamilyDef[];

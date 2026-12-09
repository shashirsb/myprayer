// Court-order holds across modules (M17-02, GA-4; pre-GCP batch 7). A court order recorded in governance (src/governance.ts) may be linked to a
// record it concerns. While such an order stands stayed (the status-quo state, as for committees under GV-5 and GV-8), the linked record is
// held: the module that changes it refuses with `held_by_court_order`. The department chooses which kinds of record are held (GA-4); the estate
// module (properties, leases) reports holds here and is left to its own batch to enforce.
import { governanceAutomationFamily } from './governance-automation-policy.ts';
import type { GovernanceAutomationSettings } from './governance-automation-policy.ts';
import type { HospitalityTx } from './hospitality-store.ts';

type Reader = { find: HospitalityTx['find'] };
export type HoldKind = 'asset' | 'committee' | 'property' | 'lease';
export async function courtHold(reader: Reader, institution: string, kind: HoldKind, refs: string[]) {
  const orders = await reader.find('govCourtOrders', { institution, status: 'stayed' });
  const o = orders.find(x => x.links.some(l => l.kind === kind && (refs.includes(l.id) || refs.includes(l.ref))));
  return o ? { id: o.id, number: o.number } : null;
}
// Whether holds of a kind apply in this temple's district (GA-4).
export async function holdsApply(store: Parameters<typeof governanceAutomationFamily.forDistrict>[0], temple: { stateScope: string; jurisdiction: string } | null, kind: HoldKind, production: boolean) {
  const s = (await governanceAutomationFamily.forDistrict(store, temple?.stateScope ?? '', temple?.jurisdiction ?? '', production)).settings as GovernanceAutomationSettings;
  return s.holdKinds.includes(kind);
}
// Every record held at a temple now, with where it is enforced.
export async function heldRecords(reader: Reader, institution: string) {
  const enforced: Record<string, string> = { asset: 'Asset lifecycle (valuation, disposal, transfer)', committee: 'Committees (proposals, signing)', property: 'Not enforced here: estate module', lease: 'Not enforced here: estate module' };
  return (await reader.find('govCourtOrders', { institution, status: 'stayed' })).flatMap(o => o.links.filter(l => l.kind in enforced).map(l => ({ order: o.number, orderId: o.id, kind: l.kind, ref: l.ref, enforcedBy: enforced[l.kind] })));
}

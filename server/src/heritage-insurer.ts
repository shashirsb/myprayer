// Simulated insurer for Jewellery & Heritage (Module 15). No insurer integration is approved or configured, so cover binding and claims go
// to this local simulator only (development and tests). It issues synthetic policy and claim references and keeps every call so the
// simulator page and tests can show what an integration would have sent. Claim outcomes are decided explicitly through the development
// simulator endpoint (never automatically), so a walkthrough can show both a settlement and a repudiation. It is never wired in production.
import { createHash } from 'node:crypto';

export type InsurerCall = { at: string; kind: 'bind' | 'claim'; insurer: string; reference: string; detail: Record<string, string | number> };
export type HeritageInsurer = {
  simulated: true;
  insurers: [string, string][];
  bind(request: { insurer: string; coverageNumber: string; sumInsuredMinor: number; startDay: string; endDay: string; items: number }): Promise<{ policyReference: string; insurerRef: string }>;
  claim(request: { insurer: string; policyReference: string; incidentNumber: string; amountMinor: number; kind: string }): Promise<{ insurerRef: string }>;
  calls(): InsurerCall[];
};

export function localInsurerSimulator(clock: () => Date = () => new Date()): HeritageInsurer {
  const calls: InsurerCall[] = [];
  const ref = (prefix: string, seed: string) => prefix + '-' + createHash('sha256').update(seed).digest('hex').slice(0, 10).toUpperCase();
  return {
    simulated: true,
    // Synthetic insurer codes only; no real insurer is named.
    insurers: [['SYN-INSURER-1', 'Synthetic Insurer One (simulated)'], ['SYN-INSURER-2', 'Synthetic Insurer Two (simulated)']],
    async bind(r) {
      const policyReference = ref('SYN-POL', r.insurer + '|' + r.coverageNumber);
      calls.push({ at: clock().toISOString(), kind: 'bind', insurer: r.insurer, reference: policyReference,
        detail: { coverageNumber: r.coverageNumber, sumInsuredMinor: r.sumInsuredMinor, startDay: r.startDay, endDay: r.endDay, items: r.items } });
      return { policyReference, insurerRef: ref('SYN-BND', r.coverageNumber + '|' + calls.length) };
    },
    async claim(r) {
      const insurerRef = ref('SYN-CLM', r.policyReference + '|' + r.incidentNumber);
      calls.push({ at: clock().toISOString(), kind: 'claim', insurer: r.insurer, reference: insurerRef, detail: { policyReference: r.policyReference, incidentNumber: r.incidentNumber, amountMinor: r.amountMinor, kind: r.kind } });
      return { insurerRef };
    },
    calls: () => calls.slice(),
  };
}

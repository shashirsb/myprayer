// Devotee SMS consent for Institutional Extensions (IN-15, pre-GCP batch 10): recorded in the caller's transaction only when the organiser or
// guardian agreed at the counter; the key is kept on the record and the shared devotee-notice service (src/devotee-notices.ts) does the rest.
import type { DevoteeNotices } from './devotee-notices.ts';
import type { HospitalityTx } from './hospitality-store.ts';

// Consent for devotee SMS, recorded in the caller's transaction when the person agreed at the counter (IN-15). Returns the key to keep on the record.
export async function institutionalConsent(notices: DevoteeNotices | undefined, tx: HospitalityTx, c: { consent: unknown; phone?: string; institution: string; jurisdiction?: string; by: string; at: string; source: string; synthetic?: boolean }) {
  if (!notices || !c.phone || !(c.consent === true || c.consent === 'true' || c.consent === 'on' || c.consent === 'yes')) return undefined;
  return notices.recordConsent(tx, { institution: c.institution, jurisdiction: c.jurisdiction, phone: c.phone, purposes: ['service-updates'], by: c.by, at: c.at, source: c.source, synthetic: c.synthetic });
}


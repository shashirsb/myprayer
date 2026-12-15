// Pre-GCP batch 6: shared core for the devotee-services features (public ticket booking, entitlements, offering revisions, emergency closure,
// waitlists and queue tokens, receipt templates, public stays and meals, guest documents, deposits and linen, meal sponsorship and dispatch,
// amenity pre-booking). It extends the hospitality core (src/hospitality-core.ts) with:
//   - the DS-1 … DS-12 settings of a temple (src/devotee-services-policy.ts) and the production gate (`devotee_rules_pending`);
//   - anonymous public actions: evidence under the actor `public:online` (actorType anonymous) on the temple's own chain, refusals evidenced
//     the same way, and transactions with the same bounded retry;
//   - a keyed digest for devotee mobile numbers (never stored in clear outside the consent record of src/devotee-notices.ts).
import { forLine } from './approval-line.ts';
import { createHmac, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { EvidenceInput } from './evidence.ts';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, hospitalityCore } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx } from './hospitality-store.ts';
import { devoteeSettings } from './devotee-services-policy.ts';
import type { TempleRecord } from './registry.ts';
import { policyVersion } from './roles.ts';

export type DevoteeOptions = HospitalityOptions & { contactKey?: Buffer };
export const phonePattern = /^[6-9]\d{9}$/;
export const registryCodePattern = /^TR-[A-Z0-9-]+-\d{6}$/;
export const maskPhone = (phone: string) => phone.slice(0, 2) + '••••••' + phone.slice(-2);
export const PUBLIC_ACTOR = 'public:online';

export function devoteeCore(store: HospitalityStore, access: FundAccess, options: DevoteeOptions) {
  const core = hospitalityCore(store, access, options);
  const clock = options.clock ?? (() => new Date());
  // A per-process key in development when none is given (digests then do not survive a restart, like grievance access codes).
  const contactKey = options.contactKey ?? Buffer.from(randomUUID() + randomUUID());
  const digest = (purpose: string, value: string) => createHmac('sha256', contactKey).update(purpose + ':' + value).digest('base64url').slice(0, 32);

  async function templeSettings(templeId: string) {
    const temple = await options.registry.temple(templeId);
    const approved = temple ? await store.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction }, 2000) : [];
    return { temple, ...forLine(devoteeSettings(approved, !!options.production), temple) };
  }
  const byCode = async (code: string) => registryCodePattern.test(code) && options.registry.byCode ? options.registry.byCode(code) : null;

  // ---- Anonymous public actions ----
  const publicEvent = (action: string, outcome: EvidenceInput['outcome'], temple: { id: string; jurisdiction?: string } | null, record?: string, detail: EvidenceInput['detail'] = {},
    at = clock(), correlation = randomUUID()): EvidenceInput => ({ actor: PUBLIC_ACTOR, actorType: 'anonymous', action, outcome, at, policyVersion, correlation,
    ...(temple ? { institution: temple.id, jurisdiction: temple.jurisdiction } : {}), ...(record ? { record } : {}), detail });
  async function publicRefuse(action: string, reason: string, status: number, temple: { id: string; jurisdiction?: string } | null, record?: string, detail: EvidenceInput['detail'] = {}): Promise<never> {
    await store.record({ ...publicEvent(action, 'denied', temple, record, detail), reason });
    throw new AccessError(status, reason);
  }
  async function publicGuarded<T>(action: string, temple: { id: string; jurisdiction?: string }, record: string | undefined, run: (tx: HospitalityTx) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try { return await store.transact(run); }
      catch (error) {
        if (error instanceof Retry && attempt < 4) continue;
        if (error instanceof Retry) return publicRefuse(action, 'concurrent_change_retry', 409, temple, record);
        if (error instanceof Refusal) return publicRefuse(action, error.reason, error.status, temple, record, error.detail);
        throw error;
      }
    }
  }
  // Production: refuse until every DS rule has a departmental approval for the temple's district (demo defaults never apply).
  function gate(s: Awaited<ReturnType<typeof templeSettings>>) {
    if (options.production && !s.productionReady) throw new Refusal('devotee_rules_pending', 409, { missing: s.missing.join(',') });
  }
  return { ...core, clock, digest, templeSettings, byCode, publicEvent, publicRefuse, publicGuarded, gate };
}
export type DevoteeCore = ReturnType<typeof devoteeCore>;

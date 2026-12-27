// Shared service core for accommodation and food/prasada: the fund-collection core (src/fund-core.ts) supplies operations, evidence, the
// Identity & Access role decision on the record's own temple, refusals and bounded transaction retries; this file adds the per-temple module
// gate for the two modules (two-person Ministry decision), rate revisions under the tariff convention, recorded-offline payments and the
// Ministry aggregates. Every allowed and refused action writes an evidence event on the shared chain, which the outbox forwards to the mart.
import { activeTariffRoute } from './tariff-route.ts';
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { FundRefusal, Retry, dayPattern, fundCore, refPattern, text, uuidPattern } from './fund-core.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import type { FundStore, FundTx } from './funds-store.ts';
import { toPaise } from './fund-policy.ts';
import { hospitalityPending, hospitalityPolicy } from './hospitality-policy.ts';
import type { HospitalityPaymentMode, HospitalityPolicy } from './hospitality-policy.ts';
import { hospitalityModules, moduleKey } from './hospitality-store.ts';
import { departmental, ritualRuleIds } from './rituals-policy.ts';
import { sanitationRuleIds } from './sanitation-policy.ts';
import { governanceRuleIds } from './governance-policy.ts';
import { oversightRuleIds } from './oversight-policy.ts';
import { festivalRuleIds } from './festival-policy.ts';
import { institutionalRuleIds, isCapability } from './institutional-policy.ts';
import { tenderRuleIds } from './tenders-policy.ts';
import { procurementRuleIds } from './procurement-policy.ts';
import { amenityRuleIds } from './amenities-policy.ts';
import { heritageRuleIds } from './heritage-policy.ts';
import { supportRuleIds } from './grievance-rules.ts';
import { estateRuleIds } from './estate-rules.ts';
import type { HospitalityModule, HospitalityStore, HospitalityTx, ModuleChange, ModuleSetting, RateRevision, RecordedPayment } from './hospitality-store.ts';
import { moduleStates } from './registry.ts';
import type { ModuleState, RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import { istDay } from './settlement.ts';
import { upiAmountCheck } from './upi-collect.ts';

export type HospitalityOptions = {
  // Two approvals (finance check, then the Executive Officer) before a counter, amenity, deposit or hall refund is paid.
  refundApprovals?: import('./refund-approvals.ts').RefundApprovals;
  clock?: () => Date;
  registry: { temple(id: string): Promise<TempleRecord | null>; list?(scope: RegistryScope): Promise<TempleRecord[]>; byCode?(code: string): Promise<TempleRecord | null> };
  policy?: HospitalityPolicy;
  // Production gate: no temple activates a module until every pilot rule HX-1 … HX-8 has a recorded departmental approval for its district.
  production?: boolean;
  // Online payment through the provider seam (src/hospitality-payments.ts): on only where a provider is configured (development: local test provider).
  onlinePayments?: boolean;
  // M02-01/M02-03 (pre-GCP batch 7, src/module-catalogue.ts): dependency and commitment checks run inside an approving module decision.
  moduleGuard?: (tx: HospitalityTx, change: ModuleChange, temple: TempleRecord) => Promise<void>;
};
export { FundRefusal as Refusal, Retry, dayPattern, refPattern, text, uuidPattern };
export const codePattern = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
export const keyPattern = /^[A-Za-z0-9_-]{8,80}$/;
export const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
// Calendar arithmetic on IST date strings (YYYY-MM-DD) without time zones: noon UTC avoids any day roll-over.
export const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86_400_000);
export const validDay = (value: unknown): value is string => typeof value === 'string' && dayPattern.test(value) && addDays(value, 0) === value;
const moduleTransitions: Partial<Record<ModuleState, ModuleState[]>> = { not_requested: ['active'], active: ['suspended', 'retired'], suspended: ['active', 'retired'], retired: ['active'] };
const ministryReadPermissions = ['oversight.state.read', 'oversight.jurisdiction.read', 'finance.oversight.read', 'registry.propose', 'registry.approve'];
// Exact time in IST for a date and HH:MM (IST has no daylight saving: UTC+05:30).
export const istInstant = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`);

export function hospitalityCore(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = fundCore(store as unknown as FundStore, access, { clock: options.clock, registry: options.registry });
  const policy = options.policy ?? hospitalityPolicy;
  const guarded = <T>(op: Operation, place: Place | undefined, record: string | undefined, run: (tx: HospitalityTx) => Promise<T>) =>
    core.guarded(op, place, record, run as unknown as (tx: FundTx) => Promise<T>);
  const moduleOf = async (templeId: string, module: HospitalityModule): Promise<ModuleSetting> => (await store.get('modules', moduleKey(templeId, module)))
    ?? { key: moduleKey(templeId, module), templeId, module, stateScope: '', jurisdiction: '', state: 'not_requested', version: 0, updatedAt: '' };
  // Module gate re-checked inside each write transaction (a suspension wins over a concurrent write). `allow` lists the extra states in which
  // the action may still run (check-out and cancellation of existing bookings continue while a module is suspended).
  async function activeIn(tx: HospitalityTx, templeId: string, module: HospitalityModule, allow: ModuleState[] = []) {
    const setting = await tx.get('modules', moduleKey(templeId, module));
    const state = setting?.state ?? 'not_requested';
    if (state !== 'active' && !allow.includes(state)) throw new FundRefusal(module + '_module_not_active', 409, { moduleState: state });
  }
  const placeOf = (r: { institution: string; jurisdiction?: string }): Place => ({ id: r.institution, jurisdiction: r.jurisdiction });
  const synthetic = (op: Operation) => op.actor.synthetic ? { synthetic: true as const } : {};

  async function ministryPermit(op: Operation, permission: string, temple: TempleRecord, record?: string, initiatorPersonId?: string) {
    const place = { id: temple.stateScope, jurisdiction: temple.jurisdiction };
    const decision = core.decide(op, permission, place, { initiatorPersonId, amountMinor: 0 });
    if (decision) return decision;
    const own = { id: temple.id, jurisdiction: temple.jurisdiction };
    if (initiatorPersonId && initiatorPersonId === op.actor.personId && core.decide(op, permission, place, { initiatorPersonId: initiatorPersonId + ':other', amountMinor: 0 })) {
      return core.refuse(op, 'self_review_refused', 403, own, record);
    }
    return core.refuse(op, core.reasonFor(op, [permission], place), 403, own, record);
  }
  const ministryScopeOf = (op: Operation): RegistryScope | null => {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => ministryReadPermissions.includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  };

  // Recorded-offline payment for a paid booking or coupon (cash takes no reference; UPI and card need the transaction reference).
  function parsePayment(body: Record<string, unknown>, modes: HospitalityPaymentMode[], amountMinor: number): RecordedPayment | { invalid: string } | null {
    const raw = body.payment && typeof body.payment === 'object' && !Array.isArray(body.payment) ? body.payment as Record<string, unknown> : {};
    const expected = raw.amount === undefined || raw.amount === '' ? null : toPaise(raw.amount);
    if (raw.amount !== undefined && raw.amount !== '' && expected === null) return { invalid: 'invalid_amount' };
    if (expected !== null && expected !== amountMinor) return { invalid: 'charge_changed' };
    if (amountMinor === 0) return raw.mode ? { invalid: 'payment_not_expected' } : null;
    const mode = typeof raw.mode === 'string' && (modes as string[]).includes(raw.mode) ? raw.mode as HospitalityPaymentMode : null;
    const reference = typeof raw.reference === 'string' && raw.reference.trim() ? raw.reference.trim() : undefined;
    if (!mode) return { invalid: 'payment_mode_required' };
    if (mode === 'cash' && reference) return { invalid: 'reference_not_expected_for_cash' };
    if (mode !== 'cash' && !(reference && refPattern.test(reference))) return { invalid: 'payment_reference_required' };
    const upi = upiAmountCheck(body, amountMinor);
    if (upi) return { invalid: upi };
    return { mode, ...(reference ? { reference } : {}), source: 'recorded_offline', amountMinor };
  }
  // The approved rate in force on an IST date: the latest approved revision whose start date has arrived (pending ones never apply).
  async function rateOn(reader: { find: HospitalityTx['find'] }, target: string, day: string) {
    const approved = (await reader.find('rates', { target, status: 'approved' })).filter(r => r.effectiveFrom <= day);
    return approved.sort((a, b) => a.effectiveFrom === b.effectiveFrom ? (a.decidedAt ?? '').localeCompare(b.decidedAt ?? '') : a.effectiveFrom.localeCompare(b.effectiveFrom)).at(-1) ?? null;
  }
  // Paid targets that can be rated, by module (own temple only).
  async function rateTarget(module: HospitalityModule, id: string) {
    if (module === 'accommodation') { const t = await store.get('roomTypes', id); return t ? { institution: t.institution, jurisdiction: t.jurisdiction, name: t.name, charge: t.charge } : null; }
    const o = await store.get('offerings', id); return o ? { institution: o.institution, jurisdiction: o.jurisdiction, name: o.name, charge: o.charge } : null;
  }

  return {
    ...core, guarded, policy, moduleOf, activeIn, placeOf, synthetic, parsePayment, rateOn,

    // ---- Module enablement: a Ministry registry.propose holder proposes; a different registry.approve holder with jurisdiction decides. ----
    async proposeModule(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'hospitality.module.propose');
      const templeId = typeof body.temple === 'string' && /^[a-z0-9-]{3,64}$/.test(body.temple) ? body.temple : '';
      const temple = templeId ? await options.registry.temple(templeId) : null;
      if (!temple) return core.refuse(op, 'temple_not_found', 404);
      await ministryPermit(op, 'registry.propose', temple, temple.id);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const module = (hospitalityModules as readonly string[]).includes(body.module as string) ? body.module as HospitalityModule : null;
      const to = typeof body.state === 'string' && (moduleStates as readonly string[]).includes(body.state) ? body.state as ModuleState : null;
      const reason = text(body.reason, 5, 250);
      const current = module ? await moduleOf(temple.id, module) : null;
      if (!module || !current || !to || !reason || !(moduleTransitions[current.state] ?? []).includes(to)) {
        return core.refuse(op, 'invalid_module_change', 400, place, temple.id, { module: module ?? 'invalid', from: current?.state ?? 'unknown', to: to ?? 'invalid' });
      }
      const change: ModuleChange = { id: randomUUID(), templeId: temple.id, module, moduleKey: moduleKey(temple.id, module), stateScope: temple.stateScope, jurisdiction: temple.jurisdiction,
        from: current.state, to, baseVersion: current.version, reason, proposedBy: op.actor.personId, proposedAt: op.at.toISOString(), status: 'pending', pending: true, ...synthetic(op) };
      return guarded(op, place, temple.id, async tx => {
        if (await tx.insert('changes', change) === 'duplicate') throw new FundRefusal('change_already_pending', 409);
        await tx.append(core.event(op, 'allowed', place, change.id, { module, from: current.state, to, baseVersion: current.version, proposalReason: redactText(reason) }));
        return change;
      });
    },
    async decideModule(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'hospitality.module.decide');
      const change = typeof body.change === 'string' && uuidPattern.test(body.change) ? await store.get('changes', body.change) : null;
      const temple = change ? await options.registry.temple(change.templeId) : null;
      if (!change || !temple) return core.refuse(op, 'change_not_found', 404);
      const authority = await ministryPermit(op, 'registry.approve', temple, change.id, change.proposedBy);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 250);
      if (!decision || !reason) return core.refuse(op, 'invalid_decision', 400, place, change.id);
      return guarded(op, place, change.id, async tx => {
        const at = tx.now().toISOString();
        const decided = { decidedBy: op.actor.personId, decidedAt: at, decisionReason: reason, authorityReference: authority.authorityReference ?? '' };
        if (!await tx.update('changes', change.id, { status: 'pending' }, { status: decision === 'approve' ? 'approved' : 'rejected', ...decided }, ['pending'])) {
          throw new FundRefusal('change_already_decided', 409);
        }
        if (decision === 'approve') {
          // Grievances (module 10) run on GR-1 … GR-8 demo defaults: never activated in production before departmental sign-off.
          // Pre-GCP batch 5: every GR rule (GR-1 … GR-18) needs a departmental (non-synthetic) approved version for the temple's district.
          if (options.production && change.to === 'active' && change.module === 'grievances') {
            const decided = await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' });
            const missing = supportRuleIds.filter(id => !decided.some(v => v.rule === id && departmental(v)));
            if (missing.length) throw new FundRefusal('grievance_rules_pending', 409, { missing: missing.join(',') });
          }
          // Estate (module 9, pre-GCP batch 5): every LR rule needs a departmental (non-synthetic) approved version for the temple's district.
          if (options.production && change.to === 'active' && change.module === 'estate') {
            const decided = await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' });
            const missing = estateRuleIds.filter(id => !decided.some(v => v.rule === id && departmental(v)));
            if (missing.length) throw new FundRefusal('estate_rules_pending', 409, { missing: missing.join(',') });
          }
          // Rituals (module 11): every CR rule needs a departmental (non-synthetic) approved version for the temple's district.
          if (options.production && change.to === 'active' && change.module === 'rituals') {
            const decided = await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' });
            const missing = ritualRuleIds.filter(id => !decided.some(v => v.rule === id && departmental(v)));
            if (missing.length) throw new FundRefusal('ritual_rules_pending', 409, { missing: missing.join(',') });
          }
          // Sanitation (module 12): every SN rule needs a departmental (non-synthetic) approved version for the temple's district.
          if (options.production && change.to === 'active' && change.module === 'sanitation') {
            const decided = await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' });
            const missing = sanitationRuleIds.filter(id => !decided.some(v => v.rule === id && departmental(v)));
            if (missing.length) throw new FundRefusal('sanitation_rules_pending', 409, { missing: missing.join(',') });
          }
          // Governance (module 13): every GV rule needs a departmental (non-synthetic) approved version for the temple's district.
          if (options.production && change.to === 'active' && change.module === 'governance') {
            const decided = await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' });
            const missing = governanceRuleIds.filter(id => !decided.some(v => v.rule === id && departmental(v)));
            if (missing.length) throw new FundRefusal('governance_rules_pending', 409, { missing: missing.join(',') });
          }
          // Government oversight (module 18): every OV rule needs a departmental (non-synthetic) approved version for the temple's district.
          if (options.production && change.to === 'active' && change.module === 'oversight') {
            const decided = await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' });
            const missing = oversightRuleIds.filter(id => !decided.some(v => v.rule === id && departmental(v)));
            if (missing.length) throw new FundRefusal('oversight_rules_pending', 409, { missing: missing.join(',') });
          }
          // Festival Control (module 13): every FE rule needs a departmental (non-synthetic) approved version for the temple's district.
          if (options.production && change.to === 'active' && change.module === 'festivals') {
            const decided = await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' });
            const missing = festivalRuleIds.filter(id => !decided.some(v => v.rule === id && departmental(v)));
            if (missing.length) throw new FundRefusal('festival_rules_pending', 409, { missing: missing.join(',') });
          }
          // Institutional extensions (module 19): every IN rule needs a departmental (non-synthetic) approved version for the temple's district.
          if (options.production && change.to === 'active' && isCapability(change.module)) {
            const decided = await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' });
            const missing = institutionalRuleIds.filter(id => !decided.some(v => v.rule === id && departmental(v)));
            if (missing.length) throw new FundRefusal('institutional_rules_pending', 409, { missing: missing.join(',') });
          }
          // Tenders, Contracts & Works (module 16): every TW rule needs a departmental (non-synthetic) approved version for the temple's district.
          if (options.production && change.to === 'active' && change.module === 'tenders') {
            const decided = await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' });
            const missing = tenderRuleIds.filter(id => !decided.some(v => v.rule === id && departmental(v)));
            if (missing.length) throw new FundRefusal('tender_rules_pending', 409, { missing: missing.join(',') });
          }
          // Pilgrim Amenities (module 14): every AM rule needs a departmental (non-synthetic) approved version for the temple's district.
          if (options.production && change.to === 'active' && change.module === 'amenities') {
            const decided = await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' });
            const missing = amenityRuleIds.filter(id => !decided.some(v => v.rule === id && departmental(v)));
            if (missing.length) throw new FundRefusal('amenity_rules_pending', 409, { missing: missing.join(',') });
          }
          // Jewellery & Heritage (module 15): every JH rule needs a departmental (non-synthetic) approved version for the temple's district.
          if (options.production && change.to === 'active' && change.module === 'heritage') {
            const decided = await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' });
            const missing = heritageRuleIds.filter(id => !decided.some(v => v.rule === id && departmental(v)));
            if (missing.length) throw new FundRefusal('heritage_rules_pending', 409, { missing: missing.join(',') });
          }
          // Procurement and maintenance billing (pre-GCP batch 4): every PX rule needs a departmental (non-synthetic) approved version for the district.
          if (options.production && change.to === 'active' && (change.module === 'procurement' || change.module === 'maintenance')) {
            const decided = await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' });
            const missing = procurementRuleIds.filter(id => !decided.some(v => v.rule === id && departmental(v)));
            if (missing.length) throw new FundRefusal('procurement_rules_pending', 409, { missing: missing.join(',') });
          }
          if (options.production && change.to === 'active' && (change.module === 'accommodation' || change.module === 'prasada')) {
            const pending = (await tx.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' })).map(r => r.rule);
            const missing = hospitalityPending.map(r => r.id).filter(id => !pending.includes(id));
            if (missing.length) throw new FundRefusal('pilot_rules_pending', 409, { missing: missing.join(',') });
          }
          if (options.moduleGuard) await options.moduleGuard(tx, change, temple);
          const current = await tx.get('modules', change.moduleKey);
          if ((current?.version ?? 0) !== change.baseVersion || (current?.state ?? 'not_requested') !== change.from) throw new FundRefusal('module_changed_since_proposal', 409);
          const next = { state: change.to, version: change.baseVersion + 1, updatedAt: at, lastChangeId: change.id };
          if (current) { if (!await tx.update('modules', change.moduleKey, { version: change.baseVersion }, next)) throw new Retry(); }
          else if (await tx.insert('modules', { key: change.moduleKey, templeId: temple.id, module: change.module, stateScope: temple.stateScope, jurisdiction: temple.jurisdiction, ...next,
            ...(change.synthetic ? { synthetic: true } : {}) }) === 'duplicate') throw new Retry();
        }
        await tx.append({ ...core.event(op, 'allowed', place, change.id, { module: change.module, decision, from: change.from, to: change.to, proposedBy: change.proposedBy,
          authorityReference: redactText(authority.authorityReference ?? ''), decisionReason: redactText(reason) }), action: 'hospitality.module.' + decision });
        return { ...change, status: decision === 'approve' ? 'approved' as const : 'rejected' as const, ...decided };
      });
    },

    // ---- Rates (tariff convention). ----
    async proposeRate(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'hospitality.rate.propose');
      // Rates exist for the paid modules only (grievances share the module gate, not rates).
      const module = body.module === 'accommodation' || body.module === 'prasada' ? body.module as HospitalityModule : null;
      const target = module && typeof body.target === 'string' && uuidPattern.test(body.target) ? await rateTarget(module, body.target) : null;
      const place = target ? placeOf(target) : null;
      await core.require(op, [op.actor.assignment?.eoFinal ? 'hospitality.rate.propose' : policy.permissions.rates.propose], place, typeof body.target === 'string' ? body.target : undefined);
      const amountMinor = toPaise(body.amount);
      const effectiveFrom = validDay(body.effectiveFrom) ? body.effectiveFrom : null;
      const reason = text(body.reason, 5, 250);
      const invalid = target!.charge !== 'paid' ? 'free_target_has_no_rate' : amountMinor === null || amountMinor <= 0 || amountMinor > 10_000_000 ? 'invalid_amount'
        : !effectiveFrom || effectiveFrom < istDay(op.at) ? 'invalid_effective_date' : !reason ? 'reason_required' : null;
      if (invalid) return core.refuse(op, invalid, 400, place!, body.target as string, { field: invalid });
      const rate: RateRevision = { id: randomUUID(), institution: place!.id, jurisdiction: place!.jurisdiction, module: module!, target: body.target as string, targetName: target!.name,
        amountMinor: amountMinor!, effectiveFrom: effectiveFrom!, reason: reason!, status: 'pending', pending: true, proposedBy: op.actor.personId, proposedAt: op.at.toISOString(), ...synthetic(op) };
      return guarded(op, place!, rate.target, async tx => {
        await activeIn(tx, place!.id, module!, ['not_requested', 'suspended']);
        // On the governed route a prasada price goes administrator, Executive Officer, District Commissioner (stay governance), never straight to the Executive Officer.
        if (module === 'prasada' && await activeTariffRoute(tx, place!.id) === 'eo_then_dc') throw new FundRefusal('tariff_route_requires_dc', 409);
        if (await tx.insert('rates', rate) === 'duplicate') throw new FundRefusal('rate_already_pending', 409);
        await tx.append(core.event(op, 'allowed', place!, rate.id, { module: module!, target: rate.target, targetName: redactText(rate.targetName), amountMinor: rate.amountMinor,
          effectiveFrom: rate.effectiveFrom, proposalReason: redactText(reason!) }));
        return rate;
      });
    },
    async decideRate(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'hospitality.rate.decide');
      const rate = typeof body.rate === 'string' && uuidPattern.test(body.rate) ? await store.get('rates', body.rate) : null;
      const place = rate ? placeOf(rate) : null;
      const permission = policy.permissions.rates.approve;
      const extra = { initiatorPersonId: rate?.proposedBy, amountMinor: rate?.amountMinor ?? 0 };
      if (rate && rate.proposedBy === op.actor.personId && core.can(op, permission, place!, { ...extra, initiatorPersonId: rate.proposedBy + ':other' })) {
        return core.refuse(op, 'self_review_refused', 403, place!, rate.id);
      }
      await core.require(op, [permission], place, rate?.id, extra);
      const authority = core.decide(op, permission, place!, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 250);
      if (!decision || !reason) return core.refuse(op, 'invalid_decision', 400, place!, rate!.id);
      return guarded(op, place!, rate!.id, async tx => {
        await activeIn(tx, rate!.institution, rate!.module, ['not_requested', 'suspended']);
        const at = tx.now().toISOString();
        const decided = { status: decision === 'approve' ? 'approved' as const : 'rejected' as const, decidedBy: op.actor.personId, decidedAt: at, decisionReason: reason!,
          authorityReference: authority?.authorityReference ?? '' };
        if (!await tx.update('rates', rate!.id, { status: 'pending' }, decided, ['pending'])) throw new FundRefusal('rate_already_decided', 409);
        await tx.append({ ...core.event(op, 'allowed', place!, rate!.id, { module: rate!.module, target: rate!.target, amountMinor: rate!.amountMinor, effectiveFrom: rate!.effectiveFrom,
          proposedBy: rate!.proposedBy, decision, authorityReference: redactText(decided.authorityReference), decisionReason: redactText(reason!) }), action: 'hospitality.rate.' + decision });
        return { ...rate!, ...decided };
      });
    },
    // With the viewer, a pending price above the viewer's limit carries `aboveLimit` (they hold the power, not at this amount): the Executive Officer decides it.
    async ratesFor(institution: string, module: HospitalityModule, op?: Operation, place?: Place) {
      const rates = (await store.find('rates', { institution, module }, 2000)).sort((a, b) => b.proposedAt.localeCompare(a.proposedAt));
      if (!op || !place) return rates;
      const permission = policy.permissions.rates.approve;
      return rates.map(r => r.status === 'pending' && r.proposedBy !== op.actor.personId && !core.can(op, permission, place, { initiatorPersonId: r.proposedBy, amountMinor: r.amountMinor })
        && core.can(op, permission, place, { initiatorPersonId: r.proposedBy, amountMinor: 0 }) ? { ...r, aboveLimit: true as const } : r);
    },

    // ---- Ministry oversight: per-temple aggregates only (no guest details, no coupon or booking rows). ----
    async ministryView(session: string) {
      const op = await core.operation(session, 'hospitality.oversight.read');
      const scope = ministryScopeOf(op);
      if (!scope || !options.registry.list) return core.refuse(op, 'permission_denied', 403);
      const temples = (await options.registry.list(scope)).filter(t => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction));
      const today = istDay(op.at);
      const rows = await Promise.all(temples.map(async t => {
        const [accommodation, prasada, changes, types, nights, bookings, slots, coupons] = await Promise.all([moduleOf(t.id, 'accommodation'), moduleOf(t.id, 'prasada'),
          store.find('changes', { templeId: t.id, status: 'pending' }, 5), store.find('roomTypes', { institution: t.id, status: 'active' }, 500),
          store.find('nights', { institution: t.id, date: today }, 500), store.find('bookings', { institution: t.id }, 20000),
          store.find('slots', { institution: t.id, date: today }, 500), store.find('coupons', { institution: t.id, date: today }, 20000)]);
        const sum = (list: { amountMinor: number }[]) => list.reduce((s, x) => s + x.amountMinor, 0);
        const live = bookings.filter(b => b.status !== 'cancelled' && b.status !== 'expired');
        return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode }, modules: { accommodation, prasada },
          pending: { accommodation: changes.find(c => c.module === 'accommodation') ?? null, prasada: changes.find(c => c.module === 'prasada') ?? null },
          accommodation: { units: types.reduce((s, x) => s + x.units, 0), occupiedTonight: nights.reduce((s, n) => s + n.booked, 0), blockedTonight: nights.reduce((s, n) => s + n.blocked, 0),
            bookings: live.length, inHouse: live.filter(b => b.status === 'checked_in').length, cancelled: bookings.length - live.length, collectedMinor: sum(live.filter(b => b.payment && b.status !== 'awaiting_payment')),
            refundDueMinor: bookings.reduce((s, b) => s + (b.cancelled?.refundDueMinor ?? 0), 0) },
          prasada: { capacityToday: slots.reduce((s, x) => s + x.capacity, 0), allocatedToday: slots.reduce((s, x) => s + x.allocated, 0), fulfilledToday: slots.reduce((s, x) => s + x.fulfilled, 0),
            coupons: coupons.filter(c => c.status !== 'cancelled' && c.status !== 'expired').length, collectedMinor: sum(coupons.filter(c => c.payment && c.status !== 'cancelled' && c.status !== 'expired' && c.status !== 'awaiting_payment')) } };
      }));
      await store.record(core.event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      const a = op.actor.assignment!;
      return { scope, rows, today, canPropose: grantedPermissions(a).includes('registry.propose'), canDecide: grantedPermissions(a).includes('registry.approve'), personId: op.actor.personId, pending: hospitalityPending };
    },
  };
}
export type HospitalityCore = ReturnType<typeof hospitalityCore>;
// Masked guest display for lists (initials) and masked phone (last two digits).
export { maskName, maskPhone } from './fund-core.ts';

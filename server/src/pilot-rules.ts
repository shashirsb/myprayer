// Pilot rules HX-1 … HX-8 (docs/modules/accommodation-prasada.md): the versioned path from an engineering default to a recorded departmental
// decision. The rules are scoped to a pilot jurisdiction (state scope + district), because the Ministry approvers are jurisdiction-bound.
//
//   1. propose  (registry.propose, Ministry): a new version of one rule, with its text and parameters. One open version per rule.
//   2. review   (registry.approve, a different person from the proposer): a recommendation with a note.
//   3. decide   (registry.approve with a current authority instrument, a person who is neither the proposer nor the reviewer): records the
//               DEPARTMENT's decision with its order reference, order date and the authority that issued it. This system never decides on
//               the department's behalf; the record only carries what the department issued.
//
// An approved version supersedes the earlier approved version of the same rule. Until a rule has an approved version it is shown as pending
// everywhere, and the gates below keep the matching production behaviour off (module activation outside development, live guest ID capture).
import { soleOfficerActor } from './ministry-line.ts';
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { Refusal, hospitalityCore, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import { hospitalityPending } from './hospitality-policy.ts';
import { ritualsPending, validateRitualParameters } from './rituals-policy.ts';
import { sanitationPending, validateSanitationParameters } from './sanitation-policy.ts';
import { governancePending, validateGovernanceParameters } from './governance-policy.ts';
import { festivalPending, validateFestivalParameters } from './festival-policy.ts';
import { institutionalPending, validateInstitutionalParameters } from './institutional-policy.ts';
import { oversightPending, validateOversightParameters } from './oversight-policy.ts';
import { tendersPending, validateTenderParameters } from './tenders-policy.ts';
import { procurementPending, validateProcurementParameters } from './procurement-policy.ts';
import { amenityPending, validateAmenityParameters } from './amenities-policy.ts';
import { heritagePending, validateHeritageParameters } from './heritage-policy.ts';
import { estateRulesPending, validateEstateParameters } from './estate-rules.ts';
import { supportRulesPending, validateSupportParameters } from './grievance-rules.ts';
import { devoteePending, validateDevoteeParameters } from './devotee-services-policy.ts';
import type { HospitalityStore, PilotRuleVersion } from './hospitality-store.ts';
import { grantedPermissions } from './roles.ts';
import { extraFamilies } from './extra-rule-families.ts';
import { istDay } from './settlement.ts';

// Rule families on the same path: HX (accommodation and prasada, module 6), CR (calendar and ritual fulfilment, module 11) and SN
// (cleanliness and sanitation, module 12), FE (Festival Control, module 13), AM (Pilgrim Amenities, module 14), JH (Jewellery & Heritage, module 15), TW (Tenders, module 16), OV (Government Oversight, module 18) and GV (staff and governance, module 17).
// Pre-GCP batch 7 adds further families through src/extra-rule-families.ts (MA asset lifecycle, IA identity and access, RG temple registry).
export type RuleFamily = 'HX' | 'CR' | 'SN' | 'FE' | 'GV' | 'AM' | 'JH' | 'TW' | 'OV' | 'IN' | 'LR' | 'GR' | 'PX' | 'DS' | 'MA' | 'IA' | 'RG' | 'GA' | 'OP';
const families: Record<RuleFamily, { id: string; rule: string }[]> = { HX: hospitalityPending, CR: ritualsPending, SN: sanitationPending, FE: festivalPending, GV: governancePending, AM: amenityPending, JH: heritagePending, TW: tendersPending, OV: oversightPending, IN: institutionalPending, LR: estateRulesPending, GR: supportRulesPending, PX: procurementPending, DS: devoteePending,
  ...Object.fromEntries(extraFamilies.map(f => [f.code, f.pending])) as Record<'MA' | 'IA' | 'RG' | 'GA' | 'OP', { id: string; rule: string }[]> };
const extraFamilyOf = (rule: string) => extraFamilies.find(f => rule.startsWith(f.code + '-'));
export const familyOf = (rule: string): RuleFamily => extraFamilyOf(rule) ? extraFamilyOf(rule)!.code as RuleFamily : rule.startsWith('CR-') ? 'CR' : rule.startsWith('SN-') ? 'SN' : rule.startsWith('FE-') ? 'FE' : rule.startsWith('GV-') ? 'GV' : rule.startsWith('AM-') ? 'AM' : rule.startsWith('JH-') ? 'JH' : rule.startsWith('TW-') ? 'TW' : rule.startsWith('OV-') ? 'OV' : rule.startsWith('IN-') ? 'IN' : rule.startsWith('LR-') ? 'LR' : rule.startsWith('GR-') ? 'GR' : rule.startsWith('PX-') ? 'PX' : rule.startsWith('DS-') ? 'DS' : 'HX';
export const pilotRuleIds = [...hospitalityPending, ...ritualsPending, ...sanitationPending, ...festivalPending, ...governancePending, ...amenityPending, ...heritagePending, ...tendersPending, ...oversightPending, ...institutionalPending, ...estateRulesPending, ...supportRulesPending, ...procurementPending, ...devoteePending, ...extraFamilies.flatMap(f => f.pending)].map(r => r.id);
const scopeKeyOf = (stateScope: string, jurisdiction: string) => stateScope + '|' + jurisdiction;
// Form values arrive as strings: "true"/"false" become booleans and plain whole numbers become numbers.
const paramValue = (v: unknown) => v === 'true' || v === 'false' ? v === 'true' : typeof v === 'string' && /^\d{1,6}$/.test(v) ? Number(v) : typeof v === 'string' ? v.slice(0, 120) : typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'boolean' ? v
  : Array.isArray(v) && v.every(x => typeof x === 'string') ? (v as string[]).slice(0, 12).map(x => x.slice(0, 60)) : undefined;

// The approved state of every rule in one pilot jurisdiction (used by gates and by the pages).
export async function ruleStatus(store: Pick<HospitalityStore, 'find'>, stateScope: string, jurisdiction: string, family: RuleFamily = 'HX') {
  const all = await store.find('rules', { scopeKey: scopeKeyOf(stateScope, jurisdiction) }, 2000);
  return families[family].map(base => {
    const versions = all.filter(v => v.rule === base.id).sort((a, b) => b.version - a.version);
    const approved = versions.find(v => v.status === 'approved') ?? null;
    return { id: base.id, baseline: base.rule, approved, open: versions.find(v => v.open) ?? null, versions };
  });
}
export async function allRulesApproved(store: Pick<HospitalityStore, 'find'>, stateScope: string, jurisdiction: string) {
  return (await ruleStatus(store, stateScope, jurisdiction)).every(r => r.approved);
}
// Guest ID capture parameters from an approved HX-3 version (null while it is pending or does not allow capture).
export async function approvedGuestIdRule(store: Pick<HospitalityStore, 'find'>, stateScope: string, jurisdiction: string) {
  const hx3 = (await ruleStatus(store, stateScope, jurisdiction)).find(r => r.id === 'HX-3')?.approved;
  const p = hx3?.parameters;
  if (!hx3 || !p || p.idCapture !== true || !Array.isArray(p.docTypes) || !p.docTypes.length || typeof p.retentionDays !== 'number' || typeof p.purpose !== 'string') return null;
  return { version: hx3.rule + 'v' + hx3.version, docTypes: p.docTypes as string[], retentionDays: p.retentionDays, purpose: p.purpose, mandatoryAtCheckIn: p.mandatoryAtCheckIn === true };
}

export function makePilotRules(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const P = core.policy.permissions.rules;
  // Ministry scope of the acting assignment: its state scope and (for jurisdiction-bound approvers) district; an operator without a district
  // names the pilot district in the request.
  function scopeOf(op: Operation, body: Record<string, unknown>) {
    const a = op.actor.assignment;
    if (!a) return null;
    const jurisdiction = a.jurisdiction ?? (typeof body.jurisdiction === 'string' && /^[a-z0-9-]{3,64}$/.test(body.jurisdiction) ? body.jurisdiction : null);
    return jurisdiction ? { stateScope: a.institution, jurisdiction } : null;
  }
  async function permit(op: Operation, permission: string, place: { id: string; jurisdiction: string }, record?: string, initiatorPersonId?: string) {
    const decision = core.decide(op, permission, place, initiatorPersonId ? { initiatorPersonId, amountMinor: 0 } : {});
    if (decision) return decision;
    return core.refuse(op, core.reasonFor(op, [permission], place), 403, undefined, record);
  }
  const event = (op: Operation, outcome: 'allowed' | 'denied', record: string, detail: Record<string, string | number | boolean>, action = op.action) =>
    ({ ...core.event(op, outcome, undefined, record, detail, action), institution: op.actor.assignment?.institution });

  return {
    async overview(session: string, query: { jurisdiction?: string | null; family?: RuleFamily } = {}) {
      const op = await core.operation(session, 'hospitality.rules.read');
      const a = op.actor.assignment;
      const scope = scopeOf(op, { jurisdiction: query.jurisdiction ?? undefined });
      const readable = a && ['registry.propose', 'registry.approve', 'oversight.state.read', 'oversight.jurisdiction.read'].some(p => grantedPermissions(a).includes(p));
      if (!scope || !readable) return core.refuse(op, 'permission_denied', 403);
      const family: RuleFamily = query.family && extraFamilies.some(f => f.code === query.family) ? query.family : query.family === 'CR' || query.family === 'SN' || query.family === 'FE' || query.family === 'GV' || query.family === 'AM' || query.family === 'JH' || query.family === 'TW' || query.family === 'OV' || query.family === 'IN' || query.family === 'PX' || query.family === 'DS' ? query.family : 'HX';
      const rules = await ruleStatus(store, scope.stateScope, scope.jurisdiction, family);
      await store.record(event(op, 'allowed', scope.stateScope, { scopeJurisdiction: scope.jurisdiction, family, approved: rules.filter(r => r.approved).length }));
      return { scope, rules, personId: op.actor.personId, can: { propose: grantedPermissions(a!).includes(P.propose), review: grantedPermissions(a!).includes(P.review), decide: grantedPermissions(a!).includes(P.decide) } };
    },
    async propose(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'hospitality.rules.propose');
      const scope = scopeOf(op, body);
      const rule = typeof body.rule === 'string' && pilotRuleIds.includes(body.rule) ? body.rule : null;
      if (!scope) return core.refuse(op, 'jurisdiction_required', 400);
      await permit(op, P.propose, { id: scope.stateScope, jurisdiction: scope.jurisdiction }, rule ?? undefined);
      const ruleText = text(body.text, 20, 1200), reason = text(body.reason, 5, 250);
      const rawParams = body.parameters && typeof body.parameters === 'object' && !Array.isArray(body.parameters) ? body.parameters as Record<string, unknown> : {};
      // CR, SN and FE rules carry typed parameters (src/rituals-policy.ts, src/sanitation-policy.ts, src/festival-policy.ts): every parameter of the rule is validated and
      // stored, defaults filled in.
      const typed = rule && extraFamilyOf(rule) ? extraFamilyOf(rule)!.validate(rule, rawParams) : rule && familyOf(rule) === 'CR' ? validateRitualParameters(rule, rawParams) : rule && familyOf(rule) === 'SN' ? validateSanitationParameters(rule, rawParams) : rule && familyOf(rule) === 'FE' ? validateFestivalParameters(rule, rawParams)
        : rule && familyOf(rule) === 'GV' ? validateGovernanceParameters(rule, rawParams) : rule && familyOf(rule) === 'AM' ? validateAmenityParameters(rule, rawParams) : rule && familyOf(rule) === 'JH' ? validateHeritageParameters(rule, rawParams) : rule && familyOf(rule) === 'TW' ? validateTenderParameters(rule, rawParams) : rule && familyOf(rule) === 'IN' ? validateInstitutionalParameters(rule, rawParams) : rule && familyOf(rule) === 'OV' ? validateOversightParameters(rule, rawParams)
        : rule && familyOf(rule) === 'LR' ? validateEstateParameters(rule, rawParams) : rule && familyOf(rule) === 'GR' ? validateSupportParameters(rule, rawParams) : rule && familyOf(rule) === 'PX' ? validateProcurementParameters(rule, rawParams) : rule && familyOf(rule) === 'DS' ? validateDevoteeParameters(rule, rawParams) : null;
      const parameters = (typed && 'parameters' in typed ? typed.parameters
        : Object.fromEntries(Object.entries(rawParams).slice(0, 20).map(([k, v]) => [k.slice(0, 40), paramValue(v)]).filter(([, v]) => v !== undefined))) as PilotRuleVersion['parameters'];
      const invalid = !rule ? 'invalid_rule' : !ruleText ? 'rule_text_required' : !reason ? 'reason_required' : typed && 'error' in typed ? typed.error : null;
      if (invalid) return core.refuse(op, invalid, 400, undefined, rule ?? undefined, { field: typed && 'error' in typed && typed.field ? typed.field : invalid });
      const scopeKey = scopeKeyOf(scope.stateScope, scope.jurisdiction);
      return core.guarded(op, undefined, rule!, async tx => {
        const versions = await tx.find('rules', { scopeKey, rule });
        const version: PilotRuleVersion = { id: randomUUID(), rule: rule!, version: versions.reduce((m, v) => Math.max(m, v.version), 0) + 1, text: ruleText!, parameters,
          stateScope: scope.stateScope, jurisdiction: scope.jurisdiction, scopeKey, status: 'proposed', open: true, proposedBy: op.actor.personId, proposedAt: tx.now().toISOString(),
          proposalReason: reason!, ...core.synthetic(op) };
        if (await tx.insert('rules', version) === 'duplicate') throw new Refusal('rule_version_already_open', 409, { rule: rule! });
        await tx.append(event(op, 'allowed', version.id, { rule: rule!, version: version.version, scopeJurisdiction: scope.jurisdiction, parameters: Object.keys(parameters).length, reason: redactText(reason!) }));
        return version;
      });
    },
    async review(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'hospitality.rules.review');
      const version = typeof body.version === 'string' && uuidPattern.test(body.version) ? await store.get('rules', body.version) : null;
      if (!version) return core.refuse(op, 'rule_version_not_found', 404);
      await permit(op, P.review, { id: version.stateScope, jurisdiction: version.jurisdiction }, version.id, version.proposedBy);
      // ML-1: the sole Ministry officer proposes, reviews and records the decision himself (src/ministry-line.ts).
      if (version.proposedBy === op.actor.personId && !soleOfficerActor(op.actor)) return core.refuse(op, 'self_review_refused', 403, undefined, version.id);
      const recommendation = body.recommendation === 'approve' || body.recommendation === 'reject' ? body.recommendation as 'approve' | 'reject' : null;
      const note = text(body.note, 5, 500);
      if (!recommendation || !note) return core.refuse(op, 'invalid_review', 400, undefined, version.id);
      return core.guarded(op, undefined, version.id, async tx => {
        const review = { by: op.actor.personId, at: tx.now().toISOString(), recommendation, note };
        if (!await tx.update('rules', version.id, { status: 'proposed' }, { status: 'reviewed', review })) throw new Refusal('rule_not_awaiting_review', 409);
        await tx.append(event(op, 'allowed', version.id, { rule: version.rule, version: version.version, recommendation, proposedBy: version.proposedBy, note: redactText(note) }));
        return { ...version, status: 'reviewed' as const, review };
      });
    },
    // Records the department's decision (never made by this system): order reference, order date and issuing authority are mandatory.
    async decide(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'hospitality.rules.decide');
      const version = typeof body.version === 'string' && uuidPattern.test(body.version) ? await store.get('rules', body.version) : null;
      if (!version) return core.refuse(op, 'rule_version_not_found', 404);
      const authority = await permit(op, P.decide, { id: version.stateScope, jurisdiction: version.jurisdiction }, version.id, version.proposedBy);
      if ((version.proposedBy === op.actor.personId || version.review?.by === op.actor.personId) && !soleOfficerActor(op.actor)) return core.refuse(op, 'self_review_refused', 403, undefined, version.id);
      const outcome = body.outcome === 'approved' || body.outcome === 'rejected' ? body.outcome as 'approved' | 'rejected' : null;
      const orderReference = text(body.orderReference, 3, 80), issuingAuthority = text(body.authority, 3, 120), note = text(body.note, 5, 500);
      const orderDate = validDay(body.orderDate) ? body.orderDate : null;
      const invalid = !outcome ? 'invalid_decision' : !orderReference ? 'order_reference_required' : !orderDate || orderDate > istDay(core.clock()) ? 'invalid_order_date'
        : !issuingAuthority ? 'issuing_authority_required' : !note ? 'note_required' : null;
      if (invalid) return core.refuse(op, invalid, 400, undefined, version.id, { field: invalid });
      return core.guarded(op, undefined, version.id, async tx => {
        const at = tx.now().toISOString();
        const decision = { by: op.actor.personId, at, outcome: outcome!, orderReference: orderReference!, orderDate: orderDate!, authority: issuingAuthority!, note: note! };
        // A decision recorded by a synthetic (local demo) account marks the version synthetic: never production-eligible.
        if (!await tx.update('rules', version.id, { status: 'reviewed' }, { status: outcome!, decision, ...core.synthetic(op) }, ['open'])) throw new Refusal('rule_not_reviewed', 409);
        if (outcome === 'approved') {
          const earlier = (await tx.find('rules', { scopeKey: version.scopeKey, rule: version.rule, status: 'approved' })).filter(v => v.id !== version.id);
          for (const v of earlier) await tx.update('rules', v.id, { status: 'approved' }, { status: 'superseded' });
        }
        await tx.append(event(op, 'allowed', version.id, { rule: version.rule, version: version.version, outcome: outcome!, proposedBy: version.proposedBy, reviewedBy: version.review?.by ?? '',
          orderReference: redactText(orderReference!), orderDate: orderDate!, issuingAuthority: redactText(issuingAuthority!), authorityReference: redactText(authority.authorityReference ?? '') },
          'hospitality.rules.' + (outcome === 'approved' ? 'approve' : 'reject')));
        return { ...version, status: outcome!, decision };
      });
    },
  };
}
export type PilotRules = ReturnType<typeof makePilotRules>;

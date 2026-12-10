// A family of departmental rules as configurable, versioned policy, on the same Ministry pilot-rule path as CR, SN, FE and AM
// (src/pilot-rules.ts). Used by pre-GCP batch 5 (LR for module 9, GR for module 10) and batch 7 (MA, IA, GA, OP, RG and others through
// src/extra-rule-families.ts). Each rule carries a PROPOSED engineering value, its rationale and the approver the department must name, and its
// typed parameters are validated when a Ministry operator proposes a version. This system never decides on the department's behalf. Which
// value applies:
//   - an approved version recorded from a departmental order                  → that version's parameters ("approved");
//   - an approved version recorded by synthetic accounts in local development → its parameters, labelled "approved-synthetic-fixture"
//     (never production-eligible);
//   - otherwise the engineering default, labelled "demo-default" (never usable in production).
// In production a family with a missing rule is not ready, and the module code refuses the gated actions.
import { departmental } from './rituals-policy.ts';
import type { RuleSource } from './rituals-policy.ts';

export type Spec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool' } | { type: 'list'; options: [string, string][]; minItems: number });
export type ParamSpec = Spec;
export type FamilyRule<S> = { id: string; title: string; rule: string; rationale: string; approver: string; parameters: Partial<Record<keyof S & string, Spec>> };
type ApprovedVersion = { rule: string; version: number; status: string; parameters?: Record<string, unknown>; synthetic?: boolean; decision?: { orderReference: string; orderDate: string; authority: string } };
export type FamilySettings<S> = { settings: S; sources: Record<string, RuleSource>; missing: string[]; productionReady: boolean; policy: { version: string; source: 'approved' | 'mixed' | 'demo-default' } };
type RuleStore = { find(kind: 'rules', filter: Record<string, unknown>, limit?: number): Promise<ApprovedVersion[]> };

// `check` (optional) validates parameters across fields once each field is valid; it returns the offending field or null.
export function ruleFamily<S extends Record<string, unknown>>(code: string, version: string, rules: FamilyRule<S>[], defaults: S,
  check?: (ruleId: string, parameters: Record<string, string | number | boolean | string[]>) => string | null) {
  const prefix = code;
  const ids = rules.map(r => r.id);
  const pending = rules.map(r => ({ id: r.id, rule: r.rule }));
  function validate(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
    const rule = rules.find(r => r.id === ruleId);
    if (!rule) return { error: 'invalid_rule' };
    const out: Record<string, string | number | boolean | string[]> = {};
    for (const [key, spec] of Object.entries(rule.parameters) as [string, Spec][]) {
      const v = raw[key], d = defaults[key];
      if (v === undefined || v === '') { out[key] = d as never; continue; }
      if (spec.type === 'int') {
        // Up to nine digits; the rule's own min and max bound the value.
        const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,9}$/.test(v.trim()) ? Number(v.trim()) : NaN;
        if (!Number.isInteger(n) || n < spec.min || n > spec.max) return { error: 'invalid_parameters', field: key };
        out[key] = n;
      } else if (spec.type === 'bool') {
        if (v !== true && v !== false && v !== 'true' && v !== 'false') return { error: 'invalid_parameters', field: key };
        out[key] = v === true || v === 'true';
      } else {
        const list = (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(x => String(x).trim()).filter(Boolean);
        if (list.some(x => !spec.options.some(([k]) => k === x)) || new Set(list).size < spec.minItems) return { error: 'invalid_parameters', field: key };
        out[key] = [...new Set(list)];
      }
    }
    const problem = check?.(ruleId, out);
    return problem ? { error: 'invalid_parameters', field: problem } : { parameters: out };
  }
  function settings(approved: ApprovedVersion[], production: boolean): FamilySettings<S> {
    const values = { ...defaults } as Record<string, unknown>;
    const sources: Record<string, RuleSource> = {};
    const missing: string[] = [];
    for (const rule of rules) {
      const v = approved.filter(x => x.rule === rule.id && x.status === 'approved').sort((a, b) => b.version - a.version)[0];
      const usable = v && (departmental(v) || !production);
      if (!v || !departmental(v)) missing.push(rule.id);
      if (usable) {
        const checked = validate(rule.id, (v.parameters ?? {}) as Record<string, unknown>);
        if ('parameters' in checked) Object.assign(values, checked.parameters);
        sources[rule.id] = { state: departmental(v) ? 'approved' : 'approved-synthetic-fixture', version: v.version, ...(v.decision ? { orderReference: v.decision.orderReference, orderDate: v.decision.orderDate, authority: v.decision.authority } : {}) };
      } else sources[rule.id] = { state: 'demo-default' };
    }
    return { settings: values as S, sources, missing, productionReady: missing.length === 0, policy: { version,
      source: missing.length === 0 ? 'approved' : Object.values(sources).some(x => x.state !== 'demo-default') ? 'mixed' : 'demo-default' } };
  }
  async function approvedFor(store: RuleStore, stateScope: string, jurisdiction: string) {
    return (await store.find('rules', { scopeKey: stateScope + '|' + jurisdiction, status: 'approved' }, 2000)).filter(v => v.rule.startsWith(code + '-'));
  }
  // The effective settings for one temple's district, read from the shared pilot-rule store.
  async function forDistrict(store: RuleStore, stateScope: string, jurisdiction: string, production: boolean) {
    return settings(await approvedFor(store, stateScope, jurisdiction), production);
  }
  async function forTemple(store: RuleStore, t: { stateScope: string; jurisdiction: string }, production: boolean) {
    return forDistrict(store, t.stateScope, t.jurisdiction, production);
  }
  return { code, prefix, version, rules, ids, pending, defaults, validate, settings, forDistrict, forTemple };
}
export type RuleFamilyDef = ReturnType<typeof ruleFamily>;
export type { RuleSource };

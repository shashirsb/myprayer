// Generic departmental rule family (pre-GCP batch 7). The same shape the module families use (src/heritage-policy.ts and others): each rule has
// a PROPOSED value (the engineering default), a rationale and the approver the department must name, and its typed parameters are validated
// when a Ministry operator proposes a version on the pilot-rule path (src/pilot-rules.ts). This system never decides on the department's
// behalf; an approved version recorded by synthetic accounts in local development is labelled "approved-synthetic-fixture" and is never
// production-eligible. Settings resolve as: departmental approved version → its parameters; synthetic approved version (development only) →
// its parameters; otherwise the engineering default ("demo-default", development only). In production a family with a missing rule is not
// ready, and the module code refuses the gated actions.
import { departmental } from './rituals-policy.ts';
import type { RuleSource } from './rituals-policy.ts';

export type ParamSpec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool' } | { type: 'list'; options: [string, string][]; minItems: number });
export type FamilyRule<S> = { id: string; title: string; rule: string; rationale: string; approver: string; parameters: Partial<Record<keyof S & string, ParamSpec>> };
type ApprovedVersion = { rule: string; version: number; status: string; parameters?: Record<string, unknown>; synthetic?: boolean; decision?: { orderReference: string; orderDate: string; authority: string } };

export function ruleFamily<S extends Record<string, string | number | boolean | string[]>>(code: string, version: string, rules: FamilyRule<S>[], defaults: S,
  check?: (ruleId: string, parameters: Record<string, string | number | boolean | string[]>) => string | null) {
  const ids = rules.map(r => r.id);
  const pending = rules.map(r => ({ id: r.id, rule: r.rule }));
  function validate(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
    const rule = rules.find(r => r.id === ruleId);
    if (!rule) return { error: 'invalid_rule' };
    const out: Record<string, string | number | boolean | string[]> = {};
    for (const [key, spec] of Object.entries(rule.parameters) as [string, ParamSpec][]) {
      const v = raw[key], d = defaults[key];
      if (v === undefined || v === '') { out[key] = d; continue; }
      if (spec.type === 'int') {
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
  function settings(approved: ApprovedVersion[], production: boolean) {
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
      source: missing.length === 0 ? 'approved' as const : Object.values(sources).some(s => s.state !== 'demo-default') ? 'mixed' as const : 'demo-default' as const } };
  }
  // The effective settings for one temple's district, read from the pilot-rule store.
  async function forDistrict(store: { find(kind: 'rules', filter: Record<string, unknown>, limit?: number): Promise<ApprovedVersion[]> }, stateScope: string, jurisdiction: string, production: boolean) {
    const approved = (await store.find('rules', { scopeKey: stateScope + '|' + jurisdiction, status: 'approved' }, 2000)).filter(v => v.rule.startsWith(code + '-'));
    return settings(approved, production);
  }
  return { code, version, rules, ids, pending, defaults, validate, settings, forDistrict };
}
export type RuleFamilyDef = ReturnType<typeof ruleFamily>;

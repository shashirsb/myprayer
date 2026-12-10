// Assistive helpers (SH-05, pre-GCP batch 11), PROVISIONAL: a framework for blueprint AI helpers with two helpers chosen by Shashi on
// 2026-12-10 until the blueprint list is confirmed.
//   grievance-triage      suggests a category and priority for a devotee complaint, with the cues that led to it;
//   grievance-duplicates  lists open complaints of the same temple that look the same.
// Controls: the help desk of the case's own temple runs a helper (scoped access); the model is local and deterministic (src/assistive-model.ts)
// and reads the complaint text with phone numbers, e-mail addresses and long numbers removed, never the devotee's name or contact; each helper
// version is measured on its labelled synthetic set and refused below AI-1's accuracy; a suggestion changes nothing until a person accepts,
// overrides (with the chosen value and a reason) or dismisses it (AI-2), and undecided ones expire. Evidence records the helper, version,
// suggested values and the decision, never complaint text. Rules AI-1 … AI-3 (src/assistive-policy.ts) are proposed values.
import { randomUUID } from 'node:crypto';
import { assistiveFamily, helperLabels } from './assistive-policy.ts';
import type { AssistiveSettings } from './assistive-policy.ts';
import { duplicatesVersion, evaluateDuplicates, evaluateTriage, similarityPercent, tokens, triage, triageVersion } from './assistive-model.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { grievancePolicy } from './grievance-policy.ts';
import type { Priority } from './grievance-policy.ts';
import { Refusal, Retry, addDays, hospitalityCore, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { GrievanceCase, HelperSuggestion, HospitalityStore } from './hospitality-store.ts';
import { istDay } from './settlement.ts';

const ROUTE = grievancePolicy.permissions.route, READ = [ROUTE, 'audit.read', 'temple.operations.read'];
const defaults = new Map(grievancePolicy.categories.map(([id, , , p]) => [id, p]));
const categoryIds = new Set(grievancePolicy.categories.map(([id]) => id));
const priorities: Priority[] = ['urgent', 'high', 'normal'];
const entry = (by: string, at: string, action: string) => ({ at, by, action });
const openCase = (c: GrievanceCase) => c.status !== 'resolved';
export const helperIds = helperLabels.map(([k]) => k);

export function makeAssistiveHelpers(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, readAs } = core;
  const production = !!options.production;
  const settingsOf = async (institution: string) => {
    const t = await options.registry.temple(institution);
    return assistiveFamily.forDistrict(store as never, t?.stateScope ?? '', t?.jurisdiction ?? '', production);
  };
  async function gate(op: Operation, place: Place, record?: string) {
    const s = await settingsOf(place.id);
    if (production && !s.productionReady) return refuse(op, 'assistive_rules_pending', 409, place, record, { missing: s.missing.join(',') });
    return s.settings as AssistiveSettings;
  }
  const evaluation = (helper: string, s: AssistiveSettings) => helper === 'grievance-triage' ? evaluateTriage(defaults) : evaluateDuplicates(s.duplicateSimilarityPercent);
  const versionOf = (helper: string) => helper === 'grievance-triage' ? triageVersion : duplicatesVersion;

  async function suggest(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'assist.suggest');
    const helper = typeof body.helper === 'string' && helperIds.includes(body.helper) ? body.helper : null;
    const doc = typeof body.case === 'string' && uuidPattern.test(body.case) ? await store.get('grievances', body.case) : null;
    await require(op, [ROUTE], doc ? placeOf(doc) : null, typeof body.case === 'string' ? body.case.slice(0, 64) : undefined);
    const c = doc!, place = placeOf(c);
    const s = await gate(op, place, c.id);
    if (!helper) return refuse(op, 'invalid_helper', 400, place, c.id, { case: c.id });
    if (!s.enabledHelpers.includes(helper)) return refuse(op, 'helper_not_enabled', 409, place, c.id, { case: c.id, helper });
    const ev = evaluation(helper, s);
    if (ev.accuracyPercent < s.minimumAccuracyPercent) return refuse(op, 'helper_below_accuracy', 409, place, c.id, { case: c.id, helper, accuracyPercent: ev.accuracyPercent, minimumPercent: s.minimumAccuracyPercent });
    if (!openCase(c)) return refuse(op, 'case_resolved', 409, place, c.id, { case: c.id, helper });
    // AI-3: only this temple's records, only the complaint text, redacted inside the model.
    let suggestion: HelperSuggestion['suggestion'], explanation: string[], confidencePercent: number;
    if (helper === 'grievance-triage') {
      const t = triage(c.description, defaults);
      suggestion = { category: t.category, priority: t.priority }; explanation = t.explanation; confidencePercent = t.confidencePercent;
    } else {
      const mine = tokens(c.description), since = addDays(istDay(op.at), -s.duplicateWindowDays);
      const others = (await store.find('grievances', { institution: c.institution }, 5000)).filter(o => o.id !== c.id && openCase(o) && o.receivedAt.slice(0, 10) >= since);
      const dups = others.map(o => ({ id: o.id, number: o.number, similarityPercent: similarityPercent(mine, tokens(o.description)) }))
        .filter(x => x.similarityPercent >= s.duplicateSimilarityPercent).sort((a, b) => b.similarityPercent - a.similarityPercent).slice(0, 5);
      suggestion = { duplicates: dups }; explanation = dups.length ? [`${dups.length} open case(s) at or above ${s.duplicateSimilarityPercent}% word overlap`] : ['no open case looks the same'];
      confidencePercent = dups[0]?.similarityPercent ?? 0;
    }
    const at = op.at.toISOString(), me = op.actor.personId;
    return guarded(op, place, c.id, async tx => {
      const [pending] = await tx.find('helperSuggestions', { institution: c.institution, helper, subjectId: c.id, open: true });
      if (pending && pending.expiresAt > at) { await tx.append(event(op, 'allowed', place, pending.id, { case: c.id, helper, replayed: true })); return { suggestion: pending, replayed: true }; }
      if (pending && !await tx.update('helperSuggestions', pending.id, { version: pending.version, status: 'pending' }, { status: 'expired', version: pending.version + 1, history: [...pending.history, entry('system', at, 'expired')] }, ['open'])) throw new Retry();
      const doc: HelperSuggestion = { id: randomUUID(), institution: c.institution, jurisdiction: c.jurisdiction, helper, helperVersion: versionOf(helper), subjectKind: 'grievance', subjectId: c.id, subjectNumber: c.number,
        open: true, suggestion, explanation, confidencePercent, evaluation: { accuracyPercent: ev.accuracyPercent, cases: ev.cases }, requestedBy: me, requestedRole: op.actor.assignment!.role, requestedAt: at,
        expiresAt: new Date(op.at.getTime() + s.suggestionExpiryDays * 86_400_000).toISOString(), status: 'pending', version: 1, history: [entry(me, at, 'suggested')], ...synthetic(op) };
      if (await tx.insert('helperSuggestions', doc) === 'duplicate') throw new Retry();
      await tx.append(event(op, 'allowed', place, doc.id, { case: c.id, caseNumber: c.number, helper, helperVersion: doc.helperVersion, confidencePercent,
        ...(suggestion.category ? { category: suggestion.category, priority: suggestion.priority! } : { duplicates: suggestion.duplicates!.length }) }));
      return { suggestion: doc, replayed: false };
    });
  }

  // AI-2: a person decides. Accept takes the suggestion as it is; override records the value chosen instead (and why); dismiss sets it aside.
  async function review(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'assist.review');
    const doc = typeof body.suggestion === 'string' && uuidPattern.test(body.suggestion) ? await store.get('helperSuggestions', body.suggestion) : null;
    await require(op, [ROUTE], doc ? placeOf(doc) : null, typeof body.suggestion === 'string' ? body.suggestion.slice(0, 64) : undefined);
    const sg = doc!, place = placeOf(sg), at = op.at.toISOString(), me = op.actor.personId;
    await gate(op, place, sg.id);
    const outcome = body.decision === 'accept' ? 'accepted' as const : body.decision === 'override' ? 'overridden' as const : body.decision === 'dismiss' ? 'dismissed' as const : null;
    const reason = text(body.reason, 5, 250);
    const category = typeof body.category === 'string' && categoryIds.has(body.category) ? body.category : null;
    const priority = typeof body.priority === 'string' && (priorities as string[]).includes(body.priority) ? body.priority : null;
    const duplicateOf = typeof body.duplicateOf === 'string' ? body.duplicateOf : null;
    const triageHelper = sg.helper === 'grievance-triage';
    const invalid = !outcome ? 'invalid_decision' : outcome !== 'accepted' && !reason ? 'reason_required'
      : outcome === 'overridden' && triageHelper && (!category || !priority) ? 'override_value_required'
      : outcome === 'overridden' && !triageHelper ? 'override_not_applicable'
      : outcome === 'accepted' && !triageHelper && !(duplicateOf && sg.suggestion.duplicates?.some(d => d.id === duplicateOf)) ? 'duplicate_choice_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, sg.id, { helper: sg.helper, field: invalid });
    if (sg.status !== 'pending' || sg.expiresAt <= at) return refuse(op, sg.status !== 'pending' ? 'suggestion_already_decided' : 'suggestion_expired', 409, place, sg.id, { helper: sg.helper, status: sg.status });
    return guarded(op, place, sg.id, async tx => {
      const final = outcome === 'overridden' ? { category: category!, priority: priority! } : outcome === 'accepted' ? (triageHelper ? { category: sg.suggestion.category, priority: sg.suggestion.priority } : { duplicateOf: duplicateOf! }) : undefined;
      const decision = { by: me, role: op.actor.assignment!.role, at, outcome: outcome!, ...(reason ? { reason } : {}), ...(final ? { final } : {}) };
      if (!await tx.update('helperSuggestions', sg.id, { version: sg.version, status: 'pending' }, { status: outcome!, decision, version: sg.version + 1, history: [...sg.history, entry(me, at, outcome!)] }, ['open'])) {
        throw new Refusal('suggestion_already_decided', 409);
      }
      await tx.append(event(op, 'allowed', place, sg.id, { case: sg.subjectId, helper: sg.helper, helperVersion: sg.helperVersion, decision: outcome!, requestedBy: sg.requestedBy,
        ...(final?.category ? { category: final.category, priority: final.priority! } : {}), ...(final?.duplicateOf ? { duplicateOf: final.duplicateOf } : {}), ...(reason ? { reason: redactText(reason, 250) } : {}) }));
      return { suggestion: { ...sg, status: outcome!, decision } };
    });
  }

  // Helpers, their evaluation on the labelled sets, the rule sources, and the temple's suggestions with how staff decided (measurement in use).
  async function overview(session: string, query: { case?: string | null } = {}) {
    const op = await operation(session, 'assist.read');
    const { temple, place } = await core.ownTemple(op, READ, true);
    const eff = await settingsOf(temple.id);
    const s = eff.settings as AssistiveSettings;
    const all = (await store.find('helperSuggestions', { institution: temple.id }, 5000)).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
    const now = op.at.toISOString();
    const shown = all.filter(x => !query.case || x.subjectId === query.case).slice(0, 100).map(x => x.status === 'pending' && x.expiresAt <= now ? { ...x, status: 'expired' as const } : x);
    const helpers = helperLabels.map(([id, label]) => {
      const ev = evaluation(id, s), mine = all.filter(x => x.helper === id && x.decision);
      return { id, label, version: versionOf(id), enabled: s.enabledHelpers.includes(id), evaluation: ev, passes: ev.accuracyPercent >= s.minimumAccuracyPercent,
        decided: mine.length, accepted: mine.filter(x => x.status === 'accepted').length, overridden: mine.filter(x => x.status === 'overridden').length, dismissed: mine.filter(x => x.status === 'dismissed').length };
    });
    const cases = can(op, ROUTE, place) ? (await store.find('grievances', { institution: temple.id }, 2000)).filter(openCase).map(c => ({ id: c.id, number: c.number, category: c.category, priority: c.priority, status: c.status })) : [];
    await store.record(event(op, 'allowed', place, temple.id, { suggestions: shown.length }));
    return { temple: { id: temple.id, name: temple.name }, today: istDay(op.at), me: op.actor.personId, settings: s, sources: eff.sources, missing: eff.missing, productionReady: eff.productionReady,
      helpers, suggestions: shown, cases, can: { run: can(op, ROUTE, place), audit: can(op, 'audit.read', place, readAs(op)) } };
  }
  return { suggest, review, overview };
}
export type AssistiveHelpers = ReturnType<typeof makeAssistiveHelpers>;

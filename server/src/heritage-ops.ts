import { itmsIdentity } from './temple-profile.ts';
// Jewellery & Heritage (Module 15), part 2: periodic inventory and condition inspections (JH-5), discrepancy follow-up (JH-6), insurance cover and
// renewal with a simulated insurer (JH-7), loss, theft and damage incidents (JH-8), the daily sweep, the register and detail views, and the
// jurisdiction-scoped read-only Ministry view (JH-9). Shares the context, gates, numbering and evidence of src/heritage.ts.
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { FundRefusal, Retry, text, uuidPattern } from './fund-core.ts';
import type { Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import type { DiscrepancyKind, HeritageCoverage, HeritageDiscrepancy, HeritageIncident, HeritageInspection, HeritageIssue, InspectionLine, Valuable } from './funds-store.ts';
import { addDays, validDay } from './hospitality-core.ts';
import { P, grams, istLocal, milligrams } from './heritage.ts';
import type { HeritageContext } from './heritage.ts';
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { istDay } from './settlement.ts';
import { conditionLabels, conditionRank } from './heritage-policy.ts';

const placeOf = (o: { institution: string; jurisdiction?: string }): Place => ({ id: o.institution, jurisdiction: o.jurisdiction });
const keyPattern = /^[A-Za-z0-9_-]{8,80}$/;
const referencePattern = /^[A-Za-z0-9][A-Za-z0-9/._: -]{2,63}$/;
const conditionOf = (v: unknown) => typeof v === 'string' && conditionLabels.some(([k]) => k === v) ? v as NonNullable<Valuable['condition']> : null;
// Items an inspection covers: in the register and physically somewhere (not awaiting first custody, disposed or written off).
const inScope: Valuable['status'][] = ['in_custody', 'transfer_pending', 'disposal_pending', 'issued', 'lost'];
const live: Valuable['status'][] = ['awaiting_custody', 'in_custody', 'transfer_pending', 'disposal_pending', 'issued'];
const openIssue: HeritageIssue['status'][] = ['handed_over', 'issued', 'return_offered'];

export function makeHeritageOps(ctx: HeritageContext) {
  const { store, hosp, options, operation, event, refuse, guarded, can, require, gate, numberFor, stepValuable, stepRecord, facts, synthetic, loadValuable, loadRecord, notify, people, activeIn, valueOf, entry, systemEvent, lineageEvents, reader, settingsOf, templeOf, moduleState, readAs } = ctx;
  const production = ctx.production;

  // Raises a discrepancy for one item inside the caller's transaction (idempotent per source line and kind) and returns it when new.
  async function raise(tx: Parameters<Parameters<typeof store.transact>[0]>[0], op: Operation, v: Valuable, kind: DiscrepancyKind, source: HeritageDiscrepancy['source'], facts_: HeritageDiscrepancy['facts'],
    s: Awaited<ReturnType<typeof settingsOf>>['settings'], owner: string) {
    const at = tx.now().toISOString();
    const place = placeOf(v);
    const d: HeritageDiscrepancy = { id: randomUUID(), institution: v.institution, jurisdiction: v.jurisdiction, number: await numberFor(tx, v.institution, 'JDS'), sourceKey: `${source.kind}:${source.id}:${v.id}:${kind}`,
      source, valuableId: v.id, registerNumber: v.registerNumber ?? v.id, kind, facts: facts_, owner, raisedAt: at, dueDay: addDays(istDay(tx.now()), s.discrepancyResponseDays), status: 'open', open: true,
      valueMinor: valueOf(v), version: 1, history: [entry(op.actor.personId, at, 'raised', { kind })], ...synthetic(op) };
    if (valueOf(v) >= s.ministryEscalationRupees * 100) { d.escalation = 'ministry'; d.escalatedAt = at; }
    if (await tx.insert('heritageDiscrepancies', d) === 'duplicate') return null;
    await tx.append(event(op, 'allowed', place, d.id, { discrepancyNumber: d.number, valuable: v.id, registerNumber: d.registerNumber, kind, source: source.number, ...facts_, ...(d.escalation ? { escalation: d.escalation } : {}) }, 'heritage.discrepancy.raise'));
    return d;
  }
  async function missingAlert(tx: Parameters<Parameters<typeof store.transact>[0]>[0], v: Valuable, s: { ministryEscalationRupees: number }, at: string) {
    const sourceKey = 'valuable:' + v.id;
    const [open] = await tx.find('alerts', { institution: v.institution, sourceKey, open: true });
    if (open) return;
    const level = valueOf(v) >= s.ministryEscalationRupees * 100 ? 'ministry' as const : 'temple' as const;
    await tx.insert('alerts', { id: randomUUID(), institution: v.institution, jurisdiction: v.jurisdiction, sourceKey, source: { kind: 'valuable_missing', id: v.id, ref: v.registerNumber ?? v.id },
      ...(v.valuation ? { amountMinor: v.valuation.valueMinor } : {}), level, status: 'open', open: true, raisedAt: at, ...(level === 'ministry' ? { escalatedAt: at } : {}), ...(v.synthetic ? { synthetic: true } : {}) });
  }
  async function resolveAlert(tx: Parameters<Parameters<typeof store.transact>[0]>[0], v: Valuable, at: string) {
    const [open] = await tx.find('alerts', { institution: v.institution, sourceKey: 'valuable:' + v.id, open: true });
    if (open) await tx.update('alerts', open.id, { open: true }, { status: 'resolved', resolvedAt: at }, ['open']);
  }
  // Insurance state of one item on a day, from the bound covers that include it.
  const coverState = (v: Pick<Valuable, 'id' | 'valuation'>, covers: HeritageCoverage[], today: string, s: { insureAboveRupees: number; renewalNoticeDays: number }) => {
    const mine = covers.filter(c => c.items.includes(v.id) && ['bound', 'renewed'].includes(c.status));
    const active = mine.find(c => c.startDay <= today && c.endDay >= today);
    const needs = valueOf(v) > s.insureAboveRupees * 100;
    if (active) {
      const renewed = covers.some(c => c.renewalOf === active.id && c.status !== 'rejected');
      const left = Math.round((Date.parse(active.endDay) - Date.parse(today)) / 86_400_000);
      return { state: left <= s.renewalNoticeDays && !renewed ? 'renewal_due' as const : 'covered' as const, coverId: active.id, coverNumber: active.number, endDay: active.endDay, daysLeft: left, needs };
    }
    return { state: mine.length ? 'expired' as const : needs ? 'uninsured' as const : 'not_required' as const, coverId: null, coverNumber: null, endDay: mine.map(c => c.endDay).sort().at(-1) ?? null, daysLeft: null, needs };
  };
  const underInsured = (c: HeritageCoverage, items: Valuable[]) => c.sumInsuredMinor < items.filter(i => c.items.includes(i.id)).reduce((n, i) => n + valueOf(i), 0);

  return {
    // ---- JH-5: inspections ----
    async startInspection(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.inspection.start');
      const institution = op.actor.assignment?.institution;
      const temple = institution ? await options.registry.temple(institution) : null;
      if (!temple) return refuse(op, op.actor.assignment ? 'permission_denied' : 'assignment_required', 403);
      const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
      await require(op, [...P.inspect], place, temple.id);
      const { s } = await gate(op, temple.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, temple.id);
      const replay = (await store.find('heritageInspections', { institution: temple.id, requestKey }, 1))[0];
      if (replay) return { inspection: replay, replayed: true };
      const today = istDay(op.at);
      const all = body.scope === 'all';
      const items = (await store.find('valuables', { institution: temple.id }, 20000)).filter(v => inScope.includes(v.status)
        && (all || !v.lastInspectedAt || Date.parse(today) - Date.parse(istDay(new Date(v.lastInspectedAt))) > (s.settings.inspectionIntervalDays - 1) * 86_400_000));
      if (!items.length) return refuse(op, 'nothing_to_inspect', 409, place, temple.id);
      if (!s.settings.inspectorMayHoldItems && items.some(v => v.custodian === op.actor.personId)) return refuse(op, 'inspector_holds_items', 403, place, temple.id);
      return guarded(op, place, temple.id, async tx => {
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const lines: InspectionLine[] = items.sort((a, b) => (a.registerNumber ?? '').localeCompare(b.registerNumber ?? '')).map(v => ({ valuableId: v.id, registerNumber: v.registerNumber ?? v.id,
          expected: { ...(v.location ? { location: v.location } : {}), ...(v.weightMilligrams !== undefined ? { weightMilligrams: v.weightMilligrams } : {}), ...(v.condition ? { condition: v.condition } : {}), status: v.status, ...(v.custodian ? { custodian: v.custodian } : {}) } }));
        const doc: HeritageInspection = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: await numberFor(tx, temple.id, 'JIN'), requestKey, inspector: op.actor.personId,
          startedAt: at, dueItems: lines.length, status: 'open', open: true, lines, version: 1, history: [entry(op.actor.personId, at, 'started', { items: lines.length })], ...synthetic(op) };
        if (await tx.insert('heritageInspections', doc) === 'duplicate') {
          const again = (await tx.find('heritageInspections', { institution: temple.id, requestKey }))[0];
          if (again) return { inspection: again, replayed: true };
          throw new FundRefusal('inspection_already_open', 409);
        }
        await tx.append(event(op, 'allowed', place, doc.id, { inspectionNumber: doc.number, items: lines.length, scope: all ? 'all' : 'due' }));
        return { inspection: doc, replayed: false };
      });
    },
    async recordLine(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.inspection.record');
      const insp = await loadRecord(op, 'heritageInspections', body.inspection, P.inspect) as HeritageInspection;
      const place = placeOf(insp);
      const { s } = await gate(op, insp.institution, insp.id);
      if (insp.inspector !== op.actor.personId) return refuse(op, 'not_inspector', 403, place, insp.id);
      if (insp.status !== 'open') return refuse(op, 'invalid_inspection_state', 409, place, insp.id, { status: insp.status });
      const line = insp.lines.find(l => l.valuableId === body.valuable);
      if (!line) return refuse(op, 'item_not_in_inspection', 404, place, insp.id);
      if (line.outcome) return refuse(op, 'line_already_recorded', 409, place, insp.id, { registerNumber: line.registerNumber });
      const outcome = body.outcome === 'present' || body.outcome === 'missing' || body.outcome === 'out_on_issue' ? body.outcome : null;
      const weight = body.weight === undefined || body.weight === '' ? undefined : milligrams(body.weight);
      const condition = body.condition === undefined || body.condition === '' ? undefined : conditionOf(body.condition);
      const location = typeof body.location === 'string' && body.location.trim() ? text(body.location, 3, 120) : undefined;
      const note = typeof body.note === 'string' && body.note.trim() ? text(body.note, 3, 300) : undefined;
      if (!outcome || weight === null || condition === null || location === null || note === null || (outcome === 'present' && (!condition || !location || (line.expected.weightMilligrams !== undefined && weight === undefined)))
        || (outcome === 'missing' && !note)) return refuse(op, 'invalid_inspection_line', 400, place, insp.id, { registerNumber: line.registerNumber });
      return guarded(op, place, insp.id, async tx => {
        await activeIn(tx, insp.institution);
        const at = tx.now().toISOString();
        const v = (await tx.get('valuables', line.valuableId))!;
        const raised: HeritageDiscrepancy[] = [];
        const src = { kind: 'inspection' as const, id: insp.id, number: insp.number };
        const owner = v.custodian ?? v.recordedBy;
        const add = async (kind: DiscrepancyKind, f: Record<string, string | number>) => { const d = await raise(tx, op, v, kind, src, f, s.settings, owner); if (d) raised.push(d); };
        const exp = line.expected;
        if (outcome === 'missing') await add('missing', { expectedStatus: exp.status, ...(exp.location ? { expectedLocation: exp.location } : {}) });
        else if (outcome === 'out_on_issue' && v.status !== 'issued') await add('location_mismatch', { expectedStatus: v.status, found: 'out_on_issue' });
        else if (outcome === 'present') {
          if (v.status === 'issued') await add('location_mismatch', { expectedStatus: 'issued', found: 'present' });
          const tolerance = exp.weightMilligrams !== undefined ? Math.floor(exp.weightMilligrams * s.settings.weightTolerancePermille / 1000) : 0;
          if (exp.weightMilligrams !== undefined && weight !== undefined && Math.abs(weight - exp.weightMilligrams) > tolerance) {
            await add('weight_variance', { expectedMilligrams: exp.weightMilligrams, foundMilligrams: weight, toleranceMilligrams: tolerance });
          }
          if (exp.condition && condition && (conditionRank[condition] ?? 0) > (conditionRank[exp.condition] ?? 0)) await add('condition_worse', { expectedCondition: exp.condition, foundCondition: condition });
          if (exp.location && location && exp.location.trim().toLowerCase() !== location.trim().toLowerCase() && v.status !== 'issued') await add('location_mismatch', { expectedLocation: exp.location, foundLocation: location });
        }
        if (outcome === 'missing') await missingAlert(tx, v, s.settings, at);
        const lines = insp.lines.map(l => l.valuableId === line.valuableId ? { ...l, outcome, ...(weight !== undefined ? { weightMilligrams: weight } : {}), ...(condition ? { condition } : {}), ...(location ? { location } : {}),
          ...(note ? { note } : {}), recordedAt: at, discrepancyIds: raised.map(d => d.id) } : l);
        const updated = await stepRecord(tx, 'heritageInspections', insp.id, ['open'], { lines }, op.actor.personId, 'line_recorded', { registerNumber: line.registerNumber, outcome, discrepancies: raised.length }) as HeritageInspection;
        await tx.append(event(op, 'allowed', place, insp.id, { inspectionNumber: insp.number, valuable: line.valuableId, registerNumber: line.registerNumber, outcome,
          ...(weight !== undefined ? { weightMilligrams: weight } : {}), ...(condition ? { condition } : {}), discrepancies: raised.map(d => d.number).join(',') }, 'heritage.inspection.line'));
        return { inspection: updated, discrepancies: raised, settings: s.settings };
      }).then(async result => {
        for (const d of result.discrepancies) await notify(result.settings, d, 'discrepancy_raised', [d.owner], d.id, { title: 'Discrepancy raised', body: `${d.number}: ${d.registerNumber} (${d.kind.replace(/_/g, ' ')}).`, subject: { id: d.id, number: d.number } });
        return { inspection: result.inspection, discrepancies: result.discrepancies };
      });
    },
    async submitInspection(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.inspection.submit');
      const insp = await loadRecord(op, 'heritageInspections', body.inspection, P.inspect) as HeritageInspection;
      const place = placeOf(insp);
      const { s } = await gate(op, insp.institution, insp.id);
      if (insp.inspector !== op.actor.personId) return refuse(op, 'not_inspector', 403, place, insp.id);
      if (insp.status !== 'open') return refuse(op, 'invalid_inspection_state', 409, place, insp.id, { status: insp.status });
      const open = insp.lines.filter(l => !l.outcome);
      if (open.length) return refuse(op, 'inspection_incomplete', 409, place, insp.id, { unrecorded: open.length });
      return guarded(op, place, insp.id, async tx => {
        await activeIn(tx, insp.institution);
        const at = tx.now().toISOString();
        const direct = !s.settings.inspectionCountersign;
        const updated = await stepRecord(tx, 'heritageInspections', insp.id, ['open'], { status: direct ? 'countersigned' : 'submitted', submittedAt: at,
          ...(direct ? { countersign: { by: 'rule:JH-5', at, note: 'Countersignature not required by the rule in effect', authorityReference: '', decision: 'countersigned' as const } } : {}) },
        op.actor.personId, 'submitted', undefined, direct ? ['open'] : []) as HeritageInspection;
        if (direct) for (const l of insp.lines) if (l.outcome === 'present') await stepValuable(tx, l.valuableId, [...live, 'lost'], { lastInspectedAt: at, ...(l.condition ? { condition: l.condition as never } : {}) }, 'inspected', op.actor.personId, { inspectionNumber: insp.number });
        await tx.append(event(op, 'allowed', place, insp.id, { inspectionNumber: insp.number, items: insp.lines.length, present: insp.lines.filter(l => l.outcome === 'present').length,
          missing: insp.lines.filter(l => l.outcome === 'missing').length, discrepancies: insp.lines.reduce((n, l) => n + (l.discrepancyIds?.length ?? 0), 0), countersign: direct ? 'not_required' : 'required' }));
        return updated;
      });
    },
    async countersignInspection(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.inspection.countersign');
      const probe = typeof body.inspection === 'string' && uuidPattern.test(body.inspection) ? await store.get('heritageInspections', body.inspection) : null;
      const extra = { initiatorPersonId: probe?.inspector, amountMinor: 0 };
      if (probe && probe.inspector === op.actor.personId && can(op, P.authorise, placeOf(probe), { ...extra, initiatorPersonId: op.actor.personId + ':other' })) return refuse(op, 'self_review_refused', 403, placeOf(probe), probe.id);
      const insp = await loadRecord(op, 'heritageInspections', body.inspection, [P.authorise], () => extra) as HeritageInspection;
      const place = placeOf(insp);
      await gate(op, insp.institution, insp.id);
      const authority = ctx.core.decide(op, P.authorise, place, extra);
      const decision = body.decision === 'countersign' || body.decision === 'return' ? body.decision : null;
      const note = text(body.note, 5, 300);
      if (!decision || !note) return refuse(op, 'invalid_decision', 400, place, insp.id);
      return guarded(op, place, insp.id, async tx => {
        await activeIn(tx, insp.institution);
        const at = tx.now().toISOString();
        const sign = { by: op.actor.personId, at, note, authorityReference: authority?.authorityReference ?? '', decision: decision === 'countersign' ? 'countersigned' as const : 'returned' as const };
        const updated = await stepRecord(tx, 'heritageInspections', insp.id, ['submitted'], { status: sign.decision, countersign: sign }, op.actor.personId, sign.decision, { note: redactText(note, 300) }, ['open']) as HeritageInspection;
        if (decision === 'countersign') for (const l of insp.lines) if (l.outcome === 'present') await stepValuable(tx, l.valuableId, [...live, 'lost'], { lastInspectedAt: insp.submittedAt ?? at, ...(l.condition ? { condition: l.condition as never } : {}) }, 'inspected', insp.inspector, { inspectionNumber: insp.number });
        await tx.append({ ...event(op, 'allowed', place, insp.id, { inspectionNumber: insp.number, decision, inspector: insp.inspector, authorityReference: redactText(authority?.authorityReference ?? ''), note: redactText(note, 300) }), action: 'heritage.inspection.' + (decision === 'countersign' ? 'countersign' : 'return') });
        return updated;
      });
    },

    // ---- JH-6: discrepancy follow-up ----
    async respondDiscrepancy(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.discrepancy.respond');
      const d = await loadRecord(op, 'heritageDiscrepancies', body.discrepancy, [P.custody]) as HeritageDiscrepancy;
      const place = placeOf(d);
      await gate(op, d.institution, d.id);
      if (d.owner !== op.actor.personId) return refuse(op, 'not_discrepancy_owner', 403, place, d.id);
      if (d.status !== 'open') return refuse(op, 'invalid_discrepancy_state', 409, place, d.id, { status: d.status });
      const explanation = text(body.explanation, 10, 400);
      const action = body.action === 'explained' || body.action === 'corrected' || body.action === 'incident' ? body.action : null;
      if (!explanation || !action) return refuse(op, 'invalid_response', 400, place, d.id);
      let incidentId: string | undefined;
      if (action === 'incident') {
        const inc = typeof body.incident === 'string' && uuidPattern.test(body.incident) ? await store.get('heritageIncidents', body.incident) : null;
        if (!inc || inc.institution !== d.institution || inc.valuableId !== d.valuableId) return refuse(op, 'incident_not_found', 404, place, d.id);
        incidentId = inc.id;
      } else if (d.kind === 'missing') return refuse(op, 'incident_required', 409, place, d.id, { registerNumber: d.registerNumber });
      return guarded(op, place, d.id, async tx => {
        const at = tx.now().toISOString();
        const updated = await stepRecord(tx, 'heritageDiscrepancies', d.id, ['open'], { status: 'responded', response: { by: op.actor.personId, at, explanation, action, ...(incidentId ? { incidentId } : {}) } },
          op.actor.personId, 'responded', { action }) as HeritageDiscrepancy;
        await tx.append(event(op, 'allowed', place, d.id, { discrepancyNumber: d.number, valuable: d.valuableId, registerNumber: d.registerNumber, kind: d.kind, action, explanation: redactText(explanation, 400), ...(incidentId ? { incident: incidentId } : {}) }, 'heritage.discrepancy.respond'));
        return updated;
      });
    },
    async decideDiscrepancy(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.discrepancy.decide');
      const probe = typeof body.discrepancy === 'string' && uuidPattern.test(body.discrepancy) ? await store.get('heritageDiscrepancies', body.discrepancy) : null;
      const extra = { initiatorPersonId: probe?.response?.by ?? probe?.owner, amountMinor: probe?.valueMinor ?? 0 };
      if (probe && [probe.owner, probe.response?.by].includes(op.actor.personId) && can(op, P.approve, placeOf(probe), { ...extra, initiatorPersonId: op.actor.personId + ':other' })) return refuse(op, 'self_review_refused', 403, placeOf(probe), probe.id);
      const d = await loadRecord(op, 'heritageDiscrepancies', body.discrepancy, [P.approve], () => extra) as HeritageDiscrepancy;
      const place = placeOf(d);
      await gate(op, d.institution, d.id);
      const authority = ctx.core.decide(op, P.approve, place, extra);
      const decision = body.decision === 'close' || body.decision === 'send_back' ? body.decision : null;
      const reason = text(body.reason, 5, 300);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place, d.id);
      if (d.status !== 'responded') return refuse(op, 'invalid_discrepancy_state', 409, place, d.id, { status: d.status });
      if (decision === 'close' && d.kind === 'missing') {
        const inc = d.response?.incidentId ? await store.get('heritageIncidents', d.response.incidentId) : null;
        if (!inc || !['closed', 'written_off'].includes(inc.status)) return refuse(op, 'incident_not_closed', 409, place, d.id, { registerNumber: d.registerNumber });
      }
      return guarded(op, place, d.id, async tx => {
        const at = tx.now().toISOString();
        const updated = decision === 'close'
          ? await stepRecord(tx, 'heritageDiscrepancies', d.id, ['responded'], { status: 'closed', closure: { by: op.actor.personId, at, reason, authorityReference: authority?.authorityReference ?? '' } }, op.actor.personId, 'closed', { reason: redactText(reason, 300) }, ['open']) as HeritageDiscrepancy
          : await stepRecord(tx, 'heritageDiscrepancies', d.id, ['responded'], { status: 'open' }, op.actor.personId, 'sent_back', { reason: redactText(reason, 300) }, ['response']) as HeritageDiscrepancy;
        await tx.append({ ...event(op, 'allowed', place, d.id, { discrepancyNumber: d.number, valuable: d.valuableId, registerNumber: d.registerNumber, kind: d.kind, decision, owner: d.owner, reason: redactText(reason, 300),
          authorityReference: redactText(authority?.authorityReference ?? '') }), action: 'heritage.discrepancy.' + decision });
        return updated;
      });
    },

    // ---- JH-7: insurance cover ----
    async proposeCoverage(session: string, body: Record<string, unknown>, renewal?: HeritageCoverage) {
      const op = await operation(session, renewal ? 'heritage.coverage.renew' : 'heritage.coverage.propose');
      const institution = op.actor.assignment?.institution;
      const temple = institution ? await options.registry.temple(institution) : null;
      if (!temple) return refuse(op, op.actor.assignment ? 'permission_denied' : 'assignment_required', 403);
      const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
      await require(op, [P.insure], place, temple.id);
      const { s } = await gate(op, temple.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const insurer = typeof body.insurer === 'string' ? (options.insurer?.insurers.find(([k]) => k === body.insurer) ?? null) : null;
      const startDay = validDay(body.startDay) ? body.startDay : null, endDay = validDay(body.endDay) ? body.endDay : null;
      const sum = toPaise(body.sumInsured), premium = toPaise(body.premium);
      const ids = (Array.isArray(body.items) ? body.items : typeof body.items === 'string' ? body.items.split(',') : renewal ? renewal.items : []).map(x => String(x).trim()).filter(Boolean);
      const invalid = !requestKey ? 'request_key_required' : !options.insurer ? 'insurer_not_configured' : !insurer ? 'invalid_insurer' : !startDay || !endDay || endDay <= startDay || Date.parse(endDay) - Date.parse(startDay) > 400 * 86_400_000 ? 'invalid_period'
        : sum === null || sum <= 0 || premium === null ? 'invalid_amounts' : !ids.length || ids.length > 200 || ids.some(i => !uuidPattern.test(i)) ? 'items_required' : null;
      if (invalid) return refuse(op, invalid, invalid === 'insurer_not_configured' ? 409 : 400, place, temple.id);
      const replay = (await store.find('heritageCoverages', { institution: temple.id, requestKey: requestKey! }, 1))[0];
      if (replay) return { coverage: replay, replayed: true };
      const items: Valuable[] = [];
      for (const id of new Set(ids)) {
        const v = await store.get('valuables', id);
        if (!v || v.institution !== temple.id) return refuse(op, 'item_not_found', 404, place, temple.id);
        if (!live.includes(v.status) && v.status !== 'lost') return refuse(op, 'invalid_valuable_state', 409, place, v.id, { status: v.status });
        if (!v.valuation) return refuse(op, 'item_not_valued', 409, place, v.id, facts(v));
        items.push(v);
      }
      const others = (await store.find('heritageCoverages', { institution: temple.id }, 5000)).filter(c => ['proposed', 'approved', 'bound', 'renewed'].includes(c.status) && c.id !== renewal?.id);
      const clash = items.find(v => others.some(c => c.items.includes(v.id) && c.startDay <= endDay! && c.endDay >= startDay!));
      if (clash) return refuse(op, 'item_already_covered', 409, place, clash.id, facts(clash));
      const result = await guarded(op, place, temple.id, async tx => {
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const direct = !s.settings.coverageApproval;
        const c: HeritageCoverage = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: await numberFor(tx, temple.id, 'JCV'), requestKey: requestKey!, insurer: insurer![0], insurerName: insurer![1],
          startDay: startDay!, endDay: endDay!, sumInsuredMinor: sum!, premiumMinor: premium!, items: items.map(v => v.id), status: direct ? 'approved' : 'proposed', version: 1, proposedBy: op.actor.personId, proposedAt: at,
          ...(renewal ? { renewalOf: renewal.id } : {}), ...(direct ? { approval: { by: 'rule:JH-7', at, reason: 'Independent approval not required by the rule in effect', authorityReference: '', decision: 'approved' as const } } : {}),
          history: [entry(op.actor.personId, at, renewal ? 'renewal_proposed' : 'proposed', { items: items.length })], ...synthetic(op) };
        if (await tx.insert('heritageCoverages', c) === 'duplicate') {
          const again = (await tx.find('heritageCoverages', { institution: temple.id, requestKey: requestKey! }))[0];
          if (again) return { coverage: again, replayed: true };
          throw new FundRefusal('renewal_already_proposed', 409);
        }
        await tx.append(event(op, 'allowed', place, c.id, { coverageNumber: c.number, insurer: c.insurer, startDay: c.startDay, endDay: c.endDay, sumInsuredMinor: c.sumInsuredMinor, premiumMinor: c.premiumMinor, items: c.items.length,
          ...(renewal ? { renewalOf: renewal.number } : {}), approval: direct ? 'not_required' : 'required' }));
        return { coverage: c, replayed: false };
      });
      if (!result.replayed && result.coverage.status === 'proposed') {
        const crew = await people(temple, op.at);
        await notify(s.settings, { institution: temple.id, jurisdiction: temple.jurisdiction }, 'coverage_proposed', crew.approvers.filter(p => p !== op.actor.personId), result.coverage.id,
          { title: 'Insurance cover to approve', body: `${result.coverage.number}: sum insured ${(result.coverage.sumInsuredMinor / 100).toFixed(2)}.`, subject: { id: result.coverage.id, number: result.coverage.number } });
      }
      return result;
    },
    async renewCoverage(session: string, body: Record<string, unknown>) {
      const old = typeof body.coverage === 'string' && uuidPattern.test(body.coverage) ? await store.get('heritageCoverages', body.coverage) : null;
      if (!old) { const op = await operation(session, 'heritage.coverage.renew'); return refuse(op, 'coverage_not_found', 404); }
      const op0 = await operation(session, 'heritage.coverage.renew');
      await require(op0, [P.insure], placeOf(old), old.id);
      if (!['bound', 'renewed'].includes(old.status)) return refuse(op0, 'invalid_coverage_state', 409, placeOf(old), old.id, { status: old.status });
      return this.proposeCoverage(session, { ...body, insurer: body.insurer ?? old.insurer }, old);
    },
    async decideCoverage(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.coverage.decide');
      const probe = typeof body.coverage === 'string' && uuidPattern.test(body.coverage) ? await store.get('heritageCoverages', body.coverage) : null;
      const extra = { initiatorPersonId: probe?.proposedBy, amountMinor: probe?.sumInsuredMinor ?? 0 };
      if (probe && probe.proposedBy === op.actor.personId && can(op, P.approve, placeOf(probe), { ...extra, initiatorPersonId: op.actor.personId + ':other' })) return refuse(op, 'self_review_refused', 403, placeOf(probe), probe.id);
      const c = await loadRecord(op, 'heritageCoverages', body.coverage, [P.approve], () => extra) as HeritageCoverage;
      const place = placeOf(c);
      await gate(op, c.institution, c.id);
      const authority = ctx.core.decide(op, P.approve, place, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 300);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place, c.id);
      return guarded(op, place, c.id, async tx => {
        await activeIn(tx, c.institution);
        const at = tx.now().toISOString();
        const approval = { by: op.actor.personId, at, reason, authorityReference: authority?.authorityReference ?? '', decision: decision === 'approve' ? 'approved' as const : 'rejected' as const };
        const updated = await stepRecord(tx, 'heritageCoverages', c.id, ['proposed'], { status: approval.decision === 'approved' ? 'approved' : 'rejected', approval }, op.actor.personId, approval.decision, { reason: redactText(reason, 300) }) as HeritageCoverage;
        await tx.append({ ...event(op, 'allowed', place, c.id, { coverageNumber: c.number, decision, proposedBy: c.proposedBy, sumInsuredMinor: c.sumInsuredMinor, authorityReference: redactText(authority?.authorityReference ?? ''), reason: redactText(reason, 300) }), action: 'heritage.coverage.' + decision });
        return updated;
      });
    },
    // Binding calls the (simulated) insurer; its references are recorded with the cover.
    async bindCoverage(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.coverage.bind');
      const c = await loadRecord(op, 'heritageCoverages', body.coverage, [P.insure]) as HeritageCoverage;
      const place = placeOf(c);
      await gate(op, c.institution, c.id);
      if (!options.insurer) return refuse(op, 'insurer_not_configured', 409, place, c.id);
      if (c.status !== 'approved') return refuse(op, 'invalid_coverage_state', 409, place, c.id, { status: c.status });
      const bound = await options.insurer.bind({ insurer: c.insurer, coverageNumber: c.number, sumInsuredMinor: c.sumInsuredMinor, startDay: c.startDay, endDay: c.endDay, items: c.items.length });
      return guarded(op, place, c.id, async tx => {
        await activeIn(tx, c.institution);
        const at = tx.now().toISOString();
        const updated = await stepRecord(tx, 'heritageCoverages', c.id, ['approved'], { status: 'bound', binding: { by: op.actor.personId, at, policyReference: bound.policyReference, insurerRef: bound.insurerRef } },
          op.actor.personId, 'bound', { policyReference: bound.policyReference }) as HeritageCoverage;
        if (c.renewalOf) {
          const prior = await tx.get('heritageCoverages', c.renewalOf);
          if (prior && prior.status === 'bound') await stepRecord(tx, 'heritageCoverages', prior.id, ['bound'], { status: 'renewed', renewedBy: c.id }, op.actor.personId, 'renewed', { by: c.number });
        }
        for (const id of c.items) await stepValuable(tx, id, [...live, 'lost'], {}, 'insured', op.actor.personId, { coverageNumber: c.number, policyReference: bound.policyReference });
        await tx.append(event(op, 'allowed', place, c.id, { coverageNumber: c.number, insurer: c.insurer, policyReference: bound.policyReference, insurerRef: bound.insurerRef, simulated: true, items: c.items.length, endDay: c.endDay }));
        return updated;
      });
    },

    // ---- JH-8: loss, theft and damage ----
    async reportIncident(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.incident.report');
      const probe = typeof body.valuable === 'string' && uuidPattern.test(body.valuable) ? await store.get('valuables', body.valuable) : null;
      // A priest may report only on the item issued to them; custodians, valuers and approvers on any item of their temple.
      const asPriest = !!probe && probe.issue?.recipient === op.actor.personId && can(op, P.recipient, placeOf(probe));
      const v = asPriest ? probe! : await loadValuable(op, body.valuable, P.report.filter(p => p !== P.recipient));
      if (!v) return refuse(op, 'item_not_found', 404);
      const place = placeOf(v);
      const { s } = await gate(op, v.institution, v.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const kind = typeof body.kind === 'string' && s.settings.incidentKinds.includes(body.kind) ? body.kind as HeritageIncident['kind'] : null;
      const discovered = istLocal(body.discoveredAt);
      const description = text(body.description, 10, 400);
      const police = typeof body.policeReference === 'string' && body.policeReference.trim() ? (referencePattern.test(body.policeReference.trim()) ? body.policeReference.trim() : null) : undefined;
      const invalid = !requestKey ? 'request_key_required' : !kind ? 'invalid_kind' : !discovered || discovered.getTime() > op.at.getTime() + 60_000 ? 'invalid_discovery_time' : !description ? 'invalid_description'
        : police === null ? 'invalid_police_reference' : kind === 'theft' && s.settings.policeReferenceForTheft && !police ? 'police_reference_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, v.id, facts(v));
      const replay = (await store.find('heritageIncidents', { institution: v.institution, requestKey: requestKey! }, 1))[0];
      if (replay) return { incident: replay, replayed: true };
      if (!live.includes(v.status)) return refuse(op, 'invalid_valuable_state', 409, place, v.id, { ...facts(v), status: v.status });
      if (v.openIncident) return refuse(op, 'incident_already_open', 409, place, v.id, facts(v));
      const lateReport = op.at.getTime() - discovered!.getTime() > s.settings.reportWithinHours * 3_600_000;
      const result = await guarded(op, place, v.id, async tx => {
        await activeIn(tx, v.institution);
        const at = tx.now().toISOString();
        const number = await numberFor(tx, v.institution, 'JLD');
        const inc: HeritageIncident = { id: randomUUID(), institution: v.institution, jurisdiction: v.jurisdiction, number, requestKey: requestKey!, valuableId: v.id, registerNumber: v.registerNumber ?? v.id, kind: kind!,
          discoveredAt: discovered!.toISOString(), reportedBy: op.actor.personId, reportedAt: at, lateReport, description: description!, ...(police ? { policeReference: police } : {}), priorStatus: v.status,
          ...(v.issue ? { issueId: v.issue.id } : {}), status: 'reported', open: true, version: 1, notes: [], history: [entry(op.actor.personId, at, 'reported', { kind: kind!, late: lateReport })], ...synthetic(op) };
        if (valueOf(v) >= s.settings.ministryEscalationRupees * 100) inc.escalation = 'ministry';
        if (await tx.insert('heritageIncidents', inc) === 'duplicate') {
          const again = (await tx.find('heritageIncidents', { institution: v.institution, requestKey: requestKey! }))[0];
          if (again) return { incident: again, replayed: true };
          throw new FundRefusal('incident_already_open', 409, facts(v));
        }
        const lost = kind !== 'damage';
        await stepValuable(tx, v.id, live, { openIncident: { id: inc.id, number, kind: kind! }, ...(lost ? { status: 'lost' as const } : { condition: 'damaged' as const }) }, 'incident_reported', op.actor.personId, { incidentNumber: number, kind: kind! });
        // The open issue of a lost item is closed as lost (a damaged item stays on its issue until returned).
        if (lost && v.issue) await stepRecord(tx, 'heritageIssues', v.issue.id, openIssue, { status: 'lost' }, op.actor.personId, 'lost', { incidentNumber: number }, ['open']);
        if (lost) await missingAlert(tx, v, s.settings, at);
        await tx.append(event(op, 'allowed', place, inc.id, { incidentNumber: number, valuable: v.id, registerNumber: inc.registerNumber, kind: kind!, discoveredAt: inc.discoveredAt, late: lateReport,
          description: redactText(description!, 400), ...(police ? { policeReference: redactText(police) } : {}), priorStatus: v.status, ...(inc.escalation ? { escalation: inc.escalation } : {}) }));
        return { incident: inc, replayed: false };
      });
      if (!result.replayed) {
        const crew = await people(await templeOf(v.institution), op.at);
        await notify(s.settings, v, 'incident_reported', [...crew.custodians, ...crew.approvers].filter(p => p !== op.actor.personId), result.incident.id,
          { title: `${result.incident.kind} reported`, body: `${result.incident.number}: ${result.incident.registerNumber}.`, subject: { id: result.incident.id, number: result.incident.number } });
      }
      return result;
    },
    async investigate(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.incident.investigate');
      const inc = await loadRecord(op, 'heritageIncidents', body.incident, [P.custody, P.approve], () => ({ initiatorPersonId: 'read-only:' + op.actor.personId, amountMinor: 0 })) as HeritageIncident;
      const place = placeOf(inc);
      await gate(op, inc.institution, inc.id);
      const note = text(body.note, 5, 400);
      if (!note) return refuse(op, 'invalid_note', 400, place, inc.id);
      if (!inc.open) return refuse(op, 'invalid_incident_state', 409, place, inc.id, { status: inc.status });
      return guarded(op, place, inc.id, async tx => {
        const at = tx.now().toISOString();
        const fresh = (await tx.get('heritageIncidents', inc.id))!;
        const updated = await stepRecord(tx, 'heritageIncidents', inc.id, ['reported', 'investigating', 'recovered', 'repaired'], { status: fresh.status === 'reported' ? 'investigating' : fresh.status,
          notes: [...fresh.notes, { by: op.actor.personId, at, note }] }, op.actor.personId, 'note', { note: redactText(note, 400) }) as HeritageIncident;
        await tx.append(event(op, 'allowed', place, inc.id, { incidentNumber: inc.number, valuable: inc.valuableId, note: redactText(note, 400) }, 'heritage.incident.note'));
        return updated;
      });
    },
    async lodgeClaim(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.incident.claim');
      const inc = await loadRecord(op, 'heritageIncidents', body.incident, [P.insure]) as HeritageIncident;
      const place = placeOf(inc);
      await gate(op, inc.institution, inc.id);
      if (!options.insurer) return refuse(op, 'insurer_not_configured', 409, place, inc.id);
      const cover = typeof body.coverage === 'string' && uuidPattern.test(body.coverage) ? await store.get('heritageCoverages', body.coverage) : null;
      if (!inc.open || inc.claim) return refuse(op, inc.claim ? 'claim_already_lodged' : 'invalid_incident_state', 409, place, inc.id, { status: inc.status });
      const day = istDay(new Date(inc.discoveredAt));
      if (!cover || cover.institution !== inc.institution || !['bound', 'renewed'].includes(cover.status) || !cover.items.includes(inc.valuableId) || cover.startDay > day || cover.endDay < day) {
        return refuse(op, 'no_cover_for_item', 409, place, inc.id, { registerNumber: inc.registerNumber });
      }
      const v = (await store.get('valuables', inc.valuableId))!;
      const amountMinor = Math.min(valueOf(v), cover.sumInsuredMinor);
      const claim = await options.insurer.claim({ insurer: cover.insurer, policyReference: cover.binding!.policyReference, incidentNumber: inc.number, amountMinor, kind: inc.kind });
      return guarded(op, place, inc.id, async tx => {
        const at = tx.now().toISOString();
        const updated = await stepRecord(tx, 'heritageIncidents', inc.id, ['reported', 'investigating', 'recovered', 'repaired'], { claim: { coverageId: cover.id, coverageNumber: cover.number, insurerRef: claim.insurerRef, amountMinor, lodgedBy: op.actor.personId, lodgedAt: at, status: 'lodged' as const } },
          op.actor.personId, 'claim_lodged', { insurerRef: claim.insurerRef, amountMinor }) as HeritageIncident;
        await tx.append(event(op, 'allowed', place, inc.id, { incidentNumber: inc.number, valuable: inc.valuableId, coverageNumber: cover.number, insurerRef: claim.insurerRef, amountMinor, simulated: true }, 'heritage.incident.claim'));
        return updated;
      });
    },
    // The insurer's decision. Only the local simulator decides; there is no way to record one in production.
    async decideClaim(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.incident.claim.decide');
      const inc = await loadRecord(op, 'heritageIncidents', body.incident, [P.insure]) as HeritageIncident;
      const place = placeOf(inc);
      if (production || !options.insurer?.simulated) return refuse(op, 'simulator_not_available', 409, place, inc.id);
      const outcome = body.outcome === 'settled' || body.outcome === 'repudiated' ? body.outcome : null;
      if (!outcome || !inc.claim || inc.claim.status !== 'lodged') return refuse(op, !outcome ? 'invalid_decision' : 'no_claim_lodged', 409, place, inc.id);
      const settled = outcome === 'settled' ? (body.amount === undefined || body.amount === '' ? inc.claim.amountMinor : toPaise(body.amount)) : 0;
      if (settled === null || settled > inc.claim.amountMinor) return refuse(op, 'invalid_amount', 400, place, inc.id);
      return guarded(op, place, inc.id, async tx => {
        const at = tx.now().toISOString();
        const updated = await stepRecord(tx, 'heritageIncidents', inc.id, [inc.status], { claim: { ...inc.claim!, status: outcome, settledMinor: settled, decidedAt: at } }, op.actor.personId, 'claim_' + outcome, { settledMinor: settled }) as HeritageIncident;
        await tx.append(event(op, 'allowed', place, inc.id, { incidentNumber: inc.number, outcome, settledMinor: settled, simulated: true }, 'heritage.incident.claim.decision'));
        return updated;
      });
    },
    async recoverItem(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.incident.recover');
      const inc = await loadRecord(op, 'heritageIncidents', body.incident, [P.custody]) as HeritageIncident;
      const place = placeOf(inc);
      await gate(op, inc.institution, inc.id);
      const v = (await store.get('valuables', inc.valuableId))!;
      if (inc.kind === 'damage' || v.status !== 'lost') return refuse(op, 'invalid_incident_state', 409, place, inc.id, { status: inc.status });
      if (inc.reportedBy === op.actor.personId && v.custodian !== op.actor.personId) return refuse(op, 'not_current_custodian', 403, place, inc.id);
      const weight = body.weight === undefined || body.weight === '' ? undefined : milligrams(body.weight);
      const condition = conditionOf(body.condition);
      const note = text(body.note, 5, 300);
      if (weight === null || !condition || !note || (v.weightMilligrams !== undefined && weight === undefined)) return refuse(op, 'invalid_recovery', 400, place, inc.id);
      return guarded(op, place, inc.id, async tx => {
        await activeIn(tx, inc.institution);
        const at = tx.now().toISOString();
        const restored: Valuable['status'] = inc.priorStatus === 'issued' || inc.priorStatus === 'transfer_pending' || inc.priorStatus === 'disposal_pending' ? 'in_custody' : inc.priorStatus;
        await stepValuable(tx, v.id, ['lost'], { status: restored, condition }, 'incident_recovered', op.actor.personId, { incidentNumber: inc.number, condition });
        await resolveAlert(tx, v, at);
        if (inc.issueId) await stepRecord(tx, 'heritageIssues', inc.issueId, ['lost'], { status: 'returned', receipt: { by: op.actor.personId, at, ...(weight !== undefined ? { weightMilligrams: weight } : {}), condition, note: 'Recovered after a loss report', discrepancyIds: [] } }, op.actor.personId, 'recovered');
        const updated = await stepRecord(tx, 'heritageIncidents', inc.id, ['reported', 'investigating'], { status: 'recovered', recovery: { by: op.actor.personId, at, condition, ...(weight !== undefined ? { weightMilligrams: weight } : {}), note } },
          op.actor.personId, 'recovered', { condition }) as HeritageIncident;
        await tx.append(event(op, 'allowed', place, inc.id, { incidentNumber: inc.number, valuable: v.id, registerNumber: inc.registerNumber, condition, ...(weight !== undefined ? { weightMilligrams: weight } : {}), note: redactText(note, 300) }, 'heritage.incident.recover'));
        return updated;
      });
    },
    async recordRepair(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.incident.repair');
      const inc = await loadRecord(op, 'heritageIncidents', body.incident, [P.custody]) as HeritageIncident;
      const place = placeOf(inc);
      await gate(op, inc.institution, inc.id);
      const condition = conditionOf(body.condition);
      const workReference = typeof body.workReference === 'string' && referencePattern.test(body.workReference.trim()) ? body.workReference.trim() : null;
      const note = text(body.note, 5, 300);
      if (inc.kind !== 'damage' || !['reported', 'investigating'].includes(inc.status)) return refuse(op, 'invalid_incident_state', 409, place, inc.id, { status: inc.status });
      if (!condition || condition === 'damaged' || !workReference || !note) return refuse(op, 'invalid_repair', 400, place, inc.id);
      return guarded(op, place, inc.id, async tx => {
        await activeIn(tx, inc.institution);
        const at = tx.now().toISOString();
        await stepValuable(tx, inc.valuableId, live, { condition }, 'incident_repaired', op.actor.personId, { incidentNumber: inc.number, condition, workReference });
        const updated = await stepRecord(tx, 'heritageIncidents', inc.id, ['reported', 'investigating'], { status: 'repaired', repair: { by: op.actor.personId, at, condition, workReference, note } }, op.actor.personId, 'repaired', { condition }) as HeritageIncident;
        await tx.append(event(op, 'allowed', place, inc.id, { incidentNumber: inc.number, valuable: inc.valuableId, registerNumber: inc.registerNumber, condition, workReference: redactText(workReference), note: redactText(note, 300) }, 'heritage.incident.repair'));
        return updated;
      });
    },
    async closeIncident(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.incident.close');
      const probe = typeof body.incident === 'string' && uuidPattern.test(body.incident) ? await store.get('heritageIncidents', body.incident) : null;
      const item = probe ? await store.get('valuables', probe.valuableId) : null;
      const s = item ? (await settingsOf(await templeOf(item.institution))).settings : null;
      const outcome = body.outcome === 'recovered' || body.outcome === 'repaired' || body.outcome === 'no_loss' || body.outcome === 'written_off' ? body.outcome : null;
      const amountMinor = outcome === 'written_off' && s?.writeOffApproval && item ? valueOf(item) : 0;
      const extra = { initiatorPersonId: probe?.reportedBy, amountMinor };
      if (probe && item && [probe.reportedBy, item.custodian].includes(op.actor.personId) && can(op, P.approve, placeOf(probe), { ...extra, initiatorPersonId: op.actor.personId + ':other' })) return refuse(op, 'self_review_refused', 403, placeOf(probe), probe.id);
      const inc = await loadRecord(op, 'heritageIncidents', body.incident, [P.approve], () => extra) as HeritageIncident;
      const place = placeOf(inc);
      await gate(op, inc.institution, inc.id);
      const authority = ctx.core.decide(op, P.approve, place, extra);
      const reason = text(body.reason, 5, 300);
      if (!outcome || !reason) return refuse(op, 'invalid_decision', 400, place, inc.id);
      if (!inc.open) return refuse(op, 'invalid_incident_state', 409, place, inc.id, { status: inc.status });
      const ok = outcome === 'recovered' ? inc.status === 'recovered' : outcome === 'repaired' ? inc.status === 'repaired' : outcome === 'no_loss' ? ['reported', 'investigating'].includes(inc.status) : true;
      if (!ok) return refuse(op, 'closure_outcome_not_supported', 409, place, inc.id, { status: inc.status, outcome });
      if (outcome === 'written_off' && inc.claim?.status === 'lodged') return refuse(op, 'claim_undecided', 409, place, inc.id);
      // Phase 9 (DD-139): a damaged item still exists, so writing it off is a disposal by another name and needs the departmental order (JH-14).
      if (outcome === 'written_off' && inc.kind === 'damage' && s && !s.disposalEnabled) return refuse(op, 'write_off_not_authorised', 409, place, inc.id);
      return guarded(op, place, inc.id, async tx => {
        await activeIn(tx, inc.institution);
        const at = tx.now().toISOString();
        const v = (await tx.get('valuables', inc.valuableId))!;
        if (outcome === 'no_loss' && v.status === 'lost') {
          await stepValuable(tx, v.id, ['lost'], { status: inc.priorStatus === 'issued' ? 'in_custody' : inc.priorStatus }, 'incident_closed', op.actor.personId, { incidentNumber: inc.number, outcome }, ['openIncident']);
          await resolveAlert(tx, v, at);
        } else if (outcome === 'written_off') {
          await stepValuable(tx, v.id, [...live, 'lost'], { status: 'written_off', writtenOff: { incidentId: inc.id, approvedBy: op.actor.personId, at } }, 'written_off', op.actor.personId, { incidentNumber: inc.number, reason: redactText(reason, 300) }, ['openIncident', 'issue']);
          await resolveAlert(tx, v, at);
        } else await stepValuable(tx, v.id, [...live, 'lost'], {}, 'incident_closed', op.actor.personId, { incidentNumber: inc.number, outcome }, ['openIncident']);
        const updated = await stepRecord(tx, 'heritageIncidents', inc.id, ['reported', 'investigating', 'recovered', 'repaired'], { status: outcome === 'written_off' ? 'written_off' : 'closed',
          closure: { by: op.actor.personId, at, outcome, reason, authorityReference: authority?.authorityReference ?? '' } }, op.actor.personId, 'closed', { outcome }, ['open']) as HeritageIncident;
        await tx.append({ ...event(op, 'allowed', place, inc.id, { incidentNumber: inc.number, valuable: inc.valuableId, registerNumber: inc.registerNumber, outcome, reportedBy: inc.reportedBy, reason: redactText(reason, 300),
          authorityReference: redactText(authority?.authorityReference ?? ''), ...(outcome === 'written_off' ? { valueMinor: valueOf(v) } : {}) }), action: 'heritage.incident.close' });
        return updated;
      });
    },

    // ---- Sweep (also driven by the services' background interval): overdue returns, discrepancy escalation, renewals due. ----
    async sweep(now = ctx.core.clock()) {
      const counts = { overdueReturns: 0, escalated: 0, renewalsDue: 0 };
      const modules = (await hosp.find('modules', {}, 5000)).filter(m => m.module === 'heritage' && m.state === 'active');
      for (const m of modules) {
        const temple = await options.registry.temple(m.templeId);
        if (!temple) continue;
        const { settings: s } = await settingsOf(temple);
        const today = istDay(now);
        for (const i of await store.find('heritageIssues', { institution: temple.id, status: openIssue }, 5000)) {
          if (i.overdueAt || now.getTime() <= Date.parse(i.dueBack) + s.overdueGraceHours * 3_600_000) continue;
          const done = await store.transact(async tx => {
            const at = tx.now().toISOString();
            const fresh = await tx.get('heritageIssues', i.id);
            if (!fresh || fresh.overdueAt || !openIssue.includes(fresh.status)) return false;
            if (!await tx.update('heritageIssues', i.id, { version: fresh.version }, { overdueAt: at, version: fresh.version + 1, history: [...fresh.history, entry('system:heritage', at, 'overdue')] })) return false;
            await tx.append(systemEvent('heritage.issue.overdue', i.institution, i.jurisdiction, i.id, now, { issueNumber: i.number, valuable: i.valuableId, registerNumber: i.registerNumber, recipient: i.recipient, dueBack: i.dueBack }));
            return true;
          });
          if (done) {
            counts.overdueReturns++;
            const v = await store.get('valuables', i.valuableId);
            const crew = await people(temple, now);
            await notify(s, i, 'return_overdue', [...(v?.custodian ? [v.custodian] : []), ...crew.authorisers], i.id, { title: 'Return overdue', body: `${i.number}: ${i.registerNumber} was due back ${i.dueBack}.`, subject: { id: i.id, number: i.number } });
          }
        }
        for (const d of await store.find('heritageDiscrepancies', { institution: temple.id, open: true }, 5000)) {
          if (d.status !== 'open') continue;
          const level = d.escalation === 'ministry' ? null : d.escalation === 'temple' ? (today > addDays(d.dueDay, s.discrepancyEscalationDays) ? 'ministry' as const : null) : today > d.dueDay ? 'temple' as const : null;
          if (!level) continue;
          const done = await store.transact(async tx => {
            const at = tx.now().toISOString();
            const fresh = await tx.get('heritageDiscrepancies', d.id);
            if (!fresh || fresh.status !== 'open' || fresh.escalation === 'ministry' || fresh.escalation === level) return false;
            if (!await tx.update('heritageDiscrepancies', d.id, { version: fresh.version }, { escalation: level, escalatedAt: at, version: fresh.version + 1, history: [...fresh.history, entry('system:heritage', at, 'escalated', { level })] })) return false;
            await tx.append(systemEvent('heritage.discrepancy.escalate', d.institution, d.jurisdiction, d.id, now, { discrepancyNumber: d.number, valuable: d.valuableId, registerNumber: d.registerNumber, level }));
            return true;
          });
          if (done) {
            counts.escalated++;
            const crew = await people(temple, now);
            await notify(s, d, 'discrepancy_escalated', crew.approvers.filter(p => p !== d.owner), d.id + ':' + level, { title: 'Discrepancy escalated', body: `${d.number}: ${d.registerNumber} (${level}).`, subject: { id: d.id, number: d.number } });
          }
        }
        const covers = await store.find('heritageCoverages', { institution: temple.id }, 5000);
        for (const c of covers.filter(x => x.status === 'bound')) {
          const left = Math.round((Date.parse(c.endDay) - Date.parse(today)) / 86_400_000);
          if (left > s.renewalNoticeDays || covers.some(x => x.renewalOf === c.id && x.status !== 'rejected')) continue;
          const crew = await people(temple, now);
          if (await notify(s, c, 'coverage_expiring', crew.accountants, c.id, { title: 'Insurance renewal due', body: `${c.number} ends ${c.endDay}.`, subject: { id: c.id, number: c.number } })) counts.renewalsDue++;
        }
      }
      return counts;
    },

    // ---- Views ----
    async overview(session: string) {
      const op = await operation(session, 'heritage.register.read');
      const institution = op.actor.assignment?.institution;
      const a = op.actor.assignment;
      const temple = institution && a && assignmentWorkspace(a.role) === 'temple' ? await options.registry.temple(institution) : null;
      if (!temple) return refuse(op, a ? 'permission_denied' : 'assignment_required', 403);
      const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const full = reader(op, place);
      const priest = !full && can(op, P.recipient, place);
      if (!full && !priest) return refuse(op, 'permission_denied', 403, place, temple.id);
      const eff = await settingsOf(temple);
      const state = await moduleState(temple.id);
      const me = op.actor.personId;
      const today = istDay(op.at);
      const [items, issues, inspections, discrepancies, coverages, incidents] = await Promise.all([store.find('valuables', { institution: temple.id }, 20000), store.find('heritageIssues', { institution: temple.id }, 20000),
        store.find('heritageInspections', { institution: temple.id }, 5000), store.find('heritageDiscrepancies', { institution: temple.id }, 20000), store.find('heritageCoverages', { institution: temple.id }, 5000), store.find('heritageIncidents', { institution: temple.id }, 5000)]);
      const crew = full ? await people(temple, op.at) : null;
      await store.record(event(op, 'allowed', place, temple.id, { items: items.length, mode: full ? 'register' : 'recipient' }));
      const s = eff.settings;
      const mineIssues = issues.filter(i => i.recipient === me);
      const pendingDecisions = new Set<string>();
      const eo = ctx.isEo(op);
      if (full && state === 'active') {
        const byId = new Map(items.map(item => [item.id,item]));
        for (const i of issues) {
          const item = byId.get(i.valuableId);
          if (!item || i.status !== 'requested' || (!eo && [i.requestedBy,i.recipient,item.custodian].includes(me))) continue;
          const value = valueOf(item);
          if (can(op,P.authorise,place,{initiatorPersonId:i.requestedBy,amountMinor:value >= s.issueValueLimitRupees * 100 ? value : 0})) pendingDecisions.add(i.id);
        }
        for (const c of coverages) if (c.status === 'proposed' && c.proposedBy !== me &&
          can(op,P.approve,place,{initiatorPersonId:c.proposedBy,amountMinor:c.sumInsuredMinor})) pendingDecisions.add(c.id);
        for (const d of discrepancies) if (d.status === 'responded' && ![d.owner,d.response?.by].includes(me) &&
          can(op,P.approve,place,{initiatorPersonId:d.response?.by ?? d.owner,amountMinor:d.valueMinor ?? 0})) pendingDecisions.add(d.id);
        // The other approvals, so the pages and the bell show them to the named approver (read only; the services decide exactly as before): a new
        // value that needs a second person (the item's id), an inspection waiting for its countersignature, and a loss, theft or damage report ready to close.
        for (const item of items) {
          const pending = item.pendingRevaluation ? item.valuations?.findLast(x => x.status === 'pending') : undefined;
          if (pending && ![pending.by, item.custodian, item.recordedBy].includes(me) && can(op,P.approve,place,{initiatorPersonId:pending.by,amountMinor:pending.valueMinor})) pendingDecisions.add(item.id);
        }
        for (const i of inspections) if (i.status === 'submitted' && i.inspector !== me && can(op,P.authorise,place,{initiatorPersonId:i.inspector,amountMinor:0})) pendingDecisions.add(i.id);
        for (const i of incidents) {
          const item = byId.get(i.valuableId);
          const ready = i.open && (['repaired','recovered'].includes(i.status) || (!!i.claim && i.claim.status !== 'lodged'));
          if (ready && item && ![i.reportedBy,item.custodian].includes(me) && can(op,P.approve,place,{initiatorPersonId:i.reportedBy,amountMinor:s.writeOffApproval ? valueOf(item) : 0})) pendingDecisions.add(i.id);
        }
      }
      const view = {
        pendingDecisions: [...pendingDecisions],
        temple, today, mode: full ? 'register' as const : 'recipient' as const, personId: me, moduleState: state, settings: s, sources: eff.sources, missing: eff.missing, policy: eff.policy, productionReady: eff.productionReady,
        can: { eo: ctx.isEo(op), approve: can(op, P.approve, place, { initiatorPersonId: 'read-only:' + me, amountMinor: 0 }), authorise: can(op, P.authorise, place, { initiatorPersonId: 'read-only:' + me, amountMinor: 0 }), value: can(op, P.value, place), intake: can(op, P.custody, place), inspect: P.inspect.some(p => can(op, p, place)), insure: can(op, P.insure, place), report: P.report.some(p => can(op, p, place)), requestIssue: (ctx.isEo(op) || P.requestIssue.some(p => can(op, p, place))) },
        crew, kinds: { insurers: options.insurer?.insurers ?? [], simulated: !!options.insurer?.simulated },
      };
      if (!full) return { ...view, items: items.filter(v => v.issue?.recipient === me).map(v => ({ ...v, history: undefined, inspectionDue: false, revaluationDue: false })), issues: mineIssues, inspections: [], discrepancies: [], coverages: [], incidents: [], insurance: {} as Record<string, never>, underInsured: [] as string[] };
      const insurance = Object.fromEntries(items.map(v => [v.id, coverState(v, coverages, today, s)]));
      return { ...view, items: items.sort((x, y) => (x.registerNumber ?? '').localeCompare(y.registerNumber ?? '')).map(v => ({ ...v, history: undefined, inspectionDue: inScope.includes(v.status) && (!v.lastInspectedAt || Date.parse(today) - Date.parse(istDay(new Date(v.lastInspectedAt))) > s.inspectionIntervalDays * 86_400_000),
        revaluationDue: !!v.valuation && Date.parse(today) - Date.parse(istDay(new Date(v.valuation.at))) > s.revaluationIntervalMonths * 30.4 * 86_400_000 })),
        issues: issues.sort((x, y) => y.number.localeCompare(x.number)), inspections: inspections.sort((x, y) => y.number.localeCompare(x.number)), discrepancies: discrepancies.sort((x, y) => y.number.localeCompare(x.number)),
        coverages: coverages.sort((x, y) => y.number.localeCompare(x.number)), incidents: incidents.sort((x, y) => y.number.localeCompare(x.number)), insurance, underInsured: s.underInsuranceAlert ? coverages.filter(c => ['bound', 'renewed'].includes(c.status) && underInsured(c, items)).map(c => c.id) : [] };
    },
    async item(session: string, id: string) {
      const op = await operation(session, 'heritage.item.read');
      const probe = uuidPattern.test(id) ? await store.get('valuables', id) : null;
      const priest = !!probe && probe.issue?.recipient === op.actor.personId && can(op, P.recipient, placeOf(probe));
      const v = priest ? probe! : await loadValuable(op, id, P.read, readAs(op));
      const place = placeOf(v);
      const temple = await templeOf(v.institution);
      const eff = await settingsOf(temple);
      const me = op.actor.personId;
      const today = istDay(op.at);
      const [issues, inspections, discrepancies, coverages, incidents] = await Promise.all([store.find('heritageIssues', { valuableId: v.id }, 500), store.find('heritageInspections', { institution: v.institution }, 5000),
        store.find('heritageDiscrepancies', { valuableId: v.id }, 500), store.find('heritageCoverages', { institution: v.institution }, 5000), store.find('heritageIncidents', { valuableId: v.id }, 500)]);
      const opening = v.openingId ? await store.get('openings', v.openingId) : null;
      const mine = inspections.filter(i => i.lines.some(l => l.valuableId === v.id));
      const ids = new Set([v.id, ...issues.map(i => i.id), ...mine.map(i => i.id), ...discrepancies.map(d => d.id), ...incidents.map(i => i.id), ...coverages.filter(c => c.items.includes(v.id)).map(c => c.id), ...(opening ? [opening.id] : [])]);
      const events = priest ? null : await lineageEvents(v.institution, ids);
      await store.record(event(op, 'allowed', place, v.id, { ...facts(v), ...(priest ? { mode: 'recipient' } : {}) }, 'heritage.item.read'));
      const files = priest || !ctx.evidenceFiles.list ? [] : await ctx.evidenceFiles.list(v.id);
      const s = eff.settings;
      const myIssue = issues.find(i => i.open);
      return { valuable: v, temple, today, personId: me, settings: s, issues: priest ? issues.filter(i => i.recipient === me) : issues, inspections: priest ? [] : mine.map(i => ({ id: i.id, number: i.number, status: i.status, inspector: i.inspector, startedAt: i.startedAt, line: i.lines.find(l => l.valuableId === v.id)! })),
        files, discrepancies: priest ? [] : discrepancies, coverages: priest ? [] : coverages.filter(c => c.items.includes(v.id)), incidents, events, insurance: coverState(v, coverages, today, s),
        origin: opening ? { kind: 'hundi' as const, number: opening.number, id: opening.id } : v.source ? { kind: 'intake' as const, number: v.source.intakeNumber, source: v.source.kind, reference: v.source.reference } : null,
        can: {
          receive: v.status === 'awaiting_custody' && can(op, P.custody, place) && v.recordedBy !== me,
          value: !unusableStatus(v.status) && !v.pendingRevaluation && v.custodian !== me && v.recordedBy !== me && can(op, P.value, place),
          decideRevaluation: !!v.pendingRevaluation && [v.valuations?.findLast(x => x.status === 'pending')?.by, v.custodian, v.recordedBy].every(p => p !== me) && can(op, P.approve, place, { initiatorPersonId: 'read-only:' + me, amountMinor: 0 }),
          requestIssue: v.status === 'in_custody' && !v.openIncident && v.condition !== 'damaged' && (ctx.isEo(op) || P.requestIssue.some(p => can(op, p, place))),
          report: live.includes(v.status) && !v.openIncident && (priest || P.report.filter(p => p !== P.recipient).some(p => can(op, p, place))),
          handOver: !!myIssue && myIssue.status === 'authorised' && v.custodian === me && can(op, P.custody, place),
          addFile: !priest && !!ctx.evidenceFiles.list && !['written_off', 'disposed'].includes(v.status) && [P.custody, P.value].some(p => can(op, p, place)),
        }, issue: myIssue ?? null };
    },
    async detail(session: string, kind: 'issue' | 'inspection' | 'discrepancy' | 'coverage' | 'incident', id: string) {
      const op = await operation(session, 'heritage.' + kind + '.read');
      const map = { issue: 'heritageIssues', inspection: 'heritageInspections', discrepancy: 'heritageDiscrepancies', coverage: 'heritageCoverages', incident: 'heritageIncidents' } as const;
      const doc = (uuidPattern.test(id) ? await store.get(map[kind], id) : null) as null | ({ id: string; institution: string; jurisdiction?: string; valuableId?: string; recipient?: string });
      // A priest sees only the issues made out to them; everyone else needs register access to the temple.
      const priest = kind === 'issue' && !!doc && doc.recipient === op.actor.personId && can(op, P.recipient, placeOf(doc));
      if (!priest) await require(op, [...P.read], doc ? placeOf(doc) : null, doc?.id, readAs(op));
      const d = doc!;
      const place = placeOf(d);
      const temple = await templeOf(d.institution);
      const eff = await settingsOf(temple);
      const me = op.actor.personId;
      const item = d.valuableId ? await store.get('valuables', d.valuableId) : null;
      const coverages = kind === 'incident' ? await store.find('heritageCoverages', { institution: d.institution }, 5000) : [];
      const events = priest ? null : await lineageEvents(d.institution, new Set([d.id]));
      await store.record(event(op, 'allowed', place, d.id, { kind }, 'heritage.' + kind + '.read'));
      const reports = kind === 'discrepancy' && d.valuableId && can(op, P.custody, place)
        ? (await store.find('heritageIncidents', { institution: d.institution, valuableId: d.valuableId }, 500))
          .map(i => ({ id: i.id, number: i.number, kind: i.kind, status: i.status })) : [];
      return { reports, kind, doc: d as never, item, temple, personId: me, settings: eff.settings, events, today: istDay(op.at), coverages: coverages.filter(c => ['bound', 'renewed'].includes(c.status) && item && c.items.includes(item.id)),
        can: {
          custody: can(op, P.custody, place), authorise: can(op, P.authorise, place, { initiatorPersonId: 'read-only:' + me, amountMinor: 0 }), approve: can(op, P.approve, place, { initiatorPersonId: 'read-only:' + me, amountMinor: 0 }),
          insure: can(op, P.insure, place), recipient: can(op, P.recipient, place), inspect: P.inspect.some(p => can(op, p, place)), eo: ctx.isEo(op),
        } };
    },
    async choices(session: string) {
      const op = await operation(session, 'heritage.choices.read');
      const a = op.actor.assignment;
      const temple = a && assignmentWorkspace(a.role) === 'temple' ? await options.registry.temple(a.institution) : null;
      if (!temple) return refuse(op, 'permission_denied', 403);
      await require(op, [...P.read], { id: temple.id, jurisdiction: temple.jurisdiction }, temple.id, readAs(op));
      return { ...(await people(temple, op.at)), occurrences: (await hosp.find('ritualOccurrences', { institution: temple.id, status: 'scheduled' }, 500)).filter(o => o.day >= istDay(op.at)).sort((x, y) => x.startsAt.localeCompare(y.startsAt)).slice(0, 50)
        .map(o => ({ number: o.number, name: o.itemName, day: o.day, start: o.start })) };
    },

    async notifications(session: string) {
      const op = await operation(session, 'heritage.notification.list');
      const a = op.actor.assignment;
      const temple = a && assignmentWorkspace(a.role) === 'temple' ? await options.registry.temple(a.institution) : null;
      if (!temple) return refuse(op, 'permission_denied', 403);
      const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
      if (!reader(op, place) && !can(op, P.recipient, place)) return refuse(op, 'permission_denied', 403, place, temple.id);
      const me = op.actor.personId;
      const mine = (await hosp.find('ritualNotifications', { institution: temple.id, recipient: me, channel: 'in-app', module: 'heritage' }, 500)).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
      await store.record(event(op, 'allowed', place, temple.id, { notifications: mine.length, unread: mine.filter(n => !n.readAt).length }));
      return { temple, personId: me, notifications: mine };
    },
    async markRead(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.notification.read');
      const n = typeof body.notification === 'string' && uuidPattern.test(body.notification) ? await hosp.get('ritualNotifications', body.notification) : null;
      if (!n || n.module !== 'heritage' || n.recipient !== op.actor.personId || op.actor.assignment?.institution !== n.institution) return refuse(op, 'notification_not_found', 404);
      if (n.readAt) return { notification: n };
      const readAt = op.at.toISOString();
      await hosp.transact(async tx => { await tx.update('ritualNotifications', n.id, { readAt: null }, { readAt }); await tx.append(event(op, 'allowed', placeOf(n), n.id, { notification: n.id, kind: n.kind })); });
      return { notification: { ...n, readAt } };
    },

    // ---- JH-9: Ministry oversight (read only, jurisdiction scoped, no names or descriptions unless the rule allows descriptions) ----
    async ministryView(session: string) {
      const op = await operation(session, 'heritage.oversight.read');
      const { scope, temples } = await ministryTemples(op);
      const today = istDay(op.at);
      const rows = await Promise.all(temples.map(async t => ({ temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, module: await moduleState(t.id), ...(await oversightOf(t, today)).summary })));
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      return { scope, today, rows, canPropose: grantedPermissions(op.actor.assignment!).includes('registry.propose'), canDecide: grantedPermissions(op.actor.assignment!).includes('registry.approve'), personId: op.actor.personId,
        pendingChanges: (await hosp.find('changes', { module: 'heritage', status: 'pending' }, 500)).filter(c => rows.some(r => r.temple.id === c.templeId)) };
    },
    async ministryTemple(session: string, templeId: string) {
      const op = await operation(session, 'heritage.oversight.temple.read');
      const { scope, temples } = await ministryTemples(op);
      const t = temples.find(x => x.id === templeId);
      if (!t) return refuse(op, 'permission_denied', 403, undefined, undefined, { scope: scope.stateScope + (scope.jurisdiction ? '|' + scope.jurisdiction : '') });
      const today = istDay(op.at);
      const o = await oversightOf(t, today);
      const s = o.settings;
      await store.record(event(op, 'allowed', { id: t.id, jurisdiction: t.jurisdiction }, t.id, { items: o.summary.items, openDiscrepancies: o.summary.discrepanciesOpen, openIncidents: o.summary.incidentsOpen }));
      return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, today, summary: o.summary, shows: { values: s.ministryShowsValues, descriptions: s.ministryShowsDescriptions },
        items: o.items.map(v => ({ registerNumber: v.registerNumber ?? v.id, kind: v.heritage?.kind ?? v.category, status: v.status, condition: v.condition ?? null, ...(s.ministryShowsValues ? { valueMinor: valueOf(v) } : {}), ...(s.ministryShowsDescriptions ? { description: v.description } : {}),
          inspectionDue: o.inspectionDue.has(v.id), insurance: o.cover.get(v.id) ?? 'not_required' })),
        discrepancies: o.discrepancies.filter(d => d.status !== 'closed').map(d => ({ number: d.number, registerNumber: d.registerNumber, kind: d.kind, status: d.status, escalation: d.escalation ?? null, dueDay: d.dueDay })),
        incidents: o.incidents.map(i => ({ number: i.number, registerNumber: i.registerNumber, kind: i.kind, status: i.status, late: i.lateReport, claim: i.claim?.status ?? null })),
        coverages: o.coverages.map(c => ({ number: c.number, status: c.status, startDay: c.startDay, endDay: c.endDay, ...(s.ministryShowsValues ? { sumInsuredMinor: c.sumInsuredMinor } : {}), items: c.items.length })) };
    },
  };

  function unusableStatus(s: Valuable['status']) { return s === 'disposed' || s === 'written_off'; }
  async function ministryTemples(op: Operation) {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => (P.ministry as readonly string[]).includes(p) || p === 'registry.propose' || p === 'registry.approve') || !options.registry.list) return refuse(op, 'permission_denied', 403);
    const scope: RegistryScope = { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
    const readable = grantedPermissions(a).some(p => (P.ministry as readonly string[]).includes(p) || p === 'registry.propose' || p === 'registry.approve');
    if (!readable) return refuse(op, 'permission_denied', 403);
    return { scope, temples: (await options.registry.list(scope)).filter((t: TempleRecord) => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction)) };
  }
  async function oversightOf(t: TempleRecord, today: string) {
    const eff = await settingsOf(t);
    const s = eff.settings;
    const [items, issues, discrepancies, coverages, incidents] = await Promise.all([store.find('valuables', { institution: t.id }, 20000), store.find('heritageIssues', { institution: t.id }, 20000),
      store.find('heritageDiscrepancies', { institution: t.id }, 20000), store.find('heritageCoverages', { institution: t.id }, 5000), store.find('heritageIncidents', { institution: t.id }, 5000)]);
    const inspectionDue = new Set(items.filter(v => inScope.includes(v.status) && (!v.lastInspectedAt || Date.parse(today) - Date.parse(istDay(new Date(v.lastInspectedAt))) > s.inspectionIntervalDays * 86_400_000)).map(v => v.id));
    const cover = new Map(items.map(v => [v.id, coverState(v, coverages, today, s).state]));
    const out = issues.filter(i => openIssue.includes(i.status));
    const overdueOut = out.filter(i => !!i.overdueAt || Date.parse(i.dueBack) + s.overdueGraceHours * 3_600_000 < Date.now());
    const openD = discrepancies.filter(d => d.status !== 'closed');
    const openI = incidents.filter(i => i.open);
    const live_ = items.filter(v => !unusableStatus(v.status));
    const summary = { items: items.length, total: live_.length, ...(s.ministryShowsValues ? { valueMinor: live_.reduce((n, v) => n + valueOf(v), 0) } : {}), unvalued: live_.filter(v => !v.valuation).length,
      awaitingCustody: items.filter(v => v.status === 'awaiting_custody').length, out: out.length, overdueOut: overdueOut.length, inspectionsDue: inspectionDue.size,
      discrepanciesOpen: openD.length, discrepanciesEscalated: openD.filter(d => d.escalation).length, discrepanciesMinistry: openD.filter(d => d.escalation === 'ministry').length,
      incidentsOpen: openI.length, incidentsLoss: openI.filter(i => i.kind !== 'damage').length, writtenOff: items.filter(v => v.status === 'written_off').length,
      uninsured: [...cover.values()].filter(x => x === 'uninsured').length, renewalsDue: [...cover.values()].filter(x => x === 'renewal_due' || x === 'expired').length,
      underInsured: s.underInsuranceAlert ? coverages.filter(c => ['bound', 'renewed'].includes(c.status) && underInsured(c, items)).length : 0, rulesMissing: eff.missing.length };
    return { summary, items, discrepancies, incidents, coverages, inspectionDue, cover, settings: s };
  }
}
export type HeritageOps = ReturnType<typeof makeHeritageOps>;
void Retry; void grams;

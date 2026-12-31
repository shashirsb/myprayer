// Jewellery & Heritage (Module 15). Extends the valuables register of Fund Collection (src/fund-valuables.ts, hundi finds) into a full
// jewellery and heritage custody register:
//   - intake of gifts, existing inventory and transfers-in into the same register (same numbering, same independent first custody);
//   - item-level valuation and revaluation history, with independent approval of large changes (JH-2);
//   - authorised ritual issue and return: request ─► independent authorisation ─► custodian hands over ─► recipient acknowledges ─►
//     recipient offers return ─► custodian receives with weight and condition checks (JH-3, JH-4);
//   - periodic inventory and condition inspections with a countersignature (JH-5) and discrepancy follow-up with escalation (JH-6);
//   - insurance cover, approval, binding with the (simulated) insurer and renewal tracking (JH-7);
//   - loss, theft and damage incidents through investigation, claim, recovery or repair, to independent closure or write-off (JH-8).
// Records live in the fund store next to the valuables (custody transitions and their issue, inspection or incident change in one
// transaction). Rules and the per-temple module gate ('heritage', two-person Ministry activation) are read from the hospitality store, where
// the pilot-rule path and module enablement live. Every allowed and refused action is an evidence event on the shared chain, keyed by the
// record id; an item's lineage collects its own events and those of every issue, inspection, discrepancy, cover and incident touching it,
// back to its intake or hundi opening.
import { forLine } from './approval-line.ts';
import { randomUUID } from 'node:crypto';
import type { Account } from './access.ts';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import { FundRefusal, Retry, fundCore, text, uuidPattern } from './fund-core.ts';
import type { FundAccess, FundOptions, Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import type { FindCategory } from './fund-policy.ts';
import type { DiscrepancyKind, FundStore, FundTx, HeritageCoverage, HeritageDiscrepancy, HeritageIncident, HeritageInspection, HeritageIssue, InspectionLine, Valuable, ValuableEvent, ValuationEntry } from './funds-store.ts';
import { addDays, validDay } from './hospitality-core.ts';
import type { HospitalityStore, RitualNotification } from './hospitality-store.ts';
import { moduleKey } from './hospitality-store.ts';
import type { HeritageInsurer } from './heritage-insurer.ts';
import { conditionLabels, conditionRank, heritagePolicy, heritageSettings, incidentKindLabels, intakeSourceLabels, materialLabels, needsWeight } from './heritage-policy.ts';
import type { HeritageSettings } from './heritage-policy.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import type { Assignment } from './roles.ts';
import { istDay } from './settlement.ts';

export type HeritageWorkforce = (institution: string) => Promise<Pick<Account, 'personId' | 'enabled' | 'assignments'>[]>;
export type HeritageOptions = FundOptions & {
  registry: { temple(id: string): Promise<TempleRecord | null>; list?(scope: RegistryScope): Promise<TempleRecord[]> };
  hospitality: HospitalityStore; production?: boolean; workforce?: HeritageWorkforce; insurer?: HeritageInsurer; evidenceLog?: { all(): Promise<EvidenceEvent[]> };
};
export const P = heritagePolicy.permissions;
export const systemActor = 'system:heritage';
// Starts the reason of a decision the executive officer took on their own request; the pages show it as 'Auto-approved'.
export const autoPrefix = 'Auto-approved: own request of the executive officer.';
export const isAuto = (reason?: string) => !!reason && reason.startsWith(autoPrefix);
const keyPattern = /^[A-Za-z0-9_-]{8,80}$/;
const personPattern = /^[A-Za-z0-9][A-Za-z0-9@._:-]{2,79}$/;
const referencePattern = /^[A-Za-z0-9][A-Za-z0-9/._: -]{2,63}$/;
const localTime = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
// Local date-time (Asia/Kolkata) from a datetime-local form field.
export const istLocal = (v: unknown) => typeof v === 'string' && localTime.test(v) && validDay(v.slice(0, 10)) ? new Date(v + ':00+05:30') : null;
const label = (pairs: [string, string][], v: string) => pairs.find(([k]) => k === v)?.[1] ?? v;
const current = (a: Assignment, now: Date) => !a.revoked && new Date(a.validFrom) <= now && (!a.validUntil || new Date(a.validUntil) > now);
// Weight in grams with up to three decimals, stored in milligrams.
export const milligrams = (v: unknown) => {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(s)) return null;
  const [g, f = ''] = s.split('.');
  const mg = Number(g) * 1000 + Number(f.padEnd(3, '0'));
  return mg > 0 ? mg : null;
};
export const grams = (mg?: number) => mg === undefined ? '—' : (mg / 1000).toFixed(3) + ' g';
const conditionOf = (v: unknown) => typeof v === 'string' && conditionLabels.some(([k]) => k === v) ? v as NonNullable<Valuable['condition']> : null;
const worse = (now: string | undefined, before: string | undefined) => !!now && !!before && (conditionRank[now] ?? 0) > (conditionRank[before] ?? 0);
const placeOf = (o: { institution: string; jurisdiction?: string }): Place => ({ id: o.institution, jurisdiction: o.jurisdiction });
const unusable: Valuable['status'][] = ['disposed', 'written_off'];

export function makeHeritageContext(store: FundStore, access: FundAccess, options: HeritageOptions) {
  const core = fundCore(store, access, options);
  const { operation, event, refuse, guarded, can, require, readAs, activeIn } = core;
  const hosp = options.hospitality;
  const production = !!options.production;
  const settingsOf = async (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'> & { approvalLine?: string }) => {
    const approved = await hosp.find('rules', { scopeKey: t.stateScope + '|' + t.jurisdiction, status: 'approved' }, 500);
    return forLine(heritageSettings(approved.filter(v => v.rule.startsWith('JH-')), production), t);
  };
  type Effective = Awaited<ReturnType<typeof settingsOf>>;
  const templeOf = async (institution: string) => (await options.registry.temple(institution))!;
  const moduleState = async (templeId: string) => (await hosp.get('modules', moduleKey(templeId, 'heritage')))?.state ?? 'not_requested';
  // Production rule gate (JH-1 … JH-10) and the per-temple module gate. The fund module (Fund Collection) is re-checked inside each write.
  async function gate(op: Operation, institution: string, record?: string) {
    const temple = await templeOf(institution);
    const place = placeOf({ institution: temple.id, jurisdiction: temple.jurisdiction });
    const s = await settingsOf(temple);
    if (production && !s.productionReady) return refuse(op, 'heritage_rules_pending', 409, place, record ?? temple.id, { missing: s.missing.join(',') });
    const state = await moduleState(temple.id);
    if (state !== 'active') return refuse(op, 'heritage_module_not_active', 409, place, record ?? temple.id, { moduleState: state });
    return { temple, place, s };
  }
  const numberFor = async (tx: FundTx, institution: string, series: 'JHI' | 'JIS' | 'JIN' | 'JDS' | 'JCV' | 'JLD' | 'JGL' | 'JRS') => {
    const temple = await options.registry.temple(institution);
    const year = istDay(tx.now()).slice(0, 4);
    const seq = await tx.nextNumber(institution, series + '-' + year);
    return `${temple?.registryCode ?? institution}/${series}-${year}/${String(seq).padStart(6, '0')}`;
  };
  const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
  // Conditional write on the valuable's version and status with one history event.
  async function stepValuable(tx: FundTx, id: string, states: Valuable['status'][], set: Partial<Valuable>, action: ValuableEvent['action'], by: string, detail: ValuableEvent['detail'], unset: string[] = []) {
    const fresh = await tx.get('valuables', id);
    if (!fresh || !states.includes(fresh.status)) throw new FundRefusal('invalid_valuable_state', 409, { status: fresh?.status ?? 'missing' });
    const at = tx.now().toISOString();
    const history = [...(fresh.history ?? []), { at, by, action, detail }];
    if (!await tx.update('valuables', id, { version: fresh.version ?? null, status: fresh.status }, { ...set, history, version: (fresh.version ?? 0) + 1 }, unset)) throw new Retry();
    const next = { ...fresh, ...set, history, version: (fresh.version ?? 0) + 1 } as Valuable;
    for (const f of unset) delete (next as Record<string, unknown>)[f];
    return next;
  }
  // Conditional write on a heritage record's version and status.
  async function stepRecord<K extends 'heritageIssues' | 'heritageInspections' | 'heritageDiscrepancies' | 'heritageCoverages' | 'heritageIncidents'>(tx: FundTx, kind: K, id: string, states: string[],
    set: Record<string, unknown>, by: string, action: string, detail?: Record<string, string | number | boolean>, unset: string[] = []) {
    const fresh = await tx.get(kind, id) as unknown as { status: string; version: number; history: unknown[] } | null;
    if (!fresh || !states.includes(fresh.status)) throw new FundRefusal('invalid_state', 409, { status: fresh?.status ?? 'missing' });
    const history = [...fresh.history, entry(by, tx.now().toISOString(), action, detail)];
    if (!await tx.update(kind, id, { version: fresh.version, status: fresh.status }, { ...set, history, version: fresh.version + 1 } as never, unset)) throw new Retry();
    const next = { ...fresh, ...set, history, version: fresh.version + 1 } as Record<string, unknown>;
    for (const f of unset) delete next[f];
    return next as never;
  }
  const facts = (v: Valuable) => ({ registerNumber: v.registerNumber ?? v.id, category: v.category, quantity: v.quantity });
  const synthetic = (op: Operation) => op.actor.synthetic ? { synthetic: true as const } : {};
  async function loadValuable(op: Operation, id: unknown, permissions: readonly string[], extra?: Record<string, unknown>) {
    const v = typeof id === 'string' && uuidPattern.test(id) ? await store.get('valuables', id) : null;
    await require(op, [...permissions], v ? placeOf(v) : null, v?.id, extra);
    return v!;
  }
  async function loadRecord<K extends 'heritageIssues' | 'heritageInspections' | 'heritageDiscrepancies' | 'heritageCoverages' | 'heritageIncidents'>(op: Operation, kind: K, id: unknown,
    permissions: readonly string[], extra?: (doc: NonNullable<Awaited<ReturnType<FundStore['get']>>>) => Record<string, unknown>) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null;
    await require(op, [...permissions], doc ? placeOf(doc as { institution: string; jurisdiction?: string }) : null, doc ? (doc as { id: string }).id : undefined, doc && extra ? extra(doc as never) : undefined);
    return doc!;
  }
  // Read access: any register reader of this temple (approval-type readers checked as "could decide something prepared by someone else").
  const reader = (op: Operation, place: Place) => P.read.some(p => can(op, p, place, readAs(op)));
  const holderOf = (v: Valuable) => v.custodian;

  // People of the temple by what they may do (current assignments only).
  async function people(temple: TempleRecord, at: Date) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    const resource = { institution: temple.id, jurisdiction: temple.jurisdiction };
    const out = { recipients: new Set<string>(), custodians: new Set<string>(), approvers: new Set<string>(), authorisers: new Set<string>(), accountants: new Set<string>() };
    for (const account of staff) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== temple.id || !current(a, at) || assignmentWorkspace(a.role) !== 'temple') continue;
        const ok = (p: string, extra: Record<string, unknown> = {}) => grantedPermissions(a).includes(p) && !!roleDecision(a, p, { ...resource, ...extra }, account.personId, at);
        if (ok(P.recipient)) out.recipients.add(account.personId);
        if (ok(P.custody)) out.custodians.add(account.personId);
        if (ok(P.approve, { initiatorPersonId: 'holder-lookup:other', amountMinor: 0 })) out.approvers.add(account.personId);
        if (ok(P.authorise, { initiatorPersonId: 'holder-lookup:other', amountMinor: 0 })) out.authorisers.add(account.personId);
        if (ok(P.insure)) out.accountants.add(account.personId);
      }
    }
    const list = (s: Set<string>) => [...s].sort();
    return { recipients: list(out.recipients), custodians: list(out.custodians), approvers: list(out.approvers), authorisers: list(out.authorisers), accountants: list(out.accountants), known: !!options.workforce };
  }
  // In-app notifications (JH-10), written after the change commits; the dedupe key makes a retried change notify once.
  async function notify(s: HeritageSettings, base: { institution: string; jurisdiction?: string; synthetic?: boolean }, kind: string, recipients: string[], tag: string,
    content: { title: string; body: string; subject?: { id: string; number: string } }) {
    if (!s.notifyEvents.includes(kind)) return 0;
    let created = 0;
    await hosp.transact(async tx => {
      const at = tx.now().toISOString();
      for (const recipient of [...new Set(recipients)]) {
        const n: RitualNotification = { id: randomUUID(), dedupeKey: ['heritage', kind, tag, recipient, 'in-app'].join(':'), institution: base.institution, ...(base.jurisdiction ? { jurisdiction: base.jurisdiction } : {}),
          recipient, kind, channel: 'in-app', module: 'heritage', ...(content.subject ? { subjectId: content.subject.id, subjectNumber: content.subject.number } : {}), title: content.title, body: content.body,
          status: 'sent', attempts: 1, nextAttemptAt: at, createdAt: at, sentAt: at, providerRef: 'inbox', ...(base.synthetic ? { synthetic: true } : {}) };
        if (await tx.insert('ritualNotifications', n) === 'saved') created++;
      }
    });
    return created;
  }
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail'], outcome: EvidenceInput['outcome'] = 'allowed'): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome, institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion, detail } as EvidenceInput);
  const lineageEvents = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} }))
    : null;
  // Valuation in force (applied), for escalation, cover and authority limits.
  const valueOf = (v: Pick<Valuable, 'valuation'>) => v.valuation?.valueMinor ?? 0;
  // M15-01 (pre-GCP batch 7): set by src/heritage-records.ts; the current appraisal document of an item (none when records are not wired).
  const appraisalLookup: { current?: (valuableId: string, at: Date, maxAgeDays: number) => Promise<{ id: string; number: string; valueMinor: number } | null> } = {};
  // Photos and documents of an ornament: set by src/heritage-records.ts (needs the image store). Without it, intake takes the reference text only.
  const evidenceFiles: { check?: (op: Operation, institution: string, ids: string[]) => Promise<unknown[] | null>; link?: (ids: string[], v: Valuable) => Promise<void>;
    list?: (valuableId: string) => Promise<{ id: string; name: string; contentType: string; size: number; width?: number; height?: number; uploadedBy: string; uploadedAt: string }[]> } = {};
  // The executive officer decides at the top of the chain, so the EO's own ritual-issue request is authorised on the spot and marked as such (decision of
  // the project owner, 2026-12-20). Everyone else keeps the same-person rule. 'temple.operations.read' is held by the EO's seat (ordinary and final) and is
  // only used here together with the role check.
  const isEo = (op: Operation) => op.actor.assignment?.role === 'executive-officer';
  const eoAuto = (op: Operation, involved: (string | undefined)[]) => isEo(op) && involved.includes(op.actor.personId);
  const autoReason = (reason: string) => autoPrefix + ' ' + reason;
  const eoDuty = 'temple.operations.read';
  return { isEo, eoAuto, autoReason, eoDuty, access, core, store, hosp, options, production, settingsOf, templeOf, moduleState, gate, numberFor, entry, stepValuable, stepRecord, facts, synthetic, loadValuable, loadRecord, reader, holderOf,
    people, notify, systemEvent, lineageEvents, valueOf, appraisalLookup, evidenceFiles, operation, event, refuse, guarded, can, require, readAs, activeIn };
}
export type HeritageContext = ReturnType<typeof makeHeritageContext>;
type Eff = Awaited<ReturnType<HeritageContext['settingsOf']>>;
void (null as unknown as Eff);

// ---- Intake, valuation and revaluation, ritual issue and return. ----
export function makeHeritage(store: FundStore, access: FundAccess, options: HeritageOptions) {
  const ctx = makeHeritageContext(store, access, options);
  const { operation, event, refuse, guarded, can, require, gate, numberFor, stepValuable, stepRecord, facts, synthetic, loadValuable, loadRecord, notify, people, activeIn, valueOf } = ctx;

  // Phase 9 (DD-137): the linked Phase 8 ritual was cancelled after the issue was requested. Nothing new may go out for it; an item already out stays outstanding until it is really returned.
  const ritualCancelled = async (issue: HeritageIssue) => {
    const o = (await ctx.hosp.find('ritualOccurrences', { institution: issue.institution, number: issue.occurrenceRef! }, 1))[0];
    return !!o && o.status === 'cancelled';
  };
  const categoryFor = (kind: string, material: string): FindCategory => ['deity-ornament', 'crown-kavacha'].includes(kind) ? 'jewellery'
    : material.startsWith('gold') ? 'gold' : material.startsWith('silver') ? 'silver' : 'other';

  return {
    ctx,
    // JH-1: intake of a gift, existing inventory or a transfer-in. Same register numbering as hundi finds; awaiting custody by a different custodian.
    async intake(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.intake.record');
      const institution = op.actor.assignment?.institution;
      const temple = institution ? await options.registry.temple(institution) : null;
      if (!temple) return refuse(op, op.actor.assignment ? 'permission_denied' : 'assignment_required', 403);
      const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
      await require(op, [P.custody], place, temple.id);
      const { s } = await gate(op, temple.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const source = typeof body.source === 'string' && intakeSourceLabels.some(([k]) => k === body.source) ? body.source as 'gift' | 'inventory' | 'transfer-in' : null;
      const reference = typeof body.reference === 'string' && referencePattern.test(body.reference.trim()) ? body.reference.trim() : null;
      const kind = typeof body.kind === 'string' && s.settings.intakeKinds.includes(body.kind) ? body.kind : null;
      const material = typeof body.material === 'string' && materialLabels.some(([k]) => k === body.material) ? body.material : null;
      const description = text(body.description, 5, 200);
      const quantity = typeof body.quantity === 'string' && /^\d{1,3}$/.test(body.quantity) ? Number(body.quantity) : typeof body.quantity === 'number' && Number.isInteger(body.quantity) ? body.quantity : 1;
      const weight = body.weight === undefined || body.weight === '' ? undefined : milligrams(body.weight);
      const evidenceRef = typeof body.evidenceRef === 'string' && body.evidenceRef.trim() ? (referencePattern.test(body.evidenceRef.trim()) ? body.evidenceRef.trim() : null) : undefined;
      // Photos or documents chosen in the form, uploaded first (src/heritage-records.ts uploadEvidence); comma separated ids or a list.
      const fileIds = [...new Set((Array.isArray(body.evidenceFiles) ? body.evidenceFiles : typeof body.evidenceFiles === 'string' ? body.evidenceFiles.split(',') : [])
        .map(x => typeof x === 'string' ? x.trim() : '').filter(Boolean))];
      const files = !fileIds.length ? [] : !ctx.evidenceFiles.check || fileIds.some(x => !uuidPattern.test(x)) ? null : await ctx.evidenceFiles.check(op, temple.id, fileIds);
      // A retried intake names files that the first attempt already linked: return what the first one stored.
      if (files === null && requestKey) { const prior = (await store.find('valuables', { institution: temple.id, intakeKey: requestKey }, 1))[0]; if (prior) return { valuable: prior, replayed: true }; }
      const condition = conditionOf(body.condition ?? 'good');
      const purity = typeof body.purity === 'string' && body.purity.trim() ? text(body.purity, 2, 40) : undefined;
      const deity = typeof body.deity === 'string' && body.deity.trim() ? text(body.deity, 2, 80) : undefined;
      const assetNumber = typeof body.assetNumber === 'string' && body.assetNumber.trim() ? body.assetNumber.trim().slice(0, 64) : undefined;
      // Phase 9 asset master: English and Kannada names, dimensions, acquisition date, photography restriction. All optional; an unknown value is simply absent (never 0 or a placeholder).
      const optText = (v: unknown, lo: number, hi: number) => typeof v === 'string' && v.trim() ? text(v, lo, hi) : undefined;
      const nameEn = optText(body.nameEn, 2, 120), nameKn = optText(body.nameKn, 2, 120), dimensions = optText(body.dimensions, 2, 120);
      const acquiredOn = typeof body.acquiredOn === 'string' && body.acquiredOn.trim() ? (validDay(body.acquiredOn.trim()) && body.acquiredOn.trim() <= istDay(new Date()) ? body.acquiredOn.trim() : null) : undefined;
      const photographyRestricted = body.photographyRestricted === true || body.photographyRestricted === 'on' || body.photographyRestricted === 'true';
      const invalid = !requestKey ? 'request_key_required' : !source ? 'invalid_source' : !reference ? 'source_reference_required' : !kind ? 'invalid_kind' : !material ? 'invalid_material'
        : !description ? 'invalid_description' : quantity < 1 || quantity > 999 ? 'invalid_quantity' : weight === null ? 'invalid_weight' : s.settings.weightRequired && needsWeight(kind!, material!) && weight === undefined ? 'weight_required'
        : evidenceRef === null ? 'invalid_evidence_reference' : files === null ? 'invalid_evidence_file' : s.settings.evidenceRefRequired && !evidenceRef && !files.length ? 'evidence_reference_required' : !condition ? 'invalid_condition'
        : purity === null || deity === null || nameEn === null || nameKn === null || dimensions === null || acquiredOn === null ? 'invalid_description' : null;
      if (invalid || weight === null) return refuse(op, invalid ?? 'invalid_weight', 400, place, temple.id);
      // Phase 9 (DD-147): an item marked photography-restricted accepts documents but no photograph.
      if (photographyRestricted && (files ?? []).some(f => (f as { contentType?: string }).contentType === 'image/jpeg')) return refuse(op, 'photography_restricted', 403, place, temple.id);
      // An optional link to the Module 8 asset register (same temple only).
      if (assetNumber && !(await ctx.hosp.find('assets', { institution: temple.id, number: assetNumber }, 1)).length) return refuse(op, 'asset_not_found', 404, place, temple.id);
      const existing = (await store.find('valuables', { institution: temple.id, intakeKey: requestKey }, 1))[0];
      if (existing) { await ctx.evidenceFiles.link?.(fileIds, existing); return { valuable: existing, replayed: true }; }
      const result = await guarded(op, place, temple.id, async tx => {
        await activeIn(tx, temple.id);
        // A retried transaction (a concurrent twin of this request) returns what the first one stored.
        const twin = (await tx.find('valuables', { institution: temple.id, intakeKey: requestKey! }))[0];
        if (twin) return { valuable: twin, replayed: true };
        const at = tx.now().toISOString(), year = istDay(tx.now()).slice(0, 4);
        const intakeNumber = await numberFor(tx, temple.id, 'JHI');
        const v: Valuable = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, openingId: '', openingNumber: intakeNumber, boxCode: '', category: categoryFor(kind!, material!),
          description: description!, quantity, ...(weight !== undefined ? { weightMilligrams: weight } : {}), ...(evidenceRef ? { evidenceRef } : {}), recordedBy: op.actor.personId, recordedAt: at,
          status: 'awaiting_custody', registerNumber: `${temple.registryCode}/VAL-${year}/${String(await tx.nextNumber(temple.id, 'VAL-' + year)).padStart(6, '0')}`, version: 1, intakeKey: requestKey!,
          source: { kind: source!, reference: reference!, intakeNumber }, heritage: { kind: kind!, material: material!, ...(purity ? { purity } : {}), ...(deity ? { deity } : {}), ...(assetNumber ? { assetNumber } : {}),
            ...(nameEn ? { nameEn } : {}), ...(nameKn ? { nameKn } : {}), ...(dimensions ? { dimensions } : {}), ...(acquiredOn ? { acquiredOn } : {}), ...(photographyRestricted ? { photographyRestricted: true } : {}) },
          condition: condition!, valuations: [], history: [{ at, by: op.actor.personId, action: 'intake_recorded', detail: { intakeNumber, source: source!, kind: kind!, material: material!, condition: condition! } }], ...synthetic(op) };
        if (await tx.insert('valuables', v) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, v.id, { ...facts(v), intakeNumber, source: source!, sourceReference: redactText(reference!), kind: kind!, material: material!,
          ...(weight !== undefined ? { weightMilligrams: weight } : {}), condition: condition!, ...(assetNumber ? { assetNumber } : {}), ...(fileIds.length ? { evidenceFiles: fileIds.length } : {}) }));
        return { valuable: v, replayed: false };
      });
      await ctx.evidenceFiles.link?.(fileIds, result.valuable);
      return result;
    },

    // JH-2: valuation (first) or revaluation; a revaluation above the change threshold (or every one, by rule) waits for independent approval.
    async value(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.valuation.record');
      const v = await loadValuable(op, body.valuable, [P.value]);
      const place = placeOf(v);
      const { s } = await gate(op, v.institution, v.id);
      if (v.custodian === op.actor.personId || v.recordedBy === op.actor.personId) return refuse(op, 'self_valuation_refused', 403, place, v.id, facts(v));
      const valueMinor = toPaise(body.value), basis = text(body.basis, 5, 200);
      if (valueMinor === null || valueMinor <= 0 || !basis) return refuse(op, 'invalid_valuation', 400, place, v.id, facts(v));
      if (v.pendingRevaluation) return refuse(op, 'revaluation_pending', 409, place, v.id, facts(v));
      // JH-11: a value above the appraisal threshold needs a current appraisal document attached to the item.
      const appraisal = ctx.appraisalLookup.current && valueMinor > s.settings.appraisalAboveRupees * 100 ? await ctx.appraisalLookup.current(v.id, op.at, s.settings.appraisalMaxAgeDays) : undefined;
      if (appraisal === null) return refuse(op, 'appraisal_required', 409, place, v.id, { ...facts(v), valueMinor, thresholdMinor: s.settings.appraisalAboveRupees * 100 });
      const previous = v.valuation?.valueMinor;
      const changePermille = previous ? Math.round(Math.abs(valueMinor - previous) * 1000 / previous) : 0;
      const needsApproval = previous !== undefined && (s.settings.revaluationAlwaysApproved || changePermille > s.settings.revaluationApprovalPercent * 10);
      const result = await guarded(op, place, v.id, async tx => {
        await activeIn(tx, v.institution);
        const at = tx.now().toISOString();
        const fresh = await tx.get('valuables', v.id);
        if (fresh?.pendingRevaluation) throw new FundRefusal('revaluation_pending', 409);
        const e: ValuationEntry = { valueMinor, basis: basis!, by: op.actor.personId, at, kind: previous === undefined ? 'initial' : 'revaluation', status: needsApproval ? 'pending' : 'applied',
          ...(previous !== undefined ? { previousMinor: previous, changePermille } : {}) };
        const valuations = [...(fresh?.valuations ?? []), e];
        const states: Valuable['status'][] = ['awaiting_custody', 'in_custody', 'transfer_pending', 'disposal_pending', 'issued', 'lost'];
        const next = needsApproval
          ? await stepValuable(tx, v.id, states, { valuations, pendingRevaluation: true }, 'revaluation_proposed', op.actor.personId, { valueMinor, previousMinor: previous!, changePermille })
          : await stepValuable(tx, v.id, states, { valuations, valuation: { valueMinor, basis: basis!, by: op.actor.personId, at } }, previous === undefined ? 'valued' : 'revalued', op.actor.personId,
            { valueMinor, ...(previous !== undefined ? { previousMinor: previous, changePermille } : {}) });
        await tx.append(event(op, 'allowed', place, v.id, { ...facts(v), valueMinor, basis: redactText(basis!, 200), kind: e.kind, status: e.status, ...(appraisal ? { appraisalNumber: appraisal.number } : {}), ...(previous !== undefined ? { previousMinor: previous, changePermille } : {}) }));
        return next;
      });
      if (needsApproval) {
        const crew = await people(await ctx.templeOf(v.institution), op.at);
        await notify(s.settings, v, 'revaluation_pending', crew.approvers.filter(p => p !== op.actor.personId && p !== v.custodian), v.id + ':' + result.version,
          { title: 'Revaluation awaiting approval', body: `${v.registerNumber}: proposed value changes by ${(changePermille / 10).toFixed(1)}%.`, subject: { id: v.id, number: v.registerNumber ?? v.id } });
      }
      return result;
    },
    async decideRevaluation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.revaluation.decide');
      const probe = typeof body.valuable === 'string' && uuidPattern.test(body.valuable) ? await store.get('valuables', body.valuable) : null;
      const pending = probe?.valuations?.findLast(x => x.status === 'pending');
      const extra = { initiatorPersonId: pending?.by ?? probe?.custodian, amountMinor: pending?.valueMinor ?? 0 };
      if (probe && pending && [pending.by, probe.custodian, probe.recordedBy].includes(op.actor.personId) && can(op, P.approve, placeOf(probe), { ...extra, initiatorPersonId: op.actor.personId + ':other' })) {
        return refuse(op, 'self_review_refused', 403, placeOf(probe), probe.id);
      }
      const v = await loadValuable(op, body.valuable, [P.approve], extra);
      const place = placeOf(v);
      await gate(op, v.institution, v.id);
      const authority = ctx.core.decide(op, P.approve, place, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 300);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place, v.id, facts(v));
      if (!v.pendingRevaluation || !pending) return refuse(op, 'no_pending_revaluation', 409, place, v.id, facts(v));
      return guarded(op, place, v.id, async tx => {
        await activeIn(tx, v.institution);
        const at = tx.now().toISOString();
        const fresh = (await tx.get('valuables', v.id))!;
        const valuations = (fresh.valuations ?? []).map(x => x === undefined ? x : x.status === 'pending' ? { ...x, status: decision === 'approve' ? 'applied' as const : 'rejected' as const, decidedBy: op.actor.personId, decidedAt: at,
          decisionReason: reason!, authorityReference: authority?.authorityReference ?? '' } : x);
        const states: Valuable['status'][] = ['awaiting_custody', 'in_custody', 'transfer_pending', 'disposal_pending', 'issued', 'lost'];
        const next = decision === 'approve'
          ? await stepValuable(tx, v.id, states, { valuations, valuation: { valueMinor: pending.valueMinor, basis: pending.basis, by: pending.by, at } }, 'revalued', op.actor.personId,
            { valueMinor: pending.valueMinor, previousMinor: pending.previousMinor ?? 0, approvedBy: op.actor.personId }, ['pendingRevaluation'])
          : await stepValuable(tx, v.id, states, { valuations }, 'revaluation_rejected', op.actor.personId, { valueMinor: pending.valueMinor }, ['pendingRevaluation']);
        await tx.append({ ...event(op, 'allowed', place, v.id, { ...facts(v), decision, valueMinor: pending.valueMinor, proposedBy: pending.by, reason: redactText(reason!, 300),
          authorityReference: redactText(authority?.authorityReference ?? '') }), action: 'heritage.revaluation.' + decision });
        return next;
      });
    },

    // JH-3: issue request for a ritual, to a named priest with a current ritual assignment here, for at most the rule's hours.
    async requestIssue(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.issue.request');
      const v = await loadValuable(op, body.valuable, ctx.isEo(op) ? [...P.requestIssue, ctx.eoDuty] : P.requestIssue);
      const place = placeOf(v);
      const { s, temple } = await gate(op, v.institution, v.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const recipient = typeof body.recipient === 'string' && personPattern.test(body.recipient.trim()) ? body.recipient.trim() : null;
      const purpose = text(body.purpose, 5, 200), occasion = text(body.occasion, 3, 120);
      const outAt = istLocal(body.outAt), dueBack = istLocal(body.dueBack);
      const occurrenceRef = typeof body.occurrence === 'string' && body.occurrence.trim() ? body.occurrence.trim().slice(0, 64) : undefined;
      const invalid = !requestKey ? 'request_key_required' : !recipient ? 'recipient_required' : !purpose || !occasion ? 'invalid_purpose' : !outAt || !dueBack ? 'invalid_issue_window'
        : dueBack <= outAt ? 'invalid_issue_window' : outAt.getTime() < op.at.getTime() - 3_600_000 ? 'issue_in_past'
        : dueBack.getTime() - outAt.getTime() > s.settings.maxIssueHours * 3_600_000 ? 'issue_too_long' : null;
      if (invalid) return refuse(op, invalid, 400, place, v.id, facts(v));
      const replay = (await store.find('heritageIssues', { institution: v.institution, requestKey: requestKey! }, 1))[0];
      if (replay) return { issue: replay, replayed: true };
      if (recipient === op.actor.personId) return refuse(op, 'self_issue_refused', 403, place, v.id, facts(v));
      if (recipient === v.custodian) return refuse(op, 'custodian_cannot_receive', 403, place, v.id, facts(v));
      const crew = await people(temple, op.at);
      if (crew.known && !crew.recipients.includes(recipient!)) return refuse(op, 'recipient_not_eligible', 403, place, v.id, facts(v));
      // A link to a scheduled ritual occurrence (Module 11) of this temple on the issue day.
      let occurrence: { number: string; itemName: string } | undefined;
      if (occurrenceRef) {
        const o = (await ctx.hosp.find('ritualOccurrences', { institution: v.institution, number: occurrenceRef }, 1))[0];
        if (!o || o.status !== 'scheduled') return refuse(op, 'occurrence_not_found', 404, place, v.id, facts(v));
        if (o.day !== istDay(outAt!)) return refuse(op, 'occurrence_day_mismatch', 400, place, v.id, facts(v));
        occurrence = { number: o.number, itemName: o.itemName };
      }
      // Phase 9 (DD-136): an issue is tied to an actual scheduled ritual; a use that is not a ritual needs its reason stated and is recorded as an exception.
      const nonRitualReason = typeof body.nonRitualReason === 'string' && body.nonRitualReason.trim() ? text(body.nonRitualReason, 10, 200) : undefined;
      if (!occurrence && !nonRitualReason) return refuse(op, nonRitualReason === null ? 'invalid_purpose' : 'occurrence_required', 400, place, v.id, facts(v));
      if (v.hold) return refuse(op, v.hold.kind === 'restoration' ? 'item_under_restoration' : 'item_suspended', 409, place, v.id, { ...facts(v), hold: v.hold.kind });
      if (v.status !== 'in_custody') return refuse(op, 'invalid_valuable_state', 409, place, v.id, { ...facts(v), status: v.status });
      if (v.openIncident) return refuse(op, 'item_under_incident', 409, place, v.id, facts(v));
      if (v.condition === 'damaged') return refuse(op, 'item_damaged', 409, place, v.id, facts(v));
      const result = await guarded(op, place, v.id, async tx => {
        await activeIn(tx, v.institution);
        const at = tx.now().toISOString();
        const number = await numberFor(tx, v.institution, 'JIS');
        const authorised = !s.settings.issueAuthorisation;
        const issue: HeritageIssue = { id: randomUUID(), institution: v.institution, jurisdiction: v.jurisdiction, number, requestKey: requestKey!, valuableId: v.id, registerNumber: v.registerNumber ?? v.id,
          purpose: purpose!, occasion: occurrence ? occasion! + ' · ' + occurrence.itemName : occasion!, ...(occurrence ? { occurrenceRef: occurrence.number } : {}), ...(!occurrence && nonRitualReason ? { nonRitualReason } : {}), recipient: recipient!,
          requestedBy: op.actor.personId, requestedAt: at, outAt: outAt!.toISOString(), dueBack: dueBack!.toISOString(), status: authorised ? 'authorised' : 'requested', open: true, version: 1,
          ...(authorised ? { authorisation: { by: 'rule:JH-3', at, reason: 'Independent authorisation not required by the rule in effect', authorityReference: '', decision: 'authorised' as const } } : {}),
          history: [ctx.entry(op.actor.personId, at, 'requested', { recipient: recipient!, dueBack: dueBack!.toISOString() })], ...synthetic(op) };
        if (await tx.insert('heritageIssues', issue) === 'duplicate') {
          const again = (await tx.find('heritageIssues', { institution: v.institution, requestKey: requestKey! }))[0];
          if (again) return { issue: again, replayed: true };
          throw new FundRefusal('issue_already_open', 409, facts(v));
        }
        await tx.append(event(op, 'allowed', place, issue.id, { ...facts(v), issueNumber: number, valuable: v.id, recipient: recipient!, outAt: issue.outAt, dueBack: issue.dueBack,
          purpose: redactText(purpose!, 200), ...(occurrence ? { occurrenceNumber: occurrence.number } : {}), authorisation: authorised ? 'not_required' : 'required' }));
        return { issue, replayed: false };
      });
      if (!result.replayed) await notify(s.settings, v, 'issue_requested', crew.authorisers.filter(p => ![op.actor.personId, v.custodian, recipient].includes(p)), result.issue.id,
        { title: 'Ritual issue to authorise', body: `${result.issue.number}: ${v.registerNumber} for ${result.issue.occasion}.`, subject: { id: result.issue.id, number: result.issue.number } });
      // The executive officer's own request is authorised at once and marked as auto-approved. If that is refused it waits for the usual authoriser.
      if (!result.replayed && result.issue.status === 'requested' && ctx.isEo(op)) {
        try { return { ...result, issue: await (this as unknown as AutoApi).authoriseIssue(session, { issue: result.issue.id, decision: 'authorise', reason: 'Requested and authorised by the executive officer.' }) as HeritageIssue }; } catch { /* stays requested */ }
      }
      return result;
    },
    async authoriseIssue(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.issue.authorise');
      const probe = typeof body.issue === 'string' && uuidPattern.test(body.issue) ? await store.get('heritageIssues', body.issue) : null;
      const item = probe ? await store.get('valuables', probe.valuableId) : null;
      const s = item ? (await ctx.settingsOf(await ctx.templeOf(item.institution))).settings : null;
      // The authoriser's instrument must cover the item's value above the rule's limit (JH-3).
      const amountMinor = item && s && valueOf(item) >= s.issueValueLimitRupees * 100 ? valueOf(item) : 0;
      const auto = !!probe && !!item && ctx.eoAuto(op, [probe.requestedBy, probe.recipient, item.custodian]);
      const extra = { initiatorPersonId: auto ? op.actor.personId + ':other' : probe?.requestedBy, amountMinor };
      if (!auto && probe && item && [probe.requestedBy, probe.recipient, item.custodian].includes(op.actor.personId) && can(op, P.authorise, placeOf(probe), { ...extra, initiatorPersonId: op.actor.personId + ':other' })) {
        return refuse(op, 'authoriser_not_independent', 403, placeOf(probe), probe.id);
      }
      // The EO's own request needs no authority instrument: the EO is the top of the chain (the limit exists to bring the EO in, and the EO is the one asking).
      const issue = await loadRecord(op, 'heritageIssues', body.issue, auto ? [ctx.eoDuty] : [P.authorise], () => extra) as HeritageIssue;
      const place = placeOf(issue);
      const { s: eff } = await gate(op, issue.institution, issue.id);
      if (issue.occurrenceRef && await ritualCancelled(issue)) return refuse(op, 'ritual_cancelled', 409, place, issue.id);
      if (item?.hold && body.decision === 'authorise') return refuse(op, item.hold.kind === 'restoration' ? 'item_under_restoration' : 'item_suspended', 409, place, issue.id);
      const authority = auto ? undefined : ctx.core.decide(op, P.authorise, place, extra);
      const decision = body.decision === 'authorise' || body.decision === 'reject' ? body.decision : null;
      const typed = text(body.reason, 5, 300), reason = typed && auto ? ctx.autoReason(typed) : typed;
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place, issue.id);
      const next = await guarded(op, place, issue.id, async tx => {
        await activeIn(tx, issue.institution);
        const at = tx.now().toISOString();
        const authorisation = { by: op.actor.personId, at, reason: reason!, authorityReference: authority?.authorityReference ?? '', decision: decision === 'authorise' ? 'authorised' as const : 'rejected' as const };
        const updated: HeritageIssue = await stepRecord(tx, 'heritageIssues', issue.id, ['requested'], { status: decision === 'authorise' ? 'authorised' : 'rejected', authorisation }, op.actor.personId,
          decision === 'authorise' ? 'authorised' : 'rejected', { reason: redactText(reason!, 300) }, decision === 'reject' ? ['open'] : []);
        await tx.append({ ...event(op, 'allowed', place, issue.id, { issueNumber: issue.number, valuable: issue.valuableId, registerNumber: issue.registerNumber, decision, requestedBy: issue.requestedBy,
          recipient: issue.recipient, authorityReference: redactText(authority?.authorityReference ?? ''), reason: redactText(reason!, 300), ...(auto ? { autoApproved: true } : {}) }), action: 'heritage.issue.' + decision });
        return updated;
      });
      if (decision === 'authorise') await notify(eff.settings, issue, 'issue_authorised', [item?.custodian ?? '', issue.recipient].filter(Boolean), issue.id,
        { title: 'Ritual issue authorised', body: `${issue.number}: ${issue.registerNumber} to ${issue.recipient}, back by ${issue.dueBack}.`, subject: { id: issue.id, number: issue.number } });
      return next;
    },
    async cancelIssue(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.issue.cancel');
      const issue = await loadRecord(op, 'heritageIssues', body.issue, [...P.requestIssue, P.authorise], d => ({ initiatorPersonId: (d as unknown as HeritageIssue).requestedBy, amountMinor: 0 })) as HeritageIssue;
      const place = placeOf(issue);
      const reason = text(body.reason, 5, 300);
      if (!reason) return refuse(op, 'reason_required', 400, place, issue.id);
      if (!['requested', 'authorised'].includes(issue.status)) return refuse(op, 'invalid_issue_state', 409, place, issue.id, { status: issue.status });
      return guarded(op, place, issue.id, async tx => {
        const updated = await stepRecord(tx, 'heritageIssues', issue.id, ['requested', 'authorised'], { status: 'cancelled' }, op.actor.personId, 'cancelled', { reason: redactText(reason!, 300) }, ['open']);
        await tx.append(event(op, 'allowed', place, issue.id, { issueNumber: issue.number, valuable: issue.valuableId, reason: redactText(reason!, 300) }));
        return updated as HeritageIssue;
      });
    },
    // JH-4: the current custodian hands the item over (weight and condition out); the item becomes "issued".
    async handOver(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.issue.handover');
      const issue = await loadRecord(op, 'heritageIssues', body.issue, [P.custody]) as HeritageIssue;
      const place = placeOf(issue);
      await gate(op, issue.institution, issue.id);
      const v = (await store.get('valuables', issue.valuableId))!;
      if (v.custodian !== op.actor.personId) return refuse(op, 'not_current_custodian', 403, place, issue.id, facts(v));
      if (issue.recipient === op.actor.personId) return refuse(op, 'custodian_cannot_receive', 403, place, issue.id, facts(v));
      if (issue.status !== 'authorised') return refuse(op, 'invalid_issue_state', 409, place, issue.id, { status: issue.status });
      if (v.hold) return refuse(op, v.hold.kind === 'restoration' ? 'item_under_restoration' : 'item_suspended', 409, place, issue.id, facts(v));
      if (issue.occurrenceRef && await ritualCancelled(issue)) return refuse(op, 'ritual_cancelled', 409, place, issue.id, facts(v));
      if (Date.parse(issue.dueBack) <= op.at.getTime()) return refuse(op, 'issue_window_passed', 409, place, issue.id, facts(v));
      const weight = body.weight === undefined || body.weight === '' ? undefined : milligrams(body.weight);
      const condition = conditionOf(body.condition);
      if (weight === null || !condition) return refuse(op, 'invalid_handover', 400, place, issue.id, facts(v));
      if (v.weightMilligrams !== undefined && weight === undefined) return refuse(op, 'weight_required', 400, place, issue.id, facts(v));
      return guarded(op, place, issue.id, async tx => {
        await activeIn(tx, issue.institution);
        const at = tx.now().toISOString();
        const fresh = (await tx.get('valuables', v.id))!;
        if (fresh.openIncident) throw new FundRefusal('item_under_incident', 409);
        await stepValuable(tx, v.id, ['in_custody'], { status: 'issued', issue: { id: issue.id, number: issue.number, recipient: issue.recipient, dueBack: issue.dueBack }, condition: condition! }, 'issue_handed_over', op.actor.personId,
          { issueNumber: issue.number, recipient: issue.recipient, ...(weight !== undefined ? { weightMilligrams: weight } : {}), condition: condition! });
        const updated = await stepRecord(tx, 'heritageIssues', issue.id, ['authorised'], { status: 'handed_over', handover: { by: op.actor.personId, at, ...(weight !== undefined ? { weightMilligrams: weight } : {}), condition: condition! } },
          op.actor.personId, 'handed_over', { condition: condition! });
        await tx.append(event(op, 'allowed', place, issue.id, { issueNumber: issue.number, valuable: v.id, registerNumber: issue.registerNumber, recipient: issue.recipient,
          ...(weight !== undefined ? { weightMilligrams: weight } : {}), condition: condition! }));
        return updated as HeritageIssue;
      });
    },
    // The named recipient acknowledges receipt (second signature of the handover).
    async acknowledge(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.issue.acknowledge');
      const issue = await loadRecord(op, 'heritageIssues', body.issue, [P.recipient]) as HeritageIssue;
      const place = placeOf(issue);
      if (issue.recipient !== op.actor.personId) return refuse(op, 'not_issue_recipient', 403, place, issue.id);
      if (issue.status !== 'handed_over') return refuse(op, 'invalid_issue_state', 409, place, issue.id, { status: issue.status });
      return guarded(op, place, issue.id, async tx => {
        const at = tx.now().toISOString();
        const updated = await stepRecord(tx, 'heritageIssues', issue.id, ['handed_over'], { status: 'issued', acknowledgement: { by: op.actor.personId, at } }, op.actor.personId, 'acknowledged');
        await stepValuable(tx, issue.valuableId, ['issued'], {}, 'issue_acknowledged', op.actor.personId, { issueNumber: issue.number });
        await tx.append(event(op, 'allowed', place, issue.id, { issueNumber: issue.number, valuable: issue.valuableId, registerNumber: issue.registerNumber }));
        return updated as HeritageIssue;
      });
    },
    // The recipient hands the item back (first signature of the return).
    async offerReturn(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.issue.return.offer');
      const issue = await loadRecord(op, 'heritageIssues', body.issue, [P.recipient]) as HeritageIssue;
      const place = placeOf(issue);
      if (issue.recipient !== op.actor.personId) return refuse(op, 'not_issue_recipient', 403, place, issue.id);
      if (issue.status !== 'issued') return refuse(op, 'invalid_issue_state', 409, place, issue.id, { status: issue.status });
      const note = typeof body.note === 'string' && body.note.trim() ? text(body.note, 3, 300) : 'Returned after the ritual';
      if (!note) return refuse(op, 'invalid_note', 400, place, issue.id);
      return guarded(op, place, issue.id, async tx => {
        const at = tx.now().toISOString();
        const updated = await stepRecord(tx, 'heritageIssues', issue.id, ['issued'], { status: 'return_offered', returnOffer: { by: op.actor.personId, at, note } }, op.actor.personId, 'return_offered');
        await stepValuable(tx, issue.valuableId, ['issued'], {}, 'issue_return_offered', op.actor.personId, { issueNumber: issue.number });
        await tx.append(event(op, 'allowed', place, issue.id, { issueNumber: issue.number, valuable: issue.valuableId, registerNumber: issue.registerNumber, note: redactText(note, 300) }));
        return updated as HeritageIssue;
      });
    },
    // The custodian receives it back, weighing it and recording its condition; a mismatch raises a discrepancy at once (JH-4).
    async receiveReturn(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.issue.return.receive');
      const issue = await loadRecord(op, 'heritageIssues', body.issue, [P.custody]) as HeritageIssue;
      const place = placeOf(issue);
      const { s } = await gate(op, issue.institution, issue.id);
      const v = (await store.get('valuables', issue.valuableId))!;
      if (issue.recipient === op.actor.personId) return refuse(op, 'self_custody_refused', 403, place, issue.id, facts(v));
      if (v.custodian !== op.actor.personId) return refuse(op, 'not_current_custodian', 403, place, issue.id, facts(v));
      if (issue.status !== 'return_offered') return refuse(op, 'invalid_issue_state', 409, place, issue.id, { status: issue.status });
      const weight = body.weight === undefined || body.weight === '' ? undefined : milligrams(body.weight);
      const condition = conditionOf(body.condition);
      const note = typeof body.note === 'string' && body.note.trim() ? text(body.note, 3, 300) : 'Received back into custody';
      if (weight === null || !condition || !note) return refuse(op, 'invalid_return', 400, place, issue.id, facts(v));
      const outWeight = issue.handover?.weightMilligrams;
      if (outWeight !== undefined && weight === undefined) return refuse(op, 'weight_required', 400, place, issue.id, facts(v));
      if (s.settings.conditionCheckOnReturn && !body.condition) return refuse(op, 'condition_required', 400, place, issue.id, facts(v));
      const tolerance = outWeight !== undefined ? Math.floor(outWeight * s.settings.weightTolerancePermille / 1000) : 0;
      const weightOff = outWeight !== undefined && weight !== undefined && Math.abs(weight - outWeight) > tolerance;
      const conditionOff = worse(condition!, issue.handover?.condition);
      const result = await guarded(op, place, issue.id, async tx => {
        await activeIn(tx, issue.institution);
        const at = tx.now().toISOString();
        const raised: HeritageDiscrepancy[] = [];
        if (weightOff || conditionOff) {
          const d: HeritageDiscrepancy = { id: randomUUID(), institution: issue.institution, jurisdiction: issue.jurisdiction, number: await numberFor(tx, issue.institution, 'JDS'), sourceKey: 'return:' + issue.id,
            source: { kind: 'return', id: issue.id, number: issue.number }, valuableId: v.id, registerNumber: issue.registerNumber, kind: 'return_mismatch',
            facts: { ...(outWeight !== undefined ? { weightOutMilligrams: outWeight } : {}), ...(weight !== undefined ? { weightBackMilligrams: weight } : {}), toleranceMilligrams: tolerance,
              conditionOut: issue.handover?.condition ?? '', conditionBack: condition!, recipient: issue.recipient },
            owner: op.actor.personId, raisedAt: at, dueDay: addDays(istDay(tx.now()), s.settings.discrepancyResponseDays), status: 'open', open: true, valueMinor: valueOf(v), version: 1,
            history: [ctx.entry(op.actor.personId, at, 'raised', { kind: 'return_mismatch' })], ...synthetic(op) };
          if (await tx.insert('heritageDiscrepancies', d) === 'saved') raised.push(d);
          await tx.append(event(op, 'allowed', place, d.id, { discrepancyNumber: d.number, valuable: v.id, registerNumber: d.registerNumber, kind: d.kind, source: issue.number, ...d.facts }, 'heritage.discrepancy.raise'));
        }
        await stepValuable(tx, v.id, ['issued'], { status: 'in_custody', condition: condition! }, 'issue_returned', op.actor.personId,
          { issueNumber: issue.number, ...(weight !== undefined ? { weightMilligrams: weight } : {}), condition: condition!, mismatch: weightOff || conditionOff }, ['issue']);
        const updated = await stepRecord(tx, 'heritageIssues', issue.id, ['return_offered'], { status: 'returned', receipt: { by: op.actor.personId, at, ...(weight !== undefined ? { weightMilligrams: weight } : {}),
          condition: condition!, note: note!, discrepancyIds: raised.map(d => d.id) } }, op.actor.personId, 'returned', { mismatch: weightOff || conditionOff }, ['open']);
        await tx.append(event(op, 'allowed', place, issue.id, { issueNumber: issue.number, valuable: v.id, registerNumber: issue.registerNumber, recipient: issue.recipient,
          ...(weight !== undefined ? { weightMilligrams: weight } : {}), ...(outWeight !== undefined ? { weightOutMilligrams: outWeight } : {}), condition: condition!, weightOff, conditionOff,
          late: at > issue.dueBack, discrepancies: raised.map(d => d.number).join(',') }));
        return { issue: updated as HeritageIssue, discrepancies: raised };
      });
      for (const d of result.discrepancies) await notify(s.settings, d, 'discrepancy_raised', [d.owner], d.id, { title: 'Discrepancy on return', body: `${d.number}: ${d.registerNumber} came back outside the weight or condition recorded at handover.`, subject: { id: d.id, number: d.number } });
      return result;
    },
  };
}
// What the auto-authorisation of the executive officer's own request calls back into (kept apart so the object's type does not refer to itself).
type AutoApi = { authoriseIssue(session: string, body: Record<string, unknown>): Promise<unknown> };
export type Heritage = ReturnType<typeof makeHeritage>;
export { conditionLabels, incidentKindLabels, label };
export type { DiscrepancyKind, HeritageCoverage, HeritageIncident, HeritageInspection, InspectionLine };

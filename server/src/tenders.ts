import { itmsIdentity } from './temple-profile.ts';
// Tenders, Contracts & Works (Module 16), part 1: the vendor register and the tender up to the award.
//
//   vendor: registered ─► verified by a different person with sanction power (TW-2) ─► may bid; debarment and its lifting need an authority
//   tender: draft ─► routed ─► sanctioned (a different person, authority covering the estimate) ─► published (bid period, simulated portal)
//           ─► corrigenda (extend only) ─► bids recorded sealed before the due time ─► opened after it in front of the panel (TW-4)
//           ─► conflict declarations and technical evaluations by the panel bound to the tender ─► report sealed with a checksum (TW-5)
//           ─► award signatures by sanctioners bound to the tender, one or two by value, none of them a preparer or evaluator (TW-6) ─► awarded
// Contracts, amendments, milestones, measurement, bills and completion follow in src/works.ts.
// Rules are the TW-1 … TW-12 settings (src/tenders-policy.ts) in effect for the temple's district; in production every write is refused until the
// department has decided all of them. Every allowed and refused action writes an evidence event on the shared chain (refusals through the
// shared core). Records carry version fences and request keys, so racing writers re-check and retries are idempotent.
// Reused: Identity & Access roles and case bindings (tender.evaluate and tender.award are case actions, bound to the tender code), authority
// instruments with amount limits, the procurement approval power of Module 7 (purchase.request.approve) for the sanction, the module gate,
// the pilot-rule path, the evidence chain and lineage.
import { singleLineActor } from './approval-line.ts';
import { autoApprove, eoOwnReason, isEoOwn, ownMark } from './eo-own.ts';
import { forLine } from './approval-line.ts';
import { createHash, randomUUID } from 'node:crypto';
import type { Account } from './access.ts';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, Retry, addDays, hospitalityCore, istInstant, keyPattern, refPattern, text, timePattern, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx, Tender, TenderBid, TenderItem, TenderRank, TenderVendor } from './hospitality-store.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import type { Assignment } from './roles.ts';
import { istDay } from './settlement.ts';
import { categoryLabels, tenderSettings, tendersPending, tendersPolicy, unitLabels } from './tenders-policy.ts';
import type { TenderSettings } from './tenders-policy.ts';
import type { PayoutSeam } from './sanitation-simulators.ts';

export type TenderWorkforce = (institution: string) => Promise<Pick<Account, 'personId' | 'enabled' | 'assignments'>[]>;
// The e-procurement portal seam (TW-1). Development and tests: the in-process simulator below. No live portal is configured anywhere.
export type PortalSeam = { publish(input: { key: string; temple: string; tenderNumber: string; title: string; dueAt: string }): Promise<{ reference: string }> };
export function simulatedPortal(): PortalSeam & { published: Map<string, { reference: string; tenderNumber: string; dueAt: string; calls: number }> } {
  const published = new Map<string, { reference: string; tenderNumber: string; dueAt: string; calls: number }>();
  return {
    published,
    async publish(input) {
      const existing = published.get(input.key);
      if (existing) { existing.calls++; return { reference: existing.reference }; }
      const reference = 'SIM-EPROC-' + createHash('sha256').update('eproc:' + input.key).digest('hex').slice(0, 10).toUpperCase();
      published.set(input.key, { reference, tenderNumber: input.tenderNumber, dueAt: input.dueAt, calls: 1 });
      return { reference };
    },
  };
}
export type TenderOptions = HospitalityOptions & { evidenceLog?: { all(): Promise<EvidenceEvent[]> }; workforce?: TenderWorkforce; portal?: PortalSeam; payout?: PayoutSeam };

export const P = tendersPolicy.permissions;
export const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
export const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
export const codePattern = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
export const itemCodePattern = /^[A-Z0-9][A-Z0-9.-]{0,11}$/;
export const systemActor = 'system:tenders';
export const intOf = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && /^\d{1,9}$/.test(v.trim()) ? Number(v.trim()) : null;
export const lines = (v: unknown, max = 60) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/\r?\n/) : []).map(x => x.trim()).filter(Boolean).slice(0, max);
export const flag = (v: unknown) => v === true || v === 'true' || v === 'on' || v === 'yes';
const dateOf = (v: Date | string | undefined) => v === undefined ? undefined : new Date(v);
export const current = (a: Assignment, now: Date) => !a.revoked && dateOf(a.validFrom)! <= now && (!a.validUntil || dateOf(a.validUntil)! > now)
  && (!a.contract || (a.contract.rosterActive && dateOf(a.contract.endsOn)! > now && !!a.contract.vendor && !!a.contract.rosterRef));
export const percentOf = (amount: number, percent: number) => Math.ceil(amount * percent / 100);
export const debarredOn = (v: Pick<TenderVendor, 'debarment'>, day: string) => !!v.debarment && !v.debarment.liftedAt && v.debarment.from <= day && day <= v.debarment.until;
export const mask = <T extends object>(b: T) => ({ ...b, rates: [] as { code: string; rateMinor: number }[], totalMinor: null as number | null, sealed: true as const });

// Bid ranking from the recorded evaluations (TW-5): pure, so the report checksum can be recomputed by tests and the Mongo check.
export function rankBids(t: Pick<Tender, 'evaluations' | 'conflicts' | 'estimateMinor'>, bids: Pick<TenderBid, 'id' | 'number' | 'vendorId' | 'vendorName' | 'totalMinor'>[], s: Pick<TenderSettings, 'abnormalLowPercent'>): TenderRank[] {
  const recused = new Set(t.conflicts.filter(c => c.conflicted).map(c => c.personId));
  const rows = bids.map(b => {
    const votes = t.evaluations.filter(e => e.bidId === b.id && !recused.has(e.personId));
    const yes = votes.filter(v => v.qualified).length, no = votes.length - yes;
    return { bidId: b.id, bidNumber: b.number, vendorId: b.vendorId, vendorName: b.vendorName, totalMinor: b.totalMinor, qualified: yes > no, votes: { qualified: yes, not: no },
      abnormallyLow: b.totalMinor * 100 < t.estimateMinor * (100 - s.abnormalLowPercent) } as TenderRank;
  });
  const qualified = rows.filter(r => r.qualified).sort((a, b) => a.totalMinor - b.totalMinor || a.bidNumber.localeCompare(b.bidNumber));
  qualified.forEach((r, i) => { r.rank = i + 1; });
  return [...qualified, ...rows.filter(r => !r.qualified).sort((a, b) => a.bidNumber.localeCompare(b.bidNumber))];
}
export const reportChecksum = (tenderNumber: string, ranking: TenderRank[], evaluations: Tender['evaluations'], conflicts: Tender['conflicts']) =>
  createHash('sha256').update(JSON.stringify({ tenderNumber, ranking: ranking.map(r => [r.bidNumber, r.vendorId, r.totalMinor, r.qualified, r.rank ?? null, r.abnormallyLow]),
    evaluations: [...evaluations].sort((a, b) => (a.personId + a.bidId).localeCompare(b.personId + b.bidId)).map(e => [e.personId, e.bidId, e.qualified, e.reason]),
    conflicts: [...conflicts].sort((a, b) => a.personId.localeCompare(b.personId)).map(c => [c.personId, c.conflicted]) })).digest('hex');

export function makeTenderContext(store: HospitalityStore, access: FundAccess, options: TenderOptions) {
  const core = hospitalityCore(store, access, options);
  const { refuse, readAs, reasonFor, can } = core;
  const production = !!options.production;
  const portal = options.portal ?? simulatedPortal();
  const settingsOf = async (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'> & { approvalLine?: string }) => {
    const approved = await store.find('rules', { scopeKey: t.stateScope + '|' + t.jurisdiction, status: 'approved' }, 500);
    return forLine(tenderSettings(approved.filter(v => v.rule.startsWith('TW-')), production), t);
  };
  type Effective = Awaited<ReturnType<typeof settingsOf>>;
  const policyRef = (s: Effective) => ({ version: s.policy.version, source: s.policy.source });
  const templeOf = async (institution: string) => (await options.registry.temple(institution))!;
  const numberFor = async (tx: HospitalityTx, institution: string, series: 'VEN' | 'TND' | 'BID' | 'AWD' | 'WC' | 'AMD' | 'MB' | 'WB') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'TENDERS-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  // Temple-wide readers (approval powers read as "could decide something prepared by someone else here").
  const reader = (op: Operation, place: Place) => P.read.some(p => can(op, p, place, readAs(op)));
  // Case-bound people (evaluation panel member or procurement sanctioner) see the tender of their case and its contract.
  const caseCode = (op: Operation) => {
    const a = op.actor.assignment;
    return a && a.caseId && [P.evaluate, P.award].some(p => grantedPermissions(a).includes(p)) ? a.caseId : null;
  };
  // Contractor's staff: the work binding is the tender code, the vendor link the contract's vendor reference.
  const contractorOf = (op: Operation) => {
    const a = op.actor.assignment;
    return a && a.workOrderId && grantedPermissions(a).includes(P.contractor) && a.contract && current(a, op.at) ? { workRef: a.workOrderId, vendorRef: a.contract.vendor } : null;
  };
  async function myTemple(op: Operation) {
    const a = op.actor.assignment;
    const temple = a && assignmentWorkspace(a.role) === 'temple' ? await options.registry.temple(a.institution) : null;
    if (!temple) return refuse(op, a ? reasonFor(op, [...P.read, P.evaluate, P.award, P.contractor]) : 'assignment_required', 403);
    const place = { id: temple.id, jurisdiction: temple.jurisdiction } as Place;
    const mode = reader(op, place) ? 'temple' as const : caseCode(op) ? 'case' as const : contractorOf(op) ? 'contractor' as const : null;
    if (!mode) return refuse(op, reasonFor(op, [...P.read, P.evaluate, P.award, P.contractor], place), 403, place, temple.id);
    return { temple, place, mode };
  }
  // Production gate (TW-1 … TW-12): every write is refused until the department has decided every rule for this district.
  async function gate(op: Operation, temple: Pick<TempleRecord, 'id' | 'stateScope' | 'jurisdiction'>, place: Place) {
    const s = await settingsOf(temple);
    if (production && !s.productionReady) return refuse(op, 'tender_rules_pending', 409, place, temple.id, { missing: s.missing.join(',') });
    return s;
  }
  const lineageEvents = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} }))
    : null;
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome: 'allowed', institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion, detail } as EvidenceInput);
  // People of the temple who hold a tender power now (current assignments only): the panel and the sanctioners of one tender code.
  async function people(temple: TempleRecord, at: Date, code?: string) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    const resource = { institution: temple.id, jurisdiction: temple.jurisdiction, ...(code ? { caseId: code } : {}) };
    const out = { panel: new Set<string>(), sanctioners: new Set<string>() };
    for (const account of staff) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== temple.id || !current(a, at)) continue;
        if (code && grantedPermissions(a).includes(P.evaluate) && roleDecision(a, P.evaluate, resource, account.personId, at)) out.panel.add(account.personId);
        if (code && grantedPermissions(a).includes(P.award) && roleDecision(a, P.award, { ...resource, initiatorPersonId: 'holder-lookup:other', amountMinor: 0 }, account.personId, at)) out.sanctioners.add(account.personId);
      }
    }
    return { panel: [...out.panel].sort(), sanctioners: [...out.sanctioners].sort() };
  }
  async function loadTender(id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('tenders', id) : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  async function freshTender(tx: HospitalityTx, id: string, expected?: number | null) {
    const t = await tx.get('tenders', id);
    if (!t) throw new Refusal('tender_not_found', 404);
    if (expected !== undefined && expected !== null && expected !== t.version) throw new Refusal('tender_changed_meanwhile', 409, { version: t.version });
    return t;
  }
  async function saveTender(tx: HospitalityTx, t: Tender, set: Partial<Tender>, action: string, by: string, at: string, detail?: Record<string, string | number | boolean>) {
    const next = { ...set, version: t.version + 1, history: [...t.history, entry(by, at, action, detail)] };
    if (!await tx.update('tenders', t.id, { version: t.version }, next)) throw new Retry();
    return { ...t, ...next } as Tender;
  }
  const tenderFacts = (t: Pick<Tender, 'id' | 'number' | 'code'>) => ({ tender: t.id, tenderNumber: t.number, code: t.code });
  const versionOf = (body: Record<string, unknown>) => intOf(body.version);
  return { store, core, options, production, portal, settingsOf, policyRef, templeOf, numberFor, reader, caseCode, contractorOf, myTemple, gate, lineageEvents, systemEvent, people,
    loadTender, freshTender, saveTender, tenderFacts, versionOf };
}
export type TenderCtx = ReturnType<typeof makeTenderContext>;

export function makeTenders(store: HospitalityStore, access: FundAccess, options: TenderOptions) {
  const ctx = makeTenderContext(store, access, options);
  return { ctx, ...makeVendors(ctx), ...makeTenderFlow(ctx), ...makeTenderReads(ctx) };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Vendor register (TW-2)
function makeVendors(ctx: TenderCtx) {
  const { store, core, numberFor, gate, myTemple } = ctx;
  const { operation, event, refuse, guarded, require, synthetic, placeOf, decide, can, activeIn } = core;
  async function loadVendor(op: Operation, id: unknown, permission: string, extra: (v: TenderVendor) => Record<string, unknown> = () => ({})) {
    const v = typeof id === 'string' && uuidPattern.test(id) ? await store.get('tenderVendors', id) : null;
    if (v && extra(v).initiatorPersonId === op.actor.personId && can(op, permission, placeOf(v), { ...extra(v), initiatorPersonId: op.actor.personId + ':other' })) {
      return refuse(op, 'self_review_refused', 403, placeOf(v), v.id);
    }
    await require(op, [permission], v ? placeOf(v) : null, typeof id === 'string' ? id.slice(0, 64) : undefined, v ? extra(v) : undefined);
    return v!;
  }
  const vendors = {
    async registerVendor(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.vendor.register');
      const { temple, place } = await myTemple(op);
      await require(op, [P.draft], place, temple.id);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const name = text(body.name, 3, 100), city = text(body.city, 2, 60);
      const ref = typeof body.registrationRef === 'string' && /^[A-Z0-9][A-Z0-9/-]{3,31}$/.test(body.registrationRef.trim().toUpperCase()) ? body.registrationRef.trim().toUpperCase() : null;
      const cats = [...new Set(lines(body.categories ?? body['categories[]']).flatMap(x => x.split(',')).map(x => x.trim()))];
      const invalid = !requestKey ? 'request_key_required' : !name ? 'name_required' : !ref ? 'invalid_registration_reference' : !city ? 'city_required'
        : !cats.length || cats.some(c => !categoryLabels.some(([k]) => k === c)) ? 'invalid_categories' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const print = fingerprint({ name, ref, cats: [...cats].sort(), city });
      return guarded(op, place, temple.id, async tx => {
        await activeIn(tx, temple.id, 'tenders', ['not_requested', 'suspended']);
        const [prior] = await tx.find('tenderVendors', { institution: temple.id, requestKey });
        if (prior) {
          if (fingerprint({ name: prior.name, ref: prior.registrationRef, cats: [...prior.categories].sort(), city: prior.city }) !== print) throw new Refusal('request_key_reused', 409);
          return { vendor: prior, replayed: true };
        }
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'VEN');
        const vendor: TenderVendor = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, name: name!, registrationRef: ref!,
          categories: cats, city: city!, status: s.vendorVerification ? 'pending' : 'verified', registeredBy: op.actor.personId, registeredAt: at, version: 1,
          history: [entry(op.actor.personId, at, 'registered')], ...synthetic(op) };
        if (await tx.insert('tenderVendors', vendor) === 'duplicate') throw new Refusal('vendor_already_registered', 409);
        await tx.append(event(op, 'allowed', place, vendor.id, { vendor: vendor.id, vendorNumber: number, registrationRef: ref!, categories: cats.join(','), verificationRequired: s.vendorVerification }));
        return { vendor, replayed: false };
      });
    },
    async verifyVendor(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.vendor.verify');
      const pre = typeof body.vendor === 'string' && uuidPattern.test(body.vendor) ? await store.get('tenderVendors', body.vendor) : null;
      const own = isEoOwn(body, op.actor, pre?.institution, pre?.registeredBy);
      const v = await loadVendor(op, body.vendor, P.sanction, x => ({ initiatorPersonId: own ? ownMark(op) : x.registeredBy, amountMinor: 0 }));
      const place = placeOf(v);
      await gate(op, await ctx.templeOf(v.institution), place);
      const outcome = body.outcome === 'verified' ? 'verified' as const : body.outcome === 'rejected' ? 'rejected' as const : null;
      const note = text(body.note, 5, 250) ?? (own ? eoOwnReason : null);
      if (!outcome || !note) return refuse(op, 'invalid_decision', 400, place, v.id);
      const authority = decide(op, P.sanction, place, { initiatorPersonId: own ? ownMark(op) : v.registeredBy, amountMinor: 0 });
      return guarded(op, place, v.id, async tx => {
        const at = tx.now().toISOString();
        const verification = { by: op.actor.personId, at, outcome, note: note!, authorityReference: authority?.authorityReference ?? '' };
        const next = { status: outcome, verification, version: v.version + 1, history: [...v.history, entry(op.actor.personId, at, outcome)] };
        if (!await tx.update('tenderVendors', v.id, { status: 'pending', version: v.version }, next)) throw new Refusal('vendor_not_pending', 409);
        await tx.append(event(op, 'allowed', place, v.id, { vendor: v.id, vendorNumber: v.number, outcome, registeredBy: v.registeredBy, authorityReference: redactText(verification.authorityReference) }));
        return { vendor: { ...v, ...next } as TenderVendor };
      });
    },
    async debarVendor(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.vendor.debar');
      const v = await loadVendor(op, body.vendor, P.sanction, () => ({ initiatorPersonId: 'vendor-register', amountMinor: 0 }));
      const place = placeOf(v);
      const s = (await gate(op, await ctx.templeOf(v.institution), place)).settings;
      const today = istDay(op.at);
      const until = validDay(body.until) ? body.until : null, reason = text(body.reason, 5, 250);
      const invalid = !until || until <= today || until > addDays(today, s.debarmentMaxDays) ? 'invalid_debarment_period' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, v.id, { field: invalid });
      const authority = decide(op, P.sanction, place, { initiatorPersonId: 'vendor-register', amountMinor: 0 });
      return guarded(op, place, v.id, async tx => {
        const fresh = await tx.get('tenderVendors', v.id);
        if (!fresh || debarredOn(fresh, today)) throw new Refusal('vendor_already_debarred', 409);
        const at = tx.now().toISOString();
        const debarment = { from: today, until: until!, reason: reason!, by: op.actor.personId, at, authorityReference: authority?.authorityReference ?? '' };
        const next = { debarment, version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, at, 'debarred', { until: until! })] };
        if (!await tx.update('tenderVendors', v.id, { version: fresh.version }, next)) throw new Retry();
        await tx.append(event(op, 'allowed', place, v.id, { vendor: v.id, vendorNumber: v.number, from: today, until: until!, reason: redactText(reason!), authorityReference: redactText(debarment.authorityReference) }));
        return { vendor: { ...fresh, ...next } as TenderVendor };
      });
    },
    async liftDebarment(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.vendor.lift');
      const pre = typeof body.vendor === 'string' && uuidPattern.test(body.vendor) ? await store.get('tenderVendors', body.vendor) : null;
      const v = await loadVendor(op, body.vendor, P.sanction, x => ({ initiatorPersonId: x.debarment?.by ?? 'vendor-register', amountMinor: 0 }));
      void pre;
      const place = placeOf(v);
      await gate(op, await ctx.templeOf(v.institution), place);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, v.id);
      return guarded(op, place, v.id, async tx => {
        const fresh = await tx.get('tenderVendors', v.id);
        if (!fresh?.debarment || fresh.debarment.liftedAt || !debarredOn(fresh, istDay(op.at))) throw new Refusal('vendor_not_debarred', 409);
        const at = tx.now().toISOString();
        const debarment = { ...fresh.debarment, liftedBy: op.actor.personId, liftedAt: at, liftReason: reason! };
        const next = { debarment, version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, at, 'debarment_lifted')] };
        if (!await tx.update('tenderVendors', v.id, { version: fresh.version }, next)) throw new Retry();
        await tx.append(event(op, 'allowed', place, v.id, { vendor: v.id, vendorNumber: v.number, imposedBy: fresh.debarment.by, reason: redactText(reason!) }));
        return { vendor: { ...fresh, ...next } as TenderVendor };
      });
    },
  };
  // EO's own request (src/eo-own.ts): a vendor the Executive Officer registers is verified at once, marked.
  return { ...vendors, async registerVendor(session: string, body: Record<string, unknown>) {
    const r = await vendors.registerVendor(session, body);
    const v = (r as { vendor?: { id: string; status: string; institution: string; registeredBy: string } }).vendor;
    if (v && !(r as { replayed?: boolean }).replayed && v.status === 'pending') {
      const actor = (await operation(session, 'tender.auto')).actor;
      const d = await autoApprove(isEoOwn({ auto: true }, actor, v.institution, v.registeredBy), () => vendors.verifyVendor(session, { vendor: v.id, outcome: 'verified', auto: true }));
      if (d) return { ...r, ...d } as typeof r;
    }
    return r;
  } };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Tender lifecycle (TW-1, TW-3 … TW-6)
function makeTenderFlow(ctx: TenderCtx) {
  const { store, core, numberFor, gate, myTemple, people, loadTender, freshTender, saveTender, tenderFacts, versionOf, portal } = ctx;
  const { operation, event, refuse, guarded, require, synthetic, placeOf, decide, can, activeIn } = core;
  const preparers = (t: Tender) => new Set([t.draftedBy, t.routedBy, t.sanction?.by, t.publication?.by].filter(Boolean) as string[]);

  // Bill of quantities: one item per line, "CODE; description; unit; quantity; estimated rate (rupees)".
  function parseItems(raw: unknown): TenderItem[] | { error: string } {
    const rows = lines(raw, 51);
    if (!rows.length || rows.length > 50) return { error: 'invalid_items' };
    const items: TenderItem[] = [];
    for (const row of rows) {
      const [code, description, unit, quantity, rate] = row.split(';').map(x => x.trim());
      const c = code?.toUpperCase() ?? '';
      const d = text(description, 3, 120), q = intOf(quantity), r = toPaise(rate);
      if (!itemCodePattern.test(c) || !d || !unitLabels.some(([k]) => k === unit) || q === null || q < 1 || q > 1_000_000 || r === null || r < 1 || r > 10_000_000_000) return { error: 'invalid_items' };
      if (items.some(i => i.code === c)) return { error: 'duplicate_item_code' };
      items.push({ code: c, description: d, unit, quantity: q, estimateRateMinor: r });
    }
    return items;
  }
  const estimateOf = (items: TenderItem[]) => items.reduce((n, i) => n + i.quantity * i.estimateRateMinor, 0);
  const dueOf = (body: Record<string, unknown>) => validDay(body.bidDueDay) && typeof body.bidDueTime === 'string' && timePattern.test(body.bidDueTime) ? istInstant(body.bidDueDay, body.bidDueTime).toISOString() : null;
  const bidDaysOf = (estimate: number, s: TenderSettings) => estimate > s.longBidAboveMinor ? s.longBidDays : s.minBidDays;

  // A tender of this temple loaded for an action that needs one of `permissions` (tender code as the case for case actions).
  async function tenderFor(op: Operation, id: unknown, permissions: string[], extra: (t: Tender) => Record<string, unknown> = () => ({})) {
    const { doc, ref } = await loadTender(id);
    const place = doc ? placeOf(doc) : null;
    if (doc) {
      const x: Record<string, unknown> = { caseId: doc.code, ...extra(doc) };
      if (x.initiatorPersonId === op.actor.personId && permissions.some(p => can(op, p, place!, { ...x, initiatorPersonId: op.actor.personId + ':other' }))) return refuse(op, 'self_review_refused', 403, place!, doc.id);
    }
    await require(op, permissions, place, ref, doc ? { caseId: doc.code, ...extra(doc) } : undefined);
    const s = await gate(op, await ctx.templeOf(doc!.institution), place!);
    return { t: doc!, place: place!, s: s.settings, temple: await ctx.templeOf(doc!.institution) };
  }
  const reasonOf = (body: Record<string, unknown>) => text(body.reason, 5, 250);

  const flow = {
    async createTender(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.create');
      const { temple, place } = await myTemple(op);
      await require(op, [P.draft], place, temple.id);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
      const title = text(body.title, 5, 120), scope = text(body.scope, 10, 1000);
      const category = typeof body.category === 'string' && categoryLabels.some(([k]) => k === body.category) ? body.category : null;
      const items = parseItems(body.items);
      const dueAt = dueOf(body);
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_tender_code' : !title ? 'title_required' : !scope ? 'scope_required' : !category ? 'invalid_category'
        : 'error' in items ? items.error : !dueAt || Date.parse(dueAt) <= op.at.getTime() ? 'invalid_bid_due' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const list = items as TenderItem[];
      const estimate = estimateOf(list);
      const print = fingerprint({ code, title, scope, category, list, dueAt });
      return guarded(op, place, temple.id, async tx => {
        await activeIn(tx, temple.id, 'tenders', ['not_requested', 'suspended']);
        const [prior] = await tx.find('tenders', { institution: temple.id, requestKey });
        if (prior) { if (prior.fingerprint !== print) throw new Refusal('request_key_reused', 409); return { tender: prior, replayed: true }; }
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'TND');
        const tender: Tender = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, code: code!, title: title!,
          category: category!, scope: scope!, items: list, estimateMinor: estimate, emdMinor: percentOf(estimate, s.emdPercent), bidDueAt: dueAt!, status: 'draft', draftedBy: op.actor.personId,
          draftedAt: at, corrigenda: [], conflicts: [], evaluations: [], version: 1, history: [entry(op.actor.personId, at, 'drafted')], ...synthetic(op) };
        if (await tx.insert('tenders', tender) === 'duplicate') throw new Refusal('tender_code_exists', 409);
        await tx.append(event(op, 'allowed', place, tender.id, { ...tenderFacts(tender), category: category!, items: list.length, estimateMinor: estimate, emdMinor: tender.emdMinor, bidDueAt: dueAt! }));
        return { tender, replayed: false };
      });
    },
    // A draft (or one returned by the sanctioner) can be revised: bill of quantities, scope, due time.
    async reviseTender(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.revise');
      const { t, place, s } = await tenderFor(op, body.tender, [P.draft]);
      const items = body.items === undefined ? t.items : parseItems(body.items);
      const dueAt = body.bidDueDay === undefined ? t.bidDueAt : dueOf(body);
      const scope = body.scope === undefined ? t.scope : text(body.scope, 10, 1000), title = body.title === undefined ? t.title : text(body.title, 5, 120);
      const reason = reasonOf(body);
      const invalid = 'error' in items ? items.error : !dueAt || Date.parse(dueAt) <= op.at.getTime() ? 'invalid_bid_due' : !scope ? 'scope_required' : !title ? 'title_required' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, t.id, { field: invalid });
      return guarded(op, place, t.id, async tx => {
        const f = await freshTender(tx, t.id, versionOf(body));
        if (f.status !== 'draft') throw new Refusal('tender_not_draft', 409, { status: f.status });
        const at = tx.now().toISOString();
        const list = items as TenderItem[], estimate = estimateOf(list);
        const saved = await saveTender(tx, f, { items: list, estimateMinor: estimate, emdMinor: percentOf(estimate, s.emdPercent), bidDueAt: dueAt!, scope: scope!, title: title! }, 'revised', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, t.id, { ...tenderFacts(f), items: list.length, estimateMinor: estimate, bidDueAt: dueAt!, reason: redactText(reason!) }));
        return { tender: saved };
      });
    },
    async routeTender(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.route');
      const { t, place, s } = await tenderFor(op, body.tender, [P.route]);
      return guarded(op, place, t.id, async tx => {
        const f = await freshTender(tx, t.id, versionOf(body));
        if (f.status !== 'draft') throw new Refusal('tender_not_draft', 409, { status: f.status });
        if (Date.parse(f.bidDueAt) <= tx.now().getTime()) throw new Refusal('invalid_bid_due', 409);
        const at = tx.now().toISOString();
        // TW-1: without an independent sanction requirement routing sanctions directly (recorded as such).
        const saved = await saveTender(tx, f, { status: s.sanctionRequired ? 'routed' : 'sanctioned', routedBy: op.actor.personId, routedAt: at,
          ...(s.sanctionRequired ? {} : { sanction: { by: op.actor.personId, at, reason: 'TW-1: no independent sanction required', authorityReference: '' } }) }, 'routed', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, t.id, { ...tenderFacts(f), estimateMinor: f.estimateMinor, sanctionRequired: s.sanctionRequired }));
        return { tender: saved };
      });
    },
    // Sanction of the estimate (Module 7's procurement approval power): a different person whose instrument covers the estimate.
    async sanctionTender(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.sanction');
      const pre = (await loadTender(body.tender)).doc;
      const own = isEoOwn(body, op.actor, pre?.institution, pre?.routedBy);
      const { t, place } = await tenderFor(op, body.tender, [P.sanction], x => ({ initiatorPersonId: own ? ownMark(op) : x.draftedBy, amountMinor: x.estimateMinor }));
      if (!own && t.routedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, t.id);
      const decision = body.decision === 'approve' || body.decision === 'return' ? body.decision : null;
      const reason = reasonOf(body) ?? (own ? eoOwnReason : null);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place, t.id);
      const authority = decide(op, P.sanction, place, { caseId: t.code, initiatorPersonId: own ? ownMark(op) : t.draftedBy, amountMinor: t.estimateMinor });
      return guarded(op, place, t.id, async tx => {
        const f = await freshTender(tx, t.id, versionOf(body));
        if (f.status !== 'routed') throw new Refusal('tender_not_routed', 409, { status: f.status });
        const at = tx.now().toISOString();
        const saved = decision === 'approve'
          ? await saveTender(tx, f, { status: 'sanctioned', sanction: { by: op.actor.personId, at, reason: reason!, authorityReference: authority?.authorityReference ?? '' } }, 'sanctioned', op.actor.personId, at)
          : await saveTender(tx, f, { status: 'draft' }, 'returned', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, t.id, { ...tenderFacts(f), decision, estimateMinor: f.estimateMinor, draftedBy: f.draftedBy, authorityReference: redactText(authority?.authorityReference ?? ''),
          reason: redactText(reason!), ...(own ? { autoApproved: true } : {}) }, 'tender.sanction.' + decision));
        return { tender: saved };
      });
    },
    async publishTender(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.publish');
      const { t, place, s, temple } = await tenderFor(op, body.tender, [P.route]);
      const bidDays = bidDaysOf(t.estimateMinor, s);
      if (Date.parse(t.bidDueAt) < op.at.getTime() + bidDays * 86_400_000) return refuse(op, 'bid_period_too_short', 409, place, t.id, { bidDays });
      // TW-1 portal publication (simulated): idempotent by tender, outside the transaction; the transaction records it.
      const reference = t.status === 'sanctioned' && t.estimateMinor > s.portalAboveMinor
        ? (await portal.publish({ key: t.id, temple: temple.registryCode, tenderNumber: t.number, title: t.title, dueAt: t.bidDueAt })).reference : undefined;
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const f = await freshTender(tx, t.id, versionOf(body));
        if (f.status !== 'sanctioned') throw new Refusal('tender_not_sanctioned', 409, { status: f.status });
        const at = tx.now().toISOString();
        const saved = await saveTender(tx, f, { status: 'published', publication: { by: op.actor.personId, at, bidDays, ...(reference ? { portalReference: reference } : {}) } }, 'published', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, t.id, { ...tenderFacts(f), bidDueAt: f.bidDueAt, bidDays, portal: reference ?? 'not_required', estimateMinor: f.estimateMinor }));
        return { tender: saved };
      });
    },
    async corrigendum(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.corrigendum');
      const { t, place, s } = await tenderFor(op, body.tender, [P.draft]);
      const dueAt = dueOf(body), reason = reasonOf(body);
      const invalid = !dueAt ? 'invalid_bid_due' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, t.id, { field: invalid });
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const f = await freshTender(tx, t.id, versionOf(body));
        const now = tx.now().getTime();
        if (f.status !== 'published' || Date.parse(f.bidDueAt) <= now) throw new Refusal('tender_not_open_for_bids', 409, { status: f.status });
        if (Date.parse(dueAt!) <= Date.parse(f.bidDueAt) || Date.parse(dueAt!) < now + s.corrigendumMinDays * 86_400_000) throw new Refusal('corrigendum_must_extend', 409, { minDays: s.corrigendumMinDays });
        const at = tx.now().toISOString();
        const n = f.corrigenda.length + 1;
        const saved = await saveTender(tx, f, { bidDueAt: dueAt!, corrigenda: [...f.corrigenda, { n, by: op.actor.personId, at, reason: reason!, previousDueAt: f.bidDueAt, newDueAt: dueAt! }] }, 'corrigendum', op.actor.personId, at, { n });
        await tx.append(event(op, 'allowed', place, t.id, { ...tenderFacts(f), corrigendum: n, previousDueAt: f.bidDueAt, bidDueAt: dueAt!, reason: redactText(reason!) }));
        return { tender: saved };
      });
    },
    async cancelTender(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.cancel');
      const { t, place } = await tenderFor(op, body.tender, [P.route]);
      const reason = reasonOf(body);
      if (!reason) return refuse(op, 'reason_required', 400, place, t.id);
      return guarded(op, place, t.id, async tx => {
        const f = await freshTender(tx, t.id, versionOf(body));
        if (f.status === 'awarded' || f.status === 'cancelled') throw new Refusal('tender_closed', 409, { status: f.status });
        if (f.award?.status === 'pending' && f.award.signatures.length) throw new Refusal('award_signatures_in_progress', 409);
        const at = tx.now().toISOString();
        const saved = await saveTender(tx, f, { status: 'cancelled', cancelled: { by: op.actor.personId, at, reason: reason! } }, 'cancelled', op.actor.personId, at, { from: f.status });
        await tx.append(event(op, 'allowed', place, t.id, { ...tenderFacts(f), from: f.status, reason: redactText(reason!) }));
        return { tender: saved };
      });
    },

    // ---- Bids (TW-3): sealed, one live bid per verified vendor of the category, before the due time. ----
    async recordBid(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.bid.record');
      const { t, place } = await tenderFor(op, body.tender, [P.route]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const vendor = typeof body.vendor === 'string' && uuidPattern.test(body.vendor) ? await store.get('tenderVendors', body.vendor) : null;
      // Rates: one line per item "CODE=rate" (rupees), or an object { CODE: rate }.
      const raw = body.rates && typeof body.rates === 'object' && !Array.isArray(body.rates) ? Object.entries(body.rates as Record<string, unknown>).map(([k, v]) => k + '=' + String(v)) : lines(body.rates, 60);
      const rates = raw.map(r => { const [k, v] = r.split('='); return { code: (k ?? '').trim().toUpperCase(), rateMinor: toPaise((v ?? '').trim()) }; });
      const emdReference = typeof body.emdReference === 'string' && refPattern.test(body.emdReference.trim()) ? body.emdReference.trim() : null;
      const emdMinor = toPaise(body.emdAmount);
      const today = istDay(op.at);
      const invalid = !requestKey ? 'request_key_required' : !vendor || vendor.institution !== t.institution ? 'vendor_not_found'
        : rates.length !== t.items.length || rates.some(r => r.rateMinor === null || r.rateMinor < 1 || r.rateMinor > 10_000_000_000) || t.items.some(i => !rates.some(r => r.code === i.code)) ? 'rates_required_for_every_item'
        : !emdReference ? 'emd_reference_required' : emdMinor === null || emdMinor < t.emdMinor ? 'emd_below_required'
        // Pre-GCP batch 4 (M16-01): a two-envelope tender needs the technical envelope (reference and summary) with every bid.
        : t.envelopes === 'two' && (!refPattern.test(String(body.technicalRef ?? '').trim()) || !text(body.technicalSummary, 10, 400)) ? 'technical_envelope_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, t.id, { field: invalid, ...(invalid === 'emd_below_required' ? { requiredMinor: t.emdMinor } : {}) });
      if (vendor!.status !== 'verified') return refuse(op, 'vendor_not_verified', 409, place, t.id, { vendor: vendor!.id });
      if (debarredOn(vendor!, today)) return refuse(op, 'vendor_debarred', 409, place, t.id, { vendor: vendor!.id, until: vendor!.debarment!.until });
      if (!vendor!.categories.includes(t.category)) return refuse(op, 'vendor_category_mismatch', 409, place, t.id, { vendor: vendor!.id });
      const ordered = t.items.map(i => ({ code: i.code, rateMinor: rates.find(r => r.code === i.code)!.rateMinor! }));
      const total = t.items.reduce((n, i) => n + i.quantity * ordered.find(r => r.code === i.code)!.rateMinor, 0);
      const print = fingerprint({ tender: t.id, vendor: vendor!.id, ordered, emdReference, emdMinor });
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const [prior] = await tx.find('tenderBids', { institution: t.institution, requestKey });
        if (prior) { if (prior.fingerprint !== print) throw new Refusal('request_key_reused', 409); return { bid: mask(prior), replayed: true }; }
        const f = await freshTender(tx, t.id);
        if (f.status !== 'published') throw new Refusal('tender_not_open_for_bids', 409, { status: f.status });
        if (Date.parse(f.bidDueAt) <= tx.now().getTime()) throw new Refusal('bid_after_due_time', 409, { bidDueAt: f.bidDueAt });
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, t.institution, 'BID');
        const bid: TenderBid = { id: randomUUID(), institution: t.institution, jurisdiction: t.jurisdiction, tenderId: t.id, tenderNumber: t.number, number, seq, requestKey: requestKey!, fingerprint: print,
          vendorId: vendor!.id, vendorName: vendor!.name, vendorRef: vendor!.registrationRef, rates: ordered, totalMinor: total, emdReference: emdReference!, emdMinor: emdMinor!, receivedAt: at,
          receivedBy: op.actor.personId, status: 'received', live: true, version: 1, history: [entry(op.actor.personId, at, 'received')],
          ...(t.envelopes === 'two' ? { technical: { reference: String(body.technicalRef).trim(), summary: text(body.technicalSummary, 10, 400)! } } : {}), ...synthetic(op) };
        if (await tx.insert('tenderBids', bid) === 'duplicate') throw new Refusal('bid_already_received', 409, { vendor: vendor!.id });
        // Sealed: no quote, rate or earnest money amount in the evidence until the opening.
        await tx.append(event(op, 'allowed', place, bid.id, { ...tenderFacts(t), bid: bid.id, bidNumber: number, vendor: vendor!.id, vendorNumber: vendor!.number, sealed: true }));
        return { bid: mask(bid), replayed: false };
      });
    },
    async withdrawBid(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.bid.withdraw');
      const bid = typeof body.bid === 'string' && uuidPattern.test(body.bid) ? await store.get('tenderBids', body.bid) : null;
      const { t, place } = await tenderFor(op, bid?.tenderId ?? body.bid, [P.route]);
      const reason = reasonOf(body);
      if (!reason) return refuse(op, 'reason_required', 400, place, bid!.id);
      return guarded(op, place, bid!.id, async tx => {
        const f = await freshTender(tx, t.id);
        if (f.status !== 'published' || Date.parse(f.bidDueAt) <= tx.now().getTime()) throw new Refusal('bid_after_due_time', 409);
        const at = tx.now().toISOString();
        const next = { status: 'withdrawn' as const, withdrawal: { by: op.actor.personId, at, reason: reason! }, version: bid!.version + 1, history: [...bid!.history, entry(op.actor.personId, at, 'withdrawn')] };
        if (!await tx.update('tenderBids', bid!.id, { status: 'received', version: bid!.version }, next, ['live'])) throw new Refusal('bid_not_live', 409);
        await tx.append(event(op, 'allowed', place, bid!.id, { ...tenderFacts(t), bid: bid!.id, bidNumber: bid!.number, vendor: bid!.vendorId, reason: redactText(reason!) }));
        return { bid: mask({ ...bid!, ...next }) };
      });
    },

    // ---- Opening (TW-4): after the due time, in front of enough panel members of this tender. ----
    async openBids(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.open');
      const { t, place, s, temple } = await tenderFor(op, body.tender, [P.route]);
      const present = [...new Set(lines(body.present ?? body['present[]'], 20).flatMap(x => x.split(',')).map(x => x.trim()).filter(Boolean))];
      const panel = (await people(temple, op.at, t.code)).panel;
      if (present.some(p => !panel.includes(p))) return refuse(op, 'not_on_panel', 409, place, t.id);
      if (present.length < s.minPanelAtOpening) return refuse(op, 'panel_quorum_not_met', 409, place, t.id, { present: present.length, required: s.minPanelAtOpening });
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const f = await freshTender(tx, t.id, versionOf(body));
        if (f.status !== 'published') throw new Refusal('tender_not_published', 409, { status: f.status });
        if (Date.parse(f.bidDueAt) > tx.now().getTime()) throw new Refusal('opening_before_due_time', 409, { bidDueAt: f.bidDueAt });
        const bids = (await tx.find('tenderBids', { tenderId: f.id, status: 'received' }));
        const at = tx.now().toISOString();
        const saved = await saveTender(tx, f, { status: 'opened', opening: { by: op.actor.personId, at, present: present.sort(), bids: bids.length } }, 'opened', op.actor.personId, at, { bids: bids.length });
        // A two-envelope tender opens its technical envelopes only: no quote is recorded until the financial opening (src/tenders-market.ts).
        await tx.append(event(op, 'allowed', place, t.id, { ...tenderFacts(f), bids: bids.length, present: present.length, ...(f.envelopes === 'two' ? { envelope: 'technical' } : { quotesMinor: bids.map(b => b.number + ':' + b.totalMinor).join(',') }) }));
        return { tender: saved, bids };
      });
    },

    // ---- Evaluation (TW-5) by the panel bound to this tender. ----
    async declare(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.conflict.declare');
      const { t, place } = await tenderFor(op, body.tender, [P.evaluate]);
      const conflicted = body.conflicted === undefined ? null : flag(body.conflicted);
      const note = text(body.note, 5, 250);
      if (conflicted === null || !note) return refuse(op, 'invalid_declaration', 400, place, t.id);
      return guarded(op, place, t.id, async tx => {
        const f = await freshTender(tx, t.id);
        if (f.status !== 'opened') throw new Refusal('tender_not_opened', 409, { status: f.status });
        if (f.conflicts.some(c => c.personId === op.actor.personId)) throw new Refusal('already_declared', 409);
        const at = tx.now().toISOString();
        const saved = await saveTender(tx, f, { conflicts: [...f.conflicts, { personId: op.actor.personId, conflicted, note: note!, at }] }, conflicted ? 'recused' : 'declared', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, t.id, { ...tenderFacts(f), conflicted }));
        return { tender: saved };
      });
    },
    async evaluateBid(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.evaluate');
      const { t, place, s } = await tenderFor(op, body.tender, [P.evaluate]);
      // One approval line (AL-1): the administrator who prepared the tender also evaluates; the EO awards.
      if (preparers(t).has(op.actor.personId) && !singleLineActor(op.actor)) return refuse(op, 'preparer_may_not_evaluate', 403, place, t.id);
      const bidId = typeof body.bid === 'string' && uuidPattern.test(body.bid) ? body.bid : null;
      const qualified = body.qualified === undefined ? null : flag(body.qualified);
      const reason = reasonOf(body);
      if (!bidId || qualified === null || !reason) return refuse(op, 'invalid_evaluation', 400, place, t.id);
      return guarded(op, place, t.id, async tx => {
        const f = await freshTender(tx, t.id);
        if (f.status !== 'opened') throw new Refusal('tender_not_opened', 409, { status: f.status });
        if (f.envelopes === 'two' && f.financialOpening) throw new Refusal('technical_evaluation_closed', 409);
        const mine = f.conflicts.find(c => c.personId === op.actor.personId);
        if (s.conflictDeclaration && !mine) throw new Refusal('declaration_required', 409);
        if (mine?.conflicted) throw new Refusal('recused', 409);
        const bid = await tx.get('tenderBids', bidId!);
        if (!bid || bid.tenderId !== f.id || bid.status !== 'received') throw new Refusal('bid_not_found', 404);
        if (f.evaluations.some(e => e.personId === op.actor.personId && e.bidId === bidId)) throw new Refusal('already_evaluated', 409);
        const at = tx.now().toISOString();
        const saved = await saveTender(tx, f, { evaluations: [...f.evaluations, { personId: op.actor.personId, bidId: bidId!, qualified, reason: reason!, at }] }, 'evaluated_bid', op.actor.personId, at, { bid: bid.number });
        await tx.append(event(op, 'allowed', place, t.id, { ...tenderFacts(f), bid: bid.id, bidNumber: bid.number, qualified, reason: redactText(reason!) }));
        return { tender: saved };
      });
    },
    async finalise(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.evaluation.finalise');
      const { t, place, s } = await tenderFor(op, body.tender, [P.evaluate]);
      return guarded(op, place, t.id, async tx => {
        const f = await freshTender(tx, t.id, versionOf(body));
        if (f.status !== 'opened') throw new Refusal('tender_not_opened', 409, { status: f.status });
        if (f.envelopes === 'two' && !f.financialOpening) throw new Refusal('financial_envelope_not_opened', 409);
        if (f.auction?.status === 'live') throw new Refusal('auction_in_progress', 409, { closesAt: f.auction.closesAt });
        const bids = await tx.find('tenderBids', { tenderId: f.id, status: 'received' });
        const recused = new Set(f.conflicts.filter(c => c.conflicted).map(c => c.personId));
        const short = bids.filter(b => f.evaluations.filter(e => e.bidId === b.id && !recused.has(e.personId)).length < s.minEvaluators);
        if (short.length) throw new Refusal('evaluations_incomplete', 409, { bids: short.map(b => b.number).join(','), required: s.minEvaluators });
        const ranking = rankBids(f, bids, s);
        const top = ranking.find(r => r.rank === 1);
        const at = tx.now().toISOString();
        const report = { by: op.actor.personId, at, checksum: reportChecksum(f.number, ranking, f.evaluations, f.conflicts), ranking,
          ...(top ? { recommended: { bidId: top.bidId, vendorId: top.vendorId, vendorName: top.vendorName, totalMinor: top.totalMinor } } : {}),
          evaluators: [...new Set(f.evaluations.filter(e => !recused.has(e.personId)).map(e => e.personId))].sort(), lowCompetition: bids.length < s.minBids };
        const saved = await saveTender(tx, f, { status: 'evaluated', report }, 'evaluation_finalised', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, t.id, { ...tenderFacts(f), bids: bids.length, qualified: ranking.filter(r => r.qualified).length, checksum: report.checksum,
          recommendedBid: top?.bidNumber ?? 'none', recommendedMinor: top?.totalMinor ?? 0, lowCompetition: report.lowCompetition, abnormallyLow: ranking.filter(r => r.abnormallyLow).length }));
        return { tender: saved };
      });
    },

    // ---- Award (TW-6): sanctioners bound to this tender, enough distinct signers by value, none a preparer or evaluator. ----
    async signAward(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.award.sign');
      const pre = (await loadTender(body.tender)).doc;
      const value = pre?.report?.recommended?.totalMinor ?? 0;
      const { t, place, s } = await tenderFor(op, body.tender, [P.award], x => ({ initiatorPersonId: x.draftedBy, amountMinor: x.report?.recommended?.totalMinor ?? 0 }));
      void value;
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = reasonOf(body), justification = body.justification === undefined || body.justification === '' ? null : text(body.justification, 10, 500);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place, t.id);
      // One approval line (AL-1): the EO signs the award even though the EO sanctioned the estimate; the people who drafted, routed,
      // published, opened or evaluated still never sign.
      const line = singleLineActor(op.actor);
      const barred = line ? new Set([t.draftedBy, t.routedBy, t.publication?.by].filter(Boolean) as string[]) : preparers(t);
      if (barred.has(op.actor.personId) || t.opening?.by === op.actor.personId) return refuse(op, 'preparer_may_not_sign', 403, place, t.id);
      if ((s.signerNotEvaluator || line) && (t.evaluations.some(e => e.personId === op.actor.personId) || t.report?.by === op.actor.personId)) return refuse(op, 'evaluator_may_not_sign', 403, place, t.id);
      const authority = decide(op, P.award, place, { caseId: t.code, initiatorPersonId: t.draftedBy, amountMinor: t.report?.recommended?.totalMinor ?? 0 });
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const f = await freshTender(tx, t.id, versionOf(body));
        if (f.status !== 'evaluated' || !f.report) throw new Refusal('tender_not_evaluated', 409, { status: f.status });
        const rec = f.report.recommended;
        if (!rec) throw new Refusal('no_qualified_bid', 409);
        if (decision === 'approve' && rec.totalMinor * 100 > f.estimateMinor * (100 + s.maxAboveEstimatePercent)) throw new Refusal('award_above_estimate_limit', 409, { limitPercent: s.maxAboveEstimatePercent });
        if (decision === 'approve' && f.report.lowCompetition && s.lowCompetition === 'retender') throw new Refusal('retender_required', 409, { minBids: s.minBids });
        const award = f.award ?? { status: 'pending' as const, bidId: rec.bidId, vendorId: rec.vendorId, vendorName: rec.vendorName, valueMinor: rec.totalMinor,
          required: rec.totalMinor > s.twoSignersAboveMinor && !line ? 2 : 1, signatures: [] };
        if (award.status !== 'pending') throw new Refusal('award_decided', 409);
        if (award.signatures.some(x => x.by === op.actor.personId)) throw new Refusal('already_signed', 409);
        const lowNeedsNote = decision === 'approve' && f.report.lowCompetition && !award.justification;
        if (lowNeedsNote && !justification) throw new Refusal('justification_required', 400, { bids: f.opening?.bids ?? 0, minBids: s.minBids });
        const at = tx.now().toISOString();
        const signature = { by: op.actor.personId, at, reason: reason!, authorityReference: authority?.authorityReference ?? '' };
        let next: typeof award;
        let status: Tender['status'] = f.status;
        let awardNumber: string | undefined;
        if (decision === 'reject') {
          next = { ...award, status: 'rejected', rejection: signature, decidedAt: at };
          status = 'cancelled';
        } else {
          const signatures = [...award.signatures, signature];
          const done = signatures.length >= award.required;
          if (done) awardNumber = (await numberFor(tx, f.institution, 'AWD')).number;
          next = { ...award, signatures, ...(justification && !award.justification ? { justification } : {}), ...(done ? { status: 'approved' as const, number: awardNumber, decidedAt: at } : {}) };
          if (done) status = 'awarded';
        }
        const saved = await saveTender(tx, f, { award: next, status, ...(decision === 'reject' ? { cancelled: { by: op.actor.personId, at, reason: 'Award rejected: ' + reason! } } : {}) },
          decision === 'reject' ? 'award_rejected' : awardNumber ? 'awarded' : 'award_signed', op.actor.personId, at, { signatures: next.signatures.length, required: next.required });
        await tx.append(event(op, 'allowed', place, t.id, { ...tenderFacts(f), decision, signatures: next.signatures.length, required: next.required, valueMinor: next.valueMinor, vendor: next.vendorId,
          reportChecksum: f.report.checksum, authorityReference: redactText(signature.authorityReference), reason: redactText(reason!), ...(awardNumber ? { awardNumber } : {}),
          lowCompetition: f.report.lowCompetition }, decision === 'reject' ? 'tender.award.reject' : awardNumber ? 'tender.award.approve' : 'tender.award.sign'));
        return { tender: saved };
      });
    },
  };
  // EO's own request (src/eo-own.ts): a tender the Executive Officer routes for sanction is sanctioned at once, marked.
  return { ...flow, async routeTender(session: string, body: Record<string, unknown>) {
    const r = await flow.routeTender(session, body);
    const t = (r as { tender?: { id: string; status: string; institution: string; routedBy?: string } }).tender;
    if (t?.status === 'routed') {
      const actor = (await operation(session, 'tender.auto')).actor;
      const saved = await autoApprove(isEoOwn({ auto: true }, actor, t.institution, t.routedBy), () => flow.sanctionTender(session, { tender: t.id, decision: 'approve', auto: true }));
      if (saved) return saved as typeof r;
    }
    return r;
  } };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Reads: the temple board, one tender, the vendor register, the public notice board and the Ministry oversight.
function makeTenderReads(ctx: TenderCtx) {
  const { store, core, options, settingsOf, myTemple, reader, caseCode, contractorOf, lineageEvents, people, policyRef } = ctx;
  const { operation, event, refuse, can, readAs, moduleOf, placeOf } = core;
  // Pre-GCP batch 4 (M16-01): a two-envelope tender stays sealed after the technical opening until its financial envelopes are opened, and then
  // shows the quotes of the technically qualified bids only.
  const sealed = (t: Tender) => ['draft', 'routed', 'sanctioned', 'published'].includes(t.status) || (t.envelopes === 'two' && !t.financialOpening && t.status === 'opened');
  const ministryScope = (op: Operation): RegistryScope | null => {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => (P.ministry as readonly string[]).includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  };
  const inScope = (t: TempleRecord, s: RegistryScope) => t.stateScope === s.stateScope && (!s.jurisdiction || s.jurisdiction === t.jurisdiction);
  const canFor = (op: Operation, place: Place, t?: Tender) => {
    const x = t ? { caseId: t.code } : {};
    return {
      draft: can(op, P.draft, place), route: can(op, P.route, place), sanction: can(op, P.sanction, place, readAs(op)),
      evaluate: !!t && can(op, P.evaluate, place, x), award: !!t && can(op, P.award, place, { ...x, ...readAs(op) }),
      engineer: can(op, P.engineer, place), certify: can(op, P.certify, place, readAs(op)), billRecord: can(op, P.billRecord, place),
      billApprove: can(op, P.billApprove, place, readAs(op)), billRelease: can(op, P.billRelease, place),
    };
  };
  // What may be shown of a bid: quotes only after the opening.
  const showBid = (t: Tender, b: TenderBid) => sealed(t) || (t.envelopes === 'two' && t.financialOpening && !t.financialOpening.qualified.includes(b.id)) ? mask(b) : { ...b, sealed: false as const };
  return {
    async overview(session: string) {
      const op = await operation(session, 'tender.list');
      const { temple, place, mode } = await myTemple(op);
      const [eff, module, vendors, tenders, contracts] = await Promise.all([settingsOf(temple), moduleOf(temple.id, 'tenders'), store.find('tenderVendors', { institution: temple.id }, 2000),
        store.find('tenders', { institution: temple.id }, 2000), store.find('worksContracts', { institution: temple.id }, 2000)]);
      const code = caseCode(op), work = contractorOf(op);
      const visible = mode === 'temple' ? tenders : mode === 'case' ? tenders.filter(t => t.code === code) : [];
      const myContracts = mode === 'temple' ? contracts : mode === 'case' ? contracts.filter(c => c.workRef === code) : contracts.filter(c => c.workRef === work?.workRef && c.vendorRef === work?.vendorRef);
      const bids = mode === 'temple' ? await store.find('tenderBids', { institution: temple.id }, 20000) : [];
      // Works bills and contract changes this person may decide now (the same limits as decideBill and decideAmendment), for the approval bell.
      const [recorded, proposed] = mode === 'temple' ? await Promise.all([store.find('worksBills', { institution: temple.id, status: 'recorded' }, 500), store.find('worksAmendments', { institution: temple.id, status: 'pending' }, 500)]) : [[], []];
      const byContract = new Map(contracts.map(c => [c.id, c]));
      const pendingBills = recorded.flatMap(b => { const c = byContract.get(b.contractId);
        return c && b.recordedBy !== op.actor.personId && can(op, P.billApprove, place, { caseId: c.workRef, workOrderId: c.workRef, initiatorPersonId: b.recordedBy, amountMinor: b.netMinor }) ? [{ id: b.id, number: b.number, contractId: c.id, contractNumber: c.number, amountMinor: b.netMinor }] : []; });
      const pendingChanges = proposed.flatMap(a => { const c = byContract.get(a.contractId);
        return c && a.proposedBy !== op.actor.personId && can(op, P.award, place, { caseId: c.workRef, workOrderId: c.workRef, initiatorPersonId: a.proposedBy, amountMinor: c.valueMinor + a.deltaMinor }) ? [{ id: a.id, number: a.number, contractId: c.id, contractNumber: c.number }] : []; });
      await store.record(event(op, 'allowed', place, temple.id, { mode, tenders: visible.length, contracts: myContracts.length }));
      const today = istDay(op.at);
      return { mode, temple: { id: temple.id, name: temple.name, registryCode: temple.registryCode }, today, moduleState: module.state, settings: eff.settings, sources: eff.sources,
        productionReady: eff.productionReady, policy: policyRef(eff), pending: tendersPending, can: canFor(op, place), personId: op.actor.personId,
        vendors: mode === 'temple' ? vendors.sort((a, b) => a.seq - b.seq).map(v => ({ ...v, debarred: debarredOn(v, today) })) : [],
        pendingSanctions: visible.filter(t => t.status === 'routed' && t.routedBy !== op.actor.personId &&
          t.draftedBy !== op.actor.personId && can(op, P.sanction, place, {caseId:t.code, initiatorPersonId:t.draftedBy, amountMinor:t.estimateMinor})).map(t => t.id),
        pendingBills, pendingChanges,
        // Evaluated tenders this person may sign the award of now (the same checks as signAward: not a preparer, opener or evaluator, not already signed).
        pendingAwards: visible.filter(t => t.status === 'evaluated' && t.report?.recommended && !t.award?.signatures.some(x => x.by === op.actor.personId)
          && !(singleLineActor(op.actor) ? [t.draftedBy, t.routedBy, t.publication?.by] : [t.draftedBy, t.routedBy, t.sanction?.by, t.publication?.by]).includes(op.actor.personId) && t.opening?.by !== op.actor.personId
          && !((eff.settings.signerNotEvaluator || singleLineActor(op.actor)) && (t.evaluations.some(x => x.personId === op.actor.personId) || t.report.by === op.actor.personId))
          && can(op, P.award, place, { caseId: t.code, initiatorPersonId: t.draftedBy, amountMinor: t.report.recommended.totalMinor })).map(t => t.id),
        tenders: visible.sort((a, b) => b.seq - a.seq).map(t => ({ ...t, bids: bids.filter(b => b.tenderId === t.id && b.status === 'received').length })),
        contracts: myContracts.sort((a, b) => b.seq - a.seq) };
    },
    async detail(session: string, id: string) {
      const op = await operation(session, 'tender.read');
      const t = uuidPattern.test(id) ? await store.get('tenders', id) : null;
      const place = t ? placeOf(t) : null;
      const allowed = !!t && (reader(op, place!) || [P.evaluate, P.award].some(p => can(op, p, place!, { caseId: t.code, ...readAs(op) })));
      if (!allowed) return refuse(op, 'permission_denied', 403, place ?? undefined, id.slice(0, 64));
      const temple = await ctx.templeOf(t!.institution);
      const [eff, bids, contract] = await Promise.all([settingsOf(temple), store.find('tenderBids', { tenderId: t!.id }, 500), t!.contractId ? store.get('worksContracts', t!.contractId) : null]);
      const vendors = await store.find('tenderVendors', { institution: t!.institution }, 2000);
      const today = istDay(op.at);
      const roster = await people(temple, op.at, t!.code);
      const ids = new Set([t!.id, ...bids.map(b => b.id)]);
      await store.record(event(op, 'allowed', place!, t!.id, { tender: t!.id, tenderNumber: t!.number, sealed: sealed(t!) }));
      return { tender: t!, bids: bids.sort((a, b) => a.seq - b.seq).map(b => showBid(t!, b)), sealed: sealed(t!), contract, settings: eff.settings, sources: eff.sources, productionReady: eff.productionReady,
        can: canFor(op, place!, t!), personId: op.actor.personId, panel: roster.panel, sanctioners: roster.sanctioners, today,
        // Decisions on this tender this person holds the power for but not at this amount: the Executive Officer decides them.
        above: [
          ...(t!.status === 'routed' && t!.draftedBy !== op.actor.personId && can(op, P.sanction, place!, { caseId: t!.code, initiatorPersonId: t!.draftedBy, amountMinor: 0 })
            && !can(op, P.sanction, place!, { caseId: t!.code, initiatorPersonId: t!.draftedBy, amountMinor: t!.estimateMinor }) ? ['sanction'] : []),
          ...(t!.status === 'evaluated' && t!.report?.recommended && t!.draftedBy !== op.actor.personId && can(op, P.award, place!, { caseId: t!.code, initiatorPersonId: t!.draftedBy, amountMinor: 0 })
            && !can(op, P.award, place!, { caseId: t!.code, initiatorPersonId: t!.draftedBy, amountMinor: t!.report.recommended.totalMinor }) ? ['award'] : []),
        ],
        eligibleVendors: vendors.filter(v => v.status === 'verified' && !debarredOn(v, today) && v.categories.includes(t!.category)).map(v => ({ id: v.id, number: v.number, name: v.name })),
        events: reader(op, place!) ? await lineageEvents(t!.institution, ids) : null };
    },
    async vendor(session: string, id: string) {
      const op = await operation(session, 'tender.vendor.read');
      const v = uuidPattern.test(id) ? await store.get('tenderVendors', id) : null;
      const place = v ? placeOf(v) : null;
      if (!v || !reader(op, place!)) return refuse(op, 'permission_denied', 403, place ?? undefined, id.slice(0, 64));
      const [bids, contracts] = await Promise.all([store.find('tenderBids', { vendorId: v.id }, 500), store.find('worksContracts', { vendorId: v.id }, 200)]);
      const tenders = await Promise.all([...new Set(bids.map(b => b.tenderId))].map(x => store.get('tenders', x)));
      await store.record(event(op, 'allowed', place!, v.id, { vendor: v.id, vendorNumber: v.number }));
      return { vendor: { ...v, debarred: debarredOn(v, istDay(op.at)) }, bids: bids.map(b => ({ number: b.number, tenderNumber: b.tenderNumber, status: b.status, receivedAt: b.receivedAt,
        tenderStatus: tenders.find(x => x?.id === b.tenderId)?.status ?? 'unknown' })), contracts: contracts.map(c => ({ id: c.id, number: c.number, status: c.status, valueMinor: c.valueMinor })),
        can: canFor(op, place!), personId: op.actor.personId, events: await lineageEvents(v.institution, new Set([v.id])), today: istDay(op.at) };
    },
    // Public tender notices (transparency): published and awarded tenders of a temple whose module is active. No bids before opening, no people.
    async publicView(templeCode: string) {
      const temple = options.registry.byCode ? await options.registry.byCode(templeCode) : null;
      if (!temple) return null;
      const module = await moduleOf(temple.id, 'tenders');
      if (module.state !== 'active') return null;
      const tenders = (await store.find('tenders', { institution: temple.id }, 2000)).filter(t => t.publication);
      // Pre-GCP batch 4 (M16-03): published clarification answers, never who asked.
      const answered = (await store.find('tenderClarifications', { institution: temple.id, status: 'answered' }, 5000)).sort((a, b) => a.seq - b.seq);
      return { temple: { name: temple.name, registryCode: temple.registryCode }, tenders: tenders.sort((a, b) => b.seq - a.seq).map(t => ({
        clarifications: answered.filter(c => c.tenderId === t.id).map(c => ({ number: c.number, question: c.question, answer: c.answer!.text, answeredAt: c.answer!.at, corrigendum: c.answer!.corrigendum })),
        number: t.number, title: t.title, category: t.category, estimateMinor: t.estimateMinor, emdMinor: t.emdMinor, bidDueAt: t.bidDueAt, status: t.status, publishedAt: t.publication!.at,
        portalReference: t.publication!.portalReference ?? null, corrigenda: t.corrigenda.map(c => ({ n: c.n, at: c.at, newDueAt: c.newDueAt })),
        items: t.items.map(i => ({ code: i.code, description: i.description, unit: i.unit, quantity: i.quantity })), bidsReceived: t.opening?.bids ?? null,
        award: t.award?.status === 'approved' ? { number: t.award.number, vendorName: t.award.vendorName, valueMinor: t.award.valueMinor, at: t.award.decidedAt } : null })) };
    },
    async ministryView(session: string) {
      const op = await operation(session, 'tender.oversight.read');
      const scope = ministryScope(op);
      if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
      const temples = (await options.registry.list(scope)).filter(t => inScope(t, scope));
      const today = istDay(op.at);
      const a = op.actor.assignment!;
      const rows = await Promise.all(temples.map(async t => {
        const [module, eff, tenders, contracts, changes] = await Promise.all([moduleOf(t.id, 'tenders'), settingsOf(t), store.find('tenders', { institution: t.id }, 5000),
          store.find('worksContracts', { institution: t.id }, 5000), store.find('changes', { templeId: t.id, module: 'tenders', status: 'pending' }, 5)]);
        const bills = await store.find('worksBills', { institution: t.id }, 20000);
        const s = eff.settings;
        const delayed = contracts.filter(c => c.status === 'active').reduce((n, c) => n + c.milestones.filter(m => m.status !== 'certified' && addDays(m.dueDay, s.delayGraceDays) < today).length, 0);
        const variation = (c: { originalValueMinor: number; valueMinor: number }) => c.originalValueMinor ? Math.round(Math.abs(c.valueMinor - c.originalValueMinor) * 1000 / c.originalValueMinor) / 10 : 0;
        return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, module: module.state, pendingChange: changes[0] ?? null, rulesMissing: eff.missing,
          tenders: tenders.length, open: tenders.filter(x => x.status === 'published').length, inEvaluation: tenders.filter(x => x.status === 'opened' || x.status === 'evaluated').length,
          awarded: tenders.filter(x => x.status === 'awarded').length, cancelled: tenders.filter(x => x.status === 'cancelled').length,
          lowCompetitionAwards: tenders.filter(x => x.status === 'awarded' && x.report?.lowCompetition).length, awardedMinor: tenders.reduce((n, x) => n + (x.award?.status === 'approved' ? x.award.valueMinor : 0), 0),
          contractsActive: contracts.filter(c => c.status === 'active').length, contractsCompleted: contracts.filter(c => c.status === 'completed' || c.status === 'closed').length,
          variationsOver: contracts.filter(c => variation(c) > s.maxVariationPercent / 2).length, delayedMilestones: delayed,
          paidMinor: bills.filter(b => b.status === 'paid').reduce((n, b) => n + b.netMinor, 0) };
      }));
      await store.record(event(op, 'allowed', undefined, a.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      return { scope, today, rows, personId: op.actor.personId, canPropose: grantedPermissions(a).includes('registry.propose'), canDecide: grantedPermissions(a).includes('registry.approve') };
    },
    async ministryTemple(session: string, templeId: string) {
      const op = await operation(session, 'tender.oversight.temple');
      const scope = ministryScope(op);
      const temple = /^[a-z0-9-]{3,64}$/.test(templeId) ? await options.registry.temple(templeId) : null;
      if (!scope || !temple || !inScope(temple, scope)) return refuse(op, 'permission_denied', 403, temple ? { id: temple.id, jurisdiction: temple.jurisdiction } : undefined, templeId.slice(0, 64));
      const [eff, tenders, contracts, bills] = await Promise.all([settingsOf(temple), store.find('tenders', { institution: temple.id }, 5000), store.find('worksContracts', { institution: temple.id }, 5000),
        store.find('worksBills', { institution: temple.id }, 20000)]);
      const s = eff.settings, today = istDay(op.at);
      await store.record(event(op, 'allowed', { id: temple.id, jurisdiction: temple.jurisdiction }, temple.id, { scopeJurisdiction: scope.jurisdiction ?? '', tenders: tenders.length }));
      return { temple: { id: temple.id, name: temple.name, jurisdiction: temple.jurisdiction, registryCode: temple.registryCode, ...itmsIdentity(temple) }, today, showVendors: s.ministryShowsVendors,
        tenders: tenders.sort((a, b) => b.seq - a.seq).map(t => ({ number: t.number, code: t.code, title: t.title, category: t.category, status: t.status, estimateMinor: t.estimateMinor,
          bidDueAt: t.bidDueAt, bids: t.opening?.bids ?? null, corrigenda: t.corrigenda.length, portal: !!t.publication?.portalReference, lowCompetition: !!t.report?.lowCompetition,
          signatures: t.award?.signatures.length ?? 0, required: t.award?.required ?? null, awardMinor: t.award?.status === 'approved' ? t.award.valueMinor : null,
          vendor: s.ministryShowsVendors && t.award?.status === 'approved' ? t.award.vendorName : null, checksum: t.report?.checksum ?? null })),
        contracts: contracts.sort((a, b) => b.seq - a.seq).map(c => ({ number: c.number, tenderNumber: c.tenderNumber, status: c.status, originalValueMinor: c.originalValueMinor, valueMinor: c.valueMinor,
          vendor: s.ministryShowsVendors ? c.vendorName : null, endDay: c.endDay, originalEndDay: c.originalEndDay,
          delayed: c.status === 'active' ? c.milestones.filter(m => m.status !== 'certified' && addDays(m.dueDay, s.delayGraceDays) < today).length : 0,
          certified: c.milestones.filter(m => m.status === 'certified').length, milestones: c.milestones.length,
          paidMinor: bills.filter(b => b.contractId === c.id && b.status === 'paid').reduce((n, b) => n + b.netMinor, 0) })) };
    },
  };
}
export type { TenderSettings };

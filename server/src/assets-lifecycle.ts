import { itmsIdentity, templeIdentifier } from './temple-profile.ts';
// Asset lifecycle (pre-GCP batch 7): M08-01 valuation, depreciation, disposal and transfers; M08-02 preventive maintenance schedules and spare
// parts; M08-04 QR tags and evidence retention. Built on the module 8 register (src/assets.ts) and its rules: one transaction per change with
// its evidence (allowed and refused), request keys for retries, assets fenced by version, records of one temple only, the Identity & Access
// role decision on the record's own temple, and separation of duties:
//   valuation:   valuer (asset.valuation.record, never the custodian)  ──► finance approver (adjustment.approve, instrument, never the valuer)
//   depreciation: accountant (finance.reconcile), one run per temple and completed financial year, lines fixed when recorded
//   disposal:    custodian proposes (asset.custody.record)  ──► finance approver (instrument covering the book value, never the proposer)
//   location move: dispatched by one custodian, received by another;  temple transfer: custodian proposes ──► sending temple's finance
//                approver ──► a custodian of the receiving temple accepts and registers it under its own number with the book value
//   preventive:  maintenance supervisor (work.order.assign) schedules and generates one work order per due date (MA-12)
//   spares:      storekeeper (asset.custody.record) registers, receives, issues to an assigned open order (never its assignee), takes returns
//   QR tags:     custodian issues, reissues (retiring the earlier tag) and retires; a scan opens the asset for that temple's readers or the
//                assignee of its open order only; another temple's or an unknown code are answered alike
//   retention:   custodian runs the sweep (unused uploads, evidence of disposed assets past retention); an administrator (policy.approve)
//                places or releases a legal hold
// Every value is a proposed rule (MA-9 … MA-14, src/assets-lifecycle-policy.ts); production refuses these writes until the department decides.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { openFaultOrder, verificationState } from './assets.ts';
import type { AssetsOptions } from './assets.ts';
import { assetLifecycleFamily, disposalMethodLabels } from './assets-lifecycle-policy.ts';
import type { AssetLifecycleSettings } from './assets-lifecycle-policy.ts';
import { assetsPolicy } from './assets-policy.ts';
import { courtHold, holdsApply } from './court-holds.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, Retry, addDays, daysBetween, hospitalityCore, keyPattern, refPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { Asset, AssetDepreciationRun, AssetDisposal, AssetSchedule, AssetSpare, AssetSpareMove, AssetTag, AssetTransfer, AssetValuation, HospitalityStore, HospitalityTx, WorkOrder } from './hospitality-store.ts';
import { assignmentWorkspace, ownCase } from './roles.ts';
import { istDay } from './settlement.ts';

const P = assetsPolicy.permissions;
const VALUE = 'asset.valuation.record', APPROVE = 'adjustment.approve', BOOKS = 'finance.reconcile', CUSTODY = 'asset.custody.record', SUPERVISE = 'work.order.assign', HOLD = 'policy.approve';
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const codePattern = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
const locationPattern = /^.{3,120}$/;
const tagAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const tagCodePattern = /^MPT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const newTagCode = () => { const b = randomBytes(12); const c = [...b].map(x => tagAlphabet[x % 32]).join(''); return `MPT-${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8, 12)}`; };
const qty = (v: unknown, min = 1) => { const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,7}$/.test(v.trim()) ? Number(v) : NaN; return Number.isInteger(n) && n >= min && n <= 1_000_000 ? n : null; };
const live = (a: Pick<Asset, 'status'>) => a.status === 'in_service' || a.status === 'under_maintenance';

// Financial year (April to March) of an IST day, e.g. "2026-27", with its first and last day.
export function financialYear(day: string) {
  const y = Number(day.slice(0, 4)), start = Number(day.slice(5, 7)) >= 4 ? y : y - 1;
  return { label: `${start}-${String((start + 1) % 100).padStart(2, '0')}`, from: `${start}-04-01`, to: `${start + 1}-03-31` };
}
export const fyFromLabel = (label: string) => /^\d{4}-\d{2}$/.test(label) && (Number(label.slice(0, 4)) + 1) % 100 === Number(label.slice(5)) ? financialYear(label.slice(0, 4) + '-04-01') : null;
// Book value of an approved valuation on an IST day (MA-9): straight line to the residual value over the useful life, or written-down value
// at the rate that reaches the residual value at the end of the life. Paise, rounded down.
export function bookValue(v: { amountMinor: number; valuedOn: string; usefulLifeYears: number; residualPercent: number; method: string }, day: string) {
  const years = Math.max(0, daysBetween(v.valuedOn, day)) / 365;
  const residual = Math.floor(v.amountMinor * v.residualPercent / 100);
  if (v.method === 'written-down') {
    const rate = 1 - Math.pow(Math.max(v.residualPercent, 1) / 100, 1 / v.usefulLifeYears);
    return Math.max(residual, Math.floor(v.amountMinor * Math.pow(1 - rate, years)));
  }
  return Math.max(residual, Math.floor(v.amountMinor - (v.amountMinor - residual) * Math.min(1, years / v.usefulLifeYears)));
}

export function makeAssetLifecycle(store: HospitalityStore, access: FundAccess, options: AssetsOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, readAs, reasonFor } = core;
  const facts = (a: Pick<Asset, 'id' | 'number'>) => ({ asset: a.id, assetNumber: a.number });
  const keyOf = (body: Record<string, unknown>) => typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;

  async function settingsFor(institution: string) {
    const temple = await options.registry.temple(institution);
    return assetLifecycleFamily.forDistrict(store, temple?.stateScope ?? '', temple?.jurisdiction ?? '', !!options.production);
  }
  // Production gate: every lifecycle write needs MA-9 … MA-14 decided by the department for the temple's district.
  async function gate(op: Operation, place: Place, record?: string) {
    const s = await settingsFor(place.id);
    if (options.production && !s.productionReady) return refuse(op, 'asset_lifecycle_rules_pending', 409, place, record, { missing: s.missing.join(',') });
    return s.settings as AssetLifecycleSettings;
  }
  // M17-02 (GA-4): a stayed court order linked to the asset holds it; valuation, disposal and transfer are refused meanwhile.
  async function held(op: Operation, place: Place, a: Pick<Asset, 'id' | 'number'>) {
    if (!await holdsApply(store, await options.registry.temple(place.id), 'asset', !!options.production)) return;
    const order = await courtHold(store, place.id, 'asset', [a.id, a.number]);
    if (order) return refuse(op, 'held_by_court_order', 409, place, a.id, { ...facts(a), courtOrder: order.number });
  }
  const numberFor = async (tx: HospitalityTx, institution: string, series: string) => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'ASSETS-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  async function loadAsset(op: Operation, id: unknown, permissions: string[], extra?: Record<string, unknown>) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('assets', id) : null;
    await require(op, permissions, doc ? placeOf(doc) : null, typeof id === 'string' ? id.slice(0, 64) : undefined, extra);
    return { a: doc!, place: placeOf(doc!) };
  }
  async function myTemple(op: Operation, permissions: string[]) {
    const a = op.actor.assignment;
    const temple = a && assignmentWorkspace(a.role) === 'temple' ? await options.registry.temple(a.institution) : null;
    if (!temple) return refuse(op, a ? reasonFor(op, permissions) : 'assignment_required', 403);
    const place = { id: temple.id, jurisdiction: temple.jurisdiction } as Place;
    return { temple, place };
  }
  // Request-key replay inside a transaction: same person and same content return the earlier record; anything else is refused.
  async function replay<K extends 'assetValuations' | 'assetDisposals' | 'assetTransfers' | 'assetSchedules' | 'assetSpareMoves'>(tx: HospitalityTx, op: Operation, place: Place, kind: K,
    institution: string, requestKey: string, print: string, by: (d: any) => string) {
    const [existing] = await tx.find(kind, { institution, requestKey });
    if (!existing) return null;
    const e = existing as { fingerprint: string; number: string; id: string };
    if (e.fingerprint !== print || by(existing) !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: e.number });
    await tx.append(event(op, 'allowed', place, e.id, { number: e.number, replayed: true }));
    return existing;
  }
  async function saveAsset(tx: HospitalityTx, a: Asset, set: Partial<Asset>, action: string, by: string, at: string, detail: Record<string, string | number | boolean> = {}, unset?: string[]) {
    const next = { ...set, version: a.version + 1, history: [...a.history, { at, by, action, ...(Object.keys(detail).length ? { detail } : {}) }] };
    if (!await tx.update('assets', a.id, { version: a.version }, next, unset)) throw new Retry();
    return { ...a, ...next } as Asset;
  }
  const currentBook = (a: Asset, day: string) => a.valuation ? bookValue(a.valuation, day) : 0;

  return {
    family: assetLifecycleFamily, disposalMethods: disposalMethodLabels,

    // ---- Lifecycle page data for one temple: valuations, books, disposals, transfers (out and in), schedules, spares, tags and retention. ----
    async overview(session: string, includeDestinations = false) {
      const op = await operation(session, 'assets.lifecycle.read');
      const { temple, place } = await myTemple(op, [...P.read, APPROVE, BOOKS, HOLD]);
      // Readers of the register, and the people who decide or book lifecycle steps (finance approver, accountant, administrator).
      const readers = [...P.read, APPROVE, BOOKS, HOLD];
      if (!readers.some(p => can(op, p, place, { ...readAs(op), ...ownCase(op.actor.assignment) }))) return refuse(op, reasonFor(op, readers, place), 403, place, temple.id);
      const today = istDay(op.at), me = op.actor.personId;
      const [assets, valuations, disposals, transfers, incoming, schedules, spares, moves, tags, runs, evidence] = await Promise.all([
        store.find('assets', { institution: temple.id }, 20000), store.find('assetValuations', { institution: temple.id }, 20000), store.find('assetDisposals', { institution: temple.id }, 5000),
        store.find('assetTransfers', { institution: temple.id }, 5000), store.find('assetTransfers', { toInstitution: temple.id, status: 'approved' }, 500),
        store.find('assetSchedules', { institution: temple.id }, 5000), store.find('assetSpares', { institution: temple.id }, 5000), store.find('assetSpareMoves', { institution: temple.id }, 5000),
        store.find('assetTags', { institution: temple.id }, 20000), store.find('assetDepreciationRuns', { institution: temple.id }, 100), store.find('assetEvidence', { institution: temple.id }, 50000)]);
      const s = await settingsFor(temple.id), st = s.settings as AssetLifecycleSettings;
      const destinations = includeDestinations && st.interTempleTransfers && can(op, CUSTODY, place) && options.registry.list
        ? (await options.registry.list({ stateScope: temple.stateScope }))
          .filter(t => t.stateScope === temple.stateScope && t.id !== temple.id)
          .map(t => ({ id: t.id, label: t.name + ' · ' + t.jurisdiction + ' · ' + templeIdentifier({ registryCode: t.registryCode, ...itmsIdentity(t) }) }))
          .sort((a,b) => a.label.localeCompare(b.label)) : [];
      const lead = addDays(today, st.preventiveLeadDays);
      const unusedBefore = new Date(op.at.getTime() - st.unlinkedEvidenceDays * 86_400_000).toISOString();
      const retiredAssets = new Map(assets.filter(a => !live(a) && !a.evidenceHold).map(a => [a.id, a]));
      const purgeable = evidence.filter(e => e.status === 'unlinked' && e.uploadedAt < unusedBefore || e.status === 'linked' && retiredAssets.has(e.assetId)
        && addDays((retiredAssets.get(e.assetId)!.disposedAt ?? today).slice(0, 10), st.evidenceRetentionYears * 365) < today);
      await store.record(event(op, 'allowed', place, temple.id, { assets: assets.length, pendingValuations: valuations.filter(v => v.pending).length, schedules: schedules.length, spares: spares.length }));
      const approveExtra = { initiatorPersonId: 'read-only:' + me, amountMinor: 0 };
      // Temple names for transfers in and out (screens said "temple syn-temple-b"); names only, from the registry.
      const otherTemples = [...new Set([...transfers.map(t => t.toInstitution), ...incoming.map(t => t.institution)].filter((x): x is string => !!x && x !== temple.id))];
      const templeNames: Record<string, string> = Object.fromEntries((await Promise.all(otherTemples.map(async id => [id, (await options.registry.temple(id))?.name ?? id]))));
      return { temple, destinations, templeNames, today, personId: me, financialYear: financialYear(today), settings: st, sources: s.sources, missing: s.missing, productionReady: s.productionReady,
        assets: assets.sort((a, b) => a.seq - b.seq).map(a => ({ id: a.id, number: a.number, name: a.name, category: a.category, location: a.location, status: a.status, custodian: a.custodian?.personId ?? null,
          verificationState: verificationState(a, today).state, valuation: a.valuation ?? null, bookValueMinor: a.valuation ? bookValue(a.valuation, today) : null, inTransitTo: a.inTransitTo ?? null,
          evidenceHold: a.evidenceHold ?? null, tag: tags.find(t => t.assetId === a.id && t.status === 'active')?.code ?? null, openWorkOrderId: a.openWorkOrderId ?? null })),
        valuations: valuations.sort((a, b) => b.at.localeCompare(a.at)), disposals: disposals.sort((a, b) => b.proposedAt.localeCompare(a.proposedAt)),
        transfers: transfers.sort((a, b) => b.proposedAt.localeCompare(a.proposedAt)),
        // Incoming: only what the receiving temple needs to accept (no history, custodian or evidence of the sending temple).
        incoming: incoming.map(t => ({ id: t.id, number: t.number, fromInstitution: t.institution, assetNumber: t.assetNumber, assetName: t.assetName, toLocation: t.toLocation, bookValueMinor: t.bookValueMinor ?? 0, expiresOn: t.expiresOn ?? null })),
        schedules: schedules.sort((a, b) => a.nextDueOn.localeCompare(b.nextDueOn)).map(x => ({ ...x, due: x.active && x.nextDueOn <= lead, overdue: x.active && x.nextDueOn < today })),
        spares: spares.sort((a, b) => a.code.localeCompare(b.code)).map(x => ({ ...x, reorder: st.reorderAlerts && x.onHand <= x.reorderLevel })), spareMoves: moves.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200),
        tags: tags.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)), runs: runs.sort((a, b) => b.financialYear.localeCompare(a.financialYear)),
        retention: { purgeable: purgeable.length, unlinked: evidence.filter(e => e.status === 'unlinked').length, purged: evidence.filter(e => e.status === 'purged').length, held: assets.filter(a => a.evidenceHold).length },
        // Open values, removals and transfers above this person's limit (they hold the power, not at this amount): the Executive Officer decides them.
        above: [
          ...valuations.filter(x => x.status === 'pending' && x.by !== me && !can(op, APPROVE, place, { initiatorPersonId: x.by, amountMinor: x.amountMinor }) && can(op, APPROVE, place, { initiatorPersonId: x.by, amountMinor: 0 })).map(x => x.id),
          ...disposals.filter(x => x.status === 'proposed' && x.proposedBy !== me && !can(op, APPROVE, place, { initiatorPersonId: x.proposedBy, amountMinor: x.bookValueMinor }) && can(op, APPROVE, place, { initiatorPersonId: x.proposedBy, amountMinor: 0 })).map(x => x.id),
          ...transfers.filter(x => x.status === 'proposed' && x.type === 'temple' && x.proposedBy !== me && !can(op, APPROVE, place, { initiatorPersonId: x.proposedBy, amountMinor: x.bookValueMinor ?? 0 }) && can(op, APPROVE, place, { initiatorPersonId: x.proposedBy, amountMinor: 0 })).map(x => x.id),
        ],
        can: { value: can(op, VALUE, place), approve: can(op, APPROVE, place, approveExtra), books: can(op, BOOKS, place), custody: can(op, CUSTODY, place), supervise: can(op, SUPERVISE, place),
          hold: can(op, HOLD, place, approveExtra) } };
    },

    // ===================== M08-01: valuation, depreciation, disposal, transfers =====================
    async recordValuation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.valuation.record');
      const { a, place } = await loadAsset(op, body.asset, [VALUE]);
      const st = await gate(op, place, a.id);
      await held(op, place, a);
      if (a.custodian?.personId === op.actor.personId) return refuse(op, 'self_valuation_refused', 403, place, a.id, facts(a));
      if (!live(a)) return refuse(op, 'asset_not_in_register', 409, place, a.id, facts(a));
      const requestKey = keyOf(body), amountMinor = toPaise(body.amount), basis = text(body.basis, 5, 200), today = istDay(op.at);
      const valuedOn = validDay(body.valuedOn) ? body.valuedOn : null;
      const reference = body.reference === undefined || body.reference === '' ? undefined : typeof body.reference === 'string' && refPattern.test(body.reference.trim()) ? body.reference.trim() : null;
      const invalid = !requestKey ? 'request_key_required' : amountMinor === null || amountMinor <= 0 || amountMinor > 100_000_000_000 ? 'invalid_amount' : !basis ? 'basis_required'
        : !valuedOn || valuedOn > today ? 'invalid_valuation_date' : reference === null ? 'invalid_reference' : null;
      if (invalid) return refuse(op, invalid, 400, place, a.id, { ...facts(a), field: invalid });
      const print = fingerprint({ asset: a.id, amountMinor, basis, valuedOn, reference: reference ?? null });
      return guarded(op, place, a.id, async tx => {
        const again = await replay(tx, op, place, 'assetValuations', a.institution, requestKey!, print, d => d.by);
        if (again) return { valuation: again as AssetValuation, replayed: true };
        const fresh = (await tx.get('assets', a.id))!;
        const at = op.at.toISOString(), { number } = await numberFor(tx, a.institution, 'VAL');
        const v: AssetValuation = { id: randomUUID(), institution: a.institution, jurisdiction: a.jurisdiction, number, requestKey: requestKey!, fingerprint: print, assetId: a.id, assetNumber: a.number,
          kind: fresh.valuation ? 'revaluation' : 'acquisition', amountMinor: amountMinor!, valuedOn: valuedOn!, basis: basis!, ...(reference ? { reference } : {}),
          ...(fresh.valuation ? { previousMinor: bookValue(fresh.valuation, valuedOn!) } : {}), status: st.valuationNeedsApproval ? 'pending' : 'approved', ...(st.valuationNeedsApproval ? { pending: true as const } : {}),
          by: op.actor.personId, role: op.actor.assignment!.role, at, ...synthetic(op) };
        if (await tx.insert('assetValuations', v) === 'duplicate') throw new Refusal('valuation_already_pending', 409, facts(a));
        if (!st.valuationNeedsApproval) await saveAsset(tx, fresh, { valuation: { amountMinor: v.amountMinor, valuedOn: v.valuedOn, number, valuationId: v.id, usefulLifeYears: st.usefulLifeYears, residualPercent: st.residualPercent, method: st.depreciationMethod[0] } },
          'valuation_applied', op.actor.personId, at, { number, amountMinor: v.amountMinor });
        await tx.append(event(op, 'allowed', place, v.id, { ...facts(a), number, kind: v.kind, amountMinor: v.amountMinor, valuedOn: v.valuedOn, basis: redactText(basis!), status: v.status }));
        return { valuation: v, replayed: false };
      });
    },
    async decideValuation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.valuation.decide');
      const v = typeof body.valuation === 'string' && uuidPattern.test(body.valuation) ? await store.get('assetValuations', body.valuation) : null;
      const place = v ? placeOf(v) : null;
      // Rejecting needs the decision power only; approving also needs an instrument that covers the amount.
      const extra = { initiatorPersonId: v?.by, amountMinor: body.decision === 'approve' ? v?.amountMinor ?? 0 : 0 };
      if (v && v.by === op.actor.personId && can(op, APPROVE, place!, { ...extra, initiatorPersonId: v.by + ':other' })) return refuse(op, 'self_review_refused', 403, place!, v.id);
      if (v && can(op, APPROVE, place!, { initiatorPersonId: v.by, amountMinor: 0 }) && !can(op, APPROVE, place!, extra)) return refuse(op, 'authority_limit_exceeded', 403, place!, v.id);
      await require(op, [APPROVE], place, typeof body.valuation === 'string' ? body.valuation.slice(0, 64) : undefined, extra);
      const st = await gate(op, place!, v!.id);
      const authority = core.decide(op, APPROVE, place!, extra)!;
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null;
      const note = text(body.note, 5, 250);
      if (!outcome || !note) return refuse(op, 'invalid_decision', 400, place!, v!.id);
      return guarded(op, place!, v!.id, async tx => {
        const at = op.at.toISOString();
        const decision = { by: op.actor.personId, at, outcome, note: note!, authorityReference: authority.authorityReference ?? '' };
        if (!await tx.update('assetValuations', v!.id, { status: 'pending' }, { status: outcome, decision }, ['pending'])) throw new Refusal('valuation_already_decided', 409);
        if (outcome === 'approved') {
          const a = (await tx.get('assets', v!.assetId))!;
          if (!live(a)) throw new Refusal('asset_not_in_register', 409, facts(a));
          await saveAsset(tx, a, { valuation: { amountMinor: v!.amountMinor, valuedOn: v!.valuedOn, number: v!.number, valuationId: v!.id, usefulLifeYears: st.usefulLifeYears, residualPercent: st.residualPercent, method: st.depreciationMethod[0] } },
            'valuation_applied', op.actor.personId, at, { number: v!.number, amountMinor: v!.amountMinor });
        }
        await tx.append(event(op, 'allowed', place!, v!.id, { asset: v!.assetId, assetNumber: v!.assetNumber, number: v!.number, outcome, valuer: v!.by, amountMinor: v!.amountMinor, authorityReference: redactText(decision.authorityReference) }));
        return { valuation: { ...v!, status: outcome, decision } };
      });
    },
    // One run per temple and completed financial year: the lines are computed from the approved valuations and fixed (MA-9).
    async runDepreciation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.depreciation.run');
      const { temple, place } = await core.ownTemple(op, [BOOKS]);
      const st = await gate(op, place, temple.id);
      const fy = typeof body.financialYear === 'string' ? fyFromLabel(body.financialYear) : null;
      if (!fy) return refuse(op, 'invalid_financial_year', 400, place, temple.id);
      if (fy.to >= istDay(op.at)) return refuse(op, 'financial_year_not_ended', 409, place, temple.id, { financialYear: fy.label });
      const key = temple.id + ':' + fy.label;   // evidence record identifiers allow no '|'
      return guarded(op, place, key, async tx => {
        const existing = await tx.get('assetDepreciationRuns', key);
        if (existing) { await tx.append(event(op, 'allowed', place, key, { financialYear: fy.label, replayed: true, totalChargeMinor: existing.totalChargeMinor })); return { run: existing, replayed: true }; }
        const assets = (await tx.find('assets', { institution: temple.id })).filter(a => a.valuation && a.valuation.valuedOn <= fy.to
          && (live(a) || (a.disposedAt ?? '9999') > fy.to));
        const lines = assets.sort((a, b) => a.seq - b.seq).map(a => {
          const v = a.valuation!, opening = v.valuedOn < fy.from ? bookValue(v, addDays(fy.from, -1)) : v.amountMinor, closing = bookValue(v, fy.to);
          return { assetId: a.id, assetNumber: a.number, costMinor: v.amountMinor, openingMinor: opening, chargeMinor: opening - closing, closingMinor: closing };
        });
        const run: AssetDepreciationRun = { key, institution: temple.id, jurisdiction: temple.jurisdiction, financialYear: fy.label, asOf: fy.to, method: st.depreciationMethod[0],
          usefulLifeYears: st.usefulLifeYears, residualPercent: st.residualPercent, lines, totalChargeMinor: lines.reduce((n, l) => n + l.chargeMinor, 0), by: op.actor.personId, at: op.at.toISOString(), ...synthetic(op) };
        if (await tx.insert('assetDepreciationRuns', run) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, key, { financialYear: fy.label, assets: lines.length, totalChargeMinor: run.totalChargeMinor, method: run.method }));
        return { run, replayed: false };
      });
    },
    async proposeDisposal(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.disposal.propose');
      const { a, place } = await loadAsset(op, body.asset, [CUSTODY]);
      const st = await gate(op, place, a.id);
      await held(op, place, a);
      const requestKey = keyOf(body), reason = text(body.reason, 10, 300);
      const method = typeof body.method === 'string' && st.disposalMethods.includes(body.method) ? body.method : null;
      const proceedsMinor = body.proceeds === undefined || body.proceeds === '' ? 0 : toPaise(body.proceeds);
      const proceedsReference = body.proceedsReference === undefined || body.proceedsReference === '' ? undefined : typeof body.proceedsReference === 'string' && refPattern.test(body.proceedsReference.trim()) ? body.proceedsReference.trim() : null;
      const sale = method === 'auction' || method === 'scrap';
      const invalid = !requestKey ? 'request_key_required' : !method ? 'invalid_disposal_method' : !reason ? 'reason_required' : proceedsMinor === null ? 'invalid_amount' : proceedsReference === null ? 'invalid_reference'
        : sale && st.proceedsReferenceRequired && !proceedsReference ? 'proceeds_reference_required' : !sale && proceedsMinor ? 'proceeds_not_expected' : null;
      if (invalid) return refuse(op, invalid, 400, place, a.id, { ...facts(a), field: invalid });
      const print = fingerprint({ asset: a.id, method, reason, proceedsMinor, proceedsReference: proceedsReference ?? null });
      return guarded(op, place, a.id, async tx => {
        const again = await replay(tx, op, place, 'assetDisposals', a.institution, requestKey!, print, d => d.proposedBy);
        if (again) return { disposal: again as AssetDisposal, replayed: true };
        const fresh = (await tx.get('assets', a.id))!;
        if (!live(fresh)) throw new Refusal('asset_not_in_register', 409, facts(fresh));
        if (fresh.openWorkOrderId) throw new Refusal('work_order_open', 409, facts(fresh));
        if (fresh.inTransitTo || (await tx.find('assetTransfers', { assetId: a.id, open: true })).length) throw new Refusal('transfer_open', 409, facts(fresh));
        const at = op.at.toISOString(), { number } = await numberFor(tx, a.institution, 'DSP');
        const d: AssetDisposal = { id: randomUUID(), institution: a.institution, jurisdiction: a.jurisdiction, number, requestKey: requestKey!, fingerprint: print, assetId: a.id, assetNumber: a.number,
          method: method!, reason: reason!, bookValueMinor: currentBook(fresh, istDay(op.at)), proceedsMinor: proceedsMinor!, ...(proceedsReference ? { proceedsReference } : {}), status: 'proposed', pending: true,
          proposedBy: op.actor.personId, proposedAt: at, ...synthetic(op) };
        if (await tx.insert('assetDisposals', d) === 'duplicate') throw new Refusal('disposal_already_pending', 409, facts(a));
        await tx.append(event(op, 'allowed', place, d.id, { ...facts(a), number, method: method!, bookValueMinor: d.bookValueMinor, proceedsMinor: d.proceedsMinor, reason: redactText(reason!, 300) }));
        return { disposal: d, replayed: false };
      });
    },
    async decideDisposal(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.disposal.decide');
      const d = typeof body.disposal === 'string' && uuidPattern.test(body.disposal) ? await store.get('assetDisposals', body.disposal) : null;
      const place = d ? placeOf(d) : null;
      // Rejecting needs the decision power only; approving also needs an instrument that covers the amount.
      const extra = { initiatorPersonId: d?.proposedBy, amountMinor: body.decision === 'approve' ? d?.bookValueMinor ?? 0 : 0 };
      if (d && d.proposedBy === op.actor.personId && can(op, APPROVE, place!, { ...extra, initiatorPersonId: d.proposedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, d.id);
      if (d && can(op, APPROVE, place!, { initiatorPersonId: d.proposedBy, amountMinor: 0 }) && !can(op, APPROVE, place!, extra)) return refuse(op, 'authority_limit_exceeded', 403, place!, d.id);
      await require(op, [APPROVE], place, typeof body.disposal === 'string' ? body.disposal.slice(0, 64) : undefined, extra);
      await gate(op, place!, d!.id);
      const authority = core.decide(op, APPROVE, place!, extra)!;
      if (body.decision === 'approve') await held(op, place!, { id: d!.assetId, number: d!.assetNumber });
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null;
      const note = text(body.note, 5, 250);
      if (!outcome || !note) return refuse(op, 'invalid_decision', 400, place!, d!.id);
      return guarded(op, place!, d!.id, async tx => {
        const at = op.at.toISOString();
        const decision = { by: op.actor.personId, at, outcome, note: note!, authorityReference: authority.authorityReference ?? '' };
        if (!await tx.update('assetDisposals', d!.id, { status: 'proposed' }, { status: outcome, decision }, ['pending'])) throw new Refusal('disposal_already_decided', 409);
        if (outcome === 'approved') {
          const a = (await tx.get('assets', d!.assetId))!;
          if (!live(a)) throw new Refusal('asset_not_in_register', 409, facts(a));
          if (a.openWorkOrderId) throw new Refusal('work_order_open', 409, facts(a));
          await saveAsset(tx, a, { status: 'disposed', disposedAt: at, disposalId: d!.id }, 'disposed', op.actor.personId, at, { number: d!.number, method: d!.method });
          for (const t of await tx.find('assetTags', { assetId: a.id, active: true })) {
            if (!await tx.update('assetTags', t.id, { status: 'active' }, { status: 'retired', retired: { by: op.actor.personId, at, reason: 'Asset disposed ' + d!.number } }, ['active'])) throw new Retry();
          }
          for (const s of await tx.find('assetSchedules', { assetId: a.id, active: true })) {
            if (!await tx.update('assetSchedules', s.id, { version: s.version }, { active: false, version: s.version + 1 })) throw new Retry();
          }
        }
        await tx.append(event(op, 'allowed', place!, d!.id, { asset: d!.assetId, assetNumber: d!.assetNumber, number: d!.number, outcome, proposedBy: d!.proposedBy, bookValueMinor: d!.bookValueMinor,
          authorityReference: redactText(decision.authorityReference) }));
        return { disposal: { ...d!, status: outcome, decision } };
      });
    },
    // A move between locations of this temple (dispatch, then another custodian receives) or a transfer proposal to another temple.
    async proposeTransfer(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.transfer.propose');
      const { a, place } = await loadAsset(op, body.asset, [CUSTODY]);
      const st = await gate(op, place, a.id);
      await held(op, place, a);
      const requestKey = keyOf(body), reason = text(body.reason, 5, 200), toLocation = text(body.toLocation, 3, 120);
      const type = body.type === 'temple' ? 'temple' as const : body.type === 'location' || body.type === undefined ? 'location' as const : null;
      const target = type === 'temple' && typeof body.toTemple === 'string' && /^[a-z0-9-]{3,64}$/.test(body.toTemple) ? await options.registry.temple(body.toTemple) : null;
      const invalid = !requestKey ? 'request_key_required' : !type ? 'invalid_transfer_type' : !reason ? 'reason_required' : !toLocation || !locationPattern.test(toLocation) ? 'location_required'
        : type === 'location' && toLocation.toLowerCase() === a.location.toLowerCase() ? 'same_location' : type === 'temple' && !st.interTempleTransfers ? 'inter_temple_transfers_disabled'
        : type === 'temple' && (!target || target.id === a.institution || target.stateScope !== (await options.registry.temple(a.institution))?.stateScope) ? 'invalid_receiving_temple' : null;
      if (invalid) return refuse(op, invalid, 400, place, a.id, { ...facts(a), field: invalid });
      const print = fingerprint({ asset: a.id, type, toLocation, toTemple: target?.id ?? null, reason });
      return guarded(op, place, a.id, async tx => {
        const again = await replay(tx, op, place, 'assetTransfers', a.institution, requestKey!, print, d => d.proposedBy);
        if (again) return { transfer: again as AssetTransfer, replayed: true };
        const fresh = (await tx.get('assets', a.id))!;
        if (!live(fresh)) throw new Refusal('asset_not_in_register', 409, facts(fresh));
        if (type === 'temple' && fresh.openWorkOrderId) throw new Refusal('work_order_open', 409, facts(fresh));
        if ((await tx.find('assetDisposals', { assetId: a.id, pending: true })).length) throw new Refusal('disposal_pending', 409, facts(fresh));
        const at = op.at.toISOString(), today = istDay(op.at), { number } = await numberFor(tx, a.institution, 'TRF');
        const t: AssetTransfer = { id: randomUUID(), institution: a.institution, jurisdiction: a.jurisdiction, number, requestKey: requestKey!, fingerprint: print, assetId: a.id, assetNumber: a.number,
          assetName: fresh.name, type: type!, fromLocation: fresh.location, toLocation: toLocation!, ...(target ? { toInstitution: target.id, toJurisdiction: target.jurisdiction, bookValueMinor: currentBook(fresh, today),
            expiresOn: addDays(today, st.transferAcceptDays) } : {}), reason: reason!, status: type === 'location' ? 'in_transit' : 'proposed', open: true, proposedBy: op.actor.personId, proposedAt: at, ...synthetic(op) };
        if (await tx.insert('assetTransfers', t) === 'duplicate') throw new Refusal('transfer_open', 409, facts(a));
        if (type === 'location') await saveAsset(tx, fresh, { inTransitTo: toLocation! }, 'move_dispatched', op.actor.personId, at, { number, to: redactText(toLocation!) });
        await tx.append(event(op, 'allowed', place, t.id, { ...facts(a), number, type: type!, to: redactText(toLocation!), toTemple: target?.id ?? 'same', reason: redactText(reason!) }));
        return { transfer: t, replayed: false };
      });
    },
    async decideTransfer(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.transfer.decide');
      const t = typeof body.transfer === 'string' && uuidPattern.test(body.transfer) ? await store.get('assetTransfers', body.transfer) : null;
      const place = t ? placeOf(t) : null;
      // Rejecting needs the decision power only; approving also needs an instrument that covers the amount.
      const extra = { initiatorPersonId: t?.proposedBy, amountMinor: body.decision === 'approve' ? t?.bookValueMinor ?? 0 : 0 };
      if (t && t.proposedBy === op.actor.personId && can(op, APPROVE, place!, { ...extra, initiatorPersonId: t.proposedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, t.id);
      if (t && can(op, APPROVE, place!, { initiatorPersonId: t.proposedBy, amountMinor: 0 }) && !can(op, APPROVE, place!, extra)) return refuse(op, 'authority_limit_exceeded', 403, place!, t.id);
      await require(op, [APPROVE], place, typeof body.transfer === 'string' ? body.transfer.slice(0, 64) : undefined, extra);
      await gate(op, place!, t!.id);
      const authority = core.decide(op, APPROVE, place!, extra)!;
      if (body.decision === 'approve') await held(op, place!, { id: t!.assetId, number: t!.assetNumber });
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null;
      const note = text(body.note, 5, 250);
      if (!outcome || !note || t!.type !== 'temple') return refuse(op, !outcome || !note ? 'invalid_decision' : 'transfer_not_decidable', 400, place!, t!.id);
      return guarded(op, place!, t!.id, async tx => {
        const at = op.at.toISOString();
        const decision = { by: op.actor.personId, at, outcome, note: note!, authorityReference: authority.authorityReference ?? '' };
        if (!await tx.update('assetTransfers', t!.id, { status: 'proposed' }, { status: outcome, decision }, outcome === 'rejected' ? ['open'] : [])) throw new Refusal('transfer_already_decided', 409);
        await tx.append(event(op, 'allowed', place!, t!.id, { asset: t!.assetId, assetNumber: t!.assetNumber, number: t!.number, outcome, toTemple: t!.toInstitution ?? 'same', proposedBy: t!.proposedBy,
          authorityReference: redactText(decision.authorityReference) }));
        return { transfer: { ...t!, status: outcome, decision } };
      });
    },
    // Receipt: a location move by another custodian of the same temple; a temple transfer by a custodian of the receiving temple, who registers
    // the asset under the receiving temple's own number with the book value as its approved value.
    async receiveTransfer(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.transfer.receive');
      const t = typeof body.transfer === 'string' && uuidPattern.test(body.transfer) ? await store.get('assetTransfers', body.transfer) : null;
      const receivingPlace = t ? (t.type === 'temple' ? { id: t.toInstitution!, jurisdiction: t.toJurisdiction } : placeOf(t)) : null;
      await require(op, [CUSTODY], receivingPlace, typeof body.transfer === 'string' ? body.transfer.slice(0, 64) : undefined);
      const st = await gate(op, receivingPlace!, t!.id);
      if (t!.proposedBy === op.actor.personId) return refuse(op, 'self_transfer_refused', 403, receivingPlace!, t!.id);
      const me = op.actor.personId;
      return guarded(op, receivingPlace!, t!.id, async tx => {
        const fresh = (await tx.get('assetTransfers', t!.id))!;
        const at = op.at.toISOString(), today = istDay(op.at);
        if (fresh.status === 'received') {
          if (fresh.received?.by !== me) throw new Refusal('transfer_already_received', 409, { number: fresh.number });
          await tx.append(event(op, 'allowed', receivingPlace!, fresh.id, { number: fresh.number, replayed: true }));
          return { transfer: fresh, replayed: true };
        }
        const a = (await tx.get('assets', fresh.assetId))!;
        if (fresh.type === 'location') {
          if (fresh.status !== 'in_transit') throw new Refusal('transfer_not_in_transit', 409, { status: fresh.status });
          const received = { by: me, at };
          if (!await tx.update('assetTransfers', fresh.id, { status: 'in_transit' }, { status: 'received', received }, ['open'])) throw new Retry();
          await saveAsset(tx, a, { location: fresh.toLocation }, 'move_received', me, at, { number: fresh.number, from: redactText(fresh.fromLocation) }, ['inTransitTo']);
          await tx.append(event(op, 'allowed', receivingPlace!, fresh.id, { ...facts(a), number: fresh.number, type: 'location', to: redactText(fresh.toLocation) }));
          return { transfer: { ...fresh, status: 'received' as const, received }, replayed: false };
        }
        if (fresh.status !== 'approved') throw new Refusal('transfer_not_approved', 409, { status: fresh.status });
        if (fresh.expiresOn && fresh.expiresOn < today) {
          await tx.update('assetTransfers', fresh.id, { status: 'approved' }, { status: 'lapsed' }, ['open']);
          throw new Refusal('transfer_lapsed', 409, { number: fresh.number });
        }
        if (!live(a) || a.openWorkOrderId) throw new Refusal(!live(a) ? 'asset_not_in_register' : 'work_order_open', 409, { number: fresh.number });
        const target = (await options.registry.temple(fresh.toInstitution!))!;
        const { seq, number } = await numberFor(tx, target.id, 'AST');
        const book = fresh.bookValueMinor ?? 0;
        const created: Asset = { id: randomUUID(), institution: target.id, jurisdiction: target.jurisdiction, number, seq, requestKey: 'transfer-' + fresh.id, fingerprint: fingerprint({ transfer: fresh.id }),
          name: a.name, category: a.category, ...(a.make ? { make: a.make } : {}), ...(a.serialNumber ? { serialNumber: a.serialNumber } : {}), location: fresh.toLocation, condition: a.condition,
          ...(a.acquiredOn ? { acquiredOn: a.acquiredOn } : {}), status: 'in_service', custodyHistory: [], verification: { status: 'unverified' }, registeredBy: me, registeredAt: at, version: 1,
          ...(book > 0 ? { valuation: { amountMinor: book, valuedOn: today, number: fresh.number, valuationId: fresh.id, usefulLifeYears: st.usefulLifeYears, residualPercent: st.residualPercent, method: st.depreciationMethod[0] } } : {}),
          transferredFrom: { institution: fresh.institution, assetNumber: fresh.assetNumber, transferId: fresh.id, transferNumber: fresh.number },
          history: [{ at, by: me, action: 'received_by_transfer', detail: { transfer: fresh.number, from: fresh.assetNumber } }], policy: { version: assetsPolicy.version, source: assetsPolicy.source }, ...synthetic(op) };
        if (await tx.insert('assets', created) === 'duplicate') throw new Retry();
        const received = { by: me, at, newAssetId: created.id, newAssetNumber: number };
        if (!await tx.update('assetTransfers', fresh.id, { status: 'approved' }, { status: 'received', received }, ['open'])) throw new Retry();
        await saveAsset(tx, a, { status: 'transferred_out', transferId: fresh.id, disposedAt: at }, 'transferred_out', me, at, { number: fresh.number, toTemple: target.id, newNumber: number });
        for (const tag of await tx.find('assetTags', { assetId: a.id, active: true })) await tx.update('assetTags', tag.id, { status: 'active' }, { status: 'retired', retired: { by: me, at, reason: 'Transferred ' + fresh.number } }, ['active']);
        for (const s of await tx.find('assetSchedules', { assetId: a.id, active: true })) await tx.update('assetSchedules', s.id, { version: s.version }, { active: false, version: s.version + 1 });
        // Two events: the receiving temple registers the asset; the sending temple's record shows it left (same correlation).
        await tx.append(event(op, 'allowed', receivingPlace!, created.id, { asset: created.id, assetNumber: number, transfer: fresh.id, transferNumber: fresh.number, fromTemple: fresh.institution, bookValueMinor: book }));
        await tx.append({ ...event(op, 'allowed', placeOf(fresh), fresh.id, { asset: a.id, assetNumber: a.number, number: fresh.number, toTemple: target.id, newAssetNumber: number }), institution: fresh.institution, jurisdiction: fresh.jurisdiction,
          action: 'assets.transfer.left' });
        return { transfer: { ...fresh, status: 'received' as const, received }, asset: created, replayed: false };
      });
    },

    // ===================== M08-02: preventive schedules and spare parts =====================
    async createSchedule(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.schedule.create');
      const { a, place } = await loadAsset(op, body.asset, [SUPERVISE]);
      const st = await gate(op, place, a.id);
      const requestKey = keyOf(body), task = text(body.task, 5, 160), intervalDays = qty(body.intervalDays), today = istDay(op.at);
      const firstDueOn = validDay(body.firstDueOn) ? body.firstDueOn : null;
      const invalid = !requestKey ? 'request_key_required' : !task ? 'task_required' : !intervalDays || intervalDays < st.minIntervalDays || intervalDays > 3650 ? 'invalid_interval'
        : !firstDueOn || firstDueOn < today ? 'invalid_due_date' : !live(a) ? 'asset_not_in_register' : null;
      if (invalid) return refuse(op, invalid, invalid === 'asset_not_in_register' ? 409 : 400, place, a.id, { ...facts(a), field: invalid });
      const print = fingerprint({ asset: a.id, task, intervalDays, firstDueOn });
      return guarded(op, place, a.id, async tx => {
        const again = await replay(tx, op, place, 'assetSchedules', a.institution, requestKey!, print, d => d.createdBy);
        if (again) return { schedule: again as AssetSchedule, replayed: true };
        const { number } = await numberFor(tx, a.institution, 'PMS');
        const s: AssetSchedule = { id: randomUUID(), institution: a.institution, jurisdiction: a.jurisdiction, number, requestKey: requestKey!, fingerprint: print, assetId: a.id, assetNumber: a.number,
          task: task!, intervalDays: intervalDays!, nextDueOn: firstDueOn!, active: true, createdBy: op.actor.personId, createdAt: op.at.toISOString(), version: 1, ...synthetic(op) };
        if (await tx.insert('assetSchedules', s) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, s.id, { ...facts(a), number, intervalDays: intervalDays!, firstDueOn: firstDueOn!, task: redactText(task!) }));
        return { schedule: s, replayed: false };
      });
    },
    async setSchedule(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.schedule.change');
      const s = typeof body.schedule === 'string' && uuidPattern.test(body.schedule) ? await store.get('assetSchedules', body.schedule) : null;
      await require(op, [SUPERVISE], s ? placeOf(s) : null, typeof body.schedule === 'string' ? body.schedule.slice(0, 64) : undefined);
      const place = placeOf(s!);
      await gate(op, place, s!.id);
      const active = body.active === true || body.active === 'true' ? true : body.active === false || body.active === 'false' ? false : null;
      if (active === null) return refuse(op, 'invalid_state', 400, place, s!.id);
      return guarded(op, place, s!.id, async tx => {
        const fresh = (await tx.get('assetSchedules', s!.id))!;
        if (active && !live((await tx.get('assets', fresh.assetId))!)) throw new Refusal('asset_not_in_register', 409);
        if (!await tx.update('assetSchedules', fresh.id, { version: fresh.version }, { active, version: fresh.version + 1 })) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { number: fresh.number, active }));
        return { schedule: { ...fresh, active, version: fresh.version + 1 } };
      });
    },
    // Generates the work orders of every schedule due within the lead time: one per due date (the request key is derived from the schedule and
    // the due date, so a retry or a concurrent run creates none twice); a schedule whose asset has an open order waits for it to close.
    async generateDue(session: string) {
      const op = await operation(session, 'assets.schedule.generate');
      const { temple, place } = await core.ownTemple(op, [SUPERVISE]);
      const st = await gate(op, place, temple.id);
      const today = istDay(op.at), lead = addDays(today, st.preventiveLeadDays);
      const due = (await store.find('assetSchedules', { institution: temple.id, active: true }, 5000)).filter(s => s.nextDueOn <= lead).sort((a, b) => a.nextDueOn.localeCompare(b.nextDueOn));
      const created: WorkOrder[] = [], waiting: { schedule: string; reason: string }[] = [];
      for (const s of due) {
        const outcome = await guarded(op, place, s.id, async tx => {
          const fresh = (await tx.get('assetSchedules', s.id))!;
          if (!fresh.active || fresh.nextDueOn > lead) return { skipped: 'not_due' };
          const a = (await tx.get('assets', fresh.assetId))!;
          if (!live(a)) { await tx.update('assetSchedules', fresh.id, { version: fresh.version }, { active: false, version: fresh.version + 1 }); return { skipped: 'asset_not_in_register' }; }
          if (a.openWorkOrderId) return { skipped: 'work_order_open' };
          const requestKey = 'pm-' + fresh.id.slice(0, 8) + '-' + fresh.nextDueOn;
          const [existing] = await tx.find('workOrders', { institution: temple.id, requestKey });
          if (existing) return { skipped: 'already_generated' };
          const id = randomUUID();
          const w = await openFaultOrder(tx, { id, assetId: a.id, registryCode: temple.registryCode, requestKey, fingerprint: fingerprint({ schedule: fresh.id, dueOn: fresh.nextDueOn }),
            description: 'Preventive maintenance: ' + fresh.task, severity: 'normal', reportedBy: op.actor.personId, reportedRole: op.actor.assignment!.role, at: op.at, evidenceIds: [], synthetic: !!op.actor.synthetic,
            source: { module: 'preventive', scheduleId: fresh.id, scheduleNumber: fresh.number, dueOn: fresh.nextDueOn, actionNumber: fresh.number } as WorkOrder['source'] });
          const dueBy = fresh.nextDueOn < today ? today : fresh.nextDueOn;
          if (!await tx.update('workOrders', w.id, { version: w.version }, { dueBy })) throw new Retry();
          const nextDueOn = addDays(fresh.nextDueOn, fresh.intervalDays);
          if (!await tx.update('assetSchedules', fresh.id, { version: fresh.version }, { nextDueOn, lastGenerated: { dueOn: fresh.nextDueOn, workOrderId: w.id, workOrderNumber: w.number }, version: fresh.version + 1 })) throw new Retry();
          await tx.append(event(op, 'allowed', place, w.id, { workOrder: w.id, workOrderNumber: w.number, schedule: fresh.id, scheduleNumber: fresh.number, dueOn: fresh.nextDueOn, nextDueOn, ...facts(a) }));
          return { workOrder: { ...w, dueBy } };
        });
        if ('workOrder' in outcome && outcome.workOrder) created.push(outcome.workOrder as WorkOrder); else waiting.push({ schedule: s.number, reason: (outcome as { skipped: string }).skipped });
      }
      await store.record(event(op, 'allowed', place, temple.id, { due: due.length, created: created.length, waiting: waiting.length }));
      return { created, waiting };
    },
    async registerSpare(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.spare.register');
      const { temple, place } = await core.ownTemple(op, [CUSTODY]);
      await gate(op, place, temple.id);
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim()) ? body.code.trim() : null;
      const name = text(body.name, 3, 80), unit = text(body.unit, 1, 20), reorderLevel = qty(body.reorderLevel ?? 0, 0);
      const invalid = !code ? 'invalid_code' : !name ? 'name_required' : !unit ? 'unit_required' : reorderLevel === null ? 'invalid_reorder_level' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      return guarded(op, place, code!, async tx => {
        const [existing] = await tx.find('assetSpares', { institution: temple.id, code });
        if (existing) {
          if (existing.name !== name || existing.createdBy !== op.actor.personId) throw new Refusal('spare_code_taken', 409, { code: code! });
          return { spare: existing, replayed: true };
        }
        const spare: AssetSpare = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, code: code!, name: name!, unit: unit!, onHand: 0, reorderLevel: reorderLevel!, version: 1,
          createdBy: op.actor.personId, createdAt: op.at.toISOString(), ...synthetic(op) };
        if (await tx.insert('assetSpares', spare) === 'duplicate') throw new Refusal('spare_code_taken', 409, { code: code! });
        await tx.append(event(op, 'allowed', place, spare.id, { code: code!, name: redactText(name!), reorderLevel: reorderLevel! }));
        return { spare, replayed: false };
      });
    },
    // Receipt into stock, issue to an assigned open work order (never by its assignee) and return from an order (no more than it received).
    async moveSpare(session: string, body: Record<string, unknown>) {
      const type = body.type === 'receipt' || body.type === 'issue' || body.type === 'return' ? body.type : null;
      const op = await operation(session, 'assets.spare.' + (type ?? 'move'));
      const spare = typeof body.spare === 'string' && uuidPattern.test(body.spare) ? await store.get('assetSpares', body.spare) : null;
      await require(op, [CUSTODY], spare ? placeOf(spare) : null, typeof body.spare === 'string' ? body.spare.slice(0, 64) : undefined);
      const place = placeOf(spare!);
      const st = await gate(op, place, spare!.id);
      const requestKey = keyOf(body), quantity = qty(body.quantity);
      const supplierRef = body.supplierRef === undefined || body.supplierRef === '' ? undefined : typeof body.supplierRef === 'string' && refPattern.test(body.supplierRef.trim()) ? body.supplierRef.trim() : null;
      const order = type !== 'receipt' && typeof body.workOrder === 'string' && uuidPattern.test(body.workOrder) ? await store.get('workOrders', body.workOrder) : null;
      const invalid = !type ? 'invalid_move' : !requestKey ? 'request_key_required' : !quantity ? 'invalid_quantity' : supplierRef === null ? 'invalid_reference'
        : type !== 'receipt' && (!order || order.institution !== spare!.institution) ? 'work_order_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, spare!.id, { field: invalid });
      if (type === 'issue' && order!.assignee?.personId === op.actor.personId) return refuse(op, 'self_issue_refused', 403, place, order!.id);
      const print = fingerprint({ spare: spare!.id, type, quantity, order: order?.id ?? null, supplierRef: supplierRef ?? null });
      return guarded(op, place, spare!.id, async tx => {
        const again = await replay(tx, op, place, 'assetSpareMoves', spare!.institution, requestKey!, print, d => d.by);
        if (again) return { move: again as AssetSpareMove, replayed: true };
        const fresh = (await tx.get('assetSpares', spare!.id))!;
        let onHand = fresh.onHand;
        let w: WorkOrder | null = null;
        if (type === 'receipt') onHand += quantity!;
        else {
          w = (await tx.get('workOrders', order!.id))!;
          const used = w.spares?.find(x => x.spareId === fresh.id)?.quantity ?? 0;
          if (type === 'issue') {
            if (w.status === 'closed') throw new Refusal('work_order_closed', 409);
            if (st.sparesOnlyToAssignedOrders && w.status !== 'assigned') throw new Refusal('work_order_not_assigned', 409, { status: w.status });
            if (quantity! > onHand) throw new Refusal('insufficient_spares', 409, { onHand });
            onHand -= quantity!;
          } else {
            if (quantity! > used) throw new Refusal('return_exceeds_issued', 409, { issued: used });
            onHand += quantity!;
          }
          const spares = [...(w.spares ?? []).filter(x => x.spareId !== fresh.id), { spareId: fresh.id, code: fresh.code, quantity: used + (type === 'issue' ? quantity! : -quantity!) }];
          if (!await tx.update('workOrders', w.id, { version: w.version }, { spares, version: w.version + 1 })) throw new Retry();
        }
        if (!await tx.update('assetSpares', fresh.id, { version: fresh.version }, { onHand, version: fresh.version + 1 })) throw new Retry();
        const { number } = await numberFor(tx, fresh.institution, 'SPM');
        const move: AssetSpareMove = { id: randomUUID(), institution: fresh.institution, jurisdiction: fresh.jurisdiction, number, requestKey: requestKey!, fingerprint: print, spareId: fresh.id, code: fresh.code,
          type: type!, quantity: quantity!, ...(w ? { workOrderId: w.id, workOrderNumber: w.number } : {}), ...(supplierRef ? { supplierRef } : {}), by: op.actor.personId, at: op.at.toISOString(), ...synthetic(op) };
        if (await tx.insert('assetSpareMoves', move) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, move.id, { number, spare: fresh.id, code: fresh.code, type: type!, quantity: quantity!, onHand, workOrderNumber: w?.number ?? 'none', reorder: onHand <= fresh.reorderLevel }));
        return { move, spare: { ...fresh, onHand, version: fresh.version + 1 }, replayed: false };
      });
    },

    // ===================== M08-04: QR tags and evidence retention =====================
    async issueTag(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.tag.issue');
      const { a, place } = await loadAsset(op, body.asset, [CUSTODY]);
      const st = await gate(op, place, a.id);
      const reissue = body.reissue === true || body.reissue === 'true';
      const reason = body.reason === undefined || body.reason === '' ? '' : text(body.reason, 5, 200);
      if (reason === null || (reissue && st.tagReissueNeedsReason && !reason)) return refuse(op, 'reason_required', 400, place, a.id, facts(a));
      if (!live(a)) return refuse(op, 'asset_not_in_register', 409, place, a.id, facts(a));
      return guarded(op, place, a.id, async tx => {
        const at = op.at.toISOString(), me = op.actor.personId;
        const [current] = await tx.find('assetTags', { assetId: a.id, active: true });
        if (current && !reissue) throw new Refusal('tag_already_active', 409, { code: current.code });
        if (current && !await tx.update('assetTags', current.id, { status: 'active' }, { status: 'retired', retired: { by: me, at, reason: reason || 'Reissued' } }, ['active'])) throw new Retry();
        const tag: AssetTag = { id: randomUUID(), institution: a.institution, jurisdiction: a.jurisdiction, code: newTagCode(), assetId: a.id, assetNumber: a.number, active: true, status: 'active', issuedBy: me, issuedAt: at, ...synthetic(op) };
        if (await tx.insert('assetTags', tag) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, tag.id, { ...facts(a), tag: tag.id, reissue, retiredTag: current?.id ?? 'none', reason: reason ? redactText(reason) : 'none' }));
        return { tag, retired: current ?? null };
      });
    },
    async retireTag(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.tag.retire');
      const tag = typeof body.tag === 'string' && uuidPattern.test(body.tag) ? await store.get('assetTags', body.tag) : null;
      await require(op, [CUSTODY], tag ? placeOf(tag) : null, typeof body.tag === 'string' ? body.tag.slice(0, 64) : undefined);
      const place = placeOf(tag!);
      await gate(op, place, tag!.id);
      const reason = text(body.reason, 5, 200);
      if (!reason) return refuse(op, 'reason_required', 400, place, tag!.id);
      return guarded(op, place, tag!.id, async tx => {
        const retired = { by: op.actor.personId, at: op.at.toISOString(), reason: reason! };
        if (!await tx.update('assetTags', tag!.id, { status: 'active' }, { status: 'retired', retired }, ['active'])) throw new Refusal('tag_not_active', 409);
        await tx.append(event(op, 'allowed', place, tag!.id, { asset: tag!.assetId, assetNumber: tag!.assetNumber, reason: redactText(reason!) }));
        return { tag: { ...tag!, status: 'retired' as const, retired } };
      });
    },
    // Staff scan of a tag code. A reader of the asset's temple gets the asset; the assignee of its open order gets that order; anyone else, an
    // unknown, retired or another temple's code are all answered "tag_not_found" (the refusal is evidenced in the scanner's own temple).
    async scan(session: string, rawCode: unknown) {
      const op = await operation(session, 'assets.tag.scan');
      const code = typeof rawCode === 'string' && tagCodePattern.test(rawCode.trim().toUpperCase()) ? rawCode.trim().toUpperCase() : null;
      const [tag] = code ? await store.find('assetTags', { code }) : [];
      const a = tag && tag.status === 'active' ? await store.get('assets', tag.assetId) : null;
      if (!tag || !a || tag.status !== 'active') return refuse(op, 'tag_not_found', 404, undefined, undefined, { digest: code ? 'sha-' + createHash('sha256').update(code).digest('hex').slice(0, 12) : 'invalid' });
      const place = placeOf(a);
      if (P.read.some(p => can(op, p, place, { ...readAs(op), ...ownCase(op.actor.assignment) }))) {
        await store.record(event(op, 'allowed', place, a.id, { ...facts(a), tag: tag.id, view: 'reader' }));
        return { view: 'reader' as const, asset: { id: a.id, number: a.number, name: a.name, location: a.location, status: a.status, condition: a.condition, openWorkOrderId: a.openWorkOrderId ?? null, verificationState: verificationState(a, istDay(op.at)).state }, drawer: '/temple/assets?asset=' + a.id };
      }
      const w = a.openWorkOrderId ? await store.get('workOrders', a.openWorkOrderId) : null;
      const assignee = !!w?.assignee && w.assignee.personId === op.actor.personId && w.assignee.assignmentId === op.actor.assignment?.id
        && P.assigned.some(p => can(op, p, place, { workOrderId: w.assignee!.workOrderRef }));
      if (w && assignee) {
        await store.record(event(op, 'allowed', place, w.id, { ...facts(a), tag: tag.id, view: 'assignee', workOrder: w.id }));
        return { view: 'assignee' as const, asset: { id: a.id, number: a.number, name: a.name, location: a.location }, workOrder: { id: w.id, number: w.number, status: w.status }, drawer: '/temple/assets?workOrder=' + w.id };
      }
      return refuse(op, 'tag_not_found', 404, undefined, undefined, { digest: 'sha-' + createHash('sha256').update(code!).digest('hex').slice(0, 12) });
    },
    async tagLabel(session: string, tagId: string) {
      const op = await operation(session, 'assets.tag.label');
      const tag = uuidPattern.test(tagId) ? await store.get('assetTags', tagId) : null;
      await require(op, [CUSTODY], tag ? placeOf(tag) : null, tagId.slice(0, 64));
      await store.record(event(op, 'allowed', placeOf(tag!), tag!.id, { asset: tag!.assetId, assetNumber: tag!.assetNumber }));
      return tag!;
    },
    // Legal hold on an asset's evidence (an administrator with policy.approve): the retention sweep keeps everything while it is held.
    async setHold(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.evidence.hold');
      const { a, place } = await loadAsset(op, body.asset, [HOLD], readAs(op));
      await gate(op, place, a.id);
      const hold = body.hold === true || body.hold === 'true' ? true : body.hold === false || body.hold === 'false' ? false : null;
      const reason = text(body.reason, 5, 200);
      if (hold === null || !reason) return refuse(op, hold === null ? 'invalid_state' : 'reason_required', 400, place, a.id, facts(a));
      return guarded(op, place, a.id, async tx => {
        const fresh = (await tx.get('assets', a.id))!, at = op.at.toISOString();
        if (!!fresh.evidenceHold === hold) return { asset: fresh, replayed: true };
        const saved = hold ? await saveAsset(tx, fresh, { evidenceHold: { by: op.actor.personId, at, reason: reason! } }, 'evidence_hold_placed', op.actor.personId, at)
          : await saveAsset(tx, fresh, {}, 'evidence_hold_released', op.actor.personId, at, {}, ['evidenceHold']);
        await tx.append(event(op, 'allowed', place, a.id, { ...facts(a), hold, reason: redactText(reason!) }));
        return { asset: saved, replayed: false };
      });
    },
    // Retention sweep (MA-14): unused uploads older than the limit, and linked evidence of assets disposed or transferred longer ago than the
    // retention period (never while held). The stored copy is deleted; the record keeps its digest and is marked purged. Idempotent.
    async sweepEvidence(session: string) {
      const op = await operation(session, 'assets.evidence.sweep');
      const { temple, place } = await core.ownTemple(op, [CUSTODY]);
      const st = await gate(op, place, temple.id);
      const today = istDay(op.at), unusedBefore = new Date(op.at.getTime() - st.unlinkedEvidenceDays * 86_400_000).toISOString();
      const assets = new Map((await store.find('assets', { institution: temple.id }, 20000)).map(a => [a.id, a]));
      const candidates = (await store.find('assetEvidence', { institution: temple.id }, 50000)).filter(e => {
        if (e.status === 'unlinked') return e.uploadedAt < unusedBefore;
        const a = assets.get(e.assetId);
        return e.status === 'linked' && !!a && !live(a) && !a.evidenceHold && addDays((a.disposedAt ?? op.at.toISOString()).slice(0, 10), st.evidenceRetentionYears * 365) < today;
      });
      let purged = 0, failed = 0;
      for (const e of candidates) {
        const reason = e.status === 'unlinked' ? 'unused_upload' : 'retention_elapsed';
        if (options.images) { try { await options.images.delete(e.key); } catch { failed++; continue; } }
        const done = await guarded(op, place, e.id, async tx => {
          if (!await tx.update('assetEvidence', e.id, { status: e.status }, { status: 'purged', purgedAt: op.at.toISOString(), purgeReason: reason })) return false;
          await tx.append(event(op, 'allowed', place, e.id, { evidence: e.id, asset: e.assetId, reason, digest: e.sha256.slice(0, 16) }));
          return true;
        });
        if (done) purged++;
      }
      await store.record(event(op, 'allowed', place, temple.id, { candidates: candidates.length, purged, failed, unlinkedDays: st.unlinkedEvidenceDays, retentionYears: st.evidenceRetentionYears }));
      return { purged, failed, candidates: candidates.length };
    },
    // Ministry figures per temple (no names, no evidence): book value, pending decisions, disposals, overdue preventive work.
    async ministrySummary(templeId: string, today: string) {
      const [assets, schedules, disposals] = await Promise.all([store.find('assets', { institution: templeId }, 20000), store.find('assetSchedules', { institution: templeId, active: true }, 5000),
        store.find('assetDisposals', { institution: templeId }, 5000)]);
      return { bookValueMinor: assets.filter(live).reduce((n, a) => n + currentBook(a, today), 0), unvalued: assets.filter(a => live(a) && !a.valuation).length,
        disposed: assets.filter(a => a.status === 'disposed').length, pendingDisposals: disposals.filter(d => d.pending).length, preventiveOverdue: schedules.filter(s => s.nextDueOn < today).length };
    },
  };
}
export type AssetLifecycle = ReturnType<typeof makeAssetLifecycle>;

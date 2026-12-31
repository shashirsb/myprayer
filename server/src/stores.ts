// Procurement and stores (module 7, first slice): purchase requests for one ingredient with an independent approval, goods receipts with
// supplier lot identity (partial receipts, no cumulative over-receipt, idempotent retries), stores lots, issues to the kitchen that become
// (or add to) a kitchen stock lot carrying the same supplier lot code, and lineage in both directions:
//     purchase request → decision → goods receipt(s) → stores lot → issue(s) → kitchen lot → production batch(es)
// Every state change runs in one transaction with its evidence (allowed and refused actions go to the shared chain and through the outbox to
// the reporting mart). Quantities reconcile per supplier lot:
//     accepted (sum of receipts) = on hand in stores + issued;  issued = received by the kitchen lot = kitchen remaining + used by batches + discarded.
// Tendering, prices, supplier payments and accounting postings are outside this slice (src/stores-policy.ts PS-5).
import { assertNotUnderStocktake } from './stores-hold.ts';
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { EvidenceEvent } from './evidence.ts';
import { Refusal, Retry, addDays, hospitalityCore, keyPattern, refPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import type { GoodsKind, GoodsReceipt, GoodsUnit, HospitalityStore, HospitalityTx, Ingredient, ProductionBatch, PurchaseRequest, StockLot, StoreIssue, StoresLot } from './hospitality-store.ts';
import { goodsKinds, goodsUnits } from './hospitality-store.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, ownCase } from './roles.ts';
import { istDay } from './settlement.ts';
import { storesPending, storesPolicy } from './stores-policy.ts';
import { moduleKey } from './hospitality-store.ts';

export type StoresOptions = HospitalityOptions & { evidenceLog?: { all(): Promise<EvidenceEvent[]> } };
const lotPattern = /^[A-Za-z0-9][A-Za-z0-9/._-]{1,31}$/;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const sum = <T>(list: T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0);
const qty = (value: unknown, min: number) => { const n = Number(value); return value !== '' && value !== null && value !== undefined && Number.isInteger(n) && n >= min && n <= storesPolicy.maxQuantity ? n : null; };

// M07-02: stock of a lot by store location (everything at 'main' until stock first moves elsewhere).
export const mainLocation = 'main';
// GK-1: other goods (not kitchen ingredients). The kind and unit come from fixed lists; the item is free text. Lots of the same item, unit and kind
// share one key so a second delivery of "LED bulb 9W" with the same batch code adds to the same stores lot.
export const isGoodsKind = (v: unknown): v is GoodsKind => typeof v === 'string' && Object.hasOwn(goodsKinds, v);
export const isGoodsUnit = (v: unknown): v is GoodsUnit => typeof v === 'string' && (goodsUnits as readonly string[]).includes(v);
export const goodsKey = (kind: GoodsKind, name: string, unit: GoodsUnit) => `goods:${kind}:${name.trim().toLowerCase().replace(/\s+/g, ' ')}|${unit}`;
// PS-6, for every stores action (src/stores-ops.ts uses the same gate): whether other goods are open, and the gate itself.
export const goodsOpen = async (reader: { get: HospitalityTx['get'] }, institution: string, allow: string[] = []) => {
  for (const m of ['prasada', 'procurement'] as const) { const st = (await reader.get('modules', moduleKey(institution, m)))?.state ?? 'not_requested'; if (st === 'active' || allow.includes(st)) return true; }
  return false;
};
export const storesGate = (activeIn: (tx: HospitalityTx, institution: string, module: 'prasada', allow?: ('suspended')[]) => Promise<void>) =>
  async (tx: HospitalityTx, institution: string, goods: boolean, allow: ('suspended')[] = []) => {
    if (!goods) return activeIn(tx, institution, 'prasada', allow);
    if (!await goodsOpen(tx, institution, allow)) throw new Refusal('stores_module_not_active', 409, { needs: 'prasada or procurement' });
  };
export const balancesOf = (lot: Pick<StoresLot, 'locations' | 'onHand' | 'inTransitQty'>): Record<string, number> => lot.locations ?? { [mainLocation]: lot.onHand - (lot.inTransitQty ?? 0) };
// Quantity reconciliation of one supplier lot across stores, the kitchen lot it fed and the batches that consumed it.
export function reconcileLot(lot: StoresLot, kitchenLot: StockLot | null, batches: ProductionBatch[]) {
  const receiptsAccepted = sum(lot.receipts, r => r.quantity), issuesSum = sum(lot.issues, i => i.quantity);
  const kitchenReceived = kitchenLot?.receivedQty ?? 0, kitchenRemaining = kitchenLot?.remaining ?? 0;
  const usedInKitchen = kitchenLot ? sum(kitchenLot.usage, u => u.quantity) : 0, discarded = kitchenLot?.discarded?.quantity ?? 0;
  const batchConsumption = kitchenLot ? sum(batches.flatMap(b => b.lotsUsed.filter(l => l.lotId === kitchenLot.id)), l => l.quantity) : 0;
  const checks = {
    acceptedEqualsReceipts: lot.acceptedQty === receiptsAccepted,
    // M07-02: accepted plus count adjustments = on hand + issued + returned to the supplier; on hand = stock at the locations + in transit.
    // Batch 8 (M11-03): seva materials issued to rituals count separately (they never reach the kitchen lot).
    acceptedEqualsOnHandPlusIssued: lot.acceptedQty + (lot.countAdjustedQty ?? 0) === lot.onHand + lot.issuedQty + (lot.ritualIssuedQty ?? 0) + (lot.returnedQty ?? 0) + (lot.disposedQty ?? 0),
    ritualIssuedEqualsRecords: (lot.ritualIssuedQty ?? 0) === sum(lot.ritualIssues ?? [], i => i.quantity),
    onHandEqualsLocations: lot.onHand === sum(Object.values(balancesOf(lot)), x => x) + (lot.inTransitQty ?? 0),
    issuedEqualsIssueRecords: lot.issuedQty === issuesSum,
    // GK-1: other goods are handed out, never sent to a kitchen lot, so the kitchen side is empty and nothing reaches it.
    issuedEqualsKitchenReceived: lot.goods ? kitchenReceived === 0 : lot.issuedQty === kitchenReceived,
    kitchenBalances: kitchenReceived === kitchenRemaining + usedInKitchen + discarded,
    kitchenUsageEqualsBatchConsumption: usedInKitchen === batchConsumption,
  };
  return { supplierLot: lot.supplierLot, unit: lot.unit, accepted: lot.acceptedQty, countAdjustment: lot.countAdjustedQty ?? 0, ritualIssued: lot.ritualIssuedQty ?? 0, returned: lot.returnedQty ?? 0, onHand: lot.onHand, issued: lot.issuedQty, kitchenReceived, kitchenRemaining,
    usedInKitchen, discarded, batchConsumption, checks, ok: Object.values(checks).every(Boolean) };
}

export function makeStores(store: HospitalityStore, access: FundAccess, options: StoresOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, activeIn, decide, readAs, reasonFor } = core;
  const P = storesPolicy.permissions;
  const policy = { version: storesPolicy.version, source: storesPolicy.source };

  // Temple-side read of the actor's own temple (approval powers read as "could decide someone else's request"; an auditor's case binding applies).
  async function readOwn(op: Operation) {
    const institution = op.actor.assignment?.institution;
    const temple = institution && assignmentWorkspace(op.actor.assignment!.role) === 'temple' ? await options.registry.temple(institution) : null;
    if (!temple) return refuse(op, op.actor.assignment ? reasonFor(op, P.read) : 'assignment_required', 403);
    const place = { id: temple.id, jurisdiction: temple.jurisdiction };
    const extra = { ...readAs(op), ...ownCase(op.actor.assignment) };
    if (!P.read.some(p => can(op, p, place, extra))) return refuse(op, reasonFor(op, P.read, place), 403, place, temple.id);
    return { temple, place };
  }
  // Ministry read scope: the assignment's state and (when set) jurisdiction, for holders of an oversight permission.
  const ministryScope = (op: Operation): RegistryScope | null => {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => P.ministry.includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  };
  const inScope = (t: TempleRecord, s: RegistryScope) => t.stateScope === s.stateScope && (!s.jurisdiction || s.jurisdiction === t.jurisdiction);
  async function ministryTemples(op: Operation) {
    const scope = ministryScope(op);
    if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
    return { scope, temples: (await options.registry.list(scope)).filter(t => inScope(t, scope)) };
  }
  async function recordIn<K extends 'purchaseRequests' | 'storesLots'>(op: Operation, kind: K, id: unknown, permissions: string[], extra?: Record<string, unknown>) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null;
    await require(op, permissions, doc ? placeOf(doc) : null, typeof id === 'string' ? id.slice(0, 64) : undefined, extra);
    return { doc: doc!, place: placeOf(doc!) };
  }
  const numberFor = async (tx: { nextNumber(i: string, s: string): Promise<number> }, institution: string, series: 'PR' | 'GRN' | 'ISS') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'STORES-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };

  // GK-1: kitchen ingredients run under the prasada module (PS-6, unchanged). Other goods need the stores to be open: the prasada module or the
  // procurement module active (receipts also while suspended, like the kitchen path).
  const gateFor = storesGate(activeIn);

  // Everything the stores page shows for one temple (records of that temple only).
  async function templeData(institution: string) {
    const [ingredients, requests, receipts, lots, issues, kitchenLots, batches] = await Promise.all([store.find('ingredients', { institution }, 1000),
      store.find('purchaseRequests', { institution }, 5000), store.find('goodsReceipts', { institution }, 10000), store.find('storesLots', { institution }, 5000),
      store.find('storeIssues', { institution }, 10000), store.find('lots', { institution }, 10000), store.find('batches', { institution }, 20000)]);
    // M07-02: QC results, returns, transfers and counts (src/stores-ops.ts).
    const movements = (await store.find('storeMovements', { institution }, 10000)).sort((a, b) => b.at.localeCompare(a.at));
    const recon = lots.map(l => ({ lot: l, ...reconcileLot(l, kitchenLots.find(k => k.id === l.kitchenLotId) ?? null, batches) }));
    return { ingredients, requests, receipts, lots, issues, kitchenLots, batches, recon, movements };
  }

  // Lineage graph over one temple's records. Upstream walks from consumption back to the request; downstream walks from the request forward.
  function lineageOf(d: Awaited<ReturnType<typeof templeData>>, root: { kind: string; id: string }) {
    const req = new Set<string>(), rec = new Set<string>(), sl = new Set<string>(), iss = new Set<string>(), kl = new Set<string>(), bt = new Set<string>();
    const byId = <T extends { id: string }>(list: T[], id: string) => list.find(x => x.id === id);
    const down = (kind: string, id: string) => {
      if (kind === 'request') { req.add(id); for (const r of d.receipts.filter(x => x.requestId === id)) down('receipt', r.id); }
      if (kind === 'receipt') { rec.add(id); const r = byId(d.receipts, id); if (r?.storesLotId) down('storesLot', r.storesLotId); }
      if (kind === 'storesLot') { sl.add(id); for (const i of d.issues.filter(x => x.storesLotId === id)) down('issue', i.id); }
      if (kind === 'issue') { iss.add(id); const i = byId(d.issues, id); if (i?.kitchenLotId) down('kitchenLot', i.kitchenLotId); }
      if (kind === 'kitchenLot') { kl.add(id); const k = byId(d.kitchenLots, id); for (const u of k?.usage ?? []) bt.add(u.batchId); }
      if (kind === 'batch') bt.add(id);
    };
    const up = (kind: string, id: string) => {
      if (kind === 'batch') { bt.add(id); for (const l of byId(d.batches, id)?.lotsUsed ?? []) up('kitchenLot', l.lotId); }
      if (kind === 'kitchenLot') { kl.add(id); const k = byId(d.kitchenLots, id); for (const i of k?.source?.issues ?? []) iss.add(i.issueId); if (k?.source) up('storesLot', k.source.storesLotId); }
      if (kind === 'issue') { iss.add(id); const i = byId(d.issues, id); if (i) up('storesLot', i.storesLotId); }
      if (kind === 'storesLot') { sl.add(id); for (const r of byId(d.lots, id)?.receipts ?? []) up('receipt', r.receiptId); }
      if (kind === 'receipt') { rec.add(id); const r = byId(d.receipts, id); if (r) up('request', r.requestId); }
      if (kind === 'request') req.add(id);
    };
    up(root.kind, root.id); down(root.kind, root.id);
    const kitchenLots = d.kitchenLots.filter(k => kl.has(k.id));
    const batches = d.batches.filter(b => bt.has(b.id)).map(b => ({ batch: b, fromTheseLots: sum(b.lotsUsed.filter(l => kl.has(l.lotId)), l => l.quantity),
      otherLots: b.lotsUsed.filter(l => !kl.has(l.lotId)).map(l => l.lotCode), offering: '', serviceDate: '' }));
    return {
      requests: d.requests.filter(r => req.has(r.id)), receipts: d.receipts.filter(r => rec.has(r.id)), storesLots: d.recon.filter(r => sl.has(r.lot.id)),
      issues: d.issues.filter(i => iss.has(i.id)), kitchenLots, batches,
      ids: new Set([...req, ...rec, ...sl, ...iss, ...kl, ...bt]),
    };
  }
  // Find a record by its number, supplier lot code or kitchen batch code within one temple.
  function findRoot(d: Awaited<ReturnType<typeof templeData>>, ref: string): { kind: string; id: string; label: string } | null {
    const r = d.requests.find(x => x.number === ref) ?? d.requests.find(x => x.id === ref);
    if (r) return { kind: 'request', id: r.id, label: r.number };
    const g = d.receipts.find(x => x.number === ref);
    if (g) return { kind: 'receipt', id: g.id, label: g.number };
    const i = d.issues.find(x => x.number === ref);
    if (i) return { kind: 'issue', id: i.id, label: i.number };
    const l = d.lots.find(x => x.supplierLot === ref) ?? d.lots.find(x => x.id === ref);
    if (l) return { kind: 'storesLot', id: l.id, label: l.supplierLot };
    const b = d.batches.find(x => x.batchCode === ref) ?? d.batches.find(x => x.id === ref);
    if (b) return { kind: 'batch', id: b.id, label: b.batchCode };
    const k = d.kitchenLots.find(x => x.source && x.lotCode === ref);
    if (k) return { kind: 'kitchenLot', id: k.id, label: k.lotCode };
    return null;
  }
  async function lineageFor(op: Operation, temple: TempleRecord, place: Place, ref: string) {
    const d = await templeData(temple.id);
    const root = findRoot(d, ref) ?? (/^(PR|GRN|ISS)\/\d+$/.test(ref) ? findRoot(d, temple.registryCode + '/' + ref) : undefined);
    if (!root) return refuse(op, 'not_found', 404, place, undefined, { refDigest: fingerprint({ ref }).slice(0, 16) });
    const graph = lineageOf(d, root);
    // Evidence for every record in the lineage, allowed and refused, from the shared chain (this temple's events only).
    const events = options.evidenceLog ? (await options.evidenceLog.all()).filter(e => e.institution === temple.id && e.record && graph.ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} })) : null;
    await store.record(event(op, 'allowed', place, root.id, { ref: root.label, rootKind: root.kind, requests: graph.requests.length, batches: graph.batches.length }));
    const { ids, ...rest } = graph;
    const plans = await Promise.all(rest.batches.map(b => store.get('plans', b.batch.planId)));
    rest.batches = rest.batches.map((b, i) => ({ ...b, offering: plans[i]?.offeringName ?? '', serviceDate: plans[i]?.date ?? '' }));
    return { temple: { id: temple.id, name: temple.name, registryCode: temple.registryCode }, root, ...rest, events,
      reconciled: rest.storesLots.every(l => l.ok) && rest.requests.every(r => r.acceptedQty === sum(d.receipts.filter(g => g.requestId === r.id), g => g.acceptedQty)) };
  }

  // GK-1: a purchase request for other goods (any kind but kitchen ingredients). Same approval, receipt and numbering as the kitchen path.
  const departments = ['kitchen', 'housekeeping', 'accommodation', 'maintenance', 'pooja', 'office', 'other'];
  const departmentOf = (b: Record<string, unknown>, fallback: string) => typeof b.department === 'string' && departments.includes(b.department) ? b.department : fallback;
  async function createGoodsRequest(op: Operation, temple: TempleRecord, place: Place, body: Record<string, unknown>, kind: unknown) {
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    const item = text(body.item, 2, 80), unit = isGoodsUnit(body.unit) ? body.unit : null;
    const quantity = qty(body.quantity, 1), purpose = text(body.purpose, 5, 200);
    const today = istDay(op.at);
    const requiredBy = validDay(body.requiredBy) ? body.requiredBy : null;
    const invalid = !requestKey ? 'request_key_required' : !isGoodsKind(kind) ? 'invalid_kind' : !item ? 'item_required' : !unit ? 'invalid_unit'
      : !quantity ? 'invalid_quantity' : !purpose ? 'purpose_required' : !requiredBy || requiredBy < today ? 'invalid_required_date'
      : requiredBy > addDays(today, storesPolicy.maxLeadDays) ? 'required_date_too_far' : null;
    if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
    const goods = { kind: kind as GoodsKind };
    const print = fingerprint({ goods: goods.kind, item, unit, quantity, purpose, requiredBy });
    return guarded(op, place, requestKey!, async tx => {
      await gateFor(tx, temple.id, true);
      const [existing] = await tx.find('purchaseRequests', { institution: temple.id, requestKey });
      if (existing) {
        if (existing.fingerprint !== print || existing.requestedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
        await tx.append(event(op, 'allowed', place, existing.id, { number: existing.number, replayed: true }));
        return { request: existing, replayed: true };
      }
      const at = tx.now().toISOString();
      const { seq, number } = await numberFor(tx, temple.id, 'PR');
      const request: PurchaseRequest = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print,
        ingredientId: goodsKey(goods.kind, item!, unit!), ingredientName: item!, unit: unit!, goods, quantity: quantity!, purpose: purpose!, requiredBy: requiredBy!, status: 'pending',
        department: departmentOf(body, 'other'), requestedBy: op.actor.personId, requestedAt: at, receivedQty: 0, acceptedQty: 0, rejectedQty: 0, receiptIds: [], version: 1,
        history: [{ at, by: op.actor.personId, action: 'requested', detail: { quantity: quantity!, requiredBy: requiredBy! } }], policy, ...synthetic(op) };
      if (await tx.insert('purchaseRequests', request) === 'duplicate') throw new Retry();
      await tx.append(event(op, 'allowed', place, request.id, { number, goodsKind: goods.kind, item: redactText(item!), quantity: request.quantity, unit: request.unit, requiredBy: request.requiredBy,
        purpose: redactText(request.purpose) }));
      return { request, replayed: false };
    });
  }

  return {
    policy: storesPolicy, pending: storesPending,
    // ---- Temple page ----
    async overview(session: string) {
      const op = await operation(session, 'stores.overview.read');
      const { temple, place } = await readOwn(op);
      const d = await templeData(temple.id);
      await store.record(event(op, 'allowed', place, temple.id, { requests: d.requests.length, lots: d.lots.length }));
      const extra = { initiatorPersonId: 'read-only:' + op.actor.personId, amountMinor: 0 };
      return { temple, today: istDay(op.at), personId: op.actor.personId, ...d, ingredients: d.ingredients.filter(i => i.status === 'active'),
        requests: d.requests.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)), issues: d.issues.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
        can: { credit: can(op, 'contract.invoice.record', place, extra) || can(op, P.approve, place, extra), raise: can(op, P.raise, place), approve: can(op, P.approve, place, extra), receive: can(op, P.receive, place), issue: can(op, P.issue, place),
          qc: can(op, 'meal.hygiene.record', place), acknowledge: can(op, 'meal.stock.record', place),
          verify: can(op, 'meal.stock.record', place) || can(op, 'slot.configure', place) || can(op, P.approve, place, extra) },
        // M07-02 exceptions: issues not yet acknowledged by the kitchen or acknowledged short, counts awaiting approval, transfers in transit, lots on QC hold or failed.
        openStocktakes: (await store.find('stocktakes', { institution: temple.id }, 50)).filter(x => x.status === 'counting' || x.status === 'submitted').map(x => ({ id: x.id, number: x.number, status: x.status, location: x.location, openedBy: x.openedBy })),
        exceptions: { unacknowledged: d.issues.filter(i => !i.ack && i.destination !== 'handout').length, short: d.issues.filter(i => i.ack && !i.ack.matches).length,
          countsPending: d.movements.filter(m => m.status === 'pending_approval').length, inTransit: d.movements.filter(m => m.status === 'in_transit').length,
          qcBlocked: d.lots.filter(l => l.qc?.status === 'held' || l.qc?.status === 'failed').length },
        moduleState: (await core.moduleOf(temple.id, 'prasada')).state, goodsOpen: await goodsOpen(store, temple.id), goodsKinds, goodsUnits, pending: storesPending };
    },
    async request(session: string, id: string) {
      const v = await this.overview(session);
      const r = v.requests.find(x => x.id === id);
      return r ? { v, request: r, receipts: v.receipts.filter(g => g.requestId === r.id) } : null;
    },

    // ---- 1. Purchase request (kitchen lead or executive officer), idempotent by request key. ----
    async createRequest(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.request.create');
      const { temple, place } = await core.ownTemple(op, [P.raise]);
      // GK-1: 'kitchen' (or no kind: older clients) keeps the ingredient flow; any other kind names the item and its unit.
      const kindRaw = body.kind === undefined || body.kind === '' || body.kind === 'kitchen' ? 'kitchen' : body.kind;
      if (kindRaw !== 'kitchen') return createGoodsRequest(op, temple, place, body, kindRaw);
      const ingredient = typeof body.ingredient === 'string' && uuidPattern.test(body.ingredient) ? await store.get('ingredients', body.ingredient) : null;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const quantity = qty(body.quantity, 1), purpose = text(body.purpose, 5, 200);
      const today = istDay(op.at);
      const requiredBy = validDay(body.requiredBy) ? body.requiredBy : null;
      const invalid = !requestKey ? 'request_key_required' : !ingredient || ingredient.institution !== temple.id || ingredient.status !== 'active' ? 'ingredient_not_found'
        : !quantity ? 'invalid_quantity' : !purpose ? 'purpose_required' : !requiredBy || requiredBy < today ? 'invalid_required_date'
        : requiredBy > addDays(today, storesPolicy.maxLeadDays) ? 'required_date_too_far' : null;
      if (invalid) return refuse(op, invalid, invalid === 'ingredient_not_found' ? 404 : 400, place, undefined, { field: invalid });
      const print = fingerprint({ ingredient: ingredient!.id, quantity, purpose, requiredBy });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'prasada');
        const [existing] = await tx.find('purchaseRequests', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.requestedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { number: existing.number, replayed: true }));
          return { request: existing, replayed: true };
        }
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'PR');
        const request: PurchaseRequest = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print,
          ingredientId: ingredient!.id, ingredientName: ingredient!.name, unit: ingredient!.unit, quantity: quantity!, purpose: purpose!, requiredBy: requiredBy!, status: 'pending',
          department: departmentOf(body, 'kitchen'), requestedBy: op.actor.personId, requestedAt: at, receivedQty: 0, acceptedQty: 0, rejectedQty: 0, receiptIds: [], version: 1,
          history: [{ at, by: op.actor.personId, action: 'requested', detail: { quantity: quantity!, requiredBy: requiredBy! } }], policy, ...synthetic(op) };
        if (await tx.insert('purchaseRequests', request) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, request.id, { number, ingredient: request.ingredientId, quantity: request.quantity, unit: request.unit, requiredBy: request.requiredBy,
          purpose: redactText(request.purpose) }));
        return { request, replayed: false };
      });
    },

    // ---- Decision by a different person holding purchase.request.approve with a current authority instrument. ----
    async decideRequest(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.request.decide');
      const request = typeof body.request === 'string' && uuidPattern.test(body.request) ? await store.get('purchaseRequests', body.request) : null;
      const place = request ? placeOf(request) : null;
      const extra = { initiatorPersonId: request?.requestedBy, amountMinor: 0 };
      if (request && request.requestedBy === op.actor.personId && can(op, P.approve, place!, { ...extra, initiatorPersonId: request.requestedBy + ':other' })) {
        return refuse(op, 'self_review_refused', 403, place!, request.id, { number: request.number });
      }
      await require(op, [P.approve], place, request?.id ?? (typeof body.request === 'string' ? body.request.slice(0, 64) : undefined), extra);
      const authority = decide(op, P.approve, place!, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_decision', 400, place!, request!.id);
      return guarded(op, place!, request!.id, async tx => {
        await gateFor(tx, request!.institution, !!request!.goods);
        const fresh = (await tx.get('purchaseRequests', request!.id))!;
        if (fresh.status !== 'pending') throw new Refusal('request_already_decided', 409, { status: fresh.status });
        const at = tx.now().toISOString();
        const outcome = decision === 'approve' ? 'approved' as const : 'rejected' as const;
        const set = { status: outcome, decision: { outcome, by: op.actor.personId, at, reason: reason!, authorityReference: authority?.authorityReference ?? '' }, version: fresh.version + 1,
          history: [...fresh.history, { at, by: op.actor.personId, action: outcome, detail: { reason: reason! } }] };
        if (!await tx.update('purchaseRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place!, fresh.id, { number: fresh.number, decision: outcome, requestedBy: fresh.requestedBy, quantity: fresh.quantity,
          authorityReference: redactText(set.decision.authorityReference), decisionReason: redactText(reason!) }), action: 'stores.request.' + decision });
        return { ...fresh, ...set };
      });
    },

    // ---- 2. Goods receipt against an approved request (storekeeper), idempotent by request key. ----
    async receive(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.receipt.record');
      const { doc: request, place } = await recordIn(op, 'purchaseRequests', body.request, [P.receive]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const supplier = text(body.supplier, 2, 80);
      const supplierRef = typeof body.supplierRef === 'string' && refPattern.test(body.supplierRef.trim()) ? body.supplierRef.trim() : null;
      // GK-1: other goods often carry no batch number; when left empty the bill or challan number stands in for it.
      // Other goods: spaces and other characters in a typed batch become '-' (a box label like "LOT 2 10" is not refused).
      const lotTyped = typeof body.supplierLot === 'string' ? body.supplierLot.trim() : '';
      const lotRaw = request.goods && lotTyped ? lotTyped.replace(/[^A-Za-z0-9/._-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 32) : lotTyped;
      const supplierLot = lotPattern.test(lotRaw) ? lotRaw : request.goods && !lotRaw && supplierRef && lotPattern.test(supplierRef.replace(/[^A-Za-z0-9/._-]/g, '-').slice(0, 32))
        ? supplierRef.replace(/[^A-Za-z0-9/._-]/g, '-').slice(0, 32) : null;
      const received = qty(body.receivedQty, 1), accepted = qty(body.acceptedQty ?? 0, 0), rejected = qty(body.rejectedQty ?? 0, 0);
      const rejectionReason = rejected ? text(body.rejectionReason, 5, 200) : null;
      const rawExpiry = body.expiresOn === '' || body.expiresOn === undefined || body.expiresOn === null ? undefined : body.expiresOn;
      const expiresOn = rawExpiry === undefined ? undefined : validDay(rawExpiry) ? rawExpiry : null;
      const today = istDay(op.at);
      const invalid = !requestKey ? 'request_key_required' : !supplier ? 'supplier_required' : !supplierRef ? 'supplier_reference_required' : !supplierLot ? 'invalid_supplier_lot'
        : received === null || accepted === null || rejected === null ? 'invalid_quantity' : accepted + rejected !== received ? 'quantities_do_not_add_up'
        : rejected && !rejectionReason ? 'rejection_reason_required' : expiresOn === null ? 'invalid_expiry' : storesPolicy.expiryRequired && !expiresOn ? 'expiry_required'
        : expiresOn && expiresOn < today ? 'lot_already_expired' : null;
      if (invalid) return refuse(op, invalid, 400, place, request.id, { field: invalid });
      const replacementOfId = typeof body.replacementOf === 'string' && uuidPattern.test(body.replacementOf) ? body.replacementOf : null;
      const print = fingerprint({ request: request.id, supplier, supplierRef, supplierLot, received, accepted, rejected, rejectionReason, expiresOn: expiresOn ?? null, ...(replacementOfId ? { replacementOf: replacementOfId } : {}) });
      return guarded(op, place, request.id, async tx => {
        await gateFor(tx, request.institution, !!request.goods, ['suspended']);
        const [existing] = await tx.find('goodsReceipts', { institution: request.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.receivedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, request.id, { number: existing.number, replayed: true, receipt: existing.id }));
          return { receipt: existing, replayed: true };
        }
        const fresh = (await tx.get('purchaseRequests', request.id))!;
        // Phase 7 round 2: a replacement delivery names the supplier return, or the rejected part of an earlier delivery, that it replaces. It is net-neutral for the request (the approved quantity is not
        // used up twice), must be the same item, no more than what went back, and replaces each source once.
        let replacementOf: GoodsReceipt['replacementOf'];
        if (replacementOfId) {
          const returned = await tx.get('storeMovements', replacementOfId), earlier = returned ? undefined : await tx.get('goodsReceipts', replacementOfId);
          const lotOfReturn = returned?.type === 'return' ? await tx.get('storesLots', returned.storesLotId) : undefined;
          const source = returned?.type === 'return' && returned.institution === request.institution ? { id: returned.id, number: returned.number, quantity: returned.quantity, ingredientId: lotOfReturn?.ingredientId }
            : earlier && earlier.institution === request.institution && earlier.rejectedQty > 0 ? { id: earlier.id, number: earlier.number, quantity: earlier.rejectedQty, ingredientId: earlier.ingredientId } : undefined;
          if (!source) throw new Refusal('replacement_not_a_return', 409);
          if (source.ingredientId !== request.ingredientId) throw new Refusal('replacement_wrong_item', 409);
          if ((await tx.find('goodsReceipts', { institution: request.institution })).some(g => g.replacementOf?.movementId === source.id)) throw new Refusal('already_replaced', 409);
          if (received! > source.quantity) throw new Refusal('replacement_above_source', 409, { sourceQuantity: source.quantity });
          replacementOf = { movementId: source.id, number: source.number };
        } else {
          if (fresh.status === 'received') throw new Refusal('request_fully_received', 409, { approved: fresh.quantity, received: fresh.receivedQty, accepted: fresh.acceptedQty });
          if (fresh.status !== 'approved' && fresh.status !== 'partially_received') throw new Refusal('request_not_approved', 409, { status: fresh.status });
          // PS-2: the cumulative RECEIVED quantity (accepted + rejected, over every receipt) never exceeds the approved quantity. Checked on the
          // request as read in this transaction and written at that version, so two receipts racing for the remainder cannot both pass.
          if (fresh.receivedQty + received! > fresh.quantity) throw new Refusal('over_receipt', 409, { approved: fresh.quantity, alreadyReceived: fresh.receivedQty, receiving: received! });
        }
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, request.institution, 'GRN');
        const receiptId = randomUUID();
        // Phase 7: independent verification of this delivery (only once the temple has activated Procurement and Stores).
        const storesOn = ((await tx.get('modules', moduleKey(request.institution, 'procurement')))?.state ?? 'not_requested') === 'active';
        const holdForVerification = storesOn && accepted! > 0 && (!request.goods || !!expiresOn || rejected! > 0);
        let storesLotId: string | undefined;
        if (accepted) {
          const [lot] = await tx.find('storesLots', { institution: request.institution, ingredientId: request.ingredientId, supplierLot });
          const entry = { receiptId, number, requestId: fresh.id, requestNumber: fresh.number, supplierRef: supplierRef!, quantity: accepted!, at };
          if (lot) {
            await assertNotUnderStocktake(tx, lot.institution, lot.id);
            if (lot.supplier.toLowerCase() !== supplier!.toLowerCase()) throw new Refusal('lot_supplier_mismatch', 409, { supplierLot: supplierLot! });
            if ((lot.expiresOn ?? null) !== (expiresOn ?? null)) throw new Refusal('lot_expiry_mismatch', 409, { supplierLot: supplierLot!, expiresOn: lot.expiresOn ?? 'none' });
            if (!await tx.update('storesLots', lot.id, { version: lot.version }, { acceptedQty: lot.acceptedQty + accepted!, onHand: lot.onHand + accepted!, status: 'available',
              receipts: [...lot.receipts, entry], version: lot.version + 1, ...(holdForVerification ? { unverifiedQty: (lot.unverifiedQty ?? 0) + accepted! } : {}),
              // M07-02: deliveries arrive at the main store.
              ...(lot.locations ? { locations: { ...lot.locations, [mainLocation]: (lot.locations[mainLocation] ?? 0) + accepted! } } : {}) })) throw new Retry();
            storesLotId = lot.id;
          } else {
            const created: StoresLot = { id: randomUUID(), institution: request.institution, jurisdiction: request.jurisdiction, ingredientId: request.ingredientId,
              ingredientName: request.ingredientName, unit: request.unit, supplierLot: supplierLot!, supplier: supplier!, ...(request.goods ? { goods: request.goods } : {}), ...(expiresOn ? { expiresOn } : {}), acceptedQty: accepted!, issuedQty: 0,
              onHand: accepted!, status: 'available', receipts: [entry], issues: [], version: 1, createdAt: at, ...(holdForVerification ? { unverifiedQty: accepted! } : {}), ...synthetic(op) };
            if (await tx.insert('storesLots', created) === 'duplicate') throw new Retry();
            storesLotId = created.id;
          }
        }
        const acceptedQty = fresh.acceptedQty + (replacementOf ? 0 : accepted!), receivedQty = fresh.receivedQty + (replacementOf ? 0 : received!);
        const set = { receivedQty, acceptedQty, rejectedQty: fresh.rejectedQty + (replacementOf ? 0 : rejected!), receiptIds: [...fresh.receiptIds, receiptId],
          status: replacementOf ? fresh.status : receivedQty === fresh.quantity ? 'received' as const : 'partially_received' as const, version: fresh.version + 1,
          history: [...fresh.history, { at, by: op.actor.personId, action: 'goods_received', detail: { receipt: number, received: received!, accepted: accepted!, rejected: rejected! } }] };
        if (!await tx.update('purchaseRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
        const receipt: GoodsReceipt = { id: receiptId, institution: request.institution, jurisdiction: request.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print,
          requestId: fresh.id, requestNumber: fresh.number, ingredientId: fresh.ingredientId, ingredientName: fresh.ingredientName, unit: fresh.unit, supplier: supplier!, supplierRef: supplierRef!,
          supplierLot: supplierLot!, ...(fresh.goods ? { goods: fresh.goods } : {}), ...(expiresOn ? { expiresOn } : {}), receivedQty: received!, acceptedQty: accepted!, rejectedQty: rejected!, ...(rejectionReason ? { rejectionReason } : {}),
          ...(storesLotId ? { storesLotId } : {}), receivedBy: op.actor.personId, receivedAt: at, ...(replacementOf ? { replacementOf } : {}), ...(holdForVerification ? { verification: { status: 'pending' as const } } : {}), ...synthetic(op) };
        if (await tx.insert('goodsReceipts', receipt) === 'duplicate') throw new Retry();
        if (replacementOf && (await tx.get('storeMovements', replacementOf.movementId)) && !await tx.update('storeMovements', replacementOf.movementId, {}, { replacedBy: { receiptId: receipt.id, number, at } })) throw new Retry();
        await tx.append(event(op, 'allowed', place, receipt.id, { number, request: fresh.id, requestNumber: fresh.number, supplierLot: supplierLot!, supplierRef: redactText(supplierRef!),
          supplier: redactText(supplier!), received: received!, accepted: accepted!, rejected: rejected!, expiresOn: expiresOn ?? 'none', storesLot: storesLotId ?? 'none',
          requestReceived: receivedQty, requestAccepted: acceptedQty, requestQuantity: fresh.quantity }));
        return { receipt, request: { ...fresh, ...set }, replayed: false };
      });
    },

    // ---- 3. Issue accepted stock to the kitchen (storekeeper), idempotent by request key; never more than on hand. ----
    async issue(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.issue.record');
      const { doc: lot, place } = await recordIn(op, 'storesLots', body.storesLot, [P.issue]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const quantity = qty(body.quantity, 1);
      // M07-02: the store location issued from (default: the main store).
      const location = body.location === undefined || body.location === '' ? mainLocation : typeof body.location === 'string' && /^[a-z0-9][a-z0-9-]{1,23}$/.test(body.location) ? body.location : null;
      // GK-1: other goods are handed out to a person or place (free text); kitchen ingredients go to the kitchen lot as before.
      const handedTo = lot.goods ? text(body.handedTo, 3, 120) : null;
      // Phase 7: an issue may fulfil one line of a kitchen material request (src/stores-ledger.ts); it then draws on that line's reservation.
      const mrId = typeof body.materialRequest === 'string' && uuidPattern.test(body.materialRequest) ? body.materialRequest : null, mrLine = Number(body.line);
      const invalid = !requestKey ? 'request_key_required' : !quantity ? 'invalid_quantity' : !location ? 'invalid_location' : lot.goods && !handedTo ? 'handed_to_required'
        : body.materialRequest !== undefined && body.materialRequest !== '' && (!mrId || !Number.isInteger(mrLine) || mrLine < 1) ? 'invalid_material_request' : null;
      if (invalid) return refuse(op, invalid, 400, place, lot.id, { field: invalid });
      const print = fingerprint({ storesLot: lot.id, quantity, destination: lot.goods ? 'handout' : 'kitchen', ...(handedTo ? { handedTo } : {}), ...(location !== mainLocation ? { location } : {}), ...(mrId ? { mrId, mrLine } : {}) });
      return guarded(op, place, lot.id, async tx => {
        await gateFor(tx, lot.institution, !!lot.goods);
        const [existing] = await tx.find('storeIssues', { institution: lot.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.issuedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, lot.id, { number: existing.number, replayed: true, issue: existing.id }));
          return { issue: existing, replayed: true };
        }
        const now = tx.now(), at = now.toISOString(), today = istDay(now);
        const fresh = (await tx.get('storesLots', lot.id))!;
        await assertNotUnderStocktake(tx, fresh.institution, fresh.id);
        if (fresh.expiresOn && fresh.expiresOn < today) throw new Refusal('stores_lot_expired', 409, { expiresOn: fresh.expiresOn });
        // M07-02: a lot held or failed at quality check is not issued; the location must hold the quantity.
        if (fresh.qc?.status === 'held' || fresh.qc?.status === 'failed') throw new Refusal(fresh.qc.status === 'held' ? 'stores_lot_qc_hold' : 'stores_lot_qc_failed', 409, { qc: fresh.qc.number });
        const atLocation = balancesOf(fresh)[location!] ?? 0;
        if (fresh.onHand < quantity! || atLocation < quantity!) throw new Refusal('insufficient_stores_stock', 409, { available: Math.min(fresh.onHand, atLocation), requested: quantity!, location: location! });
        // Phase 7: stock reserved for approved material requests is not free; an issue against a request draws first on its own reservation at this lot.
        const mr = mrId ? await tx.get('materialRequests', mrId) : null;
        if (mrId && (!mr || mr.institution !== lot.institution)) throw new Refusal('material_request_not_found', 404);
        const mrIdx = mr ? mr.lines.findIndex(l => l.n === mrLine) : -1;
        if (mr?.ritual) throw new Refusal('ritual_material_uses_ritual_page', 409, { occurrenceNumber: mr.ritual.occurrenceNumber });
        if (mr?.sanitation) throw new Refusal('sanitation_material_uses_sanitation_page', 409, { number: mr.number });
        if (mr && (mrIdx < 0 || !['reserved', 'partly_issued'].includes(mr.status))) throw new Refusal(mrIdx < 0 ? 'material_line_not_found' : 'material_request_not_open', 409, { status: mr.status });
        if (mr && mr.lines[mrIdx]!.ingredientId !== fresh.ingredientId) throw new Refusal('material_line_item_mismatch', 409);
        const ownReserved = mr ? (mr.lines[mrIdx]!.reserved.find(r => r.storesLotId === fresh.id)?.quantity ?? 0) : 0, release = Math.min(ownReserved, quantity!);
        if (fresh.onHand - (fresh.unverifiedQty ?? 0) < quantity!) throw new Refusal('delivery_awaiting_verification', 409, { unverified: fresh.unverifiedQty ?? 0 });
        if (fresh.onHand - (fresh.reservedQty ?? 0) + release < quantity!) throw new Refusal('stock_reserved_for_other_requests', 409, { available: fresh.onHand - (fresh.reservedQty ?? 0) + release, reserved: fresh.reservedQty ?? 0 });
        const reservedSet = { reservedQty: (fresh.reservedQty ?? 0) - release };
        const linkRequest = async (issueId: string, issueNumber: string) => {
          if (!mr) return;
          const cur = (await tx.get('materialRequests', mr.id))!;
          const lines = cur.lines.map(l => l.n !== mrLine ? l : { ...l, issuedQty: l.issuedQty + quantity!, issueIds: [...l.issueIds, issueId],
            reserved: l.reserved.map(r => r.storesLotId === fresh.id ? { ...r, quantity: r.quantity - release } : r).filter(r => r.quantity > 0) });
          const all = lines.every(l => l.issuedQty >= l.required);
          const set = { lines, status: all ? 'issued' as const : 'partly_issued' as const, version: cur.version + 1,
            history: [...cur.history, { at, by: op.actor.personId, action: 'issued', detail: { line: mrLine, quantity: quantity!, issue: issueNumber } }] };
          if (!await tx.update('materialRequests', cur.id, { version: cur.version }, set)) throw new Retry();
        };
        const { seq, number } = await numberFor(tx, lot.institution, 'ISS');
        const issueId = randomUUID();
        const entry = { issueId, number, quantity: quantity!, at };
        if (fresh.goods) {
          const left = fresh.onHand - quantity!;
          if (!await tx.update('storesLots', fresh.id, { version: fresh.version }, { onHand: left, issuedQty: fresh.issuedQty + quantity!, status: left ? 'available' : 'depleted',
            issues: [...fresh.issues, entry], version: fresh.version + 1, ...reservedSet,
            ...(fresh.locations || location !== mainLocation ? { locations: { ...balancesOf(fresh), [location!]: atLocation - quantity! } } : {}) })) throw new Retry();
          const handout: StoreIssue = { id: issueId, institution: fresh.institution, jurisdiction: fresh.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, storesLotId: fresh.id,
            supplierLot: fresh.supplierLot, ingredientId: fresh.ingredientId, ingredientName: fresh.ingredientName, unit: fresh.unit, quantity: quantity!, destination: 'handout', handedTo: handedTo!,
            goods: fresh.goods, issuedBy: op.actor.personId, issuedAt: at, ...(location !== mainLocation ? { location: location! } : {}), ...synthetic(op) };
          if (await tx.insert('storeIssues', handout) === 'duplicate') throw new Retry();
          await linkRequest(issueId, number);
          await tx.append({ ...event(op, 'allowed', place, issueId, { number, storesLot: fresh.id, supplierLot: fresh.supplierLot, quantity: quantity!, unit: fresh.unit, storesOnHand: left,
            goodsKind: fresh.goods.kind, handedTo: redactText(handedTo!) }), action: 'stores.goods.handout' });
          return { issue: handout, kitchenLot: null, replayed: false };
        }
        // The kitchen lot keeps the supplier lot code: created by the first issue, added to by later ones (never a lot received by hand).
        let kitchenLot = fresh.kitchenLotId ? await tx.get('lots', fresh.kitchenLotId) : null;
        if (!kitchenLot) {
          const [clash] = await tx.find('lots', { institution: lot.institution, ingredientId: fresh.ingredientId, lotCode: fresh.supplierLot });
          if (clash) throw new Refusal('kitchen_lot_code_conflict', 409, { lotCode: fresh.supplierLot });
          kitchenLot = { id: randomUUID(), institution: fresh.institution, jurisdiction: fresh.jurisdiction, ingredientId: fresh.ingredientId, ingredientName: fresh.ingredientName,
            unit: fresh.unit as Ingredient['unit'], lotCode: fresh.supplierLot, supplier: fresh.supplier, receivedQty: quantity!, remaining: quantity!, expiresOn: fresh.expiresOn ?? storesPolicy.noExpirySentinel,
            receivedBy: op.actor.personId, receivedAt: at, version: 1, status: 'available', usage: [], source: { kind: 'stores', storesLotId: fresh.id, issues: [entry] }, ...synthetic(op) };
          if (await tx.insert('lots', kitchenLot) === 'duplicate') throw new Retry();
        } else {
          if (kitchenLot.status === 'discarded') throw new Refusal('kitchen_lot_discarded', 409, { lotCode: kitchenLot.lotCode });
          const set = { receivedQty: kitchenLot.receivedQty + quantity!, remaining: kitchenLot.remaining + quantity!, status: 'available' as const, version: kitchenLot.version + 1,
            source: { kind: 'stores' as const, storesLotId: fresh.id, issues: [...(kitchenLot.source?.issues ?? []), entry] } };
          if (!await tx.update('lots', kitchenLot.id, { version: kitchenLot.version }, set)) throw new Retry();
          kitchenLot = { ...kitchenLot, ...set };
        }
        const onHand = fresh.onHand - quantity!;
        if (!await tx.update('storesLots', fresh.id, { version: fresh.version }, { onHand, issuedQty: fresh.issuedQty + quantity!, status: onHand ? 'available' : 'depleted',
          issues: [...fresh.issues, entry], kitchenLotId: kitchenLot.id, version: fresh.version + 1, ...reservedSet,
          ...(fresh.locations || location !== mainLocation ? { locations: { ...balancesOf(fresh), [location!]: atLocation - quantity! } } : {}) })) throw new Retry();
        const issue: StoreIssue = { id: issueId, institution: fresh.institution, jurisdiction: fresh.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, storesLotId: fresh.id,
          supplierLot: fresh.supplierLot, ingredientId: fresh.ingredientId, ingredientName: fresh.ingredientName, unit: fresh.unit, quantity: quantity!, destination: 'kitchen',
          kitchenLotId: kitchenLot.id, issuedBy: op.actor.personId, issuedAt: at, ...(location !== mainLocation ? { location: location! } : {}), ...synthetic(op) };
        if (await tx.insert('storeIssues', issue) === 'duplicate') throw new Retry();
        await linkRequest(issueId, number);
        await tx.append(event(op, 'allowed', place, issue.id, { number, storesLot: fresh.id, supplierLot: fresh.supplierLot, quantity: quantity!, unit: fresh.unit,
          storesOnHand: onHand, kitchenLot: kitchenLot.id }));
        // The kitchen side of the same movement (same transaction): the lot the production batches will draw from.
        await tx.append(event(op, 'allowed', place, kitchenLot.id, { lotCode: kitchenLot.lotCode, quantity: quantity!, unit: kitchenLot.unit, fromStores: number, kitchenRemaining: kitchenLot.remaining }, 'kitchen.stock.from_stores'));
        return { issue, kitchenLot, replayed: false };
      });
    },

    // ---- 4. Lineage in both directions (temple staff: own temple; Ministry: temples within the granted scope). ----
    async lineage(session: string, query: { ref?: string | null; temple?: string | null }) {
      const op = await operation(session, 'stores.lineage.read');
      const ref = (query.ref ?? '').trim().slice(0, 80);
      const workspace = op.actor.assignment ? assignmentWorkspace(op.actor.assignment.role) : null;
      if (workspace === 'ministry') {
        const { scope, temples } = await ministryTemples(op);
        const temple = temples.find(t => t.id === query.temple);
        // A temple outside the scope is refused like a missing one.
        if (!temple) return refuse(op, 'permission_denied', 403, undefined, undefined, { scope: scope.stateScope + (scope.jurisdiction ? '|' + scope.jurisdiction : '') });
        if (!ref) return refuse(op, 'ref_required', 400, { id: temple.id, jurisdiction: temple.jurisdiction });
        return lineageFor(op, temple, { id: temple.id, jurisdiction: temple.jurisdiction }, ref);
      }
      const { temple, place } = await readOwn(op);
      if (!ref) return refuse(op, 'ref_required', 400, place);
      return lineageFor(op, temple, place, ref);
    },

    // ---- Ministry oversight: per-temple counts and lot reconciliation only, for temples inside the granted scope. ----
    async ministryView(session: string) {
      const op = await operation(session, 'stores.oversight.read');
      const { scope, temples } = await ministryTemples(op);
      const rows = await Promise.all(temples.map(async t => {
        const d = await templeData(t.id);
        const count = (s: PurchaseRequest['status']) => d.requests.filter(r => r.status === s).length;
        return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode },
          requests: { pending: count('pending'), approved: count('approved'), partial: count('partially_received'), received: count('received'), rejected: count('rejected') },
          receipts: d.receipts.length, lots: d.lots.length, lotsOnHand: d.lots.filter(l => l.onHand > 0).length, issues: d.issues.length,
          reconciledLots: d.recon.filter(r => r.ok).length,
          lotRefs: d.lots.map(l => ({ supplierLot: l.supplierLot, ingredient: l.ingredientName, unit: l.unit, accepted: l.acceptedQty, onHand: l.onHand, issued: l.issuedQty })) };
      }));
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      return { scope, rows, pending: storesPending };
    },
  };
}
export type Stores = ReturnType<typeof makeStores>;

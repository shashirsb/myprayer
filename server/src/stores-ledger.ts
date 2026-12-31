// Red Team Phase 7 (Procurement and Stores): the item catalogue, the authoritative stock ledger VIEW, kitchen material requests from a production plan
// (availability, reservation, issue link, return after quality verification, waste, reconciliation), governed disposal, and the idempotent recognition of
// Phase 6 kitchen stock. There is no second inventory store: balances are derived from the stores lots, their movements, the issues and the kitchen lots.
//   Stores custody  = sum of stores-lot on hand by location (a location "returns" holds returned kitchen material until it is verified)
//   Kitchen custody = remaining of the kitchen lots (fed by stores issues, or recognised once from direct Phase 6 receiving)
//   physical = reserved + quarantined + available (reservation never changes the physical balance).
// Roles and rules follow src/stores.ts: one transaction per change with its evidence, request keys for retries, version-fenced lots, own temple only.
import { assertNotUnderStocktake } from './stores-hold.ts';
import { createHash, randomUUID } from 'node:crypto';
import { redactNote, redactText } from './evidence.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, refPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { goodsUnits } from './hospitality-store.ts';
import type { HospitalityStore, HospitalityTx, MaterialRequest, MaterialRequestLine, StockLot, StoreDisposal, StoreItem, StoreOpeningBalance, StoresLot, StoresUnit } from './hospitality-store.ts';
import { assignmentWorkspace } from './roles.ts';
import { istDay } from './settlement.ts';
import { balancesOf, mainLocation, storesGate } from './stores.ts';
import { storesPolicy } from './stores-policy.ts';

const P = storesPolicy.permissions;
const K_STOCK = 'meal.stock.record', K_QUALITY = 'meal.hygiene.record';
export const returnsLocation = 'returns';
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const sum = <T>(list: T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0);
const baseUnits = ['g', 'ml', 'piece', ...goodsUnits] as const;
const codePat = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
const kannada = /[\u0C80-\u0CFF]/;
const intIn = (v: unknown, min: number, max = storesPolicy.maxQuantity) => { const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,10}$/.test(v.trim()) ? Number(v) : NaN; return Number.isInteger(n) && n >= min && n <= max ? n : null; };

// A form posts nested names such as purchaseUnits.0.name as an object keyed by position; an API client posts a list. Both mean the same list.
function listOf(v: unknown): unknown[] { return Array.isArray(v) ? v : v && typeof v === 'object' ? Object.keys(v).filter(k => /^\d{1,2}$/.test(k)).sort((a, b) => Number(a) - Number(b)).map(k => (v as Record<string, unknown>)[k]) : []; }
// Exact purchase-unit conversion: a decimal purchase quantity (at most three decimals) times an integer factor must be a whole number of the base unit, never rounded.
export function toBaseUnits(item: Pick<StoreItem, 'baseUnit' | 'purchaseUnits'>, unitName: string, quantity: string | number): { ok: true; base: number } | { ok: false; error: string } {
  const unit = item.purchaseUnits.find(u => u.name === unitName);
  if (!unit && unitName !== item.baseUnit) return { ok: false, error: 'unknown_purchase_unit' };
  const factor = unit ? unit.factor : 1;
  const m = /^(\d{1,9})(?:\.(\d{1,3}))?$/.exec(String(quantity).trim());
  if (!m) return { ok: false, error: 'invalid_quantity' };
  const milli = Number(m[1]) * 1000 + Number((m[2] ?? '').padEnd(3, '0'));
  if (milli < 1) return { ok: false, error: 'invalid_quantity' };
  const product = milli * factor;
  if (product % 1000 !== 0) return { ok: false, error: 'conversion_not_exact' };
  const base = product / 1000;
  return base > storesPolicy.maxQuantity ? { ok: false, error: 'quantity_too_large' } : { ok: true, base };
}
const normName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export function makeStoresLedger(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, activeIn, decide, readAs, reasonFor } = core;
  const gateFor = storesGate(activeIn);
  const numberFor = async (tx: HospitalityTx, institution: string, series: 'ITM' | 'MR' | 'DSP' | 'RET') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'STORES-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  async function readOwn(op: Operation) {
    const institution = op.actor.assignment?.institution;
    const temple = institution && assignmentWorkspace(op.actor.assignment!.role) === 'temple' ? await options.registry.temple(institution) : null;
    if (!temple) return refuse(op, op.actor.assignment ? reasonFor(op, P.read) : 'assignment_required', 403);
    const place = { id: temple.id, jurisdiction: temple.jurisdiction };
    if (!P.read.some(p => can(op, p, place, readAs(op)))) return refuse(op, reasonFor(op, P.read, place), 403, place, temple.id);
    return { temple, place };
  }
  // Whether the temple has activated Procurement and Stores (the single business activation): from then on the kitchen receives only through stores.
  const storesActive = async (reader: { get: HospitalityTx['get'] }, institution: string) => ((await reader.get('modules', moduleKeyOf(institution)))?.state ?? 'not_requested') === 'active';
  const moduleKeyOf = (institution: string) => `${institution}|procurement`;

  // ---------- derived ledger ----------
  async function templeLedger(institution: string, today: string) {
    const [lots, issues, receipts, movements, kitchenLots, openings, disposals, items, requests] = await Promise.all([store.find('storesLots', { institution }, 5000), store.find('storeIssues', { institution }, 10000),
      store.find('goodsReceipts', { institution }, 10000), store.find('storeMovements', { institution }, 10000), store.find('lots', { institution }, 10000), store.find('storeOpeningBalances', { institution }, 10000),
      store.find('storeDisposals', { institution }, 5000), store.find('storeItems', { institution }, 5000), store.find('materialRequests', { institution }, 5000)]);
    const purchaseRequests = await store.find('purchaseRequests', { institution }, 10000);
    const rateOf = new Map(purchaseRequests.filter(r => r.order).map(r => [r.id, r.order!.rateMinor] as const));
    type Row = { ingredientId: string; name: string; unit: StoresUnit; stores: number; returns: number; kitchen: number; reserved: number; quarantined: number; expired: number; physical: number; available: number;
      valueMinor: number | null; avgCostMinor: number | null; lots: { id: string; supplierLot: string; onHand: number; reserved: number; qc: string; expiresOn: string | null; locations: Record<string, number> }[]; recognised: number };
    const rows = new Map<string, Row>();
    const row = (id: string, name: string, unit: StoresUnit) => { let r = rows.get(id); if (!r) { r = { ingredientId: id, name, unit, stores: 0, returns: 0, kitchen: 0, reserved: 0, quarantined: 0, expired: 0, physical: 0, available: 0,
      valueMinor: null, avgCostMinor: null, lots: [], recognised: 0 }; rows.set(id, r); } return r; };
    for (const l of lots) {
      const r = row(l.ingredientId, l.ingredientName, l.unit), bal = balancesOf(l), atReturns = bal[returnsLocation] ?? 0, usable = l.onHand - atReturns - (l.inTransitQty ?? 0);
      const held = l.qc && (l.qc.status === 'held' || l.qc.status === 'failed'), unverified = l.unverifiedQty ?? 0, isExpired = !!l.expiresOn && l.expiresOn < today;
      r.stores += l.onHand; r.returns += atReturns; r.reserved += l.reservedQty ?? 0;
      r.quarantined += unverified;
      if (held) r.quarantined += Math.max(0, usable - unverified); else if (isExpired) r.expired += Math.max(0, usable - unverified);
      r.lots.push({ id: l.id, supplierLot: l.supplierLot, onHand: l.onHand, reserved: l.reservedQty ?? 0, qc: l.qc?.status ?? 'none', expiresOn: l.expiresOn ?? null, locations: bal });
      // Weighted-average value from receipts that came from an approved purchase order line (rate in paise per base unit); unknown cost stays unknown.
      const rec = receipts.filter(g => g.storesLotId === l.id && g.acceptedQty > 0);
      if (rec.length && rec.every(g => rateOf.has(g.requestId))) {
        const value = sum(rec, g => g.acceptedQty * rateOf.get(g.requestId)!), qtyAccepted = sum(rec, g => g.acceptedQty);
        r.valueMinor = (r.valueMinor ?? 0) + Math.round(value * (l.onHand / qtyAccepted));
      }
    }
    for (const k of kitchenLots) {
      if (k.status === 'discarded') continue;
      const r = row(k.ingredientId, k.ingredientName, k.unit);
      r.kitchen += k.remaining;
      if (openings.some(o => o.kitchenLotId === k.id)) r.recognised += k.remaining;
    }
    for (const r of rows.values()) {
      r.physical = r.stores + r.kitchen; r.quarantined += r.returns;
      r.available = Math.max(0, r.stores - r.returns - r.reserved - (r.quarantined - r.returns) - r.expired);
      if (r.valueMinor !== null && r.stores > 0) r.avgCostMinor = Math.round(r.valueMinor / r.stores * 10000) / 10000;
    }
    return { lots, issues, receipts, movements, kitchenLots, openings, disposals, items, requests, rows: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)) };
  }
  // Movement history of one ingredient with running balances over stores custody; the last balance must equal the current stores balance.
  function movementsOf(d: Awaited<ReturnType<typeof templeLedger>>, ingredientId: string) {
    const own = new Set(d.lots.filter(l => l.ingredientId === ingredientId).map(l => l.id));
    const ev: { at: string; kind: string; ref: string; delta: number; by: string; lot: string; note?: string }[] = [];
    for (const g of d.receipts.filter(r => r.ingredientId === ingredientId && r.acceptedQty > 0)) ev.push({ at: g.receivedAt, kind: 'receipt', ref: g.number, delta: g.acceptedQty, by: g.receivedBy, lot: g.supplierLot });
    for (const i of d.issues.filter(x => own.has(x.storesLotId))) ev.push({ at: i.issuedAt, kind: i.destination === 'kitchen' ? 'issue to kitchen' : i.destination === 'ritual' ? 'issue to ritual' : i.destination === 'sanitation' ? 'issue to cleaning staff' : 'hand-out', ref: i.number, delta: -i.quantity, by: i.issuedBy, lot: i.supplierLot });
    // Batch 8 direct ritual issues (temples that issued before Stores was active) are stock movements too.
    for (const l of d.lots.filter(x => x.ingredientId === ingredientId)) for (const ri of l.ritualIssues ?? []) { if (ri.quantity > 0 && d.issues.some(x => x.id === ri.issueId)) continue; ev.push({ at: ri.at, kind: ri.quantity < 0 ? 'return from ritual' : 'ritual issue (earlier method)', ref: ri.number, delta: -ri.quantity, by: '', lot: l.supplierLot }); }
    for (const m of d.movements.filter(x => own.has(x.storesLotId))) {
      if (m.type === 'return') ev.push({ at: m.at, kind: 'return to supplier', ref: m.number, delta: -m.quantity, by: m.by, lot: m.supplierLot, ...(m.reason ? { note: m.reason } : {}) });
      if (m.type === 'count' && m.status === 'approved') ev.push({ at: m.decision!.at, kind: 'count adjustment', ref: m.number, delta: m.deltaQty ?? 0, by: m.decision!.by, lot: m.supplierLot });
    }
    for (const x of d.disposals.filter(x => own.has(x.storesLotId) && x.status === 'approved')) ev.push({ at: x.decision!.at, kind: x.kind, ref: x.number, delta: -x.quantity, by: x.decision!.by, lot: x.supplierLot, note: x.reason });
    // Returns of unused kitchen material re-enter stores custody (location "returns"); a discarded return leaves again once verified.
    for (const l of d.lots.filter(x => x.ingredientId === ingredientId)) for (const i of l.issues.filter(x => x.quantity < 0)) ev.push({ at: i.at, kind: 'return from kitchen', ref: i.number, delta: -i.quantity, by: '', lot: l.supplierLot });
    for (const mr of d.requests) for (const r of mr.returns.filter(x => x.status === 'discarded')) {
      const k = d.kitchenLots.find(x => x.id === r.kitchenLotId), sl = r.storesLotId ? d.lots.find(x => x.id === r.storesLotId) : k?.source ? d.lots.find(x => x.id === k.source!.storesLotId) : null;
      if (sl && own.has(sl.id)) ev.push({ at: r.verified!.at, kind: 'discarded return', ref: r.number, delta: -r.quantity, by: r.verified!.by, lot: sl.supplierLot, note: r.verified!.note });
    }
    ev.sort((a, b) => a.at.localeCompare(b.at));
    let bal = 0;
    return ev.map(e => ({ ...e, balance: (bal += e.delta) }));
  }

  return {
    // ---------- catalogue ----------
    async proposeItem(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.item.propose');
      const { temple, place } = await core.ownTemple(op, [P.raise, P.receive]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const code = typeof body.code === 'string' && codePat.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
      const nameEn = text(body.nameEn, 2, 80);
      const nameKnRaw = body.nameKn === undefined || body.nameKn === '' ? null : text(body.nameKn, 2, 80);
      const category = text(body.category, 2, 40);
      const baseUnit = (baseUnits as readonly string[]).includes(body.baseUnit as string) ? body.baseUnit as StoresUnit : null;
      const units: { name: string; factor: number }[] = [];
      let unitsBad = false;
      for (const u of listOf(body.purchaseUnits)) {
        const name = text((u as Record<string, unknown>)?.name, 2, 24), factor = intIn((u as Record<string, unknown>)?.factor, 2, 1_000_000);
        if (!name || !factor || name === baseUnit || units.some(x => x.name === name)) unitsBad = true; else units.push({ name, factor });
      }
      const oneOffIn = body.oneOff && typeof body.oneOff === 'object' ? body.oneOff as Record<string, unknown> : null;
      const oneOffReason = oneOffIn ? text(oneOffIn.reason, 5, 200) : null;
      const price = oneOffIn && oneOffIn.estimatedPrice !== undefined && oneOffIn.estimatedPrice !== '' ? intIn(oneOffIn.estimatedPrice, 0, 100_000_000) : undefined;
      const minQty = body.minQty === undefined || body.minQty === '' ? undefined : intIn(body.minQty, 0), reorderQty = body.reorderQty === undefined || body.reorderQty === '' ? undefined : intIn(body.reorderQty, 1);
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_code' : !nameEn ? 'invalid_name' : nameKnRaw === null && body.nameKn ? 'invalid_name_kn'
        : nameKnRaw && !kannada.test(nameKnRaw) ? 'name_kn_not_kannada' : !category ? 'category_required' : !baseUnit ? 'invalid_unit' : unitsBad ? 'invalid_purchase_units'
        : oneOffIn && !oneOffReason ? 'one_off_reason_required' : price === null ? 'invalid_price' : minQty === null ? 'invalid_min_qty' : reorderQty === null ? 'invalid_reorder_qty' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const print = fingerprint({ code, nameEn, baseUnit, units, oneOff: !!oneOffIn });
      return guarded(op, place, requestKey!, async tx => {
        await gateFor(tx, temple.id, true);
        const [existing] = await tx.find('storeItems', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.history[0]?.detail?.print !== print || existing.proposedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          return { item: existing, possibleMatches: [] as string[], replayed: true };
        }
        const all = await tx.find('storeItems', { institution: temple.id });
        const possible = all.filter(i => i.status !== 'rejected' && (normName(i.nameEn) === normName(nameEn!) || (nameKnRaw && i.nameKn === nameKnRaw))).map(i => i.code);
        if (possible.length && !oneOffIn && body.confirmNotDuplicate !== true) throw new Refusal('possible_duplicate_item', 409, { matches: possible.join(',') });
        const at = tx.now().toISOString(), { seq: _seq, number } = await numberFor(tx, temple.id, 'ITM');
        const item: StoreItem = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, requestKey: requestKey!, code: code!, nameEn: nameEn!, ...(nameKnRaw ? { nameKn: nameKnRaw } : {}),
          category: category!, baseUnit: baseUnit!, purchaseUnits: units, conversionHistory: [{ at, by: op.actor.personId, purchaseUnits: units }], batchTracked: body.batchTracked === true || body.batchTracked === 'on',
          expiryTracked: body.expiryTracked === true || body.expiryTracked === 'on', ...(minQty ? { minQty } : {}), ...(reorderQty ? { reorderQty } : {}),
          ...(typeof body.location === 'string' && /^[a-z0-9][a-z0-9-]{1,23}$/.test(body.location) ? { location: body.location } : {}),
          ...(typeof body.ingredient === 'string' && uuidPattern.test(body.ingredient) ? { ingredientId: body.ingredient } : {}),
          ...(oneOffIn ? { oneOff: { reason: oneOffReason!, requester: op.actor.personId, ...(price !== undefined ? { estimatedPriceMinor: price! } : {}) } } : {}),
          status: 'pending', proposedBy: op.actor.personId, proposedAt: at, version: 1, history: [{ at, by: op.actor.personId, action: 'proposed', detail: { print } }], ...synthetic(op) };
        if (await tx.insert('storeItems', item) === 'duplicate') throw new Refusal('item_code_taken', 409, { code: item.code });
        await tx.append(event(op, 'allowed', place, item.id, { number, code: item.code, baseUnit: item.baseUnit, oneOff: !!oneOffIn, possibleMatches: possible.length }));
        return { item, possibleMatches: possible, replayed: false };
      });
    },
    // Approval by a different person with purchase.request.approve; 'promote' turns an active one-off item into a regular catalogue item (history stays on the same id).
    async decideItem(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.item.decide');
      const doc = typeof body.item === 'string' && uuidPattern.test(body.item) ? await store.get('storeItems', body.item) : null;
      const place = doc ? placeOf(doc) : null;
      const extra = { initiatorPersonId: doc?.proposedBy, amountMinor: 0 };
      if (doc && doc.proposedBy === op.actor.personId && can(op, P.approve, place!, { ...extra, initiatorPersonId: doc.proposedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, doc.id);
      await require(op, [P.approve], place, doc?.id ?? (typeof body.item === 'string' ? body.item.slice(0, 64) : undefined), extra);
      const authority = decide(op, P.approve, place!, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' || body.decision === 'promote' ? body.decision : null, reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_decision', 400, place!, doc!.id);
      return guarded(op, place!, doc!.id, async tx => {
        const fresh = (await tx.get('storeItems', doc!.id))!, at = tx.now().toISOString();
        if (decision === 'promote') {
          if (fresh.status !== 'active' || !fresh.oneOff || fresh.oneOff.promoted) throw new Refusal('not_a_one_off_item', 409);
          const set = { oneOff: { ...fresh.oneOff, promoted: { at, by: op.actor.personId } }, version: fresh.version + 1, history: [...fresh.history, { at, by: op.actor.personId, action: 'promoted', detail: { reason: reason! } }] };
          if (!await tx.update('storeItems', fresh.id, { version: fresh.version }, set)) throw new Retry();
          await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, promoted: true, decisionReason: redactText(reason!) }));
          return { ...fresh, ...set };
        }
        if (fresh.status !== 'pending') throw new Refusal('item_already_decided', 409, { status: fresh.status });
        const outcome = decision === 'approve' ? 'approved' as const : 'rejected' as const;
        const set = { status: outcome === 'approved' ? 'active' as const : 'rejected' as const, decision: { by: op.actor.personId, at, outcome, reason: reason!, authorityReference: authority?.authorityReference ?? '' },
          version: fresh.version + 1, history: [...fresh.history, { at, by: op.actor.personId, action: outcome, detail: { reason: reason! } }] };
        if (!await tx.update('storeItems', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, decision: outcome, decisionReason: redactText(reason!) }));
        return { ...fresh, ...set };
      });
    },
    // A conversion change is a new version of the factors; earlier quantities keep the base units they were posted in (history is kept, never rewritten).
    async changeConversion(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.item.conversion');
      const doc = typeof body.item === 'string' && uuidPattern.test(body.item) ? await store.get('storeItems', body.item) : null;
      const place = doc ? placeOf(doc) : null;
      await require(op, [P.approve], place, doc?.id, { initiatorPersonId: 'conversion:' + op.actor.personId, amountMinor: 0 });
      const units: { name: string; factor: number }[] = [];
      let bad = false;
      for (const u of listOf(body.purchaseUnits)) {
        const name = text((u as Record<string, unknown>)?.name, 2, 24), factor = intIn((u as Record<string, unknown>)?.factor, 2, 1_000_000);
        if (!name || !factor || name === doc!.baseUnit || units.some(x => x.name === name)) bad = true; else units.push({ name, factor });
      }
      const reason = text(body.reason, 5, 200);
      if (bad || !reason) return refuse(op, bad ? 'invalid_purchase_units' : 'reason_required', 400, place!, doc!.id);
      return guarded(op, place!, doc!.id, async tx => {
        const fresh = (await tx.get('storeItems', doc!.id))!, at = tx.now().toISOString();
        if (fresh.status !== 'active') throw new Refusal('item_not_active', 409);
        const set = { purchaseUnits: units, conversionHistory: [...fresh.conversionHistory, { at, by: op.actor.personId, purchaseUnits: units }], version: fresh.version + 1,
          history: [...fresh.history, { at, by: op.actor.personId, action: 'conversion_changed', detail: { reason: reason! } }] };
        if (!await tx.update('storeItems', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, conversion: units.map(u => u.name + '=' + u.factor).join(','), decisionReason: redactText(reason!) }));
        return { ...fresh, ...set };
      });
    },
    // Convert a purchase quantity to base units (pure; used by pages and tests). Refused, never rounded.
    async convert(session: string, query: { item?: string | null; unit?: string | null; quantity?: string | null }) {
      const op = await operation(session, 'stores.item.convert');
      const { temple, place } = await readOwn(op);
      const item = query.item && uuidPattern.test(query.item) ? await store.get('storeItems', query.item) : null;
      if (!item || item.institution !== temple.id) return refuse(op, 'item_not_found', 404, place, undefined);
      const r = toBaseUnits(item, query.unit ?? '', query.quantity ?? '');
      if (!r.ok) return refuse(op, r.error, 400, place, item.id, { field: r.error });
      return { item: item.code, baseUnit: item.baseUnit, base: r.base };
    },

    // ---------- ledger view ----------
    async ledger(session: string, query: { ingredient?: string | null } = {}) {
      const op = await operation(session, 'stores.ledger.read');
      const { temple, place } = await readOwn(op);
      const today = istDay(op.at), d = await templeLedger(temple.id, today);
      const active = await storesActive(store, temple.id), ro = { initiatorPersonId: 'read-only:' + op.actor.personId, amountMinor: 0 };
      const detail = query.ingredient ? { ingredientId: query.ingredient, movements: movementsOf(d, query.ingredient) } : null;
      const low = d.items.filter(i => i.status === 'active' && i.minQty !== undefined && i.ingredientId).map(i => ({ item: i.code, name: i.nameEn, min: i.minQty!, onHand: d.rows.find(r => r.ingredientId === i.ingredientId)?.available ?? 0 }))
        .filter(x => x.onHand < x.min);
      const plans = (await store.find('plans', { institution: temple.id }, 500)).filter(p => p.status === 'planned' && p.date >= today && !d.requests.some(r => r.planId === p.id && r.status !== 'cancelled' && r.status !== 'closed'));
      const kitchenFromStores = d.kitchenLots.filter(k => k.source && k.remaining > 0).map(k => ({ id: k.id, lotCode: k.lotCode, ingredientId: k.ingredientId, ingredientName: k.ingredientName, unit: k.unit, remaining: k.remaining }));
      const storesLots = d.lots.filter(l => !l.goods).map(l => ({ id: l.id, ingredientId: l.ingredientId, supplierLot: l.supplierLot, ingredientName: l.ingredientName, unit: l.unit, onHand: l.onHand, locations: balancesOf(l) }));
      await store.record(event(op, 'allowed', place, temple.id, { rows: d.rows.length }));
      const verifications = d.receipts.filter(g => g.verification && (g.verification.status === 'pending' || g.verification.status === 'disputed')).map(g => ({ id: g.id, number: g.number, ingredientName: g.ingredientName, unit: g.unit, supplierLot: g.supplierLot, acceptedQty: g.acceptedQty, receivedBy: g.receivedBy, status: g.verification!.status, counted: g.verification!.counted ?? null }));
      return { temple, today, storesActive: active, verifications, plans, kitchenFromStores, storesLots, rows: d.rows, items: d.items.sort((a, b) => a.code.localeCompare(b.code)), requests: d.requests.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)),
        disposals: d.disposals.sort((a, b) => b.proposedAt.localeCompare(a.proposedAt)), openings: d.openings, lowStock: low, detail,
        emergency: { policies: await store.find('emergencyPolicies', { institution: temple.id }, 20), purchases: (await store.find('emergencyPurchases', { institution: temple.id }, 200)).sort((a, b) => b.raisedAt.localeCompare(a.raisedAt)).map(x => ({ ...x, overdue: x.status === 'approved' && !x.review && x.reviewDueOn < today })),
          files: (await store.find('quotationFiles', { institution: temple.id }, 1000)).map(({ key: _k, ...meta }) => { void _k; return meta; }) },
        stocktakes: (await store.find('stocktakes', { institution: temple.id }, 100)).sort((a, b) => b.referenceAt.localeCompare(a.referenceAt)),
        can: { cost: can(op, 'contract.invoice.record', place), emergencyRaise: can(op, 'tender.draft', place), emergencyApprove: can(op, P.approve, place, ro), emergencyReview: can(op, 'contract.payment.approve', place, ro) || can(op, P.approve, place, ro), propose: can(op, P.raise, place) || can(op, P.receive, place), approve: can(op, P.approve, place, ro), receive: can(op, P.receive, place), issue: can(op, P.issue, place), kitchen: can(op, K_STOCK, place),
          quality: can(op, K_QUALITY, place) || can(op, 'slot.configure', place) }, personId: op.actor.personId };
    },

    // ---------- kitchen material request from a production plan ----------
    async createMaterialRequest(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.material.create');
      const { temple, place } = await core.ownTemple(op, [K_STOCK, P.raise]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const plan = typeof body.plan === 'string' && uuidPattern.test(body.plan) ? await store.get('plans', body.plan) : null;
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, undefined, { field: 'request_key_required' });
      if (!plan || plan.institution !== temple.id) return refuse(op, 'plan_not_found', 404, place);
      if (plan.status !== 'planned') return refuse(op, 'plan_not_open', 409, place, plan.id);
      const print = fingerprint({ plan: plan.id });
      return guarded(op, place, requestKey, async tx => {
        await gateFor(tx, temple.id, false);
        const [existing] = await tx.find('materialRequests', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.requestedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          return { request: existing, replayed: true };
        }
        const open = (await tx.find('materialRequests', { institution: temple.id, planId: plan.id })).find(r => r.status !== 'cancelled' && r.status !== 'closed');
        if (open) throw new Refusal('material_request_exists', 409, { number: open.number });
        const lines: MaterialRequestLine[] = [];
        const need = new Map<string, MaterialRequestLine>();
        for (const m of plan.menu) {
          const required = Math.ceil(m.perUnit * plan.plannedQty);
          const l = need.get(m.ingredientId);
          if (l) l.required += required; else { const line: MaterialRequestLine = { n: lines.length + 1, ingredientId: m.ingredientId, ingredientName: m.ingredientName, unit: m.unit, required, reserved: [], issuedQty: 0, issueIds: [], returnedQty: 0, wasteQty: 0 }; need.set(m.ingredientId, line); lines.push(line); }
        }
        if (!lines.length) throw new Refusal('plan_has_no_ingredients', 409);
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, temple.id, 'MR');
        const request: MaterialRequest = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey, fingerprint: print, planId: plan.id, planDate: plan.date, offeringName: plan.offeringName,
          lines, status: 'requested', requestedBy: op.actor.personId, requestedAt: at, returns: [], waste: [], history: [{ at, by: op.actor.personId, action: 'requested', detail: { lines: lines.length } }], version: 1, ...synthetic(op) };
        if (await tx.insert('materialRequests', request) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, request.id, { number, plan: plan.id, lines: lines.length }));
        return { request, replayed: false };
      });
    },
    // The storekeeper checks availability and reserves first-expiring-first-out from usable lots (not expired, not held, not at the returns location).
    async reserveMaterial(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.material.reserve');
      const doc = typeof body.materialRequest === 'string' && uuidPattern.test(body.materialRequest) ? await store.get('materialRequests', body.materialRequest) : null;
      const place = doc ? placeOf(doc) : null;
      await require(op, [P.issue], place, doc?.id);
      return guarded(op, place!, doc!.id, async tx => {
        await gateFor(tx, doc!.institution, !!doc!.ritual || !!doc!.sanitation);
        const fresh = (await tx.get('materialRequests', doc!.id))!, today = istDay(tx.now());
        if (fresh.status !== 'requested' && fresh.status !== 'reserved' && fresh.status !== 'partly_issued') throw new Refusal('material_request_not_open', 409, { status: fresh.status });
        const lots = await tx.find('storesLots', { institution: fresh.institution });
        const lines = fresh.lines.map(l => ({ ...l, reserved: l.reserved.map(r => ({ ...r })) }));
        const availability: { line: number; required: number; reserved: number; status: 'available' | 'partly_available' | 'unavailable' }[] = [];
        for (const l of lines) {
          let still = l.required - l.issuedQty - sum(l.reserved, r => r.quantity);
          const candidates = lots.filter(x => x.ingredientId === l.ingredientId && !x.goods && x.status === 'available' && (!x.expiresOn || x.expiresOn >= today) && !(x.qc?.status === 'held' || x.qc?.status === 'failed'))
            .sort((a, b) => (a.expiresOn ?? '9999').localeCompare(b.expiresOn ?? '9999'));
          for (const c of candidates) {
            if (still <= 0) break;
            const cur = (await tx.get('storesLots', c.id))!, usable = cur.onHand - (balancesOf(cur)[returnsLocation] ?? 0) - (cur.inTransitQty ?? 0) - (cur.reservedQty ?? 0) - (cur.unverifiedQty ?? 0);
            const take = Math.min(still, usable);
            if (take <= 0) continue;
            if (!await tx.update('storesLots', cur.id, { version: cur.version }, { reservedQty: (cur.reservedQty ?? 0) + take, version: cur.version + 1 })) throw new Retry();
            const e = l.reserved.find(r => r.storesLotId === cur.id);
            if (e) e.quantity += take; else l.reserved.push({ storesLotId: cur.id, supplierLot: cur.supplierLot, quantity: take });
            still -= take;
          }
          const reservedNow = sum(l.reserved, r => r.quantity);
          availability.push({ line: l.n, required: l.required - l.issuedQty, reserved: reservedNow, status: reservedNow >= l.required - l.issuedQty ? 'available' : reservedNow > 0 ? 'partly_available' : 'unavailable' });
        }
        if (availability.every(a => a.reserved === 0 && a.required > 0)) throw new Refusal('nothing_available_to_reserve', 409);
        const at = tx.now().toISOString();
        const set = { lines, status: fresh.status === 'requested' ? 'reserved' as const : fresh.status, version: fresh.version + 1, history: [...fresh.history, { at, by: op.actor.personId, action: 'reserved', detail: { lines: lines.length } }] };
        if (!await tx.update('materialRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, availability: availability.map(a => `${a.line}:${a.status}:${a.reserved}`).join(',') }));
        return { request: { ...fresh, ...set }, availability };
      });
    },
    // Release what is still reserved (nothing issued is touched).
    async cancelMaterialRequest(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.material.cancel');
      const doc = typeof body.materialRequest === 'string' && uuidPattern.test(body.materialRequest) ? await store.get('materialRequests', body.materialRequest) : null;
      const place = doc ? placeOf(doc) : null;
      await require(op, [K_STOCK, P.issue], place, doc?.id);
      const reason = text(body.reason, 5, 200);
      if (!reason) return refuse(op, 'reason_required', 400, place!, doc!.id);
      return guarded(op, place!, doc!.id, async tx => {
        const fresh = (await tx.get('materialRequests', doc!.id))!;
        if (fresh.status === 'closed' || fresh.status === 'cancelled') throw new Refusal('material_request_not_open', 409, { status: fresh.status });
        for (const l of fresh.lines) for (const r of l.reserved) {
          const cur = (await tx.get('storesLots', r.storesLotId))!;
          if (!await tx.update('storesLots', cur.id, { version: cur.version }, { reservedQty: Math.max(0, (cur.reservedQty ?? 0) - r.quantity), version: cur.version + 1 })) throw new Retry();
        }
        const at = tx.now().toISOString();
        const set = { status: fresh.lines.some(l => l.issuedQty > 0) ? 'closed' as const : 'cancelled' as const, lines: fresh.lines.map(l => ({ ...l, reserved: [] })), version: fresh.version + 1,
          history: [...fresh.history, { at, by: op.actor.personId, action: 'cancelled', detail: { reason: reason! } }] };
        if (!await tx.update('materialRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, cancelReason: redactText(reason!) }));
        return { ...fresh, ...set };
      });
    },
    // Unused material goes back from the kitchen lot to the returns location of its stores lot, quarantined until a quality verifier decides.
    async returnMaterial(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.material.return');
      const doc = typeof body.materialRequest === 'string' && uuidPattern.test(body.materialRequest) ? await store.get('materialRequests', body.materialRequest) : null;
      const place = doc ? placeOf(doc) : null;
      await require(op, [K_STOCK], place, doc?.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const line = intIn(body.line, 1, 50), quantity = intIn(body.quantity, 1), kitchenLotId = typeof body.kitchenLot === 'string' && uuidPattern.test(body.kitchenLot) ? body.kitchenLot : null;
      const invalid = !requestKey ? 'request_key_required' : !line ? 'invalid_line' : !quantity ? 'invalid_quantity' : !kitchenLotId ? 'kitchen_lot_required' : null;
      if (invalid) return refuse(op, invalid, 400, place!, doc!.id, { field: invalid });
      return guarded(op, place!, doc!.id, async tx => {
        const fresh = (await tx.get('materialRequests', doc!.id))!;
        const dup = fresh.returns.find(r => (r as unknown as { requestKey?: string }).requestKey === requestKey);
        if (dup) return { request: fresh, return: dup, replayed: true };
        const l = fresh.lines.find(x => x.n === line);
        if (!l) throw new Refusal('material_line_not_found', 404);
        if (!['partly_issued', 'issued'].includes(fresh.status)) throw new Refusal('material_request_not_open', 409, { status: fresh.status });
        const kl = await tx.get('lots', kitchenLotId!);
        if (!kl || kl.institution !== fresh.institution || kl.ingredientId !== l.ingredientId || kl.source?.kind !== 'stores' || !l.issueIds.some(id => kl.source!.issues.some(i => i.issueId === id))) throw new Refusal('kitchen_lot_not_from_this_request', 409);
        const outstanding = l.issuedQty - l.returnedQty - l.wasteQty;
        if (quantity! > kl.remaining || quantity! > outstanding) throw new Refusal('return_exceeds_unused', 409, { remaining: kl.remaining, outstanding });
        const sl = (await tx.get('storesLots', kl.source.storesLotId))!, at = tx.now().toISOString(), { number } = await numberFor(tx, fresh.institution, 'RET');
        const retId = randomUUID(), entry = { issueId: retId, number, quantity: -quantity!, at };
        const bal = balancesOf(sl), left = sl.onHand + quantity!;
        if (!await tx.update('lots', kl.id, { version: kl.version }, { receivedQty: kl.receivedQty - quantity!, remaining: kl.remaining - quantity!, status: kl.remaining - quantity! ? kl.status : 'depleted', version: kl.version + 1,
          source: { kind: 'stores', storesLotId: sl.id, issues: [...kl.source.issues, entry] } })) throw new Retry();
        if (!await tx.update('storesLots', sl.id, { version: sl.version }, { onHand: left, issuedQty: sl.issuedQty - quantity!, issues: [...sl.issues, entry], status: 'available', locations: { ...bal, [returnsLocation]: (bal[returnsLocation] ?? 0) + quantity! }, version: sl.version + 1 })) throw new Retry();
        const ret = { id: retId, number, line: line!, quantity: quantity!, kitchenLotId: kl.id, status: 'awaiting_quality' as const, by: op.actor.personId, at, requestKey: requestKey! } as MaterialRequest['returns'][number];
        const lines = fresh.lines.map(x => x.n === line ? { ...x, returnedQty: x.returnedQty + quantity! } : x);
        const set = { lines, returns: [...fresh.returns, ret], version: fresh.version + 1, history: [...fresh.history, { at, by: op.actor.personId, action: 'returned', detail: { line: line!, quantity: quantity!, number } }] };
        if (!await tx.update('materialRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, returnNumber: number, line: line!, quantity: quantity!, storesLot: sl.id }));
        return { request: { ...fresh, ...set }, return: ret, replayed: false };
      });
    },
    // Quality verification of returned material by a person who did not return it: restock (back to main), keep quarantined, or discard (disposal record is created as approved).
    async verifyReturn(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.material.verify');
      const doc = typeof body.materialRequest === 'string' && uuidPattern.test(body.materialRequest) ? await store.get('materialRequests', body.materialRequest) : null;
      const place = doc ? placeOf(doc) : null;
      await require(op, [K_QUALITY, 'slot.configure'], place, doc?.id);
      const outcome = body.outcome === 'restock' || body.outcome === 'quarantine' || body.outcome === 'discard' ? body.outcome : null, note = text(body.note ?? body.reason, 5, 250);
      const retId = typeof body.return === 'string' && uuidPattern.test(body.return) ? body.return : null;
      if (!outcome || !note || !retId) return refuse(op, !note ? 'note_required' : !retId ? 'return_required' : 'invalid_outcome', 400, place!, doc!.id);
      return guarded(op, place!, doc!.id, async tx => {
        const fresh = (await tx.get('materialRequests', doc!.id))!, r = fresh.returns.find(x => x.id === retId);
        if (!r) throw new Refusal('return_not_found', 404);
        if (r.by === op.actor.personId) throw new Refusal('self_verification_refused', 403);
        if (r.status !== 'awaiting_quality' && !(r.status === 'quarantined' && outcome !== 'quarantine')) throw new Refusal('return_already_verified', 409, { status: r.status });
        const kl = (await tx.get('lots', r.kitchenLotId))!, sl = (await tx.get('storesLots', kl.source!.storesLotId))!, bal = balancesOf(sl), at = tx.now().toISOString();
        if (outcome === 'restock' && sl.expiresOn && sl.expiresOn < istDay(tx.now())) throw new Refusal('lot_expired_cannot_restock', 409);
        let lotSet: Partial<StoresLot> | null = null;
        if (outcome === 'restock') lotSet = { locations: { ...bal, [returnsLocation]: (bal[returnsLocation] ?? 0) - r.quantity, [mainLocation]: (bal[mainLocation] ?? 0) + r.quantity } };
        if (outcome === 'discard') lotSet = { onHand: sl.onHand - r.quantity, disposedQty: (sl.disposedQty ?? 0) + r.quantity, locations: { ...bal, [returnsLocation]: (bal[returnsLocation] ?? 0) - r.quantity }, status: sl.onHand - r.quantity ? 'available' : 'depleted' };
        if (lotSet && !await tx.update('storesLots', sl.id, { version: sl.version }, { ...lotSet, version: sl.version + 1 })) throw new Retry();
        const status = outcome === 'restock' ? 'restocked' as const : outcome === 'discard' ? 'discarded' as const : 'quarantined' as const;
        const returns = fresh.returns.map(x => x.id === retId ? { ...x, status, verified: { by: op.actor.personId, at, outcome, note: redactNote(note!, 250) } } : x);
        const set = { returns, version: fresh.version + 1, history: [...fresh.history, { at, by: op.actor.personId, action: 'return_' + outcome, detail: { number: r.number } }] };
        if (!await tx.update('materialRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, returnNumber: r.number, outcome, quantity: r.quantity, note: redactText(note!) }));
        return { request: { ...fresh, ...set } };
      });
    },
    // Waste in the kitchen against a line (spillage, spoilage): the kitchen lot's discarded quantity, with a reason, counted in the reconciliation.
    // Emergency procurement is governed but OFF until the department approves a policy (explicit limit, approval before spend, evidence, review deadline, split-purchase protection). It is not a statutory exemption.
    async emergencyProcurement(session: string, _body: Record<string, unknown>) {
      const op = await operation(session, 'stores.emergency.request');
      const a = op.actor.assignment;
      const place = { id: a?.institution ?? 'none', institution: a?.institution ?? 'none' } as never;
      return refuse(op, 'emergency_procurement_disabled', 409, place, a?.institution ?? 'none', { reason: 'No department-approved emergency procurement policy is configured. Use the normal purchase request, or ask the Executive Officer and District Commissioner to approve a policy first.' });
    },
    async recordWaste(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.material.waste');
      const doc = typeof body.materialRequest === 'string' && uuidPattern.test(body.materialRequest) ? await store.get('materialRequests', body.materialRequest) : null;
      const place = doc ? placeOf(doc) : null;
      await require(op, [K_STOCK], place, doc?.id);
      const line = intIn(body.line, 1, 50), quantity = intIn(body.quantity, 1), reason = text(body.reason, 5, 200), kitchenLotId = typeof body.kitchenLot === 'string' && uuidPattern.test(body.kitchenLot) ? body.kitchenLot : null;
      const invalid = !line ? 'invalid_line' : !quantity ? 'invalid_quantity' : !reason ? 'reason_required' : !kitchenLotId ? 'kitchen_lot_required' : null;
      if (invalid) return refuse(op, invalid, 400, place!, doc!.id, { field: invalid });
      return guarded(op, place!, doc!.id, async tx => {
        const fresh = (await tx.get('materialRequests', doc!.id))!, l = fresh.lines.find(x => x.n === line);
        if (!l) throw new Refusal('material_line_not_found', 404);
        if (!['partly_issued', 'issued'].includes(fresh.status)) throw new Refusal('material_request_not_open', 409, { status: fresh.status });
        const kl = await tx.get('lots', kitchenLotId!);
        if (!kl || kl.institution !== fresh.institution || kl.ingredientId !== l.ingredientId || kl.source?.kind !== 'stores' || !l.issueIds.some(id => kl.source!.issues.some(i => i.issueId === id))) throw new Refusal('kitchen_lot_not_from_this_request', 409);
        if (quantity! > kl.remaining || quantity! > l.issuedQty - l.returnedQty - l.wasteQty) throw new Refusal('waste_exceeds_unused', 409, { remaining: kl.remaining });
        const at = tx.now().toISOString(), prev = kl.discarded;
        if (!await tx.update('lots', kl.id, { version: kl.version }, { remaining: kl.remaining - quantity!, status: kl.remaining - quantity! ? kl.status : 'depleted', version: kl.version + 1,
          discarded: { quantity: (prev?.quantity ?? 0) + quantity!, reason: reason!, by: op.actor.personId, at } })) throw new Retry();
        const lines = fresh.lines.map(x => x.n === line ? { ...x, wasteQty: x.wasteQty + quantity! } : x);
        const set = { lines, waste: [...fresh.waste, { line: line!, quantity: quantity!, reason: redactNote(reason!, 250), by: op.actor.personId, at }], version: fresh.version + 1,
          history: [...fresh.history, { at, by: op.actor.personId, action: 'waste', detail: { line: line!, quantity: quantity! } }] };
        if (!await tx.update('materialRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, line: line!, quantity: quantity!, wasteReason: redactText(reason!) }));
        return { request: { ...fresh, ...set } };
      });
    },
    // Reconciliation per line: issued = consumed (production batches of the plan) + returned + waste + still in the kitchen. Close only when nothing is left unexplained in the kitchen.
    async reconcileMaterial(session: string, id: string) {
      const op = await operation(session, 'stores.material.read');
      const { temple, place } = await readOwn(op);
      const mr = uuidPattern.test(id) ? await store.get('materialRequests', id) : null;
      if (!mr || mr.institution !== temple.id) return refuse(op, 'material_request_not_found', 404, place);
      const batches = await store.find('batches', { institution: temple.id, planId: mr.planId }, 2000);
      const issues = await store.find('storeIssues', { institution: temple.id }, 10000);
      const lines = await Promise.all(mr.lines.map(async l => {
        const kitchenLotIds = new Set(issues.filter(i => l.issueIds.includes(i.id) && i.kitchenLotId).map(i => i.kitchenLotId!));
        const consumed = sum(batches.flatMap(b => b.lotsUsed.filter(u => kitchenLotIds.has(u.lotId) && u.ingredientId === l.ingredientId)), u => u.quantity);
        const stillInKitchen = l.issuedQty - consumed - l.returnedQty - l.wasteQty;
        return { n: l.n, ingredient: l.ingredientName, unit: l.unit, required: l.required, reservedOutstanding: sum(l.reserved, r => r.quantity), issued: l.issuedQty, consumed, returned: l.returnedQty, waste: l.wasteQty, stillInKitchen,
          balanced: stillInKitchen >= 0, shortOfRequirement: Math.max(0, l.required - l.issuedQty) };
      }));
      const pendingReturns = mr.returns.filter(r => r.status === 'awaiting_quality').length;
      return { request: mr, lines, pendingReturns, canClose: lines.every(x => x.balanced && x.stillInKitchen === 0) && pendingReturns === 0 };
    },
    async closeMaterialRequest(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.material.close');
      const doc = typeof body.materialRequest === 'string' && uuidPattern.test(body.materialRequest) ? await store.get('materialRequests', body.materialRequest) : null;
      const place = doc ? placeOf(doc) : null;
      await require(op, [K_STOCK, P.issue], place, doc?.id);
      return guarded(op, place!, doc!.id, async tx => {
        const fresh = (await tx.get('materialRequests', doc!.id))!;
        if (!['partly_issued', 'issued'].includes(fresh.status)) throw new Refusal('material_request_not_open', 409, { status: fresh.status });
        const batches = await tx.find('batches', { institution: fresh.institution, planId: fresh.planId }), issues = await tx.find('storeIssues', { institution: fresh.institution });
        for (const l of fresh.lines) {
          const kIds = new Set(issues.filter(i => l.issueIds.includes(i.id) && i.kitchenLotId).map(i => i.kitchenLotId!));
          const consumed = sum(batches.flatMap(b => b.lotsUsed.filter(u => kIds.has(u.lotId) && u.ingredientId === l.ingredientId)), u => u.quantity);
          if (l.issuedQty - consumed - l.returnedQty - l.wasteQty !== 0) throw new Refusal('material_still_in_kitchen', 409, { line: l.n, unexplained: l.issuedQty - consumed - l.returnedQty - l.wasteQty });
          for (const r of l.reserved) { const cur = (await tx.get('storesLots', r.storesLotId))!; if (!await tx.update('storesLots', cur.id, { version: cur.version }, { reservedQty: Math.max(0, (cur.reservedQty ?? 0) - r.quantity), version: cur.version + 1 })) throw new Retry(); }
        }
        if (fresh.returns.some(r => r.status === 'awaiting_quality')) throw new Refusal('returns_awaiting_quality', 409);
        const at = tx.now().toISOString();
        const set = { status: 'closed' as const, lines: fresh.lines.map(l => ({ ...l, reserved: [] })), version: fresh.version + 1, history: [...fresh.history, { at, by: op.actor.personId, action: 'closed' }] };
        if (!await tx.update('materialRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, closed: true }));
        return { ...fresh, ...set };
      });
    },

    // ---------- independent verification of a delivery ----------
    // A person who did not receive the goods counts them. A matching count releases the hold; a different count disputes the delivery until an approver resolves it.
    async verifyReceipt(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.receipt.verify');
      const doc = typeof body.receipt === 'string' && uuidPattern.test(body.receipt) ? await store.get('goodsReceipts', body.receipt) : null;
      const place = doc ? placeOf(doc) : null;
      await require(op, [K_STOCK, 'slot.configure', P.approve], place, doc?.id);
      const counted = intIn(body.counted, 0), note = text(body.note ?? body.reason, 5, 250);
      if (counted === null || !note) return refuse(op, !note ? 'note_required' : 'invalid_quantity', 400, place!, doc!.id, { field: !note ? 'note_required' : 'invalid_quantity' });
      if (doc!.receivedBy === op.actor.personId) return refuse(op, 'self_verification_refused', 403, place!, doc!.id, { number: doc!.number });
      return guarded(op, place!, doc!.id, async tx => {
        const fresh = (await tx.get('goodsReceipts', doc!.id))!;
        if (fresh.verification?.status !== 'pending') throw new Refusal('receipt_not_awaiting_verification', 409, { status: fresh.verification?.status ?? 'none' });
        const lot = (await tx.get('storesLots', fresh.storesLotId!))!, at = tx.now().toISOString(), ok = counted === fresh.acceptedQty;
        if (ok && !await tx.update('storesLots', lot.id, { version: lot.version }, { unverifiedQty: Math.max(0, (lot.unverifiedQty ?? 0) - fresh.acceptedQty), version: lot.version + 1 })) throw new Retry();
        const verification = { status: ok ? 'confirmed' as const : 'disputed' as const, by: op.actor.personId, at, counted: counted!, note: redactNote(note!, 250) };
        if (!await tx.update('goodsReceipts', fresh.id, {}, { verification })) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, counted: counted!, accepted: fresh.acceptedQty, outcome: verification.status, note: redactText(note!) }));
        return { receipt: { ...fresh, verification }, matches: ok };
      });
    },
    // An approver closes a disputed delivery: the counted quantity becomes the accepted one (the difference is written down against the lot as a count adjustment) and the hold ends.
    async resolveDispute(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.receipt.resolve');
      const doc = typeof body.receipt === 'string' && uuidPattern.test(body.receipt) ? await store.get('goodsReceipts', body.receipt) : null;
      const place = doc ? placeOf(doc) : null;
      const extra = { initiatorPersonId: doc?.verification?.by ?? doc?.receivedBy, amountMinor: 0 };
      await require(op, [P.approve], place, doc?.id, extra);
      decide(op, P.approve, place!, extra);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place!, doc!.id, { field: 'reason_required' });
      return guarded(op, place!, doc!.id, async tx => {
        const fresh = (await tx.get('goodsReceipts', doc!.id))!;
        if (fresh.verification?.status !== 'disputed') throw new Refusal('receipt_not_disputed', 409, { status: fresh.verification?.status ?? 'none' });
        const lot = (await tx.get('storesLots', fresh.storesLotId!))!, at = tx.now().toISOString(), counted = fresh.verification.counted ?? 0, diff = counted - fresh.acceptedQty;
        if (counted > fresh.acceptedQty) throw new Refusal('count_above_accepted', 409, { counted, accepted: fresh.acceptedQty });
        const left = lot.onHand + diff;
        if (left < 0) throw new Refusal('insufficient_stores_stock', 409);
        if (!await tx.update('storesLots', lot.id, { version: lot.version }, { unverifiedQty: Math.max(0, (lot.unverifiedQty ?? 0) - fresh.acceptedQty), onHand: left, countAdjustedQty: (lot.countAdjustedQty ?? 0) + diff,
          locations: { ...balancesOf(lot), [mainLocation]: (balancesOf(lot)[mainLocation] ?? 0) + diff }, status: left ? 'available' : 'depleted', version: lot.version + 1 })) throw new Retry();
        const verification = { ...fresh.verification, status: 'resolved' as const, resolution: { by: op.actor.personId, at, reason: redactNote(reason!, 250), writtenDown: -diff } };
        if (!await tx.update('goodsReceipts', fresh.id, {}, { verification })) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, resolved: true, writtenDown: -diff, decisionReason: redactText(reason!) }));
        return { receipt: { ...fresh, verification } };
      });
    },

    // ---------- governed disposal / damage / loss ----------
    async proposeDisposal(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.disposal.propose');
      const lot0 = typeof body.storesLot === 'string' && uuidPattern.test(body.storesLot) ? await store.get('storesLots', body.storesLot) : null;
      const place = lot0 ? placeOf(lot0) : null;
      await require(op, [P.receive, P.issue], place, lot0?.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const kind = body.kind === 'damage' || body.kind === 'expired' || body.kind === 'loss' || body.kind === 'disposal' ? body.kind : null;
      const quantity = intIn(body.quantity, 1), reason = text(body.reason, 5, 250);
      const location = body.location === undefined || body.location === '' ? mainLocation : typeof body.location === 'string' && /^[a-z0-9][a-z0-9-]{1,23}$/.test(body.location) ? body.location : null;
      const evidenceRef = body.evidenceRef === undefined || body.evidenceRef === '' ? undefined : refPattern.test(String(body.evidenceRef).trim()) ? String(body.evidenceRef).trim() : null;
      const invalid = !requestKey ? 'request_key_required' : !kind ? 'invalid_kind' : !quantity ? 'invalid_quantity' : !reason ? 'reason_required' : !location ? 'invalid_location' : evidenceRef === null ? 'invalid_evidence_reference' : null;
      if (invalid) return refuse(op, invalid, 400, place!, lot0!.id, { field: invalid });
      const print = fingerprint({ lot: lot0!.id, kind, quantity, location });
      return guarded(op, place!, lot0!.id, async tx => {
        await gateFor(tx, lot0!.institution, !!lot0!.goods);
        const [existing] = await tx.find('storeDisposals', { institution: lot0!.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.proposedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          return { disposal: existing, replayed: true };
        }
        const lot = (await tx.get('storesLots', lot0!.id))!, avail = balancesOf(lot)[location!] ?? 0;
        await assertNotUnderStocktake(tx, lot.institution, lot.id);
        if (location === returnsLocation) throw new Refusal('use_return_verification', 409);
        if (quantity! > avail) throw new Refusal('insufficient_stores_stock', 409, { available: avail });
        if (kind === 'expired' && !(lot.expiresOn && lot.expiresOn < istDay(tx.now()))) throw new Refusal('lot_not_expired', 409);
        const pending = (await tx.find('storeDisposals', { institution: lot.institution, storesLotId: lot.id })).filter(x => x.status === 'pending');
        if (sum(pending, x => x.quantity) + quantity! > lot.onHand) throw new Refusal('disposal_exceeds_stock', 409);
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, lot.institution, 'DSP');
        const disposal: StoreDisposal = { id: randomUUID(), institution: lot.institution, jurisdiction: lot.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, storesLotId: lot.id, supplierLot: lot.supplierLot,
          ingredientName: lot.ingredientName, unit: lot.unit, kind: kind!, quantity: quantity!, location: location!, reason: redactNote(reason!, 250), ...(evidenceRef ? { evidenceRef } : {}), status: 'pending', proposedBy: op.actor.personId,
          proposedAt: at, pending: true, version: 1, ...synthetic(op) };
        if (await tx.insert('storeDisposals', disposal) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place!, disposal.id, { number, kind: kind!, quantity: quantity!, storesLot: lot.id, supplierLot: lot.supplierLot }));
        return { disposal, replayed: false };
      });
    },
    async decideDisposal(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.disposal.decide');
      const doc = typeof body.disposal === 'string' && uuidPattern.test(body.disposal) ? await store.get('storeDisposals', body.disposal) : null;
      const place = doc ? placeOf(doc) : null;
      const extra = { initiatorPersonId: doc?.proposedBy, amountMinor: 0 };
      if (doc && doc.proposedBy === op.actor.personId && can(op, P.approve, place!, { ...extra, initiatorPersonId: doc.proposedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, doc.id);
      await require(op, [P.approve], place, doc?.id ?? (typeof body.disposal === 'string' ? body.disposal.slice(0, 64) : undefined), extra);
      const authority = decide(op, P.approve, place!, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_decision', 400, place!, doc!.id);
      return guarded(op, place!, doc!.id, async tx => {
        const fresh = (await tx.get('storeDisposals', doc!.id))!;
        if (fresh.status !== 'pending') throw new Refusal('disposal_already_decided', 409, { status: fresh.status });
        const at = tx.now().toISOString(), outcome = decision === 'approve' ? 'approved' as const : 'rejected' as const;
        if (outcome === 'approved') {
          const lot = (await tx.get('storesLots', fresh.storesLotId))!, bal = balancesOf(lot), here = bal[fresh.location] ?? 0;
          await assertNotUnderStocktake(tx, lot.institution, lot.id);
          if (fresh.quantity > here || fresh.quantity > lot.onHand - (lot.reservedQty ?? 0) + 0 && fresh.quantity > lot.onHand) throw new Refusal('insufficient_stores_stock', 409, { available: here });
          if (fresh.quantity > lot.onHand - (lot.reservedQty ?? 0)) throw new Refusal('stock_reserved_for_requests', 409, { reserved: lot.reservedQty ?? 0 });
          const left = lot.onHand - fresh.quantity;
          if (!await tx.update('storesLots', lot.id, { version: lot.version }, { onHand: left, disposedQty: (lot.disposedQty ?? 0) + fresh.quantity, status: left ? 'available' : 'depleted',
            locations: { ...bal, [fresh.location]: here - fresh.quantity }, version: lot.version + 1 })) throw new Retry();
        }
        const set = { status: outcome, decision: { by: op.actor.personId, at, outcome, reason: reason!, authorityReference: authority?.authorityReference ?? '' }, version: fresh.version + 1 };
        if (!await tx.update('storeDisposals', fresh.id, { version: fresh.version }, { ...set }, ['pending'])) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, decision: outcome, quantity: fresh.quantity, kind: fresh.kind, decisionReason: redactText(reason!) }));
        return { ...fresh, ...set, pending: undefined };
      });
    },

    // ---------- Phase 6 kitchen stock: recognised once ----------
    // Every direct (Phase 6) kitchen lot with stock left is recognised exactly once; the kitchen lot keeps its identity, expiry and usage history; no purchase or cost is created.
    async recogniseKitchenStock(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.opening.recognise');
      const institution = op.actor.assignment?.institution;
      const temple = institution && assignmentWorkspace(op.actor.assignment!.role) === 'temple' ? await options.registry.temple(institution) : null;
      if (!temple) return refuse(op, 'assignment_required', 403);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const extra = { initiatorPersonId: 'opening:' + op.actor.personId, amountMinor: 0 };
      await require(op, [P.approve], place, temple.id, extra);
      const runRef = typeof body.runRef === 'string' && refPattern.test(body.runRef.trim()) ? body.runRef.trim() : null;
      if (!runRef) return refuse(op, 'run_reference_required', 400, place, undefined, { field: 'run_reference_required' });
      decide(op, P.approve, place, extra);
      return guarded(op, place, temple.id, async tx => {
        await gateFor(tx, temple.id, false);
        const lots = (await tx.find('lots', { institution: temple.id })).filter(l => !l.source && l.status !== 'discarded');
        const code = (await options.registry.temple(temple.id))?.registryCode ?? temple.id, at = tx.now().toISOString();
        const recognised: StoreOpeningBalance[] = [], skipped: { lot: string; reason: string }[] = [];
        for (const k of lots) {
          if (k.ackRequired && !k.acknowledgement) { skipped.push({ lot: k.lotCode, reason: 'awaiting_acknowledgement' }); continue; }
          if (k.remaining <= 0) { skipped.push({ lot: k.lotCode, reason: 'nothing_remaining' }); continue; }
          const ob: StoreOpeningBalance = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, kitchenLotId: k.id, migrationRef: `OB/${code}/${k.ingredientId.slice(0, 8)}/${k.lotCode}`,
            ingredientId: k.ingredientId, ingredientName: k.ingredientName, unit: k.unit, lotCode: k.lotCode, supplier: k.supplier, expiresOn: k.expiresOn, receivedQty: k.receivedQty,
            consumedQty: sum(k.usage, u => u.quantity), discardedQty: k.discarded?.quantity ?? 0, recognisedQty: k.remaining, location: 'kitchen', valuation: 'unavailable', recognisedBy: op.actor.personId, recognisedAt: at, runRef, ...synthetic(op) };
          if (await tx.insert('storeOpeningBalances', ob) === 'duplicate') { skipped.push({ lot: k.lotCode, reason: 'already_recognised' }); continue; }
          recognised.push(ob);
        }
        await tx.append(event(op, 'allowed', place, temple.id, { runRef, recognised: recognised.length, skipped: skipped.length, quantity: sum(recognised, r => r.recognisedQty) }));
        const all = await tx.find('storeOpeningBalances', { institution: temple.id });
        return { runRef, recognised, skipped, totalRecognised: all.length, alreadyRecognisedBefore: skipped.filter(s => s.reason === 'already_recognised').length };
      });
    },
    // Phase 7 valuation: cost of recognised kitchen stock is unknown until an approver records it (a different person from the one who recognised the stock). Unknown cost is never treated as zero.
    async recordOpeningCost(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.opening.cost');
      const institution = op.actor.assignment?.institution;
      const temple = institution && assignmentWorkspace(op.actor.assignment!.role) === 'temple' ? await options.registry.temple(institution) : null;
      if (!temple) return refuse(op, 'assignment_required', 403);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      // The cost is copied from the supplier's original bill by whoever records bills (procurement or accounts); it is never the person who recognised the stock.
      await require(op, ['contract.invoice.record'], place, temple.id);
      const reference = typeof body.reference === 'string' && refPattern.test(body.reference.trim()) ? body.reference.trim() : null, reason = text(body.reason, 5, 250);
      const rupees = typeof body.unitCost === 'string' || typeof body.unitCost === 'number' ? String(body.unitCost).trim() : '';
      const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(rupees); const unitCostMinor = m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0) : null;
      const id = typeof body.opening === 'string' && uuidPattern.test(body.opening) ? body.opening : null;
      const invalid = !id ? 'opening_required' : !reference ? 'reference_required' : !reason ? 'reason_required' : !unitCostMinor ? 'invalid_cost' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      return guarded(op, place, id!, async tx => {
        const o = await tx.get('storeOpeningBalances', id!);
        if (!o || o.institution !== temple.id) throw new Refusal('not_found', 404);
        if (o.recognisedBy === op.actor.personId) throw new Refusal('self_approval_refused', 403);
        if (o.valuation === 'recorded') throw new Refusal('cost_already_recorded', 409);
        const at = tx.now().toISOString();
        if (!await tx.update('storeOpeningBalances', o.id, { valuation: 'unavailable' }, { valuation: 'recorded', unitCostMinor: unitCostMinor!, costRecord: { by: op.actor.personId, at, reference: reference!, reason: reason! } })) throw new Retry();
        await tx.append(event(op, 'allowed', place, o.id, { migrationRef: o.migrationRef, unitCostMinor: unitCostMinor!, reference: reference! }));
        return { opening: { ...o, valuation: 'recorded' as const, unitCostMinor: unitCostMinor! } };
      });
    },
    // Migration reconciliation report: per recognised kitchen lot, what was recognised versus what the kitchen lot still holds.
    async openingReport(session: string) {
      const op = await operation(session, 'stores.opening.read');
      const { temple, place } = await readOwn(op);
      const [openings, lots] = await Promise.all([store.find('storeOpeningBalances', { institution: temple.id }, 10000), store.find('lots', { institution: temple.id }, 10000)]);
      const rows = openings.map(o => { const k = lots.find(l => l.id === o.kitchenLotId); return { ...o, remainingNow: k?.remaining ?? 0, consumedSince: Math.max(0, o.recognisedQty - (k?.remaining ?? 0) - (k?.discarded ? k.discarded.quantity - o.discardedQty : 0)),
        identityOk: !!k && k.receivedQty === o.receivedQty && k.lotCode === o.lotCode && k.expiresOn === o.expiresOn }; });
      const unrecognised = lots.filter(l => !l.source && l.status !== 'discarded' && l.remaining > 0 && !openings.some(o => o.kitchenLotId === l.id)).map(l => ({ lot: l.lotCode, ingredient: l.ingredientName, remaining: l.remaining }));
      await store.record(event(op, 'allowed', place, temple.id, { openings: rows.length }));
      return { temple, rows, unrecognised, recognisedTotal: sum(openings, o => o.recognisedQty) };
    },
    storesActive: (institution: string) => storesActive(store, institution),
    templeLedger,
    movementsOf,
  };
}
export type StoresLedger = ReturnType<typeof makeStoresLedger>;
export type { StockLot };

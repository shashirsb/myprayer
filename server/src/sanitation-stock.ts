// Cleaning consumables (module 12, SN-15). Items (phenyl, disinfectant, brooms, bags) with a unit and a low-stock level; the storekeeper (the module 7
// permissions stores.receipt.record and stores.issue.record, held by the asset custodian) receives stock with its supplier lot, issues it to a sanitation
// round and accepts unused stock back; the round's cleaner (or crew member) records what was consumed; the storekeeper may correct a count with a
// reason up to a limit. Every change is a numbered move with its request key, and each move updates the item's counters under a version fence in the
// same transaction, so a retry replays and racing moves serialize and re-check the balance: stock never goes negative and nothing is counted twice.
//   onHand = received + returned + adjusted − issued         outstanding (per round) = issued − consumed − returned
// Why not the module 7 stores records themselves: they are tied to ingredients, purchase requests and the kitchen lot lineage; consumables have no
// purchase request or kitchen lot here, so this keeps module 7's permissions, numbering and reconciliation shape and its own lineage records.
import { randomUUID } from 'node:crypto';
import { Refusal, Retry, hospitalityCore, keyPattern, refPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import type { HospitalityStore, HospitalityTx, SanitationItem, SanitationMove, SanitationRound } from './hospitality-store.ts';
import { entry, fingerprint, intIn, upperCode } from './sanitation-ops-util.ts';
import type { SanitationSettings } from './sanitation-policy.ts';
import { sanitationPolicy } from './sanitation-policy.ts';
import type { makeSanitation } from './sanitation.ts';

type Ctx = ReturnType<typeof makeSanitation>['ctx'];
const P = sanitationPolicy.permissions;
const units = ['litre', 'kg', 'piece', 'packet', 'bottle', 'roll', 'bag'];

// Outstanding quantity per item for one round, from its moves.
export function outstandingOf(moves: Pick<SanitationMove, 'itemId' | 'itemCode' | 'type' | 'quantity'>[]) {
  const by = new Map<string, { itemId: string; itemCode: string; issued: number; consumed: number; returned: number }>();
  for (const m of moves) {
    const x = by.get(m.itemId) ?? { itemId: m.itemId, itemCode: m.itemCode, issued: 0, consumed: 0, returned: 0 };
    if (m.type === 'issue') x.issued += m.quantity; else if (m.type === 'consume') x.consumed += m.quantity; else if (m.type === 'return') x.returned += m.quantity;
    by.set(m.itemId, x);
  }
  return [...by.values()].map(x => ({ ...x, outstanding: x.issued - x.consumed - x.returned }));
}
// Reconciliation of one item against its moves: counters, balance and per-round outstanding.
export function reconcileItem(item: SanitationItem, moves: SanitationMove[]) {
  const sum = (t: SanitationMove['type']) => moves.filter(m => m.type === t).reduce((n, m) => n + m.quantity, 0);
  const received = sum('receipt'), issued = sum('issue'), consumed = sum('consume'), returned = sum('return'), adjusted = sum('adjust');
  const rounds = new Map<string, number>();
  for (const m of moves) if (m.roundId) rounds.set(m.roundId, (rounds.get(m.roundId) ?? 0) + (m.type === 'issue' ? m.quantity : m.type === 'consume' || m.type === 'return' ? -m.quantity : 0));
  const checks = {
    countersMatchMoves: item.receivedQty === received && item.issuedQty === issued && item.consumedQty === consumed && item.returnedQty === returned && item.adjustedQty === adjusted,
    balance: item.onHand === received + returned + adjusted - issued,
    notNegative: item.onHand >= 0,
    noRoundOverdrawn: [...rounds.values()].every(v => v >= 0),
    outstandingAdds: issued - consumed - returned === [...rounds.values()].reduce((n, v) => n + v, 0),
  };
  return { received, issued, consumed, returned, adjusted, onHand: item.onHand, outstanding: issued - consumed - returned, checks, ok: Object.values(checks).every(Boolean) };
}

export function makeSanitationStock(store: HospitalityStore, access: FundAccess, options: HospitalityOptions, ctx: Ctx) {
  const core = ctx.core;
  const { operation, event, refuse, guarded, placeOf, synthetic, activeIn } = core;
  const storekeeper = (op: Operation, place: { id: string; jurisdiction?: string }) => ctx.can(op, P.stockReceive, place) || ctx.can(op, P.stockIssue, place);
  const numberOf = async (tx: HospitalityTx, institution: string) => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'SANITATION-STK');
    return { seq, number: `${temple?.registryCode ?? institution}/STK/${String(seq).padStart(6, '0')}` };
  };
  const qtyOf = (v: unknown, s: SanitationSettings) => intIn(v, 1, s.maxMoveQuantity);

  // Phase 10: once Procurement and Stores is active, new consumable stock and issues belong to the Stores ledger (src/sanitation-materials.ts); this older ledger only
  // lets what was already issued be consumed, returned or corrected, and stays readable.
  const legacyClosed = async (tx: HospitalityTx, institution: string) => {
    if (((await tx.get('modules', `${institution}|procurement`))?.state ?? 'not_requested') === 'active') throw new Refusal('stores_ledger_in_use', 409);
  };
  async function createItem(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.stock.item.create');
    const { temple, place } = await core.ownTemple(op, [P.stockReceive]);
    const s = (await ctx.gate(op, temple, place)).settings;
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    const code = upperCode(body.code), name = text(body.name, 3, 80);
    const unit = typeof body.unit === 'string' && units.includes(body.unit) ? body.unit : null;
    const lowStockAt = body.lowStockAt === undefined || body.lowStockAt === '' ? 0 : intIn(body.lowStockAt, 0, s.maxMoveQuantity);
    const invalid = !s.consumablesEnabled ? 'consumables_not_enabled' : !requestKey ? 'request_key_required' : !code ? 'invalid_item_code' : !name ? 'name_required' : !unit ? 'invalid_unit' : lowStockAt === null ? 'invalid_low_stock' : null;
    if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
    const print = fingerprint({ code, name, unit, lowStockAt });
    return guarded(op, place, requestKey!, async tx => {
      await activeIn(tx, temple.id, 'sanitation');
      const [existing] = await tx.find('sanitationItems', { institution: temple.id, requestKey });
      if (!existing) await legacyClosed(tx, temple.id);
      if (existing) {
        if (fingerprint({ code: existing.code, name: existing.name, unit: existing.unit, lowStockAt: existing.lowStockAt }) !== print || existing.createdBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { item: existing.code });
        await tx.append(event(op, 'allowed', place, existing.id, { item: existing.id, itemCode: existing.code, replayed: true }));
        return { item: existing, replayed: true };
      }
      const at = op.at.toISOString();
      const item: SanitationItem = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, code: code!, name: name!, unit: unit!, lowStockAt: lowStockAt!, status: 'active', onHand: 0, receivedQty: 0,
        issuedQty: 0, consumedQty: 0, returnedQty: 0, adjustedQty: 0, low: (lowStockAt ?? 0) >= 0, version: 1, requestKey: requestKey!, createdBy: op.actor.personId, createdAt: at,
        history: [entry(op.actor.personId, at, 'created', { unit: unit!, lowStockAt: lowStockAt! })], ...synthetic(op) };
      if (await tx.insert('sanitationItems', item) === 'duplicate') throw new Refusal('item_code_taken', 409, { code: code! });
      await tx.append(event(op, 'allowed', place, item.id, { item: item.id, itemCode: item.code, unit: unit!, lowStockAt: lowStockAt! }));
      return { item, replayed: false };
    });
  }

  type MoveInput = { type: SanitationMove['type']; quantity: number; round?: SanitationRound; supplierLot?: string; reason?: string };
  // Apply one move to an item inside the caller's transaction (replay by request key, version fence, balance and outstanding checks, notification).
  async function applyMove(tx: HospitalityTx, op: Operation, s: SanitationSettings, temple: { id: string; registryCode?: string }, itemId: string, requestKey: string, print: string, m: MoveInput, place: { id: string; jurisdiction?: string }) {
    const [seen] = await tx.find('sanitationMoves', { institution: temple.id, requestKey });
    if (seen) {
      if (seen.fingerprint !== print || seen.by !== op.actor.personId) throw new Refusal('request_key_reused', 409, { move: seen.number });
      const item = (await tx.get('sanitationItems', seen.itemId))!;
      await tx.append(event(op, 'allowed', place, seen.id, { move: seen.id, moveNumber: seen.number, type: seen.type, itemCode: seen.itemCode, replayed: true }));
      return { move: seen, item, replayed: true as const };
    }
    const fresh = await tx.get('sanitationItems', itemId);
    if (!fresh || fresh.institution !== temple.id) throw new Refusal('item_not_found', 404);
    if (fresh.status !== 'active') throw new Refusal('item_retired', 409, { item: fresh.code });
    const at = op.at.toISOString();
    let onHand = fresh.onHand;
    const counters = { receivedQty: fresh.receivedQty, issuedQty: fresh.issuedQty, consumedQty: fresh.consumedQty, returnedQty: fresh.returnedQty, adjustedQty: fresh.adjustedQty };
    let roundMoves: SanitationMove[] = [];
    if (m.round) roundMoves = (await tx.find('sanitationMoves', { itemId: fresh.id, roundId: m.round.id }));
    const outstanding = outstandingOf(roundMoves).find(x => x.itemId === fresh.id)?.outstanding ?? 0;
    if (m.type === 'receipt') { onHand += m.quantity; counters.receivedQty += m.quantity; }
    else if (m.type === 'issue') {
      if (m.quantity > onHand) throw new Refusal('insufficient_stock', 409, { item: fresh.code, onHand, requested: m.quantity });
      onHand -= m.quantity; counters.issuedQty += m.quantity;
    } else if (m.type === 'consume') {
      if (m.quantity > outstanding) throw new Refusal('exceeds_issued_to_round', 409, { item: fresh.code, outstanding, requested: m.quantity });
      counters.consumedQty += m.quantity;
    } else if (m.type === 'return') {
      if (m.quantity > outstanding) throw new Refusal('exceeds_issued_to_round', 409, { item: fresh.code, outstanding, requested: m.quantity });
      const lastIssue = roundMoves.filter(x => x.type === 'issue').map(x => x.at).sort().at(-1);
      if (lastIssue && op.at.getTime() > Date.parse(lastIssue) + s.returnWindowHours * 3_600_000) throw new Refusal('return_window_closed', 409, { item: fresh.code });
      onHand += m.quantity; counters.returnedQty += m.quantity;
    } else {
      if (onHand + m.quantity < 0) throw new Refusal('insufficient_stock', 409, { item: fresh.code, onHand, requested: m.quantity });
      onHand += m.quantity; counters.adjustedQty += m.quantity;
    }
    const { seq, number } = await numberOf(tx, temple.id);
    const move: SanitationMove = { id: randomUUID(), institution: temple.id, jurisdiction: fresh.jurisdiction, number, seq, itemId: fresh.id, itemCode: fresh.code, type: m.type, quantity: m.quantity,
      ...(m.round ? { roundId: m.round.id, roundNumber: m.round.number } : {}), ...(m.supplierLot ? { supplierLot: m.supplierLot } : {}), ...(m.reason ? { reason: m.reason } : {}), requestKey, fingerprint: print,
      by: op.actor.personId, role: op.actor.assignment!.role, at, onHandAfter: onHand, ...synthetic(op) };
    const low = onHand <= fresh.lowStockAt;
    const set = { onHand, ...counters, low, version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, at, m.type, { quantity: m.quantity, onHand, move: number })] };
    if (!await tx.update('sanitationItems', fresh.id, { version: fresh.version }, set)) throw new Retry();
    if (await tx.insert('sanitationMoves', move) === 'duplicate') throw new Retry();
    if (low && !fresh.low) {
      const keepers = await ctx.holdersOf(await ctx.templeOf(temple.id), op.at, [P.stockReceive, P.stockIssue]);
      await ctx.notify(tx, s, fresh, 'low_stock', keepers, fresh.id + ':v' + set.version, { subject: { id: fresh.id, number: fresh.code }, title: `Low stock: ${fresh.name}`,
        body: `${fresh.name} (${fresh.code}) is down to ${onHand} ${fresh.unit}, at or below its low-stock level of ${fresh.lowStockAt}.` });
    }
    await tx.append(event(op, 'allowed', place, move.id, { move: move.id, moveNumber: number, type: m.type, item: fresh.id, itemCode: fresh.code, quantity: m.quantity, onHand,
      ...(m.round ? { round: m.round.id, roundNumber: m.round.number } : {}), ...(m.supplierLot ? { supplierLot: m.supplierLot } : {}), low }, 'sanitation.stock.' + m.type));
    return { move, item: { ...fresh, ...set }, replayed: false as const };
  }


  // Phase 10: recognise the balance still held in this older store on the Stores ledger, exactly once per item (the ingredient code SAN-<code> is the idempotency key; the
  // legacy balance goes to zero by a numbered adjustment, so there is never a second live balance). Stock already issued to rounds stays and is accounted for there.
  async function migrate(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.stock.migrate');
    const item0 = typeof body.item === 'string' && uuidPattern.test(body.item) ? await store.get('sanitationItems', body.item) : null;
    await ctx.require(op, [P.stockReceive], item0 ? placeOf(item0) : null, typeof body.item === 'string' ? body.item.slice(0, 64) : undefined);
    const item = item0!, place = placeOf(item), temple = await ctx.templeOf(item.institution), s = (await ctx.gate(op, temple, place)).settings;
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    if (!requestKey) return refuse(op, 'request_key_required', 400, place, item.id, { field: 'request_key_required' });
    return guarded(op, place, item.id, async tx => {
      await activeIn(tx, item.institution, 'sanitation');
      const [seen] = await tx.find('sanitationMoves', { institution: item.institution, requestKey });
      if (seen) return { item: (await tx.get('sanitationItems', item.id))!, move: seen, replayed: true as const };
      if (((await tx.get('modules', `${item.institution}|procurement`))?.state ?? 'not_requested') !== 'active') throw new Refusal('stores_not_active', 409);
      const fresh = (await tx.get('sanitationItems', item.id))!;
      if (fresh.onHand <= 0) throw new Refusal('nothing_to_migrate', 409, { item: fresh.code });
      const factor = fresh.unit === 'litre' || fresh.unit === 'kg' ? 1000 : 1, unit = fresh.unit === 'litre' ? 'ml' as const : fresh.unit === 'kg' ? 'g' as const : 'piece' as const;
      const at = tx.now().toISOString(), code = 'SAN-' + fresh.code;
      let ingredient = (await tx.find('ingredients', { institution: fresh.institution, code }))[0];
      if (!ingredient) {
        ingredient = { id: randomUUID(), institution: fresh.institution, ...(fresh.jurisdiction ? { jurisdiction: fresh.jurisdiction } : {}), code, name: fresh.name, unit, status: 'active', createdBy: op.actor.personId, createdAt: at, ...synthetic(op) };
        if (await tx.insert('ingredients', ingredient) === 'duplicate') throw new Retry();
      }
      const qty = fresh.onHand * factor, ref = `MIGR-${fresh.code}`;
      const lot = { id: randomUUID(), institution: fresh.institution, ...(fresh.jurisdiction ? { jurisdiction: fresh.jurisdiction } : {}), ingredientId: ingredient.id, ingredientName: ingredient.name, unit, supplierLot: ref,
        supplier: 'Migrated from the cleaning store', acceptedQty: qty, issuedQty: 0, onHand: qty, status: 'available' as const,
        receipts: [{ receiptId: randomUUID(), number: ref, requestId: fresh.id, requestNumber: fresh.code, supplierRef: ref, quantity: qty, at }], issues: [], version: 1, createdAt: at, ...synthetic(op) };
      if (await tx.insert('storesLots', lot) === 'duplicate') throw new Retry();
      const done = await applyMove(tx, op, s, temple, fresh.id, requestKey, fingerprint({ migrate: fresh.id, qty }), { type: 'adjust', quantity: -fresh.onHand, reason: 'Migrated to the Stores ledger as ' + ref }, place);
      await tx.append(event(op, 'allowed', place, fresh.id, { item: fresh.code, migratedQty: fresh.onHand, storesQty: qty, storesLot: lot.id, ingredient: code }, 'sanitation.stock.migrate'));
      return { ...done, storesLot: lot, ingredient };
    });
  }

  // The shared write path of receive, issue, consume, return and adjust: validate, authorize by type, then one guarded transaction.
  async function move(session: string, type: SanitationMove['type'], body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.stock.' + type);
    const item0 = typeof body.item === 'string' && uuidPattern.test(body.item) ? await store.get('sanitationItems', body.item) : null;
    const round0 = typeof body.round === 'string' && uuidPattern.test(body.round) ? await store.get('sanitationRounds', body.round) : null;
    const place0 = item0 ? placeOf(item0) : null;
    const wanted = type === 'issue' ? [P.stockIssue] : type === 'consume' ? [P.perform] : [P.stockReceive];
    await ctx.require(op, wanted, place0, typeof body.item === 'string' ? body.item.slice(0, 64) : undefined);
    const item = item0!, place = placeOf(item);
    const temple = await ctx.templeOf(item.institution);
    const s = (await ctx.gate(op, temple, place)).settings;
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    const needsRound = type === 'issue' || type === 'consume' || type === 'return';
    if (needsRound && (!round0 || round0.institution !== item.institution)) return refuse(op, round0 ? 'round_not_found' : 'round_required', round0 ? 404 : 400, place, item.id);
    const round = round0 && needsRound ? round0 : undefined;
    const supplierLot = type === 'receipt' ? (typeof body.supplierLot === 'string' && refPattern.test(body.supplierLot.trim()) ? body.supplierLot.trim() : null) : undefined;
    const delta = type === 'adjust' ? intIn(body.delta, -s.maxAdjustmentQuantity, s.maxAdjustmentQuantity) : undefined;
    const quantity = type === 'adjust' ? (delta === null || delta === 0 ? null : delta!) : qtyOf(body.quantity, s);
    const reason = type === 'adjust' ? text(body.reason, 5, 250) : undefined;
    const invalid = !s.consumablesEnabled ? 'consumables_not_enabled' : !requestKey ? 'request_key_required' : quantity === null || quantity === undefined ? (type === 'adjust' ? 'invalid_adjustment' : 'invalid_quantity')
      : type === 'receipt' && !supplierLot ? 'supplier_lot_required' : type === 'adjust' && !reason ? 'reason_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, item.id, { field: invalid });
    // Consumption belongs to the person assigned to the round; issues and returns to the storekeeper (they cannot consume).
    if (type === 'consume' && !ctx.mineOf(op, round!)) return refuse(op, 'not_round_assignee', 403, place, round!.id);
    if (needsRound && type === 'issue' && ctx.finished(round!)) return refuse(op, 'round_finished', 409, place, round!.id);
    const print = fingerprint({ type, item: item.id, round: round?.id ?? null, quantity, supplierLot: supplierLot ?? null, reason: reason ?? null });
    return guarded(op, place, requestKey!, async tx => {
      await activeIn(tx, item.institution, 'sanitation', type === 'consume' || type === 'return' ? ['suspended'] : []);
      if (round) {
        const r = await tx.get('sanitationRounds', round.id);
        if (!r || r.institution !== item.institution) throw new Refusal('round_not_found', 404);
        if (type === 'issue' && ctx.finished(r)) throw new Refusal('round_finished', 409);
        if (type === 'consume' && r.status === 'cancelled') throw new Refusal('round_finished', 409);
      }
      if ((type === 'receipt' || type === 'issue') && !(await tx.find('sanitationMoves', { institution: item.institution, requestKey: requestKey! }))[0]) await legacyClosed(tx, item.institution);
      return applyMove(tx, op, s, temple, item.id, requestKey!, print, { type, quantity: quantity!, ...(round ? { round } : {}), ...(supplierLot ? { supplierLot } : {}), ...(reason ? { reason } : {}) }, place);
    });
  }

  // ---- Reads: the storekeeper and temple readers see items, moves, low stock and reconciliation; a cleaner sees what was issued to their own round. ----
  async function overview(session: string) {
    const op = await operation(session, 'sanitation.stock.list');
    const { temple, place } = await ctx.myTemple(op);
    if (!ctx.fullReader(op, place) && !storekeeper(op, place)) return refuse(op, 'permission_denied', 403, place, temple.id);
    const [items, moves, rounds] = await Promise.all([store.find('sanitationItems', { institution: temple.id }, 2000), store.find('sanitationMoves', { institution: temple.id }, 20000),
      store.find('sanitationRounds', { institution: temple.id, status: ['scheduled', 'submitted', 'action_required', 'reinspection_due', 'reopened'] }, 5000)]);
    const eff = await ctx.settingsOf(temple);
    await store.record(event(op, 'allowed', place, temple.id, { items: items.length, moves: moves.length }));
    const rows = items.sort((a, b) => a.code.localeCompare(b.code)).map(i => ({ ...i, reconcile: reconcileItem(i, moves.filter(m => m.itemId === i.id)) }));
    return { temple, personId: op.actor.personId, items: rows, low: rows.filter(i => i.status === 'active' && i.low).map(i => ({ id: i.id, code: i.code, name: i.name, onHand: i.onHand, lowStockAt: i.lowStockAt, unit: i.unit })),
      moves: moves.sort((a, b) => b.at.localeCompare(a.at) || b.seq - a.seq).slice(0, 100),
      rounds: rounds.sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map(r => ({ id: r.id, number: r.number, areaCode: r.areaCode, day: r.day, start: r.start, status: r.status })),
      settings: eff.settings, sources: eff.sources, units, can: { create: ctx.can(op, P.stockReceive, place), receive: ctx.can(op, P.stockReceive, place), issue: ctx.can(op, P.stockIssue, place) } };
  }
  async function item(session: string, id: string) {
    const op = await operation(session, 'sanitation.stock.item.read');
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('sanitationItems', id) : null;
    const place = doc ? placeOf(doc) : null;
    if (!doc || !place || (!ctx.fullReader(op, place) && !storekeeper(op, place))) return refuse(op, 'permission_denied', 403, place ?? undefined, place ? doc!.id : undefined);
    const moves = (await store.find('sanitationMoves', { itemId: doc.id }, 20000)).sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
    await store.record(event(op, 'allowed', place, doc.id, { item: doc.id, itemCode: doc.code, moves: moves.length }));
    const rounds = new Map<string, { roundId: string; roundNumber: string }>();
    for (const m of moves) if (m.roundId) rounds.set(m.roundId, { roundId: m.roundId, roundNumber: m.roundNumber! });
    const lineage = [...rounds.values()].map(r => ({ ...r, ...(outstandingOf(moves.filter(m => m.roundId === r.roundId))[0] ?? { issued: 0, consumed: 0, returned: 0, outstanding: 0 }) }));
    return { item: doc, moves, lineage, reconcile: reconcileItem(doc, moves), events: await ctx.lineageEvents(doc.institution, new Set([doc.id, ...moves.map(m => m.id)])) };
  }
  // What was issued to, consumed on and returned from one round (for the round drawer): readers see all, the round's own cleaner sees theirs.
  async function roundStock(session: string, roundId: string) {
    const op = await operation(session, 'sanitation.stock.round');
    const round = typeof roundId === 'string' && uuidPattern.test(roundId) ? await store.get('sanitationRounds', roundId) : null;
    const place = round ? placeOf(round) : null;
    const allowed = !!round && !!place && (ctx.fullReader(op, place) || storekeeper(op, place) || ctx.mineOf(op, round));
    if (!round || !place || !allowed) return refuse(op, 'permission_denied', 403, place ?? undefined, place ? round!.id : undefined);
    const moves = (await store.find('sanitationMoves', { roundId: round.id }, 2000)).sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
    const items = await Promise.all([...new Set(moves.map(m => m.itemId))].map(id => store.get('sanitationItems', id)));
    const eff = await ctx.settingsOf(await ctx.templeOf(round.institution));
    const active = (await store.find('sanitationItems', { institution: round.institution, status: 'active' }, 500)).map(i => ({ id: i.id, code: i.code, name: i.name, unit: i.unit, onHand: i.onHand }));
    return { round: { id: round.id, number: round.number, status: round.status }, moves, outstanding: outstandingOf(moves).map(o => ({ ...o, name: items.find(i => i?.id === o.itemId)?.name ?? o.itemCode, unit: items.find(i => i?.id === o.itemId)?.unit ?? '' })),
      items: active, enabled: eff.settings.consumablesEnabled, can: { issue: ctx.can(op, P.stockIssue, place) && !ctx.finished(round), return: ctx.can(op, P.stockReceive, place), consume: ctx.mineOf(op, round) && !ctx.finished(round) && ctx.can(op, P.perform, place) } };
  }
  return { createItem, receive: (s: string, b: Record<string, unknown>) => move(s, 'receipt', b), issue: (s: string, b: Record<string, unknown>) => move(s, 'issue', b),
    consume: (s: string, b: Record<string, unknown>) => move(s, 'consume', b), returnStock: (s: string, b: Record<string, unknown>) => move(s, 'return', b), adjust: (s: string, b: Record<string, unknown>) => move(s, 'adjust', b),
    overview, item, roundStock, migrate };
}

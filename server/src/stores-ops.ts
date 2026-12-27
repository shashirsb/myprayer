// Procurement and stores, M07-02 (pre-GCP batch 2): quality checks, returns to the supplier, transfers between store locations, stock counts
// with independently approved adjustments, and the kitchen's acknowledgement of each issue. Same rules as src/stores.ts: one transaction per
// change with its evidence (allowed and refused), request keys for retries, lots fenced by version, records of one temple only, and the module
// gate of PS-6 (kitchen ingredients: prasada; other goods: prasada or procurement). The quantity identities (src/stores.ts reconcileLot) hold after every movement:
//     accepted + count adjustments = on hand + issued + returned;   on hand = stock at the locations + in transit.
// Roles (engineering proposal, PS-7 … PS-10; no new roles):
//   - QC: the kitchen lead (meal.hygiene.record), never a person who received the lot; hold or fail stops issues, pass releases.
//   - Returns and counts: the storekeeper (stores.receipt.record); transfers: dispatched by a storekeeper with stores.issue.record, received
//     at the destination by a different storekeeper (stores.receipt.record).
//   - Count adjustments: approved or rejected by a different person with purchase.request.approve and a current authority instrument; an
//     adjustment applies only if the book at that location is still what was counted against (otherwise recount).
//   - Issue acknowledgement: the kitchen lead (meal.stock.record), never the issuer; a short receipt is recorded as a discrepancy (resolution
//     is a departmental decision, PS-10).
import { assertNotUnderStocktake } from './stores-hold.ts';
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { toPaise } from './fund-policy.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, refPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx, StoreMovement, StoresLot } from './hospitality-store.ts';
import { balancesOf, mainLocation, storesGate } from './stores.ts';
import { storesPolicy } from './stores-policy.ts';

const P = storesPolicy.permissions;
const QC = 'meal.hygiene.record', ACK = 'meal.stock.record';
const locationPattern = /^[a-z0-9][a-z0-9-]{1,23}$/;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const qty = (value: unknown, min: number) => { const n = Number(value); return value !== '' && value !== null && value !== undefined && Number.isInteger(n) && n >= min && n <= storesPolicy.maxQuantity ? n : null; };
const locationOf = (v: unknown) => v === undefined || v === '' ? mainLocation : typeof v === 'string' && locationPattern.test(v.trim()) ? v.trim() : null;

export function makeStoresOps(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, placeOf, synthetic, activeIn, decide, reasonFor } = core;
  const gateFor = storesGate(activeIn);
  const numberFor = async (tx: HospitalityTx, institution: string, series: 'QC' | 'RTS' | 'TRF' | 'CNT') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'STORES-' + series);
    return `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}`;
  };
  async function lotFor(op: Operation, id: unknown, permissions: string[], extra?: Record<string, unknown>) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('storesLots', id) : null;
    await require(op, permissions, doc ? placeOf(doc) : null, typeof id === 'string' ? id.slice(0, 64) : undefined, extra);
    return { lot: doc!, place: placeOf(doc!) };
  }
  // A replayed request key returns the movement it made; a different payload or person under the key is refused.
  async function replay(tx: HospitalityTx, op: Operation, place: Place, institution: string, requestKey: string, print: string) {
    const [existing] = await tx.find('storeMovements', { institution, requestKey });
    if (!existing) return null;
    if (existing.fingerprint !== print || existing.by !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
    await tx.append(event(op, 'allowed', place, existing.id, { number: existing.number, replayed: true }));
    return { movement: existing, replayed: true };
  }
  async function saveLot(tx: HospitalityTx, lot: StoresLot, set: Partial<StoresLot>) {
    if (!await tx.update('storesLots', lot.id, { version: lot.version }, { ...set, version: lot.version + 1 })) throw new Retry();
    return { ...lot, ...set, version: lot.version + 1 } as StoresLot;
  }
  const base = (lot: StoresLot, op: Operation, requestKey: string, print: string, at: string, number: string) => ({ id: randomUUID(), institution: lot.institution, jurisdiction: lot.jurisdiction,
    number, requestKey, fingerprint: print, storesLotId: lot.id, supplierLot: lot.supplierLot, ingredientName: lot.ingredientName, unit: lot.unit, by: op.actor.personId, at, ...synthetic(op) });

  return {
    // ---- Quality check of a stores lot: hold, pass or fail (PS-7). ----
    async qualityCheck(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.qc.record');
      const { lot, place } = await lotFor(op, body.storesLot, [QC]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const result = body.result === 'held' || body.result === 'passed' || body.result === 'failed' ? body.result : null;
      const note = text(body.note, 5, 200);
      const certificateRef = body.certificateRef === undefined || body.certificateRef === '' ? undefined : typeof body.certificateRef === 'string' && refPattern.test(body.certificateRef.trim()) ? body.certificateRef.trim() : null;
      const invalid = !requestKey ? 'request_key_required' : !result ? 'invalid_qc_result' : !note ? 'note_required' : certificateRef === null ? 'invalid_certificate_reference' : null;
      if (invalid) return refuse(op, invalid, 400, place, lot.id, { field: invalid });
      // Independence: the inspector did not receive any delivery into this lot.
      const receivers = new Set((await store.find('goodsReceipts', { institution: lot.institution, storesLotId: lot.id })).map(r => r.receivedBy));
      if (receivers.has(op.actor.personId)) return refuse(op, 'qc_by_receiver_refused', 403, place, lot.id);
      const print = fingerprint({ type: 'qc', lot: lot.id, result, note, certificateRef: certificateRef ?? null });
      return guarded(op, place, lot.id, async tx => {
        await gateFor(tx, lot.institution, !!lot.goods, ['suspended']);
        const again = await replay(tx, op, place, lot.institution, requestKey!, print);
        if (again) return again;
        const fresh = (await tx.get('storesLots', lot.id))!;
        await assertNotUnderStocktake(tx, fresh.institution, fresh.id);
        if (fresh.qc?.status === 'failed') throw new Refusal('stores_lot_qc_failed', 409, { qc: fresh.qc.number });
        const at = tx.now().toISOString(), number = await numberFor(tx, lot.institution, 'QC');
        const movement: StoreMovement = { ...base(fresh, op, requestKey!, print, at, number), type: 'qc', quantity: fresh.onHand, location: mainLocation, qcResult: result!, reason: note!,
          ...(certificateRef ? { certificateRef } : {}), status: 'recorded' };
        const saved = await saveLot(tx, fresh, { qc: { status: result!, by: op.actor.personId, at, note: note!, number, ...(certificateRef ? { certificateRef } : {}) } });
        if (await tx.insert('storeMovements', movement) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, movement.id, { number, storesLot: lot.id, supplierLot: lot.supplierLot, result: result!, onHand: fresh.onHand, certificate: certificateRef ?? 'none' }));
        return { movement, lot: saved, replayed: false };
      });
    },

    // ---- Return to the supplier: a numbered document; stock leaves stores (PS-8). ----
    async returnToSupplier(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.return.record');
      const { lot, place } = await lotFor(op, body.storesLot, [P.receive]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const quantity = qty(body.quantity, 1), location = locationOf(body.location), reason = text(body.reason, 5, 200);
      const supplierRef = body.supplierRef === undefined || body.supplierRef === '' ? undefined : typeof body.supplierRef === 'string' && refPattern.test(body.supplierRef.trim()) ? body.supplierRef.trim() : null;
      const invalid = !requestKey ? 'request_key_required' : !quantity ? 'invalid_quantity' : !location ? 'invalid_location' : !reason ? 'reason_required' : supplierRef === null ? 'invalid_supplier_reference' : null;
      if (invalid) return refuse(op, invalid, 400, place, lot.id, { field: invalid });
      const print = fingerprint({ type: 'return', lot: lot.id, quantity, location, reason, supplierRef: supplierRef ?? null });
      return guarded(op, place, lot.id, async tx => {
        await gateFor(tx, lot.institution, !!lot.goods, ['suspended']);
        const again = await replay(tx, op, place, lot.institution, requestKey!, print);
        if (again) return again;
        const fresh = (await tx.get('storesLots', lot.id))!;
        await assertNotUnderStocktake(tx, fresh.institution, fresh.id);
        const balances = balancesOf(fresh), here = balances[location!] ?? 0;
        if (here < quantity!) throw new Refusal('insufficient_stores_stock', 409, { available: here, requested: quantity!, location: location! });
        const at = tx.now().toISOString(), number = await numberFor(tx, lot.institution, 'RTS');
        const onHand = fresh.onHand - quantity!;
        const saved = await saveLot(tx, fresh, { onHand, returnedQty: (fresh.returnedQty ?? 0) + quantity!, status: onHand ? 'available' : 'depleted',
          ...(fresh.locations || location !== mainLocation ? { locations: { ...balances, [location!]: here - quantity! } } : {}) });
        const movement: StoreMovement = { ...base(fresh, op, requestKey!, print, at, number), type: 'return', quantity: quantity!, location: location!, reason: reason!,
          ...(supplierRef ? { supplierRef } : {}), status: 'recorded' };
        if (await tx.insert('storeMovements', movement) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, movement.id, { number, storesLot: lot.id, supplierLot: lot.supplierLot, supplier: fresh.supplier, quantity: quantity!, location: location!,
          qc: fresh.qc?.status ?? 'none', onHand }));
        return { movement, lot: saved, replayed: false };
      });
    },

    // A credit note for a supplier return (damaged or wrong goods): recorded by a different person from the one who returned the goods, never above the value of what went back
    // (the order rate when the cost is known). The amount is integer paise; nothing is paid or posted to Accounting here.
    async creditReturn(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.return.credit');
      const mv0 = typeof body.movement === 'string' && uuidPattern.test(body.movement) ? await store.get('storeMovements', body.movement) : null;
      const place = mv0 ? placeOf(mv0) : null;
      await require(op, ['contract.invoice.record', P.approve], place, mv0?.id, core.readAs(op));
      if (!mv0 || mv0.institution !== op.actor.assignment?.institution) return refuse(op, 'not_found', 404, place ?? undefined, mv0?.id);
      const amount = toPaise(body.amount), reference = typeof body.reference === 'string' && refPattern.test(body.reference.trim()) ? body.reference.trim() : null, reason = text(body.reason, 5, 200);
      const invalid = mv0.type !== 'return' ? 'not_a_return' : amount === null || amount <= 0 ? 'invalid_amount' : !reference ? 'credit_reference_required' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place!, mv0.id, { field: invalid });
      if (mv0.by === op.actor.personId) return refuse(op, 'self_review_refused', 403, place!, mv0.id);
      return guarded(op, place!, mv0.id, async tx => {
        const mv = (await tx.get('storeMovements', mv0.id))!;
        if (mv.credit) throw new Refusal('already_credited', 409);
        const lot = (await tx.get('storesLots', mv.storesLotId))!;
        const receipt = (await tx.find('goodsReceipts', { institution: mv.institution, storesLotId: lot.id }))[0];
        const request = receipt ? await tx.get('purchaseRequests', receipt.requestId) : undefined;
        const rate = request?.order?.rateMinor;
        if (rate !== undefined && amount! > rate * mv.quantity * 1.2) throw new Refusal('credit_above_value', 409, { valueMinor: rate * mv.quantity });
        const at = tx.now().toISOString(), credit = { amountMinor: amount!, reference: reference!, by: op.actor.personId, at };
        if (!await tx.update('storeMovements', mv.id, { status: mv.status }, { credit })) throw new Retry();
        await tx.append(event(op, 'allowed', place!, mv.id, { number: mv.number, amountMinor: amount!, reference: redactText(reference!), reason: redactText(reason!), storesLot: mv.storesLotId }));
        return { movement: { ...mv, credit } };
      });
    },

    // ---- Transfer between store locations: dispatched, then received by a different storekeeper at the destination (PS-9). ----
    async dispatchTransfer(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.transfer.dispatch');
      const { lot, place } = await lotFor(op, body.storesLot, [P.issue]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const quantity = qty(body.quantity, 1), from = locationOf(body.from), to = locationOf(body.to);
      const invalid = !requestKey ? 'request_key_required' : !quantity ? 'invalid_quantity' : !from || !to || body.to === undefined || body.to === '' ? 'invalid_location' : from === to ? 'same_location' : null;
      if (invalid) return refuse(op, invalid, 400, place, lot.id, { field: invalid });
      const print = fingerprint({ type: 'transfer', lot: lot.id, quantity, from, to });
      return guarded(op, place, lot.id, async tx => {
        await gateFor(tx, lot.institution, !!lot.goods, ['suspended']);
        const again = await replay(tx, op, place, lot.institution, requestKey!, print);
        if (again) return again;
        const fresh = (await tx.get('storesLots', lot.id))!;
        await assertNotUnderStocktake(tx, fresh.institution, fresh.id);
        if (fresh.qc?.status === 'failed') throw new Refusal('stores_lot_qc_failed', 409, { qc: fresh.qc.number });
        const balances = balancesOf(fresh), here = balances[from!] ?? 0;
        if (here < quantity!) throw new Refusal('insufficient_stores_stock', 409, { available: here, requested: quantity!, location: from! });
        const at = tx.now().toISOString(), number = await numberFor(tx, lot.institution, 'TRF');
        const saved = await saveLot(tx, fresh, { locations: { ...balances, [from!]: here - quantity! }, inTransitQty: (fresh.inTransitQty ?? 0) + quantity! });
        const movement: StoreMovement = { ...base(fresh, op, requestKey!, print, at, number), type: 'transfer', quantity: quantity!, location: from!, toLocation: to!, status: 'in_transit' };
        if (await tx.insert('storeMovements', movement) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, movement.id, { number, storesLot: lot.id, supplierLot: lot.supplierLot, quantity: quantity!, from: from!, to: to! }));
        return { movement, lot: saved, replayed: false };
      });
    },
    async receiveTransfer(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.transfer.receive');
      const m0 = typeof body.movement === 'string' && uuidPattern.test(body.movement) ? await store.get('storeMovements', body.movement) : null;
      await require(op, [P.receive], m0 ? placeOf(m0) : null, typeof body.movement === 'string' ? body.movement.slice(0, 64) : undefined);
      const m = m0!, place = placeOf(m);
      if (m.type !== 'transfer') return refuse(op, 'not_found', 404, place, m.id);
      if (m.by === op.actor.personId) return refuse(op, 'self_custody_refused', 403, place, m.id);
      return guarded(op, place, m.id, async tx => {
        await gateFor(tx, m.institution, !!(await tx.get('storesLots', m.storesLotId))?.goods, ['suspended']);
        const at = tx.now().toISOString();
        // A short delivery is recorded as it arrived: the destination holds what was counted, the shortfall stays in transit as a discrepancy until a different person resolves it.
        const got = body.receivedQty === undefined || body.receivedQty === '' ? m.quantity : Number(body.receivedQty);
        if (!Number.isInteger(got) || got < 0 || got > m.quantity) throw new Refusal('invalid_quantity', 400);
        const shortfall = m.quantity - got, status = shortfall ? 'discrepancy' as const : 'received' as const;
        if (!await tx.update('storeMovements', m.id, { status: 'in_transit' }, { status, received: { by: op.actor.personId, at, quantity: got }, ...(shortfall ? { shortfall } : {}) })) throw new Refusal('transfer_not_in_transit', 409);
        const lot = (await tx.get('storesLots', m.storesLotId))!;
        const balances = balancesOf(lot);
        const saved = await saveLot(tx, lot, { locations: { ...balances, [m.toLocation!]: (balances[m.toLocation!] ?? 0) + got }, inTransitQty: (lot.inTransitQty ?? 0) - got });
        await tx.append(event(op, 'allowed', place, m.id, { number: m.number, storesLot: lot.id, quantity: m.quantity, received: got, shortfall, from: m.location, to: m.toLocation!, dispatchedBy: m.by }));
        return { movement: { ...m, status, received: { by: op.actor.personId, at, quantity: got }, ...(shortfall ? { shortfall } : {}) }, lot: saved };
      });
    },


    // ---- A transfer that is not received: the destination rejects it, or the sender cancels it while it is still in transit. The stock goes back to where it was dispatched from. ----
    async closeTransfer(session: string, body: Record<string, unknown>, kind: 'reject' | 'cancel') {
      const op = await operation(session, 'stores.transfer.' + kind);
      const m0 = typeof body.movement === 'string' && uuidPattern.test(body.movement) ? await store.get('storeMovements', body.movement) : null;
      await require(op, [kind === 'reject' ? P.receive : P.issue], m0 ? placeOf(m0) : null, typeof body.movement === 'string' ? body.movement.slice(0, 64) : undefined);
      const m = m0!, place = placeOf(m);
      if (m.type !== 'transfer') return refuse(op, 'not_found', 404, place, m.id);
      const reason = text(body.reason, 5, 200); if (!reason) return refuse(op, 'reason_required', 400, place, m.id);
      if (kind === 'reject' && m.by === op.actor.personId) return refuse(op, 'self_custody_refused', 403, place, m.id);
      if (kind === 'cancel' && m.by !== op.actor.personId) return refuse(op, 'only_the_sender_may_cancel', 403, place, m.id);
      return guarded(op, place, m.id, async tx => {
        await gateFor(tx, m.institution, !!(await tx.get('storesLots', m.storesLotId))?.goods, ['suspended']);
        const at = tx.now().toISOString(), status = kind === 'reject' ? 'rejected' as const : 'cancelled' as const;
        if (!await tx.update('storeMovements', m.id, { status: 'in_transit' }, { status, closed: { by: op.actor.personId, at, reason, outcome: 'returned_to_' + m.location } })) throw new Refusal('transfer_not_in_transit', 409);
        const lot = (await tx.get('storesLots', m.storesLotId))!, balances = balancesOf(lot);
        const saved = await saveLot(tx, lot, { locations: { ...balances, [m.location]: (balances[m.location] ?? 0) + m.quantity }, inTransitQty: (lot.inTransitQty ?? 0) - m.quantity });
        await tx.append(event(op, 'allowed', place, m.id, { number: m.number, outcome: status, quantity: m.quantity, from: m.location, to: m.toLocation!, reason }));
        return { movement: { ...m, status, closed: { by: op.actor.personId, at, reason, outcome: 'returned_to_' + m.location } }, lot: saved };
      });
    },
    // ---- A short delivery between locations: a different person from the receiver decides whether the missing quantity goes back to the sender or is written off as lost in transit. ----
    async resolveTransfer(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.transfer.resolve');
      const m0 = typeof body.movement === 'string' && uuidPattern.test(body.movement) ? await store.get('storeMovements', body.movement) : null;
      if (!m0 || m0.type !== 'transfer' || m0.institution !== op.actor.assignment?.institution) return refuse(op, 'not_found', 404);
      const m = m0, place = placeOf(m);
      const authority = decide(op, P.approve, place, { initiatorPersonId: m.received?.by ?? m.by, amountMinor: 0 });
      if (!authority) return refuse(op, (m.received?.by ?? m.by) === op.actor.personId ? 'self_review_refused' : reasonFor(op, [P.approve], place), 403, place, m.id);
      const outcome = body.outcome === 'return' ? 'return' as const : body.outcome === 'write_off' ? 'write_off' as const : null, reason = text(body.reason, 5, 200);
      if (!outcome || !reason) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place, m.id);
      return guarded(op, place, m.id, async tx => {
        await gateFor(tx, m.institution, !!(await tx.get('storesLots', m.storesLotId))?.goods, ['suspended']);
        const at = tx.now().toISOString(), short = m.shortfall ?? 0;
        if (!short || !await tx.update('storeMovements', m.id, { status: 'discrepancy' }, { status: 'resolved', closed: { by: op.actor.personId, at, reason, outcome } })) throw new Refusal('transfer_not_in_discrepancy', 409);
        const lot = (await tx.get('storesLots', m.storesLotId))!, balances = balancesOf(lot);
        const saved = outcome === 'return'
          ? await saveLot(tx, lot, { locations: { ...balances, [m.location]: (balances[m.location] ?? 0) + short }, inTransitQty: (lot.inTransitQty ?? 0) - short })
          : await saveLot(tx, lot, { inTransitQty: (lot.inTransitQty ?? 0) - short, onHand: lot.onHand - short, countAdjustedQty: (lot.countAdjustedQty ?? 0) - short, disposedQty: (lot.disposedQty ?? 0) });
        await tx.append(event(op, 'allowed', place, m.id, { number: m.number, outcome, shortfall: short, receivedBy: m.received?.by ?? '', authorityReference: authority.authorityReference ?? '' }));
        return { movement: { ...m, status: 'resolved' as const, closed: { by: op.actor.personId, at, reason, outcome } }, lot: saved };
      });
    },

    // ---- Stock count at a location; a difference waits for an independent approval and applies only against the same book (PS-9). ----
    async count(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.count.record');
      const { lot, place } = await lotFor(op, body.storesLot, [P.receive]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const counted = qty(body.counted, 0), location = locationOf(body.location);
      const reason = body.reason === undefined || body.reason === '' ? undefined : text(body.reason, 5, 200);
      const invalid = !requestKey ? 'request_key_required' : counted === null ? 'invalid_quantity' : !location ? 'invalid_location' : reason === null ? 'invalid_reason' : null;
      if (invalid) return refuse(op, invalid, 400, place, lot.id, { field: invalid });
      const print = fingerprint({ type: 'count', lot: lot.id, counted, location, reason: reason ?? null });
      return guarded(op, place, lot.id, async tx => {
        await gateFor(tx, lot.institution, !!lot.goods, ['suspended']);
        const again = await replay(tx, op, place, lot.institution, requestKey!, print);
        if (again) return again;
        const fresh = (await tx.get('storesLots', lot.id))!;
        await assertNotUnderStocktake(tx, fresh.institution, fresh.id);
        const book = balancesOf(fresh)[location!] ?? 0, delta = counted! - book;
        if (delta && !reason) throw new Refusal('reason_required', 400, { deltaQty: delta });
        const at = tx.now().toISOString(), number = await numberFor(tx, lot.institution, 'CNT');
        const movement: StoreMovement = { ...base(fresh, op, requestKey!, print, at, number), type: 'count', quantity: Math.abs(delta), location: location!, bookQty: book, countedQty: counted!,
          deltaQty: delta, ...(reason ? { reason } : {}), status: delta ? 'pending_approval' : 'matched', ...(delta ? { pending: true as const } : {}) };
        if (await tx.insert('storeMovements', movement) === 'duplicate') {
          if ((await tx.find('storeMovements', { institution: lot.institution, requestKey: requestKey! })).length) throw new Retry();
          throw new Refusal('count_pending', 409);
        }
        await tx.append(event(op, 'allowed', place, movement.id, { number, storesLot: lot.id, supplierLot: lot.supplierLot, location: location!, bookQty: book, countedQty: counted!, deltaQty: delta }));
        return { movement, replayed: false };
      });
    },
    async decideCount(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.count.decide');
      const m0 = typeof body.movement === 'string' && uuidPattern.test(body.movement) ? await store.get('storeMovements', body.movement) : null;
      if (!m0 || m0.type !== 'count' || m0.institution !== op.actor.assignment?.institution) return refuse(op, 'not_found', 404);
      const m = m0, place = placeOf(m);
      const authority = decide(op, P.approve, place, { initiatorPersonId: m.by, amountMinor: 0 });
      if (!authority) return refuse(op, m.by === op.actor.personId ? 'self_review_refused' : reasonFor(op, [P.approve], place), 403, place, m.id);
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null;
      const reason = text(body.reason, 5, 200);
      if (!outcome || !reason) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place, m.id);
      return guarded(op, place, m.id, async tx => {
        await gateFor(tx, m.institution, !!(await tx.get('storesLots', m.storesLotId))?.goods, ['suspended']);
        const at = tx.now().toISOString();
        const decision = { by: op.actor.personId, at, outcome, reason, authorityReference: authority.authorityReference ?? '' };
        if (!await tx.update('storeMovements', m.id, { status: 'pending_approval' }, { status: outcome, decision }, ['pending'])) throw new Refusal('count_already_decided', 409);
        let lot = (await tx.get('storesLots', m.storesLotId))!;
        if (outcome === 'approved') {
          const balances = balancesOf(lot), book = balances[m.location] ?? 0;
          // The book moved since the count (an issue, return or transfer): the count no longer describes the shelf; count again.
          if (book !== m.bookQty) throw new Refusal('count_stale', 409, { bookAtCount: m.bookQty!, bookNow: book });
          const onHand = lot.onHand + m.deltaQty!;
          lot = await saveLot(tx, lot, { onHand, countAdjustedQty: (lot.countAdjustedQty ?? 0) + m.deltaQty!, status: onHand ? 'available' : 'depleted',
            ...(lot.locations || m.location !== mainLocation ? { locations: { ...balances, [m.location]: m.countedQty! } } : {}) });
        }
        await tx.append(event(op, 'allowed', place, m.id, { number: m.number, storesLot: m.storesLotId, outcome, deltaQty: m.deltaQty!, location: m.location, countedBy: m.by,
          authorityReference: authority.authorityReference ?? '' }));
        return { movement: { ...m, status: outcome, decision, pending: undefined }, lot };
      });
    },

    // ---- The kitchen acknowledges an issue: a different person counts what arrived (PS-10). ----
    async acknowledge(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.issue.acknowledge');
      const i0 = typeof body.issue === 'string' && uuidPattern.test(body.issue) ? await store.get('storeIssues', body.issue) : null;
      await require(op, [ACK], i0 ? placeOf(i0) : null, typeof body.issue === 'string' ? body.issue.slice(0, 64) : undefined);
      const issue = i0!, place = placeOf(issue);
      // GK-1: goods handed out to a person or place are not kitchen deliveries; there is nothing for the kitchen to confirm.
      if (issue.destination === 'handout') return refuse(op, 'handout_not_confirmed', 409, place, issue.id);
      if (issue.issuedBy === op.actor.personId) return refuse(op, 'self_custody_refused', 403, place, issue.id);
      const received = qty(body.receivedQty, 0);
      const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 5, 200);
      if (received === null || note === null) return refuse(op, received === null ? 'invalid_quantity' : 'invalid_note', 400, place, issue.id);
      if (received !== issue.quantity && !note) return refuse(op, 'note_required', 400, place, issue.id);
      if (received > issue.quantity) return refuse(op, 'more_than_issued', 409, place, issue.id, { issued: issue.quantity, received });
      return guarded(op, place, issue.id, async tx => {
        const at = tx.now().toISOString(), matches = received === issue.quantity;
        const ack = { by: op.actor.personId, at, receivedQty: received, matches, ...(note ? { note } : {}) };
        if (!await tx.update('storeIssues', issue.id, { ack: null }, { ack })) throw new Refusal('issue_already_acknowledged', 409);
        await tx.append(event(op, 'allowed', place, issue.id, { number: issue.number, issued: issue.quantity, receivedQty: received, matches, issuedBy: issue.issuedBy }));
        return { issue: { ...issue, ack } };
      });
    },
  };
}
export type StoresOps = ReturnType<typeof makeStoresOps>;

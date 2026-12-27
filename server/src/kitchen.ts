// Kitchen operations (workstream 2): ingredients and stock lots (intake with lot code and expiry, usage, discard), production plans per service
// slot and shift (menu with quantity per unit; the plan sets the slot's capacity), production batches that consume stock lots first-expiring-
// first and carry a best-before time, serving from batches (counter fulfilment draws from the earliest unexpired batch, so every served unit is
// traceable to its batch and ingredient lots), wastage with a reason, and the plan's closing reconciliation:
//     produced = served + wasted (nothing left on hand), and served from batches = coupons served for the slot.
// Slots without a plan keep the earlier behaviour (capacity set by stock records, no batch tracking).
import { randomUUID } from 'node:crypto';
import { redactNote, redactText } from './evidence.ts';
import { Refusal, Retry, codePattern, hospitalityCore, istInstant, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import type { BatchQuality, HospitalityStore, HospitalityTx, Ingredient, ProductionBatch, ProductionPlan, StockLot } from './hospitality-store.ts';
import { moduleKey } from './hospitality-store.ts';
import { istDay } from './settlement.ts';
import { foodStanding } from './food-compliance.ts';

const lotPattern = /^[A-Za-z0-9][A-Za-z0-9/._-]{1,31}$/;
const remainingOf = (b: ProductionBatch) => b.producedQty - b.servedQty - b.wastedQty;
// A batch may be served or sold only when released (batches recorded before quality release existed have no `quality` and count as released).
export const isReleased = (b: ProductionBatch) => !b.quality || b.quality.status === 'released';

// Counter fulfilment from batches (inside the fulfilment transaction). Null when the slot has no production plan.
export async function drawFromBatches(tx: HospitalityTx, slotId: string, quantity: number, now: Date) {
  const [plan] = await tx.find('plans', { slotId });
  if (!plan) return null;
  const batches = (await tx.find('batches', { slotId })).filter(b => remainingOf(b) > 0 && isReleased(b) && Date.parse(b.bestBefore) > now.getTime()).sort((a, b) => a.bestBefore.localeCompare(b.bestBefore));
  const available = batches.reduce((s, b) => s + remainingOf(b), 0);
  if (available < quantity) {
    const all = await tx.find('batches', { slotId });
    const expired = all.some(b => remainingOf(b) > 0 && isReleased(b) && Date.parse(b.bestBefore) <= now.getTime());
    const unreleased = all.filter(b => remainingOf(b) > 0 && !isReleased(b)).reduce((n, b) => n + remainingOf(b), 0);
    throw new Refusal(expired && !available ? 'batch_expired' : unreleased && !available ? 'batch_not_released' : 'no_produced_stock', 409, { available, requested: quantity, ...(unreleased ? { awaitingRelease: unreleased } : {}) });
  }
  const used: { batchId: string; batchCode: string; quantity: number }[] = [];
  let left = quantity;
  for (const b of batches) {
    if (!left) break;
    const take = Math.min(left, remainingOf(b));
    if (!await tx.update('batches', b.id, { version: b.version }, { servedQty: b.servedQty + take, version: b.version + 1 })) throw new Retry();
    used.push({ batchId: b.id, batchCode: b.batchCode, quantity: take });
    left -= take;
  }
  return used;
}

export function makeKitchen(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, ownTemple, guarded, can, placeOf, synthetic, activeIn } = core;
  const K = core.policy.permissions.kitchen;
  const P = core.policy.permissions;
  async function recordIn<T extends 'lots' | 'plans' | 'batches'>(op: Operation, kind: T, id: unknown, permissions: string[]) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null;
    await require(op, permissions, doc ? placeOf(doc as { institution: string; jurisdiction?: string }) : null, typeof id === 'string' ? id.slice(0, 64) : undefined);
    return { doc: doc!, place: placeOf(doc as { institution: string; jurisdiction?: string }) };
  }

  return {
    async overview(session: string, day?: string | null) {
      const op = await operation(session, 'kitchen.overview.read');
      const { temple, place } = await ownTemple(op, K.read, true);
      const today = istDay(op.at);
      const date = validDay(day) ? day : today;
      const [ingredients, lots, plans, batches, slots] = await Promise.all([store.find('ingredients', { institution: temple.id }, 1000), store.find('lots', { institution: temple.id }, 10000),
        store.find('plans', { institution: temple.id, date }, 500), store.find('batches', { institution: temple.id }, 20000), store.find('slots', { institution: temple.id, date }, 500)]);
      await store.record(event(op, 'allowed', place, temple.id, { date, plans: plans.length }));
      const now = op.at.getTime();
      return { temple, date, today, ingredients: ingredients.filter(i => i.status === 'active'), slots,
        lots: lots.filter(l => l.status === 'available').sort((a, b) => a.expiresOn.localeCompare(b.expiresOn)),
        trace: lots.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).slice(0, 200).map(l => ({ ...l, batchCodes: l.usage.map(u => ({ ...u, batchCode: batches.find(b => b.id === u.batchId)?.batchCode ?? '' })) })),
        plans: plans.map(p => {
          const own = batches.filter(b => b.planId === p.id);
          return { plan: p, batches: own.map(b => ({ ...b, remaining: remainingOf(b), expired: Date.parse(b.bestBefore) <= now })),
            produced: own.reduce((s, b) => s + b.producedQty, 0), served: own.reduce((s, b) => s + b.servedQty, 0), wasted: own.reduce((s, b) => s + b.wastedQty, 0),
            slot: slots.find(s => s.id === p.slotId) ?? null };
        }), personId: op.actor.personId,
        can: { stock: can(op, K.stock, place), plan: K.plan.some(p => can(op, p, place)), wastage: can(op, K.wastage, place), configure: can(op, P.configure, place), quality: K.quality.some(p => can(op, p, place)) },
        checklist: core.policy.kitchen.checklist };
    },
    async createIngredient(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'kitchen.ingredient.create');
      const { temple, place } = await ownTemple(op, [K.stock, P.configure]);
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
      const name = text(body.name, 2, 80);
      const unit = body.unit === 'g' || body.unit === 'ml' || body.unit === 'piece' ? body.unit : null;
      const invalid = !code ? 'invalid_code' : !name ? 'invalid_name' : !unit ? 'invalid_unit' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const ingredient: Ingredient = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, code: code!, name: name!, unit: unit!, status: 'active',
        createdBy: op.actor.personId, createdAt: op.at.toISOString(), ...synthetic(op) };
      return guarded(op, place, ingredient.id, async tx => {
        if (await tx.insert('ingredients', ingredient) === 'duplicate') throw new Refusal('code_taken', 409);
        await tx.append(event(op, 'allowed', place, ingredient.id, { code: ingredient.code, unit: ingredient.unit }));
        return ingredient;
      });
    },
    // Stock intake: one lot per ingredient and lot code; an already expired lot is refused.
    async receiveLot(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'kitchen.stock.receive');
      const ingredient = typeof body.ingredient === 'string' && uuidPattern.test(body.ingredient) ? await store.get('ingredients', body.ingredient) : null;
      const place = ingredient ? placeOf(ingredient) : null;
      await require(op, [K.stock], place, typeof body.ingredient === 'string' ? body.ingredient.slice(0, 64) : undefined);
      const lotCode = typeof body.lotCode === 'string' && lotPattern.test(body.lotCode.trim()) ? body.lotCode.trim() : null;
      const quantity = Number(body.quantity), supplier = text(body.supplier, 2, 80);
      const sourceReference = body.sourceReference === undefined || body.sourceReference === '' ? null : text(body.sourceReference, 3, 60);
      const expiresOn = validDay(body.expiresOn) ? body.expiresOn : null;
      const invalid = !lotCode ? 'invalid_lot_code' : !Number.isInteger(quantity) || quantity < 1 || quantity > 10_000_000 ? 'invalid_quantity' : !supplier ? 'supplier_required'
        : !expiresOn ? 'invalid_expiry' : expiresOn < istDay(op.at) ? 'lot_already_expired' : body.sourceReference !== undefined && body.sourceReference !== '' && !sourceReference ? 'invalid_source_reference' : null;
      if (invalid) return refuse(op, invalid, 400, place!, ingredient!.id, { field: invalid });
      const lot: StockLot = { id: randomUUID(), institution: ingredient!.institution, jurisdiction: ingredient!.jurisdiction, ingredientId: ingredient!.id, ingredientName: ingredient!.name,
        unit: ingredient!.unit, lotCode: lotCode!, supplier: supplier!, receivedQty: quantity, remaining: quantity, expiresOn: expiresOn!, receivedBy: op.actor.personId,
        receivedAt: op.at.toISOString(), version: 1, status: 'available', usage: [], ...(sourceReference ? { sourceReference: redactNote(sourceReference), ackRequired: true as const } : {}), ...synthetic(op) };
      return guarded(op, place!, lot.id, async tx => {
        // Phase 7: once the temple has activated Procurement and Stores, kitchen stock arrives only by a stores issue (an exceptional arrival goes through a stores receipt).
        if (((await tx.get('modules', moduleKey(lot.institution, 'procurement')))?.state ?? 'not_requested') === 'active') throw new Refusal('stores_controls_kitchen_receiving', 409);
        if (await tx.insert('lots', lot) === 'duplicate') throw new Refusal('lot_already_received', 409);
        await tx.append(event(op, 'allowed', place!, lot.id, { ingredient: lot.ingredientId, lotCode: lot.lotCode, quantity, unit: lot.unit, expiresOn: lot.expiresOn, supplier: redactText(lot.supplier) }));
        return lot;
      });
    },
    // A second person counts the delivery in: the lot is usable only after someone other than the person who recorded it confirms the quantity against the source reference.
    async acknowledgeLot(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'kitchen.stock.acknowledge');
      const { doc: lot, place } = await recordIn(op, 'lots', body.lot, [K.stock]);
      const counted = Number(body.counted), note = text(body.note, 3, 250);
      if (!lot.ackRequired) return refuse(op, 'acknowledgement_not_needed', 409, place, lot.id);
      if (lot.receivedBy === op.actor.personId) return refuse(op, 'self_acknowledge_refused', 403, place, lot.id);
      if (!Number.isInteger(counted) || counted < 0) return refuse(op, 'invalid_quantity', 400, place, lot.id, { field: 'counted' });
      if (!note) return refuse(op, 'note_required', 400, place, lot.id, { field: 'note' });
      return guarded(op, place, lot.id, async tx => {
        const fresh = (await tx.get('lots', lot.id))!;
        if (fresh.acknowledgement) throw new Refusal('already_acknowledged', 409);
        if (counted !== fresh.receivedQty) throw new Refusal('count_differs', 409, { received: fresh.receivedQty, counted });
        const at = tx.now().toISOString(), set = { acknowledgement: { by: op.actor.personId, at, counted, note: redactNote(note!) }, version: fresh.version + 1 };
        if (!await tx.update('lots', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { lotCode: fresh.lotCode, counted, source: fresh.sourceReference }));
        return { ...fresh, ...set };
      });
    },
    async discardLot(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'kitchen.stock.discard');
      const { doc: lot, place } = await recordIn(op, 'lots', body.lot, [K.stock, K.wastage]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, lot.id);
      return guarded(op, place, lot.id, async tx => {
        const fresh = (await tx.get('lots', lot.id))!;
        if (fresh.status !== 'available') throw new Refusal('lot_not_available', 409);
        const at = tx.now().toISOString();
        const set = { status: 'discarded' as const, remaining: 0, discarded: { quantity: fresh.remaining, reason: reason!, by: op.actor.personId, at }, version: fresh.version + 1 };
        if (!await tx.update('lots', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { lotCode: fresh.lotCode, quantity: fresh.remaining, reason: redactText(reason!) }));
        return { ...fresh, ...set };
      });
    },
    // Production plan for a slot and shift: sets the slot capacity to the planned quantity (never below what is already issued).
    async createPlan(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'kitchen.plan.create');
      const slot = typeof body.slot === 'string' && uuidPattern.test(body.slot) ? await store.get('slots', body.slot) : null;
      const place = slot ? placeOf(slot) : null;
      await require(op, K.plan, place, typeof body.slot === 'string' ? body.slot.slice(0, 64) : undefined);
      const plannedQty = Number(body.plannedQty);
      const shift = core.policy.kitchen.shifts.includes(body.shift as 'morning') ? body.shift as ProductionPlan['shift'] : null;
      // Menu rows: a JSON array, or the form's numbered rows (menu.0.ingredient, menu.0.perUnit, …); rows left empty in the form are skipped.
      const rawMenu = (Array.isArray(body.menu) ? body.menu : body.menu && typeof body.menu === 'object' ? Object.values(body.menu) : [])
        .filter(m => !(m && typeof m === 'object' && (m as Record<string, unknown>).ingredient === '' && !(m as Record<string, unknown>).perUnit));
      const ingredients = await store.find('ingredients', { institution: slot?.institution ?? '' }, 1000);
      const menu = rawMenu.slice(0, 20).map(m => {
        const r = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
        const ing = ingredients.find(i => i.id === r.ingredient && i.status === 'active');
        const perUnit = Number(r.perUnit);
        return ing && Number.isInteger(perUnit) && perUnit > 0 && perUnit <= 100000 ? { ingredientId: ing.id, ingredientName: ing.name, unit: ing.unit, perUnit } : null;
      });
      const invalid = !Number.isInteger(plannedQty) || plannedQty < 1 || plannedQty > 100000 ? 'invalid_quantity' : !shift ? 'invalid_shift'
        : !menu.length || menu.some(m => !m) || new Set(menu.map(m => m!.ingredientId)).size !== menu.length ? 'invalid_menu' : null;
      if (invalid) return refuse(op, invalid, 400, place!, slot!.id, { field: invalid });
      const plan: ProductionPlan = { id: randomUUID(), institution: slot!.institution, jurisdiction: slot!.jurisdiction, slotId: slot!.id, offeringId: slot!.offeringId, offeringName: slot!.offeringName,
        date: slot!.date, shift: shift!, plannedQty, menu: menu as ProductionPlan['menu'], status: 'planned', version: 1, createdBy: op.actor.personId, createdAt: op.at.toISOString(), ...synthetic(op) };
      return guarded(op, place!, plan.id, async tx => {
        await activeIn(tx, plan.institution, 'prasada', ['not_requested', 'suspended']);
        const fresh = (await tx.get('slots', slot!.id))!;
        if (plannedQty < fresh.allocated) throw new Refusal('capacity_below_allocated', 409, { allocated: fresh.allocated });
        if (await tx.insert('plans', plan) === 'duplicate') throw new Refusal('plan_already_exists', 409);
        if (!await tx.update('slots', fresh.id, { version: fresh.version }, { capacity: plannedQty, version: fresh.version + 1,
          history: [...fresh.history, { at: tx.now().toISOString(), by: op.actor.personId, action: 'planned', detail: { plannedQty, shift: shift! } }] })) throw new Retry();
        await tx.append(event(op, 'allowed', place!, plan.id, { slot: fresh.id, date: plan.date, shift: shift!, plannedQty, fromCapacity: fresh.capacity, menuItems: menu.length }));
        return plan;
      });
    },
    // More cooking when demand rises (Phase 6): raise a plan's quantity, never lower it below what is already produced; the sitting's capacity follows.
    async raisePlan(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'kitchen.plan.raise');
      const { doc: plan, place } = await recordIn(op, 'plans', body.plan, K.plan);
      const plannedQty = Number(body.plannedQty), why = text(body.reason, 5, 250);
      const invalid = !Number.isInteger(plannedQty) || plannedQty <= plan.plannedQty || plannedQty > 100000 ? 'invalid_quantity' : !why ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, plan.id, { field: invalid });
      return guarded(op, place, plan.id, async tx => {
        const fresh = (await tx.get('plans', plan.id))!;
        if (fresh.status !== 'planned') throw new Refusal('plan_closed', 409);
        const slot = (await tx.get('slots', fresh.slotId))!;
        if (!await tx.update('plans', fresh.id, { version: fresh.version }, { plannedQty, version: fresh.version + 1 })) throw new Retry();
        if (!await tx.update('slots', slot.id, { version: slot.version }, { capacity: Math.max(slot.capacity, plannedQty), version: slot.version + 1,
          history: [...slot.history, { at: tx.now().toISOString(), by: op.actor.personId, action: 'plan_raised', detail: { from: fresh.plannedQty, to: plannedQty, reason: redactNote(why!) } }] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { from: fresh.plannedQty, to: plannedQty, reason: redactText(why!) }));
        return { ...fresh, plannedQty };
      });
    },
    // A production batch: ingredient usage from the earliest-expiring available lots (never expired ones); best-before from the policy.
    async produce(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'kitchen.batch.produce');
      const { doc: plan, place } = await recordIn(op, 'plans', body.plan, [K.stock]);
      const quantity = Number(body.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) return refuse(op, 'invalid_quantity', 400, place, plan.id);
      return guarded(op, place, plan.id, async tx => {
        await activeIn(tx, plan.institution, 'prasada', ['suspended']);
        const fresh = (await tx.get('plans', plan.id))!;
        if (fresh.status !== 'planned') throw new Refusal('plan_closed', 409);
        // When the temple requires the kitchen entry register (set by the approver), the cook must have an open entry for today; otherwise it never gets in the way.
        const food = await foodStanding(tx, fresh.institution, istDay(tx.now()));
        if (food.blocks.all) throw new Refusal('food_registration_required', 409, { standing: food.status });
        if (food.kitchenEntryRequired && !(await tx.find('kitchenEntries', { institution: fresh.institution, day: istDay(tx.now()) })).some(x => !x.exitedAt && (x.personId === op.actor.personId || x.recordedBy === op.actor.personId)))
          throw new Refusal('kitchen_entry_required', 409);
        const produced = (await tx.find('batches', { planId: fresh.id })).reduce((s, b) => s + b.producedQty, 0);
        if (produced + quantity > fresh.plannedQty) throw new Refusal('exceeds_plan', 409, { planned: fresh.plannedQty, produced, requested: quantity });
        const now = tx.now(), at = now.toISOString(), today = istDay(now);
        const batchId = randomUUID();
        const lotsUsed: ProductionBatch['lotsUsed'] = [];
        for (const item of fresh.menu) {
          let need = item.perUnit * quantity;
          const lots = (await tx.find('lots', { ingredientId: item.ingredientId, status: 'available' })).filter(l => l.expiresOn >= today && l.remaining > 0 && (!l.ackRequired || l.acknowledgement))
            .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn) || a.receivedAt.localeCompare(b.receivedAt));
          if (lots.reduce((s, l) => s + l.remaining, 0) < need) throw new Refusal('insufficient_stock', 409, { ingredient: item.ingredientId, needed: need });
          for (const l of lots) {
            if (!need) break;
            const take = Math.min(need, l.remaining);
            const remaining = l.remaining - take;
            if (!await tx.update('lots', l.id, { version: l.version }, { remaining, status: remaining ? 'available' : 'depleted', version: l.version + 1, usage: [...l.usage, { batchId, quantity: take, at }] })) throw new Retry();
            lotsUsed.push({ lotId: l.id, lotCode: l.lotCode, ingredientId: l.ingredientId, quantity: take, expiresOn: l.expiresOn });
            need -= take;
          }
        }
        // Validity: the item's APPROVED shelf life when there is one; otherwise the batch is good only until its own serving window ends (never for a later
        // day), because no shelf life may be assumed (ChatGPT decision 4, DD-66).
        const slot = (await tx.get('slots', fresh.slotId))!, offering = await tx.get('offerings', slot.offeringId);
        const shelf = offering?.shelfLife?.status === 'approved' ? offering.shelfLife : null;
        const bestBefore = (shelf ? new Date(now.getTime() + shelf.hours * 3_600_000) : istInstant(slot.date, slot.end)).toISOString();
        const seq = await tx.nextNumber(fresh.institution, 'BATCH-' + today);
        const batch: ProductionBatch = { id: batchId, institution: fresh.institution, jurisdiction: fresh.jurisdiction, planId: fresh.id, slotId: fresh.slotId,
          batchCode: `B-${today.replaceAll('-', '')}-${String(seq).padStart(3, '0')}`, producedQty: quantity, servedQty: 0, wastedQty: 0,
          bestBefore, lotsUsed, producedBy: op.actor.personId, producedAt: at, wastage: [], version: 1,
          quality: { status: 'pending_release', trail: [{ at, by: op.actor.personId, action: 'produced', detail: { quantity } }] }, ...synthetic(op) };
        if (await tx.insert('batches', batch) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, batch.id, { plan: fresh.id, slot: fresh.slotId, batchCode: batch.batchCode, quantity, bestBefore: batch.bestBefore,
          lots: lotsUsed.map(l => l.lotCode).join(','), lotUsage: lotsUsed.reduce((s, l) => s + l.quantity, 0) }));
        return batch;
      });
    },

    // ---- Phase 6 quality release, hold, rejection and disposal. A batch is served or sold only after a named verifier (never its producer) ticks
    // every checklist item (and, where the item's approved policy requires it, a laboratory result of "passed") and releases it. A suspect batch can be
    // held at any time: serving and sale stop at once, the coupons already served from it are listed, and release or disposal needs a configure-level
    // decision with the investigation outcome. The original batch and its whole trail are kept. ----
    async quality(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'kitchen.batch.quality');
      const { doc: batch, place } = await recordIn(op, 'batches', body.batch, K.quality);
      const action = ['release', 'hold', 'investigate', 'release_hold', 'reject', 'dispose'].includes(String(body.action)) ? String(body.action) : null;
      const note = text(body.reason ?? body.note, 5, 400);
      if (!action) return refuse(op, 'invalid_action', 400, place, batch.id);
      if (action !== 'release' && !note) return refuse(op, 'reason_required', 400, place, batch.id);
      const decider = ['release_hold', 'dispose'].includes(action);
      if (decider && !can(op, P.configure, place)) return refuse(op, 'not_authorised_to_decide', 403, place, batch.id);
      return guarded(op, place, batch.id, async tx => {
        const fresh = (await tx.get('batches', batch.id))!;
        const q: BatchQuality = fresh.quality ?? { status: 'released', trail: [] };
        const at = tx.now().toISOString(), by = op.actor.personId;
        const log = (detail?: Record<string, unknown>) => ({ at, by, action, ...(note ? { reason: redactNote(note) } : {}), ...(detail ? { detail } : {}) });
        let next: BatchQuality = q, extra: Record<string, unknown> = {}, wastedQty = fresh.wastedQty, wastage = fresh.wastage;
        if (action === 'release') {
          if (q.status !== 'pending_release') throw new Refusal('not_awaiting_release', 409, { status: q.status });
          if (fresh.producedBy === by) throw new Refusal('self_verification_refused', 409);
          const list = core.policy.kitchen.checklist;
          const ticked = body.checks && typeof body.checks === 'object' ? body.checks as Record<string, unknown> : {};
          const checks = list.map((item, i) => ({ item, pass: ticked[String(i)] === true || ticked[String(i)] === 'on' || ticked[String(i)] === 'true' }));
          if (checks.some(c => !c.pass)) throw new Refusal('checks_incomplete', 409, { missing: checks.filter(c => !c.pass).map(c => c.item) });
          const offering = (await tx.get('slots', fresh.slotId)) ? await tx.get('offerings', (await tx.get('slots', fresh.slotId))!.offeringId) : null;
          const lab = ['not_required', 'pending', 'passed', 'failed'].includes(String(body.lab)) ? String(body.lab) as NonNullable<BatchQuality['lab']> : 'not_required';
          if (lab === 'failed') throw new Refusal('lab_failed', 409);
          if (offering?.labRequired && lab !== 'passed') throw new Refusal('lab_result_required', 409, { lab });
          next = { ...q, status: 'released', checks, lab, verifiedBy: by, verifiedAt: at, trail: [...q.trail, log({ lab, checks: checks.length })] };
          extra = { lab, labRequired: !!offering?.labRequired };
        } else if (action === 'hold') {
          if (q.status !== 'pending_release' && q.status !== 'released') throw new Refusal('cannot_hold', 409, { status: q.status });
          const coupons = (await tx.find('coupons', { slotId: fresh.slotId })).filter(c => c.fulfilments.some(f => f.batches?.some(b => b.batchId === fresh.id)));
          next = { ...q, status: 'held', heldBy: by, heldAt: at, holdReason: redactNote(note!), trail: [...q.trail, log({ affectedCoupons: coupons.length })] };
          extra = { affectedCoupons: coupons.map(c => c.number), served: fresh.servedQty, remaining: remainingOf(fresh) };
        } else if (action === 'investigate') {
          if (q.status !== 'held') throw new Refusal('not_held', 409, { status: q.status });
          next = { ...q, outcome: redactNote(note!), trail: [...q.trail, log()] };
        } else if (action === 'release_hold') {
          if (q.status !== 'held') throw new Refusal('not_held', 409, { status: q.status });
          if (!q.outcome) throw new Refusal('investigation_outcome_required', 409);
          next = { ...q, status: 'released', trail: [...q.trail, log()] };
        } else if (action === 'reject') {
          if (q.status !== 'pending_release' && q.status !== 'held') throw new Refusal('cannot_reject', 409, { status: q.status });
          next = { ...q, status: 'rejected', trail: [...q.trail, log()] };
        } else {
          if (q.status !== 'rejected' && q.status !== 'held') throw new Refusal('cannot_dispose', 409, { status: q.status });
          if (q.status === 'held' && !q.outcome) throw new Refusal('investigation_outcome_required', 409);
          const left = remainingOf(fresh);
          if (left > 0) { wastedQty += left; wastage = [...wastage, { quantity: left, reason: 'Disposed: ' + redactNote(note!), by, at }]; }
          next = { ...q, status: 'disposed', trail: [...q.trail, log({ quantity: left })] };
          extra = { disposed: left };
        }
        const set = { quality: next, wastedQty, wastage, version: fresh.version + 1 };
        if (!await tx.update('batches', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { batchCode: fresh.batchCode, action, status: next.status, ...(note ? { reason: redactText(note) } : {}), ...extra }));
        return { ...fresh, ...set };
      });
    },
    // Wastage from a batch (spoilage, expiry, spillage): never more than what remains of it.
    async recordWastage(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'kitchen.batch.wastage');
      const { doc: batch, place } = await recordIn(op, 'batches', body.batch, [K.wastage]);
      const quantity = Number(body.quantity), reason = text(body.reason, 5, 250);
      if (!Number.isInteger(quantity) || quantity < 1 || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_quantity', 400, place, batch.id);
      return guarded(op, place, batch.id, async tx => {
        const fresh = (await tx.get('batches', batch.id))!;
        if (quantity > remainingOf(fresh)) throw new Refusal('quantity_exceeds_remaining', 409, { remaining: remainingOf(fresh) });
        const at = tx.now().toISOString();
        const set = { wastedQty: fresh.wastedQty + quantity, wastage: [...fresh.wastage, { quantity, reason: reason!, by: op.actor.personId, at }], version: fresh.version + 1 };
        if (!await tx.update('batches', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { batchCode: fresh.batchCode, quantity, reason: redactText(reason!), remaining: remainingOf({ ...fresh, ...set }) }));
        return { ...fresh, ...set };
      });
    },
    // Closing reconciliation: nothing left on hand (record the rest as wastage first), and batch serving equals coupon serving for the slot.
    async closePlan(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'kitchen.plan.close');
      const { doc: plan, place } = await recordIn(op, 'plans', body.plan, [K.stock]);
      return guarded(op, place, plan.id, async tx => {
        const fresh = (await tx.get('plans', plan.id))!;
        if (fresh.status !== 'planned') throw new Refusal('plan_closed', 409);
        const batches = await tx.find('batches', { planId: fresh.id });
        const produced = batches.reduce((s, b) => s + b.producedQty, 0), served = batches.reduce((s, b) => s + b.servedQty, 0), wasted = batches.reduce((s, b) => s + b.wastedQty, 0);
        const onHand = produced - served - wasted;
        if (onHand) throw new Refusal('stock_on_hand', 409, { onHand });
        const slot = (await tx.get('slots', fresh.slotId))!;
        if (!await tx.update('slots', slot.id, { version: slot.version }, { status: 'closed', version: slot.version + 1 })) throw new Retry();
        const couponsServed = slot.fulfilled;
        const variance = served - couponsServed;
        const at = tx.now().toISOString();
        const closed = { at, by: op.actor.personId, produced, served, wasted, couponsServed, variance };
        if (!await tx.update('plans', fresh.id, { version: fresh.version }, { status: 'closed', closed, version: fresh.version + 1 })) throw new Retry();
        await tx.append(event(op, variance ? 'allowed' : 'allowed', place, fresh.id, { slot: fresh.slotId, produced, served, wasted, couponsServed, variance, batches: batches.length }));
        return { ...fresh, status: 'closed' as const, closed };
      });
    },
  };
}
export type Kitchen = ReturnType<typeof makeKitchen>;

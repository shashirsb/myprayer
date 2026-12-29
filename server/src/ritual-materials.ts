// Phase 8 (Red Team): ritual materials on the Phase 7 authoritative stock ledger. There is no second inventory: a ritual's material request is a
// stores material request (src/stores-ledger.ts, same reservations on the same stores lots), issued from the same lots as every other issue.
//
//   ritual lead plans the materials of one occurrence (standard per performance from the seva's material profile, or entered with a note)
//     ──► storekeeper reserves (stores-ledger reserveMaterial) ──► storekeeper issues to the assigned priest (a stores issue, destination "ritual")
//     ──► the priest, not the storekeeper, acknowledges what arrived ──► the priest records what was used, what goes back and what was wasted
//     ──► a returned quantity waits at the returns location until a different person verifies it (restock or discard)
//     ──► reconciliation per line: issued = consumed + returned + waste; the request closes only when every line is explained
//
// Once the temple has activated Procurement and Stores, the older direct issue of ritual material (src/ritual-ops.ts, Batch 8) is refused: new ritual
// material follows these controls. Temples without Stores keep the older path. Historic Batch 8 issues stay readable and are counted in the ledger's
// movement history. Every allowed and refused action writes an evidence event; own temple only; request keys make retries idempotent.
import { createHash, randomUUID } from 'node:crypto';
import { redactNote, redactText } from './evidence.ts';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx, MaterialRequest, MaterialRequestLine, RitualOccurrence, StoreIssue } from './hospitality-store.ts';
import { ritualsPolicy } from './rituals-policy.ts';
import { istDay } from './settlement.ts';
import { balancesOf, mainLocation } from './stores.ts';
import { returnsLocation } from './stores-ledger.ts';
import { storesPolicy } from './stores-policy.ts';

const R = ritualsPolicy.permissions, S = storesPolicy.permissions;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const sum = <T>(list: T[], f: (x: T) => number) => list.reduce((n, x) => n + f(x), 0);
const intIn = (v: unknown, min: number, max = storesPolicy.maxQuantity) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,10}$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
export const outstanding = (l: MaterialRequestLine) => l.issuedQty - (l.consumedQty ?? 0) - l.returnedQty - l.wasteQty;

export function makeRitualMaterials(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, activeIn, synthetic } = core;
  const keyOf = (b: Record<string, unknown>) => typeof b.requestKey === 'string' && keyPattern.test(b.requestKey) ? b.requestKey : null;
  const storesOn = async (reader: { get: HospitalityTx['get'] }, institution: string) => ((await reader.get('modules', `${institution}|procurement`))?.state ?? 'not_requested') === 'active';
  const numberFor = async (tx: HospitalityTx, institution: string, series: string) => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'STORES-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  async function requestOf(id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('materialRequests', id) : null;
    return doc && doc.ritual ? doc : null;
  }
  // The assigned priest (or the ritual lead) acts on the occurrence's materials; anybody else with the fulfil permission is refused.
  async function priestOnly(op: Awaited<ReturnType<typeof operation>>, doc: MaterialRequest | null, ref: unknown) {
    const place = doc ? placeOf(doc) : null;
    await require(op, [R.fulfil], place, typeof ref === 'string' ? ref.slice(0, 64) : undefined);
    if (doc && place && doc.ritual!.priestId !== op.actor.personId && !can(op, R.schedule, place)) return refuse(op, 'not_assigned_priest', 409, place, doc.id, { number: doc.number });
    return { doc: doc!, place: place! };
  }

  return {
    // ---- 1. Plan the materials of one occurrence (ritual lead). Standard quantities come from the seva's material profile; others need a note. ----
    async plan(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.materials.plan');
      const occ = typeof body.occurrence === 'string' && uuidPattern.test(body.occurrence) ? await store.get('ritualOccurrences', body.occurrence) : null;
      await require(op, [R.schedule], occ ? placeOf(occ) : null, typeof body.occurrence === 'string' ? body.occurrence.slice(0, 64) : undefined);
      const o = occ as RitualOccurrence, place = placeOf(o), requestKey = keyOf(body);
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, o.id, { field: 'request_key_required' });
      const profile = await store.get('ritualMaterialProfiles', o.institution + '|' + o.itemId);
      const extra = Array.isArray(body.lines) ? body.lines : [];
      const wanted = new Map<string, { quantity: number; standard: boolean }>();
      for (const m of profile?.materials ?? []) wanted.set(m.ingredientId, { quantity: m.perPerformance, standard: true });
      for (const l of extra as Record<string, unknown>[]) {
        const id = typeof l?.ingredient === 'string' && uuidPattern.test(l.ingredient) ? l.ingredient : null, q = intIn(l?.quantity, 1);
        if (!id || !q) return refuse(op, 'invalid_line', 400, place, o.id, { field: 'invalid_line' });
        wanted.set(id, { quantity: q, standard: false });
      }
      if (!wanted.size) return refuse(op, 'no_materials_defined', 409, place, o.id, { number: o.number });
      const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 5, 250);
      if (note === null || (extra.length && !note)) return refuse(op, note === null ? 'invalid_note' : 'note_required_for_non_standard', 400, place, o.id, { field: 'note' });
      const print = fingerprint({ o: o.id, lines: [...wanted.entries()].sort(), note: note ?? null });
      return guarded(op, place, o.id, async tx => {
        await activeIn(tx, o.institution, 'rituals');
        if (!await storesOn(tx, o.institution)) throw new Refusal('stores_not_active_use_legacy_issue', 409, { number: o.number });
        const [existing] = await tx.find('materialRequests', { institution: o.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.requestedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          return { request: existing, replayed: true };
        }
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { occurrenceNumber: fresh.number, status: fresh.status });
        const open = (await tx.find('materialRequests', { institution: o.institution, planId: fresh.id })).find(r => r.status !== 'cancelled' && r.status !== 'closed');
        if (open) throw new Refusal('material_request_exists', 409, { number: open.number });
        const lines: MaterialRequestLine[] = [];
        for (const [ingredientId, w] of wanted) {
          const sample = (await tx.find('storesLots', { institution: o.institution, ingredientId }))[0];
          const item = sample ?? (await tx.find('storeItems', { institution: o.institution, ingredientId }))[0];
          const name = sample?.ingredientName ?? (item as { name?: string } | undefined)?.name ?? profile?.materials.find(m => m.ingredientId === ingredientId)?.name;
          const unit = sample?.unit ?? profile?.materials.find(m => m.ingredientId === ingredientId)?.unit;
          if (!name || !unit) throw new Refusal('material_item_unknown', 409, { ingredient: ingredientId });
          lines.push({ n: lines.length + 1, ingredientId, ingredientName: name, unit: unit as MaterialRequestLine['unit'], required: w.quantity, reserved: [], issuedQty: 0, issueIds: [], returnedQty: 0, wasteQty: 0, consumedQty: 0 });
        }
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, o.institution, 'MR');
        const request: MaterialRequest = { id: randomUUID(), institution: o.institution, ...(o.jurisdiction ? { jurisdiction: o.jurisdiction } : {}), number, seq, requestKey, fingerprint: print,
          planId: fresh.id, planDate: fresh.day, offeringName: fresh.itemName, lines, status: 'requested', requestedBy: op.actor.personId, requestedAt: at, returns: [], waste: [],
          history: [{ at, by: op.actor.personId, action: 'requested', detail: { lines: lines.length, occurrence: fresh.number, ...(note ? { note } : {}) } }], version: 1,
          ritual: { occurrenceId: fresh.id, occurrenceNumber: fresh.number, ...(fresh.priestId ? { priestId: fresh.priestId } : {}), itemId: fresh.itemId }, consumed: [], ...synthetic(op) };
        if (await tx.insert('materialRequests', request) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, request.id, { number, occurrence: fresh.number, lines: lines.length, nonStandard: extra.length }));
        return { request, replayed: false };
      });
    },

    // ---- 2. Issue reserved material to the occurrence's priest (storekeeper). Draws first on this request's own reservation. ----
    async issue(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.materials.issue_ledger');
      const doc = await requestOf(body.materialRequest);
      await require(op, [S.issue], doc ? placeOf(doc) : null, typeof body.materialRequest === 'string' ? body.materialRequest.slice(0, 64) : undefined);
      const mr0 = doc!, place = placeOf(mr0), requestKey = keyOf(body), line = intIn(body.line, 1, 50), quantity = intIn(body.quantity, 1);
      const lotId = typeof body.storesLot === 'string' && uuidPattern.test(body.storesLot) ? body.storesLot : null;
      const location = body.location === undefined || body.location === '' ? mainLocation : typeof body.location === 'string' && /^[a-z0-9][a-z0-9-]{1,23}$/.test(body.location) ? body.location : null;
      const invalid = !requestKey ? 'request_key_required' : !line ? 'invalid_line' : !quantity ? 'invalid_quantity' : !lotId ? 'stores_lot_required' : !location ? 'invalid_location' : null;
      if (invalid) return refuse(op, invalid, 400, place, mr0.id, { field: invalid });
      const print = fingerprint({ mr: mr0.id, line, lot: lotId, quantity, location });
      return guarded(op, place, mr0.id, async tx => {
        if (!await storesOn(tx, mr0.institution)) throw new Refusal('stores_module_not_active', 409);
        const [seen] = await tx.find('storeIssues', { institution: mr0.institution, requestKey });
        if (seen) {
          if (seen.fingerprint !== print || seen.issuedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: seen.number });
          return { issue: seen, request: mr0, replayed: true };
        }
        const mr = (await tx.get('materialRequests', mr0.id))!, lot = await tx.get('storesLots', lotId!);
        if (!lot || lot.institution !== mr.institution || lot.goods) throw new Refusal('stores_lot_not_found', 404);
        if (!['reserved', 'partly_issued'].includes(mr.status)) throw new Refusal('material_request_not_open', 409, { status: mr.status });
        const idx = mr.lines.findIndex(l => l.n === line);
        if (idx < 0) throw new Refusal('material_line_not_found', 404);
        if (mr.lines[idx]!.ingredientId !== lot.ingredientId) throw new Refusal('material_line_item_mismatch', 409);
        const occ = (await tx.get('ritualOccurrences', mr.ritual!.occurrenceId))!;
        if (occ.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { occurrenceNumber: occ.number, status: occ.status });
        if (!occ.priestId) throw new Refusal('no_priest_assigned', 409, { occurrenceNumber: occ.number });
        const at = tx.now().toISOString(), today = istDay(tx.now());
        if (lot.expiresOn && lot.expiresOn < today) throw new Refusal('stores_lot_expired', 409, { expiresOn: lot.expiresOn });
        if (lot.qc?.status === 'held' || lot.qc?.status === 'failed') throw new Refusal(lot.qc.status === 'held' ? 'stores_lot_qc_hold' : 'stores_lot_qc_failed', 409);
        const atLocation = balancesOf(lot)[location!] ?? 0;
        if (lot.onHand < quantity! || atLocation < quantity!) throw new Refusal('insufficient_stores_stock', 409, { available: Math.min(lot.onHand, atLocation), requested: quantity! });
        const own = mr.lines[idx]!.reserved.find(r => r.storesLotId === lot.id)?.quantity ?? 0, release = Math.min(own, quantity!);
        if (lot.onHand - (lot.unverifiedQty ?? 0) < quantity!) throw new Refusal('delivery_awaiting_verification', 409);
        if (lot.onHand - (lot.reservedQty ?? 0) + release < quantity!) throw new Refusal('stock_reserved_for_other_requests', 409, { reserved: lot.reservedQty ?? 0 });
        if (mr.lines[idx]!.issuedQty + quantity! > mr.lines[idx]!.required) throw new Refusal('issue_exceeds_requirement', 409, { required: mr.lines[idx]!.required, issued: mr.lines[idx]!.issuedQty });
        const { seq, number } = await numberFor(tx, mr.institution, 'ISS');
        const issueId = randomUUID(), entry = { issueId, number, occurrenceNumber: occ.number, quantity: quantity!, at }, left = lot.onHand - quantity!;
        if (!await tx.update('storesLots', lot.id, { version: lot.version }, { onHand: left, ritualIssuedQty: (lot.ritualIssuedQty ?? 0) + quantity!, status: left ? 'available' : 'depleted', ritualIssues: [...(lot.ritualIssues ?? []), entry],
          version: lot.version + 1, reservedQty: (lot.reservedQty ?? 0) - release, ...(lot.locations || location !== mainLocation ? { locations: { ...balancesOf(lot), [location!]: atLocation - quantity! } } : {}) })) throw new Retry();
        const issue: StoreIssue = { id: issueId, institution: mr.institution, ...(mr.jurisdiction ? { jurisdiction: mr.jurisdiction } : {}), number, seq, requestKey: requestKey!, fingerprint: print, storesLotId: lot.id,
          supplierLot: lot.supplierLot, ingredientId: lot.ingredientId, ingredientName: lot.ingredientName, unit: lot.unit, quantity: quantity!, destination: 'ritual', occurrenceId: occ.id,
          handedTo: occ.priestId, issuedBy: op.actor.personId, issuedAt: at, ...(location !== mainLocation ? { location: location! } : {}), ...synthetic(op) };
        if (await tx.insert('storeIssues', issue) === 'duplicate') throw new Retry();
        const lines = mr.lines.map(l => l.n !== line ? l : { ...l, issuedQty: l.issuedQty + quantity!, issueIds: [...l.issueIds, issueId],
          reserved: l.reserved.map(r => r.storesLotId === lot.id ? { ...r, quantity: r.quantity - release } : r).filter(r => r.quantity > 0) });
        const set = { lines, status: lines.every(l => l.issuedQty >= l.required) ? 'issued' as const : 'partly_issued' as const, version: mr.version + 1,
          ritual: { ...mr.ritual!, priestId: occ.priestId }, history: [...mr.history, { at, by: op.actor.personId, action: 'issued', detail: { line: line!, quantity: quantity!, issue: number } }] };
        if (!await tx.update('materialRequests', mr.id, { version: mr.version }, set)) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, issueId, { number, storesLot: lot.id, supplierLot: lot.supplierLot, quantity: quantity!, unit: lot.unit, storesOnHand: left,
          occurrence: occ.number, handedTo: occ.priestId, request: mr.number }), action: 'stores.ritual.issue' });
        return { issue, request: { ...mr, ...set }, replayed: false };
      });
    },

    // ---- 3. The priest (not the storekeeper) counts what arrived. ----
    async acknowledge(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.materials.acknowledge');
      const i0 = typeof body.issue === 'string' && uuidPattern.test(body.issue) ? await store.get('storeIssues', body.issue) : null;
      const issue = i0 && i0.destination === 'ritual' ? i0 : null;
      await require(op, [R.fulfil], issue ? placeOf(issue) : null, typeof body.issue === 'string' ? body.issue.slice(0, 64) : undefined);
      const place = placeOf(issue!);
      if (issue!.issuedBy === op.actor.personId) return refuse(op, 'self_custody_refused', 403, place, issue!.id);
      if (issue!.handedTo !== op.actor.personId && !can(op, R.schedule, place)) return refuse(op, 'not_assigned_priest', 409, place, issue!.id);
      const received = intIn(body.receivedQty, 0), note = body.note === undefined || body.note === '' ? undefined : text(body.note, 5, 200);
      if (received === null || note === null) return refuse(op, received === null ? 'invalid_quantity' : 'invalid_note', 400, place, issue!.id);
      if (received > issue!.quantity) return refuse(op, 'more_than_issued', 409, place, issue!.id, { issued: issue!.quantity, received });
      if (received !== issue!.quantity && !note) return refuse(op, 'note_required', 400, place, issue!.id);
      return guarded(op, place, issue!.id, async tx => {
        const at = tx.now().toISOString(), matches = received === issue!.quantity;
        const ack = { by: op.actor.personId, at, receivedQty: received, matches, ...(note ? { note } : {}) };
        if (!await tx.update('storeIssues', issue!.id, { ack: null }, { ack })) throw new Refusal('issue_already_acknowledged', 409);
        await tx.append(event(op, 'allowed', place, issue!.id, { number: issue!.number, issued: issue!.quantity, receivedQty: received, matches }));
        return { issue: { ...issue!, ack } };
      });
    },

    // ---- 4. What was used, what goes back, what was wasted. Only against acknowledged material, never more than the priest holds. ----
    async consume(session: string, body: Record<string, unknown>) { return account(session, body, 'consume'); },
    async waste(session: string, body: Record<string, unknown>) { return account(session, body, 'waste'); },

    async returnUnused(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.materials.return');
      const { doc, place } = await priestOnly(op, await requestOf(body.materialRequest), body.materialRequest);
      const requestKey = keyOf(body), line = intIn(body.line, 1, 50), quantity = intIn(body.quantity, 1), lotId = typeof body.storesLot === 'string' && uuidPattern.test(body.storesLot) ? body.storesLot : null;
      const invalid = !requestKey ? 'request_key_required' : !line ? 'invalid_line' : !quantity ? 'invalid_quantity' : !lotId ? 'stores_lot_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, doc.id, { field: invalid });
      return guarded(op, place, doc.id, async tx => {
        const fresh = (await tx.get('materialRequests', doc.id))!;
        const dup = fresh.returns.find(r => (r as unknown as { requestKey?: string }).requestKey === requestKey);
        if (dup) return { request: fresh, return: dup, replayed: true };
        const l = fresh.lines.find(x => x.n === line);
        if (!l) throw new Refusal('material_line_not_found', 404);
        if (!['partly_issued', 'issued'].includes(fresh.status)) throw new Refusal('material_request_not_open', 409, { status: fresh.status });
        const issues = await tx.find('storeIssues', { institution: fresh.institution, occurrenceId: fresh.ritual!.occurrenceId });
        if (!issues.some(i => l.issueIds.includes(i.id) && i.storesLotId === lotId)) throw new Refusal('stores_lot_not_from_this_request', 409);
        if (!issues.filter(i => l.issueIds.includes(i.id)).every(i => i.ack)) throw new Refusal('issue_not_acknowledged', 409);
        if (quantity! > outstanding(l)) throw new Refusal('return_exceeds_unused', 409, { outstanding: outstanding(l) });
        const sl = (await tx.get('storesLots', lotId!))!, bal = balancesOf(sl), at = tx.now().toISOString(), { number } = await numberFor(tx, fresh.institution, 'RET');
        const retId = randomUUID(), entry = { issueId: retId, number, occurrenceNumber: fresh.ritual!.occurrenceNumber, quantity: -quantity!, at };
        if (!await tx.update('storesLots', sl.id, { version: sl.version }, { onHand: sl.onHand + quantity!, ritualIssuedQty: (sl.ritualIssuedQty ?? 0) - quantity!, ritualIssues: [...(sl.ritualIssues ?? []), entry], status: 'available',
          locations: { ...bal, [returnsLocation]: (bal[returnsLocation] ?? 0) + quantity! }, version: sl.version + 1 })) throw new Retry();
        const ret = { id: retId, number, line: line!, quantity: quantity!, kitchenLotId: '', storesLotId: sl.id, status: 'awaiting_quality' as const, by: op.actor.personId, at, requestKey: requestKey! } as MaterialRequest['returns'][number];
        const lines = fresh.lines.map(x => x.n === line ? { ...x, returnedQty: x.returnedQty + quantity! } : x);
        const set = { lines, returns: [...fresh.returns, ret], version: fresh.version + 1, history: [...fresh.history, { at, by: op.actor.personId, action: 'returned', detail: { line: line!, quantity: quantity!, number } }] };
        if (!await tx.update('materialRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { number: fresh.number, returnNumber: number, line: line!, quantity: quantity!, storesLot: sl.id }));
        return { request: { ...fresh, ...set }, return: ret, replayed: false };
      });
    },

    // Quality check of returned material by a person who did not return it (storekeeper): back to the main store, or discarded.
    async verifyReturn(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.materials.verify_return');
      const doc = await requestOf(body.materialRequest);
      await require(op, [S.issue], doc ? placeOf(doc) : null, typeof body.materialRequest === 'string' ? body.materialRequest.slice(0, 64) : undefined);
      const place = placeOf(doc!), outcome = body.outcome === 'restock' || body.outcome === 'discard' ? body.outcome : null, note = text(body.note, 5, 250);
      const retId = typeof body.return === 'string' && uuidPattern.test(body.return) ? body.return : null;
      if (!outcome || !note || !retId) return refuse(op, !note ? 'note_required' : !retId ? 'return_required' : 'invalid_outcome', 400, place, doc!.id);
      return guarded(op, place, doc!.id, async tx => {
        const fresh = (await tx.get('materialRequests', doc!.id))!, r = fresh.returns.find(x => x.id === retId);
        if (!r || !r.storesLotId) throw new Refusal('return_not_found', 404);
        if (r.by === op.actor.personId) throw new Refusal('self_verification_refused', 403);
        if (r.status !== 'awaiting_quality') throw new Refusal('return_already_verified', 409, { status: r.status });
        const sl = (await tx.get('storesLots', r.storesLotId))!, bal = balancesOf(sl), at = tx.now().toISOString();
        if (outcome === 'restock' && sl.expiresOn && sl.expiresOn < istDay(tx.now())) throw new Refusal('lot_expired_cannot_restock', 409);
        const lotSet = outcome === 'restock'
          ? { locations: { ...bal, [returnsLocation]: (bal[returnsLocation] ?? 0) - r.quantity, [mainLocation]: (bal[mainLocation] ?? 0) + r.quantity } }
          : { onHand: sl.onHand - r.quantity, disposedQty: (sl.disposedQty ?? 0) + r.quantity, locations: { ...bal, [returnsLocation]: (bal[returnsLocation] ?? 0) - r.quantity }, status: sl.onHand - r.quantity ? 'available' as const : 'depleted' as const };
        if (!await tx.update('storesLots', sl.id, { version: sl.version }, { ...lotSet, version: sl.version + 1 })) throw new Retry();
        const returns = fresh.returns.map(x => x.id === retId ? { ...x, status: outcome === 'restock' ? 'restocked' as const : 'discarded' as const, verified: { by: op.actor.personId, at, outcome, note: redactNote(note, 250) } } : x);
        const set = { returns, version: fresh.version + 1, history: [...fresh.history, { at, by: op.actor.personId, action: 'return_' + outcome, detail: { number: r.number } }] };
        if (!await tx.update('materialRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { number: fresh.number, returnNumber: r.number, outcome, quantity: r.quantity, note: redactText(note) }));
        return { request: { ...fresh, ...set } };
      });
    },

    // The occurrence a ritual material request belongs to (for the page that follows a stores action). Read only; own temple only.
    async occurrenceOf(session: string, id: unknown) {
      const op = await operation(session, 'ritual.materials.read');
      const doc = await requestOf(id);
      await require(op, [R.schedule, R.fulfil, S.issue, ...S.read], doc ? placeOf(doc) : null, typeof id === 'string' ? id.slice(0, 64) : undefined);
      return doc!.ritual!.occurrenceId;
    },

    // ---- Everything the materials page of one occurrence shows (ritual lead, assigned priest, storekeeper, Executive Officer). Read only. ----
    async view(session: string, occurrenceId: string) {
      const op = await operation(session, 'ritual.materials.read');
      const occ = uuidPattern.test(occurrenceId) ? await store.get('ritualOccurrences', occurrenceId) : null;
      await require(op, [R.schedule, R.fulfil, S.issue, ...S.read], occ ? placeOf(occ) : null, occurrenceId.slice(0, 64));
      const o = occ!, place = placeOf(o);
      const lead = can(op, R.schedule, place), keeper = can(op, S.issue, place), priest = o.priestId === op.actor.personId || lead;
      const active = await storesOn(store, o.institution);
      const requests = (await store.find('materialRequests', { institution: o.institution, planId: o.id })).filter(r => r.ritual && r.status !== 'cancelled');
      const request = requests[requests.length - 1] ?? null;
      const issues = request ? (await store.find('storeIssues', { institution: o.institution, occurrenceId: o.id })).filter(i => i.destination === 'ritual') : [];
      const today = istDay(new Date());
      const lots: { id: string; ingredientId: string; supplierLot: string; expiresOn: string | null; available: number }[] = [];
      if (request && keeper) for (const l of request.lines) {
        for (const lot of await store.find('storesLots', { institution: o.institution, ingredientId: l.ingredientId })) {
          if (lot.goods || (lot.expiresOn && lot.expiresOn < today) || lot.qc?.status === 'held' || lot.qc?.status === 'failed') continue;
          const own = l.reserved.find(r => r.storesLotId === lot.id)?.quantity ?? 0;
          const available = Math.min(lot.onHand - (lot.unverifiedQty ?? 0), lot.onHand - (lot.reservedQty ?? 0) + own);
          if (available > 0) lots.push({ id: lot.id, ingredientId: l.ingredientId, supplierLot: lot.supplierLot, expiresOn: lot.expiresOn ?? null, available });
        }
      }
      const returnLots = request ? [...new Set(issues.map(i => i.storesLotId))] : [];
      const profile = await store.get('ritualMaterialProfiles', o.institution + '|' + o.itemId);
      const lines = request ? request.lines.map(l => ({ n: l.n, ingredient: l.ingredientName, unit: l.unit, required: l.required, issued: l.issuedQty, consumed: l.consumedQty ?? 0, returned: l.returnedQty, waste: l.wasteQty, withPriest: outstanding(l) })) : [];
      const pending = request ? request.returns.filter(r => r.status === 'awaiting_quality').length : 0;
      return { storesActive: active, occurrence: { id: o.id, number: o.number, itemName: o.itemName, day: o.day, start: o.start, end: o.end, status: o.status, priestId: o.priestId ?? null },
        request, issues, lots, returnLots, lines, pendingReturns: pending, standard: (profile?.materials ?? []).map(m => ({ ingredientId: m.ingredientId, name: m.name, unit: m.unit, perPerformance: m.perPerformance })),
        canClose: !!request && ['reserved', 'partly_issued', 'issued'].includes(request.status) && lines.every(l => l.withPriest === 0) && pending === 0,
        personId: op.actor.personId, can: { plan: lead, reserve: keeper, issue: keeper, verify: keeper, close: keeper || lead, priest, lead } };
    },

    // ---- 5. Reconciliation of the occurrence's materials: issued = consumed + returned + waste (+ still with the priest). ----
    async reconcile(session: string, id: string) {
      const op = await operation(session, 'ritual.materials.read');
      const doc = await requestOf(id);
      await require(op, [R.schedule, R.fulfil, S.issue, ...S.read], doc ? placeOf(doc) : null, id.slice(0, 64));
      const lines = doc!.lines.map(l => ({ n: l.n, ingredient: l.ingredientName, unit: l.unit, required: l.required, issued: l.issuedQty, consumed: l.consumedQty ?? 0, returned: l.returnedQty, waste: l.wasteQty,
        withPriest: outstanding(l), variance: (l.consumedQty ?? 0) + l.wasteQty - l.required, balanced: outstanding(l) >= 0 }));
      const pending = doc!.returns.filter(r => r.status === 'awaiting_quality').length;
      return { request: doc, lines, pendingReturns: pending, canClose: lines.every(l => l.balanced && l.withPriest === 0) && pending === 0 };
    },
    // Closing releases what is still reserved. Only once every issued quantity is explained and every return is verified.
    async close(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.materials.close');
      const doc = await requestOf(body.materialRequest);
      await require(op, [S.issue, R.schedule], doc ? placeOf(doc) : null, typeof body.materialRequest === 'string' ? body.materialRequest.slice(0, 64) : undefined);
      const place = placeOf(doc!);
      return guarded(op, place, doc!.id, async tx => {
        const fresh = (await tx.get('materialRequests', doc!.id))!;
        if (fresh.status === 'closed') return { request: fresh, replayed: true };
        if (!['reserved', 'partly_issued', 'issued'].includes(fresh.status)) throw new Refusal('material_request_not_open', 409, { status: fresh.status });
        for (const l of fresh.lines) if (outstanding(l) !== 0) throw new Refusal('material_still_with_priest', 409, { line: l.n, unexplained: outstanding(l) });
        if (fresh.returns.some(r => r.status === 'awaiting_quality')) throw new Refusal('returns_awaiting_quality', 409);
        for (const l of fresh.lines) for (const r of l.reserved) {
          const cur = (await tx.get('storesLots', r.storesLotId))!;
          if (!await tx.update('storesLots', cur.id, { version: cur.version }, { reservedQty: Math.max(0, (cur.reservedQty ?? 0) - r.quantity), version: cur.version + 1 })) throw new Retry();
        }
        const at = tx.now().toISOString();
        const set = { status: 'closed' as const, lines: fresh.lines.map(l => ({ ...l, reserved: [] })), version: fresh.version + 1, history: [...fresh.history, { at, by: op.actor.personId, action: 'closed' }] };
        if (!await tx.update('materialRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { number: fresh.number, closed: true }));
        return { request: { ...fresh, ...set }, replayed: false };
      });
    },
  };

  async function account(session: string, body: Record<string, unknown>, kind: 'consume' | 'waste') {
    const op = await operation(session, 'ritual.materials.' + kind);
    const { doc, place } = await priestOnly(op, await requestOf(body.materialRequest), body.materialRequest);
    const requestKey = keyOf(body), line = intIn(body.line, 1, 50), quantity = intIn(body.quantity, 1), reason = kind === 'waste' ? text(body.reason, 5, 200) : undefined;
    const invalid = !requestKey ? 'request_key_required' : !line ? 'invalid_line' : !quantity ? 'invalid_quantity' : kind === 'waste' && !reason ? 'reason_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, doc.id, { field: invalid });
    return guarded(op, place, doc.id, async tx => {
      const fresh = (await tx.get('materialRequests', doc.id))!, l = fresh.lines.find(x => x.n === line);
      if (!l) throw new Refusal('material_line_not_found', 404);
      const seen = kind === 'consume' ? (fresh.consumed ?? []).find(c => c.requestKey === requestKey) : null;
      if (seen) return { request: fresh, replayed: true };
      if (kind === 'waste' && fresh.waste.some(w => (w as unknown as { requestKey?: string }).requestKey === requestKey)) return { request: fresh, replayed: true };
      if (!['partly_issued', 'issued'].includes(fresh.status)) throw new Refusal('material_request_not_open', 409, { status: fresh.status });
      const issues = (await tx.find('storeIssues', { institution: fresh.institution, occurrenceId: fresh.ritual!.occurrenceId })).filter(i => l.issueIds.includes(i.id));
      if (!issues.length || !issues.every(i => i.ack)) throw new Refusal('issue_not_acknowledged', 409);
      if (quantity! > outstanding(l)) throw new Refusal(kind === 'consume' ? 'consumption_exceeds_issued' : 'waste_exceeds_unused', 409, { outstanding: outstanding(l) });
      const at = tx.now().toISOString();
      const lines = fresh.lines.map(x => x.n === line ? { ...x, ...(kind === 'consume' ? { consumedQty: (x.consumedQty ?? 0) + quantity! } : { wasteQty: x.wasteQty + quantity! }) } : x);
      const set = { lines, version: fresh.version + 1, ...(kind === 'consume' ? { consumed: [...(fresh.consumed ?? []), { line: line!, quantity: quantity!, by: op.actor.personId, at, requestKey: requestKey! }] }
        : { waste: [...fresh.waste, { line: line!, quantity: quantity!, reason: redactNote(reason!, 250), by: op.actor.personId, at, requestKey: requestKey! } as MaterialRequest['waste'][number]] }),
        history: [...fresh.history, { at, by: op.actor.personId, action: kind, detail: { line: line!, quantity: quantity! } }] };
      if (!await tx.update('materialRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
      await tx.append(event(op, 'allowed', place, fresh.id, { number: fresh.number, line: line!, quantity: quantity!, ...(reason ? { wasteReason: redactText(reason) } : {}) }));
      return { request: { ...fresh, ...set }, replayed: false };
    });
  }
}
export type RitualMaterials = ReturnType<typeof makeRitualMaterials>;

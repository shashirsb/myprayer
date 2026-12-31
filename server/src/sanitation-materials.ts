// Phase 10 (Red Team): cleaning consumables and PPE on the Phase 7 authoritative stock ledger. There is no second balance: a sanitation material request is a
// stores material request (same reservations, same stores lots, same numbering) with a `sanitation` block, exactly as Phase 8 did for rituals.
//
//   attendant (or the supervisor for a named attendant) requests consumables / PPE ──► storekeeper reserves (stores-ledger reserveMaterial)
//     ──► storekeeper issues to the named attendant (a stores issue, destination "sanitation": PPE is traceable to the individual)
//     ──► the attendant, not the storekeeper, acknowledges what arrived ──► the attendant records what was used, what goes back and what was wasted
//     ──► a returned quantity waits at the returns location until a different person verifies it (restock or discard)
//     ──► reconciliation per line: issued = consumed + returned + waste; the request closes only when every line is explained
//
// Once the temple has activated Procurement and Stores, the older sanitation-only consumable ledger (src/sanitation-stock.ts, SN-15) refuses new receipts and
// issues (`stores_ledger_in_use`); its history stays readable. `migrate` recognises the remaining legacy balance on the ledger exactly once per item.
// Every allowed and refused action writes an evidence event; own temple only; request keys make retries idempotent.
import { createHash, randomUUID } from 'node:crypto';
import { redactNote, redactText } from './evidence.ts';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx, MaterialRequest, MaterialRequestLine, StoreIssue } from './hospitality-store.ts';
import { sanitationPolicy } from './sanitation-policy.ts';
import type { makeSanitation } from './sanitation.ts';
import { istDay } from './settlement.ts';
import { balancesOf, mainLocation } from './stores.ts';
import { returnsLocation } from './stores-ledger.ts';
import { storesPolicy } from './stores-policy.ts';

type Ctx = ReturnType<typeof makeSanitation>['ctx'];
const P = sanitationPolicy.permissions, S = storesPolicy.permissions;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const intIn = (v: unknown, min: number, max = storesPolicy.maxQuantity) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,10}$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
export const outstanding = (l: MaterialRequestLine) => l.issuedQty - (l.consumedQty ?? 0) - l.returnedQty - l.wasteQty;

export function makeSanitationMaterials(store: HospitalityStore, access: FundAccess, options: HospitalityOptions, ctx: Ctx) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, guarded, can, placeOf, activeIn, synthetic } = core;
  const keyOf = (b: Record<string, unknown>) => typeof b.requestKey === 'string' && keyPattern.test(b.requestKey) ? b.requestKey : null;
  const storesOn = async (reader: { get: HospitalityTx['get'] }, institution: string) => ((await reader.get('modules', `${institution}|procurement`))?.state ?? 'not_requested') === 'active';
  const numberFor = async (tx: HospitalityTx, institution: string, series: string) => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'STORES-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  const requestOf = async (id: unknown) => {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('materialRequests', id) : null;
    return doc && doc.sanitation ? doc : null;
  };
  const refOf = (v: unknown) => typeof v === 'string' ? v.slice(0, 64) : undefined;
  // The named attendant (or the supervisor) accounts for the material; nobody else holding the perform permission may.
  async function recipientOnly(op: Awaited<ReturnType<typeof operation>>, doc: MaterialRequest | null, ref: unknown) {
    const place = doc ? placeOf(doc) : null;
    await ctx.require(op, [P.perform], place, refOf(ref));
    if (doc && place && doc.sanitation!.recipientId !== op.actor.personId) return refuse(op, 'not_the_recipient', 409, place, doc.id, { number: doc.number });
    return { doc: doc!, place: place! };
  }

  async function account(session: string, body: Record<string, unknown>, kind: 'consume' | 'waste') {
    const op = await operation(session, 'sanitation.materials.' + kind);
    const { doc, place } = await recipientOnly(op, await requestOf(body.materialRequest), body.materialRequest);
    const requestKey = keyOf(body), line = intIn(body.line, 1, 50), quantity = intIn(body.quantity, 1), reason = kind === 'waste' ? text(body.reason, 5, 200) : undefined;
    const invalid = !requestKey ? 'request_key_required' : !line ? 'invalid_line' : !quantity ? 'invalid_quantity' : kind === 'waste' && !reason ? 'reason_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, doc.id, { field: invalid });
    return guarded(op, place, doc.id, async tx => {
      const fresh = (await tx.get('materialRequests', doc.id))!, l = fresh.lines.find(x => x.n === line);
      if (!l) throw new Refusal('material_line_not_found', 404);
      if (kind === 'consume' && (fresh.consumed ?? []).some(c => c.requestKey === requestKey)) return { request: fresh, replayed: true };
      if (kind === 'waste' && fresh.waste.some(w => (w as unknown as { requestKey?: string }).requestKey === requestKey)) return { request: fresh, replayed: true };
      if (!['partly_issued', 'issued'].includes(fresh.status)) throw new Refusal('material_request_not_open', 409, { status: fresh.status });
      const issues = (await tx.find('storeIssues', { institution: fresh.institution, handedTo: op.actor.personId })).filter(i => l.issueIds.includes(i.id));
      if (!issues.length || !issues.every(i => i.ack)) throw new Refusal('issue_not_acknowledged', 409);
      if (quantity! > outstanding(l)) throw new Refusal(kind === 'consume' ? 'consumption_exceeds_issued' : 'waste_exceeds_unused', 409, { outstanding: outstanding(l) });
      const at = tx.now().toISOString();
      const lines = fresh.lines.map(x => x.n === line ? { ...x, ...(kind === 'consume' ? { consumedQty: (x.consumedQty ?? 0) + quantity! } : { wasteQty: x.wasteQty + quantity! }) } : x);
      const set = { lines, version: fresh.version + 1, ...(kind === 'consume' ? { consumed: [...(fresh.consumed ?? []), { line: line!, quantity: quantity!, by: op.actor.personId, at, requestKey: requestKey! }] }
        : { waste: [...fresh.waste, { line: line!, quantity: quantity!, reason: redactNote(reason!, 250), by: op.actor.personId, at, requestKey: requestKey! } as MaterialRequest['waste'][number]] }),
        history: [...fresh.history, { at, by: op.actor.personId, action: kind, detail: { line: line!, quantity: quantity! } }] };
      if (!await tx.update('materialRequests', fresh.id, { version: fresh.version }, set)) throw new Retry();
      await tx.append(event(op, 'allowed', place, fresh.id, { number: fresh.number, kind, line: line!, quantity: quantity!, ...(reason ? { reason: redactText(reason) } : {}) }));
      return { request: { ...fresh, ...set }, replayed: false };
    });
  }

  return {
    // ---- 1. Request consumables / PPE. An attendant requests for themselves; a supervisor may name an attendant of the same temple. ----
    async request(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.materials.request');
      const { temple, place } = await ctx.myTemple(op);
      await ctx.require(op, [P.materialsRequest], place, temple.id);
      const requestKey = keyOf(body);
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, temple.id, { field: 'request_key_required' });
      const purpose = text(body.purpose, 5, 200);
      if (!purpose) return refuse(op, 'purpose_required', 400, place, temple.id, { field: 'purpose' });
      const raw = Array.isArray(body.lines) ? body.lines as Record<string, unknown>[] : body.ingredient !== undefined ? [{ ingredient: body.ingredient, quantity: body.quantity, ppe: body.ppe === true || body.ppe === 'true' || body.ppe === 'on' }] : [];
      if (!raw.length || raw.length > 20) return refuse(op, 'invalid_line', 400, place, temple.id, { field: 'invalid_line' });
      const wanted: { ingredientId: string; quantity: number; ppe: boolean }[] = [];
      for (const l of raw) {
        const id = typeof l?.ingredient === 'string' && uuidPattern.test(l.ingredient) ? l.ingredient : null, q = intIn(l?.quantity, 1);
        if (!id || !q || wanted.some(w => w.ingredientId === id)) return refuse(op, 'invalid_line', 400, place, temple.id, { field: 'invalid_line' });
        wanted.push({ ingredientId: id, quantity: q, ppe: l.ppe === true });
      }
      const named = typeof body.recipient === 'string' && uuidPattern.test(body.recipient) ? body.recipient : op.actor.personId;
      const supervisor = ctx.can(op, P.schedule, place);
      if (named !== op.actor.personId && !supervisor) return refuse(op, 'not_your_request', 403, place, temple.id);
      const target = (await ctx.people(temple, op.at)).cleaners.find(c => c.personId === named) ?? (named === op.actor.personId ? { personId: named } : undefined);
      if (!target) return refuse(op, 'recipient_not_eligible', 409, place, temple.id);
      const print = fingerprint({ named, purpose, wanted });
      return guarded(op, place, temple.id, async tx => {
        await activeIn(tx, temple.id, 'sanitation');
        if (!await storesOn(tx, temple.id)) throw new Refusal('stores_not_active_use_legacy_stock', 409);
        const [existing] = await tx.find('materialRequests', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.requestedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          return { request: existing, replayed: true };
        }
        const lines: MaterialRequestLine[] = [];
        for (const w of wanted) {
          const sample = (await tx.find('storesLots', { institution: temple.id, ingredientId: w.ingredientId }))[0];
          const item = sample ?? (await tx.find('storeItems', { institution: temple.id, ingredientId: w.ingredientId }))[0];
          const name = sample?.ingredientName ?? (item as { name?: string; nameEn?: string } | undefined)?.nameEn ?? (item as { name?: string } | undefined)?.name;
          const unit = sample?.unit ?? (item as { unit?: string } | undefined)?.unit;
          if (!name || !unit) throw new Refusal('material_item_unknown', 409, { ingredient: w.ingredientId });
          lines.push({ n: lines.length + 1, ingredientId: w.ingredientId, ingredientName: name, unit: unit as MaterialRequestLine['unit'], required: w.quantity, reserved: [], issuedQty: 0, issueIds: [], returnedQty: 0, wasteQty: 0, consumedQty: 0 });
        }
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, temple.id, 'MR');
        const request: MaterialRequest = { id: randomUUID(), institution: temple.id, ...(temple.jurisdiction ? { jurisdiction: temple.jurisdiction } : {}), number, seq, requestKey, fingerprint: print,
          planId: randomUUID(), planDate: istDay(tx.now()), offeringName: 'Cleaning materials', lines, status: 'requested', requestedBy: op.actor.personId, requestedAt: at, returns: [], waste: [],
          history: [{ at, by: op.actor.personId, action: 'requested', detail: { lines: lines.length, recipient: named } }], version: 1, consumed: [],
          sanitation: { recipientId: named, purpose: redactNote(purpose, 200), ppe: wanted.map((w, i) => w.ppe ? i + 1 : 0).filter(Boolean) }, ...synthetic(op) };
        if (await tx.insert('materialRequests', request) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, request.id, { number, lines: lines.length, ppeLines: request.sanitation!.ppe.length, recipient: named }));
        return { request, replayed: false };
      });
    },

    // ---- 2. Issue reserved material to the named attendant (storekeeper). Draws first on this request's own reservation. ----
    async issue(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.materials.issue');
      const doc = await requestOf(body.materialRequest);
      await ctx.require(op, [S.issue], doc ? placeOf(doc) : null, refOf(body.materialRequest));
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
        if (mr.sanitation!.recipientId === op.actor.personId) throw new Refusal('self_custody_refused', 403);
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
        const issueId = randomUUID(), entry = { issueId, number, occurrenceNumber: mr.number, quantity: quantity!, at }, left = lot.onHand - quantity!;
        if (!await tx.update('storesLots', lot.id, { version: lot.version }, { onHand: left, ritualIssuedQty: (lot.ritualIssuedQty ?? 0) + quantity!, status: left ? 'available' : 'depleted', ritualIssues: [...(lot.ritualIssues ?? []), entry],
          version: lot.version + 1, reservedQty: (lot.reservedQty ?? 0) - release, ...(lot.locations || location !== mainLocation ? { locations: { ...balancesOf(lot), [location!]: atLocation - quantity! } } : {}) })) throw new Retry();
        const issue: StoreIssue = { id: issueId, institution: mr.institution, ...(mr.jurisdiction ? { jurisdiction: mr.jurisdiction } : {}), number, seq, requestKey: requestKey!, fingerprint: print, storesLotId: lot.id,
          supplierLot: lot.supplierLot, ingredientId: lot.ingredientId, ingredientName: lot.ingredientName, unit: lot.unit, quantity: quantity!, destination: 'sanitation', handedTo: mr.sanitation!.recipientId,
          issuedBy: op.actor.personId, issuedAt: at, ...(location !== mainLocation ? { location: location! } : {}), ...synthetic(op) };
        if (await tx.insert('storeIssues', issue) === 'duplicate') throw new Retry();
        const lines = mr.lines.map(l => l.n !== line ? l : { ...l, issuedQty: l.issuedQty + quantity!, issueIds: [...l.issueIds, issueId],
          reserved: l.reserved.map(r => r.storesLotId === lot.id ? { ...r, quantity: r.quantity - release } : r).filter(r => r.quantity > 0) });
        const set = { lines, status: lines.every(l => l.issuedQty >= l.required) ? 'issued' as const : 'partly_issued' as const, version: mr.version + 1,
          history: [...mr.history, { at, by: op.actor.personId, action: 'issued', detail: { line: line!, quantity: quantity!, issue: number } }] };
        if (!await tx.update('materialRequests', mr.id, { version: mr.version }, set)) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, issueId, { number, storesLot: lot.id, supplierLot: lot.supplierLot, quantity: quantity!, unit: lot.unit, storesOnHand: left, handedTo: mr.sanitation!.recipientId,
          request: mr.number, ppe: mr.sanitation!.ppe.includes(line!) }), action: 'stores.sanitation.issue' });
        return { issue, request: { ...mr, ...set }, replayed: false };
      });
    },

    // ---- 3. The attendant (not the storekeeper) counts what arrived. ----
    async acknowledge(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.materials.acknowledge');
      const i0 = typeof body.issue === 'string' && uuidPattern.test(body.issue) ? await store.get('storeIssues', body.issue) : null;
      const issue = i0 && i0.destination === 'sanitation' ? i0 : null;
      await ctx.require(op, [P.perform], issue ? placeOf(issue) : null, refOf(body.issue));
      const place = placeOf(issue!);
      if (issue!.issuedBy === op.actor.personId) return refuse(op, 'self_custody_refused', 403, place, issue!.id);
      if (issue!.handedTo !== op.actor.personId) return refuse(op, 'not_the_recipient', 409, place, issue!.id);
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

    async consume(session: string, body: Record<string, unknown>) { return account(session, body, 'consume'); },
    async waste(session: string, body: Record<string, unknown>) { return account(session, body, 'waste'); },

    async returnUnused(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.materials.return');
      const { doc, place } = await recipientOnly(op, await requestOf(body.materialRequest), body.materialRequest);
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
        const issues = (await tx.find('storeIssues', { institution: fresh.institution, handedTo: fresh.sanitation!.recipientId })).filter(i => l.issueIds.includes(i.id));
        if (!issues.some(i => i.storesLotId === lotId)) throw new Refusal('stores_lot_not_from_this_request', 409);
        if (!issues.every(i => i.ack)) throw new Refusal('issue_not_acknowledged', 409);
        if (quantity! > outstanding(l)) throw new Refusal('return_exceeds_unused', 409, { outstanding: outstanding(l) });
        const sl = (await tx.get('storesLots', lotId!))!, bal = balancesOf(sl), at = tx.now().toISOString(), { number } = await numberFor(tx, fresh.institution, 'RET');
        const retId = randomUUID(), entry = { issueId: retId, number, occurrenceNumber: fresh.number, quantity: -quantity!, at };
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
      const op = await operation(session, 'sanitation.materials.verify_return');
      const doc = await requestOf(body.materialRequest);
      await ctx.require(op, [S.issue], doc ? placeOf(doc) : null, refOf(body.materialRequest));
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

    // ---- Reconciliation per line: issued = consumed + returned + waste (+ still held by the attendant). PPE lines are marked and name the individual. ----
    async reconcile(session: string, id: string) {
      const op = await operation(session, 'sanitation.materials.read');
      const doc = await requestOf(id);
      await ctx.require(op, [P.materialsRequest, S.issue, ...P.read], doc ? placeOf(doc) : null, refOf(id));
      const lines = doc!.lines.map(l => ({ n: l.n, item: l.ingredientName, unit: l.unit, ppe: doc!.sanitation!.ppe.includes(l.n), required: l.required, issued: l.issuedQty, consumed: l.consumedQty ?? 0, returned: l.returnedQty,
        waste: l.wasteQty, withAttendant: outstanding(l), balanced: outstanding(l) >= 0 }));
      const pending = doc!.returns.filter(r => r.status === 'awaiting_quality').length;
      return { request: doc, recipientId: doc!.sanitation!.recipientId, lines, pendingReturns: pending, canClose: lines.every(l => l.balanced && l.withAttendant === 0) && pending === 0 };
    },
    // Requests of this temple (own temple only), newest first; an attendant sees only those named for them.
    async list(session: string) {
      const op = await operation(session, 'sanitation.materials.read');
      const { temple, place } = await ctx.myTemple(op);
      await ctx.require(op, [P.materialsRequest, S.issue, ...P.read], place, temple.id);
      const all = (await store.find('materialRequests', { institution: temple.id })).filter(r => r.sanitation);
      const wide = can(op, S.issue, place) || P.read.some(p => can(op, p, place)) || ctx.can(op, P.schedule, place);
      return { requests: all.filter(r => wide || r.sanitation!.recipientId === op.actor.personId).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)) };
    },
    async close(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.materials.close');
      const doc = await requestOf(body.materialRequest);
      await ctx.require(op, [S.issue], doc ? placeOf(doc) : null, refOf(body.materialRequest));
      const place = placeOf(doc!);
      return guarded(op, place, doc!.id, async tx => {
        const fresh = (await tx.get('materialRequests', doc!.id))!;
        if (fresh.status === 'closed') return { request: fresh, replayed: true };
        if (!['requested', 'reserved', 'partly_issued', 'issued'].includes(fresh.status)) throw new Refusal('material_request_not_open', 409, { status: fresh.status });
        for (const l of fresh.lines) if (outstanding(l) !== 0) throw new Refusal('material_still_with_attendant', 409, { line: l.n, unexplained: outstanding(l) });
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
}

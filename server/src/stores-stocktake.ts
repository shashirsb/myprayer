// Phase 7: stocktake sessions. A storekeeper opens a count of one store location (every batch held there): the session fixes the reference time and the book quantity of each batch at that moment.
// Counters enter what is on the shelf; any line may be counted again (the last count stands, the earlier ones stay in the history). Stock may move while counting: the adjustment is
// (counted − expected at the reference time) applied to the CURRENT book, so a movement made after the reference time is never undone. A different person approves; only then do the adjustments
// reach the ledger. Nobody who counted may approve. Every step is evidence; a refused or rejected session changes no stock.
import { createHash, randomUUID } from 'node:crypto';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx, StoresLot, Stocktake } from './hospitality-store.ts';
import { balancesOf, mainLocation, storesGate } from './stores.ts';
import { storesPolicy } from './stores-policy.ts';

const P = storesPolicy.permissions;
const locationPattern = /^[a-z0-9][a-z0-9-]{1,23}$/;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);

export function makeStoresStocktake(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, placeOf, synthetic, activeIn, decide, reasonFor } = core;
  const gateFor = storesGate(activeIn);
  const load = async (op: Awaited<ReturnType<typeof operation>>, id: unknown, permissions: string[]) => {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('stocktakes', id) : null;
    await require(op, permissions, doc ? placeOf(doc) : null, typeof id === 'string' ? id.slice(0, 64) : undefined);
    return doc && doc.institution === op.actor.assignment?.institution ? doc : null;
  };
  return {
    async open(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.stocktake.open');
      const institution = op.actor.assignment?.institution;
      const temple = institution ? await options.registry.temple(institution) : null;
      if (!temple) return refuse(op, 'assignment_required', 403);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      await require(op, [P.receive], place, temple.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const location = body.location === undefined || body.location === '' ? mainLocation : typeof body.location === 'string' && locationPattern.test(body.location.trim()) ? body.location.trim() : null;
      const invalid = !requestKey ? 'request_key_required' : !location ? 'invalid_location' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const scope = typeof body.ingredient === 'string' && uuidPattern.test(body.ingredient) ? body.ingredient : null;
      const print = fingerprint({ location, scope });
      return guarded(op, place, temple.id, async tx => {
        await gateFor(tx, temple.id, false);
        const [again] = await tx.find('stocktakes', { institution: temple.id, requestKey: requestKey! });
        if (again) { if (again.fingerprint !== print || again.openedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409); return { stocktake: again, replayed: true }; }
        const open = (await tx.find('stocktakes', { institution: temple.id, location })).find(s => (s.status === 'counting' || s.status === 'submitted') && (s.scope ?? null) === scope);
        if (open) throw new Refusal('stocktake_already_open', 409, { number: open.number });
        const lots = (await tx.find('storesLots', { institution: temple.id })).filter(l => (balancesOf(l)[location!] ?? 0) > 0 || l.onHand > 0 && location === mainLocation).filter(l => !scope || l.ingredientId === scope);
        if (!lots.length) throw new Refusal('nothing_to_count', 409);
        const seq = await tx.nextNumber(temple.id, 'STORES-STK'), at = tx.now().toISOString();
        const st: Stocktake = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: `${temple.registryCode}/STK/${String(seq).padStart(6, '0')}`, requestKey: requestKey!, fingerprint: print, location: location!,
          referenceAt: at, ...(scope ? { scope } : {}), status: 'counting', openedBy: op.actor.personId, lines: lots.sort((a, b) => a.ingredientName.localeCompare(b.ingredientName) || a.supplierLot.localeCompare(b.supplierLot)).map((l, i) => ({ n: i + 1, storesLotId: l.id, supplierLot: l.supplierLot, ingredientName: l.ingredientName, unit: l.unit, expected: balancesOf(l)[location!] ?? 0, counts: [] })),
          version: 1, ...synthetic(op) };
        if (await tx.insert('stocktakes', st) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, st.id, { number: st.number, location: location!, lines: st.lines.length }));
        return { stocktake: st, replayed: false };
      });
    },
    // One counted quantity for one line; a second entry is a recount and the last one stands.
    async count(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.stocktake.count');
      const st0 = await load(op, body.stocktake, [P.receive]); if (!st0) return refuse(op, 'not_found', 404);
      const place = placeOf(st0), n = Number(body.line), counted = Number(body.counted);
      if (!Number.isInteger(n) || n < 1 || !Number.isInteger(counted) || counted < 0 || counted > storesPolicy.maxQuantity || body.counted === '' || body.counted === undefined) return refuse(op, 'invalid_count', 400, place, st0.id);
      return guarded(op, place, st0.id, async tx => {
        await gateFor(tx, st0.institution, false);
        const st = (await tx.get('stocktakes', st0.id))!;
        if (st.status !== 'counting') throw new Refusal('stocktake_not_counting', 409);
        const line = st.lines.find(x => x.n === n); if (!line) throw new Refusal('not_found', 404);
        const at = tx.now().toISOString();
        const lines = st.lines.map(x => x.n === n ? { ...x, counts: [...x.counts, { qty: counted, by: op.actor.personId, at }] } : x);
        if (!await tx.update('stocktakes', st.id, { version: st.version }, { lines, version: st.version + 1 })) throw new Retry();
        await tx.append(event(op, 'allowed', place, st.id, { number: st.number, line: n, counted, recount: line.counts.length > 0 }));
        return { stocktake: { ...st, lines, version: st.version + 1 } };
      });
    },
    async submit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.stocktake.submit');
      const st0 = await load(op, body.stocktake, [P.receive]); if (!st0) return refuse(op, 'not_found', 404);
      const place = placeOf(st0);
      return guarded(op, place, st0.id, async tx => {
        const st = (await tx.get('stocktakes', st0.id))!;
        if (st.status !== 'counting') throw new Refusal('stocktake_not_counting', 409);
        const missing = st.lines.filter(l => !l.counts.length).length;
        if (missing) throw new Refusal('lines_not_counted', 409, { missing });
        if (!await tx.update('stocktakes', st.id, { version: st.version }, { status: 'submitted', submittedAt: tx.now().toISOString(), version: st.version + 1 })) throw new Retry();
        await tx.append(event(op, 'allowed', place, st.id, { number: st.number, lines: st.lines.length }));
        return { stocktake: { ...st, status: 'submitted' as const, version: st.version + 1 } };
      });
    },
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stores.stocktake.decide');
      const st0 = typeof body.stocktake === 'string' && uuidPattern.test(body.stocktake) ? await store.get('stocktakes', body.stocktake) : null; if (!st0 || st0.institution !== op.actor.assignment?.institution) return refuse(op, 'not_found', 404);
      const place = placeOf(st0);
      const everyone = new Set([st0.openedBy, ...st0.lines.flatMap(l => l.counts.map(c => c.by))]);
      const authority = decide(op, P.approve, place, { initiatorPersonId: st0.openedBy, amountMinor: 0 });
      if (!authority || everyone.has(op.actor.personId)) return refuse(op, everyone.has(op.actor.personId) ? 'self_review_refused' : reasonFor(op, [P.approve], place), 403, place, st0.id);
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : body.decision === 'recount' ? 'counting' as const : null, reason = text(body.reason, 5, 200);
      if (!outcome || !reason) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place, st0.id);
      return guarded(op, place, st0.id, async tx => {
        await gateFor(tx, st0.institution, false);
        const st = (await tx.get('stocktakes', st0.id))!;
        if (st.status !== 'submitted') throw new Refusal('stocktake_not_submitted', 409);
        const at = tx.now().toISOString(), decision = { by: op.actor.personId, at, outcome: outcome === 'counting' ? 'recount' : outcome, reason, authorityReference: authority.authorityReference ?? '' };
        if (outcome === 'counting') { // sent back for recount: the lines stay, the counters may enter new quantities
          if (!await tx.update('stocktakes', st.id, { version: st.version }, { status: 'counting', decisions: [...(st.decisions ?? []), decision], version: st.version + 1 })) throw new Retry();
          await tx.append(event(op, 'allowed', place, st.id, { number: st.number, outcome: 'recount', reason }));
          return { stocktake: { ...st, status: 'counting' as const } };
        }
        const adjustments: { lot: string; delta: number }[] = [];
        if (outcome === 'approved') {
          for (const l of st.lines) {
            const counted = l.counts[l.counts.length - 1].qty, delta = counted - l.expected; if (!delta) continue;
            const lot = (await tx.get('storesLots', l.storesLotId))!, balances = balancesOf(lot), here = balances[st.location] ?? 0;
            if (here + delta < 0) throw new Refusal('stocktake_would_go_negative', 409, { line: l.n });
            const onHand = lot.onHand + delta;
            const set: Partial<StoresLot> = { onHand, countAdjustedQty: (lot.countAdjustedQty ?? 0) + delta, status: onHand ? 'available' : 'depleted', locations: { ...balances, [st.location]: here + delta } };
            if (!await tx.update('storesLots', lot.id, { version: lot.version }, { ...set, version: lot.version + 1 })) throw new Retry();
            adjustments.push({ lot: lot.id, delta });
          }
        }
        if (!await tx.update('stocktakes', st.id, { version: st.version }, { status: outcome, decisions: [...(st.decisions ?? []), decision], adjustments, version: st.version + 1 }, ['submitted'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, st.id, { number: st.number, outcome, adjustments: adjustments.length, reason, authorityReference: authority.authorityReference ?? '' }));
        return { stocktake: { ...st, status: outcome, adjustments } };
      });
    },
    async list(session: string) {
      const op = await operation(session, 'stores.stocktake.read');
      const institution = op.actor.assignment?.institution; if (!institution) return refuse(op, 'assignment_required', 403);
      return { stocktakes: (await store.find('stocktakes', { institution }, 200)).sort((a, b) => b.referenceAt.localeCompare(a.referenceAt)) };
    },
  };
}
export type StoresStocktake = ReturnType<typeof makeStoresStocktake>;

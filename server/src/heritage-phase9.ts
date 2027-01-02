// Red Team Phase 9 (Jewellery and Heritage): the additions found by the capability assessment (red-team/phase9/CAPABILITY-ASSESSMENT.md).
//  - precious gift lots from Fund Collection (named or anonymous donor, several ornaments, each traceable to the lot, exactly one asset per line);
//  - asset suspension / restricted use (an item on hold is unavailable for issue; lifting needs a different authoriser);
//  - restoration and conservation (propose, authorise, start, complete, independent verification; Procurement is linked by reference only);
//  - custodian replacement (governed hand-over of everything a suspended or departed custodian holds; the recipient must accept each item);
//  - temporary-custody and ritual-link views used by the reports and dashboards.
// All decisions stay provisional pilot decisions (DD-130 onward, red-team/DEPARTMENTAL-DECISIONS.md). No new permissions or roles: the existing JH permissions are used.
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { FundRefusal, Retry, text, uuidPattern } from './fund-core.ts';
import type { Operation, Place } from './fund-core.ts';
import type { GiftLine, HeritageGift, HeritageRestoration, Valuable } from './funds-store.ts';
import { P, grams, milligrams } from './heritage.ts';
import type { HeritageContext } from './heritage.ts';
import { heritageKindLabels, materialLabels, needsWeight } from './heritage-policy.ts';
import { istDay } from './settlement.ts';

const keyPattern = /^[A-Za-z0-9_-]{8,80}$/;
const personPattern = /^[A-Za-z0-9][A-Za-z0-9@._:-]{2,79}$/;
const referencePattern = /^[A-Za-z0-9][A-Za-z0-9/._: -]{2,63}$/;
const placeOf = (o: { institution: string; jurisdiction?: string }): Place => ({ id: o.institution, jurisdiction: o.jurisdiction });
const conditions = ['good', 'fair', 'worn', 'damaged'];
export const holdLabels: Record<string, string> = { suspended: 'Suspended (restricted use)', restoration: 'Under restoration' };
export const restorationStates: [string, string][] = [['proposed', 'Proposed'], ['authorised', 'Authorised'], ['rejected', 'Rejected'], ['in_progress', 'With the conservator'], ['returned', 'Returned, awaiting verification'], ['verified', 'Verified and closed'], ['cancelled', 'Cancelled']];

export function makeHeritagePhase9(ctx: HeritageContext) {
  const { store, hosp, operation, event, refuse, guarded, can, require, gate, numberFor, stepValuable, entry, facts, synthetic, loadValuable, notify, people, activeIn } = ctx;

  // ---------------------------------------------------------------- gift lots (Fund Collection to Jewellery and Heritage)
  type LineInput = Omit<GiftLine, 'valuableId' | 'registerNumber'>;
  function parseLines(raw: unknown, kinds: string[], weightRequired: boolean): LineInput[] | string {
    const rows = (typeof raw === 'string' ? raw.split(/\r?\n/) : Array.isArray(raw) ? raw.map(String) : []).map(r => r.trim()).filter(Boolean);
    if (!rows.length) return 'gift_lines_required';
    if (rows.length > 25) return 'too_many_gift_lines';
    const out: LineInput[] = [];
    for (const [i, row] of rows.entries()) {
      const [kind, material, weight, quantity, ...rest] = row.split('|').map(x => x.trim());
      const description = text(rest.join('|'), 5, 200);
      if (!kind || !kinds.includes(kind) || !heritageKindLabels.some(([k]) => k === kind)) return 'invalid_kind';
      if (!material || !materialLabels.some(([k]) => k === material)) return 'invalid_material';
      const mg = weight ? milligrams(weight) : undefined;
      if (mg === null) return 'invalid_weight';
      if (weightRequired && needsWeight(kind, material) && mg === undefined) return 'weight_required';
      const q = quantity ? Number(quantity) : 1;
      if (!Number.isInteger(q) || q < 1 || q > 999) return 'invalid_quantity';
      if (!description) return 'invalid_description';
      out.push({ line: i + 1, kind, material, description, quantity: q, ...(mg !== undefined ? { weightMilligrams: mg } : {}) });
    }
    return out;
  }
  const categoryFor = (kind: string, material: string): Valuable['category'] => ['deity-ornament', 'crown-kavacha'].includes(kind) ? 'jewellery'
    : material.startsWith('gold') ? 'gold' : material.startsWith('silver') ? 'silver' : 'other';

  const api = {
    // A devotee's gift of one or more precious items is recorded at the counter first (the lot keeps the donor, the Fund Collection receipt reference and every line).
    async recordGift(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.gift.record');
      const institution = op.actor.assignment?.institution;
      const temple = institution ? await ctx.options.registry.temple(institution) : null;
      if (!temple) return refuse(op, op.actor.assignment ? 'permission_denied' : 'assignment_required', 403);
      const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
      await require(op, [P.custody], place, temple.id);
      const { s } = await gate(op, temple.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const donorKind = body.donorKind === 'anonymous' ? 'anonymous' : body.donorKind === 'named' ? 'named' : null;
      const donorName = donorKind === 'named' ? text(body.donorName, 2, 80) : 'Anonymous donor';
      const occasion = text(body.occasion, 3, 120);
      const receiptRef = typeof body.receiptRef === 'string' && body.receiptRef.trim() ? body.receiptRef.trim().slice(0, 64) : undefined;
      const lines = parseLines(body.lines, s.settings.intakeKinds, s.settings.weightRequired);
      const invalid = !requestKey ? 'request_key_required' : !donorKind ? 'donor_kind_required' : !donorName ? 'donor_name_required' : !occasion ? 'invalid_description' : typeof lines === 'string' ? lines
        : receiptRef && !referencePattern.test(receiptRef) ? 'invalid_receipt_reference' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id);
      const prior = (await store.find('heritageGifts', { institution: temple.id, requestKey: requestKey! }, 1))[0];
      if (prior) return { gift: prior, replayed: true };
      // A Fund Collection receipt reference, when given, must be a real receipt of this temple that is still in force.
      if (receiptRef) {
        const receipt = (await store.find('donations', { institution: temple.id, number: receiptRef }, 1))[0];
        if (!receipt) return refuse(op, 'receipt_not_found', 404, place, temple.id);
        if (receipt.status !== 'issued') return refuse(op, 'receipt_not_in_force', 409, place, temple.id);
      }
      return guarded(op, place, temple.id, async tx => {
        await activeIn(tx, temple.id);
        const twin = (await tx.find('heritageGifts', { institution: temple.id, requestKey: requestKey! }))[0];
        if (twin) return { gift: twin, replayed: true };
        const at = tx.now().toISOString();
        const gift: HeritageGift = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: await numberFor(tx, temple.id, 'JGL'), requestKey: requestKey!,
          donorKind: donorKind!, donorDisplay: donorName!, ...(receiptRef ? { receiptRef } : {}), occasion: occasion!, recordedBy: op.actor.personId, recordedAt: at, lines: lines as GiftLine[],
          status: 'recorded', version: 1, history: [entry(op.actor.personId, at, 'recorded', { lines: (lines as GiftLine[]).length })], ...synthetic(op) };
        if (await tx.insert('heritageGifts', gift) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, gift.id, { giftNumber: gift.number, donorKind: gift.donorKind, lines: gift.lines.length, ...(receiptRef ? { receiptRef } : {}), occasion: redactText(occasion!, 120) }));
        return { gift, replayed: false };
      });
    },
    // The recorder initiates the transfer: one register entry per line, all or none. The entries wait for a DIFFERENT custodian to verify and take them (existing custody step).
    async transferGift(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.gift.transfer');
      const probe = typeof body.gift === 'string' && uuidPattern.test(body.gift) ? await store.get('heritageGifts', body.gift) : null;
      await require(op, [P.custody], probe ? placeOf(probe) : null, probe?.id);
      const gift = probe!;
      const place = placeOf(gift);
      const { s } = await gate(op, gift.institution, gift.id);
      if (gift.status === 'transferred') return { gift, replayed: true };
      return guarded(op, place, gift.id, async tx => {
        await activeIn(tx, gift.institution);
        const fresh = await tx.get('heritageGifts', gift.id);
        if (!fresh) throw new FundRefusal('gift_not_found', 404);
        if (fresh.status === 'transferred') return { gift: fresh, replayed: true };
        const at = tx.now().toISOString(), year = istDay(tx.now()).slice(0, 4);
        const lines: GiftLine[] = [];
        for (const l of fresh.lines) {
          const intakeNumber = await numberFor(tx, gift.institution, 'JHI');
          const temple = (await ctx.options.registry.temple(gift.institution))!;
          const v: Valuable = { id: randomUUID(), institution: gift.institution, jurisdiction: gift.jurisdiction, openingId: '', openingNumber: intakeNumber, boxCode: '', category: categoryFor(l.kind, l.material),
            description: l.description, quantity: l.quantity, ...(l.weightMilligrams !== undefined ? { weightMilligrams: l.weightMilligrams } : {}), recordedBy: op.actor.personId, recordedAt: at,
            status: 'awaiting_custody', registerNumber: `${temple.registryCode}/VAL-${year}/${String(await tx.nextNumber(gift.institution, 'VAL-' + year)).padStart(6, '0')}`, version: 1,
            intakeKey: `${gift.id}:${l.line}`, giftLine: `${gift.id}:${l.line}`, source: { kind: 'gift', reference: gift.number, intakeNumber },
            heritage: { kind: l.kind, material: l.material }, condition: 'good', valuations: [],
            history: [{ at, by: op.actor.personId, action: 'intake_recorded', detail: { intakeNumber, source: 'gift', giftNumber: gift.number, line: l.line, donor: gift.donorKind } }], ...synthetic(op) };
          if (await tx.insert('valuables', v) === 'duplicate') throw new Retry();
          lines.push({ ...l, valuableId: v.id, registerNumber: v.registerNumber });
          await tx.append(event(op, 'allowed', place, v.id, { ...facts(v), giftNumber: gift.number, line: l.line, intakeNumber, donorKind: gift.donorKind, ...(gift.receiptRef ? { receiptRef: gift.receiptRef } : {}) }));
        }
        if (!await tx.update('heritageGifts', gift.id, { version: fresh.version, status: 'recorded' }, { status: 'transferred', lines, transferredBy: op.actor.personId, transferredAt: at, version: fresh.version + 1,
          history: [...fresh.history, entry(op.actor.personId, at, 'transferred', { lines: lines.length })] })) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, gift.id, { giftNumber: gift.number, lines: lines.length }), action: 'heritage.gift.transferred' });
        return { gift: { ...fresh, status: 'transferred' as const, lines, transferredBy: op.actor.personId, transferredAt: at, version: fresh.version + 1 }, replayed: false };
      }).then(async r => {
        if (!r.replayed) {
          const crew = await people(await ctx.templeOf(gift.institution), op.at);
          await notify(s.settings, gift, 'issue_requested', crew.custodians.filter(p => p !== op.actor.personId), gift.id,
            { title: 'Precious gift awaiting custody', body: `${gift.number}: ${r.gift.lines.length} item(s) wait for a different custodian to verify and take them.`, subject: { id: gift.id, number: gift.number } });
        }
        return r;
      });
    },

    // ---------------------------------------------------------------- asset suspension and restricted use
    async suspend(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.asset.suspend');
      const v = await loadValuable(op, body.valuable, [P.custody, P.authorise, ...P.requestIssue]);
      const place = placeOf(v);
      await gate(op, v.institution, v.id);
      const reason = text(body.reason, 10, 300);
      if (!reason) return refuse(op, 'reason_required', 400, place, v.id, facts(v));
      if (v.hold) return refuse(op, 'item_on_hold', 409, place, v.id, { ...facts(v), hold: v.hold.kind });
      return guarded(op, place, v.id, async tx => {
        await activeIn(tx, v.institution);
        const at = tx.now().toISOString();
        const next = await stepValuable(tx, v.id, ['awaiting_custody', 'in_custody', 'transfer_pending'], { hold: { kind: 'suspended', reason: reason!, by: op.actor.personId, at } }, 'asset_suspended' as never, op.actor.personId, { reason: reason! });
        await tx.append({ ...event(op, 'allowed', place, v.id, { ...facts(v), reason: redactText(reason!, 300) }), action: 'heritage.asset.suspended' });
        return next;
      });
    },
    async reinstate(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.asset.reinstate');
      const probe = typeof body.valuable === 'string' && uuidPattern.test(body.valuable) ? await store.get('valuables', body.valuable) : null;
      const extra = { initiatorPersonId: probe?.hold?.by, amountMinor: 0 };
      const v = await loadValuable(op, body.valuable, [P.authorise], extra);
      const place = placeOf(v);
      await gate(op, v.institution, v.id);
      const reason = text(body.reason, 10, 300);
      if (!reason) return refuse(op, 'reason_required', 400, place, v.id, facts(v));
      if (v.hold?.kind !== 'suspended') return refuse(op, 'item_not_suspended', 409, place, v.id, facts(v));
      if (v.hold.by === op.actor.personId) return refuse(op, 'authoriser_not_independent', 403, place, v.id, facts(v));
      const authority = ctx.core.decide(op, P.authorise, place, extra);
      return guarded(op, place, v.id, async tx => {
        await activeIn(tx, v.institution);
        const next = await stepValuable(tx, v.id, ['awaiting_custody', 'in_custody', 'transfer_pending'], {}, 'asset_reinstated' as never, op.actor.personId, { reason: reason!, suspendedBy: v.hold!.by }, ['hold']);
        await tx.append({ ...event(op, 'allowed', place, v.id, { ...facts(v), reason: redactText(reason!, 300), authorityReference: redactText(authority?.authorityReference ?? '') }), action: 'heritage.asset.reinstated' });
        return next;
      });
    },

    // ---------------------------------------------------------------- restoration and conservation
    // custodian proposes; a different authoriser decides (EO; higher authority is a configurable departmental question, DD-140); the item is then held.
    async proposeRestoration(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.restoration.propose');
      const v = await loadValuable(op, body.valuable, [P.custody]);
      const place = placeOf(v);
      await gate(op, v.institution, v.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const kind = body.kind === 'external' ? 'external' : body.kind === 'internal' ? 'internal' : null;
      const reason = text(body.reason, 10, 300);
      const conservator = typeof body.conservator === 'string' && body.conservator.trim() ? text(body.conservator, 3, 120) : undefined;
      const dueBack = typeof body.dueBack === 'string' && body.dueBack.trim() ? body.dueBack.trim() : undefined;
      const procurementRef = typeof body.procurementRef === 'string' && body.procurementRef.trim() ? body.procurementRef.trim().slice(0, 64) : undefined;
      const invalid = !requestKey ? 'request_key_required' : !kind ? 'invalid_restoration_kind' : !reason ? 'reason_required' : kind === 'external' && !conservator ? 'conservator_required'
        : conservator === null ? 'invalid_conservator' : dueBack && !/^\d{4}-\d{2}-\d{2}$/.test(dueBack) ? 'invalid_due_back' : procurementRef && !referencePattern.test(procurementRef) ? 'invalid_procurement_reference' : null;
      if (invalid) return refuse(op, invalid, 400, place, v.id, facts(v));
      const replay = (v.restorations ?? []).find(r => r.requestKey === requestKey);
      if (replay) return { valuable: v, restoration: replay, replayed: true };
      if (v.custodian !== op.actor.personId) return refuse(op, 'not_current_custodian', 403, place, v.id, facts(v));
      if (v.status !== 'in_custody') return refuse(op, 'invalid_valuable_state', 409, place, v.id, { ...facts(v), status: v.status });
      if (v.hold) return refuse(op, 'item_on_hold', 409, place, v.id, { ...facts(v), hold: v.hold.kind });
      if (v.openIncident) return refuse(op, 'item_under_incident', 409, place, v.id, facts(v));
      if ((v.restorations ?? []).some(r => ['proposed', 'authorised', 'in_progress', 'returned'].includes(r.status))) return refuse(op, 'restoration_already_open', 409, place, v.id, facts(v));
      // A Procurement order is linked by reference only; the money stays in Procurement (DD-144).
      if (procurementRef) {
        // DD-151: the reference must be a purchase request of this temple that Procurement has approved (approved, partly or fully received); a draft, pending or rejected request is refused.
        const found = (await hosp.find('purchaseRequests', { institution: v.institution, number: procurementRef }, 1))[0];
        if (found && !['approved', 'partially_received', 'received'].includes(String((found as { status?: string }).status))) return refuse(op, 'procurement_reference_not_approved', 409, place, v.id, facts(v));
        if (!found) return refuse(op, 'procurement_reference_not_found', 404, place, v.id, facts(v));
      }
      return guarded(op, place, v.id, async tx => {
        await activeIn(tx, v.institution);
        const at = tx.now().toISOString();
        const fresh = await tx.get('valuables', v.id);
        if (fresh?.hold || (fresh?.restorations ?? []).some(r => ['proposed', 'authorised', 'in_progress', 'returned'].includes(r.status))) throw new FundRefusal('restoration_already_open', 409, facts(v));
        const r: HeritageRestoration = { id: randomUUID(), number: await numberFor(tx, v.institution, 'JRS'), requestKey: requestKey!, kind: kind!, reason: reason!, ...(v.condition ? { conditionBefore: v.condition } : {}),
          proposedBy: op.actor.personId, proposedAt: at, status: 'proposed', ...(conservator ? { conservator } : {}), ...(dueBack ? { dueBack } : {}), ...(procurementRef ? { procurementRef } : {}),
          history: [entry(op.actor.personId, at, 'proposed', { kind: kind! })] };
        const next = await stepValuable(tx, v.id, ['in_custody'], { restorations: [...(fresh?.restorations ?? []), r] }, 'restoration_proposed' as never, op.actor.personId, { number: r.number, kind: kind! });
        await tx.append({ ...event(op, 'allowed', place, v.id, { ...facts(v), restorationNumber: r.number, kind: kind!, reason: redactText(reason!, 300), ...(procurementRef ? { procurementRef } : {}) }), action: 'heritage.restoration.proposed' });
        return { valuable: next, restoration: r, replayed: false };
      });
    },
    async decideRestoration(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.restoration.decide');
      const probe = typeof body.valuable === 'string' && uuidPattern.test(body.valuable) ? await store.get('valuables', body.valuable) : null;
      const target = probe?.restorations?.find(r => r.id === body.restoration);
      const extra = { initiatorPersonId: target?.proposedBy, amountMinor: probe?.valuation?.valueMinor ?? 0 };
      const v = await loadValuable(op, body.valuable, [P.authorise], extra);
      const place = placeOf(v);
      await gate(op, v.institution, v.id);
      const r = v.restorations?.find(x => x.id === body.restoration);
      const decision = body.decision === 'authorise' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 300);
      if (!r || !decision || !reason) return refuse(op, 'invalid_decision', 400, place, v.id, facts(v));
      if (r.proposedBy === op.actor.personId || v.custodian === op.actor.personId) return refuse(op, 'authoriser_not_independent', 403, place, v.id, facts(v));
      if (r.status !== 'proposed') return refuse(op, 'invalid_restoration_state', 409, place, v.id, { ...facts(v), status: r.status });
      const authority = ctx.core.decide(op, P.authorise, place, extra);
      return guarded(op, place, v.id, async tx => {
        await activeIn(tx, v.institution);
        const at = tx.now().toISOString();
        const fresh = (await tx.get('valuables', v.id))!;
        const list = (fresh.restorations ?? []).map(x => x.id !== r.id ? x : { ...x, status: decision === 'authorise' ? 'authorised' as const : 'rejected' as const,
          authorisation: { by: op.actor.personId, at, reason: reason!, authorityReference: authority?.authorityReference ?? '', decision: decision === 'authorise' ? 'authorised' as const : 'rejected' as const },
          history: [...x.history, entry(op.actor.personId, at, decision === 'authorise' ? 'authorised' : 'rejected', { reason: redactText(reason!, 300) })] });
        if (!(fresh.restorations ?? []).some(x => x.id === r.id && x.status === 'proposed')) throw new FundRefusal('invalid_restoration_state', 409);
        const next = await stepValuable(tx, v.id, ['in_custody'], { restorations: list, ...(decision === 'authorise' ? { hold: { kind: 'restoration' as const, reason: 'Restoration ' + r.number, by: op.actor.personId, at, ref: r.number } } : {}) },
          (decision === 'authorise' ? 'restoration_authorised' : 'restoration_rejected') as never, op.actor.personId, { number: r.number });
        await tx.append({ ...event(op, 'allowed', place, v.id, { ...facts(v), restorationNumber: r.number, decision, reason: redactText(reason!, 300), authorityReference: redactText(authority?.authorityReference ?? '') }), action: 'heritage.restoration.' + decision });
        return { valuable: next, restoration: list.find(x => x.id === r.id)! };
      });
    },
    // Start: the custodian records the item's weight and condition as it leaves (or is opened for internal work). Complete: the custodian records what came back.
    async advanceRestoration(session: string, body: Record<string, unknown>) {
      const step = body.step === 'start' ? 'start' : body.step === 'complete' ? 'complete' : body.step === 'verify' ? 'verify' : body.step === 'cancel' ? 'cancel' : null;
      const op = await operation(session, 'heritage.restoration.' + (step ?? 'advance'));
      const probe = typeof body.valuable === 'string' && uuidPattern.test(body.valuable) ? await store.get('valuables', body.valuable) : null;
      const target = probe?.restorations?.find(r => r.id === body.restoration);
      const extra = { initiatorPersonId: target?.proposedBy, amountMinor: 0 };
      const v = await loadValuable(op, body.valuable, step === 'verify' ? [P.value, P.approve] : [P.custody], step === 'verify' ? extra : undefined);
      const place = placeOf(v);
      await gate(op, v.institution, v.id);
      const r = v.restorations?.find(x => x.id === body.restoration);
      if (!r || !step) return refuse(op, 'invalid_decision', 400, place, v.id, facts(v));
      const condition = typeof body.condition === 'string' && conditions.includes(body.condition) ? body.condition : null;
      const weight = body.weight === undefined || body.weight === '' ? undefined : milligrams(body.weight);
      const note = text(body.note, 5, 300);
      if (weight === null) return refuse(op, 'invalid_weight', 400, place, v.id, facts(v));
      const need: Record<string, string> = { start: 'authorised', complete: 'in_progress', verify: 'returned', cancel: 'authorised' };
      if (r.status !== need[step] && !(step === 'cancel' && r.status === 'proposed')) return refuse(op, 'invalid_restoration_state', 409, place, v.id, { ...facts(v), status: r.status });
      if (step === 'start' || step === 'complete') {
        if (v.custodian !== op.actor.personId) return refuse(op, 'not_current_custodian', 403, place, v.id, facts(v));
        if (!condition) return refuse(op, 'condition_required', 400, place, v.id, facts(v));
        if (step === 'complete' && !note) return refuse(op, 'note_required', 400, place, v.id, facts(v));
      }
      if (step === 'cancel' && !note) return refuse(op, 'reason_required', 400, place, v.id, facts(v));
      // Verification is by a person other than the one who proposed it or holds the item, and not the person who recorded the work.
      if (step === 'verify') {
        if (!note) return refuse(op, 'note_required', 400, place, v.id, facts(v));
        if ([r.proposedBy, v.custodian, r.completed?.by].includes(op.actor.personId)) return refuse(op, 'verifier_not_independent', 403, place, v.id, facts(v));
      }
      return guarded(op, place, v.id, async tx => {
        await activeIn(tx, v.institution);
        const at = tx.now().toISOString();
        const fresh = (await tx.get('valuables', v.id))!;
        const cur = (fresh.restorations ?? []).find(x => x.id === r.id);
        if (!cur || cur.status !== r.status) throw new FundRefusal('invalid_restoration_state', 409, { status: cur?.status ?? 'missing' });
        const patch: Partial<HeritageRestoration> = step === 'start' ? { status: 'in_progress', started: { by: op.actor.personId, at, ...(weight !== undefined ? { weightMilligrams: weight } : {}), condition: condition! } }
          : step === 'complete' ? { status: 'returned', completed: { by: op.actor.personId, at, ...(weight !== undefined ? { weightMilligrams: weight } : {}), condition: condition!, note: note! } }
          : step === 'verify' ? { status: 'verified', verification: { by: op.actor.personId, at, note: note! } } : { status: 'cancelled' };
        const list = (fresh.restorations ?? []).map(x => x.id !== r.id ? x : { ...x, ...patch, history: [...x.history, entry(op.actor.personId, at, step === 'cancel' ? 'cancelled' : (patch.status as string), { note: redactText(note ?? '', 300) })] });
        const set: Partial<Valuable> = { restorations: list };
        if (step === 'verify') Object.assign(set, { condition: (list.find(x => x.id === r.id)!.completed?.condition ?? fresh.condition) as Valuable['condition'], ...(list.find(x => x.id === r.id)!.completed?.weightMilligrams !== undefined ? { weightMilligrams: list.find(x => x.id === r.id)!.completed!.weightMilligrams } : {}) });
        const unset = step === 'verify' || step === 'cancel' ? ['hold'] : [];
        const next = await stepValuable(tx, v.id, ['in_custody'], set, ('restoration_' + (step === 'cancel' ? 'cancelled' : patch.status)) as never, op.actor.personId, { number: r.number }, unset);
        await tx.append({ ...event(op, 'allowed', place, v.id, { ...facts(v), restorationNumber: r.number, step, ...(condition ? { condition } : {}), ...(weight !== undefined ? { weightMilligrams: weight } : {}) }), action: 'heritage.restoration.' + step });
        return { valuable: next, restoration: list.find(x => x.id === r.id)! };
      });
    },

    // ---------------------------------------------------------------- read view for the Phase 9 pages and reports
    async view(session: string) {
      const op = await operation(session, 'heritage.register.read');
      const a = op.actor.assignment;
      const temple = a?.institution ? await ctx.options.registry.temple(a.institution) : null;
      if (!temple) return refuse(op, a ? 'permission_denied' : 'assignment_required', 403);
      const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
      if (!ctx.reader(op, place)) return refuse(op, 'permission_denied', 403, place, temple.id);
      const me = op.actor.personId, today = istDay(op.at);
      const [items, gifts, issues] = await Promise.all([store.find('valuables', { institution: temple.id }, 20000), store.find('heritageGifts', { institution: temple.id }, 5000), store.find('heritageIssues', { institution: temple.id }, 20000)]);
      const crew = await people(temple, op.at);
      const restorations = items.flatMap(v => (v.restorations ?? []).map(r => ({ ...r, valuableId: v.id, registerNumber: v.registerNumber ?? v.id, description: v.description, custodian: v.custodian, valueMinor: v.valuation?.valueMinor })));
      const holds = items.filter(v => v.hold).map(v => ({ id: v.id, registerNumber: v.registerNumber ?? v.id, description: v.description, hold: v.hold!, custodian: v.custodian }));
      const temporary = items.filter(v => v.tempCustody && v.custodian).map(v => ({ id: v.id, registerNumber: v.registerNumber ?? v.id, description: v.description, holder: v.custodian!, ...v.tempCustody!, overdue: v.tempCustody!.until < today }));
      const holdings = new Map<string, number>();
      for (const v of items) if (v.custodian && ['in_custody', 'transfer_pending'].includes(v.status)) holdings.set(v.custodian, (holdings.get(v.custodian) ?? 0) + 1);
      const cancelledRituals = new Set<string>();
      for (const i of issues) if (i.open && i.occurrenceRef) { const o = (await hosp.find('ritualOccurrences', { institution: temple.id, number: i.occurrenceRef }, 1))[0]; if (o?.status === 'cancelled') cancelledRituals.add(i.id); }
      await store.record(event(op, 'allowed', place, temple.id, { gifts: gifts.length, restorations: restorations.length }));
      return { temple: { id: temple.id, name: temple.name }, personId: me, today, gifts, restorations, holds, temporary, custodians: crew.custodians, holdings: [...holdings].map(([person, count]) => ({ person, count })),
        cancelledRituals: [...cancelledRituals], items: items.map(v => ({ id: v.id, registerNumber: v.registerNumber ?? v.id, description: v.description, status: v.status, custodian: v.custodian, hold: v.hold?.kind })),
        can: { recordGift: can(op, P.custody, place), propose: can(op, P.custody, place), decide: can(op, P.authorise, place, { initiatorPersonId: me + ':other', amountMinor: 0 }), replace: can(op, P.authorise, place, { initiatorPersonId: me + ':other', amountMinor: 0 }),
          suspend: can(op, P.custody, place) || can(op, P.authorise, place, { initiatorPersonId: me + ':other', amountMinor: 0 }), verify: can(op, P.value, place) || can(op, P.approve, place, { initiatorPersonId: me + ':other', amountMinor: 0 }) } };
    },

    // ---------------------------------------------------------------- custodian replacement (governed hand-over)
    async replaceCustodian(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'heritage.custodian.replace');
      const institution = op.actor.assignment?.institution;
      const temple = institution ? await ctx.options.registry.temple(institution) : null;
      if (!temple) return refuse(op, op.actor.assignment ? 'permission_denied' : 'assignment_required', 403);
      const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
      await require(op, [P.authorise], place, temple.id, { initiatorPersonId: op.actor.personId + ':other', amountMinor: 0 });
      const { s } = await gate(op, temple.id);
      const from = typeof body.from === 'string' && personPattern.test(body.from.trim()) ? body.from.trim() : null;
      const to = typeof body.to === 'string' && personPattern.test(body.to.trim()) ? body.to.trim() : null;
      const reason = text(body.reason, 10, 300);
      if (!from || !to || !reason || from === to) return refuse(op, 'invalid_replacement', 400, place, temple.id);
      const crew = await people(temple, op.at);
      if (crew.known && !crew.custodians.includes(to)) return refuse(op, 'recipient_not_eligible', 403, place, temple.id);
      const held = (await store.find('valuables', { institution: temple.id, custodian: from, status: 'in_custody' }, 5000)).filter(v => !v.hold || v.hold.kind === 'suspended');
      const moved: string[] = [];
      for (const v of held) {
        if (v.recordedBy === to) continue;
        try {
          await guarded(op, place, v.id, async tx => {
            const at = tx.now().toISOString();
            await stepValuable(tx, v.id, ['in_custody'], { status: 'transfer_pending', pendingTransfer: { to: to!, location: v.location ?? 'Temple strongroom', requestedBy: from, at, reason: 'Custodian replacement: ' + reason! } },
              'transfer_requested', op.actor.personId, { to: to!, from, reason: reason!, replacement: true });
            await tx.append({ ...event(op, 'allowed', place, v.id, { ...facts(v), from, to: to!, reason: redactText(reason!, 300) }), action: 'heritage.custodian.replacement' });
          });
          moved.push(v.id);
        } catch { /* an item that changed state meanwhile is left where it is and shows in the count */ }
      }
      await notify(s.settings, { institution: temple.id, jurisdiction: temple.jurisdiction }, 'issue_requested', [to!], 'rep-' + from + '-' + to + '-' + moved.length,
        { title: 'Items waiting for you to accept', body: `${moved.length} item(s) handed over from ${from} wait for your acceptance.` });
      return { from, to, requested: moved.length, skipped: held.length - moved.length };
    },
  };
  return api;
}
export type HeritagePhase9 = ReturnType<typeof makeHeritagePhase9>;
export { grams };

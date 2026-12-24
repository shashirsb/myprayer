// Physical hundi (offering box) collection (docs/modules/fund-collection.md). Anonymous box money: no donor receipt is ever issued for it
// and its totals stay apart from donation receipts.
//
// Lifecycle of one opening:  sealed box → opened (seal checked; discrepancy raised with evidence references) → counted by denomination
// (non-cash finds listed) → attested by independent authenticated witnesses (never the preparer or counter; policy decides how many and
// which roles) → finalized (box resealed; finds handed to the asset custodian) → remitted (bank deposit reference; counted vs deposited).
// Seal discrepancies, witness disputes and remittance variances are exceptions decided by a reviewer holding the policy's authority
// permission who is not the preparer, counter or raiser. Every transition is a conditional write on the opening's version, with its evidence.
import { randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import { redactText } from './evidence.ts';
import { FundRefusal, Retry, dayPattern, fundCore, keyPattern, refPattern, text, uuidPattern } from './fund-core.ts';
import type { FundAccess, FundOptions, Operation, Place } from './fund-core.ts';
import { denominations, findCategories, rupees, toPaise } from './fund-policy.ts';
import type { FindCategory, FundPolicy } from './fund-policy.ts';
import { scheduleKey, scheduleStatus } from './hundi-schedule.ts';
import type { FundStore, FundTx, HundiBox, HundiException, HundiFind, HundiOpening, Remittance, Valuable } from './funds-store.ts';
import { effectiveTotal } from './funds-store.ts';
import { istDay } from './settlement.ts';
import { post, postings, reverse } from './fund-ledger.ts';

const codePattern = /^[A-Z0-9][A-Z0-9-]{1,19}$/;
const sealPattern = /^[A-Za-z0-9][A-Za-z0-9-]{2,39}$/;
const decisionsFor: Record<HundiException['kind'], string[]> = { seal_discrepancy: ['accept'], witness_dispute: ['accept', 'recount'], remittance_variance: ['accept', 'reject'] };
const viewPermissions = ['hundi.count.record', 'temple.operations.read', 'finance.reconcile', 'adjustment.approve', 'asset.custody.record'];

// Denomination counts (whole pieces per denomination key) and non-cash find rows, as submitted by the count drawer or the API.
export function parseCount(body: Record<string, unknown>) {
  const raw = body.lines && typeof body.lines === 'object' && !Array.isArray(body.lines) ? body.lines as Record<string, unknown> : {};
  const lines: Record<string, number> = {};
  let bad = Object.keys(raw).some(k => !denominations.some(d => d.key === k));
  for (const d of denominations) {
    const v = raw[d.key];
    if (v === undefined || v === '') continue;
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,7}$/.test(v.trim()) ? Number(v.trim()) : NaN;
    if (!Number.isSafeInteger(n) || n < 0 || n > 1_000_000) bad = true; else if (n > 0) lines[d.key] = n;
  }
  const rows = body.finds && typeof body.finds === 'object' ? Object.values(body.finds as Record<string, unknown>) : [];
  const finds: HundiFind[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') { bad = true; continue; }
    const r = row as Record<string, unknown>;
    if (!r.category && !r.description && !r.quantity) continue;   // an empty form row
    const category = typeof r.category === 'string' && (findCategories as readonly string[]).includes(r.category) ? r.category as FindCategory : null;
    const description = text(r.description, 3, 160);
    const quantity = typeof r.quantity === 'string' && /^\d{1,4}$/.test(r.quantity.trim()) ? Number(r.quantity) : typeof r.quantity === 'number' ? r.quantity : NaN;
    const grams = r.weightGrams === undefined || r.weightGrams === '' ? undefined : typeof r.weightGrams === 'string' && /^\d{1,6}(\.\d{1,3})?$/.test(r.weightGrams.trim()) ? r.weightGrams.trim() : null;
    const evidenceRef = typeof r.evidenceRef === 'string' && r.evidenceRef.trim() ? r.evidenceRef.trim() : undefined;
    if (!category || !description || !Number.isInteger(quantity) || quantity < 1 || grams === null || (evidenceRef && !refPattern.test(evidenceRef))) { bad = true; continue; }
    const [whole, frac = ''] = (grams ?? '').split('.');
    finds.push({ category, description, quantity, ...(grams !== undefined ? { weightMilligrams: Number(whole) * 1000 + Number(frac.padEnd(3, '0')) } : {}),
      ...(evidenceRef ? { evidenceRef } : {}), valuableId: randomUUID() });
  }
  return { lines, finds, bad };
}

export function makeHundi(store: FundStore, access: FundAccess, options: FundOptions) {
  const core = fundCore(store, access, options);
  const { operation, event, refuse, can, require, ownTemple, policyOrRefuse, activeIn, guarded, decide, readAs } = core;
  const placeOf = (o: { institution: string; jurisdiction?: string }): Place => ({ id: o.institution, jurisdiction: o.jurisdiction });
  async function loadOpening(op: Operation, id: unknown, permissions: string[], extra?: Record<string, unknown>) {
    const opening = typeof id === 'string' && uuidPattern.test(id) ? await store.get('openings', id) : null;
    await require(op, permissions, opening ? placeOf(opening) : null, opening?.id, extra);
    return opening!;
  }
  // The opening as read inside the transaction; refuses when its state is not one of `states`.
  async function current(tx: FundTx, id: string, states: HundiOpening['status'][]) {
    const o = await tx.get('openings', id);
    if (!o) throw new FundRefusal('opening_not_found', 404);
    if (!states.includes(o.status)) throw new FundRefusal('invalid_opening_state', 409, { status: o.status });
    return o;
  }
  async function save(tx: FundTx, o: HundiOpening, set: Partial<HundiOpening>, unset: string[] = []) {
    if (!await tx.update('openings', o.id, { version: o.version, status: o.status }, { ...set, version: o.version + 1 }, unset)) throw new Retry();
  }
  const base = (o: HundiOpening) => ({ openingNumber: o.number, boxCode: o.boxCode });
  const witnessPolicy = (p: FundPolicy) => p.hundi;
  // People who prepared this count: never a witness or reviewer of it.
  const preparers = (o: HundiOpening) => new Set([o.preparedBy, ...(o.count ? [o.count.countedBy] : [])]);

  return {
    core,
    openingsFor: (institution: string) => store.find('openings', { institution }, 5000),

    async registerBox(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.box.register');
      const { temple, place } = await ownTemple(op, ['hundi.count.record']);
      const policy = await policyOrRefuse(op, place);
      const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
      const location = text(body.location, 3, 120);
      const fund = policy.funds.find(f => f.id === body.fund);
      const seal = typeof body.seal === 'string' && sealPattern.test(body.seal.trim()) ? body.seal.trim() : null;
      const invalid = !codePattern.test(code) ? 'invalid_box_code' : !location ? 'location_required' : !fund ? 'invalid_fund' : !seal ? 'seal_number_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      return guarded(op, place, temple.id, async tx => {
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const applied = { number: seal!, appliedAt: at, appliedBy: op.actor.personId };
        const box: HundiBox = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, code, location: location!, fund: { ...fund! }, status: 'active',
          seal: applied, sealHistory: [applied], version: 1, createdBy: op.actor.personId, createdAt: at, ...(op.actor.synthetic ? { synthetic: true } : {}) };
        if (await tx.insert('boxes', box) === 'duplicate') throw new FundRefusal('box_code_taken', 409);
        await tx.append(event(op, 'allowed', place, box.id, { boxCode: code, fund: fund!.id, seal: seal!, location: redactText(location!) }));
        return box;
      });
    },

    // Open a sealed box: record the seal found against the seal on record. A mismatch or a broken seal raises a seal discrepancy that
    // needs a note now (a photo is optional, attached to the opening) and an independent review before the count can be finalized.
    // Idempotent by request key.
    async open(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.opening.start');
      const box = typeof body.box === 'string' && uuidPattern.test(body.box) ? await store.get('boxes', body.box) : null;
      const granted = await require(op, ['hundi.count.record'], box ? placeOf(box) : null, box?.id);
      void granted;
      const place = placeOf(box!);
      const policy = await policyOrRefuse(op, place);
      const temple = await options.registry.temple(box!.institution);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const sealFound = typeof body.sealFound === 'string' && sealPattern.test(body.sealFound.trim()) ? body.sealFound.trim() : null;
      const sealIntact = body.sealIntact === 'yes' || body.sealIntact === true ? true : body.sealIntact === 'no' || body.sealIntact === false ? false : null;
      const refs = (Array.isArray(body.evidenceRefs) ? body.evidenceRefs : typeof body.evidenceRefs === 'string' ? body.evidenceRefs.split(/[\s,]+/) : [])
        .filter((r): r is string => typeof r === 'string' && r.trim() !== '').map(r => r.trim());
      const note = typeof body.note === 'string' && body.note.trim() ? text(body.note, 5, 300) : undefined;
      const discrepancy = sealFound !== null && sealIntact !== null && (sealFound !== box!.seal.number || !sealIntact);
      const invalid = !requestKey ? 'request_key_required' : !sealFound ? 'seal_number_required' : sealIntact === null ? 'seal_condition_required'
        : refs.length > 10 || refs.some(r => !refPattern.test(r)) ? 'invalid_evidence_reference'
        : discrepancy && !note ? 'discrepancy_note_required' : note === null ? 'invalid_note' : null;
      if (invalid) return refuse(op, invalid, 400, place, box!.id, { field: invalid });
      return guarded(op, place, box!.id, async tx => {
        await activeIn(tx, box!.institution);
        const now = tx.now(), at = now.toISOString();
        const [existing] = await tx.find('openings', { institution: box!.institution, requestKey });
        if (existing) {
          if (existing.boxId !== box!.id || existing.preparedBy !== op.actor.personId) throw new FundRefusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { ...base(existing), replayed: true }));
          return { opening: existing, replayed: true };
        }
        const fresh = await tx.get('boxes', box!.id);
        if (!fresh || fresh.status !== 'active') throw new FundRefusal('box_not_active', 409);
        if (fresh.openOpeningId) throw new FundRefusal('box_already_open', 409);
        // A box with an approved opening schedule that is not yet due may still be opened (an exceptional early opening) but the reason is recorded and shown to the EO.
        const sched = await tx.get('fundSettings', scheduleKey(box!.id));
        const st = scheduleStatus(sched, fresh, await tx.find('openings', { boxId: box!.id }), now);
        const earlyReason = st.state === 'on_schedule' && typeof body.earlyReason === 'string' ? text(body.earlyReason, 5, 250) : null;
        if (st.state === 'on_schedule' && !earlyReason) throw new FundRefusal('early_opening_reason_required', 400);
        const series = 'HUN-' + istDay(now).slice(0, 4);
        const seq = await tx.nextNumber(box!.institution, series);
        const exceptions: HundiException[] = discrepancy ? [{ id: randomUUID(), kind: 'seal_discrepancy', status: 'open', raisedBy: op.actor.personId, raisedAt: at,
          detail: note!, evidenceRefs: refs }] : [];
        const opening: HundiOpening = {
          id: randomUUID(), institution: box!.institution, jurisdiction: box!.jurisdiction, series, seq, number: `${temple?.registryCode ?? box!.institution}/${series}/${String(seq).padStart(6, '0')}`,
          requestKey: requestKey!, boxId: box!.id, boxCode: box!.code, fund: { ...box!.fund }, preparedBy: op.actor.personId, preparedRole: op.actor.assignment!.role, openedAt: at,
          expectedSeal: fresh.seal.number, sealFound: sealFound!, sealIntact: sealIntact!, evidenceRefs: refs, status: 'counting', open: true, recounts: 0,
          witnesses: [], exceptions, version: 1, policy: { version: policy.version, source: policy.source }, ...(op.actor.synthetic ? { synthetic: true } : {}),
          ...(earlyReason ? { early: { reason: earlyReason, dueOn: st.nextDue ?? '' } } : {}),
        };
        if (await tx.insert('openings', opening) === 'duplicate') throw new Retry();
        if (!await tx.update('boxes', box!.id, { version: fresh.version, openOpeningId: null }, { openOpeningId: opening.id, version: fresh.version + 1 })) throw new Retry();
        await tx.append(event(op, 'allowed', place, opening.id, { ...base(opening), expectedSeal: fresh.seal.number, sealFound: sealFound!, sealIntact: sealIntact!,
          discrepancy, evidenceRefCount: refs.length, fundPolicy: policy.version }));
        if (discrepancy) await tx.append(event(op, 'allowed', place, opening.id, { ...base(opening), exception: exceptions[0].id, kind: 'seal_discrepancy',
          evidenceRefs: refs, note: redactText(note!, 300) }, 'hundi.exception.raise'));
        return { opening, replayed: false };
      });
    },

    // Count by denomination (integer counts → paise) and list non-cash finds. Locks the count for witnessing.
    async count(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.count.record');
      const opening = await loadOpening(op, body.opening, ['hundi.count.record']);
      const place = placeOf(opening);
      const { lines, finds, bad } = parseCount(body);
      if (bad || finds.length > 50) return refuse(op, 'invalid_denomination_count', 400, place, opening.id);
      const totalMinor = denominations.reduce((s, d) => s + (lines[d.key] ?? 0) * d.paise, 0);
      if (!Number.isSafeInteger(totalMinor)) return refuse(op, 'invalid_denomination_count', 400, place, opening.id);
      return guarded(op, place, opening.id, async tx => {
        await activeIn(tx, opening.institution);
        const o = await current(tx, opening.id, ['counting']);
        const at = tx.now().toISOString();
        const count = { lines, totalMinor, finds, countedAt: at, countedBy: op.actor.personId };
        await save(tx, o, { count, status: 'awaiting_witness' }, o.draft ? ['draft'] : []);
        const notes = denominations.filter(d => d.key.startsWith('n')).reduce((s, d) => s + (lines[d.key] ?? 0) * d.paise, 0);
        await tx.append(event(op, 'allowed', place, o.id, { ...base(o), totalMinor, notesMinor: notes, coinsMinor: totalMinor - notes, denominations: Object.entries(lines).map(([k, n]) => k + 'x' + n),
          finds: finds.length, findCategories: finds.map(f => f.category), recount: o.recounts }));
        return { ...o, count, status: 'awaiting_witness' as const, version: o.version + 1 };
      });
    },

    // Save draft: keep the pieces typed so far on the opening while it is being counted, so the drawer can be closed and the count carried
    // on later (by the same or another hundi counter). Nothing is locked or sent to the witness; the latest draft replaces the previous one.
    async saveDraft(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.count.draft');
      const opening = await loadOpening(op, body.opening, ['hundi.count.record']);
      const place = placeOf(opening);
      const { lines, finds, bad } = parseCount(body);
      if (bad || finds.length > 50) return refuse(op, 'invalid_denomination_count', 400, place, opening.id);
      const totalMinor = denominations.reduce((s, d) => s + (lines[d.key] ?? 0) * d.paise, 0);
      if (!Number.isSafeInteger(totalMinor)) return refuse(op, 'invalid_denomination_count', 400, place, opening.id);
      return guarded(op, place, opening.id, async tx => {
        await activeIn(tx, opening.institution);
        const o = await current(tx, opening.id, ['counting']);
        const draft = { lines, totalMinor, finds, savedAt: tx.now().toISOString(), savedBy: op.actor.personId };
        await save(tx, o, { draft });
        await tx.append(event(op, 'allowed', place, o.id, { ...base(o), draftTotalMinor: totalMinor, denominations: Object.entries(lines).map(([k, n]) => k + 'x' + n), finds: finds.length }));
        return { ...o, draft, version: o.version + 1 };
      });
    },

    // Independent witness: a different authenticated person of the same temple with a witness role, on a fresh face/liveness step-up when
    // the policy asks for it. Attesting requires the witness's own observed total to equal the count; otherwise they dispute it.
    async witness(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.count.witness');
      const probe = typeof body.opening === 'string' && uuidPattern.test(body.opening) ? await store.get('openings', body.opening) : null;
      const place = probe ? placeOf(probe) : null;
      const policy = place ? await policyOrRefuse(op, place) : null;
      const permissions = policy ? witnessPolicy(policy).witnessPermissions : [];
      if (probe && preparers(probe).has(op.actor.personId) && permissions.some(p => can(op, p, place!, { initiatorPersonId: op.actor.personId + ':other', amountMinor: 0 }))) {
        return refuse(op, 'self_witness_refused', 403, place!, probe.id, base(probe));
      }
      if (probe && op.actor.assignment && permissions.length && !permissions.some(p => can(op, p, place!, { initiatorPersonId: probe.preparedBy, amountMinor: 0 }))
        && op.actor.assignment.institution === probe.institution) {
        return refuse(op, 'witness_not_eligible', 403, place!, probe.id, { ...base(probe), role: op.actor.assignment.role });
      }
      const opening = await loadOpening(op, body.opening, permissions.length ? permissions : ['hundi.witness'], { initiatorPersonId: probe?.preparedBy, amountMinor: 0 });
      if (opening.witnesses.some(w => w.personId === op.actor.personId)) return refuse(op, 'witness_already_signed', 403, place!, opening.id, base(opening));
      const decision = body.decision === 'attest' || body.decision === 'dispute' ? body.decision : null;
      const observed = toPaise(body.observedTotal);
      const reason = text(body.reason, 5, 300);
      if (!decision || (decision === 'attest' && observed === null) || (decision === 'dispute' && !reason)) return refuse(op, 'invalid_witness_statement', 400, place!, opening.id, base(opening));
      let stepUp: 'verified' | 'bypass' = 'bypass';
      if (policy!.hundi.witnessStepUp) {
        if (!access.requireFreshVerification) return refuse(op, 'fresh_verification_required', 403, place!, opening.id, base(opening));
        try { stepUp = (await access.requireFreshVerification(session, 'hundi-witness:' + opening.id)).bypass ? 'bypass' : 'verified'; }
        catch (error) {
          if (error instanceof AccessError) return refuse(op, error.message === 'stale_verification' ? 'stale_verification' : 'fresh_verification_required', 403, place!, opening.id, base(opening));
          throw error;
        }
      }
      return guarded(op, place!, opening.id, async tx => {
        await activeIn(tx, opening.institution);
        const o = await current(tx, opening.id, ['awaiting_witness']);
        if (o.witnesses.some(w => w.personId === op.actor.personId)) throw new FundRefusal('witness_already_signed', 403);
        const at = tx.now().toISOString();
        if (decision === 'attest' && observed !== o.count!.totalMinor) throw new FundRefusal('observed_total_mismatch', 409, { ...base(o), observedTotalMinor: observed!, countTotalMinor: o.count!.totalMinor });
        if (decision === 'dispute') {
          const exception: HundiException = { id: randomUUID(), kind: 'witness_dispute', status: 'open', raisedBy: op.actor.personId, raisedAt: at, detail: reason!,
            ...(observed !== null ? { amountMinor: observed } : {}) };
          await save(tx, o, { exceptions: [...o.exceptions, exception] });
          await tx.append(event(op, 'allowed', place!, o.id, { ...base(o), decision, exception: exception.id, kind: 'witness_dispute', countTotalMinor: o.count!.totalMinor,
            ...(observed !== null ? { observedTotalMinor: observed } : {}), witnessRole: op.actor.assignment!.role, stepUp, reason: redactText(reason!, 300) }));
          return { ...o, exceptions: [...o.exceptions, exception], version: o.version + 1 };
        }
        const witnesses = [...o.witnesses, { personId: op.actor.personId, role: op.actor.assignment!.role, at, stepUp, observedTotalMinor: observed! }];
        const ready = witnesses.length >= policy!.hundi.witnessesRequired;
        await save(tx, o, { witnesses, ...(ready ? { status: 'ready' as const } : {}) });
        await tx.append(event(op, 'allowed', place!, o.id, { ...base(o), decision, observedTotalMinor: observed!, countTotalMinor: o.count!.totalMinor, witnessRole: op.actor.assignment!.role,
          stepUp, witnesses: witnesses.length, witnessesRequired: policy!.hundi.witnessesRequired, preparedBy: o.preparedBy, countedBy: o.count!.countedBy }));
        return { ...o, witnesses, status: ready ? 'ready' as const : o.status, version: o.version + 1 };
      });
    },

    // Exception review by an independent authorized reviewer (never the preparer, counter or the person who raised it).
    async review(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.exception.review');
      const probe = typeof body.opening === 'string' && uuidPattern.test(body.opening) ? await store.get('openings', body.opening) : null;
      const place = probe ? placeOf(probe) : null;
      const policy = place ? await policyOrRefuse(op, place) : null;
      const permission = policy?.hundi.reviewerPermission ?? 'adjustment.approve';
      const exception = probe?.exceptions.find(e => e.id === body.exception);
      const extra = { initiatorPersonId: probe?.preparedBy, amountMinor: Math.abs(exception?.kind === 'remittance_variance' ? exception.amountMinor ?? 0 : 0) };
      const involved = probe ? new Set([...preparers(probe), ...(exception ? [exception.raisedBy] : [])]) : new Set<string>();
      if (probe && involved.has(op.actor.personId) && can(op, permission, place!, { ...extra, initiatorPersonId: op.actor.personId + ':other' })) {
        return refuse(op, 'self_review_refused', 403, place!, probe.id, base(probe));
      }
      const opening = await loadOpening(op, body.opening, [permission], extra);
      const authority = decide(op, permission, place!, extra);
      const decision = typeof body.decision === 'string' ? body.decision : '';
      const reason = text(body.reason, 5, 300);
      if (!exception) return refuse(op, 'exception_not_found', 404, place!, opening.id, base(opening));
      if (!decisionsFor[exception.kind].includes(decision) || !reason) return refuse(op, 'invalid_decision', 400, place!, opening.id, { ...base(opening), kind: exception.kind });
      return guarded(op, place!, opening.id, async tx => {
        await activeIn(tx, opening.institution);
        const o = await tx.get('openings', opening.id);
        const e = o?.exceptions.find(x => x.id === exception.id);
        if (!o || !e || e.status !== 'open') throw new FundRefusal('exception_already_decided', 409);
        const at = tx.now().toISOString();
        const decided: HundiException = { ...e, status: decision === 'accept' ? 'accepted' : decision === 'recount' ? 'recount' : 'rejected', decidedBy: op.actor.personId, decidedAt: at,
          decisionReason: reason!, authorityReference: authority?.authorityReference ?? '' };
        const exceptions = o.exceptions.map(x => x.id === e.id ? decided : x);
        if (e.kind === 'witness_dispute' && decision === 'recount') {
          if (o.status !== 'awaiting_witness' && o.status !== 'ready') throw new FundRefusal('invalid_opening_state', 409, { status: o.status });
          await save(tx, o, { exceptions, status: 'counting', witnesses: [], recounts: o.recounts + 1,
            countHistory: [...(o.countHistory ?? []), ...(o.count ? [{ lines: o.count.lines, totalMinor: o.count.totalMinor, countedAt: o.count.countedAt, countedBy: o.count.countedBy, witnesses: o.witnesses, supersededAt: at, reason: reason! }] : [])] }, ['count']);
        } else if (e.kind === 'remittance_variance') {
          if (o.status !== 'finalized' || !o.remittance) throw new FundRefusal('invalid_opening_state', 409, { status: o.status });
          const remittanceId = await remittanceFor(tx, o);
          const ledgerBase = { institution: o.institution, jurisdiction: o.jurisdiction, postedAt: at, postedBy: op.actor.personId, businessDay: istDay(tx.now()), synthetic: o.synthetic };
          if (decision === 'accept') await post(tx, postings.varianceAccept(policy!, `hundi:${o.id}:variance:${e.id}`, o.remittance.varianceMinor, { opening: o.id, number: o.number },
            `Hundi deposit variance accepted on ${o.number}`, ledgerBase));
          else if (remittanceId) await reverse(tx, o.institution, `hundi:${o.id}:remit:${remittanceId}`, { ...ledgerBase, sourceKey: `hundi:${o.id}:remit-reject:${remittanceId}`,
            kind: 'hundi.remittance.reversal', refs: { opening: o.id, number: o.number, remittance: remittanceId }, memo: `Hundi deposit entry rejected for ${o.number} (reversal)` }, policy!);
          if (decision === 'accept') {
            await save(tx, o, { exceptions, status: 'remitted', remittance: { ...o.remittance, status: 'variance_accepted' } });
            if (remittanceId && !await tx.update('remittances', remittanceId, { status: 'variance_review' }, { status: 'variance_accepted', review: { by: op.actor.personId, at, decision: 'accept', reason: reason!, authorityReference: decided.authorityReference } })) throw new Retry();
          } else {
            await save(tx, o, { exceptions }, ['remittance']);
            if (remittanceId && !await tx.update('remittances', remittanceId, { status: 'variance_review' }, { status: 'rejected', review: { by: op.actor.personId, at, decision: 'reject', reason: reason!, authorityReference: decided.authorityReference } }, ['active'])) throw new Retry();
          }
        } else {
          await save(tx, o, { exceptions });
        }
        await tx.append({ ...event(op, 'allowed', place!, o.id, { ...base(o), exception: e.id, kind: e.kind, decision, raisedBy: e.raisedBy, preparedBy: o.preparedBy,
          reason: redactText(reason!, 300), authorityReference: redactText(decided.authorityReference ?? ''), ...(e.amountMinor !== undefined ? { amountMinor: e.amountMinor } : {}) }), action: 'hundi.exception.' + decision });
        return (await tx.get('openings', o.id))!;
      });
    },

    // Finalize after the required witnesses and with no open exception: reseal the box and hand non-cash finds to the asset custodian.
    async finalize(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.count.finalize');
      const opening = await loadOpening(op, body.opening, ['hundi.count.record']);
      const place = placeOf(opening);
      const policy = await policyOrRefuse(op, place);
      const newSeal = typeof body.newSeal === 'string' && sealPattern.test(body.newSeal.trim()) ? body.newSeal.trim() : null;
      if (!newSeal || newSeal === opening.expectedSeal || newSeal === opening.sealFound) return refuse(op, 'new_seal_required', 400, place, opening.id, base(opening));
      return guarded(op, place, opening.id, async tx => {
        await activeIn(tx, opening.institution);
        const o = await current(tx, opening.id, ['ready', 'awaiting_witness', 'counting']);
        if (o.exceptions.some(e => e.status === 'open')) throw new FundRefusal('open_exceptions', 409, { ...base(o), open: o.exceptions.filter(e => e.status === 'open').map(e => e.kind) });
        if (o.status !== 'ready' || o.witnesses.length < policy.hundi.witnessesRequired) throw new FundRefusal('witnesses_required', 409, { ...base(o), witnesses: o.witnesses.length, required: policy.hundi.witnessesRequired });
        const now = tx.now(), at = now.toISOString();
        const temple = await options.registry.temple(o.institution);
        const code = temple?.registryCode ?? o.institution, year = istDay(now).slice(0, 4);
        // Stable identifier of the printable count and remittance acknowledgement.
        const acknowledgementNumber = `${code}/HCA-${year}/${String(await tx.nextNumber(o.institution, 'HCA-' + year)).padStart(6, '0')}`;
        await save(tx, o, { status: 'finalized', finalizedAt: at, finalizedBy: op.actor.personId, newSeal, acknowledgementNumber }, ['open']);
        const box = await tx.get('boxes', o.boxId);
        const applied = { number: newSeal, appliedAt: at, appliedBy: op.actor.personId };
        if (!box || !await tx.update('boxes', box.id, { version: box.version, openOpeningId: o.id }, { seal: applied, sealHistory: [...box.sealHistory, applied], version: box.version + 1 }, ['openOpeningId'])) throw new Retry();
        for (const f of o.count!.finds) {
          const v: Valuable = { id: f.valuableId, institution: o.institution, jurisdiction: o.jurisdiction, openingId: o.id, openingNumber: o.number, boxCode: o.boxCode, category: f.category,
            description: f.description, quantity: f.quantity, ...(f.weightMilligrams !== undefined ? { weightMilligrams: f.weightMilligrams } : {}), ...(f.evidenceRef ? { evidenceRef: f.evidenceRef } : {}),
            recordedBy: o.count!.countedBy, recordedAt: at, status: 'awaiting_custody', ...(o.synthetic ? { synthetic: true } : {}),
            registerNumber: `${code}/VAL-${year}/${String(await tx.nextNumber(o.institution, 'VAL-' + year)).padStart(6, '0')}`, version: 1,
            history: [{ at, by: o.count!.countedBy, action: 'recorded', detail: { openingNumber: o.number, finalizedBy: op.actor.personId } }] };
          if (await tx.insert('valuables', v) === 'duplicate') throw new Retry();
        }
        await post(tx, postings.hundiFinalize(policy, o, { institution: o.institution, jurisdiction: o.jurisdiction, postedAt: at, postedBy: op.actor.personId, businessDay: istDay(now), synthetic: o.synthetic }));
        await tx.append(event(op, 'allowed', place, o.id, { ...base(o), totalMinor: o.count!.totalMinor, witnesses: o.witnesses.map(w => w.personId), witnessRoles: o.witnesses.map(w => w.role),
          newSeal, acknowledgementNumber, finds: o.count!.finds.length, valuables: o.count!.finds.map(f => f.valuableId) }));
        await tx.append(event(op, 'allowed', place, box.id, { boxCode: box.code, openingId: o.id, previousSeal: o.expectedSeal, seal: newSeal }, 'hundi.box.reseal'));
        return (await tx.get('openings', o.id))!;
      });
    },

    // Remittance of a finalized count: counted vs deposited. A variance (beyond the policy tolerance, none by default) is an exception.
    async remit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.remittance.record');
      const opening = await loadOpening(op, body.opening, ['finance.reconcile']);
      const place = placeOf(opening);
      const policy = await policyOrRefuse(op, place);
      const reference = typeof body.reference === 'string' && refPattern.test(body.reference.trim()) ? body.reference.trim() : null;
      const depositedOn = typeof body.depositedOn === 'string' && dayPattern.test(body.depositedOn) ? body.depositedOn : null;
      const amountMinor = toPaise(body.amount);
      const invalid = !reference ? 'remittance_reference_required' : !depositedOn || depositedOn > istDay(op.at) ? 'invalid_deposit_date' : amountMinor === null ? 'invalid_amount' : null;
      if (invalid) return refuse(op, invalid, 400, place, opening.id, { field: invalid });
      return guarded(op, place, opening.id, async tx => {
        await activeIn(tx, opening.institution);
        const o = await current(tx, opening.id, ['finalized']);
        if (o.remittance) throw new FundRefusal('remittance_already_recorded', 409, base(o));
        const at = tx.now().toISOString();
        const counted = effectiveTotal(o);
        const variance = amountMinor! - counted;
        const matched = Math.abs(variance) <= policy.hundi.varianceToleranceMinor;   // pilot tolerance 0: any difference is an exception
        const remittance = { reference: reference!, depositedOn: depositedOn!, amountMinor: amountMinor!, varianceMinor: variance, status: matched ? 'matched' as const : 'variance_review' as const, by: op.actor.personId, at };
        const record: Remittance = { id: randomUUID(), institution: o.institution, jurisdiction: o.jurisdiction, reference: reference!, kind: 'bank_deposit', depositedOn: depositedOn!, amountMinor: amountMinor!,
          receiptIds: [], receiptsTotalMinor: counted, varianceMinor: variance, status: matched ? 'matched' : 'variance_review', active: true, createdBy: op.actor.personId, createdAt: at,
          policy: { version: policy.version, source: policy.source }, source: 'hundi', openingId: o.id, ...(o.synthetic ? { synthetic: true } : {}) };
        if (await tx.insert('remittances', record) === 'duplicate') throw new FundRefusal('remittance_reference_used', 409, base(o));
        const exception: HundiException | null = matched ? null : { id: randomUUID(), kind: 'remittance_variance', status: 'open', raisedBy: op.actor.personId, raisedAt: at,
          detail: `Counted ${rupees(counted)}, deposited ${rupees(amountMinor!)}`, amountMinor: variance };
        await save(tx, o, { remittance, ...(matched ? { status: 'remitted' as const } : { exceptions: [...o.exceptions, exception!] }) });
        await post(tx, postings.hundiRemit(policy, o, record, counted, { institution: o.institution, jurisdiction: o.jurisdiction, postedAt: at, postedBy: op.actor.personId, businessDay: istDay(tx.now()), synthetic: o.synthetic }));
        await tx.append(event(op, 'allowed', place, o.id, { ...base(o), reference: redactText(reference!), depositedOn: depositedOn!, amountMinor: amountMinor!, countedMinor: counted,
          varianceMinor: variance, status: remittance.status, remittanceId: record.id, ...(exception ? { exception: exception.id } : {}) }));
        if (exception) await tx.append(event(op, 'allowed', place, o.id, { ...base(o), exception: exception.id, kind: 'remittance_variance', varianceMinor: variance }, 'hundi.exception.raise'));
        return (await tx.get('openings', o.id))!;
      });
    },

    // Asset custodian takes a non-cash find into custody with the valuables register reference (the departmental register is not built).
    async custody(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.valuable.custody');
      const valuable = typeof body.valuable === 'string' && uuidPattern.test(body.valuable) ? await store.get('valuables', body.valuable) : null;
      const place = valuable ? placeOf(valuable) : null;
      await require(op, ['asset.custody.record'], place, valuable?.id);
      if (valuable!.recordedBy === op.actor.personId) return refuse(op, 'self_custody_refused', 403, place!, valuable!.id);
      const registerRef = typeof body.registerRef === 'string' && refPattern.test(body.registerRef.trim()) ? body.registerRef.trim() : null;
      if (!registerRef) return refuse(op, 'register_reference_required', 400, place!, valuable!.id);
      const location = typeof body.location === 'string' && body.location.trim() ? text(body.location, 3, 120) : 'Temple strongroom';
      if (!location) return refuse(op, 'invalid_location', 400, place!, valuable!.id);
      return guarded(op, place!, valuable!.id, async tx => {
        const at = tx.now().toISOString();
        const fresh = await tx.get('valuables', valuable!.id);
        const history = [...(fresh?.history ?? []), { at, by: op.actor.personId, action: 'received' as const, detail: { custodyRef: registerRef, location } }];
        if (!await tx.update('valuables', valuable!.id, { status: 'awaiting_custody' }, { status: 'in_custody', custodyRef: registerRef, custodian: op.actor.personId, custodyAt: at, location,
          history, version: (fresh?.version ?? 0) + 1 })) {
          throw new FundRefusal('valuable_already_in_custody', 409);
        }
        await tx.append(event(op, 'allowed', place!, valuable!.id, { openingId: valuable!.openingId, openingNumber: valuable!.openingNumber, category: valuable!.category, quantity: valuable!.quantity,
          custodyRef: redactText(registerRef), recordedBy: valuable!.recordedBy }));
        return (await tx.get('valuables', valuable!.id))!;
      });
    },

    // Printable count and remittance acknowledgement (stable number assigned at finalization), for staff of the temple who may see the
    // hundi; every print or download is audited with the acknowledgement number.
    async acknowledgement(session: string, id: string, mode: 'print' | 'download') {
      const op = await operation(session, 'hundi.acknowledgement.' + mode);
      const opening = await loadOpening(op, id, viewPermissions, readAs(op));
      const place = placeOf(opening);
      if (!opening.acknowledgementNumber) return refuse(op, 'acknowledgement_not_ready', 409, place, opening.id, { ...base(opening), status: opening.status });
      const valuables = await store.find('valuables', { openingId: opening.id }, 100);
      await store.record(event(op, 'allowed', place, opening.id, { ...base(opening), acknowledgementNumber: opening.acknowledgementNumber, totalMinor: effectiveTotal(opening),
        remittanceStatus: opening.remittance?.status ?? 'not_remitted', imageVersion: opening.image?.version ?? 0 }));
      return { opening, valuables, printedBy: op.actor.personId, printedAt: op.at.toISOString() };
    },

    // ---- Views ----
    async overview(session: string) {
      const op = await operation(session, 'hundi.read');
      const { temple, place } = await ownTemple(op, viewPermissions, true);
      const policy = await policyOrRefuse(op, place);
      const [boxes, openings, valuables, module] = await Promise.all([store.find('boxes', { institution: temple.id }, 500), store.find('openings', { institution: temple.id }, 2000),
        store.find('valuables', { institution: temple.id }, 2000), store.get('modules', temple.id)]);
      // Open problems this person may decide now (the same rule as review): for the approval bell and the page counts.
      const me = op.actor.personId, reviewer = policy.hundi.reviewerPermission;
      const toReview = openings.flatMap(o => o.exceptions.filter(x => x.status === 'open' && ![...preparers(o), x.raisedBy].includes(me)
        && can(op, reviewer, placeOf(o), { initiatorPersonId: o.preparedBy, amountMinor: Math.abs(x.kind === 'remittance_variance' ? x.amountMinor ?? 0 : 0) })).map(x => ({ opening: o.id, number: o.number, exception: x.id, kind: x.kind })));
      return { temple, policy, boxes: boxes.sort((a, b) => a.code.localeCompare(b.code)), openings: openings.sort((a, b) => b.openedAt.localeCompare(a.openedAt)), valuables,
        moduleState: module?.state ?? 'not_requested', canRecord: can(op, 'hundi.count.record', place), canCustody: can(op, 'asset.custody.record', place), personId: me, toReview };
    },
    async opening(session: string, id: string) {
      const op = await operation(session, 'hundi.opening.read');
      const opening = await loadOpening(op, id, viewPermissions, readAs(op));
      const place = placeOf(opening);
      const policy = (await policyOrRefuse(op, place));
      const me = op.actor.personId;
      const involved = preparers(opening);
      const witnessRole = policy.hundi.witnessPermissions.some(p => can(op, p, place, { initiatorPersonId: opening.preparedBy, amountMinor: 0 }));
      const reviewer = can(op, policy.hundi.reviewerPermission, place, { initiatorPersonId: opening.preparedBy, amountMinor: 0 }) || can(op, policy.hundi.reviewerPermission, place, { initiatorPersonId: opening.preparedBy + ':x', amountMinor: 0 });
      return { opening, policy, box: await store.get('boxes', opening.boxId), valuables: await store.find('valuables', { openingId: opening.id }, 100), personId: me,
        can: { count: can(op, 'hundi.count.record', place), witness: witnessRole && !involved.has(me) && !opening.witnesses.some(w => w.personId === me), self: involved.has(me),
          review: reviewer && !involved.has(me), finalize: can(op, 'hundi.count.record', place), remit: can(op, 'finance.reconcile', place), custody: can(op, 'asset.custody.record', place) } };
    },
    // Temple statement section: anonymous box money by IST day of opening (counted, remitted, variance), apart from donation receipts.
    async summary(institution: string, from: string, to: string) {
      const openings = (await store.find('openings', { institution }, 5000)).filter(o => istDay(new Date(o.openedAt)) >= from && istDay(new Date(o.openedAt)) <= to);
      return { openings: openings.sort((a, b) => a.seq - b.seq), countedMinor: openings.reduce((s, o) => s + (o.count ? effectiveTotal(o) : 0), 0),
        remittedMinor: openings.reduce((s, o) => s + (o.remittance?.amountMinor ?? 0), 0), varianceMinor: openings.reduce((s, o) => s + (o.remittance?.varianceMinor ?? 0), 0) };
    },
  };
  async function remittanceFor(tx: FundTx, o: HundiOpening) {
    const [r] = await tx.find('remittances', { openingId: o.id, active: true });
    return r?.id;
  }
}
export { AccessError };

// Pre-GCP batch 4, M08-03: contractor bills for maintenance work orders (Module 8), on their own activation gate (module 'maintenance', two
// Ministry people) and the PX-12 provisional rules. Room-fault linkage (M06-04) is already built in src/assets.ts and src/housekeeping.ts.
//   bill        the contractor's own staff, bound to the work order's contracted work, bill a work order they repaired and that was signed off
//               (closed): labour and materials, synthetic GST on services and TDS (PX-7), at most PX-12's ceiling (above it, a works tender)
//   verify      the maintenance supervisor checks the bill against the repair record (never the contractor)
//   approve     the finance approver within their authority instrument, never the verifier; posts the bill to the procurement journal
//   release     the accountant through the simulated payout seam; idempotent by bill; a failure leaves the bill approved for a retry
//   rework      within the warranty days after the sign-off (PX-12) the supervisor raises a rework on the same work order; an unpaid bill is held until
//               the contractor rectifies and a works certifier (not the person who raised it) accepts the rework
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, Retry, addDays, text } from './hospitality-core.ts';
import type { HospitalityTx, MaintBill, MaintRework, WorkOrder } from './hospitality-store.ts';
import { pct } from './procurement-policy.ts';
import { entry, fingerprint, idOf, keyOf, refOf, procurementPermissions } from './procurement.ts';
import type { ProcurementCtx } from './procurement.ts';
import { istDay } from './settlement.ts';

export const maintenancePermissions = {
  contractor: 'work.order.submit', verify: 'work.order.assign', approve: procurementPermissions.invoiceApprove, release: procurementPermissions.release, accept: 'work.order.certify',
  read: ['work.order.assign', 'work.order.certify', 'contract.payment.approve', 'contract.payment.release', 'contract.invoice.record', 'temple.operations.read', 'audit.read'],
} as const;
const P = maintenancePermissions;

export function makeMaintenanceBills(ctx: ProcurementCtx) {
  const { store, core, options } = ctx;
  const { operation, event, refuse, require, guarded, decide, placeOf, synthetic, activeIn, can, readAs } = core;
  const reasonOf = (b: Record<string, unknown>, k = 'reason') => text(b[k], 5, 300);
  const facts = (w: Pick<WorkOrder, 'id' | 'number' | 'assetNumber'>) => ({ workOrder: w.id, workOrderNumber: w.number, assetNumber: w.assetNumber });
  async function settingsFor(op: Operation, institution: string, place: Place) {
    const temple = await ctx.templeOf(institution);
    return (await ctx.gate(op, temple, place)).settings;
  }
  async function workOrderFor(op: Operation, id: unknown, permissions: string[], extra: (w: WorkOrder) => Record<string, unknown> = () => ({})) {
    const w = idOf(id) ? await store.get('workOrders', id as string) : null;
    const place = w ? placeOf(w) : null;
    await require(op, permissions, place, typeof id === 'string' ? id.slice(0, 64) : undefined, w ? { workOrderId: w.assignee?.workOrderRef ?? 'unassigned', ...extra(w) } : undefined);
    return { w: w!, place: place!, s: await settingsFor(op, w!.institution, place!) };
  }
  async function billFor(op: Operation, id: unknown, permissions: string[], extra: (b: MaintBill) => Record<string, unknown> = () => ({})) {
    const b = idOf(id) ? await store.get('maintBills', id as string) : null;
    const place = b ? placeOf(b) : null;
    await require(op, permissions, place, typeof id === 'string' ? id.slice(0, 64) : undefined, b ? extra(b) : undefined);
    return { b: b!, place: place!, s: await settingsFor(op, b!.institution, place!) };
  }
  // The contractor's own staff: the named assignee of the order, through the assignment bound to that order's work.
  const isContractor = (op: Operation, w: WorkOrder) => w.assignee?.kind === 'contractor' && w.assignee.personId === op.actor.personId && w.assignee.assignmentId === op.actor.assignment?.id
    && can(op, P.contractor, placeOf(w), { workOrderId: w.assignee.workOrderRef });
  const src = (b: MaintBill) => ({ institution: b.institution, jurisdiction: b.jurisdiction, id: b.id, number: b.number, synthetic: b.synthetic });
  async function save(tx: HospitalityTx, b: MaintBill, expect: Partial<MaintBill>, set: Partial<MaintBill>, action: string, by: string, at: string, unset: (keyof MaintBill)[] = []) {
    const next = { ...set, version: b.version + 1, history: [...b.history, entry(by, at, action)] };
    if (!await tx.update('maintBills', b.id, { version: b.version, ...expect }, next, unset as string[])) throw new Retry();
    const out = { ...b, ...next } as MaintBill;
    for (const k of unset) delete out[k];
    return out;
  }

  return {
    async submit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'maintenance.bill.submit');
      const { w, place, s } = await workOrderFor(op, body.workOrder, [P.contractor]);
      if (!isContractor(op, w)) return refuse(op, 'not_the_contractor', 403, place, w.id, facts(w));
      const requestKey = keyOf(body), ref = refOf(body.vendorInvoiceRef), labour = toPaise(body.labour), materials = toPaise(body.materials);
      const invalid = !requestKey ? 'request_key_required' : !ref ? 'invoice_reference_required' : labour === null || materials === null || labour + materials <= 0 ? 'invalid_amounts' : null;
      if (invalid) return refuse(op, invalid, 400, place, w.id, { ...facts(w), field: invalid });
      const net = labour! + materials!;
      if (net > s.maintenanceBillCeilingMinor) return refuse(op, 'bill_above_ceiling_use_works_tender', 409, place, w.id, { ...facts(w), netMinor: net, ceilingMinor: s.maintenanceBillCeilingMinor });
      const tax = pct(net, s.gstServicesPercent), tds = pct(net, s.tdsWorksPercent);
      const print = fingerprint({ w: w.id, ref, labour, materials });
      return guarded(op, place, w.id, async tx => {
        await activeIn(tx, w.institution, 'maintenance');
        const [seen] = await tx.find('maintBills', { institution: w.institution, requestKey });
        if (seen) { if (seen.fingerprint !== print || seen.submittedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409); return { bill: seen, replayed: true }; }
        const f = (await tx.get('workOrders', w.id))!;
        if (f.status !== 'closed' || !f.signOff) throw new Refusal('work_order_not_signed_off', 409, { status: f.status });
        if ((await tx.find('maintBills', { workOrderId: f.id })).some(b => b.vendorInvoiceRef === ref && b.status !== 'rejected')) throw new Refusal('duplicate_invoice', 409);
        const openRework = (await tx.find('maintReworks', { workOrderId: f.id })).find(r => r.status !== 'accepted');
        const at = tx.now().toISOString(), { seq, number } = await ctx.numberFor(tx, f.institution, 'MB');
        const bill: MaintBill = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, workOrderId: f.id, workOrderNumber: f.number,
          assetNumber: f.assetNumber, vendor: f.assignee!.vendor ?? 'contractor', vendorInvoiceRef: ref!, labourMinor: labour!, materialsMinor: materials!, netMinor: net, taxMinor: tax, tdsMinor: tds,
          payableMinor: net + tax - tds, reworks: f.reworks.length, status: 'submitted', live: true, ...(openRework ? { held: { reworkId: openRework.id, since: at } } : {}),
          submittedBy: op.actor.personId, submittedAt: at, version: 1, history: [entry(op.actor.personId, at, 'submitted')], ...synthetic(op) };
        if (await tx.insert('maintBills', bill) === 'duplicate') throw new Refusal('bill_already_open_for_work_order', 409);
        await tx.append(event(op, 'allowed', place, bill.id, { ...facts(f), bill: number, vendor: bill.vendor, netMinor: net, taxMinor: tax, tdsMinor: tds, payableMinor: bill.payableMinor, held: !!openRework }));
        return { bill, replayed: false };
      });
    },
    async verify(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'maintenance.bill.verify');
      const { b, place } = await billFor(op, body.bill, [P.verify]);
      const accepted = body.outcome !== 'reject', note = reasonOf(body, 'note');
      if (!note) return refuse(op, 'note_required', 400, place, b.id);
      if (b.submittedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, b.id);
      return guarded(op, place, b.id, async tx => {
        const at = tx.now().toISOString();
        const f = (await tx.get('maintBills', b.id))!;
        if (f.status !== 'submitted') throw new Refusal('bill_not_submitted', 409, { status: f.status });
        const saved = accepted ? await save(tx, f, { status: 'submitted' }, { status: 'verified', verification: { by: op.actor.personId, at, note: note! } }, 'verified', op.actor.personId, at)
          : await save(tx, f, { status: 'submitted' }, { status: 'rejected', verification: { by: op.actor.personId, at, note: note! } }, 'rejected_at_verification', op.actor.personId, at, ['live']);
        await tx.append(event(op, 'allowed', place, f.id, { bill: f.number, workOrderNumber: f.workOrderNumber, outcome: accepted ? 'verified' : 'rejected', note: redactText(note!) }));
        return { bill: saved };
      });
    },
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'maintenance.bill.decide');
      const { b, place, s } = await billFor(op, body.bill, [P.approve], x => ({ initiatorPersonId: x.verification?.by ?? x.submittedBy, amountMinor: x.payableMinor }));
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, reason = reasonOf(body);
      if (!outcome || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_decision', 400, place, b.id);
      if ([b.submittedBy, b.verification?.by].includes(op.actor.personId)) return refuse(op, 'self_review_refused', 403, place, b.id);
      const authority = decide(op, P.approve, place, { initiatorPersonId: b.verification?.by ?? b.submittedBy, amountMinor: b.payableMinor });
      if (outcome === 'approved' && !authority) return refuse(op, 'amount_above_authority', 403, place, b.id, { payableMinor: b.payableMinor });
      return guarded(op, place, b.id, async tx => {
        await activeIn(tx, b.institution, 'maintenance');
        const f = (await tx.get('maintBills', b.id))!;
        if (f.status !== 'verified') throw new Refusal(f.status === 'submitted' ? 'bill_not_verified' : 'bill_already_decided', 409, { status: f.status });
        if (outcome === 'approved' && f.held) throw new Refusal('bill_on_hold_for_rework', 409, { rework: f.held.reworkId });
        const at = tx.now().toISOString(), d = { by: op.actor.personId, at, outcome, reason: reason!, authorityReference: authority?.authorityReference ?? '' };
        const saved = await save(tx, f, { status: 'verified' }, { status: outcome, decision: d }, outcome, op.actor.personId, at, outcome === 'rejected' ? ['live'] : []);
        let journal = null;
        if (outcome === 'approved' && s.postToJournal) journal = await ctx.post(tx, src(f), 'maint-bill|' + f.id, 'maintenance_bill', [['repairs', f.netMinor, 0], ['gstInput', f.taxMinor, 0], ['payables', 0, f.payableMinor],
          ['tdsPayable', 0, f.tdsMinor]], op.actor.personId, tx.now(), { workOrder: f.workOrderNumber });
        await tx.append(event(op, 'allowed', place, f.id, { bill: f.number, workOrderNumber: f.workOrderNumber, outcome, payableMinor: f.payableMinor, authorityReference: redactText(d.authorityReference), reason: redactText(reason!),
          journal: journal ? 'posted' : 'none' }));
        return { bill: saved, journal };
      });
    },
    async release(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'maintenance.bill.release');
      const { b, place, s } = await billFor(op, body.bill, [P.release]);
      if (!options.payout) return refuse(op, 'payout_not_configured', 409, place, b.id);
      if (!['approved', 'payout_failed'].includes(b.status)) return refuse(op, 'bill_not_approved', 409, place, b.id, { status: b.status });
      if (b.held) return refuse(op, 'bill_on_hold_for_rework', 409, place, b.id);
      let outcome: { ok: true; reference: string } | { ok: false; error: string };
      try { outcome = { ok: true, reference: (await options.payout.pay({ key: 'maint-bill:' + b.id, amountMinor: b.payableMinor, currency: 'INR', payee: `${b.vendor} (${b.workOrderNumber})`, narration: `Maintenance bill ${b.number}` })).reference }; }
      catch (e) { outcome = { ok: false, error: String((e as Error).message).slice(0, 80) }; }
      return guarded(op, place, b.id, async tx => {
        const f = (await tx.get('maintBills', b.id))!;
        if (!['approved', 'payout_failed'].includes(f.status)) throw new Refusal('bill_not_approved', 409, { status: f.status });
        const at = tx.now().toISOString(), attempts = (f.payout?.attempts ?? 0) + 1;
        const payout = outcome.ok ? { releasedBy: op.actor.personId, releasedAt: at, attempts, reference: outcome.reference, paidAt: at } : { releasedBy: op.actor.personId, releasedAt: at, attempts, lastError: outcome.error };
        const saved = await save(tx, f, { status: f.status }, { status: outcome.ok ? 'paid' : 'payout_failed', payout }, outcome.ok ? 'paid' : 'payout_failed', op.actor.personId, at);
        if (outcome.ok && s.postToJournal) await ctx.post(tx, src(f), 'maint-payment|' + f.id, 'maintenance_payment', [['payables', f.payableMinor, 0], ['bank', 0, f.payableMinor]], op.actor.personId, tx.now(),
          { workOrder: f.workOrderNumber, reference: outcome.reference });
        await tx.append({ ...event(op, 'allowed', place, f.id, { bill: f.number, workOrderNumber: f.workOrderNumber, payableMinor: f.payableMinor, attempt: attempts, ...(outcome.ok ? { reference: outcome.reference } : { error: outcome.error }) }),
          action: 'maintenance.bill.' + (outcome.ok ? 'pay' : 'payout_failed') });
        return { bill: saved };
      });
    },

    // ---- Rework within the warranty (PX-12). ----
    async raiseRework(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'maintenance.rework.raise');
      const { w, place, s } = await workOrderFor(op, body.workOrder, [P.verify]);
      const requestKey = keyOf(body), description = text(body.description, 10, 400);
      if (!requestKey || !description) return refuse(op, !requestKey ? 'request_key_required' : 'description_required', 400, place, w.id, facts(w));
      return guarded(op, place, w.id, async tx => {
        await activeIn(tx, w.institution, 'maintenance');
        const [seen] = await tx.find('maintReworks', { institution: w.institution, requestKey });
        if (seen) return { rework: seen, replayed: true };
        const f = (await tx.get('workOrders', w.id))!;
        if (f.status !== 'closed' || !f.closedAt || f.assignee?.kind !== 'contractor') throw new Refusal('work_order_not_signed_off', 409, { status: f.status });
        const until = addDays(istDay(new Date(f.closedAt)), s.maintenanceWarrantyDays);
        if (istDay(tx.now()) > until) throw new Refusal('warranty_period_over', 409, { until });
        const at = tx.now().toISOString(), { seq, number } = await ctx.numberFor(tx, f.institution, 'RW');
        const r: MaintRework = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, number, seq, requestKey: requestKey!, workOrderId: f.id, workOrderNumber: f.number, description: description!,
          raisedBy: op.actor.personId, raisedAt: at, status: 'open', open: true, version: 1, history: [entry(op.actor.personId, at, 'raised')], ...synthetic(op) };
        if (await tx.insert('maintReworks', r) === 'duplicate') throw new Refusal('rework_already_open', 409);
        // An unpaid bill on this order is held until the rework is accepted.
        let held = 'none';
        for (const b of await tx.find('maintBills', { workOrderId: f.id })) if (['submitted', 'verified', 'approved', 'payout_failed'].includes(b.status) && !b.held) {
          await save(tx, b, { status: b.status }, { held: { reworkId: r.id, since: at } }, 'held_for_rework', op.actor.personId, at);
          held = b.number;
        }
        await tx.append(event(op, 'allowed', place, r.id, { ...facts(f), rework: number, warrantyUntil: until, billHeld: held, description: redactText(description!) }));
        return { rework: r, replayed: false };
      });
    },
    async rectifyRework(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'maintenance.rework.rectify');
      const r = idOf(body.rework) ? await store.get('maintReworks', body.rework as string) : null;
      const { w, place } = await workOrderFor(op, r?.workOrderId ?? body.rework, [P.contractor]);
      if (!isContractor(op, w)) return refuse(op, 'not_the_contractor', 403, place, r!.id, facts(w));
      const note = text(body.note, 10, 300);
      if (!note) return refuse(op, 'note_required', 400, place, r!.id);
      return guarded(op, place, r!.id, async tx => {
        const at = tx.now().toISOString(), set = { status: 'rectified' as const, rectification: { by: op.actor.personId, at, note: note! }, version: r!.version + 1, history: [...r!.history, entry(op.actor.personId, at, 'rectified')] };
        if (!await tx.update('maintReworks', r!.id, { status: 'open', version: r!.version }, set)) throw new Refusal('rework_not_open', 409);
        await tx.append(event(op, 'allowed', place, r!.id, { ...facts(w), rework: r!.number, note: redactText(note!) }));
        return { rework: { ...r!, ...set } };
      });
    },
    async acceptRework(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'maintenance.rework.accept');
      const r = idOf(body.rework) ? await store.get('maintReworks', body.rework as string) : null;
      const { w, place } = await workOrderFor(op, r?.workOrderId ?? body.rework, [P.accept], () => ({ initiatorPersonId: r?.raisedBy, amountMinor: 0 }));
      if (r!.raisedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, r!.id);
      const accepted = body.outcome !== 'reopen', note = reasonOf(body, 'note');
      if (!note) return refuse(op, 'note_required', 400, place, r!.id);
      return guarded(op, place, r!.id, async tx => {
        const at = tx.now().toISOString();
        const set = accepted ? { status: 'accepted' as const, acceptance: { by: op.actor.personId, at, note: note! }, version: r!.version + 1, history: [...r!.history, entry(op.actor.personId, at, 'accepted')] }
          : { status: 'open' as const, version: r!.version + 1, history: [...r!.history, entry(op.actor.personId, at, 'reopened')] };
        if (!await tx.update('maintReworks', r!.id, { status: 'rectified', version: r!.version }, set, accepted ? ['open'] : ['rectification'])) throw new Refusal('rework_not_rectified', 409);
        let released = 'none';
        if (accepted) for (const b of await tx.find('maintBills', { workOrderId: r!.workOrderId })) if (b.held?.reworkId === r!.id) {
          await save(tx, b, { status: b.status }, {}, 'hold_released', op.actor.personId, at, ['held']);
          released = b.number;
        }
        await tx.append(event(op, 'allowed', place, r!.id, { ...facts(w), rework: r!.number, outcome: accepted ? 'accepted' : 'reopened', billReleased: released, note: redactText(note!) }));
        return { rework: { ...r!, ...set } };
      });
    },

    // ---- Read: the temple's maintenance bills and reworks; a contractor sees only those of the orders assigned to them. ----
    async view(session: string) {
      const op = await operation(session, 'maintenance.bills.read');
      const a = op.actor.assignment;
      const temple = a ? await options.registry.temple(a.institution) : null;
      if (!temple) return refuse(op, 'assignment_required', 403);
      const place = placeOf({ institution: temple.id, jurisdiction: temple.jurisdiction });
      const reader = P.read.some(p => can(op, p, place, readAs(op)) || can(op, p, place));
      const [bills, reworks, orders] = await Promise.all([store.find('maintBills', { institution: temple.id }, 5000), store.find('maintReworks', { institution: temple.id }, 5000),
        store.find('workOrders', { institution: temple.id, status: 'closed' }, 5000)]);
      const mine = orders.filter(w => isContractor(op, w));
      if (!reader && !mine.length && !can(op, P.contractor, place, { workOrderId: a!.workOrderId ?? 'none' })) return refuse(op, 'permission_denied', 403, place, temple.id);
      const ids = new Set(mine.map(w => w.id)), mineOnly = !reader;
      await store.record(event(op, 'allowed', place, temple.id, { mode: mineOnly ? 'contractor' : 'temple', bills: bills.length }));
      const moduleState = (await core.moduleOf(temple.id, 'maintenance')).state;
      // The bill ceiling (PX-12) for "Above ₹X needs a works tender" on the contractor's page; a read of the settings only.
      const ceilingMinor = (await ctx.settingsOf(temple)).settings.maintenanceBillCeilingMinor;
      return { temple, today: istDay(op.at), personId: op.actor.personId, mode: mineOnly ? 'contractor' as const : 'temple' as const, moduleState, ceilingMinor,
        bills: bills.filter(b => !mineOnly || ids.has(b.workOrderId)).sort((x, y) => y.seq - x.seq), reworks: reworks.filter(r => !mineOnly || ids.has(r.workOrderId)).sort((x, y) => y.seq - x.seq),
        billable: (mineOnly ? mine : orders.filter(w => w.assignee?.kind === 'contractor')).map(w => ({ id: w.id, number: w.number, assetNumber: w.assetNumber, vendor: w.assignee?.vendor ?? '', closedAt: w.closedAt ?? '' })),
        // Verified, unheld bills this person may approve now (not the submitter or the verifier; within their limit), for the approval bell.
        decidable: mineOnly ? [] : bills.filter(b => b.status === 'verified' && !b.held && ![b.submittedBy, b.verification?.by].includes(op.actor.personId)
          && can(op, P.approve, place, { initiatorPersonId: b.verification?.by ?? b.submittedBy, amountMinor: b.payableMinor })).map(b => b.id),
        // Verified bills above this person's limit: the Executive Officer decides them.
        above: mineOnly ? [] : bills.filter(b => b.status === 'verified' && ![b.submittedBy, b.verification?.by].includes(op.actor.personId)
          && can(op, P.approve, place, { initiatorPersonId: b.verification?.by ?? b.submittedBy, amountMinor: 0 }) && !can(op, P.approve, place, { initiatorPersonId: b.verification?.by ?? b.submittedBy, amountMinor: b.payableMinor })).map(b => b.id),
        can: { submit: mine.length > 0, verify: can(op, P.verify, place), approve: can(op, P.approve, place, readAs(op)), release: can(op, P.release, place), accept: can(op, P.accept, place, readAs(op)) } };
    },
  };
}
export type MaintenanceBills = ReturnType<typeof makeMaintenanceBills>;

// Red Team Phase 7: supplier payment destination control. A procurement officer proposes a new account for a verified vendor; a DIFFERENT person with purchase approval
// authority decides. Each approved destination is a numbered version; invoices keep the version in force when they were recorded; the account number is never stored
// or shown (last four digits, IFSC and holder name only; synthetic accounts only). Oversight users never receive these records. No payment is made here.
import { createHash, randomUUID } from 'node:crypto';
import { redactNote, redactText } from './evidence.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess } from './fund-core.ts';
import type { HospitalityStore, VendorPayment } from './hospitality-store.ts';
import { assignmentWorkspace } from './roles.ts';
import { procurementPermissions as PP } from './procurement.ts';

const fingerprint = (v: object) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32);
const ifscPattern = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export function makeVendorPayments(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, decide, readAs, reasonFor } = core;
  return {
    async propose(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.vendor_payment.propose');
      const vendor = typeof body.vendor === 'string' && uuidPattern.test(body.vendor) ? await store.get('tenderVendors', body.vendor) : null;
      const place = vendor ? placeOf(vendor) : null;
      await require(op, [PP.buyer], place, vendor?.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const account = typeof body.account === 'string' && /^\d{9,18}$/.test(body.account.trim()) ? body.account.trim() : null;
      const ifsc = typeof body.ifsc === 'string' && ifscPattern.test(body.ifsc.trim().toUpperCase()) ? body.ifsc.trim().toUpperCase() : null;
      const holder = text(body.holder, 3, 80), reason = text(body.reason, 5, 200);
      const invalid = !requestKey ? 'request_key_required' : vendor!.status !== 'verified' ? 'vendor_not_verified' : !account ? 'invalid_account' : !ifsc ? 'invalid_ifsc' : !holder ? 'holder_required' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place!, vendor!.id, { field: invalid });
      const print = fingerprint({ vendor: vendor!.id, account, ifsc });
      return guarded(op, place!, vendor!.id, async tx => {
        const [seen] = await tx.find('vendorPayments', { institution: vendor!.institution, requestKey });
        if (seen) {
          if (seen.digest.slice(0, 8) !== print.slice(0, 8) || seen.proposedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          return { payment: seen, replayed: true };
        }
        const all = await tx.find('vendorPayments', { vendorId: vendor!.id });
        if (all.some(x => x.status === 'pending')) throw new Refusal('payment_change_pending', 409);
        if (all.some(x => x.status === 'approved' && x.digest === print)) throw new Refusal('payment_details_unchanged', 409);
        const at = tx.now().toISOString(), version = Math.max(0, ...all.map(x => x.version)) + 1;
        const payment: VendorPayment = { id: randomUUID(), institution: vendor!.institution, jurisdiction: vendor!.jurisdiction, vendorId: vendor!.id, vendorName: vendor!.name, vendorNumber: vendor!.number, version, requestKey: requestKey!,
          accountLast4: account!.slice(-4), ifsc: ifsc!, holder: holder!, digest: print, status: 'pending', reason: redactNote(reason!, 200), proposedBy: op.actor.personId, proposedAt: at, pending: true, ...synthetic(op) };
        if (await tx.insert('vendorPayments', payment) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place!, payment.id, { vendor: vendor!.number, version, last4: payment.accountLast4, ifsc: payment.ifsc, changeReason: payment.reason }));
        return { payment, replayed: false };
      });
    },
    async decidePayment(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.vendor_payment.decide');
      const doc = typeof body.payment === 'string' && uuidPattern.test(body.payment) ? await store.get('vendorPayments', body.payment) : null;
      const place = doc ? placeOf(doc) : null;
      const extra = { initiatorPersonId: doc?.proposedBy, amountMinor: 0 };
      if (doc && doc.proposedBy === op.actor.personId && can(op, PP.approve, place!, { ...extra, initiatorPersonId: doc.proposedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, doc.id);
      await require(op, [PP.approve], place, doc?.id ?? (typeof body.payment === 'string' ? body.payment.slice(0, 64) : undefined), extra);
      const authority = decide(op, PP.approve, place!, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_decision', 400, place!, doc!.id);
      return guarded(op, place!, doc!.id, async tx => {
        const fresh = (await tx.get('vendorPayments', doc!.id))!;
        if (fresh.status !== 'pending') throw new Refusal('payment_already_decided', 409, { status: fresh.status });
        const at = tx.now().toISOString(), outcome = decision === 'approve' ? 'approved' as const : 'rejected' as const;
        if (outcome === 'approved') for (const old of (await tx.find('vendorPayments', { vendorId: fresh.vendorId })).filter(x => x.status === 'approved')) if (!await tx.update('vendorPayments', old.id, {}, { status: 'superseded' })) throw new Retry();
        const set = { status: outcome, decision: { by: op.actor.personId, at, outcome, reason: redactNote(reason!, 250), authorityReference: authority?.authorityReference ?? '' } };
        if (!await tx.update('vendorPayments', fresh.id, {}, set, ['pending'])) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { vendor: fresh.vendorNumber, version: fresh.version, decision: outcome, decisionReason: redactText(reason!) }));
        return { ...fresh, ...set, pending: undefined };
      });
    },
    // Temple staff with procurement read powers: vendors with their current destination (masked) and the history of changes.
    async view(session: string) {
      const op = await operation(session, 'procurement.vendor_payment.read');
      const institution = op.actor.assignment?.institution;
      const temple = institution && assignmentWorkspace(op.actor.assignment!.role) === 'temple' ? await options.registry.temple(institution) : null;
      if (!temple) return refuse(op, op.actor.assignment ? reasonFor(op, [...PP.read]) : 'assignment_required', 403);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const ro = { ...readAs(op) };
      if (!PP.read.some(p => can(op, p, place, ro))) return refuse(op, reasonFor(op, [...PP.read], place), 403, place, temple.id);
      const [vendors, payments] = await Promise.all([store.find('tenderVendors', { institution: temple.id }, 2000), store.find('vendorPayments', { institution: temple.id }, 5000)]);
      await store.record(event(op, 'allowed', place, temple.id, { vendors: vendors.length }));
      const mask = (p: VendorPayment) => ({ id: p.id, version: p.version, status: p.status, account: '••••' + p.accountLast4, ifsc: p.ifsc, holder: p.holder, reason: p.reason, proposedBy: p.proposedBy, proposedAt: p.proposedAt, decision: p.decision });
      return { temple, personId: op.actor.personId, vendors: vendors.filter(v => v.status === 'verified').map(v => ({ id: v.id, number: v.number, name: v.name, history: payments.filter(p => p.vendorId === v.id).sort((a, b) => a.version - b.version).map(mask) })),
        can: { propose: can(op, PP.buyer, place), approve: can(op, PP.approve, place, { initiatorPersonId: 'read-only:' + op.actor.personId, amountMinor: 0 }) } };
    },
  };
}
export type VendorPayments = ReturnType<typeof makeVendorPayments>;

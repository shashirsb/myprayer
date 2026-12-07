// Sample statutory donation certificate (local output only). The department has not confirmed the format, wording, registration reference,
// eligible funds and modes, or the cash limit (FC-6): every input comes from the temple's fund policy, the printed page is marked SAMPLE and
// states that it claims no tax eligibility, and no approval by any authority is implied beyond the temple's own two-person decision.
// Workflow: a finance user (policy requester permission) requests a certificate for one reconciled, named, non-voided receipt; an independent
// approver (never the requester or the receipt's cashier) issues it with a number per temple and financial year ({code}/TXC-{FY}/{seq}) or
// declines it. One active certificate per receipt. An issued certificate can be revoked with a reason by an approver other than the requester;
// only then may the receipt be voided or reissued. Printing reads the donor's details for the stated purpose `statutory_certificate`
// (audited like every donor read).
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { FundRefusal, Retry, fundCore, text, uuidPattern } from './fund-core.ts';
import type { FundAccess, FundOptions, Place } from './fund-core.ts';
import { financialYear } from './fund-policy.ts';
import type { FundPolicy } from './fund-policy.ts';
import type { DonationReceipt, DonorDetail, FundStore, TaxCertificate } from './funds-store.ts';

const placeOf = (o: { institution: string; jurisdiction?: string }): Place => ({ id: o.institution, jurisdiction: o.jurisdiction });
// Why a receipt cannot be certified under this policy (null when it can).
export function certificateBlocker(r: DonationReceipt, p: FundPolicy) {
  const t = p.taxCertificate;
  return !t.enabled ? 'certificates_not_enabled' : r.status === 'voided' ? 'receipt_voided' : r.donorKind !== 'named' ? 'certificate_needs_named_donor'
    : !r.reconciledAt ? 'receipt_not_reconciled' : !t.eligibleFunds.includes(r.fund.id) ? 'fund_not_eligible'
    : !t.eligibleModes.includes(r.mode) || (r.mode === 'cash' && r.amountMinor > t.cashLimitMinor) ? 'mode_not_eligible' : r.certificateId ? 'certificate_already_active' : null;
}

export function makeFundCertificates(store: FundStore, access: FundAccess, options: FundOptions) {
  const core = fundCore(store, access, options);
  const { operation, event, refuse, can, require, policyOrRefuse, guarded, decide, ownTemple } = core;
  const approverExtra = (c: { requestedBy?: string; amountMinor?: number }) => ({ initiatorPersonId: c.requestedBy, amountMinor: c.amountMinor ?? 0 });
  async function load(op: Awaited<ReturnType<typeof operation>>, id: unknown, permissions: (p: FundPolicy) => string[], read = false) {
    const cert = typeof id === 'string' && uuidPattern.test(id) ? await store.get('certificates', id) : null;
    const place = cert ? placeOf(cert) : null;
    const policy = place ? await policyOrRefuse(op, place) : null;
    await require(op, policy ? permissions(policy) : ['finance.reconcile'], place, cert?.id, read ? core.readAs(op) : approverExtra(cert ?? {}));
    return { cert: cert!, place: place!, policy: policy! };
  }
  return {
    core,
    async request(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.certificate.request');
      const receipt = typeof body.receipt === 'string' && uuidPattern.test(body.receipt) ? await store.get('donations', body.receipt) : null;
      const place = receipt ? placeOf(receipt) : null;
      const policy = place ? await policyOrRefuse(op, place) : null;
      await require(op, [policy?.taxCertificate.requesterPermission ?? 'finance.reconcile'], place, receipt?.id);
      const r = receipt!, p = policy!;
      const blocker = certificateBlocker(r, p);
      if (blocker) return refuse(op, blocker, 409, place!, r.id, { number: r.number });
      const cert: TaxCertificate = { id: randomUUID(), institution: r.institution, jurisdiction: r.jurisdiction, receiptId: r.id, receiptNumber: r.number, amountMinor: r.amountMinor,
        fund: r.fund.id, mode: r.mode, financialYear: financialYear(r.businessDay, p.taxCertificate.financialYearStartMonth), status: 'requested', active: true,
        requestedBy: op.actor.personId, requestedAt: op.at.toISOString(), policy: { version: p.version, source: p.source }, ...(op.actor.synthetic ? { synthetic: true } : {}) };
      return guarded(op, place!, r.id, async tx => {
        await core.activeIn(tx, r.institution);
        if (await tx.insert('certificates', cert) === 'duplicate') throw new FundRefusal('certificate_already_active', 409, { number: r.number });
        await tx.append(event(op, 'allowed', place!, r.id, { number: r.number, certificate: cert.id, financialYear: cert.financialYear, amountMinor: r.amountMinor, sample: true }));
        return cert;
      });
    },
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.certificate.decide');
      const probe = typeof body.certificate === 'string' && uuidPattern.test(body.certificate) ? await store.get('certificates', body.certificate) : null;
      const place = probe ? placeOf(probe) : null;
      const policy = place ? await policyOrRefuse(op, place) : null;
      const permission = policy?.taxCertificate.approverPermission ?? 'adjustment.approve';
      const receipt = probe ? await store.get('donations', probe.receiptId) : null;
      if (probe && (probe.requestedBy === op.actor.personId || receipt?.cashier === op.actor.personId)
        && can(op, permission, place!, { ...approverExtra(probe), initiatorPersonId: op.actor.personId + ':other' })) return refuse(op, 'self_review_refused', 403, place!, probe.receiptId);
      const { cert, policy: p } = await load(op, body.certificate, x => [x.taxCertificate.approverPermission]);
      const authority = decide(op, permission, place!, approverExtra(cert));
      const decision = body.decision === 'issue' || body.decision === 'decline' ? body.decision : null;
      const reason = text(body.reason, 5, 300);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place!, cert.receiptId, { certificate: cert.id });
      return guarded(op, place!, cert.receiptId, async tx => {
        await core.activeIn(tx, cert.institution);
        const now = tx.now(), at = now.toISOString();
        if (decision === 'decline') {
          if (!await tx.update('certificates', cert.id, { status: 'requested' }, { status: 'declined', closed: { by: op.actor.personId, at, reason: reason! } }, ['active'])) throw new FundRefusal('certificate_already_decided', 409);
          await tx.append({ ...event(op, 'allowed', place!, cert.receiptId, { number: cert.receiptNumber, certificate: cert.id, decision, reason: redactText(reason!, 300) }), action: 'funds.certificate.decline' });
          return (await tx.get('certificates', cert.id))!;
        }
        const r = await tx.get('donations', cert.receiptId);
        const blocker = r ? certificateBlocker(r, p) : 'receipt_not_found';
        if (blocker) throw new FundRefusal(blocker, 409);
        const temple = await options.registry.temple(cert.institution);
        const series = 'TXC-' + cert.financialYear;
        const seq = await tx.nextNumber(cert.institution, series);
        const number = `${temple?.registryCode ?? r!.registryCode}/${series}/${String(seq).padStart(6, '0')}`;
        if (!await tx.update('certificates', cert.id, { status: 'requested' }, { status: 'issued', series, seq, number, issuedBy: op.actor.personId, issuedAt: at, authorityReference: authority?.authorityReference ?? '' })) {
          throw new FundRefusal('certificate_already_decided', 409);
        }
        if (!await tx.update('donations', r!.id, { status: 'issued', certificateId: null }, { certificateId: cert.id })) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place!, cert.receiptId, { number: cert.receiptNumber, certificate: cert.id, certificateNumber: number, decision, financialYear: cert.financialYear,
          requestedBy: cert.requestedBy, sample: true, reason: redactText(reason!, 300), authorityReference: redactText(authority?.authorityReference ?? '') }), action: 'funds.certificate.issue' });
        return (await tx.get('certificates', cert.id))!;
      });
    },
    async revoke(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.certificate.revoke');
      const probe = typeof body.certificate === 'string' && uuidPattern.test(body.certificate) ? await store.get('certificates', body.certificate) : null;
      const place = probe ? placeOf(probe) : null;
      const policy = place ? await policyOrRefuse(op, place) : null;
      const permission = policy?.taxCertificate.approverPermission ?? 'adjustment.approve';
      if (probe && probe.requestedBy === op.actor.personId && can(op, permission, place!, { ...approverExtra(probe), initiatorPersonId: op.actor.personId + ':other' })) return refuse(op, 'self_review_refused', 403, place!, probe.receiptId);
      const { cert } = await load(op, body.certificate, x => [x.taxCertificate.approverPermission]);
      const reason = text(body.reason, 10, 300);
      if (!reason) return refuse(op, 'correction_reason_required', 400, place!, cert.receiptId, { certificate: cert.id });
      return guarded(op, place!, cert.receiptId, async tx => {
        const at = tx.now().toISOString();
        if (!await tx.update('certificates', cert.id, { status: 'issued' }, { status: 'revoked', closed: { by: op.actor.personId, at, reason: reason! } }, ['active'])) throw new FundRefusal('certificate_not_issued', 409);
        if (!await tx.update('donations', cert.receiptId, { certificateId: cert.id }, {}, ['certificateId'])) throw new Retry();
        await tx.append(event(op, 'allowed', place!, cert.receiptId, { number: cert.receiptNumber, certificate: cert.id, certificateNumber: cert.number ?? '', reason: redactText(reason!, 300) }));
        return (await tx.get('certificates', cert.id))!;
      });
    },
    // This temple's certificates for the finance pages, with who may decide which.
    async list(session: string) {
      const op = await operation(session, 'funds.certificate.list');
      const { temple, place } = await ownTemple(op, ['finance.reconcile', 'adjustment.approve'], true);
      const policy = await policyOrRefuse(op, place);
      const all = (await store.find('certificates', { institution: temple.id }, 2000)).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
      const receipts = new Map((await Promise.all(all.map(c => store.get('donations', c.receiptId)))).filter((r): r is DonationReceipt => !!r).map(r => [r.id, r]));
      const me = op.actor.personId;
      const rows = all.map(c => ({ ...c, canDecide: c.requestedBy !== me && receipts.get(c.receiptId)?.cashier !== me && can(op, policy.taxCertificate.approverPermission, place, approverExtra(c)) }));
      return { temple, policy, certificates: rows, canRequest: can(op, policy.taxCertificate.requesterPermission, place), personId: me };
    },
    forReceipt: (receiptId: string) => store.find('certificates', { receiptId }, 20),
    // The sample certificate for printing: issued only; donor details read for the stated purpose and audited.
    async printable(session: string, id: string) {
      const op = await operation(session, 'funds.certificate.print');
      const { cert, place, policy } = await load(op, id, x => [x.taxCertificate.requesterPermission, x.taxCertificate.approverPermission], true);
      if (cert.status !== 'issued') return refuse(op, 'certificate_not_issued', 409, place, cert.receiptId, { certificate: cert.id });
      const receipt = (await store.get('donations', cert.receiptId))!;
      const donor: DonorDetail | null = receipt.donorId ? await store.get('donors', receipt.donorId) : null;
      await store.record({ ...event(op, 'allowed', place, receipt.id, { purpose: 'statutory_certificate', number: receipt.number, donorKind: receipt.donorKind,
        fieldsReturned: ['name', ...(donor?.address ? ['address'] : [])] }), action: 'funds.donor.read' });
      await store.record(event(op, 'allowed', place, receipt.id, { number: receipt.number, certificate: cert.id, certificateNumber: cert.number!, sample: true }));
      return { cert, receipt, donor, policy, printedBy: op.actor.personId, printedAt: op.at.toISOString() };
    },
  };
}
export type FundCertificates = ReturnType<typeof makeFundCertificates>;

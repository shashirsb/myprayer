import { itmsIdentity } from './temple-profile.ts';
// Fund collection: per-temple module enablement (two-person Ministry decision), donation receipts at the counter, donor-detail access by
// role and purpose, and reconciliation of receipts against remittance/settlement references with independent variance review
// (docs/modules/fund-collection.md). Synthetic or recorded-offline payments only: no money moves.
//
// Donations: an authorized counter operator (donation.receipt.issue, at an assigned counter of the temple) records a named or anonymous
// donation to a general or designated fund. The receipt is numbered per temple and year ({registry code}/DON-{year}/{seq}), carries no
// QR and confers no admission. A request key makes creation idempotent: the same key with the same content returns the same receipt; the
// same key with different content is refused. Donor details are stored apart from the receipt and read only with a stated purpose.
// Reconciliation: a finance user (finance.reconcile) links issued receipts to one remittance (bank deposit for cash and instruments,
// settlement for UPI, card and transfers) by its reference; each receipt joins at most one active remittance. A variance goes to a reviewer
// holding the policy's authority permission who is not the preparer; a rejected remittance releases its receipts.
import { soleOfficerActor } from './ministry-line.ts';
import { createHash, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import { FundRefusal, Retry, dayPattern, fundCore, keyPattern, maskName, newVerifyRef, refPattern, text, uuidPattern, verifyRefPattern } from './fund-core.ts';
import type { FundAccess, FundOptions, Operation, Place } from './fund-core.ts';
import { paymentModes, pendingConfirmation, toPaise } from './fund-policy.ts';
import type { FundPolicy, PaymentMode } from './fund-policy.ts';
import type { DonationReceipt, DonorDetail, FundModule, FundModuleChange, FundStore, HundiOpening, Remittance } from './funds-store.ts';
import { effectiveTotal } from './funds-store.ts';
import { moduleStates } from './registry.ts';
import type { ModuleState, RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion } from './roles.ts';
import { istDay, shiftOf } from './settlement.ts';
import { post, postings, reverse } from './fund-ledger.ts';
import { pendingExternal } from './fund-policy.ts';
import { upiAmountCheck } from './upi-collect.ts';

export const donorPurposes = ['receipt_print', 'reconciliation_query', 'donor_request', 'statutory_certificate'] as const;
export type DonorPurpose = typeof donorPurposes[number];
const depositModes: PaymentMode[] = ['cash', 'cheque', 'demand_draft'];
const settlementModes: PaymentMode[] = ['upi', 'card', 'bank_transfer'];
// Fund-module lifecycle (same state vocabulary as the ticketing module; Ministry two-person decisions only).
const moduleTransitions: Partial<Record<ModuleState, ModuleState[]>> = {
  not_requested: ['active'], active: ['suspended', 'retired'], suspended: ['active', 'retired'], retired: ['active'],
};
const readPermissions = ['donation.receipt.issue', 'finance.reconcile', 'adjustment.approve', 'temple.operations.read'];
const ministryReadPermissions = ['oversight.state.read', 'oversight.jurisdiction.read', 'finance.oversight.read', 'registry.propose', 'registry.approve'];
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);

// Validated donation fields (issue and void-and-reissue share these rules). Donor details are returned for storage apart from the receipt.
export function parseDonation(policy: FundPolicy, body: Record<string, unknown>) {
  const fund = policy.funds.find(f => f.id === body.fund);
  const amountMinor = toPaise(body.amount);
  const mode = typeof body.mode === 'string' && (paymentModes as readonly string[]).includes(body.mode) && policy.donation.modes.includes(body.mode as PaymentMode) ? body.mode as PaymentMode : null;
  const reference = typeof body.reference === 'string' && body.reference.trim() ? body.reference.trim() : undefined;
  const donorKind: 'named' | 'anonymous' | null = body.donorKind === 'named' ? 'named' : body.donorKind === 'anonymous' ? 'anonymous' : null;
  const donor = body.donor && typeof body.donor === 'object' && !Array.isArray(body.donor) ? body.donor as Record<string, unknown> : {};
  const name = text(donor.name, 2, 120);
  const phone = typeof donor.phone === 'string' && donor.phone.trim() ? donor.phone.replace(/[\s-]/g, '') : undefined;
  const address = typeof donor.address === 'string' && donor.address.trim() ? text(donor.address, 3, 200) : undefined;
  const invalid = !fund ? 'invalid_fund' : amountMinor === null ? 'invalid_amount'
    : amountMinor < policy.donation.minAmountMinor || amountMinor > policy.donation.maxAmountMinor ? 'amount_out_of_range'
    : !mode ? 'invalid_payment_mode' : policy.donation.referenceRequired.includes(mode) && !(reference && refPattern.test(reference)) ? 'payment_reference_required'
    : mode === 'cash' && reference ? 'reference_not_expected_for_cash' : upiAmountCheck(body, amountMinor!) ?? (!donorKind ? 'invalid_donor_kind'
    : donorKind === 'anonymous' && (donor.name || donor.phone || donor.address) ? 'anonymous_with_donor_details'
    : donorKind === 'named' && !name ? 'donor_name_required'
    : donorKind === 'named' && (phone ? !/^\+?\d{10,13}$/.test(phone) : policy.donation.donorPhoneRequired) ? 'invalid_donor_phone'
    : donorKind === 'named' && address === null ? 'invalid_donor_address' : null);
  if (invalid) return { invalid };
  return { fund: { ...fund! }, amountMinor: amountMinor!, mode: mode!, reference, donorKind: donorKind!, name: donorKind === 'named' ? name! : undefined,
    phone: donorKind === 'named' ? phone : undefined, address: donorKind === 'named' ? address ?? undefined : undefined };
}

const verifyCalls = new Map<string, number[]>();
// A receipt series that has reached the end of its range refuses the issue (409 receipt_series_exhausted) instead of wrapping or repeating a number.
const nextReceiptNumber = (tx: { nextNumber(institution: string, series: string): Promise<number> }, institution: string, series: string) =>
  tx.nextNumber(institution, series).catch(error => { throw (error as Error)?.message === 'receipt_series_exhausted' ? new FundRefusal('receipt_series_exhausted', 409, { series }) : error; });
export function makeFunds(store: FundStore, access: FundAccess, options: FundOptions & { registry: FundOptions['registry'] & { list?(scope: RegistryScope): Promise<TempleRecord[]> } }) {
  const core = fundCore(store, access, options);
  const { operation, event, refuse, can, require, ownTemple, policyOrRefuse, activeIn, guarded, decide, readAs } = core;
  const moduleOf = async (templeId: string): Promise<FundModule> => (await store.get('modules', templeId)) ?? { templeId, stateScope: '', jurisdiction: '', state: 'not_requested', version: 0, updatedAt: '' };

  // Ministry write authority on a temple (resource = its state scope and jurisdiction), as registry decisions use.
  async function ministryPermit(op: Operation, permission: string, temple: TempleRecord, record?: string, initiatorPersonId?: string) {
    const place = { id: temple.stateScope, jurisdiction: temple.jurisdiction };
    const decision = decide(op, permission, place, { initiatorPersonId, amountMinor: 0 });
    if (decision) return decision;
    if (initiatorPersonId && initiatorPersonId === op.actor.personId && decide(op, permission, place, { initiatorPersonId: initiatorPersonId + ':other', amountMinor: 0 })) {
      return refuse(op, 'self_review_refused', 403, { id: temple.id, jurisdiction: temple.jurisdiction }, record);
    }
    return refuse(op, core.reasonFor(op, [permission], place), 403, { id: temple.id, jurisdiction: temple.jurisdiction }, record);
  }
  const ministryScopeOf = (op: Operation): RegistryScope | null => {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => ministryReadPermissions.includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  };
  const inScope = (scope: RegistryScope, t: TempleRecord) => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction);

  return {
    core,
    module: moduleOf,
    // The pending Ministry change of the fund module (module readiness milestones).
    pendingModuleChange: async (templeId: string) => (await store.find('changes', { templeId, status: 'pending' }, 5))[0] ?? null,

    // ---- Module enablement: Ministry proposes (registry.propose), an independent Ministry approver decides (registry.approve). ----
    async proposeModule(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.module.propose');
      const templeId = typeof body.temple === 'string' && /^[a-z0-9-]{3,64}$/.test(body.temple) ? body.temple : '';
      const temple = templeId ? await options.registry.temple(templeId) : null;
      if (!temple) return refuse(op, 'temple_not_found', 404);
      await ministryPermit(op, 'registry.propose', temple, temple.id);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const to = typeof body.state === 'string' && (moduleStates as readonly string[]).includes(body.state) ? body.state as ModuleState : null;
      const reason = text(body.reason, 5, 250);
      const current = await moduleOf(temple.id);
      if (!to || !reason || !(moduleTransitions[current.state] ?? []).includes(to)) return refuse(op, 'invalid_module_change', 400, place, temple.id, { from: current.state, to: to ?? 'invalid' });
      const change: FundModuleChange = { id: randomUUID(), templeId: temple.id, stateScope: temple.stateScope, jurisdiction: temple.jurisdiction, from: current.state, to,
        baseVersion: current.version, reason, proposedBy: op.actor.personId, proposedAt: op.at.toISOString(), status: 'pending', pending: true, ...(op.actor.synthetic ? { synthetic: true } : {}) };
      return guarded(op, place, temple.id, async tx => {
        if (await tx.insert('changes', change) === 'duplicate') throw new FundRefusal('change_already_pending', 409);
        await tx.append(event(op, 'allowed', place, change.id, { from: current.state, to, baseVersion: current.version, proposalReason: redactText(reason) }));
        return change;
      });
    },
    async decideModule(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.module.decide');
      const change = typeof body.change === 'string' && uuidPattern.test(body.change) ? await store.get('changes', body.change) : null;
      const temple = change ? await options.registry.temple(change.templeId) : null;
      if (!change || !temple) return refuse(op, 'change_not_found', 404);
      const authority = await ministryPermit(op, 'registry.approve', temple, change.id, change.proposedBy);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place, change.id);
      return guarded(op, place, change.id, async tx => {
        const at = tx.now().toISOString();
        const decided = { decidedBy: op.actor.personId, decidedAt: at, decisionReason: reason, authorityReference: authority.authorityReference ?? '' };
        if (!await tx.update('changes', change.id, { status: 'pending' }, { status: decision === 'approve' ? 'approved' : 'rejected', ...decided }, ['pending'])) {
          throw new FundRefusal('change_already_decided', 409);
        }
        if (decision === 'approve') {
          const current = await tx.get('modules', temple.id);
          if ((current?.version ?? 0) !== change.baseVersion || (current?.state ?? 'not_requested') !== change.from) throw new FundRefusal('module_changed_since_proposal', 409);
          const next = { state: change.to, version: change.baseVersion + 1, updatedAt: at, lastChangeId: change.id };
          if (current) { if (!await tx.update('modules', temple.id, { version: change.baseVersion }, next)) throw new Retry(); }
          else if (await tx.insert('modules', { templeId: temple.id, stateScope: temple.stateScope, jurisdiction: temple.jurisdiction, ...next, ...(change.synthetic ? { synthetic: true } : {}) }) === 'duplicate') throw new Retry();
        }
        await tx.append({ ...event(op, 'allowed', place, change.id, { decision, from: change.from, to: change.to, proposedBy: change.proposedBy,
          authorityReference: redactText(authority.authorityReference ?? ''), decisionReason: redactText(reason) }), action: 'funds.module.' + decision });
        return { ...change, status: decision === 'approve' ? 'approved' as const : 'rejected' as const, ...decided };
      });
    },

    // ---- Donation receipt (idempotent by request key). ----
    async issueDonation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.donation.issue');
      if (op.actor.assignment && grantedPermissions(op.actor.assignment).includes('donation.receipt.issue') && !op.actor.assignment.station) {
        return refuse(op, 'counter_assignment_required', 403);
      }
      const { temple, place } = await ownTemple(op, ['donation.receipt.issue']);
      const policy = await policyOrRefuse(op, place);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const parsed = parseDonation(policy, body);
      const invalid = !requestKey ? 'request_key_required' : 'invalid' in parsed ? parsed.invalid : null;
      if (invalid || 'invalid' in parsed) return refuse(op, invalid!, 400, place, undefined, { field: invalid! });
      const { fund, amountMinor, mode, reference, donorKind, name, phone, address } = parsed;
      const print = fingerprint({ fund: fund.id, amountMinor, mode, reference: reference ?? '', donorKind, name: name ?? '', phone: phone ?? '', address: address ?? '' });
      const station = op.actor.assignment!.station!;
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id);
        const now = tx.now(), at = now.toISOString();
        const [existing] = await tx.find('donations', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.cashier !== op.actor.personId) throw new FundRefusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { number: existing.number, replayed: true, amountMinor: existing.amountMinor }));
          return { receipt: existing, replayed: true };
        }
        const series = 'DON-' + istDay(now).slice(0, 4);
        const seq = await nextReceiptNumber(tx, temple.id, series);
        const id = randomUUID();
        const donorId = donorKind === 'named' ? randomUUID() : undefined;
        const receipt: DonationReceipt = {
          id, institution: temple.id, jurisdiction: temple.jurisdiction, registryCode: temple.registryCode, templeName: temple.name, series, seq,
          number: `${temple.registryCode}/${series}/${String(seq).padStart(6, '0')}`, requestKey: requestKey!, fingerprint: print, verifyRef: newVerifyRef(),
          fund: { ...fund! }, amountMinor: amountMinor!, currency: 'INR', mode: mode!, ...(reference ? { paymentReference: reference } : {}), paymentSource: 'recorded_offline',
          donorKind: donorKind!, donorDisplay: donorKind === 'named' ? maskName(name!) : 'Anonymous', ...(donorId ? { donorId } : {}),
          counter: station, cashier: op.actor.personId, shift: shiftOf(op.actor.assignment?.shift, now), businessDay: istDay(now), issuedAt: at,
          admission: 'none', status: 'issued', policy: { version: policy.version, source: policy.source }, ...(op.actor.synthetic ? { synthetic: true } : {}),
        };
        if (await tx.insert('donations', receipt) === 'duplicate') throw new Retry();
        if (donorId) {
          const detail: DonorDetail = { id: donorId, institution: temple.id, receiptId: id, name: name!, ...(phone ? { phone } : {}), ...(address ? { address } : {}), createdAt: at,
            ...(op.actor.synthetic ? { synthetic: true } : {}) };
          if (await tx.insert('donors', detail) === 'duplicate') throw new Retry();
        }
        await post(tx, postings.donationIssue(policy, receipt, { institution: temple.id, jurisdiction: temple.jurisdiction, postedAt: at, postedBy: op.actor.personId,
          businessDay: receipt.businessDay, synthetic: receipt.synthetic }));
        await tx.append(event(op, 'allowed', place, id, { number: receipt.number, series, seq, fund: fund!.id, fundKind: fund!.kind, amountMinor: amountMinor!, mode: mode!,
          paymentSource: 'recorded_offline', ...(reference ? { paymentReference: redactText(reference) } : {}), donorKind: donorKind!, counter: station, shift: receipt.shift,
          businessDay: receipt.businessDay, admission: 'none', fundPolicy: policy.version }));
        return { receipt, replayed: false };
      });
    },

    // ---- Pre-GCP batch 6 (M05-01): a donation receipt for a captured synthetic online payment (e-hundi, designated giving, pledge
    // instalment, endowment corpus, sponsorship). No session: the caller (src/online-giving.ts) has already authorized the act and supplies
    // the evidence. Same numbering, fund policy, module gate, donor-detail separation and ledger posting as a counter receipt; mode 'upi',
    // paymentSource 'simulated', counter 'online'. Idempotent by request key (same key and content returns the same receipt). ----
    async issueSystemDonation(input: { institution: string; fund: string; amountMinor: number; reference: string; source?: 'simulated' | 'gateway'; donorKind: 'named' | 'anonymous'; name?: string; phone?: string;
      by: string; requestKey: string; synthetic?: boolean }, evidence: (receipt: DonationReceipt) => EvidenceInput): Promise<{ receipt: DonationReceipt; replayed: boolean } | { error: string }> {
      const temple = await options.registry.temple(input.institution);
      const policy = temple ? core.policy(temple.id) : null;
      const fund = policy?.funds.find(f => f.id === input.fund);
      if (!temple || !policy || !fund) return { error: !temple ? 'temple_not_found' : !policy ? 'fund_policy_invalid' : 'invalid_fund' };
      if (input.amountMinor < policy.donation.minAmountMinor || input.amountMinor > policy.donation.maxAmountMinor) return { error: 'amount_out_of_range' };
      const print = fingerprint({ fund: fund.id, amountMinor: input.amountMinor, mode: 'upi', reference: input.reference, donorKind: input.donorKind, name: input.name ?? '', phone: input.phone ?? '', address: '' });
      try {
        return await store.transact(async tx => {
          await activeIn(tx, temple.id);
          const now = tx.now(), at = now.toISOString();
          const [existing] = await tx.find('donations', { institution: temple.id, requestKey: input.requestKey });
          if (existing) {
            if (existing.fingerprint !== print) throw new FundRefusal('request_key_reused', 409);
            return { receipt: existing, replayed: true };
          }
          const series = 'DON-' + istDay(now).slice(0, 4);
          const seq = await nextReceiptNumber(tx, temple.id, series);
          const id = randomUUID();
          const donorId = input.donorKind === 'named' ? randomUUID() : undefined;
          const receipt: DonationReceipt = {
            id, institution: temple.id, jurisdiction: temple.jurisdiction, registryCode: temple.registryCode, templeName: temple.name, series, seq,
            number: `${temple.registryCode}/${series}/${String(seq).padStart(6, '0')}`, requestKey: input.requestKey, fingerprint: print, verifyRef: newVerifyRef(), fund: { ...fund }, amountMinor: input.amountMinor,
            currency: 'INR', mode: 'upi', paymentReference: input.reference, paymentSource: input.source ?? 'simulated', donorKind: input.donorKind,
            donorDisplay: input.donorKind === 'named' && input.name ? maskName(input.name) : 'Anonymous', ...(donorId ? { donorId } : {}),
            counter: 'online', cashier: input.by, shift: 'online', businessDay: istDay(now), issuedAt: at, admission: 'none', status: 'issued',
            policy: { version: policy.version, source: policy.source }, ...(input.synthetic ? { synthetic: true } : {}),
          };
          if (await tx.insert('donations', receipt) === 'duplicate') throw new Retry();
          if (donorId) {
            const detail: DonorDetail = { id: donorId, institution: temple.id, receiptId: id, name: input.name!, ...(input.phone ? { phone: input.phone } : {}), createdAt: at, ...(input.synthetic ? { synthetic: true } : {}) };
            if (await tx.insert('donors', detail) === 'duplicate') throw new Retry();
          }
          await post(tx, postings.donationIssue(policy, receipt, { institution: temple.id, jurisdiction: temple.jurisdiction, postedAt: at, postedBy: input.by, businessDay: receipt.businessDay, synthetic: receipt.synthetic }));
          await tx.append(evidence(receipt));
          return { receipt, replayed: false };
        });
      } catch (error) {
        if (error instanceof FundRefusal) return { error: error.reason };
        if (error instanceof Retry) return { error: 'concurrent_change_retry' };
        throw error;
      }
    },

    // ---- Public receipt verification (anonymous). The reference printed on the receipt is 144 random bits; nothing sequential can be searched. The answer
    // is the temple, the receipt number, the issue date and a status; never a donor, an amount, a payment detail or a download. Rate limited per caller. ----
    async verifyPublic(ref: string, address: string) {
      const at = core.clock(), correlation = randomUUID();
      const sys = (outcome: 'allowed' | 'denied', reason: string | undefined, receipt?: DonationReceipt) => ({ actor: 'public', actorType: 'anonymous' as const, action: 'funds.receipt.verify', outcome,
        ...(reason ? { reason } : {}), ...(receipt ? { institution: receipt.institution, jurisdiction: receipt.jurisdiction, record: receipt.id } : {}), correlation, policyVersion, at,
        detail: { channel: 'public-web', referenceDigest: createHash('sha256').update(ref.slice(0, 64)).digest('hex').slice(0, 16) } });
      const now = at.getTime(), who = createHash('sha256').update(address || 'unknown').digest('hex').slice(0, 16);
      const recent = (verifyCalls.get(who) ?? []).filter(t => now - t < 60_000);
      if (recent.length >= 20) { verifyCalls.set(who, recent); await store.record(sys('denied', 'rate_limited')); return { limited: true as const }; }
      recent.push(now); verifyCalls.set(who, recent);
      if (verifyCalls.size > 20000) for (const [k, v] of verifyCalls) if (!v.some(t => now - t < 60_000)) verifyCalls.delete(k);
      const r = verifyRefPattern.test(ref) ? (await store.find('donations', { verifyRef: ref }, 1))[0] : undefined;
      await store.record(sys(r ? 'allowed' : 'denied', r ? undefined : 'not_verified', r));
      if (!r) return { valid: false as const };
      const place = await options.registry.temple(r.institution);
      return { valid: true as const, temple: r.templeName, district: place?.jurisdiction ?? '', number: r.number, issuedOn: r.issuedAt.slice(0, 10),
        status: r.status === 'issued' ? (r.returnedMinor ? (r.returnedMinor >= r.amountMinor ? 'reversed' as const : 'adjusted' as const) : 'valid' as const) : r.replacedBy ? 'superseded' as const : 'voided' as const, replaces: !!r.replaces, synthetic: !!r.synthetic };
    },

    // Receipt as staff of its temple see it (donor masked). Missing and other-temple receipts are refused alike (404-equivalent 403).
    async receipt(session: string, id: string) {
      const op = await operation(session, 'funds.donation.read');
      const receipt = uuidPattern.test(id) ? await store.get('donations', id) : null;
      await require(op, readPermissions, receipt ? { id: receipt.institution, jurisdiction: receipt.jurisdiction } : null, id, readAs(op));
      const remittance = receipt!.remittanceId ? await store.get('remittances', receipt!.remittanceId) : null;
      return { receipt: receipt!, remittance, canRevealDonor: can(op, 'donation.receipt.issue', { id: receipt!.institution, jurisdiction: receipt!.jurisdiction }) || can(op, 'finance.reconcile', { id: receipt!.institution, jurisdiction: receipt!.jurisdiction }) };
    },

    // Donor details: only counter staff and finance users of the temple, only with a stated purpose; every read and refusal is evidenced.
    async donorDetail(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.donor.read');
      const receipt = typeof body.receipt === 'string' && uuidPattern.test(body.receipt) ? await store.get('donations', body.receipt) : null;
      const place: Place | null = receipt ? { id: receipt.institution, jurisdiction: receipt.jurisdiction } : null;
      await require(op, ['donation.receipt.issue', 'finance.reconcile'], place, receipt?.id);
      const purpose = typeof body.purpose === 'string' && (donorPurposes as readonly string[]).includes(body.purpose) ? body.purpose as DonorPurpose : null;
      if (!purpose) return refuse(op, 'donor_purpose_required', 403, place!, receipt!.id);
      // A print counts itself (atomically): the first is the original, every later one is a DUPLICATE copy. Printing again never changes the money.
      let copy = 0;
      if (purpose === 'receipt_print') {
        for (let attempt = 0; attempt < 5 && !copy; attempt++) {
          const cur = (await store.get('donations', receipt!.id))!;
          const next = (cur.printCount ?? 0) + 1;
          if (await store.transact(tx => tx.update('donations', cur.id, { printCount: cur.printCount ?? null }, { printCount: next }))) copy = next;
        }
        if (!copy) return refuse(op, 'concurrent_change_retry', 409, place!, receipt!.id);
      }
      const printed = copy ? { copy, duplicate: copy > 1 } : {};
      if (receipt!.donorKind === 'anonymous' || !receipt!.donorId) {
        await store.record(event(op, 'allowed', place!, receipt!.id, { purpose, number: receipt!.number, donorKind: 'anonymous', ...printed }));
        return { receipt: receipt!, donor: null, purpose, copy };
      }
      const donor = await store.get('donors', receipt!.donorId);
      await store.record(event(op, 'allowed', place!, receipt!.id, { purpose, number: receipt!.number, donorKind: 'named', fieldsReturned: ['name', ...(donor?.phone ? ['phone'] : []), ...(donor?.address ? ['address'] : [])], ...printed }));
      return { receipt: receipt!, donor, purpose, copy };
    },

    // Counter view: this temple's receipts for an IST day (donors masked), totals by fund and mode.
    async counterView(session: string, day?: string | null) {
      const op = await operation(session, 'funds.donation.list');
      const { temple, place } = await ownTemple(op, readPermissions, true);
      const policy = await policyOrRefuse(op, place);
      const businessDay = day && dayPattern.test(day) ? day : istDay(op.at);
      const all = await store.find('donations', { institution: temple.id, businessDay }, 1000);
      // Voided receipts stay listed (marked) but never count: their replacement, if any, carries the amount.
      const receipts = all.filter(r => r.status !== 'voided');
      const module = await moduleOf(temple.id);
      const by = (key: (r: DonationReceipt) => string) => [...receipts.reduce((m, r) => m.set(key(r), (m.get(key(r)) ?? 0) + r.amountMinor), new Map<string, number>())].sort();
      return { temple, businessDay, receipts: all.sort((a, b) => b.seq - a.seq), byFund: by(r => r.fund.name), byMode: by(r => r.mode), total: receipts.reduce((s, r) => s + r.amountMinor, 0), counted: receipts.length,
        canIssue: can(op, 'donation.receipt.issue', place) && !!op.actor.assignment?.station, station: op.actor.assignment?.station, policy, module, personId: op.actor.personId,
        role: op.actor.assignment?.role ?? '', canCorrect: policy.corrections.requestPermissions.some(p => can(op, p, place)) };
    },

    // ---- Reconciliation against a remittance or settlement reference. ----
    async recordRemittance(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.remittance.record');
      const { temple, place } = await ownTemple(op, ['finance.reconcile']);
      const policy = await policyOrRefuse(op, place);
      const reference = typeof body.reference === 'string' && refPattern.test(body.reference.trim()) ? body.reference.trim() : null;
      const kind = body.kind === 'bank_deposit' || body.kind === 'settlement' ? body.kind : null;
      const depositedOn = typeof body.depositedOn === 'string' && dayPattern.test(body.depositedOn) ? body.depositedOn : null;
      const amountMinor = toPaise(body.amount);
      const ids = Array.isArray(body.receipts) ? [...new Set(body.receipts.filter((x): x is string => typeof x === 'string' && uuidPattern.test(x)))] : [];
      const invalid = !reference ? 'remittance_reference_required' : !kind ? 'invalid_remittance_kind' : !depositedOn || depositedOn > istDay(op.at) ? 'invalid_deposit_date'
        : amountMinor === null ? 'invalid_amount' : ids.length === 0 || ids.length > 500 || (Array.isArray(body.receipts) && ids.length !== body.receipts.length) ? 'receipts_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      return guarded(op, place, temple.id, async tx => {
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const receipts: DonationReceipt[] = [];
        for (const id of ids) {
          const r = await tx.get('donations', id);
          if (!r || r.institution !== temple.id) throw new FundRefusal('receipt_not_found', 404);
          if (r.status === 'voided') throw new FundRefusal('receipt_voided', 409, { number: r.number });
          if (r.remittanceId) throw new FundRefusal('receipt_already_remitted', 409, { number: r.number });
          if (!(kind === 'bank_deposit' ? depositModes : settlementModes).includes(r.mode)) throw new FundRefusal('mode_not_in_remittance_kind', 409, { number: r.number, mode: r.mode, kind: kind! });
          receipts.push(r);
        }
        const total = receipts.reduce((s, r) => s + r.amountMinor, 0);
        const variance = amountMinor! - total;
        const status = variance === 0 ? 'matched' as const : 'variance_review' as const;
        const remittance: Remittance = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, reference: reference!, kind: kind!, depositedOn: depositedOn!,
          amountMinor: amountMinor!, receiptIds: ids, receiptsTotalMinor: total, varianceMinor: variance, status, active: true, createdBy: op.actor.personId, createdAt: at,
          policy: { version: policy.version, source: policy.source }, ...(op.actor.synthetic ? { synthetic: true } : {}) };
        if (await tx.insert('remittances', remittance) === 'duplicate') throw new FundRefusal('remittance_reference_used', 409);
        const claimed = await tx.updateMany('donations', ids, { remittanceId: null, institution: temple.id }, { remittanceId: remittance.id, ...(status === 'matched' ? { reconciledAt: at } : {}) });
        if (claimed !== ids.length) throw new Retry();   // another remittance claimed a receipt meanwhile: re-read and refuse
        await post(tx, postings.remittanceRecord(policy, remittance, receipts, { institution: temple.id, jurisdiction: temple.jurisdiction, postedAt: at, postedBy: op.actor.personId,
          businessDay: istDay(tx.now()), synthetic: remittance.synthetic }));
        await tx.append(event(op, 'allowed', place, remittance.id, { reference: redactText(reference!), kind: kind!, depositedOn: depositedOn!, amountMinor: amountMinor!, receiptsTotalMinor: total,
          varianceMinor: variance, status, receiptCount: ids.length, receiptNumbers: receipts.slice(0, 50).map(r => r.number), fundPolicy: policy.version }));
        return remittance;
      });
    },
    async reviewRemittance(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.remittance.review');
      const remittance = typeof body.remittance === 'string' && uuidPattern.test(body.remittance) ? await store.get('remittances', body.remittance) : null;
      const place: Place | null = remittance ? { id: remittance.institution, jurisdiction: remittance.jurisdiction } : null;
      const policy = place ? await policyOrRefuse(op, place) : null;
      const permission = policy?.remittance.reviewerPermission ?? 'adjustment.approve';
      const extra = { initiatorPersonId: remittance?.createdBy, amountMinor: Math.abs(remittance?.varianceMinor ?? 0) };
      if (remittance && remittance.createdBy === op.actor.personId && can(op, permission, place!, { ...extra, initiatorPersonId: remittance.createdBy + ':other' })) {
        return refuse(op, 'self_review_refused', 403, place!, remittance.id);
      }
      await require(op, [permission], place, remittance?.id, extra);
      const authority = decide(op, permission, place!, extra);
      const decision: 'accept' | 'reject' | null = body.decision === 'accept' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 300);
      if (!decision || !reason) return refuse(op, 'reason_required', 400, place!, remittance!.id);
      return guarded(op, place!, remittance!.id, async tx => {
        await activeIn(tx, remittance!.institution);
        const at = tx.now().toISOString();
        const review = { by: op.actor.personId, at, decision, reason, authorityReference: authority?.authorityReference ?? '' };
        if (!await tx.update('remittances', remittance!.id, { status: 'variance_review', source: null }, { status: decision === 'accept' ? 'variance_accepted' : 'rejected', review }, decision === 'reject' ? ['active'] : [])) {
          throw new FundRefusal('remittance_not_in_review', 409);
        }
        const changed = decision === 'accept'
          ? await tx.updateMany('donations', remittance!.receiptIds, { remittanceId: remittance!.id }, { reconciledAt: at })
          : await tx.updateMany('donations', remittance!.receiptIds, { remittanceId: remittance!.id }, {}, ['remittanceId', 'reconciledAt']);
        if (changed !== remittance!.receiptIds.length) throw new Error('remittance_receipt_invariant');
        const ledgerBase = { institution: remittance!.institution, jurisdiction: remittance!.jurisdiction, postedAt: at, postedBy: op.actor.personId, businessDay: istDay(tx.now()), synthetic: remittance!.synthetic };
        if (decision === 'accept') await post(tx, postings.varianceAccept(policy!, `remittance:${remittance!.id}:accept`, remittance!.varianceMinor, { remittance: remittance!.id, reference: remittance!.reference },
          `Variance accepted on ${remittance!.reference}`, ledgerBase));
        else await reverse(tx, remittance!.institution, `remittance:${remittance!.id}:record`, { ...ledgerBase, sourceKey: `remittance:${remittance!.id}:reject`, kind: 'donation.remittance.reversal',
          refs: { remittance: remittance!.id, reference: remittance!.reference }, memo: `Remittance ${remittance!.reference} rejected (reversal)` }, policy!);
        await tx.append({ ...event(op, 'allowed', place!, remittance!.id, { decision, varianceMinor: remittance!.varianceMinor, preparedBy: remittance!.createdBy, reason: redactText(reason, 300),
          authorityReference: redactText(review.authorityReference), receiptCount: remittance!.receiptIds.length }), action: 'funds.remittance.' + decision });
        return { ...remittance!, status: decision === 'accept' ? 'variance_accepted' as const : 'rejected' as const, review };
      });
    },

    async remittanceView(session: string, id: string) {
      const op = await operation(session, 'funds.remittance.read');
      const remittance = uuidPattern.test(id) ? await store.get('remittances', id) : null;
      const place: Place | null = remittance && !remittance.source ? { id: remittance.institution, jurisdiction: remittance.jurisdiction } : null;
      await require(op, ['finance.reconcile', 'adjustment.approve'], place, id, readAs(op));
      const receipts = (await Promise.all(remittance!.receiptIds.map(r => store.get('donations', r)))).filter((r): r is DonationReceipt => !!r);
      const extra = { initiatorPersonId: remittance!.createdBy, amountMinor: Math.abs(remittance!.varianceMinor) };
      return { remittance: remittance!, receipts, canReview: can(op, 'adjustment.approve', place!, extra) || (remittance!.createdBy === op.actor.personId && can(op, 'adjustment.approve', place!, { ...extra, initiatorPersonId: 'x' })), personId: op.actor.personId };
    },
    // Temple reconciliation statement (finance users and variance reviewers): receipts by day, counter, shift, cashier, fund and mode;
    // unremitted receipts; remittances and variances. Hundi totals are added by the caller as a separate section (anonymous box money).
    async reconciliation(session: string, query: { from?: string | null; to?: string | null }) {
      const op = await operation(session, 'funds.reconcile.read');
      const { temple, place } = await ownTemple(op, ['finance.reconcile', 'adjustment.approve'], true);
      const today = istDay(op.at);
      const from = query.from && dayPattern.test(query.from) ? query.from : today;
      const to = query.to && dayPattern.test(query.to) && query.to >= from ? query.to : from;
      const [receipts, remittances, unremitted] = await Promise.all([
        store.find('donations', { institution: temple.id, businessDay: { $gte: from, $lte: to }, status: 'issued' }, 5000),
        store.find('remittances', { institution: temple.id, source: null }, 1000),
        store.find('donations', { institution: temple.id, remittanceId: null, status: 'issued' }, 5000),
      ]);
      const group = (key: (r: DonationReceipt) => string) => [...receipts.reduce((m, r) => { const k = key(r); const g = m.get(k) ?? { key: k, count: 0, amountMinor: 0, reconciledMinor: 0 };
        g.count++; g.amountMinor += r.amountMinor; if (r.reconciledAt) g.reconciledMinor += r.amountMinor; return m.set(k, g); }, new Map<string, { key: string; count: number; amountMinor: number; reconciledMinor: number }>()).values()]
        .sort((a, b) => a.key.localeCompare(b.key));
      const total = receipts.reduce((s, r) => s + r.amountMinor, 0);
      const reconciled = receipts.filter(r => r.reconciledAt).reduce((s, r) => s + r.amountMinor, 0);
      const inReview = receipts.filter(r => r.remittanceId && !r.reconciledAt).reduce((s, r) => s + r.amountMinor, 0);
      const open = receipts.filter(r => !r.remittanceId).reduce((s, r) => s + r.amountMinor, 0);
      const report = { temple, from, to, total, reconciled, inReview, open, balanced: total === reconciled + inReview + open,
        byDayCounterShift: group(r => `${r.businessDay}|${r.counter}|${r.shift}`), byCashier: group(r => r.cashier), byFund: group(r => r.fund.name), byMode: group(r => r.mode),
        unremitted: unremitted.sort((a, b) => a.seq - b.seq), remittances: remittances.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        canRecord: can(op, 'finance.reconcile', place), canReview: can(op, 'adjustment.approve', place, readAs(op)), personId: op.actor.personId, module: await moduleOf(temple.id) };
      await store.record(event(op, 'allowed', place, temple.id, { from, to, total, reconciled, inReview, open, balanced: report.balanced }));
      return report;
    },

    // ---- Ministry oversight: per-temple aggregates in the assignment's state/jurisdiction scope. No donor details, no receipt rows. ----
    async ministryView(session: string, hundi: (institution: string) => Promise<HundiOpening[]>) {
      const op = await operation(session, 'funds.oversight.read');
      const scope = ministryScopeOf(op);
      if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
      const temples = (await options.registry.list(scope)).filter(t => inScope(scope, t));
      const rows = await Promise.all(temples.map(async t => {
        const [receipts, remittances, openings, module, changes] = await Promise.all([store.find('donations', { institution: t.id, status: 'issued' }, 20000), store.find('remittances', { institution: t.id, source: null }, 2000),
          hundi(t.id), moduleOf(t.id), store.find('changes', { templeId: t.id, status: 'pending' }, 5)]);
        const sum = (list: { amountMinor: number }[]) => list.reduce((s, x) => s + x.amountMinor, 0);
        return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, module, pendingChange: changes[0] ?? null,
          donations: { count: receipts.length, totalMinor: sum(receipts), designatedMinor: sum(receipts.filter(r => r.fund.kind === 'designated')),
            reconciledMinor: sum(receipts.filter(r => r.reconciledAt)), unremittedMinor: sum(receipts.filter(r => !r.remittanceId)) },
          remittancesInReview: remittances.filter(r => r.status === 'variance_review').length,
          hundi: { openings: openings.length, countedMinor: openings.reduce((s, o) => s + (o.count ? effectiveTotal(o) : 0), 0),
            remittedMinor: openings.reduce((s, o) => s + (o.remittance?.amountMinor ?? 0), 0), awaitingWitness: openings.filter(o => o.status === 'awaiting_witness').length,
            openExceptions: openings.reduce((n, o) => n + o.exceptions.filter(e => e.status === 'open').length, 0),
            variances: openings.filter(o => o.remittance && o.remittance.varianceMinor !== 0).length } };
      }));
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      const a = op.actor.assignment!;
      return { scope, rows, canPropose: grantedPermissions(a).includes('registry.propose'), canDecide: grantedPermissions(a).includes('registry.approve'), sole: soleOfficerActor(op.actor), personId: op.actor.personId,
        pendingConfirmation, pendingExternal };
    },
  };
}

// Funds lineage for an auditor: every event (allowed and refused) of one donation receipt or hundi opening, by its number, from the evidence
// chain alone, including the remittance or settlement it was reconciled against and the reviews of variances and exceptions.
export function traceFund(events: EvidenceEvent[], ref: string) {
  const wanted = ref.trim();
  if (!wanted) return null;
  const roots = events.filter(e => e.detail?.number === wanted || e.detail?.openingNumber === wanted);
  if (!roots.length) return null;
  const ids = new Set(roots.map(e => e.record).filter((x): x is string => !!x));
  for (const e of events) if (Array.isArray(e.detail?.receiptNumbers) && (e.detail!.receiptNumbers as string[]).includes(wanted) && e.record) ids.add(e.record);
  const trail = events.filter(e => (e.record && ids.has(e.record)) || (typeof e.detail?.openingId === 'string' && ids.has(e.detail.openingId))).sort((a, b) => a.seq - b.seq);
  return { ref: wanted, kind: roots[0].action.startsWith('hundi.') ? 'hundi' as const : 'donation' as const, events: trail };
}
export { AccessError };

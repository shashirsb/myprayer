// Contractor crews, invoices and simulated payouts for cleanliness and sanitation (module 12, SN-13 and SN-14).
//   engagement (drafted by the executive officer, decided by a different approver with an authority instrument)
//     ─► crew members (works-contractor assignments bound to the engagement code) are assigned rounds and log completion
//     ─► an independent inspector verifies (the round closes) ─► the accountant records an invoice that must match rate × verified rounds
//     ─► a different finance approver approves (authority instrument with an amount limit) ─► the accountant releases the payout
//     ─► the simulated provider is called idempotently by invoice (transient failures retry with backoff, a lost response replays, a permanent
//        failure stops and notifies) ─► reconciliation: verified = invoiced = approved = paid, and the provider ledger equals the paid invoices.
// No live financial rail exists here: the payout seam is a local simulator (src/sanitation-simulators.ts) and references are synthetic.
import { randomUUID } from 'node:crypto';
import { Refusal, Retry, dayPattern, hospitalityCore, keyPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import type { HospitalityStore, HospitalityTx, PayoutAttempt, SanitationContract, SanitationInvoice, SanitationRound } from './hospitality-store.ts';
import { entry, fingerprint, intIn, upperCode } from './sanitation-ops-util.ts';
import { eoAutoNote, isEoRequester, sanitationPolicy } from './sanitation-policy.ts';
import type { makeSanitation } from './sanitation.ts';
import type { ProcurementCtx } from './procurement.ts';

type Ctx = ReturnType<typeof makeSanitation>['ctx'];
const P = sanitationPolicy.permissions;
const configure = 'slot.configure';
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86_400_000);
const istDayOf = (iso: string) => new Date(Date.parse(iso) + 19_800_000).toISOString().slice(0, 10);

// Reconciliation of one temple's contractor work: pure, so tests and the Mongo check can use it on stored records.
export function reconcileContracts(contracts: SanitationContract[], invoices: SanitationInvoice[], rounds: SanitationRound[], ledger?: Map<string, { amountMinor: number; reference: string }>) {
  const crewRounds = rounds.filter(r => r.engagement);
  const byContract = contracts.map(c => {
    const mine = crewRounds.filter(r => r.engagement!.contractId === c.id);
    const verified = mine.filter(r => r.status === 'closed');
    const inv = invoices.filter(i => i.contractId === c.id);
    const sum = (list: SanitationInvoice[]) => list.reduce((n, i) => n + i.amountMinor, 0);
    return { contract: c.number, code: c.code, vendor: c.vendorName, rounds: mine.length, verifiedRounds: verified.length,
      verifiedMinor: verified.reduce((n, r) => n + r.engagement!.rateMinor, 0), invoicedMinor: sum(inv.filter(i => i.status !== 'rejected')),
      approvedMinor: sum(inv.filter(i => ['approved', 'paid', 'payout_failed'].includes(i.status))), paidMinor: sum(inv.filter(i => i.status === 'paid')) };
  });
  const claimed = new Map<string, number>();
  for (const i of invoices) if (i.status !== 'rejected') for (const id of i.roundIds) claimed.set(id, (claimed.get(id) ?? 0) + 1);
  const paid = invoices.filter(i => i.status === 'paid');
  const checks = {
    noRoundOnTwoInvoices: [...claimed.values()].every(n => n === 1),
    invoicedRoundsClosed: invoices.filter(i => i.status !== 'rejected').every(i => i.roundIds.every(id => rounds.find(r => r.id === id)?.status === 'closed')),
    invoiceMatchesRounds: invoices.every(i => i.amountMinor === i.lines.reduce((n, l) => n + l.amountMinor, 0) || i.amountMinor === i.expectedMinor),
    paidHaveReference: paid.every(i => !!i.payout?.reference),
    ...(ledger ? { providerLedgerEqualsPaid: [...ledger.values()].reduce((n, p) => n + p.amountMinor, 0) === paid.reduce((n, i) => n + i.amountMinor, 0) && paid.every(i => ledger.get(i.id)?.reference === i.payout?.reference) } : {}),
  };
  return { contracts: byContract, totals: { verifiedMinor: byContract.reduce((n, c) => n + c.verifiedMinor, 0), invoicedMinor: byContract.reduce((n, c) => n + c.invoicedMinor, 0),
    approvedMinor: byContract.reduce((n, c) => n + c.approvedMinor, 0), paidMinor: byContract.reduce((n, c) => n + c.paidMinor, 0) }, checks, ok: Object.values(checks).every(Boolean) };
}

export function makeSanitationContracts(store: HospitalityStore, access: FundAccess, options: HospitalityOptions & { payout?: import('./sanitation-simulators.ts').PayoutSeam }, ctx: Ctx, pctx?: ProcurementCtx) {
  // Pre-GCP batch 4 (M12-02): when the temple's procurement module is active, an engagement needs the contractor's approved onboarding (PX-13), and
  // invoice approval and payment post to the procurement journal with the synthetic GST input split (PX-7, PX-8). Otherwise unchanged (Module 12).
  const procurementLink = async (tx: HospitalityTx, institution: string) => pctx && await pctx.linked(tx, institution) ? (await pctx.settingsOf(await ctx.templeOf(institution))).settings : null;
  const gstSplit = (gross: number, percent: number) => { const net = Math.round(gross * 100 / (100 + percent)); return { net, tax: gross - net }; };
  const core = ctx.core;
  const { operation, event, refuse, guarded, decide, placeOf, synthetic, activeIn } = core;

  const numberOf = async (tx: HospitalityTx, institution: string, series: 'CTR' | 'INV') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'SANITATION-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  const finance = (op: Operation, place: { id: string; jurisdiction?: string }) => [P.invoiceRecord, P.paymentApprove, P.paymentRelease].some(p => ctx.can(op, p, place, core.readAs(op)));

  // ---- 1. Engagements (SN-13). ----
  async function draft(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.contract.draft');
    const { temple, place } = await core.ownTemple(op, [configure]);
    const s = (await ctx.gate(op, temple, place)).settings;
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    const code = upperCode(body.code), vendorName = text(body.vendorName, 3, 80), reason = text(body.reason, 5, 250);
    const vendorRef = typeof body.vendorRef === 'string' && /^[A-Za-z0-9][A-Za-z0-9._/-]{2,39}$/.test(body.vendorRef.trim()) ? body.vendorRef.trim() : null;
    const rate = intIn(body.ratePerRoundMinor, 100, s.maxRatePerRoundMinor);
    const from = validDay(body.validFrom) ? body.validFrom : null, to = validDay(body.validTo) ? body.validTo : null;
    const areaIds = Array.isArray(body.areas) ? [...new Set(body.areas.filter((x): x is string => typeof x === 'string' && uuidPattern.test(x)))].sort() : [];
    const invalid = !s.crewsEnabled ? 'crews_not_enabled' : !requestKey ? 'request_key_required' : !code ? 'invalid_engagement_code' : !vendorName ? 'vendor_required' : !vendorRef ? 'vendor_ref_required'
      : rate === null ? 'invalid_rate' : !from || !to || to < from ? 'invalid_period' : dayDiff(from, to) + 1 > s.maxContractDays ? 'engagement_too_long' : !areaIds.length ? 'area_required' : !reason ? 'reason_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
    const areas = await Promise.all(areaIds.map(id => store.get('sanitationAreas', id)));
    if (areas.some(a => !a || a.institution !== temple.id || a.status !== 'active')) return refuse(op, 'area_not_found', 404, place, temple.id);
    const areaCodes = areas.map(a => a!.code);
    const print = fingerprint({ code, vendorName, vendorRef, areaIds, rate, from, to });
    return guarded(op, place, requestKey!, async tx => {
      await activeIn(tx, temple.id, 'sanitation');
      const [existing] = await tx.find('sanitationContracts', { institution: temple.id, requestKey });
      if (existing) {
        if (existing.fingerprint !== print || existing.draftedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { contract: existing.number });
        await tx.append(event(op, 'allowed', place, existing.id, { contract: existing.id, contractNumber: existing.number, replayed: true }));
        return { contract: existing, replayed: true };
      }
      const at = op.at.toISOString();
      const { seq, number } = await numberOf(tx, temple.id, 'CTR');
      // The Executive Officer's own engagement is approved at once and marked (Shashi, 2026-12-20); a contractor still to be onboarded blocks it as it would block a decision.
      const byEo = s.contractApproval && isEoRequester(op);
      if (byEo) { const px = await procurementLink(tx, temple.id); if (px?.sanitationOnboardingRequired && !(await tx.find('procOnboarding', { institution: temple.id, vendorRef })).some(o => o.status === 'approved')) throw new Refusal('contractor_onboarding_required', 409, { vendorRef: vendorRef! }); }
      const autoActive = !s.contractApproval || byEo;
      const contract: SanitationContract = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, code: code!, number, seq, requestKey: requestKey!, fingerprint: print,
        vendorName: vendorName!, vendorRef: vendorRef!, areaIds, areaCodes, ratePerRoundMinor: rate!, validFrom: from!, validTo: to!, status: autoActive ? 'active' : 'pending', ...(autoActive ? {} : { open: true as const }),
        version: 1, draftedBy: op.actor.personId, draftedRole: op.actor.assignment!.role, draftedAt: at, reason: reason!, history: [entry(op.actor.personId, at, 'drafted', { rate: rate! }), ...(byEo ? [entry(op.actor.personId, at, 'approved', { auto: true })] : [])],
        ...(byEo ? { decision: { by: op.actor.personId, role: op.actor.assignment!.role, at, outcome: 'approved' as const, note: eoAutoNote, auto: true as const } } : {}), ...synthetic(op) };
      if (await tx.insert('sanitationContracts', contract) === 'duplicate') throw new Refusal('engagement_code_taken', 409, { code: code! });
      await tx.append(event(op, 'allowed', place, contract.id, { contract: contract.id, contractNumber: number, engagement: code!, vendorRef: vendorRef!, rateMinor: rate!, areas: areaCodes.join(','), validFrom: from!, validTo: to!,
        approval: byEo ? 'auto_eo' : autoActive ? 'not_required' : 'pending' }, 'sanitation.contract.draft'));
      if (!autoActive) await ctx.notify(tx, s, contract, 'invoice_recorded', await ctx.holdersOf(temple, op.at, [P.approveChecklist]), contract.id + ':draft', { subject: { id: contract.id, number }, title: `Engagement ${number} awaits a decision`,
        body: `${vendorName} proposed for ${areaCodes.join(', ')} at ${(rate! / 100).toFixed(2)} per verified round, ${from} to ${to}.` });
      return { contract, replayed: false };
    });
  }
  async function decideContract(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.contract.decide');
    const doc = typeof body.contract === 'string' && uuidPattern.test(body.contract) ? await store.get('sanitationContracts', body.contract) : null;
    const place = doc ? placeOf(doc) : null;
    const extra = { initiatorPersonId: doc?.draftedBy, amountMinor: 0 };
    if (doc && doc.draftedBy === op.actor.personId && ctx.can(op, P.approveChecklist, place!, { ...extra, initiatorPersonId: doc.draftedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, doc.id);
    await ctx.require(op, [P.approveChecklist], place, typeof body.contract === 'string' ? body.contract.slice(0, 64) : undefined, extra);
    const c = doc!, authority = decide(op, P.approveChecklist, place!, extra);
    await ctx.gate(op, await ctx.templeOf(c.institution), place!);
    const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null;
    const note = text(body.note, 5, 300);
    if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place!, c.id);
    return guarded(op, place!, c.id, async tx => {
      await activeIn(tx, c.institution, 'sanitation', ['suspended']);
      const at = op.at.toISOString();
      const px = outcome === 'approved' ? await procurementLink(tx, c.institution) : null;
      if (px?.sanitationOnboardingRequired && !(await tx.find('procOnboarding', { institution: c.institution, vendorRef: c.vendorRef })).some(o => o.status === 'approved'))
        throw new Refusal('contractor_onboarding_required', 409, { vendorRef: c.vendorRef });
      const decision = { by: op.actor.personId, role: op.actor.assignment!.role, at, outcome, note: note!, authorityReference: authority?.authorityReference ?? '' };
      const status = outcome === 'approved' ? 'active' as const : 'rejected' as const;
      if (!await tx.update('sanitationContracts', c.id, { status: 'pending', version: c.version }, { status, decision, version: c.version + 1, history: [...c.history, entry(op.actor.personId, at, outcome, {})] }, ['open'])) throw new Refusal('contract_already_decided', 409);
      await tx.append({ ...event(op, 'allowed', place!, c.id, { contract: c.id, contractNumber: c.number, decision: outcome, draftedBy: c.draftedBy, authorityReference: redactText(decision.authorityReference), note: redactText(note!) }),
        action: 'sanitation.contract.' + (outcome === 'approved' ? 'approve' : 'reject') });
      return { contract: { ...c, status, decision } };
    });
  }
  // Suspend, resume or end an engagement (executive officer). Suspending or ending cuts the crew's access at the temple at once.
  async function setStatus(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.contract.status');
    const doc = typeof body.contract === 'string' && uuidPattern.test(body.contract) ? await store.get('sanitationContracts', body.contract) : null;
    const place = doc ? placeOf(doc) : null;
    await ctx.require(op, [configure], place, typeof body.contract === 'string' ? body.contract.slice(0, 64) : undefined);
    const c = doc!;
    await ctx.gate(op, await ctx.templeOf(c.institution), place!);
    const to = body.status === 'suspended' || body.status === 'active' || body.status === 'ended' ? body.status : null;
    const reason = text(body.reason, 5, 250);
    const allowed: Record<string, string[]> = { active: ['suspended', 'ended'], suspended: ['active', 'ended'] };
    if (!to || !reason) return refuse(op, !to ? 'invalid_status' : 'reason_required', 400, place!, c.id);
    if (!allowed[c.status]?.includes(to)) return refuse(op, 'invalid_transition', 409, place!, c.id, { from: c.status, to });
    return guarded(op, place!, c.id, async tx => {
      await activeIn(tx, c.institution, 'sanitation', ['suspended']);
      const at = op.at.toISOString();
      if (!await tx.update('sanitationContracts', c.id, { version: c.version, status: c.status }, { status: to, version: c.version + 1, history: [...c.history, entry(op.actor.personId, at, to, { reason: redactText(reason!) })] })) throw new Retry();
      await tx.append(event(op, 'allowed', place!, c.id, { contract: c.id, contractNumber: c.number, from: c.status, to, reason: redactText(reason!) }, 'sanitation.contract.' + to));
      return { contract: { ...c, status: to } };
    });
  }

  // ---- 2. Invoices (SN-14). ----
  const verifiedFor = (rounds: SanitationRound[], contractId: string) => rounds.filter(r => r.engagement?.contractId === contractId && r.status === 'closed' && !r.invoiceId && !!r.closedAt);
  async function recordInvoice(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.invoice.record');
    const contract0 = typeof body.contract === 'string' && uuidPattern.test(body.contract) ? await store.get('sanitationContracts', body.contract) : null;
    const place0 = contract0 ? placeOf(contract0) : null;
    await ctx.require(op, [P.invoiceRecord], place0, typeof body.contract === 'string' ? body.contract.slice(0, 64) : undefined);
    const c = contract0!, place = place0!;
    const temple = await ctx.templeOf(c.institution);
    const s = (await ctx.gate(op, temple, place)).settings;
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    const ref = typeof body.vendorInvoiceRef === 'string' && /^[A-Za-z0-9][A-Za-z0-9._/-]{2,39}$/.test(body.vendorInvoiceRef.trim()) ? body.vendorInvoiceRef.trim() : null;
    const amount = intIn(body.amountMinor, 1, 1_000_000_000);
    const chosen = Array.isArray(body.rounds) ? [...new Set(body.rounds.filter((x): x is string => typeof x === 'string' && uuidPattern.test(x)))].sort() : null;
    const invalid = !s.crewsEnabled ? 'crews_not_enabled' : !requestKey ? 'request_key_required' : !ref ? 'invoice_ref_required' : amount === null ? 'invalid_amount' : chosen && !chosen.length ? 'rounds_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, c.id, { field: invalid });
    if (c.status !== 'active' && c.status !== 'suspended' && c.status !== 'ended') return refuse(op, 'engagement_not_active', 409, place, c.id, { status: c.status });
    const print = fingerprint({ contract: c.id, ref, amount, rounds: chosen });
    return guarded(op, place, requestKey!, async tx => {
      await activeIn(tx, c.institution, 'sanitation');
      const [seen] = await tx.find('sanitationInvoices', { institution: c.institution, requestKey });
      if (seen) {
        if (seen.fingerprint !== print || seen.recordedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { invoice: seen.number });
        await tx.append(event(op, 'allowed', place, seen.id, { invoice: seen.id, invoiceNumber: seen.number, replayed: true }));
        return { invoice: seen, replayed: true };
      }
      const [dup] = await tx.find('sanitationInvoices', { institution: c.institution, contractId: c.id, vendorInvoiceRef: ref });
      if (dup) throw new Refusal('invoice_ref_taken', 409, { invoice: dup.number });
      const all = await tx.find('sanitationRounds', { institution: c.institution, status: 'closed' });
      const open = verifiedFor(all, c.id);
      let picked = open;
      if (chosen) {
        picked = [];
        for (const id of chosen) {
          const r = all.find(x => x.id === id);
          if (!r || r.engagement?.contractId !== c.id) throw new Refusal('round_not_invoiceable', 409, { reason: 'not_under_engagement' });
          if (r.invoiceId) throw new Refusal('round_already_invoiced', 409, { round: r.number, invoice: r.invoiceNumber ?? '' });
          if (!open.includes(r)) throw new Refusal('round_not_invoiceable', 409, { round: r.number });
          picked.push(r);
        }
      }
      if (!picked.length) throw new Refusal('no_verified_rounds', 409);
      const today = istDayOf(op.at.toISOString());
      const late = picked.find(r => dayDiff(istDayOf(r.closedAt!), today) > s.invoiceWindowDays);
      if (late) throw new Refusal('invoice_window_passed', 409, { round: late.number, windowDays: s.invoiceWindowDays });
      const lines = picked.map(r => ({ roundId: r.id, roundNumber: r.number, areaCode: r.areaCode, day: r.day, verifiedAt: r.closedAt!, amountMinor: r.engagement!.rateMinor }));
      const expected = lines.reduce((n, l) => n + l.amountMinor, 0);
      if (Math.abs(amount! - expected) > s.invoiceToleranceMinor) throw new Refusal('invoice_amount_mismatch', 409, { invoiced: amount!, expected, rounds: picked.length });
      const at = op.at.toISOString();
      const { seq, number } = await numberOf(tx, c.institution, 'INV');
      const invoice: SanitationInvoice = { id: randomUUID(), institution: c.institution, jurisdiction: c.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, contractId: c.id, contractCode: c.code,
        contractNumber: c.number, vendorName: c.vendorName, vendorInvoiceRef: ref!, lines, roundIds: lines.map(l => l.roundId), amountMinor: amount!, expectedMinor: expected, currency: 'INR', status: 'matched', version: 1,
        recordedBy: op.actor.personId, recordedRole: op.actor.assignment!.role, recordedAt: at, history: [entry(op.actor.personId, at, 'recorded', { amountMinor: amount!, rounds: lines.length })], ...synthetic(op) };
      if (await tx.insert('sanitationInvoices', invoice) === 'duplicate') throw new Retry();
      for (const r of picked) if (!await tx.update('sanitationRounds', r.id, { version: r.version, status: 'closed' }, { invoiceId: invoice.id, invoiceNumber: number, version: r.version + 1 })) throw new Retry();
      await tx.append(event(op, 'allowed', place, invoice.id, { invoice: invoice.id, invoiceNumber: number, contract: c.number, vendorInvoiceRef: ref!, amountMinor: amount!, expectedMinor: expected, rounds: lines.length, match: 'exact_within_tolerance' }, 'sanitation.invoice.record'));
      await ctx.notify(tx, s, invoice, 'invoice_recorded', await ctx.holdersOf(temple, op.at, [P.paymentApprove]), invoice.id, { subject: { id: invoice.id, number }, title: `Invoice ${number} awaits approval`,
        body: `${c.vendorName}: ${lines.length} verified round(s), ${(amount! / 100).toFixed(2)} INR (matched to the engagement rate).` });
      return { invoice, replayed: false };
    });
  }
  async function decideInvoice(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.invoice.decide');
    const doc = typeof body.invoice === 'string' && uuidPattern.test(body.invoice) ? await store.get('sanitationInvoices', body.invoice) : null;
    const place = doc ? placeOf(doc) : null;
    const extra = { initiatorPersonId: doc?.recordedBy, amountMinor: doc?.amountMinor ?? 0 };
    if (doc && doc.recordedBy === op.actor.personId && ctx.can(op, P.paymentApprove, place!, { ...extra, initiatorPersonId: doc.recordedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, doc.id);
    await ctx.require(op, [P.paymentApprove], place, typeof body.invoice === 'string' ? body.invoice.slice(0, 64) : undefined, extra);
    const inv = doc!, authority = decide(op, P.paymentApprove, place!, extra);
    await ctx.gate(op, await ctx.templeOf(inv.institution), place!);
    const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null;
    const note = text(body.note, 5, 300);
    if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place!, inv.id);
    return guarded(op, place!, inv.id, async tx => {
      await activeIn(tx, inv.institution, 'sanitation', ['suspended']);
      const fresh = await tx.get('sanitationInvoices', inv.id);
      if (!fresh || fresh.status !== 'matched') throw new Refusal('invoice_already_decided', 409, { status: fresh?.status ?? 'none' });
      const at = op.at.toISOString();
      const rounds = await Promise.all(fresh.roundIds.map(id => tx.get('sanitationRounds', id)));
      if (outcome === 'approved' && rounds.some(r => !r || r.status !== 'closed' || r.invoiceId !== fresh.id)) throw new Refusal('invoice_round_changed', 409, { invoice: fresh.number });
      const decision = { by: op.actor.personId, role: op.actor.assignment!.role, at, outcome, note: note!, authorityReference: authority?.authorityReference ?? '' };
      const status = outcome === 'approved' ? 'approved' as const : 'rejected' as const;
      if (!await tx.update('sanitationInvoices', fresh.id, { version: fresh.version, status: 'matched' }, { status, decision, version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, at, outcome, {})] })) throw new Retry();
      // A rejected invoice frees its rounds for a corrected one.
      if (outcome === 'rejected') for (const r of rounds) if (r && r.invoiceId === fresh.id) await tx.update('sanitationRounds', r.id, { version: r.version }, { version: r.version + 1 }, ['invoiceId', 'invoiceNumber']);
      const px = outcome === 'approved' ? await procurementLink(tx, fresh.institution) : null;
      if (px?.postToJournal) {
        const { net, tax } = gstSplit(fresh.amountMinor, px.gstServicesPercent);
        await pctx!.post(tx, { institution: fresh.institution, jurisdiction: fresh.jurisdiction, id: fresh.id, number: fresh.number, synthetic: fresh.synthetic }, 'san-invoice|' + fresh.id, 'sanitation_invoice',
          [['sanitationServices', net, 0], ['gstInput', tax, 0], ['payables', 0, fresh.amountMinor]], op.actor.personId, tx.now(), { contract: fresh.contractNumber });
      }
      await tx.append({ ...event(op, 'allowed', place!, fresh.id, { invoice: fresh.id, invoiceNumber: fresh.number, decision: outcome, recordedBy: fresh.recordedBy, amountMinor: fresh.amountMinor,
        authorityReference: redactText(decision.authorityReference), note: redactText(note!) }), action: 'sanitation.invoice.' + (outcome === 'approved' ? 'approve' : 'reject') });
      return { invoice: { ...fresh, status, decision } };
    });
  }

  // ---- 3. Payout (SN-14): release, attempt (lease, idempotent provider call, backoff), sweep. ----
  const backoff = (s: { payoutBackoffSeconds: number }, attempts: number) => s.payoutBackoffSeconds * 2 ** Math.max(0, attempts - 1) * 1000;
  async function release(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.payout.release');
    const doc = typeof body.invoice === 'string' && uuidPattern.test(body.invoice) ? await store.get('sanitationInvoices', body.invoice) : null;
    const place = doc ? placeOf(doc) : null;
    await ctx.require(op, [P.paymentRelease], place, typeof body.invoice === 'string' ? body.invoice.slice(0, 64) : undefined);
    const inv = doc!;
    const s = (await ctx.gate(op, await ctx.templeOf(inv.institution), place!)).settings;
    if (!options.payout) return refuse(op, 'payout_not_available', 409, place!, inv.id);
    return guarded(op, place!, inv.id, async tx => {
      await activeIn(tx, inv.institution, 'sanitation', ['suspended']);
      const fresh = await tx.get('sanitationInvoices', inv.id);
      if (!fresh) throw new Refusal('invoice_not_found', 404);
      if (fresh.status === 'paid') {
        await tx.append(event(op, 'allowed', place!, fresh.id, { invoice: fresh.id, invoiceNumber: fresh.number, reference: fresh.payout?.reference ?? '', replayed: true }));
        return { invoice: fresh, replayed: true, attempt: false };
      }
      if (fresh.status !== 'approved' && fresh.status !== 'payout_failed') throw new Refusal('invoice_not_approved', 409, { status: fresh.status });
      if (fresh.payout && ['pending', 'sending'].includes(fresh.payout.state)) return { invoice: fresh, replayed: true, attempt: true };
      const at = op.at.toISOString();
      const payout = { state: 'pending' as const, attempts: 0, maxAttempts: s.payoutMaxAttempts, nextAttemptAt: at, releasedBy: op.actor.personId, releasedAt: at, log: fresh.payout?.log ?? [] };
      if (!await tx.update('sanitationInvoices', fresh.id, { version: fresh.version }, { payout, status: 'approved', version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, at, fresh.status === 'payout_failed' ? 'payout_retried' : 'released', {})] })) throw new Retry();
      await tx.append(event(op, 'allowed', place!, fresh.id, { invoice: fresh.id, invoiceNumber: fresh.number, amountMinor: fresh.amountMinor, retry: fresh.status === 'payout_failed' }, 'sanitation.payout.release'));
      return { invoice: { ...fresh, payout, status: 'approved' as const }, replayed: false, attempt: true };
    }).then(async r => {
      if (r && typeof r === 'object' && 'attempt' in r && r.attempt) { const done = await attempt(r.invoice.id, op.at); return { ...r, invoice: done ?? r.invoice }; }
      return r;
    });
  }
  // One provider call for an invoice whose payout is due: claim a lease, call (outside the transaction), record the outcome.
  async function attempt(invoiceId: string, now: Date): Promise<SanitationInvoice | null> {
    const claimed = await store.transact(async tx => {
      const inv = await tx.get('sanitationInvoices', invoiceId);
      const p = inv?.payout;
      if (!inv || !p || inv.status !== 'approved' || !['pending', 'sending'].includes(p.state)) return null;
      if (Date.parse(p.nextAttemptAt) > now.getTime() || (p.state === 'sending' && p.leaseUntil && Date.parse(p.leaseUntil) > now.getTime())) return null;
      const payout = { ...p, state: 'sending' as const, attempts: p.attempts + 1, leaseUntil: new Date(now.getTime() + 60_000).toISOString() };
      if (!await tx.update('sanitationInvoices', inv.id, { version: inv.version }, { payout, version: inv.version + 1 })) return null;
      return { ...inv, payout, version: inv.version + 1 };
    });
    if (!claimed) return null;
    let outcome: { ok: true; reference: string } | { ok: false; permanent: boolean; error: string; lost: boolean };
    try {
      const r = await options.payout!.pay({ key: claimed.id, amountMinor: claimed.amountMinor, currency: 'INR', payee: `${claimed.vendorName} (${claimed.contractNumber})`, narration: `Sanitation ${claimed.number}` });
      outcome = { ok: true, reference: r.reference };
    } catch (e) {
      const err = e as Error & { permanent?: boolean };
      outcome = { ok: false, permanent: err.permanent === true, error: String(err.message).slice(0, 80), lost: err.message === 'payout_no_response' };
    }
    return store.transact(async tx => {
      const inv = await tx.get('sanitationInvoices', claimed.id);
      if (!inv?.payout || inv.version !== claimed.version) return inv;
      const at = tx.now().toISOString();
      const n = inv.payout.attempts;
      const log: PayoutAttempt[] = [...inv.payout.log, outcome.ok ? { n, at, outcome: 'paid', reference: outcome.reference } : { n, at, outcome: outcome.lost ? 'lost' : 'failed', ...(outcome.permanent ? { permanent: true } : {}), error: outcome.error }];
      const place = placeOf(inv);
      const temple = await ctx.templeOf(inv.institution);
      let set: Partial<SanitationInvoice>;
      if (outcome.ok) {
        set = { status: 'paid', payout: { ...inv.payout, state: 'paid', reference: outcome.reference, paidAt: at, log, leaseUntil: undefined }, version: inv.version + 1, history: [...inv.history, entry('system', at, 'paid', { reference: outcome.reference })] };
      } else if (outcome.permanent || n >= inv.payout.maxAttempts) {
        set = { status: 'payout_failed', payout: { ...inv.payout, state: 'failed', lastError: outcome.error, log, leaseUntil: undefined }, version: inv.version + 1, history: [...inv.history, entry('system', at, 'payout_failed', { error: outcome.error })] };
      } else {
        const s = (await ctx.settingsOf(temple)).settings;
        set = { payout: { ...inv.payout, state: 'pending', nextAttemptAt: new Date(Date.parse(at) + backoff(s, n)).toISOString(), lastError: outcome.error, log, leaseUntil: undefined }, version: inv.version + 1 };
      }
      if (!await tx.update('sanitationInvoices', inv.id, { version: inv.version }, set)) throw new Retry();
      if (outcome.ok && (await procurementLink(tx, inv.institution))?.postToJournal && (await tx.find('procJournal', { institution: inv.institution, sourceKey: 'san-invoice|' + inv.id })).length)
        await pctx!.post(tx, { institution: inv.institution, jurisdiction: inv.jurisdiction, id: inv.id, number: inv.number, synthetic: inv.synthetic }, 'san-payment|' + inv.id, 'sanitation_payment',
          [['payables', inv.amountMinor, 0], ['bank', 0, inv.amountMinor]], 'system:sanitation-payout', new Date(at), { contract: inv.contractNumber, reference: outcome.reference });
      await tx.append(ctx.systemEvent('sanitation.payout.' + (outcome.ok ? 'paid' : set.status === 'payout_failed' ? 'failed' : 'retry'), inv.institution, inv.jurisdiction, inv.id,
        new Date(at), { invoice: inv.id, invoiceNumber: inv.number, attempt: n, amountMinor: inv.amountMinor, ...(outcome.ok ? { reference: outcome.reference } : { error: outcome.error, permanent: outcome.permanent }) }));
      if (!outcome.ok && set.status === 'payout_failed') {
        const s = (await ctx.settingsOf(temple)).settings;
        const who = await ctx.holdersOf(temple, new Date(at), [P.paymentRelease, P.paymentApprove]);
        await ctx.notify(tx, s, inv, 'payout_failed', who, inv.id + ':a' + n, { subject: { id: inv.id, number: inv.number }, title: `Payout failed for ${inv.number}`,
          body: `The simulated payout of ${(inv.amountMinor / 100).toFixed(2)} INR to ${inv.vendorName} failed (${outcome.error}). Nothing was paid; release it again once resolved.` });
      }
      void place;
      return { ...inv, ...set } as SanitationInvoice;
    });
  }
  // Background: attempt every invoice whose payout is due (retries after transient failures, expired leases after a crash).
  async function sweep(now: Date = options.clock ? options.clock() : new Date()) {
    const due = (await store.find('sanitationInvoices', { status: 'approved' })).filter(i => i.payout && ['pending', 'sending'].includes(i.payout.state) && Date.parse(i.payout.nextAttemptAt) <= now.getTime());
    let attempted = 0, paid = 0;
    for (const i of due) { const r = await attempt(i.id, now); if (r) { attempted++; if (r.status === 'paid') paid++; } }
    return { attempted, paid };
  }

  // ---- 4. Reads. ----
  async function overview(session: string) {
    const op = await operation(session, 'sanitation.contract.list');
    const { temple, place } = await ctx.myTemple(op);
    const crew = !!ctx.crewCode(op);
    if (crew || (!ctx.fullReader(op, place) && !finance(op, place) && !ctx.can(op, configure, place))) return refuse(op, 'permission_denied', 403, place, temple.id);
    const [contracts, invoices, rounds, areas] = await Promise.all([store.find('sanitationContracts', { institution: temple.id }), store.find('sanitationInvoices', { institution: temple.id }),
      store.find('sanitationRounds', { institution: temple.id, status: 'closed' }), store.find('sanitationAreas', { institution: temple.id })]);
    const allRounds = await store.find('sanitationRounds', { institution: temple.id });
    const eff = await ctx.settingsOf(temple);
    const reconciliation = reconcileContracts(contracts, invoices, allRounds, options.payout?.payments ? new Map([...options.payout.payments.values()].filter(p => invoices.some(i => i.id === p.key)).map(p => [p.key, { amountMinor: p.amountMinor, reference: p.reference }])) : undefined);
    await store.record(event(op, 'allowed', place, temple.id, { contracts: contracts.length, invoices: invoices.length }));
    const people = await ctx.people(temple, op.at);
    return { temple, personId: op.actor.personId, settings: eff.settings, sources: eff.sources,
      contracts: contracts.sort((a, b) => b.seq - a.seq).map(c => ({ ...c, unbilled: verifiedFor(rounds, c.id).length, unbilledMinor: verifiedFor(rounds, c.id).reduce((n, r) => n + r.engagement!.rateMinor, 0),
        crew: people.crew.filter(x => x.workOrderId === c.code).map(x => ({ personId: x.personId, assignmentId: x.assignmentId })),
        can: { decide: c.status === 'pending' && c.draftedBy !== op.actor.personId && ctx.can(op, P.approveChecklist, place, { initiatorPersonId: c.draftedBy, amountMinor: 0 }),
          status: ctx.can(op, configure, place) && ['active', 'suspended'].includes(c.status), invoice: ctx.can(op, P.invoiceRecord, place) && c.status !== 'pending' && c.status !== 'rejected' } })),
      invoices: invoices.sort((a, b) => b.seq - a.seq).map(i => ({ ...i, can: { decide: i.status === 'matched' && i.recordedBy !== op.actor.personId && ctx.can(op, P.paymentApprove, place, { initiatorPersonId: i.recordedBy, amountMinor: i.amountMinor }),
        release: (i.status === 'approved' || i.status === 'payout_failed') && ctx.can(op, P.paymentRelease, place) && !(i.payout && ['pending', 'sending'].includes(i.payout.state)) } })),
      areas: areas.filter(a => a.status === 'active').map(a => ({ id: a.id, code: a.code, name: a.name })), reconciliation,
      can: { draft: ctx.can(op, configure, place), invoice: ctx.can(op, P.invoiceRecord, place) } };
  }
  async function invoiceDetail(session: string, id: string) {
    const op = await operation(session, 'sanitation.invoice.read');
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('sanitationInvoices', id) : null;
    const place = doc ? placeOf(doc) : null;
    if (!doc || !place || (!ctx.fullReader(op, place) && !finance(op, place))) return refuse(op, 'permission_denied', 403, place ?? undefined, place ? doc!.id : undefined);
    const lineage = await ctx.lineageEvents(doc.institution, new Set([doc.id, doc.contractId, ...doc.roundIds]));
    await store.record(event(op, 'allowed', place, doc.id, { invoice: doc.id, invoiceNumber: doc.number }));
    return { invoice: doc, lineage };
  }
  return { draft, decideContract, setStatus, recordInvoice, decideInvoice, release, attempt, sweep, overview, invoiceDetail, dayPattern };
}

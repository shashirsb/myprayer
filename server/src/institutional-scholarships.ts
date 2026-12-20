// Scholarships (Module 19, IN-7 … IN-9). The executive officer proposes a scheme (eligibility, budget, largest award, application window); a different
// administrator whose authority instrument covers the budget approves it. The help desk records applications inside the window and below the income
// ceiling; a different person verifies the documents; a third person with authority covering the amount awards within the scheme's remaining budget
// (the scheme document is the budget fence, so two awards cannot both take the last rupees); the accountant records the disbursement (a simulated bank
// transfer: no live rail) and posts the journal. Applicant details are masked and erased after retention; Ministry oversight sees amounts only.
//     scheme: proposed ─► approved ─► closed       application: received ─► verified ─► awarded ─► disbursed (part by part) | rejected | declined
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { maskName, maskPhone } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, Retry, daysBetween, keyPattern, refPattern, text, validDay } from './hospitality-core.ts';
import type { InstApplication, InstDisbursement, InstScheme } from './institutional-store.ts';
import { disburseLabels, payeeLabels } from './institutional-policy.ts';
import { P, ageOn, codePattern, entry, fingerprint, lines, phonePattern, studentKeyOf } from './institutional.ts';
import type { Ctx } from './institutional.ts';
import { institutionalConsent } from './institutional-consent.ts';
import { istDay } from './settlement.ts';

export const docTypes: [string, string][] = [['income-certificate', 'Income certificate'], ['school-letter', 'Letter from the school or college'], ['fee-receipt', 'Fee receipt or demand'], ['marks-card', 'Marks card'], ['identity', 'Identity proof']];

export function makeScholarships(ctx: Ctx) {
  const { store, core, options, production, numberFor, mine, loadOwn, approver, screen, lineage, post, policyRef } = ctx;
  const { operation, event, refuse, guarded, activeIn, can, synthetic, readAs } = core;
  const schFacts = (x: Pick<InstScheme, 'id' | 'number' | 'code'>) => ({ scheme: x.id, schemeNumber: x.number, schemeCode: x.code });
  // Applicant facts for the audit record: numbers, class and amounts only, never names, birth dates or guardians.
  const appFacts = (a: Pick<InstApplication, 'id' | 'number' | 'schemeId' | 'schemeNumber'>) => ({ application: a.id, applicationNumber: a.number, scheme: a.schemeId, schemeNumber: a.schemeNumber });
  const showApplicant = (a: InstApplication, full: boolean): InstApplication => full ? a : { ...a, applicant: { name: a.applicant.name === '(erased)' ? a.applicant.name : maskName(a.applicant.name), dob: a.applicant.dob.slice(0, 4) + '-••-••',
    ...(a.applicant.guardianName ? { guardianName: maskName(a.applicant.guardianName) } : {}), ...(a.applicant.guardianPhone ? { guardianPhone: maskPhone(a.applicant.guardianPhone) } : {}) }, docs: a.docs.map(d => ({ type: d.type, ref: '•••' })) };
  const remaining = (x: InstScheme) => x.budgetMinor - x.committedMinor;

  return {
    async overview(session: string) {
      const op = await operation(session, 'institutional.scholarship.read');
      const { temple, place, s } = await mine(op, [...P.read], true);
      const [schemes, applications] = await Promise.all([store.find('instSchemes', { institution: temple.id }, 500), store.find('instApplications', { institution: temple.id }, 50000)]);
      await store.record(event(op, 'allowed', place, temple.id, { schemes: schemes.length, applications: applications.length }));
      const full = ctx.full(op, place), today = istDay(op.at);
      return { temple, place, today, personId: op.actor.personId, moduleState: (await core.moduleOf(temple.id, 'scholarships')).state, settings: s, docTypes, payees: payeeLabels.filter(([k]) => s.payeeModes.includes(k)), modes: disburseLabels.filter(([k]) => s.disburseModes.includes(k)),
        schemes: schemes.sort((a, b) => b.seq - a.seq).map(x => ({ ...x, remainingMinor: remaining(x), received: applications.filter(a => a.schemeId === x.id && a.status === 'received').length, verified: applications.filter(a => a.schemeId === x.id && (a.status === 'verified' || a.status === 'awaiting_approval')).length,
          awarded: applications.filter(a => a.schemeId === x.id && a.status === 'awarded').length })),
        applications: applications.sort((a, b) => b.seq - a.seq).slice(0, 200).map(a => showApplicant(a, full)),
        can: { propose: can(op, P.configure, place), decide: can(op, P.approve, place, readAs(op)), apply: can(op, P.configure, place) || can(op, P.operate, place) || can(op, P.intake, place), verify: can(op, P.operate, place), award: can(op, P.approve, place, readAs(op)), disburse: can(op, P.account, place) } };
    },
    async scheme(session: string, id: string) {
      const op = await operation(session, 'institutional.scheme.read');
      const { doc: x, place, s } = await loadOwn(op, 'instSchemes', id, [...P.read], true);
      const [applications, cards] = await Promise.all([store.find('instApplications', { schemeId: x.id }, 5000), store.find('instCards', { sourceId: x.id }, 50)]);
      await store.record(event(op, 'allowed', place, x.id, schFacts(x)));
      const me = op.actor.personId, full = ctx.full(op, place);
      return { scheme: x, today: istDay(op.at), personId: me, settings: s, remainingMinor: remaining(x), cards: cards.sort((a, b) => b.revision - a.revision), applications: applications.sort((a, b) => a.seq - b.seq).map(a => showApplicant(a, full)),
        events: await lineage(x.institution, new Set([x.id, ...applications.map(a => a.id)])),
        can: { decide: x.status === 'proposed' && x.proposedBy !== me && can(op, P.approve, place, { initiatorPersonId: x.proposedBy, amountMinor: x.budgetMinor }), decideHeld: x.status === 'proposed' && can(op, P.approve, place, readAs(op)),
          close: x.status === 'approved' && can(op, P.configure, place), apply: x.status === 'approved' && (can(op, P.configure, place) || can(op, P.operate, place) || can(op, P.intake, place)), draftCard: x.status === 'approved' && can(op, P.configure, place) } };
    },
    async application(session: string, id: string) {
      const op = await operation(session, 'institutional.application.read');
      const { doc: a, place, s } = await loadOwn(op, 'instApplications', id, [...P.read], true);
      const x = (await store.get('instSchemes', a.schemeId))!, me = op.actor.personId, full = ctx.full(op, place);
      await store.record(event(op, 'allowed', place, a.id, appFacts(a)));
      const extra = (p: string) => ({ initiatorPersonId: a.verification?.by ?? a.recordedBy, amountMinor: Math.min(x.maxAwardMinor, remaining(x)) || 0, p });
      return { application: showApplicant(a, full), scheme: x, today: istDay(op.at), personId: me, settings: s, remainingMinor: remaining(x), events: await lineage(a.institution, new Set([a.id])),
        can: { verify: a.status === 'received' && can(op, P.operate, place) && (!s.verifierIndependent || a.recordedBy !== me), award: (a.status === 'verified' || a.status === 'awaiting_approval') && a.recordedBy !== me && a.verification?.by !== me && can(op, P.approve, place, extra('award')),
          awardHeld: (a.status === 'verified' || a.status === 'awaiting_approval') && can(op, P.approve, place, readAs(op)), disburse: a.status === 'awarded' && a.disbursedMinor < (a.award?.amountMinor ?? 0) && can(op, P.account, place) } };
    },
    async proposeScheme(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.scheme.propose');
      const { temple, place, s } = await mine(op, [P.configure]);
      await screen(op, place, body);
      const today = istDay(op.at), requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null, name = text(body.name, 3, 120), description = text(body.description, 10, 600);
      const classes = lines(body.classes, 12).map(c => text(c, 1, 30)).filter((c): c is string => !!c);
      const budget = toPaise(body.budget), maxAward = toPaise(body.maxAward), ceiling = toPaise(body.incomeCeiling);
      const windowFrom = validDay(body.windowFrom) ? body.windowFrom : null, windowTo = validDay(body.windowTo) ? body.windowTo : null;
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_code' : !name ? 'name_required' : !description ? 'description_required' : !classes.length ? 'classes_required'
        : budget === null || budget <= 0 || budget > 1_000_000_000 ? 'invalid_budget' : maxAward === null || maxAward <= 0 || maxAward > s.maxAwardMinor || maxAward > budget ? 'invalid_max_award'
        : ceiling === null || ceiling <= 0 || ceiling > s.incomeCeilingMinor ? 'invalid_income_ceiling' : !windowFrom || !windowTo || windowTo < windowFrom || windowTo < today || daysBetween(windowFrom, windowTo) + 1 > s.windowMaxDays ? 'invalid_window' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const print = fingerprint({ code, name, description, classes, budget, maxAward, ceiling, windowFrom, windowTo });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'scholarships', ['not_requested', 'suspended']);
        const [existing] = await tx.find('instSchemes', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.proposedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { ...schFacts(existing), replayed: true }));
          return { scheme: existing, replayed: true };
        }
        const [taken] = await tx.find('instSchemes', { institution: temple.id, code });
        if (taken) throw new Refusal('scheme_code_taken', 409, { schemeCode: code! });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, temple.id, 'SCH');
        const x: InstScheme = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, code: code!, name: name!, description: description!, classes,
          budgetMinor: budget!, maxAwardMinor: maxAward!, incomeCeilingMinor: ceiling!, windowFrom: windowFrom!, windowTo: windowTo!, status: 'proposed', proposedBy: op.actor.personId, proposedAt: at, committedMinor: 0, disbursedMinor: 0,
          version: 1, history: [entry(op.actor.personId, at, 'proposed', { budgetMinor: budget! })], policy: policyRef(await ctx.settingsOf(temple)), ...synthetic(op) };
        if (await tx.insert('instSchemes', x) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, x.id, { ...schFacts(x), name: redactText(name!), budgetMinor: budget!, maxAwardMinor: maxAward!, incomeCeilingMinor: ceiling!, windowFrom: windowFrom!, windowTo: windowTo!, classes: classes.join(',') }));
        return { scheme: x, replayed: false };
      });
    },
    async decideScheme(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.scheme.decide');
      const { doc: x0, place, s } = await loadOwn(op, 'instSchemes', body.scheme, [P.approve, P.configure]);
      const authority = await approver(op, place, { initiator: x0.proposedBy, amountMinor: x0.budgetMinor, ref: x0.id, independent: s.schemeIndependentApproval });
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place, x0.id, schFacts(x0));
      return guarded(op, place, x0.id, async tx => {
        await activeIn(tx, x0.institution, 'scholarships');
        const x = await tx.get('instSchemes', x0.id);
        if (!x || x.status !== 'proposed') throw new Refusal('scheme_not_proposed', 409, schFacts(x0));
        const at = op.at.toISOString(), outcome = decision === 'approve' ? 'approved' as const : 'rejected' as const;
        const set = { status: outcome, decision: { by: op.actor.personId, at, outcome, note: reason, authorityReference: authority.authorityReference }, version: x.version + 1, history: [...x.history, entry(op.actor.personId, at, outcome, authority.own ? { auto: true } : undefined)] };
        if (!await tx.update('instSchemes', x.id, { version: x.version }, set)) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, x.id, { ...schFacts(x), decision, proposedBy: x.proposedBy, budgetMinor: x.budgetMinor, authorityReference: redactText(authority.authorityReference ?? ''), decisionReason: redactText(reason) }), action: 'institutional.scheme.' + decision });
        return { scheme: { ...x, ...set } };
      });
    },
    async closeScheme(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.scheme.close');
      const { doc: x0, place } = await loadOwn(op, 'instSchemes', body.scheme, [P.configure]);
      const reason = text(body.reason, 5, 250);
      if (!reason || x0.status !== 'approved') return refuse(op, !reason ? 'reason_required' : 'scheme_not_open', !reason ? 400 : 409, place, x0.id, schFacts(x0));
      return guarded(op, place, x0.id, async tx => {
        await activeIn(tx, x0.institution, 'scholarships', ['suspended']);
        const x = await tx.get('instSchemes', x0.id);
        if (!x || x.status !== 'approved') throw new Refusal('scheme_not_open', 409, schFacts(x0));
        const at = op.at.toISOString();
        if (!await tx.update('instSchemes', x.id, { version: x.version }, { status: 'closed', closed: { by: op.actor.personId, at, reason }, version: x.version + 1, history: [...x.history, entry(op.actor.personId, at, 'closed')] })) throw new Retry();
        const stale = await ctx.withdrawCards(tx, x.id, 'scheme_closed', at, op.actor.personId);
        await tx.append(event(op, 'allowed', place, x.id, { ...schFacts(x), reason: redactText(reason), cardsWithdrawn: stale }));
        return { scheme: { ...x, status: 'closed' as const } };
      });
    },

    // ---- Applications (IN-8) ----
    async apply(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.application.create');
      const { doc: x0, place, s } = await loadOwn(op, 'instSchemes', body.scheme, [P.configure, P.operate, P.intake]);
      await screen(op, place, body, x0.id);
      const today = istDay(op.at), requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const name = text(body.applicantName, 3, 100), dob = validDay(body.dob) && body.dob < today ? body.dob : null, age = dob ? ageOn(dob, today) : null;
      const guardianName = text(body.guardianName, 3, 100) ?? undefined, guardianPhone = typeof body.guardianPhone === 'string' && phonePattern.test(body.guardianPhone.trim()) ? body.guardianPhone.trim() : undefined;
      const school = text(body.school, 3, 120), className = typeof body.className === 'string' ? body.className.trim() : '', income = toPaise(body.income);
      const flatDocs = [1, 2, 3].filter(n => body['docType' + n] || body['docRef' + n]).map(n => ({ type: body['docType' + n], ref: body['docRef' + n] })), docs = (Array.isArray(body.docs) ? body.docs : flatDocs).map(d => d as Record<string, unknown>).map(d => ({ type: typeof d.type === 'string' && docTypes.some(([k]) => k === d.type) ? d.type : null, ref: typeof d.ref === 'string' && refPattern.test(d.ref.trim()) ? d.ref.trim() : null }));
      const invalid = !requestKey ? 'request_key_required' : x0.status !== 'approved' ? 'scheme_not_open' : today < x0.windowFrom || today > x0.windowTo ? 'outside_application_window' : !name ? 'applicant_name_required' : !dob || age! > 60 || age! < 3 ? 'invalid_dob'
        : s.guardianForMinors && age! < 18 && (!guardianName || !guardianPhone) ? 'guardian_required' : !school ? 'school_required' : !x0.classes.includes(className) ? 'class_not_eligible' : income === null || income < 0 ? 'invalid_income'
        : income > Math.min(x0.incomeCeilingMinor, s.incomeCeilingMinor) ? 'income_above_ceiling' : docs.some(d => !d.type || !d.ref) || docs.length < s.documentsRequired ? 'documents_required' : null;
      if (invalid) return refuse(op, invalid, invalid === 'scheme_not_open' || invalid === 'outside_application_window' || invalid === 'income_above_ceiling' || invalid === 'class_not_eligible' ? 409 : 400, place, x0.id, { ...schFacts(x0), field: invalid });
      const applicantKey = studentKeyOf(name!, dob!), year = today.slice(0, 4), cleanDocs = docs.map(d => ({ type: d.type!, ref: d.ref! }));
      const print = fingerprint({ scheme: x0.id, applicantKey, school, className, income, docs: cleanDocs, guardianName: guardianName ?? null, guardianPhone: guardianPhone ?? null });
      return guarded(op, place, x0.id, async tx => {
        await activeIn(tx, x0.institution, 'scholarships');
        const [existing] = await tx.find('instApplications', { institution: x0.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.recordedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { ...appFacts(existing), replayed: true }));
          return { application: showApplicant(existing, true), replayed: true };
        }
        const x = await tx.get('instSchemes', x0.id);
        if (!x || x.status !== 'approved') throw new Refusal('scheme_not_open', 409, schFacts(x0));
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, x.institution, 'APP');
        const combined = !s.verifierIndependent && op.actor.scholarshipVerifier;
        const a: InstApplication = { id: randomUUID(), institution: x.institution, jurisdiction: x.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, schemeId: x.id, schemeCode: x.code, schemeNumber: x.number,
          applicant: { name: name!, dob: dob!, ...(guardianName ? { guardianName } : {}), ...(guardianPhone ? { guardianPhone } : {}) }, applicantKey, school: school!, className, incomeMinor: income!, docs: cleanDocs, year, status: combined ? 'awaiting_approval' : 'received', ...(combined ? {verificationSkipped:combined} : {}),
          recordedBy: op.actor.personId, recordedAt: at, disbursedMinor: 0, disbursements: [], version: 1, history: [entry(op.actor.personId, at, 'received'), ...(combined ? [entry(op.actor.personId,at,'verification_skipped_combined_roles')] : [])], policy: policyRef(await ctx.settingsOf(await ctx.templeOf(x.institution))), ...synthetic(op) };
        const consentKey = await institutionalConsent(ctx.options.notices, tx, { consent: body.smsConsent, phone: guardianPhone, institution: x.institution, jurisdiction: x.jurisdiction, by: op.actor.personId, at, source: 'institutional-application', ...synthetic(op) });
        if (consentKey) a.consentKey = consentKey;
        if (await tx.insert('instApplications', a) === 'duplicate') throw new Refusal('duplicate_application', 409, schFacts(x));
        await tx.append(event(op, 'allowed', place, a.id, { ...appFacts(a), ...(combined ? {verificationSkipped:'combined_roles'} : {}), className, incomeMinor: income!, documents: cleanDocs.length, age: age!, guardianRecorded: !!guardianName, smsConsent: !!a.consentKey }));
        return { application: showApplicant(a, true), replayed: false };
      });
    },
    async verify(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.application.verify');
      const { doc: a0, place, s } = await loadOwn(op, 'instApplications', body.application, [P.operate]);
      if (s.verifierIndependent && a0.recordedBy === op.actor.personId) return refuse(op, 'verifier_not_independent', 403, place, a0.id, appFacts(a0));
      const outcome = body.outcome === 'verified' || body.outcome === 'rejected' ? body.outcome : null, note = text(body.note ?? body.reason, 5, 250);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place, a0.id, appFacts(a0));
      return guarded(op, place, a0.id, async tx => {
        await activeIn(tx, a0.institution, 'scholarships');
        const a = await tx.get('instApplications', a0.id);
        if (!a || a.status !== 'received') throw new Refusal('application_not_received', 409, appFacts(a0));
        const at = op.at.toISOString();
        if (!await tx.update('instApplications', a.id, { version: a.version }, { status: outcome, verification: { by: op.actor.personId, at, outcome, note }, version: a.version + 1, history: [...a.history, entry(op.actor.personId, at, outcome)] })) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, a.id, { ...appFacts(a), outcome, recordedBy: a.recordedBy, note: redactText(note) }), action: 'institutional.application.' + (outcome === 'verified' ? 'verify' : 'reject') });
        return { application: showApplicant({ ...a, status: outcome, verification: { by: op.actor.personId, at, outcome, note } }, true) };
      });
    },
    // The award: a different administrator whose authority instrument covers the amount; limited by the scheme's largest award and its remaining budget (IN-9).
    async award(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.application.award');
      const { doc: a0, place, s } = await loadOwn(op, 'instApplications', body.application, [P.approve]);
      const amount = toPaise(body.amount), payee = typeof body.payee === 'string' && s.payeeModes.includes(body.payee) ? body.payee : null, note = text(body.reason ?? body.note, 5, 250);
      const decision = body.decision === 'decline' ? 'decline' : 'award';
      const me = op.actor.personId;
      if ((s.awardIndependent || a0.verificationSkipped || op.actor.assignment?.eoFinal) && (a0.recordedBy === me || a0.verification?.by === me)) return refuse(op, 'approver_not_independent', 403, place, a0.id, appFacts(a0));
      if (decision === 'award' && (amount === null || amount <= 0)) return refuse(op, 'invalid_amount', 400, place, a0.id, appFacts(a0));
      const authority = await approver(op, place, { initiator: a0.verification?.by ?? a0.recordedBy, amountMinor: decision === 'award' ? amount! : 0, ref: a0.id });
      const invalid = !note ? 'reason_required' : !['verified','awaiting_approval'].includes(a0.status) ? 'application_not_verified' : decision === 'award' && !payee ? 'payee_required' : null;
      if (invalid) return refuse(op, invalid, invalid === 'application_not_verified' ? 409 : 400, place, a0.id, { ...appFacts(a0), field: invalid });
      return guarded(op, place, a0.id, async tx => {
        await activeIn(tx, a0.institution, 'scholarships');
        const a = await tx.get('instApplications', a0.id), x = a ? await tx.get('instSchemes', a.schemeId) : null;
        if (!a || !x || !['verified','awaiting_approval'].includes(a.status)) throw new Refusal('application_not_verified', 409, appFacts(a0));
        const at = op.at.toISOString();
        if (decision === 'decline') {
          if (!await tx.update('instApplications', a.id, { version: a.version }, { status: 'declined', version: a.version + 1, history: [...a.history, entry(me, at, 'declined')] })) throw new Retry();
          await tx.append({ ...event(op, 'allowed', place, a.id, { ...appFacts(a), decision: 'decline', note: redactText(note!) }), action: 'institutional.application.decline' });
          return { application: showApplicant({ ...a, status: 'declined' }, true) };
        }
        if (x.status !== 'approved') throw new Refusal('scheme_not_open', 409, schFacts(x));
        if (amount! > x.maxAwardMinor) throw new Refusal('award_above_scheme_limit', 409, { ...schFacts(x), maxAwardMinor: x.maxAwardMinor });
        if (s.budgetEnforced && amount! > remaining(x)) throw new Refusal('scheme_budget_exhausted', 409, { ...schFacts(x), remainingMinor: remaining(x) });
        const peers = (await tx.find('instApplications', { institution: a.institution, applicantKey: a.applicantKey, year: a.year })).filter(p => p.status === 'awarded');
        if (peers.length >= s.awardsPerApplicantPerYear) throw new Refusal('award_limit_per_year', 409, { ...appFacts(a), limit: s.awardsPerApplicantPerYear });
        // The scheme document is the budget fence: a racing award reads an older version and retries against the new remaining budget.
        if (!await tx.update('instSchemes', x.id, { version: x.version }, { committedMinor: x.committedMinor + amount!, version: x.version + 1 })) throw new Retry();
        const award = { amountMinor: amount!, payee: payee!, by: me, at, ...(authority.authorityReference ? { authorityReference: authority.authorityReference } : {}), note: note! };
        if (!await tx.update('instApplications', a.id, { version: a.version }, { status: 'awarded', award, version: a.version + 1, history: [...a.history, entry(me, at, 'awarded', { amountMinor: amount! })] })) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, a.id, { ...appFacts(a), decision: 'award', amountMinor: amount!, payee: payee!, recordedBy: a.recordedBy, verifiedBy: a.verification?.by ?? '', authorityReference: redactText(authority.authorityReference ?? ''),
          remainingMinor: remaining(x) - amount!, note: redactText(note!) }), action: 'institutional.application.award' });
        return { application: showApplicant({ ...a, status: 'awarded', award }, true), remainingMinor: remaining(x) - amount! };
      });
    },
    // Disbursement (IN-9): the accountant. A simulated bank transfer returns a simulated reference; production without a configured rail is refused.
    async disburse(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.application.disburse');
      const { doc: a0, place, s } = await loadOwn(op, 'instApplications', body.application, [P.account]);
      const amount = toPaise(body.amount), mode = typeof body.mode === 'string' && s.disburseModes.includes(body.mode) ? body.mode : null;
      const reference = typeof body.reference === 'string' && body.reference.trim() ? body.reference.trim() : undefined;
      const invalid = a0.status !== 'awarded' ? 'application_not_awarded' : amount === null || amount <= 0 ? 'invalid_amount' : !mode ? 'payment_mode_required' : mode === 'cheque' && !(reference && refPattern.test(reference)) ? 'payment_reference_required'
        : mode === 'bank-transfer' && reference ? 'reference_not_expected_for_transfer' : amount > a0.award!.amountMinor - a0.disbursedMinor ? 'disbursement_exceeds_award' : null;
      if (invalid) return refuse(op, invalid, invalid === 'application_not_awarded' || invalid === 'disbursement_exceeds_award' ? 409 : 400, place, a0.id, { ...appFacts(a0), field: invalid });
      if (mode === 'bank-transfer' && !options.payout && production) return refuse(op, 'payout_not_configured', 409, place, a0.id, appFacts(a0));
      // The simulated rail is called before the transaction (it never holds a database transaction open); a retry of the same request key is not supported here, so the reference is stored with the record.
      const sim = mode === 'bank-transfer' ? await (options.payout ?? (async (r: { applicationNumber: string; amountMinor: number }) => ({ reference: 'SIM-BANK-' + randomUUID().slice(0, 8).toUpperCase() + '-' + r.amountMinor })))
        ({ institution: a0.institution, applicationNumber: a0.number, amountMinor: amount!, payee: a0.award!.payee, mode: mode! }) : null;
      return guarded(op, place, a0.id, async tx => {
        await activeIn(tx, a0.institution, 'scholarships', ['suspended']);
        const a = await tx.get('instApplications', a0.id), x = a ? await tx.get('instSchemes', a.schemeId) : null;
        if (!a || !x || a.status !== 'awarded' || amount! > a.award!.amountMinor - a.disbursedMinor) throw new Refusal('disbursement_exceeds_award', 409, appFacts(a0));
        const at = op.at.toISOString(), { number } = await numberFor(tx, a.institution, 'DSB');
        const d: InstDisbursement = { id: randomUUID(), number, amountMinor: amount!, mode: mode!, payee: a.award!.payee, reference: sim?.reference ?? reference!, by: op.actor.personId, at, simulated: true };
        const set = { disbursedMinor: a.disbursedMinor + amount!, disbursements: [...a.disbursements, d], version: a.version + 1, history: [...a.history, entry(op.actor.personId, at, 'disbursed', { amountMinor: amount! })] };
        if (!await tx.update('instApplications', a.id, { version: a.version }, set)) throw new Retry();
        if (!await tx.update('instSchemes', x.id, { version: x.version }, { disbursedMinor: x.disbursedMinor + amount!, version: x.version + 1 })) throw new Retry();
        await post(tx, { institution: a.institution, jurisdiction: a.jurisdiction, sourceKey: 'scholarship-disbursement|' + d.id, kind: 'scholarship_disbursement', by: op.actor.personId, at: op.at, refs: { application: a.id, applicationNumber: a.number, disbursement: number }, memo: 'Scholarship ' + a.number, ...synthetic(op) },
          [['scholarshipExpense', amount!], ['bank', -amount!]]);
        await tx.append({ ...event(op, 'allowed', place, a.id, { ...appFacts(a), disbursement: number, amountMinor: amount!, mode: mode!, payee: d.payee, reference: redactText(d.reference), simulated: true, disbursedMinor: set.disbursedMinor }), action: 'institutional.application.disburse' });
        return { application: showApplicant({ ...a, ...set }, true), disbursement: d };
      });
    },
  };
}
export type Scholarships = ReturnType<typeof makeScholarships>;

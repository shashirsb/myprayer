// Festival Control (Module 13): the after-action review (FE-12). Written by the executive officer after the festival closes: a summary and findings
// (each with an owner of the temple and a due date) against figures that are COMPUTED from the record when the review is submitted, never typed.
// A different person with policy approval power approves it; the approved review is sealed with a checksum of its figures, summary and findings.
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { Operation } from './fund-core.ts';
import { Refusal, Retry, addDays, keyPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { Festival, FestivalReview } from './hospitality-store.ts';
import { P, entry, festivalDays, fingerprint, intOf, zoneBoard } from './festival.ts';
import type { FestivalCtx } from './festival.ts';
import type { FestivalSettings } from './festival-policy.ts';
import { assignmentWorkspace } from './roles.ts';
import { istDay } from './settlement.ts';

const MIN = 60_000;
type Findings = FestivalReview['findings'];

// Figures from the record of one festival (counts, queue actions, incidents, shifts, shuttles, meals, sanitation requests, counters, processions, notices).
export async function reviewFigures(ctx: FestivalCtx, f: Festival, s: FestivalSettings, at: Date) {
  const { store } = ctx;
  const [counts, actions, incidents, shifts, departures, requests, notices] = await Promise.all([store.find('festivalCounts', { festivalId: f.id }, 50000), store.find('festivalActions', { festivalId: f.id }, 5000),
    store.find('festivalIncidents', { festivalId: f.id }, 5000), store.find('festivalShifts', { festivalId: f.id }, 5000), store.find('festivalDepartures', { festivalId: f.id }, 20000),
    store.find('festivalRequests', { festivalId: f.id }, 2000), store.find('festivalNotices', { festivalId: f.id }, 2000)]);
  const days = festivalDays(f);
  const open = shifts.filter(x => x.status === 'open');
  const acked = incidents.filter(i => i.ack);
  const ackMinutes = acked.map(i => Math.round((Date.parse(i.ack!.at) - Date.parse(i.reportedAt)) / MIN)).sort((a, b) => a - b);
  const scheduledDepartures = f.shuttles.reduce((n, x) => n + x.departures.length * days.length, 0);
  let planned = 0, served = 0;
  for (const m of f.meals) {
    planned += m.planned;
    served += (await store.find('coupons', { institution: f.institution, offeringId: m.offeringId, date: m.day }, 50000)).filter(c => c.status !== 'cancelled' && c.status !== 'expired').reduce((n, c) => n + c.fulfilledQuantity, 0);
  }
  const reqRounds = await Promise.all(requests.filter(r => r.roundId).map(r => store.get('sanitationRounds', r.roundId!)));
  const absent = open.reduce((n, sh) => n + sh.assignees.filter(a => !a.checkedInAt && Date.parse(sh.startsAt) + s.checkInGraceMinutes * MIN < Math.min(at.getTime(), Date.parse(f.closedAt ?? at.toISOString()))).length, 0);
  const board = zoneBoard(f, counts, actions, at, s);
  return {
    days: days.length, zones: f.zones.length, countsRecorded: counts.length, peakPercent: counts.reduce((m, c) => Math.max(m, c.percent), 0), redCounts: counts.filter(c => c.level === 'red').length,
    zonesEverRed: new Set(counts.filter(c => c.level === 'red').map(c => c.zone)).size, overPlanCounts: counts.filter(c => c.overPlan).length, zonesStillHeld: board.filter(z => z.held).length,
    queueActions: actions.length, holds: actions.filter(a => a.action === 'hold-entry').length, diversions: actions.filter(a => a.action === 'divert').length,
    incidents: incidents.length, incidentsCritical: incidents.filter(i => i.severity === 'critical').length, incidentsHigh: incidents.filter(i => i.severity === 'high').length, incidentsUnresolved: incidents.filter(i => i.status !== 'resolved').length,
    incidentsEscalated: incidents.filter(i => i.escalation).length, ackWithinTarget: acked.filter(i => !i.ack!.late).length, ackLate: acked.filter(i => i.ack!.late).length, medianAckMinutes: ackMinutes.length ? ackMinutes[Math.floor(ackMinutes.length / 2)] : 0,
    shiftsPlanned: open.length, headcountPlanned: open.reduce((n, x) => n + x.headcount, 0), assigned: open.reduce((n, x) => n + x.assignees.length, 0), checkedIn: open.reduce((n, x) => n + x.assignees.filter(a => a.checkedInAt).length, 0),
    checkedInLate: open.reduce((n, x) => n + x.assignees.filter(a => a.late).length, 0), absent,
    departuresScheduled: scheduledDepartures, departuresRun: departures.filter(d => d.status === 'run').length, departuresDelayed: departures.filter(d => d.status === 'delayed').length, departuresCancelled: departures.filter(d => d.status === 'cancelled').length,
    mealsPlanned: planned, mealsServed: served, sanitationRequests: requests.length, sanitationLinked: requests.filter(r => r.status === 'linked').length, sanitationRoundsClosed: reqRounds.filter(r => r?.status === 'closed').length,
    sanitationUnlinked: requests.filter(r => r.status === 'open').length, counterSessions: f.counters.reduce((n, c) => n + c.sessions.length, 0), counterLateCloses: f.counters.reduce((n, c) => n + c.sessions.filter(x => x.late).length, 0),
    processionsPlanned: f.processions.length, processionsCompleted: f.processions.filter(p => p.status === 'completed').length, processionsCancelled: f.processions.filter(p => p.status === 'cancelled').length,
    noticesPublished: notices.filter(n => n.status !== 'draft').length, noticesRevised: notices.filter(n => n.revision > 1 && n.status !== 'draft').length,
  };
}
const checksumOf = (figures: object, summary: string, findings: Findings) => createHash('sha256').update(JSON.stringify({ figures, summary, findings: findings.map(x => ({ ref: x.ref, text: x.text, owner: x.owner, dueDay: x.dueDay })) })).digest('hex');

export function makeFestivalReview(ctx: FestivalCtx) {
  const { store, core, options, templeOf, numberFor, gate, loadFestival, people, notify, facts, myTemple, full } = ctx;
  const { operation, event, refuse, guarded, placeOf, synthetic, readAs, activeIn, can, require, decide } = core;

  // Findings from form text ("finding | owner | due date" per line) or a list of objects. Refs are f1, f2, … in order.
  const parseFindings = async (raw: unknown, f: Festival, at: Date): Promise<{ findings: Findings } | { error: string }> => {
    const rows: { text?: unknown; owner?: unknown; dueDay?: unknown }[] = Array.isArray(raw) ? raw : typeof raw === 'string'
      ? raw.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => { const [t, owner, due] = l.split(/\s*\|\s*/); return { text: t, owner, dueDay: due }; }) : [];
    const workforce = options.workforce ? await options.workforce(f.institution) : [];
    const staff = new Set(workforce.filter(a => a.enabled && a.assignments.some(x => x.institution === f.institution && assignmentWorkspace(x.role) === 'temple' && !x.revoked && new Date(x.validFrom) <= at && (!x.validUntil || new Date(x.validUntil) > at))).map(a => a.personId));
    const findings: Findings = [];
    for (const [i, r] of rows.slice(0, 30).entries()) {
      const t = text(r.text, 10, 400), owner = typeof r.owner === 'string' ? r.owner.trim() : '', due = typeof r.dueDay === 'string' ? r.dueDay.trim() : '';
      if (!t) return { error: 'invalid_finding' };
      if (!staff.has(owner)) return { error: 'finding_owner_not_eligible' };
      if (!validDay(due) || due < istDay(at)) return { error: 'invalid_finding_due_date' };
      findings.push({ ref: 'f' + (i + 1), text: t, owner, dueDay: due, status: 'open' });
    }
    return { findings };
  };

  return {
    // Create or revise the review (executive officer), while it is a draft or has been returned.
    async saveReview(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.review.save');
      const { doc, ref } = await loadFestival(body.festival);
      await require(op, [P.configure], doc ? placeOf(doc) : null, ref);
      const f = doc!, place = placeOf(f), temple = await templeOf(f.institution);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null, summary = text(body.summary, 20, 2000);
      const parsed = await parseFindings(body.findings, f, op.at);
      const invalid = !requestKey ? 'request_key_required' : f.status !== 'closed' ? 'festival_not_closed' : !summary ? 'summary_required' : 'error' in parsed ? parsed.error : null;
      if (invalid) return refuse(op, invalid, invalid === 'festival_not_closed' ? 409 : 400, place, f.id, { field: invalid });
      const findings = (parsed as { findings: Findings }).findings;
      void s;
      return guarded(op, place, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals', ['not_requested', 'suspended']);
        const [existing] = await tx.find('festivalReviews', { festivalId: f.id });
        const at = op.at.toISOString();
        if (existing) {
          if (existing.requestKey === requestKey && existing.draftedBy === op.actor.personId && existing.summary === summary) {
            await tx.append(event(op, 'allowed', place, existing.id, { ...facts(f), review: existing.id, replayed: true }));
            return { review: existing, replayed: true };
          }
          if (existing.status !== 'draft' && existing.status !== 'returned') throw new Refusal('review_not_editable', 409, { status: existing.status });
          if (intOf(body.version) !== null && intOf(body.version) !== existing.version) throw new Refusal('review_changed_meanwhile', 409, { version: existing.version });
          const set = { summary: summary!, findings, status: 'draft' as const, version: existing.version + 1, history: [...existing.history, entry(op.actor.personId, at, 'revised', { findings: findings.length })] };
          if (!await tx.update('festivalReviews', existing.id, { version: existing.version }, set, ['figures', 'checksum', 'decision'])) throw new Retry();
          await tx.append(event(op, 'allowed', place, existing.id, { ...facts(f), review: existing.id, reviewNumber: existing.number, findings: findings.length, revised: true }));
          return { review: { ...existing, ...set, figures: undefined, checksum: undefined, decision: undefined }, replayed: false };
        }
        const { number } = await numberFor(tx, f.institution, 'FAR');
        const r: FestivalReview = { id: randomUUID(), institution: f.institution, jurisdiction: temple.jurisdiction, festivalId: f.id, festivalNumber: f.number, number, status: 'draft', summary: summary!, findings,
          draftedBy: op.actor.personId, draftedAt: at, requestKey: requestKey!, version: 1, history: [entry(op.actor.personId, at, 'drafted', { findings: findings.length })], ...synthetic(op) };
        if (await tx.insert('festivalReviews', r) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, r.id, { ...facts(f), review: r.id, reviewNumber: number, findings: findings.length }));
        return { review: r, replayed: false };
      });
    },
    // Submit: the figures are computed from the record now and fixed with the review.
    async submitReview(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.review.submit');
      const r0 = typeof body.review === 'string' && uuidPattern.test(body.review) ? await store.get('festivalReviews', body.review) : null;
      await require(op, [P.configure], r0 ? placeOf(r0) : null, typeof body.review === 'string' ? body.review.slice(0, 64) : undefined);
      const f = (await store.get('festivals', r0!.festivalId))!, place = placeOf(f), temple = await templeOf(f.institution);
      const s = (await gate(op, temple, place)).settings;
      if (r0!.status !== 'draft') return refuse(op, 'review_not_draft', 409, place, r0!.id, { status: r0!.status });
      if (r0!.findings.length < s.minFindings) return refuse(op, 'findings_required', 409, place, r0!.id, { needed: s.minFindings });
      const figures = await reviewFigures(ctx, f, s, op.at), found = await people(temple, op.at);
      return guarded(op, place, r0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals', ['not_requested', 'suspended']);
        const r = await tx.get('festivalReviews', r0!.id);
        if (!r || r.status !== 'draft') throw new Refusal('review_not_draft', 409);
        const at = op.at.toISOString(), checksum = checksumOf(figures, r.summary, r.findings), auto = !s.reviewApproval;
        const set: Partial<FestivalReview> = { status: auto ? 'approved' : 'pending', figures, checksum, submittedBy: op.actor.personId, submittedAt: at, version: r.version + 1,
          history: [...r.history, entry(op.actor.personId, at, 'submitted', { approvalRequired: !auto })],
          ...(auto ? { decision: { by: 'system:festival', role: 'none', at, outcome: 'approved' as const, note: 'FE-12: no independent approval required' } } : {}) };
        if (!await tx.update('festivalReviews', r.id, { version: r.version }, set)) throw new Retry();
        if (!auto) await notify(tx, s, f, 'review_submitted', found.approvers.filter(p => p !== op.actor.personId), `${r.id}:${r.version}`, { subject: r, title: `After-action review awaiting approval: ${f.name}`, body: `${r.number} for ${f.number} was submitted.` });
        await tx.append(event(op, 'allowed', place, r.id, { ...facts(f), review: r.id, reviewNumber: r.number, checksum: checksum.slice(0, 16), findings: r.findings.length, late: !!f.reviewDue && istDay(op.at) > f.reviewDue, approvalRequired: !auto, ...Object.fromEntries(Object.entries(figures).filter(([k]) => ['incidents', 'countsRecorded', 'checkedIn', 'mealsServed'].includes(k))) }));
        return { review: { ...r, ...set } };
      });
    },
    async decideReview(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.review.decide');
      const r0 = typeof body.review === 'string' && uuidPattern.test(body.review) ? await store.get('festivalReviews', body.review) : null;
      const place = r0 ? placeOf(r0) : null, extra = { initiatorPersonId: r0?.submittedBy, amountMinor: 0 };
      if (r0 && r0.submittedBy === op.actor.personId && can(op, P.approve, place!, { ...extra, initiatorPersonId: r0.submittedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, r0.id);
      await require(op, [P.approve], place, typeof body.review === 'string' ? body.review.slice(0, 64) : undefined, extra);
      const authority = decide(op, P.approve, place!, extra), f = (await store.get('festivals', r0!.festivalId))!, temple = await templeOf(f.institution);
      const s = (await gate(op, temple, place!)).settings;
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'return' ? 'returned' as const : null, note = text(body.note, 5, 300);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place!, r0!.id);
      if (r0!.status !== 'pending') return refuse(op, 'review_not_pending', 409, place!, r0!.id, { status: r0!.status });
      const found = await people(temple, op.at);
      return guarded(op, place!, r0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals', ['not_requested', 'suspended']);
        const r = await tx.get('festivalReviews', r0!.id);
        if (!r || r.status !== 'pending') throw new Refusal('review_not_pending', 409);
        if (outcome === 'approved' && r.checksum !== checksumOf(r.figures ?? {}, r.summary, r.findings)) throw new Refusal('review_checksum_mismatch', 409);
        const at = op.at.toISOString();
        const decision = { by: op.actor.personId, role: op.actor.assignment!.role, at, outcome, note: note!, ...(authority?.authorityReference ? { authorityReference: authority.authorityReference } : {}) };
        const set = { status: outcome === 'approved' ? 'approved' as const : 'returned' as const, decision, version: r.version + 1, history: [...r.history, entry(op.actor.personId, at, outcome === 'approved' ? 'approved' : 'returned')] };
        if (!await tx.update('festivalReviews', r.id, { version: r.version }, set)) throw new Retry();
        await notify(tx, s, f, 'plan_decided', found.officers.filter(p => p !== op.actor.personId), `${r.id}:${r.version}`, { subject: r, title: `After-action review ${outcome}: ${f.name}`, body: `${r.number} was ${outcome}. ${note}` });
        await tx.append(event(op, 'allowed', place!, r.id, { ...facts(f), review: r.id, reviewNumber: r.number, outcome, submittedBy: r.submittedBy ?? '', checksum: (r.checksum ?? '').slice(0, 16), authorityReference: redactText(authority?.authorityReference ?? ''), note: redactText(note!) }));
        return { review: { ...r, ...set } };
      });
    },
    // A finding's owner (or the executive officer) marks it done once the review is approved; the sealed figures and checksum never change.
    async completeFinding(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.review.finding');
      const r0 = typeof body.review === 'string' && uuidPattern.test(body.review) ? await store.get('festivalReviews', body.review) : null;
      const place = r0 ? placeOf(r0) : null, finding = r0?.findings.find(x => x.ref === body.finding);
      const own = !!place && !!finding && finding.owner === op.actor.personId && !!op.actor.assignment && op.actor.assignment.institution === r0!.institution;
      if (!own) await require(op, [P.configure], place, typeof body.review === 'string' ? body.review.slice(0, 64) : undefined);
      const f = (await store.get('festivals', r0!.festivalId))!;
      await gate(op, await templeOf(f.institution), place!);
      const note = text(body.note, 5, 300);
      if (!finding) return refuse(op, 'finding_not_found', 404, place!, r0!.id);
      if (r0!.status !== 'approved') return refuse(op, 'review_not_approved', 409, place!, r0!.id);
      if (!note) return refuse(op, 'reason_required', 400, place!, r0!.id);
      return guarded(op, place!, r0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals', ['not_requested', 'suspended']);
        const r = await tx.get('festivalReviews', r0!.id);
        const cur = r?.findings.find(x => x.ref === finding.ref);
        if (!r || !cur || cur.status === 'done') throw new Refusal('finding_already_done', 409);
        const at = op.at.toISOString();
        const findings = r.findings.map(x => x.ref === cur.ref ? { ...x, status: 'done' as const, doneAt: at, doneBy: op.actor.personId } : x);
        if (!await tx.update('festivalReviews', r.id, { version: r.version }, { findings, version: r.version + 1, history: [...r.history, entry(op.actor.personId, at, 'finding done', { finding: cur.ref, note: redactText(note) })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place!, r.id, { ...facts(f), review: r.id, reviewNumber: r.number, finding: cur.ref, note: redactText(note) }));
        return { review: { ...r, findings } };
      });
    },
    async review(session: string, festival: string) {
      const op = await operation(session, 'festival.review.read');
      const { doc, ref } = await loadFestival(festival);
      const place = doc ? placeOf(doc) : null;
      if (!place || !(full(op, place) || can(op, P.approve, place, readAs(op)))) return refuse(op, 'permission_denied', 403, place ?? undefined, place ? doc!.id : ref);
      const [review] = await store.find('festivalReviews', { festivalId: doc!.id }, 1);
      const eff = await ctx.settingsOf(await templeOf(doc!.institution));
      await store.record(event(op, 'allowed', place, doc!.id, { ...facts(doc!), review: review?.id ?? 'none' }));
      // A draft shows the figures as they stand now; a submitted review shows the figures fixed at submission.
      return { festival: doc!, review: review ?? null, live: review?.figures ? null : await reviewFigures(ctx, doc!, eff.settings, op.at), personId: op.actor.personId,
        can: { save: can(op, P.configure, place) && doc!.status === 'closed' && (!review || review.status === 'draft' || review.status === 'returned'), submit: can(op, P.configure, place) && review?.status === 'draft',
          decide: review?.status === 'pending' && review.submittedBy !== op.actor.personId && can(op, P.approve, place, { initiatorPersonId: review.submittedBy, amountMinor: 0 }), decideHeld: review?.status === 'pending' && can(op, P.approve, place, readAs(op)) } };
    },
  };
}
export type FestivalReviews = ReturnType<typeof makeFestivalReview>;
export { addDays, fingerprint, zoneBoard };
export type { Operation };

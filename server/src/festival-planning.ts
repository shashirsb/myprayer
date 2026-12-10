// Festival Control extensions, part 2 (pre-GCP batch 9): calendar-version impact review (M13-02, FV-5), demand forecasting from recorded history
// (M13-03, FV-6) and simulated referrals of incidents to outside agencies (M13-03, FV-7). Same context, gates, evidence and idempotency as
// src/festival-extensions.ts. The FE readiness check (src/festival.ts) consults the open review and the forecast before a plan goes live.
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { Refusal, Retry, addDays, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { Festival, HospitalityTx, RitualSource } from './hospitality-store.ts';
import type { CalendarFinding, CalendarSourceRef, FestivalCalendarReview, FestivalForecast, FestivalForecastRow, FestivalReferral } from './festival-extensions-store.ts';
import { P, entry, fingerprint, intOf, levelOf, systemActor } from './festival.ts';
import type { ExtensionCtx } from './festival-extensions.ts';
import { ageBandLabels, referralOutcomeLabels } from './festival-extensions-policy.ts';
import type { FestivalExtensionSettings } from './festival-extensions-policy.ts';
import { istDay } from './settlement.ts';

const MIN = 60_000, DAY = 86_400_000;
export const forecastMethod = 'history-peak-growth-v1';
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
const srcRef = (s: Pick<RitualSource, 'id' | 'number' | 'kind' | 'edition' | 'checksum'>): CalendarSourceRef => ({ sourceId: s.id, sourceNumber: s.number, kind: s.kind, edition: s.edition, checksum: s.checksum });
const reviewable = (f: Festival) => f.status === 'draft' || f.status === 'pending' || f.status === 'approved';
const familyOf = (code: string) => code.replace(/[-]?(\d{2}|\d{4})$/, '');

export function makeFestivalPlanning(x: ExtensionCtx) {
  const { store, core, full, people, notify, fresh, save, facts, systemEvent, templeOf, gates, festivalFor, deps, settingsOf, extSettings, loadFestival } = x;
  const { operation, event, refuse, require, guarded, placeOf, synthetic, can, activeIn, readAs, decide } = core;
  const keyOf = (v: unknown) => typeof v === 'string' && keyPattern.test(v) ? v : null;
  const xsOf = async (institution: string) => (await extSettings(await templeOf(institution))).settings as FestivalExtensionSettings;

  // ---- M13-02 detection: what changed in the calendar since the plan was dated from it. Null: nothing to review. ----
  async function detect(f: Festival) {
    const findings: CalendarFinding[] = [];
    let from: CalendarSourceRef | null = null, to: CalendarSourceRef | null = null, calendarShift: number | undefined;
    const ref = f.calendarRef;
    if (ref) {
      const old = await store.get('ritualSources', ref.sourceId);
      from = old ? srcRef(old) : { sourceId: ref.sourceId, sourceNumber: ref.sourceNumber, kind: ref.kind, edition: ref.edition, checksum: ref.checksum };
      let next: RitualSource | null = null;
      if (ref.kind === 'panchanga') {
        const adoption = await store.get('ritualAdoptions', f.institution);
        if (adoption && adoption.sourceId !== ref.sourceId) next = await store.get('ritualSources', adoption.sourceId);
      } else {
        const own = (await store.find('ritualSources', { scope: 'temple', institution: f.institution, kind: 'utsava', status: 'approved' }, 200))
          .filter(s => s.id !== ref.sourceId && s.entries.some(e => e.ref === ref.entryRef || (ref.festival && e.festival === ref.festival)))
          .filter(s => (s.decision?.at ?? s.proposedAt) > (old?.decision?.at ?? old?.proposedAt ?? ''))
          .sort((a, b) => (b.decision?.at ?? b.proposedAt).localeCompare(a.decision?.at ?? a.proposedAt));
        next = own[0] ?? null;
      }
      const oldEntry = old?.entries.find(e => e.ref === ref.entryRef);
      if (next && next.checksum !== ref.checksum) {
        to = srcRef(next);
        // Compare by festival name where the entry names one (entry refs are numbered per day, so a moved festival has new refs), else by ref.
        const oldDays = ref.festival && old ? old.entries.filter(e => e.festival === ref.festival).map(e => e.day).sort() : oldEntry ? [oldEntry.day] : [];
        const sameRef = next.entries.find(e => e.ref === ref.entryRef && (!ref.festival || e.festival === ref.festival));
        const newDays = ref.festival ? next.entries.filter(e => e.festival === ref.festival).map(e => e.day).sort() : sameRef ? [sameRef.day] : [];
        const fromDay = oldDays[0] ?? oldEntry?.day;
        if (!newDays.length) findings.push({ kind: 'removed', ref: ref.entryRef, ...(fromDay ? { fromDay } : {}), note: `${ref.festival ?? 'Entry ' + ref.entryRef} is not in ${next.number}.` });
        else if (newDays.join(',') === oldDays.join(',')) findings.push({ kind: 'unchanged', ref: ref.entryRef, ...(fromDay ? { fromDay } : {}), toDays: newDays, note: `${ref.festival ?? 'Entry ' + ref.entryRef} keeps its days (${newDays.join(', ')}) in ${next.number}.` });
        else {
          findings.push({ kind: 'moved', ref: ref.entryRef, ...(fromDay ? { fromDay } : {}), toDays: newDays, note: `${ref.festival ?? 'Entry ' + ref.entryRef} moves from ${oldDays.join(', ') || 'unknown'} to ${newDays.join(', ')} in ${next.number}.` });
          const diffs = oldDays.length === newDays.length ? newDays.map((d, i) => daysBetween(oldDays[i], d)) : [];
          if (diffs.length && diffs.every(x => x === diffs[0])) calendarShift = diffs[0];
        }
      } else if (old && old.status !== 'approved') {
        findings.push({ kind: 'removed', ref: ref.entryRef, ...(oldEntry ? { fromDay: oldEntry.day } : {}), note: `Calendar ${old.number} is no longer approved (${old.status}).` });
      }
    }
    // Processions tied to a ritual occurrence that was moved or cancelled (Module 11 reschedules and cancellations).
    for (const p of f.processions.filter(p => p.occurrenceNumber)) {
      const [o] = await store.find('ritualOccurrences', { institution: f.institution, number: p.occurrenceNumber });
      if (!o) continue;
      if (o.status === 'cancelled') findings.push({ kind: 'occurrence-cancelled', ref: o.number, fromDay: p.day, note: `Ritual ${o.number} linked to procession "${p.name}" was cancelled.` });
      else if (o.day !== p.day) findings.push({ kind: 'occurrence-moved', ref: o.number, fromDay: p.day, toDays: [o.day], note: `Ritual ${o.number} linked to procession "${p.name}" moved from ${p.day} to ${o.day}.` });
    }
    if (!findings.length) return null;
    const occurrence = findings.find(x => x.kind === 'occurrence-moved');
    const shift = calendarShift ?? (occurrence ? daysBetween(occurrence.fromDay!, occurrence.toDays![0]) : undefined);
    const signature = createHash('sha256').update(JSON.stringify([to?.sourceId ?? '-', to?.checksum ?? '-', findings.map(x => [x.kind, x.ref, x.fromDay ?? '', (x.toDays ?? []).join(',')])])).digest('hex').slice(0, 24);
    return { from, to, findings, shift, detectionKey: f.id + ':' + signature };
  }
  // Records a review (inside its own transaction) unless the same detection was already recorded or a review is open.
  async function openReview(f: Festival, d: NonNullable<Awaited<ReturnType<typeof detect>>>, by: string, synthetic: boolean, eventOf: (tx: HospitalityTx, r: FestivalCalendarReview) => Promise<void>) {
    return store.transact(async tx => {
      const [seen] = await tx.find('festivalCalendarReviews', { detectionKey: d.detectionKey });
      if (seen) return { review: seen, created: false };
      const [open] = await tx.find('festivalCalendarReviews', { openKey: f.id });
      if (open) return { review: open, created: false };
      const at = tx.now().toISOString(), seq = await tx.nextNumber(f.institution, 'FESTIVAL-FCR'), temple = await templeOf(f.institution);
      const impact = d.findings.some(x => x.kind !== 'unchanged');
      const r: FestivalCalendarReview = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, festivalNumber: f.number, number: `${temple.registryCode ?? f.institution}/FCR/${String(seq).padStart(6, '0')}`,
        seq, detectionKey: d.detectionKey, ...(impact ? { openKey: f.id } : {}), from: d.from, to: d.to, findings: d.findings, ...(d.shift !== undefined ? { suggestedShiftDays: d.shift } : {}),
        status: impact ? 'open' : 'resolved', ...(impact ? {} : { resolution: { action: 'keep' as const, by: systemActor, role: 'system', at, reason: 'The new calendar version does not change this plan\'s dates.' } }),
        detectedBy: by, detectedAt: at, version: 1, history: [entry(by, at, 'detected', { findings: d.findings.length, impact })], ...(synthetic ? { synthetic: true } : {}) };
      if (await tx.insert('festivalCalendarReviews', r) === 'duplicate') return { review: (await tx.find('festivalCalendarReviews', { detectionKey: d.detectionKey }))[0] ?? r, created: false };
      if (impact) {
        const temple2 = await templeOf(f.institution), s = (await settingsOf(temple2)).settings;
        await notify(tx, s, f, 'plan_decided', (await people(temple2, tx.now())).officers.filter(p => p !== by), r.id, { subject: { id: r.id, number: r.number }, title: `Calendar change affects ${f.name}`, body: `${r.number}: ${d.findings.filter(x => x.kind !== 'unchanged').map(x => x.note).join(' ')}`.slice(0, 600) });
      }
      await eventOf(tx, r);
      return { review: r, created: true };
    });
  }

  // ---- M13-03 forecast computation from the record (pure reads). ----
  async function computeForecast(f: Festival, xs: FestivalExtensionSettings) {
    const temple = await templeOf(f.institution), s = (await settingsOf(temple)).settings;
    const closed = (await store.find('festivals', { institution: f.institution, status: 'closed' }, 500)).filter(h => h.id !== f.id && h.endDay < f.startDay
      && ((f.calendarRef?.festival && h.calendarRef?.festival === f.calendarRef.festival) || familyOf(h.code) === familyOf(f.code)))
      .sort((a, b) => b.endDay.localeCompare(a.endDay)).slice(0, xs.historyFestivals);
    const peaks = await Promise.all(closed.map(async h => ({ h, counts: await store.find('festivalCounts', { festivalId: h.id }, 50000) })));
    const days: string[] = []; for (let d = f.startDay; d <= f.endDay; d = addDays(d, 1)) days.push(d);
    const rows: FestivalForecastRow[] = [];
    for (const [i, day] of days.entries()) for (const z of f.zones) {
      const samples: number[] = [];
      for (const { h, counts } of peaks) {
        const hz = h.zones.find(q => q.code === z.code) ?? h.zones.find(q => q.kind === z.kind);
        if (!hz) continue;
        const hDays: string[] = []; for (let d = h.startDay; d <= h.endDay; d = addDays(d, 1)) hDays.push(d);
        const onDay = hDays[Math.min(i, hDays.length - 1)];
        const zoneCounts = counts.filter(c => c.zone === hz.code);
        const dayCounts = zoneCounts.filter(c => istDay(new Date(c.at)) === onDay);
        const peak = Math.max(0, ...(dayCounts.length ? dayCounts : zoneCounts).map(c => c.count));
        if (!zoneCounts.length) continue;
        samples.push(hz.code === z.code ? peak : Math.round(peak * z.capacity / Math.max(hz.capacity, 1)));
      }
      const basis = samples.length ? 'history' as const : 'default' as const;
      const expectedPeak = basis === 'history' ? Math.round(Math.max(...samples) * (100 + xs.growthPercent) / 100) : Math.round(z.capacity * xs.defaultLoadPercent / 100);
      const { percent, level } = levelOf(expectedPeak, z.capacity, undefined, s);
      const safe = Math.floor(s.maxGatePerHour * (100 - s.headroomPercent) / 100);
      rows.push({ day, zone: z.code, zoneKind: z.kind, capacity: z.capacity, expectedPeak, percent, level, basis, samples: samples.length,
        recommendedPerHour: z.kind === 'gate' ? Math.min(safe, Math.max(100, Math.ceil(expectedPeak / 50) * 50)) : null, recommendedMarshals: Math.max(1, Math.ceil(expectedPeak / xs.peoplePerMarshal)) });
    }
    const inputs = { method: forecastMethod, history: peaks.map(({ h, counts }) => [h.id, counts.length, Math.max(0, ...counts.map(c => c.count))]), zones: f.zones.map(z => [z.code, z.kind, z.capacity]), days,
      growth: xs.growthPercent, defaultLoad: xs.defaultLoadPercent, perMarshal: xs.peoplePerMarshal, amber: s.amberPercent, red: s.redPercent };
    return { rows, history: closed.map(h => ({ festivalId: h.id, number: h.number, code: h.code })), inputsChecksum: createHash('sha256').update(JSON.stringify(inputs)).digest('hex'),
      expectedPeakTotal: days.reduce((m, d) => Math.max(m, rows.filter(r => r.day === d).reduce((n, r) => n + r.expectedPeak, 0)), 0) };
  }
  // Forecast against what happened (closed or live festivals): actual peak per day and zone, error in percent of the forecast.
  async function accuracy(f: Festival, fc: FestivalForecast) {
    const counts = await store.find('festivalCounts', { festivalId: f.id }, 50000);
    const rows = fc.rows.map(r => {
      const list = counts.filter(c => c.zone === r.zone && istDay(new Date(c.at)) === r.day);
      const actual = list.length ? Math.max(...list.map(c => c.count)) : null;
      return { day: r.day, zone: r.zone, forecast: r.expectedPeak, actual, errorPercent: actual === null ? null : Math.round((actual - r.expectedPeak) * 1000 / Math.max(r.expectedPeak, 1)) / 10 };
    });
    const known = rows.filter(r => r.errorPercent !== null);
    return { rows, meanAbsErrorPercent: known.length ? Math.round(known.reduce((n, r) => n + Math.abs(r.errorPercent!), 0) * 10 / known.length) / 10 : null };
  }

  // ---- FE readiness hooks: an open calendar review (FV-5) and a missing forecast (FV-6) block going live where the rules say so. ----
  x.readinessHooks.push(async (f, _at, phase) => {
    if (phase !== 'live') return [];
    const xs = await xsOf(f.institution), out: { code: string; text: string }[] = [];
    if (xs.calendarReviewBlocksLive) {
      const [open] = await store.find('festivalCalendarReviews', { openKey: f.id }, 1);
      if (open) out.push({ code: 'calendar_review_open', text: `Calendar change review ${open.number} is still open.` });
    }
    if (xs.forecastRequiredForLive && !(await store.find('festivalForecasts', { currentKey: f.id }, 1)).length) out.push({ code: 'forecast_required', text: 'Prepare a demand forecast before going live.' });
    return out;
  });

  // ---- Referral sending (adapter outside any transaction; FV-7). ----
  async function sendReferral(id: string) {
    const r0 = await store.get('festivalReferrals', id);
    if (!r0 || (r0.status !== 'sending' && r0.status !== 'failed')) return r0;
    const xs = await xsOf(r0.institution);
    if (r0.status === 'failed' && r0.attempts >= xs.referralMaxAttempts) return r0;
    let ok: { ref: string; acknowledged?: boolean } | null = null, error = '';
    if (!deps.agency) error = 'agency_channel_not_configured';
    else try { ok = await deps.agency.send({ institution: r0.institution, agency: r0.agency, referral: r0.number, incident: r0.incidentNumber, category: r0.category, ...(r0.zone ? { zone: r0.zone } : {}), ageBand: r0.ageBand, summary: r0.summary }); }
    catch (e) { error = String((e as Error).message ?? e).slice(0, 80); }
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await store.transact(async tx => {
          const r = await tx.get('festivalReferrals', id);
          if (!r || (r.status !== 'sending' && r.status !== 'failed')) return r;
          const at = tx.now(), iso = at.toISOString(), attempts = r.attempts + 1;
          const set: Partial<FestivalReferral> = ok ? { status: ok.acknowledged ? 'acknowledged' : 'sent', ref: ok.ref, sentAt: iso, ackDueAt: new Date(at.getTime() + xs.referralAckMinutes * MIN).toISOString(), attempts,
            ...(ok.acknowledged ? { ack: { at: iso, ref: ok.ref, via: 'agency' as const } } : {}) }
            : { status: 'failed', attempts, lastError: error, ...(attempts < xs.referralMaxAttempts && error !== 'agency_channel_not_configured' ? { nextAttemptAt: new Date(at.getTime() + 60_000 * attempts).toISOString() } : {}) };
          if (!await tx.update('festivalReferrals', id, { version: r.version }, { ...set, version: r.version + 1, history: [...r.history, entry(systemActor, iso, ok ? (ok.acknowledged ? 'sent and acknowledged' : 'sent') : 'send failed', ok ? { ref: ok.ref } : { error })] }, ok ? ['lastError', 'nextAttemptAt'] : [])) throw new Retry();
          await tx.append(systemEvent('festival.referral.send', r.institution, r.jurisdiction, r.id, at, { referral: r.id, referralNumber: r.number, agency: r.agency, outcome: ok ? 'sent' : 'failed', attempt: attempts, ...(ok ? { ref: ok.ref, acknowledged: !!ok.acknowledged } : { error }) }));
          return { ...r, ...set, version: r.version + 1 } as FestivalReferral;
        });
      } catch (e) { if (!(e instanceof Retry)) throw e; }
    }
    return store.get('festivalReferrals', id);
  }

  return {
    // =========================================================================================================================================
    // M13-02 Scan one festival (executive officer or control room), or every reviewable festival in the sweep.
    async scanCalendar(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.calendar.scan');
      const { f, place } = await festivalFor(op, body.festival, [P.configure, P.control]);
      if (!reviewable(f)) return refuse(op, 'festival_not_reviewable', 409, place, f.id, { status: f.status });
      const d = await detect(f);
      if (!d) { await store.record(event(op, 'allowed', place, f.id, { ...facts(f), findings: 0 })); return { review: null, created: false, findings: 0 }; }
      try {
        const r = await openReview(f, d, op.actor.personId, !!op.actor.synthetic, (tx, rv) => tx.append(event(op, 'allowed', place, rv.id, { ...facts(f), review: rv.id, reviewNumber: rv.number, findings: rv.findings.length, impact: rv.status === 'open', ...(rv.to ? { toSource: rv.to.sourceNumber } : {}) })));
        if (!r.created) await store.record(event(op, 'allowed', place, r.review.id, { ...facts(f), review: r.review.id, reviewNumber: r.review.number, replayed: true }));
        return { ...r, findings: d.findings.length };
      } catch (e) { if (e instanceof Refusal) return refuse(op, e.message, e.status, place, f.id); throw e; }
    },
    async resolveCalendar(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.calendar.resolve');
      const r0 = typeof body.review === 'string' && uuidPattern.test(body.review) ? await store.get('festivalCalendarReviews', body.review) : null;
      await require(op, [P.configure], r0 ? placeOf(r0) : null, typeof body.review === 'string' ? body.review.slice(0, 64) : undefined);
      const { f, place, s, x: xs } = await festivalFor(op, r0!.festivalId, [P.configure]);
      const action = body.action === 'keep' || body.action === 'realign' ? body.action as 'keep' | 'realign' : null, reason = text(body.reason, 5, 300);
      const signed = action !== 'realign' ? null : typeof body.shiftDays === 'number' && Number.isSafeInteger(body.shiftDays) ? body.shiftDays
        : typeof body.shiftDays === 'string' && /^[+-]?\d{1,3}$/.test(body.shiftDays.trim()) ? Number(body.shiftDays.trim()) : null;
      const invalid = !action ? 'invalid_action' : !reason ? 'reason_required' : r0!.status !== 'open' ? 'review_not_open' : action === 'realign' && (!signed || Math.abs(signed) > xs.maxRealignDays) ? 'invalid_shift'
        : action === 'realign' && !reviewable(f) ? 'festival_not_reviewable' : action === 'realign' && addDays(f.startDay, signed!) < istDay(op.at) ? 'realign_into_past' : null;
      if (invalid) return refuse(op, invalid, invalid === 'review_not_open' || invalid === 'festival_not_reviewable' || invalid === 'realign_into_past' ? 409 : 400, place, r0!.id, { field: invalid });
      if (action === 'realign') {
        const shifts = (await store.find('festivalShifts', { festivalId: f.id }, 5000)).filter(sh => sh.status !== 'cancelled');
        if (shifts.length) return refuse(op, 'realign_blocked_by_shifts', 409, place, r0!.id, { shifts: shifts.length });
      }
      return guarded(op, place, r0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals', ['not_requested', 'suspended']);
        const r = await tx.get('festivalCalendarReviews', r0!.id);
        if (!r || r.status !== 'open') throw new Refusal('review_not_open', 409);
        const at = op.at.toISOString(), resolution = { action: action!, by: op.actor.personId, role: op.actor.assignment!.role, at, reason: reason!, ...(action === 'realign' ? { shiftDays: signed! } : {}) };
        let festivalStatus = f.status;
        if (action === 'realign') {
          const cur = await fresh(tx, f.id, intOf(body.version));
          if (!reviewable(cur)) throw new Refusal('festival_not_reviewable', 409);
          const mv = (d: string) => addDays(d, signed!);
          const nextSource = r.to ? await tx.get('ritualSources', r.to.sourceId) : null;
          const entryNow = nextSource && cur.calendarRef ? nextSource.entries.find(e => e.ref === cur.calendarRef!.entryRef) ?? nextSource.entries.find(e => e.festival && e.festival === cur.calendarRef!.festival && e.day === mv(cur.startDay)) : null;
          const calendarRef = cur.calendarRef && nextSource && entryNow ? { ...cur.calendarRef, sourceId: nextSource.id, sourceNumber: nextSource.number, edition: nextSource.edition, checksum: nextSource.checksum, entryRef: entryNow.ref } : cur.calendarRef;
          festivalStatus = 'draft';
          await save(tx, cur, { startDay: mv(cur.startDay), endDay: mv(cur.endDay), processions: cur.processions.map(p => ({ ...p, day: mv(p.day) })), gates: cur.gates.map(g => ({ ...g, day: mv(g.day) })),
            meals: cur.meals.map(m => ({ ...m, day: mv(m.day) })), ...(calendarRef ? { calendarRef } : {}), status: festivalStatus }, 'realigned to calendar', op.actor.personId, at, { shiftDays: signed!, review: r.number, ...(cur.status !== 'draft' ? { backToDraft: true } : {}) });
        }
        const needsSecond = action === 'keep' && xs.keepNeedsConfirmation;
        const status = needsSecond ? 'awaiting-confirmation' as const : 'resolved' as const;
        if (!await tx.update('festivalCalendarReviews', r.id, { version: r.version }, { status, resolution, version: r.version + 1, history: [...r.history, entry(op.actor.personId, at, action === 'keep' ? 'keep proposed' : 'realigned', action === 'realign' ? { shiftDays: signed! } : undefined)] }, status === 'resolved' ? ['openKey'] : [])) throw new Retry();
        if (needsSecond) await notify(tx, s, f, 'plan_submitted', (await people(await templeOf(f.institution), op.at)).approvers.filter(p => p !== op.actor.personId), r.id + ':keep', { subject: { id: r.id, number: r.number }, title: `Confirm keeping ${f.name} unchanged`, body: `${r.number}: the executive officer proposes to keep the plan despite the calendar change.` });
        await tx.append(event(op, 'allowed', place, r.id, { ...facts(f), review: r.id, reviewNumber: r.number, action: action!, status, ...(action === 'realign' ? { shiftDays: signed!, festivalStatus } : {}), reason: redactText(reason!) }));
        return { review: { ...r, status, resolution, version: r.version + 1 }, festivalStatus };
      });
    },
    async confirmCalendar(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.calendar.confirm');
      const r0 = typeof body.review === 'string' && uuidPattern.test(body.review) ? await store.get('festivalCalendarReviews', body.review) : null;
      const place = r0 ? placeOf(r0) : null, initiator = r0?.resolution?.by, extra = { initiatorPersonId: initiator, amountMinor: 0 };
      if (r0 && initiator === op.actor.personId && can(op, P.approve, place!, { ...extra, initiatorPersonId: initiator + ':other' })) return refuse(op, 'self_review_refused', 403, place!, r0.id);
      await require(op, [P.approve], place, typeof body.review === 'string' ? body.review.slice(0, 64) : undefined, extra);
      const { f } = await festivalFor(op, r0!.festivalId, [P.approve], extra);
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, note = text(body.note, 5, 300);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place!, r0!.id);
      if (r0!.status !== 'awaiting-confirmation') return refuse(op, 'review_not_awaiting_confirmation', 409, place!, r0!.id, { status: r0!.status });
      const authority = decide(op, P.approve, place!, extra);
      return guarded(op, place!, r0!.id, async tx => {
        const r = await tx.get('festivalCalendarReviews', r0!.id);
        if (!r || r.status !== 'awaiting-confirmation') throw new Refusal('review_not_awaiting_confirmation', 409);
        const at = op.at.toISOString(), confirmation = { by: op.actor.personId, role: op.actor.assignment!.role, at, outcome: outcome!, note: note! };
        const status = outcome === 'approved' ? 'resolved' as const : 'open' as const;
        if (!await tx.update('festivalCalendarReviews', r.id, { version: r.version }, { status, confirmation, version: r.version + 1, history: [...r.history, entry(op.actor.personId, at, outcome === 'approved' ? 'keep confirmed' : 'keep returned')] }, status === 'resolved' ? ['openKey'] : ['resolution'])) throw new Retry();
        await tx.append(event(op, 'allowed', place!, r.id, { ...facts(f), review: r.id, reviewNumber: r.number, outcome: outcome!, proposedBy: r.resolution?.by ?? '', note: redactText(note!), ...(authority?.authorityReference ? { authorityReference: authority.authorityReference } : {}) }));
        return { review: { ...r, status, confirmation, version: r.version + 1, ...(status === 'open' ? { resolution: undefined } : {}) } };
      });
    },

    // =========================================================================================================================================
    // M13-03 Demand forecast: prepare a numbered revision (executive officer or control room); preview without saving.
    async previewForecast(session: string, id: string) {
      const op = await operation(session, 'festival.forecast.preview');
      const { f, place, x: xs } = await festivalFor(op, id, [P.configure, P.control]);
      const c = await computeForecast(f, xs);
      await store.record(event(op, 'allowed', place, f.id, { ...facts(f), method: forecastMethod, history: c.history.length, rows: c.rows.length }));
      return { festival: { id: f.id, number: f.number, name: f.name }, method: forecastMethod, ...c };
    },
    async prepareForecast(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.forecast.prepare');
      const { f, place, x: xs } = await festivalFor(op, body.festival, [P.configure, P.control]);
      const requestKey = keyOf(body.requestKey), note = body.note === undefined || body.note === '' ? undefined : text(body.note, 5, 250);
      const invalid = !requestKey ? 'request_key_required' : f.status === 'closed' || f.status === 'cancelled' ? 'festival_finished' : !f.zones.length ? 'zones_required' : note === null ? 'invalid_note' : null;
      if (invalid) return refuse(op, invalid, invalid === 'festival_finished' ? 409 : 400, place, f.id, { field: invalid });
      const c = await computeForecast(f, xs);
      return guarded(op, place, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals', ['not_requested', 'suspended']);
        const [seen] = await tx.find('festivalForecasts', { institution: f.institution, requestKey });
        if (seen) {
          if (seen.preparedBy !== op.actor.personId || seen.festivalId !== f.id) throw new Refusal('request_key_reused', 409);
          return { forecast: seen, replayed: true };
        }
        const all = await tx.find('festivalForecasts', { festivalId: f.id });
        const prior = all.find(p => p.currentKey);
        if (prior && !await tx.update('festivalForecasts', prior.id, { currentKey: f.id }, {}, ['currentKey'])) throw new Retry();
        const at = op.at.toISOString(), seq = await tx.nextNumber(f.institution, 'FESTIVAL-FFC'), temple = await templeOf(f.institution);
        const fc: FestivalForecast = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, number: `${temple.registryCode ?? f.institution}/FFC/${String(seq).padStart(6, '0')}`, seq,
          requestKey: requestKey!, revision: all.reduce((m, p) => Math.max(m, p.revision), 0) + 1, method: forecastMethod, inputsChecksum: c.inputsChecksum, history: c.history, rows: c.rows, expectedPeakTotal: c.expectedPeakTotal,
          currentKey: f.id, preparedBy: op.actor.personId, preparedRole: op.actor.assignment!.role, preparedAt: at, ...(note ? { note } : {}), ...synthetic(op) };
        if (await tx.insert('festivalForecasts', fc) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, fc.id, { ...facts(f), forecast: fc.id, forecastNumber: fc.number, revision: fc.revision, method: forecastMethod, inputsChecksum: c.inputsChecksum.slice(0, 16), history: c.history.length,
          red: c.rows.filter(r => r.level === 'red').length, amber: c.rows.filter(r => r.level === 'amber').length, defaultBasis: c.rows.filter(r => r.basis === 'default').length }));
        return { forecast: fc, replayed: false };
      });
    },

    // =========================================================================================================================================
    // M13-03 Referrals: refer an incident (control room), retry, record acknowledgement (agency simulator or manual) and outcome.
    async refer(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.referral.create');
      const i0 = typeof body.incident === 'string' && uuidPattern.test(body.incident) ? await store.get('festivalIncidents', body.incident) : null;
      await require(op, [P.control], i0 ? placeOf(i0) : null, typeof body.incident === 'string' ? body.incident.slice(0, 64) : undefined);
      const { f, place, x: xs } = await festivalFor(op, i0!.festivalId, [P.control]);
      const requestKey = keyOf(body.requestKey), agency = typeof body.agency === 'string' && xs.referralAgencies.includes(body.agency) ? body.agency : null;
      const ageBand = typeof body.ageBand === 'string' && ageBandLabels.some(([k]) => k === body.ageBand) ? body.ageBand : 'unknown', summary = text(body.summary, 5, 200);
      const invalid = !requestKey ? 'request_key_required' : !agency ? 'agency_not_allowed' : !summary ? 'summary_required' : !xs.referralCategories.includes(i0!.category) ? 'category_not_referable'
        : i0!.status === 'resolved' ? 'incident_resolved' : f.status !== 'live' ? 'festival_not_live' : null;
      if (invalid) return refuse(op, invalid, invalid === 'incident_resolved' || invalid === 'festival_not_live' || invalid === 'category_not_referable' ? 409 : 400, place, i0!.id, { field: invalid });
      // Phone numbers, ID numbers and e-mail addresses are refused in the summary (the form also asks for no names); it never enters the evidence chain.
      if (/\d[\d\s-]{5,}\d|[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(summary!)) return refuse(op, 'summary_has_personal_data', 400, place, i0!.id, { field: 'summary' });
      const clean = summary!, print = fingerprint({ i: i0!.id, agency, ageBand, clean });
      const r = await guarded(op, place, i0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const [seen] = await tx.find('festivalReferrals', { institution: f.institution, requestKey });
        if (seen) {
          if (seen.referredBy !== op.actor.personId || seen.fingerprint !== print) throw new Refusal('request_key_reused', 409);
          return { referral: seen, replayed: true };
        }
        const open = (await tx.find('festivalReferrals', { incidentId: i0!.id })).filter(x => x.agency === agency && x.status !== 'closed');
        if (open.length) throw new Refusal('referral_already_open', 409, { referralNumber: open[0].number });
        const at = op.at.toISOString(), seq = await tx.nextNumber(f.institution, 'FESTIVAL-FRF'), temple = await templeOf(f.institution);
        const ref: FestivalReferral = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, number: `${temple.registryCode ?? f.institution}/FRF/${String(seq).padStart(6, '0')}`, seq,
          requestKey: requestKey!, fingerprint: print, incidentId: i0!.id, incidentNumber: i0!.number, category: i0!.category, ...(i0!.zone ? { zone: i0!.zone } : {}), agency: agency!, ageBand, summary: clean,
          status: 'sending', attempts: 0, referredBy: op.actor.personId, referredRole: op.actor.assignment!.role, referredAt: at, version: 1, history: [entry(op.actor.personId, at, 'referred', { agency: agency! })], ...synthetic(op) };
        if (await tx.insert('festivalReferrals', ref) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, ref.id, { ...facts(f), referral: ref.id, referralNumber: ref.number, incident: i0!.id, incidentNumber: i0!.number, agency: agency!, category: i0!.category, ageBand }));
        return { referral: ref, replayed: false };
      });
      if (r.replayed) return r;
      return { referral: (await sendReferral(r.referral.id)) ?? r.referral, replayed: false };
    },
    async referralStep(session: string, body: Record<string, unknown>, step: 'retry' | 'acknowledge' | 'outcome' | 'simulate-ack') {
      const op = await operation(session, 'festival.referral.' + step);
      const r0 = typeof body.referral === 'string' && uuidPattern.test(body.referral) ? await store.get('festivalReferrals', body.referral) : null;
      await require(op, [P.control], r0 ? placeOf(r0) : null, typeof body.referral === 'string' ? body.referral.slice(0, 64) : undefined);
      const { f, place, x: xs } = await festivalFor(op, r0!.festivalId, [P.control]);
      if (step === 'retry') {
        if (r0!.status !== 'failed') return refuse(op, 'referral_not_failed', 409, place, r0!.id, { status: r0!.status });
        if (r0!.attempts >= xs.referralMaxAttempts * 2) return refuse(op, 'referral_attempts_exhausted', 409, place, r0!.id);
        await store.record(event(op, 'allowed', place, r0!.id, { ...facts(f), referral: r0!.id, referralNumber: r0!.number, attempt: r0!.attempts + 1 }));
        return { referral: (await sendReferral(r0!.id)) ?? r0 };
      }
      if (step === 'simulate-ack' && (!x.simulatorOn || !deps.agency)) return refuse(op, 'simulator_unavailable', 409, place, r0!.id);
      const reference = step === 'acknowledge' ? text(body.reference, 3, 60) : null, outcome = typeof body.outcome === 'string' && referralOutcomeLabels.some(([k]) => k === body.outcome) ? body.outcome : null, note = text(body.note, 5, 250);
      const invalid = step === 'acknowledge' ? (!reference ? 'reference_required' : !['sent', 'failed'].includes(r0!.status) ? 'referral_not_awaiting_ack' : null)
        : step === 'simulate-ack' ? (r0!.status !== 'sent' ? 'referral_not_awaiting_ack' : null)
        : !outcome ? 'invalid_outcome' : !note ? 'reason_required' : !['sent', 'acknowledged'].includes(r0!.status) ? 'referral_not_open' : null;
      if (invalid) return refuse(op, invalid, invalid.startsWith('referral_') ? 409 : 400, place, r0!.id, { field: invalid });
      return guarded(op, place, r0!.id, async tx => {
        const r = await tx.get('festivalReferrals', r0!.id);
        if (!r || r.version !== r0!.version) throw new Refusal('referral_changed_meanwhile', 409);
        const at = op.at.toISOString();
        const set: Partial<FestivalReferral> = step === 'outcome' ? { status: 'closed', outcome: { code: outcome!, note: note!, by: op.actor.personId, at } }
          : { status: 'acknowledged', ack: { at, ref: step === 'acknowledge' ? reference! : r.ref!, via: step === 'acknowledge' ? 'manual' : 'agency', ...(step === 'acknowledge' ? { by: op.actor.personId } : {}) } };
        if (!await tx.update('festivalReferrals', r.id, { version: r.version }, { ...set, version: r.version + 1, history: [...r.history, entry(op.actor.personId, at, step === 'outcome' ? 'closed' : 'acknowledged', step === 'outcome' ? { outcome: outcome! } : { via: set.ack!.via })] }, step === 'outcome' ? [] : ['nextAttemptAt'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, r.id, { ...facts(f), referral: r.id, referralNumber: r.number, agency: r.agency, ...(step === 'outcome' ? { outcome: outcome!, note: redactText(note!) } : { via: set.ack!.via, minutes: Math.round((Date.parse(at) - Date.parse(r.referredAt)) / MIN) }) }));
        return { referral: { ...r, ...set, version: r.version + 1 } as FestivalReferral };
      });
    },

    // =========================================================================================================================================
    // Reads for the planning panel.
    async overview(session: string, id: string) {
      const op = await operation(session, 'festival.planning.read');
      const { doc, ref } = await loadFestival(id);
      const place = doc ? placeOf(doc) : null;
      if (!place || !full(op, place)) await require(op, [P.read[0], P.read[1], P.read[2]], place, ref, readAs(op));
      const f = doc!, temple = await templeOf(f.institution), xs = (await extSettings(temple)).settings as FestivalExtensionSettings;
      const [reviews, forecasts, referrals, incidents] = await Promise.all([store.find('festivalCalendarReviews', { festivalId: f.id }, 200), store.find('festivalForecasts', { festivalId: f.id }, 200),
        store.find('festivalReferrals', { festivalId: f.id }, 2000), store.find('festivalIncidents', { festivalId: f.id }, 5000)]);
      const current = forecasts.find(x => x.currentKey) ?? null;
      const pending = reviewable(f) ? await detect(f) : null;
      await store.record(event(op, 'allowed', place!, f.id, { ...facts(f), reviews: reviews.length, forecasts: forecasts.length, referrals: referrals.length }));
      return { festival: f, temple: { id: temple.id, name: temple.name, code: temple.registryCode }, personId: op.actor.personId, today: istDay(op.at), settings: xs,
        reviews: reviews.sort((a, b) => b.detectedAt.localeCompare(a.detectedAt)), detected: pending ? { findings: pending.findings, to: pending.to, shift: pending.shift ?? null, recorded: reviews.some(r => r.detectionKey === pending.detectionKey) } : null,
        forecasts: forecasts.sort((a, b) => b.revision - a.revision), current, accuracy: current && (f.status === 'live' || f.status === 'closed') ? await accuracy(f, current) : null,
        referrals: referrals.sort((a, b) => b.referredAt.localeCompare(a.referredAt)).map(r => ({ ...r, overdue: r.status === 'sent' && !!r.ackDueAt && op.at.getTime() > Date.parse(r.ackDueAt) })),
        incidents: incidents.filter(i => i.status !== 'resolved' && xs.referralCategories.includes(i.category)).map(i => ({ id: i.id, number: i.number, category: i.category, severity: i.severity, zone: i.zone ?? null })),
        can: { configure: can(op, P.configure, place!), control: can(op, P.control, place!), approve: can(op, P.approve, place!, readAs(op)), simulator: x.simulatorOn && !!deps.agency },
        events: await x.lineageEvents(f.institution, new Set([f.id, ...reviews.map(r => r.id), ...forecasts.map(r => r.id), ...referrals.map(r => r.id),
          // Incidents carry the referral refusals (a summary with personal data is refused against its incident).
          ...incidents.map(i => i.id)])) };
    },
    // Sweep: calendar scans of reviewable festivals, referral retries, overdue acknowledgements escalated to the executive officer.
    async sweep(limit = 200) {
      const at = core.clock(), counts = { scanned: 0, reviews: 0, retried: 0, escalated: 0 };
      for (const f of (await store.find('festivals', { status: ['draft', 'pending', 'approved'] }, limit)).filter(f => f.calendarRef || f.processions.some(p => p.occurrenceNumber))) {
        counts.scanned++;
        const d = await detect(f);
        if (!d) continue;
        const r = await openReview(f, d, systemActor, !!f.synthetic, (tx, rv) => tx.append(systemEvent('festival.calendar.scan', f.institution, f.jurisdiction, rv.id, at, { ...facts(f), review: rv.id, reviewNumber: rv.number, findings: rv.findings.length, impact: rv.status === 'open' })));
        if (r.created) counts.reviews++;
      }
      for (const r of await store.find('festivalReferrals', { status: 'failed' }, limit)) {
        if (!r.nextAttemptAt || Date.parse(r.nextAttemptAt) > at.getTime()) continue;
        await sendReferral(r.id); counts.retried++;
      }
      for (const r of await store.find('festivalReferrals', { status: 'sent' }, limit)) {
        if (!r.ackDueAt || Date.parse(r.ackDueAt) > at.getTime() || (r.escalation?.level ?? 0) >= 1) continue;
        const temple = await templeOf(r.institution), s = (await settingsOf(temple)).settings, ppl = await people(temple, at);
        await store.transact(async tx => {
          const cur = await tx.get('festivalReferrals', r.id), f = await tx.get('festivals', r.festivalId);
          if (!cur || !f || cur.version !== r.version || cur.status !== 'sent') return;
          const iso = at.toISOString();
          if (!await tx.update('festivalReferrals', r.id, { version: r.version }, { escalation: { level: 1, at: iso }, version: r.version + 1, history: [...r.history, entry(systemActor, iso, 'escalated', { level: 1 })] })) return;
          await notify(tx, s, f, 'incident_escalated', [...ppl.control, ...ppl.officers], `${r.id}:ack`, { subject: { id: r.id, number: r.number }, title: `Referral ${r.number} not acknowledged`, body: `${f.name}: ${r.agency} has not acknowledged referral ${r.number} (incident ${r.incidentNumber}).` });
          await tx.append(systemEvent('festival.referral.escalate', r.institution, r.jurisdiction, r.id, at, { ...facts(f), referral: r.id, referralNumber: r.number, agency: r.agency, level: 1 }));
        });
        counts.escalated++;
      }
      return counts;
    },
    detect, computeForecast,
  };
}
export type FestivalPlanning = ReturnType<typeof makeFestivalPlanning>;
// Ministry figures (FE-11 style: counts only, no text, names or phone numbers) for one temple.
export async function ministryExtensionFigures(store: ExtensionCtx['store'], institution: string) {
  const [broadcasts, announcements, sales, closes, feeds, reviews, referrals] = await Promise.all([store.find('festivalBroadcasts', { institution }, 5000), store.find('festivalAnnouncements', { institution }, 20000),
    store.find('festivalSales', { institution }, 200000), store.find('festivalCounterCloses', { institution }, 20000), store.find('festivalFeeds', { institution }, 2000),
    store.find('festivalCalendarReviews', { institution }, 2000), store.find('festivalReferrals', { institution }, 20000)]);
  const by = <T>(list: T[], k: (t: T) => string) => list.reduce((m, t) => { m[k(t)] = (m[k(t)] ?? 0) + 1; return m; }, {} as Record<string, number>);
  return { broadcasts: broadcasts.length, devoteeMessages: broadcasts.reduce((n, b) => n + b.queued, 0), announcements: by(announcements, a => a.status), emergencyAnnouncements: announcements.filter(a => a.priority === 'emergency').length,
    salesMinor: sales.filter(s => s.status !== 'voided').reduce((n, s) => n + s.totalMinor, 0), sales: sales.filter(s => s.status !== 'voided').length, voids: sales.filter(s => s.status === 'voided').length,
    variances: closes.filter(c => c.status !== 'balanced').length, feeds: feeds.length, feedGaps: feeds.reduce((n, d) => n + d.gaps, 0), openCalendarReviews: reviews.filter(r => r.status !== 'resolved').length,
    referrals: by(referrals, r => r.agency), referralsUnacknowledged: referrals.filter(r => r.status === 'sent' || r.status === 'failed').length };
}

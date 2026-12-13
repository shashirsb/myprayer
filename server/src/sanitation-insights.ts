import { itmsIdentity } from './temple-profile.ts';
// Sanitation insights (pre-GCP batch 8, M12-01) on the module 12 records (src/sanitation.ts): the location report (every place named on the
// temple's cleaning areas, with its rounds, inspections, failures, actions, rooms on hold and repeat failures) and the repeat-failure metric
// (a checklist item of one area failing in at least SX-1 repeatThreshold different rounds within the rolling window). Temple readers get both,
// with a CSV export; Ministry readers in scope get the same figures without names, notes or photos (and location labels only when SX-2
// allows). New repeats are told once to the temple's sanitation supervisors and executive officers (in-app, from the sweep), except in
// production while SX-1 is undecided. Reads only: no record of module 12 is changed. Every read is evidenced.
import { createHash, randomUUID } from 'node:crypto';
import type { EvidenceInput } from './evidence.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import { addDays, hospitalityCore, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, RitualNotification, SanitationAction, SanitationArea, SanitationRound } from './hospitality-store.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion } from './roles.ts';
import type { Assignment } from './roles.ts';
import { actionOverdue, roundOverdue } from './sanitation.ts';
import type { SanitationWorkforce } from './sanitation.ts';
import { sanitationInsightFamily } from './sanitation-insights-policy.ts';
import type { SanitationInsightSettings } from './sanitation-insights-policy.ts';
import { sanitationPolicy, sanitationSettings } from './sanitation-policy.ts';
import type { SanitationSettings } from './sanitation-policy.ts';
import { istDay } from './settlement.ts';
import { toCsv } from './ritual-ops.ts';

export type SanitationInsightsOptions = HospitalityOptions & { workforce?: SanitationWorkforce };
const P = sanitationPolicy.permissions;
const systemActor = 'system:sanitation-insights';
const finished = (r: Pick<SanitationRound, 'status'>) => r.status === 'closed' || r.status === 'cancelled';
const current = (a: Assignment, at: Date) => !a.revoked && new Date(a.validFrom) <= at && (!a.validUntil || new Date(a.validUntil) > at);
// Locations group areas by the place named on them (case and spacing ignored); the label shown is the first spelling met.
export const locationKey = (location: string) => location.trim().toLowerCase().replace(/\s+/g, ' ');

export type RepeatFailure = { areaId: string; areaCode: string; location: string; checklistCode: string; ref: string; item: string; failures: number; rounds: { number: string; day: string; severity: string; kind: string }[];
  lastRoundId: string; lastDay: string; critical: boolean };
// Repeat failures among the given rounds: failed results of the chosen inspection kinds, counted once per round, per area and checklist item.
export function repeatFailures(rounds: SanitationRound[], areas: Pick<SanitationArea, 'id' | 'code' | 'location'>[], s: Pick<SanitationInsightSettings, 'repeatThreshold' | 'repeatScopes'>) {
  const byKey = new Map<string, { round: SanitationRound; severity: string; kind: string }[]>();
  for (const r of rounds) {
    if (r.status === 'cancelled') continue;
    const failed = new Map<string, { severity: string; kind: string }>();
    for (const i of r.inspections.filter(x => s.repeatScopes.includes(x.kind))) for (const x of i.results.filter(y => y.result === 'fail')) {
      const prev = failed.get(x.ref);
      if (!prev || x.severity === 'critical') failed.set(x.ref, { severity: x.severity ?? 'minor', kind: i.kind });
    }
    for (const [ref, f] of failed) {
      const key = `${r.areaId}|${r.checklistCode}|${ref}`;
      byKey.set(key, [...(byKey.get(key) ?? []), { round: r, ...f }]);
    }
  }
  const out: RepeatFailure[] = [];
  let failingPairs = 0;
  for (const [key, list] of byKey) {
    failingPairs++;
    if (list.length < s.repeatThreshold) continue;
    const [areaId, checklistCode, ref] = key.split('|');
    const sorted = list.sort((a, b) => a.round.startsAt.localeCompare(b.round.startsAt) || a.round.number.localeCompare(b.round.number));
    const last = sorted.at(-1)!.round;
    const area = areas.find(a => a.id === areaId);
    out.push({ areaId, areaCode: area?.code ?? last.areaCode, location: area?.location ?? '', checklistCode, ref, item: last.items.find(i => i.ref === ref)?.text ?? ref, failures: sorted.length,
      rounds: sorted.map(x => ({ number: x.round.number, day: x.round.day, severity: x.severity, kind: x.kind })), lastRoundId: last.id, lastDay: last.day, critical: sorted.some(x => x.severity === 'critical') });
  }
  out.sort((a, b) => b.failures - a.failures || a.areaCode.localeCompare(b.areaCode) || a.ref.localeCompare(b.ref));
  return { repeats: out, failingPairs, rate: failingPairs ? Math.round(out.length * 1000 / failingPairs) / 10 : null };
}

export function makeSanitationInsights(store: HospitalityStore, access: FundAccess, options: SanitationInsightsOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse } = core;
  const production = !!options.production;
  const insightSettings = (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'>) => sanitationInsightFamily.forTemple(store, t, production);
  const snSettings = async (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'>) =>
    sanitationSettings((await store.find('rules', { scopeKey: t.stateScope + '|' + t.jurisdiction, status: 'approved' }, 500)).filter(v => v.rule.startsWith('SN-')), production).settings;
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome: 'allowed', institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion, detail } as EvidenceInput);

  // Figures for one temple: per location and per area for the window [from, to]; repeats over the SX-1 rolling window ending on `to`.
  async function figures(t: TempleRecord, from: string, to: string, at: Date, sn: SanitationSettings, sx: SanitationInsightSettings) {
    const repeatFrom = addDays(to, -(sx.repeatWindowDays - 1));
    const lo = from < repeatFrom ? from : repeatFrom;
    const [all, actions, areas] = await Promise.all([store.find('sanitationRounds', { institution: t.id, day: { $gte: lo, $lte: to } }, 50000),
      store.find('sanitationActions', { institution: t.id }, 50000), store.find('sanitationAreas', { institution: t.id }, 5000)]);
    const rounds = all.filter(r => r.day >= from && r.day <= to);
    const rep = repeatFailures(all.filter(r => r.day >= repeatFrom), areas, sx);
    const rate = (pass: number, n: number) => n >= sx.minRoundsForRate && n ? Math.round(pass * 1000 / n) / 10 : null;
    const areaFigures = (area: SanitationArea) => {
      const rs = rounds.filter(r => r.areaId === area.id && r.status !== 'cancelled');
      const firsts = rs.map(r => r.inspections.find(i => i.kind === 'inspection')).filter(Boolean) as SanitationRound['inspections'];
      const fails = firsts.flatMap(i => i.results.filter(x => x.result === 'fail'));
      const ids = new Set(rs.map(r => r.id));
      const acts = actions.filter((a: SanitationAction) => ids.has(a.roundId));
      return { rounds: rs.length, dueSoFar: rs.filter(r => Date.parse(r.dueAt) <= at.getTime()).length, submitted: rs.filter(r => r.submission).length, late: rs.filter(r => r.submission?.late).length,
        missed: rs.filter(r => r.status === 'scheduled' && roundOverdue(r, at, sn)).length, inspected: firsts.length, firstTimePass: firsts.filter(i => i.outcome === 'pass').length,
        failedCritical: fails.filter(x => x.severity === 'critical').length, failedMajor: fails.filter(x => x.severity === 'major').length, failedMinor: fails.filter(x => x.severity === 'minor').length,
        reinspectionFails: rs.reduce((n, r) => n + r.inspections.filter(i => i.kind === 'reinspection' && i.outcome === 'fail').length, 0), reopened: rs.filter(r => r.reopenings.length).length,
        actionsOpen: acts.filter(a => a.status !== 'verified').length, actionsOverdue: acts.filter(a => actionOverdue(a, at)).length, closed: rs.filter(r => r.status === 'closed').length,
        roomsOnHold: rs.filter(r => r.hold && !finished(r)).reduce((n, r) => n + (r.hold?.roomIds.length ?? 0), 0),
        repeats: rep.repeats.filter(x => x.areaId === area.id).length, lastInspection: rs.flatMap(r => r.inspections.map(i => i.at)).sort().at(-1) ?? null };
    };
    type F = ReturnType<typeof areaFigures>;
    const add = (a: F, b: F): F => ({ rounds: a.rounds + b.rounds, dueSoFar: a.dueSoFar + b.dueSoFar, submitted: a.submitted + b.submitted, late: a.late + b.late, missed: a.missed + b.missed,
      inspected: a.inspected + b.inspected, firstTimePass: a.firstTimePass + b.firstTimePass, failedCritical: a.failedCritical + b.failedCritical, failedMajor: a.failedMajor + b.failedMajor,
      failedMinor: a.failedMinor + b.failedMinor, reinspectionFails: a.reinspectionFails + b.reinspectionFails, reopened: a.reopened + b.reopened, actionsOpen: a.actionsOpen + b.actionsOpen,
      actionsOverdue: a.actionsOverdue + b.actionsOverdue, closed: a.closed + b.closed, roomsOnHold: a.roomsOnHold + b.roomsOnHold, repeats: a.repeats + b.repeats,
      lastInspection: [a.lastInspection, b.lastInspection].filter(Boolean).sort().at(-1) ?? null });
    const zero: F = { rounds: 0, dueSoFar: 0, submitted: 0, late: 0, missed: 0, inspected: 0, firstTimePass: 0, failedCritical: 0, failedMajor: 0, failedMinor: 0, reinspectionFails: 0, reopened: 0,
      actionsOpen: 0, actionsOverdue: 0, closed: 0, roomsOnHold: 0, repeats: 0, lastInspection: null };
    const groups = new Map<string, { label: string; areas: (SanitationArea & { figures: F })[] }>();
    for (const area of [...areas].sort((a, b) => a.code.localeCompare(b.code))) {
      const k = locationKey(area.location);
      const g = groups.get(k) ?? { label: area.location.trim(), areas: [] };
      g.areas.push({ ...area, figures: areaFigures(area) });
      groups.set(k, g);
    }
    const locations = [...groups.entries()].map(([key, g]) => {
      const f = g.areas.reduce((acc, a) => add(acc, a.figures), zero);
      return { key, label: g.label, areas: g.areas.map(a => ({ id: a.id, code: a.code, name: a.name, category: a.category, status: a.status, ...a.figures, passRate: rate(a.figures.firstTimePass, a.figures.inspected) })),
        activeAreas: g.areas.filter(a => a.status === 'active').length, ...f, passRate: rate(f.firstTimePass, f.inspected) };
    }).sort((a, b) => a.label.localeCompare(b.label));
    const total = locations.reduce((acc, l) => add(acc, l), zero);
    return { locations, repeats: rep.repeats, repeatRate: rep.rate, failingPairs: rep.failingPairs, repeatFrom, totals: { ...total, locations: locations.length, passRate: rate(total.firstTimePass, total.inspected) } };
  }
  const windowOf = (query: { from?: string | null; to?: string | null }, today: string, max: number) => {
    const from = validDay(query.from) ? query.from : addDays(today, -29), to = validDay(query.to) ? query.to : today;
    return { from, to, invalid: to < from ? 'invalid_window' : addDays(from, max) < to ? 'window_too_long' : null };
  };
  const ministryScope = (op: Operation): RegistryScope | null => {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => P.ministry.includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  };
  async function ministryTemples(op: Operation) {
    const scope = ministryScope(op);
    if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
    return { scope, temples: (await options.registry.list(scope)).filter(t => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction)) };
  }

  return {
    family: sanitationInsightFamily,
    // ---- Temple location report with repeat failures (sanitation readers of the temple). ----
    async locations(session: string, query: { from?: string | null; to?: string | null } = {}) {
      const op = await operation(session, 'sanitation.report.locations');
      const { temple, place } = await core.ownTemple(op, P.read, true);
      const eff = await insightSettings(temple), sx = eff.settings, sn = await snSettings(temple);
      const today = istDay(op.at), w = windowOf(query, today, sx.locationReportMaxDays);
      if (w.invalid) return refuse(op, w.invalid, 400, place, temple.id);
      const f = await figures(temple, w.from, w.to, op.at, sn, sx);
      await store.record(event(op, 'allowed', place, temple.id, { from: w.from, to: w.to, locations: f.locations.length, repeats: f.repeats.length, rounds: f.totals.rounds }));
      const csv = toCsv([['level', 'location', 'area', 'rounds', 'submitted', 'late', 'missed', 'inspected', 'first_time_pass', 'pass_rate_percent', 'failed_critical', 'failed_major', 'failed_minor',
        'reinspection_fails', 'actions_open', 'actions_overdue', 'rooms_on_hold', 'repeat_failures'],
        ...f.locations.flatMap(l => [['location', l.label, '', l.rounds, l.submitted, l.late, l.missed, l.inspected, l.firstTimePass, l.passRate ?? '', l.failedCritical, l.failedMajor, l.failedMinor, l.reinspectionFails, l.actionsOpen, l.actionsOverdue, l.roomsOnHold, l.repeats],
          ...l.areas.map(a => ['area', l.label, a.code, a.rounds, a.submitted, a.late, a.missed, a.inspected, a.firstTimePass, a.passRate ?? '', a.failedCritical, a.failedMajor, a.failedMinor, a.reinspectionFails, a.actionsOpen, a.actionsOverdue, a.roomsOnHold, a.repeats])]),
        ...f.repeats.map(r => ['repeat', r.location, r.areaCode, r.failures, '', '', '', '', '', '', r.critical ? 1 : 0, '', '', '', '', '', '', `${r.checklistCode}:${r.ref} ${r.item}`])]);
      return { temple: { id: temple.id, name: temple.name }, from: w.from, to: w.to, today, ...f, settings: sx, rules: eff.sources, missing: eff.missing, productionReady: eff.productionReady,
        csv, csvSha256: createHash('sha256').update(csv).digest('hex') };
    },
    // ---- Ministry: per temple in scope, then one temple's locations (counts only; labels only when SX-2 allows). ----
    async ministry(session: string) {
      const op = await operation(session, 'sanitation.oversight.locations');
      const { scope, temples } = await ministryTemples(op);
      const today = istDay(op.at);
      const rows = [];
      for (const t of temples) {
        const eff = await insightSettings(t), sx = eff.settings;
        const f = await figures(t, addDays(today, -29), today, op.at, await snSettings(t), sx);
        const worst = f.locations.filter(l => l.passRate !== null).sort((a, b) => a.passRate! - b.passRate!)[0];
        rows.push({ temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, locations: f.locations.length, rounds: f.totals.rounds, missed: f.totals.missed,
          passRate: f.totals.passRate, repeats: f.repeats.length, criticalRepeats: f.repeats.filter(r => r.critical).length, repeatRate: f.repeatRate,
          worstLocation: worst ? { label: sx.ministryShowsLocations ? worst.label : null, passRate: worst.passRate } : null, rulesMissing: eff.missing });
      }
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      return { scope, today, from: addDays(today, -29), rows };
    },
    async ministryTemple(session: string, templeId: string) {
      const op = await operation(session, 'sanitation.oversight.locations.temple');
      const { scope, temples } = await ministryTemples(op);
      const t = temples.find(x => x.id === templeId);
      if (!t) return refuse(op, 'permission_denied', 403, undefined, undefined, { scope: scope.stateScope + (scope.jurisdiction ? '|' + scope.jurisdiction : ''), refDigest: createHash('sha256').update(templeId).digest('hex').slice(0, 16) });
      const eff = await insightSettings(t), sx = eff.settings;
      const today = istDay(op.at);
      const f = await figures(t, addDays(today, -29), today, op.at, await snSettings(t), sx);
      await store.record(event(op, 'allowed', { id: t.id, jurisdiction: t.jurisdiction }, t.id, { locations: f.locations.length, repeats: f.repeats.length }));
      const label = (l: string, i: number) => sx.ministryShowsLocations ? l : `Location ${i + 1}`;
      const labels = new Map(f.locations.map((l, i) => [l.key, label(l.label, i)]));
      return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, today, from: addDays(today, -29), totals: f.totals, repeatRate: f.repeatRate, rules: eff.sources,
        locations: f.locations.map((l, i) => ({ label: label(l.label, i), areas: l.areas.map(a => ({ code: a.code, category: a.category, rounds: a.rounds, missed: a.missed, passRate: a.passRate, repeats: a.repeats })),
          rounds: l.rounds, missed: l.missed, inspected: l.inspected, passRate: l.passRate, failedCritical: l.failedCritical, actionsOverdue: l.actionsOverdue, roomsOnHold: l.roomsOnHold, repeats: l.repeats })),
        // No item text (it can carry free text), only the area code, checklist code and item reference.
        repeats: f.repeats.map(r => ({ location: labels.get(locationKey(r.location)) ?? null, areaCode: r.areaCode, checklistCode: r.checklistCode, ref: r.ref, failures: r.failures, critical: r.critical, lastDay: r.lastDay })) };
    },
    // ---- Background: tell supervisors and executive officers once about each new repeat failure (in-app). ----
    async sweep(at: Date = core.clock()) {
      const today = istDay(at);
      const recent = await store.find('sanitationRounds', { day: { $gte: addDays(today, -180), $lte: today } }, 50000);
      const institutions = [...new Set(recent.map(r => r.institution))];
      let notified = 0;
      for (const institution of institutions) {
        const t = await options.registry.temple(institution);
        if (!t) continue;
        const eff = await insightSettings(t), sx = eff.settings;
        if (!sx.notifyOnRepeat || (production && !eff.productionReady)) continue;
        const areas = await store.find('sanitationAreas', { institution }, 5000);
        const rep = repeatFailures(recent.filter(r => r.institution === institution && r.day >= addDays(today, -(sx.repeatWindowDays - 1))), areas, sx);
        if (!rep.repeats.length) continue;
        const staff = options.workforce ? await options.workforce(institution) : [];
        const recipients = staff.filter(a => a.enabled && a.assignments.some(x => x.institution === institution && current(x, at) && grantedPermissions(x).some(p => [P.schedule, P.configure].includes(p)))).map(a => a.personId).sort();
        for (const r of rep.repeats) {
          const created = await store.transact(async tx => {
            let n = 0;
            const iso = tx.now().toISOString();
            for (const recipient of recipients) {
              const doc: RitualNotification = { id: randomUUID(), dedupeKey: ['sanitation', 'repeat_failure', r.areaId, r.ref, r.lastRoundId, recipient, 'in-app'].join(':'), institution, ...(t.jurisdiction ? { jurisdiction: t.jurisdiction } : {}),
                recipient, kind: 'repeat_failure', channel: 'in-app', module: 'sanitation', subjectId: r.lastRoundId, subjectNumber: r.rounds.at(-1)!.number,
                title: `Repeat failure: ${r.areaCode} ${r.ref}`, body: `${r.item} (${r.checklistCode}) in ${r.areaCode}${r.location ? ' at ' + r.location : ''} failed in ${r.failures} rounds within ${sx.repeatWindowDays} days (last ${r.lastDay}). Look for the cause.`,
                status: 'sent', attempts: 1, nextAttemptAt: iso, createdAt: iso, sentAt: iso, providerRef: 'inbox' };
              if (await tx.insert('ritualNotifications', doc) === 'saved') n++;
            }
            if (n) await tx.append(systemEvent('sanitation.repeat.notify', institution, t.jurisdiction, r.lastRoundId, tx.now(), { area: r.areaId, areaCode: r.areaCode, item: r.ref, failures: r.failures, recipients: n, critical: r.critical }));
            return n;
          });
          notified += created;
        }
      }
      return { notified };
    },
  };
}
export type SanitationInsights = ReturnType<typeof makeSanitationInsights>;

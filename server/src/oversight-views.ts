import { itmsIdentity } from './temple-profile.ts';
// Government oversight (module 18) reads: the temple's own flag board, the jurisdiction-scoped Ministry dashboard with its aggregate counts, the
// drill-down lists those counts open, and the evidence of one flag. Every count is computed only from records inside the viewer's scope (a state
// officer: the state; a district officer: the district; a temple: itself), so a number never reveals a temple outside it (OV-9). Lists carry
// record numbers and facts, never free text; the response and closure texts appear only in the flag's own detail.
import type { Operation } from './fund-core.ts';
import { verifyChain } from './evidence.ts';
import { daysBetween, text, uuidPattern } from './hospitality-core.ts';
import type { OvFlag, OvRemediation, OvVisit } from './hospitality-store.ts';
import { flagKindLabels, flagStatusLabels, levelLabels, oversightPolicy } from './oversight-policy.ts';
import type { OversightSettings } from './oversight-policy.ts';
import type { Oversight, OversightContext } from './oversight-flags.ts';
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import { istDay } from './settlement.ts';

const P = oversightPolicy.permissions;
export type FlagQuery = { temple?: string | null; kind?: string | null; status?: string | null; level?: string | null; severity?: string | null; district?: string | null; cleared?: string | null; q?: string | null; escalated?: string | null; overdue?: string | null; age?: string | null; week?: string | null };
// The query keys the drill-down accepts; every dashboard count names one combination of these (M18-01).
export const flagQueryKeys = ['temple', 'kind', 'status', 'level', 'severity', 'district', 'cleared', 'escalated', 'overdue', 'age', 'week'] as const;
const ageBuckets: [string, number, number][] = [['0-7', 0, 7], ['8-30', 8, 30], ['31+', 31, 99999]];
const weekStart = (day: string) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

export function makeOversightViews(ctx: OversightContext, flags: Oversight) {
  const { core, store, options, settingsOf, scopeOf, inScope, minCan, officerLevel, readsAsMinistry, readsAsTemple, templePlace, ministryPlace, templeOf, operation, refuse, event, readAs, lineageEvents,
    flagLabel, officersAt, ministryHolders } = ctx;
  const labelOf = (k: string) => flagKindLabels.find(([x]) => x === k)?.[1] ?? k;
  const live = (f: OvFlag) => f.status === 'open' || f.status === 'responded';
  const overdueResponse = (f: OvFlag, today: string) => f.status === 'open' && f.responseDueOn < today;

  // A flag as a list row: numbers and facts only. A temple sees the level its flag has reached unless OV-9 says otherwise.
  function row(f: OvFlag, today: string, names: Map<string, { name: string; registryCode: string }>, steps: OvRemediation[], temple: boolean, s?: OversightSettings) {
    const mine = steps.filter(r => r.flagId === f.id);
    return { id: f.id, number: f.number, institution: f.institution, templeName: names.get(f.institution)?.name ?? f.institution, registryCode: names.get(f.institution)?.registryCode ?? '', jurisdiction: f.jurisdiction,
      kind: f.kind, label: labelOf(f.kind), severity: f.severity, status: f.status, live: live(f), ...(temple && s && !s.templeSeesLevel ? {} : { level: f.level, levelLabel: levelLabels[f.level] }),
      subject: f.subject, detectedOn: f.detectedOn, responseDueOn: f.responseDueOn, overdueResponse: overdueResponse(f, today), daysOpen: live(f) ? daysBetween(f.detectedOn, today) : null, cleared: !!f.clearedAt,
      occurrences: f.occurrences, steps: { total: mine.length, open: mine.filter(r => r.status === 'open').length, reported: mine.filter(r => r.status === 'reported').length, verified: mine.filter(r => r.status === 'verified').length,
        overdue: mine.filter(r => r.status === 'open' && r.dueOn < today).length }, closedOn: f.closure ? istDay(new Date(f.closure.at)) : null };
  }
  // Every dashboard count drills into exactly the records it counts: 'overdue' is a response past its due day (not every open flag), 'escalated' is any level
  // above the executive officer, 'age' is the aging bucket of a live flag and 'week' the week a flag was raised in (M18-01).
  function applyFilters(list: OvFlag[], q: FlagQuery, today: string) {
    const bucket = q.age ? ageBuckets.find(([b]) => b === q.age) : undefined;
    return list.filter(f => (!q.temple || f.institution === q.temple) && (!q.kind || f.kind === q.kind) && (!q.severity || f.severity === q.severity) && (!q.district || f.jurisdiction === q.district)
      && (!q.level || String(f.level) === q.level) && (!q.cleared || (q.cleared === 'yes') === !!f.clearedAt)
      && (!q.status || (q.status === 'live' ? live(f) : q.status === 'overdue' ? overdueResponse(f, today) : f.status === q.status))
      && (!q.escalated || (q.escalated === 'yes') === (f.level > 0)) && (!q.overdue || (q.overdue === 'yes') === overdueResponse(f, today))
      && (!bucket || (live(f) && daysBetween(f.detectedOn, today) >= bucket[1] && daysBetween(f.detectedOn, today) <= bucket[2])) && (!q.week || weekStart(f.detectedOn) === q.week));
  }
  async function namesOf(list: { institution: string }[]) {
    const names = new Map<string, { name: string; registryCode: string }>();
    for (const id of new Set(list.map(f => f.institution))) { const t = await templeOf(id); if (t) names.set(id, { name: t.name, registryCode: t.registryCode }); }
    return names;
  }
  // Flags the viewer may see: a Ministry officer's scope (queried by state and district, then re-checked per record), or the own temple.
  async function visibleFlags(op: Operation) {
    const a = op.actor.assignment;
    if (!a) return refuse(op, 'assignment_required', 403);
    if (assignmentWorkspace(a.role) === 'temple') {
      const t = await templeOf(a.institution);
      if (!t || !readsAsTemple(op, { institution: t.id, jurisdiction: t.jurisdiction })) return refuse(op, 'permission_denied', 403, t ? templePlace(t) : undefined, t?.id);
      return { kind: 'temple' as const, temple: t, flags: await store.find('ovFlags', { institution: t.id }, 5000), scope: null };
    }
    const scope = scopeOf(op, [...P.ministryRead, P.act, P.close]);
    if (!scope || ![...P.ministryRead, P.act, P.close].some(p => core.can(op, p, ministryPlace({ stateScope: scope.stateScope, jurisdiction: scope.jurisdiction }), readAs(op)))) return refuse(op, 'permission_denied', 403);
    const found = await store.find('ovFlags', { stateScope: scope.stateScope, ...(scope.jurisdiction ? { jurisdiction: scope.jurisdiction } : {}) }, 5000);
    return { kind: 'ministry' as const, temple: null, flags: found.filter(f => inScope(scope, f)), scope };
  }

  return {
    // ---- Temple board: the own temple's flags with responses due, remediation and visits. ----
    async board(session: string) {
      const op = await operation(session, 'oversight.board.read');
      const v = await visibleFlags(op);
      if (v.kind !== 'temple') return refuse(op, 'permission_denied', 403);
      const t = v.temple, place = templePlace(t), s = (await settingsOf(t)).settings, today = istDay(op.at);
      const [module, steps, visits] = [await core.moduleOf(t.id, 'oversight'), await store.find('ovRemediations', { institution: t.id }, 5000), await store.find('ovVisits', { institution: t.id }, 5000)];
      const names = new Map([[t.id, { name: t.name, registryCode: t.registryCode }]]);
      const rows = v.flags.map(f => row(f, today, names, steps, true, s)).sort((a, b) => Number(b.live) - Number(a.live) || b.detectedOn.localeCompare(a.detectedOn) || a.number.localeCompare(b.number));
      await store.record(event(op, 'allowed', place, t.id, { flags: rows.length, live: rows.filter(r => r.live).length }));
      return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, module: module.state, today, personId: op.actor.personId, flags: rows,
        counts: { total: rows.length, live: rows.filter(r => r.live).length, open: rows.filter(r => r.status === 'open').length, responded: rows.filter(r => r.status === 'responded').length, overdueResponse: rows.filter(r => r.overdueResponse).length,
          closed: rows.filter(r => r.status === 'closed' || r.status === 'dismissed').length },
        remediation: { open: steps.filter(r => r.status === 'open').length, reported: steps.filter(r => r.status === 'reported').length, overdue: steps.filter(r => r.status === 'open' && r.dueOn < today).length, verified: steps.filter(r => r.status === 'verified').length },
        visits: visits.filter(x => x.status === 'scheduled').map(x => ({ id: x.id, number: x.number, flagNumber: x.flagNumber, scheduledOn: x.scheduledOn })).sort((a, b) => a.scheduledOn.localeCompare(b.scheduledOn)),
        can: { respond: core.can(op, P.respond, place) }, respondWithinDays: s.respondDays };
    },

    // ---- Ministry dashboard (OV-9): aggregate counts inside the officer's scope only. ----
    async dashboard(session: string) {
      const op = await operation(session, 'oversight.dashboard.read');
      const v = await visibleFlags(op);
      if (v.kind !== 'ministry') return refuse(op, 'permission_denied', 403);
      const scope = v.scope, today = istDay(op.at);
      const [steps, visits, modules, temples] = [await store.find('ovRemediations', { stateScope: scope.stateScope, ...(scope.jurisdiction ? { jurisdiction: scope.jurisdiction } : {}) }, 5000),
        await store.find('ovVisits', { stateScope: scope.stateScope, ...(scope.jurisdiction ? { jurisdiction: scope.jurisdiction } : {}) }, 5000), await store.find('modules', { module: 'oversight', stateScope: scope.stateScope }, 5000),
        options.registry.list ? await options.registry.list(scope) : []];
      const inT = temples.filter(t => inScope(scope, t));
      const watched = new Set(modules.filter(m => m.state === 'active' && inScope(scope, m)).map(m => m.templeId));
      const sSteps = steps.filter(r => inScope(scope, r)), sVisits = visits.filter(x => inScope(scope, x));
      const s0 = (await settingsOf({ stateScope: scope.stateScope, jurisdiction: scope.jurisdiction ?? inT[0]?.jurisdiction ?? '' })).settings;
      const all = v.flags, liveFlags = all.filter(live);
      const count = (list: OvFlag[], f: (x: OvFlag) => boolean) => list.filter(f).length;
      const byKind = flagKindLabels.map(([kind, label]) => ({ kind, label, live: count(liveFlags, f => f.kind === kind), total: count(all, f => f.kind === kind), high: count(liveFlags, f => f.kind === kind && f.severity === 'high') }));
      const aging = ageBuckets.map(([bucket, lo, hi]) => ({ bucket: bucket as string, live: count(liveFlags, f => { const d = daysBetween(f.detectedOn, today); return d >= (lo as number) && d <= (hi as number); }) }));
      const from = istDay(new Date(op.at.getTime() - s0.dashboardWindowDays * 86_400_000));
      const weeks = new Map<string, number>();
      for (const f of all) if (f.detectedOn >= from) weeks.set(weekStart(f.detectedOn), (weeks.get(weekStart(f.detectedOn)) ?? 0) + 1);
      const districts = [...new Set(inT.map(t => t.jurisdiction).concat(all.map(f => f.jurisdiction)))].sort();
      const byTemple = inT.map(t => { const mine = all.filter(f => f.institution === t.id), liveMine = mine.filter(live);
        return { id: t.id, name: t.name, registryCode: t.registryCode, ...itmsIdentity(t), jurisdiction: t.jurisdiction, watched: watched.has(t.id), total: mine.length, live: liveMine.length, high: count(liveMine, f => f.severity === 'high'),
          topLevel: liveMine.reduce((m, f) => Math.max(m, f.level), 0), responded: count(liveMine, f => f.status === 'responded'), overdueResponses: count(liveMine, f => overdueResponse(f, today)),
          remediationOpen: sSteps.filter(r => r.institution === t.id && r.status !== 'verified').length, visitsScheduled: sVisits.filter(x => x.institution === t.id && x.status === 'scheduled').length }; })
        .sort((a, b) => b.high - a.high || b.live - a.live || a.name.localeCompare(b.name));
      const flagless = all.filter(f => !inT.some(t => t.id === f.institution));
      for (const id of new Set(flagless.map(f => f.institution))) { const mine = flagless.filter(f => f.institution === id), liveMine = mine.filter(live);
        byTemple.push({ id, name: id, registryCode: '', jurisdiction: mine[0].jurisdiction, watched: watched.has(id), total: mine.length, live: liveMine.length, high: count(liveMine, f => f.severity === 'high'), topLevel: liveMine.reduce((m, f) => Math.max(m, f.level), 0),
          responded: count(liveMine, f => f.status === 'responded'), overdueResponses: count(liveMine, f => overdueResponse(f, today)), remediationOpen: sSteps.filter(r => r.institution === id && r.status !== 'verified').length, visitsScheduled: 0 }); }
      const result = { scope: { stateScope: scope.stateScope, ...(scope.jurisdiction ? { jurisdiction: scope.jurisdiction } : {}) }, today, windowDays: s0.dashboardWindowDays, level: officerLevel(op),
        totals: { temples: inT.length, watched: inT.filter(t => watched.has(t.id)).length, flags: all.length, live: liveFlags.length, open: count(all, f => f.status === 'open'), responded: count(all, f => f.status === 'responded'), closed: count(all, f => f.status === 'closed'),
          dismissed: count(all, f => f.status === 'dismissed'), high: count(liveFlags, f => f.severity === 'high'), medium: count(liveFlags, f => f.severity === 'medium'), escalated: count(liveFlags, f => f.level > 0), level1: count(liveFlags, f => f.level === 1),
          level2: count(liveFlags, f => f.level === 2), overdueResponses: count(liveFlags, f => overdueResponse(f, today)), cleared: count(liveFlags, f => !!f.clearedAt) },
        remediation: { open: count0(sSteps, r => r.status === 'open'), reported: count0(sSteps, r => r.status === 'reported'), verified: count0(sSteps, r => r.status === 'verified'), overdue: count0(sSteps, r => r.status === 'open' && r.dueOn < today) },
        visits: { scheduled: count0(sVisits, x => x.status === 'scheduled'), done: count0(sVisits, x => x.status === 'done'), missed: count0(sVisits, x => x.status === 'missed') },
        byKind, byLevel: levelLabels.map((label, level) => ({ level, label, live: count(liveFlags, f => f.level === level) })), aging, trend: [...weeks].sort(([a], [b]) => a.localeCompare(b)).map(([week, raised]) => ({ week, raised })),
        byDistrict: scope.jurisdiction ? [] : districts.map(d => ({ jurisdiction: d, temples: inT.filter(t => t.jurisdiction === d).length, watched: inT.filter(t => t.jurisdiction === d && watched.has(t.id)).length,
          live: count(liveFlags, f => f.jurisdiction === d), high: count(liveFlags, f => f.jurisdiction === d && f.severity === 'high'), escalated: count(liveFlags, f => f.jurisdiction === d && f.level > 0) })),
        byTemple, statuses: flagStatusLabels };
      await store.record(event(op, 'allowed', { id: scope.stateScope, jurisdiction: scope.jurisdiction }, scope.stateScope, { scopeJurisdiction: scope.jurisdiction ?? 'state', temples: inT.length, flags: all.length, live: liveFlags.length }));
      return result;
    },

    // ---- Drill-down list: the records an aggregate count counts, same scope rule, length-limited. ----
    async list(session: string, query: FlagQuery = {}) {
      const op = await operation(session, 'oversight.flags.read');
      const v = await visibleFlags(op);
      const today = istDay(op.at);
      const first = v.flags[0] ?? null;
      const s = (await settingsOf(v.temple ?? first ?? { stateScope: v.scope?.stateScope ?? '', jurisdiction: v.scope?.jurisdiction ?? '' })).settings;
      if (query.temple && !/^[a-z0-9-]{3,64}$/.test(query.temple)) return refuse(op, 'invalid_filter', 400);
      if ((query.age && !ageBuckets.some(([b]) => b === query.age)) || (query.week && !/^\d{4}-\d{2}-\d{2}$/.test(query.week)) || (query.escalated && !['yes', 'no'].includes(query.escalated)) || (query.overdue && !['yes', 'no'].includes(query.overdue))) return refuse(op, 'invalid_filter', 400);
      const wanted = applyFilters(v.flags, query, today).sort((a, b) => Number(live(b)) - Number(live(a)) || (b.severity === 'high' ? 1 : 0) - (a.severity === 'high' ? 1 : 0) || a.detectedOn.localeCompare(b.detectedOn) || a.number.localeCompare(b.number));
      const page = wanted.slice(0, s.drillDownLimit);
      const steps = await store.find('ovRemediations', v.kind === 'temple' ? { institution: v.temple.id } : { stateScope: v.scope.stateScope, ...(v.scope.jurisdiction ? { jurisdiction: v.scope.jurisdiction } : {}) }, 5000);
      const rows = page.map(f => row(f, today, new Map(), steps, v.kind === 'temple', s));
      const names = await namesOf(page);
      for (const r of rows) { const n = names.get(r.institution); if (n) { r.templeName = n.name; r.registryCode = n.registryCode; } }
      await store.record(event(op, 'allowed', v.kind === 'temple' ? templePlace(v.temple) : { id: v.scope.stateScope, jurisdiction: v.scope.jurisdiction }, v.kind === 'temple' ? v.temple.id : v.scope.stateScope,
        { matched: wanted.length, returned: rows.length, filtered: Object.values(query).some(x => !!x) }, 'oversight.flags.list'));
      return { scope: v.scope ?? { stateScope: v.temple!.stateScope, jurisdiction: v.temple!.jurisdiction }, viewer: v.kind, total: wanted.length, limit: s.drillDownLimit, truncated: wanted.length > rows.length, flags: rows,
        filters: Object.fromEntries(Object.entries(query).filter(([, x]) => !!x)) };
    },

    // ---- One flag with its evidence (the lineage of the flag, its steps and visits, and the record it rests on). ----
    async detail(session: string, id: string) {
      const op = await operation(session, 'oversight.flag.read');
      const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('ovFlags', id) : null;
      if (!doc) return refuse(op, 'flag_not_found', 404, undefined, typeof id === 'string' ? id.slice(0, 64) : undefined);
      const visits = (await store.find('ovVisits', { flagId: doc.id }, 200)).sort((a, b) => a.seq - b.seq);
      const viewer = await ctx.viewerOf(op, doc, doc.id, visits.map(x => x.inspector));
      const s = (await settingsOf(doc)).settings, place = templePlace(doc), today = istDay(op.at);
      const steps = await flags.stepList(doc);
      const t = await templeOf(doc.institution);
      const ids = new Set([doc.id, ...steps.map(r => r.id), ...visits.map(x => x.id), ...(doc.subject.id ? [doc.subject.id] : [])]);
      const events = await lineageEvents(doc.institution, ids);
      const inspectorOnly = viewer.kind === 'inspector';
      const mask = viewer.kind === 'temple';
      const lineage = events ? events.map(e => mask ? { ...e, actor: e.role ?? 'staff' } : e) : null;
      // The drill-down ends at the evidence: the whole hash chain is re-verified on each read, so a lineage shown here is one that has not been altered (M18-01).
      const chain = options.evidenceLog ? verifyChain(await options.evidenceLog.all()) : null;
      const integrity = chain ? { verified: chain.ok, events: events?.length ?? 0, ...(chain.ok ? {} : { brokenAt: chain.brokenAt, reason: chain.reason }) } : null;
      const closer = doc.live ? !!minCan(op, P.close, doc, { initiatorPersonId: s.closerDiffersFromResponder ? doc.responses.at(-1)?.by ?? 'oversight:none' : 'oversight:none', amountMinor: 0 }) : false;
      await store.record(event(op, 'allowed', place, doc.id, { ...ctx.flagFacts(doc), viewer: viewer.kind }, 'oversight.flag.read'));
      return { viewer: viewer.kind, flag: { ...doc, ...(mask && !s.templeSeesLevel ? { level: undefined, escalations: [] } : {}), ...(mask ? { acknowledgements: doc.acknowledgements.map(a => ({ ...a, by: a.role })) } : {}) }, label: flagLabel(doc),
        temple: { id: doc.institution, name: t?.name ?? doc.institution, registryCode: t?.registryCode ?? '', jurisdiction: doc.jurisdiction }, today, overdueResponse: overdueResponse(doc, today),
        remediations: inspectorOnly ? steps.filter(r => visits.some(x => x.remediationIds.includes(r.id) && x.inspector === op.actor.personId)) : steps,
        visits: inspectorOnly ? visits.filter(x => x.inspector === op.actor.personId) : visits, lineage, integrity, personId: op.actor.personId,
        can: { respond: viewer.kind === 'temple' && core.can(op, P.respond, place) && doc.status === 'open', report: viewer.kind === 'temple' && core.can(op, P.respond, place),
          act: viewer.kind === 'ministry' && viewer.act && doc.live, close: viewer.kind === 'ministry' && closer, escalate: viewer.kind === 'ministry' && viewer.act && doc.live && doc.level < 2,
          return: viewer.kind === 'ministry' && viewer.act && doc.status === 'responded', schedule: viewer.kind === 'ministry' && viewer.act && doc.live,
          record: viewer.kind === 'inspector' } };
    },

    // ---- Choices for the officer's forms: eligible inspectors for a flag's jurisdiction and its unverified steps. ----
    async choices(session: string, flagId: string) {
      const op = await operation(session, 'oversight.choices.read');
      const doc = typeof flagId === 'string' && uuidPattern.test(flagId) ? await store.get('ovFlags', flagId) : null;
      if (!doc) return refuse(op, 'flag_not_found', 404);
      if (!minCan(op, P.act, doc)) return refuse(op, 'permission_denied', 403, templePlace(doc), doc.id);
      const t = (await templeOf(doc.institution))!;
      return { inspectors: await ministryHolders(t, P.inspect, op.at, 1), steps: (await flags.stepList(doc)).filter(r => r.status !== 'verified').map(r => ({ id: r.id, number: r.number, status: r.status, dueOn: r.dueOn })),
        officersAtLevel: (await officersAt(t, Math.max(1, doc.level), op.at)).length };
    },

    // ---- Module enablement per temple (the Ministry's two-person change, shared with the other modules): state and the pending change. ----
    async modules(session: string) {
      const op = await operation(session, 'oversight.modules.read');
      const a = op.actor.assignment;
      const perms = [...P.ministryRead, 'registry.propose', 'registry.approve'];
      if (!a || assignmentWorkspace(a.role) !== 'ministry' || !options.registry.list) return refuse(op, 'permission_denied', 403);
      const scope = scopeOf(op, perms);
      if (!scope) return refuse(op, 'permission_denied', 403);
      const temples = (await options.registry.list(scope)).filter(t => inScope(scope, t));
      const rows = await Promise.all(temples.map(async t => ({ temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, module: (await core.moduleOf(t.id, 'oversight')).state,
        pendingChange: (await store.find('changes', { templeId: t.id, module: 'oversight', status: 'pending' }, 5))[0] ?? null, rulesMissing: (await settingsOf(t)).missing })));
      return { scope, rows, personId: op.actor.personId, canPropose: grantedPermissions(a).includes('registry.propose'),
        canDecide: grantedPermissions(a).includes('registry.approve') };
    },
    // ---- An inspector's own follow-up visits (any status), inside the inspector's jurisdiction. ----
    async myVisits(session: string) {
      const op = await operation(session, 'oversight.visits.read');
      const scope = scopeOf(op, [P.inspect]);
      if (!scope || !core.can(op, P.inspect, ministryPlace({ stateScope: scope.stateScope, jurisdiction: scope.jurisdiction }))) return refuse(op, 'permission_denied', 403);
      const mine = (await store.find('ovVisits', { stateScope: scope.stateScope, inspector: op.actor.personId }, 500)).filter(x => inScope(scope, x));
      const names = await namesOf(mine), today = istDay(op.at);
      return { today, personId: op.actor.personId, visits: mine.sort((a, b) => a.scheduledOn.localeCompare(b.scheduledOn)).map(x => ({ id: x.id, number: x.number, flagId: x.flagId, flagNumber: x.flagNumber, institution: x.institution,
        templeName: names.get(x.institution)?.name ?? x.institution, scheduledOn: x.scheduledOn, status: x.status, outcome: x.outcome ?? null, steps: x.remediationIds.length, due: x.status === 'scheduled' && x.scheduledOn <= today })) };
    },
    async visit(session: string, id: string) {
      const op = await operation(session, 'oversight.visit.read');
      const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('ovVisits', id) : null;
      if (!doc) return refuse(op, 'visit_not_found', 404);
      const a = op.actor.assignment;
      const place = templePlace(doc);
      const own = doc.inspector === op.actor.personId && minCan(op, P.inspect, doc);
      if (!own && !(a && (readsAsMinistry(op, doc) || (assignmentWorkspace(a.role) === 'temple' && readsAsTemple(op, doc))))) return refuse(op, 'permission_denied', 403, place, doc.id);
      const steps = (await store.find('ovRemediations', { flagId: doc.flagId }, 200)).filter(r => doc.remediationIds.includes(r.id)).sort((x, y) => x.seq - y.seq);
      return { visit: doc, remediations: steps, can: { record: own && (doc.status === 'scheduled' || doc.status === 'missed') }, personId: op.actor.personId };
    },
  };
}
const count0 = <T>(list: T[], f: (x: T) => boolean) => list.filter(f).length;
void text;
export type OversightViews = ReturnType<typeof makeOversightViews>;

import { itmsIdentity } from './temple-profile.ts';
// Shared module catalogue for the executive officer (M02-01) and the impact of suspension, retirement and reactivation on dated commitments
// (M02-03); pre-GCP batch 7, rules RG-1 and RG-3 (src/registry-policy.ts), all provisional.
//
//   catalogue:  every module of the temple with its state, what it does, the modules it depends on (RG-1), the setup already recorded, whether its
//               departmental rules are decided, the pending Ministry change and the dated commitments it holds (preview of a change).
//   request:    the executive officer asks for a module to be activated, suspended or retired (registry.module.request) ──► a Ministry registry
//               operator forwards it as the usual module change (two people as before) or declines it with a note.
//   impact:     before a suspension or retirement is decided, the commitments from today are listed and a Ministry officer acknowledges them (RG-3);
//               the approving decision re-counts them inside its transaction (src/hospitality-core.ts moduleGuard) and refuses if they changed, if the
//               assessment is too old, if a dependent module is still active, or (retirement) if commitments remain. Activation and reactivation
//               refuse while a dependency is not active; reactivation lists the commitments that fell inside the suspension for follow-up.
import { soleOfficerActor } from './ministry-line.ts';
import { isModuleAdministrator, modulesOfAdministrator } from './module-administrators.ts';
import { grantedPermissions, placeSeatsFor } from './roles.ts';
import type { Assignment } from './access.ts';
// OM-1: the jobs of a (possibly joined) actor that may ask to open or close a module.
const askingSeats = (a?: Assignment) => a ? placeSeatsFor(a).filter(x => grantedPermissions(x).includes('registry.module.request')) : [];
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import { Refusal, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import { hospitalityModules, moduleKey } from './hospitality-store.ts';
import type { HospitalityModule, HospitalityStore, HospitalityTx, ModuleChange, ModuleImpact, ModuleRequest } from './hospitality-store.ts';
import { ruleStatus } from './pilot-rules.ts';
import type { RuleFamily } from './pilot-rules.ts';
import type { TempleRecord } from './registry.ts';
import { recommendedDependencies, registryFamily } from './registry-policy.ts';
import type { RegistrySettings } from './registry-policy.ts';
import { istDay } from './settlement.ts';
import { activationMilestones, list as roleList, roleLabel, setupPermission, sinceLabel, staffMilestone, templeRolesWith } from './module-milestones.ts';
import type { Milestone, Readiness } from './module-milestones.ts';

type Reader = { find: HospitalityTx['find']; get: HospitalityTx['get'] };
type Meta = { label: string; does: string; family?: RuleFamily; setup: [string, string][] };
// What each module does and the setup records that show it is configured (counts at the temple).
export const moduleMeta: Record<HospitalityModule, Meta> = {
  accommodation: { label: 'Accommodation', does: 'Room types, bookings, check-in and housekeeping for pilgrims.', family: 'HX', setup: [['facilities', 'Facilities'], ['roomTypes', 'Room types']] },
  prasada: { label: 'Food and prasada', does: 'Prasada offerings, kitchen production and stock.', family: 'HX', setup: [['offerings', 'Offerings'], ['ingredients', 'Ingredients']] },
  grievances: { label: 'Devotee support and grievances', does: 'Devotee complaints, routing and resolution with service levels.', setup: [] },
  rituals: { label: 'Calendar and rituals', does: 'The ritual calendar, seva series, priests and fulfilment.', family: 'CR', setup: [['ritualSeries', 'Ritual series'], ['ritualQualifications', 'Priest qualifications']] },
  sanitation: { label: 'Cleanliness and sanitation', does: 'Areas, checklists, rounds, inspections and corrective actions.', family: 'SN', setup: [['sanitationAreas', 'Areas'], ['sanitationChecklists', 'Checklists']] },
  festivals: { label: 'Festival control', does: 'Festival plans, shifts, crowd counts, incidents and notices.', family: 'FE', setup: [['festivals', 'Festival plans']] },
  governance: { label: 'Staff and governance', does: 'Cases, court orders, committees, staffing, payroll and budgets.', family: 'GV', setup: [['govCommittees', 'Committees'], ['staffWorkers', 'Staff records']] },
  amenities: { label: 'Pilgrim amenities', does: 'Cloak rooms, tonsure, parking, vehicle services and routes.', family: 'AM', setup: [['amenityPoints', 'Service points'], ['amenityServices', 'Vehicle services']] },
  heritage: { label: 'Jewellery and heritage', does: 'Valuation, ritual issue and return, inspections, insurance and incidents.', family: 'JH', setup: [] },
  tenders: { label: 'Tenders, contracts and works', does: 'Tenders, bids, contracts, measurements and bills.', family: 'TW', setup: [['tenderVendors', 'Vendors']] },
  oversight: { label: 'Government oversight', does: 'Red flags, escalation and remediation with the Ministry.', family: 'OV', setup: [] },
  mantapa: { label: 'Kalyana mantapa', does: 'Hall bookings, programmes, advances and refunds.', family: 'IN', setup: [['instHalls', 'Halls']] },
  publications: { label: 'Publications and media', does: 'Publications, media and their sales.', family: 'IN', setup: [['instPublications', 'Publications']] },
  education: { label: 'Religious education', does: 'Courses, enrolments and sessions.', family: 'IN', setup: [['instCourses', 'Courses']] },
  goshala: { label: 'Goshala', does: 'Animals, feed, produce and sponsorships.', family: 'IN', setup: [['instAnimals', 'Animals']] },
  scholarships: { label: 'Scholarships', does: 'Schemes, applications and payouts.', family: 'IN', setup: [['instSchemes', 'Schemes']] },
  affiliates: { label: 'Affiliated institutions', does: 'Affiliated institutions and public cards.', family: 'IN', setup: [['instAffiliates', 'Affiliates']] },
  // Gates added by pre-GCP batches 4 and 5 (merged after batch 7 was cut).
  estate: { label: 'Temple property and leases', does: 'Properties, leases, auctions, rent demands and receipts.', family: 'LR', setup: [['properties', 'Properties']] },
  procurement: { label: 'Procurement', does: 'Budget heads, indents, quotations, orders, invoices and payments.', family: 'PX', setup: [['procBudgets', 'Budget heads']] },
  onlinebooking: { label: 'Online booking', does: 'Devotees book e-tickets on the temple website and pay online. Only the Executive Officer switches it on or off; the District Commissioner approves.', setup: [] },
  maintenance: { label: 'Maintenance contractor bills', does: 'Contractor bills for maintenance work orders, payout and warranty rework.', family: 'PX', setup: [] },
};
// Modules outside the hospitality registry that open the same way (MA-1): e-tickets (src/registry.ts) and donations and hundi (src/funds.ts).
// Their own services hold the state and the Ministry's change; the catalogue holds the request and the EO's approval.
export const externalModules = ['ticketing', 'funds'] as const;
export type ExternalModuleKey = typeof externalModules[number];
export type ExternalModule = { label: string; state(t: TempleRecord): Promise<string>;
  // The Ministry's change for `to`, and its decision (the sole Ministry officer decides his own proposal at once, ML-1).
  propose(session: string, t: TempleRecord, to: string, reason: string): Promise<{ id: string }>;
  decide(session: string, changeId: string, reason: string): Promise<unknown> };
const isExternal = (v: unknown): v is ExternalModuleKey => typeof v === 'string' && (externalModules as readonly string[]).includes(v);
const externalTransitions: Record<string, string[]> = { ...{ not_requested: ['active'], requested: ['active'], configuring: ['active'], awaiting_approval: ['active'] },
  active: ['suspended', 'retired'], suspended: ['active', 'retired'], retired: ['active'] };
const isModule = (v: unknown): v is HospitalityModule => typeof v === 'string' && (hospitalityModules as readonly string[]).includes(v);
const transitions: Record<string, string[]> = { not_requested: ['active'], active: ['suspended', 'retired'], suspended: ['active', 'retired'], retired: ['active'] };

// Dated commitments a module holds at a temple from a day (inclusive) up to an optional day (inclusive): bookings, scheduled rituals and
// programmes, and (pre-GCP batch 11) lease rent due, proposed leases and open lease auctions, approved indents and orders awaiting supply,
// invoices and contractor bills awaiting payment.
export async function commitments(r: Pick<Reader, 'find'>, institution: string, module: string, from: string, to?: string) {
  const out: ModuleImpact['commitments'] = [];
  const within = (day: string) => day >= from && (!to || day <= to);
  if (module === 'accommodation') for (const b of await r.find('bookings', { institution })) if ((b.status === 'confirmed' || b.status === 'awaiting_payment') && within(b.checkIn)) out.push({ kind: 'room_booking', id: b.id, number: b.number, day: b.checkIn });
  if (module === 'rituals') for (const o of await r.find('ritualOccurrences', { institution })) if (o.status === 'scheduled' && within(o.day)) out.push({ kind: 'ritual_occurrence', id: o.id, number: o.number, day: o.day });
  if (module === 'amenities') {
    for (const a of await r.find('amenityAppointments', { institution })) if (a.status === 'booked' && within(a.day)) out.push({ kind: 'amenity_appointment', id: a.id, number: a.number, day: a.day });
    for (const a of await r.find('amenityServiceBookings', { institution })) if (a.status === 'booked' && within((a as unknown as { day: string }).day)) out.push({ kind: 'vehicle_service_booking', id: a.id, number: a.number, day: (a as unknown as { day: string }).day });
  }
  if (module === 'mantapa') for (const p of await r.find('instProgrammes', { institution })) if ((p.status === 'requested' || p.status === 'confirmed') && within(p.day)) out.push({ kind: 'hall_programme', id: p.id, number: p.number, day: p.day });
  // Pre-GCP batch 11: estate and procurement (and maintenance contractor bills) hold dated commitments too.
  if (module === 'estate') {
    for (const l of await r.find('leases', { institution })) {
      if (l.status === 'active') { const due = l.schedule.find(p => within(p.dueOn)); if (due) out.push({ kind: 'lease_rent_due', id: l.id, number: l.number, day: due.dueOn }); }
      if (l.status === 'proposed') { const first = l.schedule[0]?.dueOn ?? l.startMonth + '-01'; const day = first < from ? from : first; if (within(day)) out.push({ kind: 'lease_proposed', id: l.id, number: l.number, day }); }
    }
    for (const a of await r.find('estateRecords', { institution, type: 'auction' })) if (a.status === 'open' && within(a.data.closesOn < from ? from : a.data.closesOn)) out.push({ kind: 'lease_auction', id: a.id, number: a.number ?? a.id, day: a.data.closesOn < from ? from : a.data.closesOn });
  }
  if (module === 'procurement') {
    const indents = await r.find('procIndents', { institution });
    const required = new Map(indents.map(i => [i.id, i.requiredBy]));
    const clamp = (day: string) => day < from ? from : day;
    for (const i of indents) if (i.status === 'approved' && within(clamp(i.requiredBy))) out.push({ kind: 'indent_to_order', id: i.id, number: i.number, day: clamp(i.requiredBy) });
    for (const o of await r.find('procOrders', { institution })) { const day = clamp(required.get(o.indentId) ?? from); if (o.status === 'approved' && within(day)) out.push({ kind: 'purchase_order', id: o.id, number: o.number, day }); }
    for (const v of await r.find('procInvoices', { institution })) { const day = clamp(v.invoiceDay); if ((v.status === 'approved' || v.status === 'payout_failed') && within(day)) out.push({ kind: 'invoice_payable', id: v.id, number: v.number, day }); }
  }
  if (module === 'maintenance') for (const b of await r.find('maintBills', { institution })) { const day = b.submittedAt.slice(0, 10) < from ? from : b.submittedAt.slice(0, 10); if (['submitted', 'verified', 'approved', 'payout_failed'].includes(b.status) && within(day)) out.push({ kind: 'contractor_bill', id: b.id, number: b.number, day }); }
  if (module === 'festivals') for (const f of await r.find('festivals', { institution })) if (['pending', 'approved', 'live'].includes(f.status) && f.endDay >= from && (!to || f.startDay <= to)) out.push({ kind: 'festival', id: f.id, number: f.number, day: f.startDay < from ? from : f.startDay });
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.number.localeCompare(b.number));
}
const byKind = (list: ModuleImpact['commitments']) => list.reduce((m, c) => ({ ...m, [c.kind]: (m[c.kind] ?? 0) + 1 }), {} as Record<string, number>);
const edgesOf = (s: RegistrySettings) => s.dependencies.map(e => e.split('>') as [string, string]);
async function stateOf(r: Pick<Reader, 'get'>, temple: TempleRecord, module: string) {
  return module === 'ticketing' ? temple.ticketing.state : (await r.get('modules', moduleKey(temple.id, module as HospitalityModule)))?.state ?? 'not_requested';
}

// The checks inside an approving module decision (RG-1, RG-3). Throws a refusal; the decision's transaction is then not committed.
export function makeModuleGuard(options: { production?: boolean }) {
  return async (tx: HospitalityTx, change: ModuleChange, temple: TempleRecord) => {
    // Production uses departmentally approved RG values only; without them the defaults apply, which keep decisions as they were.
    const rg = await registryFamily.forDistrict(tx, temple.stateScope, temple.jurisdiction, !!options.production);
    const s = rg.settings as RegistrySettings, edges = edgesOf(s), today = istDay(tx.now());
    if (change.to === 'active') {
      const missing: string[] = [];
      // A dependency that is a module is fenced (written) here, so a concurrent suspension of it conflicts with this activation instead of
      // committing beside it; ticketing lives in the registry store and is only read.
      for (const [, needs] of edges.filter(([m]) => m === change.module)) {
        if (needs === 'ticketing') { if (temple.ticketing.state !== 'active') missing.push(needs); continue; }
        if (!await tx.update('modules', moduleKey(temple.id, needs as HospitalityModule), { state: 'active' }, { fencedAt: tx.now().toISOString() } as never)) missing.push(needs);
      }
      if (missing.length) throw new Refusal('module_dependency_inactive', 409, { needs: missing.join(',') });
      if (change.from === 'suspended') {
        // Reactivation: what fell inside the suspension is listed for follow-up.
        const suspendedOn = (await tx.find('changes', { moduleKey: change.moduleKey, status: 'approved' })).filter(c => c.to === 'suspended').sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''))[0];
        const since = suspendedOn?.decidedAt ? istDay(new Date(suspendedOn.decidedAt)) : today;
        const lapsed = await commitments(tx, temple.id, change.module, since, today);
        const r: ModuleImpact = { id: randomUUID(), kind: 'reactivation', changeId: change.id, institution: temple.id, jurisdiction: temple.jurisdiction, module: change.module, from: change.from, to: change.to,
          at: tx.now().toISOString(), by: 'system', commitments: lapsed, count: lapsed.length, byKind: byKind(lapsed), since, version: 1, ...(change.synthetic ? { synthetic: true } : {}) };
        await tx.insert('moduleImpacts', r);
      }
      return;
    }
    if (change.to !== 'suspended' && change.to !== 'retired') return;
    const dependents: string[] = [];
    for (const [m] of edges.filter(([, needs]) => needs === change.module)) if (await stateOf(tx, temple, m) === 'active') dependents.push(m);
    if (dependents.length) throw new Refusal('module_has_active_dependents', 409, { dependents: dependents.join(',') });
    const now = await commitments(tx, temple.id, change.module, today);
    if (change.to === 'retired' && !s.retireWithFutureCommitments && now.length) throw new Refusal('module_has_future_commitments', 409, { count: now.length });
    if (s.impactAckRequired && now.length) {
      const [a] = await tx.find('moduleImpacts', { changeId: change.id, kind: 'assessment' });
      if (!a || !a.acknowledged) throw new Refusal('impact_assessment_required', 409);
      if (tx.now().getTime() - new Date(a.at).getTime() > s.assessmentValidHours * 3_600_000) throw new Refusal('impact_assessment_stale', 409);
      const same = a.count === now.length && a.commitments.every(c => now.some(x => x.id === c.id));
      if (!same) throw new Refusal('impact_changed_since_assessment', 409, { assessed: a.count, now: now.length });
    }
  };
}

export function makeModuleCatalogue(store: HospitalityStore, access: FundAccess, options: HospitalityOptions & { proposeModule: (session: string, body: Record<string, unknown>) => Promise<ModuleChange>; decideModule?: (session: string, body: Record<string, unknown>) => Promise<unknown> }) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, guarded, can, readAs, synthetic } = core;
  const external: Partial<Record<ExternalModuleKey, ExternalModule>> = {};
  const production = !!options.production;
  const settingsOf = (t: TempleRecord) => registryFamily.forDistrict(store, t.stateScope, t.jurisdiction, production);
  const ministry = (t: TempleRecord) => ({ id: t.stateScope, jurisdiction: t.jurisdiction });
  const own = (t: TempleRecord) => ({ id: t.id, jurisdiction: t.jurisdiction });
  const keyOf = (body: Record<string, unknown>) => typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
  const entry = (by: string, at: string, action: string) => ({ at, by, action });
  async function temple404(op: Operation, id: unknown) {
    const t = typeof id === 'string' && /^[a-z0-9-]{3,64}$/.test(id) ? await options.registry.temple(id) : null;
    return t ?? refuse(op, 'temple_not_found', 404);
  }
  // The viewer's temple: the executive officer's (or a temple reader's) own, or one named by a Ministry registry officer with jurisdiction.
  async function viewerTemple(op: Operation, named: unknown) {
    const a = op.actor.assignment;
    if (!a) return refuse(op, 'assignment_required', 403);
    const mine = await options.registry.temple(a.institution);
    if (mine) {
      if (!can(op, 'registry.module.request', own(mine)) && !can(op, 'temple.operations.read', own(mine), readAs(op))) return refuse(op, 'permission_denied', 403, own(mine), mine.id);
      return { temple: mine, as: 'temple' as const };
    }
    const t = await temple404(op, named);
    if (!['registry.propose', 'registry.approve', 'oversight.state.read', 'oversight.jurisdiction.read'].some(p => core.decide(op, p, ministry(t), readAs(op)))) return refuse(op, 'permission_denied', 403, own(t), t.id);
    return { temple: t, as: 'ministry' as const };
  }
  async function entryFor(t: TempleRecord, module: HospitalityModule, s: RegistrySettings, today: string, reviewer?: Operation) {
    const meta = moduleMeta[module], state = await stateOf(store, t, module);
    const edges = recommendedDependencies.map(e => [...e.split('>'), s.dependencies.includes(e)] as [string, string, boolean]);
    const deps = [];
    for (const [, needs, enforced] of edges.filter(([m]) => m === module)) deps.push({ module: needs, state: await stateOf(store, t, needs), enforced });
    const dependents = [];
    for (const [m, , enforced] of edges.filter(([, needs]) => needs === module)) dependents.push({ module: m, state: await stateOf(store, t, m), enforced });
    const setup: Record<string, number> = {};
    for (const [kind, label] of meta.setup) setup[label] = (await store.find(kind as never, { institution: t.id } as never, 5000)).length;
    const rules = meta.family ? await ruleStatus(store, t.stateScope, t.jurisdiction, meta.family) : [];
    const rulesReady = rules.every(r => r.approved && !r.approved.synthetic);
    const pending = (await store.find('changes', { moduleKey: moduleKey(t.id, module), status: 'pending' }))[0] ?? null;
    const held = await commitments(store, t.id, module, today);
    const next = transitions[state] ?? [];
    return { module, label: meta.label, does: meta.does, state, next, dependencies: deps, dependents, setup, rules: { family: meta.family ?? null, total: rules.length, decided: rules.filter(r => r.approved && !r.approved.synthetic).length, ready: rulesReady },
      pendingChange: pending ? { id: pending.id, from: pending.from, to: pending.to, proposedAt: pending.proposedAt, canDecide: !!reviewer && (pending.proposedBy !== reviewer.actor.personId || soleOfficerActor(reviewer.actor)) && !!core.decide(reviewer, 'registry.approve', ministry(t), { initiatorPersonId: pending.proposedBy, amountMinor: 0 }) } : null, commitments: held.length,
      preview: { activate: next.includes('active') ? { blockedBy: deps.filter(d => d.enforced && d.state !== 'active').map(d => d.module), recommended: deps.filter(d => !d.enforced && d.state !== 'active').map(d => d.module), productionBlockedByRules: !rulesReady && !!meta.family } : null,
        suspend: next.includes('suspended') ? { blockedBy: dependents.filter(d => d.enforced && d.state === 'active').map(d => d.module), commitments: held.length } : null,
        retire: next.includes('retired') ? { blockedBy: dependents.filter(d => d.enforced && d.state === 'active').map(d => d.module), commitments: held.length, refusedForCommitments: !s.retireWithFutureCommitments && held.length > 0 } : null } };
  }
  const reqView = (r: ModuleRequest) => { const { openKey: _o, ...rest } = r; return rest; };

  return {
    async catalogue(session: string, templeId?: unknown) {
      const op = await operation(session, 'registry.modules.read');
      const v = await viewerTemple(op, templeId);
      const t = v.temple, rg = await settingsOf(t), s = rg.settings as RegistrySettings, today = istDay(op.at);
      const modules = [];
      for (const m of hospitalityModules) modules.push(await entryFor(t, m, s, today, v.as === 'ministry' ? op : undefined));
      const requests = (await store.find('moduleRequests', { institution: t.id }, 500)).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)).map(reqView);
      const impacts = (await store.find('moduleImpacts', { institution: t.id }, 500)).sort((a, b) => b.at.localeCompare(a.at));
      await store.record(event(op, 'allowed', own(t), t.id, { viewer: v.as, modules: modules.length, requests: requests.filter(r => r.status === 'requested').length }));
      // MA-1: e-tickets and donations and hundi are asked for here too; which modules this viewer may ask for (the EO: any).
      const others = [];
      for (const [key, m] of Object.entries(external) as [ExternalModuleKey, ExternalModule][]) others.push({ module: key, label: m.label, state: await m.state(t), next: externalTransitions[await m.state(t)] ?? [] });
      const role = op.actor.assignment?.role ?? '';
      // OM-1: a joined person asks with every job that may ask (each administrator job adds its own modules; the EO's job, any).
      const askers = askingSeats(op.actor.assignment), eoAsks = askers.some(x => x.role === 'executive-officer');
      const asks = v.as !== 'temple' || !can(op, 'registry.module.request', own(t)) ? [] : eoAsks ? [...hospitalityModules, ...others.map(o => o.module)] : [...new Set(askers.flatMap(x => modulesOfAdministrator(x.role)))];
      return { temple: { id: t.id, name: t.name, registryCode: t.registryCode, ...itmsIdentity(t), jurisdiction: t.jurisdiction }, viewer: v.as, today, personId: op.actor.personId,
        role, asks, others, eo: v.as === 'temple' && eoAsks && can(op, 'registry.module.request', own(t)),
        ticketing: { state: t.ticketing.state, kinds: t.ticketing.kinds }, modules, requests, impacts, settings: s, rules: { sources: rg.sources, productionReady: rg.productionReady, missing: rg.missing },
        can: { request: v.as === 'temple' && can(op, 'registry.module.request', own(t)), forward: v.as === 'ministry' && !!core.decide(op, 'registry.propose', ministry(t), { amountMinor: 0 }),
          acknowledge: v.as === 'ministry' && (!!core.decide(op, 'registry.propose', ministry(t), { amountMinor: 0 }) || !!core.decide(op, 'registry.approve', ministry(t), { initiatorPersonId: 'registry:none', amountMinor: 0 })) } };
    },
    async request(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.module.request');
      const a = op.actor.assignment, t = a ? await options.registry.temple(a.institution) : null;
      if (!t || !can(op, 'registry.module.request', own(t))) return refuse(op, 'permission_denied', 403, t ? own(t) : undefined);
      if (production && !(await settingsOf(t)).productionReady) return refuse(op, 'registry_rules_pending', 409, own(t), t.id);
      const ext = isExternal(body.module) ? external[body.module] : undefined;
      const module = isModule(body.module) || ext ? body.module as string : null, requestKey = keyOf(body), reason = text(body.reason, 10, 300);
      // MA-1: a module administrator asks only for its own module; the Executive Officer may ask for any (and then nobody at the temple approves
      // it again: the same-person rule passes it straight to the District Commissioner).
      const askers = askingSeats(a), eo = askers.some(x => x.role === 'executive-officer');
      if (module && !eo && !askers.some(x => !isModuleAdministrator(x.role) || modulesOfAdministrator(x.role).includes(module))) return refuse(op, 'not_module_administrator', 403, own(t), t.id, { module });
      const state = module ? ext ? await ext.state(t) : await stateOf(store, t, module) : null;
      const to = body.to === 'active' || body.to === 'suspended' || body.to === 'retired' ? body.to : null;
      const allowed = module ? (ext ? externalTransitions : transitions)[state!] ?? [] : [];
      const invalid = !requestKey ? 'request_key_required' : !module ? 'invalid_module' : !to || !allowed.includes(to) ? 'invalid_module_change' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, own(t), t.id, { module: module ?? 'invalid', to: to ?? 'invalid' });
      const s = (await settingsOf(t)).settings as RegistrySettings;
      const e = ext ? null : await entryFor(t, module as HospitalityModule, s, istDay(op.at));
      return guarded(op, own(t), t.id, async tx => {
        const [seen] = await tx.find('moduleRequests', { institution: t.id, requestKey: requestKey! });
        if (seen) { if (seen.requestedBy !== op.actor.personId || seen.module !== module) throw new Refusal('request_key_reused', 409); return { request: reqView(seen), replayed: true }; }
        const at = tx.now().toISOString(), seq = await tx.nextNumber(t.id, 'RG-MR');
        const r: ModuleRequest = { id: randomUUID(), institution: t.id, jurisdiction: t.jurisdiction, stateScope: t.stateScope, number: `${t.registryCode}/MR/${String(seq).padStart(6, '0')}`, requestKey: requestKey!,
          module: module!, to: to!, reason: reason!, status: eo ? 'requested' : 'awaiting_eo', openKey: t.id + ':' + module, requestedBy: op.actor.personId, requestedRole: a!.role, requestedAt: at,
          preview: e ? { from: state!, missingDependencies: e.dependencies.filter(d => d.enforced && d.state !== 'active').map(d => d.module), activeDependents: e.dependents.filter(d => d.enforced && d.state === 'active').map(d => d.module), setup: e.setup, rulesReady: e.rules.ready, commitments: e.commitments }
            : { from: state!, missingDependencies: [], activeDependents: [], setup: {}, rulesReady: true, commitments: 0 },
          version: 1, history: [entry(op.actor.personId, at, 'requested'), ...(eo ? [entry(op.actor.personId, at, 'eo_approved')] : [])], ...(eo ? { eoApproved: { by: op.actor.personId, at, note: 'Asked by the Executive Officer' } } : {}), ...synthetic(op) };
        if (await tx.insert('moduleRequests', r) === 'duplicate') throw new Refusal('module_request_open', 409);
        await tx.append(event(op, 'allowed', own(t), r.id, { request: r.number, module: module!, from: state!, to: to!, missingDependencies: r.preview.missingDependencies.length, commitments: r.preview.commitments, reasonChars: reason!.length, toEo: !eo }));
        return { request: reqView(r), replayed: false };
      });
    },
    // MA-1: the Executive Officer approves an administrator's request (it then goes to the District Commissioner) or sends it back.
    async eoDecide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.module.request.eo');
      const r = typeof body.request === 'string' && uuidPattern.test(body.request) ? await store.get('moduleRequests', body.request) : null;
      const t = r ? await options.registry.temple(r.institution) : null;
      if (!r || !t) return refuse(op, 'request_not_found', 404);
      const a = op.actor.assignment;
      if (!a || a.role !== 'executive-officer' || a.institution !== t.id || !can(op, 'registry.module.request', own(t))) return refuse(op, 'permission_denied', 403, own(t), r.id);
      if (r.requestedBy === op.actor.personId) return refuse(op, 'self_approval', 403, own(t), r.id);
      const outcome = body.outcome === 'approve' || body.outcome === 'send_back' ? body.outcome : null, note = text(body.note, 5, 300);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_outcome' : 'note_required', 400, own(t), r.id);
      if (r.status !== 'awaiting_eo') return refuse(op, 'request_already_handled', 409, own(t), r.id, { status: r.status });
      return guarded(op, own(t), r.id, async tx => {
        const x = (await tx.get('moduleRequests', r.id))!;
        if (x.status !== 'awaiting_eo') throw new Refusal('request_already_handled', 409);
        const at = tx.now().toISOString();
        const set = outcome === 'approve' ? { status: 'requested' as const, eoApproved: { by: op.actor.personId, at, note: note! } } : { status: 'declined' as const, declined: { by: op.actor.personId, at, note: note!, eo: true } };
        if (!await tx.update('moduleRequests', x.id, { version: x.version }, { ...set, version: x.version + 1, history: [...x.history, entry(op.actor.personId, at, outcome === 'approve' ? 'eo_approved' : 'eo_sent_back')] } as never, outcome === 'approve' ? [] : ['openKey'])) throw new Refusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', own(t), x.id, { request: x.number, module: x.module, to: x.to, outcome: outcome!, noteChars: note!.length }));
        return { request: reqView({ ...x, ...set, version: x.version + 1 } as ModuleRequest), replayed: false };
      });
    },
    // Requests waiting for the Executive Officer at the viewer's own temple (MA-1).
    async awaitingEo(institution: string) {
      return (await store.find('moduleRequests', { institution, status: 'awaiting_eo' }, 200)).sort((a, b) => a.requestedAt.localeCompare(b.requestedAt)).map(reqView);
    },
    // The temple's latest request for a module (any status), for the e-ticket and fund paths (MA-1).
    async latestRequest(institution: string, module: string) {
      const r = (await store.find('moduleRequests', { institution, module }, 500)).sort((x, y) => y.requestedAt.localeCompare(x.requestedAt))[0];
      return r ? reqView(r) : null;
    },
    bindExternal(modules: Partial<Record<ExternalModuleKey, ExternalModule>>) { Object.assign(external, modules); },
    // A Ministry registry operator forwards the request as a module change (src/hospitality-core.ts proposeModule) or declines it.
    async handleRequest(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.module.request.handle');
      const r = typeof body.request === 'string' && uuidPattern.test(body.request) ? await store.get('moduleRequests', body.request) : null;
      const t = r ? await options.registry.temple(r.institution) : null;
      if (!r || !t) return refuse(op, 'request_not_found', 404);
      if (!core.decide(op, 'registry.propose', ministry(t), { amountMinor: 0 })) return refuse(op, 'permission_denied', 403, own(t), r.id);
      // ML-1: the sole Ministry officer approves a request in one step (forwarded and decided by him at once, both recorded).
      const approveNow = body.outcome === 'approve' && soleOfficerActor(op.actor) && !!options.decideModule;
      const outcome = body.outcome === 'forward' || body.outcome === 'decline' ? body.outcome : approveNow ? 'forward' as const : null, note = text(body.note, 5, 300);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_outcome' : 'note_required', 400, own(t), r.id);
      if (r.status !== 'requested') return refuse(op, 'request_already_handled', 409, own(t), r.id, { status: r.status });
      const ext = isExternal(r.module) ? external[r.module] : undefined;
      const change = outcome === 'forward' ? ext ? await ext.propose(session, t, r.to, `${r.number}: ${note}`.slice(0, 250)) : await options.proposeModule(session, { temple: t.id, module: r.module, state: r.to, reason: `${r.number}: ${note}`.slice(0, 250) }) : null;
      return guarded(op, own(t), r.id, async tx => {
        const x = (await tx.get('moduleRequests', r.id))!;
        if (x.status !== 'requested') throw new Refusal('request_already_handled', 409);
        const at = tx.now().toISOString();
        const set = outcome === 'forward' ? { status: 'forwarded' as const, forwarded: { by: op.actor.personId, at, changeId: change!.id } } : { status: 'declined' as const, declined: { by: op.actor.personId, at, note: note! } };
        if (!await tx.update('moduleRequests', x.id, { version: x.version }, { ...set, version: x.version + 1, history: [...x.history, entry(op.actor.personId, at, outcome!)] } as never, ['openKey'])) throw new Refusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', own(t), x.id, { request: x.number, module: x.module, outcome: outcome!, ...(change ? { change: change.id } : {}), noteChars: note!.length }));
        return { request: reqView({ ...x, ...set, version: x.version + 1 } as ModuleRequest), change, replayed: false };
      }).then(async done => approveNow && done.change ? { ...done, decided: ext ? await ext.decide(session, done.change.id, note!) : await options.decideModule!(session, { change: done.change.id, decision: 'approve', reason: note }) } : done);
    },
    async withdrawRequest(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.module.request.withdraw');
      const r = typeof body.request === 'string' && uuidPattern.test(body.request) ? await store.get('moduleRequests', body.request) : null;
      if (!r) return refuse(op, 'request_not_found', 404);
      if (r.requestedBy !== op.actor.personId || op.actor.assignment?.institution !== r.institution) return refuse(op, 'permission_denied', 403, { id: r.institution, jurisdiction: r.jurisdiction }, r.id);
      return guarded(op, { id: r.institution, jurisdiction: r.jurisdiction }, r.id, async tx => {
        const x = (await tx.get('moduleRequests', r.id))!;
        if (x.status === 'withdrawn') return { request: reqView(x), replayed: true };
        if (x.status !== 'requested' && x.status !== 'awaiting_eo') throw new Refusal('request_already_handled', 409);
        const at = tx.now().toISOString();
        if (!await tx.update('moduleRequests', x.id, { version: x.version }, { status: 'withdrawn', version: x.version + 1, history: [...x.history, entry(op.actor.personId, at, 'withdrawn')] } as never, ['openKey'])) throw new Refusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', { id: x.institution, jurisdiction: x.jurisdiction }, x.id, { request: x.number }));
        return { request: reqView({ ...x, status: 'withdrawn', version: x.version + 1 }), replayed: false };
      });
    },
    // RG-3: list the commitments a pending suspension or retirement would affect, and record a Ministry officer's acknowledgement.
    async assessImpact(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.module.impact');
      const change = typeof body.change === 'string' && uuidPattern.test(body.change) ? await store.get('changes', body.change) : null;
      const t = change ? await options.registry.temple(change.templeId) : null;
      if (!change || !t) return refuse(op, 'change_not_found', 404);
      if (!core.decide(op, 'registry.propose', ministry(t), { amountMinor: 0 }) && !core.decide(op, 'registry.approve', ministry(t), { initiatorPersonId: 'registry:none', amountMinor: 0 })) return refuse(op, 'permission_denied', 403, own(t), change.id);
      if (change.status !== 'pending' || (change.to !== 'suspended' && change.to !== 'retired')) return refuse(op, 'impact_not_applicable', 409, own(t), change.id);
      const note = text(body.note, 10, 500);
      if (!note) return refuse(op, 'note_required', 400, own(t), change.id);
      const list = await commitments(store, t.id, change.module, istDay(op.at));
      return guarded(op, own(t), change.id, async tx => {
        const at = tx.now().toISOString();
        const [old] = await tx.find('moduleImpacts', { changeId: change.id, kind: 'assessment' });
        const x: ModuleImpact = { id: old?.id ?? randomUUID(), kind: 'assessment', changeId: change.id, institution: t.id, jurisdiction: t.jurisdiction, module: change.module, from: change.from, to: change.to, at, by: op.actor.personId,
          commitments: list, count: list.length, byKind: byKind(list), acknowledged: { by: op.actor.personId, at, note: note! }, version: (old?.version ?? 0) + 1, ...synthetic(op) };
        if (old) { if (!await tx.update('moduleImpacts', old.id, { version: old.version }, x as never)) throw new Refusal('concurrent_change', 409); }
        else if (await tx.insert('moduleImpacts', x) === 'duplicate') throw new Refusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', own(t), change.id, { module: change.module, to: change.to, commitments: list.length, ...Object.fromEntries(Object.entries(x.byKind)), noteChars: note!.length, reassessed: !!old }));
        return { impact: x };
      });
    },
    // States of the registry modules at one temple (module -> state; absent = not requested). The sidebar's frame only (which modules
    // show their pages and which show one "Not open" line); not evidenced, like the navigation itself.
    async states(institution: string): Promise<Record<string, string>> {
      const out: Record<string, string> = {};
      for (const m of await store.find('modules', { templeId: institution } as never, 500)) out[(m as { module: string }).module] = (m as { state: string }).state;
      return out;
    },
    // Readiness milestones of modules at the viewer's own temple (module pages and the role view home). Any assignment at the temple may read
    // them: they say what is still needed and who acts, from the same records the catalogue shows. Not evidenced: it is the page's frame, as
    // the navigation is; the module's own reads below it are evidenced as before. Staff counts come from the caller (access.roleCounts).
    async readiness(session: string, modules: string[], staff: Record<string, number> | null): Promise<Readiness[]> {
      const op = await operation(session, 'registry.modules.readiness');
      const a = op.actor.assignment;
      const t = a ? await options.registry.temple(a.institution) : null;
      if (!t) return [];
      const s = (await settingsOf(t)).settings as RegistrySettings, today = istDay(op.at);
      const out: Readiness[] = [];
      for (const module of modules.filter(isModule)) {
        const meta = moduleMeta[module], state = await stateOf(store, t, module), key = moduleKey(t.id, module);
        const changes = await store.find('changes', { moduleKey: key });
        const pending = changes.find(c => c.status === 'pending' && c.to === 'active') ?? null;
        const approved = changes.filter(c => c.status === 'approved' && c.to === 'active').sort((x, y) => (y.decidedAt ?? '').localeCompare(x.decidedAt ?? ''))[0];
        const request = (await store.find('moduleRequests', { institution: t.id, module }, 500)).sort((x, y) => y.requestedAt.localeCompare(x.requestedAt))[0] ?? null;
        const milestones: Milestone[] = activationMilestones(state, request, pending, approved?.decidedAt, module);
        const needs = edgesOf(s).filter(([m]) => m === module).map(([, n]) => n);
        if (needs.length) {
          const missing = [];
          for (const n of needs) if (await stateOf(store, t, n) !== 'active') missing.push(n);
          const label = (n: string) => n === 'ticketing' ? 'E-ticketing' : moduleMeta[n as HospitalityModule]?.label ?? n;
          milestones.push({ id: 'dependencies', title: 'Open the modules it needs first', who: 'Executive Officer asks, the Ministry approves', roles: ['executive-officer'], block: true,
            state: missing.length ? 'todo' : 'done', status: missing.length ? 'Not open yet: ' + missing.map(label).join(', ') : needs.map(label).join(', ') + ' open',
            note: 'Required by the department', href: '/temple/modules', action: 'Modules' });
        }
        if (meta.family) {
          const rules = await ruleStatus(store, t.stateScope, t.jurisdiction, meta.family);
          const decided = rules.filter(r => r.approved && !r.approved.synthetic).length;
          const ids = rules.map(r => r.id);
          milestones.push({ id: 'rules', title: `Decide departmental rules ${ids[0]} to ${ids.at(-1)}`, who: 'Ministry registry operator proposes, Ministry registry approver decides',
            roles: ['registry-operator', 'registry-approver'], block: true, state: decided === rules.length ? 'done' : rules.some(r => r.open) ? 'waiting' : 'todo',
            status: `${decided} of ${rules.length} decided${decided < rules.length && !production ? ' · development uses demo values' : ''}`,
            note: production ? 'From a departmental order' : 'Production refuses without them; demo values never count' });
        }
        if (meta.setup.length) {
          const counts: [string, number][] = [];
          for (const [kind, label] of meta.setup) counts.push([label, (await store.find(kind as never, { institution: t.id } as never, 5000)).length]);
          const perms = [...new Set(meta.setup.map(([kind]) => setupPermission[kind]).filter((p): p is string => !!p))];
          const roles = [...new Set(perms.flatMap(p=>templeRolesWith(p,a?.eoFinal)))];
          const committees = meta.setup.some(([kind]) => setupPermission[kind] === null);
          milestones.push({ id: 'setup', title: 'Record the setup', who: [roles.length ? roleList(roles) : '', committees ? 'committees from a decided governance case' : ''].filter(Boolean).join('; '),
            roles, block: false, state: counts.every(([, n]) => n > 0) ? 'done' : 'todo', status: counts.map(([l, n]) => `${l} ${n}`).join(' · '),
            note: 'Needed before the first transaction', href: '', action: 'Set up' });
        }
        if (module === 'accommodation' || module === 'prasada') {
          const targets = module === 'accommodation' ? (await store.find('roomTypes', { institution: t.id }, 2000)).filter(x => x.status === 'active' && x.charge === 'paid')
            : (await store.find('offerings', { institution: t.id }, 2000)).filter(x => x.status === 'active' && x.charge === 'paid');
          let rated = 0;
          for (const x of targets) if (await core.rateOn(store, x.id, today)) rated++;
          milestones.push({ id: 'rates', title: module === 'accommodation' ? 'Approve nightly rates for paid room types' : 'Approve rates for paid offerings',
            who: a?.eoFinal ? 'Module Supervisor proposes, Executive Officer approves' : 'Executive Officer proposes, Appointed administrator approves', roles: ['executive-officer', a?.eoFinal ? 'module-supervisor' : 'appointed-administrator'], block: false,
            state: rated === targets.length ? 'done' : 'todo', status: targets.length ? `${rated} of ${targets.length} paid ${module === 'accommodation' ? 'room types' : 'offerings'} have a rate in force` : 'No paid items yet',
            note: 'A paid item without an approved rate cannot be sold', href: '', action: 'Propose or approve' });
        }
        const people = staffMilestone(module, staff,a?.eoFinal);
        if (people) milestones.push(people);
        out.push({ module, label: meta.label, state, open: state === 'active', since: state === 'active' ? sinceLabel(approved?.decidedAt) || undefined : undefined, milestones });
      }
      return out;
    },
    // Ministry list of pending changes and open requests in scope (for the registry officer's page).
    async ministryQueue(session: string) {
      const op = await operation(session, 'registry.modules.queue');
      const a = op.actor.assignment;
      if (!a || !['registry.propose', 'registry.approve'].some(p => core.decide(op, p, { id: a.institution, jurisdiction: a.jurisdiction }, readAs(op)))) return refuse(op, 'permission_denied', 403);
      const inScope = (x: { jurisdiction?: string; stateScope?: string }) => x.stateScope === a.institution && (!a.jurisdiction || x.jurisdiction === a.jurisdiction);
      const requests = (await store.find('moduleRequests', { status: 'requested' }, 2000)).filter(inScope).map(reqView);
      const changes = (await store.find('changes', { status: 'pending' }, 2000)).filter(inScope);
      const impacts = new Map((await store.find('moduleImpacts', { kind: 'assessment' }, 5000)).map(x => [x.changeId, x]));
      await store.record(event(op, 'allowed', { id: a.institution, jurisdiction: a.jurisdiction }, a.institution, { requests: requests.length, changes: changes.length }));
      return { personId: op.actor.personId, requests, changes: changes.map(c => ({ ...c, impact: impacts.get(c.id) ?? null, needsImpact: c.to === 'suspended' || c.to === 'retired' })) };
    },
  };
}
export type ModuleCatalogue = ReturnType<typeof makeModuleCatalogue>;
void redactText;

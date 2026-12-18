import { readTempleProfile, type TempleProfile } from './temple-profile.ts';
// Temple registry, onboarding and per-temple ticketing module lifecycle.
// Identifiers: `id` is the immutable internal temple ID (the institution value used by assignments, records and evidence; never updated).
// `registryCode` is the separate, unique public registry code, allocated once when the temple is registered. Codes issued elsewhere
// (government codes, oversight summary IDs) are kept as `externalIds` and never replace either.
// Authority rules here are illustrative engineering defaults, not confirmed departmental rules (docs/modules/registry.md).
import { createHash, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import { redactText } from './evidence.ts';
import { orderInstruments, readAuthorityOrder } from './authority-order.ts';
import type { AuthorityOrder } from './authority-order.ts';
import type { EvidenceInput } from './evidence.ts';
import { assignmentWorkspace, eoDecisions, grantedPermissions, isAuthorityPermission, policyVersion, roleTemplate, roleDecision } from './roles.ts';
import type { Assignment, Resource } from './roles.ts';

// Blueprint lifecycle. `not_requested` is the state before any request (the earlier slice called it `disabled`).
export const moduleStates = ['not_requested', 'requested', 'configuring', 'awaiting_approval', 'active', 'suspended', 'retired'] as const;
export type ModuleState = typeof moduleStates[number];
export const legacyStates: Record<string, ModuleState> = { disabled: 'not_requested', setup: 'configuring', live: 'active' };
export const serviceKinds = ['darshan', 'seva'] as const;
export type ServiceKind = typeof serviceKinds[number];
export type TicketingSettings = { state: ModuleState; kinds: ServiceKind[] };
export type ExternalId = { scheme: string; value: string };

export type TempleRecord = Partial<TempleProfile> & {
  id: string; registryCode: string; externalIds: ExternalId[]; name: string; jurisdiction: string; stateScope: string; status: 'active';
  ticketing: TicketingSettings; version: number; createdAt: string; updatedAt: string;
  origin: 'onboarding' | 'backfill' | 'fixture'; lastChangeId?: string;
  // Incremented inside every catalogue/tariff write transaction: makes those writes conflict with any concurrent registry change.
  tariffAdministrator?: string;
  firstOfficer?: string;
  // One approval line (src/approval-line.ts): the administrator prepares and checks, the EO approves.
  approvalLine?: 'single';
  writeFence?: number;
  synthetic?: boolean; fixtureId?: string;
};
export type ChangeKind = 'onboard' | 'ticketing' | 'activation' | 'officer' | 'administrator';
export type ChangeStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export type RegistryChange = {
  id: string; templeId: string; stateScope: string; jurisdiction: string; kind: ChangeKind;
  proposed: { profile?: TempleProfile; approvalLimitMinor?: number; authorityEnds?: string; nominee?: string; name?: string; externalIds?: ExternalId[]; ticketing: TicketingSettings };
  before: { ticketing: TicketingSettings; version: number } | null; baseVersion: number;
  proposedBy: string; proposedAt: string; reason: string; proposalEventId: string;
  status: ChangeStatus;
  decision?: { by: string; at: string; reason: string; authorityReference?: string; outcome: Exclude<ChangeStatus, 'pending'>;
    // The department's order the approver records with an EO appointment: it is what gives the EO's decisions their authority.
    order?: AuthorityOrder };
};
type NewChange = Omit<RegistryChange, 'proposalEventId'>;
export function officerAssignment(change: RegistryChange, at: string): Assignment {
  if (change.kind === 'administrator') {
    const validFrom = new Date(at), validUntil = new Date(change.proposed.authorityEnds!);
    return { id: change.id, role: 'appointed-administrator', institution: change.templeId, jurisdiction: change.jurisdiction,
      permissions: ['tariff.read', 'tariff.approve'], validFrom, validUntil,
      authority: [{ reference: change.id, permission: 'tariff.approve', maximumAmountMinor: change.proposed.approvalLimitMinor!, validFrom, validUntil }] };
  }
  // A newly appointed EO is the temple's final approver (the EO-final model). Each decision that needs an authority instrument carries the
  // department's order recorded by the Ministry approver; without an order the EO holds the decisions but cannot use them.
  const order = change.decision?.order;
  const validFrom = new Date(at);
  return { id: change.id, role: 'executive-officer', institution: change.templeId, jurisdiction: change.jurisdiction, eoFinal: true,
    permissions: [...roleTemplate('executive-officer', true)], validFrom,
    ...(order ? { authority: orderInstruments(order, eoDecisions().filter(isAuthorityPermission), validFrom) } : {}) };
}
export type Decision = NonNullable<RegistryChange['decision']>;
export type RegistryScope = { stateScope: string; jurisdiction?: string };
// A direct temple-side lifecycle step applied by the temple's own Executive Officer (no Ministry decision involved).
export type TempleStep = { templeId: string; baseVersion: number; ticketing: TicketingSettings; at: string; submit?: NewChange };

export type ApplyResult = 'saved' | 'conflict' | 'taken' | 'stale';
export interface RegistryStore {
  eligibleOfficer(person: string, institution: string, role?: string): Promise<boolean>;
  temple(id: string): Promise<TempleRecord | null>;
  list(scope: RegistryScope): Promise<TempleRecord[]>;
  byCode(code: string): Promise<TempleRecord | null>;
  jurisdictions(stateScope: string): Promise<string[]>;
  externalIdTaken(id: ExternalId): Promise<boolean>;
  change(id: string): Promise<RegistryChange | null>;
  changes(templeId: string): Promise<RegistryChange[]>;
  pending(scope: RegistryScope): Promise<RegistryChange[]>;
  record(event: EvidenceInput): Promise<void>;
  // 'conflict': a change is already pending for this temple, or (onboarding) the identifier is taken.
  propose(change: NewChange, event: EvidenceInput): Promise<'saved' | 'conflict'>;
  // Approve applies the change. Reject and withdraw close it, keep it in history and free the pending lock; closing an activation
  // request returns the temple to configuring. 'conflict': already closed. 'stale': the temple changed since the proposal.
  approve(change: RegistryChange, decision: Decision, event: EvidenceInput, at: string): Promise<ApplyResult>;
  close(change: RegistryChange, decision: Decision, event: EvidenceInput, at: string): Promise<ApplyResult>;
  // Temple-side request/setup/submit. 'stale': version moved; 'conflict': a change is already pending.
  step(step: TempleStep, event: EvidenceInput): Promise<ApplyResult>;
}

// States in which temple staff may draft catalogue items and tariffs. Public eligibility additionally needs `active`.
export const writableStates: readonly ModuleState[] = ['configuring', 'awaiting_approval', 'active'];
// Ministry two-person transitions (registry.propose -> registry.approve). Activation from configuring is also reachable via the
// temple's own submission, which still needs the same independent Ministry approval.
const ministryTransitions: Record<ModuleState, readonly ModuleState[]> = {
  // MA-1 (Shashi 2026-12-18): the District Commissioner's approval of a temple's request opens e-tickets at once (no setup stage first).
  not_requested: ['configuring', 'active', 'retired'], requested: ['configuring', 'active', 'retired'], configuring: ['active', 'retired'],
  awaiting_approval: [], active: ['suspended', 'retired'], suspended: ['active', 'configuring', 'retired'], retired: ['configuring', 'active'],
};
export const templeIdPattern = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const externalValuePattern = /^[A-Za-z0-9][A-Za-z0-9/._-]{0,39}$/;
const jurisdictionPattern = /^[a-z0-9][a-z0-9-]{0,62}$/;
const changeIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const readPermissions = ['registry.propose', 'registry.approve', 'oversight.state.read', 'oversight.jurisdiction.read'];
const templeReadPermissions = ['temple.operations.read', 'tariff.read', 'tariff.propose', 'tariff.approve', 'registry.module.request'];
const clean = (value: unknown, max: number) => typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
const sameKinds = (a: readonly ServiceKind[], b: readonly ServiceKind[]) => a.length === b.length && a.every(kind => b.includes(kind));
const isState = (value: unknown): value is ModuleState => typeof value === 'string' && (moduleStates as readonly string[]).includes(value);
// Only validated values reach evidence: anything else is recorded as the literal 'invalid'.
const evidenceState = (value: unknown) => isState(value) ? value : value === undefined ? 'none' : 'invalid';
export const notRequested = (): TicketingSettings => ({ state: 'not_requested', kinds: [] });
export const digest = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 16);

export function registryCodeFor(stateScope: string, sequence: number) {
  return 'TR-' + stateScope.toUpperCase().replace(/[^A-Z0-9]+/g, '-') + '-' + String(sequence).padStart(6, '0');
}
export const codeSequence = (code: string) => Number(/-(\d{6,})$/.exec(code)?.[1] ?? 0);

// The single rule catalogue and tariff writes use (and that the stores re-check inside the write transaction).
export function ticketingRefusal(temple: Pick<TempleRecord, 'ticketing'> | null, kind?: string): string | null {
  if (!temple) return 'ticketing_not_registered';
  const state = legacyStates[temple.ticketing.state] ?? temple.ticketing.state;
  const refusals: Partial<Record<ModuleState, string>> = {
    not_requested: 'ticketing_disabled', requested: 'ticketing_not_configured', suspended: 'ticketing_suspended', retired: 'ticketing_retired',
  };
  if (refusals[state]) return refusals[state]!;
  if (!writableStates.includes(state)) return 'ticketing_disabled';
  if (kind !== undefined && !temple.ticketing.kinds.includes(kind as ServiceKind)) return 'service_kind_not_enabled';
  return null;
}

export function ministryScope(assignment: Assignment | undefined): RegistryScope | null {
  if (!assignment || assignmentWorkspace(assignment.role) !== 'ministry' || !grantedPermissions(assignment).some(p => readPermissions.includes(p))) return null;
  return { stateScope: assignment.institution, ...(assignment.jurisdiction ? { jurisdiction: assignment.jurisdiction } : {}) };
}
const covers = (scope: RegistryScope | null, temple: Pick<TempleRecord, 'stateScope' | 'jurisdiction'>) =>
  !!scope && scope.stateScope === temple.stateScope && (!scope.jurisdiction || scope.jurisdiction === temple.jurisdiction);
const templeReader = (assignment: Assignment | undefined, templeId: string) =>
  !!assignment && assignment.institution === templeId && grantedPermissions(assignment).some(p => templeReadPermissions.includes(p));

type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
type Operation = { actor: Actor; at: Date; action: string; correlation: string };
type Place = Pick<TempleRecord, 'stateScope' | 'jurisdiction'> & { id?: string };
const settingsDetail = (prefix: 'before' | 'after', settings: TicketingSettings | undefined) =>
  settings ? { [prefix + 'State']: settings.state, [prefix + 'Kinds']: [...settings.kinds] } : { [prefix + 'State']: 'none' };

// Evidence for an action by `actor` concerning `place`. When a temple-side actor touches another temple, the event belongs to the
// actor's own temple and carries no field of the other temple: only a digest of the reference the actor supplied.
export function tenantEvent(actor: Actor, base: Omit<EvidenceInput, 'actor' | 'institution' | 'jurisdiction'>, place?: { id?: string; jurisdiction?: string }, extra?: EvidenceInput['detail']): EvidenceInput {
  const { personId, assignment, synthetic } = actor;
  const templeActor = !!assignment && assignmentWorkspace(assignment.role) === 'temple';
  const foreign = templeActor && !!place?.id && place.id !== assignment!.institution;
  const own = { actor: personId, role: assignment?.role, assignmentId: assignment?.id };
  if (foreign) {
    return { ...base, ...own, institution: assignment!.institution, jurisdiction: assignment!.jurisdiction, record: undefined, approvals: undefined,
      detail: { crossTenant: true, referenceDigest: digest(base.record ?? place!.id!), ...(synthetic ? { syntheticActor: true } : {}) } };
  }
  // Pre-GCP batch 6: module code acting for an anonymous devotee on a public page (src/devotee-core.ts PUBLIC_ACTOR) is evidenced as anonymous.
  if (personId === 'public:online') Object.assign(own, { actorType: 'anonymous' as const });
  return { ...base, ...own, institution: place?.id || assignment?.institution, jurisdiction: place ? place.jurisdiction || undefined : assignment?.jurisdiction,
    detail: { ...base.detail, ...extra, ...(synthetic ? { syntheticActor: true } : {}) } };
}

export function makeRegistry(store: RegistryStore, access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>, clock = () => new Date()) {
  async function operation(session: string, action: string): Promise<Operation> {
    return { actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() };
  }
  function event(op: Operation, outcome: EvidenceInput['outcome'], place?: Place, record?: string, detail?: EvidenceInput['detail']): EvidenceInput {
    return tenantEvent(op.actor, { action: op.action, outcome, record, correlation: op.correlation, at: op.at, policyVersion,
      detail: { ...(place ? { stateScope: place.stateScope } : {}), ...detail } }, place);
  }
  async function refuse(op: Operation, reason: string, status: number, place?: Place, record?: string, detail?: EvidenceInput['detail'], approvals?: string[]): Promise<never> {
    const base = event(op, 'denied', place, record, { assignmentInstitution: op.actor.assignment?.institution, assignmentJurisdiction: op.actor.assignment?.jurisdiction, ...detail });
    await store.record({ ...base, reason, ...(base.detail?.crossTenant ? {} : { approvals }) });
    throw new AccessError(status, status === 403 ? 'permission_denied' : reason);
  }
  // Ministry write authority from the Identity & Access policy: resource = the temple's state scope and jurisdiction. Registry
  // decisions carry no amount (recorded as zero so instruments with an amount ceiling still apply).
  async function permit(op: Operation, permission: string, place: Place, record?: string, initiatorPersonId?: string, approvals?: string[]) {
    const { assignment, personId } = op.actor;
    const resource: Resource = { institution: place.stateScope, jurisdiction: place.jurisdiction, initiatorPersonId, amountMinor: 0 };
    const decision = assignment && roleDecision(assignment, permission, resource, personId, op.at);
    if (decision) return decision;
    const reason = !assignment ? 'assignment_required'
      : !grantedPermissions(assignment).includes(permission) ? 'permission_denied'
      : assignment.institution !== place.stateScope || (assignment.jurisdiction && assignment.jurisdiction !== place.jurisdiction) ? 'temple_scope_mismatch'
      : initiatorPersonId === personId ? 'self_approval'
      : 'permission_denied';
    return refuse(op, reason, 403, place, record, undefined, approvals);
  }
  // Temple-side authority: the active assignment's own temple and the module-request permission.
  async function permitTemple(op: Operation, temple: TempleRecord) {
    const { assignment, personId } = op.actor;
    const decision = assignment && roleDecision(assignment, 'registry.module.request', { institution: temple.id, jurisdiction: temple.jurisdiction }, personId, op.at);
    if (decision) return;
    const reason = !assignment ? 'assignment_required' : !grantedPermissions(assignment).includes('registry.module.request') ? 'permission_denied' : 'temple_scope_mismatch';
    return refuse(op, reason, 403, temple, temple.id);
  }
  async function persist<T>(audit: EvidenceInput, write: () => Promise<T>) {
    try { return await write(); }
    catch (error) {
      await store.record({ ...audit, outcome: 'failed', reason: 'write_unconfirmed' }).catch(() => undefined);
      throw error;
    }
  }
  async function visibleTemple(op: Operation, id: unknown) {
    const templeId = typeof id === 'string' && templeIdPattern.test(id) ? id : undefined;
    const temple = templeId ? await store.temple(templeId) : null;
    const { assignment } = op.actor;
    if (temple && (covers(ministryScope(assignment), temple) || templeReader(assignment, temple.id))) return temple;
    return refuse(op, temple ? 'temple_scope_mismatch' : 'temple_not_found', 404, temple ?? (templeId ? { id: templeId, stateScope: '', jurisdiction: '' } : undefined), templeId);
  }
  async function loadChange(op: Operation, body: Record<string, unknown>) {
    const change = typeof body.change === 'string' && changeIdPattern.test(body.change) ? await store.change(body.change) : null;
    if (!change) return refuse(op, 'change_not_found', 404);
    return change;
  }
  const changePlace = (change: RegistryChange): Place => ({ id: change.templeId, stateScope: change.stateScope, jurisdiction: change.jurisdiction });
  const changeDetail = (change: RegistryChange) => ({ changeKind: change.kind, ...settingsDetail('before', change.before?.ticketing), ...settingsDetail('after', change.proposed.ticketing), baseVersion: change.baseVersion });

  // Direct temple-side step by the temple's own Executive Officer.
  async function templeStep(session: string, action: string, body: Record<string, unknown>, from: readonly ModuleState[], to: ModuleState, submit: boolean) {
    const op = await operation(session, action);
    const templeId = op.actor.assignment?.institution;
    const temple = templeId ? await store.temple(templeId) : null;
    if (!temple) return refuse(op, 'temple_not_found', 404);
    await permitTemple(op, temple);
    const kinds = submit ? temple.ticketing.kinds : serviceKinds.filter(kind => body[kind] === 'on' || body[kind] === true);
    const reason = clean(body.reason, 250);
    const current = temple.ticketing;
    const target: TicketingSettings = { state: to, kinds };
    if (!from.includes(current.state) || !reason || kinds.length === 0 || (current.state === to && sameKinds(current.kinds, kinds))) {
      return refuse(op, 'invalid_module_step', 400, temple, temple.id, { ...settingsDetail('before', current), requestedState: to });
    }
    const at = op.at.toISOString();
    const change: NewChange | undefined = submit ? {
      id: randomUUID(), templeId: temple.id, stateScope: temple.stateScope, jurisdiction: temple.jurisdiction, kind: 'activation',
      proposed: { ticketing: { state: 'active', kinds } }, before: { ticketing: target, version: temple.version + 1 }, baseVersion: temple.version + 1,
      proposedBy: op.actor.personId, proposedAt: at, reason, status: 'pending',
    } : undefined;
    const audit = event(op, 'allowed', temple, change?.id ?? temple.id, { ...settingsDetail('before', current), ...settingsDetail('after', target),
      baseVersion: temple.version, afterVersion: temple.version + 1, reason: redactText(reason) });
    const result = await persist(audit, () => store.step({ templeId: temple.id, baseVersion: temple.version, ticketing: target, at, submit: change }, audit));
    if (result === 'conflict') return refuse(op, 'change_already_pending', 409, temple, temple.id);
    if (result !== 'saved') return refuse(op, 'registry_changed_since_read', 409, temple, temple.id);
    return { templeId: temple.id, change: change?.id };
  }

  return {
    settings: (institution: string) => store.temple(institution),
    byCode: (code: string) => store.byCode(code),

    async overview(session: string) {
      const op = await operation(session, 'registry.temple.list');
      const scope = ministryScope(op.actor.assignment);
      if (!scope) return refuse(op, 'permission_denied', 403);
      const [temples, pending] = await Promise.all([store.list(scope), store.pending(scope)]);
      await store.record(event(op, 'allowed', undefined, undefined, { count: temples.length, pending: pending.length }));
      return { scope, temples, pending,
        jurisdictions: scope.jurisdiction ? [scope.jurisdiction] : await store.jurisdictions(scope.stateScope) };
    },

    async temple(session: string, id: unknown) {
      const op = await operation(session, 'registry.temple.read');
      const temple = await visibleTemple(op, id);
      const changes = await store.changes(temple.id);
      await store.record(event(op, 'allowed', temple, temple.id, { version: temple.version, ...settingsDetail('after', temple.ticketing) }));
      return { temple, changes };
    },

    async pendingOnboarding(session: string, changeId: unknown) {
      const op = await operation(session, 'registry.change.read');
      const change = typeof changeId === 'string' && changeIdPattern.test(changeId) ? await store.change(changeId) : null;
      if (!change || change.kind !== 'onboard' || !covers(ministryScope(op.actor.assignment), change)) {
        return refuse(op, change ? 'temple_scope_mismatch' : 'change_not_found', 404, change ? changePlace(change) : undefined, change?.id);
      }
      await store.record(event(op, 'allowed', changePlace(change), change.id));
      return change;
    },

    async proposeOnboarding(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.temple.onboard.propose');
      const assignment = op.actor.assignment;
      const hasProfile = ['state', 'itms', 'source_system', 'temple_id'].some(key => key in body);
      const profile = hasProfile ? readTempleProfile(body) : null;
      const rawId = clean(body.id === undefined || body.id === '' ? profile?.temple_id : body.id, 64).toLowerCase();
      const id = templeIdPattern.test(rawId) ? rawId : undefined;
      const name = profile?.names.official_en ?? clean(body.name, 120);
      const rawJurisdiction = clean(body.jurisdiction, 63);
      const jurisdiction = jurisdictionPattern.test(rawJurisdiction) ? rawJurisdiction : '';
      const governmentCode = clean(body.governmentCode, 40);
      const reason = clean(body.reason, 250);
      const stateScope = assignment && assignmentWorkspace(assignment.role) === 'ministry' ? assignment.institution : '';
      const place: Place = { stateScope, jurisdiction };
      await permit(op, 'registry.propose', place, id);
      const known = assignment!.jurisdiction ? [assignment!.jurisdiction] : await store.jurisdictions(stateScope);
      const externalIds = governmentCode ? [{ scheme: 'government', value: governmentCode }] : [];
      if (profile) externalIds.push({ scheme: profile.source_system.provider, value: profile.itms });
      if ((hasProfile && !profile) || !id || !name || !reason || !known.includes(jurisdiction) || (governmentCode && !externalValuePattern.test(governmentCode))) {
        return refuse(op, 'invalid_onboarding', 400, place, id, { knownJurisdiction: known.includes(jurisdiction), validGovernmentCode: !governmentCode || externalValuePattern.test(governmentCode) });
      }
      const onboardPlace = { ...place, id };
      if (await store.temple(id)) return refuse(op, 'temple_id_taken', 409, onboardPlace, id);
      if ((await Promise.all(externalIds.map(external => store.externalIdTaken(external)))).some(Boolean)) return refuse(op, 'external_id_taken', 409, onboardPlace, id);
      const change: NewChange = {
        id: randomUUID(), templeId: id, stateScope, jurisdiction, kind: 'onboard',
        proposed: { name, externalIds, ...(profile ? { profile } : {}), ticketing: notRequested() }, before: null, baseVersion: 0,
        proposedBy: op.actor.personId, proposedAt: op.at.toISOString(), reason, status: 'pending',
      };
      const audit = event(op, 'allowed', onboardPlace, change.id, { templeName: redactText(name), externalIds: externalIds.map(e => e.scheme + ':' + e.value),
        ...settingsDetail('before', undefined), ...settingsDetail('after', change.proposed.ticketing), proposalReason: redactText(reason) });
      if (await persist(audit, () => store.propose(change, audit)) === 'conflict') return refuse(op, 'change_already_pending', 409, onboardPlace, change.id);
      return { change: change.id, templeId: id };
    },

    // Adding a new person to nominate as first executive officer: the same scope and permission as the nomination itself, and only
    // while that temple (from onboarding) still has no executive officer.
    async inScopeForProposal(session: string, templeId: string) {
      const op = await operation(session, 'registry.officer.person.add');
      const temple = await store.temple(templeId);
      if (!temple) return refuse(op, 'temple_not_found', 404);
      await permit(op, 'registry.propose', temple, temple.id);
      if (temple.origin !== 'onboarding' || temple.firstOfficer) return refuse(op, 'officer_nomination_unavailable', 409, temple, temple.id);
      return { id: temple.id, name: temple.name };
    },

    async nominateOfficer(session: string, body: Record<string, unknown>, administrator = false) {
      const op = await operation(session, administrator ? 'registry.administrator.propose' : 'registry.officer.propose');
      const temple = typeof body.temple === 'string' ? await store.temple(body.temple) : null;
      if (!temple) return refuse(op, 'temple_not_found', 404);
      await permit(op, 'registry.propose', temple, temple.id);
      const nominee = clean(body.nominee, 120), reason = clean(body.reason, 250);
      const authorityEnds = administrator && typeof body.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.until)
        ? new Date(body.until + 'T23:59:59.999+05:30') : null;
      if (administrator && (temple.id !== 'lotus' || !temple.firstOfficer || nominee === temple.firstOfficer ||
          !authorityEnds || !(authorityEnds.getTime() > op.at.getTime()))) return refuse(op, 'invalid_pilot_appointment', 400, temple, temple.id);
      if (!nominee || !reason || nominee === op.actor.personId || temple.origin !== 'onboarding' || (administrator ? temple.tariffAdministrator : temple.firstOfficer) ||
          !await store.eligibleOfficer(nominee, temple.id, administrator ? 'appointed-administrator' : 'executive-officer')) return refuse(op, 'officer_nomination_unavailable', 409, temple, temple.id);
      const change: NewChange = { id: randomUUID(), templeId: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope,
        kind: administrator ? 'administrator' : 'officer', proposed: { ...(authorityEnds ? { authorityEnds: authorityEnds.toISOString(), approvalLimitMinor: 50_000 } : {}), nominee, ticketing: temple.ticketing }, before: { ticketing: temple.ticketing, version: temple.version },
        baseVersion: temple.version, status: 'pending', proposedBy: op.actor.personId, proposedAt: op.at.toISOString(), reason };
      const audit = event(op, 'allowed', temple, change.id, { nominee, proposalReason: redactText(reason) });
      if (await persist(audit, () => store.propose(change, audit)) === 'conflict') return refuse(op, 'change_already_pending', 409, temple, change.id);
      return { change: change.id, templeId: temple.id };
    },

    async proposeTicketing(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.ticketing.propose');
      const templeId = typeof body.temple === 'string' && templeIdPattern.test(body.temple) ? body.temple : undefined;
      const temple = templeId ? await store.temple(templeId) : null;
      if (!temple) return refuse(op, 'temple_not_found', 404, templeId ? { id: templeId, stateScope: '', jurisdiction: '' } : undefined, templeId);
      await permit(op, 'registry.propose', temple, temple.id);
      const state = isState(body.state) ? body.state : undefined;
      const kinds = serviceKinds.filter(kind => body[kind] === 'on' || body[kind] === true);
      const reason = clean(body.reason, 250);
      const target: TicketingSettings | undefined = state && { state, kinds: state === 'not_requested' || state === 'retired' ? [] : kinds };
      const current = temple.ticketing;
      const valid = !!target && !!reason && !(target.state === current.state && sameKinds(target.kinds, current.kinds))
        && (target.kinds.length > 0 || target.state === 'retired' || target.state === 'not_requested')
        && (target.state === current.state ? ['configuring', 'active', 'suspended'].includes(current.state) : ministryTransitions[current.state].includes(target.state));
      if (!valid) {
        return refuse(op, 'invalid_module_change', 400, temple, temple.id, { ...settingsDetail('before', current), requestedState: evidenceState(body.state) });
      }
      const change: NewChange = {
        id: randomUUID(), templeId: temple.id, stateScope: temple.stateScope, jurisdiction: temple.jurisdiction, kind: 'ticketing',
        proposed: { ticketing: target }, before: { ticketing: current, version: temple.version }, baseVersion: temple.version,
        proposedBy: op.actor.personId, proposedAt: op.at.toISOString(), reason, status: 'pending',
      };
      const audit = event(op, 'allowed', temple, change.id, { ...settingsDetail('before', current), ...settingsDetail('after', target),
        baseVersion: temple.version, proposalReason: redactText(reason) });
      if (await persist(audit, () => store.propose(change, audit)) === 'conflict') return refuse(op, 'change_already_pending', 409, temple, change.id);
      return { change: change.id, templeId: temple.id };
    },

    // Executive Officer module selector (same temple only). None of these steps makes the module active.
    request: (session: string, body: Record<string, unknown>) => templeStep(session, 'registry.module.request', body, ['not_requested', 'retired'], 'requested', false),
    saveSetup: (session: string, body: Record<string, unknown>) => templeStep(session, 'registry.module.setup', body, ['requested', 'configuring'], 'configuring', false),
    submit: (session: string, body: Record<string, unknown>) => templeStep(session, 'registry.module.submit', body, ['configuring'], 'awaiting_approval', true),

    async approve(session: string, body: Record<string, unknown>) {
      return this.decide(session, body, 'approved');
    },
    async reject(session: string, body: Record<string, unknown>) {
      return this.decide(session, body, 'rejected');
    },

    async decide(session: string, body: Record<string, unknown>, outcome: 'approved' | 'rejected') {
      const verb = outcome === 'approved' ? 'approve' : 'reject';
      const probe = typeof body.change === 'string' && changeIdPattern.test(body.change) ? await store.change(body.change) : null;
      const prefix = probe?.kind === 'administrator' ? 'registry.administrator.' : probe?.kind === 'officer' ? 'registry.officer.' : probe?.kind === 'onboard' ? 'registry.temple.onboard.' : probe?.kind === 'activation' ? 'registry.module.activation.' : 'registry.ticketing.';
      const op = await operation(session, prefix + verb);
      const change = await loadChange(op, body);
      const place = changePlace(change);
      const approvals = [change.proposalEventId];
      if (outcome === 'approved' && change.kind === 'administrator' && !(Date.parse(change.proposed.authorityEnds ?? '') > op.at.getTime())) return refuse(op, 'appointment_expired', 409, place, change.id);
      if (outcome === 'approved' && change.proposed.nominee === op.actor.personId) return refuse(op, 'self_approval', 403, place, change.id);
      const authority = await permit(op, 'registry.approve', place, change.id, change.proposedBy, approvals);
      const reason = clean(body.reason, 250);
      const detail = changeDetail(change);
      if (!reason) return refuse(op, 'invalid_decision_reason', 400, place, change.id, detail, approvals);
      if (change.status !== 'pending') return refuse(op, 'change_already_decided', 409, place, change.id, detail, approvals);
      const at = op.at.toISOString();
      // EO appointment: the department's order for the EO's decisions (reference, end date, optional limit in rupees). All or nothing.
      let order: Decision['order'];
      if (outcome === 'approved' && change.kind === 'officer') {
        const read = readAuthorityOrder(body, op.at);
        if (read.error) return refuse(op, read.error, 400, place, change.id);
        order = read.order;
      }
      const decision: Decision = { by: op.actor.personId, at, reason, authorityReference: authority.authorityReference, outcome, ...(order ? { order } : {}) };
      const audit = { ...event(op, 'allowed', place, change.id, { ...detail, ...(outcome === 'approved' ? { afterVersion: change.baseVersion + 1 } : {}),
        authorityReference: redactText(authority.authorityReference ?? ''), decisionReason: redactText(reason) }), approvals };
      const result = await persist(audit, () => outcome === 'approved' ? store.approve(change, decision, audit, at) : store.close(change, decision, audit, at));
      if (result === 'conflict') return refuse(op, 'change_already_decided', 409, place, change.id, detail, approvals);
      if (result === 'taken') return refuse(op, 'temple_id_taken', 409, place, change.id, detail, approvals);
      if (result === 'stale') return refuse(op, 'registry_changed_since_proposal', 409, place, change.id, detail, approvals);
      return { change: change.id, templeId: change.templeId };
    },

    // Only the person who proposed may withdraw, and only while still holding the proposing power in the same scope.
    async withdraw(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.change.withdraw');
      const change = await loadChange(op, body);
      const place = changePlace(change);
      const approvals = [change.proposalEventId];
      const detail = changeDetail(change);
      if (change.kind === 'activation') {
        const temple = await store.temple(change.templeId);
        if (!temple) return refuse(op, 'temple_not_found', 404);
        await permitTemple(op, temple);
      } else {
        await permit(op, 'registry.propose', place, change.id, undefined, approvals);
      }
      if (change.proposedBy !== op.actor.personId) return refuse(op, 'not_the_proposer', 403, place, change.id, detail, approvals);
      const reason = clean(body.reason, 250);
      if (!reason) return refuse(op, 'invalid_decision_reason', 400, place, change.id, detail, approvals);
      if (change.status !== 'pending') return refuse(op, 'change_already_decided', 409, place, change.id, detail, approvals);
      const at = op.at.toISOString();
      const decision: Decision = { by: op.actor.personId, at, reason, outcome: 'withdrawn' };
      const audit = { ...event(op, 'allowed', place, change.id, { ...detail, withdrawalReason: redactText(reason) }), approvals };
      const result = await persist(audit, () => store.close(change, decision, audit, at));
      if (result !== 'saved') return refuse(op, 'change_already_decided', 409, place, change.id, detail, approvals);
      return { change: change.id, templeId: change.templeId };
    },
  };
}

// Compatibility for temples that existed before the registry. Insert-only, idempotent and evidenced. A temple that already holds
// catalogue records keeps the staff drafting ability it had (configuring, both kinds); every other temple starts not requested.
// Nothing becomes active and no catalogue item is approved or published.
export type BackfillSource = { id: string; name: string; jurisdiction: string; stateScope: string; hasCatalogue: boolean; externalIds: ExternalId[] };
export function backfillRecord(source: BackfillSource, at: string, registryCode: string): TempleRecord {
  return {
    id: source.id, registryCode, externalIds: source.externalIds, name: source.name, jurisdiction: source.jurisdiction, stateScope: source.stateScope, status: 'active',
    ticketing: source.hasCatalogue ? { state: 'configuring', kinds: [...serviceKinds] } : notRequested(),
    version: 1, createdAt: at, updatedAt: at, origin: 'backfill',
  };
}
export function backfillEvent(record: TempleRecord, at: Date): EvidenceInput {
  return {
    actor: 'system:registry-backfill', institution: record.id, jurisdiction: record.jurisdiction, action: 'registry.temple.backfill',
    outcome: 'allowed', record: record.id, at, policyVersion,
    detail: { stateScope: record.stateScope, registryCode: record.registryCode, externalIds: record.externalIds.map(e => e.scheme + ':' + e.value),
      ...settingsDetail('before', undefined), ...settingsDetail('after', record.ticketing), afterVersion: record.version,
      rule: record.ticketing.state === 'configuring' ? 'existing_catalogue_keeps_configuring' : 'no_catalogue_starts_not_requested' },
  };
}
// Migration of records written by the earlier slice (state names, missing registry code). Evidenced per changed record.
export function migrationEvent(id: string, jurisdiction: string, before: { state: string; registryCode?: string }, after: { state: string; registryCode: string }, at: Date): EvidenceInput {
  return {
    actor: 'system:registry-migration', institution: id, jurisdiction, action: 'registry.temple.migrate', outcome: 'allowed', record: id, at, policyVersion,
    detail: { beforeState: before.state, afterState: after.state, beforeRegistryCode: before.registryCode ?? 'none', afterRegistryCode: after.registryCode },
  };
}

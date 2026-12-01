// Temple registry, onboarding and per-temple ticketing module settings.
// The stable temple identifier is the institution ID already used by assignments, catalogue items, tariffs and evidence. It is never editable.
// Changes are two-person: `registry.propose` (registry operator) then `registry.approve` (a different registry approver with a current
// authority instrument), both scoped to the temple's state and, where the assignment carries one, its jurisdiction.
import { randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import { redactText } from './evidence.ts';
import type { EvidenceInput } from './evidence.ts';
import { grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import type { Assignment, Resource } from './roles.ts';

export const ticketingStates = ['disabled', 'setup', 'live', 'suspended'] as const;
export type TicketingState = typeof ticketingStates[number];
export const serviceKinds = ['darshan', 'seva'] as const;
export type ServiceKind = typeof serviceKinds[number];
export type TicketingSettings = { state: TicketingState; kinds: ServiceKind[] };

export type TempleRecord = {
  id: string; name: string; jurisdiction: string; stateScope: string; status: 'active';
  ticketing: TicketingSettings; version: number; createdAt: string; updatedAt: string;
  // How the record came to exist: approved onboarding, the compatibility backfill for pre-registry temples, or a local fixture.
  origin: 'onboarding' | 'backfill' | 'fixture'; lastChangeId?: string;
  synthetic?: boolean; fixtureId?: string;
};
export type RegistryChange = {
  id: string; templeId: string; stateScope: string; jurisdiction: string; kind: 'onboard' | 'ticketing';
  proposed: { name?: string; ticketing: TicketingSettings };
  before: { ticketing: TicketingSettings; version: number } | null; baseVersion: number;
  proposedBy: string; proposedAt: string; reason: string; proposalEventId: string;
  status: 'pending' | 'approved';
  decision?: { by: string; at: string; reason: string; authorityReference: string };
};
type NewChange = Omit<RegistryChange, 'proposalEventId'>;
export type Decision = NonNullable<RegistryChange['decision']>;
export type RegistryScope = { stateScope: string; jurisdiction?: string };

export interface RegistryStore {
  temple(id: string): Promise<TempleRecord | null>;
  list(scope: RegistryScope): Promise<TempleRecord[]>;
  jurisdictions(stateScope: string): Promise<string[]>;
  change(id: string): Promise<RegistryChange | null>;
  changes(templeId: string): Promise<RegistryChange[]>;
  pending(scope: RegistryScope): Promise<RegistryChange[]>;
  record(event: EvidenceInput): Promise<void>;
  // 'conflict': a change is already pending for this temple, or (onboarding) the identifier is taken.
  propose(change: NewChange, event: EvidenceInput): Promise<'saved' | 'conflict'>;
  // 'conflict': already decided. 'taken': onboarding identifier now exists. 'stale': the temple changed since the proposal.
  approve(change: RegistryChange, decision: Decision, event: EvidenceInput, at: string): Promise<'saved' | 'conflict' | 'taken' | 'stale'>;
}

// Allowed module transitions. Records are never deleted by a transition; a disabled or suspended temple keeps its catalogue and tariffs.
const transitions: Record<TicketingState, readonly TicketingState[]> = {
  disabled: ['setup'], setup: ['live', 'disabled'], live: ['suspended'], suspended: ['live', 'setup', 'disabled'],
};
export const templeIdPattern = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const changeIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const readPermissions = ['registry.propose', 'registry.approve', 'oversight.state.read', 'oversight.jurisdiction.read'];
const templeReadPermissions = ['temple.operations.read', 'tariff.read', 'tariff.propose', 'tariff.approve'];
const clean = (value: unknown, max: number) => typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
const sameKinds = (a: ServiceKind[], b: ServiceKind[]) => a.length === b.length && a.every(kind => b.includes(kind));
export const disabledSettings = (): TicketingSettings => ({ state: 'disabled', kinds: [] });

// The single rule catalogue and tariff writes use. Reads are never gated, so existing records stay visible in every state.
export function ticketingRefusal(temple: Pick<TempleRecord, 'ticketing'> | null, kind?: string): string | null {
  if (!temple) return 'ticketing_not_registered';
  const { state, kinds } = temple.ticketing;
  if (state === 'disabled') return 'ticketing_disabled';
  if (state === 'suspended') return 'ticketing_suspended';
  if (kind !== undefined && !kinds.includes(kind as ServiceKind)) return 'service_kind_not_enabled';
  return null;
}

// Ministry read scope: the assignment's state, narrowed to its jurisdiction when it has one.
export function ministryScope(assignment: Assignment | undefined): RegistryScope | null {
  if (!assignment || !grantedPermissions(assignment).some(p => readPermissions.includes(p))) return null;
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

export function makeRegistry(store: RegistryStore, access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>, clock = () => new Date()) {
  async function operation(session: string, action: string): Promise<Operation> {
    return { actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() };
  }
  function event(op: Operation, outcome: EvidenceInput['outcome'], place?: Place, record?: string, detail?: EvidenceInput['detail']): EvidenceInput {
    const { actor: { personId, assignment, synthetic }, at, action, correlation } = op;
    return {
      actor: personId, role: assignment?.role, assignmentId: assignment?.id,
      institution: place?.id ?? assignment?.institution, jurisdiction: place ? place.jurisdiction : assignment?.jurisdiction,
      action, outcome, record, correlation, at, policyVersion,
      detail: { ...(place ? { stateScope: place.stateScope } : {}), ...detail, ...(synthetic ? { syntheticActor: true } : {}) },
    };
  }
  async function refuse(op: Operation, reason: string, status: number, place?: Place, record?: string, detail?: EvidenceInput['detail'], approvals?: string[]): Promise<never> {
    await store.record({
      ...event(op, 'denied', place, record, { assignmentInstitution: op.actor.assignment?.institution, assignmentJurisdiction: op.actor.assignment?.jurisdiction, ...detail }),
      reason, approvals,
    });
    throw new AccessError(status, status === 403 ? 'permission_denied' : reason);
  }
  // Write authority comes from the Identity & Access policy. The resource is the temple's state scope and jurisdiction; registry
  // decisions carry no amount, recorded as zero so instruments with an amount ceiling still apply.
  async function permit(op: Operation, permission: string, place: Place, record?: string, initiatorPersonId?: string, approvals?: string[]) {
    const { assignment, personId } = op.actor;
    const resource: Resource = { institution: place.stateScope, jurisdiction: place.jurisdiction, initiatorPersonId, amountMinor: 0 };
    const decision = assignment && roleDecision(assignment, permission, resource, personId, op.at);
    if (decision) return decision;
    // A role without the permission is refused as such, before any scope comparison, so the evidence names the real cause.
    const reason = !assignment ? 'assignment_required'
      : !grantedPermissions(assignment).includes(permission) ? 'permission_denied'
      : assignment.institution !== place.stateScope || (assignment.jurisdiction && assignment.jurisdiction !== place.jurisdiction) ? 'temple_scope_mismatch'
      : initiatorPersonId === personId && grantedPermissions(assignment).includes(permission) ? 'self_approval'
      : 'permission_denied';
    return refuse(op, reason, 403, place, record, undefined, approvals);
  }
  async function persist<T>(audit: EvidenceInput, write: () => Promise<T>) {
    try { return await write(); }
    catch (error) {
      await store.record({ ...audit, outcome: 'failed', reason: 'write_unconfirmed' }).catch(() => undefined);
      throw error;
    }
  }
  // An unknown temple and a temple outside the caller's scope look the same to the caller (404); the evidence keeps the difference.
  async function visibleTemple(op: Operation, id: unknown) {
    const templeId = typeof id === 'string' && templeIdPattern.test(id) ? id : undefined;
    const temple = templeId ? await store.temple(templeId) : null;
    const { assignment } = op.actor;
    if (temple && (covers(ministryScope(assignment), temple) || templeReader(assignment, temple.id))) return temple;
    return refuse(op, temple ? 'temple_scope_mismatch' : 'temple_not_found', 404, temple ?? undefined, templeId);
  }

  return {
    // Internal lookup for other modules (catalogue/tariff gate). Not an HTTP surface and not audited.
    settings: (institution: string) => store.temple(institution),

    async overview(session: string) {
      const op = await operation(session, 'registry.temple.list');
      const scope = ministryScope(op.actor.assignment);
      if (!scope) return refuse(op, 'permission_denied', 403);
      const [temples, pending] = await Promise.all([store.list(scope), store.pending(scope)]);
      await store.record(event(op, 'allowed', undefined, undefined, { count: temples.length, pending: pending.length }));
      return { scope, temples, pending: pending.filter(change => change.kind === 'onboard'),
        jurisdictions: scope.jurisdiction ? [scope.jurisdiction] : await store.jurisdictions(scope.stateScope) };
    },

    async temple(session: string, id: unknown) {
      const op = await operation(session, 'registry.temple.read');
      const temple = await visibleTemple(op, id);
      const changes = await store.changes(temple.id);
      await store.record(event(op, 'allowed', temple, temple.id, { version: temple.version, ...settingsDetail('after', temple.ticketing) }));
      return { temple, changes };
    },

    // A pending onboarding change before any registry record exists.
    async pendingOnboarding(session: string, changeId: unknown) {
      const op = await operation(session, 'registry.change.read');
      const change = typeof changeId === 'string' && changeIdPattern.test(changeId) ? await store.change(changeId) : null;
      if (!change || change.kind !== 'onboard' || !covers(ministryScope(op.actor.assignment), change)) {
        return refuse(op, change ? 'temple_scope_mismatch' : 'change_not_found', 404, change ? { ...change, id: change.templeId } : undefined, change?.id);
      }
      await store.record(event(op, 'allowed', { ...change, id: change.templeId }, change.id));
      return change;
    },

    async proposeOnboarding(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.temple.onboard.propose');
      const assignment = op.actor.assignment;
      const id = clean(body.id, 64).toLowerCase();
      const name = clean(body.name, 120);
      const jurisdiction = clean(body.jurisdiction, 80);
      const reason = clean(body.reason, 250);
      // Only a well-formed identifier is ever written to evidence.
      const validId = templeIdPattern.test(id) ? id : undefined;
      const place: Place = { id: validId, stateScope: assignment?.institution ?? '', jurisdiction: clean(body.jurisdiction, 80).replace(/[^\w.:@-]/g, '') };
      await permit(op, 'registry.propose', place, validId);
      const known = assignment!.jurisdiction ? [assignment!.jurisdiction] : await store.jurisdictions(place.stateScope);
      if (!templeIdPattern.test(id) || !name || !reason || !known.includes(jurisdiction)) {
        return refuse(op, 'invalid_onboarding', 400, place, validId, { knownJurisdiction: known.includes(jurisdiction) });
      }
      if (await store.temple(id)) return refuse(op, 'temple_id_taken', 409, place, id);
      const change: NewChange = {
        id: randomUUID(), templeId: id, stateScope: place.stateScope, jurisdiction, kind: 'onboard',
        proposed: { name, ticketing: disabledSettings() }, before: null, baseVersion: 0,
        proposedBy: op.actor.personId, proposedAt: op.at.toISOString(), reason, status: 'pending',
      };
      const audit = event(op, 'allowed', place, change.id, { templeName: redactText(name), ...settingsDetail('before', undefined),
        ...settingsDetail('after', change.proposed.ticketing), proposalReason: redactText(reason) });
      if (await persist(audit, () => store.propose(change, audit)) === 'conflict') return refuse(op, 'change_already_pending', 409, place, change.id);
      return { change: change.id, templeId: id };
    },

    async proposeTicketing(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.ticketing.propose');
      const templeId = typeof body.temple === 'string' && templeIdPattern.test(body.temple) ? body.temple : undefined;
      const temple = templeId ? await store.temple(templeId) : null;
      if (!temple) return refuse(op, 'temple_not_found', 404, undefined, templeId);
      await permit(op, 'registry.propose', temple, temple.id);
      const state = body.state as TicketingState;
      const kinds = serviceKinds.filter(kind => body[kind] === 'on' || body[kind] === true);
      const reason = clean(body.reason, 250);
      const target: TicketingSettings = { state, kinds: state === 'disabled' ? [] : kinds };
      const current = temple.ticketing;
      const unchanged = target.state === current.state && sameKinds(target.kinds, current.kinds);
      const valid = ticketingStates.includes(state) && !!reason && !unchanged && (state === 'disabled' || kinds.length > 0)
        && (state === current.state || transitions[current.state].includes(state));
      if (!valid) {
        return refuse(op, 'invalid_module_change', 400, temple, temple.id, { ...settingsDetail('before', current), requestedState: String(body.state ?? '').slice(0, 20) });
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

    async approve(session: string, body: Record<string, unknown>) {
      const change0 = typeof body.change === 'string' && changeIdPattern.test(body.change) ? await store.change(body.change) : null;
      const op = await operation(session, change0?.kind === 'onboard' ? 'registry.temple.onboard.approve' : 'registry.ticketing.approve');
      if (!change0) return refuse(op, 'change_not_found', 404);
      const change = change0;
      const place: Place = { id: change.templeId, stateScope: change.stateScope, jurisdiction: change.jurisdiction };
      const approvals = [change.proposalEventId];
      const decision = await permit(op, 'registry.approve', place, change.id, change.proposedBy, approvals);
      const reason = clean(body.reason, 250);
      const detail = { ...settingsDetail('before', change.before?.ticketing), ...settingsDetail('after', change.proposed.ticketing), baseVersion: change.baseVersion };
      if (!reason) return refuse(op, 'invalid_approval_reason', 400, place, change.id, detail, approvals);
      if (change.status !== 'pending') return refuse(op, 'change_already_decided', 409, place, change.id, detail, approvals);
      const at = op.at.toISOString();
      const outcome: Decision = { by: op.actor.personId, at, reason, authorityReference: decision.authorityReference! };
      const audit = { ...event(op, 'allowed', place, change.id, { ...detail, afterVersion: change.baseVersion + 1,
        authorityReference: redactText(outcome.authorityReference), decisionReason: redactText(reason) }), approvals };
      const result = await persist(audit, () => store.approve(change, outcome, audit, at));
      if (result === 'conflict') return refuse(op, 'change_already_decided', 409, place, change.id, detail, approvals);
      if (result === 'taken') return refuse(op, 'temple_id_taken', 409, place, change.id, detail, approvals);
      if (result === 'stale') return refuse(op, 'registry_changed_since_proposal', 409, place, change.id, detail, approvals);
      return { change: change.id, templeId: change.templeId };
    },
  };
}

// Compatibility for temples that existed before the registry (seeded oversight summaries, catalogue records from the tariff slice).
// Insert-only and idempotent: an existing registry record is never touched. A temple that already holds catalogue records keeps the
// ability it had (setup, both kinds); every other temple starts disabled until an approved change enables it. Each insert is evidenced.
export type BackfillSource = { id: string; name: string; jurisdiction: string; stateScope: string; hasCatalogue: boolean };
export function backfillRecord(source: BackfillSource, at: string): TempleRecord {
  return {
    id: source.id, name: source.name, jurisdiction: source.jurisdiction, stateScope: source.stateScope, status: 'active',
    ticketing: source.hasCatalogue ? { state: 'setup', kinds: [...serviceKinds] } : disabledSettings(),
    version: 1, createdAt: at, updatedAt: at, origin: 'backfill',
  };
}
export function backfillEvent(record: TempleRecord, at: Date): EvidenceInput {
  return {
    actor: 'system:registry-backfill', institution: record.id, jurisdiction: record.jurisdiction, action: 'registry.temple.backfill',
    outcome: 'allowed', record: record.id, at, policyVersion,
    detail: { stateScope: record.stateScope, ...settingsDetail('before', undefined), ...settingsDetail('after', record.ticketing),
      afterVersion: record.version, rule: record.ticketing.state === 'setup' ? 'existing_catalogue_keeps_setup' : 'no_catalogue_starts_disabled' },
  };
}

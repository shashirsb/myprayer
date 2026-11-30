import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { assignmentWorkspace, grantedPermissions, isAuthorityPermission, policyVersion, roleDecision } from './roles.ts';
import { redactText } from './evidence.ts';
import type { EvidenceLog } from './evidence.ts';
import type { Assignment, Resource } from './roles.ts';
export type { Assignment, Scope } from './roles.ts';

export type Account = {
  id: string;
  personId: string;
  enabled: boolean;
  enrollment: string | null;
  developmentTester?: boolean;
  // Synthetic fixture persona (isolated development only). Ineligible everywhere else.
  synthetic?: boolean;
  // Bumped to end every session the account holds (handover, transfer, offboarding, suspension).
  sessionEpoch?: number;
  assignments: Assignment[];
};
export type Entry = 'username-password' | 'username-otp' | 'phone-otp';
export type PrimaryProof = { accountId: string; receipt: string; method: 'password' | 'otp'; authenticatedAt: Date; entry?: Entry };
export type Attempt = {
  id: string;
  key: string;
  primaryReceipt: string;
  accountId: string;
  enrollment: string;
  photoId: string;
  expiresAt: Date;
};
export type Session = { key: string; attemptId: string; accountId: string; assignmentId?: string; enrollment: string; expiresAt: Date; epoch?: number; devShortcut?: boolean; verified?: { purpose: string; at: Date } };
export type Audit = {
  attemptId: string;
  event: string;
  at: Date;
  outcome: 'allowed' | 'denied' | 'pending' | 'failed';
  method?: string;
  reason?: string;
  actor?: string;
  assignmentId?: string;
  permission?: string;
  institution?: string;
  station?: string;
  policyVersion?: string;
  authorityReference?: string;
  role?: string;
  jurisdiction?: string;
  validFrom?: string;
  validUntil?: string;
  grantedPermissions?: string[];
  requestedInstitution?: string;
  // The other person a lifecycle action concerns (identifier only).
  subject?: string;
};
export type PhotoEvidence = { attemptId: string; photoId: string; enrollment: string; liveness: boolean; match: boolean };
export interface Providers {
  primary(proof: string): Promise<PrimaryProof>;
  startPhoto(attemptId: string, enrollment: string): Promise<{ id: string; captureUrl: string }>;
  photoResult(id: string, attempt?: Attempt, frames?: string[]): Promise<PhotoEvidence>;
}
export interface Store {
  account(id: string): Promise<Account | null>;
  newAttempt(attempt: Attempt): Promise<boolean>;
  consumeAttempt(key: string, now: Date): Promise<Attempt | null>;
  newSession(session: Session): Promise<void>;
  session(key: string, now: Date): Promise<Session | null>;
  rotateSession(oldKey: string, session: Session, now: Date): Promise<boolean>;
  deleteSession(key: string): Promise<void>;
  // Identity & Access step-up: records a fresh face/liveness verification on a session. Absent => step-up fails closed.
  markVerified?(key: string, purpose: string, at: Date): Promise<boolean>;
  // Identity & Access lifecycle. Absent => the operation fails closed.
  endSessions?(accountId: string): Promise<boolean>;
  addAssignment?(accountId: string, assignment: Assignment): Promise<boolean>;
  revokeAssignment?(accountId: string, assignmentId: string): Promise<boolean>;
  audit(event: Audit): Promise<void>;
}
export class AccessError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const attemptSeconds = 180;
export const sessionSeconds = 4 * 60 * 60;
const keyOf = (value: string) => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const after = (date: Date, seconds: number) => new Date(date.getTime() + seconds * 1000);
const contractEligible = (item: Assignment, now: Date) => !item.contract || (item.contract.rosterActive && item.contract.endsOn > now && !!item.contract.rosterRef && !!item.contract.vendor);
const openAssignments = (account: Account, now: Date) => account.assignments.filter(
  item => !item.revoked && item.validFrom <= now && (!item.validUntil || item.validUntil > now) && contractEligible(item, now) && grantedPermissions(item).length > 0,
);
// Why a held assignment is no longer usable, for evidence (not for the caller).
const closedReason = (item: Assignment | undefined, now: Date) => !item ? 'assignment_unknown' : item.revoked ? 'assignment_revoked' :
  (item.validUntil && item.validUntil <= now) ? 'assignment_expired' : !contractEligible(item, now) ? 'contract_ended' : 'assignment_required';

const snapshot = (a: Assignment): Partial<Audit> => ({
  assignmentId: a.id, role: a.role, institution: a.institution, jurisdiction: a.jurisdiction, station: a.station,
  validFrom: a.validFrom.toISOString(), validUntil: a.validUntil?.toISOString(), grantedPermissions: grantedPermissions(a),
});

export type AccessOptions = {
  // Release activation control: outside development the full sign-in flow is inert until the owner approves cutover.
  fullAuth?: boolean;
  // Development-only shared test login (no OTP, no camera). Never honoured outside development.
  devShortcut?: boolean;
  // Identifier source; injectable so tests can force awkward ids. Defaults to random UUIDs.
  newId?: () => string;
  // Longest acting assignment, in days. Unset until the competent authority's delegation rule is confirmed (roles blueprint s.4, s.6);
  // a delegation is always bounded by the delegator's own end date and the authority instrument's validity.
  maxDelegationDays?: number;
};

export function makeAccess(store: Store, providers: Providers, development: boolean, clock = () => new Date(), evidence?: EvidenceLog, options: AccessOptions = {}) {
  const available = development || options.fullAuth === true;
  const devShortcut = development && options.devShortcut === true;
  const newId = options.newId ?? randomUUID;
  const gate = () => { if (!available) throw new AccessError(503, 'full_authentication_not_enabled'); };
  // Synthetic personas seen so far; their evidence is tagged so the test actor is recorded separately from the selected role and scope.
  const syntheticActors = new Set<string>();
  async function eligibleAccount(id: string) {
    const account = await store.account(id);
    if (account?.developmentTester || account?.synthetic) syntheticActors.add(account.personId);
    return account?.enabled && ((!account.developmentTester && !account.synthetic) || development) ? account : null;
  }
  async function record(event: Omit<Audit, 'at'>) {
    const at = clock();
    await store.audit({ ...event, at });
    // Fail closed: if the evidence cannot be written, the request fails with it.
    await evidence?.append({
      actor: event.actor ?? 'anonymous', actorType: event.actor ? 'person' : 'anonymous',
      action: event.event === 'authorization' && event.permission ? 'authorize:' + event.permission : event.event,
      outcome: event.outcome, reason: event.reason, role: event.role, assignmentId: event.assignmentId, institution: event.institution,
      jurisdiction: event.jurisdiction, station: event.station, correlation: event.attemptId, policyVersion: event.policyVersion ?? policyVersion, at,
      detail: {
        event: event.event,
        ...(event.actor && syntheticActors.has(event.actor) ? { syntheticActor: true } : {}),
        ...(event.permission ? { permission: event.permission } : {}),
        ...(event.method ? { method: event.method } : {}),
        ...(event.requestedInstitution ? { requestedInstitution: redactText(event.requestedInstitution) } : {}),
        ...(event.subject ? { subject: event.subject } : {}),
        ...(event.authorityReference ? { authorityReference: redactText(event.authorityReference) } : {}),
        ...(event.validFrom ? { validFrom: event.validFrom } : {}),
        ...(event.validUntil ? { validUntil: event.validUntil } : {}),
        ...(event.grantedPermissions ? { grantedPermissions: event.grantedPermissions } : {}),
      },
    });
  }
  async function deny(attemptId: string, event: string, status: number, reason: string, actor?: string, extra: Partial<Audit> = {}): Promise<never> {
    await record({ attemptId, event, outcome: 'denied', reason, actor, ...extra });
    throw new AccessError(status, reason);
  }
  async function context(raw: string) {
    gate();
    const now = clock();
    const session = raw && await store.session(keyOf(raw), now);
    if (!session) throw new AccessError(401, 'staff_session_required');
    const account = await eligibleAccount(session.accountId);
    if (!account) return deny(session.attemptId, 'access', 401, 'staff_session_required');
    if ((account.enrollment ?? '') !== session.enrollment) return deny(session.attemptId, 'access', 401, 'photo_enrollment_changed', account.personId);
    if ((session.epoch ?? 0) < (account.sessionEpoch ?? 0)) return deny(session.attemptId, 'access', 401, 'session_ended', account.personId);
    const assignments = openAssignments(account, now);
    const assignment = assignments.find(item => item.id === session.assignmentId);
    return { session, account, assignments, assignment };
  }
  async function start(firstFactor: () => Promise<PrimaryProof>) {
      gate();
      const id = newId();
      const primary = await firstFactor().catch((error: unknown) =>
        deny(id, 'first_factor', error instanceof AccessError ? error.status : 503,
          error instanceof AccessError && error.status < 500 ? error.message : 'first_factor_unavailable'),
      );
      const now = clock();
      if (!['password', 'otp'].includes(primary.method) || !(primary.authenticatedAt <= now && primary.authenticatedAt > after(now, -60))) {
        return deny(id, 'first_factor', 401, 'fresh_first_factor_required');
      }
      const account = await eligibleAccount(primary.accountId);
      if (!account) return deny(id, 'first_factor', 401, 'first_factor_rejected');
      await record({ attemptId: id, actor: account.personId, event: 'first_factor', outcome: 'allowed', method: primary.entry ?? primary.method });
      if (!account.enrollment) return deny(id, 'photo', 403, 'photo_enrollment_required', account.personId);
      const raw = token();
      const photo = await providers.startPhoto(id, account.enrollment).catch(() =>
        deny(id, 'photo', 503, 'photo_provider_unavailable', account.personId),
      );
      if (!await store.newAttempt({
        id, key: keyOf(raw), primaryReceipt: keyOf(primary.receipt), accountId: account.id,
        enrollment: account.enrollment, photoId: photo.id, expiresAt: after(now, attemptSeconds),
      })) return deny(id, 'first_factor', 401, 'first_factor_already_used', account.personId);
      await record({ attemptId: id, actor: account.personId, event: 'photo', outcome: 'pending' });
      return { attempt: raw, captureUrl: photo.captureUrl };
  }
  async function authorize(raw: string, permission: string, resource: Resource) {
    const { account, session, assignment } = await context(raw);
    const decision = assignment && roleDecision(assignment, permission, resource, account.personId, clock());
    if (!assignment || !decision) {
      const held = account.assignments.find(a => a.id === session.assignmentId);
      if (!assignment && held) {
        return deny(session.attemptId, 'authorization', 403, 'permission_denied', account.personId,
          { permission, requestedInstitution: resource.institution, reason: closedReason(held, clock()), ...snapshot(held) });
      }
      return deny(session.attemptId, 'authorization', 403, 'permission_denied', account.personId,
        { permission, requestedInstitution: resource.institution, ...(assignment ? snapshot(assignment) : {}) });
    }
    await record({
      attemptId: session.attemptId, actor: account.personId, event: 'authorization', outcome: 'allowed',
      ...snapshot(assignment), permission, policyVersion, requestedInstitution: resource.institution, authorityReference: decision.authorityReference,
      ...(decision.remote ? { reason: 'remote_approval' } : {}),
    });
    return { actor: account.personId, assignment };
  }

  const maxDelegationDays = options.maxDelegationDays;
  const endReasons = ['counter_handover', 'staff_transfer', 'offboarding', 'suspension'] as const;
  const lifecycle = {
    // Ends every session of another person (counter handover, transfer, offboarding). Scoped: the actor needs staff.session.end at the
    // institution (and station, where their assignment is station-bound) and the target must hold an assignment there.
    async endSessions(raw: string, targetAccountId: string, request: { reason: typeof endReasons[number]; institution: string; station?: string }) {
      const { account, session } = await context(raw);
      if (!endReasons.includes(request.reason)) throw new AccessError(400, 'invalid_reason');
      const target = await store.account(targetAccountId);
      if (!target || target.id === account.id || !target.assignments.some(a => a.institution === request.institution)) {
        return deny(session.attemptId, 'sessions_ended', 403, 'target_not_in_scope', account.personId, { requestedInstitution: request.institution });
      }
      const actor = await authorize(raw, 'staff.session.end', { institution: request.institution, station: request.station });
      if (!store.endSessions) return deny(session.attemptId, 'sessions_ended', 503, 'lifecycle_unavailable', account.personId);
      if (!await store.endSessions(target.id)) return deny(session.attemptId, 'sessions_ended', 503, 'lifecycle_unavailable', account.personId);
      await record({ attemptId: session.attemptId, actor: actor.actor, event: 'sessions_ended', outcome: 'allowed', reason: request.reason, subject: target.personId, ...snapshot(actor.assignment), ...(request.station ? { station: request.station } : {}) });
      return { ended: true as const };
    },
    // Acting/delegated assignment: a strict subset of the delegator's own granted permissions, same scope, explicit end date, no re-delegation.
    // Decision powers also need a delegable authority instrument; the independent-approval rule still applies to the delegate.
    async delegate(raw: string, request: { toAccountId: string; permissions: string[]; validUntil: Date; instrument: string }) {
      const { account, session, assignment } = await context(raw);
      const refuse = (status: number, reason: string) => deny(session.attemptId, 'delegation', status, reason, account.personId, assignment ? snapshot(assignment) : {});
      if (!assignment) return refuse(403, 'assignment_required');
      if (assignment.delegation) return refuse(403, 'redelegation_not_allowed');
      const now = clock();
      const instrument = request.instrument.trim();
      if (instrument.length < 3 || instrument.length > 120) return refuse(400, 'instrument_required');
      const permissions = [...new Set(request.permissions)];
      const own = grantedPermissions(assignment);
      if (!permissions.length || !permissions.every(p => own.includes(p))) return refuse(403, 'permission_not_held');
      const ends = request.validUntil;
      if (!(ends instanceof Date) || !(ends.getTime() > now.getTime()) || (maxDelegationDays !== undefined && ends.getTime() > now.getTime() + maxDelegationDays * 86400000) ||
          (assignment.validUntil && ends > assignment.validUntil)) return refuse(400, 'invalid_end_date');
      const target = await store.account(request.toAccountId);
      if (!target?.enabled || target.personId === account.personId) return refuse(403, 'invalid_delegate');
      const authority: NonNullable<Assignment['authority']> = [];
      for (const permission of permissions.filter(isAuthorityPermission)) {
        const grant = assignment.authority?.find(g => g.permission === permission && g.delegable === true && g.reference && g.validFrom <= now && g.validUntil > now);
        if (!grant) return refuse(403, 'authority_not_delegable');
        authority.push({ ...grant, validUntil: grant.validUntil < ends ? grant.validUntil : ends, delegable: false });
      }
      if (!store.addAssignment) return refuse(503, 'lifecycle_unavailable');
      const { id: _id, permissions: _p, validFrom: _f, validUntil: _u, authority: _a, revoked: _r, delegation: _d, ...scope } = assignment;
      const delegated: Assignment = { ...scope, id: 'delegated:' + newId(), permissions, validFrom: now, validUntil: ends, ...(authority.length ? { authority } : {}),
        delegation: { fromPersonId: account.personId, fromAssignmentId: assignment.id, instrument: redactText(instrument) } };
      if (!await store.addAssignment(target.id, delegated)) return refuse(503, 'lifecycle_unavailable');
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'delegation_granted', outcome: 'allowed', subject: target.personId, ...snapshot(delegated), authorityReference: instrument });
      return { assignmentId: delegated.id };
    },
    // Ends a (non-acting) assignment before its date: offboarding, transfer, contract or roster end. Needs staff.offboard at that institution.
    async revokeAssignment(raw: string, targetAccountId: string, assignmentId: string, reason: typeof endReasons[number]) {
      const { account, session } = await context(raw);
      if (!endReasons.includes(reason)) throw new AccessError(400, 'invalid_reason');
      const target = await store.account(targetAccountId);
      const held = target?.assignments.find(a => a.id === assignmentId && !a.delegation);
      if (!target || !held || target.id === account.id) return deny(session.attemptId, 'assignment_revoked', 403, 'assignment_not_found', account.personId);
      const decided = await authorize(raw, 'staff.offboard', { institution: held.institution, jurisdiction: held.jurisdiction });
      if (!store.revokeAssignment || !store.endSessions) return deny(session.attemptId, 'assignment_revoked', 503, 'lifecycle_unavailable', account.personId);
      if (!await store.revokeAssignment(target.id, held.id) || !await store.endSessions(target.id)) return deny(session.attemptId, 'assignment_revoked', 503, 'lifecycle_unavailable', account.personId);
      await record({ attemptId: session.attemptId, actor: decided.actor, event: 'assignment_revoked', outcome: 'allowed', reason, subject: target.personId, ...snapshot(decided.assignment), assignmentId: held.id });
      return { revoked: true as const };
    },
    // The delegator may withdraw an acting assignment at any time; otherwise the actor needs staff.offboard in that institution.
    async revokeDelegation(raw: string, toAccountId: string, assignmentId: string) {
      const { account, session } = await context(raw);
      const target = await store.account(toAccountId);
      const delegated = target?.assignments.find(a => a.id === assignmentId && a.delegation);
      if (!target || !delegated) return deny(session.attemptId, 'delegation_revoked', 403, 'delegation_not_found', account.personId);
      let actor = account.personId, details: Partial<Audit> = {};
      if (delegated.delegation!.fromPersonId !== account.personId) {
        const decided = await authorize(raw, 'staff.offboard', { institution: delegated.institution, jurisdiction: delegated.jurisdiction });
        actor = decided.actor; details = snapshot(decided.assignment);
      }
      if (!store.revokeAssignment || !store.endSessions) return deny(session.attemptId, 'delegation_revoked', 503, 'lifecycle_unavailable', account.personId);
      if (!await store.revokeAssignment(target.id, delegated.id) || !await store.endSessions(target.id)) return deny(session.attemptId, 'delegation_revoked', 503, 'lifecycle_unavailable', account.personId);
      await record({ attemptId: session.attemptId, actor, event: 'delegation_revoked', outcome: 'allowed', subject: target.personId, ...details, assignmentId: delegated.id });
      return { revoked: true as const };
    },
  };
  return {
    available: () => available,
    assertAvailable: gate,
    devShortcut: () => devShortcut,
    // Development-only: the shared test operator signs in with username + password alone. Evidence marks it as a shortcut.
    async devSession(firstFactor: () => Promise<PrimaryProof>) {
      if (!devShortcut) throw new AccessError(404, 'not_found');
      const id = newId();
      const primary = await firstFactor().catch((error: unknown) =>
        deny(id, 'dev_shortcut', error instanceof AccessError ? error.status : 503, error instanceof AccessError && error.status < 500 ? error.message : 'first_factor_unavailable'));
      const account = await eligibleAccount(primary.accountId);
      if (!account?.developmentTester && !account?.synthetic) return deny(id, 'dev_shortcut', 403, 'development_operator_required', account?.personId);
      const session = token();
      await record({ attemptId: id, actor: account.personId, event: 'dev_shortcut', outcome: 'allowed', reason: 'development_only_no_otp_no_camera', method: 'username-password' });
      await store.newSession({ key: keyOf(session), attemptId: id, accountId: account.id, enrollment: account.enrollment ?? '', expiresAt: after(clock(), sessionSeconds), epoch: account.sessionEpoch ?? 0, devShortcut: true });
      return { session, needsAssignment: true };
    },
    // Shared capability for other modules (e.g. counter printing): require a fresh face/liveness verification bound to this session.
    async stepUpStart(raw: string, purpose: string) {
      const { account, session } = await context(raw);
      if (session.devShortcut) return { satisfied: true as const, bypass: true as const };
      if (!account.enrollment) return deny(session.attemptId, 'step_up', 403, 'photo_enrollment_required', account.personId);
      const id = newId();
      const photo = await providers.startPhoto(id, account.enrollment).catch(() => deny(session.attemptId, 'step_up', 503, 'photo_provider_unavailable', account.personId));
      const raw2 = token();
      if (!await store.newAttempt({ id, key: keyOf(raw2), primaryReceipt: keyOf('stepup:' + id), accountId: account.id, enrollment: account.enrollment, photoId: photo.id, expiresAt: after(clock(), attemptSeconds) })) {
        return deny(session.attemptId, 'step_up', 503, 'step_up_unavailable', account.personId);
      }
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'step_up', outcome: 'pending', reason: purpose.slice(0, 60) });
      return { satisfied: false as const, attempt: raw2, captureUrl: photo.captureUrl };
    },
    async stepUpComplete(raw: string, attemptRaw: string, purpose: string, frames?: string[]) {
      const { account, session } = await context(raw);
      const attempt = attemptRaw && await store.consumeAttempt(keyOf(attemptRaw), clock());
      if (!attempt || attempt.accountId !== account.id) throw new AccessError(401, 'photo_challenge_required');
      const result = await providers.photoResult(attempt.photoId, attempt, frames).catch(() => deny(session.attemptId, 'step_up', 503, 'photo_provider_unavailable', account.personId));
      if (result.attemptId !== attempt.id || result.photoId !== attempt.photoId || result.enrollment !== account.enrollment || result.liveness !== true || result.match !== true) {
        return deny(session.attemptId, 'step_up', 403, 'photo_verification_failed', account.personId);
      }
      if (!store.markVerified) return deny(session.attemptId, 'step_up', 503, 'step_up_unavailable', account.personId);
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'step_up', outcome: 'allowed', reason: purpose.slice(0, 60) });
      if (!await store.markVerified(keyOf(raw), purpose, clock())) throw new AccessError(401, 'staff_session_required');
      return { verified: true };
    },
    // Other modules call this before a sensitive action. Fails closed when the verification is missing, stale or for another purpose.
    async requireFreshVerification(raw: string, purpose: string, maxAgeSeconds = 120) {
      const { account, session } = await context(raw);
      if (session.devShortcut) return { actor: account.personId, bypass: true };
      const v = session.verified;
      if (!v || v.purpose !== purpose || clock().getTime() - v.at.getTime() > maxAgeSeconds * 1000) {
        return deny(session.attemptId, 'step_up', 403, 'fresh_verification_required', account.personId, { reason: 'fresh_verification_required' });
      }
      return { actor: account.personId, bypass: false };
    },
    // Counter printing: the verification must be for this station, on this session, by the worker holding the counter assignment.
    async requirePrintVerification(raw: string, station: string, maxAgeSeconds = 120) {
      const { assignment, account, session } = await context(raw);
      if (!assignment?.station || assignment.station !== station) return deny(session.attemptId, 'step_up', 403, 'station_mismatch', account.personId);
      return this.requireFreshVerification(raw, 'print:' + station, maxAgeSeconds);
    },
    start: (proof: string) => start(() => providers.primary(proof)),
    startVerified: start,
    async complete(raw: string, frames?: string[]) {
      const attempt = raw && await store.consumeAttempt(keyOf(raw), clock());
      if (!attempt) throw new AccessError(401, 'photo_challenge_required');
      const account = await eligibleAccount(attempt.accountId);
      if (!account || account.enrollment !== attempt.enrollment) return deny(attempt.id, 'photo', 403, 'photo_enrollment_changed');
      const evidence = await providers.photoResult(attempt.photoId, attempt, frames).catch(() =>
        deny(attempt.id, 'photo', 503, 'photo_provider_unavailable', account.personId),
      );
      if (evidence.attemptId !== attempt.id || evidence.photoId !== attempt.photoId || evidence.enrollment !== attempt.enrollment ||
          evidence.liveness !== true || evidence.match !== true || attempt.expiresAt <= clock()) {
        return deny(attempt.id, 'photo', 403, 'photo_verification_failed', account.personId);
      }
      await record({ attemptId: attempt.id, actor: account.personId, event: 'photo', outcome: 'allowed' });
      const assignments = openAssignments(account, clock());
      if (!assignments.length) return deny(attempt.id, 'access', 403, 'no_active_assignment', account.personId);
      const assignmentId = !account.developmentTester && assignments.length === 1 ? assignments[0].id : undefined;
      const session = token();
      await record({ attemptId: attempt.id, actor: account.personId, event: 'session', outcome: 'allowed', ...(assignmentId ? snapshot(assignments.find(a => a.id === assignmentId)!) : {}) });
      try {
        await store.newSession({
          key: keyOf(session), attemptId: attempt.id, accountId: account.id, assignmentId, enrollment: attempt.enrollment, expiresAt: after(clock(), sessionSeconds), epoch: account.sessionEpoch ?? 0,
        });
      } catch (error) {
        // Evidence was written first (intent); a failed state change is recorded as such so the log never overstates what happened.
        await record({ attemptId: attempt.id, actor: account.personId, event: 'session', outcome: 'failed', reason: 'session_store_failed' }).catch(() => undefined);
        throw error;
      }
      return { session, needsAssignment: !assignmentId };
    },
    async profile(raw: string) {
      const { assignment, assignments } = await context(raw);
      const summary = ({ id, role, institution, jurisdiction, station, shift, caseId, workOrderId }: Assignment) => ({
        id, role, workspace: assignmentWorkspace(role), institution, jurisdiction, station, shift, caseId, workOrderId,
      });
      return { active: assignment ? { ...summary(assignment), permissions: grantedPermissions(assignment) } : null, assignments: assignments.map(summary) };
    },
    async select(raw: string, assignmentId: string) {
      const { account, session, assignments } = await context(raw);
      const selected = assignments.find(item => item.id === assignmentId);
      if (!selected) return deny(session.attemptId, 'assignment', 403, 'assignment_denied', account.personId, { requestedInstitution: assignmentId.slice(0, 120) });
      const next = token();
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'assignment', outcome: 'allowed', ...snapshot(selected) });
      const rotated = await store.rotateSession(keyOf(raw), { ...session, key: keyOf(next), assignmentId }, clock()).catch(() => false);
      if (!rotated) {
        await record({ attemptId: session.attemptId, actor: account.personId, event: 'assignment', outcome: 'failed', reason: 'session_rotation_failed', ...snapshot(selected) }).catch(() => undefined);
        throw new AccessError(401, 'staff_session_required');
      }
      return next;
    },
    authorize,
    ...lifecycle,
    async logout(raw: string, pending = '') {
      if (raw) {
        const current = await store.session(keyOf(raw), clock());
        const account = current && await store.account(current.accountId);
        if (current && account) await record({ attemptId: current.attemptId, actor: account.personId, event: 'logout', outcome: 'allowed' });
        await store.deleteSession(keyOf(raw));
      }
      if (pending) await store.consumeAttempt(keyOf(pending), clock());
    },
  };
}

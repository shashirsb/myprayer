import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { assignmentWorkspace, grantedPermissions, policyVersion, roleDecision } from './roles.ts';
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
export type Session = { key: string; attemptId: string; accountId: string; assignmentId?: string; enrollment: string; expiresAt: Date; devShortcut?: boolean; verified?: { purpose: string; at: Date } };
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
const openAssignments = (account: Account, now: Date) => account.assignments.filter(
  item => !item.revoked && item.validFrom <= now && (!item.validUntil || item.validUntil > now) && grantedPermissions(item).length > 0,
);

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
      await store.newSession({ key: keyOf(session), attemptId: id, accountId: account.id, enrollment: account.enrollment ?? '', expiresAt: after(clock(), sessionSeconds), devShortcut: true });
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
          key: keyOf(session), attemptId: attempt.id, accountId: account.id, assignmentId, enrollment: attempt.enrollment, expiresAt: after(clock(), sessionSeconds),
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
    async authorize(raw: string, permission: string, resource: Resource) {
      const { account, session, assignment } = await context(raw);
      const decision = assignment && roleDecision(assignment, permission, resource, account.personId, clock());
      if (!assignment || !decision) {
        return deny(session.attemptId, 'authorization', 403, 'permission_denied', account.personId,
          { permission, requestedInstitution: resource.institution, ...(assignment ? snapshot(assignment) : {}) });
      }
      await record({
        attemptId: session.attemptId, actor: account.personId, event: 'authorization', outcome: 'allowed',
        ...snapshot(assignment), permission, policyVersion, requestedInstitution: resource.institution, authorityReference: decision.authorityReference,
      });
      return { actor: account.personId, assignment };
    },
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

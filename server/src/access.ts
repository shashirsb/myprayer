import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';

import { handoverExcluded, isApprovalModule } from './module-approvers.ts';
import { needsStation, assignableRoles, isMinistryRole, assignmentWorkspace, isRetiredRole, roleTemplate, grantedPermissions, isAuthorityPermission, isPrivilegedPermission, needsCase, needsWorkOrder, policyVersion, roleDecision, withPlaceSeats } from './roles.ts';
import { redactText } from './evidence.ts';
import { orderInstruments, readAuthorityOrder } from './authority-order.ts';
import type { EvidenceLog } from './evidence.ts';
import type { Assignment, Resource } from './roles.ts';
import { selfApprovals } from './escalation.ts';
import { isSoleOfficer, soleOfficerTitle } from './ministry-line.ts';
export type { Assignment, Scope } from './roles.ts';

export type Account = {
  id: string;
  personId: string;
  displayName?: string;
  staffLogin?: string;
  enabled: boolean;
  enrollment: string | null;
  developmentTester?: boolean;
  // Synthetic fixture persona (isolated development only). Ineligible everywhere else.
  synthetic?: boolean;
  // Bumped to end every session the account holds (handover, transfer, offboarding, suspension).
  sessionEpoch?: number;
  assignments: Assignment[];
  // Added through the temple's "Add a staff member" screen (or by the Ministry for a first executive officer). The person has
  // no access until a role is proposed and approved; homeInstitution only lists them on that temple's staff page.
  homeInstitution?: string;
  contractor?: { firm: string; duties: string[] };
  // How colleagues reach this person (the desks' "call the next person" need). Fixture data only so far; nothing sends to it.
  contact?: { mobile?: string; email?: string };
  // Name of a fictional avatar picture under assets/staff/art/avatars (served as /staff/art/<name>); shown beside the person's name. Not a biometric.
  avatar?: string;
  addedBy?: string;
  addedAt?: Date;
  // IA-G6: an immediate, reversible stop (urgent security concern, pending removal). No sign-in, no sessions; roles and history stay. The EO decides removal.
  suspended?: { at: Date; by: string; reason: string; removalRequested?: boolean };
};
export type Entry = 'username-password' | 'username-otp' | 'phone-otp';
export type PrimaryProof = { accountId: string; receipt: string; method: 'password' | 'otp'; authenticatedAt: Date; entry?: Entry; temporary?: boolean };
export type Attempt = {
  id: string;
  key: string;
  primaryReceipt: string;
  accountId: string;
  enrollment: string;
  photoId: string;
  expiresAt: Date;
};
export type RosterState = 'proposed' | 'confirmed' | 'exception' | 'ministry' | 'returned' | 'approved' | 'rejected';
// Blueprint s.2/s.3: vendor sponsor or clerk proposes, the access administrator confirms duties (an internal hire by the access
// administrator needs no separate confirmation), designated grant approver authorises.
export type RosterRequest = {
  id: string; key: string; institution: string; jurisdiction?: string; station?: string;
  subjectAccountId: string; subjectPersonId: string; role: string; permissions: string[]; validUntil: Date;
  contract?: { vendor: string; rosterRef: string; duties: string[]; endsOn: Date };
  workOrderId?: string; caseId?: string; eoFinal?: boolean; singleLine?: boolean; verificationSkipped?: string; renews?: string; proposedBy: string; state: RosterState; confirmedBy?: string; approvedBy?: string; rejectedBy?: string;
  exceptionOwner?: string; assignmentId?: string; createdAt: Date;
  ministryReview?: boolean; eoApprovedBy?: string; eoApprovedAt?: Date; returnedBy?: string; correction?: string;
  // Historical records only.
  firstHire?: boolean;
};
export type Session = { key: string; attemptId: string; accountId: string; assignmentId?: string; enrollment: string; expiresAt: Date; lastSeen?: Date; epoch?: number; devShortcut?: boolean; verified?: { purpose: string; at: Date } };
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
// A person moving from one temple to another: one record that ties the origin's release to the destination's acceptance (Phase 2 round 3).
export type TransferState = 'offered' | 'accepting' | 'completed' | 'rejected' | 'withdrawn';
export interface Transfer {
  id: string; accountId: string; person: string; fromInstitution: string; fromName?: string; fromSeatIds: string[]; toInstitution: string; toName?: string; roles: string[]; effectiveDate: string;
  state: TransferState; reason: string; offeredBy: string; offeredAt: Date; decidedBy?: string; decidedAt?: Date; decisionNote?: string; grantedSeatIds?: string[];
}
export interface TransferStore {
  insert(t: Transfer): Promise<boolean>; get(id: string): Promise<Transfer | null>; at(institution: string): Promise<Transfer[]>;
  open(accountId: string): Promise<Transfer | null>; move(id: string, from: TransferState[], patch: Partial<Transfer>): Promise<Transfer | null>;
}
export interface Store {
  transfers?: TransferStore;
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
  // Idle expiry: deleting returns true only for the caller that actually removed the session, so the event is recorded once.
  touchSession?(key: string, at: Date): Promise<void>;
  expireSession?(key: string): Promise<boolean>;
  // Expiry evidence: accounts whose assignments ended and have no expiry event yet; the mark makes the event once-only.
  expiredUnrecorded?(now: Date): Promise<Account[]>;
  markExpiryRecorded?(accountId: string, assignmentId: string, recorded: boolean): Promise<boolean>;
  // Roster workflow. putRequest is idempotent by key; moveRequest is a compare-and-set on the state.
  putRequest?(request: RosterRequest): Promise<RosterRequest>;
  request?(id: string): Promise<RosterRequest | null>;
  approveAndGrant?(request:RosterRequest, granted:Assignment, actor:string): Promise<RosterRequest|null>;
  moveRequest?(id: string, from: RosterState[], patch: Partial<RosterRequest> & { state: RosterState }): Promise<RosterRequest | null>;
  holders?(permission: string, now: Date): Promise<Account[]>;
  // Read views for the Staff and roster page (one institution; bounded). Absent => the page reports the roster as unavailable.
  requestsAt?(institution: string): Promise<RosterRequest[]>;
  staffAt?(institution: string): Promise<Account[]>;
  // Add a staff member: inserts an account with no assignments. False when the id, person or login is already taken.
  createAccount?(account: Account): Promise<boolean>;
  recruitsAt?(institution: string): Promise<Account[]>;
  // Records the photo service's enrollment reference once (only while the account has none). False when already set or unknown.
  setSuspension?(accountId: string, suspension: NonNullable<Account['suspended']> | null): Promise<boolean>;
  setSeatSuspension?(accountId: string, assignmentId: string, suspension: NonNullable<Assignment['suspended']> | null): Promise<boolean>;
  setEnrollment?(accountId: string, enrollment: string): Promise<boolean>;
  // Replaces a staff photo reference (PH-1: a Staff administrator replaces a wrong or old photo, with a reason). False when the account is unknown.
  replaceEnrollment?(accountId: string, enrollment: string): Promise<boolean>;
  // First hires (rule SA-1) awaiting a district decision, across that district's temples.
  firstHires?(jurisdiction: string): Promise<RosterRequest[]>;
  audit(event: Audit): Promise<void>;
}
// Roles whose holders a contractor may be shown by name: whoever gives them a repair, signs it off or pays the bill.
const contractorContacts = new Set(['maintenance-administrator', 'maintenance-supervisor', 'works-certifier', 'executive-officer', 'accountant']);
export class AccessError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// A request marked as a timed background refresh (header X-Session-Poll) reads like any other but does not count as the person being active.
export const sessionPoll = new AsyncLocalStorage<boolean>();
export const attemptSeconds = 180;
// IA-G1 (provisional SE-1): sessions end after 12 hours whatever happens, and after 15 minutes without a request (idleSessionSeconds).
export const sessionSeconds = 12 * 60 * 60;
export const idleSessionSeconds = 15 * 60;
const keyOf = (value: string) => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const after = (date: Date, seconds: number) => new Date(date.getTime() + seconds * 1000);
const contractEligible = (item: Assignment, now: Date) => !item.contract || (item.contract.rosterActive && item.contract.endsOn > now && !!item.contract.rosterRef && !!item.contract.vendor);
const openAssignments = (account: Account, now: Date) => account.assignments.filter(
  item => !item.revoked && !item.suspended && item.validFrom <= now && (!item.validUntil || item.validUntil > now) && contractEligible(item, now) && grantedPermissions(item).length > 0,
);
// OM-1: the seats at the primary's place (same institution, workspace and district), primary first. A person never switches between them.
// Counters stay apart: someone given two counters (or gates) works at one at a time, so a seat at another station joins only when the
// person has no more than one station there.
const samePlace = (a: Assignment, b: Assignment) => a.institution === b.institution && assignmentWorkspace(a.role) === assignmentWorkspace(b.role) && a.jurisdiction === b.jurisdiction;
export function placeSeats(assignments: Assignment[], primary: Assignment | undefined): Assignment[] {
  if (!primary) return [];
  const here = assignments.filter(a => a.id !== primary.id && samePlace(a, primary));
  const stations = new Set([primary, ...here].map(a => a.station).filter(Boolean));
  return [primary, ...here.filter(a => stations.size <= 1 || !a.station || a.station === primary.station)];
}
// OM-1: the seat a session starts on at a place: the Executive Officer seat, else a counter or station seat (the top bar names it), else
// the appointed administrator, else the first. Only the label and the menu's home depend on it; every action still finds its own seat.
export function primarySeat(seats: Assignment[]): Assignment | undefined {
  return seats.find(a => a.role === 'executive-officer' && !a.delegation) ?? seats.find(a => a.station) ??
    seats.find(a => a.role === 'appointed-administrator') ?? seats[0];
}
// OM-1: the choices at sign-in: one per place, or one per station where the person has several counters or gates at a place.
export function placePrimaries(assignments: Assignment[]): Assignment[] {
  const out: Assignment[] = [];
  for (const a of assignments) {
    if (out.some(o => samePlace(o, a))) continue;
    const here = assignments.filter(x => samePlace(x, a));
    const stations = [...new Set(here.map(x => x.station).filter(Boolean))] as string[];
    if (stations.length <= 1) out.push(primarySeat(here)!);
    else for (const station of stations) out.push(primarySeat(here.filter(x => x.station === station))!);
  }
  return out;
}
// OM-1: a seat picker for context(): the first seat holding any of these permissions.
const holding = (...permissions: string[]) => (seat: Assignment) => permissions.some(p => grantedPermissions(seat).includes(p));
const isEoDecider = (seat: Assignment) => eoSeatOf(seat) && grantedPermissions(seat).includes('staff.assignment.approve');
const istDay = (d: Date) => new Date(d.getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
const eoSeatOf = (seat: Assignment) => seat.role === 'executive-officer' && !seat.delegation;
// Only server-resolved, open seats for this person. Never combine permissions for one decision: each action runs as one seat.
function verifierSeat(seats: Assignment[], maker: Assignment, permission:string, person:string, now:Date) {
  if (maker.contract) return;
  return seats.find(x => !x.contract && !x.delegation && x.institution === maker.institution &&
    (!x.caseId || x.caseId === maker.caseId) && roleDecision(x,permission,maker,person,now));
}
// Why a held assignment is no longer usable, for evidence (not for the caller).
const closedReason = (item: Assignment | undefined, now: Date) => !item ? 'assignment_unknown' : item.revoked ? 'assignment_revoked' :
  (item.validUntil && item.validUntil <= now) ? 'assignment_expired' : !contractEligible(item, now) ? 'contract_ended' : 'assignment_required';

const snapshot = (a: Assignment): Partial<Audit> => ({
  assignmentId: a.id, role: a.role, institution: a.institution, jurisdiction: a.jurisdiction, station: a.station,
  validFrom: a.validFrom.toISOString(), validUntil: a.validUntil?.toISOString(), grantedPermissions: grantedPermissions(a),
});

// Staff photos uploaded in Users & Roles (PH-1, Shashi 2026-12-19): the temple keeps the reference photo used only for the cashier face check.
// Absent where the photo service keeps its own photos (uploads are then refused and the outside photo desk's reference is recorded instead).
export type StaffPhotoMeta = { accountId: string; by: string; at: Date; reason?: string };
export type StaffPhotos = {
  save(id: string, jpeg: Buffer, meta: StaffPhotoMeta): Promise<void>;
  // One clear face, or why not. Absent => no face check before saving (the face check at printing still applies).
  check?(jpeg: Buffer): Promise<'ok' | 'no_face' | 'many_faces' | 'unreadable'>;
  about?(accountIds: string[]): Promise<Map<string, { at: Date; by: string }>>;
};
export type AccessOptions = {
  staffPhotos?: StaffPhotos;
  // OM-1 (default on): a person's open seats at one place are joined (one menu, no switching; each action still runs as one seat). Off only for
  // test fixtures whose single account stands for several people (dev/demo.ts personas).
  joinSeats?: boolean;
  // Release activation control: outside development the full sign-in flow is inert until the owner approves cutover.
  fullAuth?: boolean;
  // Development-only shared test login (no OTP, no camera). Never honoured outside development.
  devShortcut?: boolean;
  // Identifier source; injectable so tests can force awkward ids. Defaults to random UUIDs.
  newId?: () => string;
  // Longest acting assignment, in days. Unset until the competent authority's delegation rule is confirmed (roles blueprint s.4, s.6);
  // a delegation is always bounded by the delegator's own end date and the authority instrument's validity.
  maxDelegationDays?: number;
  // Sessions idle longer than this are ended. Provisional launcher default 900 seconds (idleSessionSeconds, SE-1, the department confirms); unset here means off.
  idleSeconds?: number;
  // IA-G3: true while the person still holds a temporary password. Such a session can only change the password (every other call answers 403 password_change_required).
  mustChangePassword?: (login: string) => Promise<boolean>;
  // Seconds between lastSeen writes, to avoid a database write on every request.
  touchSeconds?: number;
  // Permission whose holder at the institution owns an approval that cannot resolve (blueprint s.3 "exception owner"). Proposed default temple.operations.read.
  exceptionOwnerPermission?: string;
};

// Isolated development only: a synthetic person whose fictional persona art ships with the build (assets/staff/art/avatars/avatar-<login without syn->.svg) shows it
// without anyone setting it by hand, so people added through the browser look the same as seeded ones. Never a biometric; never outside development.
const personaAvatar = (account: { personId: string; synthetic?: boolean; avatar?: string }, development: boolean) => {
  if (account.avatar) return account.avatar;
  const slug = account.personId.replace(/^syn-/, '');
  return development && account.synthetic && /^[a-z0-9-]{1,60}$/.test(slug) && existsSync(new URL('../assets/staff/art/avatars/avatar-' + slug + '.svg', import.meta.url)) ? 'avatar-' + slug : undefined;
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
    return account?.enabled && !account.suspended && ((!account.developmentTester && !account.synthetic) || development) ? account : null;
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
  // One menu for all jobs (OM-1, Shashi 2026-12-19): a person no longer switches between their jobs. The session keeps one primary
  // assignment; its "seats" are every open assignment at the same place (institution, workspace, district), primary first. Each action is
  // still done as exactly one seat: the first that may do it. Person checks (never your own request, same-person rule, witness) are unchanged.
  // `want` picks the seat for a read or action that checks the assignment itself; without it (or with no seat matching) the primary is used.
  // The library default stays off so tests with long fake clocks are unaffected; every real launcher (main.ts, dev/local-stack.ts) passes idleSessionSeconds.
  const idleLimit = options.idleSeconds ?? 0;
  async function context(raw: string, ...want: ((seat: Assignment) => boolean)[]) { return contextFor(raw, {}, ...want); }
  async function contextFor(raw: string, flags: { allowTemporary?: boolean; noTouch?: boolean }, ...want: ((seat: Assignment) => boolean)[]) {
    gate();
    const now = clock();
    const session = raw && await store.session(keyOf(raw), now);
    if (!session) throw new AccessError(401, 'staff_session_required');
    const account = await eligibleAccount(session.accountId);
    if (idleLimit) {
      const seen = session.lastSeen ?? new Date(session.expiresAt.getTime() - sessionSeconds * 1000);
      if (now.getTime() - seen.getTime() > idleLimit * 1000) {
        if (store.expireSession ? await store.expireSession(keyOf(raw)) : (await store.deleteSession(keyOf(raw)), true)) {
          await record({ attemptId: session.attemptId, actor: account?.personId, event: 'session_idle_expired', outcome: 'allowed', reason: 'idle_timeout' });
        }
        throw new AccessError(401, 'staff_session_required');
      }
      const touch = (options.touchSeconds ?? 30) * 1000;
      if (!flags.noTouch && !sessionPoll.getStore() && store.touchSession && now.getTime() - seen.getTime() > touch) await store.touchSession(keyOf(raw), now);
    }
    if (!account) return deny(session.attemptId, 'access', 401, 'staff_session_required');
    if (!flags.allowTemporary && options.mustChangePassword && account.staffLogin && await options.mustChangePassword(account.staffLogin)) return deny(session.attemptId, 'access', 403, 'password_change_required', account.personId);
    if ((account.enrollment ?? '') !== session.enrollment) return deny(session.attemptId, 'access', 401, 'photo_enrollment_changed', account.personId);
    if ((session.epoch ?? 0) < (account.sessionEpoch ?? 0)) return deny(session.attemptId, 'access', 401, 'session_ended', account.personId);
    const assignments = openAssignments(account, now);
    const primary = assignments.find(item => item.id === session.assignmentId);
    // A development tester holds every demo seat to try one role at a time, so it keeps acting as the one it picked.
    const seats = account.developmentTester || options.joinSeats === false ? (primary ? [primary] : []) : placeSeats(assignments, primary);
    // Several pickers: the first that some seat matches wins (e.g. a temple staff seat before a vendor sponsor seat).
    let assignment = primary;
    for (const pick of want) { const found = seats.find(pick); if (found) { assignment = found; break; } }
    return { session, account, assignments, assignment, primary, seats };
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
      if (account.homeInstitution && !openAssignments(account,now).length) return deny(id,'access',403,'no_active_assignment',account.personId);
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
    const { account, session, primary, seats } = await context(raw);
    const now = clock();
    let assignment = primary, decision: ReturnType<typeof roleDecision> = null;
    for (const seat of seats) {
      decision = roleDecision(seat, permission, resource, account.personId, now);
      if (decision) { assignment = seat; break; }
    }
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
    return { actor: account.personId, assignment, district: !!decision.district };
  }


  // ---- Expiry evidence (system actor) ----
  // Records one event per assignment that has ended (date or contract end) and not been recorded yet. Safe to run repeatedly and concurrently:
  // the store's mark decides which caller records, and a failed record releases the mark so the next run retries.
  async function sweepExpired() {
    if (!store.expiredUnrecorded || !store.markExpiryRecorded) throw new AccessError(503, 'lifecycle_unavailable');
    const now = clock();
    let recorded = 0;
    for (const account of await store.expiredUnrecorded(now)) {
      for (const a of account.assignments) {
        const ended = !a.revoked && ((a.validUntil && a.validUntil <= now) || (a.contract && a.contract.endsOn <= now));
        if (!ended || a.expiryRecorded) continue;
        if (!await store.markExpiryRecorded(account.id, a.id, true)) continue;
        try {
          await record({ attemptId: 'expiry:' + account.id + ':' + a.id, actor: 'system:lifecycle', event: 'assignment_expired', outcome: 'allowed',
            reason: a.contract && a.contract.endsOn <= now && !(a.validUntil && a.validUntil <= now) ? 'contract_ended' : 'validity_ended', subject: account.personId, ...snapshot(a) });
          recorded++;
        } catch (error) { await store.markExpiryRecorded(account.id, a.id, false); throw error; }
      }
    }
    return { recorded };
  }

  // ---- Roster workflow (roles blueprint s.2 contracted work, s.3 "Invite staff or contractor") ----
  function canDecideStaff(r: RosterRequest, a: {actor:string;assignment:Assignment;district?:boolean}, ministry:boolean) {
    if (a.assignment.delegation || [r.subjectPersonId,r.proposedBy,r.confirmedBy].includes(a.actor)) return false;
    return ministry ? !!r.ministryReview && !!r.eoApprovedBy && a.actor!==r.eoApprovedBy && !!a.district &&
      a.assignment.role==='deputy-commissioner' && !!r.jurisdiction && a.assignment.jurisdiction===r.jurisdiction
      : a.assignment.role==='executive-officer' && a.assignment.institution===r.institution;
  }
  const rosterOps = () => { if (!store.putRequest || !store.request || !store.moveRequest || !store.holders) throw new AccessError(503, 'lifecycle_unavailable'); return { put: store.putRequest.bind(store), get: store.request.bind(store), move: store.moveRequest.bind(store), holders: store.holders.bind(store) }; };
  const ownerPermission = options.exceptionOwnerPermission ?? 'temple.operations.read';
  // Who can decide? Same checks the decision itself will make, evaluated for each holder. Nobody => pending with an exception owner.
  async function resolveApprovers(request: RosterRequest, exclude: string[]) {
    const now = clock();
    const found = new Set<string>();
    for (const account of await rosterOps().holders('staff.assignment.approve', now)) {
      if (!account.enabled || account.personId === request.subjectPersonId || exclude.includes(account.personId)) continue;
      if (openAssignments(account, now).some(a => { const d = roleDecision(a, 'staff.assignment.approve', { institution: request.institution, jurisdiction: request.jurisdiction, initiatorPersonId: request.proposedBy, amountMinor: 0 }, account.personId, now); return !!d && a.role==='executive-officer' && !a.delegation && a.institution===request.institution; })) found.add(account.personId);
    }
    return [...found];
  }
  async function exceptionOwner(institution: string, besides: string[] = []) {
    const now = clock();
    const owners = new Set<string>();
    for (const account of await rosterOps().holders(ownerPermission, now)) {
      if (besides.includes(account.personId)) continue;
      if (openAssignments(account, now).some(a => roleDecision(a, ownerPermission, { institution }, account.personId, now))) owners.add(account.personId);
    }
    return [...owners].sort()[0] ?? 'department-authority-register';
  }
  type Proposal = { ministryReview?: boolean; key: string; subjectAccountId: string; role: string; permissions: string[]; validUntil: Date; station?: string; renews?: string; workReference?: string; contract?: { rosterRef: string; duties: string[]; endsOn: Date } };
  async function propose(raw:string, input:Proposal, creation?:{target:Account; save:()=>Promise<void>}) {
      const ops = rosterOps();
      const { account, session, assignment, assignments } = await context(raw, holding('staff.invite'), holding('roster.propose'));
      const refuse = (status: number, reason: string) => deny(session.attemptId, 'roster_proposed', status, reason, account.personId, assignment ? snapshot(assignment) : {});
      if (!assignment) return refuse(403, 'assignment_required');
      if (input.ministryReview && !assignment.jurisdiction) return refuse(400,'district_required');
      // Retired roles are not granted again (roles-simplify): propose the role their powers moved to instead.
      if (isRetiredRole(input.role)) return refuse(400, 'role_retired');
      if (input.role==='workflow-verifier' && (!assignment.eoFinal || input.station || assignment.contract || assignment.delegation)) return refuse(403,'permission_denied');
      const held = grantedPermissions(assignment);
      const vendorSide = held.includes('roster.propose');
      if (!vendorSide && !held.includes('staff.invite')) return refuse(403, 'permission_denied');
      const eoSeat = assignment.role === 'executive-officer' && !assignment.delegation && !vendorSide;
      const now = clock();
      if (!/^[\w.:-]{8,80}$/.test(input.key)) return refuse(400, 'request_key_required');
      const permissions = [...new Set(input.permissions)];
      if (!permissions.length || grantedPermissions({ role: input.role, eoFinal:assignment.eoFinal, singleLine:assignment.singleLine, permissions } as Assignment).length !== permissions.length) return refuse(400, 'invalid_role_or_permissions');
      if (!(input.validUntil instanceof Date) || !(input.validUntil > now)) return refuse(400, 'invalid_end_date');
      if (vendorSide) {
        const mine = assignment.contract;
        if (!mine || !input.contract) return refuse(403, 'own_contract_required');
        if (permissions.some(isPrivilegedPermission)) return refuse(403, 'privileged_grant_not_proposable');
        if (!(input.contract.endsOn > now) || input.validUntil > input.contract.endsOn || !input.contract.rosterRef || !input.contract.duties?.length) return refuse(400, 'invalid_contract');
        // Phase 10 (red team): a sponsor can nominate crew only inside its own contract: still running, not past its end date, and only for duties the sponsor's contract lists.
        const mineDuties = new Set((mine.duties ?? []).map(d => d.trim().toLowerCase()));
        if (!mine.rosterActive || mine.endsOn <= now || input.contract.endsOn > mine.endsOn || input.validUntil > mine.endsOn || (mineDuties.size > 0 && input.contract.duties.some(d => !mineDuties.has(String(d).trim().toLowerCase())))) return refuse(400, 'outside_sponsor_contract');
      }
      // Roles that work only on assigned jobs (maintenance worker, works contractor) or cases (grievance officer, auditor, tender panel) carry
      // the reference of the work or case engagement they cover; the job itself is attached when a supervisor or the help desk assigns it.
      const workBound = needsWorkOrder(input.role), caseBound = permissions.some(needsCase);
      const reference = input.workReference?.trim();
      if (reference && !/^[A-Za-z0-9][A-Za-z0-9/._-]{2,39}$/.test(reference)) return refuse(400, 'invalid_work_reference');
      if (workBound && !reference) return refuse(400, 'work_reference_required');
      // One approval line (AL-1): case work is not bound to one case at hiring.
      if (caseBound && !reference && !assignment.singleLine) return refuse(400, 'case_reference_required');
      const target = creation?.target ?? await store.account(input.subjectAccountId);
      // UR-1 (Shashi 2026-12-18): the access administrator may ask for a change to their OWN roles; it always goes to the EO, who is
      // never the subject. The EO's own seat is the Ministry's, so the EO (and a vendor sponsor) still cannot name themselves.
      const own = target?.personId === account.personId;
      if (!target?.enabled || (own && (eoSeat || vendorSide)) || (target.suspended && target.homeInstitution !== assignment.institution)) return refuse(403, 'invalid_subject');
      // A contractor added by the temple never holds decisions, verification, staff administration or roster powers.
      if (target.contractor && permissions.some(isPrivilegedPermission)) return refuse(403, 'contractor_privileged_grant');
      const contract = vendorSide ? { vendor: assignment.contract!.vendor, rosterRef: redactText(input.contract!.rosterRef), duties: input.contract!.duties.slice(0, 10).map(d => redactText(d)), endsOn: input.contract!.endsOn } : undefined;
      const proposed: RosterRequest = { id: 'roster:' + newId(), key: account.personId + ':' + input.key, institution: assignment.institution, jurisdiction: assignment.jurisdiction, ...(input.station ? { station: input.station } : {}),
        subjectAccountId: target.id, subjectPersonId: target.personId, role: input.role, permissions, validUntil: input.validUntil, ...(contract ? { contract } : {}),
        ...(input.renews ? { renews: input.renews } : {}), ...(workBound && reference ? { workOrderId: reference } : {}), ...(caseBound && reference ? { caseId: reference } : {}),
        proposedBy: account.personId, state: 'proposed', createdAt: now };
      if (assignment.eoFinal) proposed.eoFinal = true;
      if (assignment.eoFinal && assignment.singleLine) proposed.singleLine = true;
      if (input.ministryReview) proposed.ministryReview = true;
      // Only an internal invitation can combine duties. A vendor cannot sponsor its own contract.
      const combined = !vendorSide && !assignment.contract && !account.developmentTester &&
        verifierSeat(assignments, assignment, 'roster.confirm', account.personId, now);
      if (combined) {
        proposed.verificationSkipped = combined.id;
        const available = await resolveApprovers(proposed,[account.personId,target.personId]);
        proposed.state = available.length ? 'confirmed' : 'exception';
        if (!available.length) proposed.exceptionOwner = await exceptionOwner(proposed.institution);
      }
      // UR-2 (Shashi 2026-12-18): the EO is the final approver, so a change the EO makes needs nobody else and is granted at once. A
      // first hire sent to the Ministry still goes there. Recorded as approved by the EO with the reason eo_direct.
      const direct = eoSeat && held.includes('staff.assignment.approve') && !combined && !input.ministryReview && store.addAssignment;
      if (direct) proposed.state = 'confirmed';
      if (creation) await creation.save();
      const saved = await ops.put(proposed);
      if (saved.id === proposed.id) {
        await record({ attemptId: session.attemptId, actor: account.personId, event: 'roster_proposed', outcome: 'pending', subject: target.personId, ...snapshot(assignment), ...(saved.verificationSkipped ? {reason:'verification_skipped_combined_roles'} : direct ? {reason:'eo_direct'} : {}), authorityReference: saved.id });
      }
      if (direct && saved.state === 'confirmed') return grant(saved, { actor: account.personId, assignment }, {}, session.attemptId, 'eo_direct');
      return { requestId: saved.id, state: saved.state, ...(saved.assignmentId ? { assignmentId: saved.assignmentId } : {}) };            // a retry with the same key returns the same request and writes no second event
    }
  // Grant an approved roster request: the role is added to the person's account and the request is marked approved by `actor`.
  async function grant(request: RosterRequest, actor: { actor: string; assignment: Assignment }, orderFields: { orderReference?: unknown; orderUntil?: unknown; orderLimit?: unknown; orderDelegable?: unknown }, attemptId: string, reason?: string) {
      const ops = rosterOps();
      const session = { attemptId };
      const requestId = request.id;
      const now = clock();
      if (!store.addAssignment) return deny(session.attemptId, 'roster_approved', 503, 'lifecycle_unavailable', actor.actor);
      const decisions = request.permissions.filter(isAuthorityPermission);
      const read = decisions.length ? readAuthorityOrder(orderFields, now) : {};
      if (read.error) return deny(session.attemptId, 'roster_approved', 400, read.error, actor.actor, snapshot(actor.assignment));
      const granted: Assignment = { id: 'granted:' + requestId, ...(request.eoFinal ? {eoFinal:true} : {}), ...(request.singleLine ? {singleLine:true} : {}), role: request.role, institution: request.institution, ...(request.jurisdiction ? { jurisdiction: request.jurisdiction } : {}),
        ...(request.station ? { station: request.station } : {}), ...(request.workOrderId ? { workOrderId: request.workOrderId } : {}), ...(request.caseId ? { caseId: request.caseId } : {}),
        permissions: request.permissions, ...(read.order ? { authority: orderInstruments(read.order, decisions, now) } : {}), validFrom: now, validUntil: request.contract && request.contract.endsOn < request.validUntil ? request.contract.endsOn : request.validUntil,
        ...(request.contract ? { contract: { ...request.contract, sponsorInstitution: request.institution, rosterActive: true } } : {}) };
      // The same person must never hold the same role at the same place twice, even when two people (or two tabs) grant it at the same moment.
      const holdsSame = async () => { const t = await store.account(request.subjectAccountId); return !!t && openAssignments(t, clock()).some(a => a.id !== granted.id && !a.delegation && a.role === granted.role && a.institution === granted.institution
        && (a.station ?? '') === (granted.station ?? '') && (a.workOrderId ?? '') === (granted.workOrderId ?? '') && (a.caseId ?? '') === (granted.caseId ?? '')); };
      const duplicate = async () => { await ops.move(requestId, [request.state], { state: 'rejected', rejectedBy: 'system:duplicate' }); return deny(session.attemptId, 'roster_approved', 409, 'already_held', actor.actor, snapshot(actor.assignment)); };
      let moved;
      try {
        moved = store.approveAndGrant ? await store.approveAndGrant(request,granted,actor.actor)
          : await ops.move(requestId, [request.state], { state: 'approved', approvedBy: actor.actor, assignmentId: granted.id });
      } catch (error) { if (await holdsSame()) return duplicate(); throw error; }
      if (!moved) {
        const current = await ops.get(requestId);
        if (current?.state === 'approved') return {requestId,state:'approved' as const,assignmentId:current.assignmentId};
        return deny(session.attemptId,'roster_approved',409,'request_changed',actor.actor);
      }
      if (!store.approveAndGrant && !await store.addAssignment(request.subjectAccountId,granted)) {
        if (await holdsSame()) return duplicate();
        await ops.move(requestId,['approved'],{state:request.state,approvedBy:undefined,assignmentId:undefined});
        return deny(session.attemptId,'roster_approved',503,'lifecycle_unavailable',actor.actor);
      }
      if (moved) await record({ attemptId: session.attemptId, actor: actor.actor, event: 'roster_approved', outcome: 'allowed', ...(reason ? { reason } : {}), subject: request.subjectPersonId, ...snapshot(granted), authorityReference: actor.assignment.authority?.find(g => g.permission === 'staff.assignment.approve')?.reference ?? requestId });
      return { requestId, state: 'approved' as const, assignmentId: granted.id };
  }
  const roster = {
    propose: (raw:string,input:Proposal)=>propose(raw,input),
    async confirm(raw: string, requestId: string) {
      const ops = rosterOps();
      const { account, session } = await context(raw);
      const request = await ops.get(requestId);
      if (!request) return deny(session.attemptId, 'roster_confirmed', 404, 'request_not_found', account.personId);
      const actor = await authorize(raw, 'roster.confirm', { institution: request.institution, jurisdiction: request.jurisdiction });
      if (actor.actor === request.subjectPersonId || actor.actor === request.proposedBy) return deny(session.attemptId, 'roster_confirmed', 403, 'independent_confirmer_required', actor.actor, snapshot(actor.assignment));
      if (request.state !== 'proposed') return { requestId, state: request.state };          // retry: already moved on, nothing written twice
      const approvers = await resolveApprovers(request, [request.proposedBy, actor.actor]);
      const owner = approvers.length ? undefined : await exceptionOwner(request.institution);
      const moved = await ops.move(requestId, ['proposed'], { state: approvers.length ? 'confirmed' : 'exception', confirmedBy: actor.actor, ...(owner ? { exceptionOwner: owner } : {}) });
      if (!moved) return { requestId, state: (await ops.get(requestId))?.state ?? 'proposed' };
      await record({ attemptId: session.attemptId, actor: actor.actor, event: 'roster_confirmed', outcome: 'allowed', subject: request.subjectPersonId, ...snapshot(actor.assignment), authorityReference: requestId });
      if (owner) await record({ attemptId: session.attemptId, actor: 'system:lifecycle', event: 'approval_exception', outcome: 'pending', reason: 'no_authorised_approver', subject: owner, institution: request.institution, authorityReference: requestId });
      return { requestId, state: moved.state, ...(owner ? { exceptionOwner: owner } : {}) };
    },
    // Authority decision. Needs the grant approver's current instrument (separation of duties, limits) and a person other than proposer and confirmer.
    // `order`: the department order the approver records for the role's decisions (authority instruments); see authority-order.ts.
    async approve(raw: string, requestId: string, orderFields: { orderReference?: unknown; orderUntil?: unknown; orderLimit?: unknown; orderDelegable?: unknown; ministryReview?: unknown } = {}) {
      const ops = rosterOps();
      const { account, session } = await context(raw);
      const request = await ops.get(requestId);
      if (!request) return deny(session.attemptId, 'roster_approved', 404, 'request_not_found', account.personId);
      const actor = await authorize(raw, 'staff.assignment.approve', { institution: request.institution, jurisdiction: request.jurisdiction, initiatorPersonId: request.proposedBy, amountMinor: 0 });
      if (actor.actor === request.subjectPersonId || actor.actor === request.confirmedBy) return deny(session.attemptId, 'roster_approved', 403, 'independent_approver_required', actor.actor, snapshot(actor.assignment));
      const ministry = request.state === 'ministry' || (request.state === 'approved' && !!request.eoApprovedBy);
      if (!canDecideStaff(request, actor, ministry)) return deny(session.attemptId,'roster_approved',403,'independent_approver_required',actor.actor);
      if (request.state==='ministry' && request.eoApprovedBy===actor.actor) return deny(session.attemptId,'roster_approved',403,'independent_approver_required',actor.actor);
      if (request.state === 'approved') return { requestId, state: 'approved' as const, assignmentId: request.assignmentId };      // retry
      if (!ministry && request.state !== 'confirmed' && request.state !== 'exception') return deny(session.attemptId, 'roster_approved', 409, 'request_not_confirmed', actor.actor, snapshot(actor.assignment));
      if (!store.addAssignment) return deny(session.attemptId, 'roster_approved', 503, 'lifecycle_unavailable', actor.actor);
      const now = clock();
      if (request.validUntil <= now) return deny(session.attemptId, 'roster_approved', 400, 'request_expired', actor.actor, snapshot(actor.assignment));
      if (!ministry && (request.ministryReview || orderFields.ministryReview===true || orderFields.ministryReview==='yes')) {
        if (!request.jurisdiction) return deny(session.attemptId,'roster_approved',400,'district_required',actor.actor);
        const moved = await ops.move(requestId,[request.state],{state:'ministry', ministryReview:true,eoApprovedBy:actor.actor,eoApprovedAt:now});
        if (!moved) return deny(session.attemptId,'roster_approved',409,'request_changed',actor.actor);
        await record({attemptId:session.attemptId,actor:actor.actor,event:'roster_eo_approved',outcome:'allowed',subject:request.subjectPersonId,...snapshot(actor.assignment),authorityReference:requestId});
        return {requestId,state:moved.state,assignmentId:undefined as string|undefined};
      }
      return grant(request, actor, orderFields, session.attemptId);
    },
    async reject(raw: string, requestId: string, correction?: string) {
      const ops = rosterOps();
      const { account, session } = await context(raw);
      const request = await ops.get(requestId);
      if (!request) return deny(session.attemptId, 'roster_rejected', 404, 'request_not_found', account.personId);
      const actor = await authorize(raw, request.state === 'proposed' ? 'roster.confirm' : 'staff.assignment.approve', { institution: request.institution, jurisdiction: request.jurisdiction, initiatorPersonId: request.proposedBy, amountMinor: 0 });
      if (request.state !== 'proposed' && !canDecideStaff(request, actor, request.state==='ministry')) return deny(session.attemptId,'roster_rejected',403,'independent_reviewer_required',actor.actor);
      if (correction!==undefined && (!correction.trim() || request.state!=='confirmed' && request.state!=='exception')) return deny(session.attemptId,'roster_returned',400,'invalid_request',actor.actor);
      if ([request.subjectPersonId,request.proposedBy,request.confirmedBy].includes(actor.actor))
        return deny(session.attemptId,'roster_rejected',403,'independent_reviewer_required',actor.actor);
      const moved = await ops.move(requestId, [request.state].filter(s => s === 'proposed' || s === 'confirmed' || s === 'exception' || s === 'ministry'), correction ? {state:'returned',returnedBy:actor.actor,correction:redactText(correction.trim())} : { state: 'rejected', rejectedBy: actor.actor });
      if (moved) await record({ attemptId: session.attemptId, actor: actor.actor, event: correction ? 'roster_returned' : 'roster_rejected', outcome: 'allowed', subject: request.subjectPersonId, ...snapshot(actor.assignment), authorityReference: requestId });
      return { requestId, state: (moved ?? await ops.get(requestId))?.state };
    },
    // Re-evaluate routing after approvers change (a replaced officer, a new instrument). Moves exception -> confirmed when someone can now decide.
    async reroute(raw: string, requestId: string) {
      const ops = rosterOps();
      const { account, session } = await context(raw);
      const request = await ops.get(requestId);
      if (!request) return deny(session.attemptId, 'roster_routed', 404, 'request_not_found', account.personId);
      const actor = await authorize(raw, 'roster.confirm', { institution: request.institution, jurisdiction: request.jurisdiction });
      if (request.state !== 'exception') return { requestId, state: request.state };
      const approvers = await resolveApprovers(request, [request.proposedBy, request.confirmedBy ?? '']);
      if (!approvers.length) return { requestId, state: 'exception' as const, exceptionOwner: request.exceptionOwner };
      const moved = await ops.move(requestId, ['exception'], { state: 'confirmed' });
      if (moved) await record({ attemptId: session.attemptId, actor: actor.actor, event: 'roster_routed', outcome: 'allowed', subject: request.subjectPersonId, ...snapshot(actor.assignment), authorityReference: requestId });
      return { requestId, state: (moved ?? request).state };
    },
    // A vendor sponsor withdraws a worker on its own contract (roster change). Temple administrators use revokeAssignment.
    async withdraw(raw: string, targetAccountId: string, assignmentId: string) {
      const { account, session, assignment } = await context(raw, seat => !!seat.contract && holding('roster.propose')(seat));
      const target = await store.account(targetAccountId);
      const held = target?.assignments.find(a => a.id === assignmentId && a.contract);
      if (!assignment?.contract || !grantedPermissions(assignment).includes('roster.propose') || !target || !held || held.contract!.vendor !== assignment.contract.vendor || held.institution !== assignment.institution) {
        return deny(session.attemptId, 'assignment_revoked', 403, 'not_your_roster', account.personId, assignment ? snapshot(assignment) : {});
      }
      const decided = await authorize(raw, 'roster.propose', { institution: held.institution, jurisdiction: held.jurisdiction });
      if (!store.revokeAssignment || !store.endSessions || !await store.revokeAssignment(target.id, held.id) || !await store.endSessions(target.id)) return deny(session.attemptId, 'assignment_revoked', 503, 'lifecycle_unavailable', account.personId);
      await record({ attemptId: session.attemptId, actor: decided.actor, event: 'assignment_revoked', outcome: 'allowed', reason: 'roster_change', subject: target.personId, ...snapshot(decided.assignment), assignmentId: held.id });
      return { revoked: true as const };
    },
  };
  // Staff and roster page. What each holder sees is scoped to the active assignment's temple and to what they may act on:
  //   staff.roster.read             every assignment at the temple and every roster request there
  //   roster.confirm / staff.assignment.approve / staff.invite / staff.assignment.propose  the requests they may act on, proposed or decided
  //   staff.session.end             station-bound (counter and gate) assignments only, for counter handover
  //   roster.propose (vendor side)  only workers on the sponsor's own contract and the requests it proposed
  // Contract roster references and duties are shown to roster readers and the owning vendor only. The read is evidenced.
  async function tillCashiers(raw: string) {
    const { account, assignment } = await context(raw, holding('staff.session.end'));
    const now = clock();
    if (!assignment || !store.staffAt || !roleDecision(assignment, 'staff.session.end',
      { institution: assignment.institution, jurisdiction: assignment.jurisdiction }, account.personId, now)) return null;
    const pairs = new Map<string, { station: string; person: string; name?: string }>();
    for (const a of await store.staffAt(assignment.institution)) {
      if (!a.enabled || a.personId === account.personId) continue;
      for (const x of openAssignments(a, now)) {
        if (x.institution !== assignment.institution || !x.station || !roleDecision(x, 'ticket.issue',
          { institution: x.institution, jurisdiction: assignment.jurisdiction, station: x.station }, a.personId, now)) continue;
        pairs.set(JSON.stringify([x.station, a.personId]), { station: x.station, person: a.personId, name: a.displayName || a.staffLogin });
      }
    }
    return [...pairs.values()].sort((a,b) => a.station.localeCompare(b.station) || a.person.localeCompare(b.person));
  }

  // The people room work can be sent to: the housekeeping crew (room.task.complete), and for repairs also the temple's maintenance staff.
  // Readable by the housekeeping supervisor and by the front desk, which sends cleaners and repairs from the booking page.
  async function housekeepingWorkers(raw: string, institution: string, o: { repair?: boolean } = {}) {
    const { account, assignment } = await context(raw, holding('room.task.assign', 'room.checkin'));
    const now = clock();
    const resource = assignment ? { institution, jurisdiction: assignment.jurisdiction, station: assignment.station } : null;
    if (!assignment || assignment.institution !== institution || !store.staffAt || !resource ||
      !['room.task.assign', 'room.checkin'].some(p => roleDecision(assignment, p, resource, account.personId, now))) return [];
    const workers = new Set<string>();
    for (const a of await store.staffAt(institution)) {
      if (!a.enabled) continue;
      if (openAssignments(a, now).some(x => x.institution === institution && (roleDecision(x, 'room.task.complete',
        { institution, jurisdiction: assignment.jurisdiction, station: x.station }, a.personId, now) ||
        (o.repair && ['maintenance-worker', 'maintenance-supervisor'].includes(x.role))))) workers.add(a.personId);
    }
    return [...workers].sort();
  }

  async function usersAndRoles(raw: string) {
    const { account, assignment, session } = await context(raw, seat => eoSeatOf(seat) ? holding('staff.assignment.propose')(seat) : holding('staff.roster.read')(seat));
    const now = clock();
    if (!assignment || assignmentWorkspace(assignment.role) !== 'temple' ||
        !roleDecision(assignment, assignment.role === 'executive-officer' && !assignment.eoFinal ? 'staff.assignment.propose' : 'staff.roster.read',
          { institution: assignment.institution, jurisdiction: assignment.jurisdiction }, account.personId, now)) {
      return deny(session.attemptId, 'roster_read', 403, 'permission_denied', account.personId);
    }
    if (!store.staffAt) return deny(session.attemptId, 'roster_read', 503, 'lifecycle_unavailable', account.personId);
    const institution = assignment.institution;
    // People added here who hold no role yet (waiting for their first approval) are listed too, with no roles.
    const accounts = await store.staffAt(institution);
    const fresh = store.recruitsAt ? (await store.recruitsAt(institution)).filter(a => !accounts.some(b => b.id === a.id)) : [];
    const photoAbout: Map<string, { at: Date; by: string }> = options.staffPhotos?.about
      ? await options.staffPhotos.about([...accounts, ...fresh].map(a => a.id)).catch(() => new Map()) : new Map();
    const photoOf = (id: string): { photoAt?: Date; photoBy?: string } => { const p = photoAbout.get(id); return p ? { photoAt: p.at, photoBy: p.by } : {}; };
    return [...accounts, ...fresh].flatMap(a => {
      const roles = a.assignments.filter(x => x.institution === institution).map(x => ({
        assignmentId: x.id, role: x.role, station: x.station, start: x.validFrom, end: x.validUntil, permissions: grantedPermissions(x),
        vendor: x.contract?.vendor, delegatedBy: x.delegation?.fromPersonId, ...(x.suspended ? { pausedReason: x.suspended.reason } : {}),
        status: !a.enabled ? 'Disabled' : a.suspended ? 'Suspended' : x.revoked ? 'Revoked' : x.suspended ? 'Paused' : x.validFrom > now ? 'Scheduled' :
          x.validUntil && x.validUntil <= now ? 'Expired' : x.contract && (!x.contract.rosterActive || x.contract.endsOn <= now) ? 'Inactive' : 'Active',
      }));
      return roles.length || fresh.includes(a) ? [{ accountId: a.id, person: a.personId, name: a.displayName || a.personId, login: a.staffLogin,
        self: a.id === account.id, enabled: a.enabled, ...(a.suspended ? { suspended: { at: a.suspended.at, reason: a.suspended.reason, removalRequested: !!a.suspended.removalRequested } } : {}), roles, ...(a.contact?.mobile ? { phone: a.contact.mobile } : {}), ...(a.contractor ? { contractor: a.contractor.firm } : {}),
        ...(a.addedAt ? { addedAt: a.addedAt } : {}), ...(a.enrollment ? { photo: true as boolean } : {}), ...photoOf(a.id) }] : [];
    }).sort((a,b) => a.name.localeCompare(b.name));
  }

  async function rosterView(raw: string) {
    const { account, session, assignment, seats } = await context(raw, holding('staff.roster.read', 'staff.invite', 'roster.propose', 'roster.confirm', 'staff.assignment.approve', 'staff.session.end', 'staff.offboard'));
    if (!assignment) return deny(session.attemptId, 'roster_read', 403, 'assignment_required', account.personId);
    const now = clock();
    // OM-1: what any of the person's seats here may do (each action is still authorized as its own seat).
    const can = (permission: string) => seats.some(seat => grantedPermissions(seat).includes(permission) && !!roleDecision(seat, permission,
      { institution: seat.institution, jurisdiction: seat.jurisdiction, ...(seat.station ? { station: seat.station } : {}) }, account.personId, now));
    const eoApproves = seats.some(seat => eoSeatOf(seat) && grantedPermissions(seat).includes('staff.assignment.approve'));
    const caps = {
      // A vendor sponsor's view only when that is all the person can propose with (a temple seat that invites staff wins, as in propose()).
      read: can('staff.roster.read'), propose: can('staff.invite') || can('roster.propose'), vendor: can('roster.propose') && !can('staff.invite'), confirm: can('roster.confirm'),
      approve: eoApproves, endSessions: can('staff.session.end'),
      // UR-2: the temple's EO may also take roles away (removals take effect at once, as for the access administrator).
      offboard: can('staff.offboard') || eoApproves,
    };
    if (!Object.values(caps).some(Boolean)) {
      return deny(session.attemptId, 'roster_read', 403, 'permission_denied', account.personId, { requestedInstitution: assignment.institution, ...snapshot(assignment) });
    }
    if (!store.requestsAt || !store.staffAt) return deny(session.attemptId, 'roster_read', 503, 'lifecycle_unavailable', account.personId);
    const vendor = assignment.contract?.vendor;
    const requests = (await store.requestsAt(assignment.institution)).filter(r =>
      caps.read || r.proposedBy === account.personId || [r.confirmedBy, r.approvedBy, r.rejectedBy].includes(account.personId)
      || (caps.confirm && ['proposed', 'exception'].includes(r.state)) || (caps.approve && ['confirmed', 'exception'].includes(r.state)))
      .filter(r => !caps.vendor || caps.read || r.proposedBy === account.personId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 100)
      .map(r => ({ id: r.id, state: r.state, subjectAccountId: r.subjectAccountId, subject: r.subjectPersonId, role: r.role, permissions: r.permissions, station: r.station,
        validUntil: r.validUntil, proposedBy: r.proposedBy, ministryReview:r.ministryReview,eoApprovedBy:r.eoApprovedBy,correction:r.correction,returnedBy:r.returnedBy,verificationSkipped:r.verificationSkipped, confirmedBy: r.confirmedBy, approvedBy: r.approvedBy, rejectedBy: r.rejectedBy, exceptionOwner: r.exceptionOwner,
        renews: r.renews, createdAt: r.createdAt, firstHire: r.firstHire, ...(r.contract && (caps.read || r.contract.vendor === vendor) ? { contract: r.contract } : {}) }));
    const staff = (await store.staffAt(assignment.institution)).filter(a => a.enabled).flatMap(a => a.assignments
      .filter(x => x.institution === assignment.institution && !x.revoked && x.validFrom <= now && (!x.validUntil || x.validUntil > now))
      .filter(x => caps.read || caps.offboard || (caps.endSessions && !!x.station) || (caps.vendor && x.contract?.vendor === vendor))
      .map(x => ({ accountId: a.id, person: a.personId, assignmentId: x.id, role: x.role, station: x.station, validUntil: x.validUntil, self: a.id === account.id,
        ...(x.delegation ? { delegatedBy: x.delegation.fromPersonId } : {}), ...(x.modules ? { modules: x.modules } : {}),
        ...(x.contract && (caps.read || x.contract.vendor === vendor) ? { contract: { vendor: x.contract.vendor, rosterRef: x.contract.rosterRef, endsOn: x.contract.endsOn } } : {}) })))
      .sort((a, b) => (a.station ?? '~').localeCompare(b.station ?? '~') || a.person.localeCompare(b.person) || a.role.localeCompare(b.role));
    const recruits = (caps.propose || caps.approve) && !caps.vendor && store.recruitsAt ? (await store.recruitsAt(assignment.institution)).filter(a => a.enabled && a.id !== account.id).map(a => ({
      accountId: a.id, person: a.personId, name: a.displayName ?? a.personId, ...(a.contact?.mobile ? { phone: a.contact.mobile } : {}), contractor: a.contractor, addedBy: a.addedBy, addedAt: a.addedAt, enrolled: !!a.enrollment,
      roles: a.assignments.filter(x => x.institution === assignment.institution && !x.revoked && (!x.validUntil || x.validUntil > now)).map(x => x.role) }))
      .sort((a, b) => a.name.localeCompare(b.name)) : [];
    const canAdd = can('staff.account.create') && !!store.createAccount;
    // The delegable powers are the EO seat's (delegate() acts as that seat).
    const own = grantedPermissions(seats.find(seat => eoSeatOf(seat)) ?? assignment);
    await record({ attemptId: session.attemptId, actor: account.personId, event: 'roster_read', outcome: 'allowed', ...snapshot(assignment), requestedInstitution: assignment.institution });
    return { institution: assignment.institution, caps: { ...caps, add: canAdd, photos: canAdd && !!options.staffPhotos && !!store.replaceEnrollment }, recruits, requests: requests.map(r => ({ ...r, firstHire: !!(r as { firstHire?: boolean }).firstHire })), staff, delegable: own.filter((p: string) => !handoverExcluded.has(p)), maxDelegationDays: options.maxDelegationDays,
      // Module approvers (src/module-approvers.ts): the EO's decision powers this EO may hand over (current, delegable instruments).
      handover: assignment.role === 'executive-officer' && !assignment.delegation ? own.filter((p: string) => isAuthorityPermission(p) && !handoverExcluded.has(p) &&
        !!assignment.authority?.some(g => g.permission === p && g.delegable === true && g.validFrom <= now && g.validUntil > now)) : [],
      self: { ...(assignment.eoFinal ? {eoFinal:true} : {}), ...(assignment.singleLine ? {singleLine:true} : {}), accountId: account.id, person: account.personId, assignmentId: assignment.id, delegated: !!assignment.delegation, validUntil: assignment.validUntil } };
  }
  // Add a staff member. The temple's executive officer or access administrator adds a person to their own temple; a Ministry registry
  // operator adds the person it will nominate as a new temple's first executive officer (the caller checks that temple is in scope).
  // The account starts with no role, so it opens nothing until a role is proposed and approved. setPassword stores the first-factor
  // credential; when it fails the account is disabled again so no half-made person can sign in.
  async function addStaffMember(raw: string, input: { name: string; login: string; contractor?: { firm: string; duties: string[] }; temple?: string; enrollment?: string; mobile?: string; email?: string },
      setPassword: (accountId: string, login: string) => Promise<boolean>, initial?:Omit<Proposal,'subjectAccountId'>) {
    const { account, session, assignment } = await context(raw, holding('staff.account.create', 'registry.propose'));
    const refuse = (status: number, reason: string, field?: string) => deny(session.attemptId, 'staff_account_added', status, reason, account.personId,
      assignment ? snapshot(assignment) : {}).catch(error => { if (field) Object.assign(error, { field }); throw error; });
    if (!assignment) return refuse(403, 'assignment_required');
    const now = clock();
    const ministry = !!input.temple;
    const allowed = ministry ? grantedPermissions(assignment).includes('registry.propose')
      : !!roleDecision(assignment, 'staff.account.create', { institution: assignment.institution, jurisdiction: assignment.jurisdiction }, account.personId, now);
    if (!allowed || (ministry && input.contractor)) return refuse(403, 'permission_denied');
    if (!store.createAccount) return refuse(503, 'lifecycle_unavailable');
    const name = input.name.trim().replace(/\s+/g, ' '), login = input.login.trim().toLowerCase();
    if (name.length < 3 || name.length > 80) return refuse(400, 'invalid_name', 'name');
    if (!/^[a-z0-9][a-z0-9._-]{2,59}$/.test(login)) return refuse(400, 'invalid_login', 'login');
    const contractor = input.contractor && { firm: redactText(input.contractor.firm.trim()), duties: input.contractor.duties.map(d => d.trim()).filter(Boolean).slice(0, 5) };
    if (contractor && (contractor.firm.length < 2 || !contractor.duties.length)) return refuse(400, 'invalid_contractor', 'contractor.firm');
    const institution = input.temple ?? assignment.institution;
    const enrollment = input.enrollment?.trim() || null;
    if (enrollment && !/^[a-zA-Z0-9_-]{6,120}$/.test(enrollment)) return refuse(400, 'invalid_enrollment', 'enrollment');
    // Optional work mobile (helper tweak: shown to colleagues on the people cards so they can call). Indian mobile, 10 digits.
    const mobile = input.mobile?.replace(/[\s-]/g, '').replace(/^\+91/, '') || '';
    if (mobile && !/^[6-9][0-9]{9}$/.test(mobile)) return refuse(400, 'invalid_mobile', 'mobile');
    // Optional work e-mail (shown to the person's own temple and the Ministry only through the contact line). One address, plain form check.
    const email = input.email?.trim().toLowerCase() || '';
    if (email && !/^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/.test(email)) return refuse(400, 'invalid_email', 'email');
    const added: Account = { id: login, personId: login, staffLogin: login, displayName: name, enabled: true, enrollment, assignments: [],
      homeInstitution: institution, ...(contractor ? { contractor } : {}), ...(mobile || email ? { contact: { ...(mobile ? { mobile } : {}), ...(email ? { email } : {}) } } : {}), addedBy: account.personId, addedAt: now,
      // Isolated development only: people added there can use the development test login (no camera over plain HTTP). Never elsewhere.
      ...(development ? { synthetic: true } : {}) };
    const create = store.createAccount;
    const save = async () => {
    if (!await create.call(store,added)) return refuse(409, 'login_taken', 'login');
    // The caller checked the login is free; a race here leaves a role-less account that cannot sign in, and the officer is told.
    if (!await setPassword(added.id, login)) return refuse(409, 'login_taken', 'login');
    await record({ attemptId: session.attemptId, actor: account.personId, event: 'staff_account_added', outcome: 'allowed', subject: login,
      ...snapshot(assignment), requestedInstitution: institution, ...(contractor ? { reason: 'contractor' } : {}) });
    };
    const person = { accountId: added.id, person: login, name, institution };
    if (initial) {
      if (ministry) return refuse(403,'independent_proposer_required');
      const result = await propose(raw,{...initial,subjectAccountId:added.id,key:newId().replace(/[^a-zA-Z0-9_-]/g,'-').padStart(8,'0')},{target:added,save});
      return {...person,...result};
    }
    await save();
    return person;
  }

  // Photo enrollment reference for a person added at this temple: the opaque reference the photo enrollment desk issues after it
  // captures the reference photos (MyPrayer never holds the photos). Set once; a wrong reference needs the access administrator offline.
  async function recordEnrollment(raw: string, accountId: string, enrollment: string) {
    const { account, session, assignment } = await context(raw, holding('staff.account.create', 'photo.enroll'));
    const refuse = (status: number, reason: string) => deny(session.attemptId, 'photo_enrollment_recorded', status, reason, account.personId, assignment ? snapshot(assignment) : {});
    if (!assignment) return refuse(403, 'assignment_required');
    const now = clock(), place = { institution: assignment.institution, jurisdiction: assignment.jurisdiction };
    if (!roleDecision(assignment, 'staff.account.create', place, account.personId, now) && !roleDecision(assignment, 'photo.enroll', place, account.personId, now)) return refuse(403, 'permission_denied');
    if (!/^[a-zA-Z0-9_-]{6,120}$/.test(enrollment)) return refuse(400, 'invalid_enrollment');
    const target = await store.account(accountId);
    if (!target || target.homeInstitution !== assignment.institution || target.id === account.id) return refuse(403, 'invalid_subject');
    if (!store.setEnrollment) return refuse(503, 'lifecycle_unavailable');
    if (target.enrollment || !await store.setEnrollment(target.id, enrollment)) return refuse(409, 'enrollment_already_recorded');
    await record({ attemptId: session.attemptId, actor: account.personId, event: 'photo_enrollment_recorded', outcome: 'allowed', subject: target.personId, ...snapshot(assignment) });
    return { accountId: target.id, enrolled: true };
  }

  // PH-1 (Shashi 2026-12-19): the Staff administrator (anyone with staff.account.create, the EO included) uploads a person's photo, or
  // replaces it with a reason. The photo is kept by the temple and used only for the cashier face check; replacing it ends the old one
  // at once (sessions bound to the old photo must sign in again). Never your own photo.
  async function uploadStaffPhoto(raw: string, accountId: string, jpeg: Buffer, reasonText = '') {
    const { account, session, assignment } = await context(raw, holding('staff.account.create', 'photo.enroll'));
    const refuse = (status: number, reason: string) => deny(session.attemptId, 'photo_enrollment_uploaded', status, reason, account.personId, assignment ? snapshot(assignment) : {});
    if (!assignment) return refuse(403, 'assignment_required');
    const now = clock(), place = { institution: assignment.institution, jurisdiction: assignment.jurisdiction };
    if (!roleDecision(assignment, 'staff.account.create', place, account.personId, now) && !roleDecision(assignment, 'photo.enroll', place, account.personId, now)) return refuse(403, 'permission_denied');
    const photos = options.staffPhotos;
    if (!photos || !store.setEnrollment || !store.replaceEnrollment) return refuse(503, 'photo_upload_unavailable');
    if (jpeg.length < 2048 || jpeg.length > 2 * 1024 * 1024 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) return refuse(400, 'invalid_photo');
    const target = await store.account(accountId);
    if (!target || target.homeInstitution !== assignment.institution) return refuse(403, 'invalid_subject');
    if (target.id === account.id) return refuse(403, 'own_photo');
    const reason = redactText(reasonText.trim().replace(/\s+/g, ' '));
    const replacing = !!target.enrollment;
    if (replacing && (reason.length < 3 || reason.length > 250)) return refuse(400, 'reason_required');
    const face = photos.check ? await photos.check(jpeg).catch(() => 'unreadable' as const) : 'ok';
    if (face !== 'ok') return refuse(400, 'photo_' + face);
    const enrollment = 'up-' + randomBytes(16).toString('hex');
    await photos.save(enrollment, jpeg, { accountId: target.id, by: account.personId, at: now, ...(replacing ? { reason } : {}) });
    const saved = replacing ? await store.replaceEnrollment(target.id, enrollment) : await store.setEnrollment(target.id, enrollment);
    if (!saved) return refuse(409, 'photo_changed_meanwhile');
    await record({ attemptId: session.attemptId, actor: account.personId, event: replacing ? 'photo_enrollment_replaced' : 'photo_enrollment_uploaded', outcome: 'allowed',
      subject: target.personId, ...(replacing ? { reason } : {}), ...snapshot(assignment) });
    return { accountId: target.id, enrolled: true, replaced: replacing };
  }

  // Rule SA-1 queue for a district Deputy Commissioner: first hires at temples in the active assignment's district.
  async function firstHireView(raw: string) {
    const { account, session, assignment } = await context(raw, seat => seat.role === 'deputy-commissioner' && !seat.delegation);
    const now = clock();
    if (!assignment?.jurisdiction || assignment.role !== 'deputy-commissioner' || assignment.delegation || !grantedPermissions(assignment).includes('staff.assignment.approve') ||
        !assignment.authority?.some(g => g.permission === 'staff.assignment.approve' && g.jurisdictions?.includes(assignment.jurisdiction!) && g.validFrom <= now && g.validUntil > now))
      return deny(session.attemptId, 'first_hires_read', 403, 'permission_denied', account.personId);
    if (!store.firstHires) return deny(session.attemptId, 'first_hires_read', 503, 'lifecycle_unavailable', account.personId);
    const requests = (await store.firstHires(assignment.jurisdiction)).filter(r=>r.jurisdiction===assignment.jurisdiction && r.ministryReview && r.eoApprovedBy).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 200);
    const people = new Map<string, Account | null>();
    for (const r of requests) if (!people.has(r.subjectAccountId)) people.set(r.subjectAccountId, await store.account(r.subjectAccountId));
    await record({ attemptId: session.attemptId, actor: account.personId, event: 'first_hires_read', outcome: 'allowed', ...snapshot(assignment) });
    return { jurisdiction: assignment.jurisdiction, me: account.personId, requests: requests.map(r => ({ id: r.id, institution: r.institution, state: r.state, subject: r.subjectPersonId,
      eoApprovedBy:r.eoApprovedBy, confirmedBy:r.confirmedBy, name: people.get(r.subjectAccountId)?.displayName ?? r.subjectPersonId, contractor: people.get(r.subjectAccountId)?.contractor, role: r.role, permissions: r.permissions,
      station: r.station, validUntil: r.validUntil, proposedBy: r.proposedBy, approvedBy: r.approvedBy, rejectedBy: r.rejectedBy, createdAt: r.createdAt })) };
  }

  // Number of current assignments per role at the active assignment's temple (module readiness: is anyone in the working roles yet).
  // Counts only, no people; null where the roster store is not available.
  async function roleCounts(raw: string): Promise<Record<string, number> | null> {
    const { assignment } = await context(raw);
    if (!assignment || !store.staffAt) return null;
    const now = clock(), out: Record<string, number> = {};
    for (const a of (await store.staffAt(assignment.institution)).filter(x => x.enabled)) {
      for (const x of a.assignments) if (x.institution === assignment.institution && !x.revoked && x.validFrom <= now && (!x.validUntil || x.validUntil > now)) out[x.role] = (out[x.role] ?? 0) + 1;
    }
    return out;
  }
  const maxDelegationDays = options.maxDelegationDays;
  const endReasons = ['counter_handover', 'staff_transfer', 'offboarding', 'suspension', 'role_change'] as const;

  // Who may act on another person's sign-in (see resetPassword). Returns the checked target and the acting context, or refuses (audited under `event`).
  async function authoriseOver(raw: string, targetAccountId: string, reason: string, event: string, allowSuspended = false) {
    const { account, session, assignment, seats } = await context(raw);
    const refuse = (status: number, why: string) => deny(session.attemptId, event, status, why, account.personId, assignment ? snapshot(assignment) : {});
    if (!assignment) return refuse(403, 'assignment_required');
    const note = reason.trim().replace(/\s+/g, ' ');
    if (note.length < 5 || note.length > 200) return refuse(400, 'reason_required');
    const target = await store.account(targetAccountId);
    if (!target || !target.enabled || (target.suspended && !allowSuspended)) return refuse(403, 'invalid_subject');
    if (target.id === account.id || target.personId === account.personId) return refuse(403, 'own_password_use_change');
    const now = clock();
    const held = openAssignments(target, now);
    const institution = target.homeInstitution ?? held.find(a => assignmentWorkspace(a.role) === 'temple')?.institution;
    if (held.some(a => a.role === 'deputy-commissioner')) return refuse(403, 'recovery_code_required');
    const actorSeats = seats;
    // Identity-level actions on a person who works at more than one temple belong to the District Commissioner who covers every district the
    // person works in. One temple's EO or administrator can end or suspend a single role there (suspendSeat, revokeAssignment) but not the account.
    const placesHeld = new Set(held.filter(a => assignmentWorkspace(a.role) === 'temple').map(a => a.institution));
    if (placesHeld.size > 1) {
      const districts = new Set(held.filter(a => assignmentWorkspace(a.role) === 'temple').map(a => a.jurisdiction));
      const covered = (j?: string) => actorSeats.some(a => a.role === 'deputy-commissioner' && !!a.jurisdiction && a.jurisdiction === j);
      if (![...districts].every(covered)) return refuse(403, [...districts].some(covered) ? 'cross_district_decision_required' : 'identity_authority_required');
      return { account, session, assignment, target, institution: assignment.institution, note };
    }
    if (held.some(a => eoSeatOf(a))) {
      const templeJurisdiction = held.find(a => eoSeatOf(a))?.jurisdiction;
      if (!actorSeats.some(a => a.role === 'deputy-commissioner' && !!a.jurisdiction && a.jurisdiction === templeJurisdiction)) return refuse(403, 'permission_denied');
    } else {
      if (!institution || (target.homeInstitution !== institution && !held.some(a => a.institution === institution))) return refuse(403, 'invalid_subject');
      const administrator = held.some(a => /-administrator$/.test(a.role) || a.role === 'appointed-administrator');
      if (administrator) { if (!actorSeats.some(a => eoSeatOf(a) && a.institution === institution)) return refuse(403, 'permission_denied'); }
      else await authorize(raw, 'staff.account.create', { institution, jurisdiction: assignment.jurisdiction });
    }
    return { account, session, assignment, target, institution, note };
  }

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
      const actor = await authorize(raw, 'staff.session.end', { institution: request.institution, jurisdiction: target.assignments.find(a => a.institution === request.institution && a.jurisdiction)?.jurisdiction, station: request.station });
      if (!store.endSessions) return deny(session.attemptId, 'sessions_ended', 503, 'lifecycle_unavailable', account.personId);
      if (!await store.endSessions(target.id)) return deny(session.attemptId, 'sessions_ended', 503, 'lifecycle_unavailable', account.personId);
      await record({ attemptId: session.attemptId, actor: actor.actor, event: 'sessions_ended', outcome: 'allowed', reason: request.reason, subject: target.personId, ...snapshot(actor.assignment), ...(request.station ? { station: request.station } : {}) });
      return { ended: true as const };
    },
    // IA-G3/G6 (ChatGPT Phase 2 scope): who may act on another person's sign-in (hand over a new temporary password, suspend, reinstate).
    // A worker: the temple's access administrator or the EO. An administrator (any of their roles): the EO. The EO: the District Commissioner of
    // the temple's district. The District Commissioner: nobody here; they recover with their own single-use recovery codes, never through another
    // person or a bypass. Nobody acts on themselves this way (they change their own password).
    async resetPassword(raw: string, targetAccountId: string, reason: string, apply: (target: Account) => Promise<string | null>) {
      const { target, institution, note, account, session, assignment } = await authoriseOver(raw, targetAccountId, reason, 'password_reset');
      if (!store.endSessions) return deny(session.attemptId, 'password_reset', 503, 'lifecycle_unavailable', account.personId);
      const refusal = await apply(target);
      if (refusal) return deny(session.attemptId, 'password_reset', 400, refusal, account.personId, snapshot(assignment));
      await store.endSessions(target.id);
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'password_reset', outcome: 'allowed', reason: note, subject: target.personId, ...snapshot(assignment), ...(institution ? { requestedInstitution: institution } : {}) });
      return { reset: true as const, expiresInHours: 24 };
    },
    // IA-G6: urgent suspension. Immediate and reversible; the person is signed out everywhere and cannot sign in. Roles, work and history stay.
    // `requestRemoval` leaves a note for the EO, who alone decides permanent removal.
    async suspend(raw: string, targetAccountId: string, reason: string, requestRemoval = false) {
      const { target, institution, note, account, session, assignment } = await authoriseOver(raw, targetAccountId, reason, 'account_suspended');
      if (!store.setSuspension || !store.endSessions) return deny(session.attemptId, 'account_suspended', 503, 'lifecycle_unavailable', account.personId);
      if (target.suspended) return deny(session.attemptId, 'account_suspended', 409, 'already_suspended', account.personId, snapshot(assignment));
      if (!await store.setSuspension(target.id, { at: clock(), by: account.personId, reason: note, ...(requestRemoval ? { removalRequested: true } : {}) })) return deny(session.attemptId, 'account_suspended', 503, 'lifecycle_unavailable', account.personId);
      await store.endSessions(target.id);
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'account_suspended', outcome: 'allowed', reason: note, subject: target.personId, ...snapshot(assignment), ...(institution ? { requestedInstitution: institution } : {}) });
      return { suspended: true as const };
    },
    // One seat only (ChatGPT Phase 2 round 3): the officer of the seat's own temple suspends or reinstates a single role. The person's other
    // roles, their other temples and the account stay as they are, so nobody is signed out. Chain as for removal: worker seat by the temple's
    // EO or staff administrator, administrator seat by the EO, EO seat by the District Commissioner of that temple's district.
    async suspendSeat(raw: string, targetAccountId: string, assignmentId: string, reason: string, reinstating = false) {
      const event = reinstating ? 'assignment_reinstated' : 'assignment_suspended';
      const { account, session, assignment, seats } = await context(raw);
      const refuse = (status: number, why: string) => deny(session.attemptId, event, status, why, account.personId, assignment ? snapshot(assignment) : {});
      if (!assignment) return refuse(403, 'assignment_required');
      const note = reason.trim().replace(/\s+/g, ' ');
      if (note.length < 5 || note.length > 200) return refuse(400, 'reason_required');
      const target = await store.account(targetAccountId);
      const held = target?.assignments.find(a => a.id === assignmentId && !a.revoked && !a.delegation);
      if (!target || !target.enabled || !held) return refuse(403, 'invalid_subject');
      if (target.personId === account.personId) return refuse(403, 'own_password_use_change');
      if (held.role === 'deputy-commissioner') return refuse(403, 'permission_denied');
      // Only the seats of the temple being worked in count: an officer of two temples acts for the one selected, never for the other.
      const actorSeats = seats;
      const eoHere = actorSeats.some(a => eoSeatOf(a) && a.institution === held.institution);
      if (eoSeatOf(held)) { if (!actorSeats.some(a => a.role === 'deputy-commissioner' && !!a.jurisdiction && a.jurisdiction === held.jurisdiction)) return refuse(403, 'permission_denied'); }
      else if (/-administrator$/.test(held.role) || held.role === 'appointed-administrator') { if (!eoHere) return refuse(403, 'permission_denied'); }
      else if (!eoHere) await authorize(raw, 'staff.account.create', { institution: held.institution, jurisdiction: held.jurisdiction });
      if (!store.setSeatSuspension) return refuse(503, 'lifecycle_unavailable');
      if (reinstating ? !held.suspended : !!held.suspended) return refuse(409, reinstating ? 'not_suspended' : 'already_suspended');
      if (!await store.setSeatSuspension(target.id, held.id, reinstating ? null : { at: clock(), by: account.personId, reason: note })) return refuse(503, 'lifecycle_unavailable');
      await record({ attemptId: session.attemptId, actor: account.personId, event, outcome: 'allowed', reason: note, subject: target.personId, ...snapshot(assignment), assignmentId: held.id, requestedInstitution: held.institution });
      return reinstating ? { reinstated: true as const } : { suspended: true as const };
    },
    // Looks up an existing person by sign-in name so another temple's officer can ask for a role for them. Reveals the name only.
    // ---- Transfers between temples (ChatGPT, Phase 2 round 3): offer (the origin's release), accept or reject (the destination), one reference. ----
    // The Executive Officer of the temple the person leaves offers: that is the release, effective on the date given. The Executive Officer of the temple
    // the person joins accepts from that date, and only then do the new seats start and the old ones end, together. Nobody decides their own transfer.
    async transferOffer(raw: string, request: { accountId: string; toInstitution: string; toName?: string; fromName?: string; roles: string[]; effectiveDate: string; reason: string }) {
      const { account, session, assignment } = await context(raw, seat => eoSeatOf(seat) && holding('staff.assignment.approve')(seat));
      const refuse = (status: number, why: string) => deny(session.attemptId, 'transfer_offered', status, why, account.personId, assignment ? snapshot(assignment) : {});
      if (!assignment || !isEoDecider(assignment)) return refuse(403, 'permission_denied');
      if (!store.transfers || !store.revokeAssignment) return refuse(503, 'lifecycle_unavailable');
      const now = clock();
      const target = await store.account(request.accountId);
      const reason = (request.reason ?? '').trim().replace(/\s+/g, ' ');
      const roles = [...new Set(request.roles)];
      if (reason.length < 5 || reason.length > 200) return refuse(400, 'reason_required');
      if (!roles.length || roles.length > 10 || !roles.every(r => assignableRoles().includes(r) && !isMinistryRole(r) && r !== 'executive-officer' && !roleTemplate(r).some(needsStation) && !needsWorkOrder(r) && !roleTemplate(r).some(needsCase))) return refuse(400, 'invalid_request');
      const day = istDay(now), last = istDay(new Date(now.getTime() + 60 * 86400000));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(request.effectiveDate) || request.effectiveDate < day || request.effectiveDate > last) return refuse(400, 'invalid_effective_date');
      if (!target?.enabled || target.suspended || target.personId === account.personId) return refuse(403, 'invalid_subject');
      if (request.toInstitution === assignment.institution) return refuse(400, 'same_temple');
      const seats = openAssignments(target, now).filter(a => !a.delegation && a.institution === assignment.institution && !isMinistryRole(a.role));
      if (!seats.length) return refuse(404, 'no_seat_here');
      if (await store.transfers.open(target.id)) return refuse(409, 'transfer_already_open');
      const t: Transfer = { id: 'TR-' + newId().replace(/-/g, '').slice(0, 8).toUpperCase(), accountId: target.id, person: target.displayName ?? target.personId, fromInstitution: assignment.institution, ...(request.fromName ? { fromName: request.fromName } : {}),
        fromSeatIds: seats.map(a => a.id), toInstitution: request.toInstitution, ...(request.toName ? { toName: request.toName } : {}), roles, effectiveDate: request.effectiveDate, state: 'offered', reason: redactText(reason), offeredBy: account.personId, offeredAt: now };
      if (!await store.transfers.insert(t)) return refuse(503, 'lifecycle_unavailable');
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'transfer_offered', outcome: 'allowed', reason: t.reason, subject: target.personId, authorityReference: t.id, ...snapshot(assignment), requestedInstitution: t.toInstitution });
      return t;
    },
    async transferWithdraw(raw: string, id: string) {
      const { account, session, assignment } = await context(raw, seat => eoSeatOf(seat) && holding('staff.assignment.approve')(seat));
      const t = store.transfers ? await store.transfers.get(id) : null;
      if (!assignment || !isEoDecider(assignment) || !t || t.fromInstitution !== assignment.institution) return deny(session.attemptId, 'transfer_withdrawn', 404, 'not_found', account.personId);
      const moved = await store.transfers!.move(id, ['offered'], { state: 'withdrawn', decidedBy: account.personId, decidedAt: clock() });
      if (!moved) return deny(session.attemptId, 'transfer_withdrawn', 409, 'transfer_changed', account.personId, snapshot(assignment));
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'transfer_withdrawn', outcome: 'allowed', subject: t.accountId, authorityReference: id, ...snapshot(assignment) });
      return moved;
    },
    // The destination's decision. Rejecting ends it. Accepting is allowed from the effective date and moves the record to `accepting`; the caller then grants
    // the roles here and calls transferFinish, which ends the old seats. If granting fails the caller calls transferRevert and nothing has moved.
    async transferDecide(raw: string, id: string, accept: boolean, note: string) {
      const { account, session, assignment } = await context(raw, seat => eoSeatOf(seat) && holding('staff.assignment.approve')(seat));
      const refuse = (status: number, why: string) => deny(session.attemptId, 'transfer_decided', status, why, account.personId, assignment ? snapshot(assignment) : {});
      const t = store.transfers ? await store.transfers.get(id) : null;
      if (!assignment || !isEoDecider(assignment) || !t || t.toInstitution !== assignment.institution) return refuse(404, 'not_found');
      const target = await store.account(t.accountId);
      if (!target || target.personId === account.personId) return refuse(403, 'invalid_subject');
      if (t.state !== 'offered') return refuse(409, 'transfer_changed');
      const text = (note ?? '').trim().replace(/\s+/g, ' ');
      if (!accept) {
        if (text.length < 5 || text.length > 200) return refuse(400, 'reason_required');
        const moved = await store.transfers!.move(id, ['offered'], { state: 'rejected', decidedBy: account.personId, decidedAt: clock(), decisionNote: redactText(text) });
        if (!moved) return refuse(409, 'transfer_changed');
        await record({ attemptId: session.attemptId, actor: account.personId, event: 'transfer_rejected', outcome: 'allowed', reason: redactText(text), subject: target.personId, authorityReference: id, ...snapshot(assignment) });
        return moved;
      }
      if (istDay(clock()) < t.effectiveDate) return refuse(409, 'not_yet_effective');
      const moved = await store.transfers!.move(id, ['offered'], { state: 'accepting', decidedBy: account.personId, decidedAt: clock() });
      return moved ?? refuse(409, 'transfer_changed');
    },
    async transferRevert(raw: string, id: string) {
      const { assignment } = await context(raw, seat => eoSeatOf(seat) && holding('staff.assignment.approve')(seat));
      const t = store.transfers ? await store.transfers.get(id) : null;
      if (!assignment || !isEoDecider(assignment) || !t || t.toInstitution !== assignment.institution) return false;
      return !!await store.transfers!.move(id, ['accepting'], { state: 'offered' });
    },
    async transferFinish(raw: string, id: string, grantedSeatIds: string[]) {
      const { account, session, assignment } = await context(raw, seat => eoSeatOf(seat) && holding('staff.assignment.approve')(seat));
      const t = store.transfers ? await store.transfers.get(id) : null;
      if (!assignment || !isEoDecider(assignment) || !t || t.toInstitution !== assignment.institution || t.state !== 'accepting') return deny(session.attemptId, 'transfer_completed', 409, 'transfer_changed', account.personId);
      for (const seat of t.fromSeatIds) await this.endAssignmentByDecision(t.accountId, seat, account.personId, 'transfer ' + id, false);
      const done = await store.transfers!.move(id, ['accepting'], { state: 'completed', grantedSeatIds });
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'transfer_completed', outcome: 'allowed', subject: t.accountId, authorityReference: id, ...snapshot(assignment), requestedInstitution: t.fromInstitution });
      return done;
    },
    async transfersHere(raw: string) {
      const { assignment } = await context(raw, seat => eoSeatOf(seat) && holding('staff.assignment.approve')(seat));
      if (!assignment || !isEoDecider(assignment) || !store.transfers) return { institution: assignment?.institution ?? '', items: [] as Transfer[] };
      return { institution: assignment.institution, items: await store.transfers.at(assignment.institution) };
    },
    async findPersonToBring(raw: string, login: string) {
      const { account, session, assignment } = await context(raw, holding('staff.assignment.propose', 'staff.assignment.approve', 'staff.account.create'));
      const refuse = (status: number, why: string) => deny(session.attemptId, 'person_lookup', status, why, account.personId, assignment ? snapshot(assignment) : {});
      if (!assignment || !['staff.assignment.propose', 'staff.assignment.approve', 'staff.account.create'].some(p => roleDecision(assignment, p, { institution: assignment.institution, jurisdiction: assignment.jurisdiction }, account.personId, clock()))) return refuse(403, 'permission_denied');
      const target = login.trim() ? await store.account(login.trim()) : null;
      if (!target || !target.enabled || target.suspended || target.personId === account.personId || target.contractor) return refuse(403, 'invalid_subject');
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'person_lookup', outcome: 'allowed', subject: target.personId, ...snapshot(assignment) });
      return { accountId: target.id, name: target.displayName ?? target.personId };
    },
    async reinstate(raw: string, targetAccountId: string, reason: string) {
      const { target, institution, note, account, session, assignment } = await authoriseOver(raw, targetAccountId, reason, 'account_reinstated', true);
      if (!store.setSuspension) return deny(session.attemptId, 'account_reinstated', 503, 'lifecycle_unavailable', account.personId);
      if (!target.suspended) return deny(session.attemptId, 'account_reinstated', 409, 'not_suspended', account.personId, snapshot(assignment));
      if (!await store.setSuspension(target.id, null)) return deny(session.attemptId, 'account_reinstated', 503, 'lifecycle_unavailable', account.personId);
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'account_reinstated', outcome: 'allowed', reason: note, subject: target.personId, ...snapshot(assignment), ...(institution ? { requestedInstitution: institution } : {}) });
      return { reinstated: true as const };
    },
    // MA-1 (Shashi 2026-12-18): the e-ticket administrator puts a worker on a counter (or a gate). The worker's current counter or gate
    // assignment (cashier or gate verifier) at the same temple moves to the new station: the old grant ends, an identical one with the new
    // station starts. No second approval: the worker's role was already approved when they were hired; only the place changes.
    // MA-1 (src/module-administrators.ts): the e-ticket administrator puts a worker (cashier or gate verifier of the same temple) on a counter.
    // The worker's assignment moves to the new station; nothing else about it changes.
    async counterWorkers(raw: string) {
      const { assignment } = await context(raw);
      if (!assignment || !store.staffAt) return [];
      await authorize(raw, 'counter.manage', { institution: assignment.institution, jurisdiction: assignment.jurisdiction });
      const now = clock();
      return (await store.staffAt(assignment.institution)).filter(p => p.enabled && !p.developmentTester).flatMap(p => openAssignments(p, now)
        .filter(x => !x.delegation && x.institution === assignment.institution && (x.role === 'cashier' || x.role === 'gate-verifier'))
        .map(x => ({ personId: p.personId, name: p.displayName ?? p.personId, role: x.role, station: x.station ?? null })));
    },
    async assignCounter(raw: string, request: { person: string; station: string }) {
      const { account, session, assignment } = await context(raw);
      const refuse = (status: number, reason: string) => deny(session.attemptId, 'counter_assigned', status, reason, account.personId, assignment ? snapshot(assignment) : {});
      if (!assignment) return refuse(403, 'assignment_required');
      const station = typeof request.station === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(request.station) ? request.station : '';
      if (!station) return refuse(400, 'invalid_station');
      const actor = await authorize(raw, 'counter.manage', { institution: assignment.institution, jurisdiction: assignment.jurisdiction });
      const target = store.staffAt ? (await store.staffAt(assignment.institution)).find(p => p.personId === request.person) : undefined;
      const now = clock();
      const held = target ? openAssignments(target, now).find(x => !x.delegation && x.institution === assignment.institution && (x.role === 'cashier' || x.role === 'gate-verifier')) : undefined;
      if (!target?.enabled || !held) return refuse(403, 'worker_not_in_scope');
      if (held.station === station) return { assignmentId: held.id, unchanged: true as const };
      if (!store.addAssignment || !store.revokeAssignment) return refuse(503, 'lifecycle_unavailable');
      const { id: _id, validFrom: _f, revoked: _r, expiryRecorded: _e, ...rest } = held;
      const moved: Assignment = { ...rest, id: 'counter:' + newId(), station, validFrom: now };
      if (!await store.addAssignment(target.id, moved)) return refuse(503, 'lifecycle_unavailable');
      if (!await store.revokeAssignment(target.id, held.id)) return refuse(503, 'lifecycle_unavailable');
      await record({ attemptId: session.attemptId, actor: actor.actor, event: 'counter_assigned', outcome: 'allowed', subject: target.personId, ...snapshot(moved), reason: 'from:' + (held.station ?? 'none') });
      return { assignmentId: moved.id, unchanged: false as const };
    },
    // CR-1b (Shashi 2026-12-19): removing a counter takes its workers off it. Each cashier or gate worker stationed there keeps their role
    // (an identical assignment with no counter starts, the counter one ends) and is signed out so the change takes effect at once.
    // Only as part of Remove counter (same permission, device.manage), after it refused while a sale waits or the day's cash is not handed over.
    async releaseCounter(raw: string, request: { station: string }) {
      const { account, session, assignment } = await context(raw);
      const refuse = (status: number, reason: string) => deny(session.attemptId, 'counter_assigned', status, reason, account.personId, assignment ? snapshot(assignment) : {});
      if (!assignment) return refuse(403, 'assignment_required');
      const station = typeof request.station === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(request.station) ? request.station : '';
      if (!station) return refuse(400, 'invalid_station');
      const actor = await authorize(raw, 'device.manage', { institution: assignment.institution, jurisdiction: assignment.jurisdiction });
      if (!store.staffAt || !store.addAssignment || !store.revokeAssignment || !store.endSessions) return refuse(503, 'lifecycle_unavailable');
      const now = clock();
      const released: string[] = [];
      for (const target of await store.staffAt(assignment.institution)) {
        for (const held of openAssignments(target, now).filter(x => !x.delegation && x.institution === assignment.institution && x.station === station && (x.role === 'cashier' || x.role === 'gate-verifier'))) {
          const { id: _id, validFrom: _f, revoked: _r, expiryRecorded: _e, station: _s, ...rest } = held;
          const moved: Assignment = { ...rest, id: 'counter:' + newId(), validFrom: now };
          if (!await store.addAssignment(target.id, moved)) return refuse(503, 'lifecycle_unavailable');
          if (!await store.revokeAssignment(target.id, held.id)) return refuse(503, 'lifecycle_unavailable');
          if (target.id !== account.id) await store.endSessions(target.id);
          await record({ attemptId: session.attemptId, actor: actor.actor, event: 'counter_assigned', outcome: 'allowed', subject: target.personId, ...snapshot(moved), reason: 'released:' + station });
          released.push(target.personId);
        }
      }
      return { released };
    },
    // Acting/delegated assignment: a strict subset of the delegator's own granted permissions, same scope, explicit end date, no re-delegation.
    // Decision powers also need a delegable authority instrument; the independent-approval rule still applies to the delegate.
    // `modules` (module approvers, src/module-approvers.ts): the EO hands one module's decisions to an administrator; the acting assignment
    // decides only operations of those modules, and the EO keeps deciding them too.
    async delegate(raw: string, request: { toAccountId: string; permissions: string[]; validUntil: Date; instrument: string; reason: string; modules?: string[] }) {
      const { account, session, assignment } = await context(raw, seat => !seat.delegation && seat.authority?.some(g => g.delegable === true) === true);
      const refuse = (status: number, reason: string) => deny(session.attemptId, 'delegation', status, reason, account.personId, assignment ? snapshot(assignment) : {});
      if (!assignment) return refuse(403, 'assignment_required');
      if (assignment.delegation) return refuse(403, 'redelegation_not_allowed');
      const now = clock();
      const instrument = request.instrument.trim();
      if (instrument.length < 3 || instrument.length > 120) return refuse(400, 'instrument_required');
      // IA-G7: every delegation says why (recorded with it), is bounded in days, stays inside the delegator's own temple, and cannot be passed on.
      const reason = (request.reason ?? '').trim().replace(/\s+/g, ' ');
      if (reason.length < 5 || reason.length > 200) return refuse(400, 'reason_required');
      const modules = request.modules ? [...new Set(request.modules)] : undefined;
      if (modules && (!modules.length || !modules.every(isApprovalModule) || assignment.role !== 'executive-officer')) return refuse(400, 'invalid_module');
      const permissions = [...new Set(request.permissions)];
      const own = grantedPermissions(assignment);
      // Staff grants (role requests) always stay with the Executive Officer: they are never handed over, with or without a module.
      if (permissions.some(p => handoverExcluded.has(p))) return refuse(403, 'permission_not_handed_over');
      if (modules && permissions.some(p => !isAuthorityPermission(p))) return refuse(403, 'permission_not_handed_over');
      if (!permissions.length || !permissions.every(p => own.includes(p))) return refuse(403, 'permission_not_held');
      const ends = request.validUntil;
      if (!(ends instanceof Date) || !(ends.getTime() > now.getTime()) || (maxDelegationDays !== undefined && ends.getTime() > now.getTime() + maxDelegationDays * 86400000) ||
          (assignment.validUntil && ends > assignment.validUntil)) return refuse(400, 'invalid_end_date');
      const target = await store.account(request.toAccountId);
      if (!target?.enabled || target.personId === account.personId || !openAssignments(target,now).some(x=>!x.delegation && x.institution===assignment.institution)) return refuse(403, 'invalid_delegate');
      const authority: NonNullable<Assignment['authority']> = [];
      for (const permission of permissions.filter(isAuthorityPermission)) {
        const grant = assignment.authority?.find(g => g.permission === permission && g.delegable === true && g.reference && g.validFrom <= now && g.validUntil > now);
        if (!grant) return refuse(403, 'authority_not_delegable');
        authority.push({ ...grant, validUntil: grant.validUntil < ends ? grant.validUntil : ends, delegable: false });
      }
      if (!store.addAssignment) return refuse(503, 'lifecycle_unavailable');
      const { id: _id, permissions: _p, validFrom: _f, validUntil: _u, authority: _a, revoked: _r, delegation: _d, ...scope } = assignment;
      const delegated: Assignment = { ...scope, id: 'delegated:' + newId(), permissions, validFrom: now, validUntil: ends, ...(authority.length ? { authority } : {}),
        ...(modules ? { modules } : {}), delegation: { fromPersonId: account.personId, fromAssignmentId: assignment.id, instrument: redactText(instrument), reason: redactText(reason) } };
      if (!await store.addAssignment(target.id, delegated)) return refuse(503, 'lifecycle_unavailable');
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'delegation_granted', outcome: 'allowed', subject: target.personId, ...snapshot(delegated), authorityReference: instrument, reason: redactText(reason) });
      return { assignmentId: delegated.id };
    },
    // Ends an acting assignment on behalf of a governance decision (a revoked delegation record, a vacated court order). The caller has already
    // authorized the decision under its own rules; this only withdraws the grant, ends the delegate's sessions and records who asked.
    async endDelegatedAssignment(toAccountId: string, assignmentId: string, by: string, reason: string) {
      const target = await store.account(toAccountId);
      const delegated = target?.assignments.find(a => a.id === assignmentId && a.delegation);
      if (!target || !delegated) return false;
      if (!store.revokeAssignment || !store.endSessions) return false;
      if (!await store.revokeAssignment(target.id, delegated.id) || !await store.endSessions(target.id)) return false;
      await record({ attemptId: 'governance:' + newId(), actor: by, event: 'delegation_revoked', outcome: 'allowed', reason, subject: target.personId, ...snapshot(delegated), assignmentId: delegated.id });
      return true;
    },
    // Pre-GCP batch 7 (M01-01, M01-02): applies a recorded decision chain (an approved officer replacement, an offboarding with its approvals).
    // The caller has authorized the chain under its own rules (two people at least); this ends or grants the assignment and records who decided.
    async endAssignmentByDecision(accountId: string, assignmentId: string, by: string, reason: string, endSessions = true) {
      const target = await store.account(accountId);
      const held = target?.assignments.find(a => a.id === assignmentId && !a.delegation);
      if (!target || !held || !store.revokeAssignment || !store.endSessions) return false;
      if (!held.revoked && !await store.revokeAssignment(target.id, held.id)) return false;
      if (endSessions && !await store.endSessions(target.id)) return false;
      await record({ attemptId: 'lifecycle:' + newId(), actor: by, event: 'assignment_revoked', outcome: 'allowed', reason, subject: target.personId, ...snapshot(held), assignmentId: held.id });
      return true;
    },
    async grantAssignmentByDecision(accountId: string, assignment: Assignment, by: string, reason: string) {
      const target = await store.account(accountId);
      if (!target?.enabled || !store.addAssignment) return false;
      if (!await store.addAssignment(target.id, assignment)) return false;
      await record({ attemptId: 'lifecycle:' + newId(), actor: by, event: 'roster_approved', outcome: 'allowed', reason, subject: target.personId, ...snapshot(assignment) });
      return true;
    },
    // Ends a (non-acting) assignment before its date: offboarding, transfer, contract or roster end. Needs staff.offboard at that institution.
    async revokeAssignment(raw: string, targetAccountId: string, assignmentId: string, reason: typeof endReasons[number]) {
      const { account, session, assignment: active, primary } = await context(raw, seat => eoSeatOf(seat) && holding('staff.assignment.approve')(seat));
      if (!endReasons.includes(reason)) throw new AccessError(400, 'invalid_reason');
      const target = await store.account(targetAccountId);
      const held = target?.assignments.find(a => a.id === assignmentId && !a.delegation);
      // UR-1: you may take a role off yourself, but not the one you are signed in with (ask the EO or another administrator for that).
      const own = target?.id === account.id;
      if (!target || !held || (own && (held.id === active?.id || held.id === primary?.id))) return deny(session.attemptId, 'assignment_revoked', 403, own && held ? 'own_active_role' : 'assignment_not_found', account.personId);
      const decided = await authorize(raw, 'staff.offboard', { institution: held.institution, jurisdiction: held.jurisdiction }).catch(async error => {
        // UR-2: the temple's EO (not acting for someone) may remove roles too.
        if (active?.role === 'executive-officer' && !active.delegation && active.institution === held.institution && grantedPermissions(active).includes('staff.assignment.approve')) return { actor: account.personId, assignment: active };
        throw error;
      });
      if (decided.actor === target.personId && held.role === 'executive-officer') return deny(session.attemptId, 'assignment_revoked', 403, 'invalid_subject', account.personId);
      // IA-G6: permanent removal is the EO's decision (the access administrator can suspend at once and ask); the EO's own seat is the
      // District Commissioner's to end, never the temple's. A held role of the District Commissioner is not removable here at all.
      if (held.role === 'deputy-commissioner') return deny(session.attemptId, 'assignment_revoked', 403, 'permission_denied', account.personId);
      if (held.role === 'executive-officer') {
        const dc = openAssignments(account, clock()).some(a => a.role === 'deputy-commissioner' && !!a.jurisdiction && a.jurisdiction === held.jurisdiction);
        if (!dc) return deny(session.attemptId, 'assignment_revoked', 403, 'dc_approval_required', account.personId, snapshot(decided.assignment));
      } else if (!own && !openAssignments(account, clock()).some(a => eoSeatOf(a) && a.institution === held.institution && grantedPermissions(a).includes('staff.assignment.approve'))) {
        return deny(session.attemptId, 'assignment_revoked', 403, 'eo_approval_required', account.personId, snapshot(decided.assignment));
      }
      // OM-1: nor the role that gives you the power to remove (you would lock yourself out mid-way).
      if (own && held.id === decided.assignment.id) return deny(session.attemptId, 'assignment_revoked', 403, 'own_active_role', account.personId);
      if (!store.revokeAssignment || !store.endSessions) return deny(session.attemptId, 'assignment_revoked', 503, 'lifecycle_unavailable', account.personId);
      // A person who also works at another temple keeps that access: only this seat ends (a session on it simply finds the seat gone).
      const keepsOtherPlace = openAssignments(target, clock()).some(a => a.id !== held.id && a.institution !== held.institution);
      // Removing one of your own other roles keeps you signed in; everyone else is signed out so the change takes effect at once.
      if (!await store.revokeAssignment(target.id, held.id) || (!own && !keepsOtherPlace && !await store.endSessions(target.id))) return deny(session.attemptId, 'assignment_revoked', 503, 'lifecycle_unavailable', account.personId);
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
      if (account.homeInstitution && !openAssignments(account,clock()).length) return deny(id,'dev_shortcut',403,'no_active_assignment',account.personId);
      const session = token();
      await record({ attemptId: id, actor: account.personId, event: 'dev_shortcut', outcome: 'allowed', reason: 'development_only_no_otp_no_camera', method: 'username-password' });
      // OM-1: a person at one place starts working at once, as at the full sign-in; testers and demo personas still pick a seat.
      const places = account.developmentTester || options.joinSeats === false ? [] : placePrimaries(openAssignments(account, clock()));
      const assignmentId = places.length === 1 ? places[0].id : undefined;
      await store.newSession({ key: keyOf(session), attemptId: id, accountId: account.id, ...(assignmentId ? { assignmentId } : {}), enrollment: account.enrollment ?? '', expiresAt: after(clock(), sessionSeconds), epoch: account.sessionEpoch ?? 0, devShortcut: true });
      return { session, needsAssignment: !assignmentId };
    },
    // Shared capability for other modules (e.g. counter printing): require a fresh face/liveness verification bound to this session.
    async stepUpStart(raw: string, purpose: string) {
      const { account, session } = await context(raw);
      // Counter printing ('print:<station>') always needs a real face/liveness capture, even on a development shortcut session.
      if (session.devShortcut && !purpose.startsWith('print:')) return { satisfied: true as const, bypass: true as const };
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
      if (session.devShortcut && !purpose.startsWith('print:')) return { actor: account.personId, bypass: true };
      const v = session.verified;
      if (!v || v.purpose !== purpose || clock().getTime() - v.at.getTime() > maxAgeSeconds * 1000) {
        return deny(session.attemptId, 'step_up', 403, v && v.purpose === purpose ? 'stale_verification' : 'fresh_verification_required', account.personId, { reason: 'fresh_verification_required' });
      }
      return { actor: account.personId, bypass: false, verifiedAt: v.at.toISOString() };
    },
    // Step-up status for a purpose on this session (for drawers): when the last matching verification happened, if any.
    async stepUpStatus(raw: string, purpose: string, maxAgeSeconds = 120) {
      const { session, account } = await context(raw);
      if (purpose.startsWith('print:') && !account.enrollment)
        return { fresh:false as const, enrollmentRequired:true as const, localCashier:!!(account.synthetic && session.devShortcut &&
          account.staffLogin==='syn-nan-deepa-kulkarni' && purpose==='print:syn-counter-01') };
      const v = session.verified;
      if (!v || v.purpose !== purpose) return { fresh: false as const };
      const until = new Date(v.at.getTime() + maxAgeSeconds * 1000);
      return { fresh: until > clock(), verifiedAt: v.at.toISOString(), freshUntil: until.toISOString() };
    },
    // Counter printing: the verification must be for this station, on this session, by the worker holding the counter assignment.
    async requirePrintVerification(raw: string, station: string, maxAgeSeconds = 120) {
      const { assignment, account, session } = await context(raw, seat => seat.station === station);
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
      // OM-1: one place (however many jobs there) needs no choice; the session starts on that place's primary seat. A person working at two
      // places (a temple and the Ministry) picks the place. Development testers keep the picker (they hold every seat of the demo).
      const places = options.joinSeats === false ? assignments : placePrimaries(assignments);
      const assignmentId = !account.developmentTester && places.length === 1 ? places[0].id : undefined;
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
    // Only server-selected stages of a visible service can request contacts.
    // A role contact may still need a case assignment or sufficient financial authority.
    async reviewContacts(raw: string, id: string, stages: {roles:string[]; permissions:string[]; initiator?:string}[],
      temple?: {id:string; stateScope:string; jurisdiction:string} | null) {
      const { account, assignment: a } = await context(raw);
      if (!a || a.id !== id) throw new AccessError(409, 'assignment_changed');
      const now = clock();
      const local = assignmentWorkspace(a.role) === 'temple' && temple?.id === a.institution ? temple : null;
      const scopes = new Set([a.institution]);
      if (local && stages.some(s => s.roles.some(r => assignmentWorkspace(r) === 'ministry'))) scopes.add(local.stateScope);
      const people = !store.staffAt || a.contract || !stages.length ? [] :
        (await Promise.all([...scopes].map(scope => store.staffAt!(scope).catch(() => [])))).flat()
        .filter(p => p.enabled && !p.developmentTester).map(p => ({p, seats:openAssignments(p,now)}));
      return stages.map(stage => stage.roles.map(role => {
        const ministry = assignmentWorkspace(role) === 'ministry';
        const institution = ministry ? local?.stateScope ?? a.institution : a.institution;
        const jurisdiction = local?.jurisdiction ?? a.jurisdiction;
        const contacts = people.filter(({p,seats}) => p.personId !== stage.initiator && seats.some(x =>
          x.role === role && !x.contract && x.institution === institution &&
          (role!=='workflow-verifier' || !x.delegation && !x.caseId && !x.workOrderId && !x.station && !x.shift) &&
          (ministry || assignmentWorkspace(a.role) === 'temple') &&
          (!x.jurisdiction || x.jurisdiction === jurisdiction) &&
          (!x.station || x.station === a.station) && (!x.shift || x.shift === a.shift) &&
          (!x.workOrderId || x.workOrderId === a.workOrderId) &&
          stage.permissions.some(permission => grantedPermissions(x).includes(permission) &&
            (!isAuthorityPermission(permission) || x.authority?.some(g => g.permission === permission &&
              g.reference && g.validFrom <= now && now < g.validUntil)))))
          .map(({p}) => ({name:p.displayName, login:p.staffLogin, phone:p.contact?.mobile, you:p.personId === account.personId}))
          .filter(p => p.name || p.login);
        return {role, ministry, contacts};
      }));
    },
    async tariffReviewers(raw: string, id: string, tariffs: import('./ticketing.ts').Tariff[]) {
      const { account, assignment: a } = await context(raw);
      if (!a || a.id !== id) throw new AccessError(409, 'assignment_changed');
      const now = clock();
      const people = store.staffAt ? await store.staffAt(a.institution).catch(() => []) : [];
      return new Map(tariffs.map(t => {
        const eligible = (x: Assignment, personId: string) => x.institution === a.institution && t.workflowCheck?.by!==personId &&
          !!roleDecision(x,'tariff.approve',{...t,initiatorPersonId:t.proposedBy},personId,now);
        const contacts = people.filter(p => p.enabled && !p.developmentTester &&
          openAssignments(p,now).some(x => eligible(x,p.personId) && grantedPermissions(x).includes('tariff.read')))
          .map(p => ({name:p.displayName, login:p.staffLogin})).filter(p => p.name || p.login);
        return [t.id, {canApprove:eligible(a,account.personId), contacts}] as const;
      }));
    },
    // Who holds a role right now, by name and work mobile, for the "Open e-ticketing" path (src/eticket-path.ts). Read-only: the same
    // people the roster and review contacts already show, with the optional work mobile from Account.contact. A temple viewer can look up
    // its own temple and the Ministry roles at its state scope (its own registry operators and approvers); a Ministry viewer any institution
    // in its workspace. Holders are listed by role, never with logins the viewer could not see on the roster.
    async roleHolders(raw: string, institution: string, roles: string[], jurisdiction?: string): Promise<Record<string, { name: string; phone?: string; login?: string; personId?: string; you?: boolean; id?: string; title?: string }[]>> {
      const { account, assignment: a } = await context(raw);
      const out: Record<string, { name: string; phone?: string; login?: string; personId?: string; you?: boolean; id?: string; title?: string }[]> = {};
      if (!a || !store.staffAt || !roles.length) return out;
      // A contractor sees only the people who give out, check and sign off their work (names and work mobiles), never the wider roster (Shashi 2026-12-20).
      if (a.contract) { roles = roles.filter(r => contractorContacts.has(r)); out.limited = []; }
      if (!roles.length) return out;
      const ownWorkspace = assignmentWorkspace(a.role);
      const now = clock();
      const people = (await store.staffAt(institution).catch(() => [])).filter(p => p.enabled && !p.developmentTester);
      // One Ministry officer (ML-1): where the District Commissioner is the sole officer for this scope, he is the person behind every Ministry
      // role a screen names (registry operator, registry approver, reviewer, inspector...).
      const sole = people.filter(p => openAssignments(p, now).some(x => isSoleOfficer(x) && x.institution === institution && (!jurisdiction || !x.jurisdiction || x.jurisdiction === jurisdiction)));
      for (const role of new Set(roles)) {
        const ministry = assignmentWorkspace(role) === 'ministry';
        if (ownWorkspace === 'temple' && !ministry && institution !== a.institution) continue;
        const holders = ministry && sole.length ? sole : people.filter(p => openAssignments(p, now).some(x => x.role === role && x.institution === institution && !x.contract &&
          (!ministry || !jurisdiction || !x.jurisdiction || x.jurisdiction === jurisdiction)));
        // `id`: the person id the module records carry (assignee, owner), so a screen can show the name in place of the id.
        const rows = holders.map(p => ({ name: p.displayName ?? p.personId, phone: p.contact?.mobile, login: p.staffLogin, personId: p.personId, you: p.personId === account.personId, id: p.personId,
          ...(ministry && sole.length ? { title: soleOfficerTitle } : {}) }));
        if (rows.length) out[role] = rows;
      }
      return out;
    },
    // ML-1: whether the Ministry for this state and district has one officer (the District Commissioner), and who he is.
    async soleOfficer(raw: string, stateScope: string, jurisdiction?: string): Promise<{ name: string; phone?: string; personId: string } | null> {
      const { assignment: a } = await context(raw);
      if (!a || !store.staffAt || a.contract) return null;
      const now = clock();
      const p = (await store.staffAt(stateScope).catch(() => [])).find(p => p.enabled && openAssignments(p, now).some(x => isSoleOfficer(x) && x.institution === stateScope &&
        (!jurisdiction || !x.jurisdiction || x.jurisdiction === jurisdiction)));
      return p ? { name: p.displayName ?? p.personId, phone: p.contact?.mobile, personId: p.personId } : null;
    },
    // The temple's own staff by name and work mobile, and who holds each of the given permissions there (an approval permission only with a
    // current authority instrument), for the guided tender and works screens (src/tender-path.ts). Read-only: the same people the roster and
    // review contacts already show. A temple viewer sees only its own temple; contract staff and outside teams are never listed, and a contract
    // viewer gets nothing. Holders say which role seat gives them the permission; case and work-order bindings are not checked here (the service's
    // own panel and sanctioner lists do that).
    async staffDirectory(raw: string, institution: string, permissions: string[], options: { contractorsMayRead?: boolean } = {}): Promise<{ people: Record<string, { name: string; phone?: string; you?: boolean }>;
      holders: Record<string, { personId: string; role: string }[]> }> {
      const { account, assignment: a } = await context(raw);
      const out = { people: {} as Record<string, { name: string; phone?: string; you?: boolean }>, holders: {} as Record<string, { personId: string; role: string }[]> };
      // Contract staff see nobody, except where a screen asks for it (Tenders, Contracts and Works: a contractor sees the name and work mobile of the
      // temple people who act on their contract, and nobody else).
      const contractor = !!a && (!!a.contract || a.role === 'works-contractor');
      if (!a || !store.staffAt || (a.contract && !options.contractorsMayRead) || assignmentWorkspace(a.role) !== 'temple' || a.institution !== institution) return out;
      const now = clock();
      const staff = (await store.staffAt(institution).catch(() => [])).filter(p => p.enabled && !p.developmentTester);
      for (const p of staff) {
        const seats = openAssignments(p, now).filter(x => x.institution === institution && !x.contract);
        if (!seats.length) continue;
        if (contractor && options.contractorsMayRead && !seats.some(x => permissions.some(permission => grantedPermissions(x).includes(permission)))) continue;
        out.people[p.personId] = { name: p.displayName ?? p.staffLogin ?? p.personId, ...(p.contact?.mobile ? { phone: p.contact.mobile } : {}), ...(p.personId === account.personId ? { you: true } : {}) };
        for (const permission of new Set(permissions)) {
          const seat = seats.find(x => grantedPermissions(x).includes(permission) &&
            (!isAuthorityPermission(permission) || x.authority?.some(g => g.permission === permission && g.reference && g.validFrom <= now && now < g.validUntil)));
          if (seat) (out.holders[permission] ??= []).push({ personId: p.personId, role: seat.role });
        }
      }
      return out;
    },
    // A role label can have a name only within the current local scope.
    // Multiple holders, restricted grants and outside teams stay role-only.
    async roleNames(raw: string, id: string, roles: string[]) {
      const { account, assignment: a } = await context(raw);
      if (!a || a.id !== id) throw new AccessError(409, 'assignment_changed');
      const names: Record<string,string> = {};
      if (roles.includes(a.role) && account.displayName) names[a.role] = account.displayName;
      if (!store.staffAt || a.contract || roles.every(role => role === a.role)) return names;
      const now = clock();
      // Role instructions and live work must survive an unavailable directory.
      const people = await store.staffAt(a.institution).catch(() => []);
      for (const role of new Set(roles)) {
        if (role === a.role || assignmentWorkspace(role) !== assignmentWorkspace(a.role)) continue;
        const holders = people.filter(p => p.enabled && openAssignments(p, now).some(x =>
          x.role === role && x.institution === a.institution && x.jurisdiction === a.jurisdiction &&
          !x.contract && !x.caseId && !x.workOrderId && (!x.station || x.station === a.station) &&
          (!x.shift || x.shift === a.shift) && roleTemplate(role,x.eoFinal).every(grant => x.permissions.includes(grant))));
        if (holders.length === 1 && holders[0].displayName) names[role] = holders[0].displayName;
      }
      return names;
    },
    // A duty contact is not a reporting relationship. Return only the display name of
    // one unambiguous, current, local duty holder, never a directory or login details.
    async workspaceIdentity(raw: string): Promise<{ name?: string; contracted?: boolean; contact?: string; needsPrintEnrollment?: boolean }> {
      const { account, assignment: a } = await context(raw);
      const name = account.displayName;
      const info = { name, contracted: !!a?.contract, needsPrintEnrollment: a?.role === 'cashier' && !account.enrollment };
      if (!a || !store.staffAt || assignmentWorkspace(a.role) !== 'temple') return info;
      const duty = a.role === 'cashier' ? ['ticketing-supervisor','staff.session.end'] :
        ['accommodation-worker','housekeeper'].includes(a.role) ? ['accommodation-supervisor','room.task.assign'] :
        ['executive-officer','appointed-administrator'].includes(a.role) ? null : ['executive-officer','temple.operations.read'];
      if (!duty) return info;
      const now = clock();
      const eligible = (await store.staffAt(a.institution)).filter(other => other.enabled && other.personId !== account.personId &&
        openAssignments(other, now).some(x => !x.contract && x.role === duty[0] && x.institution === a.institution &&
          roleDecision(x, duty[1], { institution: a.institution, jurisdiction: a.jurisdiction }, other.personId, now)));
      const contact = eligible.length === 1 && eligible[0].displayName
        ? eligible[0].displayName + ' (' + duty[0].replaceAll('-', ' ') + ')' : undefined;
      return { ...info, contact };
    },
    // The governance page supplies the temple from its authenticated overview.
    // Expose a service contact only to its EO and only when a single person qualifies.
    async courtOrderContact(raw: string, temple: {id:string; stateScope:string; jurisdiction:string}) {
      const {assignment} = await context(raw, eoSeatOf);
      if (!store.staffAt || assignment?.role !== 'executive-officer' || assignment.institution !== temple.id) return;
      const now = clock();
      const eligible = (await store.staffAt(temple.stateScope)).filter(person => person.enabled &&
        openAssignments(person, now).some(a => a.role === 'department-secretariat' &&
          a.institution === temple.stateScope && a.caseId && /^[A-Za-z0-9][A-Za-z0-9._:/-]{2,63}$/.test(a.caseId) &&
          roleDecision(a, 'government.case.draft', { institution: temple.stateScope, jurisdiction: temple.jurisdiction, caseId: a.caseId }, person.personId, now)));
      return eligible.length === 1 ? eligible[0].displayName : undefined;
    },
    // Internal menu projection only. Never serialize other assignments' grants into a profile.
    async taskSeats(raw: string) {
      const { account, assignment, assignments } = await context(raw);
      if (!assignment) throw new AccessError(409, 'assignment_changed');
      const workspace = assignmentWorkspace(assignment.role);
      // OM-1: the other seats at this place are already joined into the workspace, so search offers no "switch to" tasks for them.
      return assignments.filter(a => account.developmentTester || options.joinSeats === false || a.id === assignment.id).filter(a => a.institution === assignment.institution &&
        assignmentWorkspace(a.role) === workspace && a.jurisdiction === assignment.jurisdiction)
        .map(a => ({ id: a.id, role: a.role, institution: a.institution, jurisdiction: a.jurisdiction,
          station: a.station, shift: a.shift, caseId: a.caseId, workOrderId: a.workOrderId, workspace,
          ...(a.eoFinal ? {eoFinal:true} : {}), ...(isSoleOfficer(a) ? { soleOfficer: true } : {}), contracted: !!a.contract, current: a.id === assignment.id, permissions: grantedPermissions(a) }));
    },
    async profile(raw: string) {
      const { account, assignment, assignments, seats } = await contextFor(raw, { allowTemporary: true });
      const mustChange = !!(options.mustChangePassword && account.staffLogin && await options.mustChangePassword(account.staffLogin));
      const summary = ({ id, role, institution, jurisdiction, station, shift, caseId, workOrderId }: Assignment) => ({
        id, role, workspace: assignmentWorkspace(role), institution, jurisdiction, station, shift, caseId, workOrderId,
      });
      // OM-1: the workspace shows what all the person's seats at this place allow, joined (menu, pages, search). This is a view only: every
      // action is still authorized as the one seat that may do it (authorize above). `roles` lists the seats' roles, primary first.
      const station = assignment?.station ?? seats.find(x => x.station)?.station;
      if (mustChange) return { active: undefined, places: [], joined: false, seatIds: [], passwordChangeRequired: true, ...(account.displayName ? { name: account.displayName } : {}) } as never;
      return { active: assignment ? { ...summary(assignment), ...(station ? { station } : {}), ...(seats.some(x => x.eoFinal) ? {eoFinal:true} : {}), ...(isSoleOfficer(assignment) ? { soleOfficer: true } : {}),
        permissions: [...new Set(seats.flatMap(x => grantedPermissions(x)))], ...({ roles: [...new Set(seats.map(x => x.role))], person: account.displayName, ...(personaAvatar(account, development) ? { avatar: personaAvatar(account, development) } : {}) } as { roles?: string[]; person?: string; avatar?: string }) } : null, assignments: assignments.map(summary),
        // One row per place for the place picker (only a person working at two places sees it).
        places: placePrimaries(account.developmentTester || options.joinSeats === false ? [] : assignments).map(summary),
        // false: this account acts as one seat at a time (development testers, demo personas) and still switches seats.
        joined: !account.developmentTester && options.joinSeats !== false, seatIds: seats.map(x => x.id),
        // The signed-in person's name for the assignment switcher in the top bar (their own name only).
        ...(account.displayName ? { name: account.displayName } : {}), ...(personaAvatar(account, development) ? { avatar: personaAvatar(account, development) } : {}) };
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
    async verificationStaff(institution:string) {
      if (!store.staffAt) return [];
      return (await store.staffAt(institution)).filter(a=>!a.developmentTester);
    },
    async activeActor(raw: string) {
      const { account, assignment, assignments, seats } = await context(raw);
      const verifier = assignment && !account.developmentTester && verifierSeat(assignments,assignment,'module.tasks.assign',account.personId,clock());
      // Supervisor decisions this person also holds: their own requests escalate to the EO (src/escalation.ts).
      // OM-1: a request is raised from the person's working seat, so the rule looks past an EO seat to the person's other seat there.
      const own = account.developmentTester ? [] : selfApprovals(assignments, seats.find(seat => !eoSeatOf(seat)) ?? assignment, clock());
      // OM-1: the services check the person's working seat with roleDecision; it carries the other seats here, so a check passes as the
      // first seat that may do it (src/roles.ts withPlaceSeats). Development testers keep their one picked seat.
      return { personId: account.personId, assignment: assignment && withPlaceSeats(assignment, seats), ...(verifier ? {scholarshipVerifier: verifier.id} : {}), ...(own.length ? { selfApprovals: own } : {}), synthetic: !!(account.synthetic || account.developmentTester) };
    },
    ...lifecycle,
    sweepExpired,
    roster,
    tillCashiers, housekeepingWorkers, rosterView, usersAndRoles, addStaffMember, recordEnrollment, uploadStaffPhoto, firstHireView,
    roleCounts,
    // The policy values actually in force, for the audit pack. Unset values mean the behaviour is off or unbounded, not defaulted.
    policy: () => ({ idleSeconds: idleLimit, maxDelegationDays: options.maxDelegationDays, exceptionOwnerPermission: ownerPermission }),
    // IA-G3: the person replaces their own password (the first sign-in replaces the temporary one). Every session they hold ends, including this one; they sign in again.
    async changePassword(raw: string, change: (account: Account) => Promise<string | null>) {
      const { account, session } = await contextFor(raw, { allowTemporary: true });
      if (!store.endSessions) throw new AccessError(503, 'lifecycle_unavailable');
      const refusal = await change(account);
      if (refusal) return deny(session.attemptId, 'password_changed', refusal === 'password_incorrect' ? 403 : 400, refusal, account.personId);
      await store.endSessions(account.id);
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'password_changed', outcome: 'allowed', reason: 'own_change' });
      await store.deleteSession(keyOf(raw));
      return { changed: true as const };
    },
    // The District Commissioner's own recovery codes: only a District Commissioner, only for themselves, with a fresh camera check.
    async issueRecoveryCodes(raw: string, issue: (account: Account) => Promise<string[] | null>) {
      const { account, session } = await context(raw);
      if (!openAssignments(account, clock()).some(a => a.role === 'deputy-commissioner')) return deny(session.attemptId, 'recovery_codes', 403, 'permission_denied', account.personId);
      const codes = await issue(account);
      if (!codes) return deny(session.attemptId, 'recovery_codes', 503, 'lifecycle_unavailable', account.personId);
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'recovery_codes_issued', outcome: 'allowed', reason: 'own_codes' });
      return { codes };
    },
    // Evidence of a recovery by code (no session exists): who, when and whether it worked. The code itself is never recorded.
    async recordRecovery(login: string, outcome: 'allowed' | 'denied', reason: string, accountId?: string) {
      const target = accountId ? await store.account(accountId) : null;
      if (outcome === 'allowed' && target && store.endSessions) await store.endSessions(target.id);
      await record({ attemptId: newId(), actor: target?.personId ?? 'unknown', event: 'password_recovery', outcome, reason, subject: target?.personId ?? redactText(login).slice(0, 60) });
    },
    // IA-G9: everything the people reports read, for the temple the signed-in person manages. Same gate as Users & Roles; read only, evidenced.
    async peopleData(raw: string) {
      const { account, assignment, session } = await context(raw, seat => eoSeatOf(seat) ? holding('staff.assignment.propose')(seat) : holding('staff.roster.read')(seat));
      if (!assignment || assignmentWorkspace(assignment.role) !== 'temple' ||
          !roleDecision(assignment, assignment.role === 'executive-officer' && !assignment.eoFinal ? 'staff.assignment.propose' : 'staff.roster.read', { institution: assignment.institution, jurisdiction: assignment.jurisdiction }, account.personId, clock())) {
        return deny(session.attemptId, 'people_report_read', 403, 'permission_denied', account.personId);
      }
      if (!store.staffAt) return deny(session.attemptId, 'people_report_read', 503, 'lifecycle_unavailable', account.personId);
      const institution = assignment.institution;
      const accounts = await store.staffAt(institution);
      const fresh = store.recruitsAt ? (await store.recruitsAt(institution)).filter(a => !accounts.some(b => b.id === a.id)) : [];
      const requests = store.requestsAt ? await store.requestsAt(institution) : [];
      const events = evidence ? await evidence.all() : [];
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'people_report_read', outcome: 'allowed', ...snapshot(assignment) });
      return { institution, now: clock(), accounts: [...accounts, ...fresh], requests, events };
    },
    // The signed-in person's own sign-in name, so a privileged change can ask them to type their password again.
    async ownLogin(raw: string) { const { account } = await context(raw); return account.staffLogin ?? ''; },
    // Ends every session the person holds (this device included): "sign out everywhere".
    async signOutEverywhere(raw: string) {
      const { account, session } = await context(raw);
      if (!store.endSessions || !await store.endSessions(account.id)) throw new AccessError(503, 'lifecycle_unavailable');
      await record({ attemptId: session.attemptId, actor: account.personId, event: 'sessions_ended', outcome: 'allowed', reason: 'sign_out_everywhere', subject: account.personId });
      await store.deleteSession(keyOf(raw));
      return { ended: true as const };
    },
    // When this session ends (idle and absolute), so the page can warn two minutes ahead. Reading it is a request like any other: it never extends the session.
    async sessionTiming(raw: string) {
      const { session } = await contextFor(raw, { allowTemporary: true, noTouch: true });
      const now = clock(), seen = session.lastSeen ?? new Date(session.expiresAt.getTime() - sessionSeconds * 1000);
      const idleEnds = new Date(seen.getTime() + idleLimit * 1000);
      return { now, absoluteEnds: session.expiresAt, idleEnds: idleLimit ? idleEnds : null, endsAt: new Date(Math.min(session.expiresAt.getTime(), idleLimit ? idleEnds.getTime() : Infinity)), warnSeconds: 120 };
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

// Devotee support and grievances (module 10, first slice): a devotee submits a complaint in Kannada or English from the temple's public
// page, or the temple help desk records it on their behalf; the devotee receives a reference and a private access code; the help desk
// triages and assigns the case to an authorised grievance officer of the same temple with a response deadline; overdue cases surface for
// the supervisor who assigned them (and the executive officer once escalated); the officer records the response shown to the devotee and
// the resolution. Ministry readers see overdue cases and their audit history for temples in their jurisdiction only, without personal data:
//     submitted (public page or help desk) ──► assigned (category, priority, deadline, officer) ──► responded ──► resolved
// Rules are enforced here, on the server, with the Identity & Access role decision on the case's own temple. Every allowed and refused
// action writes an evidence event on the shared chain (forwarded through the outbox to the reporting mart). The complaint text, the
// devotee's name and contact, internal notes and responses are NEVER written to evidence: events carry identifiers, categories and flags.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { AccessError } from './access.ts';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { categoryLabel, grievancePending, grievancePolicy } from './grievance-policy.ts';
import type { Lang, Priority } from './grievance-policy.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { GrievanceAssignee, GrievanceCase, HospitalityStore, HospitalityTx } from './hospitality-store.ts';
import type { Workforce } from './assets.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, roleDecision, ownCase } from './roles.ts';
import type { Assignment } from './roles.ts';

export type GrievanceOptions = HospitalityOptions & {
  evidenceLog?: { all(): Promise<EvidenceEvent[]> };
  workforce?: Workforce;
  // Key for the private access codes (HMAC of the case ID). Development may use a per-process key; elsewhere it comes from the secret store.
  grievanceKey?: Buffer;
};

const G = grievancePolicy;
const P = G.permissions;
const priorities = Object.keys(G.responseHours) as Priority[];
const categories = new Map(G.categories.map(([id, , , priority]) => [id, priority]));
const channels = new Map(G.channels);
const outcomes = new Map(G.outcomes);
const policyRef = { version: G.version, source: G.source };
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const phonePattern = /^[6-9]\d{9}$/;
const emailPattern = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,120}\.[A-Za-z]{2,24}$/;
const referencePattern = /^([A-Z0-9][A-Z0-9-]{1,40})\/GRV\/(\d{6})$/;
const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const hours = (n: number) => n * 3_600_000;
const dateOf = (v: Date | string | undefined) => v === undefined ? undefined : new Date(v);
const current = (a: Assignment, now: Date) => !a.revoked && dateOf(a.validFrom)! <= now && (!a.validUntil || dateOf(a.validUntil)! > now);
// Free text from devotees and staff: any script (Kannada included), line breaks kept (at most one blank line), control characters removed.
export function prose(value: unknown, min: number, max: number) {
  if (typeof value !== 'string') return null;
  const clean = value.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/[ \t ]+/g, ' ')
    .split('\n').map(line => line.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const length = [...clean].length;
  return length >= min && length <= max ? clean : null;
}
const maskContact = (c: GrievanceCase['devotee']['contact']) => !c ? null : c.kind === 'phone' ? '••••••' + c.value.slice(-4)
  : c.value[0] + '•••@' + c.value.split('@')[1];
export const publicStatus = (s: GrievanceCase['status']) => s === 'new' ? 'received' : s === 'assigned' ? 'in_progress' : s;

// Deadline state of a case at an instant: overdue while unanswered after the deadline, escalated GR-4 hours later; responded late is kept.
export function deadlineState(c: Pick<GrievanceCase, 'responseDueAt' | 'response' | 'status'>, now: Date) {
  const due = Date.parse(c.responseDueAt);
  const answered = c.response ? Date.parse(c.response.at) : null;
  const late = Math.max(0, (answered ?? now.getTime()) - due);
  const overdue = answered === null && late > 0;
  return { overdue, escalated: overdue && late > hours(G.escalateAfterHours), hoursOverdue: Math.floor(late / 3_600_000), missedDeadline: late > 0,
    hoursLeft: answered === null && !overdue ? Math.ceil((due - now.getTime()) / 3_600_000) : null };
}

export function makeGrievances(store: HospitalityStore, access: FundAccess, options: GrievanceOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, readAs, reasonFor, moduleOf } = core;
  const clock = options.clock ?? (() => new Date());
  const key = options.grievanceKey ?? randomBytes(32);

  // ---- Private access code: HMAC of the case ID (never stored), 12 characters from an unambiguous alphabet, shown as XXXX-XXXX-XXXX. ----
  const accessCode = (caseId: string) => {
    const mac = createHmac('sha256', key).update('myprayer-grievance-access|' + caseId).digest();
    const raw = [...mac.subarray(0, 12)].map(b => codeAlphabet[b % 32]).join('');
    return raw.slice(0, 4) + '-' + raw.slice(4, 8) + '-' + raw.slice(8, 12);
  };
  const codeMatches = (caseId: string, given: string) => {
    const a = Buffer.from(accessCode(caseId).replaceAll('-', '')), b = Buffer.from(given.toUpperCase().replace(/[\s-]/g, '').slice(0, 24));
    return a.length === b.length && timingSafeEqual(a, b);
  };

  const facts = (c: Pick<GrievanceCase, 'id' | 'number'>) => ({ case: c.id, caseNumber: c.number });
  const readExtra = (op: Operation) => ({ ...readAs(op), ...ownCase(op.actor.assignment) });
  const canRoute = (op: Operation, place: Place) => can(op, P.route, place);
  // The current assignee, acting under the very assignment the case was assigned to and within its case binding.
  const isAssignee = (op: Operation, c: GrievanceCase) => !!c.assignee && c.assignee.personId === op.actor.personId && c.assignee.assignmentId === op.actor.assignment?.id
    && can(op, P.resolve, placeOf(c), { caseId: c.assignee.caseRef });
  const isOfficer = (op: Operation, place: Place) => can(op, P.resolve, place, { ...ownCase(op.actor.assignment) });
  const isOverseer = (op: Operation, place: Place) => P.oversight.some(p => can(op, p, place, readExtra(op)));
  const isReader = (op: Operation, place: Place) => canRoute(op, place) || isOfficer(op, place) || P.detail.some(p => can(op, p, place)) || isOverseer(op, place);
  // Complaint text and contact: the help desk and the case's own officer only.
  const seesText = (op: Operation, c: GrievanceCase) => canRoute(op, placeOf(c)) || isAssignee(op, c);
  async function readable(op: Operation, id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('grievances', id) : null;
    const ref = typeof id === 'string' ? id.slice(0, 64) : undefined;
    if (!doc || !isReader(op, placeOf(doc))) await refuse(op, doc ? reasonFor(op, [P.route, P.resolve, ...P.detail, ...P.oversight], placeOf(doc)) : reasonFor(op, [P.route, P.resolve, ...P.detail, ...P.oversight]), 403, doc ? placeOf(doc) : undefined, doc ? doc.id : ref);
    return doc!;
  }
  async function myTemple(op: Operation) {
    const a = op.actor.assignment;
    const temple = a && assignmentWorkspace(a.role) === 'temple' ? await options.registry.temple(a.institution) : null;
    if (!temple) return refuse(op, a ? reasonFor(op, [P.route, P.resolve, ...P.detail, ...P.oversight]) : 'assignment_required', 403);
    const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
    if (!isReader(op, place)) return refuse(op, reasonFor(op, [P.route, P.resolve, ...P.detail, ...P.oversight], place), 403, place, temple.id);
    return { temple, place };
  }
  const lineageEvents = async (c: GrievanceCase) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === c.institution && e.record === c.id)
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, actorType: e.actorType ?? 'person', role: e.role ?? null }))
    : null;

  // Grievance officers of this temple who can be assigned a case: a current, case-bound assignment granting support.request.resolve here.
  async function officers(temple: TempleRecord, now: Date) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    const out: Omit<GrievanceAssignee, 'assignedBy' | 'assignedByRole' | 'at'>[] = [];
    for (const account of staff) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== temple.id || !current(a, now) || !a.caseId || assignmentWorkspace(a.role) !== 'temple') continue;
        if (roleDecision(a, P.resolve, { institution: temple.id, jurisdiction: temple.jurisdiction, caseId: a.caseId }, account.personId, now)) {
          out.push({ personId: account.personId, role: a.role, assignmentId: a.id, caseRef: a.caseId });
        }
      }
    }
    return out.sort((x, y) => (x.personId + x.assignmentId).localeCompare(y.personId + y.assignmentId));
  }

  // Validated intake fields (public page and help desk alike). Only what a reply needs: text, optional name, optional phone or e-mail.
  function intake(body: Record<string, unknown>) {
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    const language: Lang | null = body.language === 'kn' || body.language === 'en' ? body.language : null;
    const category = typeof body.category === 'string' && categories.has(body.category) ? body.category : null;
    const description = prose(body.description, G.text.minimum, G.text.maximum);
    const name = body.name === undefined || body.name === '' ? undefined : prose(body.name, 2, G.name.maximum)?.replace(/\n/g, ' ') ?? null;
    const kind = body.contactKind === 'phone' || body.contactKind === 'email' ? body.contactKind : body.contactKind === undefined || body.contactKind === '' || body.contactKind === 'none' ? null : 'invalid';
    const raw = typeof body.contact === 'string' ? body.contact.trim() : '';
    const phone = raw.replace(/^(\+?91)[\s-]?/, '').replace(/[\s-]/g, '');
    const contact = !raw ? undefined : kind === 'phone' && phonePattern.test(phone) ? { kind: 'phone' as const, value: phone }
      : kind === 'email' && emailPattern.test(raw) ? { kind: 'email' as const, value: raw.toLowerCase() } : null;
    const consent = body.consent === true || body.consent === 'yes' || body.consent === 'on';
    // M10-03: SMS status updates only on an explicit opt-in, with a mobile number and the consent box ticked.
    const smsUpdates = (body.smsUpdates === true || body.smsUpdates === 'yes' || body.smsUpdates === 'on') && kind === 'phone' && !!contact && consent;
    const invalid = !requestKey ? 'request_key_required' : !language ? 'invalid_language' : !category ? 'invalid_category' : !description ? 'description_required'
      : name === null ? 'invalid_name' : kind === 'invalid' || contact === null || (kind && !raw) ? 'invalid_contact' : (name || contact) && !consent ? 'contact_consent_required' : null;
    return { invalid, requestKey: requestKey!, language: language!, category: category!, description: description!, ...(name ? { name } : {}), ...(contact ? { contact } : {}), ...(smsUpdates ? { smsUpdates } : {}) };
  }

  // Creates the case, or replays the same request. The access code is derived from the case ID, so a replay returns the same code.
  async function create(tx: HospitalityTx, temple: TempleRecord, f: ReturnType<typeof intake>, at: Date, by: { personId: string; role?: string; channel: string; synthetic?: boolean },
    evidence: (c: GrievanceCase, replayed: boolean) => EvidenceInput) {
    const print = fingerprint({ language: f.language, category: f.category, description: f.description, name: f.name ?? null, contact: f.contact ?? null, channel: by.channel });
    const [existing] = await tx.find('grievances', { institution: temple.id, requestKey: f.requestKey });
    if (existing) {
      if (existing.fingerprint !== print || existing.receivedBy !== by.personId) throw new Refusal('request_key_reused', 409);
      await tx.append(evidence(existing, true));
      return { case: existing, replayed: true };
    }
    const setting = await tx.get('modules', temple.id + '|grievances');
    if ((setting?.state ?? 'not_requested') !== 'active') throw new Refusal('grievances_module_not_active', 409, { moduleState: setting?.state ?? 'not_requested' });
    const seq = await tx.nextNumber(temple.id, 'GRIEVANCE-GRV');
    const priority = categories.get(f.category)!;
    const iso = at.toISOString();
    const c: GrievanceCase = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, registryCode: temple.registryCode, templeName: temple.name,
      number: `${temple.registryCode}/GRV/${String(seq).padStart(6, '0')}`, seq, requestKey: f.requestKey, fingerprint: print, channel: by.channel, language: f.language,
      category: f.category, description: f.description, devotee: { ...(f.name ? { name: f.name } : {}), ...(f.contact ? { contact: f.contact } : {}), ...(f.smsUpdates ? { smsUpdates: true } : {}) },
      status: 'new', priority, receivedAt: iso, receivedBy: by.personId, ...(by.role ? { receivedRole: by.role } : {}),
      responseDueAt: new Date(at.getTime() + hours(G.responseHours[priority])).toISOString(), previousAssignees: [], notes: [], version: 1,
      history: [entry(by.personId, iso, 'received', { channel: by.channel, language: f.language, category: f.category })], policy: policyRef, ...(by.synthetic ? { synthetic: true } : {}) };
    if (await tx.insert('grievances', c) === 'duplicate') throw new Retry();
    await tx.append(evidence(c, false));
    return { case: c, replayed: false };
  }
  const intakeFacts = (c: GrievanceCase) => ({ ...facts(c), category: c.category, priority: c.priority, channel: c.channel, language: c.language,
    hasName: !!c.devotee.name, hasContact: !!c.devotee.contact, responseDueAt: c.responseDueAt });

  // ---- Public (anonymous) evidence: no person, no personal data; the temple and the case it concerns. ----
  const publicEvent = (temple: TempleRecord | null, action: string, outcome: EvidenceInput['outcome'], at: Date, correlation: string, record?: string, detail?: EvidenceInput['detail'], reason?: string): EvidenceInput =>
    ({ actor: 'public', actorType: 'anonymous', action, outcome, ...(reason ? { reason } : {}), ...(temple ? { institution: temple.id, jurisdiction: temple.jurisdiction } : {}),
      ...(record ? { record } : {}), correlation, policyVersion: G.version, at, detail: { channel: 'public-web', ...detail } });
  async function publicRefuse(temple: TempleRecord | null, action: string, at: Date, correlation: string, reason: string, status: number, record?: string, detail?: EvidenceInput['detail']): Promise<never> {
    await store.record(publicEvent(temple, action, 'denied', at, correlation, record, detail, reason));
    throw new AccessError(status, reason);
  }
  const templeByCode = async (code: string) => /^[A-Za-z0-9-]{2,40}$/.test(code) && options.registry.byCode ? options.registry.byCode(code) : null;
  const caseCounts = (list: GrievanceCase[], now: Date) => {
    const open = list.filter(c => c.status !== 'resolved');
    const states = open.map(c => deadlineState(c, now));
    const responded = list.filter(c => c.response);
    return { total: list.length, open: open.length, new: list.filter(c => c.status === 'new').length, overdue: states.filter(s => s.overdue).length,
      escalated: states.filter(s => s.escalated).length, resolved: list.length - open.length, responded: responded.length,
      respondedInTime: responded.filter(c => c.response!.withinDeadline).length };
  };
  // Restricted view for oversight readers (temple oversight and the Ministry): no text, no personal data, roles instead of people.
  const restricted = (c: GrievanceCase, now: Date) => ({ id: c.id, number: c.number, institution: c.institution, templeName: c.templeName, category: c.category, priority: c.priority,
    channel: c.channel, language: c.language, status: c.status, receivedAt: c.receivedAt, responseDueAt: c.responseDueAt, assigneeRole: c.assignee?.role ?? null,
    assignedByRole: c.assignee?.assignedByRole ?? null, respondedAt: c.response?.at ?? null, resolvedAt: c.resolution?.at ?? null, outcome: c.resolution?.outcome ?? null,
    ...deadlineState(c, now) });

  const api1 = {
    policy: G, pending: grievancePending, accessCode,

    // ================= Public (devotee) side =================
    // The public page: temple name, whether intake is open, and the demo categories. Nothing about any case.
    async publicPage(code: string) {
      const temple = await templeByCode(code);
      if (!temple) return null;
      const module = await moduleOf(temple.id, 'grievances');
      return { temple: { name: temple.name, registryCode: temple.registryCode }, open: module.state === 'active', categories: G.categories, pending: grievancePending };
    },
    // 1a. Submission from the temple's public page (anonymous). Returns the reference and the private access code once (and on a replay).
    async submitPublic(code: string, body: Record<string, unknown>) {
      const at = clock(), correlation = randomUUID(), action = 'grievance.case.submit';
      const temple = await templeByCode(code);
      if (!temple) return publicRefuse(null, action, at, correlation, 'temple_not_found', 404);
      const f = intake(body);
      if (f.invalid) return publicRefuse(temple, action, at, correlation, f.invalid, 400, undefined, { field: f.invalid });
      try {
        const r = await store.transact(tx => create(tx, temple, f, at, { personId: 'public', channel: 'public-web' },
          (c, replayed) => publicEvent(temple, action, 'allowed', at, correlation, c.id, { ...intakeFacts(c), ...(replayed ? { replayed: true } : {}) })));
        return { reference: r.case.number, accessCode: accessCode(r.case.id), status: publicStatus(r.case.status), responseDueAt: r.case.responseDueAt, replayed: r.replayed };
      } catch (error) {
        if (error instanceof Refusal) return publicRefuse(temple, action, at, correlation, error.reason, error.status, undefined, error.detail);
        if (error instanceof Retry) return publicRefuse(temple, action, at, correlation, 'concurrent_change_retry', 409);
        throw error;
      }
    },
    // 2. Private status: reference AND access code. Unknown references and wrong codes get the same answer; repeated wrong codes lock the
    // reference for a while (GR-7). Only the public status, dates, the response and the resolution summary are returned.
    async statusCheck(code: string | undefined, body: Record<string, unknown>) {
      const { c } = await authenticate(code, body, 'grievance.case.status');
      return publicView(c);
    },
    // M10 (pre-GCP batch 5): the same reference-and-code check, with the same lockout, for attachments, appeals and feedback from the public page.
    authenticate: (code: string | undefined, body: Record<string, unknown>, action: string) => authenticate(code, body, action),
    publicView: (c: GrievanceCase) => publicView(c),
    publicEvent, codeMatches,
  };

  async function authenticate(code: string | undefined, body: Record<string, unknown>, action: string) {
      const at = clock(), correlation = randomUUID();
      const reference = typeof body.reference === 'string' ? body.reference.trim().toUpperCase().replace(/\s+/g, '') : '';
      const given = typeof body.accessCode === 'string' ? body.accessCode : '';
      const m = referencePattern.exec(reference);
      const temple = m ? await templeByCode(m[1]) : null;
      const pathTemple = code ? await templeByCode(code) : null;
      if (!m || !temple || (code && (!pathTemple || pathTemple.id !== temple.id)) || !/^[A-Za-z0-9\s-]{12,20}$/.test(given)) {
        return publicRefuse(pathTemple ?? temple, action, at, correlation, 'not_found', 404, undefined, { referenceDigest: createHash('sha256').update(reference).digest('hex').slice(0, 16) });
      }
      const [c] = await store.find('grievances', { institution: temple.id, number: reference }, 1);
      if (!c) return publicRefuse(temple, action, at, correlation, 'not_found', 404, undefined, { referenceDigest: createHash('sha256').update(reference).digest('hex').slice(0, 16) });
      const check = await store.get('grievanceChecks', c.id);
      if (check?.lockedUntil && Date.parse(check.lockedUntil) > at.getTime()) return publicRefuse(temple, action, at, correlation, 'status_check_locked', 429, c.id, facts(c));
      if (!codeMatches(c.id, given)) {
        const S = G.statusCheck;
        await store.transact(async tx => {
          const fresh = await tx.get('grievanceChecks', c.id);
          const inWindow = fresh && at.getTime() - Date.parse(fresh.windowStart) < S.windowMinutes * 60_000 && !(fresh.lockedUntil && Date.parse(fresh.lockedUntil) <= at.getTime());
          const failures = (inWindow ? fresh!.failures : 0) + 1;
          const next = { failures, windowStart: inWindow ? fresh!.windowStart : at.toISOString(), ...(failures >= S.maxFailures ? { lockedUntil: new Date(at.getTime() + S.lockMinutes * 60_000).toISOString() } : {}) };
          if (!fresh) { if (await tx.insert('grievanceChecks', { id: c.id, institution: c.institution, ...next, version: 1 }) === 'duplicate') throw new Retry(); }
          else if (!await tx.update('grievanceChecks', c.id, { version: fresh.version }, { ...next, version: fresh.version + 1 }, next.lockedUntil ? [] : ['lockedUntil'])) throw new Retry();
          await tx.append(publicEvent(temple, action, 'denied', at, correlation, c.id, { ...facts(c), failures, locked: failures >= S.maxFailures }, 'access_code_mismatch'));
        }).catch(error => { if (!(error instanceof Retry)) throw error; });
        throw new AccessError(404, 'not_found');
      }
      if (action === 'grievance.case.status') await store.record(publicEvent(temple, action, 'allowed', at, correlation, c.id, { ...facts(c), status: c.status }));
      if (check?.failures) await store.transact(async tx => { await tx.update('grievanceChecks', c.id, { version: check.version }, { failures: 0, version: check.version + 1 }, ['lockedUntil']); });
      return { c, temple, at, correlation };
  }
  function publicView(c: GrievanceCase) {
      return { reference: c.number, temple: c.templeName, category: c.category, categoryLabel: { en: categoryLabel(c.category, 'en'), kn: categoryLabel(c.category, 'kn') }, language: c.language,
        status: publicStatus(c.status), receivedAt: c.receivedAt, responseDueAt: c.responseDueAt,
        response: c.response ? { text: c.response.text, at: c.response.at } : null,
        resolution: c.resolution ? { outcome: c.resolution.outcome, outcomeLabel: outcomes.get(c.resolution.outcome) ?? c.resolution.outcome, summary: c.resolution.summary, at: c.resolution.at } : null,
        reopened: !!c.reopenedAt, appeals: c.appeals ?? 0 };
  }
  const api2 = {

    // ================= Temple staff side =================
    // 1b. The help desk records a complaint on a devotee's behalf (in person, by telephone or from a letter).
    async recordForDevotee(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'grievance.case.record');
      const { temple, place } = await core.ownTemple(op, [P.route]);
      const channel = typeof body.channel === 'string' && channels.has(body.channel) && body.channel !== 'public-web' ? body.channel : null;
      const f = intake(body);
      const invalid = f.invalid ?? (!channel ? 'invalid_channel' : null);
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const r = await guarded(op, place, temple.id, tx => create(tx, temple, f, op.at, { personId: op.actor.personId, role: op.actor.assignment!.role, channel: channel!, synthetic: op.actor.synthetic },
        (c, replayed) => event(op, 'allowed', place, c.id, { ...intakeFacts(c), ...(replayed ? { replayed: true } : {}) })));
      return { case: r.case, reference: r.case.number, accessCode: accessCode(r.case.id), replayed: r.replayed };
    },

    // Temple page: every case of the own temple with its deadline state; overdue cases for supervisors. Text is never in the list.
    async overview(session: string) {
      const op = await operation(session, 'grievance.register.read');
      const { temple, place } = await myTemple(op);
      const list = (await store.find('grievances', { institution: temple.id }, 20000)).sort((a, b) => b.seq - a.seq);
      const me = op.actor.personId;
      const route = canRoute(op, place), overseer = isOverseer(op, place);
      const rows = list.map(c => ({ ...restricted(c, op.at), mine: isAssignee(op, c), assignedByMe: c.assignee?.assignedBy === me, assignee: c.assignee?.personId ?? null }));
      // Overdue cases are listed for supervisors (help desk and temple oversight) and, for an officer, their own cases.
      const overdue = rows.filter(r => r.overdue && (route || overseer || r.mine));
      const module = await moduleOf(temple.id, 'grievances');
      await store.record(event(op, 'allowed', place, temple.id, { cases: list.length, overdue: overdue.length }));
      return { temple, place, now: op.at.toISOString(), personId: me, module: module.state, counts: caseCounts(list, op.at), cases: rows, overdue,
        can: { record: route && module.state === 'active', route, officer: isOfficer(op, place), oversee: overseer }, pending: grievancePending };
    },

    // Case drawer. Complaint text and the (masked) contact only for the help desk and the assigned officer; the full contact only on request
    // (`contact`), which is evidenced separately. The access code is shown again only to the person who recorded it, for 30 minutes.
    async caseDetail(session: string, id: string, view: { contact?: boolean; issued?: boolean } = {}) {
      const op = await operation(session, view.contact ? 'grievance.contact.read' : 'grievance.case.read');
      const c = await readable(op, id);
      const place = placeOf(c);
      const text = seesText(op, c);
      if (view.contact && (!text || !c.devotee.contact)) return refuse(op, text ? 'no_contact_recorded' : 'permission_denied', text ? 409 : 403, place, c.id, facts(c));
      const route = canRoute(op, place), mine = isAssignee(op, c);
      const issued = !!view.issued && c.receivedBy === op.actor.personId && op.at.getTime() - Date.parse(c.receivedAt) < 30 * 60_000;
      await store.record(event(op, 'allowed', place, c.id, { ...facts(c), status: c.status, textShown: text, ...(view.contact ? { contactKind: c.devotee.contact!.kind } : {}), ...(issued ? { accessCodeShown: true } : {}) }));
      const temple = (await options.registry.temple(c.institution))!;
      return {
        case: { ...restricted(c, op.at), version: c.version, receivedBy: c.receivedBy, receivedRole: c.receivedRole ?? null, triage: c.triage ?? null, assignee: c.assignee ?? null,
          previousAssignees: c.previousAssignees, history: c.history, contactErased: !!c.contactErasedAt,
          ...(text ? { description: c.description, devoteeName: c.devotee.name ?? null, contact: c.devotee.contact ? { kind: c.devotee.contact.kind, display: view.contact ? c.devotee.contact.value : maskContact(c.devotee.contact)! } : null,
            notes: c.notes, response: c.response ?? null, resolution: c.resolution ?? null } : {}) },
        textShown: text, accessCode: issued ? accessCode(c.id) : null, personId: op.actor.personId, now: op.at.toISOString(),
        officers: route && c.status !== 'resolved' ? await officers(temple, op.at) : [],
        events: await lineageEvents(c),
        can: { assign: route && c.status !== 'resolved', note: (route || mine) && c.status !== 'resolved', respond: mine && c.status === 'assigned', resolve: mine && c.status === 'responded',
          contact: text && !!c.devotee.contact } };
    },

    // 3. Triage and assignment (help desk): category, priority (deadline from intake), and an eligible grievance officer of the same temple.
    // `version` is the version the person saw: a case changed meanwhile is refused (case_changed) instead of being overwritten.
    async assign(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'grievance.case.assign');
      const doc = typeof body.case === 'string' && uuidPattern.test(body.case) ? await store.get('grievances', body.case) : null;
      await require(op, [P.route], doc ? placeOf(doc) : null, typeof body.case === 'string' ? body.case.slice(0, 64) : undefined);
      const c = doc!, place = placeOf(c), me = op.actor.personId;
      const category = typeof body.category === 'string' && categories.has(body.category) ? body.category : null;
      const priority = typeof body.priority === 'string' && (priorities as string[]).includes(body.priority) ? body.priority as Priority : null;
      const version = typeof body.version === 'number' ? body.version : typeof body.version === 'string' && /^\d{1,6}$/.test(body.version) ? Number(body.version) : null;
      const [personId, assignmentId] = typeof body.assignee === 'string' ? body.assignee.split('|') : [];
      const invalid = !category ? 'invalid_category' : !priority ? 'invalid_priority' : version === null ? 'version_required' : !personId || !assignmentId ? 'assignee_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, c.id, { ...facts(c), field: invalid });
      const temple = (await options.registry.temple(c.institution))!;
      const chosen = (await officers(temple, op.at)).find(x => x.personId === personId && x.assignmentId === assignmentId);
      if (!chosen) return refuse(op, 'assignee_not_eligible', 409, place, c.id, { ...facts(c), to: personId.slice(0, 80) });
      if (c.excludedOfficers?.includes(personId)) return refuse(op, 'appeal_needs_different_officer', 409, place, c.id, { ...facts(c), to: personId.slice(0, 80) });
      return guarded(op, place, c.id, async tx => {
        const fresh = (await tx.get('grievances', c.id))!;
        if (fresh.status === 'assigned' && fresh.assignee?.personId === personId && fresh.assignee.assignmentId === assignmentId && fresh.category === category && fresh.priority === priority) {
          await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(fresh), to: personId, replayed: true }));
          return { case: fresh, replayed: true };
        }
        if (fresh.status === 'resolved' || fresh.status === 'responded') throw new Refusal(fresh.status === 'resolved' ? 'case_resolved' : 'case_already_responded', 409, { ...facts(fresh), status: fresh.status });
        if (fresh.version !== version) throw new Refusal('case_changed', 409, { ...facts(fresh), status: fresh.status, seenVersion: version!, currentVersion: fresh.version });
        const at = op.at.toISOString();
        const assignee: GrievanceAssignee = { ...chosen, assignedBy: me, assignedByRole: op.actor.assignment!.role, at };
        if (fresh.excludedOfficers?.includes(personId)) throw new Refusal('appeal_needs_different_officer', 409, facts(fresh));
        const responseDueAt = new Date(Date.parse(fresh.reopenedAt ?? fresh.receivedAt) + hours(G.responseHours[priority!])).toISOString();
        const set = { status: 'assigned' as const, category: category!, priority: priority!, responseDueAt, assignee,
          triage: { by: me, role: op.actor.assignment!.role, at, category: category!, priority: priority! },
          previousAssignees: fresh.assignee ? [...fresh.previousAssignees, { ...fresh.assignee, until: at }] : fresh.previousAssignees, version: fresh.version + 1,
          history: [...fresh.history, entry(me, at, fresh.assignee ? 'reassigned' : 'assigned', { to: personId, priority: priority!, category: category! })] };
        if (!await tx.update('grievances', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(fresh), to: personId, assigneeRole: chosen.role, caseRef: chosen.caseRef, from: fresh.assignee?.personId ?? 'none',
          category: category!, priority: priority!, responseDueAt, recategorised: category !== fresh.category }));
        return { case: { ...fresh, ...set }, replayed: false };
      });
    },

    // Internal note (help desk or the assigned officer). Never shown to the devotee, never in evidence (only that a note was added).
    async addNote(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'grievance.case.note');
      const doc = typeof body.case === 'string' && uuidPattern.test(body.case) ? await store.get('grievances', body.case) : null;
      if (doc && !canRoute(op, placeOf(doc)) && !isAssignee(op, doc) && isOfficer(op, placeOf(doc))) return refuse(op, 'not_case_assignee', 403, placeOf(doc), doc.id, facts(doc));
      if (!doc || !isAssignee(op, doc)) await require(op, [P.route], doc ? placeOf(doc) : null, typeof body.case === 'string' ? body.case.slice(0, 64) : undefined);
      const c = doc!, place = placeOf(c);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const text = prose(body.text, 3, 1000);
      if (!requestKey || !text) return refuse(op, !requestKey ? 'request_key_required' : 'note_required', 400, place, c.id, facts(c));
      return guarded(op, place, c.id, async tx => {
        const fresh = (await tx.get('grievances', c.id))!;
        const same = fresh.notes.find(n => n.requestKey === requestKey);
        if (same) {
          if (same.text !== text || same.by !== op.actor.personId) throw new Refusal('request_key_reused', 409, facts(fresh));
          await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(fresh), notes: fresh.notes.length, replayed: true }));
          return { case: fresh, replayed: true };
        }
        if (fresh.status === 'resolved') throw new Refusal('case_resolved', 409, facts(fresh));
        const at = op.at.toISOString();
        const notes = [...fresh.notes, { id: randomUUID(), requestKey, by: op.actor.personId, role: op.actor.assignment!.role, at, text }];
        // Notes do not change the case version: they never conflict with a status change.
        if (!await tx.update('grievances', fresh.id, { version: fresh.version }, { notes })) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(fresh), notes: notes.length }));
        return { case: { ...fresh, notes }, replayed: false };
      });
    },

    // 4. The response shown to the devotee (assigned officer only, case-bound). Idempotent by request key; refused on a stale version.
    async respond(session: string, body: Record<string, unknown>) {
      return decideText(session, body, 'respond');
    },
    // 5. Resolution with an outcome and a summary shown to the devotee (assigned officer, after the response).
    async resolve(session: string, body: Record<string, unknown>) {
      return decideText(session, body, 'resolve');
    },

    // ================= Ministry side =================
    async ministryView(session: string) {
      const op = await operation(session, 'grievance.oversight.read');
      const { scope, temples } = await ministryTemples(op);
      const rows = await Promise.all(temples.map(async t => {
        const list = await store.find('grievances', { institution: t.id }, 20000);
        const module = await moduleOf(t.id, 'grievances');
        const change = (await store.find('changes', { templeId: t.id, module: 'grievances', status: 'pending' }, 1))[0] ?? null;
        return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode }, module: module.state, pendingChange: change,
          counts: caseCounts(list, op.at), overdue: list.map(c => restricted(c, op.at)).filter(c => c.overdue).sort((a, b) => b.hoursOverdue - a.hoursOverdue) };
      }));
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      const granted = grantedPermissions(op.actor.assignment!);
      return { scope, rows, now: op.at.toISOString(), personId: op.actor.personId, canPropose: granted.includes('registry.propose'), canDecide: granted.includes('registry.approve'), pending: grievancePending };
    },
    // One overdue (or late-answered) case of a temple in scope: restricted fields and its audit history (actions, outcomes and roles only).
    async ministryCase(session: string, id: string) {
      const op = await operation(session, 'grievance.oversight.case.read');
      const scope = ministryScope(op);
      const c = typeof id === 'string' && uuidPattern.test(id) ? await store.get('grievances', id) : null;
      const temple = c ? await options.registry.temple(c.institution) : null;
      const inScope = !!scope && !!temple && temple.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === temple.jurisdiction);
      if (!c || !inScope) return refuse(op, 'permission_denied', 403, undefined, undefined, { referenceDigest: createHash('sha256').update(String(id)).digest('hex').slice(0, 16) });
      const view = restricted(c, op.at);
      if (!view.missedDeadline) return refuse(op, 'case_not_overdue', 404, placeOf(c), c.id, facts(c));
      await store.record(event(op, 'allowed', placeOf(c), c.id, { ...facts(c), status: c.status }));
      const history = options.evidenceLog ? (await options.evidenceLog.all()).filter(e => e.institution === c.institution && e.record === c.id)
        .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, role: e.role ?? (e.actorType === 'anonymous' ? 'devotee (public page)' : null) })) : [];
      return { case: view, temple: { id: temple!.id, name: temple!.name, jurisdiction: temple!.jurisdiction }, history };
    },

    // ================= Retention sweep (GR-5) =================
    async purgeDue() {
      const now = clock(), cutoff = new Date(now.getTime() - G.retention.contactDays * 86_400_000).toISOString();
      const due = (await store.find('grievances', { status: 'resolved' }, 5000)).filter(c => c.resolution && c.resolution.at <= cutoff && (c.devotee.name || c.devotee.contact));
      let purged = 0;
      for (const c of due) {
        await store.transact(async tx => {
          const fresh = await tx.get('grievances', c.id);
          if (!fresh || !(fresh.devotee.name || fresh.devotee.contact)) return;
          const at = now.toISOString();
          if (!await tx.update('grievances', c.id, { version: fresh.version }, { devotee: {}, contactErasedAt: at, version: fresh.version + 1,
            history: [...fresh.history, entry('system', at, 'contact_erased', { rule: 'GR-5' })] })) throw new Retry();
          await tx.append({ actor: 'grievance-retention', actorType: 'service', action: 'grievance.contact.erase', outcome: 'allowed', institution: c.institution, jurisdiction: c.jurisdiction,
            record: c.id, correlation: randomUUID(), policyVersion: G.version, at: now, detail: { ...facts(c), rule: 'GR-5', retentionDays: G.retention.contactDays } });
          purged++;
        }).catch(error => { if (!(error instanceof Retry)) throw error; });
      }
      return purged;
    },
  };
  return { ...api1, ...api2 };

  // Response and resolution share the checks: the assigned officer, the right status, a request key (replays return the same result) and the
  // version the officer saw (a case reassigned or changed meanwhile is refused with case_changed).
  async function decideText(session: string, body: Record<string, unknown>, kind: 'respond' | 'resolve') {
    const op = await operation(session, 'grievance.case.' + kind);
    const doc = typeof body.case === 'string' && uuidPattern.test(body.case) ? await store.get('grievances', body.case) : null;
    if (doc && !isAssignee(op, doc) && (isOfficer(op, placeOf(doc)) || canRoute(op, placeOf(doc)))) return refuse(op, 'not_case_assignee', 403, placeOf(doc), doc.id, facts(doc));
    if (!doc || !isAssignee(op, doc)) await require(op, [P.resolve], doc ? placeOf(doc) : null, typeof body.case === 'string' ? body.case.slice(0, 64) : undefined, { caseId: doc?.assignee?.caseRef ?? 'unassigned' });
    const c = doc!, place = placeOf(c), me = op.actor.personId;
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    const version = typeof body.version === 'number' ? body.version : typeof body.version === 'string' && /^\d{1,6}$/.test(body.version) ? Number(body.version) : null;
    const text = kind === 'respond' ? prose(body.text, 10, 2000) : prose(body.summary, 10, 1000);
    const outcome = kind === 'resolve' ? (typeof body.outcome === 'string' && outcomes.has(body.outcome) ? body.outcome : null) : 'n/a';
    const invalid = !requestKey ? 'request_key_required' : version === null ? 'version_required' : !text ? (kind === 'respond' ? 'response_required' : 'summary_required') : !outcome ? 'invalid_outcome' : null;
    if (invalid) return refuse(op, invalid, 400, place, c.id, { ...facts(c), field: invalid });
    return guarded(op, place, c.id, async tx => {
      const fresh = (await tx.get('grievances', c.id))!;
      const done = kind === 'respond' ? fresh.response : fresh.resolution;
      if (done && done.requestKey === requestKey) {
        if (done.by !== me || (kind === 'respond' ? fresh.response!.text : fresh.resolution!.summary) !== text) throw new Refusal('request_key_reused', 409, facts(fresh));
        await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(fresh), replayed: true }));
        return { case: fresh, replayed: true };
      }
      const expected = kind === 'respond' ? 'assigned' : 'responded';
      if (fresh.status !== expected) {
        throw new Refusal(fresh.status === 'resolved' ? 'case_resolved' : kind === 'respond' && fresh.status === 'responded' ? 'case_already_responded' : kind === 'resolve' && fresh.status === 'assigned' ? 'response_required_first' : 'case_not_assigned', 409, { ...facts(fresh), status: fresh.status });
      }
      if (fresh.version !== version || fresh.assignee?.assignmentId !== op.actor.assignment?.id) throw new Refusal('case_changed', 409, { ...facts(fresh), seenVersion: version!, currentVersion: fresh.version });
      const at = op.at.toISOString(), role = op.actor.assignment!.role;
      const set = kind === 'respond'
        ? { status: 'responded' as const, response: { requestKey: requestKey!, text: text!, by: me, role, at, withinDeadline: at <= fresh.responseDueAt } }
        : { status: 'resolved' as const, resolution: { requestKey: requestKey!, outcome: outcome!, summary: text!, by: me, role, at } };
      const next = { ...set, version: fresh.version + 1, history: [...fresh.history, entry(me, at, kind === 'respond' ? 'responded' : 'resolved', kind === 'respond' ? { withinDeadline: at <= fresh.responseDueAt } : { outcome: outcome! })] };
      if (!await tx.update('grievances', fresh.id, { version: fresh.version, status: expected }, next)) throw new Retry();
      await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(fresh), ...(kind === 'respond' ? { withinDeadline: at <= fresh.responseDueAt, responseDueAt: fresh.responseDueAt } : { outcome: outcome! }) }));
      return { case: { ...fresh, ...next }, replayed: false };
    });
  }
  function ministryScope(op: Operation): RegistryScope | null {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => [...P.ministry, 'registry.propose', 'registry.approve'].includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  }
  async function ministryTemples(op: Operation) {
    const scope = ministryScope(op);
    if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
    return { scope, temples: (await options.registry.list(scope)).filter(t => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction)) };
  }
}
export type Grievances = ReturnType<typeof makeGrievances>;

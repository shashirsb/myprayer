// Identity & Access release acceptance: explicit RBAC matrix over the whole role catalog and every synthetic account.
// Source of truth for roles: docs "Pray | Roles and Responsibilities Blueprint" (s.1 governance, s.2 operations, s.3 decisions, s.4 access model,
// s.5 acceptance scenarios) as implemented in src/roles.ts. The synthetic accounts are the ones the development seed creates (dev/roster.ts):
// one persona per role, one requester persona per approving role, and the development-only super test user holding every role at every tenant.
// Set RBAC_MATRIX_OUT=/path/file.md to write the coverage matrix.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import test from 'node:test';
import { makeAccess } from '../src/access.ts';
import type { Account, Assignment, Providers, Session, Store } from '../src/access.ts';
import { credentialService, hashStaffPassword } from '../src/credentials.ts';
import type { CredentialStore } from '../src/credentials.ts';
import { memoryEvidence, verifyChain } from '../src/evidence.ts';
import { accessServer } from '../src/http.ts';
import { oversightFilter } from '../src/oversight.ts';
import type { OversightStore, TempleSummary } from '../src/oversight.ts';
import {
  allRoles, assignmentWorkspace, developmentAssignments, isAuthorityPermission, isMinistryRole, needsCase, needsStation, needsWorkOrder, roleTemplate,
} from '../src/roles.ts';
import { assignmentFor, buildRoster, placesFor, state, superAccountId, temples as syntheticTemples } from '../dev/roster.ts';

const catalog = [...new Set(allRoles().flatMap(role => [...roleTemplate(role)]))].sort();
const origin = 'https://portal.example.test';
const day = 86400000;

// ---- world ----
function build(options: { development?: boolean; devShortcut?: boolean } = {}) {
  const development = options.development ?? true;
  const roster = buildRoster();
  const accounts: Account[] = [...roster.personas.map(p => p.account as Account), roster.superUser as Account];
  const byId = new Map(accounts.map(a => [a.id, a]));
  let now = new Date();
  const sessions = new Map<string, Session>();
  const store: Store = {
    account: async id => byId.get(id) ?? null, async newAttempt() { return true; }, async consumeAttempt() { return null; },
    async newSession(s) { sessions.set(s.key, s); }, async session(k, d) { const v = sessions.get(k); return v && v.expiresAt > d ? v : null; },
    async rotateSession(k, s) { const v = sessions.get(k); if (!v) return false; sessions.delete(k); sessions.set(s.key, { ...v, ...s }); return true; },
    async deleteSession(k) { sessions.delete(k); }, async audit() {},
    async endSessions(id) { const a = byId.get(id); if (!a) return false; a.sessionEpoch = (a.sessionEpoch ?? 0) + 1; return true; },
    async addAssignment(id, assignment) { byId.get(id)?.assignments.push(assignment); return byId.has(id); },
    async revokeAssignment(id, aid) { const a = byId.get(id)?.assignments.find(x => x.id === aid); if (a) a.revoked = true; return !!a; },
    async expiredUnrecorded(at) {
      return accounts.filter(a => a.assignments.some(x => !x.revoked && !x.expiryRecorded && ((x.validUntil && x.validUntil <= at) || (x.contract && x.contract.endsOn <= at))));
    },
    async markExpiryRecorded(id, aid, value) {
      const a = byId.get(id)?.assignments.find(x => x.id === aid); if (!a) return false;
      if (value && a.expiryRecorded) return false;
      a.expiryRecorded = value; return true;
    },
  };
  const evidence = memoryEvidence();
  let n = 0;
  const access = makeAccess(store, {} as Providers, development, () => now, evidence, { devShortcut: options.devShortcut ?? true, newId: () => 'id' + (++n) });
  const signIn = async (accountId: string, assignmentId?: string) => {
    const { session } = await access.devSession(async () => ({ accountId, method: 'password' as const, receipt: 'r' + n++, authenticatedAt: now }));
    return assignmentId ? access.select(session, assignmentId) : session;
  };
  return { access, evidence, roster, byId, accounts, signIn, store, sessions, advance: (ms: number) => { now = new Date(now.getTime() + ms); }, now: () => now };
}
type World = ReturnType<typeof build>;
const place = (a: Assignment, p: string, extra: Record<string, unknown> = {}) => ({
  institution: a.institution, jurisdiction: a.jurisdiction, station: a.station, caseId: a.caseId, workOrderId: a.workOrderId,
  ...(isAuthorityPermission(p) ? { initiatorPersonId: 'someone-else', amountMinor: 1000 } : {}), ...extra,
});
async function status(call: () => Promise<unknown>): Promise<number> {
  try { await call(); return 200; } catch (e) { return (e as { status?: number }).status ?? 500; }
}

// ---- coverage ledger (becomes the report) ----
type Row = { role: string; workspace: string; permissions: number; inScopeAllowed: number; crossRoleDenied: number; scopeDenied: number; authorityDenied: number;
  stateDenied: number; revoked: number; switchParity: number; http: number };
const rows = new Map<string, Row>();
const row = (role: string): Row => { if (!rows.has(role)) rows.set(role, { role, workspace: assignmentWorkspace(role), permissions: roleTemplate(role).length, inScopeAllowed: 0, crossRoleDenied: 0, scopeDenied: 0, authorityDenied: 0, stateDenied: 0, revoked: 0, switchParity: 0, http: 0 }); return rows.get(role)!; };
const notes: string[] = [];
let authorizeCalls = 0;

// ---- 1. role catalog against the blueprint ----
test('catalog: every blueprint role template exists, project-core and unknown roles grant nothing, and every role has synthetic accounts', async () => {
  const roles = allRoles();
  // Blueprint s.4 "Role templates" mapped to the catalog. A name with no catalog role is a reported gap, never silently skipped.
  const starter: Record<string, string> = {
    'state oversight reader': 'state-oversight-reader', 'jurisdiction reviewer': 'jurisdiction-reviewer', 'sanctioner': 'sanctioner', 'governing-body member': 'committee-member',
    'external auditor': 'ministry-auditor', 'temple operating head': 'executive-officer', 'access administrator': 'access-administrator', 'module supervisor': 'module-supervisor',
    'cashier': 'cashier', 'print operator': 'print-operator', 'gate verifier': 'gate-verifier', 'accountant': 'accountant',
  };
  for (const [name, role] of Object.entries(starter)) assert.ok(roles.includes(role), 'blueprint template missing: ' + name);
  // Blueprint s.1/s.2 positions that map onto an existing role (the mapping is a documented assumption, not a new grant).
  const mapped: Record<string, string> = {
    'Department Secretariat': 'department-secretariat', 'HRI&CE Commissioner': 'hrice-commissioner', 'Rajya Dharmika Parishat member': 'state-parishat-member',
    'Deputy Commissioner': 'deputy-commissioner', 'Assistant Commissioner': 'assistant-commissioner', 'Zilla Dharmika Parishat member': 'district-parishat-member',
    'Inspector / field officer': 'inspector', 'Committee member': 'committee-member', 'Committee chair': 'committee-chair', 'Appointed administrator': 'appointed-administrator',
    'Executive Officer': 'executive-officer', 'Trustee': 'trustee', 'Independent auditor / enquiry officer': 'auditor', 'Registry operator': 'registry-operator',
    'Registry approver': 'registry-approver', 'Vendor roster sponsor': 'vendor-roster-sponsor', 'Temple sponsor': 'temple-sponsor', 'Grant approver': 'grant-approver',
    'Pradhana Archaka': 'ritual-lead', 'Archaka / ritual assistant': 'ritual-worker', 'Ticketing supervisor': 'ticketing-supervisor', 'Print operator': 'print-operator',
    'Helpdesk operator': 'helpdesk-operator', 'Gate / QR scanner': 'gate-verifier', 'Queue marshal / festival staff': 'crowd-worker', 'Donation counter staff': 'donation-counter-worker',
    'Hundi counting team': 'hundi-counter', 'Booking desk / check-in': 'accommodation-worker', 'Room supervisor': 'accommodation-supervisor', 'Housekeeping': 'housekeeper',
    'Kitchen lead': 'kitchen-lead', 'Cooks / serving staff': 'meal-worker', 'Maintenance supervisor': 'maintenance-supervisor', 'Technician / cleaner': 'maintenance-worker',
    'Works contractor': 'works-contractor', 'Authorised engineer': 'works-certifier', 'Storekeeper / asset custodian / estate clerk': 'asset-custodian', 'Independent valuer': 'asset-valuer',
    'Procurement officer': 'procurement-officer', 'Evaluation panel': 'evaluation-panel-member', 'Award sanctioner': 'procurement-sanctioner', 'Grievance officer': 'grievance-officer',
    'Volunteer': 'volunteer', 'Temple IT / central technical support': 'device-support', 'Photo enrolment operator': 'photo-enrollment-operator',
    'Ministry finance reviewer': 'ministry-finance-reviewer', 'Jurisdiction-level sanctioner': 'sanctioner',
  };
  for (const [position, role] of Object.entries(mapped)) assert.ok(roles.includes(role), 'blueprint position without a catalog role: ' + position);
  // Blueprint positions with no dedicated catalog role, each classified. None of these adds or widens a grant; the owner confirms the alias wording.
  //   alias-to-confirm : the blueprint's explicit duties for the position are exactly an existing role's permissions (an alias; owner confirms the name only)
  //   future-module    : the duties belong to a module that is not part of Wave 2 and the blueprint lists no portal permissions for the position
  const reconciled: { position: string; section: string; class: 'alias-to-confirm' | 'future-module'; coveredBy?: string; basis: string }[] = [
    { position: 'establishment clerk / roster coordinator', section: 's.2 Temple administration; s.3 "Invite staff or contractor"', class: 'alias-to-confirm', coveredBy: 'access-administrator',
      basis: 'duties "maintain named workforce records, verify rosters, propose assignments and offboard staff" = staff.roster.read, staff.invite, staff.assignment.propose, staff.offboard, staff.session.end' },
    { position: 'treasury liaison', section: 's.2 Finance and fund collection', class: 'future-module', basis: 'finance module (module 5 in the agreed order); the blueprint states no portal permission for this position' },
    { position: 'vendor coordinator', section: 's.2 Procurement and contracts', class: 'future-module', basis: 'procurement module (not yet scheduled); distinct from the Wave 2 vendor-roster-sponsor, which is the vendor side of the roster workflow' },
    { position: 'accessibility attendant', section: 's.2 Devotee help and grievances', class: 'future-module', basis: 'devotee-help module (not yet scheduled); "task-specific access" is not enumerated, so volunteer is not assumed' },
    { position: 'security guard', section: 's.2 Gate and crowd operations', class: 'future-module', basis: 'gate/crowd module (modules 2-4 ticketing journey); gate-verifier and crowd-worker already hold the enumerated duties' },
  ];
  for (const item of reconciled) if (item.coveredBy) assert.ok(roles.includes(item.coveredBy), item.position);
  assert.equal(reconciled.filter(item => item.class === 'alias-to-confirm').length, 1);
  assert.equal(reconciled.filter(item => item.class === 'future-module').length, 4);
  // The one Wave 2 alias really is the same permission set the blueprint lists for the duty.
  // staff.account.create: "Add a staff member" (a person with no access until a role is proposed and approved).
  // roster.confirm: the access administrator also confirms (the retired temple sponsor role, roles-simplify RS-5).
  assert.deepEqual([...roleTemplate('access-administrator')].sort(), ['roster.confirm', 'staff.account.create', 'staff.assignment.propose', 'staff.invite', 'staff.offboard', 'staff.roster.read', 'staff.session.end']);
  // Wave 2 (Identity & Access) roles the blueprint enumerates are all present: administration, grant approval, enrolment, vendor and temple sponsors, module supervisor, device support.
  for (const role of ['access-administrator', 'grant-approver', 'photo-enrollment-operator', 'vendor-roster-sponsor', 'temple-sponsor', 'module-supervisor', 'device-support']) assert.ok(roles.includes(role), role);
  notes.push(...reconciled.map(item => 'Blueprint position "' + item.position + '" (' + item.section + '): ' + (item.class === 'alias-to-confirm' ? 'alias of ' + item.coveredBy + ' pending owner confirmation of the name' : 'future module, no grant') + '. ' + item.basis));

  const every = new Set(roles);
  for (const role of roles) assert.ok(roleTemplate(role).length > 0 && roleTemplate(role).every(p => /^[a-z]+(\.[a-z]+)+$/.test(p)), role);
  assert.equal(roleTemplate('project-core').length, 0, 'project-core membership grants no operating permission (blueprint s.1)');
  assert.ok(!every.has('project-core'));
  assert.equal(roleTemplate('super-test-user').length, 0, 'there is no catalog role for the super test user: it selects ordinary assignments');
  assert.equal(roleTemplate('__proto__').length, 0);
  assert.equal(roleTemplate('constructor').length, 0);

  // Roles with no permission template grant nothing even when the stored assignment lists every permission.
  const w = build();
  const stray: Assignment[] = ['project-core', 'super-test-user', 'janitor', '__proto__', 'constructor'].map((role, i) => (
    { id: 'stray' + i, role, institution: 'syn-temple-a', jurisdiction: 'syn-dist-1', permissions: catalog, validFrom: new Date(w.now().getTime() - day) }));
  const account: Account = { id: 'stray', personId: 'stray', enabled: true, enrollment: null, synthetic: true, assignments: stray };
  w.byId.set('stray', account); w.accounts.push(account);
  for (const a of stray) {
    const session = await w.signIn('stray');
    assert.equal(await status(() => w.access.select(session, a.id)), 403, 'unknown or empty role must not be selectable: ' + a.role);
  }
  const bare = await w.signIn('stray');
  for (const p of catalog) assert.equal(await status(() => w.access.authorize(bare, p, { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1' })), 403);

  // Synthetic account coverage: a persona per role, a requester persona per approving role, and the super test user at every (role, tenant).
  const roster = w.roster;
  assert.equal(roster.personas.filter(p => p.kind === 'role').length, roles.length);
  for (const role of roles) assert.ok(roster.personas.some(p => p.kind === 'role' && p.role === role), 'no synthetic account for ' + role);
  for (const p of roster.personas.filter(p => p.kind === 'requester')) {
    const approver = roster.personas.find(x => x.kind === 'role' && x.role === p.forRole)!;
    assert.notEqual(p.account.personId, approver.account.personId);
  }
  for (const role of roles) for (const pl of placesFor(role)) {
    assert.ok(roster.superUser.assignments.some(a => a.role === role && a.institution === pl.institution && a.jurisdiction === pl.jurisdiction), 'super test user lacks ' + role + ' at ' + pl.institution);
  }
  assert.equal(roster.superUser.developmentTester, true);
  assert.equal(roster.personas.filter(p => p.account.developmentTester).length, 0, 'exactly one super test user (blueprint s.1)');
  assert.ok(roster.personas.every(p => p.account.synthetic === true && p.account.enrollment === null));
  assert.equal(superAccountId, 'development-tester');
});

// ---- 2. the matrix: every role x every permission, plus scope, authority and condition denials ----
test('matrix: for every role and every catalog permission, in-scope allow only for the role\'s own permissions; every scope and condition denial holds', async () => {
  const w = build();
  const roleRows: string[] = [];
  for (const persona of w.roster.personas.filter(p => p.kind === 'role')) {
    const role = persona.role; const r = row(role);
    const a = persona.account.assignments[0];
    const session = await w.signIn(persona.account.id, a.id);
    const profile = await w.access.profile(session);
    assert.equal(profile.active?.role, role);
    assert.equal(profile.active?.workspace, isMinistryRole(role) ? 'ministry' : 'temple');
    assert.deepEqual([...(profile.active?.permissions ?? [])].sort(), [...roleTemplate(role)].sort(), 'effective permissions are exactly the role template');
    const call = async (p: string, resource: Record<string, unknown>) => { authorizeCalls++; return status(() => w.access.authorize(session, p, resource as never)); };

    // (a) the whole catalog, in scope: allowed iff the role template contains it. Roles never combine with another role.
    for (const p of catalog) {
      const own = roleTemplate(role).includes(p);
      const got = await call(p, place(a, p));
      assert.equal(got, own ? 200 : 403, role + ' / ' + p + ' in scope should be ' + (own ? 'allowed' : 'denied'));
      if (own) r.inScopeAllowed++; else r.crossRoleDenied++;
    }
    for (const p of roleTemplate(role)) {
      const deny = async (label: string, resource: Record<string, unknown>, expected = 403) => {
        assert.equal(await call(p, resource), expected, role + ' / ' + p + ' / ' + label);
        if (expected === 403) r.scopeDenied++;
      };
      // (b) tenant and jurisdiction isolation
      if (p === 'oversight.jurisdiction.read') {
        await deny('other jurisdiction', place(a, p, { jurisdiction: 'syn-dist-2' }));
        await deny('no jurisdiction on request', place(a, p, { jurisdiction: undefined }));
        await deny('foreign jurisdiction name', place(a, p, { jurisdiction: 'syn-dist-9' }));
        // Jurisdiction-wide by design: a temple of the assigned jurisdiction is in scope whatever its institution.
        await deny('temple within the assigned jurisdiction', place(a, p, { institution: 'syn-temple-a' }), 200);
      } else if (role === 'deputy-commissioner' && p === 'staff.assignment.approve') {
        // Rule SA-1 (proposed): the synthetic first-hire instrument covers temples in the officer's own district only.
        await deny('temple within the assigned district (first hires)', place(a, p, { institution: 'syn-temple-z' }), 200);
        await deny('temple in another district', place(a, p, { institution: 'syn-temple-z', jurisdiction: a.jurisdiction === 'syn-dist-1' ? 'syn-dist-2' : 'syn-dist-1' }));
        await deny('no jurisdiction on request', place(a, p, { institution: 'syn-temple-z', jurisdiction: undefined }));
      } else {
        await deny('other institution', place(a, p, { institution: 'syn-temple-z' }));
        await deny('sibling temple', place(a, p, { institution: syntheticTemples.find(t => t.institution !== a.institution)?.institution ?? 'syn-temple-b' }));
        await deny('state scope used by a temple role or vice versa', place(a, p, { institution: a.institution === state ? 'syn-temple-a' : state }));
        if (a.jurisdiction !== undefined) {
          await deny('other jurisdiction', place(a, p, { jurisdiction: a.jurisdiction === 'syn-dist-1' ? 'syn-dist-2' : 'syn-dist-1' }));
          await deny('no jurisdiction on request', place(a, p, { jurisdiction: undefined }));
        }
      }
      // (c) assignment bindings: station, case and work order
      if (a.station !== undefined) { await deny('wrong station', place(a, p, { station: 'syn-counter-99' })); await deny('missing station', place(a, p, { station: undefined })); }
      if (a.caseId !== undefined && needsCase(p)) { await deny('other case', place(a, p, { caseId: 'syn-case-2' })); await deny('missing case', place(a, p, { caseId: undefined })); }
      // A standing permission held next to case permissions has no case dimension: the case binding must not block it.
      if (a.caseId !== undefined && !needsCase(p)) { await deny('standing permission without a case', place(a, p, { caseId: undefined }), 200); r.scopeDenied--; }
      if (a.workOrderId !== undefined) { await deny('other work order', place(a, p, { workOrderId: 'syn-wo-2' })); await deny('missing work order', place(a, p, { workOrderId: undefined })); }
      // (d) separation of duties and authority limits for approval-type permissions
      if (isAuthorityPermission(p)) {
        const authority = async (label: string, resource: Record<string, unknown>) => { assert.equal(await call(p, resource), 403, role + ' / ' + p + ' / ' + label); r.authorityDenied++; };
        await authority('self-initiated', place(a, p, { initiatorPersonId: persona.account.personId }));
        await authority('no initiator', place(a, p, { initiatorPersonId: undefined }));
        await authority('amount above the instrument limit', place(a, p, { amountMinor: 5_000_001 }));
        await authority('amount missing', place(a, p, { amountMinor: undefined }));
        await authority('amount negative', place(a, p, { amountMinor: -1 }));
        await authority('amount not a number', place(a, p, { amountMinor: '10' }));
        await authority('amount not an integer', place(a, p, { amountMinor: 10.5 }));
        assert.equal(await call(p, place(a, p, { amountMinor: 5_000_000 })), 200, 'amount exactly at the limit is within it');
        // The instrument itself: absent, expired, not yet valid, without a reference, or issued for another decision.
        const held = a.authority!; const at = w.now().getTime();
        const variants: [string, Assignment['authority']][] = [
          ['no instrument', undefined], ['expired instrument', held.map(g => ({ ...g, validUntil: new Date(at - 1000) }))],
          ['instrument not yet valid', held.map(g => ({ ...g, validFrom: new Date(at + day) }))], ['instrument without a reference', held.map(g => ({ ...g, reference: '' }))],
          ['instrument for another decision', held.map(g => ({ ...g, permission: 'unrelated.decision' }))],
        ];
        for (const [label, value] of variants) { a.authority = value; await authority(label, place(a, p)); }
        a.authority = held;
        assert.equal(await call(p, place(a, p)), 200, 'restored instrument works again');
      }
    }
    // (e) stripping a single permission from the assignment removes that permission only
    for (const p of roleTemplate(role)) {
      const keep = a.permissions; a.permissions = keep.filter(x => x !== p);
      assert.equal(await call(p, place(a, p)), 403, role + ' / ' + p + ' removed from the assignment');
      for (const other of keep.filter(x => x !== p)) assert.equal(await call(other, place(a, other)), 200, role + ' / ' + other + ' unaffected by removing ' + p);
      a.permissions = keep; r.stateDenied++;
    }
    roleRows.push(role);
  }
  assert.equal(roleRows.length, allRoles().length);
  // Evidence: every call that reached authorization with a valid session produced exactly one authorization event, and the chain verifies.
  const events = await w.evidence.all();
  assert.equal(events.filter(e => e.action.startsWith('authorize:')).length, authorizeCalls);
  assert.equal(verifyChain(events).ok, true);
  const denied = events.filter(e => e.action.startsWith('authorize:') && e.outcome === 'denied');
  const allowed = events.filter(e => e.action.startsWith('authorize:') && e.outcome === 'allowed');
  assert.ok(denied.length > allowed.length && allowed.length > 0);
  assert.ok(allowed.every(e => e.role && e.assignmentId && e.institution), 'allowed decisions carry role, assignment and institution');
  assert.ok(events.filter(e => e.action.startsWith('authorize:') && e.outcome === 'allowed' && isAuthorityPermission(e.action.slice(10))).every(e => e.detail?.authorityReference || (e as unknown as { authorityReference?: string }).authorityReference),
    'approval-type decisions carry the authority instrument reference');
  notes.push('Matrix authorization calls: ' + authorizeCalls + ' (allowed events ' + allowed.length + ', denied events ' + denied.length + ')');
});

// ---- 3. independent approval: requester and approver personas ----
test('independent approval: each approving role accepts its distinct requester, rejects itself, and holding both roles does not help', async () => {
  const w = build();
  let pairs = 0;
  for (const req of w.roster.personas.filter(p => p.kind === 'requester')) {
    const approver = w.roster.personas.find(p => p.kind === 'role' && p.role === req.forRole)!;
    const a = approver.account.assignments[0];
    const session = await w.signIn(approver.account.id, a.id);
    for (const p of roleTemplate(approver.role).filter(isAuthorityPermission)) {
      assert.equal(await status(() => w.access.authorize(session, p, place(a, p, { initiatorPersonId: req.account.personId }) as never)), 200, approver.role + ' / ' + p);
      assert.equal(await status(() => w.access.authorize(session, p, place(a, p, { initiatorPersonId: approver.account.personId }) as never)), 403);
      pairs++;
    }
    // The requester cannot approve, even though it initiated: it does not hold the approving permission.
    const rs = await w.signIn(req.account.id, req.account.assignments[0].id);
    for (const p of roleTemplate(approver.role).filter(isAuthorityPermission)) {
      if (!roleTemplate(req.role).includes(p)) assert.equal(await status(() => w.access.authorize(rs, p, place(req.account.assignments[0], p, { initiatorPersonId: req.account.personId }) as never)), 403);
    }
    // Holding both roles: still cannot approve what the same person initiated (blueprint s.5 "Cashier attempts to approve their own refund").
    const both: Account = { id: 'both-' + approver.role, personId: 'both-' + approver.role, enabled: true, enrollment: null, synthetic: true,
      assignments: [{ ...req.account.assignments[0], id: 'req' }, { ...a, id: 'app' }] };
    w.byId.set(both.id, both); w.accounts.push(both);
    const bs = await w.signIn(both.id, 'app');
    for (const p of roleTemplate(approver.role).filter(isAuthorityPermission)) {
      assert.equal(await status(() => w.access.authorize(bs, p, place(a, p, { initiatorPersonId: both.personId }) as never)), 403, 'dual role holder self-approval ' + approver.role);
    }
  }
  assert.ok(pairs >= 10);
  notes.push('Independent-approval pairs exercised: ' + pairs);
});

// ---- 4. grant / revoke / expiry ----
test('assignment state: not yet valid, expired, revoked, contract ended and roster inactive deny every permission of every role, and recover when restored', async () => {
  const w = build();
  for (const persona of w.roster.personas.filter(p => p.kind === 'role')) {
    const a = persona.account.assignments[0]; const r = row(persona.role);
    const session = await w.signIn(persona.account.id, a.id);
    const probe = async () => { const out: number[] = []; for (const p of roleTemplate(persona.role)) { authorizeCalls++; out.push(await status(() => w.access.authorize(session, p, place(a, p) as never))); } return out; };
    assert.ok((await probe()).every(s => s === 200), persona.role + ' baseline');
    const ok = <T>(label: string, mutate: () => void, restore: () => void) => async () => {
      mutate(); const got = await probe(); restore();
      assert.ok(got.every(s => s === 403 || s === 401), persona.role + ' ' + label + ' => ' + got.join());
      r.stateDenied += got.length;
    };
    const t = w.now().getTime(); const keep = { from: a.validFrom, until: a.validUntil, revoked: a.revoked, contract: a.contract };
    await ok('future start', () => { a.validFrom = new Date(t + day); }, () => { a.validFrom = keep.from; })();
    await ok('expired', () => { a.validUntil = new Date(t - 1000); }, () => { a.validUntil = keep.until; })();
    await ok('revoked', () => { a.revoked = true; }, () => { a.revoked = keep.revoked; })();
    const contract = { vendor: 'syn-vendor', rosterRef: 'ROSTER-1', sponsorInstitution: a.institution, endsOn: new Date(t + 30 * day), rosterActive: true, duties: ['x'] };
    a.contract = contract; assert.ok((await probe()).every(s => s === 200), persona.role + ' active contract');
    await ok('contract ended', () => { contract.endsOn = new Date(t - 1000); }, () => { contract.endsOn = new Date(t + 30 * day); })();
    await ok('roster entry inactive', () => { contract.rosterActive = false; }, () => { contract.rosterActive = true; })();
    a.contract = keep.contract;
    assert.ok((await probe()).every(s => s === 200), persona.role + ' recovers when restored');
    // Time passing closes the window by itself.
    a.validUntil = new Date(t + 1000);
    assert.ok((await probe()).every(s => s === 200));
    w.advance(2000);
    assert.ok((await probe()).every(s => s === 403), persona.role + ' window closes as the clock passes validUntil');
    a.validUntil = keep.until; a.validFrom = keep.from;
  }
});

test('revocation by an access administrator: temple roles are revoked and signed out immediately; other tenants, ministry roles, self and non-administrators cannot; evidence names actor, subject and reason', async () => {
  const w = build();
  const admin = w.roster.personas.find(p => p.role === 'access-administrator')!;
  const adminAssignment = admin.account.assignments[0];
  const adminSession = await w.signIn(admin.account.id, adminAssignment.id);
  // IA-G6: permanent removal is the EO's decision; the access administrator can only suspend. The EO does the removals below.
  const eoPersona = w.roster.personas.find(p => p.role === 'executive-officer' && p.account.assignments[0].institution === adminAssignment.institution)!;
  eoPersona.account.assignments[0].eoFinal = true; eoPersona.account.assignments[0].permissions = [...new Set([...eoPersona.account.assignments[0].permissions, 'staff.assignment.approve'])];   // temples run EO-final: the EO holds the grant approval (UR-2)
  const eoSession = await w.signIn(eoPersona.account.id, eoPersona.account.assignments[0].id);
  const roleAccount = (role: string) => w.roster.personas.find(p => p.kind === 'role' && p.role === role)!.account;
  const others = w.roster.personas.filter(p => p.kind === 'role' && p.role !== 'access-administrator');
  let revoked = 0; let refused = 0;
  const sessions = new Map<string, string>();
  for (const p of others) sessions.set(p.role, await w.signIn(p.account.id, p.account.assignments[0].id));
  for (const p of others) {
    const target = p.account.assignments[0]; const sameTemple = target.institution === adminAssignment.institution && target.jurisdiction === adminAssignment.jurisdiction;
    const byAdmin = await status(() => w.access.revokeAssignment(adminSession, p.account.id, target.id, 'offboarding'));
    if (sameTemple) assert.equal(byAdmin, 403, 'the access administrator cannot remove ' + p.role + ' (the EO decides)');
    const got = await status(() => w.access.revokeAssignment(eoSession, p.account.id, target.id, 'offboarding'));
    if (sameTemple && p.role === 'executive-officer') { assert.equal(got, 403, 'the EO cannot remove the EO seat (the District Commissioner does)'); refused++; continue; }
    if (sameTemple) {
      assert.equal(got, 200, 'EO should revoke ' + p.role); revoked++; row(p.role).revoked++;
      assert.equal(await status(() => w.access.profile(sessions.get(p.role)!)), 401, p.role + ' session ended');
      const again = await w.signIn(p.account.id);
      assert.equal(await status(() => w.access.select(again, target.id)), 403, p.role + ' cannot re-select a revoked assignment');
    } else {
      assert.equal(got, 403, p.role + ' belongs to another tenant (' + target.institution + ') and must not be revocable here'); refused++;
      assert.notEqual(target.revoked, true);
    }
  }
  assert.ok(revoked >= 30 && refused >= 8, revoked + ' revoked, ' + refused + ' refused');
  // Non-administrators, including the other temple's administrator, and self-revocation.
  const w2 = build();
  const cashier = w2.roster.personas.find(p => p.role === 'cashier')!;
  const victim = w2.roster.personas.find(p => p.role === 'print-operator')!;
  const cs = await w2.signIn(cashier.account.id, cashier.account.assignments[0].id);
  assert.equal(await status(() => w2.access.revokeAssignment(cs, victim.account.id, victim.account.assignments[0].id, 'offboarding')), 403);
  const admin2 = w2.roster.personas.find(p => p.role === 'access-administrator')!;
  const as2 = await w2.signIn(admin2.account.id, admin2.account.assignments[0].id);
  assert.equal(await status(() => w2.access.revokeAssignment(as2, admin2.account.id, admin2.account.assignments[0].id, 'offboarding')), 403, 'no self-revocation');
  assert.equal(await status(() => w2.access.revokeAssignment(as2, victim.account.id, victim.account.assignments[0].id, 'because' as never)), 400);
  // Another temple's administrator, built from the same role template at temple B.
  const adminB: Account = { id: 'admin-b', personId: 'admin-b', enabled: true, enrollment: null, synthetic: true, assignments: [assignmentFor('access-administrator', { institution: 'syn-temple-b', jurisdiction: 'syn-dist-1' })] };
  w2.byId.set(adminB.id, adminB); w2.accounts.push(adminB);
  const bs = await w2.signIn('admin-b', adminB.assignments[0].id);
  assert.equal(await status(() => w2.access.revokeAssignment(bs, victim.account.id, victim.account.assignments[0].id, 'offboarding')), 403);
  const ev = await w.evidence.all();
  const rev = ev.filter(e => e.action === 'assignment_revoked' && e.outcome === 'allowed');
  assert.equal(rev.length, revoked);
  assert.ok(rev.every(e => e.actor === eoPersona.account.personId && e.reason === 'offboarding' && e.detail?.subject), 'revocation evidence names actor, reason and subject');
  assert.equal(verifyChain(ev).ok, true);
  assert.ok(roleAccount('cashier'));
});

test('expiry evidence: each ended assignment of each role is recorded exactly once, concurrent sweeps do not duplicate, and contract end is distinguished', async () => {
  const w = build();
  const t = w.now().getTime();
  const personas = w.roster.personas.filter(p => p.kind === 'role');
  personas.forEach((p, i) => {
    const a = p.account.assignments[0];
    if (i % 2) a.validUntil = new Date(t + 500);
    else a.contract = { vendor: 'syn-vendor', rosterRef: 'R' + i, sponsorInstitution: a.institution, endsOn: new Date(t + 500), rosterActive: true, duties: ['x'] };
  });
  assert.equal((await w.access.sweepExpired()).recorded, 0, 'nothing has ended yet');
  w.advance(1000);
  const [x, y] = await Promise.all([w.access.sweepExpired(), w.access.sweepExpired()]);
  assert.equal(x.recorded + y.recorded, personas.length, 'exactly one event per assignment across concurrent sweeps');
  assert.equal((await w.access.sweepExpired()).recorded, 0, 'a repeat sweep records nothing');
  const events = (await w.evidence.all()).filter(e => e.action === 'assignment_expired');
  assert.equal(events.length, personas.length);
  assert.equal(new Set(events.map(e => e.assignmentId)).size, personas.length);
  assert.ok(events.every(e => e.actor === 'system:lifecycle'));
  assert.equal(events.filter(e => e.reason === 'contract_ended').length, Math.ceil(personas.length / 2));
  assert.equal(events.filter(e => e.reason === 'validity_ended').length, Math.floor(personas.length / 2));
  for (const e of events) { const owner = personas.find(p => p.account.assignments[0].id === e.assignmentId)!; assert.equal(e.role, owner.role); }
  assert.equal(verifyChain(await w.evidence.all()).ok, true);
});

test('shift binding: a shift-bound assignment is honoured, and a missing or other shift is denied', async () => {
  const w = build();
  const cashier = w.roster.personas.find(p => p.role === 'cashier')!;
  const a = cashier.account.assignments[0]; a.shift = 'morning';
  const s = await w.signIn(cashier.account.id, a.id);
  assert.equal(await status(() => w.access.authorize(s, 'ticket.issue', place(a, 'ticket.issue', { shift: 'morning' }) as never)), 200);
  assert.equal(await status(() => w.access.authorize(s, 'ticket.issue', place(a, 'ticket.issue', { shift: 'evening' }) as never)), 403);
  assert.equal(await status(() => w.access.authorize(s, 'ticket.issue', place(a, 'ticket.issue') as never)), 403);
});

// ---- 5. super test user: selector, switching, session scope, parity with regular accounts ----
test('super test user: no role until one is selected; each of the roles behaves exactly as the regular account; the previous context dies on every switch; the audit actor never changes', async () => {
  const w = build();
  const tester = w.roster.superUser;
  const first = await w.signIn(tester.id);
  const bare = await w.access.profile(first);
  assert.equal(bare.active, null);
  assert.equal(bare.assignments.length, tester.assignments.length);
  for (const p of catalog) assert.equal(await status(() => w.access.authorize(first, p, { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1' })), 403, 'blocked before a role is chosen: ' + p);
  assert.equal(await status(() => w.access.select(first, 'no-such-assignment')), 403);
  assert.equal(await status(() => w.access.select(first, 'cashier@temple-zz')), 403);

  let session = first; let switches = 0; let previous: string | null = null;
  const personaFor = (role: string) => w.roster.personas.find(p => p.kind === 'role' && p.role === role)!;
  for (const a of tester.assignments) {
    const next = await w.access.select(session, a.id); switches++;
    if (previous) assert.equal(await status(() => w.access.profile(previous!)), 401, 'the previous role context is invalid after a switch');
    assert.equal(await status(() => w.access.profile(session)), 401);
    previous = next; session = next;
    const profile = await w.access.profile(session);
    assert.equal(profile.active?.id, a.id);
    assert.equal(profile.active?.workspace, assignmentWorkspace(a.role));
    assert.deepEqual([...(profile.active?.permissions ?? [])].sort(), [...roleTemplate(a.role)].sort(), 'the selected assignment is the sole source of permissions');
    // Parity with a regular account that holds the same assignment at the same place.
    const regular = personaFor(a.role).account.assignments[0];
    const samePlace = regular.institution === a.institution && regular.jurisdiction === a.jurisdiction;
    for (const p of catalog) {
      authorizeCalls++;
      const got = await status(() => w.access.authorize(session, p, place(a, p) as never));
      assert.equal(got, roleTemplate(a.role).includes(p) ? 200 : 403, 'tester as ' + a.id + ' / ' + p);
      if (samePlace) {
        const rs = await w.signIn(personaFor(a.role).account.id, regular.id);
        assert.equal(got, await status(() => w.access.authorize(rs, p, place(regular, p) as never)), 'parity with regular account for ' + a.id + ' / ' + p);
      }
    }
    // Isolation from every other tenant and the permissions of every other role.
    const sibling = placesFor(a.role).find(pl => pl.institution !== a.institution || pl.jurisdiction !== a.jurisdiction);
    for (const p of roleTemplate(a.role)) {
      if (p === 'oversight.jurisdiction.read') {
        assert.equal(await status(() => w.access.authorize(session, p, place(a, p, { jurisdiction: a.jurisdiction === 'syn-dist-1' ? 'syn-dist-2' : 'syn-dist-1' }) as never)), 403);
      } else if (sibling) {
        // The tester also holds this role at another tenant, but only the selected one is in force.
        assert.equal(await status(() => w.access.authorize(session, p, place(a, p, { institution: sibling.institution, jurisdiction: sibling.jurisdiction }) as never)), sibling.institution === a.institution ? 403 : 403,
          'selected ' + a.id + ' must not act at ' + sibling.institution + ' / ' + sibling.jurisdiction);
      }
    }
    row(a.role).switchParity++;
  }
  assert.equal(switches, tester.assignments.length);
  // Audit actor is always the super test user; the simulated assignment is recorded on each switch.
  const events = await w.evidence.all();
  const selected = events.filter(e => e.action === 'assignment' && e.outcome === 'allowed' && e.actor === tester.personId);
  assert.equal(selected.length, switches);
  assert.ok(selected.every(e => e.actor === tester.personId), 'immutable audit actor');
  assert.deepEqual(selected.map(e => e.assignmentId), tester.assignments.map(a => a.id));
  assert.ok(events.filter(e => e.action.startsWith('authorize:')).every(e => e.actor === tester.personId || w.roster.personas.some(p => p.account.personId === e.actor)));
  assert.equal(verifyChain(events).ok, true);
  notes.push('Super test user switches exercised: ' + switches + ' assignments across ' + new Set(tester.assignments.map(a => a.role)).size + ' roles');
});

test('development-only: the tester account and role switch do not exist outside development, and the normal rules apply to tester actions', async () => {
  const prod = build({ development: false, devShortcut: true });
  for (const id of [superAccountId, 'syn-cashier']) assert.equal(await status(() => prod.signIn(id)), 404, id + ' has no shortcut sign-in outside development');
  const off = build({ development: true, devShortcut: false });
  assert.equal(await status(() => off.signIn(superAccountId)), 404, 'no shortcut sign-in unless explicitly enabled');
  // Separation of duties still binds the tester: it cannot approve something it initiated.
  const w = build();
  const t = w.roster.superUser;
  const approver = t.assignments.find(a => a.role === 'executive-officer')!;
  const s = await w.signIn(t.id, approver.id);
  assert.equal(await status(() => w.access.authorize(s, 'refund.approve', place(approver, 'refund.approve', { initiatorPersonId: t.personId }) as never)), 403);
  assert.equal(await status(() => w.access.authorize(s, 'refund.approve', place(approver, 'refund.approve', { initiatorPersonId: 'syn-accountant-requester' }) as never)), 200);
  // Disabled tester account.
  t.enabled = false;
  assert.equal(await status(() => w.signIn(t.id)), 403);
});

// ---- 6. HTTP: direct URL and API requests for every role ----
test('HTTP: direct URLs and APIs per role through the super test user and the real routes; unauthenticated, forged, cross-origin and wrong-method requests fail closed', async t => {
  const w = build();
  const roster = w.roster; const tester = roster.superUser;
  const hash = await hashStaffPassword('synthetic-http-test-password');
  const credential = { accountId: tester.id, login: 'tester', passwordHash: hash };
  const credStore: CredentialStore = { find: async (f, v) => (f === 'login' && v === 'tester' ? credential : null), async limit() { return true; }, async issue() {}, async consume() { return null; } };
  const summaries: TempleSummary[] = [
    { id: 't1', name: 'Alpha Temple', institution: 'syn-temple-a', jurisdiction: 'syn-dist-1', stateScope: state, inspection: 'Due', exceptions: 1 },
    { id: 't2', name: 'Beta Temple', institution: 'syn-temple-b', jurisdiction: 'syn-dist-1', stateScope: state, inspection: 'Current', exceptions: 0 },
    { id: 't3', name: 'Gamma Temple', institution: 'syn-temple-c', jurisdiction: 'syn-dist-2', stateScope: state, inspection: 'Current', exceptions: 0 },
  ];
  const oversight: OversightStore = { async list(assignment) { const f = oversightFilter(assignment); return f ? summaries.filter(s => Object.entries(f).every(([k, v]) => s[k as keyof TempleSummary] === v)) : []; } };
  const server = accessServer(w.access, origin, oversight, credentialService(credStore, 'k'.repeat(40), true, w.now), true, w.evidence).listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  const post = (path: string, body: unknown, cookie = '', o = origin) => fetch(base + path, { method: 'POST', headers: { origin: o, cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const get = (path: string, cookie = '') => fetch(base + path, { headers: { cookie }, redirect: 'manual' });
  const cookieOf = (r: Response) => r.headers.getSetCookie().find(h => h.startsWith('__Host-myp_session='))!.split(';')[0];

  // Unauthenticated, forged and role-less requests.
  const routes = ['/temple', '/ministry', '/audit', '/v1/audit/events', '/v1/audit/pack', '/v1/session', '/ministry/districts', '/temple/access/ticket'];
  const forged = '__Host-myp_session=' + 'x'.repeat(43);
  for (const r of routes) { assert.equal((await get(r)).status, 401, r + ' without a session'); assert.equal((await get(r, forged)).status, 401, r + ' with a forged session'); }
  assert.equal((await post('/v1/access/check', { permission: 'ticket.issue', institution: 'syn-temple-a' }, forged)).status, 401);
  assert.equal((await post('/v1/assignment', { assignment: 'cashier@temple-a' }, forged)).status, 401);
  assert.equal((await post('/v1/dev/sign-in', { login: 'tester', password: 'wrong-password-value' })).status, 401);
  assert.equal((await post('/v1/dev/sign-in', { login: 'tester', password: 'synthetic-http-test-password' }, '', 'https://elsewhere.example.test')).status, 403, 'cross-origin POST refused');
  const signed = await post('/v1/dev/sign-in', { login: 'tester', password: 'synthetic-http-test-password' });
  assert.equal(signed.status, 200);
  assert.deepEqual(await signed.json(), { needsAssignment: true });
  let cookie = cookieOf(signed);
  for (const r of routes.filter(r => r !== '/v1/session')) assert.equal((await get(r, cookie)).status, 403, r + ' before a role is chosen');
  assert.equal((await get('/v1/session', cookie)).status, 200);
  assert.equal((await post('/v1/access/check', { permission: 'ticket.issue', institution: 'syn-temple-a' }, cookie)).status, 403);
  assert.equal((await fetch(base + '/temple', { method: 'POST', headers: { origin, cookie } })).status, 404, 'wrong method');
  assert.equal((await post('/v1/assignment', { assignment: 'does-not-exist' }, cookie)).status, 403);

  let requests = 0;
  for (const a of tester.assignments) {
    const role = a.role; const template = roleTemplate(role); const r = row(role);
    const chosen = await post('/v1/assignment', { assignment: a.id }, cookie);
    assert.equal(chosen.status, 200, 'select ' + a.id);
    const stale = cookie; cookie = cookieOf(chosen);
    assert.equal((await get('/v1/session', stale)).status, 401, 'old session context is dead after switching to ' + a.id);
    const ministry = isMinistryRole(role);
    const expect = (path: string, ok: boolean, label = '') => get(path, cookie).then(res => { requests++; r.http++; assert.equal(res.status, ok ? 200 : 403, role + ' ' + a.id + ' ' + path + label); return res; });
    await expect('/temple', !ministry);
    await expect('/ministry', ministry);
    await expect('/ministry/districts', ministry);
    await expect('/audit', template.includes('audit.read'));
    await expect('/v1/audit/events', template.includes('audit.read'));
    await expect('/v1/audit/pack', template.includes('audit.export'));
    const session = await (await get('/v1/session', cookie)).json() as { active: { role: string; workspace: string; permissions: string[] } };
    assert.equal(session.active.role, role); assert.equal(session.active.workspace, ministry ? 'ministry' : 'temple');
    assert.deepEqual([...session.active.permissions].sort(), [...template].sort());
    // Direct API probe of every permission: the endpoint carries institution and station only, so jurisdiction-, case-, work-order- and
    // approval-bound permissions fail closed through it (reported). Out-of-scope institution is always denied.
    for (const p of catalog) {
      const inTemplate = template.includes(p);
      const reachable = inTemplate && a.jurisdiction === undefined && a.shift === undefined && !needsCase(p) && !needsWorkOrder(role) && !isAuthorityPermission(p);
      const near = await post('/v1/access/check', { permission: p, institution: a.institution, ...(a.station ? { station: a.station } : {}) }, cookie);
      assert.equal(near.status, reachable ? 200 : 403, role + ' ' + a.id + ' API ' + p); requests++; r.http++;
      if (inTemplate) {
        const far = await post('/v1/access/check', { permission: p, institution: 'syn-temple-z', ...(a.station ? { station: a.station } : {}) }, cookie);
        assert.equal(far.status, 403, role + ' API out-of-scope ' + p); requests++;
        if (needsStation(p) && a.station) assert.equal((await post('/v1/access/check', { permission: p, institution: a.institution, station: 'syn-counter-99' }, cookie)).status, 403);
      }
    }
    // The district view lists exactly the temples the assignment may see (jurisdiction read: its district; state read: all; neither: none).
    if (ministry) {
      const html = await (await get('/ministry/districts', cookie)).text();
      const visible = template.includes('oversight.jurisdiction.read') && a.jurisdiction ? summaries.filter(s => s.jurisdiction === a.jurisdiction)
        : template.includes('oversight.state.read') ? summaries.filter(s => !a.jurisdiction || s.jurisdiction === a.jurisdiction) : [];
      for (const s of summaries) assert.equal(html.includes(s.name), visible.includes(s), role + ' ' + a.id + ' district list for ' + s.name);
    } else {
      assert.ok(!(await (await get('/temple', cookie)).text()).includes('Alpha Temple'), 'temple roles never receive the district list');
    }
    assert.equal((await get('/v1/audit/pack', stale)).status, 401);
  }
  assert.equal((await post('/v1/sign-out', {}, cookie)).status, 200);
  assert.equal((await get('/v1/session', cookie)).status, 401);
  notes.push('HTTP requests exercised against the real routes: ' + requests);
});

// ---- 6b. HTTP sign-in and session for every ordinary synthetic account ----
// Authentication coverage (can this identity sign in, hold exactly its own session, and is it isolated from every other identity) is kept apart from
// RBAC coverage (what the assignment allows), although both are asserted per account. The development shortcut is the only first factor that exists
// for these accounts: they have no enrolled reference photo, so the full password + camera path is refused for them by design (asserted below).
async function httpFor(t: test.TestContext, w: World, fullAuth: boolean, logins: Record<string, string>, oversight?: OversightStore) {
  const hash = await hashStaffPassword('synthetic-http-test-password');
  const credStore: CredentialStore = { find: async (f, v) => (f === 'login' && logins[v] ? { accountId: logins[v], login: v, passwordHash: hash } : null), async limit() { return true; }, async issue() {}, async consume() { return null; } };
  const server = accessServer(w.access, origin, oversight, credentialService(credStore, 'k'.repeat(40), true, w.now), false, w.evidence).listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  void fullAuth;
  return {
    post: (path: string, body: unknown, cookie = '') => fetch(base + path, { method: 'POST', headers: { origin, cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    get: (path: string, cookie = '') => fetch(base + path, { headers: { cookie }, redirect: 'manual' }),
    cookieOf: (r: Response) => r.headers.getSetCookie().find(h => h.startsWith('__Host-myp_session='))?.split(';')[0] ?? '',
  };
}

test('HTTP accounts: every ordinary synthetic account (role and requester personas) signs in over HTTP, holds only its own assignment and identity, and sees exactly its own routes and APIs', async t => {
  const w = build();
  const personas = w.roster.personas;
  const logins = Object.fromEntries(personas.map(p => [p.login, p.account.id]));
  const summaries: TempleSummary[] = w.roster.temples.map(x => ({ id: x.id, name: x.name, institution: x.institution, jurisdiction: x.jurisdiction, stateScope: x.stateScope, inspection: x.inspection, exceptions: x.exceptions }));
  const oversight: OversightStore = { async list(assignment) { const f = oversightFilter(assignment); return f ? summaries.filter(x => Object.entries(f).every(([k, v]) => x[k as keyof TempleSummary] === v)) : []; } };
  const http = await httpFor(t, w, false, logins, oversight);
  const foreign = w.roster.superUser.assignments.filter(a => a.role === 'cashier' || a.role === 'state-oversight-reader').map(a => a.id);
  let accounts = 0; let requesters = 0; let requests = 0; const identities = new Set<string>();
  for (const persona of personas) {
    const a = persona.account.assignments[0]; const role = persona.role; const template = roleTemplate(role); const r = row(role);
    const ministry = isMinistryRole(role);
    // --- authentication ---
    assert.equal((await http.post('/v1/dev/sign-in', { login: persona.login, password: 'wrong-password-value' })).status, 401, persona.login);
    assert.equal((await http.post('/v1/dev/sign-in', { login: persona.login.toUpperCase() + '-x', password: 'synthetic-http-test-password' })).status, 401);
    const signed = await http.post('/v1/dev/sign-in', { login: persona.login, password: 'synthetic-http-test-password' });
    // OM-1 (Shashi 2026-12-19): one place, so no job picker: the session starts on the account's own (only) assignment. The pre-selection
    // refusals are covered where a person has two places (test/one-menu.test.ts).
    assert.equal(signed.status, 200, persona.login); assert.deepEqual(await signed.json(), { needsAssignment: false });
    let cookie = http.cookieOf(signed); assert.ok(cookie);
    const bare = await (await http.get('/v1/session', cookie)).json() as { active: { id: string }; assignments: { id: string; role: string }[] };
    assert.equal(bare.active.id, a.id); assert.deepEqual(bare.assignments.map(x => x.id), [a.id]); assert.equal(bare.assignments[0].role, role);
    // Another identity's assignment cannot be taken, and an unknown one cannot either.
    for (const id of [...foreign, 'no-such-assignment']) if (id !== a.id) assert.equal((await http.post('/v1/assignment', { assignment: id }, cookie)).status, 403, persona.login + ' must not select ' + id);
    // --- the intended assignment ---
    const chosen = await http.post('/v1/assignment', { assignment: a.id }, cookie);
    assert.equal(chosen.status, 200); const stale = cookie; cookie = http.cookieOf(chosen);
    assert.equal((await http.get('/v1/session', stale)).status, 401, 'the pre-selection session is dead');
    const active = (await (await http.get('/v1/session', cookie)).json() as { active: { id: string; role: string; workspace: string; permissions: string[]; institution: string } }).active;
    assert.equal(active.id, a.id); assert.equal(active.role, role); assert.equal(active.workspace, ministry ? 'ministry' : 'temple'); assert.equal(active.institution, a.institution);
    assert.deepEqual([...active.permissions].sort(), [...template].sort());
    // --- RBAC through the account's own session: workspace routes, audit routes, representative API allow and deny ---
    const want = async (path: string, ok: boolean) => { requests++; r.http++; assert.equal((await http.get(path, cookie)).status, ok ? 200 : 403, persona.login + ' ' + path); };
    await want('/temple', !ministry); await want('/ministry', ministry); await want('/ministry/districts', ministry);
    await want('/audit', template.includes('audit.read')); await want('/v1/audit/events', template.includes('audit.read')); await want('/v1/audit/pack', template.includes('audit.export'));
    if (ministry) {
      const html = await (await http.get('/ministry/districts', cookie)).text();
      const visible = template.includes('oversight.jurisdiction.read') && a.jurisdiction ? summaries.filter(x => x.jurisdiction === a.jurisdiction)
        : template.includes('oversight.state.read') ? summaries.filter(x => !a.jurisdiction || x.jurisdiction === a.jurisdiction) : [];
      for (const x of summaries) assert.equal(html.includes(x.name), visible.includes(x), persona.login + ' district list for ' + x.name);
    }
    const station = a.station ? { station: a.station } : {};
    const outside = catalog.find(p => !template.includes(p))!;
    for (const p of template) {
      const reachable = a.jurisdiction === undefined && a.shift === undefined && !needsCase(p) && !needsWorkOrder(role) && !isAuthorityPermission(p);
      assert.equal((await http.post('/v1/access/check', { permission: p, institution: a.institution, ...station }, cookie)).status, reachable ? 200 : 403, persona.login + ' API ' + p);
      assert.equal((await http.post('/v1/access/check', { permission: p, institution: 'syn-temple-z', ...station }, cookie)).status, 403);
      requests += 2; r.http += 2;
    }
    assert.equal((await http.post('/v1/access/check', { permission: outside, institution: a.institution, ...station }, cookie)).status, 403, persona.login + ' permission of another role');
    if (a.station) assert.equal((await http.post('/v1/access/check', { permission: template.find(needsStation) ?? template[0], institution: a.institution, station: 'syn-counter-99' }, cookie)).status, 403);
    // Session scope: signing out ends exactly this session.
    assert.equal((await http.post('/v1/sign-out', {}, cookie)).status, 200);
    assert.equal((await http.get('/v1/session', cookie)).status, 401);
    accounts++; if (persona.kind === 'requester') requesters++; identities.add(persona.account.personId);
  }
  assert.equal(accounts, personas.length); assert.equal(identities.size, personas.length, 'every account is its own identity');
  // Evidence is attributed to each account's own identity, never to the tester.
  const events = await w.evidence.all();
  for (const persona of personas) {
    assert.ok(events.some(e => e.action === 'assignment' && e.outcome === 'allowed' && e.actor === persona.account.personId && e.assignmentId === persona.account.assignments[0].id), 'selection evidence for ' + persona.login);
  }
  assert.ok(!events.some(e => e.actor === superAccountId), 'ordinary accounts never act as the super test user');
  assert.equal(verifyChain(events).ok, true);
  notes.push('HTTP accounts: ' + accounts + ' ordinary synthetic accounts (' + (accounts - requesters) + ' role personas, ' + requesters + ' requester personas), ' + requests + ' route/API requests over their own sessions');
});

test('HTTP sign-in uses the one test clock: real elapsed time cannot make a first-factor proof "future" or stale, so the result does not depend on machine speed', async t => {
  // Regression for a timing flake: the credential service used the wall clock while access used the frozen world clock, so once real time passed the frozen clock
  // (about 5s in a slow run) the proof failed access.ts' authenticatedAt <= now check and sign-in returned 401 instead of the photo step's 403.
  const w = build({ development: true, devShortcut: false });
  const persona = w.roster.personas[0];
  const http = await httpFor(t, w, true, { [persona.login]: persona.account.id });
  const before = w.now().getTime();
  await new Promise(resolve => setTimeout(resolve, 1200));   // real time passes; the world clock does not
  assert.equal(w.now().getTime(), before);
  for (let i = 0; i < 3; i++) {
    const r = await http.post('/v1/password', { login: persona.login, password: 'synthetic-http-test-password' });
    assert.equal(r.status, 403); assert.equal((await r.json() as { error?: string }).error, 'photo_enrollment_required');
  }
  w.advance(3_600_000);   // the world clock may move on explicitly, and the proof is still stamped by that same clock
  const later = await http.post('/v1/password', { login: persona.login, password: 'synthetic-http-test-password' });
  assert.equal(later.status, 403); assert.equal((await later.json() as { error?: string }).error, 'photo_enrollment_required');
});

test('HTTP accounts (authentication only): the full password + camera path is refused for ordinary synthetic accounts, which have no enrolled reference photo; no session is issued', async t => {
  const w = build({ development: true, devShortcut: false });
  const personas = w.roster.personas;
  const http = await httpFor(t, w, true, Object.fromEntries(personas.map(p => [p.login, p.account.id])));
  let refused = 0;
  for (const persona of personas) {
    const r = await http.post('/v1/password', { login: persona.login, password: 'synthetic-http-test-password' });
    assert.equal(r.status, 403, persona.login + ' first factor passes, then the photo step is refused: no enrolled reference photo');
    assert.equal((await r.json() as { error?: string }).error, 'photo_enrollment_required');
    assert.equal(http.cookieOf(r), '', 'no session cookie');
    assert.equal((await http.post('/v1/dev/sign-in', { login: persona.login, password: 'synthetic-http-test-password' })).status, 404, 'no shortcut sign-in unless the launcher enables it');
    refused++;
  }
  assert.equal(refused, personas.length);
  assert.ok(personas.every(p => p.account.enrollment === null));
  notes.push('Full-auth sign-in for ordinary synthetic accounts is genuinely infeasible without a real enrolled reference photo and camera: asserted as refused for all ' + refused + ' accounts (needs the owner\'s Mac with camera enrolment, at cutover)');
});

test('HTTP: the audit routes are scoped to the auditor\'s assignment and exports are themselves evidenced', async t => {
  const w = build();
  const roster = w.roster;
  const server = accessServer(w.access, origin, undefined, undefined, true, w.evidence).listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  // Seed distinct institutions into the chain through ordinary denied checks by two cashiers at two temples.
  const cashiers = roster.superUser.assignments.filter(a => a.role === 'cashier');
  for (const a of cashiers) { const s = await w.signIn(roster.superUser.id, a.id); await status(() => w.access.authorize(s, 'refund.approve', place(a, 'ticket.issue') as never)); }
  for (const role of ['ministry-auditor', 'auditor']) {
    const a = roster.superUser.assignments.find(x => x.role === role)!;
    const s = await w.signIn(roster.superUser.id, a.id);
    const events = await (await fetch(base + '/v1/audit/events', { headers: { cookie: '__Host-myp_session=' + s } })).json() as { chainOk: boolean; events: { institution?: string }[] };
    assert.equal(events.chainOk, true);
    assert.ok(events.events.length > 0 && events.events.every(e => e.institution === a.institution || e.institution === undefined || e.institution === a.institution), role + ' sees only its own institution');
    const pack = await fetch(base + '/v1/audit/pack', { headers: { cookie: '__Host-myp_session=' + s } });
    assert.equal(pack.status, 200); assert.match(pack.headers.get('content-disposition') ?? '', /attachment/);
  }
  const log = await w.evidence.all();
  assert.ok(log.some(e => e.action === 'audit.read' && e.outcome === 'allowed'));
  assert.ok(log.some(e => e.action === 'audit.export' && e.outcome === 'allowed'));
});

// ---- report ----
test('matrix report', async t => {
  const out = process.env.RBAC_MATRIX_OUT;
  const lines = ['| Role | Workspace | Perms | In-scope allow | Cross-role deny | Scope deny | Approval deny | State/strip deny | Revocation | Switch parity | HTTP |', '|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const role of allRoles()) {
    const r = row(role);
    lines.push(`| ${role} | ${r.workspace} | ${r.permissions} | ${r.inScopeAllowed} | ${r.crossRoleDenied} | ${r.scopeDenied} | ${r.authorityDenied} | ${r.stateDenied} | ${r.revoked ? 'yes' : 'n/a'} | ${r.switchParity} | ${r.http} |`);
  }
  const text = lines.join('\n') + '\n\n' + notes.map(n => '- ' + n).join('\n') + '\n';
  if (out) await writeFile(out, text);
  const covered = allRoles().filter(role => { const r = row(role); return r.inScopeAllowed > 0 && r.crossRoleDenied > 0 && r.scopeDenied > 0 && r.stateDenied > 0 && r.switchParity > 0 && r.http > 0; });
  t.diagnostic(allRoles().length + ' roles, ' + catalog.length + ' permissions, ' + covered.length + ' roles with every dimension covered');
  assert.deepEqual(allRoles().filter(role => !covered.includes(role)), [], 'untested role dimensions are failures, not silent gaps');
});

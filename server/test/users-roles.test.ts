// Users & Roles redesign (UR-1..3, Shashi 2026-12-18): the access administrator changes their own roles (the EO approves), the EO's own
// changes work at once, the EO can remove roles, and the new pages tell the administrator how to do each job.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeAccess } from '../src/access.ts';
import type { Account, Assignment, Providers, RosterRequest, Session, Store } from '../src/access.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { roleTemplate } from '../src/roles.ts';
import { usersPage, personPage, addPersonPage } from '../src/users-page.ts';

const t0 = new Date('2026-12-13T10:00:00Z');
const day = 86400000;
const instrument = (permission: string, extra = {}) => ({ reference: 'SYN-ORDER-' + permission, permission, validFrom: new Date(t0.getTime() - day), validUntil: new Date(t0.getTime() + 60 * day), ...extra });
const person = (id: string, ...assignments: Assignment[]): Account => ({ id, personId: id, enabled: true, enrollment: null, synthetic: true, assignments });
const asg = (id: string, role: string, institution: string, permissions: string[], extra: Partial<Assignment> = {}): Assignment =>
  ({ id, role, institution, permissions, validFrom: new Date(t0.getTime() - day), ...extra });
const maker = () => person('admin', asg('admin@new', 'access-administrator', 'temple-new', [...roleTemplate('access-administrator')], { jurisdiction: 'dist-1' }));
const dc = (id: string, district: string) => person(id, asg('dc@' + district, 'deputy-commissioner', 'state', ['oversight.jurisdiction.read', 'staff.assignment.approve'],
  { jurisdiction: district, authority: [instrument('staff.assignment.approve', { jurisdictions: [district] })] }));

function world(accounts: Account[]) {
  const byId = new Map(accounts.map(a => [a.id, a]));
  const sessions = new Map<string, Session>();
  const requests = new Map<string, RosterRequest>();
  const logins = new Set<string>();
  const ended: string[] = [];
  const store: Store = {
    account: async id => byId.get(id) ?? null, async newAttempt() { return true; }, async consumeAttempt() { return null; },
    async newSession(s) { sessions.set(s.key, s); }, async session(k, d) { const v = sessions.get(k); return v && v.expiresAt > d ? v : null; },
    async rotateSession(k, s) { const v = sessions.get(k); if (!v) return false; sessions.delete(k); sessions.set(s.key, { ...v, ...s }); return true; },
    async deleteSession(k) { sessions.delete(k); }, async audit() {},
    async addAssignment(id, assignment) { const a = byId.get(id); if (!a) return false; if (!a.assignments.some(x => x.id === assignment.id)) a.assignments.push(assignment); return true; },
    async putRequest(r) { const same = [...requests.values()].find(x => x.key === r.key); if (same) return same; requests.set(r.id, { ...r }); return r; },
    async request(id) { return requests.get(id) ?? null; },
    async moveRequest(id, from, patch) { const r = requests.get(id); if (!r || !from.includes(r.state)) return null; Object.assign(r, patch); return r; },
    async holders(permission) { return [...byId.values()].filter(a => a.enabled && a.assignments.some(x => x.permissions.includes(permission))); },
    async requestsAt(institution) { return [...requests.values()].filter(r => r.institution === institution); },
    async staffAt(institution) { return [...byId.values()].filter(a => a.assignments.some(x => x.institution === institution)); },
    async setEnrollment(id, reference) {
      const account = byId.get(id);
      if (!account || account.enrollment) return false;
      account.enrollment = reference;
      return true;
    },
    async createAccount(account) { if (byId.has(account.id) || [...byId.values()].some(a => a.personId === account.personId)) return false; byId.set(account.id, account); return true; },
    async recruitsAt(institution) { return [...byId.values()].filter(a => a.homeInstitution === institution); },
    async revokeAssignment(id, assignmentId) { const x = byId.get(id)?.assignments.find(a => a.id === assignmentId); if (!x) return false; x.revoked = true; return true; },
    async endSessions(id) { ended.push(id); return true; },
    async firstHires(jurisdiction) { return [...requests.values()].filter(r => r.ministryReview && r.eoApprovedBy && r.jurisdiction === jurisdiction); },
  };
  let n = 0;
  const access = makeAccess(store, {} as Providers, true, () => t0, memoryEvidence(), { devShortcut: true, newId: () => 'id' + (++n) });
  const signIn = async (accountId: string, assignmentId: string) => {
    const { session } = await access.devSession(async () => ({ accountId, method: 'password' as const, receipt: 'r' + n++, authenticatedAt: t0 }));
    return access.select(session, assignmentId);
  };
  const setPassword = async (_id: string, login: string) => { if (logins.has(login)) return false; logins.add(login); return true; };
  return { access, byId, requests, signIn, setPassword, ended };
}
const proposal = (subjectAccountId: string, role: string, permissions: string[], extra = {}) =>
  ({ key: 'key-' + subjectAccountId + '-' + role, subjectAccountId, role, permissions, validUntil: new Date(t0.getTime() + 90 * day), ...extra });

const eo = () => person('eo', asg('eo@new', 'executive-officer', 'temple-new', [...roleTemplate('executive-officer', true)],
  { eoFinal: true, jurisdiction: 'dist-1', authority: [instrument('staff.assignment.approve')] }));
const worker = () => person('ravi', asg('ravi@new', 'cashier', 'temple-new', [...roleTemplate('cashier')], { jurisdiction: 'dist-1', station: 'counter-1' }));
const ask = (subjectAccountId: string, role: string, extra = {}) =>
  ({ key: 'k-' + subjectAccountId + '-' + role, subjectAccountId, role, permissions: [...roleTemplate(role)], validUntil: new Date(t0.getTime() + 90 * day), ...extra });

test('the access administrator asks for a role for themselves; only the EO can approve it', async () => {
  const w = world([maker(), eo()]);
  const admin = await w.signIn('admin', 'admin@new');
  const asked = await w.access.roster.propose(admin, ask('admin', 'hundi-administrator'));
  assert.equal(asked.state, 'confirmed');
  assert.equal(w.byId.get('admin')!.assignments.length, 1);
  await assert.rejects(w.access.roster.approve(admin, asked.requestId), { status: 403 });
  const done = await w.access.roster.approve(await w.signIn('eo', 'eo@new'), asked.requestId);
  assert.equal(done.state, 'approved');
  assert.ok(w.byId.get('admin')!.assignments.some(a => a.role === 'hundi-administrator'));
});

test('what the EO changes works at once; the EO cannot change their own seat', async () => {
  const w = world([maker(), eo(), worker()]);
  const s = await w.signIn('eo', 'eo@new');
  const given = await w.access.roster.propose(s, ask('ravi', 'gate-verifier', { station: 'gate-1', permissions: [...roleTemplate('gate-verifier', true)] }));
  assert.equal(given.state, 'approved');
  assert.ok(w.byId.get('ravi')!.assignments.some(a => a.role === 'gate-verifier' && a.eoFinal));
  const added = await w.access.addStaffMember(s, { name: 'Suma Rai', login: 'suma' }, w.setPassword,
    { key: 'first-role', role: 'cashier', station: 'counter-2', permissions: [...roleTemplate('cashier', true)], validUntil: new Date(t0.getTime() + 30 * day) });
  assert.equal('state' in added && added.state, 'approved');
  assert.equal(w.byId.get('suma')!.assignments.length, 1);
  await assert.rejects(w.access.roster.propose(s, ask('eo', 'hundi-administrator', { permissions: [...roleTemplate('hundi-administrator', true)] })), { status: 403, message: 'invalid_subject' });
  const view = await w.access.rosterView(s);
  assert.equal(view.caps.propose, true);
  assert.equal(view.caps.add, true);
  assert.equal(view.caps.offboard, true);
});

test('the EO removes a role at once; the administrator may drop an extra role of their own but not the one in use', async () => {
  const admin = maker();
  admin.assignments.push(asg('admin@hundi', 'hundi-administrator', 'temple-new', [...roleTemplate('hundi-administrator')], { jurisdiction: 'dist-1' }));
  const w = world([admin, eo(), worker()]);
  const s = await w.signIn('eo', 'eo@new');
  await w.access.revokeAssignment(s, 'ravi', 'ravi@new', 'role_change');
  assert.ok(w.byId.get('ravi')!.assignments[0].revoked);
  assert.deepEqual(w.ended, ['ravi']);
  const a = await w.signIn('admin', 'admin@new');
  await assert.rejects(w.access.revokeAssignment(a, 'admin', 'admin@new', 'role_change'), { status: 403, message: 'own_active_role' });
  await w.access.revokeAssignment(a, 'admin', 'admin@hundi', 'role_change');
  assert.ok(w.byId.get('admin')!.assignments.find(x => x.id === 'admin@hundi')!.revoked);
  assert.deepEqual(w.ended, ['ravi'], 'removing your own other role does not sign you out');
  await assert.rejects(w.access.revokeAssignment(s, 'eo', 'eo@new', 'role_change'), { status: 403 });
});

test('Users & Roles tells the administrator how to do each job and lets them change their own roles', async () => {
  const w = world([maker(), eo(), worker()]);
  const a = await w.signIn('admin', 'admin@new');
  await w.access.addStaffMember(a, { name: 'Girish Shetty', login: 'girish', mobile: '9845011050' }, w.setPassword);
  await w.access.roster.propose(a, ask('admin', 'hundi-administrator'));
  const ctx = { temple: 'New temple', users: await w.access.usersAndRoles(a), roster: await w.access.rosterView(a), activeAssignment: 'admin@new', approver: 'Ramachandra Upadhyaya', approverPhone: '9845011001' };
  const list = usersPage(ctx).options;
  assert.match(list.body, /What do you want to do\?/);
  for (const job of ['Create a new user', 'Add or remove a role', 'Change your own roles', 'Remove a person']) assert.ok(list.body.includes(job), job);
  assert.match(list.actions ?? '', /Add a person/);
  assert.match(list.body, /Change my roles/);
  assert.match(list.body, /Girish Shetty[^]*No role yet/);
  assert.match(list.body, /Waiting for the EO: Hundi administrator/);
  const filtered = usersPage(ctx, 'waiting').options.body;
  assert.match(filtered, /2 of 4 users shown/);
  const mine = personPage(ctx, 'admin')!.options.body;
  assert.match(mine, /You are changing your own roles/);
  assert.match(mine, /Ramachandra Upadhyaya/);
  assert.match(mine, /data-form="user-roles"/);
  assert.match(mine, /value="hundi-administrator" checked disabled/);
  assert.match(mine, /You are signed in with this role/);
  assert.doesNotMatch(mine, /data-form="user-remove"/);
  const other = personPage(ctx, 'ravi')!.options.body;
  assert.match(other, /data-form="user-remove"|data-form="user-suspend"/);
  assert.match(other, /value="cashier" checked>/);
  const add = addPersonPage(ctx).options.body;
  assert.match(add, /data-form="user-add"[^]*name="name"[^]*name="roles\[\]"[^]*Send to the EO/);
});

test('the EO sees what waits for them, including an administrator changing their own roles', async () => {
  const w = world([maker(), eo(), worker()]);
  await w.access.roster.propose(await w.signIn('admin', 'admin@new'), ask('admin', 'hundi-administrator'));
  const s = await w.signIn('eo', 'eo@new');
  const ctx = { temple: 'New temple', users: await w.access.usersAndRoles(s), roster: await w.access.rosterView(s), activeAssignment: 'eo@new' };
  const body = usersPage(ctx).options.body;
  assert.match(body, /Waiting for you \(1\)/);
  assert.match(body, /Changing their own roles/);
  assert.match(body, /data-form="user-approve"/);
  assert.match(body, /it works at once: you are the final approver/);
  assert.match(personPage(ctx, 'eo')!.options.body, /set by the Ministry/);
  assert.match(addPersonPage(ctx).options.body, /Add the person/);
});

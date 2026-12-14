// Add a staff member and rule SA-1 (proposed, awaiting the department): a new temple's Executive Officer adds people with no access,
// proposes their roles, and while the temple has no grant approver of its own the district Deputy Commissioner decides. Synthetic, in-memory.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeAccess } from '../src/access.ts';
import type { Account, Assignment, Providers, RosterRequest, Session, Store } from '../src/access.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { roleTemplate } from '../src/roles.ts';

const t0 = new Date('2026-12-13T10:00:00Z');
const day = 86400000;
const instrument = (permission: string, extra = {}) => ({ reference: 'SYN-ORDER-' + permission, permission, validFrom: new Date(t0.getTime() - day), validUntil: new Date(t0.getTime() + 60 * day), ...extra });
const person = (id: string, ...assignments: Assignment[]): Account => ({ id, personId: id, enabled: true, enrollment: null, synthetic: true, assignments });
const asg = (id: string, role: string, institution: string, permissions: string[], extra: Partial<Assignment> = {}): Assignment =>
  ({ id, role, institution, permissions, validFrom: new Date(t0.getTime() - day), ...extra });
const eo = () => person('eo', asg('eo@new', 'executive-officer', 'temple-new', [...roleTemplate('executive-officer')], { jurisdiction: 'dist-1' }));
const dc = (id: string, district: string) => person(id, asg('dc@' + district, 'deputy-commissioner', 'state', ['oversight.jurisdiction.read', 'staff.assignment.approve'],
  { jurisdiction: district, authority: [instrument('staff.assignment.approve', { jurisdictions: [district] })] }));

function world(accounts: Account[]) {
  const byId = new Map(accounts.map(a => [a.id, a]));
  const sessions = new Map<string, Session>();
  const requests = new Map<string, RosterRequest>();
  const logins = new Set<string>();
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
    async createAccount(account) { if (byId.has(account.id) || [...byId.values()].some(a => a.personId === account.personId)) return false; byId.set(account.id, account); return true; },
    async recruitsAt(institution) { return [...byId.values()].filter(a => a.homeInstitution === institution); },
    async firstHires(jurisdiction) { return [...requests.values()].filter(r => r.firstHire && r.jurisdiction === jurisdiction); },
  };
  let n = 0;
  const access = makeAccess(store, {} as Providers, true, () => t0, memoryEvidence(), { devShortcut: true, newId: () => 'id' + (++n) });
  const signIn = async (accountId: string, assignmentId: string) => {
    const { session } = await access.devSession(async () => ({ accountId, method: 'password' as const, receipt: 'r' + n++, authenticatedAt: t0 }));
    return access.select(session, assignmentId);
  };
  const setPassword = async (_id: string, login: string) => { if (logins.has(login)) return false; logins.add(login); return true; };
  return { access, byId, requests, signIn, setPassword };
}
const proposal = (subjectAccountId: string, role: string, permissions: string[], extra = {}) =>
  ({ key: 'key-' + subjectAccountId + '-' + role, subjectAccountId, role, permissions, validUntil: new Date(t0.getTime() + 90 * day), ...extra });

test('the Executive Officer of a new temple adds people with no access, and only valid, unused sign-in names', async () => {
  const w = world([eo()]);
  const s = await w.signIn('eo', 'eo@new');
  const added = await w.access.addStaffMember(s, { name: 'Ravi  Kumar', login: 'Ravi.Kumar' }, w.setPassword);
  assert.deepEqual(added, { accountId: 'ravi.kumar', person: 'ravi.kumar', name: 'Ravi Kumar', institution: 'temple-new' });
  assert.equal(w.byId.get('ravi.kumar')?.assignments.length, 0);
  await assert.rejects(w.access.addStaffMember(s, { name: 'Ravi K', login: 'ravi.kumar' }, w.setPassword), { status: 409, message: 'login_taken' });
  await assert.rejects(w.access.addStaffMember(s, { name: 'Bad Name', login: 'no spaces' }, w.setPassword), { status: 400, message: 'invalid_login' });
  await assert.rejects(w.access.addStaffMember(s, { name: 'Firm Worker', login: 'firm.w', contractor: { firm: 'Clean Co', duties: [] } }, w.setPassword), { status: 400, message: 'invalid_contractor' });
  const view = await w.access.rosterView(s);
  assert.equal(view.caps.add, true);
  assert.deepEqual(view.recruits.map(r => [r.person, r.roles.length]), [['ravi.kumar', 0]]);
});

test('a temple role holder without staff administration cannot add people', async () => {
  const cashier = person('cash', asg('cash@new', 'cashier', 'temple-new', ['ticket.lookup'], { jurisdiction: 'dist-1' }));
  const w = world([eo(), cashier]);
  await assert.rejects(w.access.addStaffMember(await w.signIn('cash', 'cash@new'), { name: 'Some One', login: 'some.one' }, w.setPassword), { status: 403 });
});

test('first hires go to the district Deputy Commissioner (rule SA-1) and nobody else can decide them', async () => {
  const w = world([eo(), dc('dc-one', 'dist-1'), dc('dc-two', 'dist-2')]);
  const s = await w.signIn('eo', 'eo@new');
  await w.access.addStaffMember(s, { name: 'Lakshmi Rao', login: 'lakshmi' }, w.setPassword);
  const r = await w.access.roster.propose(s, proposal('lakshmi', 'grant-approver', ['staff.assignment.approve']));
  assert.equal(r.state, 'exception');
  assert.equal(w.requests.get(r.requestId)?.firstHire, true);
  assert.equal(w.requests.get(r.requestId)?.exceptionOwner, 'district-deputy-commissioner');
  // Not the proposer, and not another district.
  await assert.rejects(w.access.roster.approve(s, r.requestId), { status: 403 });
  await assert.rejects(w.access.roster.approve(await w.signIn('dc-two', 'dc@dist-2'), r.requestId), { status: 403 });
  const dcOne = await w.signIn('dc-one', 'dc@dist-1');
  assert.deepEqual((await w.access.firstHireView(dcOne)).requests.map(x => [x.subject, x.state]), [['lakshmi', 'exception']]);
  assert.equal((await w.access.roster.approve(dcOne, r.requestId)).state, 'approved');
  assert.equal(w.byId.get('lakshmi')?.assignments[0].role, 'grant-approver');
  assert.deepEqual((await w.access.firstHireView(await w.signIn('dc-two', 'dc@dist-2'))).requests, []);
});

test('once the temple has its own grant approver, its requests stay at the temple', async () => {
  const approver = person('ga', asg('ga@new', 'grant-approver', 'temple-new', ['staff.assignment.approve'], { jurisdiction: 'dist-1', authority: [instrument('staff.assignment.approve')] }));
  const w = world([eo(), approver, dc('dc-one', 'dist-1')]);
  const s = await w.signIn('eo', 'eo@new');
  await w.access.addStaffMember(s, { name: 'Suma Shetty', login: 'suma' }, w.setPassword);
  const r = await w.access.roster.propose(s, proposal('suma', 'housekeeper', [...roleTemplate('housekeeper')]));
  assert.equal(r.state, 'proposed');
  assert.equal(w.requests.get(r.requestId)?.firstHire, undefined);
  await assert.rejects(w.access.roster.approve(await w.signIn('dc-one', 'dc@dist-1'), r.requestId), { status: 403, message: 'temple_has_own_approver' });
});

test('a contractor added by the temple can hold work roles but never approval, verification, staff or roster powers', async () => {
  const w = world([eo(), dc('dc-one', 'dist-1')]);
  const s = await w.signIn('eo', 'eo@new');
  await w.access.addStaffMember(s, { name: 'Clean Crew One', login: 'crew.one', contractor: { firm: 'Shubha Cleaning', duties: ['Cleaning and sanitation'] } }, w.setPassword);
  assert.equal(w.byId.get('crew.one')?.contractor?.firm, 'Shubha Cleaning');
  await assert.rejects(w.access.roster.propose(s, proposal('crew.one', 'temple-sponsor', ['roster.confirm'])), { status: 403, message: 'contractor_privileged_grant' });
  const ok = await w.access.roster.propose(s, proposal('crew.one', 'housekeeper', [...roleTemplate('housekeeper')]));
  assert.equal(ok.state, 'exception');
});

test('a decision-making role gets authority only from the department order its approver records', async () => {
  const w = world([eo(), dc('dc-one', 'dist-1')]);
  const s = await w.signIn('eo', 'eo@new');
  await w.access.addStaffMember(s, { name: 'Suma Shetty', login: 'suma' }, w.setPassword);
  await w.access.addStaffMember(s, { name: 'Shiva', login: 'shiva' }, w.setPassword);
  const certifier = await w.access.roster.propose(s, proposal('suma', 'works-certifier', [...roleTemplate('works-certifier')]));
  const cleaner = await w.access.roster.propose(s, proposal('shiva', 'housekeeper', [...roleTemplate('housekeeper')]));
  const dcOne = await w.signIn('dc-one', 'dc@dist-1');
  await assert.rejects(w.access.roster.approve(dcOne, certifier.requestId, { orderReference: 'x' }), { status: 400, message: 'invalid_authority_order' });
  await assert.rejects(w.access.roster.approve(dcOne, certifier.requestId, { orderReference: 'SYN WORKS ORDER 7', orderUntil: '2026-01-01' }), { status: 400, message: 'invalid_authority_order_end' });
  await assert.rejects(w.access.roster.approve(dcOne, certifier.requestId, { orderReference: 'SYN WORKS ORDER 7', orderUntil: '2027-03-31', orderLimit: '-4' }), { status: 400, message: 'invalid_authority_order_limit' });
  assert.equal((await w.access.roster.approve(dcOne, certifier.requestId, { orderReference: 'SYN WORKS ORDER 7', orderUntil: '2027-03-31', orderLimit: '25000' })).state, 'approved');
  const granted = w.byId.get('suma')!.assignments[0];
  assert.deepEqual(granted.authority?.map(a => [a.permission, a.reference, a.maximumAmountMinor]), [['work.order.certify', 'SYN WORKS ORDER 7', 2_500_000]]);
  // A role with no decisions ignores order fields: nothing is attached to it.
  await w.access.roster.approve(dcOne, cleaner.requestId, { orderReference: 'SYN WORKS ORDER 7', orderUntil: '2027-03-31' });
  assert.equal(w.byId.get('shiva')!.assignments[0].authority, undefined);
});

test('at an EO-final temple the accountant prepares budgets and policies and the EO decides them', () => {
  assert.ok(roleTemplate('accountant', true).includes('policy.propose'));
  assert.ok(!roleTemplate('executive-officer', true).includes('policy.propose'));
  assert.ok(roleTemplate('executive-officer', true).includes('policy.approve'));
  assert.ok(!roleTemplate('accountant').includes('policy.propose'));
});

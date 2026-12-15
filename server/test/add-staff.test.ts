// Synthetic staff account and sequential approval tests.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeAccess } from '../src/access.ts';
import type { Account, Assignment, Providers, RosterRequest, Session, Store } from '../src/access.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { staffPage } from '../src/staff-view.ts';
import { firstHiresPage } from '../src/first-hires.ts';
import { roleTemplate } from '../src/roles.ts';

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
    async firstHires(jurisdiction) { return [...requests.values()].filter(r => r.ministryReview && r.eoApprovedBy && r.jurisdiction === jurisdiction); },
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

test('the Access Administrator of a new temple adds people with no access, and only valid, unused sign-in names', async () => {
  const w = world([maker()]);
  const s = await w.signIn('admin', 'admin@new');
  const added = await w.access.addStaffMember(s, { name: 'Ravi  Kumar', login: 'Ravi.Kumar' }, w.setPassword);
  assert.deepEqual(added, { accountId: 'ravi.kumar', person: 'ravi.kumar', name: 'Ravi Kumar', institution: 'temple-new' });
  assert.equal(w.byId.get('ravi.kumar')?.assignments.length, 0);
  await assert.rejects(w.access.addStaffMember(s, { name: 'Ravi K', login: 'ravi.kumar' }, w.setPassword), { status: 409, message: 'login_taken' });
  await assert.rejects(w.access.addStaffMember(s, { name: 'Bad Name', login: 'no spaces' }, w.setPassword), { status: 400, message: 'invalid_login' });
  await assert.rejects(w.access.addStaffMember(s, { name: 'Firm Worker', login: 'firm.w', contractor: { firm: 'Clean Co', duties: [] } }, w.setPassword), { status: 400, message: 'invalid_contractor' });
  const view = await w.access.rosterView(s);
  assert.equal(view.caps.add, true);
  const html = staffPage('New temple', 'temple-new', view, [{id:'counter-3',name:'Counter 3'}]).options.body;
  const create = html.match(/data-form="staff-add"[^]*?<\/form>/)?.[0];
  const propose = html.match(/data-form="roster-propose"[^]*?<\/form>/)?.[0];
  assert.ok(create && propose);
  assert.match(create, /action="\/v1\/staff\/accounts"/);
  assert.doesNotMatch(create, /name="(station|role|permissions\[\]|ministryReview|validUntil)"/);
  assert.match(create, /Create account/);
  assert.match(html, /data-propose-for="ravi.kumar"/);
  assert.match(propose, /<option value="counter-3">/);
  assert.match(propose, /name="ministryReview"/);
  assert.ok(propose.indexOf('data-cashier-counter') < propose.indexOf('data-role-permissions'));
  assert.match(propose, /<details data-role-permissions><summary>Review permissions/);
  assert.match(propose, /data-review-path/);
  assert.doesNotMatch(propose, /name="ministryReview"[^>]*checked/);
  assert.equal(w.requests.size, 0);
  assert.deepEqual(view.recruits.map(r => [r.person, r.roles.length]), [['ravi.kumar', 0]]);
});

test('a temple role holder without staff administration cannot add people', async () => {
  const cashier = person('cash', asg('cash@new', 'cashier', 'temple-new', ['ticket.lookup'], { jurisdiction: 'dist-1' }));
  const w = world([maker(), cashier]);
  await assert.rejects(w.access.addStaffMember(await w.signIn('cash', 'cash@new'), { name: 'Some One', login: 'some.one' }, w.setPassword), { status: 403 });
});

const officer = () => person('eo',asg('eo','executive-officer','temple-new',['staff.assignment.approve'],{eoFinal:true,jurisdiction:'dist-1',authority:[instrument('staff.assignment.approve')]}));
const verifier = () => person('sponsor',asg('sponsor','temple-sponsor','temple-new',['roster.confirm'],{jurisdiction:'dist-1'}));
test('new accounts require EO approval, with optional district review only after EO, never a grant approver',async()=>{
  for (const mode of ['default','ministry','reject','return','eo-escalates']) {
    const w=world([maker(),officer(),verifier(),dc('dc-one','dist-1'),dc('dc-two','dist-2'),
      person('ga',asg('ga','grant-approver','temple-new',['staff.assignment.approve'],{jurisdiction:'dist-1',authority:[instrument('staff.assignment.approve')]}))]);
    const admin=await w.signIn('admin','admin@new'), eo=await w.signIn('eo','eo'), district=await w.signIn('dc-one','dc@dist-1');
    const added=await w.access.addStaffMember(admin,{name:'Ravi Kumar',login:'ravi'},w.setPassword,
      {key:'initial-01',role:'cashier',station:'counter-2',permissions:['ticket.issue'],validUntil:new Date(+t0+day),
       ...(['ministry','reject'].includes(mode)?{ministryReview:true}:{})});
    assert.ok('requestId' in added && typeof added.requestId==='string');
    const id=added.requestId;
    const blocked=()=>assert.rejects(w.signIn('ravi','granted:'+id),{status:403});
    await blocked();
    await w.access.roster.confirm(await w.signIn('sponsor','sponsor'),id);
    await assert.rejects(w.access.roster.approve(await w.signIn('ga','ga'),id),{status:403});
    await assert.rejects(w.access.roster.approve(district,id),{status:403});
    assert.equal((await w.access.firstHireView(district)).requests.length,0);
    if(mode==='return'){
      assert.equal((await w.access.roster.reject(eo,id,'Check counter')).state,'returned');
      await assert.rejects(w.access.roster.approve(eo,id),{status:409});
      await blocked(); continue;
    }
    const page=staffPage('Test temple','temple-new',await w.access.rosterView(eo)).options.body;
    const decision=page.match(/data-form="roster-approve"[^]*?<\/form>/)?.[0];
    assert.ok(decision);
    if(mode==='ministry'||mode==='reject'){
      assert.match(decision,/Approve and send to Ministry/);
      assert.doesNotMatch(decision,/name="ministryReview"/);
    }else{
      assert.match(decision,/<input type="checkbox" name="ministryReview" value="yes">/);
    }
    const result=await w.access.roster.approve(eo,id,{ministryReview:mode==='eo-escalates'});
    if(mode==='default') assert.equal(result.state,'approved');
    else {
      assert.equal(result.state,'ministry');
      await blocked();
      const queue=await w.access.firstHireView(district);
      assert.equal(queue.requests[0].eoApprovedBy,'eo');
      const districtPage=firstHiresPage(queue,()=> 'Test temple').options.body;
      assert.match(districtPage,/EO approved · eo/);
      assert.match(districtPage,/data-form="first-hire-approve"/);
      assert.doesNotMatch(staffPage('Test temple','temple-new',await w.access.rosterView(eo)).options.body,/data-form="roster-approve"/);
      await assert.rejects(w.access.roster.approve(eo,id),{status:403});
      await assert.rejects(w.access.roster.approve(await w.signIn('dc-two','dc@dist-2'),id),{status:403});
      if(mode==='reject'){
        assert.equal((await w.access.roster.reject(district,id)).state,'rejected');
        await blocked();continue;
      }
      assert.equal((await w.access.roster.approve(district,id)).state,'approved');
      await w.access.roster.approve(district,id);
    }
    assert.deepEqual(w.byId.get('ravi')!.assignments.map(x=>x.station),['counter-2']);
    await w.signIn('ravi','granted:'+id);
  }
});
test('no EO at temple never grants a shortcut to the district',async()=>{
  const w=world([maker(),verifier(),dc('dc-one','dist-1'),person('worker')]);
  const r=await w.access.roster.propose(await w.signIn('admin','admin@new'),proposal('worker','housekeeper',[...roleTemplate('housekeeper')]));
  assert.equal((await w.access.roster.confirm(await w.signIn('sponsor','sponsor'),r.requestId)).state,'exception');
  await assert.rejects(w.access.roster.approve(await w.signIn('dc-one','dc@dist-1'),r.requestId),{status:403});
});

test('a contractor added by the temple can hold work roles but never approval, verification, staff or roster powers', async () => {
  const w = world([maker(),officer(),verifier(), dc('dc-one', 'dist-1')]);
  const s = await w.signIn('admin', 'admin@new');
  await w.access.addStaffMember(s, { name: 'Clean Crew One', login: 'crew.one', contractor: { firm: 'Shubha Cleaning', duties: ['Cleaning and sanitation'] } }, w.setPassword);
  assert.equal(w.byId.get('crew.one')?.contractor?.firm, 'Shubha Cleaning');
  await assert.rejects(w.access.roster.propose(s, proposal('crew.one', 'access-administrator', ['roster.confirm'])), { status: 403, message: 'contractor_privileged_grant' });
  const ok = await w.access.roster.propose(s, proposal('crew.one', 'housekeeper', [...roleTemplate('housekeeper')]));
  // The access administrator confirms what they propose (roles-simplify RS-5): the request goes straight to the approver.
  assert.equal(ok.state, 'confirmed');
});

test('a decision-making role gets authority only from the department order its approver records', async () => {
  const w = world([maker(),officer(),verifier(), dc('dc-one', 'dist-1')]);
  const s = await w.signIn('admin', 'admin@new');
  await w.access.addStaffMember(s, { name: 'Suma Shetty', login: 'suma' }, w.setPassword);
  await w.access.addStaffMember(s, { name: 'Shiva', login: 'shiva' }, w.setPassword);
  const certifier = await w.access.roster.propose(s, proposal('suma', 'works-certifier', [...roleTemplate('works-certifier')]));
  const cleaner = await w.access.roster.propose(s, proposal('shiva', 'housekeeper', [...roleTemplate('housekeeper')]));
  const sponsor = await w.signIn('sponsor','sponsor');
  await w.access.roster.confirm(sponsor,certifier.requestId);
  await w.access.roster.confirm(sponsor,cleaner.requestId);
  const decider = await w.signIn('eo','eo');
  await assert.rejects(w.access.roster.approve(decider, certifier.requestId, { orderReference: 'x' }), { status: 400, message: 'invalid_authority_order' });
  await assert.rejects(w.access.roster.approve(decider, certifier.requestId, { orderReference: 'SYN WORKS ORDER 7', orderUntil: '2026-01-01' }), { status: 400, message: 'invalid_authority_order_end' });
  await assert.rejects(w.access.roster.approve(decider, certifier.requestId, { orderReference: 'SYN WORKS ORDER 7', orderUntil: '2027-03-31', orderLimit: '-4' }), { status: 400, message: 'invalid_authority_order_limit' });
  assert.equal((await w.access.roster.approve(decider, certifier.requestId, { orderReference: 'SYN WORKS ORDER 7', orderUntil: '2027-03-31', orderLimit: '25000' })).state, 'approved');
  const granted = w.byId.get('suma')!.assignments[0];
  assert.deepEqual(granted.authority?.map(a => [a.permission, a.reference, a.maximumAmountMinor]), [['work.order.certify', 'SYN WORKS ORDER 7', 2_500_000]]);
  // A role with no decisions ignores order fields: nothing is attached to it.
  await w.access.roster.approve(decider, cleaner.requestId, { orderReference: 'SYN WORKS ORDER 7', orderUntil: '2027-03-31' });
  assert.equal(w.byId.get('shiva')!.assignments[0].authority, undefined);
});

test('at an EO-final temple the accountant prepares budgets and policies and the EO decides them', () => {
  assert.ok(roleTemplate('accountant', true).includes('policy.propose'));
  assert.ok(!roleTemplate('executive-officer', true).includes('policy.propose'));
  assert.ok(roleTemplate('executive-officer', true).includes('policy.approve'));
  assert.ok(!roleTemplate('accountant').includes('policy.propose'));
});

test('a staff account can wait without a counter until a separate cashier request is verified and approved', async () => {
  const w = world([maker(), verifier(), officer()]);
  const admin = await w.signIn('admin', 'admin@new');
  const { accountId } = await w.access.addStaffMember(admin, {name:'Arjun Rao', login:'syn-nan-arjun-rao'}, w.setPassword);
  const staff = w.byId.get(accountId)!;
  assert.equal(staff.assignments.length, 0);
  assert.equal(w.requests.size, 0);
  await assert.rejects(w.signIn(accountId, 'cashier'), { message: 'no_active_assignment' });
  const request = await w.access.roster.propose(admin, proposal(accountId, 'cashier', ['ticket.issue'], {station:'counter-3'}));
  await w.access.roster.confirm(await w.signIn('sponsor', 'sponsor'), request.requestId);
  assert.equal(staff.assignments.length, 0);
  await w.access.roster.approve(await w.signIn('eo', 'eo'), request.requestId);
  assert.deepEqual(staff.assignments.map(a => [a.role, a.station]), [['cashier', 'counter-3']]);
  await w.signIn(accountId, staff.assignments[0].id);
});

test('photo enrollment is one-time and temple scoped and cannot give access',async()=>{
  const operator = person('photo',asg('photo@new','photo-enrollment-operator','temple-new',['photo.enroll']));
  const other = person('another',asg('photo@other','photo-enrollment-operator','temple-other',['photo.enroll']));
  const w=world([maker(),operator,other]);
  const admin=await w.signIn('admin','admin@new');
  const {accountId}=await w.access.addStaffMember(admin,{name:'Test Cashier',login:'test.cashier'},w.setPassword);
  const photo=await w.signIn('photo','photo@new');
  const foreign=await w.signIn('another','photo@other');
  await assert.rejects(w.access.recordEnrollment(foreign,accountId,'test-ref'),{status:403});
  await assert.rejects(w.access.recordEnrollment(photo,accountId,'short'),{status:400});
  await assert.rejects(w.access.rosterView(photo),{status:403});
  await w.access.recordEnrollment(photo,accountId,'test-ref');
  await assert.rejects(w.access.recordEnrollment(photo,accountId,'replacement'),{status:409});
  assert.equal(w.byId.get(accountId)?.enrollment,'test-ref');
  assert.deepEqual(w.byId.get(accountId)?.assignments,[]);
});

test('retired roles are not granted again; the access administrator proposes and confirms, so a hire needs two people', async () => {
  const w = world([maker(), officer(), verifier(), dc('dc-one', 'dist-1'), person('worker')]);
  const s = await w.signIn('admin', 'admin@new');
  for (const role of ['device-support', 'print-operator', 'donation-counter-worker', 'photo-enrollment-operator', 'temple-sponsor'])
    await assert.rejects(w.access.roster.propose(s, proposal('worker', role, [...roleTemplate(role)])), { status: 400, message: 'role_retired' }, role);
  // Their duties are proposed under the role they moved to: the counter clerk issues donation receipts.
  const r = await w.access.roster.propose(s, proposal('worker', 'cashier', [...roleTemplate('cashier')], { station: 'syn-counter-01' }));
  assert.ok(roleTemplate('cashier').includes('donation.receipt.issue'));
  assert.notEqual(r.state, 'proposed', 'no separate confirmation step for an internal hire');
});

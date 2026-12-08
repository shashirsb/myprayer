// Scholarships (IN-7, IN-8, IN-9): independent scheme approval, application rules, verification, award independence and budget fence, simulated disbursement.
import assert from 'node:assert/strict';
import test from 'node:test';
import { institutionalWorld } from './institutional-world.ts';

type F = Awaited<ReturnType<typeof institutionalWorld>>;
const scheme = async (f: F, fields: Record<string, unknown> = {}) => {
  const x = (await f.ok(f.req('/v1/institutional/schemes', f.p.officer.a, { requestKey: f.key('sch'), code: 'SCH' + f.key('c').slice(-3).toUpperCase(), name: 'Synthetic merit scholarship', description: 'Support for deserving students of the temple community',
    budget: 20000, maxAward: 15000, incomeCeiling: 200000, classes: 'Class 10\nPUC 1', windowFrom: f.day(-1), windowTo: f.day(30), ...fields }))).scheme;
  return (await f.ok(f.req('/v1/institutional/schemes/decide', f.p.approver.a, { scheme: x.id, decision: 'approve', reason: 'Synthetic approval' }), 200)).scheme as { id: string; status: string };
};
const apply = (f: F, x: { id: string }, name: string, fields: Record<string, unknown> = {}, who = f.p.helpdesk.a) => f.req('/v1/institutional/applications', who, { scheme: x.id, requestKey: f.key('app'), applicantName: name, dob: '2010-06-01',
  guardianName: 'Synthetic Guardian', guardianPhone: '9000022222', school: 'Synthetic High School', className: 'Class 10', income: 120000, docType1: 'income-certificate', docRef1: 'SYN-INC-1', docType2: 'school-letter', docRef2: 'SYN-SCH-1', ...fields });
const verified = async (f: F, x: { id: string }, name: string) => {
  const a = (await f.ok(apply(f, x, name))).application;
  await f.ok(f.req('/v1/institutional/applications/verify', f.p.supervisor.a, { application: a.id, outcome: 'verified', note: 'Documents checked' }), 200);
  return a as { id: string };
};

test('a scheme is approved by a different person within the approver authority', async () => {
  const f = await institutionalWorld();
  const { ok, req, p } = f;
  const x = (await ok(req('/v1/institutional/schemes', p.officer.a, { requestKey: f.key('sch'), code: 'BIG', name: 'Big scheme', description: 'A scheme larger than any one approver may sanction', budget: 90000, maxAward: 10000, incomeCeiling: 100000, classes: 'Class 10', windowFrom: f.day(0), windowTo: f.day(10) }))).scheme;
  assert.equal(x.status, 'proposed');
  assert.equal((await req('/v1/institutional/schemes/decide', p.officer.a, { scheme: x.id, decision: 'approve', reason: 'Self approval' })).status, 403);
  const over = await req('/v1/institutional/schemes/decide', p.approver.a, { scheme: x.id, decision: 'approve', reason: 'Beyond limit' });
  assert.equal(over.status, 403); assert.equal(over.json().error, 'authority_limit_exceeded');
  assert.equal((await req('/v1/institutional/schemes', p.officer.a, { requestKey: f.key('sch'), code: 'BAD', name: 'Bad scheme', description: 'Award above the proposed ceiling', budget: 90000, maxAward: 90000, incomeCeiling: 100000, classes: 'Class 10', windowFrom: f.day(0), windowTo: f.day(10) })).json().error, 'invalid_max_award');
  const ok1 = await scheme(f);
  assert.equal(ok1.status, 'approved');
});

test('applications follow the window, class, income, documents, guardian and duplicate rules', async () => {
  const f = await institutionalWorld();
  const { ok, req, p } = f;
  const x = await scheme(f);
  const a = (await ok(apply(f, x, 'Synthetic Applicant One'))).application;
  assert.equal(a.status, 'received');
  for (const [fields, reason] of [[{ className: 'Class 7' }, 'class_not_eligible'], [{ income: 900000 }, 'income_above_ceiling'], [{ docType2: '', docRef2: '' }, 'documents_required'], [{ guardianName: '' }, 'guardian_required'], [{ school: '' }, 'school_required']] as [Record<string, unknown>, string][]) {
    const r = await apply(f, x, 'Synthetic Applicant Two', fields);
    assert.equal(r.json().error, reason, r.text);
  }
  assert.equal((await apply(f, x, 'Synthetic Applicant One')).status, 409, 'one application per applicant per scheme per year');
  // Only the help desk and temple operations can record; a teacher cannot; another temple cannot.
  assert.equal((await apply(f, x, 'Synthetic Applicant Three', {}, p.teacher.a)).status, 403);
  assert.equal((await apply(f, x, 'Synthetic Applicant Three', {}, p.helpdesk.b)).status, 403);
  // Closing the scheme stops applications.
  await ok(req('/v1/institutional/schemes/close', p.officer.a, { scheme: x.id, reason: 'Funds fully committed' }), 200);
  assert.equal((await apply(f, x, 'Synthetic Applicant Four')).json().error, 'scheme_not_open');
  // Personal data stays out of the audit record.
  assert.ok(!JSON.stringify(await f.h.events()).includes('Synthetic Applicant One'));
});

test('verification and award are independent, the budget is a fence, disbursement is simulated and bounded', async () => {
  const f = await institutionalWorld();
  const { ok, req, p } = f;
  const x = await scheme(f);
  const a = (await ok(apply(f, x, 'Synthetic Applicant One'))).application;
  // The recorder cannot verify their own record's application: the help desk has no verify power, and awarding needs verification first.
  assert.equal((await req('/v1/institutional/applications/verify', p.helpdesk.a, { application: a.id, outcome: 'verified', note: 'Self' })).status, 403);
  assert.equal((await req('/v1/institutional/applications/award', p.approver.a, { application: a.id, amount: 10000, payee: 'institution', reason: 'Too early' })).json().error, 'application_not_verified');
  await ok(req('/v1/institutional/applications/verify', p.supervisor.a, { application: a.id, outcome: 'verified', note: 'Documents checked' }), 200);
  assert.equal((await req('/v1/institutional/applications/award', p.supervisor.a, { application: a.id, amount: 10000, payee: 'institution', reason: 'Verifier' })).status, 403);
  assert.equal((await req('/v1/institutional/applications/award', p.officer.a, { application: a.id, amount: 10000, payee: 'institution', reason: 'Officer has no approval power' })).status, 403);
  assert.ok([400, 409].includes((await req('/v1/institutional/applications/award', p.approver.a, { application: a.id, amount: 16000, payee: 'institution', reason: 'Above maximum' })).status));
  const awarded = (await ok(req('/v1/institutional/applications/award', p.approver.a, { application: a.id, amount: 15000, payee: 'institution', reason: 'Meets the criteria' }), 200)).application;
  assert.equal(awarded.status, 'awarded');
  // The budget fence: the next award would exceed the budget of 20000 (5000 remains).
  const b = await verified(f, x, 'Synthetic Applicant Two');
  const over = await req('/v1/institutional/applications/award', p.approver.a, { application: b.id, amount: 8000, payee: 'institution', reason: 'Would exceed budget' });
  assert.equal(over.status, 409, over.text); assert.equal(over.json().error, 'scheme_budget_exhausted');
  await ok(req('/v1/institutional/applications/award', p.approver.a, { application: b.id, amount: 5000, payee: 'applicant', reason: 'Within the remaining budget' }), 200);
  // Disbursement: the accountant only, simulated rail, never more than the award.
  assert.equal((await req('/v1/institutional/applications/disburse', p.supervisor.a, { application: a.id, amount: 5000, mode: 'bank-transfer' })).status, 403);
  assert.equal((await req('/v1/institutional/applications/disburse', p.accountant.a, { application: a.id, amount: 16000, mode: 'bank-transfer' })).json().error, 'disbursement_exceeds_award');
  const paid = await ok(req('/v1/institutional/applications/disburse', p.accountant.a, { application: a.id, amount: 15000, mode: 'bank-transfer' }), 200);
  assert.match(paid.disbursement.reference, /^SIM-BANK-/);
  assert.equal((await req('/v1/institutional/applications/disburse', p.accountant.a, { application: a.id, amount: 1, mode: 'bank-transfer' })).status, 409);
});

test('temple B cannot see or act on temple A schemes or applications', async () => {
  const f = await institutionalWorld({ activate: { scholarships: ['a', 'b'] } });
  const { req, p } = f;
  const x = await scheme(f);
  const a = (await f.ok(apply(f, x, 'Synthetic Applicant One'))).application;
  for (const [path, who] of [['/v1/institutional/schemes?id=' + x.id, p.officer.b], ['/v1/institutional/applications?id=' + a.id, p.supervisor.b]] as [string, string][]) assert.equal((await req(path, who)).status, 403);
  assert.equal((await req('/v1/institutional/applications/verify', p.supervisor.b, { application: a.id, outcome: 'verified', note: 'Cross temple' })).status, 403);
  const overviewB = await f.ok(req('/v1/institutional/scholarships', p.officer.b), 200);
  assert.ok(!JSON.stringify(overviewB).includes(x.id));
});

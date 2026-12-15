// Staff and governance, person-first (src/governance-path.ts and the card layer in src/governance-pages.ts): the stops repeat what the
// overviews return, people are named with phones, and every card posts the same fields to the same endpoint as the drawer it lifts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { caseHolders, directory, nameOf, personPicker, rolesWith, setupCard, setupStops } from '../src/governance-path.ts';
import type { People } from '../src/eticket-path.ts';
import { staffCards } from '../src/governance-pages.ts';

const people: People = {
  'executive-officer': [{ name: 'Rajesh Hebbar', phone: '9000020001', login: 'syn-rajesh-hebbar', you: true }],
  'department-secretariat': [{ name: 'Divya Shetty', phone: '9000010004', login: 'syn-divya-shetty' }],
  'access-administrator': [{ name: 'Naveen Kamath', phone: '9000020009', login: 'syn-naveen-kamath' }],
  accountant: [{ name: 'Shwetha Hegde', phone: '9000020006', login: 'syn-shwetha-hegde' }],
  'module-supervisor': [{ name: 'Vidya Rao', phone: '9000020003', login: 'syn-vidya-rao' }],
};
const empty = { committee: null, appointment: null, cases: [], staff: { positions: 0, workers: 0, shiftsPublished: 0, shiftsDraft: 0, budgetApproved: false, budgetProposed: false } };

test('a clean temple starts at "ask the Ministry", with the secretariat named and a phone to call', () => {
  const stops = setupStops(empty, { role: 'executive-officer', permissions: [], eoFinal: true }, people);
  assert.deepEqual(stops.map(s => `${s.id}:${s.state}`), ['ask:now', 'constitute:later', 'office:now', 'shift:later', 'budget:now']);
  const html = setupCard(stops, people, { kicker: 'Set up governance and staff', doneLead: 'Done' });
  assert.match(html, /data-gov-path="ask:now"/);
  assert.match(html, /Divya Shetty/);
  assert.match(html, /tel:\+919000010004/);
});

test('an open committee case waits on whoever holds it now', () => {
  const stops = setupStops({ ...empty, cases: [{ kind: 'committee-constitution', status: 'advice', number: 'GC/1', subject: 'x' }] }, { role: 'executive-officer', permissions: [], eoFinal: true }, people);
  assert.equal(stops[1].state, 'waiting');
  assert.deepEqual(stops[1].who, caseHolders('advice'));
});

test('on an EO-final temple the office and the budget are prepared by the roles that hold the permission, not by the EO', () => {
  const stops = setupStops(empty, { role: 'executive-officer', permissions: ['policy.approve'], eoFinal: true }, people);
  const office = stops.find(s => s.id === 'office')!, budget = stops.find(s => s.id === 'budget')!;
  assert.equal(office.mine, false);
  assert.equal(office.action, undefined, 'no button the EO cannot use');
  assert.ok(office.who.includes('access-administrator'));
  assert.ok(rolesWith('policy.propose', people, true, []).includes('accountant'));
  assert.equal(budget.mine, false);
});

test('names replace person ids, and a picker falls back to the old text box when nobody is on the roster', () => {
  const dir = directory(people);
  assert.equal(nameOf(dir, 'syn-vidya-rao'), 'Vidya Rao');
  assert.equal(nameOf(dir, 'someone-else'), 'someone-else');
  assert.equal(personPicker('person', 'Person', [], '<input name="person">'), '<input name="person">');
  assert.match(personPicker('person', 'Person', [['syn-vidya-rao', 'Vidya Rao']], ''), /<select name="person"[^>]*required/);
});

test('staff cards post the same forms as the drawers: shift, attendance, payroll', () => {
  const v = {
    today: '2026-12-15', personId: 'syn-vidya-rao', org: [], delegations: [], budgets: [], payroll: [],
    workers: [{ id: 'w1', code: 'W001', name: 'Arun Poojary', category: 'staff', status: 'active', inductionValid: false }],
    shifts: [{ id: 's1', number: 'SHF/1', date: '2026-12-15', start: '06:00', end: '14:00', post: 'Main gate', capacity: 2, status: 'published', assigned: [{ workerId: 'w1' }] }],
    attendance: [],
    can: { org: false, roster: true, delegationApprove: false, payrollPropose: true, payrollApprove: false, budgetPropose: false, budgetApprove: false, actuals: false },
  } as unknown as Parameters<typeof staffCards>[0];
  const html = staffCards(v, { dir: directory(people), eoFinal: true });
  assert.match(html, /action="\/v1\/staffing\/attendance"[^>]*data-form="staffing-attendance"|data-form="staffing-attendance"[^>]*action="\/v1\/staffing\/attendance"/);
  assert.match(html, /Arun Poojary/);
  assert.match(html, /data-form="staffing-shift-new"/);
  assert.match(html, /data-form="staffing-payroll-new"/);
  assert.match(html, /name="from" value="2026-11-01"/);
  assert.match(html, /name="to" value="2026-11-30"/);
});

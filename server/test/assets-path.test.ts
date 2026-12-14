// Assets and maintenance guided cards (src/assets-path.ts): the repair as four stops read from the work order, people named by person id
// with their work mobile, and the same forms placed in the open stop. Nothing here decides: the stops repeat the work order's own states.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guideCard, nameOf, repairStops, who } from '../src/assets-path.ts';
import type { AssetPeople } from '../src/assets-path.ts';

const people: AssetPeople = {
  'maintenance-supervisor': [{ name: 'Vidya Rao', phone: '9000020003', login: 'syn-vidya-rao', personId: 'p-vidya' }],
  'maintenance-worker': [{ name: 'Manoj Rai', phone: '9000020011', login: 'syn-manoj-rai', personId: 'p-manoj' }],
  'works-certifier': [{ name: 'Sowmya Joshi', phone: '9000020010', login: 'syn-sowmya-joshi', personId: 'p-sowmya' }],
  'kitchen-lead': [{ name: 'Kavya Gowda', phone: '9000020008', login: 'syn-kavya-gowda', personId: 'p-kavya' }],
};
const order = (status: string, extra: object = {}) => ({ status, dueBy: '2026-12-18', reworks: [], fault: { reportedBy: 'p-kavya', reportedRole: 'kitchen-lead', reportedAt: '2026-12-15T06:00:00.000Z', severity: 'high' },
  assignee: status === 'reported' ? null : { personId: 'p-manoj', role: 'maintenance-worker', kind: 'staff', assignedBy: 'p-vidya', at: '2026-12-15T07:00:00.000Z' },
  repair: ['repaired', 'closed'].includes(status) ? { by: 'p-manoj', at: '2026-12-15T09:00:00.000Z' } : null, signOff: status === 'closed' ? { by: 'p-sowmya', role: 'works-certifier' } : null, ...extra });
const none = { assign: false, repair: false, signOff: false, signOffHeld: false };
const states = (stops: ReturnType<typeof repairStops>) => stops.map(s => s.id + ':' + s.state).join(' ');

test('the four repair stops follow the work order status', () => {
  assert.equal(states(repairStops(order('reported'), none, people, {})), 'report:done assign:now repair:later sign:later');
  assert.equal(states(repairStops(order('assigned'), none, people, {})), 'report:done assign:done repair:now sign:later');
  assert.equal(states(repairStops(order('repaired'), none, people, {})), 'report:done assign:done repair:done sign:waiting');
  assert.equal(states(repairStops(order('repaired'), { ...none, signOff: true }, people, {})), 'report:done assign:done repair:done sign:now');
  assert.equal(states(repairStops(order('closed'), none, people, {})), 'report:done assign:done repair:done sign:done');
});

test('the open stop is the viewer’s own only when the service says they can act, and carries the same form', () => {
  const assign = '<form data-form="order-assign"></form>';
  const s = repairStops(order('reported'), { ...none, assign: true }, people, { assign });
  assert.equal(s[1].mine, true); assert.equal(s[1].act, assign);
  assert.equal(repairStops(order('reported'), none, people, { assign })[1].mine, false, 'a reader without the power sees whose turn it is');
  const worker = repairStops(order('assigned'), { ...none, repair: true }, people, { repair: '<form data-form="order-repair"></form>', reassign: '<form data-form="order-assign"></form>' });
  assert.match(worker[2].act!, /order-repair/); assert.match(worker[2].act!, /Give this repair to someone else/);
  assert.deepEqual(worker[2].people, [{ personId: 'p-vidya', role: 'maintenance-supervisor' }], 'the worker sees who gave them the repair, not themselves');
});

test('people are named by person id with their work mobile; unknown people fall back to the id', () => {
  assert.equal(nameOf(people, 'p-manoj'), 'Manoj Rai');
  assert.equal(nameOf(people, 'syn-vidya-rao'), 'Vidya Rao', 'login as a fallback');
  assert.equal(nameOf(people, 'someone-else'), 'someone-else');
  assert.equal(who(people, 'p-sowmya')?.role, 'works-certifier');
  const html = guideCard({ kicker: 'High repair', lead: 'Valve leaking', stops: repairStops(order('repaired'), none, people, {}), people, attr: 'data-repair-path' });
  assert.match(html, /data-repair-path="sign:waiting"/);
  assert.match(html, /Sowmya Joshi/); assert.match(html, /tel:\+919000020010/); assert.match(html, /Copy number/);
  assert.match(html, /Need help\?/); assert.match(html, /Vidya Rao/);
  assert.doesNotMatch(html, /p-sowmya|syn-sowmya/, 'no person ids or logins on the card');
});

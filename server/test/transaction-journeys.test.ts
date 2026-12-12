import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { bookingWorld } from './booking-world.ts';

const { routeFor, outcome, recovery, journeyMemory } = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);

test('stages follow the action offered, including conditional and independent decisions', () => {
  for (const [action, expected] of [
    ['request-create', 'Supplies'], ['booking-checkout', 'Stay'], ['donation-issue', 'Donation'],
    ['till-accept', 'Cash handover'], ['heritage-intake', 'Heritage register'], ['tender-create', 'Tender'],
    ['oversight-close', 'Oversight'], ['staffing-payroll-new', 'Payroll'], ['course-open', 'Course'],
    ['festival-submit', 'Festival'], ['ritual-schedule', 'Ritual'], ['grievance-record', 'Complaint'],
    ['sanitation-submit', 'Cleaning round'], ['governance-vote', 'Decision'], ['property-register', 'Property'],
    ['fault-report', 'Repair'], ['amenity-park', 'Parking'], ['plan-create', 'Kitchen'],
  ]) {
    const route = routeFor(action);
    assert.equal(route.name, expected);
    assert.equal(route.stages[route.index], route.label);
  }
  assert.equal(routeFor('funds-module-approve').index, 1);
  assert.equal(routeFor('', '/v1/ticketing/tariffs').label, 'Price');
  assert.equal(routeFor('unknown'), undefined);
});

test('confirmations distinguish handoff, replay and uncertain outcomes', () => {
  assert.match(outcome('request-create', '', {}), /different approver/);
  assert.match(outcome('request-create', '', { replayed: true }), /already recorded/);
  assert.match(outcome('request-create', '', { ok: false }), /before trying again/);
  assert.match(outcome('unknown', '', {}), /updated record/);
  assert.match(recovery(403, 'self_approval'), /different authorised person/);
  assert.match(recovery(403), /assignment/);
  assert.match(recovery(409), /latest record/);
  assert.match(recovery(503), /uncertain/);
});

test('return links only match visible records for this assignment, with no record data in storage', async () => {
  const entries = new Map<string, string>();
  const store = { setItem: entries.set.bind(entries), getItem: entries.get.bind(entries), removeItem: entries.delete.bind(entries) };
  const digest = async (text: string) => createHash('sha256').update(text).digest('hex');
  const memory = journeyMemory('a', store, digest);
  const url = '/temple/stores/requests/private-id';
  await memory.remember(url);
  assert.doesNotMatch(JSON.stringify([...entries]), /private-id/);
  assert.equal(await memory.match(['/temple/stores']), undefined);
  assert.equal(await journeyMemory('b', store, digest).match([url]), undefined);
  assert.equal(await memory.match([...Array.from({ length: 66 }, (_, i) => String(i)), url]), url);
  memory.clear();
  assert.equal(await memory.match([url]), undefined);
  let unblock!: () => void;
  const waiting = new Promise<void>(resolve => { unblock = resolve; });
  const delayed = journeyMemory('a', store, async (s: string) => {
    if (s === url) await waiting;
    return digest(s);
  });
  const pending = delayed.remember(url);
  await delayed.remember('newer');
  unblock();
  await pending;
  assert.equal(await delayed.match([url, 'newer']), 'newer');
});

test('the signed-in workspace serves the guide and separates temple assignments', async () => {
  const { h, cashier } = await bookingWorld();
  const scope = async (id: typeof cashier.a, page: string) =>
    (await h.request(page, id)).text.match(/name="work-scope" content="([a-f0-9]{64})"/)?.[1];
  const a = await scope(cashier.a, '/temple');
  assert.ok(a);
  assert.equal(await scope(cashier.a, '/temple/counter'), a);
  const b = await scope(cashier.b, '/temple');
  assert.ok(b);
  assert.notEqual(a, b);
  assert.match((await h.request('/staff/journeys.js', cashier.a)).text, /export function guideWork/);
  assert.match((await h.request('/staff/workflows.js', cashier.a)).text, /export function registerWorkflows/);
});

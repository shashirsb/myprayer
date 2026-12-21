import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eoFirstDay } from '../src/eo-first-day.ts';
import { officerHandoffText } from '../src/registry-drawer.ts';
import { workload } from '../src/workload.ts';
import type { TempleRecord } from '../src/registry.ts';

const temple = { id: 'kar-tm999001', registryCode: 'TR-KARNATAKA-000001', externalIds: [], name: 'Sri Vishnu Saraswathy Temple', jurisdiction: 'mysuru', stateScope: 'karnataka', status: 'active',
  ticketing: { state: 'not_requested', kinds: [] }, version: 1, createdAt: '', updatedAt: '', origin: 'onboarding' } as unknown as TempleRecord;

test('Red Team RT1-D6: the EO first-day panel names the temple, the order, the approver and the first steps, and escapes text', () => {
  const html = eoFirstDay({ person: 'Meera <b>Rao</b>', templeName: 'Sri Vishnu Saraswathy Temple', templeId: 'KAR-TM999001', district: 'mysuru', registryCode: 'TR-KARNATAKA-000001',
    dc: { name: 'Girish Bhat', phone: '9000010099' }, order: { reference: 'SYNTHETIC-GO-RT-001-2026', validUntil: '2031-12-21T18:29:59.000Z' }, closed: 21 });
  for (const need of ['Welcome, Meera &lt;b&gt;Rao&lt;/b&gt;', 'Sri Vishnu Saraswathy Temple', 'KAR-TM999001', 'SYNTHETIC-GO-RT-001-2026', 'no amount limit', 'Girish Bhat', '9000010099', 'Ask to open a service', 'Add your administrators and workers', '>21<'])
    assert.ok(html.includes(need), need);
  assert.ok(!html.includes('<b>Rao'));
});
test('Red Team RT1-D6: with no order recorded the panel says approvals wait for it, and a limit is shown in rupees', () => {
  assert.match(eoFirstDay({ templeName: 'T', closed: 3 }), /No department order is recorded for you yet/);
  assert.match(eoFirstDay({ templeName: 'T', closed: 3, order: { reference: 'GO-1234', validUntil: '2031-12-21T18:29:59.000Z', maximumAmountMinor: 5_000_000 } }), /₹50,000 for each decision/);
});
test('Red Team RT1-D2: the officer handoff does not tell the sole District Commissioner that a different approver decides', () => {
  const sole = officerHandoffText(temple, true), cascade = officerHandoffText(temple);
  assert.match(sole, /only Ministry officer/); assert.doesNotMatch(sole, /different registry approver/);
  assert.match(cascade, /different registry approver/);
});
test('Red Team RT1-D5: a service that is not set up yet has nothing to count (not a failure); any other failure is still reported', async () => {
  const nav = [{ id: 'devotee', icon: 'box', label: 'Devotee services', href: '/temple/devotee' }, { id: 'stores', icon: 'box', label: 'Stores', href: '/temple/stores' }];
  const board = workload(nav, new Map());
  board.read('/temple/devotee', async () => { throw new Error('catalogue_not_available'); });
  board.read('/temple/devotee', async () => { throw new Error('ticketing_not_available'); });
  board.read('/temple/stores', async () => { throw new Error('private failure'); });
  const v = await board.collect();
  assert.deepEqual(v.unavailable, ['Stores']);
  assert.ok(v.checked.includes('Devotee services'));
});

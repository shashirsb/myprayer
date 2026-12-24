// Red Team Phase 4: money that waits too long raises an alert (donations with no bank deposit), and it clears once the money is banked.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeFundAlerts } from '../src/fund-alerts.ts';
import { fundWorld } from './fund-world.ts';

test('a donation not banked after 72 hours raises one deposit-overdue alert that clears when it is banked', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const { h } = w;
  await w.donate('a');
  const alerts = makeFundAlerts(h.fundStore, { activeActor: async () => { throw new Error('unused'); } } as never, { registry: h.registryStore as never, clock: h.clock });
  assert.deepEqual(await alerts.sweep(), { raised: 0, escalated: 0, resolved: 0 }, 'a fresh receipt is not overdue');
  h.advance(71 * 3_600_000);
  assert.equal((await alerts.sweep()).raised, 0, 'not yet after 71 hours');
  h.advance(2 * 3_600_000);
  assert.equal((await alerts.sweep()).raised, 1, 'overdue after 73 hours');
  const open = [...h.fundStore.data.alerts.values()].filter(a => a.open);
  assert.equal(open[0].source.kind, 'deposit_overdue');
  assert.match(open[0].source.ref, /1 receipt not banked since/);
  assert.equal((await alerts.sweep()).raised, 0, 'the same condition is one alert');
  // Banking the receipt clears it.
  const d = [...h.fundStore.data.donations.values()][0];
  d.remittanceId = 'banked-by-test';
  assert.equal((await alerts.sweep()).resolved, 1);
});

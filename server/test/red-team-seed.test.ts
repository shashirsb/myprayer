import assert from 'node:assert/strict';
import { test } from 'node:test';
import { goldenDc, seedPlan } from '../dev/red-team/golden-dc.ts';

const dc = goldenDc.login;
test('Red Team seed: an empty environment is initialised', () => {
  assert.equal(seedPlan({ accounts: [], credentials: [], temples: 0, seedEvent: false }), 'initialise');
});
test('Red Team seed: a restart keeps everything, whoever and whatever else exists', () => {
  assert.equal(seedPlan({ accounts: [dc], credentials: [dc], temples: 0, seedEvent: true }), 'restart');
  assert.equal(seedPlan({ accounts: [dc, 'ravi-kumar', 'asha-rao'], credentials: [dc, 'ravi-kumar', 'asha-rao'], temples: 2, seedEvent: true }), 'restart');
});
test('Red Team seed: partial or unrecognised states are refused with instructions and nothing is written', () => {
  for (const state of [
    { accounts: [dc], credentials: [], temples: 0, seedEvent: true },
    { accounts: [dc], credentials: [dc], temples: 0, seedEvent: false },
    { accounts: [], credentials: [], temples: 1, seedEvent: false },
    { accounts: ['someone-else'], credentials: ['someone-else'], temples: 0, seedEvent: false },
    { accounts: [], credentials: [dc], temples: 0, seedEvent: true },
  ]) assert.throws(() => seedPlan(state), /reset\.sh/);
});

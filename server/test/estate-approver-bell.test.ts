// Every estate decision waiting for the named approver is on Property today's bell, and the proposer is never counted (Shashi, 2026-12-20).
import assert from 'node:assert/strict';
import test from 'node:test';
import { estateUiWorld } from './estate-ui-world.ts';

test('the bell lists every decision waiting for the approver (lease, renewal, closure, auction, encroachment) and none for the proposer', async () => {
  const x = await estateUiWorld();
  const bell = async (who: string) => {
    const page = await x.h.request('/temple', who);
    const scope = page.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const reply = await x.h.once('/temple/workload?approvals=1', who, undefined, { 'x-work-scope': scope });
    assert.equal(reply.status, 200);
    return JSON.stringify(reply.json().approvals);
  };
  const id = (label: string) => [...x.names.entries()].find(([, v]) => v === '{' + label + '}')?.[0] ?? '';
  const mine = await bell(x.sessions.administrator);
  for (const label of ['lease proposed', 'revision proposed', 'renewal proposed', 'closure proposed', 'auction open', 'encroachment']) {
    const rec = id(label);
    assert.ok(rec, label);
    assert.ok(mine.includes(rec), 'the approver is counted for ' + label);
  }
  const eo = await bell(x.sessions.finalOfficer);
  for (const label of ['lease proposed', 'renewal proposed', 'closure proposed', 'auction open']) assert.ok(eo.includes(id(label)), 'the Executive Officer is counted for ' + label);
  const theirs = await bell(x.sessions.clerk);
  for (const label of ['renewal proposed', 'closure proposed']) assert.ok(!theirs.includes(id(label)), 'the proposer is not counted for ' + label);
});

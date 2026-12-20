// Government oversight Today boards (module 18): decisions are on the page and in the bell, for the Executive Officer and the Ministry officers, and no link on a board is dead.
import assert from 'node:assert/strict';
import test from 'node:test';
import { oversightContractWorld } from './oversight-contract-world.ts';

test('the Executive Officer sees the red flags to answer on Today and in the bell; others only follow them', async () => {
  const x = await oversightContractWorld();
  const bell = async (who: string) => {
    const page = await x.h.request('/temple/oversight', who);
    assert.equal(page.status, 200);
    const scope = page.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const reply = await x.h.once('/temple/workload?approvals=1', who, undefined, { 'x-work-scope': scope });
    assert.equal(reply.status, 200);
    return { page: page.text, bell: JSON.stringify(reply.json()) };
  };
  const eo = await bell(x.sessions.executiveOfficer);
  assert.match(eo.page, /Decisions for you/);
  assert.match(eo.page, /Answer this flag/);
  assert.match(eo.bell, /Answer:/);
  assert.match(eo.bell, /\/temple\/oversight\/flags\//);
  const reader = await bell(x.sessions.administrator);
  assert.doesNotMatch(reader.page, /Answer this flag/);
  assert.doesNotMatch(reader.bell, /Answer:/);
});

test('the District Commissioner sees what to check on Today and in the bell, and the board links all open', async () => {
  const x = await oversightContractWorld();
  const page = await x.h.request('/ministry/oversight', x.sessions.commissioner);
  assert.equal(page.status, 200);
  assert.match(page.text, /Decisions for you/);
  const scope = page.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
  assert.ok(scope);
  const reply = await x.h.once('/ministry/workload?approvals=1', x.sessions.commissioner, undefined, { 'x-work-scope': scope });
  assert.equal(reply.status, 200);
  assert.match(JSON.stringify(reply.json()), /Check the answer|Close the flag|exports?/i);
  const links = [...new Set([...page.text.matchAll(/<a\b[^>]*\shref="(\/(?:ministry|temple)\/oversight[^"#]*)/g)].map(m => m[1].replaceAll('&amp;', '&')))];
  assert.ok(links.length > 5);
  for (const l of links) assert.equal((await x.h.request(l, x.sessions.commissioner)).status, 200, l);
});

test('the temple board links all open for the Executive Officer', async () => {
  const x = await oversightContractWorld();
  const page = await x.h.request('/temple/oversight', x.sessions.executiveOfficer);
  const links = [...new Set([...page.text.matchAll(/<a\b[^>]*\shref="(\/temple\/oversight[^"#]*)/g)].map(m => m[1].replaceAll('&amp;', '&')))];
  assert.ok(links.length > 3);
  for (const l of links) assert.equal((await x.h.request(l, x.sessions.executiveOfficer)).status, 200, l);
});

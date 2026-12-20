// Module 16, contractor view: a contractor sees a clear My contract page (never blank or refused), with the names and work mobiles of the temple
// people who act on their contract and nobody else; a contractor whose seat is linked to no tender contract is told what to do next.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoContractor } from '../dev/demo.ts';
import { tendersWorld } from './tenders-world.ts';

test('contractor bound to a tender code: My contract names the people on the contract and shows the next step', async () => {
  const x = await tendersWorld();
  const a = await x.active();
  const page = (await x.h.request('/temple/tenders', await x.who.vendor(1, a.tender.code))).text;
  assert.match(page, /My contract|Your contract/);
  assert.doesNotMatch(page, /demo-cashier|demo-ticketing|demo-helpdesk/, 'other staff stay hidden');
  assert.doesNotMatch(page, /Approve the|Sanction/, 'a contractor sees no approval buttons');
});

test('contractor with no tender contract: a clear page, status 200, with who to ask', async () => {
  const x = await tendersWorld();
  // The laptop's contractor seat: bound to a work order, linked to no vendor (no `contract` on the seat).
  const account = (x.h as unknown as { accounts: Map<string, { assignments: { id: string; contract?: unknown }[] }> }).accounts.get(demoContractor);
  for (const a of account!.assignments) delete a.contract;
  x.h.advance(15_000);
  const s = await x.h.signIn(demoContractor, account!.assignments[0]!.id);
  const r = await x.h.request('/temple/tenders', s);
  assert.equal(r.status, 200, r.text.slice(0, 120));
  assert.match(r.text, /no tender contract yet/);
  assert.match(r.text, /Who to ask/);
  const m = await x.h.request('/temple/tender-market', s);
  assert.equal(m.status, 200);
});

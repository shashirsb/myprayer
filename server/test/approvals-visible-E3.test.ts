// EO approvals are visible, E3 (2026-12-20): Property and leases Today lists the renewals, rent revisions, closures, auctions and encroachments waiting for the EO,
// the same ones the approval bell counts, and each one opens its record page and can be decided there.
import assert from 'node:assert/strict';
import test from 'node:test';
import { withEo } from './eo-world.ts';
import { lifecycleWorld } from './estate-world.ts';

test('Property today lists every renewal, revision, closure, auction and encroachment waiting for the EO, as many as the bell, and the EO decides them', async () => {
  const x = await lifecycleWorld();
  const e = await withEo(x.w);
  const { h, w, post } = x;
  const lease = async (fields: Record<string, unknown>) => {
    const p = await x.property();
    const l = (await w.ok(h.request('/v1/estate/leases', x.clerk.a, { property: p.id, requestKey: w.next('lse'), lesseeName: 'SR Enterprise', lesseeKind: 'organisation', purpose: 'Parking', rent: '9000', startMonth: '2026-01', termMonths: '24', dueDay: '5', ...fields }))).lease;
    await w.ok(h.request('/v1/estate/leases/decide', e.eo, { lease: l.id, decision: 'approve', reason: 'Approved by the EO' }), 200);
    return l;
  };
  const renewal = (await w.ok(post('/v1/estate/renewals', x.clerk.a, { lease: (await lease({ startMonth: '2026-03', termMonths: '12' })).id, months: '12', rent: '9500', reason: 'Renewal for another year' }))).record;
  const revision = (await w.ok(post('/v1/estate/revisions', x.clerk.a, { lease: (await lease({})).id, fromMonth: '2027-02', rent: '9900', reason: 'Market revision of 10 %' }))).record;
  const closure = (await w.ok(post('/v1/estate/closures', x.clerk.a, { lease: (await lease({})).id, kind: 'surrender', lastMonth: '2027-01', reason: 'Lessee surrenders the shop' }))).closure;
  const auctionProp = await x.property();
  const auction = (await w.ok(post('/v1/estate/auctions', x.clerk.a, { property: auctionProp.id, reserveRent: '5000', startMonth: '2027-02', termMonths: '11', closesOn: '2027-01-20', purpose: 'Pooja articles shop' }))).record;
  await w.ok(post('/v1/estate/auctions/bids', x.clerk.a, { auction: auction.id, bidderName: 'Synthetic Bidder One', amount: '5200', bidderPhone: '9000011111' }));
  const enc = (await w.ok(post('/v1/estate/encroachments', x.clerk.a, { property: (await x.property()).id, location: 'North compound wall', description: 'A tea stall built against the north wall', extentSqm: '6', photoHash: 'b'.repeat(64) }))).encroachment;
  const all = [renewal, revision, closure, auction, enc];
  const ids = all.map(r => r.id);
  const onPage = async (who: string) => { const t = (await h.request('/temple/estate', who)).text; return ids.filter(id => t.includes('href="/temple/estate/records/' + id + '"')); };
  const inBell = async (who: string) => (await e.bell(who)).filter(i => ids.some(id => i.href.includes(id))).length;

  const text = (await h.request('/temple/estate', e.eo)).text;
  assert.deepEqual(await onPage(e.eo), ids, 'the Today page links every record');
  assert.equal(await inBell(e.eo), ids.length, 'the bell counts the same five');
  assert.equal([...text.matchAll(/data-estate-decide-record=/g)].length, await inBell(e.eo), 'cards on the page equal bell items');
  assert.match(text, /Also needs your decision/);
  assert.deepEqual(await onPage(x.clerk.a), [], 'the person who raised them is not shown the cards');
  for (const id of ids) assert.match((await h.request('/temple/estate/records/' + id, e.eo)).text, /renewal-approve|revision-approve|closure-approve|auction-approve|encroachment-resolve/, 'record page opens with its decision');

  const decide: [string, string, Record<string, unknown>][] = [
    ['/v1/estate/renewals/decide', renewal.id, { renewal: renewal.id, decision: 'approve', reason: 'Renewal approved' }],
    ['/v1/estate/revisions/decide', revision.id, { revision: revision.id, decision: 'approve', reason: 'Revision approved' }],
    ['/v1/estate/closures/decide', closure.id, { closure: closure.id, decision: 'approve', reason: 'Surrender accepted' }],
    ['/v1/estate/auctions/close', auction.id, { auction: auction.id, decision: 'close', reason: 'Highest bid accepted' }],
    ['/v1/estate/encroachments/resolve', enc.id, { encroachment: enc.id, outcome: 'removed', reason: 'The stall was removed' }]];
  let left = ids.length;
  for (const [path, id, body] of decide) {
    const r = await h.request(path, e.eo, body);
    assert.equal(r.status, 200, r.text);
    left--;
    assert.ok(!(await onPage(e.eo)).includes(id), 'decided, so gone from the page');
    assert.equal(await inBell(e.eo), left, 'page and bell agree after each decision');
  }
  assert.doesNotMatch((await h.request('/temple/estate', e.eo)).text, /Also needs your decision/);
});

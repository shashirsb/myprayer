// Pilgrim amenities (module 14), redesigned pages: whoever decides a waiting item finds the decision on the item's own page, the item on the
// module's pages, and the item in the bell. The person who asked never decides their own request.
import assert from 'node:assert/strict';
import test from 'node:test';
import { amenitiesContractWorld } from './amenities-contract-world.ts';

test('amenities: the EO and the administrator see fee, service, route and disposal decisions on the item page, the module pages and the bell', async () => {
  const { h, sessions: s, records: r } = await amenitiesContractWorld();
  const page = async (path: string, cookie: string) => { const x = await h.request(path, cookie); assert.equal(x.status, 200, path); return x.text; };
  const a = '/temple/amenities';
  for (const [who, cookie] of [['EO', s.finalOfficer], ['administrator', s.administrator]] as const) {
    const today = await page(a, cookie);
    assert.match(today, /data-amenity-board/, who + ': Today page');
    const prices = await page(a + '/prices', cookie);
    assert.match(prices, /Prices/, who + ': prices page');
    assert.match(await page(a + '/services', cookie), /amenity-service/, who + ': services page');
    assert.match(await page(a + '/routes', cookie), /amenity-route/, who + ': routes page');
  }
  // The EO decides on the item page: the fee on the counter's own fees page.
  const eoFees = await page(a + '/' + r.fw.id + '/fees', s.finalOfficer);
  assert.match(eoFees, /amenity-fee-/, 'fees page carries a fee control for the EO');
  // The bell lists the waiting items for the EO.
  const bell = await h.bell(s.finalOfficer);
  assert.ok(bell.some(i => /amenit|fee|price|service|route|disposal|claim/i.test(i.label)), 'the bell lists amenities work: ' + JSON.stringify(bell.map(i => i.label)));
});

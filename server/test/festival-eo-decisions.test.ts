// Festival Control (module 13), redesigned pages: whoever decides a waiting item finds the decision on the item's own page, the item on the module's page
// (Festival control today) and the item in the bell. The person who asked never decides their own request and is told who decides, by name.
import assert from 'node:assert/strict';
import test from 'node:test';
import { festivalContractWorld } from './festival-contract-world.ts';

test('festival: the EO sees every decision on the item page, the module page and the bell; the administrator sees what is theirs and waits for the EO for the rest', async () => {
  const { h, sessions: s, records: r } = await festivalContractWorld();
  const page = async (path: string, cookie: string) => { const x = await h.request(path, cookie); assert.equal(x.status, 200, path); return x.text; };
  const f = '/temple/festivals';
  const today = await page(f, s.finalOfficer);
  assert.match(today, /data-festival-board/, 'Today page');
  assert.match(today, /Decisions for you/);
  for (const kind of ['plan', 'notice', 'announcement', 'prices', 'review']) assert.match(today, new RegExp(`data-wait="${kind}"[^>]* data-decide`), 'EO: decision row ' + kind);
  // The item pages carry the decision form.
  assert.match(await page(f + '/' + r.pend.id, s.finalOfficer), /action="\/v1\/festival\/plans\/decide"/, 'plan decision on the plan page');
  assert.match(await page(f + '/' + r.live.id + '/notices', s.finalOfficer), /action="\/v1\/festival\/notices\/publish"/, 'notice publish on the notices page');
  const ext = await page('/temple/festival-extensions/' + r.live.id, s.finalOfficer);
  assert.match(ext, /action="\/v1\/festival\/announcements\/decide"/, 'announcement decision on the extras page');
  assert.match(ext, /action="\/v1\/festival\/prices\/decide"/, 'price decision on the extras page');
  assert.match(await page(f + '/' + r.closed.id + '/review', s.finalOfficer), /action="\/v1\/festival\/reviews\/decide"/, 'review decision on the review page');
  // The festival's own page leads with what waits for the EO on it.
  const livePage = await page(f + '/' + r.live.id, s.finalOfficer);
  assert.match(livePage, /data-pa="festival-work"/, 'live festival page lists its decisions');
  assert.match(livePage, /data-wait="announcement"/);
  assert.match(await page(f + '/' + r.live.id, s.officer), /Waiting for [^<]* to approve them/, 'the drafter of the prices sees who decides');
  // The bell lists each one for the EO.
  const bell = await h.bell(s.finalOfficer);
  const labels = bell.map(i => i.label).join(' | ');
  for (const part of [/Festival plan · Pending festival/, /Festival notice · /, /Festival announcement · /, /Counter prices /, /After-action review of Closed festival/]) assert.match(labels, part, 'bell: ' + part);
  // The one who asked sees who decides, not a decision.
  const officer = await page(f, s.officer);
  assert.match(officer, /Waiting for someone else/);
  assert.doesNotMatch(officer, /data-wait="plan"[^>]* data-decide/, 'the drafter never decides the plan');
  assert.match(officer, /Waiting for [^<]*(approve|publish)/);
  // The festival administrator: control room and planner, but the approvals are the EO's.
  const admin = await page(f, s.administrator);
  assert.match(admin, /data-festival-board/);
  assert.doesNotMatch(admin, /data-wait="plan"[^>]* data-decide/);
  // Crowd marshal and volunteer: their own page, no decisions.
  for (const cookie of [s.marshal, s.volunteer]) { const t = await page(f, cookie); assert.match(t, /My festival shifts/); assert.doesNotMatch(t, /data-decide/); }
  // Every screen is a page of its own: no drawer links remain on the module page.
  assert.doesNotMatch(today, /data-opens-drawer/);
});

// Phase 10: the cleanliness reports pack (twelve reports, CSV, English and Kannada print) and the Executive Officer and District Commissioner dashboards.
import assert from 'node:assert/strict';
import test from 'node:test';
import { packKinds } from '../src/sanitation-pack.ts';
import { sanitationWorld } from './sanitation-world.ts';

test('reports pack: every report opens, exports CSV, prints in English and Kannada; the dashboard and Ministry counts reconcile', async () => {
  const x = await sanitationWorld();
  const { h, w } = x;
  await x.checklist('a');
  const yard = await x.area('a', { category: 'waste-yard', name: 'Waste yard' });
  const cleaner = await x.pick('demo-cleaner');
  await x.once(yard.id, { assignee: cleaner });
  const post = (path: string, who: string, body: Record<string, unknown>) => h.request('/v1/sanitation/registers/' + path, who, { requestKey: w.next('pk'), ...body });
  await w.ok(post('waste', x.cleaner.a, { area: yard.id, stream: 'wet', quantityKg: 12 }), 201);
  await w.ok(post('pest', x.cleaner.a, { area: yard.id, pest: 'rodent', severity: 'critical' }), 201);
  await w.ok(post('hazard', x.cleaner.a, { area: yard.id, hazard: 'septic-tank', description: 'Asked to climb into the septic tank' }), 201);
  const day = w.today, q = (kind: string, extra = '') => `/temple/sanitation-reports?kind=${kind}&from=${day}&to=${day}${extra}`;
  for (const [kind] of packKinds) {
    const page = await h.request(q(kind), x.officer.a);
    assert.equal(page.status, 200, kind + ' ' + page.text.slice(0, 200));
    assert.ok(page.text.includes(`data-sanitation-report="${kind}"`), kind);
    const csv = await h.request(q(kind, '&format=csv'), x.officer.a);
    assert.equal(csv.status, 200, kind + ' csv');
    assert.match(csv.text, /^"?[^\n]+\n/);
    const print = await h.request(q(kind, '&format=print&lang=kn'), x.officer.a);
    assert.equal(print.status, 200, kind + ' print');
    assert.ok(print.text.includes('lang="kn"') && print.text.includes('ಕರ್ನಾಟಕ ಸರ್ಕಾರ'), kind + ' kannada print');
  }
  assert.ok((await h.request(q('waste'), x.officer.a)).text.includes('wet'), 'the waste report shows the stream');
  assert.equal((await h.request(q('waste'), x.clerk)).status, 403, 'the storekeeper reads no cleanliness report');
  assert.equal((await h.request('/temple/sanitation-reports?kind=waste&from=2020-01-01&to=' + day, x.officer.a)).status, 400, 'a period longer than a year is refused');
  // The dashboard: the Executive Officer sees counts of their own temple; another temple's officer sees theirs only; the DC sees counts per temple and nothing else.
  const dash = await h.request('/temple/sanitation-dashboard', x.officer.a);
  assert.equal(dash.status, 200, dash.text.slice(0, 200));
  assert.match(dash.text, /data-count="Open hazards">1</);
  assert.match(dash.text, /data-acts="Executive Officer">/, "the dashboard names the responsible role for open hazards");
  assert.match(dash.text, /data-count="Open pest problems">1</);
  const other = await h.request('/temple/sanitation-dashboard', x.officer.b);
  assert.match(other.text, /data-count="Open hazards">0</);
  const dc = await h.request('/ministry/sanitation-dashboard', x.ministry1);
  assert.equal(dc.status, 200, dc.text.slice(0, 200));
  assert.ok(!dc.text.includes('Asked to climb'), 'the Ministry sees counts, not text');
});

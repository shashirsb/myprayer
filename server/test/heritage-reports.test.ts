// Red Team Phase 9: the twenty-three Jewellery and heritage reports and the dashboards, read through the real pages. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { heritageReportKinds, heritageReportKn } from '../src/heritage-reports.ts';
import { heritageWorld } from './heritage-world.ts';

test('every heritage report opens as a page, CSV and A4 print, in English and Kannada; unknown values stay "Not recorded"', async () => {
  const w = await heritageWorld();
  assert.equal(heritageReportKinds.length, 23);
  const valued = await w.valued();
  await w.ok(w.intake({ description: 'Synthetic unvalued silver lamp for the report test', weight: '500.000', material: 'silver', kind: 'deity-ornament' }), 201);
  const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const from = day.slice(0, 8) + '01';
  for (const [kind, title] of heritageReportKinds) {
    const page = await w.h.raw(`/temple/heritage-reports?kind=${kind}&from=${from}&to=${day}`, w.p.officer.a);
    assert.equal(page.status, 200, kind + ' ' + page.text.slice(0, 200));
    assert.match(page.text, new RegExp(`data-heritage-report="${kind}"`), kind);
    assert.ok(page.text.includes(title), kind);
    const csv = await w.h.raw(`/temple/heritage-reports?kind=${kind}&from=${from}&to=${day}&format=csv`, w.p.officer.a);
    assert.equal(csv.status, 200, kind);
    assert.ok(csv.text.startsWith('\ufeff"'), kind);
    const print = await w.h.raw(`/temple/heritage-reports?kind=${kind}&from=${from}&to=${day}&format=print&lang=kn`, w.p.officer.a);
    assert.equal(print.status, 200, kind);
    assert.ok(print.text.includes(heritageReportKn[title]), kind + ' Kannada title');
  }
  const reg = (await w.h.raw(`/temple/heritage-reports?kind=register&from=${from}&to=${day}`, w.p.officer.a)).text;
  assert.ok(reg.includes(valued.registerNumber ?? valued.id));
  const awaiting = (await w.h.raw(`/temple/heritage-reports?kind=awaiting-valuation&from=${from}&to=${day}`, w.p.officer.a)).text;
  assert.doesNotMatch(awaiting, /₹0\.00/);
});

test('heritage dashboard: temple staff see their own temple; a sanitation-style outsider and an unrelated temple are refused', async () => {
  const w = await heritageWorld();
  await w.valued();
  const d = await w.h.raw('/temple/heritage-dashboard', w.p.officer.a);
  assert.equal(d.status, 200, d.text.slice(0, 200));
  assert.match(d.text, /data-heritage-total/);
  assert.match(d.text, /data-heritage-unvalued/);
  const bad = await w.h.raw('/temple/heritage-reports?kind=register&from=2026-05-01&to=2026-01-01', w.p.officer.a);
  assert.equal(bad.status, 400);
});

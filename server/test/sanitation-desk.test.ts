// Phase 10: the staff pages for devotee reports, shifts, cleaning materials and registers open for the right roles and show only what the role can do.
import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitationWorld } from './sanitation-world.ts';

test('desk pages: each page opens for the roles that hold the power and shows the right forms', async () => {
  const x = await sanitationWorld();
  const { h, w } = x;
  await x.checklist('a');
  await x.area('a', { category: 'water-points', name: 'Drinking water point' });
  const get = async (path: string, who: string) => { const r = await h.request(path, who); assert.equal(r.status, 200, path + ' ' + r.text.slice(0, 200)); return r.text; };
  const sup = await get('/temple/sanitation/registers', x.supervisor.a);
  for (const f of ['register-waste', 'register-water', 'register-pest', 'register-hazard']) assert.ok(sup.includes(`data-form="${f}"`), f);
  const att = await get('/temple/sanitation/registers', x.cleaner.a);
  assert.ok(att.includes('register-waste') && att.includes('register-hazard'));
  const shifts = await get('/temple/sanitation/shifts', x.supervisor.a);
  assert.ok(shifts.includes('data-form="shift-plan"'));
  assert.ok(!(await get('/temple/sanitation/shifts', x.cleaner.a)).includes('data-form="shift-plan"'), 'an attendant cannot plan shifts');
  assert.ok((await get('/temple/sanitation/materials', x.cleaner.a)).includes('data-form="sanitation-material-request"'));
  assert.ok(!(await get('/temple/sanitation/reports', x.supervisor.a)).includes('data-no-access'));
  assert.ok((await get('/temple/sanitation/reports', x.cleaner.a)).includes('data-no-access'), 'an attendant does not see devotee reports');
  assert.ok((await get('/temple/sanitation', x.supervisor.a)).includes('data-sanitation-registers-link'));
  void w;
});

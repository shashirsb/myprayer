import test from 'node:test';
import assert from 'node:assert/strict';
import { itmsIdentity, templeIdentifier } from '../src/temple-profile.ts';
import { moduleHome } from '../src/module-milestones.ts';
import { shell } from '../src/layout.ts';

const { compact, expand, mixed } = await import(new URL('../assets/staff/references.js', import.meta.url).href);
const a = 'TR-SYN-STATE-000006', b = 'TR-SYN-STATE-000007';

test('display only the exact current temple series and sequence without changing the number', () => {
  for (const ref of ['WO/000003','TILL/000003','ACM-2026/000008','TKT-2026/10000000000/02','FRC/0000001','PR/000001']) {
    const full = a + '/' + ref;
    assert.equal(compact('Record (' + full + ')', a), 'Record (' + ref + ')');
    assert.equal(compact(full, b), full);
    assert.equal(compact(ref, a), ref);
    assert.equal(expand(ref,a),full);
    assert.equal(expand(full,a),full);
    assert.equal(expand(ref,b),b + '/' + ref);
  }
  for (const text of [a, a + '/ABC', a + '/WO/000003x', 'old-' + a + '/WO/000003', '/temples/' + a + '/WO/000003', a + '/settings/abc'])
    assert.equal(compact(text,a),text);
  assert.equal(compact(a + '/WO/000003', undefined),a + '/WO/000003');
  assert.equal(mixed(a + '/WO/000003 ' + b + '/WO/000003',a), true);
});

test('the shared shell supplies a scope only to temple screens', () => {
  for (const workspace of ['temple','ministry'] as const) {
    for (const current of workspace === 'temple' ? ['/temple', '/temple/assets', '/temple/staffing', ...Object.values(moduleHome)] : ['/ministry']) {
      const page = shell({ title: 'Test', context: { workspace, workspaceLabel: 'Staff', role: 'Staff', place: 'Lotus' },
        nav: [], current, main: 'Records', registryCode: a });
      assert.equal(page.includes('name="temple-registry-code" content="' + a + '"'), workspace === 'temple', current);
    }
  }
});

test('only matching ITMS identifiers are displayed and synthetic registry numbers stay separate', () => {
  const profile = { state: 'KAR', itms: 'TM000020', temple_id: 'KAR-TM000020',
    source_system: { provider: 'Karnataka_HRCE_ITMS', itms_code: 'TM000020', internal_tid: 20, muzrai_grade: 'A', source_url: 'https://itms.kar.nic.in/' } };
  assert.equal(templeIdentifier({ registryCode:a, ...itmsIdentity(profile) }), 'Temple ID KAR-TM000020');
  for (const incomplete of [{}, { ...profile, temple_id: 'KAR-TM000021' }, { ...profile, itms: 'TM000006' }])
    assert.equal(templeIdentifier({ registryCode:a, ...itmsIdentity(incomplete) }), 'Registry code ' + a);
});

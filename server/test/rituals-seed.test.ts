// The opt-in local demo seed for the ritual calendar (module 11) runs through the real services and leaves both temples demonstrable:
// module active, CR rules as labelled synthetic fixtures (never departmental), an adopted synthetic panchanga, temple A's utsava calendar,
// verified qualifications, festival and ekadashi series with provenance, and rituals at both temples. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin } from '../dev/demo.ts';
import { harness } from './demo-harness.ts';

test('demo seed: two temples with rules as synthetic fixtures, calendar sources, qualifications and rituals', async () => {
  const h = await harness({ env: { MYPRAYER_DEMO_RITUALS_SEED: 'local' } });
  const lead = await h.signIn(demoLogin, 'ritual-lead@temple-a');
  const v = (await h.request('/v1/rituals?days=60', lead)).json();
  assert.equal(v.moduleState, 'active');
  assert.ok(Object.values(v.rules as Record<string, { state: string }>).every(r => r.state === 'approved-synthetic-fixture'));
  assert.equal(v.productionReady, false, 'synthetic fixtures never make production ready');
  assert.match(v.adoption.sourceNumber, /\/PNC\/0001$/);
  assert.ok(v.festivals.some((f: { festival: string }) => f.festival === 'Brahmotsava (synthetic)'));
  const series = [...(await h.hospitalityStore.find('ritualSeries', { institution: 'syn-temple-a' }, 100))];
  assert.ok(series.some(s => s.repeat === 'festival' && s.provenance?.kind === 'utsava'));
  assert.ok(series.some(s => s.repeat === 'tithi' && s.tithi === 'ekadashi' && s.provenance?.kind === 'panchanga'));
  const quals = await h.hospitalityStore.find('ritualQualifications', { institution: 'syn-temple-a', status: 'verified' }, 100);
  assert.equal(quals.length, 4);
  assert.ok((await h.hospitalityStore.find('ritualOccurrences', { institution: 'syn-temple-b' }, 100)).length >= 5);
  const rules = await h.hospitalityStore.find('rules', { status: 'approved' }, 100);
  assert.ok(rules.filter(r => r.rule.startsWith('CR-')).every(r => r.synthetic && r.decision?.orderReference.startsWith('SYNTHETIC-FIXTURE/')));
});

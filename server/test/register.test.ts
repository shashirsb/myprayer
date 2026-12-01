import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

type Item = { id: string; category: string; classification: string; implementation: string; implementationState: string; tests: string[]; evidence: unknown[]; postBuildReview: string;
  source: { verified: boolean; verifiedOn: string | null; url: string | null; reference: string; instrument: string; issuingAuthority: string; verifiedHow: string };
  applicability: { confirmed: boolean }; currentStatus: { stayOrSupersession: string } };
const root = new URL('../../', import.meta.url);
const register = JSON.parse(await readFile(new URL('docs/compliance/obligations-register.json', root), 'utf8')) as { version: string; items: Item[]; classifications: string[] };

test('every register item carries the required fields and a known classification', () => {
  assert.match(register.version, /^\d+\.\d+\.\d+$/);
  const ids = new Set<string>();
  for (const item of register.items) {
    assert.ok(!ids.has(item.id), 'duplicate id ' + item.id); ids.add(item.id);
    assert.ok(register.classifications.includes(item.classification), item.id);
    for (const key of ['category', 'implementation', 'implementationState'] as const) assert.ok(item[key], item.id + ' ' + key);
    assert.ok(item.source.instrument && item.source.issuingAuthority && item.source.reference && item.source.verifiedHow, item.id + ' source');
    assert.ok(['verified', 'pending-verification'].includes(item.currentStatus.stayOrSupersession), item.id);
    assert.equal(item.postBuildReview, 'required', item.id);
  }
  for (const needed of ['finance', 'procurement', 'accessibility', 'privacy', 'hosting', 'retention', 'signoff']) assert.ok(register.items.some(i => i.category === needed), 'category ' + needed);
  for (const kind of register.classifications) assert.ok(register.items.some(i => i.classification === kind), 'classification ' + kind);
});

test('nothing is marked verified without a source, URL and date, and no current-status claim is made unverified', () => {
  for (const item of register.items) {
    if (item.source.verified) assert.ok(item.source.url && item.source.verifiedOn && /^\d{4}-\d{2}-\d{2}$/.test(item.source.verifiedOn), item.id);
    else assert.equal(item.source.verifiedOn, null, item.id);
    // Current status (stays/supersession) was verified for no item in this build.
    assert.equal(item.currentStatus.stayOrSupersession, 'pending-verification', item.id);
    assert.equal(item.applicability.confirmed, false, item.id);
  }
});

test('the register makes no compliance or readiness claims and implemented items point at real tests', async () => {
  const text = JSON.stringify(register.items.map(i => [i.implementation, i.evidence, i.implementationState]));
  assert.doesNotMatch(text, /\b(is|are|fully|now|we are)\s+(government\s+)?(compliant|certified|approved|pilot[- ]ready)\b|\bcompliance (achieved|met|complete)\b/i);
  for (const item of register.items) {
    if (item.implementationState === 'implemented') assert.ok(item.tests.length > 0, item.id + ' needs tests');
    for (const reference of item.tests) {
      const [file, name] = reference.split('::');
      const path = new URL(file.replace(/\.\.\//g, ''), root);
      await access(path);
      if (name) assert.ok((await readFile(path, 'utf8')).toLowerCase().includes(name.toLowerCase().slice(0, 40)), item.id + ' test name not found: ' + reference);
    }
  }
});

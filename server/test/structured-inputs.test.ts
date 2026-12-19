import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const { encodeRows, decodeRows } = await import(new URL('../assets/staff/structured.js', import.meta.url).href);

test('staff rows preserve form contracts and remove empty optional entries', () => {
  for (const [key, value] of Object.entries({
    checks: 'Sweep; photo\nDry floor; critical\nBins; critical; photo',
    times: '06:00,09:30', entries: '2026-12-13;;;Festival',
    invoice: '1=100@1+5\n2=50@1.25+0', rates: '2=11.50', bid: 'RICE=',
    bank: '2026-12-13,CR,250,REF1,,Cash, morning', indent: 'ingredient:abc;10;40',
    milestones: 'Roof;2026-12-13;100', roomLabels: '101,102', directions: 'Repair|5|temple',
  })) {
    assert.equal(encodeRows(key, [...decodeRows(key, value), ['']]), value);
  }
  assert.equal(encodeRows('checks', [['Clean',false,true]]), 'Clean; photo');
});

test('every static row editor has a serializer', () => {
  const src = new URL('../src/', import.meta.url);
  const keys = new Set<string>();
  for (const file of readdirSync(src).filter(f => f.endsWith('.ts'))) {
    const text = readFileSync(new URL(file,src), 'utf8');
    for (const match of text.matchAll(/data-rows="([a-zA-Z.]+)"/g)) keys.add(match[1]!);
  }
  assert.ok(keys.size >= 25);
  for (const key of keys) assert.deepEqual(decodeRows(key, ''), []);
});

test('purchase rows: other goods carry their name and unit after the rate; ingredient lines keep the old form', () => {
  const wire = 'ingredient:x;1000;0.2\ngoods:electrical;40;90;LED bulb 9W;piece';
  assert.deepEqual(decodeRows('indent', wire), [['ingredient:x', '', '', '1000', '0.2'], ['goods:electrical', 'LED bulb 9W', 'piece', '40', '90']]);
  assert.equal(encodeRows('indent', decodeRows('indent', wire)), wire);
  // A name typed before switching the row back to an ingredient is not sent.
  assert.equal(encodeRows('indent', [['ingredient:x', 'LED bulb', 'piece', '5', '1']]), 'ingredient:x;5;1');
});

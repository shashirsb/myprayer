// Ministry pages show a district by name, never by its code (2026-12-20). Display only: links, form values and stored data keep the code.
import assert from 'node:assert/strict';
import test from 'node:test';
import { districtName } from '../src/district-name.ts';
import { estateUiWorld } from './estate-ui-world.ts';

test('districtName: a name field wins, a code becomes words, nothing is invented for an empty code', () => {
  assert.equal(districtName('syn-dist-1'), 'District 1');
  assert.equal(districtName('syn-dist-2'), 'District 2');
  assert.equal(districtName('ka-dist-demo'), 'Demo district');
  assert.equal(districtName('karnataka-north'), 'Karnataka north');
  assert.equal(districtName('syn-dist-1', 'Mysuru'), 'Mysuru');
  assert.equal(districtName(undefined), '');
  assert.equal(districtName(''), '');
});

const visible = (html: string) => html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&#x2F;|&amp;/g, ' ');
test('Ministry pages show no raw district code in their visible text', async () => {
  const x = await estateUiWorld();
  const pages = ['/ministry', '/ministry/estate', '/ministry/estate/temples/' + x.temple, '/ministry/districts', '/ministry/oversight'];
  let seen = 0;
  for (const who of [x.sessions.ministryReviewer, x.sessions.ministryFinance]) for (const path of pages) {
    const r = await x.h.request(path, who);
    if (r.status !== 200) continue;
    seen++;
    assert.doesNotMatch(visible(r.text), /\b(syn|ka)-dist-[\w]+/i, `${path} shows a district code`);
  }
  assert.ok(seen >= 4, 'the Ministry pages opened: ' + seen);
  const est = visible((await x.h.request('/ministry/estate', x.sessions.ministryFinance)).text);
  assert.match(est, /District 1/, 'the district is shown by name');
});

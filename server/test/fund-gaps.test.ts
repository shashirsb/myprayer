// The Donations and hundi gaps Shashi asked to close on 2026-12-18: the hundi counter's Milestones link, box forms for people who may not use
// them, the full number for Audit, choosing a custodian by name, who may witness, and the name on printed papers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { custodianChoices, deciders, nameOf, peopleCards, witnessesAt } from '../src/fund-ux.ts';
import { fundWorld } from './fund-world.ts';

const person = (id: string, name: string, you = false) => ({ name, login: id + '-login', personId: id, you });

test('hundi counter: the Milestones link opens a page', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const page = await w.h.request('/temple/hundi', w.hundi.a);
  const link = /<a href="([^"]*milestones=1)">Milestones<\/a>/.exec(page.text)?.[1];
  assert.equal(link, '/temple/hundi?milestones=1');
  const opened = await w.h.request(link!, w.hundi.a);
  assert.equal(opened.status, 200);
  assert.match(opened.text, /data-module-milestones="funds:open"/);
});

test('box forms are shown only to the person who may use them, and the server still refuses everyone else', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const b = await w.box('a');
  for (const who of [w.accountant.a, w.reviewer.a, w.custodian]) for (const url of ['/temple/hundi/boxes/new', '/temple/hundi/boxes/' + b.id + '/open']) {
    const page = await w.h.request(url, who);
    assert.equal(page.status, 200);
    assert.match(page.text, /data-hundi-boxes/, 'the hundi page itself still opens');
    assert.doesNotMatch(page.text, /data-form="box-(register|open)"/);
  }
  assert.match((await w.h.request('/temple/hundi/boxes/new', w.hundi.a)).text, /data-form="box-register"/);
  assert.match((await w.h.request('/temple/hundi/boxes/' + b.id + '/open', w.hundi.a)).text, /data-form="box-open"/);
  assert.equal((await w.h.request('/v1/hundi/boxes', w.accountant.a, { code: 'NOPE-1', location: 'Main hall', fund: 'general', seal: 'S-1' })).status, 403);
});

test('a receipt shows its full number with a Copy button', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const r = (await w.donate('a', {})).json().receipt;
  const page = await w.h.request('/temple/donations/receipts/' + r.id, w.counter.a);
  assert.ok(page.text.includes(`data-copy-text="${r.number}"`));
});

test('who may witness, decide and keep valuables includes the Hundi administrator, and empty roles are left out', () => {
  const people = { 'executive-officer': [person('eo', 'Asha')], 'hundi-administrator': [person('ha', 'Bala')], 'finance-approver': [] };
  assert.deepEqual(witnessesAt(people), ['executive-officer', 'hundi-administrator']);
  assert.deepEqual(witnessesAt({}), ['executive-officer']);
  assert.deepEqual(deciders(people), ['hundi-administrator']);
  // Where the Executive Officer's decision is final the finance approver is not named at all (fundPeople in src/http.ts).
  assert.deepEqual(deciders({ 'hundi-administrator': people['hundi-administrator'] }), ['executive-officer']);
});

test('a custodian is chosen by name: never yourself, the recorder or the same person twice', () => {
  const people = { 'asset-custodian': [person('me', 'Me', true), person('c1', 'Chitra')], 'hundi-administrator': [person('c1', 'Chitra'), person('rec', 'Recorder'), person('ha', 'Bala')] };
  assert.deepEqual(custodianChoices(people, ['me', 'rec']), [['c1', 'Chitra (Asset custodian)'], ['ha', 'Bala (Hundi administrator)']]);
  assert.equal(nameOf(people, 'c1'), 'Chitra', 'a record names people by person id');
  assert.doesNotMatch(peopleCards(people, ['hundi-administrator'], '', ['rec']), /Recorder/);
});

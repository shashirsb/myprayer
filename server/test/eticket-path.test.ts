// "Open e-ticketing" path (src/eticket-path.ts): one stop at a time read from the registry record, people named with phones, the same forms
// and endpoints as before. Nothing here decides: the stops repeat the registry's own states.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ministryTicketingCard, pathCard, pathStep, phoneText, ticketingStops } from '../src/eticket-path.ts';
import type { People } from '../src/eticket-path.ts';
import type { RegistryChange, TempleRecord } from '../src/registry.ts';

const temple = (state: TempleRecord['ticketing']['state']): TempleRecord => ({
  id: 'syn-sri-vishnuvardhana', registryCode: 'TR-SYN-STATE-000003', externalIds: [], name: 'Sri Vishnuvardhana Temple', jurisdiction: 'syn-dist-1',
  stateScope: 'syn-state', status: 'active', ticketing: { state, kinds: ['darshan', 'seva'] }, version: 2, createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T17:00:00.000Z', origin: 'fixture' });
const change = (kind: 'ticketing' | 'activation', to: 'configuring' | 'active', status: RegistryChange['status'] = 'pending'): RegistryChange => ({
  id: 'chg-1', templeId: 'syn-sri-vishnuvardhana', stateScope: 'syn-state', jurisdiction: 'syn-dist-1', kind, proposed: { ticketing: { state: to, kinds: ['darshan', 'seva'] } },
  before: { ticketing: { state: 'requested', kinds: ['darshan', 'seva'] }, version: 2 }, baseVersion: 2, proposedBy: 'syn-latha-kulkarni', proposedAt: '2026-12-14T17:30:00.000Z',
  reason: 'Forwarding', proposalEventId: 'ev-1', status });
const eoPeople: People = {
  'executive-officer': [{ name: 'Rajesh Hebbar', phone: '9000020001', login: 'syn-rajesh-hebbar', you: true }],
  'registry-operator': [{ name: 'Latha Kulkarni', phone: '9000010012', login: 'syn-latha-kulkarni' }],
  'registry-approver': [{ name: 'Mahesh Shenoy', phone: '9000010013', login: 'syn-mahesh-shenoy' }],
};
const eo = { role: 'executive-officer', eoFinal: true };
const people = eoPeople;
const states = (stops: ReturnType<typeof ticketingStops>) => stops.map(s => s.id + ':' + s.state).join(' ');

// MA-1 (Shashi 2026-12-18): the e-ticket administrator asks, the EO approves, the District Commissioner approves; e-tickets are open.
const asked = (status: string) => ({ id: 'r1', status, to: 'active', requestedAt: '2027-01-10T04:30:00Z', requestedBy: 'syn-admin', reason: 'Counters are ready' }) as never;
test('three stops: the administrator asks, the EO approves, the District Commissioner approves', () => {
  assert.equal(states(ticketingStops(temple('not_requested'), [], eo)), 'ask:now eo:later dc:later');
  assert.equal(states(ticketingStops(temple('not_requested'), [], eo, null, asked('awaiting_eo'))), 'ask:done eo:now dc:later');
  assert.equal(states(ticketingStops(temple('not_requested'), [], { role: 'ticketing-administrator' }, null, asked('awaiting_eo'))), 'ask:done eo:waiting dc:later');
  assert.equal(states(ticketingStops(temple('not_requested'), [], eo, null, asked('requested'))), 'ask:done eo:done dc:waiting');
  assert.equal(states(ticketingStops(temple('active'), [], eo, { cashier: 0 })), 'ask:done eo:done dc:done setup:now staff:now');
  assert.equal(states(ticketingStops(temple('active'), [], eo, { cashier: 1, 'gate-verifier': 1 }, null, 1)), 'ask:done eo:done dc:done setup:now staff:done');
  assert.deepEqual(ticketingStops(temple('not_requested'), [], eo)[0].who, ['ticketing-administrator', 'executive-officer']);
  assert.deepEqual(ticketingStops(temple('not_requested'), [], eo)[2].who, ['registry-approver']);
  assert.equal(ticketingStops(temple('active'), [], eo, { cashier: 1 })[4].action?.href, '/temple/counters');
});

test('the card opens one stop, names the people with a phone to tap and keeps the forms and details', () => {
  const stops = ticketingStops(temple('not_requested'), [], eo);
  const html = pathCard(stops, people, { forms: { request: '<form data-form="request"></form>' }, more: '<dl>facts</dl>' });
  assert.match(html, /data-eticket-path="ask:now"/);
  assert.match(html, /<li class="path-now" data-stop="ask:now" aria-current="step">/);
  assert.match(html, /<form data-form="request"><\/form>/);
  assert.match(html, /<details class="path-more"><summary>More details<\/summary><div class="path-more-body"><dl>facts<\/dl>/);
  const waiting = pathCard(ticketingStops(temple('not_requested'), [], eo, null, asked('requested')), people, {});
  assert.match(waiting, /data-stop="dc:waiting"[^]*Mahesh Shenoy/);
  assert.doesNotMatch(waiting, /syn-mahesh-shenoy/, 'no logins on the card');
  assert.equal(phoneText('9000010012'), '90000 10012');
  assert.equal(phoneText('+919000010012'), '90000 10012');
});

test('the desk step says who has it now and what to do', () => {
  const step = pathStep(ticketingStops(temple('not_requested'), [], eo, null, asked('requested')), people);
  assert.equal(step.waiting, true);
  assert.equal(step.person?.name, 'Mahesh Shenoy');
  const start = pathStep(ticketingStops(temple('not_requested'), [], eo), people);
  assert.deepEqual([start.action, start.person], ['Send the request', undefined]);
  const eoTurn = pathStep(ticketingStops(temple('not_requested'), [], eo, null, asked('awaiting_eo')), people);
  assert.equal(eoTurn.href, '/temple/modules');
});

test('the Ministry card gives the operator the forward form and the approver the decision, never the proposer', () => {
  const operator = { propose: true, decide: false, personId: 'syn-latha-kulkarni' };
  const people: People = { ...eoPeople, 'executive-officer': [{ name: 'Rajesh Hebbar', phone: '9000020001', login: 'syn-rajesh-hebbar' }] };
  const approver = { propose: false, decide: true, personId: 'syn-mahesh-shenoy' };
  const forward = ministryTicketingCard(temple('requested'), [], people, operator);
  assert.match(forward, /data-ministry-card="forward"/);
  assert.match(forward, /Sri Vishnuvardhana Temple asks to open e-ticketing/);
  assert.match(forward, /<b class="person-heading">Asked by<\/b><div class="person-row"><span class="person-avatar" aria-hidden="true">RH<\/span><div><strong>Rajesh Hebbar<\/strong><small>Executive Officer<\/small>[^]*href="tel:\+919000020001"/);
  assert.match(forward, /<form data-drawer-form data-form="propose" action="\/v1\/registry\/changes" method="post"><input type="hidden" name="temple" value="syn-sri-vishnuvardhana"><input type="hidden" name="state" value="configuring">/);
  assert.match(forward, /name="darshan" checked[^]*name="seva" checked/);
  assert.match(forward, /<textarea name="reason" maxlength="250" required>Forwarding/);
  assert.match(forward, /Goes to[^]*Mahesh Shenoy/);
  assert.equal(ministryTicketingCard(temple('requested'), [], people, approver).includes('data-form="propose"'), false, 'an approver cannot forward');
  const pending = [change('ticketing', 'configuring')];
  const decide = ministryTicketingCard(temple('requested'), pending, people, approver);
  assert.match(decide, /data-ministry-card="decide"[^]*Open e-ticketing setup at Sri Vishnuvardhana Temple/);
  assert.match(decide, /<b class="person-heading">Forwarded by<\/b>[^]*<strong>Latha Kulkarni<\/strong>/);
  assert.match(decide, /<form data-drawer-form data-form="approve" action="\/v1\/registry\/changes\/approve" method="post"><input type="hidden" name="change" value="chg-1">/);
  assert.match(decide, /<form data-drawer-form data-form="reject" action="\/v1\/registry\/changes\/reject" method="post">/);
  assert.match(decide, /Approving opens setup only/);
  const own = ministryTicketingCard(temple('requested'), pending, people, { propose: true, decide: true, personId: 'syn-latha-kulkarni' });
  assert.match(own, /data-ministry-card="waiting"/);
  assert.doesNotMatch(own, /data-form="approve"/, 'the proposer waits for a different approver');
  const switchOn = ministryTicketingCard(temple('awaiting_approval'), [{ ...change('activation', 'active'), proposedBy: 'syn-rajesh-hebbar' }], people, approver);
  assert.match(switchOn, /Switch e-ticketing on at Sri Vishnuvardhana Temple[^]*<b class="person-heading">Sent by<\/b>[^]*<strong>Rajesh Hebbar<\/strong>/);
  assert.match(switchOn, /Approving switches e-ticketing on/);
  assert.match(ministryTicketingCard(temple('configuring'), [], people, operator), /data-ministry-card="setup"/);
  assert.match(ministryTicketingCard(temple('active'), [], people, operator), /data-ministry-card="on"/);
  assert.equal(ministryTicketingCard(temple('not_requested'), [], people, operator), '');
});

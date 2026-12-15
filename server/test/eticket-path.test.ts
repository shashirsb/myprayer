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

test('the five stops follow the registry states for the Executive Officer', () => {
  assert.equal(states(ticketingStops(temple('not_requested'), [], eo)), 'ask:now open:later setup:later submit:later on:later');
  assert.equal(states(ticketingStops(temple('requested'), [], eo)), 'ask:done open:waiting setup:later submit:later on:later');
  assert.equal(states(ticketingStops(temple('requested'), [change('ticketing', 'configuring')], eo)), 'ask:done open:waiting setup:later submit:later on:later');
  assert.equal(states(ticketingStops(temple('configuring'), [change('ticketing', 'configuring', 'approved')], eo)), 'ask:done open:done setup:now submit:now on:later');
  assert.equal(states(ticketingStops(temple('awaiting_approval'), [change('activation', 'active')], eo)), 'ask:done open:done setup:done submit:done on:waiting');
  assert.equal(states(ticketingStops(temple('active'), [], eo, { cashier: 0 })), 'ask:done open:done setup:done submit:done on:done staff:now');
  assert.equal(states(ticketingStops(temple('active'), [], eo, { cashier: 1, 'gate-verifier': 1 })), 'ask:done open:done setup:done submit:done on:done staff:done');
  // Forwarded: only the approver is named; before that, operator then approver.
  assert.deepEqual(ticketingStops(temple('requested'), [], eo)[1].who, ['registry-operator', 'registry-approver']);
  assert.deepEqual(ticketingStops(temple('requested'), [change('ticketing', 'configuring')], eo)[1].who, ['registry-approver']);
  // An EO with final authority has a ticketing supervisor set up prices; otherwise the EO does it.
  assert.deepEqual(ticketingStops(temple('configuring'), [], eo)[2].who, ['ticketing-supervisor']);
  assert.deepEqual(ticketingStops(temple('configuring'), [], { role: 'executive-officer' })[2].who, ['executive-officer']);
});

test('the card opens one stop, names the people with a phone to tap and keeps the forms and details', () => {
  const stops = ticketingStops(temple('not_requested'), [], eo);
  const html = pathCard(stops, people, { forms: { request: '<form data-form="request"></form>' }, more: '<dl>facts</dl>' });
  assert.match(html, /data-eticket-path="ask:now"/);
  assert.match(html, /<li class="path-now" data-stop="ask:now" aria-current="step">/);
  assert.match(html, /<form data-form="request"><\/form>/);
  assert.match(html, /0 of 5 steps done/);
  assert.match(html, /<details class="path-more"><summary>More details<\/summary><div class="path-more-body"><dl>facts<\/dl>/);
  const waiting = pathCard(ticketingStops(temple('requested'), [], eo), people, {});
  assert.match(waiting, /data-stop="open:waiting"[^]*Who has this now[^]*<strong>Latha Kulkarni<\/strong><small>Ministry registry operator<\/small>[^]*<a class="person-call" href="tel:\+919000010012">[^]*Call 90000 10012<\/a><button type="button" class="person-copy" data-copy-text="9000010012">Copy number<\/button>/);
  assert.match(waiting, /Mahesh Shenoy/);
  assert.match(waiting, /Need help\?[^]*Call Latha Kulkarni/);
  assert.match(waiting, /While you wait<\/b> Get your ticketing supervisor on the roster/);
  assert.doesNotMatch(waiting, /syn-latha-kulkarni/, 'no logins on the card');
  const nobody = pathCard(ticketingStops(temple('requested'), [], eo), {}, {});
  assert.match(nobody, /<strong>Nobody yet<\/strong><small>Ministry registry operator · not on the roster<\/small>/);
  assert.match(nobody, /Nobody holds this role yet/);
  assert.equal(phoneText('9000010012'), '90000 10012');
  assert.equal(phoneText('+919000010012'), '90000 10012');
});

test('the desk step says who has it now and what to do', () => {
  const step = pathStep(ticketingStops(temple('requested'), [change('ticketing', 'configuring')], eo), people);
  assert.deepEqual([step.status, step.title, step.waiting, step.href, step.action, step.done, step.total], ['With the Ministry', 'Open e-ticketing: Ministry opens setup', true, '/temple/settings', 'See the steps', 1, 5]);
  assert.deepEqual(step.person, { name: 'Mahesh Shenoy', role: 'Ministry registry approver', phone: '9000010013', phoneText: '90000 10013' });
  const start = pathStep(ticketingStops(temple('not_requested'), [], eo), people);
  assert.deepEqual([start.status, start.action, start.href, start.person], ['Needs you to start', 'Send the request', '/temple/settings', undefined]);
  const setup = pathStep(ticketingStops(temple('configuring'), [], eo), { ...people, 'ticketing-supervisor': [{ name: 'Anita Rao', phone: '9000020002' }] });
  assert.deepEqual([setup.status, setup.action, setup.href, setup.person?.name], ['Needs you to start', 'Open the catalogue', '/temple/catalogue', 'Anita Rao']);
  // Setup and switch-on are open together: the submit form is reachable while prices are being set up.
  const both = pathCard(ticketingStops(temple('configuring'), [], eo), people, { forms: { submit: '<form data-form="submit"></form>' } });
  assert.match(both, /<li class="path-now" data-stop="setup:now" aria-current="step">/);
  assert.match(both, /<li class="path-now" data-stop="submit:now">[^]*<form data-form="submit"><\/form>/);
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

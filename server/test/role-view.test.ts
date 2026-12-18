// Role view: an optional, per-role home that arranges the same reachable modules as threads. Classic view stays the default and unchanged.
// Synthetic data, in-memory demo stores.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoCatalogueReviewer, demoLogin } from '../dev/demo.ts';
import type { EvidenceEvent } from '../src/evidence.ts';
import { currentSubmission } from '../src/offerings.ts';
import { activityByModule, moduleOf } from '../src/role-view.ts';
import { localDay } from '../src/ticketing.ts';
import { harness } from './demo-harness.ts';

const withView = (cookie: string, roles: string) => `${cookie}; __Host-myp_view=${roles}`;

test('My tasks keeps one thread per module without a role toggle', async () => {
  const h = await harness();
  const officer = await h.signIn(demoLogin, 'executive-officer@temple-a');
  const classic = await h.request('/temple', officer);
  assert.equal(classic.status, 200);
  assert.doesNotMatch(classic.text, /data-view-toggle|Role view/);
  assert.match(classic.text, /<h1 id="page-title" tabindex="-1">Today<\/h1>/, 'one Today page (My tasks was merged into it, Shashi 2026-12-19)');
  assert.doesNotMatch(classic.text, /desk=tasks|My tasks/, 'no separate My tasks page in the menu');
  assert.doesNotMatch(classic.text, /data-role-home/);

  const saved = await h.request('/temple?view=role', withView(officer,'executive-officer'));
  assert.doesNotMatch(saved.text,/data-view-toggle|data-role-home/);
  const home = await h.request('/temple?desk=tasks',officer);
  assert.equal(home.status, 200);
  assert.match(home.text, /data-role-home/);
  assert.match(home.text, /<h1 id="page-title" tabindex="-1">Today<\/h1>/, 'the old My tasks address opens Today');
  const ids = (html: string) => [...html.matchAll(/data-thread="([a-z-]+)"/g)].map(m => m[1]);
  assert.deepEqual(ids(home.text), ids(classic.text), 'Today itself holds the same work');
  assert.doesNotMatch(home.text,/data-view-toggle/);
  // Every module of the sidebar is a thread, and no picture repeats on the page.
  const sidebar = classic.text.split('<ul class="nav-list">')[1].split('nav-footer')[0];
  // Today and the other workspace shortcuts now sit outside the module list.
  // A module that is not open is not in the sidebar (Shashi 2026-12-18) but keeps its thread here, which shows what it needs.
  assert.doesNotMatch(sidebar, /data-nav-closed=/);
  const listed = [...sidebar.matchAll(/data-nav-group="([a-z-]+)"/g)].map(m => m[1]).filter(id => id !== 'activation');
  const threads = [...home.text.matchAll(/data-thread="([a-z-]+)"/g)].map(m => m[1]);
  assert.ok(threads.length > 10);
  for (const id of listed) assert.ok(threads.includes(id), 'thread for sidebar module ' + id);
  assert.equal(new Set(threads).size, threads.length, 'one thread per module');
  for (const id of ['funds', 'oversight', 'governance', 'festivals']) assert.ok(threads.includes(id), 'thread for ' + id);
  const pictures = [...home.text.matchAll(/class="(?:thread-avatar|role-hero-art)" data-art="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(pictures).size, pictures.length, 'no illustration is repeated');
  assert.match(home.text, /What this view can do/);

  // Module pages are unchanged (no toggle); another role of the same person keeps classic until switched.
  const access = await h.request('/temple/access', withView(officer, 'executive-officer'));
  assert.equal(access.status, 200);
  assert.doesNotMatch(access.text, /data-role-home|data-view-toggle|\/v1\/role-view/);
  const trustee = await h.signIn(demoLogin, 'trustee@temple-a');
  const other = await h.request('/temple', withView(trustee, 'executive-officer'));
  assert.doesNotMatch(other.text, /data-view-toggle/);
  assert.doesNotMatch(other.text, /data-role-home/);
});

test('role view: a cashier\'s counter thread starts with their open holds and lists today\'s slots for sale', async () => {
  const day = localDay(new Date(Date.now() + 86400_000));
  const h = await harness({ startAt: Date.parse(day + 'T04:00:00+05:30') });
  await h.enable('syn-temple-a', 'active', ['darshan', 'seva']);
  const officer = await h.signIn(demoLogin, 'executive-officer@temple-a');
  const admin = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  const reviewer = await h.signIn(demoCatalogueReviewer, 'catalogue-reviewer@syn-state@syn-dist-1');
  const item = (await h.request('/v1/ticketing/items', officer, { name: 'Role Darshan', kind: 'darshan' })).json().item.id as string;
  const tariff = await h.request('/v1/ticketing/tariffs', officer, { item, amount: '40', effectiveOn: localDay(h.clock()), reason: 'Synthetic rate' });
  assert.equal((await h.request('/v1/ticketing/tariffs/approve', admin, { tariff: tariff.json().tariff.id, reason: 'Synthetic decision' })).status, 200);
  await h.request('/v1/catalogue/offerings/submit', officer, { item, reason: 'Synthetic submission' });
  assert.equal((await h.request('/v1/catalogue/offerings/review', reviewer, { item, decision: 'approve', reason: 'Synthetic review',
    submission: currentSubmission(h.ticketingStore.items.get(item)!) })).status, 200);
  const slot = (await h.request('/v1/ticketing/slots', officer, { item, date: day, start: '06:00', end: '07:00', capacity: '4' })).json().slot.id as string;
  const cashier = await h.signIn(demoLogin, 'cashier@temple-a');
  const hold = await h.request('/v1/ticketing/holds', cashier, { slot, quantity: 1, requestKey: 'role-view-key-0001' });
  assert.ok(hold.status === 200 || hold.status === 201, hold.text);

  const home = await h.request('/temple?desk=tasks', withView(cashier, 'cashier'));
  assert.equal(home.status, 200);
  assert.match(home.text, /<h1 id="page-title" tabindex="-1">Today<\/h1>/);
  const counter = home.text.split('data-thread="counter"')[1]?.split('</article>')[0] ?? '';
  assert.match(counter, /data-step="waiting"[\s\S]*Take payment: Role Darshan × 1/);
  assert.match(counter, /Sell Role Darshan · 06:00–07:00/);
  assert.match(counter, /3 of 4 places left/);
  assert.ok(home.text.indexOf('data-thread="counter"') < home.text.indexOf('data-group="quiet"'), 'the counter thread is in Waiting on you');
});

test('role view: Ministry officers get their jurisdiction home; the role switcher opens another assignment', async () => {
  const h = await harness();
  const dc = await h.signIn(demoLogin, 'deputy-commissioner@state@dist-1');
  const home = await h.request('/ministry?desk=tasks', withView(dc, 'deputy-commissioner'));
  assert.equal(home.status, 200);
  assert.match(home.text, /<h1 id="page-title" tabindex="-1">Today<\/h1>/);
  assert.match(home.text, /data-thread="districts"/);
  assert.match(home.text, /data-assignment-list/);
  assert.doesNotMatch(home.text, /data-form="role-switch"/);
  const profile = (await h.request('/v1/session', dc)).json();
  const id = profile.assignments.find((a:{id:string})=>a.id!==profile.active.id).id;
  const switched = await h.request('/v1/assignment', dc, { assignment: id });
  assert.equal(switched.status, 200);
  assert.match(switched.json().drawerUrl, /^\/(temple|ministry)\?switched=1$/);
});

test('role view: activity shows the person\'s own steps and later steps on the same records, naming others by role only', () => {
  const at = '2026-12-10T05:00:00.000Z';
  const e = (seq: number, actor: string, action: string, record: string, role = 'cashier'): EvidenceEvent =>
    ({ seq, actor, action, record, role, outcome: 'allowed', institution: 'syn-temple-a', at, id: 'e' + seq, prevHash: '', hash: 'h'.repeat(64), policyVersion: 't' });
  const events = [e(1, 'me', 'refund.request', 'r1'), e(2, 'other', 'refund.decide', 'r1', 'finance-approver'), e(3, 'other', 'refund.decide', 'r2', 'finance-approver'),
    e(4, 'me', 'refund.queue', 'q'), { ...e(5, 'me', 'funds.donation.issue', 'd1'), institution: 'syn-temple-b' }];
  const map = activityByModule(events, 'me', 'syn-temple-a', new Date('2026-12-12T00:00:00Z'), 14, '/audit');
  const steps = map.get('refunds') ?? [];
  assert.equal(steps.length, 2, 'own step and the later step on the same record; reads and unrelated records are left out');
  assert.ok(steps.some(s => s.detail?.startsWith('You')));
  assert.ok(steps.some(s => s.detail?.startsWith('Finance approver')));
  assert.ok(steps.every(s => !s.detail?.includes('other')), 'other people are never named');
  assert.equal(steps[0].ref?.href?.startsWith('/audit?event='), true);
  assert.equal(map.get('funds'), undefined, 'another temple is out of scope');
  assert.equal(moduleOf('ticketing.admission.scan'), 'gate');
  assert.equal(moduleOf('ticketing.tariff.approve'), 'eticketing');
  assert.equal(moduleOf('ticketing.receipt.issue'), 'counter');
});

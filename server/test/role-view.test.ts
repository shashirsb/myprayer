// Role view: an optional, per-role home that arranges the same reachable modules as threads. Classic view stays the default and unchanged.
// Synthetic data, in-memory demo stores.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoCatalogueReviewer, demoLogin } from '../dev/demo.ts';
import type { EvidenceEvent } from '../src/evidence.ts';
import { currentSubmission } from '../src/offerings.ts';
import { activityByModule, moduleOf, viewCookieHeader, viewRoles } from '../src/role-view.ts';
import { localDay } from '../src/ticketing.ts';
import { harness } from './demo-harness.ts';

const withView = (cookie: string, roles: string) => `${cookie}; __Host-myp_view=${roles}`;

test('role view: classic is the default; the toggle switches it on per role, and the home lists one thread per reachable module', async () => {
  const h = await harness();
  const officer = await h.signIn(demoLogin, 'executive-officer@temple-a');
  const classic = await h.request('/temple', officer);
  assert.equal(classic.status, 200);
  assert.match(classic.text, /data-view-toggle="classic"/);
  assert.match(classic.text, /<h1 id="page-title" tabindex="-1">Temple workspace<\/h1>/, 'the classic overview is unchanged');
  assert.doesNotMatch(classic.text, /data-role-home/);

  const on = await h.request('/v1/role-view', officer, { view: 'role' });
  assert.equal(on.status, 200, on.text);
  assert.deepEqual(on.json(), { view: 'role', drawerUrl: '/temple?view=role' });
  assert.equal((await h.request('/v1/role-view', officer, { view: 'other' })).status, 400);
  assert.equal((await h.request('/v1/role-view', '', { view: 'role' })).status, 401);

  const home = await h.request('/temple?view=role', withView(officer, 'executive-officer'));
  assert.equal(home.status, 200);
  assert.match(home.text, /data-role-home/);
  assert.match(home.text, /My temple today/);
  assert.match(home.text, /<body class="app" data-workspace="temple" data-view="role"/);
  assert.match(home.text, /data-view-toggle="role"/);
  // Every module of the sidebar is a thread, and no picture repeats on the page.
  const sidebar = classic.text.split('<ul class="nav-list">')[1].split('nav-footer')[0];
  // Today and the other workspace shortcuts now sit outside the module list.
  const reachable = (sidebar.match(/data-nav-group=/g) ?? []).length;
  const threads = [...home.text.matchAll(/data-thread="([a-z-]+)"/g)].map(m => m[1]);
  assert.ok(reachable > 10);
  assert.equal(threads.length, reachable, 'one thread per sidebar module (Overview aside)');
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
  assert.match(other.text, /data-view-toggle="classic"/);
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

  const home = await h.request('/temple', withView(cashier, 'cashier'));
  assert.equal(home.status, 200);
  assert.match(home.text, /My counter today/);
  const counter = home.text.split('data-thread="counter"')[1]?.split('</article>')[0] ?? '';
  assert.match(counter, /data-step="waiting"[\s\S]*Take payment: Role Darshan × 1/);
  assert.match(counter, /Sell Role Darshan · 06:00–07:00/);
  assert.match(counter, /3 of 4 places left/);
  assert.ok(home.text.indexOf('data-thread="counter"') < home.text.indexOf('data-group="quiet"'), 'the counter thread is in Waiting on you');
});

test('role view: Ministry officers get their jurisdiction home; the role switcher opens another assignment', async () => {
  const h = await harness();
  const dc = await h.signIn(demoLogin, 'deputy-commissioner@state@dist-1');
  const home = await h.request('/ministry', withView(dc, 'deputy-commissioner'));
  assert.equal(home.status, 200);
  assert.match(home.text, /My jurisdiction today/);
  assert.match(home.text, /data-thread="districts"/);
  assert.match(home.text, /data-form="role-switch"/);
  const id = home.text.match(/name="assignment" value="([^"]+)"/)![1];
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

test('role view cookie: only valid role ids, remembered per role, cleared when empty', () => {
  assert.deepEqual([...viewRoles('a=1; __Host-myp_view=cashier.executive-officer.BAD!; b=2')], ['cashier', 'executive-officer']);
  assert.equal(viewRoles('__Host-myp_view=a; __Host-myp_view=b').size, 0, 'duplicated cookies are ignored');
  assert.match(viewCookieHeader(new Set(['cashier'])), /^__Host-myp_view=cashier; Path=\/; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict$/);
  assert.match(viewCookieHeader(new Set()), /Max-Age=0/);
});

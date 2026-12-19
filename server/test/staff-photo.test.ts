// Staff photo upload (PH-1, Shashi 2026-12-19): the Staff administrator (anyone who can add people, the EO included) adds a person's photo
// for the cashier face check, or replaces it with a reason. Never your own photo; only JPEG with one face; every change is audited.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeAccess } from '../src/access.ts';
import type { Account, Assignment, Providers, RosterRequest, Session, Store } from '../src/access.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { roleTemplate } from '../src/roles.ts';
import { memoryStaffPhotos } from '../src/staff-photos.ts';
import { localPhoto } from '../src/local-photo.ts';
import { personPage, usersPage, addPersonPage } from '../src/users-page.ts';

const t0 = new Date('2026-12-13T10:00:00Z');
const day = 86400000;
const person = (id: string, ...assignments: Assignment[]): Account => ({ id, personId: id, enabled: true, enrollment: null, synthetic: true, homeInstitution: 'temple-new', assignments });
const asg = (id: string, role: string, institution: string, permissions: string[], extra: Partial<Assignment> = {}): Assignment =>
  ({ id, role, institution, permissions, validFrom: new Date(t0.getTime() - day), ...extra });
const admin = () => person('admin', asg('admin@new', 'staff-administrator', 'temple-new', [...roleTemplate('staff-administrator')], { jurisdiction: 'dist-1' }));
const cashier = () => person('ravi', asg('ravi@new', 'cashier', 'temple-new', [...roleTemplate('cashier')], { jurisdiction: 'dist-1', station: 'counter-1' }));
const jpeg = (marker = 'ONE') => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 7), Buffer.from(marker)]);

function world(accounts: Account[], photos: ReturnType<typeof memoryStaffPhotos> | null = memoryStaffPhotos(async jpeg => jpeg.includes(Buffer.from('TWO')) ? 'many_faces' : 'ok')) {
  const byId = new Map(accounts.map(a => [a.id, a]));
  const sessions = new Map<string, Session>();
  const requests = new Map<string, RosterRequest>();
  const logins = new Set<string>();
  const ended: string[] = [];
  const store: Store = {
    account: async id => byId.get(id) ?? null, async newAttempt() { return true; }, async consumeAttempt() { return null; },
    async newSession(s) { sessions.set(s.key, s); }, async session(k, d) { const v = sessions.get(k); return v && v.expiresAt > d ? v : null; },
    async rotateSession(k, s) { const v = sessions.get(k); if (!v) return false; sessions.delete(k); sessions.set(s.key, { ...v, ...s }); return true; },
    async deleteSession(k) { sessions.delete(k); }, async audit() {},
    async addAssignment(id, assignment) { const a = byId.get(id); if (!a) return false; if (!a.assignments.some(x => x.id === assignment.id)) a.assignments.push(assignment); return true; },
    async putRequest(r) { const same = [...requests.values()].find(x => x.key === r.key); if (same) return same; requests.set(r.id, { ...r }); return r; },
    async request(id) { return requests.get(id) ?? null; },
    async moveRequest(id, from, patch) { const r = requests.get(id); if (!r || !from.includes(r.state)) return null; Object.assign(r, patch); return r; },
    async holders(permission) { return [...byId.values()].filter(a => a.enabled && a.assignments.some(x => x.permissions.includes(permission))); },
    async requestsAt(institution) { return [...requests.values()].filter(r => r.institution === institution); },
    async staffAt(institution) { return [...byId.values()].filter(a => a.assignments.some(x => x.institution === institution)); },
    async replaceEnrollment(id, reference) { const a = byId.get(id); if (!a) return false; a.enrollment = reference; return true; },
    async setEnrollment(id, reference) {
      const account = byId.get(id);
      if (!account || account.enrollment) return false;
      account.enrollment = reference;
      return true;
    },
    async createAccount(account) { if (byId.has(account.id) || [...byId.values()].some(a => a.personId === account.personId)) return false; byId.set(account.id, account); return true; },
    async recruitsAt(institution) { return [...byId.values()].filter(a => a.homeInstitution === institution); },
    async revokeAssignment(id, assignmentId) { const x = byId.get(id)?.assignments.find(a => a.id === assignmentId); if (!x) return false; x.revoked = true; return true; },
    async endSessions(id) { ended.push(id); return true; },
    async firstHires(jurisdiction) { return [...requests.values()].filter(r => r.ministryReview && r.eoApprovedBy && r.jurisdiction === jurisdiction); },
  };
  let n = 0;
  const access = makeAccess(store, {} as Providers, true, () => t0, memoryEvidence(), { devShortcut: true, newId: () => 'id' + (++n), ...(photos ? { staffPhotos: photos } : {}) });
  const signIn = async (accountId: string, assignmentId: string) => {
    const { session } = await access.devSession(async () => ({ accountId, method: 'password' as const, receipt: 'r' + n++, authenticatedAt: t0 }));
    return access.select(session, assignmentId);
  };
  const setPassword = async (_id: string, login: string) => { if (logins.has(login)) return false; logins.add(login); return true; };
  return { access, byId, requests, signIn, setPassword, ended, photos };
}

test('the Staff administrator adds a cashier photo once; replacing it needs a reason and ends the old photo', async () => {
  const w = world([admin(), cashier()]);
  const s = await w.signIn('admin', 'admin@new');
  const first = await w.access.uploadStaffPhoto(s, 'ravi', jpeg());
  assert.deepEqual(first, { accountId: 'ravi', enrolled: true, replaced: false });
  const ref = w.byId.get('ravi')!.enrollment!;
  assert.match(ref, /^up-[0-9a-f]{32}$/);
  assert.ok(await w.photos!.get(ref));
  await assert.rejects(w.access.uploadStaffPhoto(s, 'ravi', jpeg()), { status: 400, message: 'reason_required' });
  const again = await w.access.uploadStaffPhoto(s, 'ravi', jpeg(), 'new photo, old one blurred');
  assert.equal(again.replaced, true);
  assert.notEqual(w.byId.get('ravi')!.enrollment, ref);
  const users = await w.access.usersAndRoles(s);
  const ravi = users.find(u => u.accountId === 'ravi')!;
  assert.equal(ravi.photo, true);
  assert.equal(ravi.photoBy, 'admin');
});

test('no photo of yourself, no picture that is not a JPEG, none with two faces, and none without the permission', async () => {
  const w = world([admin(), cashier()]);
  const s = await w.signIn('admin', 'admin@new');
  await assert.rejects(w.access.uploadStaffPhoto(s, 'admin', jpeg()), { status: 403, message: 'own_photo' });
  await assert.rejects(w.access.uploadStaffPhoto(s, 'ravi', Buffer.alloc(4000, 1)), { status: 400, message: 'invalid_photo' });
  await assert.rejects(w.access.uploadStaffPhoto(s, 'ravi', jpeg('TWO')), { status: 400, message: 'photo_many_faces' });
  assert.equal(w.byId.get('ravi')!.enrollment, null);
  const c = await w.signIn('ravi', 'ravi@new');
  await assert.rejects(w.access.uploadStaffPhoto(c, 'admin', jpeg()), { status: 403, message: 'permission_denied' });
});

test('without a photo store the upload is refused and the pages do not offer it', async () => {
  const w = world([admin(), cashier()], null);
  const s = await w.signIn('admin', 'admin@new');
  await assert.rejects(w.access.uploadStaffPhoto(s, 'ravi', jpeg()), { status: 503, message: 'photo_upload_unavailable' });
  const roster = await w.access.rosterView(s);
  assert.equal(roster.caps.photos, false);
  const ctx = { temple: 'Temple', users: await w.access.usersAndRoles(s), roster };
  assert.doesNotMatch(JSON.stringify(addPersonPage(ctx)) + JSON.stringify(personPage(ctx, 'ravi')), /data-photo-save|data-pending/);
});

test('the pages: Photo column, Add photo for a cashier without one, picker on Add a person and the person page', async () => {
  const w = world([admin(), cashier()]);
  const s = await w.signIn('admin', 'admin@new');
  const ctx = { temple: 'Temple', users: await w.access.usersAndRoles(s), roster: await w.access.rosterView(s) };
  const html = JSON.stringify(usersPage(ctx)) + JSON.stringify(addPersonPage(ctx)) + JSON.stringify(personPage(ctx, 'ravi'));
  assert.match(html, /Needed to print/);
  assert.match(html, /Add photo/);
  assert.match(html, /data-staff-photo data-pending/);
  assert.match(html, /data-staff-photo data-account=\\"ravi\\"/);
  await w.access.uploadStaffPhoto(s, 'ravi', jpeg());
  const after = { ...ctx, users: await w.access.usersAndRoles(s) };
  assert.match(JSON.stringify(personPage(after, 'ravi')), /Replace photo/);
  assert.match(JSON.stringify(personPage(after, 'admin')), /cannot add or replace your own photo/);
});

test('the local face check reads an uploaded photo from the store through a private temporary file', async () => {
  const photos = memoryStaffPhotos();
  await photos.save('up-' + 'a'.repeat(32), jpeg(), { accountId: 'ravi', by: 'admin', at: t0 });
  let seen = '';
  const p = localPhoto(new URL('https://localhost:9443'), '/nonexistent-refs', async (file) => { seen = file; return true; }, { photos });
  const attempt = { id: 'att', photoId: 'left:x', enrollment: 'up-' + 'a'.repeat(32) } as never;
  const frame = '/9j/' + 'A'.repeat(100);
  const r = await p.photoResult!('left:x', attempt, [frame, frame]);
  assert.equal(r.match, true);
  assert.match(seen, /myp-ref-.*reference\.jpg$/);
});

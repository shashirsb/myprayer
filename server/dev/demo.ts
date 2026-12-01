// Local-only demo launcher. Not part of the production image (see .dockerignore and Dockerfile).
// One shared development operator signs in with the normal password or demo OTP, passes the photo step
// (a fixture verifier, local only) and must pick one synthetic assignment explicitly.
import { randomBytes } from 'node:crypto';
import { createServer as createProbe } from 'node:net';
import type { Server } from 'node:http';
import { makeAccess } from '../src/access.ts';
import type { Account, Attempt, Audit, Session, Store } from '../src/access.ts';
import { credentialService, hashStaffPassword } from '../src/credentials.ts';
import type { CredentialStore } from '../src/credentials.ts';
import { accessServer } from '../src/http.ts';
import { memoryEvidence, memoryMart } from '../src/evidence.ts';
import { localPhoto } from '../src/local-photo.ts';
import { oversightFilter } from '../src/oversight.ts';
import type { OversightStore, TempleSummary } from '../src/oversight.ts';
import { developmentAssignments } from '../src/roles.ts';
import type { Assignment } from '../src/roles.ts';
import { demoRefusals } from './guard.ts';
import { buildRoster } from './roster.ts';

export const demoLogin = 'demo';
export const demoPhone = 'demo-000001';
export const demoDefaultPassword = 'Demo-Local-Only-2026';
export const demoPerson = 'demo-operator';

function demoAssignments(): Assignment[] {
  const template = Object.fromEntries(developmentAssignments('x', 'y').map(item => [item.role, item.permissions]));
  const validFrom = new Date(Date.now() - 60000);
  const make = (id: string, role: string, scope: Partial<Assignment>, permissions = template[role]): Assignment =>
    ({ id, role, institution: 'kabbalamma-demo', validFrom, permissions, ...scope });
  return [
    make('ministry-state', 'state-oversight-reader', { institution: 'ka-state-demo' }),
    make('ministry-district', 'deputy-commissioner', { institution: 'ka-state-demo', jurisdiction: 'ka-dist-demo', caseId: 'case-demo-1' },
      ['oversight.jurisdiction.read', 'government.case.review']),
    make('temple-executive', 'executive-officer', { jurisdiction: 'ka-dist-demo' }),
    make('counter', 'cashier', { station: 'counter-demo-01' }, ['ticket.lookup', 'ticket.issue', 'refund.request']),
    make('contractor', 'works-contractor', { workOrderId: 'wo-demo-1' }),
    make('auditor-state', 'ministry-auditor', { institution: 'ka-state-demo', caseId: 'audit-demo-1' }, ['audit.read', 'audit.export']),
    make('auditor-temple', 'auditor', { caseId: 'audit-demo-2' }, ['audit.read', 'audit.export']),
  ];
}
const demoTemples: TempleSummary[] = [
  { id: 'demo-t1', name: 'Kabbalamma Temple (demo)', institution: 'kabbalamma-demo', jurisdiction: 'ka-dist-demo', stateScope: 'ka-state-demo', inspection: 'Due', exceptions: 2 },
  { id: 'demo-t2', name: 'Sample Temple B (demo)', institution: 'sample-b-demo', jurisdiction: 'ka-dist-demo', stateScope: 'ka-state-demo', inspection: 'Current', exceptions: 0 },
  { id: 'demo-t3', name: 'Other District Temple (demo)', institution: 'other-demo', jurisdiction: 'ka-dist-other', stateScope: 'ka-state-demo', inspection: 'Current', exceptions: 1 },
];

// MYPRAYER_DEMO_ROSTER=synthetic loads the seed's super test user (every role at every synthetic tenant) instead of the seven demo assignments.
const syntheticRoster = (env: Record<string, string | undefined>) => env.MYPRAYER_DEMO_ROSTER === 'synthetic';

export async function startDemo(env: Record<string, string | undefined> = process.env, port = Number(env.PORT ?? 8090)): Promise<{ server: Server; audit: Audit[]; origin: string; password: string; evidence: ReturnType<typeof memoryEvidence>; mart: ReturnType<typeof memoryMart> }> {
  const refusals = demoRefusals(env);
  if (refusals.length) throw new Error('Demo mode refused: ' + refusals.join('; '));
  const password = env.DEMO_PASSWORD ?? demoDefaultPassword;
  const account: Account = { id: 'demo-account', personId: demoPerson, enabled: true, developmentTester: true, enrollment: 'demo-enrollment', assignments: syntheticRoster(env) ? buildRoster().superUser.assignments : demoAssignments() };
  const attempts = new Map<string, Attempt>(); const used = new Set<string>(); const sessions = new Map<string, Session>(); const audit: Audit[] = [];
  const store: Store = {
    account: async id => id === account.id ? account : null,
    async newAttempt(attempt) { if ([...attempts.values()].some(item => item.primaryReceipt === attempt.primaryReceipt)) return false; attempts.set(attempt.key, attempt); return true; },
    async consumeAttempt(key, now) { const value = attempts.get(key); if (!value || value.expiresAt <= now || used.has(key)) return null; used.add(key); return value; },
    async newSession(session) { sessions.set(session.key, session); },
    async session(key, now) { const value = sessions.get(key); return value && value.expiresAt > now ? value : null; },
    async rotateSession(key, session, now) { if (!await this.session(key, now) || !sessions.delete(key)) return false; sessions.set(session.key, session); return true; },
    async deleteSession(key) { sessions.delete(key); },
    async touchSession(key, at) { const v = sessions.get(key); if (v) v.lastSeen = at; },
    async expireSession(key) { return sessions.delete(key); },
    async markVerified(key, purpose, at) { const v = sessions.get(key); if (!v) return false; sessions.set(key, { ...v, verified: { purpose, at } }); return true; },
    async audit(event) { audit.push(event); },
  };
  const credential = { accountId: account.id, login: demoLogin, passwordHash: await hashStaffPassword(password), demoOtpPhone: demoPhone };
  const otps = new Map<string, { id: string; accountId: string; digest: string; expiresAt: Date }>(); const limits = new Map<string, number>();
  const credentials: CredentialStore = {
    find: async (field, value) => (field === 'login' ? credential.login : credential.demoOtpPhone) === value ? credential : null,
    async limit(key, now, maximum) { const slot = key + ':' + Math.floor(now.getTime() / 60000); const count = (limits.get(slot) ?? 0) + 1; limits.set(slot, count); return count <= maximum; },
    async issue(otp) { otps.set(otp.id, otp); },
    async consume(id, digest, now) { const otp = otps.get(id); if (!otp || otp.digest !== digest || otp.expiresAt <= now) return null; otps.delete(id); return otp; },
  };
  const oversight: OversightStore = {
    async list(assignment) { const filter = oversightFilter(assignment); if (!filter) return []; return (syntheticRoster(env) ? buildRoster().temples as TempleSummary[] : demoTemples).filter(t => Object.entries(filter).every(([k, v]) => t[k as keyof TempleSummary] === v)); },
  };
  if (port === 0) port = await new Promise<number>(resolve => { const probe = createProbe().listen(0, '127.0.0.1', () => { const { port: free } = probe.address() as { port: number }; probe.close(() => resolve(free)); }); });
  const origin = 'http://localhost:' + port;
  // Controlled fixture: accepts a well-formed pair of camera JPEGs. It exists only in this launcher.
  const providers = localPhoto(new URL(origin), '/nonexistent', async () => true);
  const evidence = memoryEvidence(); const mart = memoryMart();
  const server = accessServer(makeAccess(store, providers, true, () => new Date(), evidence, { fullAuth: true, devShortcut: true, ...(env.MYPRAYER_IDLE_SECONDS ? { idleSeconds: Number(env.MYPRAYER_IDLE_SECONDS), touchSeconds: 1 } : {}) }), origin, oversight, credentialService(credentials, randomBytes(32).toString('hex'), true), true, evidence);
  await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve));
  return { server, audit, origin, password, evidence, mart };
}

if (import.meta.main) {
  startDemo().then(({ origin, password }) => {
    console.log('LOCAL DEMO MODE: in-memory synthetic data only, fixture photo verifier. Never run this on a deployed host.');
    console.log('Open ' + origin + '/staff/sign-in  login: ' + demoLogin + '  password: ' + password + '  (or demo OTP ' + demoPhone + ')');
    console.log('Assignments: ' + demoAssignments().map(a => a.id).join(', '));
  }, error => { console.error(String(error instanceof Error ? error.message : error)); process.exitCode = 1; });
}

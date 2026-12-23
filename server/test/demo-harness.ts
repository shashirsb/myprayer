// Shared in-process harness for the ticketing journey tests: the real demo HTTP handler without binding a port.
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { createDemo, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';

const origin = 'http://localhost:8090';
// `advance(ms)` moves the demo clock forward (hold expiry tests); by default it follows real time.
// `freeze(ms)` pins the clock to an exact instant (start-boundary tests); `startAt` starts the whole demo frozen at that instant.
// The older public giving, stays and amenity endpoints fail closed in a real stack until they get their own online tick; their tests list them here.
process.env.MYPRAYER_ONLINE_ITEM_AREAS ??= 'giving,stays,amenity-booking';
// Likewise the temple-wide Online booking switch counts as approved here; the tests of the switch itself set this to 'real'.
process.env.MYPRAYER_TEST_ONLINE_BOOKING ??= 'open';
export async function harness(options: { startAt?: number; agentTimings?: object; env?: Record<string, string> } = {}) {
  let offset = 0;
  let fixed: number | undefined = options.startAt;
  const clock = () => new Date(fixed ?? Date.now() + offset);
  const freeze = (ms: number) => { fixed = ms; };
  const demo = await createDemo({ MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', MYPRAYER_DEMO_ROSTER: 'synthetic',
    ...(options.agentTimings ? { MYPRAYER_AGENT_TIMINGS: JSON.stringify(options.agentTimings) } : {}), ...options.env }, origin, clock);
  const advance = (ms: number) => { if (fixed !== undefined) fixed += ms; else offset += ms; };
  type Reply = { status: number; cookie: string; attempt: string; text: string; json: () => Record<string, any>; location?: string };
  // GET requests follow redirects like a browser (legacy query URLs redirect to their stable paths, which then authorize as usual).
  const request = async (url: string, cookie = '', body?: object, hops = 0): Promise<Reply> => {
    const reply = await once(url, cookie, body);
    if (!body && reply.status === 302 && reply.location && hops < 3) return request(reply.location, cookie, undefined, hops + 1);
    return reply;
  };
  const once = async (url: string, cookie = '', body?: object, headers: Record<string, string> = {}) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      url, method: body ? 'POST' : 'GET', headers: { cookie, origin, 'content-type': 'application/json', ...headers },
    }) as IncomingMessage;
    return new Promise<Reply>(resolve => {
      let status = 0, nextCookie = '', attemptCookie = '', location: string | undefined;
      const res = {
        writeHead(code: number, headers: Record<string, string | string[]>) {
          status = code;
          location = typeof headers.location === 'string' ? headers.location : undefined;
          const cookies = headers['set-cookie'];
          nextCookie = Array.isArray(cookies) ? cookies.find(v => v.startsWith('__Host-myp_session=') && !v.includes('Max-Age=0;'))?.split(';')[0] ?? '' : '';
          attemptCookie = Array.isArray(cookies) ? cookies.find(v => v.startsWith('__Host-myp_attempt=') && !v.includes('Max-Age=0;'))?.split(';')[0] ?? '' : '';
        },
        end(content: string | Buffer = '') { const text = String(content); resolve({ status, cookie: nextCookie, attempt: attemptCookie, text, json: () => JSON.parse(text), location }); },
      } as unknown as ServerResponse;
      demo.server.emit('request', req, res);
    });
  };
  // Sessions are reused per (login, assignment): the product throttles password sign-in to 5 per login per minute.
  const sessions = new Map<string, string>();
  const signIn = async (login: string, assignment: string) => {
    const known = sessions.get(login + ' ' + assignment);
    if (known) return known;
    const auth = await request('/v1/dev/sign-in', '', { login, password: demo.password });
    assert.equal(auth.status, 200, 'sign-in ' + login);
    const selected = await request('/v1/assignment', auth.cookie, { assignment });
    assert.equal(selected.status, 200, 'select ' + assignment);
    sessions.set(login + ' ' + assignment, selected.cookie);
    return selected.cookie;
  };
  const workCount = async (cookie: string, label: string, path = '/ministry') => {
    const page = await request(path, cookie);
    const scope = page.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const result = await once(path + '/workload', cookie, undefined, { 'x-work-scope': scope });
    assert.equal(result.status, 200);
    const data = result.json();
    assert.deepEqual(data.unavailable, []);
    return data.rows.find((row: { label: string }) => row.label === label)?.count ?? 0;
  };
  // What the approval bell shows this person.
  const bell = async (cookie: string): Promise<{ label: string; href: string }[]> => {
    const scope = (await request('/temple', cookie)).text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const result = await once('/temple/workload?approvals=1', cookie, undefined, { 'x-work-scope': scope });
    assert.equal(result.status, 200);
    assert.equal(result.json().incomplete, false);
    return result.json().approvals;
  };
  const events = () => demo.evidence.all();
  const decide = async (change: string, verb = 'approve', assignment = 'registry-approver@syn-state@syn-dist-1') => {
    const approver = await signIn(demoRegistryApprover, assignment);
    return request('/v1/registry/changes/' + verb, approver, { change, reason: 'Synthetic decision' });
  };
  // Ministry two-person module change.
  const enable = async (temple: string, state: string, kinds: string[]) => {
    const operator = await signIn(demoRegistryOperator, 'registry-operator@syn-state');
    const proposed = await request('/v1/registry/changes', operator, { temple, state, reason: 'Synthetic change', ...Object.fromEntries(kinds.map(k => [k, 'on'])) });
    assert.equal(proposed.status, 201, proposed.text);
    const decided = await decide(proposed.json().change);
    assert.equal(decided.status, 200, decided.text);
    return proposed.json().change as string;
  };
  // A raw POST with chosen headers and an exact body (server-to-server callbacks; no cookie or browser origin).
  const post = (url: string, raw: string, headers: Record<string, string>) => {
    const req = Object.assign(Readable.from([Buffer.from(raw)]), { url, method: 'POST', headers: { 'content-type': 'application/json', ...headers } }) as IncomingMessage;
    return new Promise<{ status: number; json: () => Record<string, any> }>(resolve => {
      let status = 0;
      const res = { writeHead(code: number) { status = code; }, end(content: string | Buffer) { resolve({ status, json: () => JSON.parse(String(content)) }); } } as unknown as ServerResponse;
      demo.server.emit('request', req, res);
    });
  };
  // Binary request (receipt image upload, image and A4 reads) with the staff cookie and browser origin; returns the raw body and headers.
  const raw = (url: string, cookie: string, body?: Buffer, contentType = 'image/jpeg') => {
    const req = Object.assign(Readable.from(body ? [body] : []), { url, method: body ? 'POST' : 'GET', headers: { cookie, origin, ...(body ? { 'content-type': contentType } : {}) } }) as IncomingMessage;
    return new Promise<{ status: number; headers: Record<string, unknown>; body: Buffer; text: string; json: () => Record<string, any> }>(resolve => {
      let status = 0, headers: Record<string, unknown> = {};
      const res = { writeHead(code: number, h: Record<string, unknown> = {}) { status = code; headers = h; },
        end(content: string | Buffer = '') { const b = Buffer.from(content); resolve({ status, headers, body: b, text: b.toString('utf8'), json: () => JSON.parse(b.toString('utf8')) }); } } as unknown as ServerResponse;
      demo.server.emit('request', req, res);
    });
  };
  // Face/liveness step-up through the identity endpoints with synthetic camera frames (the demo's fixture verifier accepts any
  // well-formed pair of JPEG frames; malformed frames fail like a non-matching face). No biometric data is involved.
  const syntheticFrame = (seed: string) => '/9j/' + Buffer.from('synthetic-frame-' + seed).toString('base64').replace(/=+$/, '');
  const stepUp = async (session: string, purpose: string, ok = true) => {
    const start = await request('/v1/step-up/start', session, { purpose });
    assert.equal(start.status, 200, start.text);
    assert.ok(start.attempt, 'a step-up challenge was issued (no shortcut for printing)');
    return request('/v1/step-up/complete', session + '; ' + start.attempt, { purpose, frames: ok ? [syntheticFrame('front'), syntheticFrame('turn')] : ['not-a-jpeg', 'x'] });
  };
  // Forget cached sessions (after a large clock jump, sessions expire like real ones; sign in again).
  const resetSessions = () => sessions.clear();
  return { ...demo, request, once, workCount, bell, post, raw, signIn, events, enable, decide, advance, freeze, clock, stepUp, resetSessions };
}


// Pilot load test and alerting check (docs/modules/pilot-load.md). Local only: a running local stack on loopback (dev/local-stack.ts with
// MYPRAYER_DEMO_ROSTER=synthetic), its MongoDB and a real local ClickHouse. Synthetic data only; no live service, no paging.
//
//   PILOT_BASE=http://127.0.0.1:8094 MONGODB_URI=... MONGODB_DB=... CLICKHOUSE_URL=... CLICKHOUSE_USER=... CLICKHOUSE_PASSWORD=... \
//   DEMO_PASSWORD=... [PILOT_STEADY_SECONDS=120] [PILOT_OUTAGE=stop-start] [CLICKHOUSE_STOP_CMD=... CLICKHOUSE_START_CMD=...] \
//   node dev/pilot-load.ts > pilot-load.json
//
// Phases: setup (two synthetic temples: module, offerings, approved tariffs, reviewed offerings, slots) -> pre-booking for the gate (tickets
// for a slot that opens during the run) -> steady profile (bookings end to end, public availability reads, gate scans incl. re-scans)
// with an optional ClickHouse outage in the middle -> burst profile (festival opening: concurrent holds for the last places, a read
// spike, a scan spike) -> drain -> invariants (capacity, admissions, receipt numbering, evidence chain) and reconciliation of the
// evidence log with the deduplicated ClickHouse mart. A monitor samples the outbox status and API metrics every 2 s, evaluates the
// alert rules and routes firing/resolved alerts to a local test sink (an HTTP receiver on loopback writing JSON lines).
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { MongoClient } from 'mongodb';
import { readMart } from '../src/clickhouse.ts';
import { reconcileMart, verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import type { EvidenceEvent } from '../src/evidence.ts';
import { currentSubmission } from '../src/offerings.ts';
import type { CatalogueItem } from '../src/ticketing.ts';
import { localDay } from '../src/ticketing.ts';
import { demoApprover, demoCatalogueReviewer, demoLogin, demoRegistryApprover, demoRegistryOperator } from './demo.ts';

const env = process.env;
const base = env.PILOT_BASE ?? 'http://127.0.0.1:8094';
const url = new URL(base);
if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('pilot load refused: loopback only (' + base + ')');
const origin = env.PILOT_ORIGIN ?? 'http://localhost:' + url.port;
const password = env.DEMO_PASSWORD ?? '';
const steadySeconds = Number(env.PILOT_STEADY_SECONDS ?? 120);
const sinkFile = env.PILOT_ALERT_SINK ?? 'pilot-alerts.jsonl';
const temples = ['a', 'b'] as const;
type T = typeof temples[number];
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const now = () => Date.now();
const istParts = (ms: number) => { const d = new Date(ms + 5.5 * 3600_000); return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) }; };

// ---------------- measurement ----------------
type Sample = { op: string; ms: number; status: number; error?: string; at: number };
const samples: Sample[] = [];
const expectedRefusals = new Set(['slot_sold_out', 'already_admitted', 'print_cap_reached']);
async function call(op: string, method: string, path: string, options: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const start = performance.now();
  let status = 0, text = '', headers: Headers | undefined;
  try {
    const r = await fetch(base + path, { method, headers: { origin, ...(options.body ? { 'content-type': 'application/json' } : {}), ...(options.cookie ? { cookie: options.cookie } : {}), ...options.headers },
      body: options.body ? JSON.stringify(options.body) : undefined, signal: AbortSignal.timeout(30_000) });
    status = r.status; text = await r.text(); headers = r.headers;
  } catch (e) { text = JSON.stringify({ error: 'network:' + (e as Error).name }); }
  const ms = performance.now() - start;
  let json: Record<string, any> = {};
  try { json = JSON.parse(text); } catch { /* html */ }
  samples.push({ op, ms, status, at: now(), ...(status >= 400 || status === 0 ? { error: String(json.error ?? status) } : {}) });
  return { status, json, text, headers };
}
const pct = (xs: number[], p: number) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1)] * 10) / 10; };
function summary(from = 0, to = Infinity) {
  const by = new Map<string, Sample[]>();
  for (const s of samples) if (s.at >= from && s.at <= to) by.set(s.op, [...(by.get(s.op) ?? []), s]);
  return Object.fromEntries([...by].sort().map(([op, xs]) => {
    const errors: Record<string, number> = {};
    for (const x of xs) if (x.error) errors[x.error] = (errors[x.error] ?? 0) + 1;
    const unexpected = xs.filter(x => x.error && !expectedRefusals.has(x.error)).length;
    const ms = xs.map(x => x.ms);
    return [op, { n: xs.length, p50: pct(ms, 50), p90: pct(ms, 90), p95: pct(ms, 95), p99: pct(ms, 99), max: pct(ms, 100), errors, unexpected }];
  }));
}

// ---------------- sessions ----------------
async function signIn(login: string, assignment: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await call('setup.sign_in', 'POST', '/v1/dev/sign-in', { body: { login, password } });
    if (r.status === 429) { await wait(61_000); continue; }
    assert.equal(r.status, 200, 'sign-in ' + login + ' ' + r.text);
    const cookie = r.headers!.getSetCookie().find(h => h.startsWith('__Host-myp_session='))!.split(';')[0];
    const s = await call('setup.assignment', 'POST', '/v1/assignment', { cookie, body: { assignment } });
    assert.equal(s.status, 200, 'assignment ' + assignment + ' ' + s.text);
    return s.headers!.getSetCookie().find(h => h.startsWith('__Host-myp_session='))?.split(';')[0] ?? cookie;
  }
  throw new Error('sign-in rate limited: ' + login);
}
const frame = (seed: string) => '/9j/' + Buffer.from('synthetic-frame-' + seed).toString('base64').replace(/=+$/, '');
const verified = new Map<string, number>();
async function stepUp(cookie: string) {
  if ((verified.get(cookie) ?? 0) > now() - 90_000) return;
  const start = await call('print.step_up_start', 'POST', '/v1/step-up/start', { cookie, body: { purpose: 'print:syn-counter-01' } });
  assert.equal(start.status, 200, start.text);
  const attempt = start.headers!.getSetCookie().find(h => h.startsWith('__Host-myp_attempt='))!.split(';')[0];
  const done = await call('print.step_up_complete', 'POST', '/v1/step-up/complete', { cookie: cookie + '; ' + attempt, body: { purpose: 'print:syn-counter-01', frames: [frame('front'), frame('turn')] } });
  assert.equal(done.status, 200, done.text);
  verified.set(cookie, now());
}

// ---------------- alert sink and monitor ----------------
type Rule = { name: string; severity: 'critical' | 'warning'; route: 'page-test' | 'ticket-test'; summary: string; runbook: string; for: number; value: (m: Metrics) => number; threshold: number };
type Metrics = { pending: number; oldestPendingSeconds: number; consecutiveFailures: number; health: string; apiP95: number; error5xxRate: number; invariantViolations: number; reconciliationMismatch: number; chainBroken: number };
const scale = Number(env.PILOT_ALERT_SCALE ?? 1);   // < 1 scales the lag thresholds down so a short local outage exercises them (labelled in the report)
const rules: Rule[] = [
  { name: 'OutboxDeliveryFailing', severity: 'critical', route: 'page-test', summary: 'Audit outbox cannot reach the reporting mart (3+ consecutive failed runs)', runbook: 'docs/modules/pilot-load.md#outbox-delivery-failing', for: 1, value: m => m.consecutiveFailures, threshold: 3 },
  { name: 'OutboxDeliveryStalled', severity: 'critical', route: 'page-test', summary: 'Oldest undelivered audit event older than the stall threshold', runbook: 'docs/modules/pilot-load.md#outbox-lag', for: 1, value: m => m.oldestPendingSeconds, threshold: 900 * scale },
  { name: 'OutboxDeliveryLagging', severity: 'warning', route: 'ticket-test', summary: 'Oldest undelivered audit event older than the lag threshold', runbook: 'docs/modules/pilot-load.md#outbox-lag', for: 2, value: m => m.oldestPendingSeconds, threshold: 300 * scale },
  { name: 'OutboxBacklogHigh', severity: 'warning', route: 'ticket-test', summary: 'Undelivered audit events above the backlog threshold', runbook: 'docs/modules/pilot-load.md#outbox-lag', for: 2, value: m => m.pending, threshold: Number(env.PILOT_BACKLOG_THRESHOLD ?? 5000) },
  { name: 'ApiLatencyHigh', severity: 'warning', route: 'ticket-test', summary: 'Staff API p95 latency over the last 30 s above threshold', runbook: 'docs/modules/pilot-load.md#api-latency', for: 3, value: m => m.apiP95, threshold: 1500 },
  { name: 'ApiErrorsHigh', severity: 'critical', route: 'page-test', summary: 'Unexpected 5xx responses above 1% over the last 30 s', runbook: 'docs/modules/pilot-load.md#api-errors', for: 2, value: m => m.error5xxRate, threshold: 0.01 },
  { name: 'CapacityInvariantViolated', severity: 'critical', route: 'page-test', summary: 'A slot holds or books more places than its capacity', runbook: 'docs/modules/pilot-load.md#capacity-invariant', for: 1, value: m => m.invariantViolations, threshold: 1 },
  { name: 'EvidenceChainBroken', severity: 'critical', route: 'page-test', summary: 'The evidence hash chain does not verify', runbook: 'docs/modules/pilot-load.md#reconciliation', for: 1, value: m => m.chainBroken, threshold: 1 },
  { name: 'MartReconciliationMismatch', severity: 'critical', route: 'page-test', summary: 'Evidence log and deduplicated mart disagree after drain', runbook: 'docs/modules/pilot-load.md#reconciliation', for: 1, value: m => m.reconciliationMismatch, threshold: 1 },
];
const alertLog: Record<string, unknown>[] = [];
const sink = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const alert = JSON.parse(body);
  const routed = { receivedAt: new Date().toISOString(), route: req.url?.slice(1), ...alert };
  alertLog.push(routed);
  appendFileSync(sinkFile, JSON.stringify(routed) + '\n');
  res.writeHead(202).end();
});
const firing = new Map<string, { since: string; value: number }>();
const pendingFor = new Map<string, number>();
const metricLog: Record<string, unknown>[] = [];
let sinkPort = 0;
async function route(rule: Rule, status: 'firing' | 'resolved', value: number) {
  await fetch(`http://127.0.0.1:${sinkPort}/${rule.route}`, { method: 'POST', body: JSON.stringify({ alert: rule.name, status, severity: rule.severity, summary: rule.summary,
    value, threshold: rule.threshold, runbook: rule.runbook, environment: 'local-pilot-test', at: new Date().toISOString() }) });
}
let extra = { invariantViolations: 0, reconciliationMismatch: 0, chainBroken: 0 };
async function sampleMetrics(): Promise<Metrics> {
  const r: Record<string, any> = await fetch(base + '/internal/outbox-status').then(x => x.json() as Promise<Record<string, any>>).catch(() => ({}));
  const recent = samples.filter(s => s.at > now() - 30_000 && !s.op.startsWith('setup.') && !s.op.startsWith('public.'));
  return { pending: r.pending ?? -1, oldestPendingSeconds: r.oldestPendingSeconds ?? 0, consecutiveFailures: r.consecutiveFailures ?? 0, health: r.health ?? 'unknown',
    apiP95: pct(recent.map(s => s.ms), 95), error5xxRate: recent.length ? recent.filter(s => s.status >= 500 || s.status === 0).length / recent.length : 0, ...extra };
}
async function evaluate() {
  const m = await sampleMetrics();
  metricLog.push({ at: new Date().toISOString(), ...m });
  for (const rule of rules) {
    const v = rule.value(m), breach = v >= rule.threshold;
    if (breach) {
      pendingFor.set(rule.name, (pendingFor.get(rule.name) ?? 0) + 1);
      if (!firing.has(rule.name) && pendingFor.get(rule.name)! >= rule.for) { firing.set(rule.name, { since: new Date().toISOString(), value: v }); await route(rule, 'firing', v); }
    } else {
      pendingFor.set(rule.name, 0);
      if (firing.has(rule.name)) { firing.delete(rule.name); await route(rule, 'resolved', v); }
    }
  }
  return m;
}

// ---------------- main ----------------
const mongo = new MongoClient(env.MONGODB_URI!);
await mongo.connect();
const db = mongo.db(env.MONGODB_DB);
writeFileSync(sinkFile, '');
await new Promise<void>(r => sink.listen(0, '127.0.0.1', () => { sinkPort = (sink.address() as { port: number }).port; r(); }));
const report: Record<string, unknown> = { base, startedAt: new Date().toISOString(), steadySeconds, alertScale: scale, temples: temples.map(t => 'syn-temple-' + t) };
let monitor: ReturnType<typeof setInterval> | undefined;
try {
  // ---- setup ----
  const t0 = now();
  const operator = await signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const registryApprover = await signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  for (const t of temples) for (const state of ['configuring', 'active']) {
    const p = await call('setup.registry', 'POST', '/v1/registry/changes', { cookie: operator, body: { temple: 'syn-temple-' + t, state, reason: 'Pilot load setup', darshan: 'on', seva: 'on' } });
    if (p.status === 201) assert.equal((await call('setup.registry', 'POST', '/v1/registry/changes/approve', { cookie: registryApprover, body: { change: p.json.change, reason: 'Pilot load setup' } })).status, 200);
  }
  const officer: Record<T, string> = { a: await signIn(demoLogin, 'executive-officer@temple-a'), b: await signIn(demoLogin, 'executive-officer@temple-b') };
  const cashier: Record<T, string> = { a: await signIn(demoLogin, 'cashier@temple-a'), b: await signIn(demoLogin, 'cashier@temple-b') };
  await wait(61_000);   // password sign-in is throttled to 5 per login per minute
  const gate: Record<T, string> = { a: await signIn(demoLogin, 'gate-verifier@temple-a'), b: await signIn(demoLogin, 'gate-verifier@temple-b') };
  const tariffApprover: Record<T, string> = { a: await signIn(demoApprover, 'appointed-administrator@temple-a'), b: await signIn(demoApprover, 'appointed-administrator@temple-b') };
  const reviewer = await signIn(demoCatalogueReviewer, 'catalogue-reviewer@syn-state@syn-dist-1');
  const today = localDay(new Date());
  const items: Record<T, string> = { a: '', b: '' };
  for (const t of temples) {
    const item = await call('setup.item', 'POST', '/v1/ticketing/items', { cookie: officer[t], body: { name: 'Pilot load darshan ' + t.toUpperCase() + ' ' + randomUUID().slice(0, 6), kind: 'darshan' } });
    assert.equal(item.status, 201, item.text);
    items[t] = item.json.item.id;
    const tariff = await call('setup.tariff', 'POST', '/v1/ticketing/tariffs', { cookie: officer[t], body: { item: items[t], amount: t === 'a' ? '50' : '75', effectiveOn: today, reason: 'Pilot load rate' } });
    assert.equal(tariff.status, 201, tariff.text);
    assert.equal((await call('setup.tariff_approve', 'POST', '/v1/ticketing/tariffs/approve', { cookie: tariffApprover[t], body: { tariff: tariff.json.tariff.id, reason: 'Pilot load decision' } })).status, 200);
    assert.equal((await call('setup.submit', 'POST', '/v1/catalogue/offerings/submit', { cookie: officer[t], body: { item: items[t], reason: 'Pilot load submission' } })).status, 200);
    const doc = await db.collection<CatalogueItem>('ticketing_items').findOne({ id: items[t] });
    const reviewed = await call('setup.review', 'POST', '/v1/catalogue/offerings/review', { cookie: reviewer, body: { item: items[t], decision: 'approve', reason: 'Pilot load review', submission: currentSubmission(doc!) } });
    assert.equal(reviewed.status, 200, reviewed.text);
  }
  // Slots: the gate slot opens a little after the steady phase starts; steady bookings go to later slots; the burst slot is small.
  const slotAt = async (t: T, startMs: number, minutes: number, capacity: number) => {
    const s = istParts(startMs), e = istParts(startMs + minutes * 60_000);
    const r = await call('setup.slot', 'POST', '/v1/ticketing/slots', { cookie: officer[t], body: { item: items[t], date: s.date, start: s.time, end: e.date === s.date ? e.time : '23:59', capacity: String(capacity) } });
    assert.equal(r.status, 201, r.text);
    return r.json.slot.id as string;
  };
  const minute = 60_000, at = Math.ceil((now() + 4 * minute) / minute) * minute;
  const gateSlot: Record<T, string> = { a: await slotAt('a', at, 50, 400), b: await slotAt('b', at, 50, 400) };
  const steadySlots: Record<T, string[]> = { a: [], b: [] };
  for (const t of temples) for (let i = 0; i < 3; i++) steadySlots[t].push(await slotAt(t, at + (60 + i * 60) * minute, 60, 2000));
  const burstSlot: Record<T, string> = { a: await slotAt('a', at + 300 * minute, 60, 20), b: await slotAt('b', at + 300 * minute, 60, 20) };
  report.setupSeconds = Math.round((now() - t0) / 1000);

  // ---- one booking end to end: hold -> order -> payment (simulator) -> print (local test printer) ----
  let keyN = 0;
  const book = async (t: T, slot: string, quantity = 1) => {
    const hold = await call('booking.hold', 'POST', '/v1/ticketing/holds', { cookie: cashier[t], body: { slot, quantity, requestKey: 'pl-' + t + '-' + (++keyN) + '-' + randomUUID().slice(0, 8) } });
    if (hold.status !== 201) return null;
    const order = await call('booking.order', 'POST', '/v1/ticketing/orders', { cookie: cashier[t], body: { hold: hold.json.hold.id } });
    if (order.status !== 201) return null;
    const paid = await call('booking.pay', 'POST', '/v1/dev/payment-simulator', { cookie: cashier[t], body: { order: order.json.order.id } });
    if (paid.status !== 200 && paid.status !== 201) return null;
    const receipt = await db.collection('ticketing_receipts').findOne({ orderId: order.json.order.id });
    if (!receipt) return null;
    await stepUp(cashier[t]);
    const printed = await call('booking.print', 'POST', '/v1/ticketing/prints', { cookie: cashier[t], body: { receipt: receipt.id, count: quantity, requestKey: 'plp-' + (++keyN) + randomUUID().slice(0, 8), printer: 'syn-printer-01' } });
    if (printed.status !== 201) return null;
    return { receipt: receipt.id as string };
  };

  // ---- pre-booking for the gate (also load: measured as its own phase) ----
  const preStart = now();
  const prebook = Number(env.PILOT_PREBOOK ?? 40);
  for (const t of temples) await Promise.all(Array.from({ length: prebook / 4 }, async () => { for (let i = 0; i < 4; i++) await book(t, gateSlot[t]); }));
  const gateTickets: Record<T, { id: string; qr: string }[]> = { a: [], b: [] };
  for (const t of temples) gateTickets[t] = (await db.collection('ticketing_tickets').find({ institution: 'syn-temple-' + t, 'slot.date': istParts(at).date, 'slot.start': istParts(at).time }).toArray()).map(x => ({ id: x.id, qr: x.qr }));
  report.prebooking = { seconds: Math.round((now() - preStart) / 1000), tickets: { a: gateTickets.a.length, b: gateTickets.b.length }, latency: summary(preStart) };
  while (now() < at + 5_000) await wait(1000);   // the gate slot is open from here on

  // ---- steady profile ----
  monitor = setInterval(() => { evaluate().catch(() => undefined); }, 2000);
  const steadyStart = now(), steadyEnd = steadyStart + steadySeconds * 1000;
  const rates = { bookingsPerSecond: Number(env.PILOT_BOOKINGS_PER_SECOND ?? 2), readsPerSecond: Number(env.PILOT_READS_PER_SECOND ?? 10), scansPerSecond: Number(env.PILOT_SCANS_PER_SECOND ?? 1) };
  report.profile = { steady: rates, burst: { holdsPerTemple: 60, lastPlaces: 20, reads: 200, scans: 40 } };
  const outage: Record<string, unknown> = { mode: env.PILOT_OUTAGE ?? 'none' };
  const running: Promise<unknown>[] = [];
  const codes = await db.collection('temple_registry').find({ id: { $in: temples.map(t => 'syn-temple-' + t) } }).toArray();
  const codeOf = (t: T) => codes.find(c => c.id === 'syn-temple-' + t)!.registryCode as string;
  let scanN = 0;
  const scanned: Record<T, string[]> = { a: [], b: [] };
  const scanOutcomes: Record<string, Record<string, number>> = {};
  const scan = async (t: T, qr: string, op = 'gate.scan') => {
    const r = await call(op, 'POST', '/v1/admission/scan', { cookie: gate[t], body: { qr, scanId: 'pls-' + t + '-' + (++scanN) + '-' + randomUUID().slice(0, 6), deviceId: 'pilot-gate-' + t } });
    const outcome = String(r.json.outcome ?? r.json.error ?? r.status) + (r.json.reason ? ':' + r.json.reason : '');
    (scanOutcomes[op] ??= {})[outcome] = (scanOutcomes[op][outcome] ?? 0) + 1;
    return r;
  };
  const tick = (perSecond: number, fn: () => Promise<unknown>) => { let carry = 0; return () => { carry += perSecond / 10; while (carry >= 1) { carry--; running.push(fn().catch(() => undefined)); } }; };
  let ti = 0;
  const fire = [
    tick(rates.bookingsPerSecond, () => { const t = temples[ti++ % 2]; return book(t, steadySlots[t][ti % 3]); }),
    tick(rates.readsPerSecond, () => { const t = temples[ti++ % 2]; return call('public.availability', 'GET', `/v1/public/temples/${codeOf(t)}/availability?date=${istParts(at + 60 * minute).date}`); }),
    tick(rates.scansPerSecond, async () => {
      const t = temples[ti++ % 2];
      // 1 in 10 scans re-presents an already admitted ticket (must be refused as already used).
      if (scanned[t].length && ti % 10 === 0) return scan(t, scanned[t][ti % scanned[t].length], 'gate.rescan');
      const next = gateTickets[t].shift();
      if (!next) return null;
      scanned[t].push(next.qr);
      return scan(t, next.qr);
    }),
  ];
  while (now() < steadyEnd) {
    fire.forEach(f => f());
    const elapsed = now() - steadyStart;
    // Outage in the middle third: the ClickHouse server is stopped, then started again (commands supplied by the caller).
    if (env.PILOT_OUTAGE === 'stop-start' && !outage.stoppedAt && elapsed > steadySeconds * 1000 / 3) { execSync(env.CLICKHOUSE_STOP_CMD!); outage.stoppedAt = new Date().toISOString(); }
    if (outage.stoppedAt && !outage.startedAt && elapsed > steadySeconds * 2000 / 3) { execSync(env.CLICKHOUSE_START_CMD!); outage.startedAt = new Date().toISOString(); }
    await wait(100);
  }
  await Promise.all(running.splice(0));
  report.steady = { seconds: steadySeconds, latency: summary(steadyStart, steadyEnd + 30_000), outage };

  // ---- burst profile: festival opening ----
  const burstStart = now();
  const burst = await Promise.all(temples.map(async t => {
    const holds = await Promise.all(Array.from({ length: 60 }, (_, i) => call('burst.hold', 'POST', '/v1/ticketing/holds', { cookie: cashier[t], body: { slot: burstSlot[t], quantity: 1, requestKey: 'plb-' + t + '-' + i + '-' + randomUUID().slice(0, 8) } })));
    return { temple: t, granted: holds.filter(h => h.status === 201).length, soldOut: holds.filter(h => h.json.error === 'slot_sold_out').length, other: holds.filter(h => h.status !== 201 && h.json.error !== 'slot_sold_out').map(h => h.json.error) };
  }));
  await Promise.all([
    ...Array.from({ length: 200 }, (_, i) => call('burst.availability', 'GET', `/v1/public/temples/${codeOf(temples[i % 2])}/availability?date=${istParts(at + 300 * minute).date}`)),
    ...temples.flatMap(t => gateTickets[t].splice(0, 20).map(x => scan(t, x.qr, 'burst.scan'))),
  ]);
  report.burst = { holds: burst, latency: summary(burstStart) };
  report.scanOutcomes = scanOutcomes;

  // ---- drain: the forwarder delivers the backlog ----
  const drainStart = now();
  let status: Record<string, any> = {};
  for (let i = 0; i < 180; i++) { status = await (await fetch(base + '/internal/outbox-status')).json() as Record<string, any>; if (status.pending === 0) break; await wait(2000); }
  report.drain = { seconds: Math.round((now() - drainStart) / 1000), finalStatus: { pending: status.pending, health: status.health, totalSent: status.totalSent, consecutiveFailures: status.consecutiveFailures } };

  // ---- invariants ----
  const violations: string[] = [];
  for (const slot of await db.collection('ticketing_slots').find({ institution: { $in: temples.map(t => 'syn-temple-' + t) } }).toArray()) {
    const activeHolds = await db.collection('ticketing_holds').aggregate([{ $match: { slotId: slot.id, status: 'active' } }, { $group: { _id: null, q: { $sum: '$quantity' } } }]).toArray();
    const booked = await db.collection('ticketing_bookings').aggregate([{ $match: { slotId: slot.id } }, { $group: { _id: null, q: { $sum: '$quantity' } } }]).toArray();
    const refunded = await db.collection('ticketing_refunds').countDocuments({ slotId: slot.id, status: { $in: ['processing', 'refunded', 'failed'] } });
    if (slot.held + (slot.booked ?? 0) > slot.capacity) violations.push('over_capacity:' + slot.id);
    if (slot.held !== (activeHolds[0]?.q ?? 0)) violations.push('held_mismatch:' + slot.id);
    if (!refunded && (slot.booked ?? 0) !== (booked[0]?.q ?? 0)) violations.push('booked_mismatch:' + slot.id);
  }
  const admittedTwice = await db.collection('admission_scans').aggregate([{ $match: { outcome: 'admitted' } }, { $group: { _id: '$ticketId', n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }]).toArray();
  if (admittedTwice.length) violations.push('admitted_twice:' + admittedTwice.length);
  for (const t of temples) {
    const seqs = (await db.collection('ticketing_receipts').find({ institution: 'syn-temple-' + t }).project({ seq: 1, series: 1 }).toArray()).map(r => r.seq as number).sort((a, b) => a - b);
    if (new Set(seqs).size !== seqs.length || seqs.some((s, i) => s !== i + 1)) violations.push('receipt_numbering:' + t);
  }
  // The evidence log as its own store reads it (outbox bookkeeping fields stripped), so the hash chain can be recomputed.
  const evidence: EvidenceEvent[] = await (await mongoEvidence(db)).all();
  const chain = verifyChain(evidence);
  if (!chain.ok) violations.push('evidence_chain');
  extra = { ...extra, invariantViolations: violations.filter(v => /^(over_capacity|held_mismatch|booked_mismatch|admitted_twice|receipt_numbering)/.test(v)).length, chainBroken: chain.ok ? 0 : 1 };
  // ---- reconciliation with the deduplicated mart (FINAL) ----
  const mart = await readMart(env.CLICKHOUSE_URL!, env.CLICKHOUSE_USER!, env.CLICKHOUSE_PASSWORD ?? '', true);
  const rec = reconcileMart(evidence, mart);
  const raw = await (await fetch(env.CLICKHOUSE_URL + '?query=' + encodeURIComponent('SELECT count() FROM myprayer_audit_events'), { headers: { authorization: 'Basic ' + Buffer.from(env.CLICKHOUSE_USER + ':' + (env.CLICKHOUSE_PASSWORD ?? '')).toString('base64') } })).text();
  const recOk = rec.consistent && !rec.missing.length && !rec.altered.length;
  extra = { ...extra, reconciliationMismatch: recOk ? 0 : 1 };
  await evaluate(); await wait(2500); await evaluate();
  report.invariants = { violations, admittedTwice: admittedTwice.length, slotsChecked: await db.collection('ticketing_slots').countDocuments({ institution: { $in: temples.map(t => 'syn-temple-' + t) } }), evidenceChain: chain.ok };
  report.reconciliation = { evidenceEvents: evidence.length, martRowsFinal: mart.length, martRowsRaw: Number(raw.trim()), ok: recOk, missing: rec.missing.length, altered: rec.altered.length, duplicatesInFinal: rec.duplicates, outOfOrder: rec.outOfOrder };
  report.alerts = { rules: rules.map(r => ({ name: r.name, severity: r.severity, route: r.route, threshold: r.threshold, for: r.for })), routed: alertLog, stillFiring: [...firing.keys()] };
  report.metrics = { samples: metricLog.length, maxPending: Math.max(...metricLog.map(m => Number(m.pending))), maxOldestPendingSeconds: Math.max(...metricLog.map(m => Number(m.oldestPendingSeconds))),
    maxConsecutiveFailures: Math.max(...metricLog.map(m => Number(m.consecutiveFailures))), healthSeen: [...new Set(metricLog.map(m => m.health))] };
  report.overall = summary(steadyStart);
  report.ok = violations.length === 0 && recOk;
} finally {
  if (monitor) clearInterval(monitor);
  report.finishedAt = new Date().toISOString();
  console.log(JSON.stringify(report, null, 1));
  sink.close();
  await mongo.close();
}

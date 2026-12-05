import { readFile } from 'node:fs/promises';
import type { credentialService } from './credentials.ts';
import type { OversightStore } from './oversight.ts';
import { staffImage, templePage } from './temple.ts';
import { catalogueUrl, ticketingDrawer } from './ticketing-drawer.ts';
import { changeUrl, entryUrl, ministryRegistryDrawer, templeSettingsDrawer, templeSettingsUrl } from './registry-drawer.ts';
import type { makeRegistry } from './registry.ts';
import type { makeOfferings } from './offerings.ts';
import type { makeSlots } from './slots.ts';
import type { makeBookings } from './bookings.ts';
import type { makePrinting } from './printing.ts';
import type { makeAdmission } from './admission.ts';
import type { makeRefunds } from './refunds.ts';
import { martTotals, traceReceipt } from './lineage.ts';
import type { makeDeviceAdmin } from './device-admin.ts';
import { devicesDrawer, devicesUrl } from './device-view.ts';
import type { makeGateDevices } from './gate-devices.ts';
import { exceptionsDrawer, exceptionsUrl } from './exception-view.ts';
import { lineagePage } from './lineage-view.ts';
import type { MartRow } from './evidence.ts';
import { refundSection, refundsDrawer, refundsUrl, settlementDrawer } from './refund-view.ts';
import { gateDrawer } from './admission-view.ts';
import { printingSection, reprintsDrawer, reprintsUrl } from './print-view.ts';
import { randomUUID as printKey } from 'node:crypto';
import { holdDrawer, holdUrl } from './booking-drawer.ts';
import { slotDrawer, slotUrl, slotsDrawer, slotsUrl } from './slots-drawer.ts';
import { ticketingRefusal } from './registry.ts';
import { ministryCatalogueDrawer, ministryCatalogueUrl } from './catalogue-drawer.ts';
import type { makeTicketing } from './ticketing.ts';
import { auditPack, auditPage, auditRead } from './audit.ts';
import type { EvidenceLog } from './evidence.ts';
import { ministryImage, ministryPage } from './ministry.ts';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AccessError, attemptSeconds, sessionSeconds } from './access.ts';
import type { makeAccess } from './access.ts';

const attemptCookie = '__Host-myp_attempt';
const staffCookie = '__Host-myp_session';

function cookie(name: string, value = '', age = 0) {
  return `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
}

function readCookie(req: IncomingMessage, name: string) {
  const entries = (req.headers.cookie ?? '').split(';').map(value => value.trim())
    .filter(value => value.startsWith(name + '='));
  const value = entries.length === 1 ? entries[0].slice(name.length + 1) : '';
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : '';
}

function respond(res: ServerResponse, status: number, body: object, cookies: string[] = []) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    ...(cookies.length ? { 'set-cookie': cookies } : {}),
  });
  res.end(JSON.stringify(body));
}

async function json(req: IncomingMessage, limit = 16384) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new AccessError(415, 'json_required');
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) throw new AccessError(413, 'request_too_large');
    chunks.push(chunk);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch { /* Reject malformed input below. */ }
  throw new AccessError(400, 'invalid_json');
}

function field(value: unknown, max: number) {
  if (typeof value !== 'string' || value.length < 1 || value.length > max) throw new AccessError(400, 'invalid_field');
  return value;
}

export function accessServer(access: ReturnType<typeof makeAccess>, portalOrigin: string, oversight?: OversightStore, credentials?: ReturnType<typeof credentialService>, demoOtp = false, evidence?: EvidenceLog, ready?: () => Promise<boolean>, ticketing?: ReturnType<typeof makeTicketing>, registry?: ReturnType<typeof makeRegistry>, offerings?: ReturnType<typeof makeOfferings>, slots?: ReturnType<typeof makeSlots>, bookings?: ReturnType<typeof makeBookings>, printing?: ReturnType<typeof makePrinting>, admission?: ReturnType<typeof makeAdmission>, refunds?: ReturnType<typeof makeRefunds> & { scriptProvider?(outcome: string): void },
  // The reporting mart as analysts read it (deduplicated). The demo adds local controls to forward, interrupt and replay delivery.
  reporting?: { rows(): Promise<MartRow[]>; dev?: { forward(failNext?: number): Promise<{ sent: number; pending: number; error?: string }>; replay(): Promise<number> } },
  deviceAdmin?: ReturnType<typeof makeDeviceAdmin>, gateDevices?: ReturnType<typeof makeGateDevices>,
  // Outbox forwarder status (aggregates only), served to loopback callers only (opt-in; see docs/modules/outbox-forwarder.md).
  outboxStatus?: () => Promise<object>) {
  const entryNote = 'Identity & Access';
  const server = createServer(async (req, res) => {
    try {
      const path = req.url?.split('?')[0];
      const session = readCookie(req, staffCookie);
      const attempt = readCookie(req, attemptCookie);

      if (req.method === 'GET' && path === '/') { res.writeHead(302, {location: '/staff/sign-in'}); return res.end(); }
      if (req.method === 'GET' && path === '/v1/staff-config') return respond(res, 200, { demoOtp: !!credentials && demoOtp, devShortcut: access.devShortcut(), fullAuth: access.available(), otp: !!credentials?.otpAvailable(), module: entryNote });
      if (req.method === 'GET' && (path === '/staff/sign-in' || path === '/staff/sign-in.js' || path === '/staff/sign-in.css' || path === '/staff/temple.css' || path === '/staff/drawer.js' || path === '/staff/drawer.css' || path === '/staff/print.css' || path === '/staff/step-up.js' || path === '/staff/gate.js')) {
        const [file, type] = path.endsWith('.js') ? [path.slice('/staff/'.length), 'text/javascript']
          : path.endsWith('.css') ? [path.slice('/staff/'.length), 'text/css'] : ['sign-in.html', 'text/html'];
        const content = await readFile(new URL('../assets/staff/' + file, import.meta.url));
        res.writeHead(200, {
          'content-type': type + '; charset=utf-8', 'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; media-src 'self' blob: mediastream:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        });
        return res.end(content);
      }
      if (req.method === 'GET' && path?.startsWith('/staff/art/')) {
        const art = await staffImage(path.slice('/staff/art/'.length));
        if (!art) return respond(res, 404, { error: 'not_found' });
        res.writeHead(200, { 'content-type': art.type, 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff',
          ...(art.type === 'image/svg+xml' ? { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" } : {}) });
        return res.end(art.body);
      }
      // Public read surface: one temple's offerings by public registry code; only what the eligibility rule allows, only public fields.
      // Public receipt verification: only safe receipt fields. The temple form also requires the QR to belong to that temple.
      if (req.method === 'GET' && bookings && (path === '/v1/public/receipts/verify' || (path?.startsWith('/v1/public/temples/') && path.endsWith('/receipts/verify')))) {
        const qr = new URLSearchParams(req.url?.split('?')[1]).get('qr');
        const code = path === '/v1/public/receipts/verify' ? undefined : decodeURIComponent(path.slice('/v1/public/temples/'.length, -'/receipts/verify'.length));
        return respond(res, 200, printing && qr?.startsWith('MPT1.') ? await printing.verify(qr, code) : await bookings.verify(qr, code));
      }
      if (req.method === 'GET' && slots && path?.startsWith('/v1/public/temples/') && path.endsWith('/availability')) {
        const code = decodeURIComponent(path.slice('/v1/public/temples/'.length, -'/availability'.length));
        const result = await slots.availability(code, new URLSearchParams(req.url?.split('?')[1]).get('date'));
        if (!result) return respond(res, 404, { error: 'not_found' });
        return respond(res, 200, result);
      }
      if (req.method === 'GET' && offerings && path?.startsWith('/v1/public/temples/') && path.endsWith('/offerings')) {
        const code = decodeURIComponent(path.slice('/v1/public/temples/'.length, -'/offerings'.length));
        const catalogue = await offerings.publicCatalogue(code);
        if (!catalogue) return respond(res, 404, { error: 'not_found' });
        return respond(res, 200, catalogue);
      }
      // Local test printer output (development demo only): what the test printer received for one print job of the own temple.
      if (req.method === 'GET' && printing && path?.startsWith('/v1/dev/test-printer/jobs/')) {
        const document = await printing.testPrinterOutput(session, path.slice('/v1/dev/test-printer/jobs/'.length));
        if (!document) return respond(res, 404, { error: 'not_found' });
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'" });
        return res.end(document);
      }
      if (req.method === 'GET' && path === '/temple') {
        const { active } = await access.profile(session);
        if (active?.workspace !== 'temple') throw new AccessError(403, 'temple_assignment_required');
        const query = new URLSearchParams(req.url?.split('?')[1]);
        const selected = query.get('area');
        const view = query.get('view');
        const id = query.get('item');
        const hasCatalogue = !!ticketing && active.permissions.some(p => p === 'tariff.read' || p === 'tariff.propose');
        let moduleDrawer: string | undefined;
        if (bookings && selected === 'ticket' && view === 'hold') {
          const { hold, order, receipt, events } = await bookings.holdView(session, query.get('hold') ?? '');
          const printed = receipt && printing ? await printing.receiptPrinting(session, receipt) : null;
          const refundInfo = order && refunds ? await refunds.forOrder(session, order) : null;
          moduleDrawer = holdDrawer(hold, order, receipt, events, active.permissions, bookings.simulatorEnabled,
            receipt && printed ? printingSection(receipt, printed, 'print-' + printKey().replaceAll('-', '').slice(0, 24)) : '',
            order && refundInfo ? refundSection(order, refundInfo.refunds, refundInfo.canRequest) : '');
        } else if (deviceAdmin && selected === 'device' && !query.get('permission') && active.permissions.some(p => p === 'device.register' || p === 'device.manage')) {
          moduleDrawer = devicesDrawer(await deviceAdmin.overview(session), gateDevices ? await gateDevices.overview(session) : null);
        } else if (refunds && selected === 'refund' && !query.get('permission') && active.permissions.some(p => p === 'refund.approve' || p === 'refund.request')) {
          moduleDrawer = refundsDrawer(await refunds.queue(session));
        } else if (refunds && selected === 'finance' && !query.get('permission') && active.permissions.includes('finance.reconcile')) {
          moduleDrawer = settlementDrawer(await refunds.reconcile(session, { from: query.get('from'), to: query.get('to') }));
        } else if (admission && selected === 'admission' && !query.get('permission') && (view === 'exceptions' || !await admission.isGate(session))
          && active.permissions.some(p => p === 'admission.exception.approve' || p === 'admission.exception.record')) {
          const q = await admission.exceptionQueue(session);
          moduleDrawer = exceptionsDrawer(q, q.canApprove && gateDevices ? await gateDevices.quarantineQueue(session) : null);
        } else if (admission && selected === 'admission' && !query.get('permission') && await admission.isGate(session)) {
          const gate = await admission.gateView(session);
          moduleDrawer = gateDrawer(gate.station, gate.scans, gate.institution);
        } else if (printing && selected === 'ticket' && view === 'reprints') {
          moduleDrawer = reprintsDrawer(await printing.reprintQueue(session));
        } else if (slots && registry && selected === 'tariff' && (view === 'slots' || view === 'slot')) {
          const temple = await registry.settings(active.institution);
          if (view === 'slots') {
            const { item, slots: list } = await slots.slotsFor(session, query.get('item') ?? '');
            moduleDrawer = slotsDrawer(item, list, active.permissions, !ticketingRefusal(temple, item.kind));
          } else {
            const { slot, holds } = await slots.slotDetail(session, query.get('slot') ?? '');
            moduleDrawer = slotDrawer(slot, holds, active.permissions, !ticketingRefusal(temple, slot.kind));
          }
        } else if (registry && selected === 'tariff' && view === 'settings') {
          const { temple, changes } = await registry.temple(session, active.institution);
          moduleDrawer = templeSettingsDrawer(temple, changes, active.permissions);
        } else if (ticketing && selected === 'tariff' && view) {
          const entries = await ticketing.catalogue(session, id ?? undefined);
          const settings = registry ? await registry.settings(active.institution) : null;
          // Eligibility comes from the single server-side rule (offerings.ts), for the caller's own temple only.
          const extras = offerings ? {
            eligibility: new Map((await offerings.eligibility(active.institution, entries)).map(e => [e.item.id, e])),
            definitions: view === 'statewide' ? await offerings.definitionsFor(session) : [],
          } : undefined;
          const rendered = ticketingDrawer(active.institution, active.permissions, entries, view, id, settings?.ticketing ?? null, !!registry, extras);
          if (!rendered) return respond(res, 404, { error: 'not_found' });
          moduleDrawer = rendered;
        }
        const content = templePage(active, selected, query.get('permission'), hasCatalogue, moduleDrawer);
        if (!content) return respond(res, 404, {error:'not_found'});
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
          'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; media-src mediastream: blob:; frame-ancestors 'none'; base-uri 'none'",
        });
        return res.end(content);
      }
      if (req.method === 'GET' && (path === '/ministry' || path?.startsWith('/ministry/art/'))) {
        const { active } = await access.profile(session);
        if (active?.workspace !== 'ministry') throw new AccessError(403, 'ministry_assignment_required');
        const query = new URLSearchParams(req.url?.split('?')[1]);
        const districts = query.get('view') === 'districts';
        const temples = districts && path === '/ministry' && oversight ? await oversight.list(active) : [];
        let registryDrawer: string | undefined;
        if (registry && path === '/ministry' && query.get('module') === 'registry' && active.permissions.some(p => /^(registry\.|oversight\.jurisdiction\.read$)/.test(p))) {
          const overview = await registry.overview(session);
          const entry = query.get('entry'), change = query.get('change');
          const rendered = ministryRegistryDrawer({
            permissions: active.permissions, view: query.get('view'), temples: overview.temples, pending: overview.pending, jurisdictions: overview.jurisdictions,
            scopeLabel: overview.scope.stateScope + (overview.scope.jurisdiction ? ' · ' + overview.scope.jurisdiction : ''),
            temple: entry ? await registry.temple(session, entry) : undefined,
            change: change ? await registry.pendingOnboarding(session, change) : undefined,
          });
          if (!rendered) return respond(res, 404, { error: 'not_found' });
          registryDrawer = rendered;
        }
        if (offerings && path === '/ministry' && query.get('module') === 'catalogue' && active.permissions.some(p => p.startsWith('catalogue.'))) {
          const reviewer = active.permissions.includes('catalogue.offering.review');
          const definitions = active.permissions.includes('catalogue.definition.publish') ? await offerings.definitionsFor(session) : [];
          const definitionId = query.get('definition');
          const chosen = definitionId ? definitions.find(d => d.id === definitionId) : undefined;
          if (definitionId && !chosen) return respond(res, 404, { error: 'not_found' });
          const rendered = ministryCatalogueDrawer({
            permissions: active.permissions, view: query.get('view'), definitions, queue: reviewer ? await offerings.queue(session) : [],
            scopeLabel: active.institution + (active.jurisdiction ? ' · ' + active.jurisdiction : ''), offering: query.get('offering'),
            definition: chosen ? { definition: chosen, versions: await offerings.versions(chosen.id) } : undefined,
          });
          if (!rendered) return respond(res, 404, { error: 'not_found' });
          registryDrawer = rendered;
        }
        const content = path === '/ministry'
          ? ministryPage(active, query.get('module'), districts, temples, query.get('temple'), query.get('detail'), registryDrawer)
          : await ministryImage(path.slice('/ministry/art/'.length));
        if (content === null) return respond(res, 404, { error: 'not_found' });
        res.writeHead(200, {
          'content-type': typeof content === 'string' ? 'text/html; charset=utf-8' : 'image/jpeg',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
        });
        return res.end(content);
      }
      // Audit lineage of one booking and the reporting reconciliation, for an auditor of that temple (same scope rule as the audit pack).
      if (req.method === 'GET' && deviceAdmin && path === '/v1/devices') return respond(res, 200, await deviceAdmin.overview(session));
      if (req.method === 'GET' && gateDevices && path === '/v1/gate-devices') return respond(res, 200, await gateDevices.overview(session));
      if (req.method === 'GET' && evidence && (path === '/v1/audit/lineage' || path === '/audit/lineage' || path === '/v1/audit/reporting')) {
        const read = await auditRead(access, evidence, session, 'audit.read');
        const query = new URLSearchParams(req.url?.split('?')[1]);
        const mart = reporting ? await reporting.rows().catch(() => null) : null;
        const totals = mart && read.active ? martTotals(read.visible, mart, read.active.institution) : null;
        if (path === '/v1/audit/reporting') return respond(res, 200, { chainOk: read.chain.ok, totals, martConnected: !!mart });
        const trace = traceReceipt(read.visible, query.get('receipt') ?? '', mart ?? undefined);
        if (!trace) return respond(res, 404, { error: 'not_found' });
        if (path === '/v1/audit/lineage') return respond(res, 200, { chainOk: read.chain.ok, trace, totals });
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'" });
        return res.end(lineagePage(read.active!.institution, read.chain.ok, trace, totals));
      }
      if (req.method === 'POST' && reporting?.dev && (path === '/v1/dev/mart/forward' || path === '/v1/dev/mart/replay')) {
        await access.profile(session);   // a signed-in session only; demo-only controls
        const body = await json(req);
        return respond(res, 200, path === '/v1/dev/mart/forward' ? await reporting.dev.forward(typeof body.failNext === 'number' ? body.failNext : 0) : { replayMarked: await reporting.dev.replay() });
      }
      if (req.method === 'GET' && evidence && (path === '/audit' || path === '/v1/audit/events' || path === '/v1/audit/pack')) {
        const read = await auditRead(access, evidence, session, path === '/v1/audit/pack' ? 'audit.export' : 'audit.read');
        if (path === '/v1/audit/pack') {
          const pack = auditPack(read, new Date(), access.policy());
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': 'attachment; filename="audit-pack.json"', 'x-content-type-options': 'nosniff' });
          return res.end(JSON.stringify(pack));
        }
        if (path === '/v1/audit/events') return respond(res, 200, { chainOk: read.chain.ok, events: read.visible });
        const selected = new URLSearchParams(req.url?.split('?')[1]).get('event');
        const page = auditPage(read, selected === null ? null : Number(selected));
        if (page === null) return respond(res, 404, { error: 'not_found' });
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
          'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'" });
        return res.end(page);
      }
      // Readiness: dependencies (database, evidence indexes) answer. /healthz stays a pure liveness probe.
      if (req.method === 'GET' && path === '/readyz') {
        const ok = ready ? await ready().catch(() => false) : true;
        return respond(res, ok ? 200 : 503, { ready: ok });
      }
      if (req.method === 'GET' && path === '/healthz') return respond(res, 200, { ok: true });
      if (req.method === 'GET' && path === '/internal/outbox-status') {
        // Only a direct loopback connection with no proxy forwarding headers (a reverse proxy would make every caller look local).
        const remote = req.socket?.remoteAddress ?? '';
        const direct = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote) && !req.headers['x-forwarded-for'] && !req.headers.forwarded && !req.headers['x-real-ip'];
        if (!outboxStatus || !direct) return respond(res, 404, { error: 'not_found' });
        return respond(res, 200, await outboxStatus());
      }
      if (req.method === 'GET' && path === '/v1/session') return respond(res, 200, await access.profile(session));
      if (req.method !== 'POST') return respond(res, 404, { error: 'not_found' });
      // Payment provider callback (server to server, no staff session or browser origin). Authenticated by an HMAC over the raw body.
      if (path === '/v1/payments/simulator/callback' && bookings?.simulatorEnabled) {
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new AccessError(415, 'json_required');
        const chunks: Buffer[] = [];
        let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 16384) throw new AccessError(413, 'request_too_large'); chunks.push(chunk); }
        const signature = req.headers['x-myprayer-signature'];
        const result = await bookings.callback(Buffer.concat(chunks).toString('utf8'), typeof signature === 'string' ? signature : undefined);
        return respond(res, result.status, result.body);
      }
      if (req.headers.origin !== portalOrigin) throw new AccessError(403, 'origin_denied');

      if (path !== '/v1/sign-out') access.assertAvailable();
      switch (path) {
        case '/v1/otp/request': {
          if (!credentials) throw new AccessError(404, 'not_found');
          access.assertAvailable();
          const body = await json(req);
          return respond(res, 200, await credentials.requestOtp({
            login: body.login === undefined ? undefined : field(body.login, 160), phone: body.phone === undefined ? undefined : field(body.phone, 40),
          }));
        }
        case '/v1/otp/verify':
        case '/v1/password': {
          if (!credentials) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const outcome = await access.startVerified(() => path === '/v1/password'
            ? credentials.password(field(body.login, 160), field(body.password, 256))
            : credentials.verifyOtp(field(body.id, 40), field(body.code, 6)));
          await access.logout(session, attempt);
          return respond(res, 200, { captureUrl: outcome.captureUrl }, [cookie(staffCookie), cookie(attemptCookie, outcome.attempt, attemptSeconds)]);
        }
        case '/v1/dev/sign-in': {
          if (!credentials || !access.devShortcut()) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const outcome = await access.devSession(() => credentials.password(field(body.login, 160), field(body.password, 256)));
          await access.logout(session, attempt);
          return respond(res, 200, { needsAssignment: outcome.needsAssignment }, [cookie(attemptCookie), cookie(staffCookie, outcome.session, sessionSeconds)]);
        }
        case '/v1/step-up/start': {
          const body = await json(req);
          const outcome = await access.stepUpStart(session, field(body.purpose, 60));
          if (outcome.satisfied) return respond(res, 200, { satisfied: true });
          return respond(res, 200, { captureUrl: outcome.captureUrl }, [cookie(attemptCookie, outcome.attempt, attemptSeconds)]);
        }
        case '/v1/step-up/complete': {
          if (!attempt) throw new AccessError(401, 'photo_challenge_required');
          const body = await json(req, 450000);
          let frames: string[] | undefined;
          if (body.frames !== undefined) {
            if (!Array.isArray(body.frames) || body.frames.length !== 2) throw new AccessError(400, 'invalid_capture');
            frames = body.frames.map(value => field(value, 210000));
          }
          const outcome = await access.stepUpComplete(session, attempt, field(body.purpose, 60), frames);
          return respond(res, 200, outcome, [cookie(attemptCookie)]);
        }
        case '/v1/sign-in': {
          const body = await json(req);
          const outcome = await access.start(field(body.proof, 12000));
          await access.logout(session, attempt);
          return respond(res, 200, { captureUrl: outcome.captureUrl }, [cookie(staffCookie), cookie(attemptCookie, outcome.attempt, attemptSeconds)]);
        }
        case '/v1/photo/complete': {
          if (!attempt) throw new AccessError(401, 'photo_challenge_required');
          let frames: string[] | undefined;
          if (req.headers['content-type']?.split(';')[0] === 'application/json') {
            const body = await json(req, 450000);
            if (body.frames !== undefined) {
              if (!Array.isArray(body.frames) || body.frames.length !== 2) throw new AccessError(400, 'invalid_capture');
              frames = body.frames.map(value => field(value, 210000));
            }
          }
          const outcome = await access.complete(attempt, frames);
          return respond(res, 200, { needsAssignment: outcome.needsAssignment }, [cookie(attemptCookie), cookie(staffCookie, outcome.session, sessionSeconds)]);
        }
        case '/v1/assignment': {
          const body = await json(req);
          const next = await access.select(session, field(body.assignment, 120));
          return respond(res, 200, await access.profile(next), [cookie(staffCookie, next, sessionSeconds)]);
        }
        // Identity & Access lifecycle (server-side scope and approval rules apply; each action is evidenced).
        case '/v1/lifecycle/end-sessions': {
          const body = await json(req);
          await access.endSessions(session, field(body.account, 160), { reason: field(body.reason, 40) as never, institution: field(body.institution, 120), station: body.station === undefined ? undefined : field(body.station, 120) });
          return respond(res, 200, { ended: true });
        }
        case '/v1/lifecycle/delegate': {
          const body = await json(req);
          if (!Array.isArray(body.permissions) || body.permissions.length > 20) throw new AccessError(400, 'invalid_request');
          const result = await access.delegate(session, { toAccountId: field(body.account, 160), permissions: body.permissions.map(item => field(item, 120)), validUntil: new Date(field(body.validUntil, 40)), instrument: field(body.instrument, 200) });
          return respond(res, 200, result);
        }
        case '/v1/lifecycle/revoke-delegation': {
          const body = await json(req);
          await access.revokeDelegation(session, field(body.account, 160), field(body.assignment, 160));
          return respond(res, 200, { revoked: true });
        }
        case '/v1/roster/propose': {
          const body = await json(req);
          const contract = body.contract && typeof body.contract === 'object' && !Array.isArray(body.contract) ? body.contract as Record<string, unknown> : undefined;
          if (!Array.isArray(body.permissions) || body.permissions.length > 40 || (contract && (!Array.isArray(contract.duties) || contract.duties.length > 10))) throw new AccessError(400, 'invalid_request');
          return respond(res, 200, await access.roster.propose(session, { key: field(body.key, 80), subjectAccountId: field(body.account, 160), role: field(body.role, 80), permissions: body.permissions.map(item => field(item, 120)),
            validUntil: new Date(field(body.validUntil, 40)), ...(body.station === undefined ? {} : { station: field(body.station, 120) }), ...(body.renews === undefined ? {} : { renews: field(body.renews, 160) }),
            ...(contract ? { contract: { rosterRef: field(contract.rosterRef, 80), duties: (contract.duties as unknown[]).map(d => field(d, 80)), endsOn: new Date(field(contract.endsOn, 40)) } } : {}) }));
        }
        case '/v1/roster/confirm': return respond(res, 200, await access.roster.confirm(session, field((await json(req)).request, 160)));
        case '/v1/roster/approve': return respond(res, 200, await access.roster.approve(session, field((await json(req)).request, 160)));
        case '/v1/roster/reject': return respond(res, 200, await access.roster.reject(session, field((await json(req)).request, 160)));
        case '/v1/roster/reroute': return respond(res, 200, await access.roster.reroute(session, field((await json(req)).request, 160)));
        case '/v1/roster/withdraw': { const body = await json(req); return respond(res, 200, await access.roster.withdraw(session, field(body.account, 160), field(body.assignment, 160))); }
        case '/v1/lifecycle/revoke-assignment': {
          const body = await json(req);
          await access.revokeAssignment(session, field(body.account, 160), field(body.assignment, 160), field(body.reason, 40) as 'offboarding');
          return respond(res, 200, { revoked: true });
        }
        case '/v1/ticketing/items':
        case '/v1/ticketing/tariffs':
        case '/v1/ticketing/tariffs/approve': {
          if (!ticketing) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/ticketing/items') {
            const item = await ticketing.create(session, body);
            return respond(res, 201, { item, drawerUrl: catalogueUrl + '&item=' + item.id });
          }
          const approval = path.endsWith('/approve');
          const tariff = await (approval ? ticketing.approve(session, body) : ticketing.propose(session, body));
          return respond(res, approval ? 200 : 201, { tariff, drawerUrl: catalogueUrl + '&item=' + tariff.itemId });
        }
        case '/v1/registry/temples':
        case '/v1/registry/changes':
        case '/v1/registry/changes/approve':
        case '/v1/registry/changes/reject':
        case '/v1/registry/changes/withdraw':
        case '/v1/registry/module/request':
        case '/v1/registry/module/setup':
        case '/v1/registry/module/submit': {
          if (!registry) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/registry/temples') {
            const result = await registry.proposeOnboarding(session, body);
            return respond(res, 201, { ...result, drawerUrl: changeUrl(result.change) });
          }
          if (path.startsWith('/v1/registry/module/')) {
            const step = path.slice('/v1/registry/module/'.length);
            const result = await (step === 'request' ? registry.request(session, body) : step === 'setup' ? registry.saveSetup(session, body) : registry.submit(session, body));
            return respond(res, 200, { ...result, drawerUrl: templeSettingsUrl });
          }
          if (path === '/v1/registry/changes') {
            const result = await registry.proposeTicketing(session, body);
            return respond(res, 201, { ...result, drawerUrl: entryUrl(result.templeId) });
          }
          const result = path.endsWith('/approve') ? await registry.approve(session, body)
            : path.endsWith('/reject') ? await registry.reject(session, body) : await registry.withdraw(session, body);
          const { active } = await access.profile(session);
          return respond(res, 200, { ...result, drawerUrl: active?.workspace === 'temple' ? templeSettingsUrl : entryUrl(result.templeId) });
        }
        case '/v1/admission/exceptions':
        case '/v1/admission/exceptions/decide': {
          if (!admission) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/admission/exceptions') return respond(res, 201, { exception: await admission.requestException(session, body), drawerUrl: exceptionsUrl });
          return respond(res, 200, { exception: await admission.decideException(session, body), drawerUrl: exceptionsUrl });
        }
        case '/v1/gate-devices/quarantine/clear':
          if (!gateDevices) throw new AccessError(404, 'not_found');
          return respond(res, 200, await gateDevices.clearQuarantineLocal(session, await json(req)));
        case '/v1/gate-devices/quarantine/resolve':
          if (!gateDevices) throw new AccessError(404, 'not_found');
          return respond(res, 200, { quarantine: await gateDevices.resolveQuarantine(session, await json(req)), drawerUrl: exceptionsUrl });
        case '/v1/gate-devices/codes':
        case '/v1/gate-devices/enroll':
        case '/v1/gate-devices/revoke':
        case '/v1/admission/batches': {
          if (!gateDevices) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/gate-devices/codes') return respond(res, 201, await gateDevices.issueCode(session, body));
          if (path === '/v1/gate-devices/enroll') return respond(res, 201, { device: await gateDevices.enroll(session, body) });
          if (path === '/v1/gate-devices/revoke') return respond(res, 200, { device: await gateDevices.revoke(session, body), drawerUrl: devicesUrl });
          return respond(res, 200, await gateDevices.submitBatch(session, body));
        }
        case '/v1/devices/counters':
        case '/v1/devices/printers':
        case '/v1/devices/printers/assign':
        case '/v1/devices/status': {
          if (!deviceAdmin) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const result = path === '/v1/devices/counters' ? { counter: await deviceAdmin.registerCounter(session, body) }
            : path === '/v1/devices/printers' ? { printer: await deviceAdmin.registerPrinter(session, body) }
            : path === '/v1/devices/printers/assign' ? { printer: await deviceAdmin.assignPrinter(session, body) }
            : { device: await deviceAdmin.setStatus(session, body) };
          return respond(res, path.endsWith('/counters') || path.endsWith('/printers') ? 201 : 200, { ...result, drawerUrl: devicesUrl });
        }
        case '/v1/refunds/request':
        case '/v1/refunds/decide':
        case '/v1/refunds/retry':
        case '/v1/dev/refund-provider/next': {
          if (!refunds || !bookings) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/dev/refund-provider/next') {
            if (!refunds.scriptProvider || !['refunded', 'decline', 'timeout_after_payout'].includes(String(body.outcome))) throw new AccessError(404, 'not_found');
            refunds.scriptProvider(String(body.outcome));
            return respond(res, 200, { scripted: body.outcome });
          }
          if (path === '/v1/refunds/request') {
            const refund = await refunds.request(session, body);
            const hold = await bookings.holdForOrder(session, refund.orderId);
            return respond(res, 201, { refund, ...(hold ? { drawerUrl: holdUrl(hold) } : {}) });
          }
          const refund = path === '/v1/refunds/decide' ? await refunds.decide(session, body) : await refunds.retry(session, body);
          return respond(res, 200, { refund, drawerUrl: refundsUrl });
        }
        case '/v1/admission/scan':
        case '/v1/admission/replay': {
          if (!admission) throw new AccessError(404, 'not_found');
          const body = await json(req, 200000);
          return respond(res, 200, path === '/v1/admission/scan' ? await admission.scan(session, body) : await admission.replay(session, body));
        }
        case '/v1/ticketing/prints':
        case '/v1/ticketing/reprints':
        case '/v1/ticketing/reprints/decide':
        case '/v1/ticketing/reprints/print':
        case '/v1/ticketing/print-jobs/retry':
        case '/v1/dev/test-printer/next': {
          if (!printing || !bookings) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/ticketing/reprints/decide') {
            const request = await printing.decideReprint(session, body);
            return respond(res, 200, { request, drawerUrl: reprintsUrl });
          }
          if (path === '/v1/dev/test-printer/next') return respond(res, 200, await printing.scriptTestPrinter(session, body));
          const result = path === '/v1/ticketing/prints' ? await printing.printOriginals(session, body)
            : path === '/v1/ticketing/reprints/print' ? await printing.printReprint(session, body)
            : path === '/v1/ticketing/print-jobs/retry' ? await printing.retryJob(session, body)
            : { request: await printing.requestReprint(session, body) };
          const orderId = 'batch' in result ? result.batch.orderId : 'request' in result ? result.request.orderId : result.job.orderId;
          const hold = await bookings.holdForOrder(session, orderId);
          // A print job that reached the printer but failed is still a recorded job (2xx); the body carries its status.
          return respond(res, 'batch' in result && result.replayed ? 200 : 201, { ...result, ...(hold ? { drawerUrl: holdUrl(hold) } : {}) });
        }
        case '/v1/ticketing/orders':
        case '/v1/dev/payment-simulator': {
          if (!bookings) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/ticketing/orders') {
            const order = await bookings.createOrder(session, body);
            return respond(res, 201, { order, drawerUrl: holdUrl(order.holdId) });
          }
          const result = await bookings.simulate(session, body);
          const order = typeof body.order === 'string' ? await bookings.holdForOrder(session, body.order) : null;
          return respond(res, result.status, { ...result.body, ...(order ? { drawerUrl: holdUrl(order) } : {}) });
        }
        case '/v1/ticketing/slots':
        case '/v1/ticketing/slots/update':
        case '/v1/ticketing/holds':
        case '/v1/ticketing/holds/release': {
          if (!slots) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/ticketing/slots') {
            const slot = await slots.createSlot(session, body);
            return respond(res, 201, { slot, drawerUrl: slotsUrl(slot.itemId) });
          }
          if (path === '/v1/ticketing/slots/update') {
            const result = await slots.updateSlot(session, body);
            return respond(res, 200, { ...result, drawerUrl: slotUrl(result.slot) });
          }
          if (path === '/v1/ticketing/holds') {
            const result = await slots.createHold(session, body);
            return respond(res, result.replayed ? 200 : 201, result);
          }
          return respond(res, 200, await slots.releaseHold(session, body));
        }
        case '/v1/catalogue/definitions':
        case '/v1/catalogue/definitions/withdraw':
        case '/v1/catalogue/offerings/adopt':
        case '/v1/catalogue/offerings/submit':
        case '/v1/catalogue/offerings/review': {
          if (!offerings) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/catalogue/definitions') {
            const result = await offerings.publish(session, body);
            return respond(res, 201, { ...result, drawerUrl: ministryCatalogueUrl + '&definition=' + result.definition });
          }
          if (path === '/v1/catalogue/definitions/withdraw') {
            const result = await offerings.withdrawDefinition(session, body);
            return respond(res, 200, { ...result, drawerUrl: ministryCatalogueUrl + '&definition=' + result.definition });
          }
          if (path === '/v1/catalogue/offerings/adopt') {
            const item = await offerings.adopt(session, body);
            return respond(res, 201, { item, drawerUrl: catalogueUrl + '&item=' + item.id });
          }
          if (path === '/v1/catalogue/offerings/submit') {
            const result = await offerings.submit(session, body);
            return respond(res, 200, { ...result, drawerUrl: catalogueUrl + '&item=' + result.item });
          }
          const result = await offerings.decide(session, body);
          return respond(res, 200, { ...result, drawerUrl: ministryCatalogueUrl });
        }
        case '/v1/access/check': {
          const body = await json(req);
          await access.authorize(session, field(body.permission, 120), {
            institution: field(body.institution, 120),
            station: body.station === undefined ? undefined : field(body.station, 120),
          });
          return respond(res, 200, { allowed: true });
        }
        case '/v1/sign-out':
          await access.logout(session, attempt);
          return respond(res, 200, { ok: true }, [cookie(staffCookie), cookie(attemptCookie)]);
        default:
          return respond(res, 404, { error: 'not_found' });
      }
    } catch (error) {
      if (error instanceof AccessError) return respond(res, error.status, { error: error.message });
      if (error instanceof Error && 'status' in error && error.status === 403) return respond(res, 403, { error: error.message });
      // Error class and numeric code only: messages can carry connection or record details.
      console.error('staff_access_request_failed', error instanceof Error ? error.name : typeof error, (error as { code?: unknown })?.code ?? '');
      return respond(res, 503, { error: 'access_service_unavailable' });
    }
  });
  server.headersTimeout = 10000;
  server.requestTimeout = 15000;
  return server;
}

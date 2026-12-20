// Festival Control extensions, part 1 (pre-GCP batch 9, M13-01): published notices texted to consenting devotees (FV-1), simulated public-address
// announcements per zone (FV-2), temporary counter sales against an approved price list with receipts, independent voids, a reconciled close and
// festival journal postings (FV-3), and synthetic gate-counter attendance feeds that become zone counts (FV-4).
// Built on Module 13 (src/festival.ts context): the festival module gate, FE-1 … FE-13 settings and production gate, the evidence chain, request
// keys for idempotent retries, version fences, the shared notification store and SH-03 devotee consent (src/devotee-notices.ts). Outside systems
// (SMS provider, public address, payments) are simulators in development and absent in production. Nothing here claims departmental approval:
// FV-1 … FV-7 (src/festival-extensions-policy.ts) are proposed defaults until the department decides them.
import { forLine } from './approval-line.ts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { Operation, Place } from './fund-core.ts';
import { Refusal, Retry, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { Festival, FestivalCount, HospitalityJournalEntry, HospitalityTx } from './hospitality-store.ts';
import type { FestivalAnnouncement, FestivalAnnouncementPlay, FestivalBroadcast, FestivalCounterClose, FestivalFeed, FestivalFeedReading, FestivalPriceItem, FestivalPriceList, FestivalSale } from './festival-extensions-store.ts';
import type { TempleRecord } from './registry.ts';
import { P, codePattern, entry, fingerprint, intOf, levelOf, systemActor } from './festival.ts';
import type { FestivalCtx } from './festival.ts';
import { festivalExtensionFamily, paLanguageLabels, paymentModeLabels } from './festival-extensions-policy.ts';
import type { FestivalExtensionSettings } from './festival-extensions-policy.ts';
import type { DevoteeNotices } from './devotee-notices.ts';
import { devoteePhone } from './devotee-notices.ts';
import { istDay } from './settlement.ts';
import { upiAmountCheck } from './upi-collect.ts';

const MIN = 60_000;
export const festivalExtensionsVersion = 'festival-extensions-b9-v1';

// ---- Simulated outside systems (development and tests only; production has none, so the related actions are refused or recorded as failed). ----
export type PublicAddress = { simulated: true; play(a: { institution: string; zone: string; announcement: string; priority: string; texts: Record<string, string>; repeats: number }): Promise<{ ref: string }> };
export function publicAddressSimulator() {
  const script: ('ok' | 'fail')[] = [];
  const played: { zone: string; announcement: string; priority: string; ref: string; languages: string }[] = [];
  let seq = 0;
  return { simulated: true as const, played,
    // Scripted outcomes for the next plays (then every play succeeds).
    script(...steps: ('ok' | 'fail')[]) { script.push(...steps); },
    async play(a: { institution: string; zone: string; announcement: string; priority: string; texts: Record<string, string>; repeats: number }) {
      if (script.shift() === 'fail') throw new Error('simulated_speaker_offline');
      const ref = `SIM-PA-${a.zone}-${String(++seq).padStart(5, '0')}`;
      played.push({ zone: a.zone, announcement: a.announcement, priority: a.priority, ref, languages: Object.keys(a.texts).sort().join(',') });
      return { ref };
    } };
}
export type AgencyChannel = { simulated: true; send(r: { institution: string; agency: string; referral: string; incident: string; category: string; zone?: string; ageBand: string; summary: string }): Promise<{ ref: string; acknowledged?: boolean }> };
export function agencyReferralSimulator() {
  const script: ('ok' | 'ack' | 'fail')[] = [];
  const sent: { agency: string; referral: string; incident: string; ref: string; category: string; ageBand: string; summary: string }[] = [];
  let seq = 0;
  return { simulated: true as const, sent,
    // 'ack': the agency acknowledges at once; 'ok': sent, acknowledged later; 'fail': the channel is down.
    script(...steps: ('ok' | 'ack' | 'fail')[]) { script.push(...steps); },
    async send(r: { institution: string; agency: string; referral: string; incident: string; category: string; zone?: string; ageBand: string; summary: string }) {
      const step = script.shift() ?? 'ok';
      if (step === 'fail') throw new Error('simulated_agency_unreachable');
      const ref = `SIM-${r.agency.toUpperCase()}-${String(++seq).padStart(5, '0')}`;
      sent.push({ agency: r.agency, referral: r.referral, incident: r.incident, ref, category: r.category, ageBand: r.ageBand, summary: r.summary });
      return { ref, acknowledged: step === 'ack' };
    } };
}

// Demo chart for festival counter sales (FX-1 decides the real one): cash or UPI clearing against counter income by kind; voids reverse; a close
// difference is cash over or short. Nothing is exported or posted to a live ledger.
export const festivalAccounts = {
  cash: { code: '1105-DEMO', name: 'Cash on hand (demo default)' },
  upi: { code: '1110-DEMO', name: 'Bank, UPI and card in clearing (demo default)' },
  ticket: { code: '4110-DEMO', name: 'Festival counter tickets (demo default)' },
  prasada: { code: '4210-DEMO', name: 'Festival counter prasada (demo default)' },
  donation: { code: '4310-DEMO', name: 'Festival counter donations (demo default)' },
  over: { code: '4990-DEMO', name: 'Cash over at counters (demo default)' },
  short: { code: '5990-DEMO', name: 'Cash short at counters (demo default)' },
} as const;
export const festivalAccountsMapVersion = 'festival-counters-demo-default';
type Account = keyof typeof festivalAccounts;
async function post(tx: HospitalityTx, src: { institution: string; jurisdiction?: string; id: string; number: string; synthetic?: boolean }, sourceKey: string, kind: string, dr: Account, cr: Account,
  amountMinor: number, by: string, at: Date, refs: Record<string, string>) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new Error('festival_ledger_invalid_amount');
  const e: HospitalityJournalEntry = { id: randomUUID(), institution: src.institution, ...(src.jurisdiction ? { jurisdiction: src.jurisdiction } : {}), sourceKey, kind, module: 'festivals',
    businessDay: istDay(at), postedAt: at.toISOString(), postedBy: by, totalMinor: amountMinor, memo: kind.replaceAll('_', ' ') + ' ' + src.number, mapVersion: festivalAccountsMapVersion,
    lines: [{ account: festivalAccounts[dr].code, name: festivalAccounts[dr].name, debitMinor: amountMinor, creditMinor: 0 }, { account: festivalAccounts[cr].code, name: festivalAccounts[cr].name, debitMinor: 0, creditMinor: amountMinor }],
    refs: { source: src.id, number: src.number, ...refs }, ...(src.synthetic ? { synthetic: true } : {}) };
  if (await tx.insert('festivalJournal', e) === 'duplicate') throw new Retry();
  return e;
}

export const hashToken = (token: string) => createHash('sha256').update('festival-feed|' + token).digest('hex');
const sessionKeyOf = (festivalId: string, counter: string, openedAt: string) => festivalId + ':' + counter + ':' + openedAt;
const intIn = (v: unknown, min: number, max: number) => { const n = intOf(v); return n !== null && n >= min && n <= max ? n : null; };

export type ExtensionDeps = { notices?: DevoteeNotices; publicAddress?: PublicAddress; agency?: AgencyChannel; simulator?: boolean };

// Shared helpers for both parts (this file and src/festival-planning.ts).
export function makeExtensionContext(ctx: FestivalCtx, deps: ExtensionDeps) {
  const { store, core, gate, loadFestival, templeOf, production } = ctx;
  const { refuse, require, placeOf } = core;
  const extSettings = async (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'> & { approvalLine?: string }) => forLine(await festivalExtensionFamily.forTemple(store, t, production), t);
  // FE gate (Module 13) and the FV gate: production refuses until every FV rule has a departmental approved version.
  async function gates(op: Operation, temple: TempleRecord, place: Place) {
    const fe = await gate(op, temple, place);
    const fv = await extSettings(temple);
    if (production && !fv.productionReady) return refuse(op, 'festival_extension_rules_pending', 409, place, temple.id, { missing: fv.missing.join(',') });
    return { fe, fv, s: fe.settings, x: fv.settings as FestivalExtensionSettings };
  }
  async function festivalFor(op: Operation, id: unknown, permissions: string[], extra?: Record<string, unknown>) {
    const { doc, ref } = await loadFestival(id);
    await require(op, permissions, doc ? placeOf(doc) : null, ref, extra);
    const f = doc!, place = placeOf(f), temple = await templeOf(f.institution);
    return { f, place, temple, ...(await gates(op, temple, place)) };
  }
  // A person on a current, checked-in shift posted at the counter (FE-5 shifts; Identity & Access decides who may hold the shift).
  async function onCounterShift(f: Festival, counter: string, personId: string, at: Date) {
    const shifts = await store.find('festivalShifts', { festivalId: f.id }, 5000);
    const now = at.getTime();
    return shifts.some(sh => sh.status === 'open' && sh.post.kind === 'counter' && sh.post.ref === counter && Date.parse(sh.startsAt) <= now && now < Date.parse(sh.endsAt)
      && sh.assignees.some(a => a.personId === personId && a.checkedInAt && !a.checkedOutAt));
  }
  return { ...ctx, extSettings, gates, festivalFor, onCounterShift, deps, simulatorOn: !!deps.simulator && !production };
}
export type ExtensionCtx = ReturnType<typeof makeExtensionContext>;

export function makeFestivalExtensions(x: ExtensionCtx) {
  const { store, core, full, people, notify, fresh, save, facts, systemEvent, templeOf, gates, festivalFor, onCounterShift, deps, settingsOf, extSettings } = x;
  const { operation, event, refuse, require, guarded, placeOf, synthetic, can, activeIn, readAs } = core;
  const live = (f: Festival) => f.status === 'live';
  const runnable = (f: Festival) => f.status === 'live' || f.status === 'approved';
  const keyOf = (v: unknown) => typeof v === 'string' && keyPattern.test(v) ? v : null;

  // ---- PA delivery: each pending zone of an announcement is played through the adapter (outside any transaction), then recorded. ----
  async function playPending(id: string) {
    const a0 = await store.get('festivalAnnouncements', id);
    if (!a0 || (a0.status !== 'queued' && a0.status !== 'partial')) return a0;
    const temple = await templeOf(a0.institution), xs = (await extSettings(temple)).settings as FestivalExtensionSettings, now = core.clock();
    const results: { zone: string; ok: boolean; ref?: string; error?: string }[] = [];
    for (const p of a0.plays.filter(z => z.status === 'pending' && (!z.nextAttemptAt || Date.parse(z.nextAttemptAt) <= now.getTime()))) {
      if (!deps.publicAddress) { results.push({ zone: p.zone, ok: false, error: 'public_address_not_configured' }); continue; }
      try { const r = await deps.publicAddress.play({ institution: a0.institution, zone: p.zone, announcement: a0.number, priority: a0.priority, texts: a0.texts, repeats: a0.repeats }); results.push({ zone: p.zone, ok: true, ref: r.ref }); }
      catch (error) { results.push({ zone: p.zone, ok: false, error: String((error as Error).message ?? error).slice(0, 80) }); }
    }
    if (!results.length) return a0;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await store.transact(async tx => {
          const a = await tx.get('festivalAnnouncements', id);
          if (!a || (a.status !== 'queued' && a.status !== 'partial')) return a;
          const at = tx.now().toISOString();
          const plays: FestivalAnnouncementPlay[] = a.plays.map(p => {
            const r = results.find(z => z.zone === p.zone);
            if (!r || p.status !== 'pending') return p;
            const attempts = p.attempts + 1;
            if (r.ok) return { zone: p.zone, attempts, status: 'played' as const, ref: r.ref!, playedAt: at };
            const giveUp = attempts >= xs.paMaxAttempts || r.error === 'public_address_not_configured';
            return { zone: p.zone, attempts, status: giveUp ? 'failed' as const : 'pending' as const, lastError: r.error!, ...(giveUp ? {} : { nextAttemptAt: new Date(Date.parse(at) + xs.paRetrySeconds * 1000 * attempts).toISOString() }) };
          });
          const status: FestivalAnnouncement['status'] = plays.every(p => p.status === 'played') ? 'played' : plays.every(p => p.status === 'failed') ? 'failed'
            : plays.some(p => p.status === 'pending') ? (plays.some(p => p.status !== 'pending') ? 'partial' : 'queued') : 'partial';
          if (!await tx.update('festivalAnnouncements', id, { version: a.version }, { plays, status, version: a.version + 1, history: [...a.history, entry(systemActor, at, 'played', { played: plays.filter(p => p.status === 'played').length, failed: plays.filter(p => p.status === 'failed').length })] })) throw new Retry();
          for (const r of results) await tx.append(systemEvent('festival.pa.play', a.institution, a.jurisdiction, a.id, tx.now(), { announcement: a.id, announcementNumber: a.number, zone: r.zone, outcome: r.ok ? 'played' : 'failed', ...(r.ref ? { ref: r.ref } : {}), ...(r.error ? { error: r.error } : {}) }));
          return { ...a, plays, status, version: a.version + 1 };
        });
      } catch (error) { if (!(error instanceof Retry)) throw error; }
    }
    return store.get('festivalAnnouncements', id);
  }

  // Expected takings of one counter session: completed and void-requested sales count; voided ones do not.
  async function sessionTotals(sessionKey: string) {
    const sales = await store.find('festivalSales', { sessionKey }, 20000);
    const counted = sales.filter(s => s.status !== 'voided');
    return { cashMinor: counted.filter(s => s.mode === 'cash').reduce((n, s) => n + s.totalMinor, 0), upiMinor: counted.filter(s => s.mode === 'upi-sim').reduce((n, s) => n + s.totalMinor, 0),
      sales: counted.length, voids: sales.length - counted.length, pendingVoids: sales.filter(s => s.status === 'void-requested').length };
  }
  // The counter's session (open, or the one named by its open time) on the festival's current record.
  function sessionOf(f: Festival, counter: string, openedAt?: string, allowClosed = false) {
    const c = f.counters.find(x => x.code === counter);
    if (!c) return null;
    const sess = openedAt ? c.sessions.find(s => s.openedAt === openedAt) : c.sessions.find(s => !s.closedAt) ?? (allowClosed ? c.sessions.at(-1) : undefined);
    return sess ? { counter: c, session: sess, key: sessionKeyOf(f.id, c.code, sess.openedAt) } : null;
  }

  return {
    // =========================================================================================================================================
    // FV-1 Devotee consent at a temple counter (help desk) and broadcasts of a published notice revision.
    async recordConsent(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.devotee.consent');
      const { doc, ref } = await x.loadFestival(body.festival);
      const place = doc ? placeOf(doc) : null;
      const counter = typeof body.counter === 'string' ? body.counter : '';
      const atDesk = !!doc && !!place && (can(op, P.staff, place) || can(op, P.report, place)) && doc.counters.some(c => c.code === counter && c.kind === 'help-desk') && await onCounterShift(doc, counter, op.actor.personId, op.at);
      if (!atDesk) await require(op, [P.control], place, ref);
      const f = doc!, temple = await templeOf(f.institution);
      await gates(op, temple, place!);
      const phone = devoteePhone(body.phone);
      const invalid = !runnable(f) ? 'festival_not_running' : !phone ? 'invalid_phone' : body.consent !== true && body.consent !== 'true' && body.consent !== 'yes' ? 'consent_required' : !deps.notices ? 'devotee_sms_not_configured' : null;
      if (invalid) return refuse(op, invalid, invalid === 'festival_not_running' || invalid === 'devotee_sms_not_configured' ? 409 : 400, place!, f.id, { field: invalid });
      return guarded(op, place!, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const key = await deps.notices!.recordConsent(tx, { institution: f.institution, jurisdiction: f.jurisdiction, phone: phone!, purposes: ['festival-updates'], by: op.actor.personId, at: tx.now().toISOString(),
          source: 'festival-counter:' + (atDesk ? counter : 'control-room'), ...synthetic(op) });
        const c = await tx.get('noticeConsents', key);
        await tx.append(event(op, 'allowed', place!, f.id, { ...facts(f), contact: c?.phoneMasked ?? 'masked', purpose: 'festival-updates', ...(atDesk ? { counter } : {}) }));
        return { consent: { contact: c?.phoneMasked ?? '', purposes: c?.purposes ?? [], status: c?.status ?? 'granted' } };
      });
    },
    async broadcast(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.notice.broadcast');
      const n0 = typeof body.notice === 'string' && uuidPattern.test(body.notice) ? await store.get('festivalNotices', body.notice) : null;
      await require(op, [P.control], n0 ? placeOf(n0) : null, typeof body.notice === 'string' ? body.notice.slice(0, 64) : undefined);
      const { f, place, temple, x: xs, s } = await festivalFor(op, n0!.festivalId, [P.control]);
      const requestKey = keyOf(body.requestKey), today = istDay(op.at);
      const invalid = !requestKey ? 'request_key_required' : !xs.devoteeBroadcasts ? 'devotee_broadcasts_off' : !deps.notices ? 'devotee_sms_not_configured' : !runnable(f) ? 'festival_not_running'
        : n0!.status !== 'published' || !n0!.current ? 'notice_not_current' : null;
      if (invalid) return refuse(op, invalid, invalid === 'request_key_required' ? 400 : 409, place, n0!.id, { field: invalid });
      if (xs.broadcastIndependent && n0!.draftedBy === op.actor.personId) return refuse(op, 'broadcaster_not_independent', 403, place, n0!.id);
      return guarded(op, place, n0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const [seen] = await tx.find('festivalBroadcasts', { institution: f.institution, requestKey });
        if (seen) {
          if (seen.by !== op.actor.personId || seen.noticeId !== n0!.id) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, seen.id, { broadcast: seen.id, broadcastNumber: seen.number, replayed: true }));
          return { broadcast: seen, replayed: true };
        }
        const [already] = await tx.find('festivalBroadcasts', { noticeId: n0!.id });
        if (already) throw new Refusal('notice_already_broadcast', 409, { broadcastNumber: already.number });
        const sentToday = (await tx.find('festivalBroadcasts', { festivalId: f.id, day: today })).length;
        if (sentToday >= xs.maxBroadcastsPerDay) throw new Refusal('broadcast_limit_reached', 409, { limit: xs.maxBroadcastsPerDay });
        const n = await tx.get('festivalNotices', n0!.id);
        if (!n || n.status !== 'published' || !n.current) throw new Refusal('notice_not_current', 409);
        const consents = (await tx.find('noticeConsents', { institution: f.institution, status: 'granted' })).filter(c => c.purposes.includes('festival-updates'));
        const at = op.at.toISOString(), counter = await tx.nextNumber(f.institution, 'FESTIVAL-FBC');
        const bNumber = `${temple.registryCode ?? f.institution}/FBC/${String(counter).padStart(6, '0')}`;
        const textOf = n.texts.kn && n.texts.en ? `${n.texts.kn.title}. ${n.texts.en.title}: ${n.texts.en.body}` : Object.values(n.texts).map(t => `${t.title}: ${t.body}`).join(' ');
        let queued = 0, suppressed = 0, duplicates = 0;
        for (const c of consents) {
          const r = await deps.notices!.queue(tx, { consentKey: c.key, purpose: 'festival-updates', module: 'festival', kind: 'festival_notice', tag: n.id, title: `${f.name}: ${n.texts.en?.title ?? n.topic}`,
            body: textOf.slice(0, 300), subject: { id: n.id, number: n.number }, maxAttempts: s.maxAttempts, backoffSeconds: s.backoffSeconds, ...(f.synthetic || op.actor.synthetic ? { synthetic: true } : {}) });
          if (r === 'queued') queued++; else if (r === 'duplicate') duplicates++; else suppressed++;
        }
        const b: FestivalBroadcast = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, number: bNumber, seq: counter, requestKey: requestKey!, noticeId: n.id, noticeNumber: n.number,
          topic: n.topic, revision: n.revision, day: today, queued, suppressed, duplicates, by: op.actor.personId, role: op.actor.assignment!.role, at, ...synthetic(op) };
        if (await tx.insert('festivalBroadcasts', b) === 'duplicate') throw new Refusal('notice_already_broadcast', 409);
        await tx.append(event(op, 'allowed', place, b.id, { ...facts(f), broadcast: b.id, broadcastNumber: b.number, notice: n.id, noticeNumber: n.number, revision: n.revision, queued, suppressed, duplicates }));
        return { broadcast: b, replayed: false };
      });
    },

    // =========================================================================================================================================
    // FV-2 Public address: draft (emergency plays at once), approve or reject (routine), play through the adapter; retries in the sweep.
    async announce(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.pa.announce');
      const { f, place, x: xs } = await festivalFor(op, body.festival, [P.control]);
      const requestKey = keyOf(body.requestKey);
      const zones = [...new Set((Array.isArray(body.zones) ? body.zones : typeof body.zones === 'string' ? body.zones.split(',') : []).map(z => String(z).trim().toUpperCase()).filter(Boolean))];
      const priority = body.priority === 'emergency' || body.priority === 'routine' ? body.priority : null, repeats = intIn(body.repeats ?? 1, 1, xs.paMaxRepeats), reason = text(body.reason, 5, 250);
      const texts: Record<string, string> = {};
      for (const [lang] of paLanguageLabels) { const t = text(body['text_' + lang] ?? (body.texts as Record<string, unknown> | undefined)?.[lang], 5, 400); if (t) texts[lang] = t; }
      const missing = xs.paLanguages.filter(l => !texts[l]);
      const queueAction = typeof body.queueAction === 'string' && uuidPattern.test(body.queueAction) ? await store.get('festivalActions', body.queueAction) : null;
      const invalid = !requestKey ? 'request_key_required' : !live(f) ? 'festival_not_live' : !zones.length || zones.some(z => !f.zones.some(x => x.code === z)) ? 'invalid_zones' : !priority ? 'invalid_priority'
        : repeats === null ? 'invalid_repeats' : !reason ? 'reason_required' : missing.length ? 'language_missing' : body.queueAction && (!queueAction || queueAction.festivalId !== f.id) ? 'queue_action_not_found' : null;
      if (invalid) return refuse(op, invalid, invalid === 'festival_not_live' ? 409 : 400, place, f.id, { field: invalid, ...(missing.length ? { missing: missing.join(',') } : {}) });
      const print = fingerprint({ f: f.id, zones, priority, texts, repeats });
      const needsApproval = priority === 'routine' && xs.paRoutineApproval;
      const result = await guarded(op, place, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const [seen] = await tx.find('festivalAnnouncements', { institution: f.institution, requestKey });
        if (seen) {
          if (seen.draftedBy !== op.actor.personId || seen.fingerprint !== print) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, seen.id, { announcement: seen.id, announcementNumber: seen.number, replayed: true }));
          return { announcement: seen, replayed: true };
        }
        if (!live(await fresh(tx, f.id))) throw new Refusal('festival_not_live', 409);
        const at = op.at.toISOString(), seq = await tx.nextNumber(f.institution, 'FESTIVAL-FPA');
        const temple = await templeOf(f.institution);
        const a: FestivalAnnouncement = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, number: `${temple.registryCode ?? f.institution}/FPA/${String(seq).padStart(6, '0')}`, seq,
          requestKey: requestKey!, fingerprint: print, zones, priority: priority!, texts, repeats: repeats!, reason: reason!, ...(queueAction ? { queueActionId: queueAction.id } : {}),
          status: needsApproval ? 'awaiting-approval' : 'queued', plays: zones.map(zone => ({ zone, attempts: 0, status: 'pending' as const })),
          draftedBy: op.actor.personId, draftedRole: op.actor.assignment!.role, draftedAt: at, version: 1, history: [entry(op.actor.personId, at, 'drafted', { priority: priority!, zones: zones.length })], ...synthetic(op) };
        if (await tx.insert('festivalAnnouncements', a) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, a.id, { ...facts(f), announcement: a.id, announcementNumber: a.number, priority: priority!, zones: zones.join(','), repeats: repeats!, approvalRequired: needsApproval, reason: redactText(reason!) }));
        return { announcement: a, replayed: false };
      });
      if (!result.replayed && result.announcement.status === 'queued') return { ...result, announcement: (await playPending(result.announcement.id)) ?? result.announcement };
      return result;
    },
    async decideAnnouncement(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.pa.decide');
      const a0 = typeof body.announcement === 'string' && uuidPattern.test(body.announcement) ? await store.get('festivalAnnouncements', body.announcement) : null;
      await require(op, [P.control, P.configure, P.decide], a0 ? placeOf(a0) : null, typeof body.announcement === 'string' ? body.announcement.slice(0, 64) : undefined);
      const { f, place } = await festivalFor(op, a0!.festivalId, [P.control, P.configure, P.decide]);
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, note = text(body.note, 5, 250);
      if (a0!.draftedBy === op.actor.personId) return refuse(op, 'approver_not_independent', 403, place, a0!.id);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place, a0!.id);
      if (a0!.status !== 'awaiting-approval') return refuse(op, 'announcement_not_awaiting_approval', 409, place, a0!.id, { status: a0!.status });
      const r = await guarded(op, place, a0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        if (!live(await fresh(tx, f.id))) throw new Refusal('festival_not_live', 409);
        const a = await tx.get('festivalAnnouncements', a0!.id);
        if (!a || a.status !== 'awaiting-approval') throw new Refusal('announcement_not_awaiting_approval', 409, { status: a?.status ?? 'missing' });
        const at = op.at.toISOString();
        const approval = { by: op.actor.personId, role: op.actor.assignment!.role, at, outcome: outcome!, note: note! };
        const status = outcome === 'approved' ? 'queued' as const : 'rejected' as const;
        if (!await tx.update('festivalAnnouncements', a.id, { version: a.version }, { status, approval, version: a.version + 1, history: [...a.history, entry(op.actor.personId, at, outcome!)] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, a.id, { ...facts(f), announcement: a.id, announcementNumber: a.number, outcome: outcome!, draftedBy: a.draftedBy, note: redactText(note!) }));
        return { announcement: { ...a, status, approval, version: a.version + 1 } };
      });
      if (r.announcement.status === 'queued') return { announcement: (await playPending(r.announcement.id)) ?? r.announcement };
      return r;
    },

    // =========================================================================================================================================
    // FV-3 Counter sales: price list revisions (executive officer drafts, a different approver decides), sales, voids, session close.
    async draftPrices(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.prices.draft');
      const { f, place, x: xs } = await festivalFor(op, body.festival, [P.configure]);
      const requestKey = keyOf(body.requestKey);
      const raw = Array.isArray(body.items) ? body.items : typeof body.items === 'string' ? body.items.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => { const [code, name, counterKind, price] = l.split('|').map(p => p.trim()); return { code, name, counterKind, price }; }) : [];
      const items: FestivalPriceItem[] = [];
      let bad: string | null = null;
      for (const r of raw.slice(0, 101) as Record<string, unknown>[]) {
        const code = typeof r.code === 'string' && codePattern.test(r.code.trim().toUpperCase()) ? r.code.trim().toUpperCase() : null, name = text(r.name, 2, 80);
        const kind = typeof r.counterKind === 'string' && xs.saleCounterKinds.includes(r.counterKind) ? r.counterKind : null;
        const priceMinor = r.priceMinor !== undefined ? intIn(r.priceMinor, 1, xs.maxPriceMinor) : typeof r.price === 'string' && /^\d{1,7}(\.\d{1,2})?$/.test(r.price) ? Math.round(Number(r.price) * 100) : null;
        if (!code || !name || !kind || !priceMinor || priceMinor > xs.maxPriceMinor || items.some(i => i.code === code)) { bad = !code ? 'invalid_item_code' : !name ? 'invalid_item_name' : !kind ? 'counter_kind_not_allowed' : items.some(i => i.code === code) ? 'duplicate_item' : 'invalid_price'; break; }
        items.push({ code, name, counterKind: kind, priceMinor });
      }
      const invalid = !requestKey ? 'request_key_required' : f.status === 'closed' || f.status === 'cancelled' ? 'festival_finished' : bad ?? (!items.length || items.length > 100 ? 'items_required' : null);
      if (invalid) return refuse(op, invalid, invalid === 'festival_finished' ? 409 : 400, place, f.id, { field: invalid });
      return guarded(op, place, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const [seen] = await tx.find('festivalPriceLists', { institution: f.institution, requestKey });
        if (seen) {
          if (seen.draftedBy !== op.actor.personId || fingerprint(seen.items) !== fingerprint(items)) throw new Refusal('request_key_reused', 409);
          return { priceList: seen, replayed: true };
        }
        const all = await tx.find('festivalPriceLists', { festivalId: f.id });
        if (all.some(p => p.status === 'draft')) throw new Refusal('price_list_draft_open', 409);
        const at = op.at.toISOString(), seq = await tx.nextNumber(f.institution, 'FESTIVAL-FPL'), temple = await templeOf(f.institution);
        const pl: FestivalPriceList = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, number: `${temple.registryCode ?? f.institution}/FPL/${String(seq).padStart(6, '0')}`, seq,
          requestKey: requestKey!, revision: all.reduce((m, p) => Math.max(m, p.revision), 0) + 1, items, status: 'draft', openKey: f.id, draftedBy: op.actor.personId, draftedAt: at, version: 1,
          history: [entry(op.actor.personId, at, 'drafted', { items: items.length })], ...synthetic(op) };
        if (await tx.insert('festivalPriceLists', pl) === 'duplicate') throw new Refusal('price_list_draft_open', 409);
        await tx.append(event(op, 'allowed', place, pl.id, { ...facts(f), priceList: pl.id, priceListNumber: pl.number, revision: pl.revision, items: items.length, highestMinor: Math.max(...items.map(i => i.priceMinor)) }));
        return { priceList: pl, replayed: false };
      });
    },
    async decidePrices(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.prices.decide');
      const pl0 = typeof body.priceList === 'string' && uuidPattern.test(body.priceList) ? await store.get('festivalPriceLists', body.priceList) : null;
      const place = pl0 ? placeOf(pl0) : null, extra = { initiatorPersonId: pl0?.draftedBy, amountMinor: 0 };
      if (pl0 && pl0.draftedBy === op.actor.personId && can(op, P.approve, place!, { ...extra, initiatorPersonId: pl0.draftedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, pl0.id);
      await require(op, [P.approve], place, typeof body.priceList === 'string' ? body.priceList.slice(0, 64) : undefined, extra);
      const { f } = await festivalFor(op, pl0!.festivalId, [P.approve], extra);
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, note = text(body.note, 5, 250);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place!, pl0!.id);
      return guarded(op, place!, pl0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const pl = await tx.get('festivalPriceLists', pl0!.id);
        if (!pl || pl.status !== 'draft') throw new Refusal('price_list_not_draft', 409, { status: pl?.status ?? 'missing' });
        const at = op.at.toISOString(), decision = { by: op.actor.personId, role: op.actor.assignment!.role, at, outcome: outcome!, note: note! };
        const [prior] = (await tx.find('festivalPriceLists', { festivalId: f.id, status: 'approved' })).filter(p => p.currentKey);
        if (outcome === 'approved' && prior && !await tx.update('festivalPriceLists', prior.id, { version: prior.version }, { status: 'superseded', supersededBy: pl.id, version: prior.version + 1,
          history: [...prior.history, entry(op.actor.personId, at, 'superseded', { by: pl.number })] }, ['currentKey'])) throw new Retry();
        const set = outcome === 'approved' ? { status: 'approved' as const, currentKey: f.id } : { status: 'rejected' as const };
        if (!await tx.update('festivalPriceLists', pl.id, { version: pl.version }, { ...set, decision, version: pl.version + 1, history: [...pl.history, entry(op.actor.personId, at, outcome!)] }, ['openKey'])) throw new Retry();
        await tx.append(event(op, 'allowed', place!, pl.id, { ...facts(f), priceList: pl.id, priceListNumber: pl.number, revision: pl.revision, outcome: outcome!, draftedBy: pl.draftedBy, ...(prior && outcome === 'approved' ? { supersedes: prior.number } : {}) }));
        return { priceList: { ...pl, ...set, decision, version: pl.version + 1 } };
      });
    },
    async sell(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.counter.sale');
      const { doc, ref } = await x.loadFestival(body.festival);
      const place = doc ? placeOf(doc) : null, counter = typeof body.counter === 'string' ? body.counter : '';
      const cashier = !!doc && !!place && (can(op, P.staff, place) || can(op, P.report, place)) && await onCounterShift(doc, counter, op.actor.personId, op.at);
      if (!cashier) await require(op, [P.control], place, ref);
      const f = doc!, temple = await templeOf(f.institution), { x: xs } = await gates(op, temple, place!);
      const requestKey = keyOf(body.requestKey), mode = typeof body.mode === 'string' && xs.paymentModes.includes(body.mode) && paymentModeLabels.some(([k]) => k === body.mode) ? body.mode as FestivalSale['mode'] : null;
      const c = f.counters.find(z => z.code === counter), open = sessionOf(f, counter);
      const upiRef = typeof body.reference === 'string' && /^[A-Za-z0-9][A-Za-z0-9/._:-]{2,63}$/.test(body.reference.trim()) ? body.reference.trim() : null;
      const wanted = (Array.isArray(body.lines) ? body.lines : [{ code: body.item, quantity: body.quantity }]) as Record<string, unknown>[];
      const [current] = (await store.find('festivalPriceLists', { festivalId: f.id, status: 'approved' }, 50)).filter(p => p.currentKey);
      const lines = wanted.slice(0, 20).map(l => { const item = current?.items.find(i => i.code === String(l.code ?? '').toUpperCase()); const q = intIn(l.quantity, 1, xs.maxQuantity);
        return item && q ? { code: item.code, name: item.name, quantity: q, priceMinor: item.priceMinor, amountMinor: item.priceMinor * q, kind: item.counterKind } : null; });
      const invalid = !requestKey ? 'request_key_required' : !live(f) ? 'festival_not_live' : !c ? 'counter_not_found' : !xs.saleCounterKinds.includes(c.kind) ? 'counter_does_not_sell' : !open ? 'counter_not_open'
        : !current ? 'price_list_not_approved' : !mode ? 'invalid_payment_mode' : mode === 'upi' && !upiRef ? 'payment_reference_required' : !lines.length || lines.some(l => !l) ? 'invalid_item' : lines.some(l => l!.kind !== c.kind) ? 'item_not_for_counter' : null;
      if (invalid) return refuse(op, invalid, ['festival_not_live', 'counter_not_open', 'price_list_not_approved', 'counter_does_not_sell'].includes(invalid) ? 409 : invalid === 'counter_not_found' ? 404 : 400, place!, f.id, { field: invalid });
      const saleLines = lines.map(l => ({ code: l!.code, name: l!.name, quantity: l!.quantity, priceMinor: l!.priceMinor, amountMinor: l!.amountMinor }));
      const totalMinor = saleLines.reduce((n, l) => n + l.amountMinor, 0);
      const upiWrong = upiAmountCheck(body, totalMinor);
      if (upiWrong) return refuse(op, upiWrong, 409, place!, f.id);
      const print = fingerprint({ f: f.id, counter, lines: saleLines, mode });
      return guarded(op, place!, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const [seen] = await tx.find('festivalSales', { institution: f.institution, requestKey });
        if (seen) {
          if (seen.by !== op.actor.personId || seen.fingerprint !== print) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place!, seen.id, { sale: seen.id, receiptNumber: seen.number, replayed: true }));
          return { sale: seen, replayed: true };
        }
        const cur = await fresh(tx, f.id);
        const sess = sessionOf(cur, counter);
        if (!live(cur) || !sess) throw new Refusal('counter_not_open', 409);
        if (await tx.get('festivalCounterCloses', sess.key) || (await tx.find('festivalCounterCloses', { sessionKey: sess.key })).length) throw new Refusal('counter_session_closed', 409);
        const pl = await tx.get('festivalPriceLists', current!.id);
        if (!pl || pl.status !== 'approved' || !pl.currentKey) throw new Refusal('price_list_changed_meanwhile', 409);
        const at = op.at.toISOString(), seq = await tx.nextNumber(f.institution, 'FESTIVAL-FRC');
        const sale: FestivalSale = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, number: `${temple.registryCode ?? f.institution}/FRC/${String(seq).padStart(7, '0')}`, seq,
          requestKey: requestKey!, fingerprint: print, counter, counterKind: c!.kind, sessionKey: sess.key, day: istDay(op.at), priceListId: pl.id, priceRevision: pl.revision, lines: saleLines, totalMinor, mode: mode!,
          ...(mode === 'upi-sim' ? { paymentRef: 'SIMUPI-' + randomBytes(5).toString('hex').toUpperCase() } : mode === 'upi' ? { paymentRef: upiRef! } : {}), by: op.actor.personId, role: op.actor.assignment!.role, at, status: 'completed', version: 1,
          history: [entry(op.actor.personId, at, 'sold', { totalMinor })], ...synthetic(op) };
        if (await tx.insert('festivalSales', sale) === 'duplicate') throw new Retry();
        const j = await post(tx, sale, 'festival-sale|' + sale.id, 'festival_counter_sale', mode === 'cash' ? 'cash' : 'upi', c!.kind as Account, totalMinor, op.actor.personId, op.at, { counter, mode: mode! });
        await tx.append(event(op, 'allowed', place!, sale.id, { ...facts(f), sale: sale.id, receiptNumber: sale.number, counter, mode: mode!, totalMinor, lines: saleLines.length, priceRevision: pl.revision, journal: j.id, ...(cashier ? { onShift: true } : {}) }));
        return { sale, journal: j, replayed: false };
      });
    },
    async requestVoid(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.counter.void.request');
      const s0 = typeof body.sale === 'string' && uuidPattern.test(body.sale) ? await store.get('festivalSales', body.sale) : null;
      const place = s0 ? placeOf(s0) : null;
      if (!(s0 && s0.by === op.actor.personId && place && (can(op, P.staff, place) || can(op, P.report, place)))) await require(op, [P.control], place, typeof body.sale === 'string' ? body.sale.slice(0, 64) : undefined);
      const f = (await store.get('festivals', s0!.festivalId))!, { x: xs } = await gates(op, await templeOf(f.institution), place!);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place!, s0!.id);
      if (s0!.status !== 'completed') return refuse(op, 'sale_not_voidable', 409, place!, s0!.id, { status: s0!.status });
      if (op.at.getTime() > Date.parse(s0!.at) + xs.voidWindowMinutes * MIN) return refuse(op, 'void_window_passed', 409, place!, s0!.id, { minutes: xs.voidWindowMinutes });
      return guarded(op, place!, s0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const s = await tx.get('festivalSales', s0!.id);
        if (!s || s.status !== 'completed') throw new Refusal('sale_not_voidable', 409);
        if ((await tx.find('festivalCounterCloses', { sessionKey: s.sessionKey })).length) throw new Refusal('counter_session_closed', 409);
        const at = op.at.toISOString(), v = { requestedBy: op.actor.personId, requestedAt: at, reason: reason! };
        if (!await tx.update('festivalSales', s.id, { version: s.version }, { status: 'void-requested', void: v, version: s.version + 1, history: [...s.history, entry(op.actor.personId, at, 'void requested')] })) throw new Retry();
        await tx.append(event(op, 'allowed', place!, s.id, { ...facts(f), sale: s.id, receiptNumber: s.number, totalMinor: s.totalMinor, reason: redactText(reason!) }));
        return { sale: { ...s, status: 'void-requested' as const, void: v, version: s.version + 1 } };
      });
    },
    async decideVoid(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.counter.void.decide');
      const s0 = typeof body.sale === 'string' && uuidPattern.test(body.sale) ? await store.get('festivalSales', body.sale) : null;
      await require(op, [P.control, P.decide], s0 ? placeOf(s0) : null, typeof body.sale === 'string' ? body.sale.slice(0, 64) : undefined);
      const place = placeOf(s0!), f = (await store.get('festivals', s0!.festivalId))!, { x: xs } = await gates(op, await templeOf(f.institution), place);
      const approve = body.decision === 'approve' ? true : body.decision === 'reject' ? false : null;
      if (approve === null) return refuse(op, 'invalid_decision', 400, place, s0!.id);
      if (s0!.status !== 'void-requested') return refuse(op, 'void_not_requested', 409, place, s0!.id, { status: s0!.status });
      if (xs.voidIndependent && (s0!.by === op.actor.personId || s0!.void?.requestedBy === op.actor.personId)) return refuse(op, 'void_approver_not_independent', 403, place, s0!.id);
      return guarded(op, place, s0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals', ['suspended']);
        const s = await tx.get('festivalSales', s0!.id);
        if (!s || s.status !== 'void-requested') throw new Refusal('void_not_requested', 409);
        if ((await tx.find('festivalCounterCloses', { sessionKey: s.sessionKey })).length) throw new Refusal('counter_session_closed', 409);
        const at = op.at.toISOString();
        const v = { ...s.void!, ...(approve ? { approvedBy: op.actor.personId, approvedAt: at } : { rejectedBy: op.actor.personId, rejectedAt: at }) };
        const status = approve ? 'voided' as const : 'completed' as const;
        if (!await tx.update('festivalSales', s.id, { version: s.version }, { status, void: v, version: s.version + 1, history: [...s.history, entry(op.actor.personId, at, approve ? 'voided' : 'void rejected')] })) throw new Retry();
        const j = approve ? await post(tx, s, 'festival-void|' + s.id, 'festival_counter_void', s.counterKind as Account, s.mode === 'cash' ? 'cash' : 'upi', s.totalMinor, op.actor.personId, op.at, { counter: s.counter, receipt: s.number }) : null;
        await tx.append(event(op, 'allowed', place, s.id, { ...facts(f), sale: s.id, receiptNumber: s.number, outcome: approve ? 'voided' : 'rejected', seller: s.by, requestedBy: s.void!.requestedBy, ...(j ? { journal: j.id } : {}) }));
        return { sale: { ...s, status, void: v, version: s.version + 1 }, journal: j };
      });
    },
    // Close a counter session's takings: the cashier (or control room) declares the cash; a difference above the tolerance waits for the control room.
    async declareClose(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.counter.close.declare');
      const { doc, ref } = await x.loadFestival(body.festival);
      const place = doc ? placeOf(doc) : null, counter = typeof body.counter === 'string' ? body.counter : '';
      const openedAt = typeof body.openedAt === 'string' ? body.openedAt : undefined;
      const sess0 = doc ? sessionOf(doc, counter, openedAt, true) : null;
      const cashierOk = !!doc && !!sess0 && !!place && (can(op, P.staff, place) || can(op, P.report, place)) && (await store.find('festivalSales', { sessionKey: sess0.key }, 20000)).some(s => s.by === op.actor.personId);
      if (!cashierOk) await require(op, [P.control], place, ref);
      const f = doc!, temple = await templeOf(f.institution), { x: xs } = await gates(op, temple, place!);
      const requestKey = keyOf(body.requestKey), declared = body.declaredCashMinor !== undefined ? intIn(body.declaredCashMinor, 0, 1_000_000_000)
        : typeof body.declaredCash === 'string' && /^\d{1,9}(\.\d{1,2})?$/.test(body.declaredCash.trim()) ? Math.round(Number(body.declaredCash.trim()) * 100) : null;
      const invalid = !requestKey ? 'request_key_required' : !sess0 ? 'counter_session_not_found' : declared === null ? 'invalid_amount' : null;
      if (invalid) return refuse(op, invalid, invalid === 'counter_session_not_found' ? 404 : 400, place!, f.id, { field: invalid });
      const totals = await sessionTotals(sess0!.key);
      if (totals.pendingVoids) return refuse(op, 'void_decision_pending', 409, place!, f.id, { pending: totals.pendingVoids });
      return guarded(op, place!, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals', ['suspended']);
        const [seen] = await tx.find('festivalCounterCloses', { institution: f.institution, requestKey });
        if (seen) {
          if (seen.declaredBy !== op.actor.personId || seen.sessionKey !== sess0!.key || seen.declaredCashMinor !== declared) throw new Refusal('request_key_reused', 409);
          return { close: seen, replayed: true };
        }
        if ((await tx.find('festivalCounterCloses', { sessionKey: sess0!.key })).length) throw new Refusal('counter_session_already_declared', 409);
        // The session is closed on the festival record first when still open (FE-4 counter close by the control room), so no sale can follow.
        const cur = await fresh(tx, f.id);
        const s1 = sessionOf(cur, counter, sess0!.session.openedAt);
        if (!s1) throw new Refusal('counter_session_not_found', 404);
        const at = op.at.toISOString();
        if (!s1.session.closedAt) {
          if (!can(op, P.control, place!)) throw new Refusal('counter_still_open', 409);
          await save(tx, cur, { counters: cur.counters.map(c => c.code === counter ? { ...c, sessions: c.sessions.map(s => s.openedAt === s1.session.openedAt ? { ...s, closedAt: at, closedBy: op.actor.personId } : s) } : c) }, 'counter closed', op.actor.personId, at, { counter });
        }
        const t = await sessionTotals(sess0!.key);
        const variance = declared! - t.cashMinor, seq = await tx.nextNumber(f.institution, 'FESTIVAL-FCC');
        const close: FestivalCounterClose = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, number: `${temple.registryCode ?? f.institution}/FCC/${String(seq).padStart(6, '0')}`, seq,
          requestKey: requestKey!, counter, sessionKey: sess0!.key, day: s1.session.day, expected: { cashMinor: t.cashMinor, upiMinor: t.upiMinor, sales: t.sales, voids: t.voids }, declaredCashMinor: declared!,
          varianceMinor: variance, status: Math.abs(variance) <= xs.varianceToleranceMinor ? 'balanced' : 'variance-pending', declaredBy: op.actor.personId, declaredAt: at, version: 1,
          history: [entry(op.actor.personId, at, 'declared', { varianceMinor: variance })], ...synthetic(op) };
        if (await tx.insert('festivalCounterCloses', close) === 'duplicate') throw new Refusal('counter_session_already_declared', 409);
        await tx.append(event(op, 'allowed', place!, close.id, { ...facts(f), close: close.id, closeNumber: close.number, counter, day: close.day, expectedCashMinor: t.cashMinor, upiMinor: t.upiMinor, declaredCashMinor: declared!, varianceMinor: variance, status: close.status }));
        return { close, replayed: false };
      });
    },
    async acceptVariance(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.counter.close.accept');
      const c0 = typeof body.close === 'string' && uuidPattern.test(body.close) ? await store.get('festivalCounterCloses', body.close) : null;
      await require(op, [P.control], c0 ? placeOf(c0) : null, typeof body.close === 'string' ? body.close.slice(0, 64) : undefined);
      const place = placeOf(c0!), f = (await store.get('festivals', c0!.festivalId))!;
      await gates(op, await templeOf(f.institution), place);
      const note = text(body.note, 5, 250);
      if (!note) return refuse(op, 'reason_required', 400, place, c0!.id);
      if (c0!.declaredBy === op.actor.personId) return refuse(op, 'acceptor_not_independent', 403, place, c0!.id);
      if (c0!.status !== 'variance-pending') return refuse(op, 'close_not_pending', 409, place, c0!.id, { status: c0!.status });
      return guarded(op, place, c0!.id, async tx => {
        const c = await tx.get('festivalCounterCloses', c0!.id);
        if (!c || c.status !== 'variance-pending') throw new Refusal('close_not_pending', 409);
        const at = op.at.toISOString(), acceptance = { by: op.actor.personId, at, note: note! };
        if (!await tx.update('festivalCounterCloses', c.id, { version: c.version }, { status: 'variance-accepted', acceptance, version: c.version + 1, history: [...c.history, entry(op.actor.personId, at, 'variance accepted')] })) throw new Retry();
        const j = c.varianceMinor > 0 ? await post(tx, c, 'festival-close|' + c.id, 'festival_cash_over', 'cash', 'over', c.varianceMinor, op.actor.personId, op.at, { counter: c.counter })
          : await post(tx, c, 'festival-close|' + c.id, 'festival_cash_short', 'short', 'cash', -c.varianceMinor, op.actor.personId, op.at, { counter: c.counter });
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(f), close: c.id, closeNumber: c.number, varianceMinor: c.varianceMinor, declaredBy: c.declaredBy, journal: j.id, note: redactText(note!) }));
        return { close: { ...c, status: 'variance-accepted' as const, acceptance, version: c.version + 1 }, journal: j };
      });
    },

    // =========================================================================================================================================
    // FV-4 Attendance feeds: register (key shown once), revoke, ingest readings (no session: the feed key authenticates).
    async registerFeed(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.feed.register');
      const { f, place } = await festivalFor(op, body.festival, [P.control]);
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null, zone = f.zones.find(z => z.code === body.zone);
      const invalid = !code ? 'invalid_feed_code' : !zone ? 'zone_not_found' : !(f.status === 'approved' || f.status === 'live') ? 'festival_not_running' : null;
      if (invalid) return refuse(op, invalid, invalid === 'festival_not_running' ? 409 : 400, place, f.id, { field: invalid });
      const token = 'fvf_' + randomBytes(24).toString('base64url');
      return guarded(op, place, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const at = op.at.toISOString();
        const feed: FestivalFeed = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, code: code!, zone: zone!.code, tokenHash: hashToken(token), status: 'active', lastSeq: 0,
          entries: 0, exits: 0, occupancy: 0, readings: 0, gaps: 0, refused: 0, registeredBy: op.actor.personId, registeredAt: at, version: 1, history: [entry(op.actor.personId, at, 'registered', { zone: zone!.code })], ...synthetic(op) };
        if (await tx.insert('festivalFeeds', feed) === 'duplicate') throw new Refusal('feed_exists', 409, { code: code! });
        await tx.append(event(op, 'allowed', place, feed.id, { ...facts(f), feed: feed.id, code: code!, zone: zone!.code }));
        // The key is returned once and never stored or logged in clear.
        return { feed, token };
      });
    },
    async revokeFeed(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.feed.revoke');
      const fd0 = typeof body.feed === 'string' && uuidPattern.test(body.feed) ? await store.get('festivalFeeds', body.feed) : null;
      await require(op, [P.control], fd0 ? placeOf(fd0) : null, typeof body.feed === 'string' ? body.feed.slice(0, 64) : undefined);
      const place = placeOf(fd0!), f = (await store.get('festivals', fd0!.festivalId))!;
      await gates(op, await templeOf(f.institution), place);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, fd0!.id);
      return guarded(op, place, fd0!.id, async tx => {
        const fd = await tx.get('festivalFeeds', fd0!.id);
        if (!fd || fd.status !== 'active') throw new Refusal('feed_not_active', 409);
        const at = op.at.toISOString(), revoked = { by: op.actor.personId, at, reason: reason! };
        if (!await tx.update('festivalFeeds', fd.id, { version: fd.version }, { status: 'revoked', revoked, version: fd.version + 1, history: [...fd.history, entry(op.actor.personId, at, 'revoked')] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, fd.id, { ...facts(f), feed: fd.id, code: fd.code, reason: redactText(reason!) }));
        return { feed: { ...fd, status: 'revoked' as const, revoked, version: fd.version + 1 } };
      });
    },
    // Public device endpoint. Returns an HTTP status and body; never says whether a key exists beyond "not accepted".
    async ingest(token: string | null, body: Record<string, unknown>) {
      const feed0 = token && /^fvf_[A-Za-z0-9_-]{32}$/.test(token) ? (await store.find('festivalFeeds', { tokenHash: hashToken(token) }, 1))[0] ?? null : null;
      const at = core.clock();
      if (!feed0 || feed0.status !== 'active') {
        await store.record(systemEvent('festival.feed.ingest', feed0?.institution ?? 'unknown', feed0?.jurisdiction, feed0?.id ?? 'feed', at, { outcome: 'refused', reason: feed0 ? 'feed_revoked' : 'feed_key_not_accepted' }));
        return { status: 401, body: { error: 'feed_key_not_accepted' } };
      }
      const f = await store.get('festivals', feed0.festivalId), temple = await templeOf(feed0.institution);
      const fe = await settingsOf(temple), fv = await extSettings(temple), xs = fv.settings as FestivalExtensionSettings, s = fe.settings;
      const refusal = async (reason: string, status: number, detail: Record<string, string | number> = {}) => {
        await store.transact(async tx => {
          const cur = await tx.get('festivalFeeds', feed0.id);
          if (cur) await tx.update('festivalFeeds', cur.id, { version: cur.version }, { refused: cur.refused + 1, version: cur.version + 1 });
          await tx.append({ ...systemEvent('festival.feed.ingest', feed0.institution, feed0.jurisdiction, feed0.id, at, { feed: feed0.id, code: feed0.code, outcome: 'refused', reason, ...detail }), outcome: 'denied' } as never);
        });
        return { status, body: { error: reason, ...detail } };
      };
      if (x.production && (!fe.productionReady || !fv.productionReady)) return refusal('festival_extension_rules_pending', 409);
      if (!f || f.status !== 'live') return refusal('festival_not_live', 409);
      const zone = f.zones.find(z => z.code === feed0.zone);
      if (!zone) return refusal('zone_not_found', 409);
      const list = Array.isArray(body.readings) ? body.readings as Record<string, unknown>[] : [];
      if (!list.length || list.length > xs.feedMaxBatch) return refusal('invalid_batch', 400, { limit: xs.feedMaxBatch });
      const parsed = list.map(r => ({ seq: intIn(r.seq, 1, 1_000_000_000), at: typeof r.at === 'string' && !Number.isNaN(Date.parse(r.at)) ? new Date(r.at) : null, entries: intIn(r.entries, 0, 100_000), exits: intIn(r.exits, 0, 100_000) }));
      if (parsed.some(r => r.seq === null || !r.at || r.entries === null || r.exits === null)) return refusal('invalid_reading', 400);
      const now = at.getTime();
      const tooOld = parsed.filter(r => r.at!.getTime() < now - xs.feedMaxLagMinutes * MIN).length, ahead = parsed.filter(r => r.at!.getTime() > now + xs.feedFutureSkewMinutes * MIN).length;
      if (ahead) return refusal('reading_in_future', 400, { readings: ahead });
      const sorted = parsed.filter(r => r.at!.getTime() >= now - xs.feedMaxLagMinutes * MIN).sort((a, b) => a.seq! - b.seq!);
      let accepted = 0, duplicates = 0, gaps = 0, red = false;
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          ({ accepted, duplicates, gaps, red } = await store.transact(async tx => {
            const feed = await tx.get('festivalFeeds', feed0.id);
            if (!feed || feed.status !== 'active') throw new Refusal('feed_key_not_accepted', 401);
            await activeIn(tx, feed.institution, 'festivals');
            let { lastSeq, entries, exits, occupancy } = feed, acc = 0, dup = 0, gap = 0, wentRed = false, lastAt = feed.lastReadingAt;
            const previous = (await tx.find('festivalCounts', { festivalId: f.id, zone: zone.code })).sort((a, b) => b.at.localeCompare(a.at))[0];
            let prevLevel = previous?.level;
            for (const r of sorted) {
              const key = feed.id + ':' + r.seq;
              if (r.seq! <= lastSeq || await tx.get('festivalFeedReadings', key)) { dup++; continue; }
              const missing = r.seq! - lastSeq - 1;
              entries += r.entries!; exits += r.exits!; occupancy = Math.max(0, occupancy + r.entries! - r.exits!);
              const shown = Math.min(occupancy, zone.capacity * 3);
              const { percent, level } = levelOf(shown, zone.capacity, undefined, s);
              const iso = r.at!.toISOString();
              const count: FestivalCount = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, zone: zone.code, requestKey: 'feed-' + key.replace(':', '-'), at: iso, count: shown,
                level, percent, by: 'feed:' + feed.code, role: 'gate-counter-feed', ...(f.synthetic || feed.synthetic ? { synthetic: true } : {}) };
              if (await tx.insert('festivalCounts', count) === 'duplicate') { dup++; continue; }
              const reading: FestivalFeedReading = { key, institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, feedId: feed.id, zone: zone.code, seq: r.seq!, at: iso, entries: r.entries!, exits: r.exits!,
                occupancy, receivedAt: at.toISOString(), countId: count.id, ...(missing > 0 ? { gapBefore: missing } : {}), ...(feed.synthetic ? { synthetic: true } : {}) };
              if (await tx.insert('festivalFeedReadings', reading) === 'duplicate') throw new Retry();
              if (missing > 0) gap++;
              if (level === 'red' && prevLevel !== 'red') {
                wentRed = true;
                await notify(tx, s, f, 'zone_red', (await people(temple, at)).control, `${f.id}:${zone.code}:${count.id}`, { subject: f, title: `Zone ${zone.code} is red: ${f.name}`, body: `${zone.name}: ${shown} people by the gate counter feed (${percent}% of capacity).` });
              }
              prevLevel = level; lastSeq = r.seq!; lastAt = !lastAt || iso > lastAt ? iso : lastAt; acc++;
            }
            if (acc) {
              if (!await tx.update('festivalFeeds', feed.id, { version: feed.version }, { lastSeq, entries, exits, occupancy, readings: feed.readings + acc, gaps: feed.gaps + gap, ...(lastAt ? { lastReadingAt: lastAt } : {}), version: feed.version + 1 })) throw new Retry();
              await tx.append(systemEvent('festival.feed.ingest', feed.institution, feed.jurisdiction, feed.id, at, { ...facts(f), feed: feed.id, code: feed.code, zone: zone.code, outcome: 'accepted', accepted: acc, duplicates: dup, gaps: gap, occupancy, ...(tooOld ? { tooOld } : {}) }));
            }
            return { accepted: acc, duplicates: dup, gaps: gap, red: wentRed };
          }));
          break;
        } catch (error) {
          if (error instanceof Refusal) return refusal(error.message, 401);
          if (!(error instanceof Retry) || attempt === 4) { if (error instanceof Error && /module_not_active/.test(error.message)) return refusal('festivals_module_not_active', 409); throw error; }
        }
      }
      const feed = await store.get('festivalFeeds', feed0.id);
      return { status: 200, body: { accepted, duplicates, tooOld, gaps, red, lastSeq: feed?.lastSeq ?? 0, occupancy: feed?.occupancy ?? 0 } };
    },

    // =========================================================================================================================================
    // Reads: the extensions panel of one festival (readers of the whole festival; counters and cashiers see their own sales only).
    async overview(session: string, id: string) {
      const op = await operation(session, 'festival.extensions.read');
      const { doc, ref } = await x.loadFestival(id);
      const place = doc ? placeOf(doc) : null;
      const reader = !!place && full(op, place);
      if (!reader) await require(op, [P.read[0], P.read[1], P.read[2], P.staff, P.report], place, ref, readAs(op));
      const f = doc!, temple = await templeOf(f.institution);
      const fe = await settingsOf(temple), fv = await extSettings(temple), at = op.at;
      const [broadcasts, announcements, priceLists, sales, closes, feeds, notices, journal] = await Promise.all([store.find('festivalBroadcasts', { festivalId: f.id }, 500), store.find('festivalAnnouncements', { festivalId: f.id }, 2000),
        store.find('festivalPriceLists', { festivalId: f.id }, 200), store.find('festivalSales', { festivalId: f.id }, 50000), store.find('festivalCounterCloses', { festivalId: f.id }, 2000),
        store.find('festivalFeeds', { festivalId: f.id }, 200), store.find('festivalNotices', { festivalId: f.id, current: true }, 200), reader ? store.find('festivalJournal', { institution: f.institution }, 50000) : Promise.resolve([])]);
      const me = op.actor.personId;
      const consents = reader ? (await store.find('noticeConsents', { institution: f.institution, status: 'granted' }, 50000)).filter(c => c.purposes.includes('festival-updates')).length : 0;
      const sessions = f.counters.flatMap(c => c.sessions.map(s => ({ counter: c.code, kind: c.kind, name: c.name, day: s.day, openedAt: s.openedAt, closedAt: s.closedAt ?? null, key: sessionKeyOf(f.id, c.code, s.openedAt) })));
      const mySales = reader ? sales : sales.filter(s => s.by === me);
      await store.record(event(op, 'allowed', place!, f.id, { ...facts(f), mode: reader ? 'reader' : 'own', sales: mySales.length }));
      const ids = new Set(sales.map(s => s.id).concat(closes.map(c => c.id)));
      return { festival: f, temple: { id: temple.id, name: temple.name, code: temple.registryCode }, personId: me, mode: reader ? 'reader' as const : 'own' as const, today: istDay(at),
        settings: fv.settings as FestivalExtensionSettings, sources: fv.sources, productionReady: fv.productionReady, feSettings: fe.settings,
        broadcasts: reader ? broadcasts : [], consents, notices: notices.map(n => ({ id: n.id, number: n.number, topic: n.topic, revision: n.revision, draftedBy: n.draftedBy, broadcast: broadcasts.find(b => b.noticeId === n.id)?.number ?? null })),
        announcements: reader ? announcements.sort((a, b) => b.draftedAt.localeCompare(a.draftedAt)) : [],
        priceLists: priceLists.sort((a, b) => b.revision - a.revision), currentPrices: priceLists.find(p => p.currentKey) ?? null,
        sales: mySales.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 500), closes: reader ? closes : closes.filter(c => c.declaredBy === me),
        sessions: await Promise.all(sessions.map(async s => ({ ...s, totals: reader || mySales.some(x => x.sessionKey === s.key) ? await sessionTotals(s.key) : null, close: closes.find(c => c.sessionKey === s.key) ?? null }))),
        feeds: reader ? feeds.map(({ tokenHash: _t, ...fd }) => ({ ...fd, stale: !fd.lastReadingAt || at.getTime() - Date.parse(fd.lastReadingAt) > (fv.settings as FestivalExtensionSettings).feedStaleMinutes * MIN })) : [],
        journal: reader ? journal.filter(j => ids.has(j.refs.source)).sort((a, b) => a.postedAt.localeCompare(b.postedAt)) : [],
        can: { control: can(op, P.control, place!), decide: can(op, P.decide, place!), configure: can(op, P.configure, place!), approve: can(op, P.approve, place!, readAs(op)), sell: !reader || can(op, P.control, place!), simulator: x.simulatorOn },
        events: reader ? await x.lineageEvents(f.institution, new Set([f.id, ...broadcasts.map(b => b.id), ...announcements.map(a => a.id), ...priceLists.map(p => p.id), ...ids, ...feeds.map(d => d.id)])) : null };
    },
    // Retries of pending PA plays (FV-2).
    async sweep(limit = 200) {
      const due = (await store.find('festivalAnnouncements', { status: ['queued', 'partial'] }, limit)).filter(a => a.plays.some(p => p.status === 'pending' && (!p.nextAttemptAt || Date.parse(p.nextAttemptAt) <= core.clock().getTime())));
      let played = 0;
      for (const a of due) { const r = await playPending(a.id); if (r && r.status !== a.status) played++; }
      return { announcements: due.length, changed: played };
    },
    sessionTotals,
  };
}
export type FestivalExtensions = ReturnType<typeof makeFestivalExtensions>;

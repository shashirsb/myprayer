// Ritual operations (pre-GCP batch 8) on the module 11 calendar (src/rituals.ts):
//   M11-02 partial-day blackouts:  executive officer declares a window [from, to) on a day ──► scheduling and rescheduling skip/refuse it ──► lifted
//   M11-02 priest remuneration:    EO proposes a seva rate ──► finance approver decides ──► accountant prepares a monthly statement per priest from
//                                  fulfilled rituals (each ritual claimed once) ──► finance approver (not preparer, not priest) ──► accountant
//                                  releases ──► simulated payout (idempotent by statement, lease, backoff) ──► paid + one journal entry
//   M11-03 endowment sevas:        ritual lead links a funded endowment (module 5) to a seva and time ──► obligation days scheduled through the
//                                  normal calendar rules ──► fulfilment recorded on the endowment as its performance (once per day)
//   M11-03 seva materials:         EO keeps the materials per performance ──► storekeeper issues from a stores lot for a ritual ──► forecast
//                                  and over-standard flags
//   M11-03 promised vs performed:  scheduled rituals and endowment obligation days against fulfilled, cancelled, overdue and missed
// Rules are RX-1 … RX-5 (src/ritual-ops-policy.ts), proposed values only; in production every write is refused until the department decides
// them (`ritual_ops_rules_pending`). Every allowed and refused action writes an evidence event on the shared chain. Records of one temple only;
// another temple's record is refused like a missing one. Request keys make retries idempotent; version fences serialize racing writes.
import { createHash, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, Retry, addDays, hospitalityCore, istInstant, keyPattern, text, timePattern, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityJournalEntry, HospitalityStore, HospitalityTx, RitualDay, RitualOccurrence } from './hospitality-store.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion } from './roles.ts';
import type { Assignment } from './roles.ts';
import { personPattern, settingsFor as ritualSettingsFor } from './rituals-calendar.ts';
import type { RitualCatalogue, RitualWorkforce } from './rituals.ts';
import { ritualAccounts, ritualMapVersion, ritualOpsFamily, ritualOpsPermissions } from './ritual-ops-policy.ts';
import type { RitualOpsSettings } from './ritual-ops-policy.ts';
import type { RitualEndowmentLink, RitualMaterialIssue, RitualMaterialProfile, RitualRate, RitualStatement, RitualStatementLine, RitualWindow } from './ritual-ops-store.ts';
import { activeWindows, heldWindows, windowClash } from './ritual-windows.ts';
import type { PayoutSeam } from './sanitation-simulators.ts';
import { balancesOf, mainLocation } from './stores.ts';
import { istDay } from './settlement.ts';
import { blackoutCategoryLabels, cancelCategoryLabels } from './rituals-policy.ts';

type ScheduleResult = { series: { id: string; number: string }; occurrences: RitualOccurrence[]; replayed: boolean };
export type RitualOpsOptions = HospitalityOptions & {
  evidenceLog?: { all(): Promise<EvidenceEvent[]> }; catalogue?: RitualCatalogue; workforce?: RitualWorkforce; payout?: PayoutSeam;
  // The module 11 scheduler (endowment obligation days are scheduled through it, with every calendar rule applied).
  schedule?: (session: string, body: Record<string, unknown>) => Promise<ScheduleResult>;
};
const P = ritualOpsPermissions;
const systemActor = 'system:ritual-operations';
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const intOf = (v: unknown, min: number, max: number) => { const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,7}$/.test(v.trim()) ? Number(v.trim()) : NaN; return Number.isInteger(n) && n >= min && n <= max ? n : null; };
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthEnd = (month: string) => addDays(addDays(month + '-01', 31).slice(0, 7) + '-01', -1);
const dayKey = (institution: string, day: string) => institution + ':' + day;
const current = (a: Assignment, at: Date) => !a.revoked && new Date(a.validFrom) <= at && (!a.validUntil || new Date(a.validUntil) > at);
const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? '"' + (/^[=+\-@]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"' : s; };
export const toCsv = (rows: unknown[][]) => rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n';

// Obligation days of an endowment between two IST days (inclusive): every year on month/day, or every month on day.
export function obligationDays(o: { every: 'year' | 'month'; month?: number; day: number }, from: string, to: string) {
  const out: string[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    const months = o.every === 'year' ? [o.month!] : Array.from({ length: 12 }, (_, i) => i + 1);
    for (const m of months) {
      const d = `${y}-${String(m).padStart(2, '0')}-${String(o.day).padStart(2, '0')}`;
      if (validDay(d) && d >= from && d <= to) out.push(d);
    }
  }
  return out.sort();
}

export function makeRitualOps(store: HospitalityStore, access: FundAccess, options: RitualOpsOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, readAs, activeIn } = core;
  const production = !!options.production;
  const settingsOf = (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'>) => ritualOpsFamily.forTemple(store, t, production);
  const keyOf = (b: Record<string, unknown>) => typeof b.requestKey === 'string' && keyPattern.test(b.requestKey) ? b.requestKey : null;
  const templeOf = async (institution: string) => (await options.registry.temple(institution))!;
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail'], outcome: 'allowed' | 'denied' = 'allowed'): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome, institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion, detail } as EvidenceInput);
  const numberFor = async (tx: HospitalityTx, institution: string, series: 'RRT' | 'PRM' | 'ESV' | 'RMI') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'RITUAL-' + series);
    return `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}`;
  };
  // Production gate (RX-1 … RX-5): every write is refused until the department has decided every rule for the temple's district.
  async function gate(op: Operation, temple: Pick<TempleRecord, 'id' | 'stateScope' | 'jurisdiction'>, place: Place, record?: string) {
    const s = await settingsOf(temple);
    if (production && !s.productionReady) return refuse(op, 'ritual_ops_rules_pending', 409, place, record ?? temple.id, { missing: s.missing.join(',') });
    return s;
  }
  const readers = [...P.read, P.rateApprove, P.issue, P.payoutRelease];
  const fullReader = (op: Operation, place: Place) => readers.some(p => can(op, p, place, readAs(op)));
  async function load<K extends 'ritualRates' | 'ritualStatements' | 'ritualEndowmentLinks' | 'ritualOccurrences'>(kind: K, id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  const lineage = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, record: e.record! }))
    : [];

  // ---- Temple sevas and priests (read only). ----
  async function sevaOf(temple: TempleRecord, id: unknown) {
    const item = typeof id === 'string' && uuidPattern.test(id) && options.catalogue ? await options.catalogue.item(id) : null;
    return item && item.institution === temple.id && item.kind === 'seva' ? item : null;
  }
  async function sevas(temple: TempleRecord) {
    return options.catalogue ? (await options.catalogue.list({ institution: temple.id })).filter(i => i.kind === 'seva' && i.institution === temple.id).map(i => ({ id: i.id, name: i.name })) : [];
  }
  async function holders(temple: TempleRecord, at: Date, permissions: string[]) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    return staff.filter(a => a.enabled && a.assignments.some(x => x.institution === temple.id && current(x, at) && grantedPermissions(x).some(p => permissions.includes(p)))).map(a => a.personId).sort();
  }
  // The approved rate of a seva in force on a day: the latest approved rate whose start has arrived.
  function rateOn(rates: RitualRate[], itemId: string, day: string) {
    return rates.filter(r => r.itemId === itemId && r.status === 'approved' && r.effectiveFrom <= day)
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || (a.decision?.at ?? '').localeCompare(b.decision?.at ?? '')).at(-1) ?? null;
  }

  // ======================================== M11-02 partial-day blackouts (RX-1) ========================================
  async function declareWindow(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.window.declare');
    const { temple, place } = await core.ownTemple(op, [P.windows]);
    const S = (await gate(op, temple, place)).settings;
    const CR = (await ritualSettingsFor(store, temple, production)).settings;
    const at = op.at, today = istDay(at), me = op.actor.personId;
    const requestKey = keyOf(body);
    const day = validDay(body.day) ? body.day : null;
    const from = typeof body.from === 'string' && timePattern.test(body.from) ? body.from : null;
    const to = typeof body.to === 'string' && (timePattern.test(body.to) || body.to === '24:00') ? body.to : null;
    const category = typeof body.category === 'string' && S.windowCategories.includes(body.category) ? body.category : null;
    const reason = text(body.reason, 5, 250);
    const invalid = !S.windowsAllowed ? 'windows_not_allowed' : !requestKey ? 'request_key_required' : !day ? 'invalid_date' : !from || !to || minutesOf(from) % 5 || minutesOf(to) % 5 ? 'invalid_window_time'
      : minutesOf(to) <= minutesOf(from) ? 'window_ends_before_start' : minutesOf(to) - minutesOf(from) < S.windowMinMinutes ? 'window_too_short'
      : minutesOf(to) - minutesOf(from) >= 24 * 60 ? 'use_whole_day_blackout' : !category ? 'invalid_category' : !reason ? 'reason_required'
      : day < today || istInstant(day, to === '24:00' ? '23:59' : to).getTime() <= at.getTime() ? 'window_in_past' : day > addDays(today, CR.blackoutHorizonDays) ? 'beyond_horizon' : null;
    if (invalid) return refuse(op, invalid, invalid === 'windows_not_allowed' ? 409 : 400, place, temple.id, { field: invalid });
    const print = fingerprint({ day, from, to, category, reason });
    return guarded(op, place, dayKey(temple.id, day!), async tx => {
      const doc = await tx.get('ritualDays', dayKey(temple.id, day!));
      const seen = (doc?.windows ?? []).find(w => w.requestKey === requestKey);
      if (seen) {
        if (seen.by !== me || fingerprint({ day, from: seen.from, to: seen.to, category: seen.category, reason: seen.reason }) !== print) throw new Refusal('request_key_reused', 409, { day: day! });
        await tx.append(event(op, 'allowed', place, dayKey(temple.id, day!), { day: day!, window: seen.id, replayed: true }));
        return { day: doc!, window: seen, replayed: true };
      }
      await activeIn(tx, temple.id, 'rituals');
      if (doc?.blackout) throw new Refusal('already_blacked_out', 409, { day: day!, category: doc.blackout.category });
      const live = heldWindows(doc);
      if (live.length >= S.windowsPerDay) throw new Refusal('too_many_windows', 409, { day: day!, windows: live.length });
      const end = to === '24:00' ? '24:00' : to!;
      const other = live.find(w => minutesOf(from!) < minutesOf(w.to) && minutesOf(w.from) < minutesOf(end));
      if (other) throw new Refusal('window_overlaps_window', 409, { day: day!, otherFrom: other.from, otherTo: other.to });
      const scheduled = (await tx.find('ritualOccurrences', { institution: temple.id, day: day!, status: 'scheduled' }))
        .filter(o => minutesOf(o.start) < minutesOf(end) && minutesOf(from!) < minutesOf(o.end));
      if (scheduled.length && S.refuseWindowWhenScheduled) throw new Refusal('rituals_scheduled_in_window', 409, { day: day!, scheduled: scheduled.length, numbers: scheduled.slice(0, 5).map(o => o.number).join(',') });
      // Mantapa hall programmes (module 19) booked into these hours count the same way.
      const booked = (await tx.find('instHallDays', { institution: temple.id, day: day! })).flatMap(d => d.entries).filter(x => minutesOf(x.start) < minutesOf(end) && minutesOf(from!) < minutesOf(x.end));
      if (booked.length && S.refuseWindowWhenScheduled) throw new Refusal('hall_programmes_in_window', 409, { day: day!, programmes: booked.length });
      const iso = at.toISOString();
      // Closing the temple to rituals is the Executive Officer's to order. Anyone else with the power (the ritual lead or the administrator) proposes it, and it closes the time only after the Executive Officer approves.
      const proposed = op.actor.assignment!.role !== 'executive-officer';
      const window: RitualWindow = { id: randomUUID(), from: from!, to: end, category: category!, reason: reason!, by: me, role: op.actor.assignment!.role, at: iso, requestKey: requestKey!, ...(proposed ? { status: 'proposed' as const } : {}) };
      const windows = [...(doc?.windows ?? []), window];
      const history = [...(doc?.history ?? []), entry(me, iso, proposed ? 'window_proposed' : 'window_declared', { from: from!, to: end, category: category! })];
      // The calendar day's version fence: a concurrent schedule, blackout or window on the same day retries and re-checks.
      if (!doc) {
        const fresh: RitualDay = { key: dayKey(temple.id, day!), institution: temple.id, jurisdiction: temple.jurisdiction, day: day!, version: 1, windows, history, ...synthetic(op) };
        if (await tx.insert('ritualDays', fresh) === 'duplicate') throw new Retry();
      } else if (!await tx.update('ritualDays', doc.key, { version: doc.version }, { windows, history, version: doc.version + 1 })) throw new Retry();
      await tx.append(event(op, 'allowed', place, dayKey(temple.id, day!), { day: day!, window: window.id, from: from!, to: end, category: category!, reason: redactText(reason!, 250), overlapping: scheduled.length, ...(proposed ? { status: 'proposed' } : {}) }));
      return { day: { ...(doc ?? { key: dayKey(temple.id, day!), institution: temple.id, jurisdiction: temple.jurisdiction, day: day!, version: 0, history: [] }), windows, history, version: (doc?.version ?? 0) + 1 } as RitualDay,
        window, replayed: false };
    });
  }
  // The Executive Officer approves or rejects a closure someone else proposed (the proposer never decides). Approving closes the time from now on: the checks of a new closure are made again.
  async function decideWindow(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.window.decide');
    const { temple, place } = await core.ownTemple(op, [P.rateApprove], true);
    await gate(op, temple, place);
    const me = op.actor.personId;
    const day = validDay(body.day) ? body.day : null;
    const id = typeof body.window === 'string' && uuidPattern.test(body.window) ? body.window : null;
    const outcome = body.outcome === 'approved' || body.outcome === 'rejected' ? body.outcome as 'approved' | 'rejected' : null;
    const note = text(body.note, 5, 250);
    const invalid = !day || !id ? 'window_required' : !outcome ? 'invalid_outcome' : !note ? 'note_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
    const doc0 = await store.get('ritualDays', dayKey(temple.id, day!));
    const w0 = doc0?.windows?.find(x => x.id === id);
    if (!doc0 || !w0) return refuse(op, 'window_not_found', 404, place, temple.id, { day: day! });
    if (w0.by === me) return refuse(op, 'second_person_required', 409, place, doc0.key, { day: day!, window: w0.id });
    await require(op, [P.rateApprove], place, doc0.key, { initiatorPersonId: w0.by, amountMinor: 0 });
    return guarded(op, place, dayKey(temple.id, day!), async tx => {
      const doc = (await tx.get('ritualDays', dayKey(temple.id, day!)))!;
      const w = doc.windows?.find(x => x.id === id);
      if (!w) throw new Refusal('window_not_found', 404, { day: day! });
      if (w.status !== 'proposed' || w.lifted) throw new Refusal('window_already_decided', 409, { day: day!, status: w.lifted ? 'lifted' : w.status ?? 'in force' });
      await activeIn(tx, temple.id, 'rituals');
      if (outcome === 'approved') {
        if (doc.blackout) throw new Refusal('already_blacked_out', 409, { day: day!, category: doc.blackout.category });
        const other = activeWindows(doc).find(x => minutesOf(w.from) < minutesOf(x.to) && minutesOf(x.from) < minutesOf(w.to));
        if (other) throw new Refusal('window_overlaps_window', 409, { day: day!, otherFrom: other.from, otherTo: other.to });
        const S = (await settingsOf(temple)).settings;
        const scheduled = (await tx.find('ritualOccurrences', { institution: temple.id, day: day!, status: 'scheduled' })).filter(o => minutesOf(o.start) < minutesOf(w.to) && minutesOf(w.from) < minutesOf(o.end));
        if (scheduled.length && S.refuseWindowWhenScheduled) throw new Refusal('rituals_scheduled_in_window', 409, { day: day!, scheduled: scheduled.length, numbers: scheduled.slice(0, 5).map(o => o.number).join(',') });
        const booked = (await tx.find('instHallDays', { institution: temple.id, day: day! })).flatMap(d => d.entries).filter(x => minutesOf(x.start) < minutesOf(w.to) && minutesOf(w.from) < minutesOf(x.end));
        if (booked.length && S.refuseWindowWhenScheduled) throw new Refusal('hall_programmes_in_window', 409, { day: day!, programmes: booked.length });
      }
      const iso = op.at.toISOString();
      const decided: RitualWindow = { ...w, status: outcome!, decision: { by: me, role: op.actor.assignment!.role, at: iso, outcome: outcome!, note: note! } };
      const windows = doc.windows!.map(x => x.id === id ? decided : x);
      const history = [...doc.history, entry(me, iso, outcome === 'approved' ? 'window_approved' : 'window_rejected', { from: w.from, to: w.to })];
      if (!await tx.update('ritualDays', doc.key, { version: doc.version }, { windows, history, version: doc.version + 1 })) throw new Retry();
      await tx.append(event(op, 'allowed', place, doc.key, { day: day!, window: w.id, from: w.from, to: w.to, category: w.category, outcome: outcome!, proposedBy: w.by, note: redactText(note!, 250) }));
      return { day: { ...doc, windows, history, version: doc.version + 1 }, window: decided };
    });
  }
  async function liftWindow(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.window.lift');
    const { temple, place } = await core.ownTemple(op, [P.windows]);
    await gate(op, temple, place);
    const requestKey = keyOf(body), me = op.actor.personId;
    const day = validDay(body.day) ? body.day : null;
    const id = typeof body.window === 'string' && uuidPattern.test(body.window) ? body.window : null;
    const reason = text(body.reason, 5, 250);
    const invalid = !requestKey ? 'request_key_required' : !day || !id ? 'window_required' : !reason ? 'reason_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
    return guarded(op, place, dayKey(temple.id, day!), async tx => {
      const doc = await tx.get('ritualDays', dayKey(temple.id, day!));
      const w = doc?.windows?.find(x => x.id === id);
      if (!doc || !w) throw new Refusal('window_not_found', 404, { day: day! });
      if (w.lifted) {
        if (w.lifted.requestKey === requestKey && w.lifted.by === me) { await tx.append(event(op, 'allowed', place, doc.key, { day: day!, window: w.id, replayed: true })); return { day: doc, window: w, replayed: true }; }
        throw new Refusal('window_already_lifted', 409, { day: day! });
      }
      const iso = op.at.toISOString();
      const lifted = { ...w, lifted: { by: me, at: iso, reason: reason!, requestKey: requestKey! } };
      const windows = doc.windows!.map(x => x.id === id ? lifted : x);
      const history = [...doc.history, entry(me, iso, 'window_lifted', { from: w.from, to: w.to })];
      if (!await tx.update('ritualDays', doc.key, { version: doc.version }, { windows, history, version: doc.version + 1 })) throw new Retry();
      await tx.append(event(op, 'allowed', place, doc.key, { day: day!, window: w.id, from: w.from, to: w.to, reason: redactText(reason!, 250) }));
      return { day: { ...doc, windows, history, version: doc.version + 1 }, window: lifted, replayed: false };
    });
  }

  // ======================================== M11-02 priest remuneration (RX-2) ========================================
  async function proposeRate(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.rate.propose');
    const { temple, place } = await core.ownTemple(op, [P.rateDraft]);
    const eff = await gate(op, temple, place), S = eff.settings;
    const today = istDay(op.at), me = op.actor.personId, requestKey = keyOf(body);
    const item = await sevaOf(temple, body.seva);
    const amountMinor = toPaise(body.amount);
    const effectiveFrom = validDay(body.effectiveFrom) ? body.effectiveFrom : null;
    const reason = text(body.reason, 5, 250);
    const invalid = !S.remunerationEnabled ? 'remuneration_not_enabled' : !requestKey ? 'request_key_required' : !item ? 'seva_not_found' : amountMinor === null || amountMinor <= 0 ? 'invalid_amount'
      : amountMinor > S.maxRateRupees * 100 ? 'rate_above_limit' : !effectiveFrom ? 'invalid_date' : effectiveFrom < addDays(today, -62) ? 'effective_date_too_early' : !reason ? 'reason_required' : null;
    if (invalid) return refuse(op, invalid, invalid === 'remuneration_not_enabled' ? 409 : invalid === 'seva_not_found' ? 404 : 400, place, item?.id ?? temple.id, { field: invalid });
    const print = fingerprint({ seva: item!.id, amountMinor, effectiveFrom, reason });
    return guarded(op, place, item!.id, async tx => {
      const [seen] = await tx.find('ritualRates', { institution: temple.id, requestKey });
      if (seen) {
        if (seen.fingerprint !== print || seen.proposedBy !== me) throw new Refusal('request_key_reused', 409, { number: seen.number });
        await tx.append(event(op, 'allowed', place, seen.id, { rate: seen.id, rateNumber: seen.number, replayed: true }));
        return { rate: seen, replayed: true };
      }
      await activeIn(tx, temple.id, 'rituals');
      const iso = op.at.toISOString();
      const rate: RitualRate = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: await numberFor(tx, temple.id, 'RRT'), requestKey: requestKey!, fingerprint: print,
        itemId: item!.id, itemName: item!.name, amountMinor: amountMinor!, effectiveFrom: effectiveFrom!, reason: reason!, status: 'pending', openKey: temple.id + '|' + item!.id,
        proposedBy: me, proposedRole: op.actor.assignment!.role, proposedAt: iso, version: 1, history: [entry(me, iso, 'proposed', { amountMinor: amountMinor!, effectiveFrom: effectiveFrom! })],
        policy: { version: eff.policy.version, source: eff.policy.source }, ...synthetic(op) };
      if (await tx.insert('ritualRates', rate) === 'duplicate') throw new Refusal('rate_proposal_open', 409, { seva: item!.id });
      await tx.append(event(op, 'allowed', place, rate.id, { rate: rate.id, rateNumber: rate.number, seva: item!.id, amountMinor: amountMinor!, effectiveFrom: effectiveFrom!, reason: redactText(reason!, 250) }));
      return { rate, replayed: false };
    });
  }
  async function decideRate(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.rate.decide');
    const { doc, ref } = await load('ritualRates', body.rate);
    const place = doc ? placeOf(doc) : null;
    // A proposer holding the approval power is refused by name (two-person rule), not as a missing permission.
    if (doc && place && doc.proposedBy === op.actor.personId && can(op, P.rateApprove, place, { initiatorPersonId: 'another-person', amountMinor: doc.amountMinor })) return refuse(op, 'second_person_required', 409, place, doc.id);
    await require(op, [P.rateApprove], place, ref, { initiatorPersonId: doc?.proposedBy ?? 'x', amountMinor: doc?.amountMinor ?? 0 });
    const r = doc!, temple = await templeOf(r.institution);
    await gate(op, temple, place!, r.id);
    const outcome = body.outcome === 'approved' || body.outcome === 'rejected' ? body.outcome as 'approved' | 'rejected' : null;
    const note = text(body.note, 5, 250);
    if (!outcome || !note) return refuse(op, !outcome ? 'invalid_outcome' : 'note_required', 400, place!, r.id);
    return guarded(op, place!, r.id, async tx => {
      const fresh = (await tx.get('ritualRates', r.id))!;
      if (fresh.status !== 'pending') throw new Refusal('rate_already_decided', 409, { rateNumber: fresh.number, status: fresh.status });
      const iso = op.at.toISOString();
      const decision = { by: op.actor.personId, role: op.actor.assignment!.role, at: iso, outcome, note: note! };
      if (!await tx.update('ritualRates', r.id, { version: fresh.version, status: 'pending' }, { status: outcome, decision, version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, iso, outcome)] }, ['openKey'])) throw new Retry();
      await tx.append(event(op, 'allowed', place!, r.id, { rate: r.id, rateNumber: r.number, outcome, amountMinor: r.amountMinor, effectiveFrom: r.effectiveFrom, note: redactText(note!, 250) }));
      return { rate: { ...fresh, status: outcome, decision, openKey: undefined } as RitualRate };
    });
  }
  // The lines a statement for one priest and month would hold now (fulfilled rituals not yet claimed, at the rate in force on the day).
  async function statementLines(reader: Pick<HospitalityTx, 'find' | 'get'>, temple: TempleRecord, priestId: string, month: string, S: RitualOpsSettings) {
    const occurrences = (await reader.find('ritualOccurrences', { institution: temple.id, status: 'fulfilled', priestId, day: { $gte: month + '-01', $lte: monthEnd(month) } }))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const rates = await reader.find('ritualRates', { institution: temple.id, status: 'approved' });
    const lines: RitualStatementLine[] = [], excluded: RitualStatement['excluded'] = [];
    for (const o of occurrences) {
      const claim = await reader.get('ritualPayClaims', o.id);
      if (claim?.live) { excluded.push({ occurrenceId: o.id, number: o.number, reason: 'already_claimed:' + claim.statementNumber }); continue; }
      const onBehalf = !!o.fulfilment?.onBehalf;
      if (onBehalf && !S.onBehalfPayable) { excluded.push({ occurrenceId: o.id, number: o.number, reason: 'on_behalf_not_payable' }); continue; }
      const rate = rateOn(rates, o.itemId, o.day);
      if (!rate) { excluded.push({ occurrenceId: o.id, number: o.number, reason: 'no_rate' }); continue; }
      lines.push({ occurrenceId: o.id, number: o.number, itemId: o.itemId, itemName: o.itemName, day: o.day, onBehalf, rateId: rate.id, rateNumber: rate.number, amountMinor: rate.amountMinor });
    }
    return { lines, excluded };
  }
  async function prepareStatement(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.remuneration.prepare');
    const { temple, place } = await core.ownTemple(op, [P.statementPrepare]);
    const eff = await gate(op, temple, place), S = eff.settings;
    const today = istDay(op.at), me = op.actor.personId, requestKey = keyOf(body);
    const priestId = typeof body.priest === 'string' && personPattern.test(body.priest) ? body.priest : null;
    const month = typeof body.month === 'string' && monthPattern.test(body.month) ? body.month : null;
    const invalid = !S.remunerationEnabled ? 'remuneration_not_enabled' : !requestKey ? 'request_key_required' : !priestId ? 'priest_required' : !month ? 'invalid_month'
      : monthEnd(month) >= today ? 'month_not_ended' : priestId === me ? 'self_statement_refused' : null;
    if (invalid) return refuse(op, invalid, ['remuneration_not_enabled', 'self_statement_refused'].includes(invalid) ? 409 : 400, place, temple.id, { field: invalid });
    return guarded(op, place, temple.id, async tx => {
      const [seen] = await tx.find('ritualStatements', { institution: temple.id, requestKey });
      if (seen) {
        if (seen.priestId !== priestId || seen.month !== month || seen.preparedBy !== me) throw new Refusal('request_key_reused', 409, { number: seen.number });
        await tx.append(event(op, 'allowed', place, seen.id, { statement: seen.id, statementNumber: seen.number, replayed: true }));
        return { statement: seen, replayed: true };
      }
      await activeIn(tx, temple.id, 'rituals', ['suspended']);
      const [open] = await tx.find('ritualStatements', { institution: temple.id, priestId: priestId!, month: month!, openKey: [temple.id, priestId, month].join('|') });
      if (open) throw new Refusal('statement_already_open', 409, { priest: priestId!, month: month!, number: open.number });
      const { lines, excluded } = await statementLines(tx, temple, priestId!, month!, S);
      if (!lines.length) throw new Refusal('nothing_to_pay', 409, { priest: priestId!, month: month!, excluded: excluded.length });
      const iso = op.at.toISOString(), number = await numberFor(tx, temple.id, 'PRM');
      const amountMinor = lines.reduce((n, l) => n + l.amountMinor, 0);
      const st: RitualStatement = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, requestKey: requestKey!, fingerprint: fingerprint({ priestId, month, lines: lines.map(l => l.occurrenceId) }),
        priestId: priestId!, month: month!, lines, excluded, amountMinor, status: 'prepared', openKey: [temple.id, priestId, month].join('|'), preparedBy: me, preparedRole: op.actor.assignment!.role, preparedAt: iso,
        version: 1, history: [entry(me, iso, 'prepared', { lines: lines.length, amountMinor })], policy: { version: eff.policy.version, source: eff.policy.source }, ...synthetic(op) };
      if (await tx.insert('ritualStatements', st) === 'duplicate') throw new Refusal('statement_already_open', 409, { priest: priestId!, month: month! });
      // One claim per ritual: a ritual already on a live statement makes this transaction retry and re-read.
      for (const l of lines) {
        const claim = await tx.get('ritualPayClaims', l.occurrenceId);
        if (claim?.live) throw new Retry();
        if (!claim) { if (await tx.insert('ritualPayClaims', { key: l.occurrenceId, institution: temple.id, statementId: st.id, statementNumber: number, live: true, version: 1 }) === 'duplicate') throw new Retry(); }
        else if (!await tx.update('ritualPayClaims', claim.key, { version: claim.version }, { statementId: st.id, statementNumber: number, live: true, version: claim.version + 1 })) throw new Retry();
      }
      await tx.append(event(op, 'allowed', place, st.id, { statement: st.id, statementNumber: number, priest: priestId!, month: month!, lines: lines.length, excluded: excluded.length, amountMinor,
        onBehalfLines: lines.filter(l => l.onBehalf).length }));
      return { statement: st, replayed: false };
    });
  }
  async function decideStatement(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.remuneration.decide');
    const { doc, ref } = await load('ritualStatements', body.statement);
    const place = doc ? placeOf(doc) : null, me = op.actor.personId;
    if (doc && place && can(op, P.statementApprove, place, { initiatorPersonId: 'another-person', amountMinor: doc.amountMinor })) {
      if (doc.preparedBy === me) return refuse(op, 'second_person_required', 409, place, doc.id);
      if (doc.priestId === me) return refuse(op, 'priest_cannot_approve_own_pay', 409, place, doc.id);
    }
    await require(op, [P.statementApprove], place, ref, { initiatorPersonId: doc?.preparedBy ?? 'x', amountMinor: doc?.amountMinor ?? 0 });
    const st = doc!, temple = await templeOf(st.institution);
    await gate(op, temple, place!, st.id);
    const outcome = body.outcome === 'approved' || body.outcome === 'rejected' ? body.outcome as 'approved' | 'rejected' : null;
    const note = text(body.note, 5, 250);
    if (!outcome || !note) return refuse(op, !outcome ? 'invalid_outcome' : 'note_required', 400, place!, st.id);
    return guarded(op, place!, st.id, async tx => {
      const fresh = (await tx.get('ritualStatements', st.id))!;
      if (fresh.status !== 'prepared') throw new Refusal('statement_already_decided', 409, { statementNumber: fresh.number, status: fresh.status });
      const iso = op.at.toISOString();
      const decision = { by: me, role: op.actor.assignment!.role, at: iso, outcome, note: note! };
      if (!await tx.update('ritualStatements', st.id, { version: fresh.version, status: 'prepared' }, { status: outcome, decision, version: fresh.version + 1, history: [...fresh.history, entry(me, iso, outcome)] },
        outcome === 'rejected' ? ['openKey'] : [])) throw new Retry();
      // A rejected statement releases its rituals for a corrected statement.
      if (outcome === 'rejected') for (const l of fresh.lines) {
        const claim = await tx.get('ritualPayClaims', l.occurrenceId);
        if (claim?.statementId === st.id && !await tx.update('ritualPayClaims', claim.key, { version: claim.version }, { statementId: '', version: claim.version + 1 }, ['live'])) throw new Retry();
      }
      await tx.append(event(op, 'allowed', place!, st.id, { statement: st.id, statementNumber: st.number, outcome, amountMinor: st.amountMinor, priest: st.priestId, note: redactText(note!, 250) }));
      return { statement: { ...fresh, status: outcome, decision, ...(outcome === 'rejected' ? { openKey: undefined } : {}) } as RitualStatement };
    });
  }
  async function releasePayout(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.remuneration.release');
    const { doc, ref } = await load('ritualStatements', body.statement);
    await require(op, [P.payoutRelease], doc ? placeOf(doc) : null, ref);
    const st = doc!, place = placeOf(st), temple = await templeOf(st.institution);
    const S = (await gate(op, temple, place, st.id)).settings;
    if (!options.payout) return refuse(op, 'payout_not_available', 409, place, st.id);
    if (st.priestId === op.actor.personId) return refuse(op, 'priest_cannot_release_own_pay', 409, place, st.id);
    const released = await guarded(op, place, st.id, async tx => {
      const fresh = (await tx.get('ritualStatements', st.id))!;
      if (fresh.status === 'paid' || (fresh.payout && ['pending', 'sending'].includes(fresh.payout.state))) {
        await tx.append(event(op, 'allowed', place, st.id, { statement: st.id, statementNumber: st.number, replayed: true }));
        return { statement: fresh, replayed: true };
      }
      if (fresh.status !== 'approved' && fresh.status !== 'payout_failed') throw new Refusal('statement_not_approved', 409, { statementNumber: fresh.number, status: fresh.status });
      const iso = op.at.toISOString();
      const payout = { state: 'pending' as const, attempts: 0, maxAttempts: S.payoutMaxAttempts, nextAttemptAt: iso, releasedBy: op.actor.personId, releasedAt: iso, log: fresh.payout?.log ?? [] };
      if (!await tx.update('ritualStatements', st.id, { version: fresh.version }, { status: 'approved', payout, version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, iso, fresh.status === 'payout_failed' ? 'payout_retried' : 'released')] })) throw new Retry();
      await tx.append(event(op, 'allowed', place, st.id, { statement: st.id, statementNumber: st.number, amountMinor: st.amountMinor, retry: fresh.status === 'payout_failed' }));
      return { statement: { ...fresh, status: 'approved' as const, payout }, replayed: false };
    });
    if (released.replayed) return released;
    const after = await attempt(st.id, core.clock());
    return { statement: after ?? (await store.get('ritualStatements', st.id))!, replayed: false };
  }
  // Journal posting of a paid statement (same transaction as the payment record; one entry per statement by source key).
  async function post(tx: HospitalityTx, st: RitualStatement, reference: string, at: Date) {
    const map = ritualAccounts.remuneration;
    const e: HospitalityJournalEntry = { id: randomUUID(), institution: st.institution, jurisdiction: st.jurisdiction, sourceKey: 'remuneration:' + st.id, kind: 'priest_remuneration', module: 'rituals',
      businessDay: istDay(at), postedAt: at.toISOString(), postedBy: systemActor, totalMinor: st.amountMinor, refs: { statement: st.number, month: st.month, payout: reference },
      lines: [{ account: map.debit[0], name: map.debit[1], debitMinor: st.amountMinor, creditMinor: 0 }, { account: map.credit[0], name: map.credit[1], debitMinor: 0, creditMinor: st.amountMinor }],
      memo: `Priest remuneration ${st.number} for ${st.month} (${st.lines.length} performance(s))`, mapVersion: ritualMapVersion, ...(st.synthetic ? { synthetic: true } : {}) };
    if (await tx.insert('ritualJournal', e) === 'duplicate') return null;
    await tx.append(systemEvent('ritual.journal.post', st.institution, st.jurisdiction, e.id, at, { sourceKey: e.sourceKey, kind: e.kind, statementNumber: st.number, amountMinor: st.amountMinor, mapVersion: ritualMapVersion }));
    return e;
  }
  // One provider call for a statement whose payout is due: claim a lease, call outside the transaction (idempotent by statement id), record.
  async function attempt(id: string, now: Date): Promise<RitualStatement | null> {
    const claimed = await store.transact(async tx => {
      const st = await tx.get('ritualStatements', id);
      const p = st?.payout;
      if (!st || !p || st.status !== 'approved' || !['pending', 'sending'].includes(p.state)) return null;
      if (Date.parse(p.nextAttemptAt) > now.getTime() || (p.state === 'sending' && p.leaseUntil && Date.parse(p.leaseUntil) > now.getTime())) return null;
      const payout = { ...p, state: 'sending' as const, attempts: p.attempts + 1, leaseUntil: new Date(now.getTime() + 60_000).toISOString() };
      if (!await tx.update('ritualStatements', st.id, { version: st.version }, { payout, version: st.version + 1 })) return null;
      return { ...st, payout, version: st.version + 1 };
    });
    if (!claimed || !options.payout) return null;
    let outcome: { ok: true; reference: string } | { ok: false; permanent: boolean; error: string };
    try {
      const r = await options.payout.pay({ key: claimed.id, amountMinor: claimed.amountMinor, currency: 'INR', payee: `Priest ${claimed.priestId}`, narration: `Remuneration ${claimed.number}` });
      outcome = { ok: true, reference: r.reference };
    } catch (e) {
      const err = e as Error & { permanent?: boolean };
      outcome = { ok: false, permanent: err.permanent === true, error: String(err.message).slice(0, 80) };
    }
    const temple = await templeOf(claimed.institution);
    const S = (await settingsOf(temple)).settings;
    return store.transact(async tx => {
      const st = await tx.get('ritualStatements', claimed.id);
      if (!st?.payout || st.version !== claimed.version) return st;
      const at = tx.now(), iso = at.toISOString(), n = st.payout.attempts;
      const log = [...st.payout.log, outcome.ok ? { at: iso, attempt: n, outcome: 'paid' as const } : { at: iso, attempt: n, outcome: (outcome.permanent || n >= st.payout.maxAttempts ? 'failed' : 'retry') as 'failed' | 'retry', error: outcome.error }];
      let set: Partial<RitualStatement>, unset: string[] = [];
      if (outcome.ok) {
        set = { status: 'paid', paidAt: iso, payout: { ...st.payout, state: 'paid', reference: outcome.reference, log, leaseUntil: undefined }, version: st.version + 1, history: [...st.history, entry(systemActor, iso, 'paid', { reference: outcome.reference })] };
        unset = ['openKey'];
      } else if (outcome.permanent || n >= st.payout.maxAttempts) {
        set = { status: 'payout_failed', payout: { ...st.payout, state: 'failed', log, leaseUntil: undefined }, version: st.version + 1, history: [...st.history, entry(systemActor, iso, 'payout_failed', { error: outcome.error })] };
      } else {
        set = { payout: { ...st.payout, state: 'pending', nextAttemptAt: new Date(at.getTime() + S.payoutBackoffSeconds * 1000 * 2 ** (n - 1)).toISOString(), log, leaseUntil: undefined }, version: st.version + 1 };
      }
      if (!await tx.update('ritualStatements', st.id, { version: st.version }, set, unset)) throw new Retry();
      let journalId: string | undefined;
      if (outcome.ok) {
        const e = await post(tx, { ...st, ...set } as RitualStatement, outcome.reference, at);
        if (e) { journalId = e.id; await tx.update('ritualStatements', st.id, { version: st.version + 1 }, { journalId }); }
      }
      await tx.append(systemEvent('ritual.remuneration.payout.' + (outcome.ok ? 'paid' : set.status === 'payout_failed' ? 'failed' : 'retry'), st.institution, st.jurisdiction, st.id, at,
        { statement: st.id, statementNumber: st.number, attempt: n, amountMinor: st.amountMinor, ...(outcome.ok ? { reference: outcome.reference } : { error: outcome.error, permanent: outcome.permanent }) },
        outcome.ok || !set.status ? 'allowed' : 'denied'));
      const out = { ...st, ...set, ...(journalId ? { journalId } : {}) } as RitualStatement;
      if (unset.includes('openKey')) delete out.openKey;
      return out;
    });
  }
  async function sweepPayouts(now: Date = core.clock()) {
    const due = (await store.find('ritualStatements', { status: 'approved' }, 500)).filter(s => s.payout && ['pending', 'sending'].includes(s.payout.state) && Date.parse(s.payout.nextAttemptAt) <= now.getTime());
    let attempted = 0, paid = 0;
    for (const s of due) { const r = await attempt(s.id, now); if (r) { attempted++; if (r.status === 'paid') paid++; } }
    return { attempted, paid };
  }

  // ======================================== M11-03 endowment sevas (RX-3) ========================================
  async function linkEndowment(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.endowment.link');
    const { temple, place } = await core.ownTemple(op, [P.endowment]);
    const eff = await gate(op, temple, place);
    const CR = (await ritualSettingsFor(store, temple, production)).settings;
    const me = op.actor.personId, requestKey = keyOf(body);
    const endowment = typeof body.endowment === 'string' && uuidPattern.test(body.endowment) ? await store.get('endowments', body.endowment) : null;
    const item = await sevaOf(temple, body.seva);
    const start = typeof body.start === 'string' && timePattern.test(body.start) ? body.start : null;
    const duration = body.durationMinutes === undefined || body.durationMinutes === '' ? CR.defaultDuration : intOf(body.durationMinutes, 1, 1440);
    const invalid = !requestKey ? 'request_key_required' : !endowment || endowment.institution !== temple.id ? 'endowment_not_found' : !item ? 'seva_not_found'
      : !start || minutesOf(start) % CR.minuteStep ? 'invalid_start_time' : duration === null || duration < CR.minDuration || duration > CR.maxDuration ? 'invalid_duration'
      : minutesOf(start) + duration > 24 * 60 ? 'ends_after_midnight' : endowment.status !== 'funded' ? 'endowment_not_funded' : null;
    if (invalid) return refuse(op, invalid, invalid.endsWith('not_found') ? 404 : invalid === 'endowment_not_funded' ? 409 : 400, place, endowment?.institution === temple.id ? endowment.id : temple.id, { field: invalid });
    const print = fingerprint({ endowment: endowment!.id, seva: item!.id, start, duration });
    return guarded(op, place, endowment!.id, async tx => {
      const [seen] = await tx.find('ritualEndowmentLinks', { institution: temple.id, requestKey });
      if (seen) {
        if (seen.fingerprint !== print || seen.createdBy !== me) throw new Refusal('request_key_reused', 409, { number: seen.number });
        await tx.append(event(op, 'allowed', place, seen.id, { link: seen.id, linkNumber: seen.number, replayed: true }));
        return { link: seen, replayed: true };
      }
      await activeIn(tx, temple.id, 'rituals');
      const e = endowment!, iso = op.at.toISOString();
      const link: RitualEndowmentLink = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: await numberFor(tx, temple.id, 'ESV'), requestKey: requestKey!, fingerprint: print,
        endowmentId: e.id, endowmentNumber: e.number, obligation: { every: e.obligation.every, ...(e.obligation.month ? { month: e.obligation.month } : {}), day: e.obligation.day, text: e.obligation.text },
        itemId: item!.id, itemName: item!.name, start: start!, durationMinutes: duration!, status: 'active', liveKey: e.id, dues: [], performed: [], createdBy: me, createdRole: op.actor.assignment!.role, createdAt: iso,
        version: 1, history: [entry(me, iso, 'linked', { endowment: e.number, seva: item!.id })], policy: { version: eff.policy.version, source: eff.policy.source }, ...synthetic(op) };
      if (await tx.insert('ritualEndowmentLinks', link) === 'duplicate') throw new Refusal('endowment_already_linked', 409, { endowment: e.number });
      await tx.append(event(op, 'allowed', place, link.id, { link: link.id, linkNumber: link.number, endowment: e.id, endowmentNumber: e.number, seva: item!.id, start: start!, durationMinutes: duration!, every: e.obligation.every }));
      return { link, replayed: false };
    });
  }
  // A due day is scheduled on itself, or (when it is blacked out) on the next open day within RX-3 endowmentShiftDays.
  async function openDayFor(link: RitualEndowmentLink, due: string, today: string, now: Date, shift: number) {
    const end = new Date(istInstant(due, link.start).getTime() + link.durationMinutes * 60_000);
    const endHHMM = new Date(end.getTime() + 5.5 * 3_600_000).toISOString().slice(11, 16);
    for (let i = 0; i <= shift; i++) {
      const day = addDays(due, i);
      if (day < today || istInstant(day, link.start).getTime() <= now.getTime()) continue;
      const doc = await store.get('ritualDays', dayKey(link.institution, day));
      if (doc?.blackout || windowClash(doc, link.start, endHHMM === '00:00' ? '24:00' : endHHMM)) continue;
      return { day, shifted: i };
    }
    return null;
  }
  async function generate(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.endowment.generate');
    const { doc, ref } = await load('ritualEndowmentLinks', body.link);
    await require(op, [P.endowment], doc ? placeOf(doc) : null, ref);
    const link = doc!, place = placeOf(link), temple = await templeOf(link.institution);
    const S = (await gate(op, temple, place, link.id)).settings;
    const CR = (await ritualSettingsFor(store, temple, production)).settings;
    if (link.status !== 'active') return refuse(op, 'link_not_active', 409, place, link.id);
    if (!options.schedule) return refuse(op, 'scheduler_not_available', 409, place, link.id);
    const today = istDay(op.at), until = addDays(today, Math.min(S.endowmentHorizonDays, CR.horizonDays) - S.endowmentShiftDays);
    const handled = new Set(link.dues.filter(d => d.outcome === 'scheduled' || d.due < today).map(d => d.due));
    const results: RitualEndowmentLink['dues'] = [];
    for (const due of obligationDays(link.obligation, today, until).filter(d => !handled.has(d))) {
      const at = core.clock().toISOString();
      const open = await openDayFor(link, due, today, op.at, S.endowmentShiftDays);
      if (!open) { results.push({ due, outcome: 'not_scheduled', reason: 'blacked_out', at }); continue; }
      try {
        const r = await options.schedule(session, { requestKey: 'esv-' + link.id.replaceAll('-', '') + '-' + due.replaceAll('-', ''), seva: link.itemId, date: open.day, start: link.start,
          durationMinutes: String(link.durationMinutes), repeat: 'once' });
        const o = r.occurrences[0];
        results.push({ due, day: open.day, occurrenceId: o.id, occurrenceNumber: o.number, outcome: 'scheduled', ...(open.shifted ? { reason: 'moved_' + open.shifted + '_days' } : {}), at });
      } catch (error) {
        if (!(error instanceof AccessError)) throw error;
        results.push({ due, outcome: 'not_scheduled', reason: error.message, at });
      }
    }
    // Record the outcomes on the link (re-read and retried: a concurrent generate merges by due day, scheduled outcomes win).
    const saved = await guarded(op, place, link.id, async tx => {
      const fresh = (await tx.get('ritualEndowmentLinks', link.id))!;
      const byDue = new Map(fresh.dues.map(d => [d.due, d]));
      for (const r of results) { const prev = byDue.get(r.due); if (!prev || prev.outcome !== 'scheduled') byDue.set(r.due, r); }
      const dues = [...byDue.values()].sort((a, b) => a.due.localeCompare(b.due));
      if (!await tx.update('ritualEndowmentLinks', link.id, { version: fresh.version }, { dues, version: fresh.version + 1 })) throw new Retry();
      await tx.append(event(op, 'allowed', place, link.id, { link: link.id, linkNumber: link.number, dues: results.length, scheduled: results.filter(r => r.outcome === 'scheduled').length,
        notScheduled: results.filter(r => r.outcome === 'not_scheduled').length, until }));
      return { ...fresh, dues, version: fresh.version + 1 };
    });
    return { link: saved, results };
  }
  async function endLink(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.endowment.end');
    const { doc, ref } = await load('ritualEndowmentLinks', body.link);
    await require(op, [P.endowment], doc ? placeOf(doc) : null, ref);
    const link = doc!, place = placeOf(link);
    await gate(op, await templeOf(link.institution), place, link.id);
    const reason = text(body.reason, 10, 250);
    if (!reason) return refuse(op, 'reason_required', 400, place, link.id);
    return guarded(op, place, link.id, async tx => {
      const fresh = (await tx.get('ritualEndowmentLinks', link.id))!;
      if (fresh.status !== 'active') throw new Refusal('link_not_active', 409, { linkNumber: fresh.number });
      const iso = op.at.toISOString();
      const set = { status: 'ended' as const, ended: { by: op.actor.personId, at: iso, reason: reason! }, version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, iso, 'ended')] };
      if (!await tx.update('ritualEndowmentLinks', link.id, { version: fresh.version, status: 'active' }, set, ['liveKey'])) throw new Retry();
      await tx.append(event(op, 'allowed', place, link.id, { link: link.id, linkNumber: link.number, reason: redactText(reason!, 250), scheduledAhead: fresh.dues.filter(d => d.outcome === 'scheduled' && d.due >= istDay(op.at)).length }));
      return { link: { ...fresh, ...set } };
    });
  }
  // Fulfilled endowment rituals become performances of the endowment (system work: the sweep, and the ritual lead's "record now").
  async function recordPerformances(institution?: string, actor?: Operation) {
    const links = await store.find('ritualEndowmentLinks', institution ? { institution } : {}, 2000);
    let recorded = 0;
    for (const link of links) {
      const temple = await templeOf(link.institution);
      if (!(await settingsOf(temple)).settings.recordPerformanceOnFulfil) continue;
      for (const d of link.dues.filter(x => x.occurrenceId && !link.performed.some(p => p.occurrenceId === x.occurrenceId))) {
        const o = await store.get('ritualOccurrences', d.occurrenceId!);
        if (!o || o.status !== 'fulfilled' || !o.fulfilment) continue;
        const done = await store.transact(async tx => {
          const [fresh, e] = [await tx.get('ritualEndowmentLinks', link.id), await tx.get('endowments', link.endowmentId)];
          if (!fresh || !e || fresh.performed.some(p => p.occurrenceId === o.id)) return false;
          const at = tx.now(), iso = at.toISOString();
          const already = e.performances.some(p => p.on === o.day);
          if (!already) {
            const performances = [...e.performances, { on: o.day, by: o.fulfilment!.by, note: `Ritual ${o.number} fulfilled (${o.itemName}, ${link.number})`, at: iso }];
            if (!await tx.update('endowments', e.id, { version: e.version }, { performances, version: e.version + 1 })) throw new Retry();
          }
          if (!await tx.update('ritualEndowmentLinks', link.id, { version: fresh.version }, { performed: [...fresh.performed, { occurrenceId: o.id, day: o.day, at: iso }], version: fresh.version + 1 })) throw new Retry();
          const detail = { link: link.id, linkNumber: link.number, endowment: e.id, endowmentNumber: e.number, occurrence: o.id, occurrenceNumber: o.number, day: o.day, alreadyRecorded: already };
          await tx.append(actor ? event(actor, 'allowed', placeOf(link), link.id, detail, 'ritual.endowment.performance') : systemEvent('ritual.endowment.performance', link.institution, link.jurisdiction, link.id, at, detail));
          return true;
        }).catch(error => { if (error instanceof Retry) return false; throw error; });
        if (done) recorded++;
      }
    }
    return { recorded };
  }

  // ======================================== M11-03 seva materials (RX-4) ========================================
  async function setMaterial(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.materials.set');
    const { temple, place } = await core.ownTemple(op, [P.materialsProfile]);
    const S = (await gate(op, temple, place)).settings;
    const item = await sevaOf(temple, body.seva);
    const ing = typeof body.ingredient === 'string' && uuidPattern.test(body.ingredient) ? await store.get('ingredients', body.ingredient) : null;
    const qty = intOf(body.perPerformance, 0, 1_000_000);
    const invalid = !S.materialsTracked ? 'materials_not_tracked' : !item ? 'seva_not_found' : !ing || ing.institution !== temple.id || ing.status !== 'active' ? 'stores_item_not_found' : qty === null ? 'invalid_quantity' : null;
    if (invalid) return refuse(op, invalid, invalid === 'materials_not_tracked' ? 409 : invalid.endsWith('not_found') ? 404 : 400, place, item?.id ?? temple.id, { field: invalid });
    const key = temple.id + '|' + item!.id;
    return guarded(op, place, item!.id, async tx => {
      await activeIn(tx, temple.id, 'rituals');
      const doc = await tx.get('ritualMaterialProfiles', key), iso = op.at.toISOString();
      const materials = [...(doc?.materials ?? []).filter(m => m.ingredientId !== ing!.id), ...(qty ? [{ ingredientId: ing!.id, name: ing!.name, unit: ing!.unit, perPerformance: qty }] : [])]
        .sort((a, b) => a.name.localeCompare(b.name));
      const history = [...(doc?.history ?? []), entry(op.actor.personId, iso, qty ? 'material_set' : 'material_removed', { ingredient: ing!.code, perPerformance: qty! })];
      if (!doc) {
        const p: RitualMaterialProfile = { key, institution: temple.id, jurisdiction: temple.jurisdiction, itemId: item!.id, itemName: item!.name, materials, version: 1, updatedBy: op.actor.personId, updatedAt: iso, history, ...synthetic(op) };
        if (await tx.insert('ritualMaterialProfiles', p) === 'duplicate') throw new Retry();
      } else if (!await tx.update('ritualMaterialProfiles', key, { version: doc.version }, { materials, history, updatedBy: op.actor.personId, updatedAt: iso, version: doc.version + 1 })) throw new Retry();
      await tx.append(event(op, 'allowed', place, item!.id, { seva: item!.id, ingredient: ing!.id, ingredientCode: ing!.code, perPerformance: qty!, unit: ing!.unit }));
      return { profile: { key, itemId: item!.id, itemName: item!.name, materials } };
    });
  }
  async function issueMaterial(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'ritual.materials.issue');
    const { doc: occ, ref } = await load('ritualOccurrences', body.occurrence);
    await require(op, [P.issue], occ ? placeOf(occ) : null, ref);
    const o = occ!, place = placeOf(o), temple = await templeOf(o.institution);
    const S = (await gate(op, temple, place, o.id)).settings;
    const me = op.actor.personId, requestKey = keyOf(body), now = op.at;
    const ingredientId = typeof body.ingredient === 'string' && uuidPattern.test(body.ingredient) ? body.ingredient : null;
    const lot = typeof body.storesLot === 'string' && uuidPattern.test(body.storesLot) ? await store.get('storesLots', body.storesLot) : null;
    const quantity = intOf(body.quantity, 1, 1_000_000);
    const location = body.location === undefined || body.location === '' ? mainLocation : typeof body.location === 'string' && /^[a-z0-9][a-z0-9-]{1,23}$/.test(body.location) ? body.location : null;
    const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 5, 250);
    const profile = await store.get('ritualMaterialProfiles', o.institution + '|' + o.itemId);
    const material = profile?.materials.find(m => m.ingredientId === ingredientId);
    const invalid = !S.materialsTracked ? 'materials_not_tracked' : !requestKey ? 'request_key_required' : !material ? 'material_not_in_profile' : !lot || lot.institution !== o.institution ? 'stores_lot_not_found'
      : lot.ingredientId !== ingredientId ? 'stores_lot_item_mismatch' : !quantity ? 'invalid_quantity' : !location ? 'invalid_location' : note === null ? 'invalid_note' : null;
    if (invalid) return refuse(op, invalid, ['materials_not_tracked', 'material_not_in_profile', 'stores_lot_item_mismatch'].includes(invalid) ? 409 : invalid === 'stores_lot_not_found' ? 404 : 400, place, o.id, { field: invalid, occurrenceNumber: o.number });
    const print = fingerprint({ occurrence: o.id, ingredientId, lot: lot!.id, quantity, location, note: note ?? null });
    return guarded(op, place, o.id, async tx => {
      const [seen] = await tx.find('ritualMaterialIssues', { institution: o.institution, requestKey });
      if (seen) {
        if (seen.fingerprint !== print || seen.issuedBy !== me) throw new Refusal('request_key_reused', 409, { number: seen.number });
        await tx.append(event(op, 'allowed', place, seen.id, { issue: seen.id, issueNumber: seen.number, replayed: true }));
        return { issue: seen, replayed: true };
      }
      await activeIn(tx, o.institution, 'rituals');
      // Phase 8: once Procurement and Stores is active the ledger controls apply (src/ritual-materials.ts); the Batch 8 direct issue is for temples without Stores.
      if (((await tx.get('modules', o.institution + '|procurement'))?.state ?? 'not_requested') === 'active') throw new Refusal('use_stores_ledger_for_ritual_material', 409, { occurrenceNumber: o.number });
      const fresh = (await tx.get('ritualOccurrences', o.id))!;
      if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { occurrenceNumber: fresh.number, status: fresh.status });
      if (Date.parse(fresh.endsAt) <= now.getTime()) throw new Refusal('occurrence_ended', 409, { occurrenceNumber: fresh.number });
      if (Date.parse(fresh.startsAt) - S.issueBeforeStartHours * 3_600_000 > now.getTime()) throw new Refusal('too_early_to_issue', 409, { occurrenceNumber: fresh.number, startsAt: fresh.startsAt });
      const l = (await tx.get('storesLots', lot!.id))!;
      if (l.expiresOn && l.expiresOn < istDay(now)) throw new Refusal('stores_lot_expired', 409, { expiresOn: l.expiresOn });
      if (l.qc?.status === 'held' || l.qc?.status === 'failed') throw new Refusal(l.qc.status === 'held' ? 'stores_lot_qc_hold' : 'stores_lot_qc_failed', 409, { qc: l.qc.number });
      const atLocation = balancesOf(l)[location!] ?? 0;
      if (l.onHand < quantity! || atLocation < quantity!) throw new Refusal('insufficient_stores_stock', 409, { available: Math.min(l.onHand, atLocation), requested: quantity!, location: location! });
      const before = (await tx.find('ritualMaterialIssues', { occurrenceId: o.id, ingredientId: ingredientId! })).reduce((n, i) => n + i.quantity, 0);
      const overStandard = (before + quantity!) * 100 > material!.perPerformance * (100 + S.materialVariancePercent);
      if (overStandard && !note) throw new Refusal('note_required_over_standard', 409, { standard: material!.perPerformance, issued: before, requested: quantity! });
      const iso = now.toISOString(), id = randomUUID(), number = await numberFor(tx, o.institution, 'RMI');
      const onHand = l.onHand - quantity!;
      if (!await tx.update('storesLots', l.id, { version: l.version }, { onHand, status: onHand ? 'available' : 'depleted', ritualIssuedQty: (l.ritualIssuedQty ?? 0) + quantity!,
        ritualIssues: [...(l.ritualIssues ?? []), { issueId: id, number, occurrenceNumber: o.number, quantity: quantity!, at: iso }], version: l.version + 1,
        ...(l.locations || location !== mainLocation ? { locations: { ...balancesOf(l), [location!]: atLocation - quantity! } } : {}) })) throw new Retry();
      const issue: RitualMaterialIssue = { id, institution: o.institution, jurisdiction: o.jurisdiction, number, requestKey: requestKey!, fingerprint: print, occurrenceId: o.id, occurrenceNumber: o.number, itemId: o.itemId,
        ingredientId: ingredientId!, name: material!.name, unit: material!.unit, storesLotId: l.id, supplierLot: l.supplierLot, location: location!, quantity: quantity!, standardQty: material!.perPerformance, overStandard,
        ...(note ? { note } : {}), issuedBy: me, issuedRole: op.actor.assignment!.role, issuedAt: iso, ...synthetic(op) };
      if (await tx.insert('ritualMaterialIssues', issue) === 'duplicate') throw new Retry();
      await tx.append(event(op, 'allowed', place, id, { issue: id, issueNumber: number, occurrence: o.id, occurrenceNumber: o.number, storesLot: l.id, supplierLot: l.supplierLot, quantity: quantity!, unit: material!.unit,
        standard: material!.perPerformance, issuedBefore: before, overStandard, storesOnHand: onHand }));
      await tx.append(event(op, 'allowed', place, l.id, { lot: l.id, supplierLot: l.supplierLot, quantity: quantity!, toRitual: o.number, issueNumber: number, storesOnHand: onHand }, 'stores.issue.ritual'));
      return { issue, replayed: false };
    });
  }

  // ======================================== M11-03 promised versus performed (RX-5) ========================================
  async function figures(temple: TempleRecord, from: string, to: string, at: Date) {
    const CR = (await ritualSettingsFor(store, temple, production)).settings;
    const [occurrences, links, endowments] = await Promise.all([store.find('ritualOccurrences', { institution: temple.id, day: { $gte: from, $lte: to } }, 50000),
      store.find('ritualEndowmentLinks', { institution: temple.id }, 2000), store.find('endowments', { institution: temple.id }, 5000)]);
    const now = at.getTime();
    const stateOf = (o: RitualOccurrence) => o.status === 'fulfilled' ? 'fulfilled' : o.status === 'cancelled' ? 'cancelled'
      : Date.parse(o.endsAt) > now ? 'upcoming' : Date.parse(o.endsAt) + CR.fulfilmentWindowDays * 86_400_000 < now ? 'missed' : 'overdue';
    const bySeva = new Map<string, { itemId: string; itemName: string; promised: number; fulfilled: number; onBehalf: number; cancelled: number; overdue: number; missed: number; upcoming: number; cancelledBy: Record<string, number> }>();
    for (const o of occurrences) {
      const row = bySeva.get(o.itemId) ?? { itemId: o.itemId, itemName: o.itemName, promised: 0, fulfilled: 0, onBehalf: 0, cancelled: 0, overdue: 0, missed: 0, upcoming: 0, cancelledBy: {} };
      const st = stateOf(o);
      row.promised++; row[st]++;
      if (st === 'fulfilled' && o.fulfilment?.onBehalf) row.onBehalf++;
      if (st === 'cancelled') { const c = o.cancellation?.category ?? 'other'; row.cancelledBy[c] = (row.cancelledBy[c] ?? 0) + 1; }
      bySeva.set(o.itemId, row);
    }
    const sevaRows = [...bySeva.values()].sort((a, b) => a.itemName.localeCompare(b.itemName)).map(r => ({ ...r, due: r.promised - r.upcoming, rate: r.promised - r.upcoming ? Math.round(r.fulfilled * 1000 / (r.promised - r.upcoming)) / 10 : null }));
    const occById = new Map(occurrences.map(o => [o.id, o]));
    const linked = new Set(links.filter(l => l.status === 'active').map(l => l.endowmentId));
    const endowmentRows = [];
    for (const l of links) {
      const e = endowments.find(x => x.id === l.endowmentId);
      const since = l.createdAt.slice(0, 10) > from ? l.createdAt.slice(0, 10) : from, until = l.ended && l.ended.at.slice(0, 10) < to ? l.ended.at.slice(0, 10) : to;
      const days = since <= until ? obligationDays(l.obligation, since, until) : [];
      const dues = days.map(due => {
        const d = l.dues.find(x => x.due === due);
        const o = d?.occurrenceId ? occById.get(d.occurrenceId) ?? null : null;
        const performedOn = e?.performances.find(p => p.on === (d?.day ?? due))?.on ?? null;
        const state = o ? stateOf(o) : performedOn ? 'fulfilled' : d?.outcome === 'not_scheduled' ? 'not_scheduled' : due >= istDay(at) ? 'not_yet_scheduled' : 'missed';
        return { due, day: d?.day ?? null, occurrenceNumber: o?.number ?? d?.occurrenceNumber ?? null, state, reason: d?.reason ?? null, performanceRecorded: !!performedOn };
      });
      endowmentRows.push({ link: { id: l.id, number: l.number, status: l.status }, endowmentNumber: l.endowmentNumber, itemName: l.itemName, obligation: l.obligation.every === 'year' ? `every year on ${l.obligation.day}/${l.obligation.month}` : `every month on day ${l.obligation.day}`,
        dues, promised: dues.length, fulfilled: dues.filter(d => d.state === 'fulfilled').length, missed: dues.filter(d => ['missed', 'not_scheduled'].includes(d.state)).length,
        cancelled: dues.filter(d => d.state === 'cancelled').length, pending: dues.filter(d => ['upcoming', 'overdue', 'not_yet_scheduled'].includes(d.state)).length });
    }
    // Funded endowments with no active link: their obligation days in the window are promised and have no ritual behind them.
    const unlinked = endowments.filter(e => e.status === 'funded' && !linked.has(e.id)).map(e => ({ endowmentNumber: e.number, obligation: e.obligation.every, duesInWindow: obligationDays(e.obligation, from, to).length,
      performancesInWindow: e.performances.filter(p => p.on >= from && p.on <= to).length }));
    const sum = (k: 'promised' | 'fulfilled' | 'cancelled' | 'overdue' | 'missed' | 'upcoming' | 'onBehalf') => sevaRows.reduce((n, r) => n + r[k], 0);
    const totals = { promised: sum('promised'), fulfilled: sum('fulfilled'), onBehalf: sum('onBehalf'), cancelled: sum('cancelled'), overdue: sum('overdue'), missed: sum('missed'), upcoming: sum('upcoming'),
      endowmentDues: endowmentRows.reduce((n, r) => n + r.promised, 0), endowmentFulfilled: endowmentRows.reduce((n, r) => n + r.fulfilled, 0), endowmentMissed: endowmentRows.reduce((n, r) => n + r.missed, 0),
      unlinkedEndowments: unlinked.length, unlinkedDues: unlinked.reduce((n, r) => n + r.duesInWindow, 0) };
    return { sevaRows, endowmentRows, unlinked, totals: { ...totals, rate: totals.promised - totals.upcoming ? Math.round(totals.fulfilled * 1000 / (totals.promised - totals.upcoming)) / 10 : null } };
  }
  function windowOf(query: { from?: string | null; to?: string | null }, today: string, max: number) {
    const from = validDay(query.from) ? query.from : addDays(today, -30), to = validDay(query.to) ? query.to : today;
    return { from, to, invalid: to < from ? 'invalid_window' : addDays(from, max) < to ? 'window_too_long' : null };
  }
  async function report(session: string, query: { from?: string | null; to?: string | null } = {}) {
    const op = await operation(session, 'ritual.report.performed');
    const { temple, place } = await core.ownTemple(op, readers, true);
    const eff = await settingsOf(temple);
    const today = istDay(op.at), w = windowOf(query, today, eff.settings.reportMaxDays);
    if (w.invalid) return refuse(op, w.invalid, 400, place, temple.id);
    const f = await figures(temple, w.from, w.to, op.at);
    await store.record(event(op, 'allowed', place, temple.id, { from: w.from, to: w.to, promised: f.totals.promised, fulfilled: f.totals.fulfilled, missed: f.totals.missed, endowmentDues: f.totals.endowmentDues }));
    const csv = toCsv([['section', 'seva_or_endowment', 'promised', 'fulfilled', 'on_behalf', 'cancelled', 'overdue', 'missed', 'upcoming', 'rate_percent'],
      ...f.sevaRows.map(r => ['seva', r.itemName, r.promised, r.fulfilled, r.onBehalf, r.cancelled, r.overdue, r.missed, r.upcoming, r.rate ?? '']),
      ...f.endowmentRows.flatMap(r => r.dues.map(d => ['endowment-due', `${r.endowmentNumber} ${r.itemName} ${d.due}`, 1, d.state === 'fulfilled' ? 1 : 0, '', d.state === 'cancelled' ? 1 : 0, d.state === 'overdue' ? 1 : 0,
        ['missed', 'not_scheduled'].includes(d.state) ? 1 : 0, ['upcoming', 'not_yet_scheduled'].includes(d.state) ? 1 : 0, d.state])),
      ...f.unlinked.map(u => ['unlinked-endowment', u.endowmentNumber, u.duesInWindow, u.performancesInWindow, '', '', '', '', '', ''])]);
    return { temple: { id: temple.id, name: temple.name }, from: w.from, to: w.to, today, ...f, csv, csvSha256: createHash('sha256').update(csv).digest('hex'), rules: eff.sources, missing: eff.missing, productionReady: eff.productionReady };
  }

  // Ministry read scope: state and (when set) jurisdiction of an oversight reader.
  const ministryScope = (op: Operation): RegistryScope | null => {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => P.ministry.includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  };
  async function ministry(session: string, query: { from?: string | null; to?: string | null } = {}) {
    const op = await operation(session, 'ritual.report.ministry');
    const scope = ministryScope(op);
    if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
    const temples = (await options.registry.list(scope)).filter(t => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction));
    const today = istDay(op.at);
    const rows = [];
    for (const t of temples) {
      const eff = await settingsOf(t);
      const w = windowOf(query, today, eff.settings.reportMaxDays);
      if (w.invalid) return refuse(op, w.invalid, 400);
      const f = await figures(t, w.from, w.to, op.at);
      // Counts only: no priests, donors, notes or endowment numbers; seva names only when RX-5 allows.
      rows.push({ temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode }, from: w.from, to: w.to, totals: f.totals, rulesMissing: eff.missing,
        sevas: eff.settings.ministryShowsSevaNames ? f.sevaRows.map(r => ({ itemName: r.itemName, promised: r.promised, fulfilled: r.fulfilled, cancelled: r.cancelled, missed: r.missed, overdue: r.overdue, rate: r.rate })) : [] });
    }
    await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
    return { scope, today, rows };
  }

  // ======================================== Overview (the page) ========================================
  async function overview(session: string) {
    const op = await operation(session, 'ritual.operations.read');
    const { temple, place } = await core.ownTemple(op, [...readers, P.ownStatements], true);
    const eff = await settingsOf(temple), S = eff.settings;
    const CR = (await ritualSettingsFor(store, temple, production)).settings;
    const me = op.actor.personId, at = op.at, today = istDay(at);
    const full = fullReader(op, place);
    const statementsAll = (await store.find('ritualStatements', { institution: temple.id }, 2000)).sort((a, b) => b.preparedAt.localeCompare(a.preparedAt));
    const statements = full ? statementsAll : statementsAll.filter(s => s.priestId === me);
    const can2 = { windows: can(op, P.windows, place), rateDraft: can(op, P.rateDraft, place), rateApprove: can(op, P.rateApprove, place, readAs(op)), prepare: can(op, P.statementPrepare, place),
      release: can(op, P.payoutRelease, place), endowment: can(op, P.endowment, place), materials: can(op, P.materialsProfile, place), issue: can(op, P.issue, place) };
    await store.record(event(op, 'allowed', place, temple.id, { scope: full ? 'temple' : 'own-statements', statements: statements.length }));
    if (!full) return { temple, today, me, full, settings: S, rules: eff.sources, missing: eff.missing, productionReady: eff.productionReady, statements, can: can2, above: [] as string[],
      windows: [], rates: [], links: [], profiles: [], issues: [], upcoming: [], forecast: [], sevas: [], priests: [], endowments: [], ingredients: [], lots: [], payoutAvailable: !!options.payout, journal: [] };
    const [days, rates, links, profiles, issues, upcomingOcc, endowments, ingredients, lots, journal] = await Promise.all([
      store.find('ritualDays', { institution: temple.id, day: { $gte: today, $lte: addDays(today, CR.blackoutHorizonDays) } }, 2000),
      store.find('ritualRates', { institution: temple.id }, 2000), store.find('ritualEndowmentLinks', { institution: temple.id }, 2000), store.find('ritualMaterialProfiles', { institution: temple.id }, 2000),
      store.find('ritualMaterialIssues', { institution: temple.id }, 5000), store.find('ritualOccurrences', { institution: temple.id, status: 'scheduled', day: { $gte: today, $lte: addDays(today, 13) } }, 5000),
      store.find('endowments', { institution: temple.id }, 2000), store.find('ingredients', { institution: temple.id, status: 'active' }, 2000), store.find('storesLots', { institution: temple.id, status: 'available' }, 2000),
      store.find('ritualJournal', { institution: temple.id }, 500)]);
    const upcoming = upcomingOcc.filter(o => Date.parse(o.endsAt) > at.getTime()).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    // Forecast: materials the scheduled rituals of the next 14 days need, against what has been issued for them and what stores hold.
    const need = new Map<string, { ingredientId: string; name: string; unit: string; required: number; issued: number; onHand: number; rituals: number }>();
    for (const o of upcoming) {
      const p = profiles.find(x => x.itemId === o.itemId);
      for (const m of p?.materials ?? []) {
        const row = need.get(m.ingredientId) ?? { ingredientId: m.ingredientId, name: m.name, unit: m.unit, required: 0, issued: 0, onHand: lots.filter(l => l.ingredientId === m.ingredientId).reduce((n, l) => n + l.onHand, 0), rituals: 0 };
        row.required += m.perPerformance; row.rituals++;
        row.issued += issues.filter(i => i.occurrenceId === o.id && i.ingredientId === m.ingredientId).reduce((n, i) => n + i.quantity, 0);
        need.set(m.ingredientId, row);
      }
    }
    // Pending rates and prepared statements above this person's limit (they hold the power, not at this amount): the Executive Officer decides them.
    const over = (permission: string, by: string, amountMinor: number) => by !== me && can(op, permission, place, { initiatorPersonId: by, amountMinor: 0 }) && !can(op, permission, place, { initiatorPersonId: by, amountMinor });
    const above = [...rates.filter(r => r.status === 'pending' && over(P.rateApprove, r.proposedBy, r.amountMinor)).map(r => r.id),
      ...statements.filter(x => x.status === 'prepared' && x.priestId !== me && over(P.statementApprove, x.preparedBy, x.amountMinor)).map(x => x.id)];
    return { temple, today, me, full, settings: S, rules: eff.sources, missing: eff.missing, productionReady: eff.productionReady, can: can2, above, payoutAvailable: !!options.payout,
      windows: days.filter(d => (d.windows ?? []).length).sort((a, b) => a.day.localeCompare(b.day)).map(d => ({ day: d.day, blackout: !!d.blackout, windows: d.windows! })),
      rates: rates.sort((a, b) => b.proposedAt.localeCompare(a.proposedAt)), statements, links: links.sort((a, b) => a.number.localeCompare(b.number)), profiles, upcoming,
      issues: issues.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)).slice(0, 50), forecast: [...need.values()].map(r => ({ ...r, short: Math.max(0, r.required - r.issued - r.onHand) })),
      sevas: await sevas(temple), priests: can2.prepare ? await holders(temple, at, ['ritual.fulfil']) : [], endowments: endowments.filter(e => e.status === 'funded').map(e => ({ id: e.id, number: e.number, obligation: e.obligation })),
      ingredients: ingredients.map(i => ({ id: i.id, code: i.code, name: i.name, unit: i.unit })), lots: lots.filter(l => !(l.qc?.status === 'held' || l.qc?.status === 'failed')).map(l => ({ id: l.id, ingredientId: l.ingredientId, supplierLot: l.supplierLot, onHand: l.onHand, expiresOn: l.expiresOn ?? null })),
      journal: journal.sort((a, b) => b.postedAt.localeCompare(a.postedAt)).slice(0, 20) };
  }
  async function statement(session: string, id: string) {
    const op = await operation(session, 'ritual.remuneration.read');
    const { doc, ref } = await load('ritualStatements', id);
    const place = doc ? placeOf(doc) : null;
    if (!doc || !place || !(fullReader(op, place) || (can(op, P.ownStatements, place) && doc.priestId === op.actor.personId))) return refuse(op, 'permission_denied', 403, place ?? undefined, place ? ref : undefined);
    await store.record(event(op, 'allowed', place, doc.id, { statement: doc.id, statementNumber: doc.number }));
    return { statement: doc, events: fullReader(op, place) ? await lineage(doc.institution, new Set([doc.id])) : [] };
  }

  return {
    family: ritualOpsFamily, declareWindow, decideWindow, liftWindow, proposeRate, decideRate, prepareStatement, decideStatement, releasePayout, attempt, linkEndowment, generate, endLink,
    async recordNow(session: string) {
      const op = await operation(session, 'ritual.endowment.record');
      const { temple, place } = await core.ownTemple(op, [P.endowment]);
      await gate(op, temple, place);
      const r = await recordPerformances(temple.id, op);
      await store.record(event(op, 'allowed', place, temple.id, { recorded: r.recorded }));
      return r;
    },
    setMaterial, issueMaterial, report, ministry, overview, statement,
    // Preview of a statement before it is prepared (accountant): the lines and exclusions as they stand now.
    async preview(session: string, query: { priest?: string | null; month?: string | null }) {
      const op = await operation(session, 'ritual.remuneration.preview');
      const { temple } = await core.ownTemple(op, [P.statementPrepare]);
      const S = (await settingsOf(temple)).settings;
      if (!query.priest || !personPattern.test(query.priest) || !query.month || !monthPattern.test(query.month)) return { lines: [], excluded: [], amountMinor: 0 };
      const r = await statementLines(store as unknown as HospitalityTx, temple, query.priest, query.month, S);
      return { ...r, amountMinor: r.lines.reduce((n, l) => n + l.amountMinor, 0) };
    },
    // Background work: payouts due and endowment performances.
    async sweep() { return { payouts: await sweepPayouts(), performances: await recordPerformances() }; },
    // Reconciliation used by the Mongo check: paid statements equal the provider ledger and the journal; one claim per paid ritual.
    async reconcile(institution: string) {
      const [statements, journal, claims] = await Promise.all([store.find('ritualStatements', { institution }, 5000), store.find('ritualJournal', { institution }, 5000), store.find('ritualPayClaims', { institution }, 50000)]);
      const paid = statements.filter(s => s.status === 'paid');
      const ledger = (options.payout as PayoutSeam | undefined)?.payments;
      return { paid: paid.length, paidMinor: paid.reduce((n, s) => n + s.amountMinor, 0), journalMinor: journal.reduce((n, e) => n + e.totalMinor, 0),
        journalEqualsPaid: journal.length === paid.length && paid.every(s => journal.some(e => e.sourceKey === 'remuneration:' + s.id && e.totalMinor === s.amountMinor)),
        claimsMatchLines: statements.filter(s => s.status !== 'rejected').every(s => s.lines.every(l => claims.some(c => c.key === l.occurrenceId && c.live && c.statementId === s.id))),
        ...(ledger ? { providerLedgerEqualsPaid: paid.every(s => ledger.get(s.id)?.amountMinor === s.amountMinor && ledger.get(s.id)?.reference === s.payout?.reference) } : {}) };
    },
  };
}
export type RitualOps = ReturnType<typeof makeRitualOps>;
export { blackoutCategoryLabels, cancelCategoryLabels };

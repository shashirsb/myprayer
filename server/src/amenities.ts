// Pilgrim Amenities (Module 14): amenity points, fees, custody and deposits.
//
// The executive officer registers amenity points of the temple (footwear stands, cloak rooms, phone deposits, bathing ghats, rest halls, tonsure
// halls, parking lots, vehicle-service desks) with their counter station, capacity and hours; fees apply only once a different person with tariff
// approval power approves them (AM-1). Counter attendants work only at the station of the point (the station-bound counter permission); at deposit
// points only the attendant in custody records deposits and returns (AM-6), and custody changes hands by a counted handover or a supervisor's
// takeover. A deposit gets a token and a check code that is never stored (AM-2); phones are sealed (AM-3); lost tokens are released only by a
// supervisor who did not record the claim (AM-4); uncollected deposits become unclaimed and are disposed of only on an approved decision (AM-5).
// The other services (bathing and rest, tonsure, parking, vehicle services, routes, reads and the Ministry view) are in src/amenities-ops.ts.
//
// Rules are the AM-1 … AM-12 settings (src/amenities-policy.ts) for the temple's district; in production every write is refused until the
// department has decided all of them. Every allowed and refused action writes an evidence event on the shared chain; points are fenced by version
// (occupancy, custody and fees change only at the version read); request keys make retries idempotent.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Account } from './access.ts';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { Refusal, Retry, addDays, hospitalityCore, keyPattern, text, timePattern, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { AmenityDeposit, AmenityFee, AmenityHandover, AmenityPayment, AmenityPoint, HistoryEntry, HospitalityJournalEntry, HospitalityStore, HospitalityTx } from './hospitality-store.ts';
import type { TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import type { Assignment } from './roles.ts';
import { amenityKindLabels, amenityPending, amenityPolicy, amenitySettings, audienceLabels, depositKinds, disposalLabels, vehicleClassLabels, visitKinds } from './amenities-policy.ts';
import type { AmenitySettings } from './amenities-policy.ts';
import type { RefundProvider } from './refund-provider.ts';
import type { DevoteeNotices } from './devotee-notices.ts';
import { istDay } from './settlement.ts';

export type AmenityWorkforce = (institution: string) => Promise<Pick<Account, 'personId' | 'enabled' | 'assignments'>[]>;
export type AmenityOptions = HospitalityOptions & { evidenceLog?: { all(): Promise<EvidenceEvent[]> }; workforce?: AmenityWorkforce; grievanceKey?: Buffer; refunds?: RefundProvider;
  // SH-03: devotee SMS with consent (present only where an SMS delivery adapter is configured).
  notices?: DevoteeNotices };

export const P = amenityPolicy.permissions;
const HOUR = 3_600_000;
export const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
export const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>): HistoryEntry => ({ at, by, action, ...(detail ? { detail } : {}) });
export const codePattern = /^[A-Z0-9][A-Z0-9-]{1,15}$/;
export const systemActor = 'system:amenities';
export const intOf = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && /^\d{1,7}$/.test(v.trim()) ? Number(v.trim()) : null;
export const flag = (v: unknown) => v === true || v === 'true' || v === 'on' || v === 'yes';
export const lines = (v: unknown, max = 40) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\r?\n|;/) : []).map(x => String(x).trim()).filter(Boolean).slice(0, max);
const dateOf = (v: Date | string | undefined) => v === undefined ? undefined : new Date(v);
export const current = (a: Assignment, now: Date) => !a.revoked && dateOf(a.validFrom)! <= now && (!a.validUntil || dateOf(a.validUntil)! > now);
export const isDeposit = (kind: string) => (depositKinds as readonly string[]).includes(kind);
export const isVisit = (kind: string) => (visitKinds as readonly string[]).includes(kind);
// Fee units per kind: footwear per token, baggage and phones per item, facilities and tonsure per person, parking per vehicle of a class.
export const unitsOf = (p: Pick<AmenityPoint, 'kind' | 'classes'>): string[] => p.kind === 'parking' ? Object.keys(p.classes ?? {}) : p.kind === 'footwear' ? ['token']
  : p.kind === 'baggage' || p.kind === 'phone' ? ['item'] : p.kind === 'vehicle' ? [] : ['person'];
export const feeOf = (p: Pick<AmenityPoint, 'fees'>, unit: string): AmenityFee | null => p.fees.filter(f => f.unit === unit).sort((a, b) => b.version - a.version)[0] ?? null;
// Registration numbers are kept in one canonical form (letters and digits) and shown masked to everyone but the counter.
export const plateOf = (v: unknown) => { const x = typeof v === 'string' ? v.toUpperCase().replace(/[\s.-]/g, '') : ''; return /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}$/.test(x) || /^\d{2}BH\d{4}[A-Z]{1,2}$/.test(x) ? x : null; };
export const maskPlate = (plate: string) => plate.slice(0, 2) + '•'.repeat(Math.max(plate.length - 6, 1)) + plate.slice(-4);
export const maskPhoneNumber = (phone: string) => phone.slice(0, 2) + '••••••' + phone.slice(-2);
export const rupees = (minor: number) => '₹' + (minor / 100).toFixed(minor % 100 ? 2 : 0);

export function makeAmenityContext(store: HospitalityStore, access: FundAccess, options: AmenityOptions) {
  const core = hospitalityCore(store, access, options);
  const { refuse, can, reasonFor } = core;
  const production = !!options.production;
  // Check codes (AM-2): HMAC of the deposit id under a key derived from the temple deployment's secret (never stored, derived again to verify).
  const key = options.grievanceKey ? createHmac('sha256', options.grievanceKey).update('myprayer-amenity-claim-key').digest() : randomBytes(32);
  const checkCode = (depositId: string, digits: number) => {
    const mac = createHmac('sha256', key).update('myprayer-amenity-claim|' + depositId).digest();
    return [...mac.subarray(0, digits)].map(b => String(b % 10)).join('');
  };
  const codeMatches = (depositId: string, digits: number, given: unknown) => {
    const a = Buffer.from(checkCode(depositId, digits)), b = Buffer.from(typeof given === 'string' ? given.replace(/\s/g, '').slice(0, 12) : '');
    return a.length === b.length && timingSafeEqual(a, b);
  };
  const settingsOf = async (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'>) => {
    const approved = await store.find('rules', { scopeKey: t.stateScope + '|' + t.jurisdiction, status: 'approved' }, 500);
    return amenitySettings(approved.filter(v => v.rule.startsWith('AM-')), production);
  };
  const templeOf = async (institution: string) => (await options.registry.temple(institution))!;
  const numberFor = async (tx: HospitalityTx, institution: string, series: 'AMP' | 'ADP' | 'AHO' | 'AVS' | 'ATN' | 'APK' | 'AVC' | 'AVB' | 'ART') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'AMENITY-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  // Production gate (AM-1 … AM-12): every write is refused until the department has decided every rule for this district.
  async function gate(op: Operation, temple: Pick<TempleRecord, 'id' | 'stateScope' | 'jurisdiction'>, place: Place) {
    const s = await settingsOf(temple);
    if (production && !s.productionReady) return refuse(op, 'amenity_rules_pending', 409, place, temple.id, { missing: s.missing.join(',') });
    return s;
  }
  // The counter attendant of this point: the station-bound counter permission at exactly the point's station (refused as counter_mismatch for
  // an attendant of another counter of the same temple, as ticket printing does).
  const atCounter = (op: Operation, p: Pick<AmenityPoint, 'institution' | 'jurisdiction' | 'station'>) => can(op, P.operate, core.placeOf(p), { station: p.station });
  async function counter(op: Operation, p: AmenityPoint) {
    if (atCounter(op, p)) return;
    const place = core.placeOf(p);
    const sameTemple = !!op.actor.assignment && op.actor.assignment.institution === p.institution && grantedPermissions(op.actor.assignment).includes(P.operate);
    return refuse(op, sameTemple ? 'counter_mismatch' : reasonFor(op, [P.operate], place), 403, sameTemple ? place : undefined, sameTemple ? p.id : undefined);
  }
  const custodian = (op: Operation, p: AmenityPoint) => !!p.custodian && p.custodian.personId === op.actor.personId && p.custodian.assignmentId === op.actor.assignment?.id;
  async function loadPoint(id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('amenityPoints', id) : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  // A point for an action: the record must be of a temple the actor may act on with one of `permissions` (another temple's record answers like a
  // missing one), then the production gate. `counterOnly` checks the station-bound counter permission instead.
  async function pointFor(op: Operation, id: unknown, permissions: string[] | 'counter', extra?: Record<string, unknown>) {
    const { doc, ref } = await loadPoint(id);
    if (permissions === 'counter') {
      if (!doc || doc.institution !== op.actor.assignment?.institution) return refuse(op, doc ? reasonFor(op, [P.operate], core.placeOf(doc)) : 'point_not_found', doc ? 403 : 404, undefined, undefined, { ref: ref ?? '' });
      await counter(op, doc);
    } else await core.require(op, permissions, doc ? core.placeOf(doc) : null, ref, extra);
    const p = doc!, place = core.placeOf(p), temple = await templeOf(p.institution);
    const eff = await gate(op, temple, place);
    return { p, place, temple, eff, s: eff.settings };
  }
  // People of the temple by what they may do (current assignments only): attendants per station, supervisors, barbers and priests (performers).
  async function people(temple: TempleRecord, at: Date) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    const resource = { institution: temple.id, jurisdiction: temple.jurisdiction };
    const out = { attendants: [] as { personId: string; assignmentId: string; station: string }[], supervisors: new Set<string>(), performers: new Set<string>() };
    for (const account of staff) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== temple.id || !current(a, at) || assignmentWorkspace(a.role) !== 'temple') continue;
        const ok = (p: string, extra: Record<string, unknown> = {}) => grantedPermissions(a).includes(p) && !!roleDecision(a, p, { ...resource, ...extra }, account.personId, at);
        if (a.station && ok(P.operate, { station: a.station })) out.attendants.push({ personId: account.personId, assignmentId: a.id, station: a.station });
        if (ok(P.supervise)) out.supervisors.add(account.personId);
        if (ok(P.perform)) out.performers.add(account.personId);
      }
    }
    return { attendants: out.attendants.sort((a, b) => a.personId.localeCompare(b.personId) || a.assignmentId.localeCompare(b.assignmentId)), supervisors: [...out.supervisors].sort(), performers: [...out.performers].sort() };
  }
  // The point changes only at the version read (racing writers re-check occupancy, custody and fees).
  async function freshPoint(tx: HospitalityTx, id: string, expected?: number | null) {
    const p = await tx.get('amenityPoints', id);
    if (!p) throw new Refusal('point_not_found', 404);
    if (expected !== undefined && expected !== null && expected !== p.version) throw new Refusal('point_changed_meanwhile', 409, { version: p.version });
    return p;
  }
  async function savePoint(tx: HospitalityTx, p: AmenityPoint, set: Partial<AmenityPoint>, action: string, by: string, at: string, detail?: Record<string, string | number | boolean>, unset?: string[]) {
    const next = { ...set, version: p.version + 1, history: [...p.history, entry(by, at, action, detail)].slice(-200) };
    if (!await tx.update('amenityPoints', p.id, { version: p.version }, next, unset)) throw new Retry();
    const out = { ...p, ...next } as AmenityPoint;
    for (const k of unset ?? []) delete (out as Record<string, unknown>)[k];
    return out;
  }
  // The fee for `quantity` units at this point (0 when no approved fee) and the recorded-offline payment it needs (AM-1).
  function charge(p: AmenityPoint, unit: string, quantity: number, body: Record<string, unknown>, s: AmenitySettings): AmenityPayment | null | { invalid: string } {
    const fee = feeOf(p, unit);
    if (!fee || fee.amountMinor === 0) return body.payment && typeof body.payment === 'object' && (body.payment as Record<string, unknown>).mode ? { invalid: 'payment_not_expected' } : null;
    const amountMinor = fee.amountMinor * quantity;
    const paid = core.parsePayment(body, s.paymentModes as never, amountMinor);
    if (paid && 'invalid' in paid) return paid;
    return { amountMinor, feeVersion: fee.version, ...(paid ? { mode: paid.mode, ...(paid.reference ? { reference: paid.reference } : {}) } : {}) };
  }
  const lineageEvents = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} }))
    : null;
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome: 'allowed', institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion, detail } as EvidenceInput);
  const facts = (p: Pick<AmenityPoint, 'id' | 'number' | 'code' | 'kind'>) => ({ point: p.id, pointNumber: p.number, pointCode: p.code, kind: p.kind });
  const requestKeyOf = (body: Record<string, unknown>) => typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
  // The temple an actor works at (temple workspace) with the place.
  async function myTemple(op: Operation) {
    const a = op.actor.assignment;
    const temple = a && assignmentWorkspace(a.role) === 'temple' ? await options.registry.temple(a.institution) : null;
    if (!temple) return refuse(op, a ? reasonFor(op, [...P.read, P.operate, P.perform]) : 'assignment_required', 403);
    return { temple, place: { id: temple.id, jurisdiction: temple.jurisdiction } as Place };
  }
  return { store, core, options, production, checkCode, codeMatches, settingsOf, templeOf, numberFor, gate, atCounter, counter, custodian, loadPoint, pointFor, people, freshPoint, savePoint,
    charge, lineageEvents, systemEvent, facts, requestKeyOf, myTemple };
}
export type AmenityCtx = ReturnType<typeof makeAmenityContext>;

// ---- Fee posting to the temple journal (pre-GCP batch 1; Module 14 "fee posting to the temple journal") ----
// Every charged amenity service posts one balanced double-entry entry in the SAME transaction as the record that charges it: cash on hand
// (cash) or bank/UPI/card clearing (other modes) is debited, pilgrim amenity fee income credited. The source key is unique per temple
// (amenityJournal unique index), so a retried or replayed request never posts twice and a rolled-back change leaves no entry. Account codes are
// DEMO defaults, labelled as such, until the departmental chart of accounts is supplied (FX-1); nothing is exported or posted to a live ledger.
export const amenityAccounts = {
  cash: { code: '1105-DEMO', name: 'Cash on hand (demo default)' },
  bank: { code: '1110-DEMO', name: 'Bank, UPI and card in clearing (demo default)' },
  amenityIncome: { code: '4530-DEMO', name: 'Pilgrim amenity fees (demo default)' },
  refundsPayable: { code: '2410-DEMO', name: 'Amenity refunds payable (demo default)' },
} as const;
type AmenityAccount = keyof typeof amenityAccounts;
// A balanced two-line entry in the amenity journal (debit `dr`, credit `cr`), unique per temple and source key.
export async function postAmenityEntry(tx: HospitalityTx, src: { institution: string; jurisdiction?: string; id: string; number: string; synthetic?: boolean }, sourceKey: string,
  kind: string, dr: AmenityAccount, cr: AmenityAccount, amountMinor: number, by: string, at: Date, refs: Record<string, string> = {}): Promise<HospitalityJournalEntry> {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new Error('amenity_ledger_invalid_amount');
  const e: HospitalityJournalEntry = { id: randomUUID(), institution: src.institution, ...(src.jurisdiction ? { jurisdiction: src.jurisdiction } : {}), sourceKey, kind, module: 'amenities',
    businessDay: istDay(at), postedAt: at.toISOString(), postedBy: by, totalMinor: amountMinor, memo: kind.replaceAll('_', ' ') + ' ' + src.number, mapVersion: amenityAccountsMapVersion,
    lines: [{ account: amenityAccounts[dr].code, name: amenityAccounts[dr].name, debitMinor: amountMinor, creditMinor: 0 }, { account: amenityAccounts[cr].code, name: amenityAccounts[cr].name, debitMinor: 0, creditMinor: amountMinor }],
    refs: { source: src.id, number: src.number, ...refs }, ...(src.synthetic ? { synthetic: true } : {}) };
  if (await tx.insert('amenityJournal', e) === 'duplicate') throw new Retry();
  return e;
}
export const amenityAccountsMapVersion = 'amenities-demo-default';
export async function postAmenityFee(tx: HospitalityTx, src: { institution: string; jurisdiction?: string; id: string; number: string; synthetic?: boolean },
  fee: AmenityPayment | undefined, kind: string, by: string, at: Date, settings: { postFeesToJournal?: boolean }): Promise<HospitalityJournalEntry | null> {
  // AM-1 postFeesToJournal (proposed true, departmental decision pending); settings recorded before the parameter existed post too.
  if (settings.postFeesToJournal === false || !fee || !fee.amountMinor || !fee.mode) return null;
  if (!Number.isSafeInteger(fee.amountMinor) || fee.amountMinor < 0) throw new Error('amenity_ledger_invalid_amount');
  const holding = fee.mode === 'cash' ? amenityAccounts.cash : amenityAccounts.bank;
  const lines = [{ account: holding.code, name: holding.name, debitMinor: fee.amountMinor, creditMinor: 0 },
    { account: amenityAccounts.amenityIncome.code, name: amenityAccounts.amenityIncome.name, debitMinor: 0, creditMinor: fee.amountMinor }];
  const e: HospitalityJournalEntry = { id: randomUUID(), institution: src.institution, ...(src.jurisdiction ? { jurisdiction: src.jurisdiction } : {}), sourceKey: 'amenity-fee|' + src.id,
    kind, module: 'amenities', businessDay: istDay(at), postedAt: at.toISOString(), postedBy: by, lines, totalMinor: fee.amountMinor,
    refs: { source: src.id, number: src.number, mode: fee.mode, feeVersion: String(fee.feeVersion) }, memo: 'Amenity fee ' + src.number, mapVersion: amenityAccountsMapVersion,
    ...(src.synthetic ? { synthetic: true } : {}) };
  if (await tx.insert('amenityJournal', e) === 'duplicate') throw new Retry();
  return e;
}

export function makeAmenities(store: HospitalityStore, access: FundAccess, options: AmenityOptions) {
  const ctx = makeAmenityContext(store, access, options);
  return { ctx, ...makePoints(ctx), ...makeDeposits(ctx) };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Points: registration, changes, opening and closing, fees (AM-1), the barber roster (AM-8).
function makePoints(ctx: AmenityCtx) {
  const { store, core, templeOf, numberFor, gate, pointFor, people, freshPoint, savePoint, facts, requestKeyOf } = ctx;
  const { operation, event, refuse, guarded, synthetic, activeIn, placeOf } = core;
  const hhmm = (v: unknown) => typeof v === 'string' && timePattern.test(v.trim()) ? v.trim() : null;
  // Parking capacities per class from "car:40, two-wheeler:200" or { car: 40 }.
  function classesOf(v: unknown, allowed: string[]): Record<string, number> | null {
    const pairs = typeof v === 'string' ? v.split(/[,\n;]/).map(x => x.split(':').map(y => y.trim())).filter(x => x[0]) : v && typeof v === 'object' ? Object.entries(v as Record<string, unknown>).map(([k, n]) => [k, String(n)]) : [];
    const out: Record<string, number> = {};
    for (const [k, n] of pairs) { const c = intOf(n); if (!allowed.includes(k) || c === null || c < 1 || c > 20000 || out[k]) return null; out[k] = c; }
    return Object.keys(out).length ? out : null;
  }
  const kinds = amenityKindLabels.map(([k]) => k);
  return {
    // ---- Register a point (AM-1): executive officer; temple-unique code; the counter station staff must hold to work it. Starts closed. ----
    async registerPoint(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.point.register');
      const { temple, place } = await core.ownTemple(op, [P.configure]);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = requestKeyOf(body);
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
      const kind = typeof body.kind === 'string' && kinds.includes(body.kind) ? body.kind : null;
      const name = text(body.name, 3, 80), location = text(body.location, 3, 120), reason = text(body.reason, 5, 250);
      const station = typeof body.station === 'string' && /^[a-z0-9][a-z0-9-]{2,39}$/.test(body.station.trim()) ? body.station.trim() : null;
      const classes = kind === 'parking' ? classesOf(body.classes, s.vehicleClasses) : null;
      const capacity = kind === 'parking' ? Object.values(classes ?? {}).reduce((a, b) => a + b, 0) : kind === 'vehicle' ? 1 : intOf(body.capacity);
      const opens = hhmm(body.opens), closes = hhmm(body.closes);
      const audience = typeof body.audience === 'string' && audienceLabels.some(([k]) => k === body.audience) ? body.audience : 'all';
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_point_code' : !kind ? 'invalid_point_kind' : kind === 'phone' && !s.phonesAccepted ? 'phones_not_accepted' : !name ? 'name_required'
        : !location ? 'location_required' : !station ? 'invalid_station' : kind === 'parking' && !classes ? 'invalid_vehicle_classes' : capacity === null || capacity < 1 || capacity > 20000 ? 'invalid_capacity'
        : !opens || !closes || closes <= opens ? 'invalid_hours' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const print = fingerprint({ code, kind, name, location, station, capacity, classes, opens, closes, audience });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'amenities', ['not_requested', 'suspended']);
        const [existing] = await tx.find('amenityPoints', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.createdBy !== op.actor.personId || fingerprint({ code: existing.code, kind: existing.kind, name: existing.name, location: existing.location, station: existing.station, capacity: existing.capacity,
            classes: existing.classes ?? null, opens: existing.opens, closes: existing.closes, audience: existing.audience }) !== print) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { ...facts(existing), replayed: true }));
          return { point: existing, replayed: true };
        }
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, temple.id, 'AMP');
        const p: AmenityPoint = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, code: code!, requestKey: requestKey!, kind: kind!, name: name!, location: location!, station: station!,
          capacity: capacity!, ...(classes ? { classes, classOccupancy: Object.fromEntries(Object.keys(classes).map(k => [k, 0])) } : {}), audience, accessible: flag(body.accessible), opens: opens!, closes: closes!,
          status: 'closed', occupancy: 0, fees: [], version: 1, history: [entry(op.actor.personId, at, 'registered', { capacity: capacity! })], createdBy: op.actor.personId, createdAt: at, ...synthetic(op) };
        if (await tx.insert('amenityPoints', p) === 'duplicate') throw new Refusal('point_code_taken', 409, { code: code! });
        await tx.append(event(op, 'allowed', place, p.id, { ...facts(p), station: station!, capacity: capacity!, opens: opens!, closes: closes!, name: redactText(name!), reason: redactText(reason!) }));
        return { point: p, replayed: false };
      });
    },
    // ---- Change capacity, hours or details (never below what is in use now). ----
    async updatePoint(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.point.update');
      const { p, place, s } = await pointFor(op, body.point, [P.configure]);
      const name = body.name === undefined ? p.name : text(body.name, 3, 80), location = body.location === undefined ? p.location : text(body.location, 3, 120), reason = text(body.reason, 5, 250);
      const classes = p.kind === 'parking' ? (body.classes === undefined ? p.classes! : classesOf(body.classes, s.vehicleClasses)) : null;
      const capacity = p.kind === 'parking' ? Object.values(classes ?? {}).reduce((a, b) => a + b, 0) : p.kind === 'vehicle' ? 1 : body.capacity === undefined ? p.capacity : intOf(body.capacity);
      const opens = body.opens === undefined ? p.opens : hhmm(body.opens), closes = body.closes === undefined ? p.closes : hhmm(body.closes);
      const invalid = !name ? 'name_required' : !location ? 'location_required' : p.kind === 'parking' && !classes ? 'invalid_vehicle_classes' : capacity === null || capacity < 1 || capacity > 20000 ? 'invalid_capacity'
        : !opens || !closes || closes <= opens ? 'invalid_hours' : !reason ? 'reason_required' : p.status === 'retired' ? 'point_retired' : null;
      if (invalid) return refuse(op, invalid, invalid === 'point_retired' ? 409 : 400, place, p.id, { field: invalid });
      return guarded(op, place, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['not_requested', 'suspended']);
        const cur = await freshPoint(tx, p.id, intOf(body.version));
        if (capacity! < cur.occupancy) throw new Refusal('capacity_below_occupancy', 409, { occupancy: cur.occupancy });
        if (classes) for (const [k, n] of Object.entries(cur.classOccupancy ?? {})) if (n > (classes[k] ?? 0)) throw new Refusal('capacity_below_occupancy', 409, { vehicleClass: k, occupancy: n });
        const at = op.at.toISOString();
        const saved = await savePoint(tx, cur, { name: name!, location: location!, capacity: capacity!, opens: opens!, closes: closes!, accessible: body.accessible === undefined ? cur.accessible : flag(body.accessible),
          ...(classes ? { classes, classOccupancy: Object.fromEntries(Object.keys(classes).map(k => [k, cur.classOccupancy?.[k] ?? 0])) } : {}) }, 'updated', op.actor.personId, at, { capacity: capacity! });
        await tx.append(event(op, 'allowed', place, p.id, { ...facts(p), capacity: capacity!, from: cur.capacity, opens: opens!, closes: closes!, reason: redactText(reason!) }));
        return { point: saved };
      });
    },
    // ---- Open, close or retire (supervisor or executive officer). Closing stops new entries; returns and exits continue. ----
    async setStatus(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.point.status');
      const { p, place } = await pointFor(op, body.point, [P.supervise, P.configure]);
      const to = body.status === 'open' || body.status === 'closed' || body.status === 'retired' ? body.status : null;
      const reason = text(body.reason, 5, 250);
      if (!to || !reason) return refuse(op, !to ? 'invalid_status' : 'reason_required', 400, place, p.id);
      return guarded(op, place, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', to === 'open' ? [] : ['not_requested', 'suspended']);
        const cur = await freshPoint(tx, p.id, intOf(body.version));
        if (cur.status === 'retired') throw new Refusal('point_retired', 409);
        if (cur.status === to) throw new Refusal('point_already_' + to, 409);
        if (to === 'retired' && cur.occupancy > 0) throw new Refusal('point_in_use', 409, { occupancy: cur.occupancy });
        if (to === 'retired' && (await tx.find('amenityDeposits', { pointId: cur.id, status: ['held', 'unclaimed'] })).length) throw new Refusal('point_in_use', 409);
        const at = op.at.toISOString();
        const saved = await savePoint(tx, cur, { status: to }, to, op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, p.id, { ...facts(p), from: cur.status, to, reason: redactText(reason!) }));
        return { point: saved };
      });
    },
    // ---- Fees (AM-1): proposed by the executive officer; approved by a different person with tariff approval power and a current instrument. ----
    async proposeFee(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.fee.propose');
      const { p, place, s } = await pointFor(op, body.point, [P.configure]);
      const unit = typeof body.unit === 'string' && unitsOf(p).includes(body.unit) ? body.unit : null;
      const amount = typeof body.amount === 'string' && /^\d{1,5}(\.\d{1,2})?$/.test(body.amount.trim()) ? Math.round(Number(body.amount.trim()) * 100) : typeof body.amount === 'number' && Number.isFinite(body.amount) ? Math.round(body.amount * 100) : null;
      const reason = text(body.reason, 5, 250);
      const invalid = !unit ? 'invalid_fee_unit' : amount === null || amount < 0 ? 'invalid_amount' : amount > s.maxFeeRupees * 100 ? 'fee_above_limit' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, p.id, { field: invalid });
      return guarded(op, place, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['not_requested', 'suspended']);
        const cur = await freshPoint(tx, p.id);
        if (cur.feeProposal) throw new Refusal('fee_proposal_pending', 409);
        const at = op.at.toISOString(), version = Math.max(0, ...cur.fees.map(f => f.version)) + 1;
        // Without independent approval (AM-1 = false) the fee applies at once; the record says no approval was required.
        const saved = s.independentFeeApproval
          ? await savePoint(tx, cur, { feeProposal: { id: randomUUID(), unit: unit!, amountMinor: amount!, proposedBy: op.actor.personId, proposedAt: at, reason: reason! } }, 'fee proposed', op.actor.personId, at, { unit: unit!, amountMinor: amount! })
          : await savePoint(tx, cur, { fees: [...cur.fees, { unit: unit!, amountMinor: amount!, version, proposedBy: op.actor.personId, approvedBy: systemActor, approvedAt: at, approval: 'not-required' }] }, 'fee applied', op.actor.personId, at, { unit: unit!, amountMinor: amount! });
        await tx.append(event(op, 'allowed', place, p.id, { ...facts(p), unit: unit!, amountMinor: amount!, approvalRequired: s.independentFeeApproval, reason: redactText(reason!) }));
        return { point: saved };
      });
    },
    async decideFee(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.fee.decide');
      const { doc, ref } = await ctx.loadPoint(body.point);
      const place = doc ? placeOf(doc) : null;
      const initiator = doc?.feeProposal?.proposedBy;
      const extra = { initiatorPersonId: initiator ?? 'none', amountMinor: doc?.feeProposal?.amountMinor ?? 0 };
      if (doc && initiator === op.actor.personId && core.can(op, P.fee, place!, { ...extra, initiatorPersonId: initiator + ':other' })) return refuse(op, 'self_review_refused', 403, place!, doc.id);
      await core.require(op, [P.fee], place, ref, extra);
      const p = doc!, authority = core.decide(op, P.fee, place!, extra);
      await gate(op, await templeOf(p.institution), place!);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, note = text(body.note, 5, 300);
      if (!p.feeProposal) return refuse(op, 'no_fee_proposal', 409, place!, p.id);
      if (!decision || !note) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place!, p.id);
      return guarded(op, place!, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['not_requested', 'suspended']);
        const cur = await freshPoint(tx, p.id);
        if (!cur.feeProposal || cur.feeProposal.id !== p.feeProposal!.id) throw new Refusal('no_fee_proposal', 409);
        const at = op.at.toISOString(), fp = cur.feeProposal, version = Math.max(0, ...cur.fees.map(f => f.version)) + 1;
        const fees = decision === 'approve' ? [...cur.fees, { unit: fp.unit, amountMinor: fp.amountMinor, version, proposedBy: fp.proposedBy, approvedBy: op.actor.personId, approvedAt: at,
          ...(authority?.authorityReference ? { authorityReference: authority.authorityReference } : {}), approval: 'independent' as const }] : cur.fees;
        const saved = await savePoint(tx, cur, { fees }, 'fee ' + (decision === 'approve' ? 'approved' : 'rejected'), op.actor.personId, at, { unit: fp.unit, amountMinor: fp.amountMinor }, ['feeProposal']);
        await tx.append({ ...event(op, 'allowed', place!, p.id, { ...facts(p), unit: fp.unit, amountMinor: fp.amountMinor, proposedBy: fp.proposedBy, decision, authorityReference: redactText(authority?.authorityReference ?? ''), note: redactText(note!) }),
          action: 'amenity.fee.' + (decision === 'approve' ? 'approve' : 'reject') });
        return { point: saved };
      });
    },
    // ---- Barbers on duty at a tonsure hall for a day (AM-8): supervisor; eligible performers only; never removes a barber with work in hand. ----
    async setBarbers(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.tonsure.roster');
      const { p, place, temple } = await pointFor(op, body.point, [P.supervise]);
      const day = typeof body.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.day) && addDays(body.day, 0) === body.day ? body.day : null;
      const chosen = [...new Set(lines(body.barbers, 50))];
      const eligible = (await people(temple, op.at)).performers;
      const invalid = p.kind !== 'tonsure' ? 'not_a_tonsure_hall' : !day || day < istDay(op.at) ? 'invalid_day' : chosen.some(x => !eligible.includes(x)) ? 'barber_not_eligible' : chosen.length > p.capacity ? 'more_barbers_than_chairs' : null;
      if (invalid) return refuse(op, invalid, 400, place, p.id, { field: invalid });
      return guarded(op, place, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities');
        const cur = await freshPoint(tx, p.id);
        const busy = (await tx.find('amenityAppointments', { pointId: p.id, day, status: 'checked-in' })).map(a => a.barber).filter((b): b is string => !!b);
        const dropped = (cur.barbers?.[day!] ?? []).filter(b => !chosen.includes(b));
        if (dropped.some(b => busy.includes(b))) throw new Refusal('barber_has_work', 409);
        const barbers = Object.fromEntries(Object.entries({ ...(cur.barbers ?? {}), [day!]: chosen }).filter(([d]) => d >= addDays(day!, -30)));
        const saved = await savePoint(tx, cur, { barbers }, 'barbers', op.actor.personId, op.at.toISOString(), { day: day!, barbers: chosen.length });
        await tx.append(event(op, 'allowed', place, p.id, { ...facts(p), day: day!, barbers: chosen.length }));
        return { point: saved };
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Deposits (AM-2 … AM-6): deposit, return on token and check code, lost-token claims, custody and handover, unclaimed items and disposal.
function makeDeposits(ctx: AmenityCtx) {
  const { store, core, templeOf, numberFor, gate, pointFor, people, freshPoint, savePoint, charge, facts, requestKeyOf, checkCode, codeMatches, custodian, counter, systemEvent } = ctx;
  const { operation, event, refuse, guarded, synthetic, activeIn, placeOf } = core;
  const dFacts = (d: Pick<AmenityDeposit, 'id' | 'number' | 'token' | 'pointCode' | 'kind'>) => ({ deposit: d.id, depositNumber: d.number, claimRef: d.token, pointCode: d.pointCode, kind: d.kind });
  async function loadDeposit(op: Operation, body: Record<string, unknown>) {
    const institution = op.actor.assignment?.institution ?? '';
    const byId = typeof body.deposit === 'string' && uuidPattern.test(body.deposit) ? await store.get('amenityDeposits', body.deposit) : null;
    const token = typeof body.token === 'string' ? body.token.trim().toUpperCase().slice(0, 24) : '';
    const byToken = !byId && token ? (await store.find('amenityDeposits', { institution, token }, 1))[0] ?? null : null;
    return { d: byId ?? byToken, ref: (typeof body.deposit === 'string' ? body.deposit : token).slice(0, 64) };
  }
  // A deposit for a counter action: its point's counter (and custody, AM-6); another temple's deposit answers like a missing one.
  async function depositAtCounter(op: Operation, body: Record<string, unknown>, needCustody: boolean) {
    const { d, ref } = await loadDeposit(op, body);
    if (!d || d.institution !== op.actor.assignment?.institution) return refuse(op, 'deposit_not_found', 404, undefined, undefined, { ref });
    const r = await pointFor(op, d.pointId, 'counter');
    if (needCustody && r.s.custodyRequired && !custodian(op, r.p)) return refuse(op, 'not_current_custodian', 403, r.place, d.id);
    return { d, ...r };
  }
  // Releases the rack of a held deposit (occupancy) in the same transaction.
  async function freeRack(tx: HospitalityTx, d: AmenityDeposit, by: string, at: string, action: string) {
    if (!d.held) return;
    const p = await freshPoint(tx, d.pointId);
    await savePoint(tx, p, { occupancy: Math.max(0, p.occupancy - 1) }, action, by, at, { token: d.token });
  }
  async function saveDeposit(tx: HospitalityTx, d: AmenityDeposit, set: Partial<AmenityDeposit>, action: string, by: string, at: string, unset: string[] = [], detail?: Record<string, string | number | boolean>) {
    const next = { ...set, version: d.version + 1, history: [...d.history, entry(by, at, action, detail)] };
    if (!await tx.update('amenityDeposits', d.id, { version: d.version }, next, unset)) throw new Retry();
    const out = { ...d, ...next } as AmenityDeposit;
    for (const k of unset) delete (out as Record<string, unknown>)[k];
    return out;
  }
  return {
    // ---- Take charge of an empty deposit point (AM-6): the first attendant at its counter becomes custodian. ----
    async takeCharge(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.custody.start');
      const { p, place } = await pointFor(op, body.point, 'counter');
      if (!isDeposit(p.kind)) return refuse(op, 'not_a_deposit_point', 400, place, p.id);
      return guarded(op, place, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities');
        const cur = await freshPoint(tx, p.id);
        if (cur.custodian) throw new Refusal('custody_already_held', 409);
        if (cur.occupancy > 0 || (await tx.find('amenityDeposits', { pointId: cur.id, status: 'held' })).length) throw new Refusal('handover_required', 409);
        const at = op.at.toISOString();
        const saved = await savePoint(tx, cur, { custodian: { personId: op.actor.personId, assignmentId: op.actor.assignment!.id, since: at, via: 'opened' } }, 'custody started', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, p.id, { ...facts(p), custodian: op.actor.personId }));
        return { point: saved };
      });
    },
    // ---- 1. Deposit (AM-2, AM-3): counter custodian; capacity by rack; token and check code; phones sealed; fee if approved. ----
    async deposit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.deposit.create');
      const { p, place, s } = await pointFor(op, body.point, 'counter');
      if (s.custodyRequired && !custodian(op, p)) return refuse(op, 'not_current_custodian', 403, place, p.id);
      const requestKey = requestKeyOf(body), items = intOf(body.items), description = text(body.description, 3, 160);
      const seal = typeof body.seal === 'string' && /^[A-Z0-9-]{4,24}$/.test(body.seal.trim().toUpperCase()) ? body.seal.trim().toUpperCase() : null;
      const paid = charge(p, unitsOf(p)[0] ?? 'item', p.kind === 'footwear' ? 1 : items ?? 1, body, s);
      const invalid = !isDeposit(p.kind) ? 'not_a_deposit_point' : !requestKey ? 'request_key_required' : items === null || items < 1 || items > s.maxItemsPerToken ? 'invalid_items' : !description ? 'description_required'
        : p.kind === 'phone' && !s.phonesAccepted ? 'phones_not_accepted' : p.kind === 'phone' && s.phoneSealRequired && !seal ? 'seal_required' : paid && 'invalid' in paid ? paid.invalid : null;
      if (invalid) return refuse(op, invalid, 400, place, p.id, { field: invalid });
      const print = fingerprint({ p: p.id, items, description, seal });
      return guarded(op, place, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities');
        const [existing] = await tx.find('amenityDeposits', { institution: p.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.depositedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { ...dFacts(existing), replayed: true }));
          return { deposit: existing, replayed: true };
        }
        const cur = await freshPoint(tx, p.id);
        if (cur.status !== 'open') throw new Refusal('point_closed', 409, { status: cur.status });
        if (s.custodyRequired && (cur.custodian?.personId !== op.actor.personId || cur.custodian?.assignmentId !== op.actor.assignment?.id)) throw new Refusal('not_current_custodian', 409);
        if ((await tx.find('amenityHandovers', { pointId: cur.id, status: 'pending' })).length) throw new Refusal('handover_in_progress', 409);
        if (cur.occupancy >= cur.capacity) throw new Refusal('point_full', 409, { capacity: cur.capacity });
        const used = new Set((await tx.find('amenityDeposits', { pointId: cur.id, held: true })).map(x => x.rack));
        let rack = 1; while (used.has(rack) && rack <= cur.capacity) rack++;
        if (rack > cur.capacity) throw new Refusal('point_full', 409, { capacity: cur.capacity });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, p.institution, 'ADP');
        const d: AmenityDeposit = { id: randomUUID(), institution: p.institution, jurisdiction: p.jurisdiction, pointId: p.id, pointCode: p.code, kind: p.kind, number, seq, token: `${p.code}-${String(seq).padStart(4, '0')}`,
          requestKey: requestKey!, fingerprint: print, items: items!, description: description!, rack, held: true, ...(seal ? { seal } : {}), status: 'held', depositedBy: op.actor.personId, depositedAt: at,
          checkFailures: 0, ...(paid && !('invalid' in paid) ? { fee: paid } : {}), version: 1, history: [entry(op.actor.personId, at, 'deposited', { items: items!, rack })], ...synthetic(op) };
        if (await tx.insert('amenityDeposits', d) === 'duplicate') throw new Retry();
        await postAmenityFee(tx, d, d.fee, 'deposit_fee', op.actor.personId, op.at, s);
        await savePoint(tx, cur, { occupancy: cur.occupancy + 1 }, 'deposit', op.actor.personId, at, { token: d.token });
        await tx.append(event(op, 'allowed', place, d.id, { ...dFacts(d), ...facts(p), items: items!, rack, occupancy: cur.occupancy + 1, capacity: cur.capacity, ...(seal ? { seal } : {}),
          ...(d.fee ? { feeMinor: d.fee.amountMinor, feeVersion: d.fee.feeVersion, mode: d.fee.mode ?? '' } : {}) }));
        return { deposit: d, replayed: false };
      }).then(r => ({ ...r, checkCode: checkCode(r.deposit.id, s.checkCodeDigits) }));
    },
    // ---- 2. Return on token and check code (AM-2, AM-3): wrong codes are counted (the count commits) and lock the deposit. ----
    async reclaim(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.deposit.return');
      const { d, p, place, s } = await depositAtCounter(op, body, true);
      if (d.status !== 'held' && d.status !== 'unclaimed') return refuse(op, 'deposit_not_held', 409, place, d.id, { status: d.status });
      if (d.locked) return refuse(op, 'deposit_locked', 409, place, d.id);
      if (d.lostClaim?.status === 'pending') return refuse(op, 'lost_token_claim_pending', 409, place, d.id);
      if (!codeMatches(d.id, s.checkCodeDigits, body.checkCode)) {
        const failures = await guarded(op, place, d.id, async tx => {
          const cur = (await tx.get('amenityDeposits', d.id))!;
          const n = cur.checkFailures + 1, locked = n >= s.maxCheckFailures;
          await saveDeposit(tx, cur, { checkFailures: n, ...(locked ? { locked: true } : {}) }, locked ? 'locked' : 'wrong check code', op.actor.personId, op.at.toISOString());
          return { n, locked };
        });
        return refuse(op, failures.locked ? 'deposit_locked' : 'check_code_mismatch', 409, place, d.id, { ...dFacts(d), failures: failures.n, max: s.maxCheckFailures });
      }
      const sealIntact = d.kind === 'phone' && d.seal ? body.sealIntact === 'yes' || body.sealIntact === true ? true : body.sealIntact === 'no' || body.sealIntact === false ? false : null : undefined;
      const note = text(body.note, 5, 250);
      if (sealIntact === null) return refuse(op, 'seal_check_required', 400, place, d.id);
      if (sealIntact === false && !note) return refuse(op, 'seal_note_required', 400, place, d.id);
      return guarded(op, place, d.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['suspended']);
        const cur = (await tx.get('amenityDeposits', d.id))!;
        if (cur.status !== 'held' && cur.status !== 'unclaimed') throw new Refusal('deposit_not_held', 409, { status: cur.status });
        if (cur.locked) throw new Refusal('deposit_locked', 409);
        const pt = await freshPoint(tx, p.id);
        if (s.custodyRequired && (pt.custodian?.personId !== op.actor.personId || pt.custodian?.assignmentId !== op.actor.assignment?.id)) throw new Refusal('not_current_custodian', 409);
        if ((await tx.find('amenityHandovers', { pointId: pt.id, status: 'pending' })).length) throw new Refusal('handover_in_progress', 409);
        const at = op.at.toISOString();
        await freeRack(tx, cur, op.actor.personId, at, 'return');
        const saved = await saveDeposit(tx, cur, { status: 'returned', returned: { by: op.actor.personId, at, via: 'token', ...(sealIntact !== undefined ? { sealIntact } : {}), ...(note ? { note } : {}) },
          ...(sealIntact === false ? { sealBroken: true } : {}) }, 'returned', op.actor.personId, at, ['held']);
        await tx.append(event(op, 'allowed', place, d.id, { ...dFacts(d), via: 'token', heldMinutes: Math.round((op.at.getTime() - Date.parse(d.depositedAt)) / 60_000), ...(sealIntact !== undefined ? { sealIntact } : {}),
          wasUnclaimed: cur.status === 'unclaimed', ...(note ? { note: redactText(note) } : {}) }));
        return { deposit: saved };
      });
    },
    // ---- 3. Lost token (AM-4): the attendant records the claim; a supervisor who did not record it approves or rejects. ----
    async claimLost(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.deposit.lost.claim');
      const { d, p, place, s } = await depositAtCounter(op, body, true);
      const description = text(body.description, 5, 200), idNote = text(body.idNote, 5, 200);
      const invalid = d.status !== 'held' && d.status !== 'unclaimed' ? 'deposit_not_held' : d.lostClaim?.status === 'pending' ? 'lost_token_claim_pending' : !description ? 'description_required'
        : s.lostTokenIdNoteRequired && !idNote ? 'id_note_required' : null;
      if (invalid) return refuse(op, invalid, invalid === 'deposit_not_held' || invalid === 'lost_token_claim_pending' ? 409 : 400, place, d.id, { field: invalid });
      return guarded(op, place, d.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['suspended']);
        const cur = (await tx.get('amenityDeposits', d.id))!;
        if ((cur.status !== 'held' && cur.status !== 'unclaimed') || cur.lostClaim?.status === 'pending') throw new Refusal('deposit_changed_meanwhile', 409);
        const at = op.at.toISOString();
        const claim = { by: op.actor.personId, at, description: description!, ...(idNote ? { idNote } : {}), status: s.lostTokenApproval ? 'pending' as const : 'approved' as const,
          ...(s.lostTokenApproval ? {} : { decidedBy: systemActor, decidedAt: at, note: 'AM-4: no supervisor approval required' }) };
        if (!s.lostTokenApproval) await freeRack(tx, cur, op.actor.personId, at, 'lost-token release');
        const saved = await saveDeposit(tx, cur, { lostClaim: claim, ...(s.lostTokenApproval ? {} : { status: 'released' as const, returned: { by: op.actor.personId, at, via: 'lost-token' as const, approvedBy: systemActor } }) },
          s.lostTokenApproval ? 'lost token claimed' : 'released on lost token', op.actor.personId, at, s.lostTokenApproval ? [] : ['held']);
        await tx.append(event(op, 'allowed', place, d.id, { ...dFacts(d), approvalRequired: s.lostTokenApproval, idNote: !!idNote, description: redactText(description!) }));
        return { deposit: saved };
      });
    },
    async decideLost(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.deposit.lost.decide');
      const { d, ref } = await loadDeposit(op, body);
      await core.require(op, [P.supervise, P.decide], d ? placeOf(d) : null, ref);
      const r = await pointFor(op, d!.pointId, [P.supervise, P.decide]);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, note = text(body.note, 5, 250);
      if (d!.lostClaim?.status !== 'pending') return refuse(op, 'no_pending_claim', 409, r.place, d!.id);
      if (d!.lostClaim.by === op.actor.personId) return refuse(op, 'self_review_refused', 403, r.place, d!.id);
      if (!decision || !note) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, r.place, d!.id);
      return guarded(op, r.place, d!.id, async tx => {
        await activeIn(tx, r.p.institution, 'amenities', ['suspended']);
        const cur = (await tx.get('amenityDeposits', d!.id))!;
        if (cur.lostClaim?.status !== 'pending') throw new Refusal('no_pending_claim', 409);
        const at = op.at.toISOString();
        const claim = { ...cur.lostClaim, status: decision === 'approve' ? 'approved' as const : 'rejected' as const, decidedBy: op.actor.personId, decidedAt: at, note: note! };
        if (decision === 'approve') await freeRack(tx, cur, op.actor.personId, at, 'lost-token release');
        const saved = await saveDeposit(tx, cur, { lostClaim: claim, ...(decision === 'approve' ? { status: 'released' as const, returned: { by: cur.lostClaim.by, at, via: 'lost-token' as const, approvedBy: op.actor.personId } } : {}) },
          decision === 'approve' ? 'released on lost token' : 'lost token claim rejected', op.actor.personId, at, decision === 'approve' ? ['held'] : []);
        await tx.append({ ...event(op, 'allowed', r.place, d!.id, { ...dFacts(cur), decision, recordedBy: cur.lostClaim.by, note: redactText(note!) }), action: 'amenity.deposit.lost.' + decision });
        return { deposit: saved };
      });
    },
    // ---- 4. Custody handover (AM-6): the outgoing custodian counts; a different attendant at the same counter counts (blind) and accepts. ----
    async handover(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.custody.handover');
      const { p, place } = await pointFor(op, body.point, 'counter');
      const count = intOf(body.count), requestKey = requestKeyOf(body);
      if (!custodian(op, p)) return refuse(op, 'not_current_custodian', 403, place, p.id);
      if (count === null || count > 20000 || !requestKey) return refuse(op, !requestKey ? 'request_key_required' : 'invalid_rack_count', 400, place, p.id);
      return guarded(op, place, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['suspended']);
        const [existing] = await tx.find('amenityHandovers', { institution: p.institution, requestKey });
        if (existing) { if (existing.from.personId !== op.actor.personId || existing.outgoingCount !== count) throw new Refusal('request_key_reused', 409); return { handover: existing, replayed: true }; }
        const cur = await freshPoint(tx, p.id);
        const held = await tx.find('amenityDeposits', { pointId: p.id, status: 'held' });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, p.institution, 'AHO');
        const ho: AmenityHandover = { id: randomUUID(), institution: p.institution, jurisdiction: p.jurisdiction, pointId: p.id, pointCode: p.code, number, seq, requestKey: requestKey!, open: true,
          from: { personId: op.actor.personId, assignmentId: op.actor.assignment!.id }, expected: held.length, heldTokens: held.map(x => x.token).sort(), outgoingCount: count!, status: 'pending', kind: 'handover',
          createdAt: at, version: 1, ...synthetic(op) };
        if (await tx.insert('amenityHandovers', ho) === 'duplicate') throw new Refusal('handover_already_open', 409);
        await savePoint(tx, cur, {}, 'handover offered', op.actor.personId, at, { handover: number });
        await tx.append(event(op, 'allowed', place, ho.id, { ...facts(p), handover: ho.id, handoverNumber: number, expected: held.length, outgoingCount: count!, outgoingMatches: count === held.length }));
        return { handover: ho, replayed: false };
      });
    },
    async acceptHandover(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.custody.accept');
      const ho0 = typeof body.handover === 'string' && uuidPattern.test(body.handover) ? await store.get('amenityHandovers', body.handover) : null;
      if (!ho0 || ho0.institution !== op.actor.assignment?.institution) return refuse(op, 'handover_not_found', 404);
      const { p, place } = await pointFor(op, ho0.pointId, 'counter');
      const count = intOf(body.count);
      if (ho0.from.personId === op.actor.personId) return refuse(op, 'handover_not_independent', 403, place, ho0.id);
      if (ho0.status !== 'pending') return refuse(op, 'handover_not_pending', 409, place, ho0.id, { status: ho0.status });
      if (count === null || count > 20000) return refuse(op, 'invalid_rack_count', 400, place, ho0.id);
      return guarded(op, place, ho0.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['suspended']);
        const ho = (await tx.get('amenityHandovers', ho0.id))!;
        if (ho.status !== 'pending') throw new Refusal('handover_not_pending', 409);
        const cur = await freshPoint(tx, p.id);
        const held = await tx.find('amenityDeposits', { pointId: p.id, status: 'held' });
        // Deposits and returns stop while a handover is open (only the custodian records them), so the record cannot move; re-checked anyway.
        const expected = held.length, matches = count === expected && ho.outgoingCount === expected && ho.expected === expected;
        const at = op.at.toISOString();
        const status = matches ? 'accepted' as const : 'disputed' as const;
        if (!await tx.update('amenityHandovers', ho.id, { status: 'pending', version: ho.version }, { status, to: { personId: op.actor.personId, assignmentId: op.actor.assignment!.id }, incomingCount: count!, acceptedAt: at, version: ho.version + 1 },
          matches ? ['open'] : [])) throw new Retry();
        const saved = await savePoint(tx, cur, { custodian: { personId: op.actor.personId, assignmentId: op.actor.assignment!.id, since: at, via: 'handover' } }, 'custody ' + status, op.actor.personId, at, { handover: ho.number });
        await tx.append(event(op, 'allowed', place, ho.id, { ...facts(p), handover: ho.id, handoverNumber: ho.number, from: ho.from.personId, expected, outgoingCount: ho.outgoingCount, incomingCount: count!, status }));
        return { handover: { ...ho, status, incomingCount: count!, to: { personId: op.actor.personId, assignmentId: op.actor.assignment!.id }, acceptedAt: at }, point: saved };
      });
    },
    async cancelHandover(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.custody.cancel');
      const ho0 = typeof body.handover === 'string' && uuidPattern.test(body.handover) ? await store.get('amenityHandovers', body.handover) : null;
      if (!ho0 || ho0.institution !== op.actor.assignment?.institution) return refuse(op, 'handover_not_found', 404);
      const { place } = await pointFor(op, ho0.pointId, 'counter');
      if (ho0.from.personId !== op.actor.personId) return refuse(op, 'not_current_custodian', 403, place, ho0.id);
      return guarded(op, place, ho0.id, async tx => {
        if (!await tx.update('amenityHandovers', ho0.id, { status: 'pending' }, { status: 'cancelled', version: ho0.version + 1 }, ['open'])) throw new Refusal('handover_not_pending', 409);
        await tx.append(event(op, 'allowed', place, ho0.id, { handover: ho0.id, handoverNumber: ho0.number }));
        return { handover: { ...ho0, status: 'cancelled' as const } };
      });
    },
    // A supervisor gives custody to an attendant of this counter when the outgoing attendant is absent: their own count and a reason (AM-6).
    async takeover(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.custody.takeover');
      const { p, place, temple } = await pointFor(op, body.point, [P.supervise]);
      const [personId, assignmentId] = typeof body.person === 'string' ? body.person.split('|') : [];
      const count = intOf(body.count), reason = text(body.reason, 5, 250), requestKey = requestKeyOf(body);
      const to = (await people(temple, op.at)).attendants.find(a => a.personId === personId && a.assignmentId === assignmentId && a.station === p.station);
      const invalid = !isDeposit(p.kind) ? 'not_a_deposit_point' : !to ? 'attendant_not_eligible' : count === null ? 'invalid_rack_count' : !reason ? 'reason_required' : !requestKey ? 'request_key_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, p.id, { field: invalid });
      return guarded(op, place, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['suspended']);
        const cur = await freshPoint(tx, p.id);
        const open = await tx.find('amenityHandovers', { pointId: p.id, open: true });
        for (const o of open) if (o.status === 'pending') await tx.update('amenityHandovers', o.id, { status: 'pending' }, { status: 'cancelled', version: o.version + 1 }, ['open']);
        if (open.some(o => o.status === 'disputed')) throw new Refusal('handover_dispute_open', 409);
        const held = await tx.find('amenityDeposits', { pointId: p.id, status: 'held' });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, p.institution, 'AHO');
        const matches = count === held.length;
        const ho: AmenityHandover = { id: randomUUID(), institution: p.institution, jurisdiction: p.jurisdiction, pointId: p.id, pointCode: p.code, number, seq, requestKey: requestKey!, ...(matches ? {} : { open: true as const }),
          from: cur.custodian ? { personId: cur.custodian.personId, assignmentId: cur.custodian.assignmentId } : { personId: 'none', assignmentId: 'none' }, to: { personId: to!.personId, assignmentId: to!.assignmentId },
          expected: held.length, heldTokens: held.map(x => x.token).sort(), outgoingCount: count!, incomingCount: count!, status: matches ? 'accepted' : 'disputed', kind: 'takeover', reason: reason!, createdAt: at, acceptedAt: at, version: 1, ...synthetic(op) };
        if (await tx.insert('amenityHandovers', ho) === 'duplicate') throw new Refusal('request_key_reused', 409);
        const saved = await savePoint(tx, cur, { custodian: { personId: to!.personId, assignmentId: to!.assignmentId, since: at, via: 'takeover' } }, 'custody taken over', op.actor.personId, at, { handover: number });
        await tx.append(event(op, 'allowed', place, ho.id, { ...facts(p), handover: ho.id, handoverNumber: number, from: ho.from.personId, to: to!.personId, expected: held.length, count: count!, status: ho.status, reason: redactText(reason!) }));
        return { handover: ho, point: saved };
      });
    },
    // A disputed count is resolved by a supervisor who was neither side of the handover, with a note (AM-6).
    async resolveHandover(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.custody.resolve');
      const ho0 = typeof body.handover === 'string' && uuidPattern.test(body.handover) ? await store.get('amenityHandovers', body.handover) : null;
      await core.require(op, [P.supervise, P.decide], ho0 ? placeOf(ho0) : null, typeof body.handover === 'string' ? body.handover.slice(0, 64) : undefined);
      const { place } = await pointFor(op, ho0!.pointId, [P.supervise, P.decide]);
      const note = text(body.note, 5, 300);
      if (ho0!.status !== 'disputed') return refuse(op, 'handover_not_disputed', 409, place, ho0!.id);
      if (ho0!.from.personId === op.actor.personId || ho0!.to?.personId === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, ho0!.id);
      if (!note) return refuse(op, 'reason_required', 400, place, ho0!.id);
      return guarded(op, place, ho0!.id, async tx => {
        const resolution = { by: op.actor.personId, at: op.at.toISOString(), note: note! };
        if (!await tx.update('amenityHandovers', ho0!.id, { status: 'disputed' }, { status: 'resolved', resolution, version: ho0!.version + 1 }, ['open'])) throw new Refusal('handover_not_disputed', 409);
        await tx.append(event(op, 'allowed', place, ho0!.id, { handover: ho0!.id, handoverNumber: ho0!.number, expected: ho0!.expected, outgoingCount: ho0!.outgoingCount, incomingCount: ho0!.incomingCount ?? -1, note: redactText(note!) }));
        return { handover: { ...ho0!, status: 'resolved' as const, resolution } };
      });
    },
    // ---- 5. Unclaimed items (AM-5): disposal proposed by a supervisor after the retention period, approved by a different policy approver. ----
    async proposeDisposal(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.deposit.disposal.propose');
      const { d, ref } = await loadDeposit(op, body);
      await core.require(op, [P.supervise], d ? placeOf(d) : null, ref);
      const { place, s } = await pointFor(op, d!.pointId, [P.supervise]);
      const method = typeof body.method === 'string' && s.disposalMethods.includes(body.method) ? body.method : null, reason = text(body.reason, 5, 250);
      const due = d!.unclaimedAt ? Date.parse(d!.unclaimedAt) + s.retentionDays * 86_400_000 : Infinity;
      const invalid = d!.status !== 'unclaimed' ? 'deposit_not_unclaimed' : op.at.getTime() < due ? 'retention_not_over' : d!.disposal?.status === 'proposed' ? 'disposal_already_proposed' : !method ? 'invalid_disposal_method' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, ['deposit_not_unclaimed', 'retention_not_over', 'disposal_already_proposed'].includes(invalid) ? 409 : 400, place, d!.id, { field: invalid });
      return guarded(op, place, d!.id, async tx => {
        const cur = (await tx.get('amenityDeposits', d!.id))!;
        if (cur.status !== 'unclaimed' || cur.disposal?.status === 'proposed') throw new Refusal('deposit_changed_meanwhile', 409);
        const at = op.at.toISOString();
        const saved = await saveDeposit(tx, cur, { disposal: { proposedBy: op.actor.personId, proposedAt: at, method: method!, reason: reason!, status: 'proposed' } }, 'disposal proposed', op.actor.personId, at, [], { method: method! });
        await tx.append(event(op, 'allowed', place, d!.id, { ...dFacts(cur), method: method!, reason: redactText(reason!) }));
        return { deposit: saved };
      });
    },
    async decideDisposal(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.deposit.disposal.decide');
      const { d, ref } = await loadDeposit(op, body);
      const place = d ? placeOf(d) : null;
      const initiator = d?.disposal?.proposedBy ?? 'none';
      const extra = { initiatorPersonId: initiator, amountMinor: 0 };
      if (d && initiator === op.actor.personId && core.can(op, P.approve, place!, { ...extra, initiatorPersonId: initiator + ':other' })) return refuse(op, 'self_review_refused', 403, place!, d.id);
      await core.require(op, [P.approve], place, ref, extra);
      const authority = core.decide(op, P.approve, place!, extra);
      await gate(op, await templeOf(d!.institution), place!);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, note = text(body.note, 5, 300);
      if (d!.disposal?.status !== 'proposed') return refuse(op, 'no_disposal_proposal', 409, place!, d!.id);
      if (!decision || !note) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place!, d!.id);
      return guarded(op, place!, d!.id, async tx => {
        const cur = (await tx.get('amenityDeposits', d!.id))!;
        if (cur.disposal?.status !== 'proposed' || cur.status !== 'unclaimed') throw new Refusal('no_disposal_proposal', 409);
        const at = op.at.toISOString();
        const disposal = { ...cur.disposal, status: decision === 'approve' ? 'approved' as const : 'rejected' as const, decidedBy: op.actor.personId, decidedAt: at, note: note!,
          ...(authority?.authorityReference ? { authorityReference: authority.authorityReference } : {}) };
        const saved = await saveDeposit(tx, cur, { disposal, ...(decision === 'approve' ? { status: 'disposed' as const } : {}) }, decision === 'approve' ? 'disposed' : 'disposal rejected', op.actor.personId, at);
        await tx.append({ ...event(op, 'allowed', place!, d!.id, { ...dFacts(cur), decision, method: cur.disposal.method, proposedBy: cur.disposal.proposedBy, authorityReference: redactText(authority?.authorityReference ?? ''), note: redactText(note!) }),
          action: 'amenity.deposit.disposal.' + decision });
        return { deposit: saved };
      });
    },
    // ---- Sweep (AM-5): deposits not collected in time become unclaimed (moved off the rack to the unclaimed store; still returnable). ----
    async sweepDeposits(at: Date, limit = 500) {
      let unclaimed = 0;
      const held = await store.find('amenityDeposits', { status: 'held' }, 20000);
      const settings = new Map<string, AmenitySettings>();
      for (const d of held) {
        if (unclaimed >= limit) break;
        const temple = await templeOf(d.institution);
        if (!temple) continue;
        const key = temple.stateScope + '|' + temple.jurisdiction;
        if (!settings.has(key)) settings.set(key, (await ctx.settingsOf(temple)).settings);
        const s = settings.get(key)!;
        if (at.getTime() < Date.parse(d.depositedAt) + s.unclaimedAfterHours * HOUR) continue;
        const done = await store.transact(async tx => {
          const cur = await tx.get('amenityDeposits', d.id);
          if (!cur || cur.status !== 'held' || cur.lostClaim?.status === 'pending') return false;
          const iso = at.toISOString();
          await freeRack(tx, cur, systemActor, iso, 'unclaimed');
          await saveDeposit(tx, cur, { status: 'unclaimed', unclaimedAt: iso }, 'unclaimed', systemActor, iso, ['held']);
          await tx.append(systemEvent('amenity.deposit.unclaimed', cur.institution, cur.jurisdiction, cur.id, at, { ...dFacts(cur), afterHours: s.unclaimedAfterHours }));
          return true;
        }).catch(error => { if (error instanceof Retry) return false; throw error; });
        if (done) unclaimed++;
      }
      return { unclaimed };
    },
    counter,
  };
}
export { amenityPending, disposalLabels, vehicleClassLabels };
export type { AmenityHandover };

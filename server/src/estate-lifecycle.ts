// Temple property and lease lifecycle (module 9, pre-GCP batch 5: M09-01 and M09-02). Additive to src/estate.ts:
//   M09-01  lease auctions (open → bids → independent close → lease proposed to the winner), executed lease deeds, security deposits (demanded,
//           received as a liability, settled against arrears at closure, the balance refunded), renewal and closure, each approved by a
//           different authorised approver;
//   M09-02  rent revisions (approved, applied to months not yet demanded), SAMPLE late fees and taxes as separate charges, numbered notices with
//           simulated dispatch and acknowledgement, encroachment reports and their link to an eviction or recovery case in Staff & Governance.
// Rules LR-9 … LR-17 (src/estate-rules.ts) are PROPOSED values, read per temple from the Ministry rule path; none is departmental policy.
// Every allowed and refused action writes an evidence event (identifiers, amounts, flags; never lessee or bidder names or phone numbers). Money
// moves post balanced journal entries (demo account codes, FX-1) in the same transaction as the business change. No live payment, auction
// platform, registration office, post office or court is contacted.
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { estatePolicy } from './estate-policy.ts';
import { estateFamily } from './estate-rules.ts';
import type { EstateSettings } from './estate-rules.ts';
import { addMonths, demandState, monthOf, postEstateEntry } from './estate.ts';
import type { EstateOptions } from './estate.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, refPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { EstateRecord, HospitalityStore, HospitalityTx, Lease, LeasePeriod, RentDemand, RentReceipt } from './hospitality-store.ts';
import { istDay } from './settlement.ts';
import { estateHold } from './court-holds.ts';
import { upiAmountCheck } from './upi-collect.ts';

const P = estatePolicy.permissions;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const monthPattern = /^(\d{4})-(0[1-9]|1[0-2])$/;
const phonePattern = /^[6-9]\d{9}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const deedPattern = /^[A-Za-z0-9][A-Za-z0-9 /._-]{2,39}$/;
const casePattern = /^[A-Za-z0-9][A-Za-z0-9 /._-]{2,63}$/;
const intOf = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && /^\d{1,6}$/.test(v.trim()) ? Number(v.trim()) : null;
const keyOf = (v: unknown) => typeof v === 'string' && keyPattern.test(v) ? v : null;
const modes = new Map(estatePolicy.receiptModes);
export const noticeKinds: [string, string][] = [['arrears', 'Arrears of rent'], ['renewal', 'Renewal of lease'], ['revision', 'Revision of rent'], ['closure', 'Closure of lease'], ['encroachment', 'Removal of encroachment']];
export const dispatchModes: [string, string][] = [['registered-post', 'Registered post with acknowledgement (simulated)'], ['hand-delivery', 'Hand delivery against signature'], ['affixture', 'Affixed on the property (with witness)']];
export const closureKinds: [string, string][] = [['expiry', 'Term ended'], ['surrender', 'Surrendered by the lessee'], ['termination', 'Terminated by the temple (default or breach)']];
export const encroachmentOutcomes: [string, string][] = [['removed', 'Encroachment removed'], ['regularised', 'Regularised by a lease'], ['referred', 'Referred to an eviction or recovery case']];
const seriesOf = { auction: 'AUC', deed: 'DED', deposit: 'DEP', renewal: 'RNW', revision: 'REV', closure: 'CLS', charge: 'CHG', notice: 'NTC', encroachment: 'ENC' } as const;
type RecordType = keyof typeof seriesOf;

export function makeEstateLifecycle(store: HospitalityStore, access: FundAccess, options: EstateOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, readAs } = core;
  // M17-02 (GA-4, pre-GCP batch 11): a stayed court order linked to the property or lease holds it (src/court-holds.ts).
  async function courtHeld(op: Operation, place: Place, record: string, institution: string, refs: { property?: string[]; lease?: string[] }, facts: Record<string, string | number | boolean>) {
    const hold = await estateHold(store, await options.registry.temple(institution), !!options.production, refs);
    if (hold) return refuse(op, 'held_by_court_order', 409, place, record, { ...facts, courtOrder: hold.number, heldKind: hold.kind });
  }
  const settingsOf = async (institution: string) => {
    const t = await options.registry.temple(institution);
    return estateFamily.forTemple(store as never, { stateScope: t?.stateScope ?? '', jurisdiction: t?.jurisdiction ?? '' }, !!options.production);
  };
  const numberFor = async (tx: HospitalityTx, institution: string, type: RecordType) => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'ESTATE-' + seriesOf[type]);
    return { seq, number: `${temple?.registryCode ?? institution}/${seriesOf[type]}/${String(seq).padStart(6, '0')}` };
  };
  async function load<K extends 'properties' | 'leases' | 'rentDemands' | 'estateRecords'>(kind: K, id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  const recFacts = (r: EstateRecord) => ({ estateRecord: r.id, recordType: r.type, recordNumber: r.number ?? '', ...(r.leaseId ? { lease: r.leaseId } : {}), ...(r.propertyId ? { property: r.propertyId } : {}) });
  const leaseFacts = (l: Lease) => ({ lease: l.id, leaseNumber: l.number, property: l.propertyId });
  // An approval by a different authorised approver with a current authority instrument (LR-3 style); self-review refused explicitly.
  async function approverFor(op: Operation, place: Place, proposedBy: string, amountMinor: number, record: string, facts: Record<string, string | number | boolean>) {
    const extra = { initiatorPersonId: proposedBy, amountMinor: estatePolicy.permissions.approvalAmountLimit ? amountMinor : 0 };
    if (proposedBy === op.actor.personId && can(op, P.approve, place, { ...extra, initiatorPersonId: proposedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place, record, facts);
    if (!can(op, P.approve, place, extra) && can(op, P.approve, place, { ...extra, amountMinor: 0 })) return refuse(op, 'authority_limit_exceeded', 403, place, record, facts);
    await require(op, [P.approve], place, record, extra);
    return core.decide(op, P.approve, place, extra)!;
  }
  // Creates a numbered record with a request key (replays return it; other content under the key is refused).
  async function create(tx: HospitalityTx, op: Operation, place: Place, type: RecordType, base: Partial<EstateRecord> & { requestKey: string; fingerprint: string; status: string; data: Record<string, unknown> },
    facts: Record<string, string | number | boolean>) {
    const [existing] = await tx.find('estateRecords', { institution: place.id, requestKey: base.requestKey });
    if (existing) {
      if (existing.type !== type || existing.fingerprint !== base.fingerprint || existing.by !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number ?? '' });
      await tx.append(event(op, 'allowed', place, existing.id, { ...recFacts(existing), replayed: true }));
      return { record: existing, replayed: true };
    }
    const at = op.at.toISOString();
    const { seq, number } = await numberFor(tx, place.id, type);
    const record: EstateRecord = { id: randomUUID(), institution: place.id, jurisdiction: place.jurisdiction, type, number, seq, by: op.actor.personId, role: op.actor.assignment?.role, at, version: 1,
      history: [entry(op.actor.personId, at, type + ' ' + base.status)], ...base, ...synthetic(op) } as EstateRecord;
    if (await tx.insert('estateRecords', record) === 'duplicate') {
      if (base.openKey && (await tx.find('estateRecords', { institution: place.id, openKey: base.openKey })).length) throw new Refusal(type + '_already_open', 409, facts);
      if (base.dedupeKey && (await tx.find('estateRecords', { institution: place.id, dedupeKey: base.dedupeKey })).length) throw new Refusal(type + '_already_recorded', 409, facts);
      throw new Retry();
    }
    await tx.append(event(op, 'allowed', place, record.id, { ...recFacts(record), ...facts }));
    return { record, replayed: false };
  }
  // Moves a record from one status to another at the version read (a concurrent decision loses and is refused).
  async function transition(tx: HospitalityTx, r: EstateRecord, from: string, set: Partial<EstateRecord>, by: string, action: string, unset: string[] = []) {
    const fresh = (await tx.get('estateRecords', r.id))!;
    if (fresh.status !== from) throw new Refusal(r.type + '_already_decided', 409, { recordNumber: fresh.number ?? '', status: fresh.status });
    const at = tx.now().toISOString();
    const next = { ...set, version: fresh.version + 1, history: [...fresh.history, entry(by, at, action)] };
    if (!await tx.update('estateRecords', fresh.id, { version: fresh.version, status: from }, next, unset)) throw new Retry();
    return { ...fresh, ...next } as EstateRecord;
  }
  async function updateLease(tx: HospitalityTx, l: Lease, expect: Partial<Lease>, set: Partial<Lease>, by: string, action: string, unset: string[] = []) {
    const fresh = (await tx.get('leases', l.id))!;
    const at = tx.now().toISOString();
    const next = { ...set, version: fresh.version + 1, history: [...fresh.history, entry(by, at, action)] };
    if (!await tx.update('leases', fresh.id, { version: fresh.version, ...expect }, next, unset)) throw new Retry();
    return { ...fresh, ...next } as Lease;
  }
  const money = (mode: string) => mode === 'cash' ? 'cashOnHand' as const : 'bank' as const;
  function payment(body: Record<string, unknown>) {
    const mode = typeof body.mode === 'string' && modes.has(body.mode) ? body.mode : null;
    const reference = typeof body.reference === 'string' && body.reference.trim() ? body.reference.trim() : undefined;
    const invalid = !mode ? 'invalid_mode' : mode === 'cash' && reference ? 'reference_not_expected_for_cash' : mode !== 'cash' && !(reference && refPattern.test(reference)) ? 'payment_reference_required' : null;
    return { mode: mode!, reference, invalid };
  }
  // Lease in force for writes: active, and the estate module active for its temple.
  async function activeLease(tx: HospitalityTx, l: Lease) {
    await core.activeIn(tx, l.institution, 'estate');
    const fresh = (await tx.get('leases', l.id))!;
    if (fresh.status !== 'active') throw new Refusal('lease_not_active', 409, { ...leaseFacts(fresh), status: fresh.status });
    return fresh;
  }

  // ================= M09-01: auctions =================
  async function openAuction(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.auction.open');
    const { doc, ref } = await load('properties', body.property);
    await require(op, [P.propose], doc ? placeOf(doc) : null, ref);
    const p = doc!, place = placeOf(p), today = istDay(op.at), month = monthOf(today), T = estatePolicy.term;
    await courtHeld(op, place, p.id, p.institution, { property: [p.id, p.number] }, { property: p.id });
    const S = (await settingsOf(p.institution)).settings;
    const requestKey = keyOf(body.requestKey);
    const reserveMinor = toPaise(body.reserveRent);
    const startMonth = typeof body.startMonth === 'string' && monthPattern.test(body.startMonth) ? body.startMonth : null;
    const termMonths = intOf(body.termMonths), dueDay = body.dueDay === undefined || body.dueDay === '' ? estatePolicy.dueDay.default : intOf(body.dueDay);
    const closesOn = validDay(body.closesOn) ? body.closesOn : null;
    const purpose = text(body.purpose, 3, 120);
    const invalid = !requestKey ? 'request_key_required' : reserveMinor === null || reserveMinor < estatePolicy.rent.minimumMinor || reserveMinor > estatePolicy.rent.maximumMinor ? 'invalid_reserve'
      : !startMonth || startMonth < month || startMonth > addMonths(month, T.latestStartMonthsAhead) ? 'invalid_start_month'
      : termMonths === null || termMonths < T.minimumMonths || termMonths > T.maximumMonths ? 'invalid_term'
      : dueDay === null || dueDay < estatePolicy.dueDay.minimum || dueDay > estatePolicy.dueDay.maximum ? 'invalid_due_day'
      : !closesOn || closesOn < today || Date.parse(closesOn) - Date.parse(today) > S.auctionDays * 86_400_000 ? 'invalid_closing_day' : !purpose ? 'purpose_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, p.id, { property: p.id, field: invalid });
    const print = fingerprint({ property: p.id, reserveMinor, startMonth, termMonths, dueDay, closesOn, purpose });
    return guarded(op, place, p.id, async tx => {
      await core.activeIn(tx, p.institution, 'estate');
      const fresh = (await tx.get('properties', p.id))!;
      if (fresh.status !== 'vacant' || (await tx.find('leases', { propertyId: p.id, open: true })).length) throw new Refusal('property_not_vacant', 409, { property: p.id });
      return create(tx, op, place, 'auction', { requestKey: requestKey!, fingerprint: print, propertyId: p.id, openKey: 'auction|' + p.id, status: 'open',
        data: { propertyNumber: p.number, propertyName: p.name, reserveMinor, startMonth, termMonths, dueDay, closesOn, purpose, bids: [], minimumBidders: S.minimumBidders, bidIncrementPercent: S.bidIncrementPercent } },
        { property: p.id, reserveMinor: reserveMinor!, closesOn: closesOn!, termMonths: termMonths! });
    });
  }
  async function recordBid(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.auction.bid');
    const { doc, ref } = await load('estateRecords', body.auction);
    await require(op, [P.propose], doc && doc.type === 'auction' ? placeOf(doc) : null, ref);
    const a = doc!, place = placeOf(a), today = istDay(op.at);
    const requestKey = keyOf(body.requestKey);
    const bidder = text(body.bidderName, 3, 100);
    const phone = body.bidderPhone === undefined || body.bidderPhone === '' ? undefined : typeof body.bidderPhone === 'string' && phonePattern.test(body.bidderPhone.trim()) ? body.bidderPhone.trim() : null;
    const amountMinor = toPaise(body.amount);
    const invalid = !requestKey ? 'request_key_required' : !bidder ? 'bidder_required' : phone === null ? 'invalid_phone' : amountMinor === null || amountMinor <= 0 ? 'invalid_amount' : null;
    if (invalid) return refuse(op, invalid, 400, place, a.id, { ...recFacts(a), field: invalid });
    return guarded(op, place, a.id, async tx => {
      const fresh = (await tx.get('estateRecords', a.id))!;
      const bids = fresh.data.bids as { id: string; requestKey: string; bidder: string; phone?: string; amountMinor: number; at: string; by: string }[];
      const same = bids.find(b => b.requestKey === requestKey);
      if (same) {
        if (same.bidder !== bidder || same.amountMinor !== amountMinor || same.by !== op.actor.personId) throw new Refusal('request_key_reused', 409, recFacts(fresh));
        await tx.append(event(op, 'allowed', place, fresh.id, { ...recFacts(fresh), bid: same.id, replayed: true }));
        return { auction: fresh, replayed: true };
      }
      if (fresh.status !== 'open') throw new Refusal('auction_not_open', 409, { ...recFacts(fresh), status: fresh.status });
      if (today > fresh.data.closesOn) throw new Refusal('auction_closed_for_bids', 409, { ...recFacts(fresh), closesOn: fresh.data.closesOn });
      const highest = bids.reduce((m, b) => Math.max(m, b.amountMinor), 0);
      const floor = highest ? Math.ceil(highest * (100 + fresh.data.bidIncrementPercent) / 100) : fresh.data.reserveMinor;
      if (amountMinor! < floor) throw new Refusal(highest ? 'bid_below_increment' : 'bid_below_reserve', 409, { ...recFacts(fresh), amountMinor: amountMinor!, minimumMinor: floor });
      const at = op.at.toISOString();
      const bid = { id: randomUUID(), requestKey: requestKey!, bidder: bidder!, ...(phone ? { phone } : {}), amountMinor: amountMinor!, at, by: op.actor.personId };
      const set = { data: { ...fresh.data, bids: [...bids, bid] }, version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, at, 'bid recorded', { amountMinor: amountMinor! })] };
      // Conditional on the version read: two bids racing never both beat the same highest bid.
      if (!await tx.update('estateRecords', fresh.id, { version: fresh.version, status: 'open' }, set)) throw new Retry();
      await tx.append(event(op, 'allowed', place, fresh.id, { ...recFacts(fresh), bid: bid.id, amountMinor: amountMinor!, bids: bids.length + 1 }));
      return { auction: { ...fresh, ...set }, replayed: false };
    });
  }
  async function closeAuction(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.auction.close');
    const { doc, ref } = await load('estateRecords', body.auction);
    if (!doc || doc.type !== 'auction') { await require(op, [P.approve], null, ref); throw new Error('unreachable'); }
    const a = doc, place = placeOf(a);
    const top = (a.data.bids as { amountMinor: number }[]).reduce((m, b) => Math.max(m, b.amountMinor), 0);
    const authority = await approverFor(op, place, a.by, top, a.id, recFacts(a));
    const decision = body.decision === 'close' || body.decision === 'cancel' ? body.decision : null;
    const reason = text(body.reason, 5, 250);
    if (!decision || !reason) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place, a.id, recFacts(a));
    return guarded(op, place, a.id, async tx => {
      const fresh = (await tx.get('estateRecords', a.id))!;
      const bids = fresh.data.bids as { id: string; bidder: string; amountMinor: number }[];
      const bidders = new Set(bids.map(b => b.bidder.toLowerCase())).size;
      const best = [...bids].sort((x, y) => y.amountMinor - x.amountMinor)[0];
      const outcome = decision === 'cancel' ? 'cancelled' : bidders < fresh.data.minimumBidders || !best ? 'failed' : 'awarded';
      const at = op.at.toISOString();
      const done = await transition(tx, fresh, 'open', { status: outcome, data: { ...fresh.data, bidders, ...(outcome === 'awarded' ? { winner: { bidId: best.id, name: best.bidder, amountMinor: best.amountMinor } } : {}),
        decision: { by: op.actor.personId, at, reason: reason!, authorityReference: authority.authorityReference ?? '' } } }, op.actor.personId, 'auction ' + outcome, outcome === 'awarded' ? [] : ['openKey']);
      await tx.append({ ...event(op, 'allowed', place, fresh.id, { ...recFacts(fresh), outcome, bidders, bids: bids.length, ...(best ? { winningBidMinor: best.amountMinor } : {}),
        openedBy: fresh.by, authorityReference: redactText(authority.authorityReference ?? ''), decisionReason: redactText(reason!, 250) }), action: 'estate.auction.' + outcome });
      return { auction: done };
    });
  }

  // ================= M09-01: deeds, deposits =================
  async function recordDeed(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.deed.record');
    const { doc, ref } = await load('leases', body.lease);
    await require(op, [P.propose], doc ? placeOf(doc) : null, ref);
    const l = doc!, place = placeOf(l), today = istDay(op.at);
    const S = (await settingsOf(l.institution)).settings;
    const requestKey = keyOf(body.requestKey);
    const deedNumber = typeof body.deedNumber === 'string' && deedPattern.test(body.deedNumber.trim()) ? body.deedNumber.trim() : null;
    const executedOn = validDay(body.executedOn) ? body.executedOn : null;
    const office = body.registrationOffice === undefined || body.registrationOffice === '' ? undefined : text(body.registrationOffice, 3, 80);
    const regNo = body.registrationNumber === undefined || body.registrationNumber === '' ? undefined : typeof body.registrationNumber === 'string' && deedPattern.test(body.registrationNumber.trim()) ? body.registrationNumber.trim() : null;
    const stampMinor = toPaise(body.stampDuty);
    const documentHash = typeof body.documentHash === 'string' && hashPattern.test(body.documentHash.trim().toLowerCase()) ? body.documentHash.trim().toLowerCase() : null;
    const invalid = !requestKey ? 'request_key_required' : !deedNumber ? 'invalid_deed_number' : !executedOn || executedOn > today ? 'invalid_execution_date'
      : office === null ? 'invalid_registration_office' : regNo === null ? 'invalid_registration_number' : stampMinor === null || stampMinor < 0 ? 'invalid_stamp_duty' : !documentHash ? 'document_hash_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, l.id, { ...leaseFacts(l), field: invalid });
    const sampleStampMinor = Math.round(l.rentMinor * 12 * S.sampleStampDutyPercent / 100);
    const print = fingerprint({ lease: l.id, deedNumber, executedOn, office: office ?? null, regNo: regNo ?? null, stampMinor, documentHash });
    return guarded(op, place, l.id, async tx => {
      const fresh = await activeLease(tx, l);
      const r = await create(tx, op, place, 'deed', { requestKey: requestKey!, fingerprint: print, leaseId: l.id, propertyId: l.propertyId, dedupeKey: 'deed|' + l.id, status: 'recorded',
        data: { leaseNumber: l.number, deedNumber, executedOn, ...(office ? { registrationOffice: office } : {}), ...(regNo ? { registrationNumber: regNo } : {}), stampDutyMinor: stampMinor, documentHash,
          sampleStampDutyMinor: sampleStampMinor, stampDutyCheck: stampMinor === sampleStampMinor ? 'matches_sample' : 'differs_from_sample', sampleStampDutyPercent: S.sampleStampDutyPercent } },
        { ...leaseFacts(l), stampDutyMinor: stampMinor!, sampleStampDutyMinor: sampleStampMinor, registered: !!regNo });
      if (!r.replayed) await updateLease(tx, fresh, {}, { deed: { recordId: r.record.id, number: deedNumber!, executedOn: executedOn! } }, op.actor.personId, 'deed recorded');
      return { deed: r.record, replayed: r.replayed };
    });
  }
  async function demandDeposit(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.deposit.demand');
    const { doc, ref } = await load('leases', body.lease);
    await require(op, [P.demand], doc ? placeOf(doc) : null, ref);
    const l = doc!, place = placeOf(l);
    const S = (await settingsOf(l.institution)).settings;
    const requestKey = keyOf(body.requestKey);
    if (!requestKey) return refuse(op, 'request_key_required', 400, place, l.id, leaseFacts(l));
    const amountMinor = l.rentMinor * S.depositMonths;
    if (amountMinor <= 0) return refuse(op, 'deposit_not_required', 409, place, l.id, { ...leaseFacts(l), depositMonths: S.depositMonths });
    return guarded(op, place, l.id, async tx => {
      await activeLease(tx, l);
      const r = await create(tx, op, place, 'deposit', { requestKey: requestKey, fingerprint: fingerprint({ lease: l.id, amountMinor }), leaseId: l.id, propertyId: l.propertyId, dedupeKey: 'deposit|' + l.id,
        status: 'demanded', data: { leaseNumber: l.number, amountMinor, depositMonths: S.depositMonths, receivedMinor: 0, adjustedMinor: 0, refundedMinor: 0, payments: [] } },
        { ...leaseFacts(l), amountMinor, depositMonths: S.depositMonths });
      return { deposit: r.record, replayed: r.replayed };
    });
  }
  async function receiveDeposit(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.deposit.receive');
    const { doc, ref } = await load('estateRecords', body.deposit);
    await require(op, [P.receipt], doc && doc.type === 'deposit' ? placeOf(doc) : null, ref);
    const d = doc!, place = placeOf(d), me = op.actor.personId;
    const requestKey = keyOf(body.requestKey), pay = payment(body);
    const invalid = !requestKey ? 'request_key_required' : pay.invalid;
    if (invalid) return refuse(op, invalid, 400, place, d.id, { ...recFacts(d), field: invalid });
    return guarded(op, place, d.id, async tx => {
      await core.activeIn(tx, d.institution, 'estate', ['suspended']);
      const fresh = (await tx.get('estateRecords', d.id))!;
      const same = (fresh.data.payments as { requestKey: string; by: string }[]).find(x => x.requestKey === requestKey);
      if (same) { await tx.append(event(op, 'allowed', place, fresh.id, { ...recFacts(fresh), replayed: true })); return { deposit: fresh, replayed: true }; }
      if (fresh.status !== 'demanded') throw new Refusal('deposit_not_due', 409, { ...recFacts(fresh), status: fresh.status });
      const at = op.at.toISOString(), amountMinor = fresh.data.amountMinor as number;
      if (upiAmountCheck(body, amountMinor)) throw new Refusal('upi_amount_mismatch', 409, { ...recFacts(fresh), amountMinor });
      const posted = await postEstateEntry(tx, { institution: d.institution, jurisdiction: d.jurisdiction, sourceKey: 'deposit-receipt|' + d.id, kind: 'deposit_receipt', by: me, at: op.at,
        refs: { deposit: d.id, number: d.number ?? '', lease: fresh.data.leaseNumber, mode: pay.mode }, memo: `Security deposit ${d.number} received`, synthetic: !!op.actor.synthetic },
        [[money(pay.mode), amountMinor], ['depositLiability', -amountMinor]]);
      const done = await transition(tx, fresh, 'demanded', { status: 'held', data: { ...fresh.data, receivedMinor: amountMinor, payments: [{ requestKey, kind: 'receipt', amountMinor, mode: pay.mode,
        ...(pay.reference ? { reference: pay.reference } : {}), by: me, at, journalEntryId: posted.id }] } }, me, 'deposit received');
      await tx.append(event(op, 'allowed', place, d.id, { ...recFacts(d), amountMinor, mode: pay.mode, reference: pay.reference ? redactText(pay.reference) : 'none', journalEntry: posted.id }));
      return { deposit: done, replayed: false };
    });
  }

  // ================= M09-01 renewal, M09-02 revision =================
  async function proposeChange(session: string, body: Record<string, unknown>, type: 'renewal' | 'revision') {
    const op = await operation(session, 'estate.' + type + '.propose');
    const { doc, ref } = await load('leases', body.lease);
    await require(op, [P.propose], doc ? placeOf(doc) : null, ref);
    const l = doc!, place = placeOf(l), month = monthOf(istDay(op.at));
    await courtHeld(op, place, l.id, l.institution, { lease: [l.id, l.number], property: [l.propertyId, l.propertyNumber] }, leaseFacts(l));
    const S = (await settingsOf(l.institution)).settings;
    const requestKey = keyOf(body.requestKey), rentMinor = toPaise(body.rent), reason = text(body.reason, 5, 250);
    const months = type === 'renewal' ? intOf(body.months) : null;
    const fromMonth = type === 'revision' ? (typeof body.fromMonth === 'string' && monthPattern.test(body.fromMonth) ? body.fromMonth : null) : addMonths(l.endMonth, 1);
    const current = (p: string) => l.schedule.find(x => x.period === p)?.rentMinor ?? l.rentMinor;
    const base = type === 'renewal' ? current(l.endMonth) : fromMonth ? current(fromMonth) : l.rentMinor;
    const maxPct = type === 'renewal' ? S.renewalMaxEscalationPercent : S.revisionMaxPercent;
    const invalid = !requestKey ? 'request_key_required' : rentMinor === null || rentMinor < estatePolicy.rent.minimumMinor || rentMinor > estatePolicy.rent.maximumMinor ? 'invalid_rent' : !reason ? 'reason_required'
      : type === 'renewal' && (months === null || months < 1 || months > estatePolicy.term.maximumMonths) ? 'invalid_term'
      : type === 'revision' && (!fromMonth || !l.schedule.some(x => x.period === fromMonth)) ? 'invalid_from_month' : null;
    if (invalid) return refuse(op, invalid, 400, place, l.id, { ...leaseFacts(l), field: invalid });
    const changePct = Math.abs(rentMinor! - base) * 100 / base;
    if (type === 'renewal' && rentMinor! > base * (100 + maxPct) / 100) return refuse(op, 'escalation_above_limit', 409, place, l.id, { ...leaseFacts(l), rentMinor: rentMinor!, currentMinor: base, maxPercent: maxPct });
    if (type === 'revision' && changePct > maxPct) return refuse(op, 'revision_above_limit', 409, place, l.id, { ...leaseFacts(l), rentMinor: rentMinor!, currentMinor: base, maxPercent: maxPct });
    if (type === 'renewal' && month < addMonths(l.endMonth, 1 - S.renewalWindowMonths)) return refuse(op, 'renewal_window_not_open', 409, place, l.id, { ...leaseFacts(l), endMonth: l.endMonth, windowMonths: S.renewalWindowMonths });
    const print = fingerprint({ lease: l.id, type, rentMinor, months, fromMonth, reason });
    return guarded(op, place, l.id, async tx => {
      const fresh = await activeLease(tx, l);
      if (type === 'revision') {
        const lastRevision = (await tx.find('estateRecords', { leaseId: l.id, type: 'revision', status: 'approved' })).map(r => r.data.fromMonth as string).sort().at(-1);
        const earliest = addMonths(lastRevision ?? fresh.startMonth, S.revisionMinMonthsApart);
        if (fromMonth! < earliest) throw new Refusal('revision_too_soon', 409, { ...leaseFacts(fresh), earliestMonth: earliest });
        const raised = await tx.find('rentDemands', { leaseId: l.id });
        if (raised.some(d => d.period >= fromMonth!)) throw new Refusal('month_already_demanded', 409, { ...leaseFacts(fresh), fromMonth: fromMonth! });
      }
      const r = await create(tx, op, place, type, { requestKey: requestKey!, fingerprint: print, leaseId: l.id, propertyId: l.propertyId, openKey: type + '|' + l.id, status: 'proposed',
        data: { leaseNumber: l.number, rentMinor, previousRentMinor: base, fromMonth, ...(months ? { months, toMonth: addMonths(fresh.endMonth, months) } : {}), reason, changePercent: Math.round(changePct * 100) / 100 } },
        { ...leaseFacts(l), rentMinor: rentMinor!, previousRentMinor: base, fromMonth: fromMonth!, ...(months ? { months } : {}) });
      return { [type]: r.record, record: r.record, replayed: r.replayed };
    });
  }
  async function decideChange(session: string, body: Record<string, unknown>, type: 'renewal' | 'revision') {
    const op = await operation(session, 'estate.' + type + '.decide');
    const { doc, ref } = await load('estateRecords', body[type]);
    if (!doc || doc.type !== type) { await require(op, [P.approve], null, ref); throw new Error('unreachable'); }
    const r = doc, place = placeOf(r);
    const authority = await approverFor(op, place, r.by, r.data.rentMinor, r.id, recFacts(r));
    const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
    const reason = text(body.reason, 5, 250);
    if (!decision || !reason) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place, r.id, recFacts(r));
    if (decision === 'approve') await courtHeld(op, place, r.id, r.institution, { lease: [r.leaseId!, r.data.leaseNumber ?? ''], property: [r.propertyId ?? ''] }, recFacts(r));
    return guarded(op, place, r.id, async tx => {
      const l = await activeLease(tx, (await tx.get('leases', r.leaseId!))!);
      const at = op.at.toISOString(), me = op.actor.personId, outcome = decision === 'approve' ? 'approved' : 'rejected';
      const done = await transition(tx, r, 'proposed', { status: outcome, data: { ...r.data, decision: { by: me, at, reason: reason!, authorityReference: authority.authorityReference ?? '' } } }, me, type + ' ' + outcome, ['openKey']);
      let lease = l;
      if (decision === 'approve' && type === 'renewal') {
        if (l.endMonth !== addMonths(r.data.fromMonth, -1)) throw new Refusal('lease_changed_since_proposal', 409, leaseFacts(l));
        const added: LeasePeriod[] = Array.from({ length: r.data.months as number }, (_, i) => { const period = addMonths(r.data.fromMonth, i); return { period, dueOn: `${period}-${String(l.dueDay).padStart(2, '0')}`, rentMinor: r.data.rentMinor, renewalId: r.id }; });
        lease = await updateLease(tx, l, { endMonth: l.endMonth }, { schedule: [...l.schedule, ...added], endMonth: added.at(-1)!.period, termMonths: l.termMonths + added.length }, me, 'renewed to ' + added.at(-1)!.period);
      }
      if (decision === 'approve' && type === 'revision') {
        const raised = await tx.find('rentDemands', { leaseId: l.id });
        if (raised.some(d => d.period >= r.data.fromMonth)) throw new Refusal('month_already_demanded', 409, { ...leaseFacts(l), fromMonth: r.data.fromMonth });
        lease = await updateLease(tx, l, {}, { schedule: l.schedule.map(s => s.period >= r.data.fromMonth ? { ...s, rentMinor: r.data.rentMinor, revisionId: r.id } : s) }, me, 'rent revised from ' + r.data.fromMonth);
      }
      await tx.append({ ...event(op, 'allowed', place, r.id, { ...recFacts(r), decision, proposedBy: r.by, rentMinor: r.data.rentMinor, authorityReference: redactText(authority.authorityReference ?? ''),
        decisionReason: redactText(reason!, 250) }), action: 'estate.' + type + '.' + decision });
      return { [type]: done, record: done, lease };
    });
  }

  // ================= M09-01: closure and deposit refund =================
  async function requestClosure(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.closure.request');
    const { doc, ref } = await load('leases', body.lease);
    await require(op, [P.propose], doc ? placeOf(doc) : null, ref);
    const l = doc!, place = placeOf(l);
    await courtHeld(op, place, l.id, l.institution, { lease: [l.id, l.number], property: [l.propertyId, l.propertyNumber] }, leaseFacts(l));
    const requestKey = keyOf(body.requestKey);
    const kind = typeof body.kind === 'string' && closureKinds.some(([k]) => k === body.kind) ? body.kind : null;
    const lastMonth = typeof body.lastMonth === 'string' && monthPattern.test(body.lastMonth) ? body.lastMonth : null;
    const reason = text(body.reason, 5, 250);
    const evictionCase = body.evictionCase === undefined || body.evictionCase === '' ? undefined : typeof body.evictionCase === 'string' && casePattern.test(body.evictionCase.trim()) ? body.evictionCase.trim() : null;
    const invalid = !requestKey ? 'request_key_required' : !kind ? 'invalid_closure_kind' : !lastMonth || lastMonth < addMonths(l.startMonth, -1) || lastMonth > l.endMonth ? 'invalid_last_month'
      : kind === 'expiry' && lastMonth !== l.endMonth ? 'expiry_is_end_of_term' : !reason ? 'reason_required' : evictionCase === null ? 'invalid_case_number' : null;
    if (invalid) return refuse(op, invalid, 400, place, l.id, { ...leaseFacts(l), field: invalid });
    const print = fingerprint({ lease: l.id, kind, lastMonth, reason, evictionCase: evictionCase ?? null });
    return guarded(op, place, l.id, async tx => {
      const fresh = await activeLease(tx, l);
      const raised = await tx.find('rentDemands', { leaseId: l.id });
      if (raised.some(d => d.period > lastMonth!)) throw new Refusal('months_after_closure_demanded', 409, { ...leaseFacts(fresh), lastMonth: lastMonth! });
      const link = evictionCase ? await govCase(tx, l.institution, evictionCase) : undefined;
      const r = await create(tx, op, place, 'closure', { requestKey: requestKey!, fingerprint: print, leaseId: l.id, propertyId: l.propertyId, openKey: 'closure|' + l.id, status: 'requested',
        data: { leaseNumber: l.number, kind, lastMonth, reason, ...(link ? { evictionCase: link } : {}) } }, { ...leaseFacts(l), kind: kind!, lastMonth: lastMonth!, linkedCase: !!link });
      return { closure: r.record, replayed: r.replayed };
    });
  }
  async function decideClosure(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.closure.decide');
    const { doc, ref } = await load('estateRecords', body.closure);
    if (!doc || doc.type !== 'closure') { await require(op, [P.approve], null, ref); throw new Error('unreachable'); }
    const r = doc, place = placeOf(r);
    const S = (await settingsOf(r.institution)).settings;
    const authority = S.closureNeedsApprover ? await approverFor(op, place, r.by, 0, r.id, recFacts(r)) : { authorityReference: '' };
    if (!S.closureNeedsApprover) await require(op, [P.approve, P.propose], place, r.id, readAs(op));
    const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
    const reason = text(body.reason, 5, 250);
    if (!decision || !reason) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place, r.id, recFacts(r));
    if (decision === 'approve') await courtHeld(op, place, r.id, r.institution, { lease: [r.leaseId!, r.data.leaseNumber ?? ''], property: [r.propertyId ?? ''] }, recFacts(r));
    return guarded(op, place, r.id, async tx => {
      const l = await activeLease(tx, (await tx.get('leases', r.leaseId!))!);
      const at = op.at.toISOString(), me = op.actor.personId, today = istDay(op.at);
      const outcome = decision === 'approve' ? 'approved' : 'rejected';
      if (decision === 'reject') {
        const done = await transition(tx, r, 'requested', { status: 'rejected', data: { ...r.data, decision: { by: me, at, reason } } }, me, 'closure rejected', ['openKey']);
        await tx.append({ ...event(op, 'allowed', place, r.id, { ...recFacts(r), decision, requestedBy: r.by, decisionReason: redactText(reason!, 250) }), action: 'estate.closure.reject' });
        return { closure: done, lease: l };
      }
      const raised = await tx.find('rentDemands', { leaseId: l.id });
      if (raised.some(d => d.period > r.data.lastMonth)) throw new Refusal('months_after_closure_demanded', 409, { ...leaseFacts(l), lastMonth: r.data.lastMonth });
      // LR-13 / LR-11: the deposit held settles the oldest outstanding demands first (deposit-adjustment receipts), the rest is refundable.
      const [deposit] = await tx.find('estateRecords', { institution: l.institution, dedupeKey: 'deposit|' + l.id });
      let available = deposit?.status === 'held' ? deposit.data.receivedMinor - deposit.data.adjustedMinor - deposit.data.refundedMinor : 0;
      const adjustments: { demand: string; number: string; amountMinor: number }[] = [];
      if (S.depositOffsetsArrears && available > 0) {
        for (const d of raised.filter(x => x.receivedMinor < x.amountMinor).sort((a, b) => a.period.localeCompare(b.period))) {
          if (available <= 0) break;
          const amount = Math.min(available, d.amountMinor - d.receivedMinor);
          adjustments.push(await settleFromDeposit(tx, op, d, amount, deposit!));
          available -= amount;
        }
      }
      const arrearsMinor = (await tx.find('rentDemands', { leaseId: l.id })).reduce((t, d) => t + d.amountMinor - d.receivedMinor, 0);
      const adjustedMinor = adjustments.reduce((t, x) => t + x.amountMinor, 0);
      if (deposit && deposit.status === 'held') {
        const fresh = (await tx.get('estateRecords', deposit.id))!;
        await transition(tx, fresh, 'held', { status: available > 0 ? 'refund_due' : 'settled', data: { ...fresh.data, adjustedMinor: fresh.data.adjustedMinor + adjustedMinor, refundDueMinor: available,
          closureId: r.id, closureRequestedBy: r.by } }, me, available > 0 ? 'refund due after closure' : 'settled against arrears');
      }
      const closed = await updateLease(tx, l, { status: 'active' }, { status: 'closed', schedule: l.schedule.filter(s => s.period <= r.data.lastMonth),
        endMonth: r.data.lastMonth < l.startMonth ? l.startMonth : r.data.lastMonth, closure: { recordId: r.id, number: r.number ?? '', kind: r.data.kind, closedOn: today } }, me, 'closed (' + r.data.kind + ')', ['open']);
      const prop = (await tx.get('properties', l.propertyId))!;
      if (!await tx.update('properties', prop.id, { version: prop.version, activeLeaseId: l.id }, { status: 'vacant', version: prop.version + 1, history: [...prop.history, entry(me, at, 'vacated', { lease: l.number })] }, ['activeLeaseId'])) throw new Retry();
      const done = await transition(tx, r, 'requested', { status: outcome, data: { ...r.data, closedOn: today, arrearsAfterMinor: arrearsMinor, depositAdjustedMinor: adjustedMinor, refundDueMinor: available, adjustments,
        decision: { by: me, at, reason, authorityReference: authority.authorityReference ?? '' } } }, me, 'closure approved', ['openKey']);
      await tx.append({ ...event(op, 'allowed', place, r.id, { ...recFacts(r), decision, requestedBy: r.by, kind: r.data.kind, lastMonth: r.data.lastMonth, depositAdjustedMinor: adjustedMinor,
        refundDueMinor: available, arrearsAfterMinor: arrearsMinor, authorityReference: redactText(authority.authorityReference ?? ''), decisionReason: redactText(reason!, 250) }), action: 'estate.closure.approve' });
      return { closure: done, lease: closed };
    });
  }
  // Rent settled from the deposit: a receipt numbered like any other (mode deposit-adjustment), posted Dr deposit liability, Cr rent receivable.
  async function settleFromDeposit(tx: HospitalityTx, op: Operation, d: RentDemand, amountMinor: number, deposit: EstateRecord) {
    const temple = await options.registry.temple(d.institution);
    const seq = await tx.nextNumber(d.institution, 'ESTATE-RRC');
    const number = `${temple?.registryCode ?? d.institution}/RRC/${String(seq).padStart(6, '0')}`;
    const id = randomUUID(), at = op.at.toISOString(), me = op.actor.personId;
    const posted = await postEstateEntry(tx, { institution: d.institution, jurisdiction: d.jurisdiction, sourceKey: 'rent-receipt|' + id, kind: 'rent_deposit_adjustment', by: me, at: op.at,
      refs: { receipt: id, number, demand: d.number, deposit: deposit.number ?? '' }, memo: `Rent ${d.number} settled from deposit ${deposit.number}`, synthetic: !!op.actor.synthetic },
      [['depositLiability', amountMinor], ['rentReceivable', -amountMinor]]);
    const outstanding = d.amountMinor - d.receivedMinor;
    const receipt: RentReceipt = { id, institution: d.institution, jurisdiction: d.jurisdiction, number, seq, requestKey: 'deposit-adjustment-' + id.slice(0, 18), fingerprint: fingerprint({ demand: d.id, amountMinor, deposit: deposit.id }),
      demandId: d.id, demandNumber: d.number, leaseId: d.leaseId, leaseNumber: d.leaseNumber, propertyId: d.propertyId, period: d.period, amountMinor, mode: 'deposit-adjustment', reference: deposit.number,
      receivedOn: istDay(op.at), source: op.actor.synthetic ? 'synthetic' : 'manual', outstandingBeforeMinor: outstanding, outstandingAfterMinor: outstanding - amountMinor,
      recordedBy: me, recordedRole: op.actor.assignment!.role, recordedAt: at, journalEntryId: posted.id, ...synthetic(op) };
    if (await tx.insert('rentReceipts', receipt) === 'duplicate') throw new Retry();
    const receivedMinor = d.receivedMinor + amountMinor;
    if (!await tx.update('rentDemands', d.id, { version: d.version, receivedMinor: d.receivedMinor }, { receivedMinor, receiptIds: [...d.receiptIds, id], status: receivedMinor >= d.amountMinor ? 'paid' : 'part_paid', version: d.version + 1 })) throw new Retry();
    await tx.append({ ...event(op, 'allowed', placeOf(d), id, { demand: d.id, demandNumber: d.number, lease: d.leaseId, receipt: id, receiptNumber: number, amountMinor, mode: 'deposit-adjustment', journalEntry: posted.id }), action: 'estate.receipt.deposit_adjustment' });
    return { demand: d.id, number: d.number, amountMinor };
  }
  async function refundDeposit(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.deposit.refund');
    const { doc, ref } = await load('estateRecords', body.deposit);
    await require(op, [P.receipt], doc && doc.type === 'deposit' ? placeOf(doc) : null, ref);
    const d = doc!, place = placeOf(d), me = op.actor.personId;
    const S = (await settingsOf(d.institution)).settings;
    const requestKey = keyOf(body.requestKey), pay = payment(body);
    const invalid = !requestKey ? 'request_key_required' : pay.invalid;
    if (invalid) return refuse(op, invalid, 400, place, d.id, { ...recFacts(d), field: invalid });
    if (S.depositRefundSeparateApprover && d.data.closureRequestedBy === me) return refuse(op, 'refund_by_closure_requester', 409, place, d.id, recFacts(d));
    const gate = options.refundApprovals, twoLevel = !!gate && await gate.required(d.institution);
    return guarded(op, place, d.id, async tx => {
      const fresh = (await tx.get('estateRecords', d.id))!;
      const same = (fresh.data.payments as { requestKey: string }[]).find(x => x.requestKey === requestKey);
      if (same) { await tx.append(event(op, 'allowed', place, fresh.id, { ...recFacts(fresh), replayed: true })); return { deposit: fresh, replayed: true }; }
      if (fresh.status !== 'refund_due') throw new Refusal('no_refund_due', 409, { ...recFacts(fresh), status: fresh.status });
      const amountMinor = fresh.data.refundDueMinor as number, at = op.at.toISOString();
      // Two approvals (finance check, then the Executive Officer) before the deposit is paid back at an EO-final temple.
      const g = gate ? await gate.take(tx, me, { module: 'estate', targetId: d.id, number: d.number ?? d.id, institution: d.institution, jurisdiction: d.jurisdiction, amountMinor }, twoLevel) : { proceed: true as const };
      if (!g.proceed) { await tx.append(event(op, 'allowed', place, d.id, { ...recFacts(d), amountMinor, stage: 'approval_requested' })); return { deposit: fresh, replayed: false, awaitingApproval: true }; }
      const posted = await postEstateEntry(tx, { institution: d.institution, jurisdiction: d.jurisdiction, sourceKey: 'deposit-refund|' + d.id, kind: 'deposit_refund', by: me, at: op.at,
        refs: { deposit: d.id, number: d.number ?? '', lease: fresh.data.leaseNumber, mode: pay.mode }, memo: `Security deposit ${d.number} refunded`, synthetic: !!op.actor.synthetic },
        [['depositLiability', amountMinor], [money(pay.mode), -amountMinor]]);
      const done = await transition(tx, fresh, 'refund_due', { status: 'refunded', data: { ...fresh.data, refundedMinor: amountMinor, refundDueMinor: 0,
        payments: [...fresh.data.payments, { requestKey, kind: 'refund', amountMinor, mode: pay.mode, ...(pay.reference ? { reference: pay.reference } : {}), by: me, at, journalEntryId: posted.id }] } }, me, 'deposit refunded');
      await tx.append(event(op, 'allowed', place, d.id, { ...recFacts(d), amountMinor, mode: pay.mode, reference: pay.reference ? redactText(pay.reference) : 'none', journalEntry: posted.id }));
      return { deposit: done, replayed: false };
    });
  }

  // ================= M09-02: SAMPLE late fees and taxes as charges =================
  async function assessCharge(session: string, body: Record<string, unknown>, kind: 'late_fee' | 'tax') {
    const op = await operation(session, kind === 'late_fee' ? 'estate.charge.late_fee' : 'estate.charge.tax');
    const { doc, ref } = await load('rentDemands', body.demand);
    await require(op, [P.demand], doc ? placeOf(doc) : null, ref);
    const d = doc!, place = placeOf(d), today = istDay(op.at);
    const S = (await settingsOf(d.institution)).settings;
    const requestKey = keyOf(body.requestKey);
    if (!requestKey) return refuse(op, 'request_key_required', 400, place, d.id, { demand: d.id });
    return guarded(op, place, d.id, async tx => {
      await core.activeIn(tx, d.institution, 'estate');
      const fresh = (await tx.get('rentDemands', d.id))!;
      const [earlier] = await tx.find('estateRecords', { institution: d.institution, requestKey });
      let amountMinor: number, dedupeKey: string, detail: Record<string, string | number>;
      if (kind === 'late_fee') {
        const s = demandState(fresh, today);
        const step = Math.floor(s.daysPastDue / S.lateFeeAfterDays);
        if (!earlier && (!s.overdue || step < 1)) throw new Refusal('not_overdue_enough', 409, { demand: d.id, daysPastDue: s.daysPastDue, afterDays: S.lateFeeAfterDays });
        if (!earlier && S.sampleLateFeePercent <= 0) throw new Refusal('late_fee_not_configured', 409, { demand: d.id });
        amountMinor = Math.ceil(s.outstandingMinor * S.sampleLateFeePercent / 100); dedupeKey = 'late-fee|' + d.id + '|' + step;
        detail = { daysPastDue: s.daysPastDue, step, percent: S.sampleLateFeePercent };
      } else {
        const prop = (await tx.get('properties', fresh.propertyId))!;
        if (!earlier && (S.sampleGstPercent <= 0 || !S.gstKinds.includes(prop.kind))) throw new Refusal('tax_not_applicable', 409, { demand: d.id, kind: prop.kind });
        amountMinor = Math.round(fresh.amountMinor * S.sampleGstPercent / 100); dedupeKey = 'tax|' + d.id;
        detail = { percent: S.sampleGstPercent, propertyKind: prop.kind };
      }
      if (earlier) return create(tx, op, place, 'charge', { requestKey, fingerprint: fingerprint({ demand: d.id, kind }), status: earlier.status, data: {} }, {}).then(r => ({ charge: r.record, replayed: r.replayed }));
      if (amountMinor <= 0) throw new Refusal('nothing_to_charge', 409, { demand: d.id });
      const r = await create(tx, op, place, 'charge', { requestKey, fingerprint: fingerprint({ demand: d.id, kind }), leaseId: fresh.leaseId, propertyId: fresh.propertyId, demandId: d.id, dedupeKey, status: 'open',
        data: { kind, sample: true, demandNumber: fresh.number, leaseNumber: fresh.leaseNumber, period: fresh.period, amountMinor, receivedMinor: 0, payments: [], ...detail } },
        { demand: d.id, demandNumber: fresh.number, chargeKind: kind, amountMinor, sample: true, ...detail });
      const posted = await postEstateEntry(tx, { institution: d.institution, jurisdiction: d.jurisdiction, sourceKey: 'estate-charge|' + r.record.id, kind: kind === 'tax' ? 'rent_tax_sample' : 'rent_late_fee', by: op.actor.personId, at: op.at,
        refs: { charge: r.record.id, number: r.record.number ?? '', demand: fresh.number }, memo: `${kind === 'tax' ? 'SAMPLE tax' : 'Late fee (SAMPLE rate)'} ${r.record.number} on ${fresh.number}`, synthetic: !!op.actor.synthetic },
        [['rentReceivable', amountMinor], [kind === 'tax' ? 'taxPayable' : 'lateFeeIncome', -amountMinor]]);
      if (!await tx.update('estateRecords', r.record.id, { version: 1 }, { data: { ...r.record.data, journalEntryId: posted.id } })) throw new Retry();
      return { charge: { ...r.record, data: { ...r.record.data, journalEntryId: posted.id } }, replayed: false };
    });
  }
  async function payCharge(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.charge.pay');
    const { doc, ref } = await load('estateRecords', body.charge);
    await require(op, [P.receipt], doc && doc.type === 'charge' ? placeOf(doc) : null, ref);
    const c = doc!, place = placeOf(c), me = op.actor.personId;
    const requestKey = keyOf(body.requestKey), pay = payment(body), amountMinor = toPaise(body.amount);
    const invalid = !requestKey ? 'request_key_required' : amountMinor === null || amountMinor <= 0 ? 'invalid_amount' : pay.invalid ?? upiAmountCheck(body, amountMinor);
    if (invalid) return refuse(op, invalid, 400, place, c.id, { ...recFacts(c), field: invalid });
    return guarded(op, place, c.id, async tx => {
      await core.activeIn(tx, c.institution, 'estate', ['suspended']);
      const fresh = (await tx.get('estateRecords', c.id))!;
      const payments = fresh.data.payments as { requestKey: string; amountMinor: number; by: string }[];
      const same = payments.find(x => x.requestKey === requestKey);
      if (same) {
        if (same.amountMinor !== amountMinor || same.by !== me) throw new Refusal('request_key_reused', 409, recFacts(fresh));
        await tx.append(event(op, 'allowed', place, fresh.id, { ...recFacts(fresh), replayed: true })); return { charge: fresh, replayed: true };
      }
      const outstanding = fresh.data.amountMinor - fresh.data.receivedMinor;
      if (outstanding <= 0) throw new Refusal('charge_already_paid', 409, recFacts(fresh));
      if (amountMinor! > outstanding) throw new Refusal('over_allocation', 409, { ...recFacts(fresh), amountMinor: amountMinor!, outstandingMinor: outstanding });
      const at = op.at.toISOString(), n = payments.length + 1;
      const posted = await postEstateEntry(tx, { institution: c.institution, jurisdiction: c.jurisdiction, sourceKey: 'estate-charge-payment|' + c.id + '|' + n, kind: 'rent_charge_payment', by: me, at: op.at,
        refs: { charge: c.id, number: c.number ?? '', mode: pay.mode }, memo: `Payment ${n} of charge ${c.number}`, synthetic: !!op.actor.synthetic }, [[money(pay.mode), amountMinor!], ['rentReceivable', -amountMinor!]]);
      const receivedMinor = fresh.data.receivedMinor + amountMinor!;
      const done = await transition(tx, fresh, fresh.status, { status: receivedMinor >= fresh.data.amountMinor ? 'paid' : 'part_paid', data: { ...fresh.data, receivedMinor,
        payments: [...payments, { requestKey, amountMinor, mode: pay.mode, ...(pay.reference ? { reference: pay.reference } : {}), by: me, at, journalEntryId: posted.id }] } }, me, 'charge payment');
      await tx.append(event(op, 'allowed', place, c.id, { ...recFacts(c), amountMinor: amountMinor!, mode: pay.mode, outstandingAfterMinor: outstanding - amountMinor!, journalEntry: posted.id }));
      return { charge: done, replayed: false };
    });
  }

  // ================= M09-02: notices, encroachment, eviction-case link =================
  // A case of the temple in Staff & Governance, by its number (read only: this module never creates or changes a case).
  async function govCase(tx: HospitalityTx, institution: string, number: string) {
    const [c] = (await tx.find('govCases', { number })).filter(x => (x as { institution?: string }).institution === institution);
    if (!c) throw new Refusal('case_not_found', 409, { caseRef: number.slice(0, 64) });
    return { caseId: c.id, caseNumber: number };
  }
  async function issueNotice(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.notice.issue');
    const kind = typeof body.kind === 'string' && noticeKinds.some(([k]) => k === body.kind) ? body.kind : null;
    const target = kind === 'encroachment' ? await load('estateRecords', body.encroachment) : await load('leases', body.lease);
    const doc = target.doc && (kind !== 'encroachment' || (target.doc as EstateRecord).type === 'encroachment') ? target.doc : null;
    await require(op, [P.propose], doc ? placeOf(doc) : null, target.ref);
    const place = placeOf(doc!), today = istDay(op.at);
    const S = (await settingsOf(place.id)).settings;
    const requestKey = keyOf(body.requestKey), note = body.note === undefined || body.note === '' ? undefined : text(body.note, 5, 400);
    const invalid = !requestKey ? 'request_key_required' : !kind ? 'invalid_notice_kind' : note === null ? 'invalid_note' : null;
    if (invalid) return refuse(op, invalid, 400, place, doc!.id, { field: invalid });
    return guarded(op, place, doc!.id, async tx => {
      await core.activeIn(tx, place.id, 'estate', ['suspended']);
      const [earlier] = await tx.find('estateRecords', { institution: place.id, requestKey });
      const print = fingerprint({ target: doc!.id, kind, note: note ?? null });
      if (earlier) return create(tx, op, place, 'notice', { requestKey: requestKey!, fingerprint: print, status: earlier.status, data: {} }, {}).then(r => ({ notice: r.record, replayed: r.replayed }));
      let data: Record<string, unknown>, dedupeKey: string, leaseId: string | undefined, propertyId: string | undefined;
      if (kind === 'encroachment') {
        const e = (await tx.get('estateRecords', doc!.id))!;
        if (e.status === 'resolved') throw new Refusal('encroachment_resolved', 409, recFacts(e));
        data = { kind, encroachmentNumber: e.number, propertyNumber: e.data.propertyNumber, complyBy: new Date(Date.parse(today) + S.encroachmentComplyDays * 86_400_000).toISOString().slice(0, 10) };
        dedupeKey = 'notice|encroachment|' + e.id; propertyId = e.propertyId;
      } else {
        const l = (await tx.get('leases', doc!.id))!;
        leaseId = l.id; propertyId = l.propertyId;
        if (kind === 'arrears') {
          const overdue = (await tx.find('rentDemands', { leaseId: l.id })).map(d => ({ d, s: demandState(d, today) })).filter(x => x.s.overdue && x.s.daysPastDue >= S.arrearsNoticeAfterDays);
          if (!overdue.length) throw new Refusal('no_arrears_for_notice', 409, { ...leaseFacts(l), afterDays: S.arrearsNoticeAfterDays });
          data = { kind, leaseNumber: l.number, arrearsMinor: overdue.reduce((t, x) => t + x.s.outstandingMinor, 0), demands: overdue.map(x => x.d.number), oldestDaysPastDue: Math.max(...overdue.map(x => x.s.daysPastDue)) };
        } else data = { kind, leaseNumber: l.number, endMonth: l.endMonth };
        dedupeKey = 'notice|' + kind + '|' + l.id + '|' + monthOf(today);
      }
      const r = await create(tx, op, place, 'notice', { requestKey: requestKey!, fingerprint: print, leaseId, propertyId, dedupeKey, status: 'issued',
        data: { ...data, ...(note ? { note } : {}), issuedOn: today, template: 'estate-notice-' + kind + '-draft', templateState: 'engineering draft (LR-17), wording needs the legal cell' } },
        { noticeKind: kind!, target: doc!.id, ...(typeof data.arrearsMinor === 'number' ? { arrearsMinor: data.arrearsMinor } : {}) });
      if (kind === 'encroachment') {
        const e = (await tx.get('estateRecords', doc!.id))!;
        if (e.status === 'reported') await transition(tx, e, 'reported', { status: 'notice_issued', data: { ...e.data, noticeId: r.record.id, noticeNumber: r.record.number, complyBy: data.complyBy } }, op.actor.personId, 'notice issued');
      }
      return { notice: r.record, replayed: false };
    });
  }
  async function noticeDelivery(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.notice.delivery');
    const { doc, ref } = await load('estateRecords', body.notice);
    await require(op, [P.propose], doc && doc.type === 'notice' ? placeOf(doc) : null, ref);
    const n = doc!, place = placeOf(n), today = istDay(op.at);
    const step = body.step === 'dispatch' || body.step === 'acknowledge' || body.step === 'returned' ? body.step : null;
    const mode = typeof body.mode === 'string' && dispatchModes.some(([k]) => k === body.mode) ? body.mode : null;
    const reference = typeof body.reference === 'string' && refPattern.test(body.reference.trim()) ? body.reference.trim() : null;
    const on = body.on === undefined || body.on === '' ? today : validDay(body.on) ? body.on : null;
    const invalid = !step ? 'invalid_step' : step === 'dispatch' && !mode ? 'invalid_dispatch_mode' : step === 'dispatch' && !reference ? 'dispatch_reference_required' : !on || on > today ? 'invalid_date' : null;
    if (invalid) return refuse(op, invalid, 400, place, n.id, { ...recFacts(n), field: invalid });
    const from = step === 'dispatch' ? 'issued' : 'dispatched';
    return guarded(op, place, n.id, async tx => {
      const fresh = (await tx.get('estateRecords', n.id))!;
      const to = step === 'dispatch' ? 'dispatched' : step === 'acknowledge' ? 'acknowledged' : 'returned_undelivered';
      if (fresh.status === to) { await tx.append(event(op, 'allowed', place, n.id, { ...recFacts(n), step: step!, replayed: true })); return { notice: fresh, replayed: true }; }
      const done = await transition(tx, fresh, from, { status: to, data: { ...fresh.data, [step!]: { by: op.actor.personId, on, ...(mode ? { mode } : {}), ...(reference ? { reference } : {}), simulated: true } } }, op.actor.personId, 'notice ' + to);
      await tx.append(event(op, 'allowed', place, n.id, { ...recFacts(n), step: step!, ...(mode ? { mode } : {}), on: on!, simulated: true }));
      return { notice: done, replayed: false };
    });
  }
  async function reportEncroachment(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.encroachment.report');
    const { doc, ref } = await load('properties', body.property);
    await require(op, [P.propose], doc ? placeOf(doc) : null, ref);
    const p = doc!, place = placeOf(p), today = istDay(op.at);
    const requestKey = keyOf(body.requestKey), location = text(body.location, 3, 160), description = text(body.description, 10, 600);
    const extent = body.extentSqm === undefined || body.extentSqm === '' ? undefined : intOf(body.extentSqm);
    const observedOn = body.observedOn === undefined || body.observedOn === '' ? today : validDay(body.observedOn) ? body.observedOn : null;
    const photoHash = body.photoHash === undefined || body.photoHash === '' ? undefined : typeof body.photoHash === 'string' && hashPattern.test(body.photoHash.trim().toLowerCase()) ? body.photoHash.trim().toLowerCase() : null;
    const invalid = !requestKey ? 'request_key_required' : !location ? 'location_required' : !description ? 'description_required' : extent === null || (extent !== undefined && (extent < 1 || extent > 1_000_000)) ? 'invalid_area'
      : !observedOn || observedOn > today ? 'invalid_date' : photoHash === null ? 'invalid_photo_hash' : null;
    if (invalid) return refuse(op, invalid, 400, place, p.id, { property: p.id, field: invalid });
    return guarded(op, place, p.id, async tx => {
      await core.activeIn(tx, p.institution, 'estate', ['suspended', 'not_requested']);
      const r = await create(tx, op, place, 'encroachment', { requestKey: requestKey!, fingerprint: fingerprint({ property: p.id, location, description, extent: extent ?? null, observedOn, photoHash: photoHash ?? null }),
        propertyId: p.id, status: 'reported', data: { propertyNumber: p.number, propertyName: p.name, location, description, ...(extent ? { extentSqm: extent } : {}), observedOn, ...(photoHash ? { photoHash } : {}) } },
        { property: p.id, propertyNumber: p.number, ...(extent ? { extentSqm: extent } : {}), imageHashRecorded: !!photoHash, location: redactText(location!, 160) });
      return { encroachment: r.record, replayed: r.replayed };
    });
  }
  async function linkCase(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.case.link');
    const { doc, ref } = await load('estateRecords', body.record);
    const ok = doc && (doc.type === 'encroachment' || doc.type === 'closure');
    await require(op, [P.propose, P.approve], ok ? placeOf(doc!) : null, ref, ok ? readAs(op) : undefined);
    const r = doc!, place = placeOf(r);
    const number = typeof body.caseNumber === 'string' && casePattern.test(body.caseNumber.trim()) ? body.caseNumber.trim() : null;
    if (!number) return refuse(op, 'invalid_case_number', 400, place, r.id, recFacts(r));
    return guarded(op, place, r.id, async tx => {
      const fresh = (await tx.get('estateRecords', r.id))!;
      const link = await govCase(tx, r.institution, number);
      if (fresh.data.evictionCase?.caseId === link.caseId) { await tx.append(event(op, 'allowed', place, r.id, { ...recFacts(r), case: link.caseId, replayed: true })); return { record: fresh, replayed: true }; }
      if (fresh.data.evictionCase) throw new Refusal('case_already_linked', 409, { ...recFacts(fresh), caseNumber: fresh.data.evictionCase.caseNumber });
      const done = await transition(tx, fresh, fresh.status, { data: { ...fresh.data, evictionCase: { ...link, linkedBy: op.actor.personId, linkedAt: op.at.toISOString() } } }, op.actor.personId, 'linked to case ' + number);
      await tx.append(event(op, 'allowed', place, r.id, { ...recFacts(r), case: link.caseId, caseNumber: number }));
      return { record: done, replayed: false };
    });
  }
  async function resolveEncroachment(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'estate.encroachment.resolve');
    const { doc, ref } = await load('estateRecords', body.encroachment);
    if (!doc || doc.type !== 'encroachment') { await require(op, [P.approve], null, ref); throw new Error('unreachable'); }
    const e = doc, place = placeOf(e);
    const authority = await approverFor(op, place, e.by, 0, e.id, recFacts(e));
    const outcome = typeof body.outcome === 'string' && encroachmentOutcomes.some(([k]) => k === body.outcome) ? body.outcome : null;
    const reason = text(body.reason, 5, 250);
    if (!outcome || !reason) return refuse(op, !outcome ? 'invalid_outcome' : 'reason_required', 400, place, e.id, recFacts(e));
    return guarded(op, place, e.id, async tx => {
      const fresh = (await tx.get('estateRecords', e.id))!;
      if (fresh.status === 'resolved') throw new Refusal('encroachment_already_resolved', 409, recFacts(fresh));
      if (outcome === 'referred' && !fresh.data.evictionCase) throw new Refusal('case_link_required', 409, recFacts(fresh));
      const done = await transition(tx, fresh, fresh.status, { status: 'resolved', data: { ...fresh.data, outcome, resolution: { by: op.actor.personId, at: op.at.toISOString(), reason, authorityReference: authority.authorityReference ?? '' } } },
        op.actor.personId, 'resolved: ' + outcome);
      await tx.append(event(op, 'allowed', place, e.id, { ...recFacts(e), outcome, reportedBy: e.by, authorityReference: redactText(authority.authorityReference ?? ''), decisionReason: redactText(reason!, 250) }));
      return { encroachment: done };
    });
  }

  // ---- Reads: one record (drawer) and the lifecycle summary of a lease or property. Same readers as the estate page. ----
  async function record(session: string, id: string) {
    const op = await operation(session, 'estate.record.read');
    const { doc, ref } = await load('estateRecords', id);
    await require(op, P.read, doc ? placeOf(doc) : null, ref, readAs(op));
    const r = doc!, place = placeOf(r), me = op.actor.personId;
    await store.record(event(op, 'allowed', place, r.id, recFacts(r)));
    const decidable = isDecidable(r);
    const bids = r.type === 'auction' ? (r.data.bids as { phone?: string }[]).map(({ phone, ...b }) => ({ ...b, ...(phone ? { phone: '••••••' + phone.slice(-4) } : {}) })) : undefined;
    // Audit trail of this record (allowed and refused steps), from the evidence log when one is configured.
    const events = options.evidenceLog ? (await options.evidenceLog.all()).filter(e => e.institution === r.institution && e.record === r.id)
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor })) : null;
    return { record: { ...r, data: { ...r.data, ...(bids ? { bids } : {}) } }, today: istDay(op.at), personId: me, events,
      can: { decide: decidable && r.by !== me && can(op, P.approve, place, { initiatorPersonId: r.by, amountMinor: decisionAmount(r) }), decideHeld: decidable && r.by === me,
        bid: r.type === 'auction' && r.status === 'open' && can(op, P.propose, place), clerk: can(op, P.propose, place), accountant: can(op, P.receipt, place) } };
  }
  // The amount an approval of this record is decided against (the same figure the decision itself checks).
  const decisionAmount = (r: EstateRecord) => r.type === 'renewal' || r.type === 'revision' ? Number(r.data.rentMinor) || 0
    : r.type === 'auction' ? (r.data.bids as { amountMinor: number }[]).reduce((m, b) => Math.max(m, b.amountMinor), 0) : 0;
  const isDecidable = (r: EstateRecord) => (r.type === 'auction' && r.status === 'open') || ((r.type === 'renewal' || r.type === 'revision') && r.status === 'proposed') || (r.type === 'closure' && r.status === 'requested')
    || (r.type === 'encroachment' && r.status !== 'resolved');
  // The renewals, rent revisions, auction awards, closures and encroachments waiting for the viewer's decision (somebody else's), for the bell and Property today.
  async function decisions(session: string) {
    const op = await operation(session, 'estate.record.read');
    const institution = op.actor.assignment?.institution;
    if (!institution) return [];
    const me = op.actor.personId;
    const rows = await store.find('estateRecords', { institution }, 2000);
    return rows.filter(r => ((r.type === 'auction' && r.status === 'open') || ((r.type === 'renewal' || r.type === 'revision') && r.status === 'proposed') || (r.type === 'closure' && r.status === 'requested')
      || (r.type === 'encroachment' && r.status !== 'resolved')) && r.by !== me && can(op, P.approve, placeOf(r), { initiatorPersonId: r.by, amountMinor: decisionAmount(r) }))
      .map(r => ({ id: r.id, type: r.type, number: r.number ?? '', leaseId: r.leaseId ?? null, propertyId: r.propertyId ?? null, status: r.status }));
  }
  async function forLease(institution: string, leaseId: string) { return (await store.find('estateRecords', { institution, leaseId }, 2000)).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)); }
  async function forProperty(institution: string, propertyId: string) { return (await store.find('estateRecords', { institution, propertyId }, 2000)).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)); }

  return {
    settingsOf, record, decisions, forLease, forProperty,
    openAuction, recordBid, closeAuction, recordDeed, demandDeposit, receiveDeposit, refundDeposit,
    proposeRenewal: (s: string, b: Record<string, unknown>) => proposeChange(s, b, 'renewal'), decideRenewal: (s: string, b: Record<string, unknown>) => decideChange(s, b, 'renewal'),
    proposeRevision: (s: string, b: Record<string, unknown>) => proposeChange(s, b, 'revision'), decideRevision: (s: string, b: Record<string, unknown>) => decideChange(s, b, 'revision'),
    requestClosure, decideClosure,
    assessLateFee: (s: string, b: Record<string, unknown>) => assessCharge(s, b, 'late_fee'), assessTax: (s: string, b: Record<string, unknown>) => assessCharge(s, b, 'tax'), payCharge,
    issueNotice, noticeDelivery, reportEncroachment, linkCase, resolveEncroachment,
  };
}
export type EstateLifecycle = ReturnType<typeof makeEstateLifecycle>;
export type { EstateSettings };

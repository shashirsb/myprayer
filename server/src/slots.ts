// Temple-owned IST slots with capacity, and expiring booking holds for eligible darshan/seva offerings.
// No payment, ticket issue, gate, print or refund here. Authority rules are illustrative (docs/modules/slots.md).
//
// Price rule (documented): a hold's unit price is the latest tariff that is approved at the moment the hold is created and whose
// effective date is on or before the slot's own date (IST). It is copied into the hold with the tariff ID, effective date and
// approver, and is never recomputed: tariffs approved later, even for earlier dates, do not reprice existing holds.
import { isActive, readEntry } from './sankalpa.ts';
import type { SankalpaConfig, SankalpaEntry } from './sankalpa.ts';
import { sellsAt, type DeviceStore } from './devices.ts';
import { createHash, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import type { EvidenceInput } from './evidence.ts';
import { offeringEligibility } from './offerings.ts';
import type { Definition, OfferingStore } from './offerings.ts';
import { tenantEvent, ticketingRefusal } from './registry.ts';
import type { RegistryStore } from './registry.ts';
import { grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import { localDay } from './ticketing.ts';
import type { CatalogueItem, TicketingStore } from './ticketing.ts';

export type Slot = {
  id: string; institution: string; jurisdiction?: string; itemId: string; kind: 'darshan' | 'seva';
  // `startsAt`: the slot's start as an absolute instant (IST date + start time, stored in UTC ISO form). Public bookings close at the start.
  // Counter sales and all outstanding counter holds close at the exclusive end instant.
  // Invariant: held (active holds) + booked (confirmed bookings) <= capacity. `booked` is absent on slots from before bookings (= 0).
  date: string; start: string; end: string; startsAt: string; onlineClosesAt?: string; endsAt?: string; capacity: number; held: number; booked?: number; status: 'open' | 'closed'; version: number;
  createdBy: string; createdAt: string; updatedAt: string;
  // Phase 8: the ritual occurrence this slot belongs to (explicit link, set only by the ritual calendar). Absent on every earlier slot.
  occurrenceId?: string;
};
export type PriceSnapshot = { tariffId: string; amountMinor: number; effectiveOn: string; approvedBy: string; approvedAt: string; rule: 'approved_at_hold_effective_on_or_before_slot_date' };
export type Hold = {
  // 'converted': confirmed into a booking (bookings.ts); its places moved from held to booked exactly once.
  id: string; institution: string; jurisdiction?: string; slotId: string; itemId: string; quantity: number; status: 'active' | 'released' | 'expired' | 'converted';
  requestKey: string; requestDigest: string; unit: PriceSnapshot; totalMinor: number;
  slot: { date: string; start: string; end: string };
  offering: { name: string; kind: 'darshan' | 'seva'; source: 'local' | 'statewide'; definitionId?: string; definitionVersion?: number; approvedSubmission?: string;
    // "Image attachment required?" as in effect when the hold was made; the receipt keeps it (later catalogue changes do not apply).
    imageRequired?: boolean;
    // Sankalpa setting in force when the hold was made (src/sankalpa.ts); the receipt and tickets keep it whatever is changed later.
    sankalpa?: SankalpaConfig };
  // The sankalpa details given for this sale (one per sale), only when the offering asked for them.
  sankalpa?: SankalpaEntry;
  createdBy: string; createdAt: string; expiresAt: string; closedAt?: string; closedBy?: string; closedReason?: string;
  // M03-01 (pre-GCP batch 6): free entitlement places included in `quantity` (not charged: totalMinor = unit x (quantity - free)).
  free?: { category: string; count: number }[];
};
export type HoldResult = { result: 'saved' } | { result: 'replay' | 'key_reused'; hold: Hold } | { result: 'sold_out' | 'slot_closed' | 'slot_started' | 'slot_ended' | 'closed' | 'definition_closed' };
// IST is UTC+05:30 with no daylight saving.
// The setting without its decision stamp.
export const sankalpaOf = ({ decidedAt: _decidedAt, ...config }: SankalpaConfig & { decidedAt?: string }): SankalpaConfig => config;
export const startInstant = (date: string, start: string) => new Date(`${date}T${start}:00+05:30`);
// Phase 8: a ritual occurrence may stop online and public bookings earlier than its start (an advance-booking cutoff); counters keep selling until the slot ends.
export const publicCutoff = (slot: Pick<Slot, 'date' | 'start'> & { startsAt?: string; onlineClosesAt?: string }) => slot.onlineClosesAt && slot.onlineClosesAt < slotStart(slot) ? slot.onlineClosesAt : slotStart(slot);
export const slotStart = (slot: Pick<Slot, 'date' | 'start'> & { startsAt?: string }) => slot.startsAt ?? startInstant(slot.date, slot.start).toISOString();
export const slotEnd = (slot: Pick<Slot, 'date' | 'end' | 'endsAt'>) => slot.endsAt ?? startInstant(slot.date, slot.end).toISOString();
// Whole-day slots (Shashi 2026-12-18): the temple picks only the date; the slot runs 00:00–24:00 IST.
export const WHOLE_DAY = { start: '00:00', end: '24:00' } as const;
export const isWholeDay = (slot: { start: string; end: string }) => slot.start === WHOLE_DAY.start && slot.end === WHOLE_DAY.end;
export const slotTimeLabel = (slot: { start: string; end: string }) => isWholeDay(slot) ? 'Whole day' : `${slot.start}–${slot.end}`;
// No limit is the default capacity: stored as a ceiling no temple reaches, so every held + booked <= capacity check stays as it is.
export const NO_LIMIT = 1_000_000;
export const isNoLimit = (capacity: number) => capacity >= NO_LIMIT;
export const placesLabel = (places: number, capacity: number) => isNoLimit(capacity) ? 'No limit' : String(places);
const effectiveSlot = (slot: Slot, now: string): Slot => slot.status === 'open' && slotEnd(slot) <= now ? { ...slot, status: 'closed' } : slot;
export interface SlotStore {
  endedSlots(now: string, limit: number): Promise<Slot[]>;
  closeEnded(slot: Slot, now: string, event: EvidenceInput): Promise<boolean>;
  slots(institution: string, itemId?: string): Promise<Slot[]>;
  slot(id: string): Promise<Slot | null>;
  // Slot writes re-check the module write gate (configuring, awaiting approval, active + kind) inside their transaction.
  createSlot(slot: Slot, event: EvidenceInput): Promise<'saved' | 'conflict' | 'closed'>;
  // Optimistic on `version`; capacity can never fall below what is held. 'below_held' when it would.
  updateSlot(slot: Slot, change: { capacity?: number; status?: Slot['status'] }, event: EvidenceInput, at: string): Promise<'saved' | 'conflict' | 'closed' | 'below_held'>;
  // One transaction: idempotency check by (institution, requestKey); module fence (active + kind); published-definition fence for a
  // statewide instance; conditional capacity increment (held + quantity <= capacity, slot open, channel cutoff not reached at `clock()` read
  // inside the transaction, after any wait and on every retry); evidence; insert.
  createHold(hold: Hold, event: EvidenceInput, clock: () => Date, definitionId?: string, channel?: 'public' | 'counter'): Promise<HoldResult>;
  hold(id: string): Promise<Hold | null>;
  holds(institution: string, slotId?: string): Promise<Hold[]>;
  holdByKey(institution: string, requestKey: string): Promise<Hold | null>;
  // Closes an active hold (released or expired) and returns its capacity exactly once. 'conflict' when no longer active.
  closeHold(hold: Hold, status: 'released' | 'expired', event: EvidenceInput, at: string, by: string, reason: string): Promise<'saved' | 'conflict'>;
  dueHolds(now: string, limit: number, slotId?: string): Promise<Hold[]>;
  record(event: EvidenceInput): Promise<void>;
}

const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const blank = (value: unknown) => value === undefined || value === null || (typeof value === 'string' && !value.trim());
const keyPattern = /^[A-Za-z0-9_-]{8,64}$/;
const registryCodePattern = /^TR-[A-Z0-9-]+-\d{6}$/;
const realDay = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const clean = (value: unknown, max: number) => typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const intIn = (value: unknown, min: number, max: number) => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d{1,6}$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
type Operation = { actor: Actor; at: Date; action: string; correlation: string };
type Place = { id?: string; jurisdiction?: string };

export function makeSlots(store: SlotStore, items: Pick<TicketingStore, 'item' | 'list' | 'revisions'>, registry: Pick<RegistryStore, 'temple' | 'byCode'>,
  definitions: Pick<OfferingStore, 'definition'>, access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>,
  options: { devices?: DeviceStore; clock?: () => Date; holdSeconds?: number } = {}) {
  const clock = options.clock ?? (() => new Date());
  const holdSeconds = options.holdSeconds ?? 600;
  async function operation(session: string, action: string): Promise<Operation> {
    return { actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() };
  }
  const event = (op: Operation, outcome: EvidenceInput['outcome'], place?: Place, record?: string, detail?: EvidenceInput['detail']): EvidenceInput =>
    tenantEvent(op.actor, { action: op.action, outcome, record, correlation: op.correlation, at: op.at, policyVersion, detail }, place);
  async function refuse(op: Operation, reason: string, status: number, place?: Place, record?: string, detail?: EvidenceInput['detail']): Promise<never> {
    await store.record({ ...event(op, 'denied', place, record, { assignmentInstitution: op.actor.assignment?.institution, ...detail }), reason });
    throw new AccessError(status, status === 403 ? 'permission_denied' : reason);
  }
  async function persist<T>(audit: EvidenceInput, write: () => Promise<T>) {
    try { return await write(); }
    catch (error) { await store.record({ ...audit, outcome: 'failed', reason: 'write_unconfirmed' }).catch(() => undefined); throw error; }
  }
  // The caller's own temple and a permission there. A record of another temple answers exactly like a missing one.
  async function own<T extends { institution: string; jurisdiction?: string }>(op: Operation, permission: string, record: T | null, ref?: string) {
    const { assignment, personId } = op.actor;
    const resource = record && { institution: record.institution, jurisdiction: record.jurisdiction, ...(assignment?.station ? { station: assignment.station } : {}) };
    if (record && assignment && roleDecision(assignment, permission, resource!, personId, op.at)) return record;
    const reason = !assignment ? 'assignment_required' : !grantedPermissions(assignment).includes(permission) ? 'permission_denied' : record ? 'temple_scope_mismatch' : 'permission_denied';
    return refuse(op, reason, 403, record ? { id: record.institution, jurisdiction: record.jurisdiction } : undefined, record ? ref : undefined);
  }
  const holdView = (hold: Hold) => ({ id: hold.id, slotId: hold.slotId, itemId: hold.itemId, quantity: hold.quantity, status: hold.status,
    unitAmountMinor: hold.unit.amountMinor, totalMinor: hold.totalMinor, tariffId: hold.unit.tariffId, effectiveOn: hold.unit.effectiveOn, expiresAt: hold.expiresAt });
  async function eligibilityOn(item: CatalogueItem, on: string) {
    const [temple, tariffs, definition] = await Promise.all([registry.temple(item.institution), items.revisions(item),
      item.definitionId ? definitions.definition(item.definitionId) : Promise.resolve(null as Definition | null)]);
    return offeringEligibility({ tenant: item.institution, temple, item, tariffs, definition, now: clock(), on });
  }

  const api = {
    // ---- Staff (own temple) ----
    async slotsFor(session: string, itemId: string) {
      const op = await operation(session, 'ticketing.slot.list');
      const item = await own(op, 'tariff.read', idPattern.test(itemId) ? await items.item(itemId) : null, itemId);
      return { item, slots: (await store.slots(item.institution, item.id)).map(s => effectiveSlot(s, op.at.toISOString())), now: op.at.toISOString(), through: localDay(op.at) };
    },
    // Places and use of every day in a period (IST days), per offering: limit, places taken, held now, left. Read-only, for the people who read the temple's reports.
    async utilisationReport(session: string, from: string, to: string) {
      const op = await operation(session, 'ticketing.slot.report');
      const assignment = op.actor.assignment;
      const perms = assignment ? grantedPermissions(assignment) : [];
      if (!assignment || !['temple.operations.read', 'finance.reconcile', 'adjustment.approve'].some(x => perms.includes(x))) return refuse(op, 'permission_denied', 403);
      const now = op.at.toISOString();
      const all = (await store.slots(assignment.institution)).filter(s => s.date >= from && s.date <= to).map(s => effectiveSlot(s, now));
      const names = new Map<string, string>(); for (const id of new Set(all.map(s => s.itemId))) names.set(id, (await items.item(id))?.name ?? 'Offering');
      return all.sort((a, b) => a.date.localeCompare(b.date) || (names.get(a.itemId) ?? '').localeCompare(names.get(b.itemId) ?? ''))
        .map(s => ({ date: s.date, offering: names.get(s.itemId) ?? 'Offering', kind: s.kind, capacity: s.capacity, booked: s.booked ?? 0, held: s.held, status: s.status }));
    },
    async slotDetail(session: string, slotId: string) {
      const op = await operation(session, 'ticketing.slot.read');
      const slot = await own(op, 'tariff.read', idPattern.test(slotId) ? await store.slot(slotId) : null, slotId);
      const holds = await store.holds(slot.institution, slot.id);
      await store.record(event(op, 'allowed', { id: slot.institution, jurisdiction: slot.jurisdiction }, slot.id, { holds: holds.length }));
      return { slot: effectiveSlot(slot, op.at.toISOString()), holds };
    },

    async createSlot(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.slot.create');
      const itemId = typeof body.item === 'string' && idPattern.test(body.item) ? body.item : undefined;
      const item = await own(op, op.actor.assignment?.eoFinal ? 'ticket.slot.configure' : 'slot.configure', itemId ? await items.item(itemId) : null, itemId);
      const place = { id: item.institution, jurisdiction: item.jurisdiction };
      const today = localDay(op.at);
      // Capacity is optional: blank means no limit. Start and end are optional together: both blank means the whole day.
      const capacity = blank(body.capacity) ? NO_LIMIT : intIn(body.capacity, 1, 10000);
      const wholeDay = blank(body.start) && blank(body.end);
      const { date } = body;
      const start = wholeDay ? WHOLE_DAY.start : body.start, end = wholeDay ? WHOLE_DAY.end : body.end;
      // A whole-day slot for today may be added during the day (it closes at midnight); a timed slot must not have started.
      const opensBy = wholeDay && typeof date === 'string' ? startInstant(date, end as string) : typeof date === 'string' && typeof start === 'string' ? startInstant(date, start) : new Date(NaN);
      if (!realDay(date) || date < today || date > localDay(new Date(op.at.getTime() + 366 * 86400_000)) || typeof start !== 'string' || (!wholeDay && !timePattern.test(start))
        || typeof end !== 'string' || (!wholeDay && !timePattern.test(end)) || end <= start || capacity === null || !(opensBy.getTime() > op.at.getTime())) {
        return refuse(op, 'invalid_slot', 400, place, item.id);
      }
      const refusal = ticketingRefusal(await registry.temple(item.institution), item.kind);
      if (refusal) return refuse(op, refusal, 409, place, item.id, { kind: item.kind });
      const at = op.at.toISOString();
      const slot: Slot = { id: randomUUID(), institution: item.institution, jurisdiction: item.jurisdiction, itemId: item.id, kind: item.kind,
        date, start, end, startsAt: startInstant(date, start).toISOString(), endsAt: startInstant(date, end).toISOString(), capacity, held: 0, status: 'open', version: 1, createdBy: op.actor.personId, createdAt: at, updatedAt: at };
      const audit = event(op, 'allowed', place, slot.id, { itemId: item.id, date, start, end, capacity });
      const result = await persist(audit, () => store.createSlot(slot, audit));
      if (result === 'conflict') return refuse(op, 'slot_already_exists', 409, place, item.id, { date, start });
      if (result === 'closed') return refuse(op, ticketingRefusal(await registry.temple(item.institution), item.kind) ?? 'ticketing_disabled', 409, place, item.id, { decidedInTransaction: true });
      return slot;
    },

    async updateSlot(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.slot.update');
      const slotId = typeof body.slot === 'string' && idPattern.test(body.slot) ? body.slot : undefined;
      const slot = await own(op, op.actor.assignment?.eoFinal ? 'ticket.slot.configure' : 'slot.configure', slotId ? await store.slot(slotId) : null, slotId);
      const place = { id: slot.institution, jurisdiction: slot.jurisdiction };
      // The capacity form sends `limit=set`: there a blank capacity means no limit. Elsewhere a blank capacity means no change.
      const capacity = body.limit === 'set' && blank(body.capacity) ? NO_LIMIT : blank(body.capacity) ? undefined : intIn(body.capacity, 1, 10000);
      const status: Slot['status'] | undefined = body.status === 'open' || body.status === 'closed' ? body.status : undefined;
      const reason = clean(body.reason, 250);
      if (capacity === null || (capacity === undefined && !status) || !reason) return refuse(op, 'invalid_slot_change', 400, place, slot.id);
      if (slotEnd(slot) <= op.at.toISOString()) return refuse(op, 'slot_ended', 409, place, slot.id);
      const change: { capacity?: number; status?: Slot['status'] } = { ...(capacity !== undefined ? { capacity } : {}), ...(status ? { status } : {}) };
      const audit = event(op, 'allowed', place, slot.id, { beforeCapacity: slot.capacity, afterCapacity: capacity ?? slot.capacity,
        beforeStatus: slot.status, afterStatus: status ?? slot.status, held: slot.held, version: slot.version });
      const result = await persist(audit, () => store.updateSlot(slot, change, audit, op.at.toISOString()));
      if (result === 'below_held') return refuse(op, 'capacity_below_held', 409, place, slot.id, { held: slot.held });
      if (result === 'closed') return refuse(op, ticketingRefusal(await registry.temple(slot.institution), slot.kind) ?? 'ticketing_disabled', 409, place, slot.id);
      if (result === 'conflict') return refuse(op, 'slot_changed', 409, place, slot.id);
      return { slot: slot.id };
    },

    // Counter board: the actor's own temple only (ticket.issue there). Open, eligible slots for today (IST) with their
    // remaining places, and the temple's active holds. Read-only: holds past expiry are shown as expired-pending-sweep, not closed here.
    async counterBoard(session: string) {
      const op = await operation(session, 'ticketing.counter.read');
      const { assignment, personId } = op.actor;
      const place = assignment ? { institution: assignment.institution, jurisdiction: assignment.jurisdiction, ...(assignment.station ? { station: assignment.station } : {}) } : null;
      if (!assignment || !place || !roleDecision(assignment, 'ticket.issue', place, personId, op.at)) {
        return refuse(op, !assignment ? 'assignment_required' : !grantedPermissions(assignment).includes('ticket.issue') ? 'permission_denied' : 'station_required', 403);
      }
      const now = op.at.toISOString();
      const today = localDay(op.at);
      const scheduled = (await store.slots(assignment.institution)).filter(s => s.date === today);
      const counter = assignment.station && options.devices ? await options.devices.counter(assignment.institution, assignment.station) : null;
      const printers = assignment.station && options.devices ? await options.devices.printersFor(assignment.institution, assignment.station) : [];
      const missing = new Map<string,string>();
      const eligible = new Map<string, ReturnType<typeof eligibilityOn>>();
      const reasons: Record<string,string> = {
        offering_not_approved:'offering approval is missing', no_effective_tariff:'no approved price is in effect today',
        kind_not_enabled:'this service type is disabled', definition_not_applicable:'the statewide offering is unavailable',
        module_not_active:'ticketing is not active',
      };
      const rows = [];
      for (const slot of scheduled.filter(s => s.status === 'open' && slotEnd(s) > now)) {
        if (!sellsAt(counter, slot.itemId)) continue;
        const key = slot.itemId + '|' + slot.date;
        const item = await items.item(slot.itemId);
        if (!item || item.institution !== assignment.institution) {
          missing.set(key, 'A scheduled ticket has no matching catalogue entry.');
          continue;
        }
        if (!eligible.has(key)) eligible.set(key, eligibilityOn(item, slot.date));
        const e = await eligible.get(key)!;
        if (!e.eligible) {
          missing.set(key, item.name + ' — ' + e.reasons.map(r => reasons[r] ?? 'check the catalogue entry').join(', ') + '.');
          continue;
        }
        // Same rule as public availability: places in holds past their expiry but not yet swept are already available (the next hold
        // on this slot sweeps them first). Without this the counter showed fewer places than the public page until the 30 s sweep.
        const lapsed = (await store.dueHolds(now, 1000, slot.id)).reduce((sum, h) => sum + h.quantity, 0);
        rows.push({ ongoing: slotStart(slot) <= now, endsAt: slotEnd(slot), slot: slot.id, item: slot.itemId, name: item!.name, kind: slot.kind, date: slot.date, start: slot.start, end: slot.end,
          capacity: slot.capacity, remaining: Math.max(0, slot.capacity - slot.held - (slot.booked ?? 0) + lapsed), unitAmountMinor: e.tariff?.amountMinor ?? 0,
          imageRequired: !!item!.imageAttachmentRequired, ...(isActive(item!.sankalpa) ? { sankalpa: sankalpaOf(item!.sankalpa) } : {}) });
      }
      rows.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
      const holds = (await store.holds(assignment.institution)).filter(h => h.status === 'active')
        .map(h => ({ ...holdView(h), mine: h.createdBy === personId, name: h.offering.name, slot: h.slot, createdBy: h.createdBy, createdAt: h.createdAt, expired: h.expiresAt <= now, imageRequired: !!h.offering.imageRequired }))
        .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
      await store.record(event(op, 'allowed', { id: assignment.institution, jurisdiction: assignment.jurisdiction }, undefined, { slots: rows.length, activeHolds: holds.length }));
      const [issue, reason] = rows.length ? ['full', 'All slots for today are full. Ask the Executive Officer to check capacity.'] as const
        : counter?.status === 'disabled' ? ['disabled', 'Ask the E-ticket administrator to start this counter again in E-tickets › Counters.'] as const
        : missing.size ? ['tariff', [...missing.values()].join(' ')] as const
        : counter?.offeringIds && (!counter.offeringIds.length || scheduled.some(s => s.status === 'open' && slotEnd(s) > now && !sellsAt(counter, s.itemId))) ? ['tickets', 'Ask the E-ticket administrator to check what this counter sells in E-tickets › Counters.'] as const
        : scheduled.length && scheduled.every(s => slotEnd(s) <= now) ? ['ended', 'Sales have ended for today. Ask the Executive Officer if another slot is needed today.'] as const
        : ['schedule', 'No day is open for today. Ask the E-ticket administrator to add today under E-tickets › Tickets and prices.'] as const;
      const activePrinters = printers.filter(p => p.status === 'active');
      return { missing:[...missing.values()], agentIds:activePrinters.filter(p => p.adapter === 'escpos-agent').map(p => p.id),
        simulated: activePrinters.some(p => p.adapter === 'local-test'), counterMissing:!!options.devices && !counter,
        issue: rows.some(s => s.remaining > 0) ? undefined : issue, counterDisabled: counter?.status === 'disabled', station: counter?.name ?? assignment.station, printer: counter?.status === 'active' && printers.some(p => p.status === 'active'), restricted: counter?.offeringIds != null, slots: rows, holds, holdSeconds, today, reason: rows.some(s => s.remaining > 0) ? undefined : reason };
    },

    // Counter hold. Idempotent by request key: the same key and payload returns the same hold; a different payload is refused.
    async createHold(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.hold.create');
      const slotId = typeof body.slot === 'string' && idPattern.test(body.slot) ? body.slot : undefined;
      const slot = await own(op, 'ticket.issue', slotId ? await store.slot(slotId) : null, slotId);
      const place = { id: slot.institution, jurisdiction: slot.jurisdiction };
      const station = op.actor.assignment?.station;
      if (station && options.devices && !sellsAt(await options.devices.counter(slot.institution, station), slot.itemId))
        return refuse(op, 'counter_ticket_unavailable', 409, place, slot.id, { station });
      const quantity = intIn(body.quantity, 1, 10);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : undefined;
      if (quantity === null || !requestKey) return refuse(op, 'invalid_hold', 400, place, slot.id);
      const item0 = await items.item(slot.itemId);
      const sk = readEntry(item0?.sankalpa, body);
      if (sk.invalid) return refuse(op, sk.invalid, 400, place, slot.id, { field: sk.invalid });
      const requestDigest = sha(JSON.stringify({ slot: slot.id, quantity, ...(sk.entry ? { sankalpa: sk.entry } : {}) }));
      const keyRef = { requestKeyDigest: sha(slot.institution + ':' + requestKey).slice(0, 16) };
      const replay = async (hold: Hold) => {
        if (hold.requestDigest !== requestDigest) return refuse(op, 'request_key_reused', 409, place, hold.id, { ...keyRef, slotId: slot.id });
        await store.record(event(op, 'allowed', place, hold.id, { ...keyRef, replay: true, slotId: hold.slotId, quantity: hold.quantity }));
        return { hold: holdView(hold), replayed: true };
      };
      const earlier = await store.holdByKey(slot.institution, requestKey);
      if (earlier) return replay(earlier);
      const item = await items.item(slot.itemId);
      if (!item) return refuse(op, 'offering_not_found', 409, place, slot.id);
      const endsAt = slotEnd(slot);
      if (endsAt <= op.at.toISOString()) return refuse(op, 'slot_ended', 409, place, slot.id, { endsAt });
      const eligibility = await eligibilityOn(item, slot.date);
      if (!eligibility.eligible) return refuse(op, 'offering_not_eligible', 409, place, slot.id, { reasons: eligibility.reasons, slotDate: slot.date });
      // Reclaim this slot's expired holds first so their places can be held again.
      await api.expireDue({ slotId: slot.id });
      const tariff = eligibility.tariff!;
      const at = op.at.toISOString();
      const hold: Hold = {
        id: randomUUID(), institution: slot.institution, jurisdiction: slot.jurisdiction, slotId: slot.id, itemId: item.id, quantity, status: 'active',
        requestKey, requestDigest, totalMinor: tariff.amountMinor * quantity,
        unit: { tariffId: tariff.id, amountMinor: tariff.amountMinor, effectiveOn: tariff.effectiveOn, approvedBy: tariff.approval!.by, approvedAt: tariff.approval!.at,
          rule: 'approved_at_hold_effective_on_or_before_slot_date' },
        slot: { date: slot.date, start: slot.start, end: slot.end },
        offering: { name: item.name, kind: item.kind, source: item.source ?? 'local', ...(item.imageAttachmentRequired ? { imageRequired: true } : {}), ...(isActive(item.sankalpa) ? { sankalpa: sankalpaOf(item.sankalpa) } : {}), ...(item.definitionId ? { definitionId: item.definitionId, definitionVersion: item.definitionVersion } : {}),
          ...(item.review?.status === 'approved' ? { approvedSubmission: item.review.history.at(-1)?.submission } : {}) },
        ...(sk.entry ? { sankalpa: sk.entry } : {}),
        // Expiry is capped at the slot's end: a hold never outlives the slot it reserves.
        createdBy: op.actor.personId, createdAt: at, expiresAt: new Date(Math.min(op.at.getTime() + holdSeconds * 1000, Date.parse(endsAt))).toISOString(),
      };
      const audit = event(op, 'allowed', place, hold.id, { ...keyRef, slotId: slot.id, itemId: item.id, quantity, unitAmountMinor: tariff.amountMinor,
        totalMinor: hold.totalMinor, tariffId: tariff.id, effectiveOn: tariff.effectiveOn, slotDate: slot.date, expiresAt: hold.expiresAt });
      const outcome = await persist(audit, () => store.createHold(hold, audit, clock, item.source === 'statewide' ? item.definitionId : undefined, 'counter'));
      switch (outcome.result) {
        case 'saved': return { hold: holdView(hold), replayed: false };
        case 'replay': case 'key_reused': return replay(outcome.hold);
        case 'sold_out': return refuse(op, 'slot_sold_out', 409, place, slot.id, { quantity });
        case 'slot_closed': return refuse(op, 'slot_closed', 409, place, slot.id);
        case 'slot_started': case 'slot_ended': return refuse(op, outcome.result, 409, place, slot.id, { endsAt, decidedInTransaction: true });
        case 'definition_closed': return refuse(op, 'offering_not_eligible', 409, place, slot.id, { reasons: ['definition_not_applicable'], decidedInTransaction: true });
        default: {
          const temple = await registry.temple(slot.institution);
          const reason = ticketingRefusal(temple, slot.kind) ?? (temple?.ticketing.state !== 'active' ? 'module_not_active' : 'ticketing_disabled');
          return refuse(op, reason, 409, place, slot.id, { decidedInTransaction: true });
        }
      }
    },

    async releaseHold(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.hold.release');
      const holdId = typeof body.hold === 'string' && idPattern.test(body.hold) ? body.hold : undefined;
      const hold = await own(op, 'ticket.issue', holdId ? await store.hold(holdId) : null, holdId);
      const place = { id: hold.institution, jurisdiction: hold.jurisdiction };
      const reason = clean(body.reason, 250);
      if (!reason) return refuse(op, 'invalid_release', 400, place, hold.id);
      if (hold.status !== 'active') return refuse(op, 'hold_not_active', 409, place, hold.id, { holdStatus: hold.status });
      const audit = event(op, 'allowed', place, hold.id, { slotId: hold.slotId, quantity: hold.quantity, beforeStatus: 'active', afterStatus: 'released' });
      if (await persist(audit, () => store.closeHold(hold, 'released', audit, op.at.toISOString(), op.actor.personId, reason)) !== 'saved') {
        return refuse(op, 'hold_not_active', 409, place, hold.id);
      }
      return { hold: hold.id, status: 'released' };
    },

    // The read and write cutoffs are exact even between sweeps. Persist each transition once with its audit event.
    async closeEnded(limit = 200) {
      const at = clock();
      const now = at.toISOString();
      let closed = 0;
      for (const slot of await store.endedSlots(now, limit)) {
        if (await store.closeEnded(slot, now, { actor: 'system:slot-expiry', institution: slot.institution,
          jurisdiction: slot.jurisdiction, action: 'ticketing.slot.update', outcome: 'allowed', record: slot.id, at,
          policyVersion, detail: { beforeStatus: 'open', afterStatus: 'closed', reason: 'slot_ended', endsAt: slotEnd(slot) } })) closed++;
      }
      return closed;
    },

    // Expiry sweep (scheduled, and before each new hold on a slot). Each hold expires at most once; capacity returns exactly once.
    async expireDue(filter: { slotId?: string } = {}, limit = 200) {
      const now = clock();
      const due = await store.dueHolds(now.toISOString(), limit, filter.slotId);
      let expired = 0;
      for (const hold of due) {
        const audit: EvidenceInput = { actor: 'system:hold-expiry', institution: hold.institution, jurisdiction: hold.jurisdiction, action: 'ticketing.hold.expire',
          outcome: 'allowed', record: hold.id, at: now, policyVersion, detail: { slotId: hold.slotId, quantity: hold.quantity, expiresAt: hold.expiresAt, beforeStatus: 'active', afterStatus: 'expired' } };
        if (await store.closeHold(hold, 'expired', audit, now.toISOString(), 'system:hold-expiry', 'hold_expired') === 'saved') expired++;
      }
      return expired;
    },

    // ---- Public availability: one temple by public registry code, one date; only eligible offerings and public fields. ----
    async availability(code: string, date: unknown) {
      if (!registryCodePattern.test(code) || !realDay(date)) return null;
      const temple = await registry.byCode(code);
      if (!temple) return null;
      const now = clock();
      const list = await items.list({ institution: temple.id, jurisdiction: temple.jurisdiction });
      const out: { name: string; kind: string; date: string; start: string; end: string; remaining: number; amountMinor: number }[] = [];
      for (const item of list) {
        // Only slots that have not started (full IST start instant, not just the date).
        const slots = (await store.slots(temple.id, item.id)).filter(s => s.date === date && s.status === 'open' && slotStart(s) > now.toISOString());
        if (!slots.length || date < localDay(now)) continue;
        const eligibility = await eligibilityOn(item, date);
        if (!eligibility.eligible) continue;
        for (const slot of slots) {
          // Places in holds that have passed their expiry but are not yet swept are already available.
          const lapsed = (await store.dueHolds(now.toISOString(), 1000, slot.id)).reduce((sum, h) => sum + h.quantity, 0);
          out.push({ name: item.name, kind: item.kind, date: slot.date, start: slot.start, end: slot.end,
            remaining: Math.max(0, slot.capacity - slot.held - (slot.booked ?? 0) + lapsed), amountMinor: eligibility.tariff!.amountMinor });
        }
      }
      return { temple: { registryCode: temple.registryCode, name: temple.name }, date, slots: out.sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name)) };
    },
  };
  return api;
}

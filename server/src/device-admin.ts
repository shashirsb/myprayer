// Counter and printer administration for one temple (docs/modules/devices.md). Uses the existing temple-scoped roles:
//   ticketing-supervisor device.register  (also the retired device-support role) register counters and printers (local test adapter, or an ESC/POS print agent) and issue agent codes
//   ticketing-supervisor device.manage    assign a printer to a counter (or move it), disable and re-enable counters and printers
// Everything is looked up by the actor's own temple, so another temple's counter or printer answers exactly like a missing one.
// Every allowed and refused action is evidenced; refusals are filed under the actor's own temple. Changes are conditional on the
// record's version, so two people changing the same device at once cannot both win. Cashiers reach a counter through the station on
// their staff assignment (the existing two-person staff assignment flow); this module shows them per counter but does not change them.
// Printing already refuses a disabled counter, a disabled printer and a printer assigned to another counter (src/printing.ts).
import { randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import type { Counter, DeviceStore, Printer } from './devices.ts';
import { tenantEvent } from './registry.ts';
import type { EvidenceInput } from './evidence.ts';
import { grantedPermissions, policyVersion, roleDecision } from './roles.ts';

export type StaffAtStation = { personId: string; role: string; station: string };
export interface DeviceAdminTx {
  counter(institution: string, id: string): Promise<Counter | null>;
  printer(institution: string, id: string): Promise<Printer | null>;
  insertCounter(counter: Counter): Promise<boolean>;   // false when the ID is already registered in this temple
  insertPrinter(printer: Printer): Promise<boolean>;
  // Applies the patch only if the record still has `version`; increments the version. False when it changed meanwhile.
  updateCounter(institution: string, id: string, version: number, patch: Partial<Counter>): Promise<boolean>;
  updatePrinter(institution: string, id: string, version: number, patch: Partial<Printer>): Promise<boolean>;
  append(event: EvidenceInput): Promise<void>;
}
export interface DeviceAdminStore extends DeviceStore {
  listCounters(institution: string): Promise<Counter[]>;
  listPrinters(institution: string): Promise<Printer[]>;
  transact<T>(run: (tx: DeviceAdminTx) => Promise<T>): Promise<T>;
  record(event: EvidenceInput): Promise<void>;
}

const idPattern = /^[a-z0-9][a-z0-9-]{2,39}$/;
const text = (value: unknown, min: number, max: number) => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max ? value.trim() : null;
type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
type Operation = { actor: Actor; at: Date; action: string; correlation: string };
class Refusal extends Error {
  reason: string; status: number; detail: EvidenceInput['detail'];
  constructor(reason: string, status: number, detail: EvidenceInput['detail'] = {}) { super(reason); this.reason = reason; this.status = status; this.detail = detail; }
}
// Reasons safe to return as they are (none reveals another temple).
const explicit = new Set(['device_exists', 'stale_version', 'counter_disabled', 'printer_disabled', 'no_change', 'already_assigned', 'reason_required',
  'invalid_id', 'invalid_name', 'adapter_not_supported', 'not_found', 'invalid_status', 'sale_waiting', 'cash_not_handed_over', 'worker_on_counter', 'counter_removed', 'printer_removed', 'print_jobs_waiting']);
// What is happening at a counter now (CR-1): unpaid sales started by the people stationed there, and its cash till that is not handed over yet.
export type CounterNow = { waiting: { count: number; totalMinor: number; since?: string }; till?: { status: string; businessDay: string; number: string } };
export type CounterInUse = (institution: string, counterId: string, at: Date) => Promise<CounterNow>;
const removed = (c: { removedAt?: string }) => !!c.removedAt;
export const versionOf = (d: { version?: number }) => d.version ?? 0;

export function makeDeviceAdmin(store: DeviceAdminStore, access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>,
  options: { catalogue?: Pick<import('./ticketing.ts').TicketingStore, 'list'>; clock?: () => Date; staffAt?: (institution: string) => Promise<StaffAtStation[]>; inUse?: CounterInUse;
    // PR-1: tickets waiting to print on a printer (print agent queue); Remove printer is refused while any wait.
    printerWaiting?: (institution: string, printerId: string) => Promise<number> } = {}) {
  const clock = options.clock ?? (() => new Date());
  const operation = async (session: string, action: string): Promise<Operation> => ({ actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() });
  const event = (op: Operation, outcome: EvidenceInput['outcome'], record?: string, detail?: EvidenceInput['detail']): EvidenceInput =>
    tenantEvent(op.actor, { action: op.action, outcome, record, correlation: op.correlation, at: op.at, policyVersion, detail }, op.actor.assignment ? { id: op.actor.assignment.institution, jurisdiction: op.actor.assignment.jurisdiction } : undefined);
  async function refuse(op: Operation, reason: string, status: number, record?: string, detail: EvidenceInput['detail'] = {}): Promise<never> {
    await store.record({ ...event(op, 'denied', record, detail), reason });
    throw new AccessError(status, status === 403 && !explicit.has(reason) ? 'permission_denied' : reason);
  }
  // The actor's own temple, if their active assignment grants the permission there.
  async function place(op: Operation, permission: string) {
    const { assignment, personId } = op.actor;
    if (assignment && roleDecision(assignment, permission, { institution: assignment.institution, jurisdiction: assignment.jurisdiction }, personId, op.at)) return assignment.institution;
    return refuse(op, !assignment ? 'assignment_required' : grantedPermissions(assignment).includes(permission) ? 'permission_denied' : 'permission_denied', 403, undefined, { permission });
  }
  async function run<T>(op: Operation, record: string | undefined, detail: EvidenceInput['detail'], step: (tx: DeviceAdminTx) => Promise<T>): Promise<T> {
    try { return await store.transact(step); }
    catch (error) { if (error instanceof Refusal) return refuse(op, error.reason, error.status, record, { ...detail, ...error.detail }); throw error; }
  }
  const expected = (body: Record<string, unknown>, current: { version?: number }) => {
    if (body.version === undefined || body.version === null || body.version === '') return versionOf(current);
    const v = Number(body.version);
    if (!Number.isInteger(v) || v !== versionOf(current)) throw new Refusal('stale_version', 409, { expected: String(body.version), current: versionOf(current) });
    return v;
  };

  async function catalogue(op: Operation, institution: string) {
    const items = await options.catalogue?.list({ institution, jurisdiction: op.actor.assignment?.jurisdiction });
    return items?.map(({ id, name, kind }) => ({ id, name, kind }));
  }
  return {
    // Counter names by id for other modules' pages (receipts show "Counter 1", never an internal id). Names only; the caller has already authorised the page.
    async counterNames(institution: string): Promise<Record<string, string>> {
      return Object.fromEntries((await store.listCounters(institution)).map(c => [c.id, c.name]));
    },
    // How many active counters, and active printers assigned to one, a temple has: two numbers for the e-ticketing milestones (src/module-milestones.ts),
    // which every role at the temple sees. Names, ids and staff stay behind overview().
    async counts(institution: string) {
      const [counters, printers] = await Promise.all([store.listCounters(institution), store.listPrinters(institution)]);
      const active = new Set(counters.filter(c => c.status === 'active' && !removed(c)).map(c => c.id));
      return { counters: active.size, printers: printers.filter(p => p.status === 'active' && !!p.counterId && active.has(p.counterId)).length };
    },
    async assignOfferings(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.device.counter.offerings');
      const institution = await place(op, 'device.manage');
      const id = String(body.counter ?? '');
      if (!idPattern.test(id)) return refuse(op, 'invalid_id', 400);
      const reason = text(body.reason, 5, 300);
      if (!reason) return refuse(op, 'reason_required', 400, id);
      const available = await catalogue(op, institution);
      const ids = body.mode === 'all' ? null : body.offerings;
      const valid = new Set(available?.map(i => i.id));
      if (!available || (body.mode !== 'all' && (body.mode !== 'selected' || !Array.isArray(ids) ||
          ids.length > valid.size || ids.some(i => typeof i !== 'string' || !valid.has(i)) || new Set(ids).size !== ids.length))) {
        return refuse(op, 'invalid_ticket_selection', 400, id);
      }
      const offeringIds: string[] | null = Array.isArray(ids) ? ids : null;
      return run(op, id, {}, async tx => {
        const current = await tx.counter(institution, id);
        if (!current) throw new Refusal('not_found', 404);
        if (removed(current)) throw new Refusal('counter_removed', 409);
        if (body.version == null || body.version === '') throw new Refusal('stale_version', 409);
        const version = expected(body, current);
        const patch = { offeringIds, updatedAt: op.at.toISOString() };
        if (!await tx.updateCounter(institution, id, version, patch)) throw new Refusal('stale_version', 409);
        await tx.append(event(op, 'allowed', id, { reason, from: current.offeringIds ?? 'all', to: offeringIds ?? 'all' }));
        return { ...current, ...patch, version: version + 1 };
      });
    },
    async staffCounters(session:string) {
      const op = await operation(session,'ticketing.device.read');
      const {assignment, personId} = op.actor;
      if (!assignment || !roleDecision(assignment,'staff.invite',{institution:assignment.institution,jurisdiction:assignment.jurisdiction},personId,op.at)) return [];
      return (await store.listCounters(assignment.institution)).filter(c=>c.status==='active' && !removed(c)).map(({id,name})=>({id,name}));
    },
    // The name of the counter the viewer's own active assignment is stationed at (top bar). Own station only; no permission beyond it.
    async ownCounterName(session: string) {
      const op = await operation(session, 'ticketing.device.read');
      const { assignment } = op.actor;
      if (!assignment?.station) return null;
      return (await store.listCounters(assignment.institution)).find(c => c.id === assignment.station)?.name ?? null;
    },
    // Counters with their printers and the staff stationed at each, plus printers not yet assigned. Either permission may read.
    async overview(session: string) {
      const op = await operation(session, 'ticketing.device.read');
      const { assignment, personId } = op.actor;
      const perms = assignment ? grantedPermissions(assignment) : [];
      const can = (p: string) => !!assignment && perms.includes(p) && !!roleDecision(assignment, p, { institution: assignment.institution, jurisdiction: assignment.jurisdiction }, personId, op.at);
      if (!can('device.register') && !can('device.manage')) return refuse(op, assignment ? 'permission_denied' : 'assignment_required', 403);
      const institution = assignment!.institution;
      const [all, allPrinters, staff] = await Promise.all([store.listCounters(institution), store.listPrinters(institution), options.staffAt?.(institution) ?? Promise.resolve([])]);
      // PR-1: removed printers leave the lists too.
      const printers = allPrinters.filter(p => !p.removedAt);
      const waitingPrints = new Map(await Promise.all(printers.map(async p => [p.id, options.printerWaiting ? await options.printerWaiting(institution, p.id).catch(() => 0) : 0] as const)));
      // CR-1: removed counters leave the lists; their printers show as not assigned, ready to go to another counter.
      const counters = all.filter(c => !removed(c));
      const now = new Map(await Promise.all(counters.map(async c => [c.id, options.inUse ? await options.inUse(institution, c.id, op.at).catch(() => undefined) : undefined] as const)));
      return {
        institution, catalogue: can('device.manage') ? await catalogue(op, institution) : undefined, canRegister: can('device.register'), canManage: can('device.manage'),
        canRemove: can('device.manage') && !!options.inUse, removedCount: all.length - counters.length, removedPrinters: allPrinters.length - printers.length,
        canRemovePrinter: can('device.manage'),
        counters: counters.sort((a, b) => a.id.localeCompare(b.id)).map(c => ({ ...c, version: versionOf(c),
          printers: printers.filter(p => p.counterId === c.id).map(p => ({ ...p, version: versionOf(p), waiting: waitingPrints.get(p.id) ?? 0 })),
          staff: staff.filter(s => s.station === c.id), now: now.get(c.id) })),
        unassigned: printers.filter(p => !p.counterId || !counters.some(c => c.id === p.counterId)).map(p => ({ ...p, version: versionOf(p), waiting: waitingPrints.get(p.id) ?? 0 })),
      };
    },
    async registerCounter(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.device.counter.register');
      const institution = await place(op, 'device.register');
      const id = typeof body.id === 'string' && idPattern.test(body.id) ? body.id : null, name = text(body.name, 3, 60);
      if (!id) return refuse(op, 'invalid_id', 400);
      if (!name) return refuse(op, 'invalid_name', 400, id);
      return run(op, id, {}, async tx => {
        const at = op.at.toISOString();
        const counter: Counter = { institution, id, name, status: 'active', version: 1, registeredBy: op.actor.personId, updatedAt: at };
        if (!await tx.insertCounter(counter)) throw new Refusal('device_exists', 409);
        await tx.append(event(op, 'allowed', id, { name }));
        return counter;
      });
    },
    async registerPrinter(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.device.printer.register');
      const institution = await place(op, 'device.register');
      const id = typeof body.id === 'string' && idPattern.test(body.id) ? body.id : null, name = text(body.name, 3, 60);
      if (!id) return refuse(op, 'invalid_id', 400);
      if (!name) return refuse(op, 'invalid_name', 400, id);
      const adapter = body.adapter === undefined || body.adapter === '' ? 'local-test' : body.adapter;
      if (adapter !== 'local-test' && adapter !== 'escpos-agent') return refuse(op, 'adapter_not_supported', 400, id, { adapter: String(adapter).slice(0, 40) });
      const dots = adapter === 'escpos-agent' ? Number(body.dots ?? 576) : undefined;
      if (dots !== undefined && dots !== 512 && dots !== 576) return refuse(op, 'invalid_dots', 400, id, { adapter });
      return run(op, id, {}, async tx => {
        const at = op.at.toISOString();
        const printer: Printer = { institution, id, name, status: 'active', adapter, ...(dots ? { dots } : {}), version: 1, registeredBy: op.actor.personId, updatedAt: at };
        if (!await tx.insertPrinter(printer)) throw new Refusal('device_exists', 409);
        await tx.append(event(op, 'allowed', id, { name, adapter, ...(dots ? { dots } : {}) }));
        return printer;
      });
    },
    // Assigns a printer to a counter of the same temple, or moves it from its current counter. Both must be active.
    async assignPrinter(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.device.printer.assign');
      const institution = await place(op, 'device.manage');
      const printerId = String(body.printer ?? '').slice(0, 40), counterId = String(body.counter ?? '').slice(0, 40), reason = text(body.reason, 5, 300);
      const detail = { counter: counterId };
      if (!reason) return refuse(op, 'reason_required', 400, printerId, detail);
      return run(op, printerId, detail, async tx => {
        const [printer, counter] = await Promise.all([tx.printer(institution, printerId), tx.counter(institution, counterId)]);
        if (!printer || !counter) throw new Refusal('not_found', 404, { missing: !printer ? 'printer' : 'counter' });
        if (printer.removedAt) throw new Refusal('printer_removed', 409);
        const version = expected(body, printer);
        if (printer.status !== 'active') throw new Refusal('printer_disabled', 409);
        if (counter.status !== 'active') throw new Refusal('counter_disabled', 409);
        if (printer.counterId === counter.id) throw new Refusal('already_assigned', 409);
        const at = op.at.toISOString();
        if (!await tx.updatePrinter(institution, printer.id, version, { counterId: counter.id, updatedAt: at })) throw new Refusal('stale_version', 409);
        await tx.append(event(op, 'allowed', printer.id, { counter: counter.id, from: printer.counterId ?? 'unassigned', reason }));
        return { ...printer, counterId: counter.id, version: version + 1, updatedAt: at };
      });
    },
    // CR-1 (Shashi 2026-12-19): removes a counter for good, with a reason. Refused while a sale started there waits for payment, while its cash
    // is not handed over, and while a worker is still stationed there (move them first). The record stays (disabled + removedAt), so printing and
    // selling keep refusing it and the ID is never registered again; its printers show as not assigned (overview). Undo = add a new counter.
    // CR-1b: `release` takes the counter's workers off it (src/access.ts releaseCounter) once nothing else blocks the removal.
    async removeCounter(session: string, body: Record<string, unknown>, release?: () => Promise<{ released: string[] }>) {
      const op = await operation(session, 'ticketing.device.counter.remove');
      const institution = await place(op, 'device.manage');
      const id = String(body.counter ?? body.id ?? '').slice(0, 40), reason = text(body.reason, 5, 300);
      if (!idPattern.test(id)) return refuse(op, 'invalid_id', 400);
      if (!reason) return refuse(op, 'reason_required', 400, id);
      if (!options.inUse) return refuse(op, 'not_found', 404, id);
      return run(op, id, {}, async tx => {
        const current = await tx.counter(institution, id);
        if (!current) throw new Refusal('not_found', 404);
        if (removed(current)) throw new Refusal('counter_removed', 409);
        const version = expected(body, current);
        const now = await options.inUse!(institution, id, op.at);
        if (now.waiting.count) throw new Refusal('sale_waiting', 409, { waiting: now.waiting.count });
        if (now.till) throw new Refusal('cash_not_handed_over', 409, { till: now.till.status });
        const workers = (await options.staffAt?.(institution) ?? []).filter(s => s.station === id);
        if (workers.length && !release) throw new Refusal('worker_on_counter', 409, { workers: workers.length });
        const freed = workers.length && release ? (await release()).released.length : 0;
        const at = op.at.toISOString();
        const patch: Partial<Counter> = { status: 'disabled', disabledReason: reason, removedAt: at, removedBy: op.actor.personId, removedReason: reason, updatedAt: at };
        if (!await tx.updateCounter(institution, id, version, patch)) throw new Refusal('stale_version', 409);
        await tx.append(event(op, 'allowed', id, { reason, from: current.status, workersReleased: freed }));
        return { ...current, ...patch, version: version + 1 };
      });
    },
    // PR-1 (Shashi 2026-12-19): removes a printer for good, with a reason. Refused while tickets wait to print on it. If it is at a counter,
    // it is taken off that counter. The record stays (disabled + removedAt) so it cannot print, be moved or re-enabled; past tickets keep its name.
    async removePrinter(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.device.printer.remove');
      const institution = await place(op, 'device.manage');
      const id = String(body.printer ?? body.id ?? '').slice(0, 40), reason = text(body.reason, 5, 300);
      if (!idPattern.test(id)) return refuse(op, 'invalid_id', 400);
      if (!reason) return refuse(op, 'reason_required', 400, id);
      const waiting = options.printerWaiting ? await options.printerWaiting(institution, id) : 0;
      return run(op, id, {}, async tx => {
        const current = await tx.printer(institution, id);
        if (!current) throw new Refusal('not_found', 404);
        if (current.removedAt) throw new Refusal('printer_removed', 409);
        if (waiting) throw new Refusal('print_jobs_waiting', 409, { waiting });
        const version = expected(body, current);
        const at = op.at.toISOString();
        const patch: Partial<Printer> = { status: 'disabled', disabledReason: reason, counterId: undefined, removedAt: at, removedBy: op.actor.personId, removedReason: reason, updatedAt: at };
        if (!await tx.updatePrinter(institution, id, version, patch)) throw new Refusal('stale_version', 409);
        await tx.append(event(op, 'allowed', id, { reason, from: current.status, counter: current.counterId ?? 'unassigned' }));
        const { counterId: _c, ...rest } = { ...current, ...patch };
        return { ...rest, version: version + 1 };
      });
    },
    // Disables or re-enables a counter or a printer, with a reason. A disabled counter or printer cannot print; assignments are kept.
    async setStatus(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.device.status');
      const institution = await place(op, 'device.manage');
      const kind = body.kind === 'counter' ? 'counter' : body.kind === 'printer' ? 'printer' : null;
      const id = String(body.id ?? '').slice(0, 40), reason = text(body.reason, 5, 300);
      const status: Counter['status'] | null = body.status === 'active' || body.status === 'disabled' ? body.status : null;
      const detail = { kind: kind ?? 'invalid', status: status ?? 'invalid' };
      if (!kind || !status) return refuse(op, 'invalid_status', 400, id, detail);
      if (!reason) return refuse(op, 'reason_required', 400, id, detail);
      return run(op, id, detail, async tx => {
        const current = kind === 'counter' ? await tx.counter(institution, id) : await tx.printer(institution, id);
        if (!current) throw new Refusal('not_found', 404);
        if (kind === 'counter' && removed(current as Counter)) throw new Refusal('counter_removed', 409);
        if (kind === 'printer' && (current as Printer).removedAt) throw new Refusal('printer_removed', 409);
        const version = expected(body, current);
        if (current.status === status) throw new Refusal('no_change', 409);
        // CR-1: a counter is not paused under a cashier who is taking money for a sale.
        if (kind === 'counter' && status === 'disabled' && options.inUse) {
          const now = await options.inUse(institution, id, op.at);
          if (now.waiting.count) throw new Refusal('sale_waiting', 409, { waiting: now.waiting.count });
        }
        const at = op.at.toISOString();
        const patch: Partial<Counter> & Partial<Printer> = { status, updatedAt: at, disabledReason: status === 'disabled' ? reason : undefined };
        const ok = kind === 'counter' ? await tx.updateCounter(institution, id, version, patch) : await tx.updatePrinter(institution, id, version, patch);
        if (!ok) throw new Refusal('stale_version', 409);
        await tx.append(event(op, 'allowed', id, { ...detail, from: current.status, reason }));
        return { ...current, ...patch, version: version + 1 };
      });
    },
  };
}

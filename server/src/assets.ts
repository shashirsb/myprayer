import { itmsIdentity } from './temple-profile.ts';
// Temple asset register and maintenance (module 8, first slice): fixed assets with a permanent temple-scoped number, custody, independent
// verification with evidence, fault reports, work orders assigned to temple staff or a contractor, repair with evidence and an independent
// sign-off before the order closes:
//     asset ──► custodian ──► verification(s)          (custodian ≠ verifier ≠ registrar / custody assigner)
//       └──► fault ──► work order ──► assignee ──► repair ──► sign-off ──► closed   (certifier ≠ repairer / assignee)
// Rules are enforced here, on the server, with the Identity & Access role decision on the record's own temple. Contractors and maintenance
// workers hold assignments bound to work (`workOrderId`); a work order records that binding when it is assigned, and every assignee action
// is checked against it AND against the named assignee, so they see and act on their assigned orders only. Every allowed and refused state
// change writes an evidence event on the shared chain (forwarded through the outbox to the reporting mart); events carry the asset, work order,
// verification and evidence identifiers that link them. Evidence photos stay in private object storage and are served only to the temple's
// readers and to the assignee of the order they belong to (never to another temple or the Ministry).
import { createHash, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { Account } from './access.ts';
import { assetsPending, assetsPolicy } from './assets-policy.ts';
import { redactText } from './evidence.ts';
import type { EvidenceEvent } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { Refusal, Retry, addDays, hospitalityCore, keyPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { Asset, AssetCondition, AssetEvidence, AssetVerification, HospitalityStore, HospitalityTx, WorkOrder, WorkOrderAssignee } from './hospitality-store.ts';
import { ObjectStoreError } from './object-store.ts';
import type { ObjectStore } from './object-store.ts';
import { processReceiptImage } from './receipt-image-process.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, needsWorkOrder, roleDecision, ownCase } from './roles.ts';
import type { Assignment } from './roles.ts';
import { istDay } from './settlement.ts';

// People of a temple (for custodian and assignee choices): accounts with their assignments, read from the staff store.
export type Workforce = (institution: string) => Promise<Pick<Account, 'personId' | 'enabled' | 'assignments'>[]>;
export type AssetsOptions = HospitalityOptions & { evidenceLog?: { all(): Promise<EvidenceEvent[]> }; images?: ObjectStore; workforce?: Workforce };
type Purpose = AssetEvidence['purpose'];
type Severity = WorkOrder['fault']['severity'];

const P = assetsPolicy.permissions;
const eoRole = 'executive-officer';
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const serialPattern = /^[A-Za-z0-9][A-Za-z0-9/._-]{1,39}$/;
const personPattern = /^[A-Za-z0-9._:@-]{3,80}$/;
const conditions = assetsPolicy.conditions as readonly string[];
const categories = new Map(assetsPolicy.categories);
const severities = Object.keys(assetsPolicy.dueDays) as Severity[];
const asCondition = (v: unknown) => typeof v === 'string' && conditions.includes(v) ? v as AssetCondition : null;
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const policyRef = { version: assetsPolicy.version, source: assetsPolicy.source };
const dateOf = (v: Date | string | undefined) => v === undefined ? undefined : new Date(v);
const current = (a: Assignment, now: Date) => !a.revoked && dateOf(a.validFrom)! <= now && (!a.validUntil || dateOf(a.validUntil)! > now)
  && (!a.contract || (a.contract.rosterActive && dateOf(a.contract.endsOn)! > now && !!a.contract.vendor && !!a.contract.rosterRef));

// Verification state shown to readers and to the Ministry: never verified, verified within the interval, due again, or a recorded discrepancy.
export function verificationState(a: Pick<Asset, 'verification' | 'registeredAt'>, today: string) {
  const v = a.verification;
  const dueOn = v.lastAt ? addDays(istDay(new Date(v.lastAt)), assetsPolicy.verificationIntervalDays) : istDay(new Date(a.registeredAt));
  const state = v.status === 'discrepancy' ? 'discrepancy' as const : v.status === 'unverified' ? 'unverified' as const : today > dueOn ? 'due' as const : 'verified' as const;
  return { state, dueOn };
}
export const overdue = (w: Pick<WorkOrder, 'status' | 'dueBy'>, today: string) => w.status !== 'closed' && today > w.dueBy;

// Opens a fault work order on an asset inside the caller's transaction (the fault report below, and sanitation corrective actions that need a
// repair, module 12): at most one open order per asset, due by severity, the asset goes under maintenance. Numbering, the asset version fence
// and the partial unique index are the same for every caller.
export async function openFaultOrder(tx: HospitalityTx, input: { id: string; assetId: string; registryCode: string; requestKey: string; fingerprint: string; description: string;
  severity: Severity; reportedBy: string; reportedRole: string; at: Date; evidenceIds: string[]; synthetic: boolean; source?: WorkOrder['source'] }) {
  const fresh = await tx.get('assets', input.assetId);
  if (!fresh) throw new Refusal('asset_not_found', 404);
  // M08-01: a disposed or transferred asset takes no new work.
  if (fresh.status === 'disposed' || fresh.status === 'transferred_out') throw new Refusal('asset_not_in_register', 409, { asset: fresh.id, assetNumber: fresh.number });
  if (fresh.openWorkOrderId) {
    const open = await tx.get('workOrders', fresh.openWorkOrderId);
    throw new Refusal('fault_already_open', 409, { asset: fresh.id, assetNumber: fresh.number, workOrderNumber: open?.number ?? 'unknown' });
  }
  const at = input.at.toISOString(), today = istDay(input.at);
  const seq = await tx.nextNumber(fresh.institution, 'ASSETS-WO');
  const number = `${input.registryCode}/WO/${String(seq).padStart(6, '0')}`;
  const w: WorkOrder = { id: input.id, institution: fresh.institution, jurisdiction: fresh.jurisdiction, number, seq, requestKey: input.requestKey, fingerprint: input.fingerprint, assetId: fresh.id,
    assetNumber: fresh.number, assetName: fresh.name, location: fresh.location, open: true,
    fault: { description: input.description, severity: input.severity, reportedBy: input.reportedBy, reportedRole: input.reportedRole, reportedAt: at, evidenceIds: input.evidenceIds },
    dueBy: addDays(today, assetsPolicy.dueDays[input.severity]), status: 'reported', previousAssignees: [], reworks: [], version: 1, ...(input.source ? { source: input.source } : {}),
    history: [entry(input.reportedBy, at, 'fault_reported', { severity: input.severity, evidence: input.evidenceIds.length, ...(input.source ? { source: input.source.actionNumber } : {}) })],
    policy: policyRef, ...(input.synthetic ? { synthetic: true as const } : {}) };
  if (await tx.insert('workOrders', w) === 'duplicate') throw new Retry();
  const set = { status: 'under_maintenance' as const, openWorkOrderId: w.id, version: fresh.version + 1, history: [...fresh.history, entry(input.reportedBy, at, 'fault_reported', { workOrder: number, severity: input.severity })] };
  if (!await tx.update('assets', fresh.id, { version: fresh.version }, set)) throw new Retry();
  return w;
}

export function makeAssets(store: HospitalityStore, access: FundAccess, options: AssetsOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, decide, placeOf, synthetic, readAs, reasonFor } = core;

  const numberFor = async (tx: HospitalityTx, institution: string, series: 'AST' | 'VER' | 'WO') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'ASSETS-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  const readExtra = (op: Operation) => ({ ...readAs(op), ...ownCase(op.actor.assignment) });
  const isReader = (op: Operation, place: Place) => P.read.some(p => can(op, p, place, readExtra(op)));
  // MA-4 (Shashi 2026-12-20): every temple worker reports a fault on an asset of their own temple; a contractor works only the repairs given to them.
  const isStaffReporter = (op: Operation, place: Place) => { const a = op.actor.assignment; return !!a && a.institution === place.id && assignmentWorkspace(a.role) === 'temple' && a.role !== 'works-contractor' && !a.contract; };
  const canReport = (op: Operation, place: Place) => P.report.some(p => can(op, p, place)) || isStaffReporter(op, place);
  // The current assignee of an order, acting under the very assignment the order was assigned to and within its work binding.
  const isAssignee = (op: Operation, w: WorkOrder, permissions: string[] = P.assigned) => !!w.assignee && w.assignee.personId === op.actor.personId
    && w.assignee.assignmentId === op.actor.assignment?.id && permissions.some(p => can(op, p, placeOf(w), { workOrderId: w.assignee!.workOrderRef }));
  // The temple of the active assignment (temple workspace only).
  async function myTemple(op: Operation) {
    const a = op.actor.assignment;
    const temple = a && assignmentWorkspace(a.role) === 'temple' ? await options.registry.temple(a.institution) : null;
    if (!temple) return refuse(op, a ? reasonFor(op, [...P.read, ...P.assigned]) : 'assignment_required', 403);
    return { temple, place: { id: temple.id, jurisdiction: temple.jurisdiction } as Place };
  }
  async function load<K extends 'assets' | 'workOrders'>(op: Operation, kind: K, id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  const factsOf = (a: Pick<Asset, 'id' | 'number'>) => ({ asset: a.id, assetNumber: a.number });
  const woFacts = (w: WorkOrder) => ({ workOrder: w.id, workOrderNumber: w.number, asset: w.assetId, assetNumber: w.assetNumber });

  // ---- People eligible for custody and for assigned work (current assignments at this temple). ----
  async function people(temple: TempleRecord, now: Date) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    const custodians = new Map<string, { personId: string; role: string; assignmentId: string }>();
    const assignees: Omit<WorkOrderAssignee, 'assignedBy' | 'at'>[] = [];
    for (const account of staff) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== temple.id || !current(a, now) || assignmentWorkspace(a.role) !== 'temple' || !grantedPermissions(a).length) continue;
        if (needsWorkOrder(a.role)) {
          const place = { institution: temple.id, jurisdiction: temple.jurisdiction, workOrderId: a.workOrderId };
          if (a.workOrderId && P.repair.some(p => roleDecision(a, p, place, account.personId, now))) {
            assignees.push({ personId: account.personId, role: a.role, assignmentId: a.id, kind: a.role === 'works-contractor' || a.contract ? 'contractor' : 'staff',
              ...(a.contract?.vendor ? { vendor: a.contract.vendor } : {}), workOrderRef: a.workOrderId });
          }
        } else if (!custodians.has(account.personId)) custodians.set(account.personId, { personId: account.personId, role: a.role, assignmentId: a.id });
      }
    }
    return { custodians: [...custodians.values()].sort((x, y) => x.personId.localeCompare(y.personId)),
      assignees: assignees.sort((x, y) => (x.personId + x.assignmentId).localeCompare(y.personId + y.assignmentId)) };
  }
  // Evidence photos this person uploaded for a step and has not used yet (they are linked when the step is recorded).
  const unlinked = (reader: { find: HospitalityTx['find'] }, by: string, purpose: Purpose, target: { assetId: string; workOrderId?: string }) =>
    reader.find('assetEvidence', { assetId: target.assetId, purpose, uploadedBy: by, status: 'unlinked' })
      .then(list => list.filter(e => (e.workOrderId ?? null) === (target.workOrderId ?? null)).sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt)));
  async function link(tx: HospitalityTx, list: AssetEvidence[], to: string) {
    for (const e of list) if (!await tx.update('assetEvidence', e.id, { status: 'unlinked' }, { status: 'linked', linkedTo: to })) throw new Retry();
    return list.map(e => e.id);
  }
  const lineageEvents = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} }))
    : null;
  const evidenceMeta = (e: AssetEvidence) => ({ id: e.id, purpose: e.purpose, workOrderId: e.workOrderId ?? null, width: e.width, height: e.height, size: e.size,
    uploadedBy: e.uploadedBy, uploadedAt: e.uploadedAt, status: e.status, linkedTo: e.linkedTo ?? null, digest: e.sha256.slice(0, 16) });

  // Ministry read scope: the assignment's state and (when set) jurisdiction, for holders of an oversight permission.
  const ministryScope = (op: Operation): RegistryScope | null => {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => P.ministry.includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  };
  async function ministryTemples(op: Operation) {
    const scope = ministryScope(op);
    if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
    return { scope, temples: (await options.registry.list(scope)).filter(t => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction)) };
  }
  // Per-temple oversight figures: verification status and work (no names, no evidence).
  async function oversightOf(t: TempleRecord, today: string) {
    const [assets, orders] = await Promise.all([store.find('assets', { institution: t.id }, 20000), store.find('workOrders', { institution: t.id }, 20000)]);
    const states = assets.map(a => ({ a, ...verificationState(a, today) }));
    const count = (s: string) => states.filter(x => x.state === s).length;
    const open = orders.filter(w => w.status !== 'closed');
    return { assets, orders, states, summary: { assets: assets.length, verified: count('verified'), due: count('due'), unverified: count('unverified'), discrepancy: count('discrepancy'),
      withoutCustodian: assets.filter(a => !a.custodian).length, openOrders: open.length, overdueOrders: open.filter(w => overdue(w, today)).length,
      awaitingSignOff: open.filter(w => w.status === 'repaired').length, closedOrders: orders.length - open.length } };
  }

  return {
    policy: assetsPolicy, pending: assetsPending,

    // ---- Temple page: the full register for readers; only their assigned work orders for maintenance workers and contractors. ----
    async overview(session: string) {
      const op = await operation(session, 'assets.register.read');
      const { temple, place } = await myTemple(op);
      const today = istDay(op.at), me = op.actor.personId;
      if (isReader(op, place)) {
        const [assets, orders] = await Promise.all([store.find('assets', { institution: temple.id }, 20000), store.find('workOrders', { institution: temple.id }, 20000)]);
        await store.record(event(op, 'allowed', place, temple.id, { mode: 'register', assets: assets.length, openOrders: orders.filter(w => w.status !== 'closed').length }));
        const signOff = { initiatorPersonId: 'read-only:' + me, amountMinor: 0 };
        return { mode: 'register' as const, temple, place, today, personId: me, assignmentId: op.actor.assignment!.id,
          assets: assets.sort((a, b) => a.seq - b.seq).map(a => ({ ...a, verificationState: verificationState(a, today) })),
          workOrders: orders.sort((a, b) => b.seq - a.seq).map(w => ({ ...w, overdue: overdue(w, today) })),
          can: { register: can(op, P.register, place), custody: can(op, P.custody, place), verify: P.verify.some(p => can(op, p, place)), report: canReport(op, place),
            assign: can(op, P.assign, place), signOff: can(op, P.signOff, place, signOff) },
          pending: assetsPending };
      }
      // Assigned work only (the work binding of the active assignment and the named assignee).
      if (!P.assigned.some(p => grantedPermissions(op.actor.assignment!).includes(p))) return refuse(op, reasonFor(op, [...P.read, ...P.assigned], place), 403, place, temple.id);
      const mine = (await store.find('workOrders', { institution: temple.id, 'assignee.personId': me }, 5000)).filter(w => isAssignee(op, w));
      await store.record(event(op, 'allowed', place, temple.id, { mode: 'assigned', orders: mine.length, workOrderRef: op.actor.assignment!.workOrderId ?? 'none' }));
      return { mode: 'assigned' as const, temple, place, today, personId: me, assignmentId: op.actor.assignment!.id, assets: [],
        workOrders: mine.sort((a, b) => b.seq - a.seq).map(w => ({ ...w, overdue: overdue(w, today) })),
        can: { register: false, custody: false, verify: false, report: false, assign: false, signOff: false }, pending: assetsPending };
    },
    // ---- Report a fault, for every temple worker: the temple's assets by name and place (no custodians, values or checks) and the faults this person reported. ----
    async reportView(session: string) {
      const op = await operation(session, 'assets.report.read');
      const { temple, place } = await myTemple(op);
      if (!canReport(op, place)) return refuse(op, reasonFor(op, P.report, place), 403, place, temple.id);
      const me = op.actor.personId, today = istDay(op.at);
      const [assets, orders] = await Promise.all([store.find('assets', { institution: temple.id }, 20000), store.find('workOrders', { institution: temple.id, 'fault.reportedBy': me }, 5000)]);
      await store.record(event(op, 'allowed', place, temple.id, { mode: 'report', assets: assets.length }));
      return { temple, today, personId: me,
        assets: assets.filter(a => a.status === 'in_service' || a.status === 'under_maintenance').sort((a, b) => a.seq - b.seq).map(a => ({ id: a.id, number: a.number, name: a.name, category: a.category, location: a.location, condition: a.condition,
          openWorkOrderId: a.openWorkOrderId ?? null, looksAfter: a.custodian?.personId === me })),
        workOrders: orders.sort((a, b) => b.seq - a.seq).map(w => ({ id: w.id, number: w.number, assetName: w.assetName, location: w.location, status: w.status, dueBy: w.dueBy, overdue: overdue(w, today), fault: w.fault })) };
    },
    async reportAsset(session: string, id: string) {
      const op = await operation(session, 'assets.report.asset');
      const { doc, ref } = await load(op, 'assets', id);
      if (!doc || !canReport(op, placeOf(doc))) await require(op, P.report, doc ? placeOf(doc) : null, ref);
      const a = doc!, me = op.actor.personId;
      await store.record(event(op, 'allowed', placeOf(a), a.id, { ...factsOf(a), view: 'report' }));
      return { asset: { id: a.id, number: a.number, name: a.name, location: a.location }, personId: me,
        myFaultPhotos: (await unlinked(store, me, 'fault', { assetId: a.id })).map(evidenceMeta), can: { report: !a.openWorkOrderId } };
    },
    // Eligible custodians and assignees for the drawers (readers with the power to choose only).
    async choices(session: string) {
      const op = await operation(session, 'assets.people.read');
      const { temple, place } = await myTemple(op);
      if (!can(op, P.custody, place) && !can(op, P.assign, place)) return { custodians: [], assignees: [] };
      const found = await people(temple, op.at);
      return { custodians: can(op, P.custody, place) ? found.custodians : [], assignees: can(op, P.assign, place) ? found.assignees : [] };
    },

    // ---- Asset drawer: details, custody, verifications, work orders, evidence list and the linked audit trail. ----
    async asset(session: string, id: string) {
      const op = await operation(session, 'assets.asset.read');
      const { doc, ref } = await load(op, 'assets', id);
      await require(op, P.read, doc ? placeOf(doc) : null, ref, readExtra(op));
      const a = doc!, place = placeOf(a), me = op.actor.personId, today = istDay(op.at);
      const [verifications, orders, evidence] = await Promise.all([store.find('assetVerifications', { assetId: a.id }, 5000), store.find('workOrders', { assetId: a.id }, 5000),
        store.find('assetEvidence', { assetId: a.id }, 5000)]);
      const ids = new Set([a.id, ...verifications.map(v => v.id), ...orders.map(w => w.id), ...evidence.map(e => e.id)]);
      await store.record(event(op, 'allowed', place, a.id, { ...factsOf(a) }));
      const independent = !!a.custodian && a.custodian.personId !== me && a.registeredBy !== me && a.custodian.assignedBy !== me;
      return { asset: a, verificationState: verificationState(a, today), today, personId: me,
        verifications: verifications.sort((x, y) => y.seq - x.seq), workOrders: orders.sort((x, y) => y.seq - x.seq).map(w => ({ ...w, overdue: overdue(w, today) })),
        evidence: evidence.filter(e => e.status === 'linked' || e.uploadedBy === me).map(evidenceMeta),
        myVerificationPhotos: (await unlinked(store, me, 'verification', { assetId: a.id })).map(evidenceMeta),
        myFaultPhotos: (await unlinked(store, me, 'fault', { assetId: a.id })).map(evidenceMeta),
        events: await lineageEvents(a.institution, ids),
        can: { custody: can(op, P.custody, place), verify: P.verify.some(p => can(op, p, place)) && independent, verifyHeld: P.verify.some(p => can(op, p, place)),
          report: canReport(op, place) && !a.openWorkOrderId } };
    },
    // ---- Work order drawer: readers see everything; the assignee sees their own order (and the asset's name and location) only. ----
    async workOrder(session: string, id: string) {
      const op = await operation(session, 'assets.workorder.read');
      const { doc, ref } = await load(op, 'workOrders', id);
      const place = doc ? placeOf(doc) : null;
      const reader = !!place && isReader(op, place);
      if (!reader) {
        if (!doc || !isAssignee(op, doc)) {
          // Another temple's order, or an order not assigned to this person: refused like a missing one (the reason stays in the evidence).
          const a = op.actor.assignment;
          const held = !!place && !!a && a.institution === place.id && P.assigned.some(p => grantedPermissions(a).includes(p));
          return refuse(op, held ? 'work_order_not_assigned' : reasonFor(op, [...P.read, ...P.assigned], place ?? undefined), 403, place ?? undefined, place ? doc!.id : ref);
        }
      }
      const w = doc!, me = op.actor.personId, today = istDay(op.at);
      const asset = (await store.get('assets', w.assetId))!;
      const evidence = (await store.find('assetEvidence', { workOrderId: w.id }, 5000)).concat((await store.find('assetEvidence', { assetId: w.assetId, purpose: 'fault' }, 5000)).filter(e => w.fault.evidenceIds.includes(e.id)));
      await store.record(event(op, 'allowed', place!, w.id, { ...woFacts(w), view: reader ? 'reader' : 'assignee' }));
      const signOffExtra = { initiatorPersonId: w.repair?.by, amountMinor: 0 };
      // RS-1 (Shashi 2026-12-20): whoever gave the repair out does not sign it off; the Executive Officer does.
      const gaveItOut = w.assignee?.assignedBy === me && op.actor.assignment!.role !== eoRole;
      const involved = [w.repair?.by, w.assignee?.personId].includes(me) || gaveItOut;
      return { workOrder: { ...w, overdue: overdue(w, today) }, view: reader ? 'reader' as const : 'assignee' as const, today, personId: me,
        asset: reader ? asset : { id: asset.id, number: asset.number, name: asset.name, category: asset.category, location: asset.location, condition: asset.condition },
        evidence: evidence.filter(e => e.status === 'linked' || e.uploadedBy === me).map(evidenceMeta),
        myRepairPhotos: (await unlinked(store, me, 'repair', { assetId: w.assetId, workOrderId: w.id })).map(evidenceMeta),
        events: reader ? await lineageEvents(w.institution, new Set([w.id, w.assetId, ...evidence.map(e => e.id)])) : null,
        can: { assign: reader && can(op, P.assign, place!) && (w.status === 'reported' || w.status === 'assigned'),
          repair: w.status === 'assigned' && isAssignee(op, w, P.repair),
          signOff: w.status === 'repaired' && !involved && can(op, P.signOff, place!, signOffExtra),
          signOffHeld: reader && can(op, P.signOff, place!, { initiatorPersonId: 'read-only:' + me, amountMinor: 0 }), gaveItOut } };
    },

    // ---- 1. Register a fixed asset (asset custodian / estate clerk), idempotent by request key. ----
    async register(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.asset.register');
      const { temple, place } = await core.ownTemple(op, [P.register]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const name = text(body.name, 3, 80), location = text(body.location, 3, 120);
      const category = typeof body.category === 'string' && categories.has(body.category) ? body.category : null;
      const condition = asCondition(body.condition);
      const make = body.make === undefined || body.make === '' ? undefined : text(body.make, 2, 60);
      const serialNumber = body.serialNumber === undefined || body.serialNumber === '' ? undefined : typeof body.serialNumber === 'string' && serialPattern.test(body.serialNumber.trim()) ? body.serialNumber.trim() : null;
      const acquiredOn = body.acquiredOn === undefined || body.acquiredOn === '' ? undefined : validDay(body.acquiredOn) ? body.acquiredOn : null;
      const today = istDay(op.at);
      const invalid = !requestKey ? 'request_key_required' : !name ? 'name_required' : !category ? 'invalid_category' : !location ? 'location_required' : !condition ? 'invalid_condition'
        : make === null ? 'invalid_make' : serialNumber === null ? 'invalid_serial_number' : acquiredOn === null || (acquiredOn && acquiredOn > today) ? 'invalid_acquired_date' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const print = fingerprint({ name, category, location, condition, make: make ?? null, serialNumber: serialNumber ?? null, acquiredOn: acquiredOn ?? null });
      return guarded(op, place, requestKey!, async tx => {
        const [existing] = await tx.find('assets', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.registeredBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { ...factsOf(existing), replayed: true }));
          return { asset: existing, replayed: true };
        }
        if (serialNumber && (await tx.find('assets', { institution: temple.id, serialNumber })).length) throw new Refusal('serial_number_taken', 409);
        const at = op.at.toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'AST');
        const asset: Asset = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, name: name!, category: category!,
          ...(make ? { make } : {}), ...(serialNumber ? { serialNumber } : {}), location: location!, condition: condition!, ...(acquiredOn ? { acquiredOn } : {}), status: 'in_service',
          custodyHistory: [], verification: { status: 'unverified' }, registeredBy: op.actor.personId, registeredAt: at, version: 1,
          history: [entry(op.actor.personId, at, 'registered', { category: category!, condition: condition! })], policy: policyRef, ...synthetic(op) };
        if (await tx.insert('assets', asset) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, asset.id, { ...factsOf(asset), name: redactText(asset.name), category: asset.category, condition: asset.condition,
          location: redactText(asset.location), serialNumber: serialNumber ? redactText(serialNumber) : 'none' }));
        return { asset, replayed: false };
      });
    },

    // ---- 2. Assign (or change) the custodian: a named person with a current temple assignment, never the clerk assigning it. ----
    async assignCustody(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.custody.assign');
      const { doc, ref } = await load(op, 'assets', body.asset);
      await require(op, [P.custody], doc ? placeOf(doc) : null, ref);
      const a = doc!, place = placeOf(a), me = op.actor.personId;
      const to = typeof body.custodian === 'string' && personPattern.test(body.custodian) ? body.custodian : null;
      const reason = text(body.reason, 5, 200);
      if (!to || !reason) return refuse(op, !to ? 'custodian_required' : 'reason_required', 400, place, a.id, factsOf(a));
      if (to === me) return refuse(op, 'self_custody_refused', 403, place, a.id, factsOf(a));
      if (a.status === 'disposed' || a.status === 'transferred_out') return refuse(op, 'asset_not_in_register', 409, place, a.id, factsOf(a));
      const temple = (await options.registry.temple(a.institution))!;
      const person = (await people(temple, op.at)).custodians.find(c => c.personId === to);
      if (!person) return refuse(op, 'custodian_not_eligible', 409, place, a.id, { ...factsOf(a), to });
      const expected = typeof body.version === 'number' || (typeof body.version === 'string' && /^\d+$/.test(body.version)) ? Number(body.version) : null;
      return guarded(op, place, a.id, async tx => {
        const fresh = (await tx.get('assets', a.id))!;
        if (fresh.custodian?.personId === to) {
          if (fresh.custodian.assignedBy !== me) throw new Refusal('already_custodian', 409, factsOf(fresh));
          await tx.append(event(op, 'allowed', place, fresh.id, { ...factsOf(fresh), to, replayed: true }));
          return { asset: fresh, replayed: true };
        }
        if (expected !== null && expected !== fresh.version) throw new Refusal('asset_changed_meanwhile', 409, { ...factsOf(fresh), version: fresh.version });
        const at = op.at.toISOString();
        const custodian = { personId: to, role: person.role, assignmentId: person.assignmentId, since: at, assignedBy: me, reason: reason! };
        const set = { custodian, custodyHistory: fresh.custodian ? [...fresh.custodyHistory, { ...fresh.custodian, until: at, endedBy: me }] : fresh.custodyHistory, version: fresh.version + 1,
          history: [...fresh.history, entry(me, at, 'custody_assigned', { to, from: fresh.custodian?.personId ?? 'none' })] };
        if (!await tx.update('assets', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...factsOf(fresh), from: fresh.custodian?.personId ?? 'none', to, custodianRole: person.role, reason: redactText(reason!, 200) }));
        return { asset: { ...fresh, ...set }, replayed: false };
      });
    },

    // ---- 3. Independent verification with photo evidence or a written reason (never the custodian, registrar or custody assigner). ----
    async verify(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.verification.record');
      const { doc, ref } = await load(op, 'assets', body.asset);
      await require(op, P.verify, doc ? placeOf(doc) : null, ref);
      const a = doc!, place = placeOf(a), me = op.actor.personId;
      if (a.status === 'disposed' || a.status === 'transferred_out') return refuse(op, 'asset_not_in_register', 409, place, a.id, factsOf(a));
      if (!a.custodian) return refuse(op, 'custodian_required', 409, place, a.id, factsOf(a));
      if (a.custodian.personId === me) return refuse(op, 'self_verification_refused', 403, place, a.id, factsOf(a));
      if (a.registeredBy === me || a.custodian.assignedBy === me) return refuse(op, 'verifier_not_independent', 403, place, a.id, factsOf(a));
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const outcome = body.outcome === 'verified' || body.outcome === 'discrepancy' ? body.outcome as 'verified' | 'discrepancy' : null;
      const conditionObserved = asCondition(body.conditionObserved);
      const locationObserved = body.locationObserved === undefined || body.locationObserved === '' ? a.location : text(body.locationObserved, 3, 120);
      const note = body.note === undefined || body.note === '' ? '' : text(body.note, 1, 300);
      const photos = await unlinked(store, me, 'verification', { assetId: a.id });
      const invalid = !requestKey ? 'request_key_required' : !outcome ? 'invalid_outcome' : !conditionObserved ? 'invalid_condition' : !locationObserved ? 'location_required' : note === null ? 'invalid_note'
        : outcome === 'discrepancy' && note.length < 10 ? 'reason_required' : !photos.length && note.length < 10 ? 'evidence_or_reason_required'
        : outcome === 'verified' && locationObserved.toLowerCase() !== a.location.toLowerCase() ? 'location_differs_record_discrepancy' : null;
      if (invalid) return refuse(op, invalid, 400, place, a.id, { ...factsOf(a), field: invalid });
      const print = fingerprint({ asset: a.id, outcome, conditionObserved, locationObserved, note });
      return guarded(op, place, a.id, async tx => {
        const [existing] = await tx.find('assetVerifications', { institution: a.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.verifiedBy !== me) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { ...factsOf(a), verification: existing.id, verificationNumber: existing.number, replayed: true }));
          return { verification: existing, replayed: true };
        }
        const fresh = (await tx.get('assets', a.id))!;
        // Custody changed after the verifier opened the asset: verify against the current custodian instead.
        if (fresh.custodian?.personId !== a.custodian!.personId) throw new Refusal('asset_changed_meanwhile', 409, factsOf(fresh));
        const at = op.at.toISOString();
        const { seq, number } = await numberFor(tx, a.institution, 'VER');
        const id = randomUUID();
        const evidenceIds = await link(tx, await unlinked(tx, me, 'verification', { assetId: a.id }), id);
        if (!evidenceIds.length && note!.length < 10) throw new Refusal('evidence_or_reason_required', 400);
        const v: AssetVerification = { id, institution: a.institution, jurisdiction: a.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, assetId: a.id, assetNumber: a.number,
          outcome: outcome!, conditionObserved: conditionObserved!, locationObserved: locationObserved!, note: note!, evidenceIds, custodianAtTime: fresh.custodian!.personId,
          verifiedBy: me, verifiedRole: op.actor.assignment!.role, verifiedAt: at, ...synthetic(op) };
        if (await tx.insert('assetVerifications', v) === 'duplicate') throw new Retry();
        const set = { verification: { status: outcome! as 'verified' | 'discrepancy', lastId: id, lastNumber: number, lastAt: at, lastBy: me }, condition: conditionObserved!, version: fresh.version + 1,
          history: [...fresh.history, entry(me, at, 'verified', { outcome: outcome!, number, condition: conditionObserved!, evidence: evidenceIds.length })] };
        if (!await tx.update('assets', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, id, { ...factsOf(a), verification: id, verificationNumber: number, outcome: outcome!, conditionObserved: conditionObserved!,
          custodian: fresh.custodian!.personId, evidenceIds, evidenceCount: evidenceIds.length, note: note ? redactText(note, 300) : 'none' }));
        return { verification: v, asset: { ...fresh, ...set }, replayed: false };
      });
    },

    // ---- 4. Fault report: one open work order per asset, due by severity; the reporter's unused fault photos are linked. ----
    async reportFault(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.fault.report');
      const { doc, ref } = await load(op, 'assets', body.asset);
      if (!doc || !canReport(op, placeOf(doc))) await require(op, P.report, doc ? placeOf(doc) : null, ref);
      const a = doc!, place = placeOf(a), me = op.actor.personId;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const description = text(body.description, 10, 300);
      const severity = typeof body.severity === 'string' && (severities as string[]).includes(body.severity) ? body.severity as Severity : null;
      const invalid = !requestKey ? 'request_key_required' : !description ? 'description_required' : !severity ? 'invalid_severity' : null;
      if (invalid) return refuse(op, invalid, 400, place, a.id, { ...factsOf(a), field: invalid });
      const print = fingerprint({ asset: a.id, description, severity });
      return guarded(op, place, a.id, async tx => {
        const [existing] = await tx.find('workOrders', { institution: a.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.fault.reportedBy !== me) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { ...woFacts(existing), replayed: true }));
          return { workOrder: existing, replayed: true };
        }
        const id = randomUUID();
        const evidenceIds = await link(tx, await unlinked(tx, me, 'fault', { assetId: a.id }), id);
        const registryCode = (await options.registry.temple(a.institution))?.registryCode ?? a.institution;
        const w = await openFaultOrder(tx, { id, assetId: a.id, registryCode, requestKey: requestKey!, fingerprint: print, description: description!, severity: severity!,
          reportedBy: me, reportedRole: op.actor.assignment!.role, at: op.at, evidenceIds, synthetic: !!op.actor.synthetic });
        await tx.append(event(op, 'allowed', place, id, { ...woFacts(w), severity: severity!, dueBy: w.dueBy, description: redactText(description!, 300), evidenceIds, evidenceCount: evidenceIds.length }));
        return { workOrder: w, replayed: false };
      });
    },

    // ---- 5. Assign the order (maintenance supervisor) to an eligible maintenance worker or works contractor. ----
    async assign(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.workorder.assign');
      const { doc, ref } = await load(op, 'workOrders', body.workOrder);
      await require(op, [P.assign], doc ? placeOf(doc) : null, ref);
      const w = doc!, place = placeOf(w), me = op.actor.personId;
      const [personId, assignmentId] = typeof body.assignee === 'string' ? body.assignee.split('|') : [];
      if (!personId || !assignmentId) return refuse(op, 'assignee_required', 400, place, w.id, woFacts(w));
      if (personId === me) return refuse(op, 'self_assignment_refused', 403, place, w.id, woFacts(w));
      const temple = (await options.registry.temple(w.institution))!;
      const chosen = (await people(temple, op.at)).assignees.find(x => x.personId === personId && x.assignmentId === assignmentId);
      if (!chosen) return refuse(op, 'assignee_not_eligible', 409, place, w.id, { ...woFacts(w), to: personId.slice(0, 80) });
      return guarded(op, place, w.id, async tx => {
        const fresh = (await tx.get('workOrders', w.id))!;
        if (fresh.assignee?.personId === personId && fresh.assignee.assignmentId === assignmentId && fresh.status === 'assigned') {
          await tx.append(event(op, 'allowed', place, fresh.id, { ...woFacts(fresh), to: personId, replayed: true }));
          return { workOrder: fresh, replayed: true };
        }
        if (fresh.status !== 'reported' && fresh.status !== 'assigned') throw new Refusal(fresh.status === 'closed' ? 'work_order_closed' : 'work_order_not_assignable', 409, { status: fresh.status });
        const at = op.at.toISOString();
        const assignee: WorkOrderAssignee = { ...chosen, assignedBy: me, at };
        const set = { assignee, status: 'assigned' as const, previousAssignees: fresh.assignee ? [...fresh.previousAssignees, { ...fresh.assignee, until: at }] : fresh.previousAssignees,
          version: fresh.version + 1, history: [...fresh.history, entry(me, at, fresh.assignee ? 'reassigned' : 'assigned', { to: personId, kind: chosen.kind })] };
        if (!await tx.update('workOrders', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...woFacts(fresh), to: personId, assigneeRole: chosen.role, assigneeKind: chosen.kind, vendor: chosen.vendor ?? 'none',
          workOrderRef: chosen.workOrderRef, from: fresh.assignee?.personId ?? 'none' }));
        return { workOrder: { ...fresh, ...set }, replayed: false };
      });
    },

    // ---- 6. Repair recorded by the current assignee with photo evidence. ----
    async recordRepair(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.repair.record');
      const { doc, ref } = await load(op, 'workOrders', body.workOrder);
      const place = doc ? placeOf(doc) : null;
      // The work binding first (Identity & Access: an assignment bound to other work is refused), then the named assignee.
      await require(op, P.repair, place, ref, { workOrderId: doc?.assignee?.workOrderRef ?? 'unassigned' });
      const w = doc!, me = op.actor.personId;
      if (!isAssignee(op, w, P.repair)) return refuse(op, 'work_order_not_assigned', 403, place!, w.id, woFacts(w));
      const summary = text(body.summary, 10, 400), conditionAfter = asCondition(body.conditionAfter);
      if (!summary || !conditionAfter) return refuse(op, !summary ? 'repair_summary_required' : 'invalid_condition', 400, place!, w.id, woFacts(w));
      return guarded(op, place!, w.id, async tx => {
        const fresh = (await tx.get('workOrders', w.id))!;
        if (fresh.status === 'repaired' && fresh.repair?.by === me) {
          await tx.append(event(op, 'allowed', place!, fresh.id, { ...woFacts(fresh), replayed: true }));
          return { workOrder: fresh, replayed: true };
        }
        if (fresh.status !== 'assigned') throw new Refusal(fresh.status === 'closed' ? 'work_order_closed' : 'work_order_not_open_for_repair', 409, { status: fresh.status });
        if (fresh.assignee?.personId !== me || fresh.assignee.assignmentId !== op.actor.assignment?.id) throw new Refusal('work_order_reassigned', 409);
        const photos = await unlinked(tx, me, 'repair', { assetId: fresh.assetId, workOrderId: fresh.id });
        if (photos.length < assetsPolicy.repairPhotosRequired) throw new Refusal('repair_evidence_required', 409, { required: assetsPolicy.repairPhotosRequired, attached: photos.length });
        const at = op.at.toISOString();
        const evidenceIds = await link(tx, photos, fresh.id);
        const repair = { summary: summary!, conditionAfter: conditionAfter!, by: me, role: op.actor.assignment!.role, at, evidenceIds };
        const set = { repair, status: 'repaired' as const, version: fresh.version + 1, history: [...fresh.history, entry(me, at, 'repaired', { conditionAfter: conditionAfter!, evidence: evidenceIds.length })] };
        if (!await tx.update('workOrders', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { ...woFacts(fresh), conditionAfter: conditionAfter!, evidenceIds, evidenceCount: evidenceIds.length,
          assigneeKind: fresh.assignee!.kind, workOrderRef: fresh.assignee!.workOrderRef, summary: redactText(summary!, 300) }));
        return { workOrder: { ...fresh, ...set }, replayed: false };
      });
    },

    // ---- 7. Sign-off by a different authorised person (works certifier with a current authority instrument): close, or send back for rework. ----
    async signOff(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'assets.workorder.signoff');
      const { doc, ref } = await load(op, 'workOrders', body.workOrder);
      const place = doc ? placeOf(doc) : null, me = op.actor.personId;
      const extra = { initiatorPersonId: doc?.repair?.by ?? doc?.assignee?.personId, amountMinor: 0 };
      if (doc && [doc.repair?.by, doc.assignee?.personId].includes(me) && can(op, P.signOff, place!, { ...extra, initiatorPersonId: me + ':other' })) {
        return refuse(op, 'self_review_refused', 403, place!, doc.id, woFacts(doc));
      }
      if (doc && doc.assignee?.assignedBy === me && op.actor.assignment!.role !== eoRole && can(op, P.signOff, place!, extra)) {
        return refuse(op, 'assigner_sign_off_goes_to_eo', 403, place!, doc.id, woFacts(doc));
      }
      await require(op, [P.signOff], place, ref, extra);
      const w = doc!, authority = decide(op, P.signOff, place!, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const note = text(body.note, 5, 300);
      if (!decision || !note) return refuse(op, !note ? 'reason_required' : 'invalid_decision', 400, place!, w.id, woFacts(w));
      return guarded(op, place!, w.id, async tx => {
        const fresh = (await tx.get('workOrders', w.id))!;
        if (fresh.status === 'closed') throw new Refusal('work_order_already_closed', 409, woFacts(fresh));
        if (fresh.status !== 'repaired' || !fresh.repair) throw new Refusal('work_order_not_repaired', 409, { status: fresh.status });
        if (fresh.repair.by === me || fresh.assignee?.personId === me) throw new Refusal('self_review_refused', 403);
        if (fresh.assignee?.assignedBy === me && op.actor.assignment!.role !== eoRole) throw new Refusal('assigner_sign_off_goes_to_eo', 403);
        const at = op.at.toISOString();
        const asset = (await tx.get('assets', fresh.assetId))!;
        let result: WorkOrder;
        if (decision === 'approve') {
          const set = { status: 'closed' as const, signOff: { outcome: 'approved' as const, by: me, role: op.actor.assignment!.role, at, note: note!, authorityReference: authority?.authorityReference ?? '' },
            closedAt: at, version: fresh.version + 1, history: [...fresh.history, entry(me, at, 'signed_off', { closed: true })] };
          if (!await tx.update('workOrders', fresh.id, { version: fresh.version, status: 'repaired' }, set, ['open'])) throw new Retry();
          const assetSet = { status: 'in_service' as const, condition: fresh.repair.conditionAfter, version: asset.version + 1,
            history: [...asset.history, entry(me, at, 'returned_to_service', { workOrder: fresh.number, condition: fresh.repair.conditionAfter })] };
          if (!await tx.update('assets', asset.id, { version: asset.version, openWorkOrderId: fresh.id }, assetSet, ['openWorkOrderId'])) throw new Retry();
          const { open: _open, ...rest } = fresh;
          result = { ...rest, ...set };
        } else {
          const set = { status: 'assigned' as const, reworks: [...fresh.reworks, { repair: fresh.repair, rejectedBy: me, rejectedAt: at, note: note! }], version: fresh.version + 1,
            history: [...fresh.history, entry(me, at, 'rework_required', { note: redactText(note!, 200) })] };
          if (!await tx.update('workOrders', fresh.id, { version: fresh.version, status: 'repaired' }, set, ['repair'])) throw new Retry();
          const { repair: _repair, ...rest } = fresh;
          result = { ...rest, ...set };
        }
        await tx.append({ ...event(op, 'allowed', place!, fresh.id, { ...woFacts(fresh), decision, repairedBy: fresh.repair.by, assignee: fresh.assignee?.personId ?? 'none',
          authorityReference: redactText(authority?.authorityReference ?? ''), note: redactText(note!, 300), conditionAfter: fresh.repair.conditionAfter, repairEvidenceIds: fresh.repair.evidenceIds }),
          action: 'assets.workorder.signoff.' + decision });
        return { workOrder: result };
      });
    },

    // ---- Evidence photos: upload for a step (unlinked until the step is recorded) and authorized, audited reads. ----
    async attachEvidence(session: string, query: { asset?: string | null; workOrder?: string | null; purpose?: string | null }, declaredType: string, data: Buffer) {
      const op = await operation(session, 'assets.evidence.attach');
      const purpose = query.purpose === 'verification' || query.purpose === 'fault' || query.purpose === 'repair' ? query.purpose : null;
      if (!purpose) return refuse(op, 'invalid_purpose', 400);
      const me = op.actor.personId;
      let target: { assetId: string; workOrderId?: string; place: Place; record: string; facts: Record<string, string> };
      if (purpose === 'repair') {
        const { doc, ref } = await load(op, 'workOrders', query.workOrder);
        await require(op, P.repair, doc ? placeOf(doc) : null, ref, { workOrderId: doc?.assignee?.workOrderRef ?? 'unassigned' });
        if (!isAssignee(op, doc!, P.repair)) return refuse(op, 'work_order_not_assigned', 403, placeOf(doc!), doc!.id, woFacts(doc!));
        if (doc!.status !== 'assigned') return refuse(op, 'work_order_not_open_for_repair', 409, placeOf(doc!), doc!.id, woFacts(doc!));
        target = { assetId: doc!.assetId, workOrderId: doc!.id, place: placeOf(doc!), record: doc!.id, facts: woFacts(doc!) };
      } else {
        const { doc, ref } = await load(op, 'assets', query.asset);
        if (purpose === 'verification' || !doc || !canReport(op, placeOf(doc))) await require(op, purpose === 'verification' ? P.verify : P.report, doc ? placeOf(doc) : null, ref);
        if (purpose === 'verification' && doc!.custodian?.personId === me) return refuse(op, 'self_verification_refused', 403, placeOf(doc!), doc!.id, factsOf(doc!));
        target = { assetId: doc!.id, place: placeOf(doc!), record: doc!.id, facts: factsOf(doc!) };
      }
      const facts = { ...target.facts, purpose };
      const mine = await unlinked(store, me, purpose, target);
      if (mine.length >= assetsPolicy.maxPhotosPerStep) return refuse(op, 'too_many_photos', 409, target.place, target.record, { ...facts, attached: mine.length });
      if (!options.images) return refuse(op, 'image_storage_unavailable', 503, target.place, target.record, facts);
      const processed = processReceiptImage(data, declaredType);
      if ('refused' in processed) {
        const status = processed.refused === 'image_too_large' ? 413 : processed.refused === 'unsupported_image_type' || processed.refused === 'unsupported_image_encoding' ? 415 : 400;
        return refuse(op, processed.refused, status, target.place, target.record, { ...facts, size: data.length, declaredType: declaredType.slice(0, 40) });
      }
      const again = mine.find(e => e.sha256 === processed.sha256);
      if (again) {
        await store.record(event(op, 'allowed', target.place, again.id, { ...facts, evidence: again.id, imageDigest: processed.sha256.slice(0, 16), replayed: true }));
        return { evidence: evidenceMeta(again), replayed: true, assetId: target.assetId, workOrderId: target.workOrderId ?? null };
      }
      const key = `receipt-images/v1/${randomUUID()}.jpg`;
      try { await options.images.put(key, processed.bytes, processed.contentType); }
      catch (error) { if (error instanceof ObjectStoreError) return refuse(op, 'image_storage_unavailable', 503, target.place, target.record, facts); throw error; }
      const ev: AssetEvidence = { id: randomUUID(), institution: target.place.id, jurisdiction: target.place.jurisdiction, assetId: target.assetId, ...(target.workOrderId ? { workOrderId: target.workOrderId } : {}),
        purpose, key, sha256: processed.sha256, width: processed.width, height: processed.height, size: processed.bytes.length, contentType: 'image/jpeg', uploadedBy: me,
        uploadedAt: op.at.toISOString(), status: 'unlinked', ...synthetic(op) };
      try {
        await guarded(op, target.place, target.record, async tx => {
          if (await tx.insert('assetEvidence', ev) === 'duplicate') throw new Retry();
          // Facts only: no pixels, no camera metadata, no location. The digest proves which copy was attached.
          await tx.append(event(op, 'allowed', target.place, ev.id, { ...facts, evidence: ev.id, storedBytes: ev.size, width: ev.width, height: ev.height, uploadBytes: processed.source.size,
            uploadType: processed.source.contentType, imageDigest: processed.sha256.slice(0, 16), metadataRemoved: true }));
        });
      } catch (error) { await options.images.delete(key).catch(() => undefined); throw error; }
      return { evidence: evidenceMeta(ev), replayed: false, assetId: target.assetId, workOrderId: target.workOrderId ?? null };
    },
    async readEvidence(session: string, id: string) {
      const op = await operation(session, 'assets.evidence.read');
      const ev = uuidPattern.test(id) ? await store.get('assetEvidence', id) : null;
      const place = ev ? placeOf(ev) : null;
      const order = ev?.workOrderId ? await store.get('workOrders', ev.workOrderId) : ev?.purpose === 'fault' ? (await store.find('workOrders', { assetId: ev.assetId })).find(w => w.fault.evidenceIds.includes(ev.id)) ?? null : null;
      // Temple readers of that temple; the assignee of the order the photo belongs to; the uploader while it is unused. Never the Ministry.
      const allowed = !!place && (isReader(op, place) || (!!order && isAssignee(op, order)) || (ev!.status === 'unlinked' && ev!.uploadedBy === op.actor.personId && op.actor.assignment?.institution === place.id));
      if (!allowed) return refuse(op, ev && op.actor.assignment?.institution === ev.institution ? 'permission_denied' : reasonFor(op, P.read, place ?? undefined), 403, place ?? undefined, ev?.id ?? id.slice(0, 64));
      if (!options.images) return refuse(op, 'image_storage_unavailable', 503, place!, ev!.id);
      const object = await options.images.get(ev!.key).catch(() => null);
      if (!object) return refuse(op, 'image_unavailable', 404, place!, ev!.id);
      await store.record(event(op, 'allowed', place!, ev!.id, { evidence: ev!.id, asset: ev!.assetId, purpose: ev!.purpose, workOrder: ev!.workOrderId ?? order?.id ?? 'none' }));
      return { body: object.body, contentType: 'image/jpeg' };
    },

    // ---- Ministry oversight: verification status and work per temple in scope; a temple drill-down without names or evidence. ----
    async ministryView(session: string) {
      const op = await operation(session, 'assets.oversight.read');
      const { scope, temples } = await ministryTemples(op);
      const today = istDay(op.at);
      const rows = await Promise.all(temples.map(async t => ({ temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, ...(await oversightOf(t, today)).summary })));
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      return { scope, today, rows, pending: assetsPending };
    },
    async ministryTemple(session: string, templeId: string) {
      const op = await operation(session, 'assets.oversight.temple.read');
      const { scope, temples } = await ministryTemples(op);
      const t = temples.find(x => x.id === templeId);
      // A temple outside the scope is refused like a missing one (the requested reference is kept only as a digest).
      if (!t) return refuse(op, 'permission_denied', 403, undefined, undefined, { scope: scope.stateScope + (scope.jurisdiction ? '|' + scope.jurisdiction : ''), refDigest: fingerprint({ templeId }).slice(0, 16) });
      const today = istDay(op.at);
      const o = await oversightOf(t, today);
      await store.record(event(op, 'allowed', { id: t.id, jurisdiction: t.jurisdiction }, t.id, { assets: o.assets.length, openOrders: o.summary.openOrders, overdueOrders: o.summary.overdueOrders }));
      return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, today, summary: o.summary,
        assets: o.states.sort((x, y) => x.a.seq - y.a.seq).map(({ a, state, dueOn }) => ({ number: a.number, name: a.name, category: a.category, location: a.location, condition: a.condition,
          status: a.status, custodyAssigned: !!a.custodian, verification: state, verificationDue: dueOn, lastVerified: a.verification.lastAt ?? null })),
        workOrders: o.orders.filter(w => w.status !== 'closed').sort((x, y) => x.dueBy.localeCompare(y.dueBy)).map(w => ({ number: w.number, assetNumber: w.assetNumber, assetName: w.assetName,
          severity: w.fault.severity, reportedAt: w.fault.reportedAt, dueBy: w.dueBy, status: w.status, overdue: overdue(w, today), assigneeKind: w.assignee?.kind ?? null })) };
    },
  };
}
export type Assets = ReturnType<typeof makeAssets>;
export { AccessError };

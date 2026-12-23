import { testOnlineOpen } from './test-switches.ts';
import { isActive, readConfig, sameConfig } from './sankalpa.ts';
import type { SankalpaConfig } from './sankalpa.ts';
import { randomUUID } from 'node:crypto';
import { moduleFor } from './module-approvers.ts';
import { tariffCheck } from './verification-rules.ts';
import { routeCheck, eligible, evidence as verificationEvent, type Stamp } from './workflow-verification.ts';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import { redactText } from './evidence.ts';
import type { EvidenceInput } from './evidence.ts';
import { tenantEvent, ticketingRefusal } from './registry.ts';
import type { TempleRecord } from './registry.ts';
import { grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import type { Resource, Scope } from './roles.ts';

type TempleScope = Pick<Scope, 'institution' | 'jurisdiction'>;
// Offering review state (see offerings.ts). Items written before the publication slice have no `review` and read as 'unreviewed'.
// A decision entry names the exact submission it decided (`submission` = that submission's evidence event ID).
export type ReviewEntry = { action: 'submit' | 'approve' | 'reject'; by: string; at: string; reason: string; eventId: string; authorityReference?: string; submission?: string };
export type OfferingReview = { status: 'draft' | 'submitted' | 'approved' | 'rejected'; history: ReviewEntry[]; submission?: string };
export type CatalogueItem = TempleScope & {
  id: string; kind: 'darshan' | 'seva'; name: string;
  // 'local': drafted by the temple, offered only after its own Ministry approval. 'statewide': the temple's own instance of a
  // published statewide definition (common metadata); prices and schedules stay with the temple.
  source?: 'local' | 'statewide'; definitionId?: string; definitionVersion?: number; review?: OfferingReview; createdBy?: string; createdAt?: string;
  // "Image attachment required?" (absent = No). The value in effect is copied into each hold, and from there onto its order and receipt,
  // so a later change never alters an existing transaction. A change to an offering that is (or has been) submitted for review needs an
  // independent approver with authority (tariff.approve), like a tariff; a draft changes directly and goes through its catalogue review.
  imageAttachmentRequired?: boolean;
  settingsVersion?: number;
  // M03-02 (pre-GCP batch 6): public description and duration, set only through an approved revision (src/offering-revisions.ts).
  description?: string; durationMinutes?: number; revisedBy?: string; revisedAt?: string; revisionNumber?: string;
  // Online booking per offering (Shashi 2026-12-22, ChatGPT-approved): off for every item until the administrator's request has been approved
  // by the Executive Officer and then the District Commissioner. `suspended` is the EO's immediate, audited pause (the DC is told through the
  // evidence trail); resuming needs the DC. A pending or rejected request never changes the approved value.
  online?: { enabled: boolean; decidedAt?: string; suspended?: { by: string; at: string; reason: string } };
  pendingOnline?: { enable: boolean; resume?: boolean; proposedBy: string; proposedAt: string; reason: string; eo?: { by: string; at: string; reason: string } };
  // Sankalpa details asked at booking (src/sankalpa.ts): off until approved by the EO and then the DC; a pending or rejected request changes nothing.
  sankalpa?: SankalpaConfig & { decidedAt?: string };
  pendingSankalpa?: { config: SankalpaConfig; proposedBy: string; proposedAt: string; reason: string; eo?: { by: string; at: string; reason: string } };
  pendingSetting?: { imageAttachmentRequired: boolean; proposedBy: string; proposedAt: string; reason: string; eventId?: string };
};
export type OnlineStatus = 'counter_only' | 'approval_pending' | 'enabled' | 'suspended';
export const onlineStatus = (item: Pick<CatalogueItem, 'online' | 'pendingOnline'>): OnlineStatus =>
  item.online?.enabled ? (item.online.suspended ? 'suspended' : 'enabled') : item.pendingOnline?.enable ? 'approval_pending' : 'counter_only';
// Automated tests may arm a shortcut (src/test-switches.ts) so older tests need not repeat the proposal, EO and DC steps; no running server can arm it.
export const onlineBookable = (item: Pick<CatalogueItem, 'online'>) => testOnlineOpen() || (!!item.online?.enabled && !item.online.suspended);
export type Tariff = TempleScope & {
  workflowCheck?:Stamp;
  id: string; itemId: string; amountMinor: number; effectiveOn: string; proposedBy: string; proposedAt: string;
  proposalReason: string; proposalEventId: string;
  approval?: { by: string; at: string; reason: string; authorityReference: string };
};
export type CatalogueEntry = CatalogueItem & { tariffs: Tariff[]; effectiveTariffId: string | null };
type NewTariff = Omit<Tariff, 'proposalEventId' | 'approval'>;
// 'closed': the temple's module settings no longer allow this write, decided inside the write transaction (see TicketingStore).
type WriteResult = 'saved' | 'conflict' | 'closed';
export interface TicketingStore {
  list(scope: TempleScope, id?: string): Promise<CatalogueItem[]>;
  pendingTariffs(scope: TempleScope, today: string): Promise<Tariff[]>;
  revisions(item: CatalogueItem): Promise<Tariff[]>;
  item(id: string): Promise<CatalogueItem | null>;
  tariff(id: string): Promise<Tariff | null>;
  record(event: EvidenceInput): Promise<void>;
  // Every write re-checks the module gate for (institution, kind) inside its own transaction and touches the temple's registry record,
  // so it is linearized with any registry transition: a write cannot commit under settings that a committed transition has closed.
  create(item: CatalogueItem, event: EvidenceInput): Promise<'saved' | 'closed'>;
  propose(tariff: NewTariff, event: EvidenceInput, kind: string): Promise<WriteResult>;
  verifyTariff?(tariff:Tariff,check:Stamp,event:EvidenceInput):Promise<WriteResult>;
  approve(tariff: Tariff, approval: NonNullable<Tariff['approval']>, event: EvidenceInput, kind: string): Promise<WriteResult>;
  // Compare-and-set on settingsVersion (absent = 0): applies the patch and bumps the version, or 'conflict'.
  settings(item: CatalogueItem, patch: Partial<CatalogueItem>, event: EvidenceInput, kind: string): Promise<WriteResult>;
}

const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const indiaCalendar = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
export function localDay(date: Date) {
  const parts = Object.fromEntries(indiaCalendar.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
// Yes/No form values; absent = No.
export const yesNo = (v: unknown) => v === undefined || v === '' || v === 'no' || v === false ? false : v === 'yes' || v === true ? true : null;
const templeScope = ({ institution, jurisdiction }: TempleScope): TempleScope => ({ institution, ...(jurisdiction ? { jurisdiction } : {}) });
const realDay = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const clean = (value: unknown, max: number) => typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
function minorUnits(value: unknown) {
  if (typeof value !== 'string' || !/^\d{1,9}(?:\.\d{1,2})?$/.test(value)) return null;
  const [rupees, fraction = ''] = value.split('.');
  return Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
}

type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
type Operation = { actor: Actor; at: Date; action: string; correlation: string };

// Module settings come from the temple registry. Writes need ticketing in setup or live and the item's kind enabled; reads are never gated.
export type ModuleSettings = { settings(institution: string): Promise<Pick<TempleRecord, 'ticketing'> | null> };

export function makeTicketing(store: TicketingStore, access: Pick<ReturnType<typeof makeAccess>, 'activeActor'> & {verificationStaff?:import('./assets.ts').Workforce}, modules: ModuleSettings, clock = () => new Date()) {
  async function operation(session: string, action: string): Promise<Operation> {
    return { actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() };
  }

  // Tenant-safe evidence: an attempt on another temple's record is recorded under the actor's own temple with only a digest of the
  // reference, so neither temple's audit view or export carries the other temple's fields.
  function event(op: Operation, outcome: EvidenceInput['outcome'], resource?: TempleScope, record?: string, detail?: EvidenceInput['detail']): EvidenceInput {
    const { at, action, correlation } = op;
    return tenantEvent(op.actor, { action, outcome, record, correlation, at, policyVersion, detail },
      resource ? { id: resource.institution, jurisdiction: resource.jurisdiction } : undefined);
  }

  async function refuse(op: Operation, reason: string, status: number, resource?: TempleScope, record?: string, proposalEventId?: string): Promise<never> {
    const base = event(op, 'denied', resource, record, { assignmentInstitution: op.actor.assignment?.institution });
    await store.record({ ...base, reason, approvals: proposalEventId && !base.detail?.crossTenant ? [proposalEventId] : undefined });
    throw new AccessError(status, status === 403 ? 'permission_denied' : reason);
  }
  // Called when the in-transaction gate found the module closed: report the current reason (the transition committed first).
  async function closed(op: Operation, resource: TempleScope, kind: string, record?: string, proposalEventId?: string): Promise<never> {
    const temple = await modules.settings(resource.institution);
    const reason = ticketingRefusal(temple, kind) ?? 'ticketing_disabled';
    await store.record({ ...event(op, 'denied', resource, record, { ticketingState: temple?.ticketing.state ?? 'not_registered', kind,
      enabledKinds: temple?.ticketing.kinds ?? [], decidedInTransaction: true }), reason, approvals: proposalEventId ? [proposalEventId] : undefined });
    throw new AccessError(409, reason);
  }

  async function permit<T extends Resource>(op: Operation, permission: string, resource: T | null | undefined, record?: string, proposalEventId?: string) {
    const { assignment, personId } = op.actor;
    if (assignment && resource) {
      const decision = roleDecision(assignment, permission, { module: moduleFor(op.action, assignment), ...resource }, personId, op.at);
      if (decision) return { resource, decision };
    }
    const reason = !assignment ? 'assignment_required'
      : resource && (assignment.institution !== resource.institution || (assignment.jurisdiction && assignment.jurisdiction !== resource.jurisdiction))
        ? 'temple_scope_mismatch'
      : resource?.initiatorPersonId === personId && grantedPermissions(assignment).includes(permission) ? 'self_approval'
      : 'permission_denied';
    return refuse(op, reason, 403, resource ?? undefined, record, proposalEventId);
  }

  async function persist<T>(audit: EvidenceInput, write: () => Promise<T>) {
    try { return await write(); }
    catch (error) {
      // A driver error can leave the commit result unknown. Keep that distinct from an audited refusal.
      await store.record({ ...audit, outcome: 'failed', reason: 'write_unconfirmed' }).catch(() => undefined);
      throw error;
    }
  }

  async function gate(op: Operation, resource: TempleScope, kind: string, record?: string, proposalEventId?: string) {
    const temple = await modules.settings(resource.institution);
    const reason = ticketingRefusal(temple, kind);
    if (reason) {
      await store.record({
        ...event(op, 'denied', resource, record, { ticketingState: temple?.ticketing.state ?? 'not_registered', kind, enabledKinds: temple?.ticketing.kinds ?? [] }),
        reason, approvals: proposalEventId ? [proposalEventId] : undefined,
      });
      throw new AccessError(409, reason);
    }
  }

  return {
    today: () => localDay(clock()),
    async verificationQueue(session:string) {
      const {assignment:a,personId}=await access.activeActor(session);
      if (!a?.eoFinal || a.contract || a.delegation || !(a.permissions.includes(tariffCheck.permission) || a.role==='executive-officer' && a.permissions.includes('tariff.approve'))) return [];
      const rows=[];
      for(const t of await store.pendingTariffs(templeScope(a),localDay(clock()))) {
        if(t.workflowCheck?.state!=='waiting') continue;
        const canVerify=eligible(a,tariffCheck,{...t,status:'pending'},personId,clock()) && personId!==t.proposedBy;
        if(!canVerify && a.role!=='executive-officer') continue;
        const item=await store.item(t.itemId);
        if(!item || item.institution!==a.institution) continue;
        rows.push({kind:'tariffs',workflow:'Offering price',id:t.id,check:t.workflowCheck.id,at:t.proposedAt,
          details:item.name+' · ₹'+(t.amountMinor/100).toFixed(2)+' · effective '+t.effectiveOn,canVerify});
      }
      return rows;
    },
    async verifyTariff(session:string,body:Record<string,unknown>) {
      const op=await operation(session,'ticketing.tariff.verify');
      const {assignment:a,personId}=op.actor;
      const t=typeof body.id==='string'?await store.tariff(body.id):null;
      if (!a || !t || !eligible(a,tariffCheck,{...t,status:'pending'},personId,op.at) || t.proposedBy===personId)
        return refuse(op,'permission_denied',403);
      if(!store.verifyTariff || t.workflowCheck?.state!=='waiting' || t.workflowCheck.id!==body.check || t.approval || t.effectiveOn<localDay(op.at))
        return refuse(op,'workflow_review_changed',409,t,t.id);
      const check:Stamp={...t.workflowCheck,state:'verified',by:personId,at:op.at.toISOString()};
      const result=await store.verifyTariff(t,check,{...verificationEvent(tariffCheck,{...t,status:'pending'},check),role:a.role,assignmentId:a.id});
      if(result!=='saved') return refuse(op,'workflow_review_changed',409,t,t.id);
      return {verified:true};
    },
    // Catalogue list reads deliberately omit revision history. Read pending
    // tariffs once for the whole scope, using the same decision as approve().
    async catalogueWork(session: string) {
      const op = await operation(session, 'ticketing.catalogue.read');
      const { assignment, personId } = op.actor;
      const permission = assignment && grantedPermissions(assignment).includes('tariff.propose') ? 'tariff.propose' : 'tariff.read';
      const { resource } = await permit(op, permission, assignment && templeScope(assignment));
      const [items, pending] = await Promise.all([store.list(resource), store.pendingTariffs(resource, localDay(op.at))]);
      const eligible = pending.filter(t => t.workflowCheck?.state!=='waiting' && t.workflowCheck?.by!==personId && assignment && roleDecision(assignment, 'tariff.approve', { ...t, initiatorPersonId: t.proposedBy }, personId, op.at));
      // A change of an offering's setting waits for the same approver (decideSetting: tariff.approve, never the proposer).
      const settings = assignment ? items.filter(i => i.pendingSetting && i.pendingSetting.proposedBy !== personId
        && roleDecision(assignment, 'tariff.approve', { ...i, initiatorPersonId: i.pendingSetting.proposedBy, amountMinor: 0 }, personId, op.at)) : [];
      await store.record(event(op, 'allowed', resource, undefined, { count: items.length, pending: pending.length }));
      return { items: items.length, review: eligible.length, other: pending.length - eligible.length,
        decisions: eligible.map(t => ({ id:t.id, itemId:t.itemId, amountMinor:t.amountMinor, itemName: items.find(i => i.id === t.itemId)?.name })),
        settings: settings.map(i => ({ id: i.id, name: i.name })) };
    },
    async catalogue(session: string, itemId?: string): Promise<CatalogueEntry[]> {
      const op = await operation(session, 'ticketing.catalogue.read');
      const scope = op.actor.assignment;
      const permission = scope && grantedPermissions(scope).includes('tariff.propose') ? 'tariff.propose' : 'tariff.read';
      const { resource } = await permit(op, permission, scope && templeScope(scope));
      const items = await store.list(resource, itemId);
      // A direct reference to another temple's item reads as "not found" to the caller; the attempt is evidenced against the targeted temple.
      if (itemId && !items.length) {
        const foreign = idPattern.test(itemId) ? await store.item(itemId) : null;
        if (foreign) {
          await store.record({ ...event(op, 'denied', foreign, itemId), reason: 'temple_scope_mismatch' });
          return [];
        }
      }
      const today = localDay(op.at);
      const entries = await Promise.all(items.map(async item => {
        const tariffs = itemId ? await store.revisions(item) : [];
        const sorted = tariffs.sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn));
        return { ...item, tariffs: sorted, effectiveTariffId: sorted.find(tariff => tariff.approval && tariff.effectiveOn <= today)?.id ?? null };
      }));
      await store.record(event(op, 'allowed', undefined, entries[0]?.id === itemId ? itemId : undefined, { count: entries.length }));
      return entries;
    },

    async create(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.item.create');
      const scope = op.actor.assignment;
      const { resource } = await permit(op, 'tariff.propose', scope && templeScope(scope));
      const name = clean(body.name, 120);
      const { kind } = body;
      if (!name || (kind !== 'darshan' && kind !== 'seva')) return refuse(op, 'invalid_item', 400);
      await gate(op, resource, kind);
      const imageRequired = yesNo(body.imageAttachmentRequired);
      if (imageRequired === null) return refuse(op, 'invalid_item', 400);
      const item: CatalogueItem = { id: randomUUID(), ...resource, kind, name, source: 'local', review: { status: 'draft', history: [] },
        createdBy: op.actor.personId, createdAt: op.at.toISOString(), imageAttachmentRequired: imageRequired, settingsVersion: 0 };
      const audit = event(op, 'allowed', item, item.id, { kind, imageAttachmentRequired: imageRequired });
      if (await persist(audit, () => store.create(item, audit)) === 'closed') return closed(op, resource, kind);
      return item;
    },

    // Edit "Image attachment required?". The executive officer (tariff.propose, own temple) changes it. A draft or rejected local offering
    // changes at once (it is reviewed again before sale); any other offering records a pending change that an independent appointed
    // administrator with authority approves or rejects (decideSetting). One pending change at a time; the value in effect is unchanged
    // until approval. Existing holds, orders and receipts keep the value they were made under.
    async changeSetting(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.item.setting.propose');
      const itemId = typeof body.item === 'string' && idPattern.test(body.item) ? body.item : undefined;
      const found = itemId ? await store.item(itemId) : null;
      const { resource: item } = await permit(op, 'tariff.propose', found, itemId);
      const value = yesNo(body.imageAttachmentRequired);
      const reason = clean(body.reason, 250);
      if (value === null) return refuse(op, 'invalid_setting', 400, item, item.id);
      if (!reason) return refuse(op, 'invalid_setting_reason', 400, item, item.id);
      if (item.pendingSetting) return refuse(op, 'setting_change_pending', 409, item, item.id);
      if (!!item.imageAttachmentRequired === value) return refuse(op, 'setting_unchanged', 409, item, item.id);
      await gate(op, item, item.kind, item.id);
      const direct = item.source !== 'statewide' && (item.review?.status === 'draft' || item.review?.status === 'rejected');
      const detail = { kind: item.kind, from: !!item.imageAttachmentRequired, to: value, applied: direct, decisionReason: redactText(reason) };
      const audit = event(op, 'allowed', item, item.id, detail);
      const patch: Partial<CatalogueItem> = direct ? { imageAttachmentRequired: value }
        : { pendingSetting: { imageAttachmentRequired: value, proposedBy: op.actor.personId, proposedAt: op.at.toISOString(), reason } };
      const written = await persist(audit, () => store.settings(item, patch, audit, item.kind));
      if (written === 'closed') return closed(op, item, item.kind, item.id);
      if (written === 'conflict') return refuse(op, 'setting_changed_meanwhile', 409, item, item.id);
      return { id: item.id, imageAttachmentRequired: direct ? value : !!item.imageAttachmentRequired, pending: direct ? null : value, applied: direct };
    },
    // ---- Online booking for one offering: administrator proposes, the EO approves, the DC approves. ----
    async proposeOnline(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.item.online.propose');
      const itemId = typeof body.item === 'string' && idPattern.test(body.item) ? body.item : undefined;
      const { resource: item } = await permit(op, 'tariff.propose', itemId ? await store.item(itemId) : null, itemId);
      const enable = yesNo(body.enable), reason = clean(body.reason, 250);
      if (enable === null) return refuse(op, 'invalid_setting', 400, item, item.id);
      if (!reason) return refuse(op, 'invalid_setting_reason', 400, item, item.id);
      if (item.pendingOnline) return refuse(op, 'online_change_pending', 409, item, item.id);
      if (enable === !!item.online?.enabled) return refuse(op, 'setting_unchanged', 409, item, item.id);
      await gate(op, item, item.kind, item.id);
      const audit = event(op, 'allowed', item, item.id, { kind: item.kind, online: enable, decisionReason: redactText(reason) });
      const patch: Partial<CatalogueItem> = { pendingOnline: { enable, proposedBy: op.actor.personId, proposedAt: op.at.toISOString(), reason } };
      const written = await persist(audit, () => store.settings(item, patch, audit, item.kind));
      if (written === 'closed') return closed(op, item, item.kind, item.id);
      if (written === 'conflict') return refuse(op, 'setting_changed_meanwhile', 409, item, item.id);
      return { id: item.id, pending: enable ? 'enable' : 'disable', next: 'executive-officer' };
    },
    async decideOnline(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.item.online.decide');
      const itemId = typeof body.item === 'string' && idPattern.test(body.item) ? body.item : undefined;
      const found = itemId ? await store.item(itemId) : null;
      const pending = found?.pendingOnline;
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = clean(body.reason, 250);
      // Stage 1: the Executive Officer of the temple. Stage 2: the District Commissioner (Ministry review authority over the temple).
      const stage = pending?.eo || pending?.resume ? 'dc' : 'eo';
      let resource: (CatalogueItem & { initiatorPersonId?: string; amountMinor?: number }) | null = found && { ...found, initiatorPersonId: pending?.proposedBy ?? 'none', amountMinor: 0 };
      let permission = 'tariff.approve';
      if (stage === 'dc' && found) {
        const stateScope = (await modules.settings(found.institution) as { stateScope?: string } | null)?.stateScope ?? op.actor.assignment?.institution ?? '';
        resource = { ...found, institution: stateScope, initiatorPersonId: pending?.proposedBy ?? 'none', amountMinor: 0 } as typeof resource;
        permission = 'catalogue.offering.review';
      }
      const { resource: item, decision: authority } = await permit(op, permission, resource, itemId);
      const base = found!;
      if (!decision || !reason) return refuse(op, 'invalid_approval_reason', 400, base, base.id);
      if (!pending) return refuse(op, 'no_online_change_pending', 409, base, base.id);
      await gate(op, base, base.kind, base.id);
      const audit = event(op, 'allowed', base, base.id, { kind: base.kind, stage, decision, online: pending.enable, resume: !!pending.resume, proposedBy: pending.proposedBy,
        authorityReference: redactText((authority as { authorityReference?: string }).authorityReference ?? ''), decisionReason: redactText(reason) });
      void item;
      const at = op.at.toISOString();
      const patch: Partial<CatalogueItem> = decision === 'reject' ? { pendingOnline: undefined }
        : stage === 'eo' ? { pendingOnline: { ...pending, eo: { by: op.actor.personId, at, reason } } }
        : { pendingOnline: undefined, online: { enabled: pending.enable, decidedAt: at } };
      const written = await persist(audit, () => store.settings(base, patch, audit, base.kind));
      if (written === 'closed') return closed(op, base, base.kind, base.id);
      if (written === 'conflict') return refuse(op, 'setting_changed_meanwhile', 409, base, base.id);
      return { id: base.id, decision, stage, next: decision === 'approve' && stage === 'eo' ? 'district-commissioner' : null,
        status: decision === 'approve' && stage === 'dc' ? (pending.enable ? 'enabled' : 'counter_only') : onlineStatus(base) };
    },
    // ---- Sankalpa details for one offering: administrator proposes, the EO approves, the DC approves. ----
    async proposeSankalpa(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.item.sankalpa.propose');
      const itemId = typeof body.item === 'string' && idPattern.test(body.item) ? body.item : undefined;
      const { resource: item } = await permit(op, 'tariff.propose', itemId ? await store.item(itemId) : null, itemId);
      const config = readConfig(body), reason = clean(body.reason, 250);
      if (!config) return refuse(op, 'invalid_setting', 400, item, item.id);
      if (!reason) return refuse(op, 'invalid_setting_reason', 400, item, item.id);
      if (item.pendingSankalpa) return refuse(op, 'sankalpa_change_pending', 409, item, item.id);
      if (sameConfig(config, item.sankalpa)) return refuse(op, 'setting_unchanged', 409, item, item.id);
      await gate(op, item, item.kind, item.id);
      const audit = event(op, 'allowed', item, item.id, { kind: item.kind, sankalpa: JSON.stringify(config), decisionReason: redactText(reason) });
      const patch: Partial<CatalogueItem> = { pendingSankalpa: { config, proposedBy: op.actor.personId, proposedAt: op.at.toISOString(), reason } };
      const written = await persist(audit, () => store.settings(item, patch, audit, item.kind));
      if (written === 'closed') return closed(op, item, item.kind, item.id);
      if (written === 'conflict') return refuse(op, 'setting_changed_meanwhile', 409, item, item.id);
      return { id: item.id, pending: config, next: 'executive-officer' };
    },
    async decideSankalpa(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.item.sankalpa.decide');
      const itemId = typeof body.item === 'string' && idPattern.test(body.item) ? body.item : undefined;
      const found = itemId ? await store.item(itemId) : null;
      const pending = found?.pendingSankalpa;
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = clean(body.reason, 250);
      const stage = pending?.eo ? 'dc' : 'eo';
      let resource: (CatalogueItem & { initiatorPersonId?: string; amountMinor?: number }) | null = found && { ...found, initiatorPersonId: pending?.proposedBy ?? 'none', amountMinor: 0 };
      let permission = 'tariff.approve';
      if (stage === 'dc' && found) {
        const stateScope = (await modules.settings(found.institution) as { stateScope?: string } | null)?.stateScope ?? op.actor.assignment?.institution ?? '';
        resource = { ...found, institution: stateScope, initiatorPersonId: pending?.proposedBy ?? 'none', amountMinor: 0 } as typeof resource;
        permission = 'catalogue.offering.review';
      }
      const { decision: authority } = await permit(op, permission, resource, itemId);
      const base = found!;
      if (!decision || !reason) return refuse(op, 'invalid_approval_reason', 400, base, base.id);
      if (!pending) return refuse(op, 'no_sankalpa_change_pending', 409, base, base.id);
      await gate(op, base, base.kind, base.id);
      const audit = event(op, 'allowed', base, base.id, { kind: base.kind, stage, decision, sankalpa: JSON.stringify(pending.config), proposedBy: pending.proposedBy,
        authorityReference: redactText((authority as { authorityReference?: string }).authorityReference ?? ''), decisionReason: redactText(reason) });
      const at = op.at.toISOString();
      const patch: Partial<CatalogueItem> = decision === 'reject' ? { pendingSankalpa: undefined }
        : stage === 'eo' ? { pendingSankalpa: { ...pending, eo: { by: op.actor.personId, at, reason } } }
        : { pendingSankalpa: undefined, sankalpa: { ...pending.config, decidedAt: at } };
      const written = await persist(audit, () => store.settings(base, patch, audit, base.kind));
      if (written === 'closed') return closed(op, base, base.kind, base.id);
      if (written === 'conflict') return refuse(op, 'setting_changed_meanwhile', 409, base, base.id);
      return { id: base.id, decision, stage, next: decision === 'approve' && stage === 'eo' ? 'district-commissioner' : null,
        status: decision === 'approve' && stage === 'dc' ? (isActive(pending.config) ? 'asked' : 'not_asked') : stage === 'dc' || decision === 'reject' ? 'unchanged' : 'waiting' };
    },
    // The EO stops online sales of one offering at once (audited; the DC reads it in the trail and on the item). Resuming goes to the DC.
    async suspendOnline(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.item.online.suspend');
      const itemId = typeof body.item === 'string' && idPattern.test(body.item) ? body.item : undefined;
      const found = itemId ? await store.item(itemId) : null;
      const { resource: item } = await permit(op, 'tariff.approve', found && { ...found, initiatorPersonId: 'none', amountMinor: 0 }, itemId);
      const resume = body.resume === true || body.resume === 'true', reason = clean(body.reason, 250);
      if (!reason) return refuse(op, 'invalid_setting_reason', 400, item, item.id);
      await gate(op, item, item.kind, item.id);
      const at = op.at.toISOString();
      if (resume) {
        if (!item.online?.suspended || item.pendingOnline) return refuse(op, 'not_suspended', 409, item, item.id);
        const audit = event(op, 'allowed', item, item.id, { kind: item.kind, resumeRequested: true, decisionReason: redactText(reason) });
        const patch: Partial<CatalogueItem> = { pendingOnline: { enable: true, resume: true, proposedBy: op.actor.personId, proposedAt: at, reason } };
        const w = await persist(audit, () => store.settings(item, patch, audit, item.kind));
        if (w === 'closed') return closed(op, item, item.kind, item.id);
        if (w === 'conflict') return refuse(op, 'setting_changed_meanwhile', 409, item, item.id);
        return { id: item.id, status: 'suspended', next: 'district-commissioner' };
      }
      if (!item.online?.enabled || item.online.suspended) return refuse(op, 'not_enabled_online', 409, item, item.id);
      const audit = event(op, 'allowed', item, item.id, { kind: item.kind, suspended: true, dcNotified: true, decisionReason: redactText(reason) });
      const patch: Partial<CatalogueItem> = { online: { ...item.online, suspended: { by: op.actor.personId, at, reason } } };
      const w = await persist(audit, () => store.settings(item, patch, audit, item.kind));
      if (w === 'closed') return closed(op, item, item.kind, item.id);
      if (w === 'conflict') return refuse(op, 'setting_changed_meanwhile', 409, item, item.id);
      return { id: item.id, status: 'suspended' };
    },

    async decideSetting(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.item.setting.decide');
      const itemId = typeof body.item === 'string' && idPattern.test(body.item) ? body.item : undefined;
      const found = itemId ? await store.item(itemId) : null;
      const pending = found?.pendingSetting;
      const { resource: item, decision: authority } = await permit(op, 'tariff.approve', found && { ...found, initiatorPersonId: pending?.proposedBy ?? 'none', amountMinor: 0 }, itemId);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = clean(body.reason, 250);
      if (!decision || !reason) return refuse(op, 'invalid_approval_reason', 400, item, item.id);
      if (!pending) return refuse(op, 'no_setting_change_pending', 409, item, item.id);
      await gate(op, item, item.kind, item.id);
      const audit = event(op, 'allowed', item, item.id, { kind: item.kind, decision, from: !!item.imageAttachmentRequired, to: pending.imageAttachmentRequired,
        proposedBy: pending.proposedBy, authorityReference: redactText(authority.authorityReference ?? ''), decisionReason: redactText(reason) });
      const patch: Partial<CatalogueItem> = { pendingSetting: undefined, ...(decision === 'approve' ? { imageAttachmentRequired: pending.imageAttachmentRequired } : {}) };
      const written = await persist(audit, () => store.settings(item, patch, audit, item.kind));
      if (written === 'closed') return closed(op, item, item.kind, item.id);
      if (written === 'conflict') return refuse(op, 'setting_changed_meanwhile', 409, item, item.id);
      return { id: item.id, decision, imageAttachmentRequired: decision === 'approve' ? pending.imageAttachmentRequired : !!item.imageAttachmentRequired };
    },

    async propose(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.tariff.propose');
      const itemId = typeof body.item === 'string' && idPattern.test(body.item) ? body.item : undefined;
      const { resource: item } = await permit(op, 'tariff.propose', itemId ? await store.item(itemId) : null, itemId);
      const amountMinor = minorUnits(body.amount);
      const proposalReason = clean(body.reason, 250);
      if (amountMinor === null || !proposalReason || !realDay(body.effectiveOn) || body.effectiveOn < localDay(op.at)) {
        return refuse(op, 'invalid_tariff', 400, item, itemId);
      }
      await gate(op, item, item.kind, itemId);
      const tariff: NewTariff = {
        id: randomUUID(), itemId: item.id, ...templeScope(item), amountMinor,
        effectiveOn: body.effectiveOn, proposedBy: op.actor.personId, proposedAt: op.at.toISOString(), proposalReason,
      };
      if (op.actor.assignment?.eoFinal && access.verificationStaff) {
        const check=await routeCheck(tariffCheck,{...tariff,status:'pending'},access.verificationStaff,op.at);
        if(check) tariff.workflowCheck=check;
      }
      const audit = event(op, 'allowed', tariff, tariff.id, { itemId, amountMinor, ...(tariff.workflowCheck?{verification:tariff.workflowCheck.state}:{}), effectiveOn: tariff.effectiveOn, proposalReason: redactText(proposalReason) });
      const written = await persist(audit, () => store.propose(tariff, audit, item.kind));
      if (written === 'closed') return closed(op, item, item.kind, itemId);
      if (written === 'conflict') return refuse(op, 'effective_date_already_proposed', 409, tariff, itemId);
      return { id: tariff.id, itemId: tariff.itemId, ...(op.actor.assignment?.eoFinal ? {approverRole:'executive-officer'} : {}),
        ...(tariff.workflowCheck?.state === 'waiting' ? {awaitingVerification:true} : {}) };
    },

    async approve(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.tariff.approve');
      const tariffId = typeof body.tariff === 'string' && idPattern.test(body.tariff) ? body.tariff : undefined;
      const pending = tariffId ? await store.tariff(tariffId) : null;
      const { resource: tariff, decision } = await permit(op, 'tariff.approve',
        pending && { ...pending, initiatorPersonId: pending.proposedBy }, tariffId, pending?.proposalEventId);
      const reason = clean(body.reason, 250);
      if (!reason) return refuse(op, 'invalid_approval_reason', 400, tariff, tariffId, tariff.proposalEventId);
      if (tariff.workflowCheck?.state==='waiting') return refuse(op,'workflow_verification_required',409,tariff,tariffId);
      if (tariff.workflowCheck?.by===op.actor.personId) return refuse(op,'independent_approver_required',403,tariff,tariffId);
      if (tariff.approval) return refuse(op, 'tariff_already_approved', 409, tariff, tariffId, tariff.proposalEventId);
      if (tariff.effectiveOn < localDay(op.at)) return refuse(op, 'effective_date_passed', 409, tariff, tariffId, tariff.proposalEventId);
      const item = await store.item(tariff.itemId);
      await gate(op, tariff, item?.kind ?? 'unknown', tariffId, tariff.proposalEventId);
      const approval = { by: op.actor.personId, at: op.at.toISOString(), authorityReference: decision.authorityReference!, reason };
      const audit = {
        ...event(op, 'allowed', tariff, tariffId, { itemId: tariff.itemId, amountMinor: tariff.amountMinor, effectiveOn: tariff.effectiveOn,
          authorityReference: redactText(approval.authorityReference), decisionReason: redactText(reason) }),
        approvals: [tariff.proposalEventId],
      };
      const written = await persist(audit, () => store.approve(tariff, approval, audit, item?.kind ?? 'unknown'));
      if (written === 'closed') return closed(op, tariff, item?.kind ?? 'unknown', tariffId, tariff.proposalEventId);
      if (written === 'conflict') return refuse(op, 'tariff_already_approved', 409, tariff, tariffId, tariff.proposalEventId);
      return { id: tariff.id, itemId: tariff.itemId };
    },
  };
}

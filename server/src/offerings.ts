// Darshan/seva publication paths and the single eligibility rule.
// (1) Statewide: a scoped Ministry publisher publishes a versioned statewide definition (common policy metadata). A temple adopts it as
//     its own temple-owned item; that temple's tariffs, schedules and records stay private and independent.
// (2) Local: a temple's Executive Officer drafts and submits an offering; an independent Ministry reviewer with jurisdiction over that
//     temple approves or rejects it for that temple only. This decision is separate from the temple's effective-dated tariff approval.
// Authority rules are illustrative engineering defaults (docs/modules/catalogue.md).
import { randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import { redactText } from './evidence.ts';
import type { EvidenceInput } from './evidence.ts';
import { ministryScope, tenantEvent, ticketingRefusal } from './registry.ts';
import type { RegistryStore, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import type { Resource } from './roles.ts';
import { localDay, yesNo } from './ticketing.ts';
import type { CatalogueItem, OfferingReview, ReviewEntry, Tariff, TicketingStore } from './ticketing.ts';

export type Definition = {
  id: string; stateScope: string; code: string; kind: 'darshan' | 'seva'; name: string; version: number;
  status: 'published' | 'withdrawn'; publishedBy: string; publishedAt: string; reason: string; eventId: string;
};
export type DefinitionVersion = Definition & { definitionId: string };
type Write = 'saved' | 'conflict' | 'closed';
export interface OfferingStore {
  definitions(stateScope: string): Promise<Definition[]>;
  definition(id: string): Promise<Definition | null>;
  versions(id: string): Promise<DefinitionVersion[]>;
  // New definition (code unique per state) or next version (expects `version - 1` stored). 'conflict' otherwise.
  publish(definition: Omit<Definition, 'eventId'>, event: EvidenceInput): Promise<'saved' | 'conflict'>;
  withdraw(id: string, version: number, event: EvidenceInput, at: string, by: string): Promise<'saved' | 'conflict'>;
  // Temple writes: re-check the module gate inside the transaction (same fence as catalogue writes). 'conflict': already adopted.
  adopt(item: CatalogueItem, event: EvidenceInput): Promise<Write>;
  // Moves review status from one of `from` to `to`, appending `entry`. 'conflict': status moved. Submission is fenced; decisions are not.
  // Submission (`fenced`) starts a new submission whose ID is its evidence event ID, stored as `review.submission`. A decision passes
  // `submission`: the write applies only if that exact submission is still the pending one. 'conflict': status or submission moved.
  review(item: CatalogueItem, from: string[], to: OfferingReview['status'], entry: Omit<ReviewEntry, 'eventId'>, event: EvidenceInput, fenced: boolean, submission?: string): Promise<Write>;
  submitted(templeIds: string[]): Promise<CatalogueItem[]>;
  record(event: EvidenceInput): Promise<void>;
}
type Registry = Pick<RegistryStore, 'temple' | 'byCode' | 'list'>;

export type ReviewStatus = OfferingReview['status'] | 'unreviewed' | 'not_required';
// The pending submission's ID. Items submitted before submission binding fall back to their latest submit event (migrated in MongoDB).
export const currentSubmission = (item: CatalogueItem) => item.review?.status === 'submitted'
  ? item.review.submission ?? [...item.review.history].reverse().find(entry => entry.action === 'submit')?.eventId : undefined;
export const reviewOf = (item: CatalogueItem): { status: ReviewStatus; history: ReviewEntry[] } =>
  item.source === 'statewide' ? { status: 'not_required', history: item.review?.history ?? [] } : item.review ?? { status: 'unreviewed', history: [] };

// ---- The single eligibility rule. Every catalogue read or publication surface that shows an offering as offered uses this. ----
export type Eligibility = { eligible: boolean; reasons: string[]; tariff: Tariff | null };
// `on` (IST date) selects the tariff: the latest approved tariff effective on or before that date. Default: today. Slots and holds
// pass the slot's own date (visit-date rule); the catalogue and its public listing use today.
export function offeringEligibility(input: { tenant: string; temple: TempleRecord | null; item: CatalogueItem; tariffs: Tariff[]; definition: Definition | null; now: Date; on?: string }): Eligibility {
  const { tenant, temple, item, tariffs, definition, now } = input;
  const reasons: string[] = [];
  if (!temple || item.institution !== tenant || temple.id !== tenant) reasons.push('tenant_mismatch');
  if (temple?.ticketing.state !== 'active') reasons.push('module_not_active');
  if (!temple || ticketingRefusal(temple, item.kind) === 'service_kind_not_enabled') reasons.push('kind_not_enabled');
  if (item.source === 'statewide') {
    if (!definition || definition.id !== item.definitionId || definition.status !== 'published' || definition.stateScope !== temple?.stateScope || definition.kind !== item.kind) {
      reasons.push('definition_not_applicable');
    }
  } else if (reviewOf(item).status !== 'approved') reasons.push('offering_not_approved');
  const today = input.on ?? localDay(now);
  const tariff = [...tariffs].filter(t => t.itemId === item.id && t.institution === item.institution && t.approval && t.effectiveOn <= today)
    .sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn))[0] ?? null;
  if (!tariff) reasons.push('no_effective_tariff');
  return { eligible: reasons.length === 0, reasons, tariff };
}

const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const codePattern = /^[A-Z0-9][A-Z0-9-]{1,38}[A-Z0-9]$/;
const registryCodePattern = /^TR-[A-Z0-9-]+-\d{6}$/;
const clean = (value: unknown, max: number) => typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
type Operation = { actor: Actor; at: Date; action: string; correlation: string };
type Place = { id?: string; jurisdiction?: string; stateScope?: string };

export function makeOfferings(store: OfferingStore, items: Pick<TicketingStore, 'item' | 'list' | 'revisions'>, registry: Registry,
  access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>, clock = () => new Date()) {
  async function operation(session: string, action: string): Promise<Operation> {
    return { actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() };
  }
  function event(op: Operation, outcome: EvidenceInput['outcome'], place?: Place, record?: string, detail?: EvidenceInput['detail']): EvidenceInput {
    return tenantEvent(op.actor, { action: op.action, outcome, record, correlation: op.correlation, at: op.at, policyVersion,
      detail: { ...(place?.stateScope ? { stateScope: place.stateScope } : {}), ...detail } }, place);
  }
  async function refuse(op: Operation, reason: string, status: number, place?: Place, record?: string, detail?: EvidenceInput['detail']): Promise<never> {
    const base = event(op, 'denied', place, record, { assignmentInstitution: op.actor.assignment?.institution, ...detail });
    await store.record({ ...base, reason });
    throw new AccessError(status, status === 403 ? 'permission_denied' : reason);
  }
  async function permit(op: Operation, permission: string, resource: Resource, place: Place, record?: string) {
    const { assignment, personId } = op.actor;
    const decision = assignment && roleDecision(assignment, permission, resource, personId, op.at);
    if (decision) return decision;
    const reason = !assignment ? 'assignment_required'
      : !grantedPermissions(assignment).includes(permission) ? 'permission_denied'
      : assignment.institution !== resource.institution || (assignment.jurisdiction && assignment.jurisdiction !== resource.jurisdiction) ? 'temple_scope_mismatch'
      : resource.initiatorPersonId === personId ? 'self_approval' : 'permission_denied';
    return refuse(op, reason, 403, place, record);
  }
  async function persist<T>(audit: EvidenceInput, write: () => Promise<T>) {
    try { return await write(); }
    catch (error) { await store.record({ ...audit, outcome: 'failed', reason: 'write_unconfirmed' }).catch(() => undefined); throw error; }
  }
  // Temple-side: the caller's own temple and a temple permission; another temple's item answers like a missing one.
  async function ownItem(op: Operation, permission: string, id: unknown) {
    const itemId = typeof id === 'string' && idPattern.test(id) ? id : undefined;
    const item = itemId ? await items.item(itemId) : null;
    const { assignment, personId } = op.actor;
    if (item && assignment && roleDecision(assignment, permission, { institution: item.institution, jurisdiction: item.jurisdiction }, personId, op.at)) return item;
    const reason = !assignment ? 'assignment_required' : !grantedPermissions(assignment).includes(permission) ? 'permission_denied'
      : item ? 'temple_scope_mismatch' : 'permission_denied';
    return refuse(op, reason, 403, item ? { id: item.institution, jurisdiction: item.jurisdiction } : undefined, item ? itemId : undefined);
  }
  async function closedRefusal(op: Operation, temple: TempleRecord | null, item: CatalogueItem, record: string): Promise<never> {
    const fresh = await registry.temple(item.institution);
    const reason = ticketingRefusal(fresh, item.kind) ?? 'ticketing_disabled';
    return refuse(op, reason, 409, { id: item.institution, jurisdiction: item.jurisdiction }, record, { ticketingState: fresh?.ticketing.state ?? temple?.ticketing.state ?? 'not_registered', kind: item.kind });
  }

  const api = {
    // ---- Statewide definitions (common metadata) ----
    async definitionsFor(session: string) {
      const op = await operation(session, 'catalogue.definition.list');
      const { assignment } = op.actor;
      if (!assignment) return refuse(op, 'assignment_required', 403);
      const stateScope = assignmentWorkspace(assignment.role) === 'ministry' ? assignment.institution : (await registry.temple(assignment.institution))?.stateScope;
      const all = stateScope ? await store.definitions(stateScope) : [];
      const ministry = assignmentWorkspace(assignment.role) === 'ministry';
      return ministry ? all : all.filter(d => d.status === 'published');
    },
    versions: (id: string) => store.versions(id),

    async publish(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'catalogue.definition.publish');
      const { assignment } = op.actor;
      const stateScope = assignment && assignmentWorkspace(assignment.role) === 'ministry' ? assignment.institution : '';
      const place: Place = { stateScope };
      await permit(op, 'catalogue.definition.publish', { institution: stateScope }, place);
      const name = clean(body.name, 120);
      const reason = clean(body.reason, 250);
      const existingId = typeof body.definition === 'string' && idPattern.test(body.definition) ? body.definition : undefined;
      const previous = existingId ? await store.definition(existingId) : null;
      if (existingId && (!previous || previous.stateScope !== stateScope)) return refuse(op, 'definition_not_found', 404, place, existingId);
      const kind = previous ? previous.kind : body.kind;
      const code = previous ? previous.code : clean(body.code, 40).toUpperCase();
      if (!name || !reason || (kind !== 'darshan' && kind !== 'seva') || !codePattern.test(code)) {
        return refuse(op, 'invalid_definition', 400, place, existingId, { validCode: codePattern.test(code) });
      }
      const definition: Omit<Definition, 'eventId'> = {
        id: previous?.id ?? randomUUID(), stateScope, code, kind, name, version: (previous?.version ?? 0) + 1, status: 'published',
        publishedBy: op.actor.personId, publishedAt: op.at.toISOString(), reason,
      };
      const audit = event(op, 'allowed', place, definition.id, { code, kind, version: definition.version, beforeVersion: previous?.version ?? 0,
        beforeStatus: previous?.status ?? 'none', afterStatus: 'published', definitionName: redactText(name), reason: redactText(reason) });
      if (await persist(audit, () => store.publish(definition, audit)) === 'conflict') return refuse(op, existingId ? 'definition_changed' : 'definition_code_taken', 409, place, definition.id);
      return { definition: definition.id, version: definition.version };
    },

    async withdrawDefinition(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'catalogue.definition.withdraw');
      const { assignment } = op.actor;
      const stateScope = assignment && assignmentWorkspace(assignment.role) === 'ministry' ? assignment.institution : '';
      await permit(op, 'catalogue.definition.publish', { institution: stateScope }, { stateScope });
      const id = typeof body.definition === 'string' && idPattern.test(body.definition) ? body.definition : undefined;
      const definition = id ? await store.definition(id) : null;
      const reason = clean(body.reason, 250);
      if (!definition || definition.stateScope !== stateScope) return refuse(op, 'definition_not_found', 404, { stateScope }, id);
      if (!reason || definition.status !== 'published') return refuse(op, 'invalid_definition_withdrawal', 400, { stateScope }, id);
      const audit = event(op, 'allowed', { stateScope }, id, { code: definition.code, version: definition.version, beforeStatus: 'published', afterStatus: 'withdrawn', reason: redactText(reason) });
      if (await persist(audit, () => store.withdraw(definition.id, definition.version, audit, op.at.toISOString(), op.actor.personId)) === 'conflict') {
        return refuse(op, 'definition_changed', 409, { stateScope }, id);
      }
      return { definition: definition.id };
    },

    // ---- Temple side ----
    async adopt(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.item.adopt');
      const { assignment } = op.actor;
      const temple = assignment ? await registry.temple(assignment.institution) : null;
      const place: Place = temple ? { id: temple.id, jurisdiction: temple.jurisdiction } : {};
      await permit(op, 'tariff.propose', { institution: temple?.id ?? '', jurisdiction: temple?.jurisdiction }, place);
      const id = typeof body.definition === 'string' && idPattern.test(body.definition) ? body.definition : undefined;
      const definition = id ? await store.definition(id) : null;
      if (!definition || definition.stateScope !== temple!.stateScope || definition.status !== 'published') return refuse(op, 'definition_not_found', 404, place);
      const refusal = ticketingRefusal(temple, definition.kind);
      if (refusal) return refuse(op, refusal, 409, place, undefined, { ticketingState: temple!.ticketing.state, kind: definition.kind });
      const imageRequired = yesNo(body.imageAttachmentRequired);
      if (imageRequired === null) return refuse(op, 'invalid_setting', 400, place);
      const item: CatalogueItem = {
        id: randomUUID(), institution: temple!.id, jurisdiction: temple!.jurisdiction, kind: definition.kind, name: definition.name,
        source: 'statewide', definitionId: definition.id, definitionVersion: definition.version, createdBy: op.actor.personId, createdAt: op.at.toISOString(),
        imageAttachmentRequired: imageRequired, settingsVersion: 0,
      };
      const audit = event(op, 'allowed', place, item.id, { definitionId: definition.id, definitionCode: definition.code, definitionVersion: definition.version, kind: item.kind, imageAttachmentRequired: imageRequired });
      const result = await persist(audit, () => store.adopt(item, audit));
      if (result === 'closed') return closedRefusal(op, temple, item, item.id);
      if (result === 'conflict') return refuse(op, 'definition_already_adopted', 409, place, undefined, { definitionId: definition.id });
      return item;
    },

    async submit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.offering.submit');
      const item = await ownItem(op, 'catalogue.offering.submit', body.item);
      if (op.actor.assignment?.eoFinal && (item.createdBy === op.actor.personId || !(await items.revisions(item)).some(t => t.approval))) {
        return refuse(op, 'independent_approved_rate_required', 409, {id:item.institution,jurisdiction:item.jurisdiction}, item.id);
      }
      const place: Place = { id: item.institution, jurisdiction: item.jurisdiction };
      const reason = clean(body.reason, 250);
      const status = reviewOf(item).status;
      if (!reason || item.source === 'statewide' || !['draft', 'rejected', 'unreviewed'].includes(status)) {
        return refuse(op, 'invalid_offering_submission', 400, place, item.id, { reviewStatus: status });
      }
      const refusal = ticketingRefusal(await registry.temple(item.institution), item.kind);
      if (refusal) return refuse(op, refusal, 409, place, item.id, { kind: item.kind });
      const audit = event(op, 'allowed', place, item.id, { beforeStatus: status, afterStatus: 'submitted', kind: item.kind, offeringName: redactText(item.name), reason: redactText(reason) });
      const result = await persist(audit, () => store.review(item, ['draft', 'rejected', 'unreviewed'], 'submitted',
        { action: 'submit', by: op.actor.personId, at: op.at.toISOString(), reason }, audit, true));
      if (result === 'closed') return closedRefusal(op, null, item, item.id);
      if (result === 'conflict') return refuse(op, 'offering_review_changed', 409, place, item.id);
      return { item: item.id };
    },

    // ---- Ministry decision on a temple's local offering: approval applies to that temple only. ----
    async decide(session: string, body: Record<string, unknown>) {
      const outcome = body.decision === 'approve' ? 'approved' : body.decision === 'reject' ? 'rejected' : undefined;
      const op = await operation(session, outcome === 'rejected' ? 'ticketing.offering.reject' : 'ticketing.offering.approve');
      const itemId = typeof body.item === 'string' && idPattern.test(body.item) ? body.item : undefined;
      const item = itemId ? await items.item(itemId) : null;
      const temple = item ? await registry.temple(item.institution) : null;
      if (!item || !temple) return refuse(op, 'offering_not_found', 404);
      const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope };
      const review = reviewOf(item);
      // The decision is bound to one exact submission (its evidence event ID), named by the reviewer's form. Authorization, the
      // evidence link and the transactional condition all use that same submission, never "the latest" one.
      const requested = typeof body.submission === 'string' && idPattern.test(body.submission) ? body.submission : undefined;
      const submitted = requested ? review.history.find(entry => entry.action === 'submit' && entry.eventId === requested) : undefined;
      const authority = await permit(op, 'catalogue.offering.review',
        { institution: temple.stateScope, jurisdiction: temple.jurisdiction, initiatorPersonId: submitted?.by ?? 'unknown-submission', amountMinor: 0 }, place, item.id);
      const reason = clean(body.reason, 250);
      if (!outcome || !reason || !requested) return refuse(op, 'invalid_offering_decision', 400, place, item.id);
      const current = currentSubmission(item);
      if (review.status !== 'submitted' || !submitted || current !== requested) {
        return refuse(op, review.status === 'submitted' ? 'offering_submission_changed' : 'offering_not_submitted', 409, place, item.id,
          { reviewStatus: review.status, submission: submitted ? requested : 'unknown', currentSubmission: current ?? 'none' });
      }
      const audit = { ...event(op, 'allowed', place, item.id, { beforeStatus: 'submitted', afterStatus: outcome, kind: item.kind, submission: requested,
        authorityReference: redactText(authority.authorityReference ?? ''), decisionReason: redactText(reason) }), approvals: [requested] };
      const result = await persist(audit, () => store.review(item, ['submitted'], outcome,
        { action: outcome === 'approved' ? 'approve' : 'reject', by: op.actor.personId, at: op.at.toISOString(), reason, authorityReference: authority.authorityReference, submission: requested },
        audit, false, requested));
      if (result !== 'saved') return refuse(op, 'offering_submission_changed', 409, place, item.id, { submission: requested });
      return { item: item.id, templeId: temple.id };
    },

    // Ministry review queue: submitted local offerings for temples in the caller's scope. Names and kinds only; no tariffs.
    async queue(session: string, detailId?: string) {
      const op = await operation(session, 'ticketing.offering.queue');
      const { assignment } = op.actor;
      if (!assignment || !grantedPermissions(assignment).includes('catalogue.offering.review')) return refuse(op, 'permission_denied', 403);
      const scope = ministryScope(assignment) ?? { stateScope: assignment.institution, ...(assignment.jurisdiction ? { jurisdiction: assignment.jurisdiction } : {}) };
      const temples = await registry.list(scope);
      if (detailId) {
        const item = await items.item(detailId);
        const temple = item && temples.find(t => t.id === item.institution);
        if (!item || !temple || !(['submitted', 'approved', 'rejected'].includes(reviewOf(item).status) || item.pendingOnline || item.pendingSankalpa)) return [];
        await store.record(event(op, 'allowed', undefined, item.id, { count: 1 }));
        return [{ item, temple }];
      }
      const submitted = await store.submitted(temples.map(t => t.id));
      await store.record(event(op, 'allowed', undefined, undefined, { count: submitted.length }));
      return submitted.map(item => ({ item, temple: temples.find(t => t.id === item.institution)! }));
    },

    // Eligibility for the caller's own temple (staff preview) and for the public read surface.
    async eligibility(tenant: string, list: CatalogueItem[]) {
      const temple = await registry.temple(tenant);
      const now = clock();
      return Promise.all(list.map(async item => {
        const [tariffs, definition] = await Promise.all([items.revisions(item), item.definitionId ? store.definition(item.definitionId) : Promise.resolve(null)]);
        return { item, ...offeringEligibility({ tenant, temple, item, tariffs, definition, now }) };
      }));
    },
    // Public catalogue of one temple, addressed by its public registry code. Only eligible offerings, and only public fields.
    async publicCatalogue(code: string) {
      if (!registryCodePattern.test(code)) return null;
      const temple = await registry.byCode(code);
      if (!temple) return null;
      const list = await items.list({ institution: temple.id, jurisdiction: temple.jurisdiction });
      const eligible = (await api.eligibility(temple.id, list)).filter(entry => entry.eligible);
      const definitions = new Map((await store.definitions(temple.stateScope)).map(d => [d.id, d]));
      return {
        temple: { registryCode: temple.registryCode, name: temple.name },
        offerings: eligible.map(({ item, tariff }) => ({
          name: item.name, kind: item.kind, amountMinor: tariff!.amountMinor, effectiveOn: tariff!.effectiveOn,
          // M03-02: the public text set by an approved revision.
          ...(item.description ? { description: item.description } : {}), ...(item.durationMinutes ? { durationMinutes: item.durationMinutes } : {}),
          ...(item.source === 'statewide' ? { statewideCode: definitions.get(item.definitionId!)?.code } : {}),
        })),
      };
    },
  };
  return api;
}

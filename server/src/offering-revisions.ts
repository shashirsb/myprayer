// M03-02 (pre-GCP batch 6): revision and re-review of approved local offerings.
//
// Revision: the temple's executive officer (catalogue.offering.submit) proposes a new name, public description or duration for one of the
// temple's approved local offerings, with a reason. The offering stays on sale under its approved text while the revision waits; there is
// one open revision per offering. An independent Ministry catalogue reviewer (catalogue.offering.review with jurisdiction over the temple,
// never the proposer; DS-3) approves or rejects it with a reason. Approval applies the new text to the catalogue item by compare-and-set on
// its settings version (a change made meanwhile is refused as `offering_changed_since_revision`, and the temple files a new revision); the
// slots, holds, bookings and receipts already made keep the text they were made with. Rejection leaves the offering unchanged.
// Re-review: a Ministry catalogue reviewer may call an approved offering back for re-review with a reason and a due date (DS-3 months at
// most). The temple answers with a revision, which may confirm the current text unchanged; approving it closes the request. An overdue
// request is shown to both sides. DS-3 `suspendOverdueReReview` (proposed: off) is displayed but not enforced in this build.
// Statewide offerings are governed by their published definition and cannot be revised here.
import { createHash, randomUUID } from 'node:crypto';
import { devoteeCore } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import type { OfferingReReview, OfferingRevision } from './devotee-store.ts';
import { redactText } from './evidence.ts';
import type { EvidenceInput } from './evidence.ts';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, addDays, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityStore } from './hospitality-store.ts';
import { reviewOf } from './offerings.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import { istDay } from './settlement.ts';
import type { CatalogueItem } from './ticketing.ts';

export type CatalogueWrite = {
  item(id: string): Promise<CatalogueItem | null>;
  list(scope: { institution: string; jurisdiction?: string }): Promise<CatalogueItem[]>;
  settings(item: CatalogueItem, patch: Partial<CatalogueItem>, event: EvidenceInput, kind: string): Promise<'saved' | 'conflict' | 'closed'>;
};
export type RevisionOptions = DevoteeOptions & { catalogue?: CatalogueWrite };
const fingerprint = (v: object) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const SUBMIT = 'catalogue.offering.submit', REVIEW = 'catalogue.offering.review';

export function makeOfferingRevisions(store: HospitalityStore, access: FundAccess, options: RevisionOptions) {
  const dc = devoteeCore(store, access, options);
  const catalogue = () => { if (!options.catalogue) throw new Refusal('catalogue_not_available', 404); return options.catalogue; };
  const textOf = (i: CatalogueItem) => ({ name: i.name, ...(i.description ? { description: i.description } : {}), ...(i.durationMinutes ? { durationMinutes: i.durationMinutes } : {}) });
  // Ministry place of a temple (the reviewer's authority is checked against the state scope and district).
  const ministryPlace = (t: TempleRecord) => ({ id: t.stateScope, jurisdiction: t.jurisdiction });
  const ministryScope = (op: Awaited<ReturnType<typeof dc.operation>>): RegistryScope | null => {
    const a = op.actor.assignment;
    return a && assignmentWorkspace(a.role) === 'ministry' && grantedPermissions(a).includes(REVIEW) ? { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) } : null;
  };
  async function reviewerFor(op: Awaited<ReturnType<typeof dc.operation>>, temple: TempleRecord, initiator: string, record: string) {
    const d = dc.decide(op, REVIEW, ministryPlace(temple), { initiatorPersonId: initiator, amountMinor: 0 });
    if (d) return d;
    if (initiator === op.actor.personId && dc.can(op, REVIEW, ministryPlace(temple), { initiatorPersonId: initiator + ':other', amountMinor: 0 })) {
      return dc.refuse(op, 'self_review_refused', 403, { id: temple.id, jurisdiction: temple.jurisdiction }, record);
    }
    return dc.refuse(op, dc.reasonFor(op, [REVIEW], ministryPlace(temple)), 403, { id: temple.id, jurisdiction: temple.jurisdiction }, record);
  }

  return {
    // ---- Temple: propose a revision (or a confirmation answering a re-review) ----
    async propose(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'ticketing.offering.revision.propose');
      const item = typeof body.item === 'string' && uuidPattern.test(body.item) ? await catalogue().item(body.item) : null;
      const place = item ? { id: item.institution, jurisdiction: item.jurisdiction } : null;
      await dc.require(op, [SUBMIT], place, typeof body.item === 'string' ? body.item.slice(0, 40) : undefined);
      const temple = (await options.registry.temple(item!.institution))!;
      const s = await dc.templeSettings(temple.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const reason = text(body.reason, 5, 250);
      const confirmOnly = body.confirm === true || body.confirm === 'yes' || body.confirm === 'true';
      const name = body.name === undefined || body.name === '' ? item!.name : text(body.name, 3, 80);
      const description = body.description === undefined || body.description === '' ? item!.description : text(body.description, 5, 400);
      const duration = body.durationMinutes === undefined || body.durationMinutes === '' ? item!.durationMinutes ?? null
        : typeof body.durationMinutes === 'number' || (typeof body.durationMinutes === 'string' && /^\d{1,3}$/.test(body.durationMinutes)) ? Number(body.durationMinutes) : NaN;
      const after = { name: name ?? '', ...(description ? { description } : {}), ...(duration ? { durationMinutes: duration } : {}) };
      const before = textOf(item!);
      const unchanged = JSON.stringify(after) === JSON.stringify(before);
      const invalid = !requestKey ? 'request_key_required' : !reason ? 'reason_required' : !name ? 'invalid_name' : description === null ? 'invalid_description'
        : duration !== null && (!Number.isInteger(duration) || duration < 5 || duration > 600) ? 'invalid_duration' : item!.source === 'statewide' ? 'statewide_definition_governs'
        : reviewOf(item!).status !== 'approved' ? 'offering_not_approved' : unchanged && !confirmOnly ? 'revision_unchanged' : !unchanged && confirmOnly ? 'confirmation_changes_text' : null;
      if (invalid) return dc.refuse(op, invalid, invalid === 'offering_not_approved' || invalid === 'statewide_definition_governs' ? 409 : 400, place!, item!.id, { field: invalid });
      const [reReview] = await store.find('offeringReReviews', { itemId: item!.id, open: true }, 1);
      if (confirmOnly && !reReview) return dc.refuse(op, 'no_rereview_open', 409, place!, item!.id);
      const print = fingerprint({ item: item!.id, after, confirmOnly });
      return dc.guarded(op, place!, item!.id, async tx => {
        dc.gate(s);
        const [earlier] = await tx.find('offeringRevisions', { institution: temple.id, requestKey });
        if (earlier) {
          if (earlier.fingerprint !== print) throw new Refusal('request_key_reused', 409);
          return { revision: earlier, replayed: true };
        }
        const at = tx.now().toISOString();
        const seq = await tx.nextNumber(temple.id, 'REV');
        const rev: OfferingRevision = {
          id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, number: `${temple.registryCode}/REV/${String(seq).padStart(6, '0')}`, seq,
          requestKey: requestKey!, fingerprint: print, itemId: item!.id, kind: item!.kind, before, after, confirmOnly, reason: reason!, status: 'submitted', open: true,
          ...(reReview ? { answersReReview: reReview.id } : {}), proposedBy: op.actor.personId, proposedRole: op.actor.assignment!.role, proposedAt: at,
          baseSettingsVersion: item!.settingsVersion ?? 0, version: 1, history: [entry(op.actor.personId, at, 'submitted')], policy: s.policy, ...dc.synthetic(op),
        };
        if (await tx.insert('offeringRevisions', rev) === 'duplicate') throw new Refusal('revision_already_open', 409);
        await tx.append(dc.event(op, 'allowed', place!, rev.id, { number: rev.number, itemId: item!.id, confirmOnly, nameChanged: before.name !== after.name,
          descriptionChanged: (before.description ?? '') !== (after.description ?? ''), durationChanged: (before.durationMinutes ?? 0) !== (after.durationMinutes ?? 0),
          ...(reReview ? { answersReReview: reReview.number } : {}), reason: redactText(reason!) }));
        return { revision: rev, replayed: false };
      });
    },

    // ---- Ministry: decide a revision ----
    async decide(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'ticketing.offering.revision.decide');
      const rev = typeof body.revision === 'string' && uuidPattern.test(body.revision) ? await store.get('offeringRevisions', body.revision) : null;
      const temple = rev ? await options.registry.temple(rev.institution) : null;
      if (!rev || !temple) return dc.refuse(op, 'revision_not_found', 404);
      const s = await dc.templeSettings(temple.id);
      const authority = await reviewerFor(op, temple, s.settings.revisionIndependentReview ? rev.proposedBy : 'independence-not-required', rev.id);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const decision = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null;
      const reason = text(body.reason, 5, 250);
      if (!decision || !reason) return dc.refuse(op, 'invalid_decision', 400, place, rev.id);
      if (rev.status !== 'submitted') return dc.refuse(op, 'revision_already_decided', 409, place, rev.id, { status: rev.status });
      const item = await catalogue().item(rev.itemId);
      if (!item) return dc.refuse(op, 'offering_not_found', 409, place, rev.id);
      const at = op.at.toISOString();
      const decided = { outcome: decision, by: op.actor.personId, role: op.actor.assignment!.role, at, reason, authorityReference: authority.authorityReference ?? '' };
      // Apply first (catalogue store, its own transaction and evidence), then close the revision; a failed close is retried by the same call.
      if (decision === 'approved' && !rev.confirmOnly) {
        if ((item.settingsVersion ?? 0) !== rev.baseSettingsVersion) return dc.refuse(op, 'offering_changed_since_revision', 409, place, rev.id);
        const audit = { ...dc.event(op, 'allowed', place, item.id, { revision: rev.number, nameChanged: rev.before.name !== rev.after.name, authorityReference: redactText(decided.authorityReference) }),
          action: 'ticketing.offering.revise' };
        const written = await catalogue().settings(item, { name: rev.after.name, ...(rev.after.description ? { description: rev.after.description } : {}),
          ...(rev.after.durationMinutes ? { durationMinutes: rev.after.durationMinutes } : {}), revisedBy: op.actor.personId, revisedAt: at, revisionNumber: rev.number }, audit, item.kind);
        if (written === 'conflict') return dc.refuse(op, 'offering_changed_since_revision', 409, place, rev.id);
        if (written === 'closed') return dc.refuse(op, 'ticketing_not_writable', 409, place, rev.id);
      }
      return dc.guarded(op, place, rev.id, async tx => {
        if (!await tx.update('offeringRevisions', rev.id, { version: rev.version, status: 'submitted' }, { status: decision, decision: decided, version: rev.version + 1,
          history: [...rev.history, entry(op.actor.personId, at, decision)] }, ['open'])) throw new Retry();
        if (decision === 'approved' && rev.answersReReview) {
          const rr = await tx.get('offeringReReviews', rev.answersReReview);
          if (rr?.open && !await tx.update('offeringReReviews', rr.id, { version: rr.version }, { status: 'answered', answeredBy: op.actor.personId, answeredAt: at, revisionId: rev.id, version: rr.version + 1 }, ['open'])) throw new Retry();
        }
        await tx.append(dc.event(op, 'allowed', place, rev.id, { number: rev.number, decision, itemId: rev.itemId, confirmOnly: rev.confirmOnly, proposedBy: rev.proposedBy,
          authorityReference: redactText(decided.authorityReference), decisionReason: redactText(reason) }, 'ticketing.offering.revision.' + (decision === 'approved' ? 'approve' : 'reject')));
        return { revision: { ...rev, status: decision, decision: decided }, applied: decision === 'approved' && !rev.confirmOnly };
      });
    },

    // ---- Ministry: call an approved offering back for re-review ----
    async requestReReview(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'ticketing.offering.rereview.request');
      const item = typeof body.item === 'string' && uuidPattern.test(body.item) ? await catalogue().item(body.item) : null;
      const temple = item ? await options.registry.temple(item.institution) : null;
      if (!item || !temple) return dc.refuse(op, 'offering_not_found', 404);
      await reviewerFor(op, temple, 'rereview:' + op.actor.personId, item.id);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const s = await dc.templeSettings(temple.id);
      const reason = text(body.reason, 5, 250);
      const today = istDay(op.at);
      const dueOn = typeof body.dueOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueOn) ? body.dueOn : addDays(today, 30);
      const invalid = !reason ? 'reason_required' : dueOn <= today || dueOn > addDays(today, s.settings.reReviewMonths * 31) ? 'invalid_due_date'
        : item.source === 'statewide' ? 'statewide_definition_governs' : reviewOf(item).status !== 'approved' ? 'offering_not_approved' : null;
      if (invalid) return dc.refuse(op, invalid, 400, place, item.id);
      return dc.guarded(op, place, item.id, async tx => {
        const at = tx.now().toISOString();
        const seq = await tx.nextNumber(temple.stateScope, 'RRV');
        const rr: OfferingReReview = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope,
          number: `${temple.stateScope.toUpperCase()}/RRV/${String(seq).padStart(6, '0')}`, itemId: item.id, itemName: item.name, reason: reason!, dueOn, status: 'open', open: true,
          requestedBy: op.actor.personId, requestedAt: at, version: 1, ...dc.synthetic(op) };
        if (await tx.insert('offeringReReviews', rr) === 'duplicate') throw new Refusal('rereview_already_open', 409);
        await tx.append(dc.event(op, 'allowed', place, rr.id, { number: rr.number, itemId: item.id, dueOn, reason: redactText(reason!) }));
        return { reReview: rr };
      });
    },

    // ---- Views ----
    // Temple: the temple's approved local offerings with open revisions and re-review requests.
    async templeView(session: string) {
      const op = await dc.operation(session, 'ticketing.offering.revision.read');
      const { temple, place } = await dc.ownTemple(op, [SUBMIT, 'tariff.read', 'tariff.approve']);
      const items = (await catalogue().list({ institution: temple.id, jurisdiction: temple.jurisdiction })).filter(i => i.source !== 'statewide');
      const revisions = (await store.find('offeringRevisions', { institution: temple.id }, 500)).sort((a, b) => b.proposedAt.localeCompare(a.proposedAt));
      const reReviews = await store.find('offeringReReviews', { institution: temple.id }, 500);
      const s = await dc.templeSettings(temple.id);
      const today = istDay(op.at);
      await store.record(dc.event(op, 'allowed', place, undefined, { revisions: revisions.length }));
      return { temple: { id: temple.id, name: temple.name }, canPropose: dc.can(op, SUBMIT, place), sources: s.sources, settings: s.settings,
        offerings: items.map(i => ({ id: i.id, name: i.name, kind: i.kind, description: i.description, durationMinutes: i.durationMinutes, review: reviewOf(i).status, revisionNumber: i.revisionNumber,
          openRevision: revisions.find(r => r.itemId === i.id && r.open)?.number, reReview: reReviews.filter(r => r.itemId === i.id && r.open).map(r => ({ number: r.number, dueOn: r.dueOn, overdue: r.dueOn < today, reason: r.reason }))[0] })),
        revisions };
    },
    // Ministry: submitted revisions and open re-review requests of temples in the reviewer's scope.
    async ministryQueue(session: string) {
      const op = await dc.operation(session, 'ticketing.offering.revision.queue');
      const scope = ministryScope(op);
      if (!scope || !options.registry.list) return dc.refuse(op, op.actor.assignment ? 'permission_denied' : 'assignment_required', 403);
      const temples = await options.registry.list(scope);
      const ids = new Set(temples.map(t => t.id));
      const revisions = (await store.find('offeringRevisions', { status: 'submitted' }, 2000)).filter(r => ids.has(r.institution));
      const reReviews = (await store.find('offeringReReviews', { open: true }, 2000)).filter(r => ids.has(r.institution));
      const offerings = [];
      for (const t of temples) for (const i of await catalogue().list({ institution: t.id, jurisdiction: t.jurisdiction })) if (i.source !== 'statewide' && reviewOf(i).status === 'approved') offerings.push({ id: i.id, name: i.name, temple: t.name, templeId: t.id });
      await store.record(dc.event(op, 'allowed', undefined, undefined, { revisions: revisions.length, reReviews: reReviews.length }));
      const today = istDay(op.at);
      return { personId: op.actor.personId, revisions: revisions.map(r => ({ ...r, temple: temples.find(t => t.id === r.institution)?.name ?? r.institution })),
        reReviews: reReviews.map(r => ({ ...r, overdue: r.dueOn < today, temple: temples.find(t => t.id === r.institution)?.name ?? r.institution })), offerings };
    },
  };
}
export type OfferingRevisions = ReturnType<typeof makeOfferingRevisions>;

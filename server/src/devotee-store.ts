// Pre-GCP batch 6: records of the devotee-services features, kept in the hospitality store (src/hospitality-store.ts registers each kind,
// its key field and its unique field sets; src/hospitality-mongo.ts names the collections). Types only.
import type { AppliedPolicy, HistoryEntry } from './hospitality-store.ts';

// ---------------- M03-01 public and assisted ticket booking (src/public-tickets.ts) ----------------
// One online (devotee) or assisted (helpdesk on the devotee's behalf) booking of places in one slot ({registry code}/WEB/000001). The places
// themselves are a hold in the shared slot inventory (src/slots.ts) converted by the payment callback into the counter's own booking and
// receipt (src/bookings.ts). `live` (reserving, awaiting payment or confirmed) counts toward the slot's online share (DS-1).
// The devotee's mobile number is kept only as a keyed digest (recovery) and is erased after `retainUntil`.
export type TicketBooking = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; number: string; seq: number; requestKey: string; fingerprint: string;
  channel: 'online' | 'assisted'; slotId: string; itemId: string; offeringName: string; kind: 'darshan' | 'seva'; slot: { date: string; start: string; end: string };
  quantity: number; paidCount: number; free: { category: string; count: number }[]; group?: { leader: string; size: number }; assistance?: string[];
  unitAmountMinor: number; amountMinor: number; holdId?: string; orderId?: string; receiptId?: string; receiptNumber?: string;
  status: 'reserving' | 'awaiting_payment' | 'confirmed' | 'failed' | 'expired' | 'cancelled'; live?: true; reason?: string;
  contact?: { digest: string; masked: string; consentKey?: string }; contactErasedAt?: string; recovery: { failures: number; lockedUntil?: string };
  createdBy: string; createdAt: string; expiresAt: string; retainUntil: string; counter?: string; waitlistId?: string;
  version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
// One document per slot: every online booking of the slot bumps it inside its transaction, so the online-share check is serialized.
export type TicketQuota = { key: string; institution: string; version: number; updatedAt: string };

// ---------------- M03-02 approved offering revision and re-review (src/offering-revisions.ts) ----------------
// A proposed change to the public text of an approved local offering ({registry code}/REV/000001). The offering stays on sale under its
// approved text while the revision waits; an approved revision is applied to the catalogue item (compare-and-set on its settings version).
// One open revision per offering. `answersReReview` links a revision filed in answer to a Ministry re-review request.
export type OfferingRevision = {
  id: string; institution: string; jurisdiction?: string; stateScope: string; number: string; seq: number; requestKey: string; fingerprint: string;
  itemId: string; kind: 'darshan' | 'seva';
  before: { name: string; description?: string; durationMinutes?: number }; after: { name: string; description?: string; durationMinutes?: number };
  confirmOnly: boolean; reason: string; status: 'submitted' | 'approved' | 'rejected' | 'superseded'; open?: true; answersReReview?: string;
  proposedBy: string; proposedRole: string; proposedAt: string; baseSettingsVersion: number;
  decision?: { outcome: 'approved' | 'rejected'; by: string; role: string; at: string; reason: string; authorityReference: string };
  version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
// A Ministry request that a temple re-confirm an approved offering by a due date ({state}/RRV/000001). Closed by the approval of a revision
// that answers it. One open request per offering.
export type OfferingReReview = {
  id: string; institution: string; jurisdiction?: string; stateScope: string; number: string; itemId: string; itemName: string; reason: string; dueOn: string;
  status: 'open' | 'answered' | 'closed'; open?: true; requestedBy: string; requestedAt: string; answeredBy?: string; answeredAt?: string; revisionId?: string;
  version: number; synthetic?: boolean;
};

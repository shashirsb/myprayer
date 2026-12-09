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

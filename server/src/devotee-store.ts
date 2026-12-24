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
  // Sankalpa details given at booking (src/sankalpa.ts); erased with the contact when the retention period ends.
  sankalpa?: import('./sankalpa.ts').SankalpaEntry;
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

// ---------------- M03-03 emergency closure (src/ticket-closures.ts) ----------------
// A temple's emergency closure of ticketing ({registry code}/CLO/000001) for whole days `from`..`to` (IST), for every offering or the listed
// ones. Proposed by the executive officer, confirmed by a second person (DS-4). Confirmation closes the open future slots of the period,
// releases their active holds, cancels unpaid online bookings and asks the refund workflow for a full refund of each paid booking; `applied`
// records what was done so a re-run (or the sweep) completes the work exactly once. Reopening needs the same two people and reopens only the
// slots this closure closed that have not started.
export type TicketClosure = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; number: string; seq: number; requestKey: string; fingerprint: string;
  from: string; to: string; items: string[]; cause: string; reason: string; publicMessage: string;
  status: 'proposed' | 'confirmed' | 'withdrawn' | 'reopening' | 'reopened'; open?: true;
  proposedBy: string; proposedAt: string; confirmedBy?: string; confirmedRole?: string; confirmedAt?: string; reopenProposedBy?: string; reopenReason?: string; reopenedBy?: string; reopenedAt?: string;
  applied: { complete: boolean; slots: string[]; holdsReleased: number; bookingsCancelled: number; refunds: { orderId: string; refundId?: string; error?: string }[]; reopenedSlots?: string[] };
  version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};

// ---------------- M03-04 waitlist and queue tokens (src/ticket-waitlist.ts, src/queue-tokens.ts) ----------------
// A devotee waiting for places in a full slot ({registry code}/WL/000001). When places return the first waiting entry (assisted entries
// first while DS-5 assistedPriority is on, otherwise in joining order) is offered them for DS-5 offerMinutes; the offered places are kept out
// of the online share until the offer is taken (a booking with `waitlistId`) or lapses (the next entry is offered). The mobile number is kept
// only as a keyed digest, erased after `retainUntil` like a booking's.
export type TicketWaitlist = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; number: string; seq: number; requestKey: string; fingerprint: string;
  slotId: string; itemId: string; offeringName: string; slot: { date: string; start: string; end: string }; quantity: number;
  contactDigest?: string; contactMasked?: string; contactErasedAt?: string; assisted: boolean; assistance?: string[];
  status: 'waiting' | 'offered' | 'booked' | 'lapsed' | 'left' | 'closed'; open?: true; offer?: { at: string; expiresAt: string }; bookingId?: string;
  createdBy: string; createdAt: string; retainUntil: string; version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
// A counter queue token ({lane letter}-{001}) for one IST day and one service area (ticket counter, amenity desks). Called in order, the
// assisted lane first while the area's priority rule is on (DS-5 for tickets, DS-12 for amenities); the public display shows the recent calls
// by token number only.
export type QueueToken = {
  id: string; institution: string; jurisdiction?: string; area: 'tickets' | 'amenities'; day: string; lane: 'general' | 'assisted'; seq: number; number: string; requestKey: string;
  status: 'waiting' | 'called' | 'served' | 'no_show' | 'cancelled'; open?: true; desk?: string; assistance?: string[];
  issuedBy: string; issuedAt: string; calledBy?: string; calledAt?: string; closedBy?: string; closedAt?: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};

// ---------------- M04-01 receipt templates (src/receipt-templates.ts) ----------------
// One version of the header and footer lines printed on one kind of slip at a temple ({registry code}/TPL/{kind}/v{n}). Drafted, previewed
// with synthetic data, approved by a different person (DS-6). The latest approved version of a kind applies to every later print of that
// kind and is named on the print; approving a version supersedes the earlier approved one. One draft or submitted version per kind.
export type ReceiptTemplate = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; kind: 'ticket' | 'donation' | 'room' | 'coupon'; version: number; label: string; requestKey: string;
  language: string; header: string[]; footer: string[]; reason: string; status: 'submitted' | 'approved' | 'rejected' | 'superseded' | 'withdrawn'; open?: true; current?: true;
  draftedBy: string; draftedAt: string; previewedBy?: string[]; decision?: { outcome: 'approved' | 'rejected'; by: string; at: string; reason: string };
  rev: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};

// ---------------- M05-01 online giving, pledges, endowments, sponsorship (src/online-giving.ts) ----------------
// One payment request for a gift ({registry code}/GIV/000001): e-hundi or designated giving, a pledge instalment, an endowment corpus or a
// sponsorship. A captured synthetic payment issues the fund-collection donation receipt (src/funds.ts issueSystemDonation). The donor name
// is held only until the receipt is issued (then it lives in the fund's donor details); the mobile number only as a keyed digest.
export type GivingIntent = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; number: string; seq: number; requestKey: string; fingerprint: string;
  purpose: 'ehundi' | 'pledge' | 'endowment' | 'sponsorship'; fund: string; amountMinor: number; donorKind: 'named' | 'anonymous'; donorName?: string; donorMasked: string;
  contactDigest?: string; status: 'awaiting_payment' | 'paid' | 'failed' | 'expired'; live?: true; expiresAt: string; paidAt?: string; receiptId?: string; receiptNumber?: string; error?: string;
  pledgeId?: string; instalment?: number; endowmentId?: string; sponsorshipId?: string; createdBy: string; createdAt: string; version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
// A promise to give `totalMinor` in `instalments` monthly parts ({registry code}/PLG/000001); each paid part has its own receipt.
export type GivingPledge = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string; fund: string; totalMinor: number; donorMasked: string; donorKind: 'named' | 'anonymous';
  contactDigest?: string; schedule: { n: number; amountMinor: number; dueOn: string; status: 'due' | 'paid'; receiptNumber?: string; intentId?: string }[];
  status: 'active' | 'completed' | 'cancelled'; createdBy: string; createdAt: string; version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
// An endowment ({registry code}/END/000001): a corpus at or above DS-7 endowmentMinRupees given to a fund with an obligation the temple
// performs from it (yearly on a date, or monthly on a day). Recorded by the executive officer, accepted by a second person, funded by a
// payment, then each performance of the obligation is recorded.
export type Endowment = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string; fund: string; corpusMinor: number; donorMasked: string;
  donorName?: string; obligation: { text: string; every: 'year' | 'month'; month?: number; day: number }; status: 'proposed' | 'accepted' | 'rejected' | 'funded';
  proposedBy: string; proposedAt: string; decidedBy?: string; decidedAt?: string; decisionReason?: string; intentId?: string; receiptNumber?: string;
  performances: { on: string; by: string; note: string; at: string }[]; version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
// A sponsorship of one DS-7 kind for one date ({registry code}/SPN/000001). One live sponsorship per kind and date; confirmed on payment.
export type Sponsorship = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string; kind: string; on: string; fund: string; amountMinor: number;
  donorMasked: string; contactDigest?: string; status: 'awaiting_payment' | 'confirmed' | 'lapsed'; live?: true; intentId: string; receiptNumber?: string;
  createdBy: string; createdAt: string; version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};

// ---------------- M05-03 donation receipt printing (src/donation-print.ts) ----------------
// One print of a fund-collection donation receipt at a counter printer ({receipt number}#copy). Copy 1 is the original; a later copy prints
// a DUPLICATE banner and needs a reason. An attempt whose outcome is unknown is never retried automatically (a duplicate is printed instead).
export type DonationPrint = {
  id: string; institution: string; jurisdiction?: string; receiptId: string; receiptNumber: string; copy: number; requestKey: string; reason?: string;
  counterId: string; printerId: string; status: 'sending' | 'printed' | 'failed_no_paper' | 'uncertain'; layoutVersion?: string; bytes?: number; sha256?: string;
  attempts: { n: number; outcome: string; at: string; error?: string }[]; createdBy: string; createdAt: string; updatedAt: string; version: number; synthetic?: boolean;
};

// ---------------- M06-01 public room and meal booking (src/public-stays.ts) ----------------
// Marks a room booking or prasada coupon a devotee made on the public page (the booking or coupon itself is the module's own record), with
// the devotee's SMS consent key when given; `notified` once the confirmation notice was queued (one per booking, dedupe by key).
export type PublicStay = { id: string; institution: string; jurisdiction?: string; kind: 'booking' | 'coupon'; targetId: string; number: string; phoneKey: string; consentKey?: string; notified?: string;
  lateArrival?: { by: string; at: string }; createdAt: string; synthetic?: boolean };

// M06-02: a guest identity document picture, sealed (AES-256-GCM, guest-ID key) in private object storage; metadata only here.
export type GuestDocument = { id: string; institution: string; jurisdiction?: string; bookingId: string; bookingNumber: string; docType: string; objectKey: string; storedBytes: number;
  width: number; height: number; imageDigest: string; seal: { iv: string; tag: string; keyId: string }; capturedBy: string; capturedAt: string; retainUntil: string; ruleVersion: string;
  status: 'held' | 'purged'; views: number; grant?: { digest: string; by: string; until: string }; purgedAt?: string; version: number; synthetic?: boolean };

// M06-03: caution deposit and linen for one room booking (DS-10). Amounts in paise.
export type RoomDeposit = { id: string; institution: string; jurisdiction?: string; bookingId: string; bookingNumber: string; requestKey: string; amountMinor: number; mode: 'cash' | 'upi';
  reference?: string; collectedBy: string; collectedAt: string; linenIssued: number; status: 'held' | 'deduction_pending' | 'refunded' | 'settled';
  checkout?: { by: string; at: string; linenReturned: number; linenLostMinor: number; damageMinor: number; note?: string };
  decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; note: string }; refundMinor?: number; retainedMinor?: number; settledAt?: string;
  version: number; policy: { version: string; source: string }; synthetic?: boolean };
// M06-03: prepared portions sent from the kitchen to a distribution point, acknowledged by a different person (DS-11).
export type MealDispatch = { id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; slotId: string; offeringName: string; date: string;
  point: string; portions: number; dispatchedBy: string; dispatchedAt: string; status: 'sent' | 'received' | 'discrepancy';
  ack?: { by: string; at: string; received: number; note?: string }; version: number; synthetic?: boolean };

// M14-01: an amenity appointment or vehicle-service booking made on the public page (the devotee's own view needs its id and mobile number).
export type PublicAmenityBooking = { id: string; institution: string; jurisdiction?: string; kind: 'tonsure' | 'vehicle'; targetId: string; number: string; phoneKey: string; consentKey?: string;
  notified?: string; createdAt: string; synthetic?: boolean };

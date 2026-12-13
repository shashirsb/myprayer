// Records of Institutional Extensions (Module 19). Kept apart from src/hospitality-store.ts, which registers these kinds in the shared store
// contract (same transactions, version fences and unique sets as every other module). Every record belongs to one temple (`institution`).
import type { AppliedPolicy, HistoryEntry } from './hospitality-store.ts';

export type InstBase = { id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; version: number;
  history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean };
export type Decision = { by: string; at: string; outcome: 'approved' | 'rejected'; note: string; authorityReference?: string };

// ---- Kalyana mantapa (IN-1, IN-2) ----
export type InstHall = InstBase & { code: string; name: string; capacity: number; tariffMinor: number; status: 'proposed' | 'active' | 'rejected' | 'retired'; proposedBy: string; proposedAt: string;
  decision?: Decision; pendingTariff?: { amountMinor: number; reason: string; proposedBy: string; proposedAt: string }; tariffHistory: { amountMinor: number; from: string; by: string; authorityReference?: string }[] };
// One document per hall and IST day: the bookings that day. Every booking, reschedule and cancellation changes its version, so two bookings racing
// for the same hall and time are serialized and only one succeeds.
export type InstHallDay = { key: string; institution: string; hallId: string; day: string; version: number; entries: { programmeId: string; start: string; end: string }[] };
export type InstPayment = { id: string; number: string; kind: 'advance' | 'balance' | 'refund'; amountMinor: number; mode: string; reference?: string; by: string; at: string };
export type InstProgramme = InstBase & { kind: string; hallId: string; hallCode: string; hallName: string; day: string; start: string; end: string; title: string;
  organiser: { name: string; phone: string }; expectedGuests: number; status: 'requested' | 'confirmed' | 'completed' | 'cancelled'; tariffMinor: number; advanceDueMinor: number;
  receivedMinor: number; refundDueMinor: number; refundedMinor: number; payments: InstPayment[]; requestedBy: string; requestedAt: string;
  cancelled?: { by: string; at: string; reason: string; refundDueMinor: number }; completed?: { by: string; at: string; note: string }; erasedAt?: string;
  // IN-15 (pre-GCP batch 10): the organiser's SMS consent, when given at booking (src/devotee-notices.ts key).
  consentKey?: string };

// ---- Publications and permitted media (IN-3) ----
export type InstPublication = InstBase & { kind: string; title: string; language: string; author: string; summary: string; isbn?: string;
  media?: { name: string; mime: string; sizeBytes: number; sha256: string;
    // IN-16 (pre-GCP batch 10): the stored file in private object storage, when uploaded (bytes match name/type/size/checksum above).
    stored?: { key: string; at: string; by: string }; erasedAt?: string };
  rights?: { holder: string; basis: string; grantedOn: string; expiresOn: string; evidenceRef: string; recordedBy: string; recordedAt: string };
  status: 'draft' | 'cleared' | 'withdrawn'; createdBy: string; createdAt: string };

// ---- Religious education (IN-4) ----
export type InstCourse = InstBase & { code: string; title: string; language: string; level: string; teacherName: string; teacherPersonId?: string; schedule: { weekday: number; start: string; end: string }[];
  startDay: string; endDay: string; capacity: number; minAge: number; status: 'draft' | 'open' | 'closed' | 'cancelled'; createdBy: string; createdAt: string };
export type InstEnrolment = InstBase & { courseId: string; courseNumber: string; courseCode: string; student: { name: string; dob: string; guardianName?: string; guardianPhone?: string }; studentKey: string;
  status: 'enrolled' | 'withdrawn' | 'completed'; enrolledBy: string; enrolledAt: string; withdrawn?: { by: string; at: string; reason: string };
  certificate?: { number: string; status: 'proposed' | 'issued' | 'rejected'; attendancePercent: number; proposedBy: string; proposedAt: string; decidedBy?: string; decidedAt?: string; note?: string; authorityReference?: string };
  live?: true; erasedAt?: string; consentKey?: string };
export type InstSession = { key: string; id: string; institution: string; jurisdiction?: string; courseId: string; day: string; marks: Record<string, 'present' | 'absent'>; recordedBy: string; recordedAt: string; version: number;
  corrections: { by: string; at: string; reason: string }[]; synthetic?: boolean };

// ---- Goshala (IN-5, IN-6) ----
export type InstAnimalEvent = { id: string; type: 'arrival' | 'birth' | 'move' | 'transfer-out' | 'death'; day: string; at: string; by: string; reason?: string; shed?: string; to?: string;
  status: 'recorded' | 'confirmed' | 'rejected'; confirmedBy?: string; confirmedAt?: string; note?: string };
export type InstAnimal = InstBase & { tag: string; species: string; sex: 'female' | 'male'; name?: string; source: string; arrivedOn: string; shed: string; vetRef?: string;
  status: 'active' | 'transferred' | 'deceased'; events: InstAnimalEvent[]; registeredBy: string; registeredAt: string };
export type InstFeed = { key: string; id: string; institution: string; jurisdiction?: string; shed: string; day: string; item: string; quantityKg: number; recordedBy: string; recordedAt: string; synthetic?: boolean };
export type InstProduce = { key: string; id: string; institution: string; jurisdiction?: string; shed: string; day: string; kind: string; quantity: number; unit: string; recordedBy: string; recordedAt: string; synthetic?: boolean };
export type InstSponsorship = InstBase & { sponsor: { name: string; phone: string }; animalId?: string; animalTag?: string; amountMinor: number; mode: string; reference?: string; months: number;
  from: string; to: string; recordedBy: string; recordedAt: string; erasedAt?: string };

// ---- Scholarships (IN-7 … IN-9) ----
export type InstScheme = InstBase & { code: string; name: string; description: string; classes: string[]; budgetMinor: number; maxAwardMinor: number; incomeCeilingMinor: number; windowFrom: string; windowTo: string;
  status: 'proposed' | 'approved' | 'rejected' | 'closed'; proposedBy: string; proposedAt: string; decision?: Decision; committedMinor: number; disbursedMinor: number; closed?: { by: string; at: string; reason: string } };
export type InstDisbursement = { id: string; number: string; amountMinor: number; mode: string; payee: string; reference: string; by: string; at: string; simulated: true };
export type InstApplication = InstBase & { schemeId: string; schemeCode: string; schemeNumber: string; applicant: { name: string; dob: string; guardianName?: string; guardianPhone?: string }; applicantKey: string;
  school: string; className: string; incomeMinor: number; docs: { type: string; ref: string }[]; year: string;
  verificationSkipped?: string; status: 'received' | 'awaiting_approval' | 'verified' | 'rejected' | 'awarded' | 'declined'; recordedBy: string; recordedAt: string;
  verification?: { by: string; at: string; outcome: 'verified' | 'rejected'; note: string };
  award?: { amountMinor: number; payee: string; by: string; at: string; authorityReference?: string; note: string };
  disbursedMinor: number; disbursements: InstDisbursement[]; erasedAt?: string; consentKey?: string };

// ---- Affiliated hospitals and charities (IN-10, IN-11) ----
export type InstAffiliate = InstBase & { code: string; name: string; kind: string; operatedBy: string; registrationRef?: string; linkUrl: string; services: string[]; summary: { kn?: string; en?: string };
  contactPhone?: string; status: 'draft' | 'active' | 'withdrawn'; lastReviewedOn?: string; reviewDue?: string; reviewedBy?: string;
  linkCheck?: { at: string; by: string; result: 'ok' | 'failed'; note: string }; createdBy: string; createdAt: string };

// ---- Public cards (IN-12): the only content the public page ever shows ----
export type InstCard = { id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; capability: string; sourceKind: 'programme' | 'publication' | 'course' | 'scheme' | 'affiliate';
  sourceId: string; sourceNumber: string; revision: number; texts: { kn?: { title: string; summary: string }; en?: { title: string; summary: string } }; link?: string; day?: string;
  status: 'draft' | 'published' | 'superseded' | 'withdrawn'; draftOpen?: true; current?: true; authoredBy: string; authoredAt: string; sourceVersion: number; sourceStamp: string;
  publishedBy?: string; publishedAt?: string; withdrawn?: { by: string; at: string; reason: string; automatic: boolean }; synthetic?: boolean };

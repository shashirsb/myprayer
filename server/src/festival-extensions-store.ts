// Records of the Festival Control extensions (pre-GCP batch 9: M13-01 … M13-03). Kept apart from src/hospitality-store.ts, which only lists
// the kinds, key fields and unique sets.
import type { HistoryEntry } from './hospitality-store.ts';

type Base = { id: string; institution: string; jurisdiction?: string; festivalId: string; synthetic?: boolean };
type Decision = { by: string; role: string; at: string; outcome: 'approved' | 'rejected'; note: string };

// M13-01 devotee notices: one broadcast of one published notice revision to consenting devotees (unique per notice).
export type FestivalBroadcast = Base & { number: string; seq: number; requestKey: string; noticeId: string; noticeNumber: string; topic: string; revision: number; day: string;
  queued: number; suppressed: number; duplicates: number; by: string; role: string; at: string };

// M13-01 simulated public address.
export type FestivalAnnouncementPlay = { zone: string; attempts: number; status: 'pending' | 'played' | 'failed'; ref?: string; lastError?: string; playedAt?: string; nextAttemptAt?: string };
export type FestivalAnnouncement = Base & {
  number: string; seq: number; requestKey: string; fingerprint: string; zones: string[]; priority: 'emergency' | 'routine'; texts: Record<string, string>; repeats: number; reason: string;
  queueActionId?: string; status: 'awaiting-approval' | 'queued' | 'played' | 'partial' | 'failed' | 'rejected'; plays: FestivalAnnouncementPlay[];
  draftedBy: string; draftedRole: string; draftedAt: string; approval?: Decision; version: number; history: HistoryEntry[];
};

// M13-01 counter sales: price list revisions, sales (with voids) and session closes; the journal is `festivalJournal`.
export type FestivalPriceItem = { code: string; name: string; counterKind: string; priceMinor: number };
export type FestivalPriceList = Base & {
  number: string; seq: number; requestKey: string; revision: number; items: FestivalPriceItem[]; status: 'draft' | 'approved' | 'rejected' | 'superseded';
  openKey?: string; currentKey?: string; draftedBy: string; draftedAt: string; decision?: Decision; supersededBy?: string; version: number; history: HistoryEntry[];
};
export type FestivalSaleLine = { code: string; name: string; quantity: number; priceMinor: number; amountMinor: number };
export type FestivalSale = Base & {
  number: string; seq: number; requestKey: string; fingerprint: string; counter: string; counterKind: string; sessionKey: string; day: string; priceListId: string; priceRevision: number;
  lines: FestivalSaleLine[]; totalMinor: number; mode: 'cash' | 'upi' | 'upi-sim'; paymentRef?: string; by: string; role: string; at: string; status: 'completed' | 'void-requested' | 'voided';
  void?: { requestedBy: string; requestedAt: string; reason: string; approvedBy?: string; approvedAt?: string; rejectedBy?: string; rejectedAt?: string }; version: number; history: HistoryEntry[];
};
export type FestivalCounterClose = Base & {
  number: string; seq: number; requestKey: string; counter: string; sessionKey: string; day: string; expected: { cashMinor: number; upiMinor: number; sales: number; voids: number };
  declaredCashMinor: number; varianceMinor: number; status: 'balanced' | 'variance-pending' | 'variance-accepted'; declaredBy: string; declaredAt: string;
  acceptance?: { by: string; at: string; note: string }; version: number; history: HistoryEntry[];
};

// M13-01 synthetic attendance feeds (gate counters).
export type FestivalFeed = Base & {
  code: string; zone: string; tokenHash: string; status: 'active' | 'revoked'; lastSeq: number; entries: number; exits: number; occupancy: number; readings: number; gaps: number; refused: number;
  lastReadingAt?: string; registeredBy: string; registeredAt: string; revoked?: { by: string; at: string; reason: string }; version: number; history: HistoryEntry[];
};
export type FestivalFeedReading = { key: string; institution: string; jurisdiction?: string; festivalId: string; feedId: string; zone: string; seq: number; at: string; entries: number; exits: number;
  occupancy: number; receivedAt: string; countId: string; gapBefore?: number; synthetic?: boolean };

// M13-02 calendar-version impact review.
export type CalendarSourceRef = { sourceId: string; sourceNumber: string; kind: string; edition: string; checksum: string };
export type CalendarFinding = { kind: 'moved' | 'removed' | 'unchanged' | 'occurrence-moved' | 'occurrence-cancelled'; ref: string; fromDay?: string; toDays?: string[]; note: string };
export type FestivalCalendarReview = Base & {
  festivalNumber: string; number: string; seq: number; detectionKey: string; openKey?: string; from: CalendarSourceRef | null; to: CalendarSourceRef | null; findings: CalendarFinding[];
  suggestedShiftDays?: number; status: 'open' | 'awaiting-confirmation' | 'resolved'; resolution?: { action: 'keep' | 'realign'; by: string; role: string; at: string; reason: string; shiftDays?: number };
  confirmation?: Decision; detectedBy: string; detectedAt: string; version: number; history: HistoryEntry[];
};

// M13-03 demand forecast.
export type FestivalForecastRow = { day: string; zone: string; zoneKind: string; capacity: number; expectedPeak: number; percent: number; level: 'green' | 'amber' | 'red'; basis: 'history' | 'default';
  samples: number; recommendedPerHour: number | null; recommendedMarshals: number };
export type FestivalForecast = Base & {
  number: string; seq: number; requestKey: string; revision: number; method: string; inputsChecksum: string; history: { festivalId: string; number: string; code: string }[];
  rows: FestivalForecastRow[]; expectedPeakTotal: number; currentKey?: string; preparedBy: string; preparedRole: string; preparedAt: string; note?: string;
};

// M13-03 simulated referrals to outside agencies.
export type FestivalReferral = Base & {
  number: string; seq: number; requestKey: string; fingerprint: string; incidentId: string; incidentNumber: string; category: string; zone?: string; agency: string; ageBand: string; summary: string;
  status: 'sending' | 'sent' | 'failed' | 'acknowledged' | 'closed'; attempts: number; nextAttemptAt?: string; lastError?: string; ref?: string; sentAt?: string; ackDueAt?: string;
  ack?: { at: string; ref: string; via: 'agency' | 'manual'; by?: string }; escalation?: { level: number; at: string }; outcome?: { code: string; note: string; by: string; at: string };
  referredBy: string; referredRole: string; referredAt: string; version: number; history: HistoryEntry[];
};

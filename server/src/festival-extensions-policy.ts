// Festival Control extensions (pre-GCP batch 9: M13-01, M13-02, M13-03) as configurable, versioned policy: family FV on the Ministry pilot-rule
// path (src/pilot-rules.ts through src/extra-rule-families.ts). Every value below is a PROPOSED engineering default with its rationale and the
// approver the department must name. None is approved: no departmental order for these festival operations is on record. Local development may
// record labelled synthetic fixture approvals; in production the gated actions are refused (`festival_extension_rules_pending`) until each FV
// rule has a departmental approved version for the temple's district, on top of the FE-1 … FE-13 gate of Module 13.
import { ruleFamily } from './rule-family.ts';
import type { FamilyRule } from './rule-family.ts';

export const paLanguageLabels: [string, string][] = [['kn', 'Kannada'], ['en', 'English']];
export const saleCounterKindLabels: [string, string][] = [['ticket', 'Darshan and seva tickets'], ['prasada', 'Prasada'], ['donation', 'Donations']];
export const paymentModeLabels: [string, string][] = [['cash', 'Cash'], ['upi', "UPI (temple's own UPI QR)"], ['upi-sim', 'UPI (simulated; no live payment rail)']];
export const agencyLabels: [string, string][] = [['ambulance', 'Ambulance and hospital'], ['police', 'Police'], ['fire', 'Fire and emergency services'],
  ['child-welfare', 'Child welfare and missing persons desk'], ['district-control', 'District control room']];
export const referralCategoryLabels: [string, string][] = [['medical', 'Medical'], ['lost-person', 'Lost or found person'], ['crowd-pressure', 'Crowd pressure or crush risk'],
  ['fire', 'Fire or smoke'], ['security', 'Security'], ['structure', 'Structure, barricade or electrical']];
export const referralOutcomeLabels: [string, string][] = [['treated-on-site', 'Treated on site by the agency'], ['taken-to-hospital', 'Taken to hospital'],
  ['handed-over', 'Person handed over to family or guardian'], ['agency-took-charge', 'Agency took charge'], ['declined', 'Agency declined or not needed']];
export const ageBandLabels: [string, string][] = [['child', 'Child (under 12)'], ['teen', '12 to 17'], ['adult', 'Adult'], ['senior', 'Senior (60 and over)'], ['unknown', 'Not known']];

export type FestivalExtensionSettings = {
  devoteeBroadcasts: boolean; maxBroadcastsPerDay: number; broadcastIndependent: boolean;                                                       // FV-1
  paLanguages: string[]; paRoutineApproval: boolean; paMaxRepeats: number; paMaxAttempts: number; paRetrySeconds: number;                       // FV-2
  saleCounterKinds: string[]; paymentModes: string[]; maxPriceMinor: number; maxQuantity: number; voidIndependent: boolean; voidWindowMinutes: number; varianceToleranceMinor: number; // FV-3
  feedMaxLagMinutes: number; feedFutureSkewMinutes: number; feedMaxBatch: number; feedStaleMinutes: number;                                     // FV-4
  calendarReviewBlocksLive: boolean; keepNeedsConfirmation: boolean; maxRealignDays: number;                                                    // FV-5
  growthPercent: number; defaultLoadPercent: number; peoplePerMarshal: number; historyFestivals: number; forecastRequiredForLive: boolean;      // FV-6
  referralAgencies: string[]; referralCategories: string[]; referralAckMinutes: number; referralMaxAttempts: number;                           // FV-7
};
export const festivalExtensionDefaults: FestivalExtensionSettings = {
  devoteeBroadcasts: true, maxBroadcastsPerDay: 6, broadcastIndependent: true,
  paLanguages: ['kn', 'en'], paRoutineApproval: true, paMaxRepeats: 3, paMaxAttempts: 3, paRetrySeconds: 60,
  saleCounterKinds: saleCounterKindLabels.map(([k]) => k), paymentModes: ['cash', 'upi', 'upi-sim'], maxPriceMinor: 100_000, maxQuantity: 50, voidIndependent: true, voidWindowMinutes: 30, varianceToleranceMinor: 0,
  feedMaxLagMinutes: 30, feedFutureSkewMinutes: 2, feedMaxBatch: 200, feedStaleMinutes: 10,
  calendarReviewBlocksLive: true, keepNeedsConfirmation: true, maxRealignDays: 7,
  growthPercent: 10, defaultLoadPercent: 60, peoplePerMarshal: 150, historyFestivals: 3, forecastRequiredForLive: false,
  referralAgencies: agencyLabels.map(([k]) => k), referralCategories: referralCategoryLabels.map(([k]) => k), referralAckMinutes: 15, referralMaxAttempts: 3,
};
const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const district = commissioner + ', with the district administration and police for crowd and emergency matters';
export const festivalExtensionRules: FamilyRule<FestivalExtensionSettings>[] = [
  { id: 'FV-1', title: 'Festival notices to devotees',
    rule: 'A published festival notice may be sent by SMS to devotees who consented at a temple counter to festival updates for that temple (purpose "festival-updates"). Each notice revision is sent at most once per devotee, through the shared notification store and delivery adapter, with a personal unsubscribe link; a withdrawn consent stops pending messages. A bounded number of broadcasts per festival day; the person who sends differs from the notice\'s drafter where required.',
    rationale: 'Devotees act on timely notices, but only people who asked for them should be texted; one message per revision avoids flooding.', approver: commissioner,
    parameters: { devoteeBroadcasts: { label: 'Send notices to consenting devotees', type: 'bool' }, maxBroadcastsPerDay: { label: 'Broadcasts per festival day', type: 'int', min: 1, max: 50 },
      broadcastIndependent: { label: 'Sender differs from the notice drafter', type: 'bool' } } },
  { id: 'FV-2', title: 'Public address announcements',
    rule: 'The control room writes an announcement for one or more zones in the required languages. An emergency announcement plays at once; a routine one plays only after a different person of the control room or the executive officer approves it, where required. Each zone\'s speakers are driven through the public-address adapter (development: a simulator; no live system is connected); a failed zone is retried with backoff up to a limit and then shown as failed.',
    rationale: 'Announcements reach people a notice board cannot; a second person on routine messages and a play log per zone keep them accurate and accountable.', approver: district,
    parameters: { paLanguages: { label: 'Languages every announcement needs', type: 'list', options: paLanguageLabels, minItems: 1 }, paRoutineApproval: { label: 'Routine announcements need a second person', type: 'bool' },
      paMaxRepeats: { label: 'Repeats per announcement', type: 'int', min: 1, max: 10 }, paMaxAttempts: { label: 'Attempts per zone', type: 'int', min: 1, max: 10 },
      paRetrySeconds: { label: 'Retry after (seconds)', type: 'int', min: 5, max: 900 } } },
  { id: 'FV-3', title: 'Temporary counter sales',
    rule: 'Temporary counters of the allowed kinds sell only items of the festival\'s current approved price list (drafted by the executive officer, approved by a different person). A sale needs an open counter session and a cashier on shift at that counter (or the control room); each sale has a receipt number and posts a balanced entry to the festival journal. A void within the void window needs a different person of the control room. At closing, the cashier declares the cash; a difference above the tolerance needs the control room to accept it with a note, and is posted as cash over or short.',
    rationale: 'Festival counters handle cash at volume; approved prices, receipts, independent voids and a reconciled close are the minimum controls.', approver: commissioner + ' with the temple\'s accounts officer',
    parameters: { saleCounterKinds: { label: 'Counter kinds that sell', type: 'list', options: saleCounterKindLabels, minItems: 1 }, paymentModes: { label: 'Payment modes', type: 'list', options: paymentModeLabels, minItems: 1 },
      maxPriceMinor: { label: 'Highest item price (paise)', type: 'int', min: 100, max: 10_000_000 }, maxQuantity: { label: 'Most of one item per sale', type: 'int', min: 1, max: 1000 },
      voidIndependent: { label: 'A different person approves a void', type: 'bool' }, voidWindowMinutes: { label: 'Void within (minutes of the sale)', type: 'int', min: 1, max: 1440 },
      varianceToleranceMinor: { label: 'Close difference tolerated (paise)', type: 'int', min: 0, max: 1_000_000 } } },
  { id: 'FV-4', title: 'Attendance feeds',
    rule: 'The control room registers a gate counter feed for a zone; the feed key is shown once and stored only as a hash, and can be revoked. Readings (sequence number, time, entries and exits) are accepted only from an active feed of a live festival, at most a batch size at once, not older than the lag limit nor ahead of the clock beyond the skew; a sequence number is accepted once. Occupancy (entries less exits) is recorded as a zone count with the FE-6 levels; a gap in sequence numbers is flagged, and a feed silent longer than the stale limit is shown as stale. Manual counts by marshals continue alongside.',
    rationale: 'Automatic counts are timely but devices fail; hashed keys, idempotent readings and gap and staleness flags keep the numbers trustworthy.', approver: district,
    parameters: { feedMaxLagMinutes: { label: 'Refuse readings older than (minutes)', type: 'int', min: 1, max: 1440 }, feedFutureSkewMinutes: { label: 'Allowed clock skew ahead (minutes)', type: 'int', min: 0, max: 30 },
      feedMaxBatch: { label: 'Readings per batch', type: 'int', min: 1, max: 5000 }, feedStaleMinutes: { label: 'Feed stale after (minutes)', type: 'int', min: 1, max: 240 } } },
  { id: 'FV-5', title: 'Calendar-version impact review',
    rule: 'When the calendar a festival plan was dated from changes (a newer approved utsava calendar of the temple, or a newly adopted panchanga edition) or a linked ritual occurrence is moved or cancelled, an impact review opens for the plan with each finding (entry moved, removed or unchanged). The executive officer either keeps the plan with a reason (confirmed by a different person with approval power, where required) or realigns it: the plan\'s days and every dated item move by the same number of days (at most a set number) and an approved plan returns for approval under FE-1. While a review is open the plan cannot go live, where required.',
    rationale: 'Festival dates follow the calendar; a revised calendar must be noticed and decided before operations, not discovered on the day.', approver: commissioner,
    parameters: { calendarReviewBlocksLive: { label: 'An open review blocks going live', type: 'bool' }, keepNeedsConfirmation: { label: 'Keeping the plan needs a second person', type: 'bool' },
      maxRealignDays: { label: 'Realign by at most (days)', type: 'int', min: 1, max: 60 } } },
  { id: 'FV-6', title: 'Demand forecast',
    rule: 'The executive officer or control room prepares a demand forecast for each zone and festival day from the peak counts of the temple\'s earlier closed festivals of the same calendar festival or code family (up to a set number, most recent first), raised by a growth percentage; with no history, a default share of the zone capacity is used and the forecast is labelled as such. The forecast recommends gate throughput and marshals per zone and flags zones expected at amber or red. Each forecast is a numbered revision with its method and inputs checksum; after closing, actual peaks are compared with the forecast. Where required, a plan needs a forecast before going live.',
    rationale: 'Plans sized on recorded history are safer than guesses; keeping the method and inputs makes the forecast reviewable afterwards.', approver: district,
    parameters: { growthPercent: { label: 'Growth over history (%)', type: 'int', min: 0, max: 200 }, defaultLoadPercent: { label: 'Without history: share of capacity (%)', type: 'int', min: 10, max: 150 },
      peoplePerMarshal: { label: 'People per marshal', type: 'int', min: 20, max: 2000 }, historyFestivals: { label: 'Earlier festivals used', type: 'int', min: 1, max: 10 },
      forecastRequiredForLive: { label: 'A forecast is needed before going live', type: 'bool' } } },
  { id: 'FV-7', title: 'Referrals to outside agencies',
    rule: 'The control room refers an incident of an allowed category to an outside agency (ambulance and hospital, police, fire, child welfare, district control room) through the referral adapter (development: a simulator; no live agency system is connected). The referral carries the incident number, zone, category and only an age band, never a name or phone number. Sending is retried up to a limit; an agency acknowledgement not received in time escalates to the executive officer. The outcome is recorded with a note; the Ministry sees counts only.',
    rationale: 'Agencies need a traceable hand-off; recording it against the incident shows response times without exposing the person.', approver: district,
    parameters: { referralAgencies: { label: 'Agencies', type: 'list', options: agencyLabels, minItems: 1 }, referralCategories: { label: 'Incident categories that may be referred', type: 'list', options: referralCategoryLabels, minItems: 1 },
      referralAckMinutes: { label: 'Agency acknowledges within (minutes)', type: 'int', min: 1, max: 240 }, referralMaxAttempts: { label: 'Sending attempts', type: 'int', min: 1, max: 10 } } },
];
export const festivalExtensionFamily = ruleFamily('FV', 'festival-fv-v1', festivalExtensionRules, festivalExtensionDefaults);

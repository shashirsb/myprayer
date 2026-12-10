// Pre-GCP batch 6: devotee services policy. The departmental rules DS-1 … DS-12 behind public ticket booking, entitlements, offering
// revisions, emergency closure, waitlists, receipt templates, online giving, public stays and meals, guest documents, room deposits and
// linen, meal sponsorship and dispatch, and amenity pre-booking, as configurable, versioned policy.
//
// Each rule has a PROPOSED value (the engineering default below), a rationale and the approver the department must name. None of these
// values is approved: no departmental order for these features is on record. The approval mechanism is the Ministry pilot-rule path
// (src/pilot-rules.ts, family DS): a Ministry operator proposes a version with its parameters, a different reviewer recommends, and a third
// person with a current authority instrument records the DEPARTMENT's decision (order reference, date, issuing authority). This system never
// decides on the department's behalf.
//
// Which value applies (devoteeSettings below), exactly as for AM, FE, SN and CR:
//   - an approved version recorded from a departmental order                → that version's parameters ("approved");
//   - an approved version recorded by synthetic accounts in local development → its parameters, labelled "approved-synthetic-fixture";
//   - otherwise the engineering default, labelled "demo-default" (development only).
// Production gate: in production every write of these features is refused (`devotee_rules_pending`) until every rule has a non-synthetic
// approved version for the temple's district. Demo defaults are never production policy.
import { departmental } from './rituals-policy.ts';
import type { RuleSource } from './rituals-policy.ts';

export const devoteePolicyVersion = 'devotee-services-ds-v1';

export const entitlementLabels: [string, string][] = [['child', 'Child under the age limit'], ['senior', 'Senior citizen'], ['disabled', 'Person with disability'],
  ['escort', 'Escort of a person with disability']];
export const assistanceLabels: [string, string][] = [['wheelchair', 'Wheelchair'], ['escort', 'Escort or companion'], ['seating', 'Seating while waiting'], ['sign', 'Sign language'],
  ['visual', 'Help for low vision']];
export const sponsorshipKindLabels: [string, string][] = [['annadana', 'Annadana (meal service) for a day'], ['seva', 'A seva on a chosen date'], ['goshala', 'Goshala care for a month'],
  ['lamp', 'Nanda deepa (lamp) for a year']];
export const templateKindLabels: [string, string][] = [['ticket', 'Darshan and seva ticket'], ['donation', 'Donation receipt'], ['room', 'Room slip'], ['coupon', 'Prasada coupon']];
export const languageLabels: [string, string][] = [['kn', 'Kannada'], ['en', 'English']];
export const closureCauseLabels: [string, string][] = [['weather', 'Weather or natural event'], ['security', 'Security or law and order'], ['ritual', 'Unscheduled ritual or purification'],
  ['crowd', 'Crowd safety'], ['infrastructure', 'Power, water or structure failure'], ['order', 'Order of an authority']];

export type DevoteeSettings = {
  publicBooking: boolean; maxPerBooking: number; groupMax: number; groupLeaderRequired: boolean; publicSharePercent: number; publicHoldMinutes: number;   // DS-1
  recoveryMaxFailures: number; contactRetentionDays: number;                                                                                         // DS-1
  freeCategories: string[]; maxFreePerBooking: number; childAgeLimit: number; proofAtGate: boolean;                                                    // DS-2
  revisionIndependentReview: boolean; reReviewMonths: number; suspendOverdueReReview: boolean;                                                       // DS-3
  closureSecondPerson: boolean; closureRefundsAutomatic: boolean; closureMaxDays: number; closurePublicNotice: boolean;                               // DS-4
  waitlistEnabled: boolean; offerMinutes: number; waitlistMaxPerSlot: number; assistedNeeds: string[]; assistedPriority: boolean;                    // DS-5
  templateIndependentApproval: boolean; templateLanguages: string[]; templateMaxLines: number;                                                       // DS-6
  eHundi: boolean; givingMinRupees: number; givingMaxRupees: number; pledgeMaxInstalments: number; endowmentMinRupees: number; sponsorshipKinds: string[]; // DS-7
  publicRooms: boolean; publicMaxNights: number; publicMaxRooms: number; publicMeals: boolean; publicMaxCoupons: number; publicNotices: boolean;    // DS-8
  guestDocRetentionDays: number; guestDocMaxKb: number; guestDocRevealReason: boolean;                                                               // DS-9
  roomDepositRupees: number; depositDeductionApproval: boolean; linenSetsPerRoom: number; linenLossRupees: number;                                  // DS-10
  mealSponsorMinRupees: number; dispatchAckRequired: boolean; dispatchMaxPortions: number;                                                            // DS-11
  amenityPublicTonsure: boolean; amenityPublicVehicle: boolean; calloutRecent: number; calloutShowsNames: boolean; amenityAssistedPriority: boolean; // DS-12
};
type Spec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool' } | { type: 'list'; options: [string, string][]; minItems: number });
export type DevoteeRule = { id: string; title: string; rule: string; rationale: string; approver: string; parameters: Partial<Record<keyof DevoteeSettings, Spec>> };

export const devoteeDefaults: DevoteeSettings = {
  publicBooking: true, maxPerBooking: 6, groupMax: 30, groupLeaderRequired: true, publicSharePercent: 70, publicHoldMinutes: 10, recoveryMaxFailures: 5, contactRetentionDays: 30,
  freeCategories: ['child', 'disabled', 'escort'], maxFreePerBooking: 2, childAgeLimit: 10, proofAtGate: true,
  revisionIndependentReview: true, reReviewMonths: 12, suspendOverdueReReview: false,
  closureSecondPerson: true, closureRefundsAutomatic: true, closureMaxDays: 7, closurePublicNotice: true,
  waitlistEnabled: true, offerMinutes: 15, waitlistMaxPerSlot: 50, assistedNeeds: assistanceLabels.map(([k]) => k), assistedPriority: true,
  templateIndependentApproval: true, templateLanguages: ['kn', 'en'], templateMaxLines: 6,
  eHundi: true, givingMinRupees: 10, givingMaxRupees: 100000, pledgeMaxInstalments: 12, endowmentMinRupees: 10000, sponsorshipKinds: sponsorshipKindLabels.map(([k]) => k),
  publicRooms: true, publicMaxNights: 3, publicMaxRooms: 2, publicMeals: true, publicMaxCoupons: 10, publicNotices: true,
  guestDocRetentionDays: 30, guestDocMaxKb: 2048, guestDocRevealReason: true,
  roomDepositRupees: 500, depositDeductionApproval: true, linenSetsPerRoom: 2, linenLossRupees: 200,
  mealSponsorMinRupees: 5000, dispatchAckRequired: true, dispatchMaxPortions: 5000,
  amenityPublicTonsure: true, amenityPublicVehicle: true, calloutRecent: 8, calloutShowsNames: false, amenityAssistedPriority: true,
};

const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const temple = 'Executive officer of each temple, within limits set by the ' + commissioner;
export const devoteeRules: DevoteeRule[] = [
  { id: 'DS-1', title: 'Public ticket booking and recovery',
    rule: 'Devotees may book darshan and seva places online from the same slot inventory as the counter. A booking holds places for a set number of minutes until the synthetic payment captures. A booking above the per-booking limit is a group booking, up to a group limit, and names a group leader. Online bookings may take at most a set share of each slot; the rest stays for the counter. A lost ticket is recovered with the booking reference and the mobile number used, with a bounded number of wrong attempts; the number is kept only as a keyed digest and erased after a retention period.',
    rationale: 'Self-service reduces counter queues; a shared inventory prevents overselling; a counter share keeps walk-in devotees served; a bounded recovery protects tickets from guessing.',
    approver: commissioner,
    parameters: { publicBooking: { label: 'Public online booking', type: 'bool' }, maxPerBooking: { label: 'Places per ordinary booking', type: 'int', min: 1, max: 20 },
      groupMax: { label: 'Places per group booking', type: 'int', min: 1, max: 200 }, groupLeaderRequired: { label: 'Group bookings name a leader', type: 'bool' },
      publicSharePercent: { label: 'Highest online share of a slot (percent)', type: 'int', min: 0, max: 100 }, publicHoldMinutes: { label: 'Minutes to pay before places return', type: 'int', min: 2, max: 60 },
      recoveryMaxFailures: { label: 'Wrong recovery attempts before lock', type: 'int', min: 1, max: 20 }, contactRetentionDays: { label: 'Days the recovery number digest is kept after the visit', type: 'int', min: 1, max: 365 } } },
  { id: 'DS-2', title: 'Free and concession entitlements',
    rule: 'Places for listed entitlement categories are issued free of charge from the same slot, a bounded number per booking, and the category is printed on the ticket. Where the rule says so, the gate checks proof of the category before admission.',
    rationale: 'Free darshan for children, persons with disability and their escorts is common practice; the category on the ticket lets the gate check it.',
    approver: commissioner,
    parameters: { freeCategories: { label: 'Free entitlement categories', type: 'list', options: entitlementLabels, minItems: 0 },
      maxFreePerBooking: { label: 'Free places per booking', type: 'int', min: 0, max: 10 }, childAgeLimit: { label: 'Child age limit (years)', type: 'int', min: 1, max: 18 },
      proofAtGate: { label: 'Gate checks proof of the category', type: 'bool' } } },
  { id: 'DS-3', title: 'Revision and re-review of approved offerings',
    rule: 'A change to the name, description or duration of an approved local offering is a revision. The offering stays on sale under its approved text while the revision is reviewed by an independent Ministry catalogue reviewer; approval replaces the text, rejection leaves it unchanged. The Ministry may call an approved offering back for re-review; the temple answers with a revision (changed or confirmed) by the due date.',
    rationale: 'Devotees must see what the Ministry approved; reviewing changes without taking the offering off sale avoids disrupting bookings.',
    approver: commissioner,
    parameters: { revisionIndependentReview: { label: 'Revisions need an independent reviewer', type: 'bool' }, reReviewMonths: { label: 'Re-review due within (months)', type: 'int', min: 1, max: 60 },
      suspendOverdueReReview: { label: 'Stop selling an offering whose re-review is overdue', type: 'bool' } } },
  { id: 'DS-4', title: 'Emergency closure',
    rule: 'The executive officer may close ticketing for a temple, or for chosen offerings, for a bounded period with a cause and reason. A second person (the appointed administrator) confirms the closure. Confirmation closes every open slot in the period, releases active holds, requests refunds for paid bookings through the refund workflow, and publishes a closure notice on the public pages. Reopening also needs the second person.',
    rationale: 'Sudden closures happen; the two-person rule prevents misuse, and automatic refunds protect devotees who already paid.',
    approver: commissioner,
    parameters: { closureSecondPerson: { label: 'A second person confirms', type: 'bool' }, closureRefundsAutomatic: { label: 'Request refunds automatically', type: 'bool' },
      closureMaxDays: { label: 'Longest closure (days)', type: 'int', min: 1, max: 30 }, closurePublicNotice: { label: 'Publish a public closure notice', type: 'bool' } } },
  { id: 'DS-5', title: 'Waitlist, queue tokens and assisted access',
    rule: 'When a slot is full a devotee may join its waitlist. When places return, the first waiting devotee is offered them for a set number of minutes; an offer not taken passes to the next. Counter queue tokens are issued in order and called on a display; devotees who need assistance get an assisted-lane token that is called first.',
    rationale: 'A fair, ordered waitlist and visible calling reduce crowding; priority for assisted access is an accessibility duty.',
    approver: temple,
    parameters: { waitlistEnabled: { label: 'Waitlist for full slots', type: 'bool' }, offerMinutes: { label: 'Minutes to take an offer', type: 'int', min: 2, max: 120 },
      waitlistMaxPerSlot: { label: 'Waiting places per slot', type: 'int', min: 1, max: 1000 }, assistedNeeds: { label: 'Assistance that can be requested', type: 'list', options: assistanceLabels, minItems: 1 },
      assistedPriority: { label: 'Assisted-lane tokens are called first', type: 'bool' } } },
  { id: 'DS-6', title: 'Receipt templates',
    rule: 'The header and footer lines printed on tickets, donation receipts, room slips and coupons are set by template versions per temple. A version is drafted, previewed digitally with synthetic data, and approved by a different person before it applies; the version applied is recorded on each print.',
    rationale: 'Printed receipts are documents of the temple; an approved, versioned text prevents unofficial wording.',
    approver: temple,
    parameters: { templateIndependentApproval: { label: 'A different person approves', type: 'bool' }, templateLanguages: { label: 'Languages', type: 'list', options: languageLabels, minItems: 1 },
      templateMaxLines: { label: 'Lines in header or footer', type: 'int', min: 1, max: 12 } } },
  { id: 'DS-7', title: 'Online giving, pledges, endowments and sponsorship',
    rule: 'Devotees may give online (e-hundi) to the general fund or a designated fund within set amounts; a captured synthetic payment issues the donation receipt. Pledges are promised in a bounded number of instalments; each instalment paid issues a receipt. Endowments are a corpus at or above a minimum, with an obligation the temple performs from it. Sponsorships of listed kinds are booked for a date and confirmed on payment.',
    rationale: 'Online giving must produce the same receipts and journal entries as the counter; pledges and endowments need tracked obligations.',
    approver: commissioner,
    parameters: { eHundi: { label: 'Online giving (e-hundi)', type: 'bool' }, givingMinRupees: { label: 'Lowest online gift (rupees)', type: 'int', min: 1, max: 100000 },
      givingMaxRupees: { label: 'Highest online gift (rupees)', type: 'int', min: 1, max: 10000000 }, pledgeMaxInstalments: { label: 'Instalments per pledge', type: 'int', min: 1, max: 60 },
      endowmentMinRupees: { label: 'Lowest endowment corpus (rupees)', type: 'int', min: 1, max: 10000000 }, sponsorshipKinds: { label: 'Sponsorship kinds', type: 'list', options: sponsorshipKindLabels, minItems: 0 } } },
  { id: 'DS-8', title: 'Public room and meal booking',
    rule: 'Devotees may book rooms and paid prasada coupons online from the same inventory as the counter, within limits per booking, paying through the synthetic payment provider. Booking and cancellation notices are sent by SMS only with the devotee\'s explicit consent.',
    rationale: 'Self-service with the counter\'s own inventory and payment rules; notices only with consent.',
    approver: commissioner,
    parameters: { publicRooms: { label: 'Public room booking', type: 'bool' }, publicMaxNights: { label: 'Nights per booking', type: 'int', min: 1, max: 14 },
      publicMaxRooms: { label: 'Rooms per booking', type: 'int', min: 1, max: 10 }, publicMeals: { label: 'Public prasada coupons', type: 'bool' },
      publicMaxCoupons: { label: 'Coupons per booking', type: 'int', min: 1, max: 100 }, publicNotices: { label: 'SMS notices with consent', type: 'bool' } } },
  { id: 'DS-9', title: 'Guest identity documents',
    rule: 'A picture of a guest\'s identity document may be attached at check-in, stored privately and never shown in lists. Viewing it needs the guest-ID reveal permission and a stated reason, each view is recorded, and it is deleted after the retention period.',
    rationale: 'Lodging rules require identity records; the image is personal data and must be kept no longer than needed.',
    approver: commissioner,
    parameters: { guestDocRetentionDays: { label: 'Days kept after check-out', type: 'int', min: 1, max: 365 }, guestDocMaxKb: { label: 'Largest picture (KB)', type: 'int', min: 64, max: 8192 },
      guestDocRevealReason: { label: 'Viewing needs a stated reason', type: 'bool' } } },
  { id: 'DS-10', title: 'Room deposits and linen',
    rule: 'A refundable caution deposit is taken at check-in. At check-out it is refunded in full, or with a deduction for damage or lost linen that a supervisor other than the person who checked the room approves. Linen sets are issued to rooms and returned; a set not returned is charged against the deposit.',
    rationale: 'Deposits protect temple property; independent approval of deductions protects devotees.',
    approver: temple,
    parameters: { roomDepositRupees: { label: 'Caution deposit per room (rupees)', type: 'int', min: 0, max: 100000 }, depositDeductionApproval: { label: 'Deductions need a supervisor', type: 'bool' },
      linenSetsPerRoom: { label: 'Linen sets per room', type: 'int', min: 0, max: 10 }, linenLossRupees: { label: 'Charge per lost linen set (rupees)', type: 'int', min: 0, max: 10000 } } },
  { id: 'DS-11', title: 'Meal demand, sponsorship and dispatch',
    rule: 'A sponsor may fund a day\'s annadana above a minimum; the sponsorship is shown on the kitchen plan for that day. Prepared portions dispatched to a distribution point are recorded, and the point acknowledges what arrived; a difference is flagged.',
    rationale: 'Sponsorships are donor commitments that must be honoured; dispatch records let losses be traced.',
    approver: temple,
    parameters: { mealSponsorMinRupees: { label: 'Lowest meal sponsorship (rupees)', type: 'int', min: 1, max: 10000000 }, dispatchAckRequired: { label: 'Distribution points acknowledge', type: 'bool' },
      dispatchMaxPortions: { label: 'Portions per dispatch', type: 'int', min: 1, max: 100000 } } },
  { id: 'DS-12', title: 'Amenity pre-booking and call-out display',
    rule: 'Devotees may pre-book tonsure appointments and vehicle services online from the same capacity as the counter. Tokens are called on a public display that shows token numbers only, never names or registration numbers; assisted-lane tokens are called first where the rule says so.',
    rationale: 'Pre-booking spreads demand; a display without personal data respects privacy.',
    approver: temple,
    parameters: { amenityPublicTonsure: { label: 'Public tonsure pre-booking', type: 'bool' }, amenityPublicVehicle: { label: 'Public vehicle-service pre-booking', type: 'bool' },
      calloutRecent: { label: 'Recent calls shown', type: 'int', min: 1, max: 30 }, calloutShowsNames: { label: 'Display shows names', type: 'bool' },
      amenityAssistedPriority: { label: 'Assisted-lane tokens called first at amenity desks', type: 'bool' } } },
];
export const devoteeRuleIds = devoteeRules.map(r => r.id);
export const devoteePending = devoteeRules.map(r => ({ id: r.id, rule: r.rule }));

export function validateDevoteeParameters(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
  const rule = devoteeRules.find(r => r.id === ruleId);
  if (!rule) return { error: 'invalid_rule' };
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [key, spec] of Object.entries(rule.parameters) as [keyof DevoteeSettings, Spec][]) {
    const v = raw[key], d = devoteeDefaults[key];
    if (v === undefined || v === '') { out[key] = d as never; continue; }
    if (spec.type === 'int') {
      const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,8}$/.test(v.trim()) ? Number(v.trim()) : NaN;
      if (!Number.isInteger(n) || n < spec.min || n > spec.max) return { error: 'invalid_parameters', field: key };
      out[key] = n;
    } else if (spec.type === 'bool') {
      if (v !== true && v !== false && v !== 'true' && v !== 'false') return { error: 'invalid_parameters', field: key };
      out[key] = v === true || v === 'true';
    } else {
      const list = (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(x => String(x).trim()).filter(Boolean);
      if (list.some(x => !spec.options.some(([k]) => k === x)) || new Set(list).size < spec.minItems) return { error: 'invalid_parameters', field: key };
      out[key] = [...new Set(list)];
    }
  }
  return { parameters: out };
}

type ApprovedVersion = { rule: string; version: number; status: string; parameters?: Record<string, unknown>; synthetic?: boolean; decision?: { orderReference: string; orderDate: string; authority: string } };
export function devoteeSettings(approved: ApprovedVersion[], production: boolean) {
  const settings = { ...devoteeDefaults } as Record<string, unknown>;
  const sources: Record<string, RuleSource> = {};
  const missing: string[] = [];
  for (const rule of devoteeRules) {
    const v = approved.filter(x => x.rule === rule.id && x.status === 'approved').sort((a, b) => b.version - a.version)[0];
    const usable = v && (departmental(v) || !production);
    if (!v || !departmental(v)) missing.push(rule.id);
    if (usable) {
      const checked = validateDevoteeParameters(rule.id, (v.parameters ?? {}) as Record<string, unknown>);
      if ('parameters' in checked) Object.assign(settings, checked.parameters);
      sources[rule.id] = { state: departmental(v) ? 'approved' : 'approved-synthetic-fixture', version: v.version, ...(v.decision ? { orderReference: v.decision.orderReference, orderDate: v.decision.orderDate, authority: v.decision.authority } : {}) };
    } else sources[rule.id] = { state: 'demo-default' };
  }
  return { settings: settings as DevoteeSettings, sources, missing, productionReady: missing.length === 0, policy: { version: devoteePolicyVersion,
    source: missing.length === 0 ? 'approved' as const : Object.values(sources).some(s => s.state !== 'demo-default') ? 'mixed' as const : 'demo-default' as const } };
}

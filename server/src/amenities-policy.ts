// Pilgrim Amenities (Module 14) policy: the departmental rules AM-1 … AM-12 as configurable, versioned policy.
//
// Each rule has a PROPOSED value (the engineering default below), a rationale and the approver the department must name. None of these values
// is approved: no departmental order for pilgrim amenities is on record and the module blueprint is not in the repository. The approval
// mechanism is the Ministry pilot-rule path (src/pilot-rules.ts, family AM): a Ministry operator proposes a version with its parameters, a
// different reviewer recommends, and a third person with a current authority instrument records the DEPARTMENT's decision (order reference,
// date, issuing authority). This system never decides on the department's behalf.
//
// Which value applies (amenitySettings below), exactly as for FE, SN and CR:
//   - an approved version recorded from a departmental order                → that version's parameters ("approved");
//   - an approved version recorded by synthetic accounts in local development → its parameters, labelled "approved-synthetic-fixture";
//   - otherwise the engineering default, labelled "demo-default" (development only).
// Production gate: in production every amenity write is refused (`amenity_rules_pending`) and the module cannot be activated until every rule
// has a non-synthetic approved version for the temple's district. Demo defaults are never production policy.
import { departmental } from './rituals-policy.ts';
import type { RuleSource } from './rituals-policy.ts';

export const amenityPolicyVersion = 'amenities-am-v1';

// Fixed vocabularies (the rules choose subsets).
export const amenityKindLabels: [string, string][] = [['footwear', 'Footwear stand'], ['baggage', 'Cloak room (baggage)'], ['phone', 'Mobile phone deposit'], ['bathing', 'Bathing ghat or bathrooms'],
  ['rest', 'Rest hall'], ['tonsure', 'Tonsure hall (kalyana katte)'], ['parking', 'Parking'], ['vehicle', 'Vehicle services']];
export const depositKinds = ['footwear', 'baggage', 'phone'] as const;
export const visitKinds = ['bathing', 'rest'] as const;
export const vehicleClassLabels: [string, string][] = [['two-wheeler', 'Two-wheeler'], ['car', 'Car or jeep'], ['van', 'Van or tempo traveller'], ['bus', 'Bus'], ['auto', 'Auto-rickshaw']];
export const audienceLabels: [string, string][] = [['all', 'Everyone'], ['women', 'Women'], ['men', 'Men'], ['family', 'Families']];
export const facilityLabels: [string, string][] = [['water', 'Drinking water'], ['toilets', 'Toilets'], ['shade', 'Shade or rest point'], ['first-aid', 'First aid'], ['food', 'Food or annadana'],
  ['help-desk', 'Help desk'], ['wheelchair', 'Wheelchair point']];
export const routeKindLabels: [string, string][] = [['walking', 'Walking or padayatra route'], ['road', 'Road route'], ['shuttle', 'Shuttle service']];
export const disposalLabels: [string, string][] = [['police', 'Handed to the police'], ['auction', 'Sent to the temple auction register'], ['donation', 'Donated under the temple\'s policy'], ['destroyed', 'Destroyed (perishable or unsafe)']];
export const paymentModeLabels: [string, string][] = [['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card']];
export const refundPayoutLabels: [string, string][] = [['cash', 'Cash at the counter'], ['provider', 'Back to the original UPI or card (refund provider; synthetic locally)'], ['bank', 'Bank transfer (recorded)']];

export type AmenitySettings = {
  independentFeeApproval: boolean; maxFeeRupees: number; paymentModes: string[]; postFeesToJournal: boolean;               // AM-1
  checkCodeDigits: number; maxCheckFailures: number; maxItemsPerToken: number; issuedViewMinutes: number;                 // AM-2
  phonesAccepted: boolean; phoneSealRequired: boolean;                                                                    // AM-3
  lostTokenApproval: boolean; lostTokenIdNoteRequired: boolean;                                                           // AM-4
  unclaimedAfterHours: number; retentionDays: number; disposalMethods: string[];                                          // AM-5
  custodyRequired: boolean; blindCount: boolean;                                                                          // AM-6
  bathingMaxMinutes: number; restMaxHours: number;                                                                        // AM-7
  slotMinutes: number; bookingWindowDays: number; noShowGraceMinutes: number; maxPersonsPerAppointment: number; walkInPercent: number; contactRetentionDays: number; // AM-8
  vehicleClasses: string[]; maxStayHours: number; plateRetentionDays: number; lostPassApproval: boolean;                  // AM-9
  serviceApproval: boolean; maxServicesPerDay: number; refundPayoutModes: string[]; refundSeparatePayer: boolean;          // AM-10
  independentPublish: boolean; publicPage: boolean; showFestivalTransport: boolean; publicOccupancy: boolean;            // AM-11
  ministryWindowDays: number; ministryShowsNames: boolean;                                                                // AM-12
};
type Spec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool' } | { type: 'list'; options: [string, string][]; minItems: number });
export type AmenityRule = { id: string; title: string; rule: string; rationale: string; approver: string; parameters: Partial<Record<keyof AmenitySettings, Spec>> };

export const amenityDefaults: AmenitySettings = {
  independentFeeApproval: true, maxFeeRupees: 500, paymentModes: ['cash', 'upi'], postFeesToJournal: true,
  checkCodeDigits: 4, maxCheckFailures: 3, maxItemsPerToken: 6, issuedViewMinutes: 15,
  phonesAccepted: true, phoneSealRequired: true,
  lostTokenApproval: true, lostTokenIdNoteRequired: true,
  unclaimedAfterHours: 24, retentionDays: 30, disposalMethods: disposalLabels.map(([k]) => k),
  custodyRequired: true, blindCount: true,
  bathingMaxMinutes: 45, restMaxHours: 6,
  slotMinutes: 30, bookingWindowDays: 7, noShowGraceMinutes: 20, maxPersonsPerAppointment: 6, walkInPercent: 25, contactRetentionDays: 30,
  vehicleClasses: vehicleClassLabels.map(([k]) => k), maxStayHours: 12, plateRetentionDays: 7, lostPassApproval: true,
  serviceApproval: true, maxServicesPerDay: 200, refundPayoutModes: ['cash', 'provider'], refundSeparatePayer: true,
  independentPublish: true, publicPage: true, showFestivalTransport: true, publicOccupancy: true,
  ministryWindowDays: 7, ministryShowsNames: false,
};

const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const temple = 'Executive officer of each temple, within limits set by the ' + commissioner;
export const amenityRules: AmenityRule[] = [
  { id: 'AM-1', title: 'Amenity points and fees',
    rule: 'The executive officer registers each amenity point (footwear stand, cloak room, phone deposit, bathing ghat, rest hall, tonsure hall, parking, vehicle services) with its location, counter station, capacity and hours. A fee for a point applies only after a different person with tariff approval power and a current authority instrument approves it; a point without an approved fee is free. Fees are collected at the counter in the allowed modes and recorded with the token, pass or appointment.',
    rationale: 'Devotee charges must be known, approved and traceable; independent approval keeps the person who sets a fee from collecting under it unchecked.',
    approver: commissioner,
    parameters: { independentFeeApproval: { label: 'Fees need independent approval', type: 'bool' }, maxFeeRupees: { label: 'Highest fee per unit (rupees)', type: 'int', min: 0, max: 5000 },
      paymentModes: { label: 'Payment modes at amenity counters', type: 'list', options: paymentModeLabels, minItems: 1 },
      // Proposed engineering value (pre-GCP batch 1): post each collected fee to the temple journal with demo account codes; the department decides.
      postFeesToJournal: { label: 'Post collected fees to the temple journal (demo account codes until the chart of accounts is supplied)', type: 'bool' } } },
  { id: 'AM-2', title: 'Deposit claim tokens',
    rule: 'Footwear, baggage and phone deposits are recorded at the point\'s counter by the attendant on duty. Each deposit receives a printed token number and a separate numeric check code given only to the devotee (the code is never stored; it is derived again to verify). Return needs both; wrong check codes are counted and the deposit is locked after a set number, after which only the lost-token procedure can release it. A token holds a bounded number of items.',
    rationale: 'A token alone can be picked up by someone else; a check code held only by the devotee prevents the wrong person collecting the items.',
    approver: temple,
    parameters: { checkCodeDigits: { label: 'Check code digits', type: 'int', min: 4, max: 8 }, maxCheckFailures: { label: 'Wrong check codes before locking', type: 'int', min: 1, max: 10 },
      maxItemsPerToken: { label: 'Items per token', type: 'int', min: 1, max: 20 }, issuedViewMinutes: { label: 'Attendant may show the check code again for (minutes)', type: 'int', min: 0, max: 60 } } },
  { id: 'AM-3', title: 'Mobile phones',
    rule: 'Where phones are accepted, each phone is sealed in a numbered tamper-evident pouch at deposit; the seal number is recorded and the attendant confirms at return that the seal is intact. A broken seal is recorded and reported to the supervisor.',
    rationale: 'Phones carry personal data and value; a numbered seal shows that nobody opened the pouch while it was held.',
    approver: commissioner,
    parameters: { phonesAccepted: { label: 'Phones are accepted', type: 'bool' }, phoneSealRequired: { label: 'Numbered seal required', type: 'bool' } } },
  { id: 'AM-4', title: 'Lost tokens',
    rule: 'When a devotee has lost the token or check code (or the deposit is locked), the attendant records a claim with the devotee\'s description of the items and an identity check note. A supervisor who did not record the claim approves or rejects it; only then are the items released.',
    rationale: 'Lost-token releases are where items go to the wrong person; a second person and a recorded identity check make them accountable.',
    approver: temple,
    parameters: { lostTokenApproval: { label: 'Supervisor approval (a different person)', type: 'bool' }, lostTokenIdNoteRequired: { label: 'Identity check note required', type: 'bool' } } },
  { id: 'AM-5', title: 'Unclaimed items',
    rule: 'A deposit not collected within a set number of hours is marked unclaimed. After the retention period a supervisor proposes its disposal by an allowed method and a different person with policy approval power and a current authority instrument approves it; an unclaimed item can still be returned on token or lost-token claim until it is disposed of.',
    rationale: 'Unclaimed property must be kept for a known time and disposed of only on an approved, recorded decision.',
    approver: commissioner,
    parameters: { unclaimedAfterHours: { label: 'Unclaimed after (hours)', type: 'int', min: 1, max: 168 }, retentionDays: { label: 'Keep unclaimed items for (days)', type: 'int', min: 1, max: 365 },
      disposalMethods: { label: 'Disposal methods allowed', type: 'list', options: disposalLabels, minItems: 1 } } },
  { id: 'AM-6', title: 'Custody and shift handover',
    rule: 'Each deposit point has one attendant in custody at a time; only the custodian records deposits and returns. At a change of shift the outgoing attendant counts the items held and hands over; the incoming attendant counts again (without seeing the expected figure where blind counting applies) and accepts. A count that does not match the record is disputed and a supervisor resolves it with a note. A supervisor may take over custody when the outgoing attendant is absent, with a reason and a count.',
    rationale: 'Items go missing between shifts; two independent counts against the record show where custody broke.',
    approver: temple,
    parameters: { custodyRequired: { label: 'Only the custodian may record deposits and returns', type: 'bool' }, blindCount: { label: 'Incoming attendant counts blind', type: 'bool' } } },
  { id: 'AM-7', title: 'Bathing and rest facilities',
    rule: 'Bathing ghats, bathrooms and rest halls admit people up to their capacity; each entry records the number of people and an expected exit time (bathing minutes or rest hours). Entries beyond capacity are refused; stays beyond the limit are flagged for the supervisor, who records their exit.',
    rationale: 'Capacity limits keep facilities safe and hygienic; time limits let more devotees use them on busy days.',
    approver: temple,
    parameters: { bathingMaxMinutes: { label: 'Bathing stay (minutes)', type: 'int', min: 10, max: 180 }, restMaxHours: { label: 'Rest hall stay (hours)', type: 'int', min: 1, max: 24 } } },
  { id: 'AM-8', title: 'Tonsure appointments',
    rule: 'The tonsure hall works in slots of a set length. A slot holds as many people as there are barbers on duty that day (never more than the chairs), less a share kept for walk-ins. Appointments are booked up to a set number of days ahead with a bounded number of people; a person is checked in at the counter, given to a barber on duty who is not busy, and the barber records completion. Appointments not checked in within a grace period become no-shows. Devotee contact numbers are erased after a set number of days.',
    rationale: 'Appointments shorten queues at the tonsure hall; walk-in capacity keeps the service open to pilgrims who did not book.',
    approver: temple,
    parameters: { slotMinutes: { label: 'Slot length (minutes)', type: 'int', min: 10, max: 120 }, bookingWindowDays: { label: 'Book up to (days ahead)', type: 'int', min: 0, max: 60 },
      noShowGraceMinutes: { label: 'No-show after (minutes)', type: 'int', min: 5, max: 120 }, maxPersonsPerAppointment: { label: 'People per appointment', type: 'int', min: 1, max: 20 },
      walkInPercent: { label: 'Capacity kept for walk-ins (%)', type: 'int', min: 0, max: 100 }, contactRetentionDays: { label: 'Erase contact numbers after (days)', type: 'int', min: 1, max: 365 } } },
  { id: 'AM-9', title: 'Parking',
    rule: 'Parking lots have a capacity per vehicle class. Entry issues a pass with the vehicle class and registration number; a vehicle already parked in the lot cannot enter again. Exit is against the pass (a lost pass is released by a supervisor who did not record the claim). Stays beyond a set number of hours are flagged. Registration numbers are erased a set number of days after exit.',
    rationale: 'Per-class capacity prevents over-filling; passes and the registration number deter theft; erasure limits the personal data kept.',
    approver: commissioner + ', with the district administration and police for traffic matters',
    parameters: { vehicleClasses: { label: 'Vehicle classes', type: 'list', options: vehicleClassLabels, minItems: 1 }, maxStayHours: { label: 'Flag stays over (hours)', type: 'int', min: 1, max: 72 },
      plateRetentionDays: { label: 'Erase registration numbers after (days)', type: 'int', min: 0, max: 90 }, lostPassApproval: { label: 'Lost passes need a supervisor (a different person)', type: 'bool' } } },
  { id: 'AM-10', title: 'Vehicle services',
    rule: 'Each temple configures its own vehicle services (for example vahana pooja) with the vehicle classes served, duration, daily capacity and fee. A service is offered only after a different person with policy approval power and a current authority instrument approves it; bookings are taken up to the daily capacity and completed by the priest or worker who performs them.',
    rationale: 'Services differ from temple to temple; approval before offering keeps local services, capacity and fees accountable.',
    approver: temple,
    parameters: { serviceApproval: { label: 'Independent approval before a service is offered', type: 'bool' }, maxServicesPerDay: { label: 'Highest daily capacity per service', type: 'int', min: 1, max: 2000 },
      // Proposed engineering values (pre-GCP batch 2, demo policy only): how refunds for cancelled services are paid, and that the payer is not the canceller.
      refundPayoutModes: { label: 'How refunds for cancelled services are paid', type: 'list', options: refundPayoutLabels, minItems: 1 },
      refundSeparatePayer: { label: 'The refund is paid by someone other than the person who cancelled', type: 'bool' } } },
  { id: 'AM-11', title: 'Routes, shuttles and public information',
    rule: 'The executive officer drafts pilgrimage route and shuttle information (walking, road and shuttle routes with waypoints, distance, step-free access, facilities on the way and departures). A different person publishes it where required; a revision is a new version. The temple\'s public amenities page shows published routes, the shuttles and accessible routes of an approved or live festival plan (Festival Control), open amenity points and, where allowed, how full they are.',
    rationale: 'Pilgrims plan the journey on published information; independent publishing and versions avoid wrong directions.',
    approver: commissioner,
    parameters: { independentPublish: { label: 'Publisher differs from the drafter', type: 'bool' }, publicPage: { label: 'Public amenities page', type: 'bool' },
      showFestivalTransport: { label: 'Show festival shuttles and accessible routes', type: 'bool' }, publicOccupancy: { label: 'Show how full points are', type: 'bool' } } },
  { id: 'AM-12', title: 'Ministry oversight',
    rule: 'Ministry readers with state or jurisdiction oversight see, read only and for temples in their scope, counts: points open, occupancy, deposits held, unclaimed and disposed, lost-token releases, broken seals, handover disputes, tonsure appointments and no-shows, parking occupancy and overstays, vehicle services; never token codes, registration numbers, devotee names or (unless allowed) staff names.',
    rationale: 'Oversight needs volumes and exceptions, not personal data.',
    approver: commissioner, parameters: { ministryWindowDays: { label: 'Window (days back)', type: 'int', min: 1, max: 90 }, ministryShowsNames: { label: 'Show staff names', type: 'bool' } } },
];
export const amenityRuleIds = amenityRules.map(r => r.id);
export const amenityPending = amenityRules.map(r => ({ id: r.id, rule: r.rule }));

export function validateAmenityParameters(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
  const rule = amenityRules.find(r => r.id === ruleId);
  if (!rule) return { error: 'invalid_rule' };
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [key, spec] of Object.entries(rule.parameters) as [keyof AmenitySettings, Spec][]) {
    const v = raw[key], d = amenityDefaults[key];
    if (v === undefined || v === '') { out[key] = d as never; continue; }
    if (spec.type === 'int') {
      const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,6}$/.test(v.trim()) ? Number(v.trim()) : NaN;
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
export function amenitySettings(approved: ApprovedVersion[], production: boolean) {
  const settings = { ...amenityDefaults } as Record<string, unknown>;
  const sources: Record<string, RuleSource> = {};
  const missing: string[] = [];
  for (const rule of amenityRules) {
    const v = approved.filter(x => x.rule === rule.id && x.status === 'approved').sort((a, b) => b.version - a.version)[0];
    const usable = v && (departmental(v) || !production);
    if (!v || !departmental(v)) missing.push(rule.id);
    if (usable) {
      const checked = validateAmenityParameters(rule.id, (v.parameters ?? {}) as Record<string, unknown>);
      if ('parameters' in checked) Object.assign(settings, checked.parameters);
      sources[rule.id] = { state: departmental(v) ? 'approved' : 'approved-synthetic-fixture', version: v.version, ...(v.decision ? { orderReference: v.decision.orderReference, orderDate: v.decision.orderDate, authority: v.decision.authority } : {}) };
    } else sources[rule.id] = { state: 'demo-default' };
  }
  return { settings: settings as AmenitySettings, sources, missing, productionReady: missing.length === 0, policy: { version: amenityPolicyVersion,
    source: missing.length === 0 ? 'approved' as const : Object.values(sources).some(s => s.state !== 'demo-default') ? 'mixed' as const : 'demo-default' as const } };
}

// Role permissions (Identity & Access catalogue in src/roles.ts; no new roles and no new permissions). The role blueprint documents are not
// in the repository; this mapping is an engineering proposal listed for confirmation with AM-1 … AM-12 (docs/modules/pilgrim-amenities.md).
export const amenityPolicy = {
  version: amenityPolicyVersion, timeZone: 'Asia/Kolkata',
  permissions: {
    // Executive officer: registers points, capacities and hours, opens tonsure days, drafts vehicle services and routes, proposes fees.
    configure: 'slot.configure',
    // Fee approval: tariff approval power with a current authority instrument, never the proposer (AM-1).
    fee: 'tariff.approve',
    // Vehicle service approval, disposal of unclaimed items: policy approval power with a current authority instrument (AM-5, AM-10).
    approve: 'policy.approve',
    // Route publication: a different person with publishing or policy approval power (AM-11).
    publish: ['temple.publish', 'policy.approve'],
    // Amenity supervisor (module-supervisor): opens and closes points, barber roster, lost-token and lost-pass decisions, handover disputes,
    // custody takeover, overstay exits, no-shows, proposes disposal.
    supervise: 'module.tasks.assign',
    // The lost-token, lost-pass and custody-dispute decisions (amenity.claim.decide): the supervisor as before, and the EO of an EO-final one-line
    // temple, who gains no other supervisor power (rosters, opening and closing points, custody takeover, disposal proposals).
    decide: 'amenity.claim.decide',
    // Counter attendant (cashier): the station-bound counter permission, only at the counter station of the point (deposits, returns, entries,
    // tonsure bookings and check-in, parking passes, vehicle service bookings).
    operate: 'ticket.issue',
    // Barbers and vehicle-service priests (ritual-worker): record completion of the work given to them.
    perform: 'ritual.fulfil',
    // Readers of the whole amenities board.
    read: ['slot.configure', 'module.tasks.assign', 'temple.operations.read'],
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read'],
  },
} as const;

export type { RuleSource };

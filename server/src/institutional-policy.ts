// Institutional Extensions (Module 19) policy: the departmental rules IN-1 … IN-14 as configurable, versioned policy.
//
// Each rule has a PROPOSED value (the engineering default below), a rationale and the approver the department must name. None of these values
// is approved: no departmental order for kalyana mantapas, publications, religious education, goshalas, scholarships or affiliated institutions
// is on record. The approval mechanism is the Ministry pilot-rule path (src/pilot-rules.ts, family IN): a Ministry operator proposes a version
// with its parameters, a different reviewer recommends, and a third person with a current authority instrument records the DEPARTMENT's decision
// (order reference, date, issuing authority). This system never decides on the department's behalf.
//
// Which value applies (institutionalSettings below):
//   - an approved version recorded from a departmental order                → that version's parameters ("approved");
//   - an approved version recorded by synthetic accounts in local development → its parameters, labelled "approved-synthetic-fixture"
//     (used only to verify the mechanism locally; never production-eligible);
//   - otherwise the engineering default, labelled "demo-default" (development only).
// Production gate: in production no institutional capability can be activated and every write is refused (`institutional_rules_pending`)
// until every rule has a non-synthetic approved version for the temple's district. Demo defaults are never production policy.
import { departmental } from './rituals-policy.ts';
import type { RuleSource } from './rituals-policy.ts';

export const institutionalPolicyVersion = 'institutional-in-v1';

// The six opt-in capabilities. Each is its own per-temple module gate (the same two-person Ministry decision as every other module).
export const capabilityLabels = [['mantapa', 'Kalyana mantapa and programmes'], ['publications', 'Publications and permitted media'], ['education', 'Religious education'],
  ['goshala', 'Goshala'], ['scholarships', 'Scholarships'], ['affiliates', 'Affiliated hospitals and charities']] as const;
export const capabilities = capabilityLabels.map(([k]) => k);
export type Capability = typeof capabilityLabels[number][0];
export const isCapability = (v: unknown): v is Capability => typeof v === 'string' && (capabilities as string[]).includes(v);

// Fixed vocabularies (the rules choose subsets).
export const programmeKindLabels: [string, string][] = [['marriage', 'Marriage'], ['cultural', 'Cultural programme'], ['discourse', 'Religious discourse or satsang'], ['community', 'Community function']];
export const publicationKindLabels: [string, string][] = [['book', 'Book'], ['periodical', 'Periodical'], ['audio', 'Audio'], ['video', 'Video'], ['photo-set', 'Photographs'], ['other', 'Other']];
export const languageLabels: [string, string][] = [['kn', 'Kannada'], ['en', 'English'], ['sa', 'Sanskrit']];
export const mimeLabels: [string, string][] = [['application/pdf', 'PDF'], ['audio/mpeg', 'MP3 audio'], ['video/mp4', 'MP4 video'], ['image/jpeg', 'JPEG image'], ['image/png', 'PNG image']];
export const speciesLabels: [string, string][] = [['cow', 'Cow'], ['bull', 'Bull'], ['calf', 'Calf'], ['buffalo', 'Buffalo'], ['other', 'Other']];
export const sponsorModeLabels: [string, string][] = [['cash', 'Cash at the temple office'], ['upi', 'UPI (reference recorded)'], ['bank-transfer', 'Bank transfer (reference recorded)']];
export const payeeLabels: [string, string][] = [['institution', 'The school or college'], ['applicant', 'The applicant or guardian']];
export const disburseLabels: [string, string][] = [['bank-transfer', 'Bank transfer (simulated)'], ['cheque', 'Cheque (reference recorded)']];
export const affiliateKindLabels: [string, string][] = [['hospital', 'Hospital'], ['dispensary', 'Dispensary or clinic'], ['charity', 'Charitable trust'], ['school', 'School or vidyapeetha'], ['other', 'Other']];
// Notices (IN-15, pre-GCP batch 10): staff notices of pending work and devotee SMS (with recorded consent) about their own booking, application or certificate.
export const noticeChannelLabels: [string, string][] = [['in-app', 'In-app inbox'], ['sms', 'SMS (local simulator only in this build)']];
export const staffNoticeLabels: [string, string][] = [['hall_proposed', 'A hall or tariff awaits approval'], ['scheme_proposed', 'A scholarship scheme awaits approval'], ['card_draft', 'A public card awaits publishing'],
  ['certificate_proposed', 'A course certificate awaits a decision'], ['animal_event', 'A goshala death or transfer awaits confirmation'], ['application_verified', 'A verified application awaits an award decision'],
  ['award_disburse', 'An award awaits disbursement'], ['affiliate_review', 'An affiliated institution is due for review'], ['rights_lapsing', 'A media permission is about to lapse'], ['card_withdrawn', 'A public card was withdrawn automatically']];
export const devoteeNoticeLabels: [string, string][] = [['programme_confirmed', 'Programme booking confirmed'], ['programme_rescheduled', 'Programme rescheduled'], ['programme_cancelled', 'Programme cancelled (with any refund due)'],
  ['programme_refund', 'Refund paid'], ['application_decided', 'Scholarship application decided'], ['disbursement', 'Scholarship disbursed'], ['certificate_issued', 'Course certificate issued']];
export const operatedByLabels: [string, string][] = [['temple', 'Operated by this temple'], ['trust', 'Operated by the temple\'s trust'], ['partner', 'Independent partner']];

export type InstitutionalSettings = {
  hallLeadDays: number; hallAdvanceDays: number; hallBufferMinutes: number; advancePercent: number; refundFullDays: number; refundPartialPercent: number; blockOnBlackout: boolean; blockOnFestival: boolean; // IN-1
  programmeKinds: string[]; latestEndHour: number; maxProgrammesPerHallDay: number; culturalPublicListing: boolean;                                                                                     // IN-2
  publicationKinds: string[]; publicationLanguages: string[]; mediaRightsRequired: boolean; rightsMaxYears: number; maxMediaMb: number; mediaMimeTypes: string[];                                         // IN-3
  educationMinAge: number; guardianBelowAge: number; maxBatchSize: number; certificatePercent: number; certificateIndependent: boolean; studentRetentionDays: number;                                     // IN-4
  goshalaSpecies: string[]; deathConfirmedIndependently: boolean; transferNeedsApproval: boolean; feedLogDaily: boolean; vetReferenceOnly: boolean;                                                       // IN-5
  sponsorMinMinor: number; sponsorModes: string[]; sponsorPeriodMonths: number;                                                                                                                           // IN-6
  schemeIndependentApproval: boolean; maxAwardMinor: number; incomeCeilingMinor: number; windowMaxDays: number; awardsPerApplicantPerYear: number;                                                       // IN-7
  verifierIndependent: boolean; documentsRequired: number; guardianForMinors: boolean; applicantRetentionDays: number;                                                                                   // IN-8
  awardIndependent: boolean; budgetEnforced: boolean; payeeModes: string[]; disburseModes: string[];                                                                                                     // IN-9
  affiliateKinds: string[]; linkHttpsOnly: boolean; reviewEveryMonths: number; operatedByRequired: boolean; requireRegistrationRef: boolean;                                                             // IN-10
  clinicalDataBlocked: boolean; healthSystemLinkOnly: boolean;                                                                                                                                            // IN-11
  publishIndependent: boolean; publicLanguages: string[]; republishOnChange: boolean; publicPages: boolean;                                                                                              // IN-12
  contactRetentionDays: number; ministryShowsNames: boolean;                                                                                                                                              // IN-13
  ministryWindowDays: number;                                                                                                                                                                             // IN-14
  noticeChannels: string[]; staffNoticeEvents: string[]; devoteeNoticeEvents: string[]; noticeLookbackHours: number; rightsWarnDays: number; reviewWarnDays: number;                                   // IN-15
  mediaStorage: boolean; publicMediaDownload: boolean; mediaRetentionDays: number;                                                                                                                       // IN-16
};
type Spec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool'; locked?: true } | { type: 'list'; options: [string, string][]; minItems: number });
export type InstitutionalRule = { id: string; title: string; rule: string; rationale: string; approver: string; capability: Capability | 'all'; parameters: Partial<Record<keyof InstitutionalSettings, Spec>> };

const ids = (pairs: [string, string][]) => pairs.map(([k]) => k);
export const institutionalDefaults: InstitutionalSettings = {
  hallLeadDays: 2, hallAdvanceDays: 365, hallBufferMinutes: 60, advancePercent: 25, refundFullDays: 30, refundPartialPercent: 50, blockOnBlackout: true, blockOnFestival: true,
  programmeKinds: ids(programmeKindLabels), latestEndHour: 22, maxProgrammesPerHallDay: 3, culturalPublicListing: true,
  publicationKinds: ids(publicationKindLabels), publicationLanguages: ['kn', 'en', 'sa'], mediaRightsRequired: true, rightsMaxYears: 5, maxMediaMb: 200, mediaMimeTypes: ids(mimeLabels),
  educationMinAge: 6, guardianBelowAge: 18, maxBatchSize: 40, certificatePercent: 75, certificateIndependent: true, studentRetentionDays: 730,
  goshalaSpecies: ids(speciesLabels), deathConfirmedIndependently: true, transferNeedsApproval: true, feedLogDaily: true, vetReferenceOnly: true,
  sponsorMinMinor: 50_000, sponsorModes: ids(sponsorModeLabels), sponsorPeriodMonths: 12,
  schemeIndependentApproval: true, maxAwardMinor: 2_500_000, incomeCeilingMinor: 30_000_000, windowMaxDays: 90, awardsPerApplicantPerYear: 1,
  verifierIndependent: true, documentsRequired: 2, guardianForMinors: true, applicantRetentionDays: 1095,
  awardIndependent: true, budgetEnforced: true, payeeModes: ids(payeeLabels), disburseModes: ids(disburseLabels),
  affiliateKinds: ids(affiliateKindLabels), linkHttpsOnly: true, reviewEveryMonths: 6, operatedByRequired: true, requireRegistrationRef: true,
  clinicalDataBlocked: true, healthSystemLinkOnly: true,
  publishIndependent: true, publicLanguages: ['kn', 'en'], republishOnChange: true, publicPages: true,
  contactRetentionDays: 365, ministryShowsNames: false,
  ministryWindowDays: 90,
  noticeChannels: ['in-app', 'sms'], staffNoticeEvents: ids(staffNoticeLabels), devoteeNoticeEvents: ids(devoteeNoticeLabels), noticeLookbackHours: 72, rightsWarnDays: 30, reviewWarnDays: 14,
  mediaStorage: true, publicMediaDownload: true, mediaRetentionDays: 365,
};

const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const eo = 'Executive officer of each temple, within limits set by the ' + commissioner;
const health = commissioner + ', with the Department of Health and Family Welfare for hospitals and dispensaries';
const education = commissioner + ', with the Department of School Education or the education board for courses that lead to recognised qualifications';
const b = (label: string, locked = false): Spec => ({ label, type: 'bool', ...(locked ? { locked: true as const } : {}) });
const n = (label: string, min: number, max: number): Spec => ({ label, type: 'int', min, max });
const l = (label: string, options: [string, string][], minItems = 1): Spec => ({ label, type: 'list', options, minItems });

export const institutionalRules: InstitutionalRule[] = [
  { id: 'IN-1', title: 'Kalyana mantapa halls and bookings', capability: 'mantapa', approver: eo,
    rule: 'The executive officer proposes each hall (code, name, capacity and a tariff per booking); a different appointed administrator with a current authority instrument covering the amount approves it, and a tariff change is approved the same way. A booking is for one hall, one IST day and one time window; two bookings of one hall never overlap and keep a buffer between them. A booking is made a minimum number of days ahead and not further ahead than the limit, and is refused on a temple blackout day and during an approved or live festival unless the department allows it. The accountant records the advance (a share of the tariff) and the balance; the booking is confirmed once the advance is recorded. A cancellation refunds in full up to a set number of days before the booking, a share after that, and nothing on the day.',
    rationale: 'Halls are temple assets let for fees: independent tariff approval, no double booking and a refund rule applied from the record protect both the temple and the family.',
    parameters: { hallLeadDays: n('Book at least (days ahead)', 0, 90), hallAdvanceDays: n('Book at most (days ahead)', 30, 730), hallBufferMinutes: n('Buffer between bookings (minutes)', 0, 240),
      advancePercent: n('Advance (% of tariff)', 0, 100), refundFullDays: n('Full refund up to (days before)', 0, 120), refundPartialPercent: n('Refund after that (%)', 0, 100),
      blockOnBlackout: b('Refuse temple blackout days'), blockOnFestival: b('Refuse days of an approved or live festival') } },
  { id: 'IN-2', title: 'Marriage and cultural programmes', capability: 'mantapa', approver: eo,
    rule: 'A programme is a marriage, a cultural programme, a religious discourse or a community function held in a hall. Only the kinds the department allows are accepted; a programme must end by a set hour. Only a limited number of programmes use one hall on one day. A marriage is NEVER listed publicly and its family details are masked in lists and kept off the audit record; a cultural or discourse programme may be listed on the temple\'s public page after independent approval (IN-12).',
    rationale: 'Marriage is a private family event; cultural programmes are public. The line is drawn in the system, not left to the clerk.',
    parameters: { programmeKinds: l('Programme kinds accepted', programmeKindLabels), latestEndHour: n('Latest end (hour, IST)', 18, 24), maxProgrammesPerHallDay: n('Programmes per hall and day', 1, 6),
      culturalPublicListing: b('Cultural and discourse programmes may be listed publicly') } },
  { id: 'IN-3', title: 'Publications and permitted media', capability: 'publications', approver: eo,
    rule: 'The temple catalogues its publications and media (books, periodicals, audio, video, photographs). A media file is described by name, type, size and checksum; only the allowed types and sizes are accepted. Media may be published only with a recorded permission (rights holder, basis, date and an evidence reference) that is valid on the day of publication and not older than a set number of years; a permission that lapses withdraws the item from the public page.',
    rationale: 'Temples publish third-party material (scholars\' texts, devotional recordings, photographs of people). Publication follows a recorded right, not an assumption.',
    parameters: { publicationKinds: l('Kinds accepted', publicationKindLabels), publicationLanguages: l('Languages accepted', languageLabels), mediaRightsRequired: b('Recorded permission required for media'),
      rightsMaxYears: n('Permission valid for at most (years)', 1, 25), maxMediaMb: n('Largest file (MB)', 1, 2048), mediaMimeTypes: l('File types accepted', mimeLabels) } },
  { id: 'IN-4', title: 'Religious education', capability: 'education', approver: education,
    rule: 'A course has a title, language, teacher, a weekly schedule, a batch size and an age limit. Enrolment records the student; a student under the guardian age needs a guardian\'s name and phone, and nobody under the minimum age is enrolled. Teachers record attendance for each session. A completion certificate is issued only when the attendance share reaches the set percentage, and is approved by a person other than the teacher. Student details are erased after the retention period.',
    rationale: 'Classes for children need guardian consent, a record of attendance that certificates are computed from, and limited retention of children\'s data.',
    parameters: { educationMinAge: n('Minimum age', 3, 18), guardianBelowAge: n('Guardian needed below age', 5, 21), maxBatchSize: n('Batch size', 5, 200), certificatePercent: n('Attendance needed for a certificate (%)', 0, 100),
      certificateIndependent: b('Certificate approved by someone other than the teacher'), studentRetentionDays: n('Keep student details (days after the course)', 30, 3650) } },
  { id: 'IN-5', title: 'Goshala register', capability: 'goshala', approver: commissioner + ', with the Animal Husbandry department',
    rule: 'The goshala keeps a register of animals by temple-unique tag, species, sex, source and shed, with arrival, shed moves, transfers out and deaths recorded as events. A death or transfer is confirmed by a person other than the one who recorded it. Daily feed is logged per shed and a missing log is flagged. Veterinary and clinical details are NOT kept here: only an external reference to the veterinary record is held.',
    rationale: 'Livestock registers are audited assets; independent confirmation of deaths and transfers prevents silent loss, and clinical records stay with the veterinary service.',
    parameters: { goshalaSpecies: l('Species accepted', speciesLabels), deathConfirmedIndependently: b('Deaths and transfers confirmed independently'), transferNeedsApproval: b('Transfers out need approval'),
      feedLogDaily: b('Daily feed log expected'), vetReferenceOnly: b('Veterinary records stay outside (reference only)', true) } },
  { id: 'IN-6', title: 'Goshala sponsorship and produce', capability: 'goshala', approver: commissioner,
    rule: 'Devotees may sponsor the care of an animal or the goshala for a period; the accountant records the amount (not below a minimum) by cash, UPI or bank transfer, issues a numbered receipt and posts the journal. Produce (milk and dung) is logged per day and shed. Sponsor names and phones are masked in lists and erased after the retention period (IN-13).',
    rationale: 'Sponsorship is a donation by another name; it is receipted, journalled and kept private like every donation.',
    parameters: { sponsorMinMinor: n('Smallest sponsorship (paise)', 100, 100_000_000), sponsorModes: l('Receipt modes', sponsorModeLabels), sponsorPeriodMonths: n('Sponsorship period (months)', 1, 36) } },
  { id: 'IN-7', title: 'Scholarship schemes', capability: 'scholarships', approver: commissioner,
    rule: 'A scholarship scheme (name, eligibility, budget, largest award, application window) is proposed by the executive officer and approved by a different administrator with a current authority instrument covering the budget. Applications are accepted only inside the window and below the income ceiling; no applicant receives more than the limit of awards in a year.',
    rationale: 'A scheme is a commitment of temple money: independent approval, a fixed budget and a stated window keep it fair and auditable.',
    parameters: { schemeIndependentApproval: b('Scheme approved by someone other than the proposer'), maxAwardMinor: n('Largest award (paise)', 1000, 100_000_000), incomeCeilingMinor: n('Family income ceiling (paise a year)', 0, 1_000_000_000),
      windowMaxDays: n('Longest application window (days)', 7, 365), awardsPerApplicantPerYear: n('Awards per applicant a year', 1, 5) } },
  { id: 'IN-8', title: 'Scholarship applications and verification', capability: 'scholarships', approver: commissioner,
    rule: 'Applications record the applicant, a guardian for a minor, the school or college, the declared family income and references to the supporting documents (at least the required number). A different person verifies the documents. Applicant details are erased after the retention period; Ministry oversight never sees names.',
    rationale: 'Applicants are often children from poor families; the person who takes the application must not be the one who verifies it, and the data is kept briefly.',
    parameters: { verifierIndependent: b('Verified by someone other than the recorder'), documentsRequired: n('Documents required', 0, 6), guardianForMinors: b('Guardian recorded for a minor'), applicantRetentionDays: n('Keep applicant details (days)', 30, 3650) } },
  { id: 'IN-9', title: 'Awards and disbursement', capability: 'scholarships', approver: commissioner,
    rule: 'A verified application is awarded an amount (not above the scheme\'s largest award or what is left of its budget) by an administrator other than the verifier and the recorder, with a current authority instrument covering the amount. The accountant records the disbursement to the school or to the applicant by a mode the department allows (a simulated bank transfer in this system) and posts the journal; a disbursement can never exceed the award.',
    rationale: 'Money moves only after independent verification and award, within an approved budget, and is traceable to a reference.',
    parameters: { awardIndependent: b('Award by someone other than verifier and recorder'), budgetEnforced: b('Awards limited to the scheme budget'), payeeModes: l('Payees allowed', payeeLabels), disburseModes: l('Disbursement modes', disburseLabels) } },
  { id: 'IN-10', title: 'Affiliated hospitals and charities', capability: 'affiliates', approver: health,
    rule: 'Where the temple or its trust operates, or is affiliated with, a hospital, dispensary, school or charity, it keeps a record (kind, who operates it, registration reference, public link and a non-clinical summary of services). The public link must be https. A different person approves each record before it is shown, and every record is re-checked and re-approved within a set number of months or it is withdrawn from the public page.',
    rationale: 'A public link to a hospital is an implied endorsement; it must be accurate, operated by a named body, and kept current.',
    parameters: { affiliateKinds: l('Kinds accepted', affiliateKindLabels), linkHttpsOnly: b('Public links must be https'), reviewEveryMonths: n('Re-check every (months)', 1, 24), operatedByRequired: b('Who operates it is required'),
      requireRegistrationRef: b('Registration reference required') } },
  { id: 'IN-11', title: 'Clinical boundary', capability: 'affiliates', approver: health,
    rule: 'Clinical records (patients, diagnoses, treatment, admissions, test results, prescriptions) are held only in the designated health system of the hospital concerned. This system accepts no clinical data: any request carrying clinical fields is refused and evidenced, and the public page only links out to the institution\'s own site.',
    rationale: 'Temples are not health information custodians; mixing clinical data into a temple system creates legal and privacy exposure.',
    parameters: { clinicalDataBlocked: b('Clinical data refused', true), healthSystemLinkOnly: b('Public page links out only', true) } },
  { id: 'IN-12', title: 'Public publishing', capability: 'all', approver: eo,
    rule: 'Nothing reaches the public page directly from a working record. Staff prepare a public card (Kannada and English text) for a programme, publication, course, scheme or affiliated institution; a different person with publishing power approves it; editing or withdrawing the source (rescheduling or cancelling a programme, changing a link, a lapsed permission) withdraws the card until it is approved again. A temple whose capability is not active shows nothing.',
    rationale: 'What the public reads must have been seen by two people, in both languages, and must not outlive the facts behind it.',
    parameters: { publishIndependent: b('Approved by someone other than the author'), publicLanguages: l('Languages required', languageLabels), republishOnChange: b('Change withdraws the card until re-approved'), publicPages: b('Public page enabled') } },
  { id: 'IN-13', title: 'Personal data and retention', capability: 'all', approver: commissioner,
    rule: 'Family, sponsor, student and applicant contact details are masked in lists, kept off the audit record, erased after the retention period and never shown to the Ministry unless the department allows names.',
    rationale: 'Data minimisation for families, children and the poor.',
    parameters: { contactRetentionDays: n('Keep contact details (days)', 30, 3650), ministryShowsNames: b('Ministry readers see names') } },
  { id: 'IN-14', title: 'Ministry oversight', capability: 'all', approver: commissioner,
    rule: 'Ministry readers see, for temples in their state or district only, which capabilities are active and aggregate counts and amounts (bookings and hall use, publications published, courses and enrolments, animals by status, scheme budget committed and disbursed, affiliated institutions overdue for review) in a window around today. They see no personal details; a record outside their scope is refused.',
    rationale: 'Oversight needs volumes and exceptions, not personal data.',
    parameters: { ministryWindowDays: n('Window around today (days)', 7, 365) } },
  { id: 'IN-15', title: 'Notices to staff and devotees', capability: 'all', approver: commissioner,
    rule: 'Staff are told of work waiting for them (a hall, tariff or scheme to approve, a public card to publish, a certificate, a goshala death or transfer to confirm, an award to decide or disburse, an affiliate review or a media permission falling due, a card withdrawn automatically) in their in-app inbox and, where the department allows, by SMS. A family, organiser or guardian receives an SMS about their own programme booking, scholarship application or certificate only if they consented when the record was made; every SMS carries an unsubscribe link and nothing is sent after withdrawal. Notices carry the record number and dates, never income, documents, clinical or family details. Changes older than the look-back are not notified.',
    rationale: 'Pending approvals stall without a prompt, and families need to know about their own booking or award; consent and minimal content protect their privacy.',
    parameters: { noticeChannels: l('Staff notice channels', noticeChannelLabels), staffNoticeEvents: l('Staff notices sent', staffNoticeLabels, 0), devoteeNoticeEvents: l('Devotee SMS sent (with consent)', devoteeNoticeLabels, 0),
      noticeLookbackHours: n('Notify changes made within (hours)', 1, 720), rightsWarnDays: n('Warn before a media permission lapses (days)', 1, 180), reviewWarnDays: n('Warn before an affiliate review falls due (days)', 1, 90) } },
  { id: 'IN-16', title: 'Media file storage', capability: 'publications', approver: commissioner,
    rule: 'A catalogued publication may carry its media file. The file is kept in the department\'s private object storage (never on the public web server); its type is checked from its content and its size and SHA-256 must match the catalogue entry. Staff of the temple may download it. The public may download it only from a published public card of a cleared publication whose permission is current, if the department allows public download. A withdrawn publication\'s file is deleted after the retention period.',
    rationale: 'Rights-cleared media is part of the temple\'s outreach, but storage, public access and deletion are department decisions with copyright and storage-cost consequences.',
    parameters: { mediaStorage: b('Store media files'), publicMediaDownload: b('Public may download from a published card'), mediaRetentionDays: n('Delete a withdrawn publication\'s file after (days)', 0, 3650) } },
];
export const institutionalRuleIds = institutionalRules.map(r => r.id);
export const institutionalPending = institutionalRules.map(r => ({ id: r.id, rule: r.rule }));

export function validateInstitutionalParameters(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
  const rule = institutionalRules.find(r => r.id === ruleId);
  if (!rule) return { error: 'invalid_rule' };
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [key, spec] of Object.entries(rule.parameters) as [keyof InstitutionalSettings, Spec][]) {
    const v = raw[key], d = institutionalDefaults[key];
    if (v === undefined || v === '') { out[key] = d as never; continue; }
    if (spec.type === 'int') {
      const num = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,10}$/.test(v.trim()) ? Number(v.trim()) : NaN;
      if (!Number.isInteger(num) || num < spec.min || num > spec.max) return { error: 'invalid_parameters', field: key };
      out[key] = num;
    } else if (spec.type === 'bool') {
      if (v !== true && v !== false && v !== 'true' && v !== 'false') return { error: 'invalid_parameters', field: key };
      const value = v === true || v === 'true';
      if (spec.locked && !value) return { error: 'invalid_parameters', field: key };
      out[key] = value;
    } else {
      const list = (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(x => String(x).trim()).filter(Boolean);
      if (list.some(x => !spec.options.some(([k]) => k === x)) || new Set(list).size < spec.minItems) return { error: 'invalid_parameters', field: key };
      out[key] = [...new Set(list)];
    }
  }
  if (ruleId === 'IN-15' && !(out.noticeChannels as string[]).includes('in-app')) return { error: 'invalid_parameters', field: 'noticeChannels' };
  if (ruleId === 'IN-12' && !(out.publicLanguages as string[]).includes('en')) return { error: 'invalid_parameters', field: 'publicLanguages' };
  if (ruleId === 'IN-1' && (out.hallLeadDays as number) > (out.hallAdvanceDays as number)) return { error: 'invalid_parameters', field: 'hallLeadDays' };
  if (ruleId === 'IN-4' && (out.educationMinAge as number) > (out.guardianBelowAge as number)) return { error: 'invalid_parameters', field: 'educationMinAge' };
  return { parameters: out };
}

type ApprovedVersion = { rule: string; version: number; status: string; parameters?: Record<string, unknown>; synthetic?: boolean; decision?: { orderReference: string; orderDate: string; authority: string } };
export function institutionalSettings(approved: ApprovedVersion[], production: boolean) {
  const settings = { ...institutionalDefaults } as Record<string, unknown>;
  const sources: Record<string, RuleSource> = {};
  const missing: string[] = [];
  for (const rule of institutionalRules) {
    const v = approved.filter(x => x.rule === rule.id && x.status === 'approved').sort((a, c) => c.version - a.version)[0];
    const usable = v && (departmental(v) || !production);
    if (!v || !departmental(v)) missing.push(rule.id);
    if (usable) {
      const checked = validateInstitutionalParameters(rule.id, (v.parameters ?? {}) as Record<string, unknown>);
      if ('parameters' in checked) Object.assign(settings, checked.parameters);
      sources[rule.id] = { state: departmental(v) ? 'approved' : 'approved-synthetic-fixture', version: v.version, ...(v.decision ? { orderReference: v.decision.orderReference, orderDate: v.decision.orderDate, authority: v.decision.authority } : {}) };
    } else sources[rule.id] = { state: 'demo-default' };
  }
  return { settings: settings as InstitutionalSettings, sources, missing, productionReady: missing.length === 0, policy: { version: institutionalPolicyVersion,
    source: missing.length === 0 ? 'approved' as const : Object.values(sources).some(s => s.state !== 'demo-default') ? 'mixed' as const : 'demo-default' as const } };
}

// Role permissions (Identity & Access catalogue in src/roles.ts; no new roles and no new permissions). The role blueprint documents are not in
// the repository; this mapping is an engineering proposal listed for confirmation with IN-1 … IN-14.
export const institutionalPolicy = {
  version: institutionalPolicyVersion, timeZone: 'Asia/Kolkata',
  permissions: {
    // Executive officer: sets up halls, programmes, courses, schemes, affiliated institutions and the animal register, and authors public cards.
    configure: 'slot.configure',
    // An independent approver (policy approval with a current authority instrument; never the proposer or author): halls and tariffs, schemes,
    // awards (the authority's amount limit applies), certificates, deaths and transfers, and publication of public cards.
    approve: 'policy.approve',
    // Module supervisor: day-to-day operation (programme completion, goshala events, feed and produce, verification of applications).
    operate: 'module.tasks.assign',
    // Teachers (ritual lead or worker): attendance of their course sessions.
    teach: 'ritual.fulfil',
    // Accountant: recorded payments, refunds, sponsorship receipts and simulated disbursements.
    account: 'finance.reconcile',
    // Help desk: records scholarship applications.
    intake: 'support.request.route',
    // Readers of the temple's records (personal details are shown only to the full readers below).
    read: ['slot.configure', 'module.tasks.assign', 'policy.approve', 'finance.reconcile', 'ritual.fulfil', 'support.request.route', 'temple.operations.read', 'audit.read'],
    full: ['slot.configure', 'module.tasks.assign', 'policy.approve', 'finance.reconcile'],
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read'],
  },
} as const;

export type { RuleSource };

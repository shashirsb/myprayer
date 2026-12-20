// Devotee support and grievances (module 10, first slice) policy. Pilot defaults for local acceptance only: every value listed in
// `grievancePending` needs departmental confirmation before production. Lost property, helpline (telephone/IVR) integration, SMS or e-mail
// notifications and appeals are outside this slice.
export const grievancePolicyVersion = 'grievance-pilot-defaults-v1';

export type Lang = 'kn' | 'en';
export type Priority = 'urgent' | 'high' | 'normal';

export const grievancePolicy = {
  version: grievancePolicyVersion, source: 'pilot-default' as const,
  // Complaint categories (GR-1, DEMO DEFAULTS) with the default priority used to set the first response deadline at intake.
  categories: [
    ['darshan', 'Darshan and queues', 'ದರ್ಶನ ಮತ್ತು ಸರತಿ ಸಾಲು', 'normal'],
    ['seva', 'Seva bookings and tickets', 'ಸೇವೆ ಬುಕಿಂಗ್ ಮತ್ತು ಟಿಕೆಟ್', 'normal'],
    ['prasada', 'Prasada and food', 'ಪ್ರಸಾದ ಮತ್ತು ಊಟ', 'normal'],
    ['accommodation', 'Accommodation', 'ವಸತಿ', 'normal'],
    ['cleanliness', 'Cleanliness and facilities', 'ಸ್ವಚ್ಛತೆ ಮತ್ತು ಸೌಲಭ್ಯಗಳು', 'normal'],
    ['donations', 'Donations, hundi and receipts', 'ದೇಣಿಗೆ, ಹುಂಡಿ ಮತ್ತು ರಸೀದಿ', 'high'],
    ['staff-conduct', 'Conduct of temple staff', 'ದೇವಸ್ಥಾನದ ಸಿಬ್ಬಂದಿಯ ವರ್ತನೆ', 'high'],
    ['safety', 'Safety or access for elderly and disabled devotees', 'ಸುರಕ್ಷತೆ ಅಥವಾ ಹಿರಿಯರು/ವಿಕಲಚೇತನರ ಪ್ರವೇಶ', 'urgent'],
    ['other', 'Something else', 'ಇತರೆ', 'normal'],
  ] as [string, string, string, Priority][],
  // First response deadline by priority, in hours from intake (GR-2, DEMO DEFAULTS). Triage may change the priority, which resets the
  // deadline from the intake time.
  responseHours: { urgent: 24, high: 72, normal: 168 } as Record<Priority, number>,
  // Escalation (GR-4, DEMO DEFAULT): an unanswered case past its deadline is overdue for the supervisor who assigned it (and every help-desk
  // supervisor of the temple); past the deadline by this many hours it is also shown as escalated to the executive officer.
  escalateAfterHours: 48,
  // Intake (GR-3): the complaint text, an optional name and an optional phone or e-mail for a reply. Nothing else is asked.
  text: { minimum: 10, maximum: 2000 }, name: { maximum: 80 },
  channels: [['public-web', 'Temple public page'], ['help-desk', 'Temple help desk (in person)'], ['phone', 'Telephone call to the help desk'], ['letter', 'Letter or written note']] as [string, string][],
  outcomes: [['resolved', 'Resolved'], ['not-upheld', 'Looked into, not upheld'], ['referred', 'Referred to another office']] as [string, string][],
  // Private status check (GR-7): a 12-character access code issued with the reference; five wrong codes for one reference within 15 minutes
  // lock status checks for that reference for 15 minutes.
  statusCheck: { maxFailures: 5, windowMinutes: 15, lockMinutes: 15 },
  // Retention (GR-5, DEMO DEFAULT): the devotee's name and contact are erased this many days after the case is resolved; the complaint text,
  // response and resolution stay as part of the temple's record.
  retention: { contactDays: 180 },
  permissions: {
    // Help desk (helpdesk-operator): records complaints on a devotee's behalf, triages, assigns and reassigns, sees every case of the temple.
    route: 'support.request.route',
    // Decisions on lost property handed over by a second person and on blocking an abusive public source (support.request.decide): the help desk
    // as before, and the EO of an EO-final one-line temple, who gains no other help-desk power.
    decide: 'support.request.decide',
    // Grievance officer: responds to and resolves the cases assigned to them (case-bound assignment, as module 8 binds contractors' work).
    resolve: 'support.request.resolve',
    detail: ['support.request.read'],
    // Temple oversight readers: case metadata and overdue lists, never the complaint text or contact details.
    oversight: ['temple.operations.read', 'audit.read'],
    // Ministry: overdue cases and their audit history for temples in the assignment's state and (when set) jurisdiction (GR-6).
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read'],
  },
};
export type GrievancePolicy = typeof grievancePolicy;
export const categoryLabel = (id: string, lang: Lang = 'en') => {
  const c = grievancePolicy.categories.find(([x]) => x === id);
  return c ? (lang === 'kn' ? c[2] : c[1]) : id;
};

// Engineering defaults awaiting departmental confirmation (shown on the grievance pages; none is claimed as approved).
export const grievancePending: { id: string; rule: string }[] = [
  { id: 'GR-1', rule: 'Categories: nine demo categories (darshan and queues, seva and tickets, prasada and food, accommodation, cleanliness and facilities, donations and receipts, staff conduct, safety and access, other), each with a default priority.' },
  { id: 'GR-2', rule: 'Response deadlines: first response due 24 hours (urgent), 72 hours (high) or 7 days (normal) after intake; triage may change the priority, which resets the deadline from the intake time.' },
  { id: 'GR-3', rule: 'Roles (pilot mapping): the help desk (helpdesk-operator, support.request.route) records complaints on a devotee\'s behalf, triages and assigns; a grievance officer (support.request.resolve, case-bound assignment) responds and resolves only cases assigned to them; executive officers and auditors see case metadata and overdue lists without complaint text or contact details.' },
  { id: 'GR-4', rule: 'Escalation: an unanswered case past its deadline is overdue for the supervisor who assigned it and for the temple help desk; 48 hours past the deadline it is shown as escalated to the executive officer. No notifications are sent in this slice.' },
  { id: 'GR-5', rule: 'Retention: the devotee\'s name and contact are erased 180 days after resolution; complaint text, response and resolution are kept with the temple record. Personal data is never written to the audit chain or the reporting mart.' },
  { id: 'GR-6', rule: 'Oversight: Ministry readers with state or jurisdiction oversight see, for temples in their scope only, counts, overdue cases (reference, category, priority, dates, status, roles) and their audit history; never complaint text, contact details, internal notes or responses.' },
  { id: 'GR-7', rule: 'Private status: the reference is predictable; status and the public response are shown only with the 12-character access code issued at intake; five wrong codes within 15 minutes lock the reference for 15 minutes.' },
  { id: 'GR-8', rule: 'Languages: Kannada and English intake; the Kannada wording of the public page is an engineering draft that needs departmental language review.' },
];

// Calendar and ritual fulfilment (module 11, first slice) policy. Pilot defaults for local acceptance only: every value listed in
// `ritualsPending` needs departmental confirmation before production. Agama or sampradaya qualifications of priests, festival (utsava)
// calendars, panchanga-driven dates, devotee notifications, priest remuneration and cross-temple priest pools are outside this slice.
export const ritualsPolicyVersion = 'rituals-pilot-defaults-v1';

export const ritualsPolicy = {
  version: ritualsPolicyVersion, source: 'pilot-default' as const,
  // All dates and times are Asia/Kolkata wall-clock (IST, UTC+05:30, no daylight saving) (CR-2).
  timeZone: 'Asia/Kolkata',
  // Start times in 5-minute steps; a ritual lasts 15 to 480 minutes and ends on the day it starts (CR-2).
  minuteStep: 5, duration: { minimum: 15, maximum: 480, default: 60 },
  // Scheduling horizon from today (CR-2) and the bounded recurrence (CR-3).
  horizonDays: 90, maxOccurrencesPerSeries: 31,
  repeats: [['once', 'Once'], ['daily', 'Every day until'], ['weekly', 'Every week on the chosen weekdays until']] as [string, string][],
  weekdays: [['1', 'Mon'], ['2', 'Tue'], ['3', 'Wed'], ['4', 'Thu'], ['5', 'Fri'], ['6', 'Sat'], ['0', 'Sun']] as [string, string][],
  // Whole-day temple blackouts (CR-4): declared up to a year ahead with a category and a reason.
  blackoutHorizonDays: 365,
  blackoutCategories: [['grahana', 'Grahana (eclipse) closure'], ['shuddhi', 'Shuddhi or samprokshana'], ['festival-closure', 'Festival closure for regular sevas'],
    ['repairs', 'Repairs or renovation'], ['administrative', 'Administrative or court direction'], ['other', 'Other']] as [string, string][],
  // No preparation or travel buffer between two rituals of the same priest (CR-6).
  priestBufferMinutes: 0,
  // Fulfilment can be recorded from the start time until this many days after the end (CR-7).
  fulfilmentWindowDays: 7,
  cancelCategories: [['priest-unavailable', 'Priest unavailable'], ['temple-closure', 'Temple closure'], ['scheduled-in-error', 'Scheduled in error'],
    ['devotee-request', 'Devotee request'], ['other', 'Other']] as [string, string][],
  permissions: {
    // The ritual lead schedules, assigns priests and cancels (CR-1, CR-5, CR-8).
    schedule: 'ritual.schedule.propose', assign: 'ritual.schedule.propose', cancel: 'ritual.schedule.propose',
    // Fulfilment by the assigned priest, or by the ritual lead on their behalf with a note (CR-7).
    fulfil: 'ritual.fulfil',
    // Temple blackout dates are part of the temple's slot configuration, set by the executive officer (CR-4).
    blackout: 'slot.configure',
    // Temple-side readers of the whole calendar.
    read: ['ritual.schedule.propose', 'slot.configure', 'temple.operations.read', 'audit.read'],
    // Ritual workers read only the occurrences assigned to them (CR-10).
    assigned: ['ritual.work.read'],
    // Ministry: read-only counts and occurrence lists for temples inside the assignment's state and (when set) jurisdiction (CR-9).
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read'],
  },
};
export type RitualsPolicy = typeof ritualsPolicy;

// Engineering defaults awaiting departmental confirmation (shown on the calendar pages; none is claimed as approved).
export const ritualsPending: { id: string; rule: string }[] = [
  { id: 'CR-1', rule: 'Scheduling: the ritual lead (ritual.schedule.propose) schedules occurrences of the temple\'s own sevas that are approved in the catalogue (a local offering approved by the jurisdictional Ministry reviewer, or an adopted statewide definition that is still published). A tariff or an active ticketing module is not needed, because temple-scheduled rituals are performed whether or not devotees book.' },
  { id: 'CR-2', rule: 'Time: Asia/Kolkata wall-clock dates and times; start in 5-minute steps; 15 to 480 minutes, ending on the same day; never in the past; at most 90 days ahead.' },
  { id: 'CR-3', rule: 'Recurrence: once, daily, or weekly on chosen weekdays until an end date, at most 31 occurrences per series within the 90-day horizon. Blackout days are skipped and listed; if the same seva already has an occurrence at the same start on any day, the whole series is refused.' },
  { id: 'CR-4', rule: 'Blackout dates: the executive officer (slot.configure) declares a whole-day temple blackout with a category and reason, up to a year ahead; refused while rituals are still scheduled that day (cancel them first); lifted with a reason.' },
  { id: 'CR-5', rule: 'Priest eligibility: any person whose current assignment at the same temple carries ritual.fulfil (ritual worker or ritual lead) and stays valid until the ritual ends. No agama, sampradaya or seva-specific qualification is checked. The ritual lead may assign themselves.' },
  { id: 'CR-6', rule: 'Overlap: a priest never holds two rituals at the same temple whose times overlap; no preparation or travel buffer (0 minutes). Overlap with another temple is not checked (each temple is a separate tenant).' },
  { id: 'CR-7', rule: 'Fulfilment: recorded once by the assigned priest, or by the ritual lead on their behalf with a note, from the start time until 7 days after the end; never edited. Rituals past their end with no outcome are listed as overdue.' },
  { id: 'CR-8', rule: 'Cancellation: by the ritual lead with a category and reason while the ritual is scheduled; it frees the priest and the seva time. Devotee bookings or tickets for that seva are not changed by this slice.' },
  { id: 'CR-9', rule: 'Oversight: Ministry readers with state or jurisdiction oversight see, read-only and for temples in their scope only, counts of scheduled, unassigned, fulfilled, cancelled and overdue rituals, blackout days by category, and the occurrence list without priest identities or free-text reasons.' },
  { id: 'CR-10', rule: 'Ritual workers see only the rituals assigned to them; the ritual lead, executive officer, temple operations readers and auditors see the whole temple calendar.' },
];

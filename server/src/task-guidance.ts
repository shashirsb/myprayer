// Orientation for the selected module. Never infer approval, ownership or completion from the URL.
const topics: Record<string, string> = {
  catalogue: 'Start with a darshan or seva. Check its approval, price and available times.',
  settings: 'Check which services are enabled before changing the catalogue.',
  slots: 'Check the date, start time and number of places for each offering.',
  counter: 'Use the hold reference to find the sale and check its payment and ticket status.',
  'counter/tills': 'Check the counter and shift. The opening float is the cash handed to the cashier before sales.',
  reprints: 'Match the original ticket to the request and check why a replacement is needed.',
  gate: 'Check the ticket and time slot. Wait for the admission result before admitting anyone.',
  'gate/exceptions': 'Compare the scan result with the reason for the exception.',
  refunds: 'Match the request to its payment and check whether money has already been returned.',
  finance: 'Compare collections and refunds with the settlement for the same day and counter.',
  donations: 'Find a receipt by date and number. Check the fund and amount on the receipt.',
  'donations/reconcile': 'Match receipts to a bank deposit. Investigate differences before closing the deposit.',
  'donations/corrections': 'Find the original receipt and review previous corrections before requesting another.',
  'donations/certificates': 'Check the donor and receipt details on the certificate.',
  'donations/ledger': 'Follow the receipt through the journal to its deposit or correction.',
  hundi: 'Match the box code and seal. Check whether a count is already in progress.',
  'hundi/valuables': 'Match each item to its opening and confirm who has custody.',
  accommodation: 'Check arrivals, departures and current stays for the selected date.',
  'accommodation/setup': 'Check facilities, room types and capacity. Paid rooms also need an approved rate.',
  'accommodation/housekeeping': 'Find the room and check whether it needs cleaning, inspection or release.',
  prasada: 'Check the service time and how many portions remain on the coupon.',
  'prasada/setup': 'Check the offering, approved price and stock for the service date.',
  kitchen: 'Choose the meal and date. Compare the planned quantity with the available ingredients.',
  stores: 'Match deliveries to the approved purchase request, quantities and supplier lots.',
  procurement: 'An indent is a purchase request. Check its budget, quotations and approval before placing an order.',
  assets: 'Find the asset by tag or name. Check its custodian and any open repairs.',
  rituals: 'Choose the date and service. Check the priest assignment and any schedule conflicts.',
  governance: 'Open the meeting, resolution or case. Check the latest decision and follow-up deadline.',
  staffing: 'Choose the worker and date. Check the assigned shift before reviewing attendance.',
  sanitation: 'Choose the area and shift. Check the round, inspection result and any outstanding clean-up.',
  institutions: 'Choose the service first, then open the relevant hall, programme, course or application.',
  oversight: 'Open a flag to see the issue, responsible officer, deadline and evidence of corrective work.',
  tenders: 'Find the tender by reference. Check its stage and deadline before reviewing a bid or award.',
  heritage: 'Match the register entry to the item. Check custody, valuation and the latest handover.',
  festivals: 'Choose a festival and check its approval, assigned shifts and unresolved incidents.',
  amenities: 'Find the service point. Match the claim token before returning an item or deposit.',
  estate: 'Start with the property. Check its lease, rent due and receipts for the period.',
  grievances: 'Find a complaint by reference. Check who owns it, the latest response and the due date.',
  devotee: 'Find the booking or service. Review the latest change before assisting the devotee.',
  devices: 'Choose the counter and check its assigned printer or gate device.',
  policies: 'Check which version is in force and when the next approved change takes effect.',
  'hospitality-accounts': 'Match a booking or coupon to its payments, deposits and refunds.',
  modules: 'Check the requested change, dependencies and outstanding approvals for the temple.',
  access: 'Check the selected role, scope and permissions. Use My assignment to change roles.',
  staff: 'Check the current assignment and its dates before requesting a change.',
  audit: 'Search by reference and follow events in time order to see who did what.',
  'audit/lineage': 'Start with one reference and follow related transactions back to their source.',
  'audit/funds': 'Trace a receipt or count to its deposit, adjustment or review.',
  'audit/hospitality': 'Trace a booking or meal coupon to its payment and service.',
  registry: 'Find the temple and check the proposed changes against its current registration.',
  districts: 'Choose a district and temple to review inspections and outstanding issues.',
  funds: 'Compare receipts, counts and deposits for the selected temple and date.',
  hospitality: 'Choose a temple to review room bookings, meals and exceptions.',
  'modules/inspections': 'Check the assigned inspection and outstanding follow-up.',
  'modules/finance': 'Check the temple and period before reviewing financial evidence.',
  'modules/performance': 'Compare service indicators within your assigned jurisdiction.',
  'modules/governance': 'Review the case, its current decision and the next deadline.',
  'oversight/visits': 'Check the temple, scheduled date and reason for each visit.',
  'oversight/exports': 'Check the evidence scope and approval status before downloading.',
  'oversight/rules': 'Compare the proposed threshold and escalation period with the current rule.',
  'devotee/revisions': 'Review the change and affected bookings before deciding.',
  'devotee/rules': 'Check the rule version and pending departmental decisions.',
  'hospitality/rules': 'Check the approval and effective date of each accommodation and meal rule.',
  'catalogue/statewide': 'Find a statewide definition and check which version applies to the temple.',
  'registry/onboard': 'Check for an existing temple before entering its registration details.',
  'oversight/flags': 'Check the severity, responsible officer and deadline before reviewing a response.',
};

export function orientation(path: string, active: { role: string; permissions: string[] }) {
  const [, area, ...parts] = path.split('?')[0].split('/');
  const key = area === 'audit' ? ['audit', ...parts].join('/') : parts.join('/');
  if (!key || !['temple', 'ministry', 'audit'].includes(area)) return '';
  if (area === 'ministry') {
    if (key === 'registry' || key === 'modules') {
      if (active.permissions.includes('registry.approve')) return 'Review a proposal from a different officer. Confirm the temple and proposed change before deciding.';
      if (active.permissions.includes('registry.propose')) return 'Check the temple request and dependencies. A different registry officer reviews your proposal.';
    }
    if (parts[0] === 'catalogue') return 'Check submitted offerings and statewide definitions for your jurisdiction.';
  }
  if (key === 'accommodation/housekeeping' && active.role === 'housekeeper') return 'Find your room task. Report cleaning complete when the room is ready for inspection.';
  if (key === 'grievances' && active.permissions.includes('support.request.resolve')) return 'Open an assigned complaint. Read its history before responding or recording a resolution.';
  const topic = [key, parts.slice(0, 2).join('/'), area === 'audit' ? area : parts[0]].find(k => Object.hasOwn(topics, k));
  return topic ? topics[topic] : '';
}

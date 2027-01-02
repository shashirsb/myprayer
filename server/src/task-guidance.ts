import { holdsRole } from './roles.ts';
// Orientation for the selected module. Never infer approval, ownership or completion from the URL.
const topics: Record<string, string> = {
  'assistive-helpers': 'Compare suggestions with the original records. Check duplicates before accepting or overriding a suggestion.',
  'bank-reconciliation': 'Choose the bank statement and period. Review unmatched entries before confirming a match.',
  'festival-extensions': 'Choose the festival and check calendar conflicts, communications and temporary counter activity.',
  'governance-automation': 'Check the reporting period, account mapping and outstanding payroll exceptions.',
  'heritage-records': 'Find the register or appraisal reference. Review the supporting evidence before changing custody or value.',
  'identity-lifecycle': 'Check the current assignment and pending responsibilities before transferring or ending access.',
  notices: 'Read the latest notice and check its linked record for outstanding work.',
  receipts: 'Match the receipt number and payment status before issuing another copy.',
  'ritual-materials': 'Ask Stores for the ritual\'s materials, issue them to the priest, confirm what arrived, record what was used, and check any return.',
  'ritual-day': 'Check which rituals need bookings opened, an exception settled or a decision from the Executive Officer.',
  'ritual-operations': 'Check the service date, required materials and outstanding priest statements.',
  'sanitation-reports': 'Choose the report and the period. Download the CSV or print it in English or Kannada.',
  'sanitation-dashboard': 'Check overdue rounds, open hazards and restricted water points first.',
  'sanitation-locations': 'Choose the area and check scheduled rounds, inspection history and unresolved issues.',
  'tender-market': 'Check the bid deadline and submission requirements before preparing a bid.',
  'assets/lifecycle': 'Find the asset and check its tag, service schedule, valuation and pending transfer.',
  'devotee/stay-desk': 'Check overdue arrivals first. Open the booking to review deposits and linen.',
  'devotee/queue': 'Choose the service area and check the next waiting token.',
  'devotee/giving': 'Match the gift or pledge reference to its payment and outstanding commitments.',
  'devotee/waitlist': 'Check the slot date and the current offer before promising a place.',
  'devotee/guest-documents': 'Confirm the booking and the reason for accessing a guest document.',
  catalogue: 'Start with a darshan or seva. Check its approval, price and available times.',
  settings: 'Check which services are enabled before changing the catalogue.',
  slots: 'Check the date, start time and number of places for each offering.',
  counter: 'Use the sale reference to find the sale and check its payment and ticket status.',
  'counter/tickets': 'Choose a counter and save the tickets its cashier can sell. Other counters stay unchanged.',
  'counter/tills': 'Check the counter and shift. The opening float is the cash handed to the cashier before sales.',
  'seva-list': 'Pick the day, then read each devotee’s name, gothra, nakshatra and rashi for the sankalpa. These are personal details: use them for the sankalpa only.',
  reprints: 'Match the original ticket to the request and check why a replacement is needed.',
  'ritual-reports': 'Pick a report and the days, then read the figures. Print it for the file or download it for Excel. Free and sponsored places are never income, and a devotee\'s sankalpa details appear only in the priest\'s list.',
  'heritage-reports': 'Pick a report and the days, then read the figures. Print it for the file or download it for Excel. A value that is not recorded shows as Not recorded and is never counted as zero. Donor names do not appear.',
  'heritage-dashboard': 'What needs a person today: items overdue for return, decisions waiting, open loss or theft reports, unresolved discrepancies, items with no value, overdue inspections and insurance ending soon. Each line names who acts.',
  'ritual-dashboard': 'What needs a person today: rituals stopped by an exception, rituals with no priest, decisions waiting for the Executive Officer and bookings with no recorded outcome. Each line says who acts.',
  'stores-reports': 'Pick a report and the days, then read the figures. Print it for the file or download it for Excel. Supplier bank details never appear.',
  'stores-dashboard': 'What needs a person today: deliveries waiting for a second count, requests waiting, write-offs, items below minimum, stock past its date and invoices that do not match. Each line says who acts.',
  'food-reports': 'Pick a report and the days, then read the figures. Print it for the file or download it for Excel. No devotee names or phone numbers appear.',
  'food-dashboard': 'What needs a person today: batches waiting for release, batches on hold, uncollected coupons, and food registration. Each line says who acts.',
  'stay-reports': 'Pick a report and the days, then read the figures. Print it for the file or download it for Excel. Guest names and phone numbers are masked.',
  'fund-reports': 'Pick a report and the days, then read the figures. Print it for the file or download it for Excel. Every figure comes from the records of this temple only; no donor is named.',
  'ticket-reports': 'Pick the days, then read who was let in, how many places were used, what each counter collected, and any gate exceptions and reprints. Every figure is a count of the records of this temple only.',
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
  'quotation-file': 'This is the supplier paper kept with a quotation or an emergency purchase. Only people who work on purchasing can open it.',
  procurement: 'An indent is a purchase request. Check its budget, quotations and approval before placing an order.',
  assets: 'Find the asset by tag or name. Check its custodian and any open repairs.',
  rituals: 'Choose the date and service. Check the priest assignment and any schedule conflicts.',
  'deity-visits': 'See which deity is free on which day. Book, take the payment, send the deity out and record its return.',
  governance: 'Open the meeting, resolution or case. Check the latest decision and follow-up deadline.',
  verification: 'Compare the reference and details with the original request. One verifier checks it before the Executive Officer decides.',
  users: 'Find someone by name, phone or role. Open Change roles on a person to add or remove roles, or Add a person for someone new.',
  'transfers': 'The Executive Officer of the temple a person leaves offers the transfer; the Executive Officer of the temple they join accepts or rejects it. Each transfer has one reference and stays listed.',
  'people-reports': 'Pick a report, then download it as CSV or print it. Each one reads the staff list and the activity record of this temple; nothing here changes anything.',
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
  counters: 'Create a counter and put a worker on it. When a worker closes their counter, count the cash they hand you and confirm it.',
  'upi-setup': 'Check the active set-up and its last connection test. Only test keys from the temple’s own Razorpay account are accepted.',
  'upi-readiness': 'Find temples with no active UPI set-up or a failed connection test, and follow up with their Executive Officer.',
  policies: 'Check which version is in force and when the next approved change takes effect.',
  'hospitality-accounts': 'Match a booking or coupon to its payments, deposits and refunds.',
  reports: 'Choose the module, transaction types and dates. Check the first and last number and the totals before you print the PDF.',
  profile: 'Check the temple\'s current details. To correct one, ask with a reason: the District Commissioner decides, and the earlier values are kept.',
  modules: 'Check the requested change, dependencies and outstanding approvals for the temple.',
  access: 'Check the selected role, scope and permissions. Use My assignment to change roles.',
  staff: 'Use People added to propose a role. Track verification and approvals in Roster requests.',
  audit: 'Search by reference and follow events in time order to see who did what.',
  'audit/lineage': 'Start with one reference and follow related transactions back to their source.',
  'audit/funds': 'Trace a receipt or count to its deposit, adjustment or review.',
  'audit/hospitality': 'Trace a booking or meal coupon to its payment and service.',
  registry: 'Find the temple and check the proposed changes against its current registration.',
  districts: 'Choose a district and temple to review inspections and outstanding issues.',
  approvals: 'Check each temple request, then approve or decline it. You are the only Ministry officer, so your decision is final.',
  'first-hires': 'Check the Executive Officer’s approval, the temple and the role before deciding requests in your district.',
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
    if (parts[0] === 'catalogue') {
      if (active.permissions.includes('catalogue.offering.review')) return 'Check the temple, service type and submission history. The temple approves its own prices.';
      return 'Check the statewide definition and its current version before publishing changes.';
    }
    if (Object.hasOwn(ministryTopics, key)) return ministryTopics[key];
  }
  if (area === 'temple') {
    const can = (p:string) => active.permissions.includes(p);
    if (holdsRole(active, 'ticketing-supervisor') && key === 'counter' && !can('ticket.issue'))
      return 'Ask the cashier for the full sale reference. Check the payment before requesting a refund or reprint.';
    if (key === 'catalogue') {
      if (can('tariff.approve') && !can('catalogue.offering.submit')) return 'Review prices proposed by another person. The Executive Officer submits approved offerings for Ministry review.';
      if (can('tariff.propose') && !can('device.manage')) return 'Propose a price for each offering. After approval, submit it for Ministry review and open slots. The Ticketing Supervisor assigns tickets to counters.';
      if (can('tariff.propose')) return 'Propose a price. After approval and listing, open a slot and assign the ticket to a counter.';
    }
    if (key === 'verification') return can('tariff.approve')
      ? 'Check who needs to verify each request before you can decide it.'
      : 'Check the evidence before forwarding the request to the Executive Officer for a decision.';
    if (key === 'staff') {
      if (can('photo.enroll')) return 'Match the staff sign-in name to the photo enrollment reference before saving. The staff member must sign in again to verify their face.';
      if (can('roster.confirm')) return 'Verify the person, role and counter. Confirm the request to send it to the Executive Officer.';
      if (can('staff.assignment.approve')) return 'Check the person, role and location before approving access. Review the request history for any further approvals.';
      if (can('staff.account.create')) return 'Create the sign-in first. Then propose a role and counter so the new cashier can start after approval.';
    }
    if (key === 'refunds' && can('finance.reconcile') && !can('ticket.lookup')) return 'Review refund progress here. Open Reconcile collections for captured payments without a booking.';
    const advice = duties[key]?.find(([permission]) => active.permissions.includes(permission));
    if (advice) return advice[1];
  }
  if (key === 'accommodation/housekeeping' && holdsRole(active, 'housekeeper')) return 'Find your room task. Report cleaning complete when the room is ready for inspection.';
  if (area === 'temple' && key === 'grievances' && active.permissions.includes('support.request.resolve')) return 'Open an assigned complaint. Read its history before responding or recording a resolution.';
  const topic = [key, parts.slice(0, 2).join('/'), area === 'audit' ? area : parts[0]].find(k => Object.hasOwn(topics, k));
  return topic ? topics[topic] : '';
}


// The same module has different work on the Ministry side.
const ministryTopics: Record<string, string> = {
  flags: 'Check who owns each open flag and when a response is due.',
  case: 'Check for an existing case before recording a new one. Include the reference and next review date.',
  order: 'Confirm the order reference and deadline so the temple can track compliance.',
  inspection: 'Confirm the temple and inspection date. Record findings that need follow-up.',
  funds: 'Check collections and outstanding reconciliation alerts for the selected temple.',
  hospitality: 'Review room availability and meal service issues for the selected temple.',
  stores: 'Compare pending requests and deliveries by temple. Check lots with unreconciled balances.',
  rituals: 'Compare upcoming services, unassigned priests and overdue rituals by temple.',
  governance: 'Check cases awaiting review or decision and follow up overdue findings.',
  institutions: 'Compare active services, outstanding reviews and rule decisions by temple.',
  oversight: 'Start with overdue responses and escalated flags. Open a count to see the affected records.',
  tenders: 'Check tender competition, awards and delayed works milestones by temple.',
  heritage: 'Check overdue returns, unresolved discrepancies and insurance gaps by temple.',
  festivals: 'Check live festivals for critical incidents, held zones and overdue reviews.',
  amenities: 'Check service points for unclaimed items, disputed handovers and overdue exits.',
  sanitation: 'Look for missed rounds, overdue corrective work and rooms still on hold.',
  estate: 'Compare overdue rent demands and reconciliation exceptions by temple.',
  grievances: 'Review overdue complaints and escalation counts for temples in your jurisdiction.',
  assets: 'Check overdue work orders, missing custodians and verification discrepancies by temple.',
};

// Prefer the current assignment's capabilities over job titles. These cues
// explain the entry point only. The module decides which actions are allowed.
const duties: Record<string, [string, string][]> = {
  donations: [
    ['donation.receipt.issue','Choose the fund and confirm the amount. Check for an existing receipt before collecting the donation.'],
    ['finance.reconcile','Match receipts to the day’s deposits. Review differences before closing the collection.'],
  ],
  hundi: [['hundi.count.record','Check the seal and opening record before counting. Record the witnessed total against the correct box.']],
  kitchen: [
    ['meal.stock.record','Check today’s meal plan and available ingredients. Record what you prepare so the counter knows how many portions it can serve.'],
    ['meal.fulfil','Check the meal and remaining portions before serving a valid coupon.'],
  ],
  estate: [
    ['estate.rent.collect','Match the property and tenant to the outstanding rent. Check earlier receipts before collecting payment.'],
    ['estate.lease.record','Check the property, tenant and lease dates before recording the terms for review.'],
  ],
  sanitation: [
    ['contract.payment.approve','Compare the invoice to the completed rounds and evidence before deciding payment.'],
    ['contract.invoice.record','Match the contractor’s invoice to completed work before sending it for approval.'],
  ],
  heritage: [
    ['asset.valuation.record','Confirm the item and its register number before recording the appraisal and supporting evidence.'],
    ['asset.custody.record','Match the register entry to the item and its current custodian before recording a handover.'],
  ],
  governance: [['governance.case.sign','Check the case reference, decision and supporting records before signing.']],
  oversight: [['oversight.flag.respond','Open the outstanding flag and check its deadline. Record the corrective action and evidence for the reviewer.']],
  'accommodation/setup': [['room.block.approve','Check the room and affected dates before deciding whether to take it out of service.']],
  'prasada/setup': [['meal.stock.record','Check existing allocations before changing stock so the counter sees the correct availability.']],
  accommodation: [
    ['room.checkin', 'Open Arrivals to check in a confirmed booking. For a guest leaving today, open Departures.'],
    ['room.ready.release', 'Check room blocks and open Housekeeping to inspect rooms before releasing them.'],
  ],
  'accommodation/housekeeping': [['room.ready.release','Check the cleaning record and inspect the room before releasing it as ready.']],
  stores: [
    ['purchase.request.raise', 'Choose New purchase request, pick the kind of purchase, then enter the item, quantity and date needed. Another officer reviews it.'],
    ['stores.receipt.record', 'Open an approved purchase request. Match the delivery, supplier lot and accepted quantity.'],
  ],
  refunds: [
    ['refund.approve', 'Match the amount and reason to the payment. Approval cancels the booked tickets and starts the payout.'],
    ['refund.request', 'Find the original payment. Check existing refund requests before submitting another.'],
  ],
  devices: [
    ['device.register','Register the counter, printer or gate device, then assign the printer to its counter. The cashier sees the printer status on their own desk.'],
    ['device.manage','Choose a counter and assign its printer and tickets. Register any missing counter or printer first.'],
  ],
  catalogue: [
    ['tariff.approve','Review proposed prices. Once a local offering is ready, submit it for Ministry review.'],

  ],
  'counter/tills': [
    ['ticket.issue','Count the opening cash from your supervisor and accept it before collecting cash. At shift end, count and hand back the cash.'],
    ['staff.session.end','Choose the cashier and counter, issue opening cash and wait for the cashier to accept. Receive the cash at shift end.'],
    ['finance.reconcile','Review closed tills and reconcile collections against payments.'],
    ['adjustment.approve','Review differences between the cash counted and the expected balance before deciding.'],
  ],
  counter: [
    ['ticket.issue', 'Choose a ticket, quantity and payment method. Resume pending sales before collecting money again.'],
    ['ticket.print', 'Find the paid sale and check its print history before printing or requesting a replacement.'],
    ['device.manage','Use Assign tickets to choose what each counter sells. In Devices, assign a printer. In Cash tills, issue opening cash.'],
  ],
  'gate/exceptions': [
    ['admission.exception.record','Select the scan and give the reason. Wait for admission approval before letting the visitor through.'],
    ['admission.exception.approve','Check the ticket time and reason. Approval admits one visitor immediately.'],
  ],
  rituals: [
    ['ritual.schedule.propose','Check the service date and priest availability before scheduling a ritual.'],
    ['ritual.fulfil','Open your assigned service for the day. Record fulfilment after it takes place.'],
  ],
  assets: [
    ['work.order.assign','Review open faults and assign work to an available maintenance worker.'],
    ['work.order.certify','Compare the submitted work with the order and evidence before certifying completion.'],
    ['work.order.submit','Choose the assigned order and attach evidence of completed work for certification.'],
    ['work.order.complete','Open your assigned work order. Record the repair and supporting evidence for review.'],
  ],
  tenders: [
    ['tender.evaluate','Check the evaluation deadline and declare any conflict before reviewing eligible bids.'],
    ['tender.award','Review the evaluation report and award conditions before making a decision.'],
    ['tender.draft','Check the requirement and estimate before preparing a draft for sanction.'],
  ],
  staffing: [['staff.assignment.propose','Check the worker, reporting position and assignment dates before proposing a change.']],
  prasada: [['meal.fulfil','Find the coupon and check how many portions remain before serving.']],
  grievances: [['support.request.route','Check the complaint and its location. Route it to the responsible officer.']],
};

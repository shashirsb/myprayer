// A stage can have alternative actions. Their availability always comes from
// the rendered record. The note explains what to check before acting.
export function registerWorkflows(path) {
  path('Service point', 'Check the location, opening hours and capacity before changing availability.',
    ['Register','amenity-point-create'], ['Update details','amenity-point-update'], ['Set availability','amenity-point-status']);
  path('Pilgrim visit', 'Match the pass to the visitor. If the pass is missing, check the replacement decision before exit.',
    ['Entry','amenity-visit-enter'], ['Lost pass if needed','amenity-lost-pass'], ['Review claim','amenity-lost-pass-decide'], ['Exit','amenity-visit-exit']);
  path('Lost claim token', 'Match the custody record and proof of ownership. A claim alone does not authorise release.',
    ['Record claim','amenity-lost-claim'], ['Verify claim','amenity-lost-decide'], ['Check release status']);
  path('Custody handover', 'Compare the recorded inventory with the items present. Report a mismatch before accepting custody.',
    ['Take custody','amenity-take-custody'], ['Offer handover','amenity-handover amenity-handover-cancel'], ['Accept or take over','amenity-handover-accept amenity-takeover'], ['Resolve disputes','amenity-handover-resolve']);
  path('Unclaimed item', 'Check the retention period and claim history before requesting disposal.',
    ['Propose disposal','amenity-disposal-propose'], ['Review disposal','amenity-disposal-decide']);
  path('Tonsure', 'Check the assigned barbers and available time. Match the token before recording completion.',
    ['Roster','amenity-barbers'], ['Booking or walk-in','amenity-tonsure-book amenity-tonsure-walkin amenity-tonsure-cancel'], ['Check in','amenity-tonsure-checkin'], ['Complete','amenity-tonsure-complete']);
  path('Service fees', 'Check the service point, price and effective date. Only approved fees can be used.',
    ['Propose','amenity-fee-propose'], ['Review','amenity-fee-decide']);
  path('Pilgrim service setup', 'Check the service and station. Withdraw a pending proposal if its details are wrong.',
    ['Proposal','amenity-service-propose amenity-service-withdraw'], ['Decision','amenity-service-decide']);
  path('Transport route', 'Check stops, timings and capacity before publishing a route.',
    ['Draft','amenity-route-draft'], ['Publish','amenity-route-publish'], ['Withdraw if needed','amenity-route-withdraw']);
  path('Asset maintenance', 'Check the due date and existing work orders before generating maintenance work.',
    ['Set schedule','schedule-create'], ['Generate orders','schedules-generate']);
  path('Spare parts', 'Match the part code, stock location and quantity to the maintenance record.',
    ['Register part','spare-register'], ['Record movement','spare-move']);
  path('Asset value', 'Check the valuation date and supporting document. Use the completed financial year for depreciation.',
    ['Record valuation','valuation-record'], ['Review value','valuation-decide'], ['Record depreciation','depreciation-run']);
  path('Asset evidence', 'Check retention requirements. Keep evidence on hold while a review is open.',
    ['Protect evidence','evidence-hold'], ['Review retention','evidence-sweep']);
  path('Asset tag', 'Match the tag to the asset register before changing or retiring it.',
    ['Issue','tag-issue'], ['Verify by scan','tag-scan'], ['Retire','tag-retire']);
  path('Asset disposal', 'Check ownership, value and disposal authority before recording a decision.',
    ['Propose','disposal-propose'], ['Review','disposal-decide']);
  path('Asset transfer', 'Confirm the destination and check the physical asset before acknowledging receipt.',
    ['Propose','transfer-propose'], ['Review','transfer-decide'], ['Receive','/v1/assets/transfers/receive']);
  path('Assisted review', 'Compare the suggestion with the original record. Choose the outcome yourself.',
    ['Check case or duplicates','assist-triage assist-duplicates'], ['Review suggestion','assist-accept assist-override assist-dismiss']);
  path('Ticket sale', 'Check the slot and quantity. Confirm the payment result before printing. Never collect twice.',
    ['Reserve','hold-create'], ['Payment','order-create cash-received simulate-captured simulate-failed upi-qr-start upi-check upi-simulate'], ['Print paid tickets','ticket-print print-retry']);
  path('Gate enrolment', 'Check the gate and device identity. Cancelling a code and revoking an enrolled device have different effects.',
    ['Unused code','gate-code-cancel'], ['Enrolled device','gate-device-revoke']);
  path('Device availability', 'Confirm the counter and affected printer before changing status.',
    ['Disable if needed','counter-disable printer-disable'], ['Restore service','counter-enable printer-enable'],
    // CR-1: removing needs no sale waiting, the cash handed over and nobody at the counter; it cannot be undone.
    ['Remove for good','counter-remove printer-remove']);
  path('Offering revision', 'Compare the change with the published offering and affected bookings.',
    ['Request review','rereview-request'], ['Submit revision','/v1/catalogue/revisions/propose'], ['Decide','revision-decide']);
  path('Property auction', 'Confirm the property, reserve and bidding period. Check the award decision before preparing a lease.',
    ['Open','auction-open'], ['Record bids','/v1/estate/auctions/bids'], ['Award or cancel','auction-approve auction-reject /v1/estate/auctions/close']);
  path('Encroachment', 'Match the survey reference and evidence to the property. Record the outcome of the notice.',
    ['Report','encroachment-report'], ['Issue notice','encroachment-notice'], ['Resolve','encroachment-resolve']);
  path('Lease deposit', 'Check the signed deed, amount due and previous receipts before recording or refunding a deposit.',
    ['Record deed','deed-record'], ['Demand','deposit-demand'], ['Collect','deposit-receive'], ['Refund if due','deposit-refund']);
  path('Lease renewal', 'Compare the proposed dates with the current lease and check for outstanding dues.',
    ['Propose','renewal-propose'], ['Review','renewal-approve renewal-reject']);
  path('Rent revision', 'Check the effective date and compare the new rent with the current amount.',
    ['Propose','revision-propose'], ['Review','revision-approve revision-reject']);
  path('Lease closure', 'Check outstanding rent and deposit obligations before closing the lease.',
    ['Request','closure-request'], ['Review','closure-approve closure-reject']);
  path('Property notice', 'Check the recipient and property reference. Record actual delivery or return against the notice.',
    ['Issue','notice-issue'], ['Dispatch','notice-dispatch'], ['Delivery outcome','notice-ack notice-returned'], ['Link case if needed','case-link']);
  path('Property accounts', 'Match the charge and payment reference. Check the bank statement before exporting the journal.',
    ['Pay charge','charge-pay'], ['Print receipt','receipt-print'], ['Import statement','statement-import'], ['Clear entry','/v1/estate/bank/clear'], ['Export','estate-export']);
  path('Festival announcements', 'Check consent, audience and the approved wording before broadcasting.',
    ['Consent','festival-consent'], ['Announcement','festival-pa'], ['Review','festival-pa-decide'], ['Broadcast','festival-broadcast']);
  path('Festival counter', 'Check approved prices and the original sale. A void needs its own decision.',
    ['Prices','festival-prices'], ['Review','festival-prices-decide'], ['Sale','festival-sale'], ['Void if needed','festival-void'], ['Void decision','festival-void-decide'], ['Accept close','festival-close-accept']);
  path('Festival calendar', 'Check overlapping events and dates before confirming the calendar.',
    ['Scan','festival-calendar-scan'], ['Resolve conflicts','festival-calendar-resolve'], ['Confirm','festival-calendar-confirm']);
  path('Festival planning', 'Check forecast inputs and the source of each feed before relying on crowd estimates.',
    ['Manage feed','festival-feed-revoke /v1/festival/feeds'], ['Forecast','festival-forecast']);
  path('Festival referral', 'Check the incident reference and delivery status before retrying a referral.',
    ['Refer','festival-referral'], ['Delivery','festival-referral-retry festival-referral-sim'], ['Acknowledge','festival-referral-ack'], ['Outcome','festival-referral-outcome']);
  path('Festival changes', 'Check affected staff and services before changing a plan or cancelling it.',
    ['Amend plan','/v1/festival/plans/amend festival-remove'], ['Cancel if needed','festival-cancel']);
  path('Festival staffing', 'Check the zone, shift and roster before marking a worker present.',
    ['Create shift','festival-shift-create festival-shift-cancel'], ['Assign staff','festival-assign festival-unassign'], ['Attendance','festival-attend']);
  path('Crowd control', 'Check the current zone count and queue conditions. Escalate incidents that need additional help.',
    ['Count','festival-count'], ['Queue action','festival-queue-action'], ['Escalate if needed','festival-incident-escalate']);
  path('Festival notice', 'Check the audience and dates before publishing the final text.',
    ['Draft','festival-notice-draft'], ['Publish','festival-notice-publish']);
  path('Festival sanitation', 'Identify the location and deadline. Link the cleaning round to the original request.',
    ['Request','festival-sanitation-request festival-sanitation-cancel'], ['Link round','festival-sanitation-link']);
  path('Festival operations', 'Check the festival, location and operating time against the approved plan.',
    ['Temporary counters','festival-counter'], ['Transport departures','festival-departure']);
  path('Procession', 'Confirm the route and actual start or finish time before updating the procession.',
    ['Start or cancel','festival-procession-start festival-procession-cancel'], ['Complete','festival-procession-complete']);
  path('Festival review', 'Compare the plan with what happened. Attach findings and track each follow-up to completion.',
    ['Draft','festival-review-save'], ['Submit','festival-review-submit'], ['Review','festival-review-decide'], ['Close finding','festival-finding-done']);
  path('Funds', 'Funds: the Hundi administrator proposes a new fund, a new name, stopping a fund or using it again. The Executive Officer approves or sends it back. Stopped funds keep their records and income account.',
    ['Propose','fund-propose fund-rename fund-stop fund-restart fund-withdraw online-ask-on online-ask-off online-suspend online-resume'], ['EO decision','fund-approve fund-send-back online-eo-approve online-eo-reject'], ['District Commissioner decision','online-dc-approve online-dc-reject']);
  path('Hundi register', 'Confirm the box code, seal and location before changing the register.',
    ['Register box','box-register'], ['Update box','box-update']);
  path('Count discrepancy', 'Compare the original count, witness record and reason before accepting a variance or requesting a recount.',
    ['Review or recount','exception-accept exception-recount'], ['Record authorised adjustment','hundi-adjustment']);
  path('Donation certificate', 'Match the original receipt and donor details. Check whether a certificate already exists.',
    ['Request','certificate-request'], ['Issue or decline','certificate-issue certificate-decline'], ['Revoke if needed','certificate-revoke']);
  path('Valuable transfer', 'Check the item number, new custodian and physical condition before accepting a transfer.',
    ['Offer transfer','valuable-transfer'], ['Accept or decline','valuable-accept valuable-decline']);
  path('Valuable disposal', 'Check custody, valuation and disposal authority before deciding.',
    ['Propose','valuable-disposal'], ['Review','valuable-disposal-approve valuable-disposal-reject']);
  path('Fund alerts', 'Read the exception and identify the affected collection. Acknowledgement records receipt only.',
    ['Review alert','alert-acknowledge'], ['Investigate collection']);
  path('Budget reconciliation', 'Check the account mapping and period. Compare recorded actuals with the reporting total.',
    ['Map accounts','actual-map'], ['Collect actuals','actual-collect'], ['Reconcile','mart-reconcile']);
  path('Payroll exception', 'Check the receiver response and original payroll reference before resolving a mismatch.',
    ['Resolve exception','payroll-resolve'], ['Check delivery']);
  path('Committee meeting', 'Check the meeting date and attendees. Compare the minutes with the decisions before signing.',
    ['Schedule','governance-meeting-new'], ['Record meeting','governance-meeting-hold'], ['Minutes','governance-meeting-minutes'], ['Sign','governance-meeting-sign']);
  path('Governance follow-up', 'Check the owner and due date. Record what was completed and keep the supporting reference.',
    ['Assign','governance-followup-new'], ['Complete','governance-followup-done']);
  path('Inspection findings', 'Check the inspection reference, supporting evidence and response deadline.',
    ['Inspection','governance-inspection-new'], ['Finding','governance-finding-new'], ['Respond','governance-finding-respond'], ['Review closure','governance-finding-close']);
  path('Direction compliance', 'Match the evidence to the direction and its deadline before verifying compliance.',
    ['Report','governance-direction-report'], ['Verify','governance-direction-verify']);
  path('Court order', 'Match the court reference and latest order. Check the next hearing date after changes.',
    ['Record order','governance-order-new'], ['Update order','governance-order-change'], ['Hearing','governance-order-hearing']);
  path('Organisation structure', 'Check the parent unit, reporting position and current holder before assigning a post.',
    ['Create unit','staffing-unit-new'], ['Create position','staffing-position-new'], ['Assign holder','staffing-hold']);
  path('Delegation', 'Check the person, scope and dates. Authority starts only once the delegation is active.',
    ['Propose','staffing-delegation-new'], ['Review','staffing-delegation-decide'], ['Activate','staffing-delegation-activate'], ['Revoke if needed','staffing-delegation-revoke']);
  path('Worker induction', 'Check the worker and assignment. Record induction before scheduling restricted duties.',
    ['Register','staffing-worker-new'], ['Induct','staffing-induct'], ['Update status','staffing-worker-status']);
  path('Lost property', 'Compare descriptions and identifying details before releasing an item. Keep the claimant reference.',
    ['Report','found-record lost-record'], ['Match','lost-match'], ['Review claim','found-claim'], ['Release or dispose','found-release found-dispose']);
  path('Support restriction', 'Check the case evidence, proposed duration and previous decisions before restricting access.',
    ['Request','case-block'], ['Review','/v1/grievances/support/blocks/decide'], ['Lift restriction','block-lift']);
  path('Service recovery', 'Review the complaint history and confirm the promised remedy with the caller.',
    ['Appeal','case-appeal'], ['Record remedy','case-recovery'], ['Verify remedy','case-recovery-verify'], ['Close callback','callback-close']);
  path('Heritage inspection', 'Match each item to its register entry. Record discrepancies before submitting for a second signature.',
    ['Start','heritage-inspection-start'], ['Check items','heritage-inspection-line'], ['Submit','heritage-inspection-submit'], ['Countersign','heritage-inspection-countersign']);
  path('Heritage discrepancy', 'Compare the inspection record with the custodian response and supporting evidence.',
    ['Respond','heritage-discrepancy-respond'], ['Decision','heritage-discrepancy-decide']);
  path('Heritage insurance', 'Check the latest valuation, coverage limit and expiry. Confirm binding before relying on cover.',
    ['Propose','heritage-coverage-propose'], ['Decision','heritage-coverage-decide'], ['Bind policy','heritage-coverage-bind'], ['Renew','heritage-coverage-renew']);
  path('Heritage incident', 'Match the affected item and incident reference. Check outstanding claims before closure.',
    ['Report','heritage-incident-report'], ['Document','heritage-incident-note'], ['Claim if needed','heritage-incident-claim'], ['Claim decision','heritage-claim-decide'], ['Recovery or repair','heritage-incident-recover heritage-incident-repair'], ['Close','heritage-incident-close']);
  path('Heritage archive', 'Confirm the archive period, evidence reference and reason before restoring records.',
    ['Seal','archive-seal'], ['Restore if needed','archive-restore']);
  path('Heritage import', 'Review rejected entries and duplicates before applying the register changes.',
    ['Upload','/v1/heritage/imports'], ['Review','import-review'], ['Apply','import-apply']);
  path('Room maintenance', 'Identify the room and fault. Check repair and inspection status before offering the room again.',
    ['Report fault','room-fault'], ['Take out of service','room-oos'], ['Return after repair','room-return']);
  path('Kitchen stock', 'Check the ingredient, unit, batch and expiry. Record discarded stock against its original lot.',
    ['Ingredient','ingredient-create'], ['Receive lot','lot-receive'], ['Discard if needed','lot-discard']);
  path('Delivery count', 'A second person counts what arrived against the delivery note. The person who recorded the delivery cannot confirm it, and the ingredient is not cooked until it is counted.',
    ['Count the delivery in','lot-acknowledge'], ['Check where each lot went']);
  path('Hospitality accounts', 'Check payment references and the accounting period. Resolve differences before exporting.',
    ['Deposit','deposit-record'], ['Settlement','settlement-record'], ['Resolve exceptions','exception-resolve'], ['Export','accounts-export']);
  path('Account mapping', 'Compare the proposed account codes with the approved chart of accounts.',
    ['Propose','map-propose'], ['Review','map-approve map-reject']);
  path('Test payment', 'Use the simulator only for test orders. Check the order status after selecting a result.',
    ['Simulate outcome','payment-simulate-success payment-simulate-fail'], ['Check payment status']);
  path('Printed slip', 'Check the booking or coupon and the previous print result before retrying.',
    ['Print','slip-print'], ['Retry if failed','slip-retry']);
  path('Guest identity', 'Check the booking and guest. Only reveal protected details when required for the stay.',
    ['Capture','guest-id-capture'], ['Authorised lookup','guest-id-reveal /v1/accommodation/guest-documents/view']);
  path('Room block', 'Check the room type, dates and existing reservations. Verify the updated availability after release.',
    ['Request','block-request'], ['Decision','/v1/accommodation/blocks/decide'], ['Release','block-release']);
  path('Meal availability', 'Check the offering, rate, service time and portions before issuing coupons.',
    ['Offering','offering-create'], ['Service slot','/v1/prasada/slots'], ['Stock','slot-stock']);
  path('Officer succession', 'Check the outgoing and incoming officers and outstanding responsibilities before transfer.',
    ['Propose','succession-propose'], ['Review','succession-decide'], ['Apply','succession-apply']);
  path('Hall setup', 'Check the hall, capacity and approved tariff before accepting programme bookings.',
    ['Propose hall','hall-propose'], ['Review','hall-approve hall-reject'], ['Tariff','hall-tariff']);
  path('Programme changes', 'Check the original dates, cancellation terms and payment record before issuing a refund.',
    ['Reschedule or cancel','programme-reschedule programme-cancel'], ['Refund if due','programme-refund']);
  path('Course certificate', 'Confirm enrolment and attendance before approving a certificate.',
    ['Propose','certificate-propose'], ['Decision','certificate-approve certificate-reject']);
  path('Animal register', 'Match the animal tag and event date. Check the recorded event before confirming it.',
    ['Register','animal-register'], ['Record event','animal-event'], ['Verify','animal-confirm animal-reject']);
  path('Goshala records', 'Check the animal or shed, reporting date and quantity against the daily register.',
    ['Sponsorship','sponsorship-record'], ['Feed','feed-log'], ['Produce','produce-log']);
  path('Scholarship scheme', 'Check eligibility, budget and application dates before opening or closing a scheme.',
    ['Propose','scheme-propose'], ['Decision','scheme-approve scheme-reject'], ['Close','scheme-close']);
  path('Affiliate listing', 'Check the organisation and destination link before retaining a public listing.',
    ['Register or update','affiliate-create affiliate-update'], ['Check link','affiliate-check'], ['Review','affiliate-review'], ['Withdraw','affiliate-withdraw']);
  path('Public card', 'Verify the public title and linked service. Check what visitors will see before publishing.',
    ['Draft','card-draft'], ['Publish','card-publish'], ['Withdraw','card-withdraw']);
  path('Evidence pack', 'Check the period and authorised scope. Use the current approved version for disclosure.',
    ['Prepare','pack-prepare'], ['Review','pack-decide'], ['Replace if needed','pack-supersede']);
  path('Evidence disclosure', 'Verify the recipient, approved evidence and limits on disclosure.',
    ['Prepare','disclosure-prepare'], ['Review','disclosure-decide'], ['Withdraw','disclosure-withdraw']);
  path('Oversight escalation', 'Check the current owner and deadline. Escalate only after checking the latest response.',
    ['Check deadlines','oversight-scan'], ['Escalate','oversight-escalate']);
  path('Vendor onboarding', 'Match the supplier and supporting documents to the vendor register before review.',
    ['Record','onboarding-record'], ['Decision','onboarding-decide']);
  path('Maintenance bill', 'Compare the completed work with the bill. Review any rework before releasing payment.',
    ['Submit','maint-bill-submit'], ['Verify','maint-bill-verify'], ['Decision','maint-bill-decide'], ['Release if approved','maint-bill-release']);
  path('Maintenance rework', 'Describe the defect and check the rectification evidence before acceptance.',
    ['Raise','maint-rework-raise'], ['Rectify','/v1/maintenance/reworks/rectify'], ['Accept','/v1/maintenance/reworks/accept']);
  path('Sealed bids', 'Check the tender number, bidder and submission deadline. Only open the authorised envelope.',
    ['Envelopes','tender-envelopes'], ['Bid','vendor-bid /v1/tenders/bids /v1/tenders/bids/withdraw'], ['Financial opening','tender-open-financial']);
  path('Tender clarification', 'Match the question to the tender and check the publication deadline.',
    ['Ask','clarification-ask'], ['Answer','/v1/tenders/clarifications/answer']);
  path('Reverse auction', 'Confirm the tender, eligible bidders and bidding window before recording results.',
    ['Open','auction-start'], ['Bid','auction-bid'], ['Close','auction-close']);
  path('Tender challenge', 'Check the disputed decision and supporting evidence before deciding the challenge.',
    ['File','challenge-file'], ['Decision','/v1/tenders/challenges/decide']);
  path('Tender security', 'Verify the deposit, bidder and applicable terms before releasing or forfeiting security.',
    ['Bid deposit','emd-release emd-forfeit'], ['Performance security','performance-security'], ['Release','performance-release']);
  path('Rate contract', 'Check approved rates, validity and quantities before placing an order.',
    ['Create','rate-contract-create'], ['Execute','rate-contract-execute']);
  path('Concession', 'Check the concession period, eligible bids and award terms.',
    ['Create','concession-create'], ['Bid','concession-bid'], ['Award','concession-award']);
  path('Ritual statement', 'Compare services and amounts with the period covered. Release only after review.',
    ['Prepare','statement-prepare'], ['Decision','statement-decide'], ['Release','statement-release']);
  path('Ritual restrictions', 'Check affected services and bookings before applying or lifting a restriction.',
    ['Declare','window-declare blackout-declare'], ['Decide','window-decide /v1/ritual-ops/windows/decide'], ['Lift','window-lift /v1/rituals/blackouts/lift']);
  path('Endowed service', 'Match the endowment to the promised service and dates before generating occurrences.',
    ['Record','endowment-record'], ['Link','endowment-link'], ['Generate','endowment-generate'], ['End','endowment-end']);
  path('Deity home visit', 'Check the deity, the dates and the devotee\'s address. The deity goes out only once the visit is paid.',
    ['Book','deity-book'], ['Pay','deity-pay'], ['Send out','deity-send'], ['Bring back','deity-return deity-settle'], ['Cancel or refund','deity-cancel deity-refund deity-refund-no']);
  path('Deity day rate', 'The rituals administrator sets the rate per day; the Executive Officer approves it before the deity can be booked.',
    ['Add or change','deity-add deity-rate deity-status'], ['EO decision','deity-rate-approve deity-rate-reject']);
  path('Ritual booking day', 'Check the ritual, its priest and its bookings. Open bookings once, move the ritual through its stages and record what happened to each booking.',
    ['Open bookings','bookings-open'], ['Prepare or start','stage-change'], ['Record what happened','outcome-record']);
  path('Ritual exception', 'Check every booking of the disrupted ritual. Settle each one by a full refund or by a day the devotee agreed to; never move a booking without that agreement.',
    ['Settle each booking','booking-resolve'], ['Resolve the exception','ritual-exception-resolve']);
  path('Seva prasada', 'Check the booking and the prasada item. Prasada is released only after the ritual was performed for that booking, and it adds no income.',
    ['Grant','prasada-grant'], ['Release','prasada-release prasada-release-early']);
  path('Free seva places', 'Check the reason and the beneficiary. Only the Executive Officer authorises places without a charge; the ticket value is kept for reporting, never as income.',
    ['Ask','concession-propose'], ['Decision','concession-decide'], ['Cancel if needed','concession-cancel']);
  path('Ritual materials', 'Ask Stores for the materials of the ritual, then the storekeeper reserves and issues them, the priest confirms what arrived and records what was used, returned or wasted, and the request closes only when every issued quantity is explained.',
    ['Ask Stores','ritual-material-plan'], ['Reserve and issue','ritual-material-reserve ritual-material-issue'], ['Priest confirms','ritual-material-ack'], ['Used, wasted or returned','ritual-material-consume ritual-material-waste ritual-material-return'], ['Check returns','ritual-material-verify'], ['Close','ritual-material-close']);
  path('Priest leave', 'Record the leave, then ask for a replacement for every ritual it affects. The Executive Officer decides when confirmed devotee bookings are affected.',
    ['Record leave','leave-record'], ['Ask for a replacement','substitution-propose'], ['Decision','substitution-decide'], ['End leave','leave-cancel']);
  path('Recurring ritual series', 'A recurring or festival series takes devotee bookings only after the Executive Officer approves it.',
    ['Schedule','/v1/rituals/occurrences'], ['Decision','series-decide']);
  path('Ritual supplies', 'Check the material list and required quantities against the scheduled service.',
    ['Set requirements','material-set'], ['Issue materials','material-issue']);
  path('Calendar source', 'Confirm the calendar year and source. Use the approved version when scheduling.',
    ['Propose','utsava-propose panchanga-propose'], ['Decide','source-decide'], ['Adopt','/v1/rituals/sources/adopt']);
  path('Priest qualification', 'Match the qualification and its validity to the priest and required service.',
    ['Record','qualification-record'], ['Verify','/v1/rituals/qualifications/verify'], ['Revoke if needed','/v1/rituals/qualifications/revoke']);
  path('Cleaning contract', 'Check the contractor, service area, dates and rates before reviewing the contract.',
    ['Draft','sanitation-contract-draft'], ['Review','/v1/sanitation/contracts/decide'], ['Update status','/v1/sanitation/contracts/status']);
  path('Cleaning invoice', 'Compare billed rounds against verified work. Check the payout status before retrying.',
    ['Record','/v1/sanitation/invoices'], ['Decision','/v1/sanitation/invoices/decide'], ['Payout','/v1/sanitation/payouts']);
  path('Cleaning supplies', 'Check the item, unit and location. Reconcile quantities used and returned after each round.',
    ['Item','sanitation-stock-item'], ['Receive','sanitation-stock-receive consumables-receive'], ['Issue','sanitation-stock-issue sanitation-stock-issue-round'], ['Use or return','sanitation-stock-consume sanitation-stock-return'], ['Adjust if needed','sanitation-stock-adjust']);
  path('Cleaning sensor', 'Match the sensor to the correct location before changing its status.',
    ['Register','sanitation-sensor-register'], ['Update status','sanitation-sensor-status']);
  path('Cleaning setup', 'Check the area and checklist version. Use an approved checklist when scheduling a round.',
    ['Area','sanitation-area-create sanitation-area-update'], ['Draft checklist','sanitation-checklist-draft'], ['Review','sanitation-checklist-decide']);
  path('Cleaning follow-up', 'Check the failed inspection, owner and due date before recording corrective work.',
    ['Assign','sanitation-action-reassign'], ['Complete','sanitation-action-complete']);
  path('Cleaning shift', 'Check the day, hours and attendant. An attendant cannot hold overlapping shifts; hand over unfinished rounds at check-out.',
    ['Plan','shift-plan'], ['Check in','shift-checkin'], ['Check out or mark absent','shift-checkout shift-absent'], ['Review','shift-review']);
  path('Cleaning materials', 'Check the item and quantity. The storekeeper issues it; you confirm what arrived, then record use, returns and waste.',
    ['Request','sanitation-material-request'], ['Reserve','sanitation-material-reserve'], ['Close','sanitation-material-close']);
  path('Cleaning registers', 'Check the area before recording. A failed water test restricts the water point; a manual-entry hazard blocks cleaning rounds there.',
    ['Record','register-waste register-water register-pest register-hazard'], ['Follow up','water-release pest-resolve pest-reopen'], ['Close hazard','hazard-close']);
  path('Stock transfer', 'Check the lot and destination. Confirm quantities actually received at the new location.',
    ['Dispatch','transfer-dispatch stock-transfer-cancel'], ['Receive','transfer-receive stock-transfer-refuse'], ['Settle a difference','stock-transfer-settle']);
  path('Stock count', 'Compare the physical count with the lot balance. Review differences before approving a correction.',
    ['Count','count-record'], ['Review','count-approve count-reject']);
  path('Stocktake', 'Count what is on the shelf against the book at the moment the count started. A different person approves, and stock that moved meanwhile is not undone.',
    ['Count','stocktake-open stocktake-count stocktake-submit'], ['Approve','stocktake-approve']);
  path('Emergency purchase', 'Buy first only when a policy is on. Attach the bill, get a decision from the right person, and have it reviewed by someone else before the deadline.',
    ['Raise','emergency-raise emergency-attach /v1/procurement/emergency-file'], ['Decide','emergency-decide'], ['Review','emergency-review']);
  path('Emergency purchase policy', 'The temple proposes limits and review days. The District Commissioner approves them as a provisional policy.',
    ['Propose','emergency-policy-propose'], ['Approve','emergency-policy-decide']);
  path('Delivery verification', 'Count the delivery yourself. A delivery counted by the person who received it does not release the stock. A difference is settled by the approver.',
    ['Count','receipt-verify'], ['Settle','receipt-resolve']);
  path('Item catalogue', 'Check the name, unit and conversions. A conversion is an exact whole number and is never rounded.',
    ['Propose','item-propose'], ['Approve','item-approve item-promote']);
  path('Kitchen materials', 'Compare the production plan with the stock. Whatever was issued must be used, returned or written off.',
    ['Ask','material-create'], ['Reserve','material-reserve'], ['Return or waste','material-return material-waste'], ['Quality check','material-verify'], ['Close','material-close']);
  path('Stock write-off', 'Check the batch, the quantity and the reason. A different person from the one who proposed it approves the write-off.',
    ['Proposal','stock-writeoff-propose stock-writeoff-attach /v1/stores/disposal-file'], ['Decision','stock-writeoff-approve']);
  path('Kitchen stock conversion', 'Recognise the stock the kitchen already holds exactly once. Nothing is bought and no cost is invented.',
    ['Recognise','opening-recognise'], ['Record the cost','opening-cost'], ['Check the report','/v1/stores/opening']);
  path('Supplier payment details', 'Check the new destination with the supplier. A different person approves it and invoices keep the version they were recorded with.',
    ['Propose','vendor-payment-propose'], ['Decision','vendor-payment-approve vendor-payment-reject']);
  path('Order change', 'Check the order and the line. A change can only reduce a line and never below what has already arrived.',
    ['Propose','order-amend'], ['Decision','order-amend-decide']);
  path('Stock quality', 'Check batch, expiry and inspection result before issuing stock or returning it to the supplier.',
    ['Quality check','qc-record'], ['Return if needed','return-record'], ['Supplier credit','stock-return-credit']);
  path('Vendor register', 'Check vendor identity, verification and restrictions before accepting a bid.',
    ['Register','vendor-register'], ['Verify','vendor-verify'], ['Restrict or reinstate','vendor-debar vendor-lift']);
  path('Tender changes', 'Check the published deadlines and affected bids before amending or cancelling the tender.',
    ['Amend notice','tender-corrigendum'], ['Cancel','tender-cancel'], ['Retender if needed','tender-retender']);
  path('Bid evaluation', 'Declare conflicts before evaluating bids. Check scores and reasons before finalising.',
    ['Declaration','tender-declare'], ['Evaluate','/v1/tenders/evaluations'], ['Finalise','tender-finalise']);
  path('Works amendment', 'Compare the proposed change with the signed contract, cost and deadlines.',
    ['Propose','amendment-propose'], ['Review','/v1/works/amendments/decide']);
  path('Works milestone', 'Check the agreed milestone and evidence of completion before certification.',
    ['Progress','/v1/works/milestones/progress'], ['Claim','/v1/works/milestones/claim'], ['Certify','/v1/works/milestones/certify']);
  path('Works measurement', 'Check measured quantities and units against the contract and joint measurement record.',
    ['Record','measurement-record'], ['Acknowledge','/v1/works/measurements/acknowledge'], ['Check','/v1/works/measurements/check']);
  path('Defect repair', 'Check the works reference and defect details. Verify the repair against the original report.',
    ['Report','defect-report'], ['Rectify','/v1/works/defects/rectify'], ['Verify','/v1/works/defects/verify']);
  path('Works bill', 'Check certified quantities, deductions and previous payments before release.',
    ['Record','bill-record'], ['Decision','/v1/works/bills/decide'], ['Release if approved','/v1/works/bills/release']);
  path('Staff departure', 'Check the affected assignment, active sessions and outstanding delegation before ending access.',
    ['Approve departure','offboarding-approve'], ['End sessions','end-sessions'], ['Revoke access','revoke-assignment roster-withdraw']);
  path('Temporary access', 'Check the delegate, permitted responsibilities and end date.',
    ['Delegate','delegate'], ['Revoke','revoke-delegation']);
  path('Module approver', 'Check the module, the person and the end date. The Executive Officer still decides when that person is away.',
    ['Hand over','module-approver'], ['Take back']);
  path('Contract labour', 'Check the period, the budget and each trade\'s daily rate. An engagement that would pass the budget is refused.',
    ['Propose budget','labour-budget-new'], ['Decision','labour-budget-decide'], ['Engage','labour-engage'], ['Close','labour-close']);
  path('New temple', 'Check the temple identifier and jurisdiction for duplicates before nominating officers.',
    ['Register','/v1/registry/temples'], ['Nominate officer','/v1/registry/officer'], ['Administrator','/v1/registry/administrator']);
  path('Ticketing activation', 'Check the temple and service types. Submit the completed setup for Ministry review.',
    ['Request','/v1/registry/module/request'], ['Configure','/v1/registry/module/setup'], ['Submit','/v1/registry/module/submit']);
  path('Online booking of an offering', 'Check which offering is asked for online booking. The Executive Officer approves, then the District Commissioner; the Executive Officer can pause it at once.',
    ['Propose','/v1/ticketing/items/online'], ['Decision','/v1/ticketing/items/online/decide'], ['Pause or resume','/v1/ticketing/items/online/suspend']);
  path('Sankalpa details of an offering', 'Check which details the devotee is asked for and which are required. The Executive Officer approves, then the District Commissioner. Bookings already made keep the details they were made with.',
    ['Propose','/v1/ticketing/items/sankalpa'], ['Decision','/v1/ticketing/items/sankalpa/decide']);
  path('Offering settings', 'Compare the proposed change with the active offering before reviewing it.',
    ['Propose','/v1/ticketing/items/setting'], ['Decision','/v1/ticketing/items/setting/decide']);
  path('Statewide catalogue', 'Check the definition version, temple offering and review status before use.',
    ['Publish','/v1/catalogue/definitions /v1/catalogue/definitions/withdraw'], ['Adopt','/v1/catalogue/offerings/adopt']);
  path('Ticket slot', 'Check booked places and pending sales before changing capacity or closing a slot.',
    ['Capacity','slot-capacity'], ['Availability','slot-status']);
  path('Assisted booking', 'Check availability and whether the devotee already has a booking or waitlist entry.',
    ['Waitlist if full','waitlist-assisted'], ['Book available places','assisted-book']);
  path('Queue token', 'Check the service area and token number. Record whether the visitor was served or absent.',
    ['Issue','token-issue'], ['Call','token-call'], ['Outcome','token-served token-noshow']);
  path('Receipt template', 'Check the preview and effective version before approving the receipt layout.',
    ['Draft','template-draft template-withdraw'], ['Decision','template-decide']);
  path('Endowment', 'Check the donor instructions, approved amount and promised service before recording fulfilment.',
    ['Propose','endowment-propose'], ['Decide','endowment-decide'], ['Payment','endowment-pay'], ['Perform service','endowment-perform']);
  path('Room deposit', 'Check the deposit receipt, linen returned and proposed deductions before settlement.',
    ['Collect','deposit-collect'], ['Check out','deposit-checkout'], ['Review deductions','deposit-decide']);
  path('Meal dispatch', 'Match the distribution point, batch and actual portions received.',
    ['Send','dispatch-send'], ['Acknowledge','dispatch-ack']);
  path('Notifications', 'Read the notice and check the linked work. Marking it read does not resolve the underlying task.',
    ['Read','festival-notification-read heritage-notification-read oversight-notification-read /v1/notices/funds/read /v1/notices/institutional/read /v1/rituals/notifications/read /v1/sanitation/notifications/read'], ['Retry failed delivery','notice-retry']);
  path('Booking cancellation', 'Check the arrival date, cancellation terms and payment status. Check the refund result separately.',
    ['Cancel or mark no-show','booking-cancel no-show'], ['Check availability and refund']);
  path('Coupon cancellation', 'Check the service date, portions already served and refund rules before cancelling.',
    ['Cancel coupon','coupon-cancel'], ['Check stock and refund']);
  path('Batch release', 'Check the batch, who cooked it and every release check before it is served. Someone other than the cook releases it; a suspect batch is held.',
    ['Release or hold','/v1/kitchen/quality batch-release'], ['Check served coupons']);
  path('Food registration', 'Check the registration number, name and dates. The Executive Officer or approver records who verified it; this is a record, not a food-safety certificate.',
    ['Record','compliance-record /v1/food/compliance'], ['Add the paper','evidence-attach /v1/food/evidence'], ['Verify','compliance-verify /v1/food/compliance/verify'], ['Settings','food-settings /v1/food/settings']);
  path('Kitchen entry', 'Check who entered the kitchen and when. The register is optional and holds no devotee details.',
    ['Record entry','entry-record /v1/kitchen/entries'], ['Record exit','entry-exit /v1/kitchen/entries/exit']);
  path('Uncollected prasada', 'Check the coupon and the collection time before marking it uncollected. There is no automatic refund; the Executive Officer may re-issue once.',
    ['Mark uncollected','coupon-uncollected /v1/prasada/coupons/uncollected'], ['Re-issue once','coupon-reissue /v1/prasada/coupons/reissue']);
  path('Shelf life', 'Check the item and its hours of best-before. The Executive Officer or approver decides; there is no same-day default.',
    ['Propose','shelf-life-propose /v1/prasada/shelf-life'], ['Decide','shelf-life-decide /v1/prasada/shelf-life/decide']);
  path('Online sale of a meal', 'Check the item and the reason. The administrator asks, the Executive Officer approves, then the District Commissioner; the Executive Officer can pause it at once.',
    ['Ask','meal-online-ask meal-online-stop /v1/accommodation/governance/propose'], ['Decide','/v1/accommodation/governance/decide'], ['Pause at once','meal-online-suspend /v1/prasada/online/suspend']);
  path('Serving time closure', 'Check the serving time and the coupons not yet served. Every unserved coupon is cancelled and refunded in full.',
    ['Close','slot-close /v1/prasada/slots/close'], ['Check the refunds']);
  path('Sponsored Annadanam', 'Check the donation receipt in Fund Collection and the serving it paid for. The donation and its income stay in Fund Collection; the Executive Officer reviews what was served and moves or releases a cancelled serving.',
    ['Link the donation','sponsor-link /v1/food/sponsor/link'], ['Review the serving','sponsor-review sponsor-move sponsor-release /v1/food/sponsor/review /v1/food/sponsor/move /v1/food/sponsor/release']);
  path('Coupon reprint', 'Check the coupon is still valid and the reason. The Executive Officer reprints it with the same number; nothing is charged again.',
    ['Reprint','coupon-reprint /v1/prasada/coupons/reprint'], ['Check the coupon history']);
  path('Payment reversal', 'Check what the bank or provider reported and what was already served. The Executive Officer records the reversal; the unserved part is released and the whole payment is owed back.',
    ['Record the reversal','coupon-reverse /v1/prasada/coupons/reverse'], ['Check the refund owed']);
  path('Counter order', 'Check the items and quantities. One order, one payment and one record for the whole basket.',
    ['Take order','order-issue /v1/prasada/orders'], ['Check the coupons and receipt']);
  path('Head count', 'Count the people eating at this sitting. No names or phone numbers are kept.',
    ['Count','headcount-many /v1/prasada/headcount'], ['Check the total']);
  path('Release reservation', 'Check the sale reference and payment status before releasing reserved places.',
    ['Release','hold-release'], ['Check slot availability']);
  path('Publication media', 'Match the file to the publication and check the permission to display it.',
    ['Attach media','/v1/institutional/publications/media'], ['Review rights']);
  path('Ornament photos', 'Check the photo or document is of this ornament (register number and description) before uploading.',
    ['Add photo or document','/v1/heritage/evidence'], ['Check it on the item']);
  path('Appraisal evidence', 'Check the item number and appraiser credentials before attaching the report.',
    ['Appraiser details','data-appraisal-details'], ['Attach report']);
  path('Gate access', 'Match the enrolment code to this device and gate. Wait for the scan result before admitting anyone.',
    ['Issue code','data-gate-code-form'], ['Enrol device','data-gate-enroll'], ['Scan ticket','data-gate-scan']);
  path('Printer enrolment', 'Check the printer and counter. Enter the new code only on the intended print agent.',
    ['Issue code','data-agent-code-form'], ['Pair printer']);
  path('Workspace', 'Check the active role and location before opening the workspace.',
    ['Select assignment','/v1/assignment']);
}

// Who to ask and what to verify when a step is missing. These are handoffs,
// never grants of authority or instructions to approve an item.
const handoffs = new Map();
function assign(names, instruction) {
  for (const name of names.split('|')) handoffs.set(name, instruction);
}
assign('Module activation|Module change|Registry change|Temple profile|New temple|Ticketing activation', 'Ask the Executive Officer for the request reference. The Ministry registry team can check pending changes and the independent decision.');
assign('Workflow verification|Users and roles|Staff access|Access review|Organisation structure|Delegation|Worker induction|Officer succession|Staff departure|Temporary access|Module approver|Workspace', 'Ask the access administrator to check the assignment, its effective dates and any pending approval.');
assign('UPI payment set-up', 'Ask the Executive Officer to check the temple’s own Razorpay test account, its keys and webhook. A different authorised person approves the set-up.');
assign('Department rules|Temple policy', 'Ask the policy reviewer to confirm which approved version and effective date apply.');
assign('Offering|Offering revision|Offering settings|Online booking of an offering|Sankalpa details of an offering|Statewide catalogue|Ticket slot', 'Ask the Executive Officer to check the approved offering, effective tariff and available slot times for the selected day.');
assign('Counter setup|Device availability|Printer enrolment|Reprint', 'Ask device support to check the counter and printer assignment. The E-ticket administrator can check a pending reprint request.');
assign('Ticket sale|Cash handover|Assisted booking|Test payment|Receipt template|Printed slip|Release reservation', 'Ask the E-ticket administrator to check the counter and sale reference. Confirm the payment result before collecting again.');
assign('Gate enrolment|Gate access|Admission exception', 'Ask the gate supervisor to check the device and the latest scan or exception decision before admitting anyone.');
assign('Refund|Bank settlement|Hospitality accounts|Account mapping|Fund alerts|Property accounts|Budget reconciliation', 'Ask the finance team to match the original transaction and any pending adjustment. Check the latest ledger entry before repeating a posting.');
assign('Donation|Receipt correction|Donation certificate|Endowment|Funds', 'Ask the collections team to match the original receipt and remittance status before recording another payment or correction.');
assign('Hundi|Hundi register|Count discrepancy|Valuables|Valuable transfer|Valuable disposal', 'Ask the custodian to check the latest handover, count and witness records. Resolve differences before transferring custody.');
assign('Room setup|Rate|Stay|Housekeeping|Room maintenance|Room block|Guest identity|Room deposit|Booking cancellation', 'Ask the accommodation desk to check the booking dates and room status. For a room awaiting release, housekeeping and inspection must finish first.');
assign('Batch release|Food registration|Kitchen entry|Uncollected prasada|Shelf life|Online sale of a meal|Serving time closure|Sponsored Annadanam|Coupon reprint|Payment reversal|Counter order|Head count|Meal service|Kitchen|Kitchen stock|Delivery count|Meal availability|Meal dispatch|Coupon cancellation', 'Ask the kitchen lead to check the meal slot, batch and remaining portions before issuing or redeeming another coupon.');
assign('Supplies|Emergency purchase|Emergency purchase policy|Stocktake|Stock transfer|Stock count|Stock quality|Spare parts|Delivery verification|Item catalogue|Kitchen materials|Stock write-off|Kitchen stock conversion', 'Ask the storekeeper to verify the lot, available quantity and any inspection or transfer still pending.');
assign('Purchase|Invoice|Vendor register|Vendor onboarding|Supplier payment details|Order change', 'Ask the procurement team to check the request, approval and supplier reference. Match delivered quantities before invoicing.');
assign('Asset|Repair|Asset maintenance|Asset value|Asset evidence|Asset tag|Asset disposal|Asset transfer|Maintenance bill|Maintenance rework', 'Give the asset or work order number to the maintenance lead. Check assignment, inspection and outstanding sign-off.');
assign('Property|Property auction|Encroachment|Lease deposit|Lease renewal|Rent revision|Lease closure|Property notice', 'Ask the estate officer to check the property register, applicable order and lease dates before changing a demand.');
assign('Complaint|Missing person|Assisted review|Support restriction|Service recovery', 'Give the case reference to the grievance officer. Check the assigned owner and latest response without sharing personal details.');
assign('Ritual booking day|Ritual exception|Seva prasada|Free seva places|Priest leave|Ritual materials|Recurring ritual series|Deity home visit|Deity day rate|Ritual|Ritual statement|Ritual restrictions|Endowed service|Ritual supplies|Calendar source|Priest qualification', 'Ask the ritual coordinator to verify the calendar, priest assignment and affected services before changing the schedule.');
assign('Cleaning round|Cleaning shift|Cleaning materials|Cleaning registers|Cleaning contract|Cleaning invoice|Cleaning supplies|Cleaning sensor|Cleaning setup|Cleaning follow-up', 'Ask the sanitation supervisor to check the location, crew and open inspection findings. Confirm any corrective work before closure.');
assign('Festival|Incident|Festival announcements|Festival counter|Festival calendar|Festival planning|Festival referral|Festival changes|Festival staffing|Crowd control|Festival notice|Festival sanitation|Festival operations|Procession|Festival review', 'Give the event or incident reference to the festival coordinator. Confirm the approved plan, duty assignment and latest operational status.');
assign('Pilgrim service|Item custody|Parking|Service point|Pilgrim visit|Lost claim token|Custody handover|Unclaimed item|Tonsure|Service fees|Pilgrim service setup|Transport route|Lost property|Queue token', 'Ask the service desk supervisor to verify the assigned service point, token and last recorded handover.');
assign('Heritage custody|Heritage register|Heritage gift|Heritage hold|Heritage restoration|Heritage custodian change|Heritage inspection|Heritage discrepancy|Heritage insurance|Heritage incident|Heritage archive|Heritage import|Appraisal evidence|Ornament photos', 'Ask the custodian to check the register entry, latest inspection and supporting evidence before any change of custody.');
assign('Tender|Contract|Sealed bids|Tender clarification|Reverse auction|Tender challenge|Tender security|Rate contract|Concession|Tender changes|Bid evaluation', 'Ask the tender officer to verify the current stage, deadline and outstanding decisions. Keep sealed bid details confidential.');
assign('Works amendment|Works milestone|Works measurement|Defect repair|Works bill', 'Ask the assigned engineer to check the work order, measurements and inspection status before certification.');
assign('Decision|Government case|Committee meeting|Governance follow-up|Inspection findings|Direction compliance|Court order', 'Ask the responsible case or committee officer to confirm the current direction and required sign-off. Do not proceed while a restriction applies.');
assign('Shift|Payroll|Budget|Contract labour|Payroll exception', 'Ask the staffing or accounts team to check the period, unresolved entries and required approvals before processing.');
assign('Oversight|Visit|Evidence export|Evidence pack|Evidence disclosure|Oversight escalation', 'Give the reference to the assigned oversight officer. Confirm the scope, outstanding evidence and review status before closing or sharing.');
assign('Scholarship|Programme|Course|Publication|Hall setup|Programme changes|Course certificate|Animal register|Goshala records|Scholarship scheme|Affiliate listing|Public card|Publication media', 'Ask the institution coordinator to verify the programme or register entry and the outstanding review for this record.');
assign('Service closure|Notifications', 'Ask the service owner to check affected bookings and the last recorded response before repeating an action.');
export const handoffFor = name => handoffs.get(name);

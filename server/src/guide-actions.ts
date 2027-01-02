// Explanatory catalogue only. Services remain the authority for each request.
// The order follows journeys.js. Tests check the exact stage labels and permission names.
export type GuideAction = { label: string; kind: 'Create' | 'Modify' | 'Review' | 'View' | 'Delete'; anyOf: string[] };
export const guideActions: Record<string, GuideAction[]> = {
  'Module activation': [
    { label: 'Request or withdraw', kind: 'Create', anyOf: ['registry.module.request'] },
    { label: 'Executive Officer approves', kind: 'Review', anyOf: ['registry.module.request'] },
    { label: 'Ministry review', kind: 'Review', anyOf: ['registry.propose'] },
    { label: 'Decision', kind: 'Review', anyOf: ['registry.approve'] },
  ],
  'Temple profile': [
    { label: 'Draft', kind: 'Create', anyOf: ['temple.publish'] },
    { label: 'Submit', kind: 'Modify', anyOf: ['temple.publish'] },
    { label: 'Publication review', kind: 'Review', anyOf: ['registry.approve'] },
  ],
  'Workflow verification': [
    { label:'Find the request',kind:'View',anyOf:['*'] },
    { label:'Check details',kind:'Review',anyOf:['*'] },
    { label:'Decide',kind:'Review',anyOf:['policy.approve'] },
  ],
  'Users and roles': [
    { label: 'Add or change', kind: 'Create', anyOf: ['staff.account.create', 'staff.invite', 'roster.propose', 'staff.offboard'] },
    { label: 'Sign-in help', kind: 'Modify', anyOf: ['staff.account.create', 'staff.session.end', 'staff.offboard', 'staff.assignment.approve'] },
    { label: 'EO approval', kind: 'Review', anyOf: ['staff.assignment.approve'] },
  ],
  'Staff access': [
    { label: 'Add the person', kind: 'Create', anyOf: ['staff.account.create', 'registry.propose'] },
    { label: 'Propose', kind: 'Create', anyOf: ['roster.propose', 'staff.invite'] },
    { label: 'Confirm', kind: 'Modify', anyOf: ['roster.confirm'] },
    { label: 'EO approval', kind: 'Review', anyOf: ['staff.assignment.approve'] },
    { label: 'Ministry if required', kind: 'Review', anyOf: ['staff.assignment.approve'] },
  ],
  'Access review': [
    { label: 'Start', kind: 'Create', anyOf: ['staff.assignment.approve', 'audit.read', 'oversight.export.request', 'oversight.export.approve'] },
    { label: 'Review', kind: 'Review', anyOf: ['staff.assignment.approve', 'audit.read', 'oversight.export.request', 'oversight.export.approve'] },
  ],
  'Registry change': [
    { label: 'Propose', kind: 'Create', anyOf: ['registry.propose'] },
    { label: 'Decision', kind: 'Review', anyOf: ['registry.approve'] },
  ],
  'Department rules': [
    { label: 'Proposal', kind: 'Create', anyOf: ['registry.propose'] },
    { label: 'Review', kind: 'Review', anyOf: ['registry.approve'] },
    { label: 'Decision', kind: 'Review', anyOf: ['registry.approve'] },
  ],
  'Collection report': [
    { label: 'Choose module and dates', kind: 'View', anyOf: ['temple.operations.read', 'finance.reconcile', 'adjustment.approve', 'finance.oversight.read', 'oversight.state.read', 'oversight.jurisdiction.read'] },
    { label: 'Check the totals', kind: 'View', anyOf: ['temple.operations.read', 'finance.reconcile', 'adjustment.approve', 'finance.oversight.read', 'oversight.state.read', 'oversight.jurisdiction.read'] },
    { label: 'Download PDF or CSV', kind: 'View', anyOf: ['temple.operations.read', 'finance.reconcile', 'adjustment.approve', 'finance.oversight.read', 'oversight.state.read', 'oversight.jurisdiction.read'] },
  ],
  'UPI payment set-up': [
    { label: 'Propose', kind: 'Create', anyOf: ['policy.propose'] },
    { label: 'Test connection', kind: 'Review', anyOf: ['policy.propose', 'policy.approve'] },
    { label: 'Decision', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Temple policy': [
    { label: 'Propose', kind: 'Create', anyOf: ['policy.propose'] },
    { label: 'Decision', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Counter setup': [
    { label: 'Register counter', kind: 'Create', anyOf: ['device.register'] },
    { label: 'Register printer', kind: 'Create', anyOf: ['device.register'] },
    { label: 'Assign printer', kind: 'Modify', anyOf: ['device.manage'] },
    { label: 'Assign tickets', kind: 'Modify', anyOf: ['device.manage'] },
  ],
  'Offering': [
    { label: 'Item', kind: 'Create', anyOf: ['tariff.propose'] },
    { label: 'Price', kind: 'Create', anyOf: ['tariff.propose'] },
    { label: 'Rate review', kind: 'Review', anyOf: ['tariff.approve'] },
    { label: 'Submit offering', kind: 'Modify', anyOf: ['catalogue.offering.submit'] },
    { label: 'Ministry decision', kind: 'Review', anyOf: ['catalogue.offering.review'] },
    { label: 'Time slots', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Cash handover': [
    { label: 'Request opening cash', kind: 'Create', anyOf: ['ticket.issue'] },
    { label: 'Issue or cancel float', kind: 'Create', anyOf: ['staff.session.end'] },
    { label: 'Count', kind: 'Modify', anyOf: ['ticket.issue'] },
    { label: 'Close shift', kind: 'Modify', anyOf: ['ticket.issue'] },
    { label: 'Receive', kind: 'Modify', anyOf: ['staff.session.end'] },
    { label: 'Variance review if needed', kind: 'Review', anyOf: ['adjustment.approve'] },
  ],
  'Reprint': [
    { label: 'Request', kind: 'Create', anyOf: ['ticket.reprint.request'] },
    { label: 'Decision', kind: 'Review', anyOf: ['ticket.reprint.approve'] },
    { label: 'Print if approved', kind: 'Modify', anyOf: ['ticket.print'] },
  ],
  'Refund': [
    { label: 'Request', kind: 'Create', anyOf: ['refund.request'] },
    { label: 'Finance check', kind: 'Review', anyOf: ['verify.refunds'] },
    { label: 'Decision', kind: 'Review', anyOf: ['refund.approve'] },
    { label: 'Payment if approved', kind: 'Modify', anyOf: ['finance.reconcile'] },
  ],
  'Admission exception': [
    { label: 'Review scan', kind: 'Review', anyOf: ['admission.exception.approve'] },
    { label: 'Resolve held scan if needed', kind: 'Review', anyOf: ['admission.exception.approve'] },
  ],
  'Bank settlement': [
    { label: 'Import', kind: 'Create', anyOf: ['finance.reconcile'] },
    { label: 'Match', kind: 'Modify', anyOf: ['finance.reconcile'] },
    { label: 'Confirm', kind: 'Review', anyOf: ['finance.reconcile', 'adjustment.approve'] },
  ],
  'Donation': [
    { label: 'Receipt', kind: 'Create', anyOf: ['donation.receipt.issue'] },
    { label: 'Deposit', kind: 'Modify', anyOf: ['finance.reconcile'] },
    { label: 'Review', kind: 'Review', anyOf: ['adjustment.approve'] },
  ],
  'Receipt correction': [
    { label: 'Request', kind: 'Create', anyOf: ['donation.receipt.issue', 'finance.reconcile'] },
    { label: 'Decision', kind: 'Review', anyOf: ['adjustment.approve'] },
  ],
  'Hundi': [
    { label: 'Open', kind: 'Create', anyOf: ['hundi.count.record'] },
    { label: 'Count', kind: 'Modify', anyOf: ['hundi.count.record'] },
    { label: 'Witness', kind: 'Review', anyOf: ['temple.operations.read', 'finance.reconcile', 'adjustment.approve'] },
    { label: 'Finalise', kind: 'Modify', anyOf: ['hundi.count.record'] },
    { label: 'Deposit', kind: 'Modify', anyOf: ['finance.reconcile'] },
  ],
  'Valuables': [
    { label: 'Custody', kind: 'Create', anyOf: ['asset.custody.record'] },
    { label: 'Value', kind: 'Modify', anyOf: ['asset.valuation.record'] },
    { label: 'Verification', kind: 'Review', anyOf: ['asset.custody.record', 'asset.valuation.record', 'audit.read'] },
  ],
  'Room setup': [
    { label: 'Facility', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Room type', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Rooms', kind: 'Create', anyOf: ['slot.configure'] },
  ],
  'Rate': [
    { label: 'Proposal', kind: 'Create', anyOf: ['tariff.propose'] },
    { label: 'Review', kind: 'Review', anyOf: ['tariff.approve'] },
  ],
  'Stay': [
    { label: 'Booking', kind: 'Create', anyOf: ['room.booking.write'] },
    { label: 'Check in', kind: 'Modify', anyOf: ['room.checkin'] },
    { label: 'Check out', kind: 'Modify', anyOf: ['room.checkout'] },
  ],
  'Housekeeping': [
    { label: 'Assign', kind: 'Create', anyOf: ['room.task.assign'] },
    { label: 'Start', kind: 'Modify', anyOf: ['room.task.complete'] },
    { label: 'Clean', kind: 'Modify', anyOf: ['room.task.complete'] },
    { label: 'Inspect', kind: 'Review', anyOf: ['room.task.assign'] },
    { label: 'Release', kind: 'Modify', anyOf: ['room.ready.release'] },
  ],
  'Meal service': [
    { label: 'Issue coupon', kind: 'Create', anyOf: ['meal.fulfil', 'ticket.issue'] },
    { label: 'Serve', kind: 'Modify', anyOf: ['meal.fulfil'] },
  ],
  'Kitchen': [
    { label: 'Plan', kind: 'Create', anyOf: ['meal.stock.record', 'slot.configure'] },
    { label: 'Produce', kind: 'Modify', anyOf: ['meal.stock.record'] },
    { label: 'Reconcile', kind: 'Modify', anyOf: ['meal.stock.record'] },
  ],
  'Supplies': [
    { label: 'Request', kind: 'Create', anyOf: ['purchase.request.raise'] },
    { label: 'Decision', kind: 'Review', anyOf: ['purchase.request.approve'] },
    { label: 'Delivery', kind: 'Modify', anyOf: ['stores.receipt.record'] },
    { label: 'Send or hand out', kind: 'Modify', anyOf: ['stores.issue.record'] },
    { label: 'Confirm', kind: 'Modify', anyOf: ['meal.stock.record'] },
  ],
  'Purchase': [
    { label: 'Request', kind: 'Create', anyOf: ['purchase.request.raise'] },
    { label: 'Review', kind: 'Review', anyOf: ['purchase.request.approve'] },
    { label: 'Quotes', kind: 'Modify', anyOf: ['tender.draft'] },
    { label: 'Order', kind: 'Create', anyOf: ['tender.draft'] },
    { label: 'Decision', kind: 'Review', anyOf: ['purchase.request.approve'] },
  ],
  'Invoice': [
    { label: 'Record', kind: 'Create', anyOf: ['contract.invoice.record'] },
    { label: 'Review', kind: 'Review', anyOf: ['contract.payment.approve'] },
    { label: 'Release if approved', kind: 'Modify', anyOf: ['contract.payment.release'] },
  ],
  'Asset': [
    { label: 'Register', kind: 'Create', anyOf: ['asset.custody.record'] },
    { label: 'Custody', kind: 'Modify', anyOf: ['asset.custody.record'] },
    { label: 'Verify', kind: 'Review', anyOf: ['asset.custody.record', 'asset.valuation.record'] },
  ],
  'Repair': [
    { label: 'Report', kind: 'Create', anyOf: ['asset.read', 'asset.custody.record', 'work.order.assign', 'meal.stock.record', 'room.task.assign', 'room.task.complete', 'temple.operations.read'] },
    { label: 'Assign', kind: 'Modify', anyOf: ['work.order.assign'] },
    { label: 'Repair', kind: 'Modify', anyOf: ['work.order.complete', 'work.order.submit'] },
    { label: 'Sign off', kind: 'Review', anyOf: ['work.order.certify'] },
  ],
  'Property': [
    { label: 'Register', kind: 'Create', anyOf: ['estate.lease.record'] },
    { label: 'Lease', kind: 'Create', anyOf: ['estate.lease.record'] },
    { label: 'Decision', kind: 'Review', anyOf: ['estate.lease.approve'] },
    { label: 'Rent due', kind: 'Modify', anyOf: ['estate.lease.record'] },
    { label: 'Receipt', kind: 'Modify', anyOf: ['estate.rent.collect'] },
  ],
  'Complaint': [
    { label: 'Record', kind: 'Create', anyOf: ['support.request.route'] },
    { label: 'Assign', kind: 'Modify', anyOf: ['support.request.route'] },
    { label: 'Respond', kind: 'Modify', anyOf: ['support.request.resolve'] },
    { label: 'Resolve', kind: 'Modify', anyOf: ['support.request.resolve'] },
  ],
  'Missing person': [
    { label: 'Report', kind: 'Create', anyOf: ['support.request.route'] },
    { label: 'Locate', kind: 'Modify', anyOf: ['support.request.route'] },
    { label: 'Reunite', kind: 'Modify', anyOf: ['support.request.route'] },
    { label: 'Close', kind: 'Modify', anyOf: ['support.request.route'] },
  ],
  'Ritual': [
    { label: 'Service profile', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Schedule or cancel', kind: 'Create', anyOf: ['ritual.schedule.propose'] },
    { label: 'Assign priest', kind: 'Modify', anyOf: ['ritual.schedule.propose'] },
    { label: 'Record service', kind: 'Modify', anyOf: ['ritual.fulfil'] },
  ],
  'Cleaning round': [
    { label: 'Schedule', kind: 'Create', anyOf: ['module.tasks.assign'] },
    { label: 'Assign', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Submit', kind: 'Modify', anyOf: ['room.task.complete', 'work.order.submit'] },
    { label: 'Inspect', kind: 'Review', anyOf: ['module.tasks.assign', 'room.task.assign'] },
  ],
  'Festival': [
    { label: 'Plan', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Submit', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Decision', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Go live', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Close', kind: 'Modify', anyOf: ['module.tasks.assign', 'slot.configure'] },
  ],
  'Incident': [
    { label: 'Report', kind: 'Create', anyOf: ['incident.report', 'module.tasks.assign'] },
    { label: 'Acknowledge', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Resolve', kind: 'Modify', anyOf: ['module.tasks.assign'] },
  ],
  'Pilgrim service': [
    { label: 'Book or cancel', kind: 'Create', anyOf: ['ticket.issue'] },
    { label: 'Completion', kind: 'Modify', anyOf: ['ritual.fulfil'] },
  ],
  'Item custody': [
    { label: 'Deposit', kind: 'Create', anyOf: ['ticket.issue'] },
    { label: 'Return', kind: 'Modify', anyOf: ['ticket.issue'] },
  ],
  'Parking': [
    { label: 'Entry', kind: 'Create', anyOf: ['ticket.issue'] },
    { label: 'Exit', kind: 'Modify', anyOf: ['ticket.issue'] },
  ],
  'Heritage custody': [
    { label: 'Request or cancel', kind: 'Create', anyOf: ['ritual.schedule.propose', 'slot.configure'] },
    { label: 'Authorise', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Hand over', kind: 'Modify', anyOf: ['asset.custody.record'] },
    { label: 'Acknowledge', kind: 'Modify', anyOf: ['ritual.fulfil'] },
    { label: 'Return', kind: 'Modify', anyOf: ['ritual.fulfil'] },
    { label: 'Receive', kind: 'Modify', anyOf: ['asset.custody.record'] },
  ],
  'Heritage register': [
    { label: 'Intake', kind: 'Create', anyOf: ['asset.custody.record'] },
    { label: 'Valuation', kind: 'Modify', anyOf: ['asset.valuation.record'] },
  ],
  'Tender': [
    { label: 'Draft', kind: 'Create', anyOf: ['tender.draft'] },
    { label: 'Route', kind: 'Modify', anyOf: ['tender.route'] },
    { label: 'Sanction', kind: 'Review', anyOf: ['purchase.request.approve'] },
    { label: 'Publish', kind: 'Modify', anyOf: ['tender.route'] },
    { label: 'Open bids', kind: 'Modify', anyOf: ['tender.route'] },
    { label: 'Award', kind: 'Review', anyOf: ['tender.award'] },
  ],
  'Contract': [
    { label: 'Create', kind: 'Create', anyOf: ['tender.draft'] },
    { label: 'Accept', kind: 'Modify', anyOf: ['work.order.submit'] },
    { label: 'Execute', kind: 'Review', anyOf: ['tender.award'] },
    { label: 'Complete', kind: 'Modify', anyOf: ['work.order.certify'] },
    { label: 'Close', kind: 'Review', anyOf: ['work.order.certify'] },
  ],
  'Decision': [
    { label: 'Resolution', kind: 'Create', anyOf: ['policy.propose'] },
    { label: 'Vote', kind: 'Review', anyOf: ['governance.case.vote'] },
    { label: 'Close vote', kind: 'Modify', anyOf: ['policy.propose'] },
    { label: 'Sign', kind: 'Review', anyOf: ['governance.case.sign'] },
  ],
  'Government case': [
    { label: 'Open', kind: 'Create', anyOf: ['government.case.draft'] },
    { label: 'Route', kind: 'Modify', anyOf: ['government.case.route'] },
    { label: 'Review', kind: 'Review', anyOf: ['government.case.review'] },
    { label: 'Decide', kind: 'Review', anyOf: ['government.case.decide'] },
  ],
  'Shift': [
    { label: 'Schedule', kind: 'Create', anyOf: ['module.tasks.assign'] },
    { label: 'Assign', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Publish', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Attendance', kind: 'Modify', anyOf: ['module.tasks.assign'] },
  ],
  'Payroll': [
    { label: 'Prepare', kind: 'Create', anyOf: ['finance.reconcile'] },
    { label: 'Decision', kind: 'Review', anyOf: ['staff.budget.approve'] },
    { label: 'Export', kind: 'View', anyOf: ['finance.reconcile'] },
  ],
  'Budget': [
    { label: 'Propose', kind: 'Create', anyOf: ['staff.budget.propose'] },
    { label: 'Decision', kind: 'Review', anyOf: ['staff.budget.approve'] },
    { label: 'Actuals', kind: 'Modify', anyOf: ['finance.reconcile'] },
  ],
  'Contract labour': [
    { label: 'Propose budget', kind: 'Create', anyOf: ['staff.budget.propose'] },
    { label: 'Decision', kind: 'Review', anyOf: ['staff.budget.approve'] },
    { label: 'Engage', kind: 'Modify', anyOf: ['staff.assignment.propose'] },
    { label: 'Close', kind: 'Modify', anyOf: ['staff.assignment.propose'] },
  ],
  'Oversight': [
    { label: 'Acknowledge', kind: 'Modify', anyOf: ['oversight.flag.act'] },
    { label: 'Respond', kind: 'Modify', anyOf: ['oversight.flag.respond'] },
    { label: 'Remediation', kind: 'Modify', anyOf: ['oversight.flag.respond', 'oversight.flag.act'] },
    { label: 'Verify', kind: 'Review', anyOf: ['oversight.flag.close'] },
  ],
  'Visit': [
    { label: 'Schedule', kind: 'Create', anyOf: ['oversight.flag.act'] },
    { label: 'Record findings', kind: 'Modify', anyOf: ['inspection.record'] },
  ],
  'Scholarship': [
    { label: 'Apply', kind: 'Create', anyOf: ['support.request.route', 'slot.configure', 'module.tasks.assign'] },
    { label: 'Verify', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Decision', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Disburse if approved', kind: 'Modify', anyOf: ['finance.reconcile'] },
  ],
  'Programme': [
    { label: 'Book', kind: 'Create', anyOf: ['module.tasks.assign', 'slot.configure'] },
    { label: 'Payment', kind: 'Modify', anyOf: ['finance.reconcile'] },
    { label: 'Complete', kind: 'Modify', anyOf: ['module.tasks.assign'] },
  ],
  'Course': [
    { label: 'Create', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Open', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Enrol', kind: 'Modify', anyOf: ['module.tasks.assign', 'slot.configure', 'support.request.route'] },
    { label: 'Attendance', kind: 'Modify', anyOf: ['ritual.fulfil', 'module.tasks.assign', 'slot.configure'] },
    { label: 'Close', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Publication': [
    { label: 'Create', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Rights', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Review', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Service closure': [
    { label: 'Propose', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Confirm', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Finish closure', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Reopen', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Evidence export': [
    { label: 'Request', kind: 'Create', anyOf: ['oversight.export.request'] },
    { label: 'Decision', kind: 'Review', anyOf: ['oversight.export.approve'] },
  ],
  'Service point': [
    { label: 'Register', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Update details', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Set availability', kind: 'Modify', anyOf: ['module.tasks.assign', 'slot.configure'] },
  ],
  'Pilgrim visit': [
    { label: 'Entry', kind: 'Create', anyOf: ['ticket.issue'] },
    { label: 'Lost pass if needed', kind: 'Modify', anyOf: ['ticket.issue'] },
    { label: 'Review claim', kind: 'Review', anyOf: ['module.tasks.assign'] },
    { label: 'Exit', kind: 'Modify', anyOf: ['ticket.issue'] },
  ],
  'Lost claim token': [
    { label: 'Record claim', kind: 'Create', anyOf: ['ticket.issue'] },
    { label: 'Verify claim', kind: 'Review', anyOf: ['module.tasks.assign'] },
    { label: 'Check release status', kind: 'View', anyOf: ['ticket.issue'] },
  ],
  'Custody handover': [
    { label: 'Take custody', kind: 'Create', anyOf: ['ticket.issue'] },
    { label: 'Offer handover', kind: 'Modify', anyOf: ['ticket.issue'] },
    { label: 'Accept or take over', kind: 'Modify', anyOf: ['ticket.issue', 'module.tasks.assign'] },
    { label: 'Resolve disputes', kind: 'Review', anyOf: ['module.tasks.assign'] },
  ],
  'Unclaimed item': [
    { label: 'Propose disposal', kind: 'Create', anyOf: ['module.tasks.assign'] },
    { label: 'Review disposal', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Tonsure': [
    { label: 'Roster', kind: 'Create', anyOf: ['module.tasks.assign'] },
    { label: 'Booking or walk-in', kind: 'Create', anyOf: ['ticket.issue'] },
    { label: 'Check in', kind: 'Modify', anyOf: ['ticket.issue'] },
    { label: 'Complete', kind: 'Modify', anyOf: ['ritual.fulfil'] },
  ],
  'Service fees': [
    { label: 'Propose', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Review', kind: 'Review', anyOf: ['tariff.approve'] },
  ],
  'Pilgrim service setup': [
    { label: 'Proposal', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Decision', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Transport route': [
    { label: 'Draft', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Publish', kind: 'Modify', anyOf: ['temple.publish', 'policy.approve'] },
    { label: 'Withdraw if needed', kind: 'Modify', anyOf: ['slot.configure', 'temple.publish', 'policy.approve'] },
  ],
  'Asset maintenance': [
    { label: 'Set schedule', kind: 'Create', anyOf: ['work.order.assign'] },
    { label: 'Generate orders', kind: 'Modify', anyOf: ['work.order.assign'] },
  ],
  'Spare parts': [
    { label: 'Register part', kind: 'Create', anyOf: ['asset.custody.record'] },
    { label: 'Record movement', kind: 'Modify', anyOf: ['asset.custody.record'] },
  ],
  'Asset value': [
    { label: 'Record valuation', kind: 'Create', anyOf: ['asset.valuation.record'] },
    { label: 'Review value', kind: 'Review', anyOf: ['adjustment.approve'] },
    { label: 'Record depreciation', kind: 'Modify', anyOf: ['finance.reconcile'] },
  ],
  'Asset evidence': [
    { label: 'Protect evidence', kind: 'Modify', anyOf: ['policy.approve'] },
    { label: 'Review retention', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Asset tag': [
    { label: 'Issue', kind: 'Create', anyOf: ['asset.custody.record'] },
    { label: 'Verify by scan', kind: 'View', anyOf: ['asset.custody.record'] },
    { label: 'Retire', kind: 'Modify', anyOf: ['asset.custody.record'] },
  ],
  'Asset disposal': [
    { label: 'Propose', kind: 'Create', anyOf: ['asset.custody.record'] },
    { label: 'Review', kind: 'Review', anyOf: ['adjustment.approve'] },
  ],
  'Asset transfer': [
    { label: 'Propose', kind: 'Create', anyOf: ['asset.custody.record'] },
    { label: 'Review', kind: 'Review', anyOf: ['adjustment.approve'] },
    { label: 'Receive', kind: 'Modify', anyOf: ['asset.custody.record'] },
  ],
  'Assisted review': [
    { label: 'Check case or duplicates', kind: 'View', anyOf: ['support.request.route'] },
    { label: 'Review suggestion', kind: 'Modify', anyOf: ['support.request.route'] },
  ],
  'Ticket sale': [
    { label: 'Reserve', kind: 'Create', anyOf: ['ticket.issue'] },
    { label: 'Payment', kind: 'Modify', anyOf: ['ticket.issue'] },
    { label: 'Print paid tickets', kind: 'Modify', anyOf: ['ticket.print'] },
  ],
  'Gate enrolment': [
    { label: 'Unused code', kind: 'Modify', anyOf: ['device.register', 'device.manage'] },
    { label: 'Enrolled device', kind: 'Modify', anyOf: ['device.manage'] },
  ],
  'Device availability': [
    { label: 'Disable if needed', kind: 'Modify', anyOf: ['device.manage'] },
    { label: 'Restore service', kind: 'Modify', anyOf: ['device.manage'] },
    { label: 'Remove for good', kind: 'Modify', anyOf: ['device.manage'] },
  ],
  'Offering revision': [
    { label: 'Request review', kind: 'Create', anyOf: ['catalogue.offering.submit'] },
    { label: 'Submit revision', kind: 'Modify', anyOf: ['catalogue.offering.submit'] },
    { label: 'Decide', kind: 'Review', anyOf: ['catalogue.offering.review'] },
  ],
  'Property auction': [
    { label: 'Open', kind: 'Create', anyOf: ['estate.lease.record'] },
    { label: 'Record bids', kind: 'Modify', anyOf: ['estate.lease.record'] },
    { label: 'Award or cancel', kind: 'Review', anyOf: ['estate.lease.approve'] },
  ],
  'Encroachment': [
    { label: 'Report', kind: 'Create', anyOf: ['estate.lease.record'] },
    { label: 'Issue notice', kind: 'Modify', anyOf: ['estate.lease.record'] },
    { label: 'Resolve', kind: 'Review', anyOf: ['estate.lease.approve'] },
  ],
  'Lease deposit': [
    { label: 'Record deed', kind: 'Create', anyOf: ['estate.lease.record'] },
    { label: 'Demand', kind: 'Modify', anyOf: ['estate.lease.record'] },
    { label: 'Collect', kind: 'Modify', anyOf: ['estate.rent.collect'] },
    { label: 'Refund if due', kind: 'Modify', anyOf: ['estate.rent.collect'] },
  ],
  'Lease renewal': [
    { label: 'Propose', kind: 'Create', anyOf: ['estate.lease.record'] },
    { label: 'Review', kind: 'Review', anyOf: ['estate.lease.approve'] },
  ],
  'Rent revision': [
    { label: 'Propose', kind: 'Create', anyOf: ['estate.lease.record'] },
    { label: 'Review', kind: 'Review', anyOf: ['estate.lease.approve'] },
  ],
  'Lease closure': [
    { label: 'Request', kind: 'Create', anyOf: ['estate.lease.record'] },
    { label: 'Review', kind: 'Review', anyOf: ['estate.lease.approve'] },
  ],
  'Property notice': [
    { label: 'Issue', kind: 'Create', anyOf: ['estate.lease.record'] },
    { label: 'Dispatch', kind: 'Modify', anyOf: ['estate.lease.record'] },
    { label: 'Delivery outcome', kind: 'Modify', anyOf: ['estate.lease.record'] },
    { label: 'Link case if needed', kind: 'Modify', anyOf: ['estate.lease.record', 'estate.lease.approve'] },
  ],
  'Property accounts': [
    { label: 'Pay charge', kind: 'Modify', anyOf: ['estate.rent.collect'] },
    { label: 'Print receipt', kind: 'View', anyOf: ['estate.rent.collect'] },
    { label: 'Import statement', kind: 'Create', anyOf: ['estate.rent.collect'] },
    { label: 'Clear entry', kind: 'Modify', anyOf: ['estate.rent.collect', 'finance.reconcile', 'estate.lease.approve'] },
    { label: 'Export', kind: 'View', anyOf: ['estate.rent.collect'] },
  ],
  'Festival announcements': [
    { label: 'Consent', kind: 'Create', anyOf: ['module.tasks.assign', 'incident.report'] },
    { label: 'Announcement', kind: 'Create', anyOf: ['module.tasks.assign'] },
    { label: 'Review', kind: 'Review', anyOf: ['module.tasks.assign', 'slot.configure'] },
    { label: 'Broadcast', kind: 'Modify', anyOf: ['module.tasks.assign'] },
  ],
  'Festival counter': [
    { label: 'Prices', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Review', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Sale', kind: 'Create', anyOf: ['incident.report', 'module.tasks.assign'] },
    { label: 'Void if needed', kind: 'Modify', anyOf: ['incident.report', 'module.tasks.assign'] },
    { label: 'Void decision', kind: 'Review', anyOf: ['module.tasks.assign'] },
    { label: 'Accept close', kind: 'Modify', anyOf: ['module.tasks.assign'] },
  ],
  'Festival calendar': [
    { label: 'Scan', kind: 'View', anyOf: ['slot.configure', 'module.tasks.assign'] },
    { label: 'Resolve conflicts', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Confirm', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Festival planning': [
    { label: 'Manage feed', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Forecast', kind: 'Modify', anyOf: ['slot.configure', 'module.tasks.assign'] },
  ],
  'Festival referral': [
    { label: 'Refer', kind: 'Create', anyOf: ['module.tasks.assign'] },
    { label: 'Delivery', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Acknowledge', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Outcome', kind: 'Modify', anyOf: ['module.tasks.assign'] },
  ],
  'Festival changes': [
    { label: 'Amend plan', kind: 'Modify', anyOf: ['slot.configure', 'module.tasks.assign'] },
    { label: 'Cancel if needed', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Festival staffing': [
    { label: 'Create shift', kind: 'Create', anyOf: ['module.tasks.assign'] },
    { label: 'Assign staff', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Attendance', kind: 'Modify', anyOf: ['incident.report'] },
  ],
  'Crowd control': [
    { label: 'Count', kind: 'Create', anyOf: ['incident.report', 'module.tasks.assign'] },
    { label: 'Queue action', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Escalate if needed', kind: 'Modify', anyOf: ['incident.report', 'module.tasks.assign'] },
  ],
  'Festival notice': [
    { label: 'Draft', kind: 'Create', anyOf: ['module.tasks.assign', 'slot.configure'] },
    { label: 'Publish', kind: 'Modify', anyOf: ['module.tasks.assign', 'slot.configure'] },
  ],
  'Festival sanitation': [
    { label: 'Request', kind: 'Create', anyOf: ['module.tasks.assign'] },
    { label: 'Link round', kind: 'Modify', anyOf: ['module.tasks.assign'] },
  ],
  'Festival operations': [
    { label: 'Temporary counters', kind: 'Create', anyOf: ['module.tasks.assign'] },
    { label: 'Transport departures', kind: 'Modify', anyOf: ['module.tasks.assign'] },
  ],
  'Procession': [
    { label: 'Start or cancel', kind: 'Modify', anyOf: ['module.tasks.assign', 'incident.report'] },
    { label: 'Complete', kind: 'Modify', anyOf: ['module.tasks.assign', 'incident.report'] },
  ],
  'Festival review': [
    { label: 'Draft', kind: 'Create', anyOf: ['module.tasks.assign'] },
    { label: 'Submit', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Review', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Close finding', kind: 'Modify', anyOf: ['module.tasks.assign'] },
  ],
  // TF-1: temple-managed funds (Hundi administrator proposes, the Executive Officer decides).
  'Funds': [
    { label: 'Propose', kind: 'Create', anyOf: ['finance.reconcile', 'temple.operations.read'] },
    { label: 'EO decision', kind: 'Review', anyOf: ['temple.operations.read'] },
    { label: 'District Commissioner decision', kind: 'Review', anyOf: ['registry.approve'] },
  ],
  'Hundi register': [
    { label: 'Register box', kind: 'Create', anyOf: ['hundi.count.record'] },
    { label: 'Update box', kind: 'Modify', anyOf: ['hundi.count.record'] },
  ],
  'Count discrepancy': [
    { label: 'Review or recount', kind: 'Review', anyOf: ['temple.operations.read', 'finance.reconcile', 'adjustment.approve'] },
    { label: 'Record authorised adjustment', kind: 'Modify', anyOf: ['hundi.count.record', 'finance.reconcile'] },
  ],
  'Donation certificate': [
    { label: 'Request', kind: 'Create', anyOf: ['finance.reconcile'] },
    { label: 'Issue or decline', kind: 'Review', anyOf: ['adjustment.approve'] },
    { label: 'Revoke if needed', kind: 'Modify', anyOf: ['adjustment.approve'] },
  ],
  'Valuable transfer': [
    { label: 'Offer transfer', kind: 'Create', anyOf: ['asset.custody.record'] },
    { label: 'Accept or decline', kind: 'Modify', anyOf: ['asset.custody.record'] },
  ],
  'Valuable disposal': [
    { label: 'Propose', kind: 'Create', anyOf: ['asset.custody.record'] },
    { label: 'Review', kind: 'Review', anyOf: ['adjustment.approve'] },
  ],
  'Fund alerts': [
    { label: 'Review alert', kind: 'View', anyOf: ['finance.reconcile', 'temple.operations.read', 'hundi.count.record', 'asset.custody.record', 'adjustment.approve'] },
    { label: 'Investigate collection', kind: 'Modify', anyOf: ['finance.reconcile', 'adjustment.approve', 'asset.custody.record', 'finance.oversight.read'] },
  ],
  'Budget reconciliation': [
    { label: 'Map accounts', kind: 'Create', anyOf: ['finance.reconcile'] },
    { label: 'Collect actuals', kind: 'Modify', anyOf: ['finance.reconcile'] },
    { label: 'Reconcile', kind: 'Modify', anyOf: ['finance.reconcile'] },
  ],
  'Payroll exception': [
    { label: 'Resolve exception', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Check delivery', kind: 'View', anyOf: ['finance.reconcile'] },
  ],
  'Committee meeting': [
    { label: 'Schedule', kind: 'Create', anyOf: ['policy.propose'] },
    { label: 'Record meeting', kind: 'Modify', anyOf: ['policy.propose'] },
    { label: 'Minutes', kind: 'Modify', anyOf: ['policy.propose'] },
    { label: 'Sign', kind: 'Review', anyOf: ['governance.case.sign'] },
  ],
  'Governance follow-up': [
    { label: 'Assign', kind: 'Create', anyOf: ['policy.propose'] },
    { label: 'Complete', kind: 'Modify', anyOf: ['governance.case.vote', 'policy.propose'] },
  ],
  'Inspection findings': [
    { label: 'Inspection', kind: 'Create', anyOf: ['inspection.record'] },
    { label: 'Finding', kind: 'Create', anyOf: ['audit.finding.record'] },
    { label: 'Respond', kind: 'Modify', anyOf: ['temple.operations.read'] },
    { label: 'Review closure', kind: 'Review', anyOf: ['audit.finding.close', 'inspection.record'] },
  ],
  'Direction compliance': [
    { label: 'Report', kind: 'Create', anyOf: ['temple.operations.read', 'government.case.route'] },
    { label: 'Verify', kind: 'Review', anyOf: ['government.case.review'] },
  ],
  'Court order': [
    { label: 'Record order', kind: 'Create', anyOf: ['government.case.draft'] },
    { label: 'Update order', kind: 'Modify', anyOf: ['government.case.draft'] },
    { label: 'Hearing', kind: 'Modify', anyOf: ['government.case.draft'] },
  ],
  'Organisation structure': [
    { label: 'Create unit', kind: 'Create', anyOf: ['staff.assignment.propose'] },
    { label: 'Create position', kind: 'Create', anyOf: ['staff.assignment.propose'] },
    { label: 'Assign holder', kind: 'Modify', anyOf: ['staff.assignment.propose'] },
  ],
  'Delegation': [
    { label: 'Propose', kind: 'Create', anyOf: ['staff.assignment.propose'] },
    { label: 'Review', kind: 'Review', anyOf: ['staff.assignment.approve'] },
    { label: 'Activate', kind: 'Modify', anyOf: ['staff.assignment.propose'] },
    { label: 'Revoke if needed', kind: 'Modify', anyOf: ['staff.assignment.propose', 'staff.assignment.approve'] },
  ],
  'Module approver': [
    { label: 'Hand over', kind: 'Create', anyOf: ['staff.assignment.approve'] },
    { label: 'Take back', kind: 'Modify', anyOf: ['staff.offboard', 'staff.assignment.approve'] },
  ],
  'Worker induction': [
    { label: 'Register', kind: 'Create', anyOf: ['staff.assignment.propose'] },
    { label: 'Induct', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Update status', kind: 'Modify', anyOf: ['staff.assignment.propose'] },
  ],
  'Lost property': [
    { label: 'Report', kind: 'Create', anyOf: ['support.request.route'] },
    { label: 'Match', kind: 'Modify', anyOf: ['support.request.route'] },
    { label: 'Review claim', kind: 'Review', anyOf: ['support.request.route'] },
    { label: 'Release or dispose', kind: 'Modify', anyOf: ['support.request.route'] },
  ],
  'Support restriction': [
    { label: 'Request', kind: 'Create', anyOf: ['support.request.route'] },
    { label: 'Review', kind: 'Review', anyOf: ['support.request.route'] },
    { label: 'Lift restriction', kind: 'Modify', anyOf: ['support.request.route'] },
  ],
  'Service recovery': [
    { label: 'Appeal', kind: 'Create', anyOf: ['support.request.route'] },
    { label: 'Record remedy', kind: 'Modify', anyOf: ['support.request.route'] },
    { label: 'Verify remedy', kind: 'Review', anyOf: ['support.request.route'] },
    { label: 'Close callback', kind: 'Modify', anyOf: ['support.request.route'] },
  ],
  'Heritage gift': [
    { label: 'Record', kind: 'Create', anyOf: ['asset.custody.record'] },
    { label: 'Move into register', kind: 'Modify', anyOf: ['asset.custody.record'] },
  ],
  'Heritage hold': [
    { label: 'Suspend', kind: 'Modify', anyOf: ['asset.custody.record', 'policy.approve'] },
    { label: 'Reinstate', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Heritage restoration': [
    { label: 'Propose', kind: 'Create', anyOf: ['asset.custody.record'] },
    { label: 'Decision', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Start', kind: 'Modify', anyOf: ['asset.custody.record'] },
    { label: 'Complete', kind: 'Modify', anyOf: ['asset.custody.record'] },
    { label: 'Verify', kind: 'Review', anyOf: ['asset.valuation.record'] },
  ],
  'Heritage custodian change': [
    { label: 'Replace', kind: 'Modify', anyOf: ['policy.approve'] },
    { label: 'Accept each item', kind: 'Modify', anyOf: ['asset.custody.record'] },
  ],
  'Heritage inspection': [
    { label: 'Start', kind: 'Create', anyOf: ['asset.valuation.record', 'asset.custody.record'] },
    { label: 'Check items', kind: 'Modify', anyOf: ['asset.valuation.record', 'asset.custody.record'] },
    { label: 'Submit', kind: 'Modify', anyOf: ['asset.valuation.record', 'asset.custody.record'] },
    { label: 'Countersign', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Heritage discrepancy': [
    { label: 'Respond', kind: 'Modify', anyOf: ['asset.custody.record'] },
    { label: 'Decision', kind: 'Review', anyOf: ['adjustment.approve'] },
  ],
  'Heritage insurance': [
    { label: 'Propose', kind: 'Create', anyOf: ['finance.reconcile'] },
    { label: 'Decision', kind: 'Review', anyOf: ['adjustment.approve'] },
    { label: 'Bind policy', kind: 'Modify', anyOf: ['finance.reconcile'] },
    { label: 'Renew', kind: 'Modify', anyOf: ['finance.reconcile'] },
  ],
  'Heritage incident': [
    { label: 'Report', kind: 'Create', anyOf: ['asset.custody.record', 'asset.valuation.record', 'ritual.fulfil'] },
    { label: 'Document', kind: 'Modify', anyOf: ['asset.custody.record', 'adjustment.approve'] },
    { label: 'Claim if needed', kind: 'Modify', anyOf: ['finance.reconcile'] },
    { label: 'Claim decision', kind: 'Modify', anyOf: ['finance.reconcile'] },
    { label: 'Recovery or repair', kind: 'Modify', anyOf: ['asset.custody.record'] },
    { label: 'Close', kind: 'Review', anyOf: ['adjustment.approve'] },
  ],
  'Heritage archive': [
    { label: 'Seal', kind: 'Modify', anyOf: ['adjustment.approve', 'policy.approve'] },
    { label: 'Restore if needed', kind: 'Modify', anyOf: ['adjustment.approve', 'policy.approve'] },
  ],
  'Heritage import': [
    { label: 'Upload', kind: 'Create', anyOf: ['asset.custody.record'] },
    { label: 'Review', kind: 'Review', anyOf: ['asset.custody.record', 'asset.valuation.record'] },
    { label: 'Apply', kind: 'Modify', anyOf: ['asset.custody.record'] },
  ],
  'Room maintenance': [
    { label: 'Report fault', kind: 'Create', anyOf: ['room.task.complete', 'room.task.assign', 'room.booking.write'] },
    { label: 'Take out of service', kind: 'Modify', anyOf: ['room.ready.release'] },
    { label: 'Return after repair', kind: 'Modify', anyOf: ['room.ready.release'] },
  ],
  'Kitchen stock': [
    { label: 'Ingredient', kind: 'Create', anyOf: ['meal.stock.record'] },
    { label: 'Receive lot', kind: 'Create', anyOf: ['meal.stock.record'] },
    { label: 'Discard if needed', kind: 'Modify', anyOf: ['meal.stock.record'] },
  ],
  'Hospitality accounts': [
    { label: 'Deposit', kind: 'Create', anyOf: ['finance.reconcile'] },
    { label: 'Settlement', kind: 'Modify', anyOf: ['finance.reconcile'] },
    { label: 'Resolve exceptions', kind: 'Review', anyOf: ['adjustment.approve'] },
    { label: 'Export', kind: 'View', anyOf: ['finance.reconcile'] },
  ],
  'Account mapping': [
    { label: 'Propose', kind: 'Create', anyOf: ['finance.reconcile'] },
    { label: 'Review', kind: 'Review', anyOf: ['adjustment.approve'] },
  ],
  'Test payment': [
    { label: 'Simulate outcome', kind: 'Modify', anyOf: ['room.booking.write', 'ticket.issue', 'meal.fulfil'] },
    { label: 'Check payment status', kind: 'View', anyOf: ['room.booking.write', 'ticket.issue', 'meal.fulfil'] },
  ],
  'Printed slip': [
    { label: 'Print', kind: 'View', anyOf: ['room.booking.write', 'room.checkin', 'ticket.issue', 'meal.fulfil'] },
    { label: 'Retry if failed', kind: 'Modify', anyOf: ['room.booking.write', 'room.checkin', 'ticket.issue', 'meal.fulfil'] },
  ],
  'Guest identity': [
    { label: 'Capture', kind: 'Create', anyOf: ['room.checkin'] },
    { label: 'Authorised lookup', kind: 'View', anyOf: ['room.guest.id.reveal'] },
  ],
  'Room block': [
    { label: 'Request', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Decision', kind: 'Review', anyOf: ['room.block.approve'] },
    { label: 'Release', kind: 'Modify', anyOf: ['slot.configure', 'room.block.approve'] },
  ],
  'Meal availability': [
    { label: 'Offering', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Service slot', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Stock', kind: 'Modify', anyOf: ['meal.stock.record'] },
  ],
  'Officer succession': [
    { label: 'Propose', kind: 'Create', anyOf: ['staff.assignment.propose'] },
    { label: 'Review', kind: 'Review', anyOf: ['staff.assignment.approve'] },
    { label: 'Apply', kind: 'Modify', anyOf: ['staff.assignment.propose'] },
  ],
  'Hall setup': [
    { label: 'Propose hall', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Review', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Tariff', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Programme changes': [
    { label: 'Reschedule or cancel', kind: 'Modify', anyOf: ['module.tasks.assign', 'slot.configure'] },
    { label: 'Refund if due', kind: 'Modify', anyOf: ['finance.reconcile'] },
  ],
  'Course certificate': [
    { label: 'Propose', kind: 'Create', anyOf: ['module.tasks.assign', 'slot.configure'] },
    { label: 'Decision', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Animal register': [
    { label: 'Register', kind: 'Create', anyOf: ['module.tasks.assign', 'slot.configure'] },
    { label: 'Record event', kind: 'Create', anyOf: ['module.tasks.assign', 'slot.configure'] },
    { label: 'Verify', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Goshala records': [
    { label: 'Sponsorship', kind: 'Create', anyOf: ['finance.reconcile'] },
    { label: 'Feed', kind: 'Modify', anyOf: ['module.tasks.assign'] },
    { label: 'Produce', kind: 'Modify', anyOf: ['module.tasks.assign'] },
  ],
  'Scholarship scheme': [
    { label: 'Propose', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Decision', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Close', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Affiliate listing': [
    { label: 'Register or update', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Check link', kind: 'Modify', anyOf: ['slot.configure', 'module.tasks.assign'] },
    { label: 'Review', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Withdraw', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Public card': [
    { label: 'Draft', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Publish', kind: 'Review', anyOf: ['policy.approve', 'slot.configure'] },
    { label: 'Withdraw', kind: 'Modify', anyOf: ['slot.configure', 'policy.approve'] },
  ],
  'Evidence pack': [
    { label: 'Prepare', kind: 'Create', anyOf: ['oversight.export.request'] },
    { label: 'Review', kind: 'Review', anyOf: ['oversight.export.approve'] },
    { label: 'Replace if needed', kind: 'Modify', anyOf: ['oversight.export.request'] },
  ],
  'Evidence disclosure': [
    { label: 'Prepare', kind: 'Create', anyOf: ['oversight.export.request'] },
    { label: 'Review', kind: 'Review', anyOf: ['oversight.export.approve'] },
    { label: 'Withdraw', kind: 'Modify', anyOf: ['oversight.export.request', 'oversight.export.approve'] },
  ],
  'Oversight escalation': [
    { label: 'Check deadlines', kind: 'View', anyOf: ['oversight.flag.act'] },
    { label: 'Escalate', kind: 'Modify', anyOf: ['oversight.flag.act'] },
  ],
  'Vendor onboarding': [
    { label: 'Record', kind: 'Create', anyOf: ['tender.draft'] },
    { label: 'Decision', kind: 'Review', anyOf: ['purchase.request.approve'] },
  ],
  'Maintenance bill': [
    { label: 'Submit', kind: 'Create', anyOf: ['work.order.submit'] },
    { label: 'Verify', kind: 'Review', anyOf: ['work.order.certify'] },
    { label: 'Decision', kind: 'Review', anyOf: ['contract.payment.approve'] },
    { label: 'Release if approved', kind: 'Modify', anyOf: ['contract.payment.release'] },
  ],
  'Maintenance rework': [
    { label: 'Raise', kind: 'Create', anyOf: ['work.order.assign'] },
    { label: 'Rectify', kind: 'Modify', anyOf: ['work.order.submit'] },
    { label: 'Accept', kind: 'Review', anyOf: ['work.order.certify'] },
  ],
  'Sealed bids': [
    { label: 'Envelopes', kind: 'Create', anyOf: ['tender.draft'] },
    { label: 'Bid', kind: 'Modify', anyOf: ['work.order.submit'] },
    { label: 'Financial opening', kind: 'Modify', anyOf: ['tender.route'] },
  ],
  'Tender clarification': [
    { label: 'Ask', kind: 'Create', anyOf: ['work.order.submit'] },
    { label: 'Answer', kind: 'Modify', anyOf: ['tender.draft'] },
  ],
  'Reverse auction': [
    { label: 'Open', kind: 'Create', anyOf: ['tender.route'] },
    { label: 'Bid', kind: 'Modify', anyOf: ['work.order.submit'] },
    { label: 'Close', kind: 'Modify', anyOf: ['tender.route'] },
  ],
  'Tender challenge': [
    { label: 'File', kind: 'Create', anyOf: ['work.order.submit'] },
    { label: 'Decision', kind: 'Review', anyOf: ['tender.award'] },
  ],
  'Tender security': [
    { label: 'Bid deposit', kind: 'Create', anyOf: ['work.order.submit'] },
    { label: 'Performance security', kind: 'Modify', anyOf: ['tender.draft'] },
    { label: 'Release', kind: 'Modify', anyOf: ['contract.payment.release'] },
  ],
  'Rate contract': [
    { label: 'Create', kind: 'Create', anyOf: ['tender.draft'] },
    { label: 'Execute', kind: 'Review', anyOf: ['tender.award'] },
  ],
  'Concession': [
    { label: 'Create', kind: 'Create', anyOf: ['tender.draft'] },
    { label: 'Bid', kind: 'Modify', anyOf: ['work.order.submit'] },
    { label: 'Award', kind: 'Review', anyOf: ['tender.award'] },
  ],
  'Ritual statement': [
    { label: 'Prepare', kind: 'Create', anyOf: ['finance.reconcile'] },
    { label: 'Decision', kind: 'Review', anyOf: ['adjustment.approve'] },
    { label: 'Release', kind: 'Modify', anyOf: ['contract.payment.release'] },
  ],
  'Ritual restrictions': [
    { label: 'Declare', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Decide', kind: 'Review', anyOf: ['adjustment.approve'] },
    { label: 'Lift', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Endowed service': [
    { label: 'Record', kind: 'Create', anyOf: ['ritual.schedule.propose'] },
    { label: 'Link', kind: 'Modify', anyOf: ['ritual.schedule.propose'] },
    { label: 'Generate', kind: 'Modify', anyOf: ['ritual.schedule.propose'] },
    { label: 'End', kind: 'Modify', anyOf: ['ritual.schedule.propose'] },
  ],
  'Ritual booking day': [
    { label: 'Open bookings', kind: 'Create', anyOf: ['ritual.schedule.propose'] },
    { label: 'Prepare or start', kind: 'Modify', anyOf: ['ritual.schedule.propose', 'ritual.fulfil'] },
    { label: 'Record what happened', kind: 'Modify', anyOf: ['ritual.fulfil', 'ritual.schedule.propose'] },
  ],
  'Ritual exception': [
    { label: 'Settle each booking', kind: 'Modify', anyOf: ['ritual.schedule.propose'] },
    { label: 'Resolve the exception', kind: 'Modify', anyOf: ['ritual.schedule.propose'] },
  ],
  'Seva prasada': [
    { label: 'Grant', kind: 'Create', anyOf: ['ritual.schedule.propose'] },
    { label: 'Release', kind: 'Modify', anyOf: ['ritual.schedule.propose', 'ritual.fulfil'] },
  ],
  'Free seva places': [
    { label: 'Ask', kind: 'Create', anyOf: ['ritual.schedule.propose', 'temple.operations.read'] },
    { label: 'Decision', kind: 'Review', anyOf: ['temple.operations.read'] },
    { label: 'Cancel if needed', kind: 'Modify', anyOf: ['ritual.schedule.propose', 'temple.operations.read'] },
  ],
  'Ritual materials': [
    { label: 'Ask Stores', kind: 'Create', anyOf: ['ritual.schedule.propose'] },
    { label: 'Reserve and issue', kind: 'Create', anyOf: ['stores.issue.record'] },
    { label: 'Priest confirms', kind: 'Review', anyOf: ['ritual.fulfil'] },
    { label: 'Used, wasted or returned', kind: 'Modify', anyOf: ['ritual.fulfil'] },
    { label: 'Check returns', kind: 'Review', anyOf: ['stores.issue.record'] },
    { label: 'Close', kind: 'Modify', anyOf: ['stores.issue.record', 'ritual.schedule.propose'] },
  ],
  'Priest leave': [
    { label: 'Record leave', kind: 'Create', anyOf: ['ritual.schedule.propose'] },
    { label: 'Ask for a replacement', kind: 'Create', anyOf: ['ritual.schedule.propose'] },
    { label: 'Decision', kind: 'Review', anyOf: ['temple.operations.read'] },
    { label: 'End leave', kind: 'Modify', anyOf: ['ritual.schedule.propose'] },
  ],
  'Recurring ritual series': [
    { label: 'Schedule', kind: 'Create', anyOf: ['ritual.schedule.propose'] },
    { label: 'Decision', kind: 'Review', anyOf: ['temple.operations.read'] },
  ],
  'Deity home visit': [
    { label: 'Book', kind: 'Create', anyOf: ['ritual.schedule.propose', 'ritual.fulfil', 'slot.configure'] },
    { label: 'Pay', kind: 'Modify', anyOf: ['ritual.schedule.propose', 'ritual.fulfil', 'slot.configure'] },
    { label: 'Send out', kind: 'Modify', anyOf: ['ritual.schedule.propose', 'ritual.fulfil', 'slot.configure'] },
    { label: 'Bring back', kind: 'Modify', anyOf: ['ritual.schedule.propose', 'ritual.fulfil', 'slot.configure'] },
    { label: 'Cancel or refund', kind: 'Review', anyOf: ['ritual.schedule.propose', 'slot.configure', 'refund.approve'] },
  ],
  'Deity day rate': [
    { label: 'Add or change', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'EO decision', kind: 'Review', anyOf: ['tariff.approve'] },
  ],
  'Ritual supplies': [
    { label: 'Set requirements', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Issue materials', kind: 'Modify', anyOf: ['stores.issue.record'] },
  ],
  'Calendar source': [
    { label: 'Propose', kind: 'Create', anyOf: ['registry.propose'] },
    { label: 'Decide', kind: 'Review', anyOf: ['registry.approve'] },
    { label: 'Adopt', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Priest qualification': [
    { label: 'Record', kind: 'Create', anyOf: ['staff.assignment.propose'] },
    { label: 'Verify', kind: 'Review', anyOf: ['staff.assignment.approve'] },
    { label: 'Revoke if needed', kind: 'Modify', anyOf: ['staff.assignment.approve'] },
  ],
  'Cleaning contract': [
    { label: 'Draft', kind: 'Create', anyOf: ['module.tasks.assign'] },
    { label: 'Review', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Update status', kind: 'Modify', anyOf: ['module.tasks.assign'] },
  ],
  'Cleaning invoice': [
    { label: 'Record', kind: 'Create', anyOf: ['contract.invoice.record'] },
    { label: 'Decision', kind: 'Review', anyOf: ['contract.payment.approve'] },
    { label: 'Payout', kind: 'Modify', anyOf: ['contract.payment.release'] },
  ],
  'Cleaning shift': [
    { label: 'Plan', kind: 'Create', anyOf: ['sanitation.work.assign'] },
    { label: 'Check in', kind: 'Modify', anyOf: ['sanitation.task.perform'] },
    { label: 'Check out or mark absent', kind: 'Modify', anyOf: ['sanitation.task.perform', 'sanitation.work.assign'] },
    { label: 'Review', kind: 'Review', anyOf: ['sanitation.work.assign'] },
  ],
  'Cleaning materials': [
    { label: 'Request', kind: 'Create', anyOf: ['sanitation.materials.request'] },
    { label: 'Reserve', kind: 'Modify', anyOf: ['stores.issue.record'] },
    { label: 'Close', kind: 'Modify', anyOf: ['stores.issue.record'] },
  ],
  'Cleaning registers': [
    { label: 'Record', kind: 'Create', anyOf: ['sanitation.waste.record', 'sanitation.hazard.report', 'sanitation.round.inspect'] },
    { label: 'Follow up', kind: 'Modify', anyOf: ['sanitation.round.inspect', 'sanitation.task.perform'] },
    { label: 'Close hazard', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Cleaning supplies': [
    { label: 'Item', kind: 'Create', anyOf: ['stores.receipt.record'] },
    { label: 'Receive', kind: 'Modify', anyOf: ['stores.receipt.record'] },
    { label: 'Issue', kind: 'Modify', anyOf: ['stores.issue.record'] },
    { label: 'Use or return', kind: 'Modify', anyOf: ['room.task.complete', 'stores.receipt.record'] },
    { label: 'Adjust if needed', kind: 'Modify', anyOf: ['stores.receipt.record'] },
  ],
  'Cleaning sensor': [
    { label: 'Register', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Update status', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Cleaning setup': [
    { label: 'Area', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Draft checklist', kind: 'Create', anyOf: ['slot.configure'] },
    { label: 'Review', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Cleaning follow-up': [
    { label: 'Assign', kind: 'Create', anyOf: ['module.tasks.assign'] },
    { label: 'Complete', kind: 'Modify', anyOf: ['module.tasks.assign', 'room.task.assign', 'room.task.complete', 'work.order.assign'] },
  ],
  'Stock transfer': [
    { label: 'Dispatch', kind: 'Create', anyOf: ['stores.issue.record'] },
    { label: 'Receive', kind: 'Modify', anyOf: ['stores.receipt.record'] },
    { label: 'Settle a difference', kind: 'Review', anyOf: ['purchase.request.approve'] },
  ],
  'Emergency purchase': [
    { label: 'Raise', kind: 'Create', anyOf: ['tender.draft'] },
    { label: 'Decide', kind: 'Review', anyOf: ['purchase.request.approve', 'registry.approve'] },
    { label: 'Review', kind: 'Review', anyOf: ['contract.payment.approve', 'purchase.request.approve'] },
  ],
  'Emergency purchase policy': [
    { label: 'Propose', kind: 'Create', anyOf: ['purchase.request.approve'] },
    { label: 'Approve', kind: 'Review', anyOf: ['registry.approve'] },
  ],
  'Stocktake': [
    { label: 'Count', kind: 'Create', anyOf: ['stores.receipt.record'] },
    { label: 'Approve', kind: 'Review', anyOf: ['purchase.request.approve'] },
  ],
  'Delivery verification': [
    { label: 'Count', kind: 'Create', anyOf: ['stores.receipt.record'] },
    { label: 'Settle', kind: 'Review', anyOf: ['purchase.request.approve'] },
  ],
  'Item catalogue': [
    { label: 'Propose', kind: 'Create', anyOf: ['purchase.request.raise'] },
    { label: 'Approve', kind: 'Review', anyOf: ['purchase.request.approve'] },
  ],
  'Kitchen materials': [
    { label: 'Ask', kind: 'Create', anyOf: ['purchase.request.raise'] },
    { label: 'Reserve', kind: 'Modify', anyOf: ['stores.issue.record'] },
    { label: 'Return or waste', kind: 'Modify', anyOf: ['stores.issue.record', 'purchase.request.raise'] },
    { label: 'Quality check', kind: 'Review', anyOf: ['purchase.request.approve'] },
    { label: 'Close', kind: 'Modify', anyOf: ['stores.issue.record', 'purchase.request.approve'] },
  ],
  'Stock write-off': [
    { label: 'Proposal', kind: 'Create', anyOf: ['stores.receipt.record'] },
    { label: 'Decision', kind: 'Review', anyOf: ['purchase.request.approve'] },
  ],
  'Kitchen stock conversion': [
    { label: 'Recognise', kind: 'Modify', anyOf: ['purchase.request.approve'] },
    { label: 'Record the cost', kind: 'Modify', anyOf: ['purchase.request.approve'] },
    { label: 'Check the report', kind: 'View', anyOf: ['purchase.request.approve', 'stores.receipt.record'] },
  ],
  'Supplier payment details': [
    { label: 'Propose', kind: 'Create', anyOf: ['purchase.request.raise'] },
    { label: 'Decision', kind: 'Review', anyOf: ['purchase.request.approve'] },
  ],
  'Order change': [
    { label: 'Propose', kind: 'Create', anyOf: ['purchase.request.raise'] },
    { label: 'Decision', kind: 'Review', anyOf: ['purchase.request.approve'] },
  ],
  'Stock count': [
    { label: 'Count', kind: 'Create', anyOf: ['stores.receipt.record'] },
    { label: 'Review', kind: 'Review', anyOf: ['purchase.request.approve'] },
  ],
  'Stock quality': [
    { label: 'Quality check', kind: 'Review', anyOf: ['meal.hygiene.record'] },
    { label: 'Return if needed', kind: 'Modify', anyOf: ['stores.receipt.record'] },
    { label: 'Supplier credit', kind: 'Create', anyOf: ['contract.invoice.record', 'purchase.request.approve'] },
  ],
  'Vendor register': [
    { label: 'Register', kind: 'Create', anyOf: ['tender.draft'] },
    { label: 'Verify', kind: 'Review', anyOf: ['purchase.request.approve'] },
    { label: 'Restrict or reinstate', kind: 'Modify', anyOf: ['purchase.request.approve'] },
  ],
  'Tender changes': [
    { label: 'Amend notice', kind: 'Modify', anyOf: ['tender.draft'] },
    { label: 'Cancel', kind: 'Modify', anyOf: ['tender.route'] },
    { label: 'Retender if needed', kind: 'Create', anyOf: ['tender.draft'] },
  ],
  'Bid evaluation': [
    { label: 'Declaration', kind: 'Create', anyOf: ['tender.evaluate'] },
    { label: 'Evaluate', kind: 'Modify', anyOf: ['tender.evaluate'] },
    { label: 'Finalise', kind: 'Review', anyOf: ['tender.evaluate'] },
  ],
  'Works amendment': [
    { label: 'Propose', kind: 'Create', anyOf: ['tender.draft'] },
    { label: 'Review', kind: 'Review', anyOf: ['tender.award'] },
  ],
  'Works milestone': [
    { label: 'Progress', kind: 'Modify', anyOf: ['work.order.assign'] },
    { label: 'Claim', kind: 'Create', anyOf: ['work.order.submit'] },
    { label: 'Certify', kind: 'Review', anyOf: ['work.order.certify'] },
  ],
  'Works measurement': [
    { label: 'Record', kind: 'Create', anyOf: ['work.order.assign'] },
    { label: 'Acknowledge', kind: 'Modify', anyOf: ['work.order.submit'] },
    { label: 'Check', kind: 'Review', anyOf: ['work.order.certify'] },
  ],
  'Defect repair': [
    { label: 'Report', kind: 'Create', anyOf: ['work.order.assign'] },
    { label: 'Rectify', kind: 'Modify', anyOf: ['work.order.submit'] },
    { label: 'Verify', kind: 'Review', anyOf: ['work.order.certify'] },
  ],
  'Works bill': [
    { label: 'Record', kind: 'Create', anyOf: ['contract.invoice.record'] },
    { label: 'Decision', kind: 'Review', anyOf: ['contract.payment.approve'] },
    { label: 'Release if approved', kind: 'Modify', anyOf: ['contract.payment.release'] },
  ],
  'Staff departure': [
    { label: 'Approve departure', kind: 'Create', anyOf: ['staff.offboard'] },
    { label: 'End sessions', kind: 'Modify', anyOf: ['staff.offboard'] },
    { label: 'Revoke access', kind: 'Modify', anyOf: ['staff.offboard'] },
  ],
  'Temporary access': [
    { label: 'Delegate', kind: 'Create', anyOf: ['*'] },
    { label: 'Revoke', kind: 'Modify', anyOf: ['staff.offboard'] },
  ],
  'New temple': [
    { label: 'Register', kind: 'Create', anyOf: ['registry.propose'] },
    { label: 'Nominate officer', kind: 'Modify', anyOf: ['registry.propose'] },
    { label: 'Administrator', kind: 'Modify', anyOf: ['registry.propose'] },
  ],
  'Ticketing activation': [
    { label: 'Request', kind: 'Create', anyOf: ['registry.module.request'] },
    { label: 'Configure', kind: 'Modify', anyOf: ['registry.module.request'] },
    { label: 'Submit', kind: 'Modify', anyOf: ['registry.module.request'] },
  ],
  'Offering settings': [
    { label: 'Propose', kind: 'Create', anyOf: ['tariff.propose'] },
    { label: 'Decision', kind: 'Review', anyOf: ['tariff.approve'] },
  ],
  'Online booking of an offering': [
    { label: 'Propose', kind: 'Create', anyOf: ['tariff.propose'] },
    { label: 'Decision', kind: 'Review', anyOf: ['tariff.approve', 'catalogue.offering.review'] },
    { label: 'Pause or resume', kind: 'Modify', anyOf: ['tariff.approve'] },
  ],
  'Sankalpa details of an offering': [
    { label: 'Propose', kind: 'Create', anyOf: ['tariff.propose'] },
    { label: 'Decision', kind: 'Review', anyOf: ['tariff.approve', 'catalogue.offering.review'] },
  ],
  'Statewide catalogue': [
    { label: 'Publish', kind: 'Create', anyOf: ['catalogue.definition.publish'] },
    { label: 'Adopt', kind: 'Modify', anyOf: ['catalogue.offering.submit'] },
  ],
  'Ticket slot': [
    { label: 'Capacity', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Availability', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Assisted booking': [
    { label: 'Waitlist if full', kind: 'Create', anyOf: ['ticket.issue'] },
    { label: 'Book available places', kind: 'Create', anyOf: ['ticket.issue'] },
  ],
  'Queue token': [
    { label: 'Issue', kind: 'Create', anyOf: ['ticket.issue', 'module.tasks.assign'] },
    { label: 'Call', kind: 'Modify', anyOf: ['ticket.issue', 'module.tasks.assign'] },
    { label: 'Outcome', kind: 'Modify', anyOf: ['ticket.issue', 'module.tasks.assign'] },
  ],
  'Receipt template': [
    { label: 'Draft', kind: 'Create', anyOf: ['policy.propose'] },
    { label: 'Decision', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Endowment': [
    { label: 'Propose', kind: 'Create', anyOf: ['policy.propose'] },
    { label: 'Decide', kind: 'Review', anyOf: ['policy.approve'] },
    { label: 'Payment', kind: 'Modify', anyOf: ['policy.propose'] },
    { label: 'Perform service', kind: 'Modify', anyOf: ['policy.propose', 'policy.approve'] },
  ],
  'Room deposit': [
    { label: 'Collect', kind: 'Create', anyOf: ['room.booking.write'] },
    { label: 'Check out', kind: 'Modify', anyOf: ['room.checkout'] },
    { label: 'Review deductions', kind: 'Review', anyOf: ['room.charge.dispute'] },
  ],
  'Meal dispatch': [
    { label: 'Send', kind: 'Create', anyOf: ['meal.stock.record'] },
    { label: 'Acknowledge', kind: 'Modify', anyOf: ['meal.fulfil'] },
  ],
  'Notifications': [
    { label: 'Read', kind: 'View', anyOf: ['*'] },
    { label: 'Retry failed delivery', kind: 'Modify', anyOf: ['asset.custody.record', 'adjustment.approve', 'finance.reconcile'] },
  ],
  'Booking cancellation': [
    { label: 'Cancel or mark no-show', kind: 'Modify', anyOf: ['room.booking.write'] },
    { label: 'Check availability and refund', kind: 'View', anyOf: ['room.booking.write'] },
  ],
  'Coupon cancellation': [
    { label: 'Cancel coupon', kind: 'Modify', anyOf: ['meal.fulfil', 'ticket.issue'] },
    { label: 'Check stock and refund', kind: 'View', anyOf: ['meal.fulfil', 'ticket.issue'] },
  ],
  'Batch release': [
    { label: 'Release or hold', kind: 'Modify', anyOf: ['meal.hygiene.record', 'slot.configure'] },
    { label: 'Check served coupons', kind: 'View', anyOf: ['meal.fulfil', 'slot.configure'] },
  ],
  'Food registration': [
    { label: 'Record', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Add the paper', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Verify', kind: 'Modify', anyOf: ['tariff.approve'] },
    { label: 'Settings', kind: 'Modify', anyOf: ['slot.configure'] },
  ],
  'Kitchen entry': [
    { label: 'Record entry', kind: 'Modify', anyOf: ['meal.stock.record', 'meal.hygiene.record'] },
    { label: 'Record exit', kind: 'Modify', anyOf: ['meal.stock.record', 'meal.hygiene.record'] },
  ],
  'Uncollected prasada': [
    { label: 'Mark uncollected', kind: 'Modify', anyOf: ['meal.fulfil'] },
    { label: 'Re-issue once', kind: 'Modify', anyOf: ['tariff.approve'] },
  ],
  'Shelf life': [
    { label: 'Propose', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Decide', kind: 'Modify', anyOf: ['tariff.approve'] },
  ],
  'Online sale of a meal': [
    { label: 'Ask', kind: 'Modify', anyOf: ['slot.configure', 'tariff.propose'] },
    { label: 'Decide', kind: 'Modify', anyOf: ['tariff.approve'] },
    { label: 'Pause at once', kind: 'Modify', anyOf: ['tariff.approve'] },
  ],
  'Serving time closure': [
    { label: 'Close', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Check the refunds', kind: 'View', anyOf: ['slot.configure', 'meal.fulfil'] },
  ],
  'Delivery count': [
    { label: 'Count the delivery in', kind: 'Modify', anyOf: ['meal.stock.record'] },
    { label: 'Check where each lot went', kind: 'View', anyOf: ['meal.stock.record'] },
  ],
  'Coupon reprint': [
    { label: 'Reprint', kind: 'Modify', anyOf: ['tariff.approve'] },
    { label: 'Check the coupon history', kind: 'View', anyOf: ['tariff.approve'] },
  ],
  'Payment reversal': [
    { label: 'Record the reversal', kind: 'Modify', anyOf: ['tariff.approve'] },
    { label: 'Check the refund owed', kind: 'View', anyOf: ['tariff.approve'] },
  ],
  'Sponsored Annadanam': [
    { label: 'Link the donation', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Review the serving', kind: 'Modify', anyOf: ['tariff.approve'] },
  ],
  'Counter order': [
    { label: 'Take order', kind: 'Modify', anyOf: ['meal.fulfil'] },
    { label: 'Check the coupons and receipt', kind: 'View', anyOf: ['meal.fulfil'] },
  ],
  'Head count': [
    { label: 'Count', kind: 'Modify', anyOf: ['meal.fulfil'] },
    { label: 'Check the total', kind: 'View', anyOf: ['meal.fulfil'] },
  ],
  'Release reservation': [
    { label: 'Release', kind: 'Modify', anyOf: ['ticket.issue'] },
    { label: 'Check slot availability', kind: 'View', anyOf: ['ticket.issue'] },
  ],
  'Publication media': [
    { label: 'Attach media', kind: 'Modify', anyOf: ['slot.configure'] },
    { label: 'Review rights', kind: 'Review', anyOf: ['policy.approve'] },
  ],
  'Ornament photos': [
    { label: 'Add photo or document', kind: 'Modify', anyOf: ['asset.custody.record', 'asset.valuation.record'] },
    { label: 'Check it on the item', kind: 'View', anyOf: ['asset.custody.record', 'asset.valuation.record'] },
  ],
  'Appraisal evidence': [
    { label: 'Appraiser details', kind: 'Modify', anyOf: ['asset.valuation.record'] },
    { label: 'Attach report', kind: 'Modify', anyOf: ['asset.valuation.record'] },
  ],
  'Gate access': [
    { label: 'Issue code', kind: 'Create', anyOf: ['device.register'] },
    { label: 'Enrol device', kind: 'Modify', anyOf: ['admission.redeem'] },
    { label: 'Scan ticket', kind: 'Modify', anyOf: ['admission.redeem'] },
  ],
  'Printer enrolment': [
    { label: 'Issue code', kind: 'Create', anyOf: ['device.register'] },
    { label: 'Pair printer', kind: 'Modify', anyOf: ['device.register'] },
  ],
  'Workspace': [
    { label: 'Select assignment', kind: 'View', anyOf: ['*'] },
  ],
  'Module change': [
    { label: 'Proposal', kind: 'Create', anyOf: ['registry.propose'] },
    { label: 'Independent decision', kind: 'Review', anyOf: ['registry.approve'] },
  ],
  'Find a user or role': [
    { label: 'Create a new user', kind: 'Create', anyOf: ['staff.account.create'] },
    { label: 'Add or remove a role', kind: 'Modify', anyOf: ['staff.invite', 'staff.assignment.propose'] },
    { label: 'Change your own roles', kind: 'Modify', anyOf: ['staff.invite'] },
    { label: 'Remove a person', kind: 'Modify', anyOf: ['staff.offboard', 'staff.assignment.approve'] },
  ],
  'Counter sale and shift': [
    { label: 'Open the till', kind: 'Create', anyOf: ['staff.session.end'] },
    { label: 'Reserve places', kind: 'Create', anyOf: ['ticket.issue'] },
    { label: 'Take payment', kind: 'Modify', anyOf: ['ticket.issue'] },
    { label: 'Print tickets', kind: 'Modify', anyOf: ['ticket.print'] },
    { label: 'Scan at entry', kind: 'Modify', anyOf: ['admission.redeem'] },
    { label: 'Close the till', kind: 'Modify', anyOf: ['ticket.issue', 'staff.session.end'] },
  ],
  'Review and follow up': [
    { label: 'Review and follow up', kind: 'View', anyOf: ['oversight.state.read', 'oversight.jurisdiction.read', 'finance.oversight.read'] },
  ],
};

// Actions inside a combined stage are listed separately when they need different
// permissions or have a different effect on a record.
export const relatedActions: Record<string, GuideAction[]> = {
  'Printed slip': [{label:'Approve a reprint',kind:'Review',anyOf:['room.block.approve','ticket.reprint.approve']}],
  'Ticket slot': [{label:'Create a slot',kind:'Create',anyOf:['slot.configure']}],
  'Cash handover': [{label:'Cancel an unaccepted float',kind:'Modify',anyOf:['staff.session.end']}],
  'Counter sale and shift': [
    {label:'Count and accept the float',kind:'Modify',anyOf:['ticket.issue']},
    {label:'Review a variance',kind:'Review',anyOf:['adjustment.approve']},
  ],
  'Module activation': [{label:'Withdraw a request',kind:'Modify',anyOf:['registry.module.request']}],
  'Admission exception': [{label:'Record an exception',kind:'Create',anyOf:['admission.exception.record']}],
  'Festival changes': [{label:'Remove a plan item',kind:'Delete',anyOf:['slot.configure','module.tasks.assign']}],
};

// Focused walkthroughs reuse the same permission gates as their record journeys.
const [requestFloat, issueFloat, countFloat, closeShift, receiveCash, reviewVariance] = guideActions['Cash handover'];
const assignment = guideActions['Counter setup'][3];
const cashierView = (label:string): GuideAction => ({label,kind:'View',anyOf:countFloat.anyOf});
guideActions['Open a cash till'] = [requestFloat,issueFloat,countFloat,cashierView('Check till status')];
guideActions['Close till'] = [cashierView('Find your till'),closeShift,receiveCash];
guideActions['Assign tickets'] = [
  { ...assignment,kind:'View',label:'Choose a counter' }, assignment, cashierView('Check the sales screen'),
];
relatedActions['Open a cash till'] = relatedActions['Cash handover'];
relatedActions['Close till'] = [reviewVariance];
relatedActions['Ticketing activation'] = [guideActions['Registry change'][1]];

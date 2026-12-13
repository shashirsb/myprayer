// Illustrated counter walkthrough. Examples are fictional and contain no live records.
export const counterGuide = [
['ticket-6','Open the till','Supervisor + you','Get ready to take cash',[
['Check the top right of your screen','Check the temple name and your cashier assignment. If either is wrong, open My assignment and choose the correct temple and role.'],
['Open the Counter menu','Open Services, find Counter and select Cash tills. The page title is Counter cash tills.'],
['Find your counter','Set Day to today and select Show. Look under Counter and cashier. Use only the row with your name and counter.'],
['Check the Status column','Open means you can skip to Reserve places. If the status is Closing, follow the handover instructions on the right before continuing.'],
['Get your opening cash','Ask the Ticketing Supervisor to give you change for your shift. This is called a float. They select Issue float. Refresh Cash tills and find your issued float.'],
['Count the notes and coins yourself','For example, two ₹100 notes and one ₹50 note add up to ₹250. Enter 250 in Float counted (₹) only if that is what you received.'],
['Select Accept float once','Look at Status again. Do not take cash from a visitor until your own till says Open.']
],'Why is cash paused?','Example: the previous till says Closing. The cashier has entered a count, but the supervisor has not recorded the handover yet.','Hand the cash to a Ticketing Supervisor other than yourself. They open Cash tills, find the previous shift, enter Cash received (₹) and select Receive cash. They can then issue your new float. Finance checks any difference separately.','Ticketing Supervisor','Your row says Open. You can now take cash at this counter.',[
['I cannot find my row','Check the day, your counter and My assignment. Ask the supervisor whether opening cash was issued to you at this counter.'],
['My count does not match','Count again with the supervisor. If the float is disputed, the supervisor must cancel it and issue a new one. Never change your count just to make it match.']]],
['ticket-1','Reserve places','You','Choose a time and quantity',[
['Quick Print · Services → Counter → Quick Print','Choose a ticket, quantity and payment method. Select Reserve & pay once. Check payment, attach a photo or verify your face if required, and choose a printer if asked. Wait for All tickets printed before selecting Next visitor.'],
['Missing a ticket?','Ask the Ticketing Supervisor to open Services → Devices → Counters → Assign tickets. Also check today’s slot and remaining places.'],
['Ask what the visitor wants','Confirm the darshan or seva, date, time and number of people.'],
['Open the sales page','Open Services, find Counter and select the Counter link. Find Open slots with remaining places. Only today’s slots are shown, using Indian Standard Time (IST).'],
['Find the right row','Read Date, Time (IST), Offering and Price back to the visitor. Check Remaining is enough for everyone.'],
['Choose the number of places','In Hold places, choose the number of visitors. For example, choose 2 for two people.'],
['Select Reserve places once','A hold is a temporary reservation. It keeps these places aside while the visitor pays.'],
['Keep the hold reference','Copy the reference from the Hold heading. Check the quantity, total and expiry time before you take money.']
],'No suitable time?','The slot may have ended, sold out or not been published.','Check the offering and date. Offer another available time. If the expected slot is missing, ask the supervisor to check the published schedule.','Ticketing Supervisor','The Hold page shows the right offering, quantity and price. The hold is active.',[['I lost the reservation','Go to Counter. Paste the reference into Resume by reference and select Find sale. Check the payment status before starting another sale.']]],
['ticket-2','Take payment','You','Collect the correct amount',[
['Open the visitor’s hold','After Reserve places the hold opens automatically. To return, open Counter, enter the hold reference under Resume by reference and select Find sale.'],
['Check the booking before taking money','Check the hold is active. If you see Payment received or a receipt, do not take payment again.'],
['Read the total aloud','For example, two places at ₹30 each cost ₹60. Ask how the visitor wants to pay.'],
['Open the Payment list','Select Cash, UPI or Card. Never use Not recorded to get around a blocked cash sale.'],
['For cash, check the till first','If cash is paused, do not accept money. Follow Open the till. When it is open, count the cash and confirm any change due.'],
['Select Create payment order once','Wait for the result. Creating an order alone does not confirm payment. For UPI or card, check the result in MyPrayer.'],
['Check for a receipt','Only move to Print tickets when you see Payment received and the receipt for this booking.']
],'Payment still pending?','MyPrayer has not confirmed the payment yet.','Keep the hold reference. Reopen the same sale with Find sale. If the visitor has paid but there is no receipt, give the supervisor the reference, time and amount. Do not collect twice.','Ticketing Supervisor','Payment received and a receipt appear for the same booking.',[['How do I use the development simulator?','For a simulated sale only, find Local payment simulator and select Simulate successful payment. This does not collect real money.'],['Cash is unavailable','Return to step 1. If the visitor chooses to pay by UPI or card instead, select that method before creating the order.']]],
['ticketing-3','Print tickets','You','Print and hand over the tickets',[
['Open the paid sale','Use the same Hold page. If you left it, go to Counter, enter the reference and select Find sale.'],
['Find the receipt','Check Payment received. Select View tickets if shown. Look for the printing section beside or below the receipt.'],
['If the till is open but printing is blocked','Do not take payment again. Device Support checks the counter ID and printer under Services › Devices › Register. The Ticketing Supervisor enables the devices and assigns the printer to your counter under Services › Devices. Refresh the same receipt.'],
['Complete any required checks','A receipt attachment and your staff photo are separate. Attach the receipt photo if asked. If your staff photo is missing, follow the enrollment instructions on the receipt and sign in again. Select Verify face to print. Preview sample ticket only shows the layout and cannot be used for entry.'],
['Check Number of tickets to print','For two paid places with no tickets printed yet, enter 2. If some are already printed, check how many remain.'],
['Check the printer','Read the printer name. If there is a Printer list, choose the printer at your counter.'],
['Select Print tickets once','Wait for the printer. If nothing comes out, check Print jobs before clicking again.'],
['Check the paper tickets','Count them, check the date and time, and make sure each square QR code is clear. Hand them to the visitor.']
],'Nothing printed?','The job may already have been sent.','Check Print jobs, paper and power. If a ticket needs replacing, use Request reprint and give the reason. Wait for approval. A replacement invalidates the old QR code.','Ticketing Supervisor','The visitor has the correct number of readable tickets for the booked time.',[['No printer listed','Give the supervisor your counter name and ask them to check which active printer is assigned. Do not create another payment.']]],
['ticketing-4','Scan at entry','Gate staff','Check one ticket at a time',[
['Cashier: explain where to go','Tell the visitor when to arrive and to keep the printed QR code visible. Gate staff handle the next steps.'],
['Gate staff: open Gate scanner','Open Gate, then select Gate scanner. Check that you are assigned to this gate.'],
['Ask for one ticket','Find the square QR code. Use the scanner with Scan or enter the ticket QR.'],
['Select Check ticket','Wait for the result for this ticket. A pending scan is not permission to enter.'],
['Read the result','Allow one person through only when admission is confirmed. For a refusal, read the reason and follow the instructions.'],
['Repeat for each person','Use a different valid ticket each time. Check Recent scans at this temple if you need to verify the last result.']
],'Scan refused?','The ticket could be for a different time, already used or replaced.','Check the printed time and whether this is the latest copy. If a review is needed, follow Gate exceptions. Do not override a refusal.','Gate supervisor','Each person admitted has a confirmed scan. The cashier does not need to open the gate screen.',[['The scanner is offline','Keep scans pending. When online, select Reconnect and confirm pending scans. Admit nobody until confirmed.'],['I cannot see Gate','This is expected for a cashier without gate access. Give the visitor their ticket and let the assigned gate staff scan it.']]],
['ticketing-6','Close the till','You + supervisor','Finish your shift',[
['Finish the last sale','Check any pending payments first. Stop taking new cash before counting.'],
['Find your open till','Go to Counter, then select Cash tills. Check Day and select Show. Match your name and counter before continuing.'],
['Sort the notes and coins','Group each value separately. Keep the opening cash with the rest of the till money.'],
['Enter how many of each you have','Under Cash counted by denomination, enter 3 beside ₹100 if you have three ₹100 notes. Enter the number of notes, not 300.'],
['Check your counts and select Close shift','Closing means your count was submitted. You still need to hand over the money.'],
['Give the cash to a different Ticketing Supervisor','The supervisor counts it independently, enters Cash received (₹) and selects Receive cash.'],
['Check the handover','Refresh Cash tills. Confirm the row is no longer Closing. Report any discrepancy using the till reference.']
],'Still says Closing?','Your count is in, but the supervisor has not yet recorded receiving the cash.','Give the supervisor the counter and shift date. Ask them to check the matching row and record receipt. Do not enter another shift count.','Ticketing Supervisor','Receipt of cash is recorded. The counter can be used for a new till even if Finance still needs to review a difference.',[['The two counts differ','Keep both actual counts. An independent Finance Approver reviews disputed amounts. Do not change a count to force a match.']]]
];
const badge=(text,wait=false)=>'<span class="status '+(wait?'wait':'')+'">'+text+'</span>';
export const shiftScreens=[
['Hold · Payment','Cashier',
'<div class="row"><div><b>Morning Darshan</b><em>1 ticket · Cash · ₹50</em></div>'+badge('✓ Payment received')+'</div><div class="row"><span>Receipt</span><b>R-0142</b></div>',
'Look for Payment received and a receipt. If payment is pending, check the same sale before closing.'],
['Counter cash tills','Cashier',
'<div class="buttons">Day <span class="field">13/12/2026</span><span class="key">Show</span></div><div class="row"><div><em>Till</em><b>T-014</b></div><div><em>Counter and cashier</em><b>Counter 01 · Asha</b></div><div class="focus">'+badge('Open')+'</div></div>',
'Example only. Find your own name and counter, then check that the status says Open.'],
['On your desk','Cashier',
'<div class="notes">'+[[100,3],[50,2],[10,1]].map(([v,n])=>'<div><div class="note">₹'+v+'</div><b>'+n+(n===1?' note':' notes')+'</b><em>₹'+(v*n)+'</em></div>').join('')+'</div><div class="row"><b>Total counted</b><b>₹300 + ₹100 + ₹10 = ₹410</b></div>',
'Count all the money in the till, including the opening cash. Your actual amounts will be different.'],
['Cash counted by denomination','Cashier',
'<b>T-014 · Counter 01</b><div class="counts">'+[500,200,100,50,20,10,5,2,1].map(v=>'<div>₹'+v+' × <span class="field '+(v===100?'focus':'')+'">'+({100:3,50:2,10:1}[v]||0)+'</span></div>').join('')+'</div>',
'Three ₹100 notes? Type 3 in the highlighted box. Leave unused values at 0.'],
['Counter cash tills','Cashier',
'<div class="row"><div><b>T-014 · Counter 01</b><em>₹100 × 3　 ₹50 × 2　 ₹10 × 1</em></div><span class="key focus">Close shift</span></div><div class="row"><em>After you select Close shift</em>'+badge('Closing',true)+'</div>',
'Closing means your count is saved. The supervisor still needs to receive the money.'],
['Counter cash tills','Supervisor only',
'<div class="row"><b>T-014 · Counter 01</b>'+badge('Closing',true)+'</div><div class="row"><div><em>Cash received (₹)</em><span class="field">410</span></div><span class="key focus">Receive cash</span></div>',
'The supervisor enters their own independent count. Here they also counted ₹410. The cashier does not perform this step.'],
['Counter cash tills','Cashier',
'<div class="row"><div><em>Till</em><b>T-014</b></div><div><em>Counter and cashier</em><b>Counter 01 · Asha</b></div><div>'+badge('✓ Closed')+'<em>received by Ravi</em></div></div>',
'In this example the counts match and the till closes. If Finance review is needed, check for “received by” and keep the till reference.']
];
export function shiftExample(n){
 const [name,role,screen,tip]=shiftScreens[n];
 const f=document.createElement('figure');f.className='sample';
 f.innerHTML='<figcaption><b>'+name+'</b><span>Example · '+role+'</span></figcaption><div class="screen">'+screen+'</div><div class="tip">'+tip+'</div>';
 return f;
}

// Navigation IDs select existing workflows. Names are checked against the action registry in tests.
export const topics = {
  'eticketing': ['Offering', 'Ticket slot', 'Offering revision', 'Offering settings', 'Statewide catalogue', 'Ticketing activation', 'Module activation', 'Temple profile', 'Module change'],
  'counter': ['Ticket sale', 'Cash handover', 'Reprint', 'Release reservation'],
  'gate': ['Admission exception', 'Gate enrolment', 'Gate access'],
  'refunds': ['Refund', 'Bank settlement'],
  'funds': ['Donation', 'Hundi', 'Hundi register', 'Receipt correction', 'Valuables', 'Count discrepancy', 'Donation certificate', 'Valuable transfer', 'Valuable disposal', 'Fund alerts', 'Endowment', 'Appraisal evidence'],
  'accommodation': ['Stay', 'Housekeeping', 'Room setup', 'Rate', 'Room maintenance', 'Guest identity', 'Room block', 'Room deposit', 'Booking cancellation', 'Printed slip', 'Test payment'],
  'prasada': ['Meal service', 'Rate', 'Kitchen', 'Kitchen stock', 'Meal availability', 'Meal dispatch', 'Coupon cancellation', 'Printed slip', 'Test payment'],
  'stores': ['Supplies', 'Purchase', 'Invoice', 'Stock transfer', 'Stock count', 'Stock quality', 'Vendor register'],
  'assets': ['Asset', 'Repair', 'Asset maintenance', 'Spare parts', 'Asset value', 'Asset evidence', 'Asset tag', 'Asset disposal', 'Asset transfer'],
  'rituals': ['Ritual', 'Service closure', 'Ritual statement', 'Ritual restrictions', 'Endowed service', 'Ritual supplies', 'Calendar source', 'Priest qualification'],
  'governance': ['Decision', 'Government case', 'Committee meeting', 'Governance follow-up', 'Inspection findings', 'Direction compliance', 'Court order'],
  'users': ['Staff access'],
  'staffing': ['Shift', 'Payroll', 'Budget', 'Budget reconciliation', 'Payroll exception', 'Organisation structure', 'Worker induction', 'Staff departure'],
  'institutions': ['Programme', 'Course', 'Scholarship', 'Publication', 'Hall setup', 'Programme changes', 'Course certificate', 'Animal register', 'Goshala records', 'Scholarship scheme', 'Affiliate listing', 'Public card', 'Publication media'],
  'oversight': ['Oversight', 'Visit', 'Evidence pack', 'Evidence disclosure', 'Oversight escalation', 'Evidence export'],
  'tenders': ['Tender', 'Contract', 'Vendor onboarding', 'Maintenance bill', 'Maintenance rework', 'Sealed bids', 'Tender clarification', 'Reverse auction', 'Tender challenge', 'Tender security', 'Rate contract', 'Concession', 'Tender changes', 'Bid evaluation', 'Works amendment', 'Works milestone', 'Works measurement', 'Defect repair', 'Works bill'],
  'heritage': ['Heritage register', 'Heritage custody', 'Heritage inspection', 'Heritage discrepancy', 'Heritage insurance', 'Heritage incident', 'Heritage archive', 'Heritage import'],
  'festivals': ['Festival', 'Incident', 'Festival announcements', 'Festival counter', 'Festival calendar', 'Festival planning', 'Festival referral', 'Festival changes', 'Festival staffing', 'Crowd control', 'Festival notice', 'Festival sanitation', 'Festival operations', 'Procession', 'Festival review'],
  'amenities': ['Pilgrim visit', 'Pilgrim service', 'Item custody', 'Parking', 'Service point', 'Lost claim token', 'Custody handover', 'Unclaimed item', 'Tonsure', 'Service fees', 'Pilgrim service setup', 'Transport route'],
  'sanitation': ['Cleaning round', 'Cleaning contract', 'Cleaning invoice', 'Cleaning supplies', 'Cleaning sensor', 'Cleaning setup', 'Cleaning follow-up'],
  'estate': ['Property', 'Property auction', 'Encroachment', 'Lease deposit', 'Lease renewal', 'Rent revision', 'Lease closure', 'Property notice', 'Property accounts'],
  'grievances': ['Complaint', 'Missing person', 'Lost property', 'Support restriction', 'Service recovery'],
  'devotee': ['Assisted booking', 'Queue token', 'Receipt template', 'Notifications', 'Assisted review'],
  'hospitality-accounts': ['Hospitality accounts', 'Account mapping'],
  'devices': ['Counter setup', 'Device availability', 'Gate enrolment', 'Printer enrolment', 'Gate access'],
  'policies': ['Temple policy', 'Department rules'],
  'audit': ['Evidence export', 'Evidence pack', 'Evidence disclosure'],
  'identity': ['Staff access', 'Access review', 'Organisation structure', 'Delegation', 'Worker induction', 'Officer succession', 'Staff departure', 'Temporary access', 'Workspace'],
  'districts': ['Temple profile', 'Registry change'],
  'registry': ['New temple', 'Registry change', 'Module activation', 'Module change', 'Temple profile'],
  'catalogue': ['Statewide catalogue', 'Offering revision', 'Offering'],
  'hospitality': ['Hospitality accounts', 'Rate', 'Department rules'],
  'modules': ['Oversight', 'Visit', 'Government case', 'Evidence export'],
};

// Sample records, never submitted. Each pair describes one stage of a module's main task.
export const stories = {
  'Temple profile': [
    ['Match the official name and temple identifier with the register. Check the district and location.', 'Lotus Temple · District 01'],
    ['Review the proposed public details. Submit the draft for review and keep its reference.', 'Profile P-12 · Submitted'],
    ['A reviewer compares the draft with the register. Check the published version after approval.', 'P-12 · Published']],
  'New temple': [
    ['Search for the official identifier before registering. Verify the name and jurisdiction.', 'Lotus Temple · District 01'],
    ['Nominate the responsible officer. Check their appointment and effective dates.', 'Officer nomination · Pending review'],
    ['Verify the administrator assignment for this temple before setup continues.', 'Lotus Temple · Administrator assigned']],
  'Statewide catalogue': [
    ['The Ministry publishes a definition with its scope and version.', 'Morning Darshan · Version 2'],
    ['Adopt the published version for this temple. No separate Ministry submission is needed. Check the local tariff and slots.', 'Statewide definition · Check local price']],
  'Access review': [
    ['Match the person and active assignment with the review period.', 'Asha · Counter 01 · Cashier'],
    ['Check which permissions are still required. Record and verify the review outcome.', 'Cashier access · Reviewed']],
  Workspace: [
    ['Open My assignment. Select the role and location where you are working today.', 'Lotus Temple · Cashier'],
    ['Check the role at the top of the workspace before starting a task.', 'Cashier · Counter 01']],
  'Cash handover': [
    ['The supervisor selects the counter and cashier. Check the amount and select Issue float.', 'Counter 01 · ₹250 issued'],
    ['Count the cash yourself. Enter your count and select Accept float.', '₹250 counted · Open'],
    ['Count the money by denomination. Enter the number of notes and select Close shift.', '3 × ₹100 + 2 × ₹50 + 1 × ₹10'],
    ['A different supervisor counts the cash independently and selects Receive cash.', '₹410 received · Closed'],
    ['Finance checks any disputed count separately. Confirm the supervisor recorded receipt before starting a new till.', 'T-014 · Receipt recorded']],
  Reprint: [
    ['Check the original ticket and print result. Give a reason for a replacement.', 'Ticket 12 · Paper jam'],
    ['The authorised reviewer checks the prior print and decides the request.', 'Ticket 12 · Reprint approved'],
    ['Print the approved replacement and explain that the earlier QR code is invalid.', 'Ticket 12 · Copy 2']],
  'Admission exception': [
    ['Check the gate, ticket number and booking window. Read the refusal before taking any further action.', 'Gate 1 · Ticket 21 · Too early'],
    ['An authorised reviewer decides the request. Do not admit anyone until the result confirms entry.', 'Scan 21 · Waiting for decision']],
  'Gate access': [
    ['Device support confirms the station and issues the enrolment code for the correct gate.', 'Gate 1 · Code issued'],
    ['On the intended device enter the code and select Enroll this device. Check the gate name.', 'Gate 1 · Enrolled'],
    ['Scan one ticket and select Check ticket. Wait for the confirmed result.', 'Gate 1 · Entry confirmed']],
  'Bank settlement': [
    ['Check the bank statement date and account before importing.', 'Statement B-12 · 13 December'],
    ['Match each payment reference and amount. Flag unmatched items.', 'Receipt 12 · ₹200 matched'],
    ['Review totals and exceptions before confirmation.', '₹200 collected · ₹200 settled']],
  'Receipt correction': [
    ['Find the original receipt. Explain the error and attach supporting evidence where required.', 'D-14 · Name correction requested'],
    ['A different reviewer compares the original and proposed details. Check the final receipt status.', 'D-14 · Decision recorded']],
  Valuables: [
    ['Match the physical item to the register and confirm who holds it.', 'Item V-02 · Silver bowl'],
    ['Record the assessment against the item and keep the evidence reference.', 'V-02 · Appraisal A-12'],
    ['Check the item, assessment and current custody before verifying.', 'V-02 · Verified']],
  'Room setup': [
    ['Find or register the building where the rooms are located.', 'Guest house · East block'],
    ['Check the room type and maximum number of guests.', 'Double room · 2 guests'],
    ['Register a unique room number under that room type. Check readiness before booking.', 'East block · Room 12']],
  'Ticket slot': [
    ['Check the approved offering, date, time and number of places. Include existing bookings and active holds.', 'Morning Darshan · 50 places'],
    ['Check remaining places and the end time before changing availability.', '40 booked · 2 held · 8 remaining']],
  Purchase: [
    ['Enter the item, unit, quantity and reason for the purchase.', 'Kitchen · Rice · 25 kg'],
    ['The reviewer checks the request against available stock and budget.', 'Request P-03 · Reviewed'],
    ['Compare supplier quotes for the same quantity and delivery conditions.', '25 kg · Quote Q-16'],
    ['Check vendor, price, delivery date and terms on the draft order.', 'PO-19 · 25 kg rice'],
    ['An authorised reviewer decides the order. Verify approval before issuing it.', 'PO-19 · Approved']],

  Offering: [
    ['Select Add item. Enter the name, choose Darshan or Seva and save.', 'Tade Seva · Draft (not submitted)'],
    ['Open the item. Enter the amount, effective date and reason, then select Submit proposal.', '₹10 · Awaiting approval'],
    ['Compare the amount and date, enter a decision reason and select Approve tariff. Only the price is approved.', '₹10 active · Offering still in draft'],
    ['Open the same item as Executive Officer. Enter a reason and select Submit for Ministry review.', 'Tade Seva · Submitted for Ministry review'],
    ['Select the temple’s jurisdiction. Open the submission, check the temple and enter a reason. Select Approve offering or Reject offering.', 'Tade Seva · Approved by Ministry'],
    ['Open Slots and capacity. Check existing slots before adding a date, start, end and capacity. Select Add slot.', '08:00–09:00 · 50 places']],
  Donation: [
    ['Select the fund, enter the amount and payment method, then keep the receipt number.', 'General fund · ₹500 cash · D-104'],
    ['Match the receipt to the collection. Record the deposit reference from the bank.', 'D-104 · Deposit B-20 · ₹500'],
    ['The reviewer compares the bank evidence with the receipts. Investigate any difference before closure.', 'Total ₹500 · Deposited ₹500']],
  Hundi: [
    ['Find the correct box. Check the seal with the witnesses before opening.', 'East entrance · Box 03'],
    ['Sort the contents by value. Record the count with the required witnesses.', '₹100 × 5 · ₹500'],
    ['Compare the independent counts and resolve differences before sign-off.', 'Box 03 · Witness confirmed'], ['Check the verified total before finalising.', 'Box 03 · ₹500 finalised'], ['Match the deposit reference to the opening.', 'Box 03 · Deposit D-10']],
  Stay: [
    ['Confirm the guest, arrival and departure dates. Check capacity before creating a booking.', 'Room 12 · 14–15 December · 1 night'],
    ['Open the booking. Check guest identification and confirm the assigned room is Ready before check-in.', 'Room 12 · Ready → Occupied'],
    ['Confirm the return of keys and settle outstanding charges. Record checkout and send the room for cleaning.', 'Room 12 · Checked out · Cleaning needed']],
  Housekeeping: [
    ['Find the cleaning task for the vacated room. Confirm who is responsible.', 'Room 12 · Assigned to Asha'],
    ['Verify the room is empty and start the assigned task.', 'Room 12 · Cleaning in progress'],
    ['Finish the checklist, report faults and submit the cleaning result.', 'Cleaned · Inspection pending'],
    ['An inspector checks the room. Return failed checks for cleaning again.', 'Inspection passed'],
    ['Release the inspected room. Check the front desk can see it as Ready.', 'Room 12 · Ready']],
  'Meal service': [
    ['Choose the service time. Confirm available portions and the quantity before issuing the coupon.', 'Lunch · 2 portions · C-20'],
    ['Check that the coupon is valid and unused. Hand out the portions and record service once.', 'C-20 · 2 portions served']],
  Kitchen: [
    ['Choose the service date and check ingredient stock for the planned portions.', 'Lunch · 100 meals'],
    ['Record the batch output and any waste separately.', 'Batch 04 · 98 portions + 2 lost'],
    ['Compare production, servings and waste. Explain differences before closing.', '98 served · 2 lost · 100 planned']],
  Supplies: [
    ['Choose the store and item. Enter the quantity and unit needed by the kitchen.', 'Rice · 25 kg'],
    ['The reviewer checks the need and budget. Wait for a decision before receiving goods.', 'Request R-12 · 25 kg approved'],
    ['Match the delivery to the approved request. Record the lot and accepted quantity after checking quality.', 'Lot A7 · 25 kg received'],
    ['Choose released stock and enter the amount leaving the store. Keep the issue slip.', 'Lot A7 · 10 kg issued'],
    ['Kitchen staff compare the delivery to the slip and acknowledge the actual amount received.', '10 kg received · 15 kg left']],
  Asset: [
    ['Give the item a unique number and record where it is kept.', 'Pump P-09 · East tank'],
    ['Identify the worker receiving the item and record the handover.', 'P-09 · Facilities team'],
    ['Find the physical item and compare its number, location and condition to the register.', 'P-09 · East tank · Verified']],
  Ritual: [
    ['Choose the ritual and check its duration.', 'Morning puja · 30 min'],
    ['Check calendar restrictions and select an available time.', 'Monday · 07:00–07:30'],
    ['Check qualifications and overlapping duties before assigning a priest.', '1 available priest · No overlap'],
    ['Open the scheduled service and record what actually happened.', 'Morning puja · Completed']],
  Decision: [
    ['Identify the meeting and record the proposal for members to consider.', 'Meeting 04 · Resolution 2'],
    ['Eligible members record their own choice during the voting window.', 'Resolution 2 · Vote recorded'],
    ['The meeting officer checks eligibility and closes the vote before recording its outcome.', 'Voting closed · Result recorded'],
    ['Compare the final text with the decision and check the required signatures.', 'Resolution 2 · Signed']],
  Shift: [
    ['Choose the post and enter the working date and times.', 'Front desk · 08:00–16:00'],
    ['Check availability and assign the worker to the shift.', 'Front desk · Asha'],
    ['Review the roster for overlapping assignments and publish it.', 'Monday roster · Published'],
    ['Compare scheduled times with the actual arrival and departure. Record exceptions.', '08:10 arrival · 10 minutes late']],
  Programme: [
    ['Choose the hall and check dates and guest capacity before booking.', 'Hall A · 60 guests'],
    ['Match the payment to the booking. Keep the receipt reference.', 'Hall A · Receipt R-72'],
    ['Check the event is over and record completion against the same booking.', 'Hall A · Programme complete']],
  Oversight: [
    ['Open the flag. Check which temple, deadline and officer are named.', 'Flag 17 · East gate'],
    ['The assigned officer records the cause and a proposed correction.', 'Queue congestion · Add a second line'],
    ['Record completed work and attach evidence against the original flag.', 'Flag 17 · Photo attached'],
    ['The reviewer checks the evidence. Return incomplete work or verify closure.', 'Flag 17 · Closure verified']],
  Tender: [
    ['Describe the work and list quantities and units.', 'Hall floor · 40 m²'],
    ['Check the procurement route and approving authority.', 'Floor repair · Tender route'],
    ['Wait for the required sanction and check its limits.', 'Sanction reference S-04'],
    ['Review the notice and submission deadline before publication.', 'Notice T-03 · Published'],
    ['Authorised reviewers open bids only after the deadline and compare the same scope.', 'T-03 · 3 bids received'],
    ['Check evaluation and approval before recording the award.', 'T-03 · Award recorded']],
  'Heritage register': [
    ['Identify the item and record its condition, location and custody reference.', 'Silver lamp · H-09'],
    ['Match the appraisal evidence to the same item and check the recorded assessment.', 'H-09 · Appraisal attached']],
  Festival: [
    ['Set the festival dates, venue and expected crowd.', 'Festival day 1 · 500 visitors'],
    ['Review staffing, sanitation and crowd arrangements before submitting.', 'Plan F-02 · Submitted'],
    ['Check the reviewer’s decision. Resolve returned items before going live.', 'F-02 · Approved'],
    ['Confirm duty teams are ready. Monitor the active plan and report incidents.', 'East entrance · Team on duty'],
    ['Review any open incidents and record the final outcome.', 'F-02 · Closed']],
  'Pilgrim visit': [
    ['Choose the service point and record entry. Give the visitor the pass.', 'Cloakroom · Pass 24'],
    ['Only if the pass is missing, record a claim. Otherwise continue to Exit.', 'Pass 24 · Lost pass claim'],
    ['An authorised reviewer checks the evidence before allowing a replacement.', 'Claim reviewed · Replacement allowed'],
    ['Check the valid pass against the visit, then record exit once.', 'Pass 24 · Visit closed']],
  'Cleaning round': [
    ['Choose the area and time for the next round.', 'North hall · 09:00'],
    ['Check the roster and assign a cleaner.', 'North hall · Team A'],
    ['Complete each check. Record any missed area and submit the result.', 'Floor cleaned · Evidence attached'],
    ['The inspector checks the site. Assign unfinished work again.', 'North hall · Inspection passed']],
  Property: [
    ['Match the property number with the location and supporting documents.', 'Shop 03 · East entrance'],
    ['Enter lease dates, tenant and proposed rent.', 'Shop 03 · ₹3,000 monthly'],
    ['Check the authorised lease decision before raising dues.', 'Lease L-21 · Approved'],
    ['Check the period and outstanding amount against the approved lease.', 'December · ₹3,000 due'],
    ['Apply the payment to the right period and keep the receipt.', 'December · ₹3,000 received']],
  Complaint: [
    ['Capture the concern and location. Give the visitor the complaint reference.', 'G-15 · Missing sign at entry'],
    ['Choose the officer responsible and check the due date.', 'G-15 · Facilities officer'],
    ['Record the action taken against that complaint.', 'Directional sign installed'],
    ['Check the outcome and response before closing.', 'G-15 · Resolved']],
  'Assisted booking': [
    ['Check availability first. If full, explain that a waitlist entry does not guarantee a place.', 'Morning slot · Waiting'],
    ['When a place is available, confirm the visitor still wants it and check the new booking reference.', '1 place · Booking B-18']],
  'Hospitality accounts': [
    ['Match each collection to the deposit reference.', 'Deposit D-24 · ₹800'],
    ['Compare the deposit with the settlement statement.', 'Statement S-06 · ₹800'],
    ['Investigate missing or mismatched entries and record their resolution.', 'D-24 · Difference ₹0'],
    ['Confirm the period and review the totals before exporting.', 'December · ₹800 reconciled']],
  'Counter setup': [
    ['Check Counters first. If the cashier’s station is missing, Device Support registers the exact station ID from the cashier assignment. Opening the cash till is separate.', 'Counter 01'],
    ['Device Support enters a unique printer ID and name. Choose Local test printer (no device) to simulate. Choose ESC/POS only for a connected printer with a print agent.', 'syn-printer-01 · Local test printer'],
    ['The Ticketing Supervisor selects the cashier’s counter, enters the reason and selects Assign printer. The cashier refreshes the paid receipt, prints once and opens Test printer output for a simulation.', 'Counter 01 → P-01'],
    ['The Ticketing Supervisor opens Devices → Counters → Assign tickets. Choose All current and future tickets or Selected tickets only, tick each allowed ticket, enter a reason and save. An empty selection pauses sales here.', 'Counter 01 → Selected tickets only → Darshan']],
  'Temple policy': [
    ['Check the current version and propose the required change with an effective date.', 'Cash till policy · Proposed version 2'],
    ['A different authorised reviewer compares the change and records a decision. Check the effective date.', 'Version 2 · Approved']],
  'Evidence export': [
    ['Choose the authorised scope, reference and date range. Explain why the evidence is needed.', 'Receipt R-72 · One day'],
    ['Check the decision and expiry. Only use an approved export within its scope.', 'R-72 · Access approved']],
  'Staff access': [
    ['Match the worker to the correct temple, role and effective dates.', 'Asha · Cashier · Counter 01'],
    ['Check the proposed assignment and any required confirmation.', 'Counter 01 · Confirmed'],
    ['The authorised reviewer checks the request. Verify the assignment after approval.', 'Cashier · Active']],
  Refund: [
    ['Find the original paid booking. Check eligibility and record the reason.', 'Booking B-04 · ₹50 requested'],
    ['A different authorised person reviews the request and amount.', 'B-04 · Approved'],
    ['Check the payment outcome before making another attempt.', '₹50 refunded · Reference RF-08']],
};

export const examples = [
  ['My assignment · Cashier', 'Counter → Cash tills', 'Counter 01 · Asha · Issued', 'Issued → Count opening cash', '₹100 + ₹100 + ₹50', 'Float counted (₹) · 250', 'Accept float → Open'],
  ['Counter → Quick Print → Reserve & pay', 'Devices → Counters → Assign tickets', 'Morning Darshan · 2 visitors', 'Counter → Open slots with remaining places', '08:00–09:00 · 8 remaining', 'Hold places · 2', 'Reserve places → Hold H-42', 'H-42 · 2 × ₹30 = ₹60'],
  ['Resume by reference · H-42', 'H-42 · Active · Unpaid', '2 × ₹30 = ₹60', 'Payment · Cash', 'Counter 01 · Open', 'Create payment order → Pending', 'Payment received · R-42'],
  ['H-42 · Paid', 'View tickets · R-42', 'Devices · Counter 1 → Printer P-01', 'Receipt photo · Attached', 'Number of tickets to print · 2', 'Printer · P-01', 'Print tickets → Print jobs', '2 tickets · 2 QR codes'],
  ['Entry time · 08:00–09:00', 'Gate → Gate scanner', 'Ticket 01 · Scan QR', 'Check ticket → Wait for result', 'Admission confirmed · 1 visitor', 'Ticket 02 · Scan separately'],
];

export const artwork = {
  eticketing:'ticketing-1', counter:'print-counter', gate:'ticketing-4', refunds:'ticketing-5',
  'hospitality-accounts':'ticketing-6', devices:'ticketing-3', policies:'ministry-governance',
  users:'scene-staffing',
  audit:'ministry-audit', identity:'scene-staffing', districts:'ministry-hero', registry:'ministry-registry',
  catalogue:'ticket-1', hospitality:'scene-accommodation', modules:'ministry-inspections', devotee:'ticketing-2',
};

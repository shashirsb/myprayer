# Supervised gate exceptions and quarantined batches

Local slice on synthetic data. The authority rules are illustrative. Built on the gate (`src/admission.ts`) and gate devices (`src/gate-devices.ts`) in the existing right drawer: **Temple workspace → Admission → Gate exceptions**.

## Exceptions: only for an otherwise valid ticket outside its booked slot
- **Request.** Gate staff (`admission.exception.record`, station-bound) scan a ticket. If it is refused only as *too early* or *too late*, the gate offers "Request supervised exception" with a reason (5–300 characters). The request records the ticket and copy, the booked window, the gate, the requester, the reason and a 30-minute expiry. There is one pending request per ticket (in MongoDB also a partial unique index). The request admits nobody.
- **Not eligible, refused and audited:** refunded, already used, superseded copy, invalid code, receipt QR, another temple's ticket. Inside the window there is nothing to except (`within_window`): scan normally.
- **Decision.** A separate authorized approver decides: `admission.exception.approve`, added to the ticketing supervisor role, as an authority action.
  - same temple; an approver bound to another gate is refused (`gate_scope_mismatch`)
  - never the requester (`self_approval_refused`), even if they also hold the supervisor role
  - an authority instrument covering the ticket's amount
  - another temple's request answers like a missing one (404)
  - a rejection needs a reason
  - a decided request cannot be decided again (`exception_already_decided`)
  - an undecided request expires after 30 minutes (`exception_expired`)
- **Scope comes from the temple.** A request (and a gate device, and so any quarantine record) carries its temple's jurisdiction from the registry, not from the requester's assignment. Found in the Chrome run: demo gate staff have no jurisdiction on their assignment, and the supervisor's approval was refused.
- **Approval is atomic.** In one transaction it rechecks that the request is still pending and that the ticket is still the same current copy, not refunded and not admitted.
  - If so, it consumes the admission with the same conditional write as a normal scan, and records an admitted scan (`mode: exception`, flags `supervised_exception` and the window state) and the evidence.
  - Otherwise the request becomes void, with the reason (`already_admitted`, `refunded`, `superseded`), and nothing is admitted.
- **Races (tested):**
  - with normal redemption at the opening instant, there is one admission whichever commits first
  - with refund approval, a ticket is never both admitted and refunded
  - with reprint approval, the request names the old copy and becomes void; an admitted ticket cannot be reprinted
  - with concurrent approvals, there is one admission

## Quarantined batches of revoked devices
- **What is kept.** A revoked device's batch is still checked against the device's key. A forged one is simply refused (`invalid_signature`). An authentic one is kept as quarantined evidence: the device, gate, batch, receipt time and uploader, and per scan the scan ID, device time, code digest and ticket number. No raw ticket codes are kept. A resend is the same record.
- **Nothing is decided.** The uploader gets `device_revoked`, and the gate says the batch was quarantined.
- **Clearing the gate's pending scans.** Gate staff at the device's own gate (`admission.redeem`) can clear the batch's pending scans from that device, with a reason (`POST /v1/gate-devices/quarantine/clear`).
  - This is audited (`ticketing.gate_device.quarantine.clear_local`) and recorded on the quarantine record.
  - It admits nobody and does not resolve the record.
  - Another gate is refused (`gate_scope_mismatch`), and a repeat is refused (`already_cleared`).
  - The gate then tells staff to scan each visitor's current ticket again online.
- **Resolution.** Approvers (`admission.exception.approve`, same temple; refused for another gate) resolve a record with a reason. **Resolving never admits.** The visitor's current ticket must be scanned again at a trusted gate: online by gate staff, or by an active enrolled device. Repeat resolutions are refused (`already_resolved`).

## Audit
- **Exceptions:** `ticketing.admission.exception.request` and `.decide`, allowed and denied with reasons.
- **Admission:** the `ticketing.admission.redeem` event carries the exception ID.
- **Quarantine:** `ticketing.gate_device.batch` denied `device_revoked` (with the quarantine ID), `ticketing.gate_device.quarantine.clear_local` and `ticketing.gate_device.quarantine.resolve`.

## Tests
- `test/gate-exceptions.test.ts`:
  - the request–approval path
  - eligibility
  - roles and scope: self, gate staff, cashier, other temple, other gate, reject reason, repeat, concurrent, expiry
  - races: scan, refund, reprint
  - quarantine
- Replica-set check "gate exceptions on MongoDB":
  - concurrent requests and concurrent approvals
  - forced interleavings: approval paused vs scan, scan paused vs approval, approval paused vs refund, approval paused vs reprint (void, superseded; the old copy is never admitted)
  - reprint first
  - quarantine stored once; concurrent gate-side clears record once; resolved without admission
- Chrome walkthrough, screenshots ge1–ge7 (ge6a: gate staff clear the revoked device's pending scan).

## Policy decisions (owner, 2026-12-05)
- **30-minute expiry kept** for the local pilot: an undecided request expires after 30 minutes (`exception_expired`).
- **Booked-day limit: open policy decision, not implemented.** Should an exception be allowed only on the ticket's booked IST day, or for any day? Today the request needs only a ticket that is otherwise valid and outside its window, so an approver could admit a ticket on a later day. If the limit is adopted, it would be one check at request and at approval (refusal `outside_booked_day`) plus tests.


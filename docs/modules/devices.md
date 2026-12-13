# Counter and printer administration

Temple-scoped administration of the counters and printers that printing already depends on (`src/device-admin.ts`, drawer at `/temple?area=device`). Local only, on synthetic data. Printers use the local test adapter only. The real printer adapter and the thermal printer simulator stay deferred until after core ticketing.

## Roles (existing temple-scoped roles; authority rules are illustrative)
| Role | Permission | Can |
|---|---|---|
| `device-support` | `device.register` (existing) | register counters and printers (local test adapter only); view the drawer |
| `ticketing-supervisor` | `device.manage` (added to this role) | choose which tickets a counter can sell, assign or move a printer, disable or re-enable counters and printers, each with a reason; view the drawer |
| cashier and other roles | — | no device area (404); device endpoints refuse them (403) |

**Cashiers and counters.** A cashier reaches a counter through the `station` on their staff assignment, granted by the existing two-person staff assignment flow. The drawer lists the staff stationed at each counter but does not change assignments.

## Rules
- **Temple scope.** Every lookup is by the actor's own temple. Another temple's counter or printer answers exactly like a missing one (404 `not_found`). The same ID can exist in two temples without either being affected. Refusals are filed under the actor's temple, with no detail from the other temple.
- **Registration.** IDs are 3–40 lowercase letters, digits or hyphens, unique per temple (`device_exists` when taken). Names are 3–60 characters. A new printer starts unassigned. Only the `local-test` adapter is accepted (`adapter_not_supported`).
- **Assignment and moves.** Both the printer and the counter must be active (`printer_disabled`, `counter_disabled`). A reason is required, and assigning a printer to its current counter is refused (`already_assigned`). The evidence records the previous counter.
- **Disable and re-enable.** Both need a reason (`no_change` if the device is already in that state). Assignments are kept. A disabled counter cannot print, and neither can a disabled printer; printing already enforces both (`counter_not_assigned`, `printer_not_assigned`). The cashier's drawer offers only the active printers of their own active counter.
- **Concurrency.** Every change is conditional on the record's version (`stale_version`), so two people changing the same device at once cannot both win. On MongoDB the change and its evidence event commit in one transaction, and a failed evidence write rolls the change back.
- **Audit.** Evidence actions: `ticketing.device.counter.register`, `ticketing.device.printer.register`, `ticketing.device.printer.assign` and `ticketing.device.status`. Allowed and refused outcomes are both recorded, with reasons.

## Ticket assignments and Quick Print

1. As Ticketing Supervisor, open **Services → Devices → Counters**. Find the counter by name and select **Assign tickets**.
2. Choose **All current and future tickets** or **Selected tickets only**. In selected mode, tick the Darshan and Seva items the cashier should sell. Enter the reason and save. Clearing all selections in selected mode pauses new sales at that counter.
3. As Cashier, open **Services → Counter → Quick Print**. Check the station and till. Select a ticket for today, set the quantity, choose the payment method and select **Reserve & pay**. A reservation or pending order does not prove payment.
4. Check the payment result. In a development demonstration only, explicitly simulate the result. For a paid sale, attach the receipt photo if required. Select **Verify face to print** if prompted, allow the camera, capture the front view and follow the requested head turn. Cancelling verification leaves the receipt paid.
5. A single eligible printer can receive the original automatically after confirmation or verification. If asked, choose a printer and select **Print tickets**. Check the outcome before handing over tickets. Use **Next visitor** once all originals have printed.

The counter's optional `offeringIds` list is scoped to one temple. Missing or null means all, and an empty array means none. Changes use `POST /v1/devices/counters/offerings` with the counter ID, current version, mode, selection and reason. The server records `ticketing.device.counter.offerings` and checks the current list both on reservation and on new payment orders. Existing orders retain their payment history. Assignment changes do not invalidate paid tickets or affect public booking.

## Tests
- `test/devices.test.ts`:
  - registration, assignment and moves, disable and re-enable, audit
  - every refusal (role, input, duplicate, disabled devices, reason, stale version)
  - cross-temple
  - concurrency
  - the print workflow on the test adapter: a new printer prints; a disabled or moved printer and a disabled counter refuse; re-enabling restores printing
  - drawer access
- Replica-set check "device administration on MongoDB": a registration race, concurrent moves from one version, rollback on a failed evidence write, another temple refused, chain verified.
- Chrome "devices" walkthrough with screenshots d1–d6.

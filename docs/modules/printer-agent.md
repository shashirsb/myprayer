# ESC/POS printers through a print agent

Local wave on synthetic data. The printing rules stay in `src/printing.ts` and are unchanged:
- one-click printing
- counter and printer binding with the `print:<counter>` face step-up
- the paid-quantity cap on originals
- retry only when no paper can exist
- a replacement needs an approved reprint, which supersedes the earlier QR at once
- paid printing continues while ticketing is suspended

This module only moves one job attempt to one physical printer, reusing:
- **the Windows print pilot v0.1.0** (`MyPrayer-Windows-Print-Pilot-0.1.0-source.zip`, sha256 `fd3d3c3d…0d89`): its 80 mm profile, its ESC/POS command set and golden vector, its honest outcome model (no paper claim without evidence), the write-ahead DISPATCHING marker, and integration items 1, 3, 4, 6 and 7 of its `INTEGRATION-PENDING.md`.
- **the MyPrayer thermal printer simulator** (`MyPrayer-Thermal-Printer-Simulator.zip`): its RAW TCP port 9100, its ESC/POS status replies and its fault controls. Every hardware-free test runs against it.

## Parts
| Part | Where | What it does |
|---|---|---|
| ESC/POS renderer | `server/src/escpos.ts` | Server-side ticket bytes: rasterised text (built-in 5×7 font, capitals), the printer's native QR Model 2 (6-dot modules, ECC M) of the exact server payload, a reversed `DUPLICATE (COPY n)` banner on reprints, and a partial cut per ticket. 512 or 576-dot heads. |
| Agent service | `server/src/print-agent.ts`, `print-agent-mongo.ts` | Enrollment codes, bearer tokens, the per-attempt queue, lease with a fencing token, DISPATCHING, reports. Also the `PrinterAdapter` used by printing for `escpos-agent` printers. |
| Routing | `server/src/printer-adapter.ts` | Picks the adapter by each printer's `adapter` (`local-test` or `escpos-agent`). |
| Reference agent | `agent/print-agent.mjs`, `agent/print-agent-core.mjs` | Node.js 20+, no dependencies. Leases jobs and writes them over RAW TCP to an ESC/POS printer or the simulator. Keeps a write-ahead journal. |

## Protocol (one attempt)
1. **Cashier clicks Print.** `printing.ts` checks counter, printer, step-up and quota, creates the job and calls the adapter. The adapter renders the bytes and queues the attempt.
2. **Lease.** The agent polls `POST /v1/print-agent/lease` (bearer token) and receives the oldest queued attempt for its printer, with a fresh lease token.
3. **Status before sending.** `DLE EOT 1, 2, 4`. If the printer is unreachable, offline, has its cover open or is out of paper, or does not answer, nothing has been sent. The agent reports `failed_before_send` (`bytesWritten: 0`), and the job becomes `failed_no_paper` (retry allowed, same numbers and QRs).
4. **DISPATCHING.** `POST /v1/print-agent/dispatching` with the lease token. The server accepts only while the lease is current. Refused means the agent must not print.
5. The agent journals `DISPATCHING`, then writes the bytes (4 KiB chunks).
6. **Status after the cut.** `DLE EOT 1, 2, 3, 4`. With no fault, the agent reports `printed`. A fault, disconnect or missing answer gives `unknown`. The job then becomes `uncertain`: never retried, so a replacement needs an approved reprint.
7. **Server deadlines** (defaults; pilot values to confirm):

   | Situation | Default | Result |
   |---|---|---|
   | Not leased | 8 s | `failed_no_paper` (`agent_offline`) |
   | Leased but no DISPATCHING | another 8 s | `failed_no_paper` (`agent_not_dispatched`); the late DISPATCHING is refused (`lease_not_current`) |
   | DISPATCHING but no report | another 25 s | `uncertain` (`agent_report_missing`); a late report is kept as `lateReport` and never changes the outcome |

8. **Restart.** A journal entry left at `DISPATCHING` is reported `unknown` (`agent_restarted_after_dispatching`).

`printed` means the device accepted every byte and reported no paper, cover or cutter fault after the cut. **It is not a person's confirmation that a legible ticket came out.** The pilot's checklist keeps that as a physical check.

## Security and scope
- **Agent codes.** Device support (`device.register`, own temple) issues a one-time agent code for one `escpos-agent` printer: 10 minutes, shown once, stored as a digest.
- **Enrollment.** The agent exchanges the code for a 48-character bearer token, stored as a SHA-256 digest. One active agent per printer: a new enrollment replaces the old token, which then gets 401.
- **Scope.** An agent can only lease, dispatch and report attempts of its own printer. It never chooses numbers, QRs, copies or counts.
- **Endpoints.** `/v1/print-agent/*` takes no staff session and no browser origin: token only, JSON only. Every enrollment, lease, DISPATCHING, report, refusal, cancellation and abandonment is evidenced (`ticketing.print_agent.*`), with no ticket payloads.
- **Production.** Agents are wired only with `MYPRAYER_PRINT_AGENTS=enabled`. Without it, production printing is unchanged.

## Supported-device matrix
| Device or path | Status | Evidence |
|---|---|---|
| MyPrayer thermal printer simulator, RAW TCP 9100, 576 and 512 dots | **Tested here** | `server/test/printer-agent.test.ts` with `THERMAL_SIM_DIR`: 8 scenarios over loopback TCP. The simulator's own 9 tests passed in memory and over TCP. |
| Network (Ethernet/Wi-Fi) 80 mm ESC/POS printers that accept RAW TCP 9100 and answer `DLE EOT n` real-time status (e.g. Epson TM-T88/TM-m30 family, other ESC/POS-compatible models) | **Candidate, not tested** | No physical printer was reachable from this build. Must pass the physical rows of the pilot's `docs/VALIDATION-CHECKLIST.md` and the steps below. |
| Star Micronics printers | **Not supported unless in ESC/POS emulation.** StarPRNT/Star Line commands are not implemented. | Not tested. Confirm the model's ESC/POS emulation mode and status support on the device first. |
| USB printers via the Windows spooler (pilot `Invoke-MpPrintJob`, ESC/POS raw through winspool) | **Pending integration** | The pilot (Windows PowerShell) needs a lease client for this protocol, and its spooler path cannot observe device status (best claim `SPOOL_ACCEPTED`). Reconciliation of held spool jobs before a reprint is pilot item 8, still pending. |
| USB printers on macOS/Linux, Bluetooth, BLE, 58 mm, label printers | **Not supported** | Pilot item 13. Separate profile and certification decisions. |
| Printers without `DLE EOT` status over the RAW port | **Not supported** | Without status the agent cannot say anything before or after; every print would be `unknown`. |

**Physical model, OS and transport tests actually run in this build: none.** No physical printer, USB or Bluetooth device, Windows host or Mac printer queue was used. No OS settings were changed, and no claim is made about any hardware.

## Local setup (simulator)
1. **Simulator.** Unzip `MyPrayer-Thermal-Printer-Simulator.zip`, then run `node simulator.js` (RAW `127.0.0.1:9100`, panel `http://127.0.0.1:9180/`).
2. **Register the printer.** In the local stack, sign in as device support → Devices → Register printer: adapter "80 mm ESC/POS thermal printer via print agent", 576 dots. Then, as the ticketing supervisor, assign it to the counter.
3. **Pair the printer.** As Device Support, open Devices, choose the printer, then select **Pair printer → Create pairing file**. Download the private file on the counter computer. It expires in 10 minutes. Use your own portal origin and the downloaded path in the command below.

   ```sh
   node agent/print-agent.mjs pair --server http://127.0.0.1:8090 --pairing ./pair-counter1.json --state ./counter1-agent.json
   ```

   Pairing checks the local simulator on port 9100 for power, paper, cover and cutter faults before exchanging the one-time credential. For a network printer, add `--printer HOST:PORT`. The agent starts polling after successful pairing. Delete the downloaded file and keep the state file private. To restart the same agent, run the following command with the same target and state path.

   ```sh
   node agent/print-agent.mjs run --printer 127.0.0.1:9100 --state ./counter1-agent.json
   ```

   **Agent connected** on the cashier desk means that the agent contacted the portal within the last minute. Hardware is checked again when printing. For legacy agents open **Use an older agent** and enter the one-time code at enrollment. Windows USB pilot setup is separate.

4. **Print.** Print from the hold page as usual, choosing the thermal printer. Use the simulator panel's Power, Lid, Paper and Fault controls to exercise the paths above.

## Physical printer setup (when a device is available)
1. Give the printer a fixed IP on the counter LAN and enable RAW/port 9100. Check `DLE EOT` status support in the model's manual.
2. Register it as above, enroll an agent on the counter PC, and run the agent with `--printer <ip>:9100`.
3. Run the pilot's physical checklist on that model:
   - legibility
   - the QR scanning at the gate scanner
   - cutter behaviour
   - paper-out and cover-open during and between jobs
   - power loss mid-job
   - status answers over that firmware
4. Record the model, firmware, OS and transport in this table before claiming support.

## Troubleshooting
| Symptom | Likely cause | What to do |
|---|---|---|
| Job `failed_no_paper`, error `agent_offline` | No agent polling for this printer | Start the agent; check its state file is for this printer; check `last seen` on the Devices page. Retry the job. |
| `printer_unreachable` / `printer_connect_timeout` | Printer off, wrong IP or port, firewall | Check power and network; `nc -vz <ip> 9100`. Retry. |
| `paper_end`, `cover_open`, `offline` | Device fault before sending | Fix the printer; retry (no paper was produced). |
| `status_timeout` before sending | Printer does not answer `DLE EOT` on this port | Check the model supports real-time status over RAW TCP; otherwise unsupported. |
| Job `uncertain`, `printer_disconnected` or `cutter_error` | Fault during or after sending | Look at the printer. If no usable ticket came out, request a reprint (the earlier QR is then refused at the gate). Never reprint without the approval. |
| Job `uncertain`, `agent_report_missing` | Agent stopped or lost the network after DISPATCHING | As above; the agent reports the interrupted attempt when it restarts. |
| Agent exits "no longer enrolled" | The printer was enrolled again (token replaced) | Enroll with a new code. |

## Tests
- `server/test/printer-agent.test.ts`:
  - golden vector, byte for byte
  - QR payload and cuts
  - enrollment, tokens, replacement and refusals
  - fencing: not leased, not dispatched, no report, late report, a false `failed_before_send`
  - with `THERMAL_SIM_DIR`:
    - printed with device status, quota still enforced
    - power off → retry → printed with the same numbers
    - paper out
    - mid-job disconnect → reprint (copy 2) supersedes the QR
    - disconnect after the cut (the simulator shows output, the server says unknown)
    - status timeout
    - printing while suspended
    - restart recovery
- Manual check in this build: a rendered ticket printed on the simulator; its QR decoded back to the exact payload with OpenCV.

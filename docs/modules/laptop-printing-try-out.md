# Trying cash sales, face check and printing on the laptop

Laptop address: https://localhost:9443. Everything here is synthetic data. Sign in with the development test login, then pick the assignment named below.

## What each part does

- **Cash:** the cashier selects Cash, counts the money and presses one **Received** button. There is no "Simulate payment" for cash. "Simulate payment" stays only for UPI and card, because those need a real gateway.
- **Face check:** before a cashier can print, the app compares a live camera picture with the cashier's reference photo. A cashier cannot add their own photo. The Staff administrator adds it in Users & Roles.
- **Printing:** the laptop has a built-in test printer. After the face check, **Print tickets** makes the real ticket numbers and QR codes, and **Open tickets to print** shows them as a page. Press ⌘P on that page to print on any printer connected to the Mac, or choose Save as PDF.

## What you need today

| To try | You need |
|---|---|
| Cash sale, Received, face check, tickets on paper | The Mac, its camera, and any printer the Mac can print to (or Save as PDF). Nothing else. |
| Real thermal (receipt) printer | An 80 mm ESC/POS network printer with a fixed IP and RAW port 9100, on the same network as the Mac. Node.js 20 or newer on the Mac to run the print agent. |
| Thermal printer without hardware | The thermal printer simulator in `server/dev/thermal-sim` (run `node simulator.js`; panel at http://127.0.0.1:9180). |

USB-only printers on a Mac, Bluetooth and 58 mm printers are not supported by the print agent.

## Counters on the laptop

`syn-counter-01` is switched off on the laptop and its cashier assignment is withdrawn. The counters that sell are **Counter Special Darshan** (counter-714a3092, cashier Anil Shenoy), **Counter Tade** (counter-0fb1033d, cashier Bhagya Kamath) and **Counter All Except Special** (counter-66c907da, cashier Dinesh Gowda). Each has its own test printer assigned.

## Numbered test steps

1. **Add a cashier photo.** Sign in as `syn-lakshmi-narayan-rao` (Staff administrator). Open Users & Roles, then Anil Shenoy (`syn-anil-shenoy`), the Staff photo panel, Choose photo, pick a clear front-facing photo of the person who will sit at the camera (you), then Save photo. The row now shows ✓ Added. Sign out.
2. **Sell for cash.** Sign in as `syn-anil-shenoy`, assignment Cashier at Counter Special Darshan. Open Sell tickets. Choose **Special**, press 2 on the number pad, keep **Cash**, press **Take payment · ₹200**. You get "Cash payment · Count ₹200.00 from the visitor, then select Received." The only payment button is **Received · ₹200.00**. Press it once. The receipt number appears (TKT-2026/...).
3. **Face check.** The page says "Verify your face here before printing." Press **Verify face to print**, allow the camera for https://localhost:9443 if the browser asks (also in macOS System Settings, Privacy and Security, Camera), look at the camera, then **Capture front view**, turn your head the way it asks, and capture again. The page returns with **Print tickets**. If the face does not match the photo from step 1 it says so and nothing prints.
4. **Print.** Press **Print tickets** once (2 tickets). The page shows "✓ All tickets printed".
5. **Paper.** Press **Open tickets to print**. A page opens with two tickets, each with its own number and QR code. Press ⌘P, choose your printer (or PDF), print. Each ticket prints on its own page, A6 size, so choose "Fit to page" if your printer uses A4.
6. **UPI and card still have the test button.** Sell again, choose **UPI**, press Take payment, then Continue to payment. On the UPI step the test button "Simulate: devotee pays by UPI" is under Sale details. Card shows the payment simulator under Sale details. Cash never shows them.
7. **Reprint (EO only).** In Sell tickets, open the paid sale (My paid sales today), Review receipt or request a reprint, choose Request reprint for a ticket with a reason. Sign in as `syn-ramachandra-upadhyaya` (Executive Officer) and approve it from the bell. Back as Anil, verify the face again and press Print approved duplicate. The duplicate says DUPLICATE and the first copy's QR no longer verifies.

## Thermal printer (real or simulator)

1. Start the simulator, or give the real printer a fixed IP and RAW port 9100.
2. As `syn-lakshmi-narayan-rao`, open Devices, Printers tab, Register printer. Choose adapter **80 mm receipt printer (paired through the print agent)**, 576 dots (512 for narrow heads), assign it to the counter in Devices.
3. Open the printer, **Pair printer**, **Create pairing file**. Download it to the Mac. It expires in 10 minutes.
4. In a Terminal on the Mac, from the repository's `agent` folder:
   ```
   NODE_EXTRA_CA_CERTS=$HOME/.myprayer-laptop-batches-1-11/tls/localhost.pem \
   node print-agent.mjs pair --server https://localhost:9443 --pairing ./pair-file.json --state ./counter-agent.json --printer 127.0.0.1:9100
   ```
   (use `HOST:9100` for a network printer). Keep the window open; then run `node print-agent.mjs run --printer HOST:9100 --state ./counter-agent.json` after a restart.
5. The cashier desk now says **Agent connected**. Sell and print as in steps 2 to 4. The paper comes from the thermal printer with a partial cut per ticket.

If a job says "Failed before any paper was produced" the printer is off, out of paper or has its cover open: fix it and press Retry print (same tickets). If it says "Outcome unknown", look at the printer first; only an approved reprint replaces a lost ticket.

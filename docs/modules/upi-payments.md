# UPI payments (shared layer, step 1)

Status: development only. Production refuses every UPI call (`upi_not_activated`). No live keys, no departmental approval claimed.

## Decided

- Each temple provides its own bank account attached to UPI. By law, collection cannot be centralized (owner, 2026-12-14). So each temple is its own merchant at the gateway, settles straight to its own account, and has its own credentials and webhook secret. There is no central account and no split or route from a central merchant.

## What step 1 builds

| Part | File |
|---|---|
| Gateway interface and Razorpay adapter: single-use fixed-amount UPI QR, QR payments, close, refunds (our key as the gateway receipt, looked up first), webhook verification (HMAC-SHA256 hex of the raw body with the temple's webhook secret, `X-Razorpay-Event-Id`) | `server/src/upi-gateway.ts` |
| Orchestration: start QR for an open order, per-temple webhook, poll for missed webhooks, refund provider that routes UPI-paid orders to the gateway | `server/src/upi-payments.ts` |
| Both existing payment cores accept an already-verified event (`applyVerified`), with no change to the simulator callbacks | `server/src/bookings.ts`, `server/src/hospitality-payments.ts` |
| Routes: `POST /v1/upi/qr` (staff, own temple), `POST /v1/upi/razorpay/webhook/{registry code}` (gateway) | `server/src/http.ts` |
| Local fake Razorpay for development and CI | `server/dev/fake-razorpay.ts` |
| Live check against the Razorpay TEST environment | `server/dev/upi-sandbox-check.ts` |

Flow: counter or devotee page starts a QR for an order. The QR notes carry the order, its kind and the temple's registry code. The gateway webhook arrives at that temple's URL and is verified with that temple's secret. Its notes must name the same temple and the order linked to that QR. Then the order's own core applies the capture as before (amount, expiry, holds, receipts, ledger, late capture, evidence). The capture is applied under event id `rzp_<payment id>` with a canonical body, so a webhook, its retries and the poll converge on one application.

A failed UPI attempt does not end the order: the devotee can pay again until the QR closes, and expiry still releases the hold.

## Step 2: per-temple UPI payment set-up

Decided (Shashi, 2026-12-14): each temple brings its own Razorpay account and keys (no partner or sub-merchant model), and MyPrayer has no bank-QR fallback; when the gateway is down, temples use their own bank QR and reconcile outside MyPrayer.

- Temple page **UPI payments** (`/temple/upi-setup`): shows the webhook address to paste into the temple's Razorpay dashboard, the active set-up, any pending proposal and the history.
- The Executive Officer (`policy.propose`) enters the key ID, key secret and a separate webhook secret. Only `rzp_test_` keys are accepted until a production secret store and live-key policy are approved. Secrets go to the secret vault; the database keeps a masked key ID and vault references only, and secrets are never shown again.
- **Test connection** creates a Rs 1 single-use QR on the temple's own account and closes it at once; the result is recorded.
- A different authorised person (`policy.approve`, appointed administrator) approves or rejects with a reason; self-approval is refused. Approval replaces the previous active set-up. Only one proposal can be pending.
- The UPI layer reads each temple's merchant from the active set-up, so payments settle to that temple's own bank account.
- Ministry page **UPI readiness** (`/ministry/upi-readiness`): per temple in the reader's state or district, one of not set up, awaiting approval, approved but not tested, ready. Read-only.
- The demo seeds one approved SYNTHETIC set-up for temple A against the fake gateway. This is a development fixture, not departmental approval.
- Production refuses set-up writes until a real secret store is wired (`memoryVault` is development only).

## Step 3: QR on the counter and devotee screens

- **Counter** (hold drawer, order with payment UPI): *Show UPI QR code* creates a single-use QR for exactly the order amount on the temple's own Razorpay account. The picture is fetched by the server (`/temple/counter/upi-qr/{order}`) because pages load images only from MyPrayer; only Razorpay image hosts over https are fetched. *Check payment* asks the gateway once (`/v1/upi/check`), so a missed webhook does not hold up the receipt. A temple with no approved set-up sees a note instead of a QR.
- **Devotee page** (online tickets): *Pay by UPI* shows the QR (`/v1/public/temples/{code}/tickets/upi`, picture at `/public/temples/{code}/tickets/upi-qr/{booking}` while the booking waits for payment). *Refresh status* also asks the gateway, then the booking is confirmed.
- Not yet: rooms and meals, donations and the other modules; production wiring (main.ts) and live keys. The real Razorpay image URL redirect was not checked from here (the cloud workspace cannot reach razorpay.com).

## Not yet built (next steps)

- QR on the counter and devotee pages (the API exists; the screens do not show it yet).
- Mongo store for UPI links is written (`mongoUpiLinks`) but `main.ts` does not wire UPI; production stays off.
- Donations, amenities, festival counter, estate, institutional and tenders wiring.
- Settlement report import into bank reconciliation (SH-01), gateway fee and GST journal lines (needs FX-1 codes).
- Refund failure webhooks raise only evidence today, not a finance exception.

## Running the sandbox check

`api.razorpay.com` is not reachable from the cloud workspace. Run on a machine that can reach it:

```
cd server
RAZORPAY_TEST_KEY_ID=rzp_test_... RAZORPAY_TEST_KEY_SECRET=... node dev/upi-sandbox-check.ts
```

UPI QR codes are an on-demand Razorpay feature; if creation is refused, ask Razorpay support to enable it on the test account.

To run the demo against real test merchants instead of the fake: `MYPRAYER_UPI_MERCHANTS=/path/merchants.json` (array of `{institution, registryCode, provider: "razorpay", keyId, keySecret, webhookSecret}`; only `rzp_test_` keys are accepted).

## Open decisions

Gateway or bank, settlement account per fund, who bears MDR above Rs 2,000, refund rules, counter QR set-up, payer data retention, FX-1 account codes, order expiry per module, production target.

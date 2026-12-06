# Refund and gate-exception policies (versioned, effective-dated)

Local wave on synthetic data. Code: `server/src/policy.ts`, `policy-mongo.ts`, page `/temple/policies` (`policy-view.ts`). Enforcement sits in `refunds.ts` (request and approval) and `admission.ts` (exception request and approval).

## Model
- **Versions.** A policy version is per temple and per kind (`refund`, `gate_exception`), numbered 1, 2, … It carries a validated parameter set, a reason, the requested start, and its status (`proposed`, then `approved` or `rejected`).
- **Who.** The executive officer proposes (`policy.propose`, own temple). An appointed administrator of the same temple decides (`policy.approve`):
  - It is an authority action: it needs a current authority instrument.
  - It must be a person other than the proposer (`self_approval_refused`).
  - It cannot be granted remotely across temples (excluded from remote approval cover, like tariff approval).
  - A rejection needs a reason. A decided version cannot be decided twice: concurrent approvals give one 200 and one 409 (`policy_already_decided`).
- **Retries.** A proposal is idempotent by request key. The same payload returns the same version; a different payload under that key is refused (`request_key_reused`).
- **Effective dates.**
  - A version takes effect at the later of its requested start and its approval. **Never retroactively**: a start in the past is refused at proposal (`invalid_effective_from`).
  - The version in effect at an instant is the approved version with the latest effective instant at or before it. A temple without one uses the built-in pilot default (version 0).
  - The boundary is exact to the millisecond: tested 1 ms before the start, at the start, and at the refund cut-off.
- **Recorded versions.** Each refund and each exception request records the version it was made under (`policy`: kind, version, source, label). An in-flight request keeps that version when it is decided later, even after a newer version starts.
- **Audit.** `policy.propose` and `policy.decide` (allowed and denied with reasons) carry the parameters, effective start, authority reference and the version replaced. Refund and exception events carry the policy version and source.

## Parameters
| Kind | Parameter | Bounds | Pilot default v0 (demo/pilot only) | Basis |
|---|---|---|---|---|
| refund | `requestCutoffMinutesBeforeStart` | null (no window) or −10 080 … 43 200 min (negative = after the start) | null: requests until a ticket is admitted | Owner, 2026-12-04: 34f4db2 defaults carried forward for local acceptance |
| refund | `allowDuringSuspension` | true / false | true | Same; `refund-policy-review.md` item 8 |
| gate_exception | `expiryMinutes` | 5 … 120 | 30 | Owner, 2026-12-05: 30-minute expiry kept for the local pilot |
| gate_exception | `bookedDayOnly` | true / false | **true (conservative pilot default for an open decision)** | Owner, 2026-12-05: booked-day limit is an open policy decision. The conservative default limits exceptions to the ticket's booked IST day, at request and again at approval (`outside_booked_day`). |

**Behaviour change.** Before this wave an exception could be approved on any day. Under the pilot default it is refused outside the booked IST day. A temple can approve a version with `bookedDayOnly: false`.

## Production safeguard
- **Applied only when signed off.** A version is production-eligible only with a production sign-off. No role or endpoint can set it in this build: a sign-off supplied with a proposal is ignored (tested).
- **Fail closed.** With `production` set (`src/main.ts` outside `MYPRAYER_ENVIRONMENT=development`), pilot defaults and unsigned versions are never applied. New refund requests and exception requests are refused with `policy_not_signed_off` until an authorized sign-off process exists.
- **No unapproved policy can become production-active.**

## Remaining policy choices for authorized sign-off
Each needs a named decision maker, the values, the effective date and the record of the sign-off process (who can grant `productionSignOff`, on what instrument).

1. **Refund window:** the cut-off before (or after) slot start, or none. This build supports a single cut-off; a sliding scale would be new work.
2. **Refunds during suspension:** continue or pause.
3. **Partial refunds** (per ticket): not implemented; full-order only. Additive change if approved.
4. **Refund after partial admission** (un-admitted tickets of a partly admitted order) and any exception route, e.g. temple closure. Today any admission blocks the refund.
5. **Fees or charges retained** (cancellation fee, gateway charge): not implemented; none deducted.
6. **Refunded places:** return to sale (current) or hold back.
7. **Accounting attribution:** payout day vs request day, and original counter vs refunding counter. Current: payout IST day, original counter, cashier, shift and service.
8. **Shift timings and business-day boundaries per temple.** Current: the assignment's shift; otherwise morning before 12:00 IST; business day = IST calendar day.
9. **Approver roles and monetary limits per temple and department.** The authority instruments are illustrative: a synthetic limit of 5,000,000 minor units.
10. **Gate exception booked-day limit:** keep the conservative default (booked IST day only), allow any day, or allow a bounded window (e.g. until the next opening). The last needs a new parameter.
11. **Gate exception expiry for production:** 30 minutes kept for the pilot.
12. **Who signs off production policy, and how:** the sign-off role, its instrument, and whether it is per temple or statewide.
13. **Retired gate-device key grace period:** 7 days (pilot default; `docs/modules/gate-devices.md`).

## Tests
`server/test/policies.test.ts` (5 tests):
- proposal and approval: self-approval, another temple, bounds, retroactive starts, roles, retries, key reuse, racing approvals, a supplied sign-off ignored, approval after the requested start
- refund window boundaries to the millisecond, with the recorded version kept at approval
- suspension pause for requests and approvals, and a repeated request refused
- the booked-day limit at request and at approval after midnight IST
- an approved version changing the expiry and the limit
- production resolution failing closed

The existing refund, gate-exception, admission and RBAC suites (37 tests) run unchanged with policies wired in. They cover the order, reprint, refund and scan races.

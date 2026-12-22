# Phase 2 handover to the E-ticketing red team review

Phase 2 (identity and access) left these as mandatory regression obligations, accepted as such by the Red Team Lead because no operational module is enabled yet:

1. **Delegate performing an operational decision.** Enable E-ticketing in a disposable temple, hand a decision power (for example tariff approval) to a colleague through Staff access, and in the browser: the colleague makes a decision inside the limit; a decision above the department order's amount limit is refused; the colleague cannot decide a request they started; take-back and expiry end it at once in an open session; the officer keeps deciding. The server-level rules are already unit tested (`test/identity-governance.test.ts`, delegated decision test). Role approvals are never handed over (rule, tested).
2. **Different module activation across temples.** One person with seats at two temples where E-ticketing is enabled at one only: menus, approvals, dashboards and reports follow the selected temple; the drop-down switches all of it.
3. **Temple-scoped operational notifications.** Notifications, the notification bell and "needs your decision" counts show only the selected temple's work for a person with seats at several temples.
4. **Repeat for each later module.** Add the same three checks to every module's phase once it is enabled.
5. **Rerun after enabling a module:** Phase 2 journeys 1, 2, 7, 8 and 11 (module administrators and workers are created there), and keep the golden workforce at five people with the module count stated in the report.

Facts the next thread needs: a person's seats live on one account (one identity); a transfer between temples is one record with a reference (`/temple/transfers`); disposable journeys are removed with `dev/red-team/discard-disposable.mjs --confirm-red-team-local`; the Kannada report font is served with the print page; the department's order for an EO has a "may be handed over" tick, off by default.

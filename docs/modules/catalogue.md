# Darshan and seva publication paths and public eligibility

Third slice of the temple ticketing journey, on top of the registry (`docs/modules/registry.md`). This slice issues no bookings, slots or payments. Synthetic data only. **Roles and authority rules are illustrative engineering defaults** awaiting confirmation against the blueprint.

## Two publication paths
**1. Statewide definition (common policy metadata).**
- **Publishing:** `catalogue.definition.publish` (illustrative role `catalogue-publisher`, Ministry, state-scoped) publishes a definition: a permanent code (unique per state, index `statewide_code`), name, kind and reason.
- **Versions:** re-publishing creates version n+1 (history in `ticketing_definition_versions`). Withdrawal marks the definition withdrawn. Every step is evidenced under the state.
- **Adoption:** a temple's Executive Officer (`tariff.propose`, own temple, writable module, kind enabled) creates the temple's **own item** linked to the definition (`source: 'statewide'`, `definitionId`, `definitionVersion`). The index `one_instance_per_definition` allows one instance per temple.
- **Ownership:** the instance's tariffs, schedules (later) and records belong to that temple alone. Two temples adopting the same definition hold two independent records and prices.
- **Review:** a statewide instance needs no local offering review. It is eligible only while its definition is published in the temple's own state with the same kind.

**2. Local offering (temple-specific).**
- **Drafting:** the Executive Officer creates an item (`source: 'local'`, review `draft`) and submits it with `catalogue.offering.submit` (own temple, module writable, kind enabled).
- **Review:** an independent Ministry reviewer approves or rejects it for **that temple only**. The reviewer holds `catalogue.offering.review` (illustrative role `catalogue-reviewer`), which is an authority action: it needs a current instrument, and a different person from the submitter (`self_approval`). The reviewer's assignment must be in the temple's state and, where it has one, jurisdiction.
- **Submission binding:** each submission is identified by its own evidence event ID, held as `review.submission` while pending. The reviewer's form carries that ID. The decision authorizes against that submission's submitter, links its evidence to that submission, and writes only if that exact submission is still pending (MongoDB filter `review.submission`). A decision prepared on an earlier submission, arriving after a reject-and-resubmit, is refused (`offering_submission_changed`) and audited, and the new submission stays pending. Submissions recorded before this change are migrated at start (their latest submit event).
- **After rejection:** the EO may resubmit. Every step is appended to `review.history` and evidenced as `ticketing.offering.{submit,approve,reject}`, with the decision linked to its submission.
- **Reviewer's view:** the queue shows temple, item name, kind and history only. It shows no tariffs or prices, which stay with the temple.
- **Separate decisions:** offering approval and the temple's effective-dated tariff approval (`tariff.approve`, independent person at the temple) are separate, and either may happen first.

## Single eligibility rule (`offeringEligibility`, `src/offerings.ts`)
An offering is publicly offered only if all of these hold:
1. **Tenant:** the item, the temple and the requested tenant are the same temple.
2. **Module:** the temple's ticketing module is `active`.
3. **Kind:** the item's kind is enabled for the temple.
4. **Offering:** a local item's review is `approved`, or a statewide instance's definition is `published` and applicable (same state, same kind).
5. **Price:** an approved tariff for that item is in effect (latest approved `effectiveOn` ≤ today, IST).

The staff catalogue drawer (the "Publicly listed" or "Not publicly listed" block with reasons) and the public read surface `GET /v1/public/temples/<registryCode>/offerings` both use this function. The public surface returns only eligible offerings and only public fields: name, kind, amount, effective date and statewide code. Any later surface (slots, booking) must use the same function.

## Legacy records
Items created before this slice have no `source` or `review`. They read as local and **unreviewed**, are never eligible, and are not modified by any migration. The EO can submit them for review like a draft. Nothing is published silently.

## Tenant boundary
Offering writes by reference to another temple's item answer exactly as a missing item does, and are evidenced under the actor's own temple with a reference digest. A body field naming another temple cannot redirect an adoption. Audit views and exports of each temple contain no ID, name or price of the other (two-temple tests in `server/test/catalogue.test.ts` and `server/dev/mongo-ticketing-check.ts`).

## Open decisions
1. The names and scope of the illustrative roles `catalogue-publisher` and `catalogue-reviewer`, and whether publishing a statewide definition needs a second approver.
2. Whether a new definition version should require temples to re-confirm their instance. Today the instance keeps the definition it adopted; eligibility follows the definition's current status.
3. Whether a Ministry reviewer should see a temple's proposed price (not shown today).
4. Editing an approved local offering's name or kind is not built. A change would need re-review.
5. The public surface is unauthenticated and unthrottled in this local build; rate limits and caching are for the release review.

# Lotus Pilgrim Amenities walkthrough

## Footwear stand · 11 December 2026 IST

Using the built-in browser as Module supervisor · Lotus · syn-dist-1, opened the existing Lotus footwear stand and its Custody and handover drawer.

| Check | Result |
| --- | --- |
| Stand | TR-SYN-STATE-000006/AMP/000001, code LOTUS-FOOT-01, East entrance. Open 06:00–21:00 IST, counter syn-amenity-01. |
| Fee and capacity | ₹5 per token, 0 of 12 occupied. No deposits held. |
| History | Registered by development-tester (2359), fee proposed by development-tester (2366), approved by syn-appointed-administrator (2376), opened by development-tester. |
| Custody | Nobody holds custody. The supervisor takeover drawer reports “No attendant is assigned to this counter's station.” No handovers recorded. |
| Remaining live checks | Assign a synthetic cashier at Lotus station syn-amenity-01. As that attendant, take custody, accept a footwear deposit, verify the ₹5 fee and claim slip, return it with the claim code, and verify occupancy returns to zero. No token was issued during this check. |

Ran all eight module test files with node --test test/amenit*.test.ts. All 28 tests passed with zero failures or skips. Coverage includes deposits, returns, station isolation, handover, fee recording, unclaimed items and pre-booking.

## Live retest — passed on 11 December 2026 IST

My assignment listed Cashier · Lotus · syn-dist-1 · syn-amenity-01. The cashier took custody of the empty stand and deposited one synthetic pair of blue sandals. At 7:23 pm IST the stand listed token LOTUS-FOOT-01-0001, deposit TR-SYN-STATE-000006/ADP/000001, rack 1, actor development-tester, status Held, and occupancy 1 of 12. The offline cash summary showed one ₹5 fee. The cashier returned the pair using the issued token and check code. Reopening the stand showed the same deposit as Returned, its rack cleared, occupancy 0 of 12, and one ₹5 fee. The claim check code is omitted.

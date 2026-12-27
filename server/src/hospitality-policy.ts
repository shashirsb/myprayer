// Accommodation and food/prasada policy (docs/modules/accommodation-prasada.md). Pilot defaults for local acceptance only: each value listed in
// `hospitalityPending` needs departmental confirmation before production. The version applied is recorded on every booking and coupon, so a
// later change never re-judges an earlier record.
export const hospitalityPolicyVersion = 'hospitality-pilot-defaults-v1';
export type HospitalityPaymentMode = 'cash' | 'upi' | 'card';

export type HospitalityPolicy = {
  version: string; source: 'pilot-default';
  accommodation: {
    // Longest stay per booking, how far ahead a stay can start, and how many rooms one booking can hold.
    maxNights: number; advanceDays: number; maxRoomsPerBooking: number;
    // Cancellation before the IST arrival date refunds in full; on or after it (including a no-show) nothing is refunded.
    refundBeforeArrival: 'full'; refundFromArrival: 'none';
    // Early departure releases the unused nights for sale; no partial refund (pilot default).
    earlyDepartureRefund: 'none';
    paymentModes: HospitalityPaymentMode[];
  };
  prasada: {
    // How far ahead a coupon can be issued, and the ceiling over every offering's own per-coupon limit.
    advanceDays: number; maxPerCoupon: number;
    // Fulfilment only on the slot's IST date (no carry-over to another day).
    fulfilOnServiceDateOnly: true;
    // Cancelling a paid coupon before its service window ends refunds the unfulfilled quantity.
    refundUnfulfilled: 'before_window_end';
    paymentModes: HospitalityPaymentMode[];
  };
  housekeeping: {
    // A cleaned room is released as ready only after an inspection by someone other than the cleaner (supervisor or permitted role).
    inspectionRequired: true; maxOutOfServiceDays: number;
  };
  kitchen: { bestBeforeHours: number; shifts: ('morning' | 'midday' | 'evening')[]; checklist: string[] };
  payments: {
    // Online payment orders hold the rooms or places until they expire; a capture arriving after expiry is refunded, never applied.
    orderMinutes: number; currency: 'INR';
  };
  guestId: {
    // Live capture stays off until HX-3 has a departmentally approved version allowing it; development uses the synthetic fixture policy below.
    fixture: { docTypes: string[]; purpose: string; retentionDays: number; mandatoryAtCheckIn: false };
  };
  accounts: {
    // Pilot account codes (FX-1: the departmental chart of accounts is not supplied). An approved temple map replaces them before export.
    accounts: Record<'cashOnHand' | 'settlementReceivable' | 'bank' | 'accommodationIncome' | 'prasadaIncome' | 'refundsPayable' | 'depositsHeld' | 'gatewayFees' | 'suspense', string>;
  };
  // Which permissions do what (pilot mapping of the role blueprint's room.* and meal.* duties; configuration reuses the slot and tariff powers).
  permissions: {
    configure: string; stock: string; rates: { propose: string; approve: string };
    booking: { read: string[]; write: string; checkIn: string; checkOut: string; blockApprove: string };
    coupon: { issue: string[]; fulfil: string; cancel: string[] };
    housekeeping: { read: string[]; work: string; supervise: string; release: string; dispatch: string };
    kitchen: { read: string[]; stock: string; plan: string[]; wastage: string; quality: string[] };
    accounts: { read: string[]; record: string; approve: string };
    guestId: { capture: string; reveal: string };
    slips: { booking: string[]; coupon: string[]; approveBooking: string; approveCoupon: string };
    rules: { propose: string; review: string; decide: string };
  };
};

export const hospitalityPolicy: HospitalityPolicy = {
  version: hospitalityPolicyVersion, source: 'pilot-default',
  accommodation: { maxNights: 7, advanceDays: 90, maxRoomsPerBooking: 4, refundBeforeArrival: 'full', refundFromArrival: 'none', earlyDepartureRefund: 'none', paymentModes: ['cash', 'upi', 'card'] },
  prasada: { advanceDays: 30, maxPerCoupon: 20, fulfilOnServiceDateOnly: true, refundUnfulfilled: 'before_window_end', paymentModes: ['cash', 'upi', 'card'] },
  housekeeping: { inspectionRequired: true, maxOutOfServiceDays: 30 },
  kitchen: { bestBeforeHours: 4, shifts: ['morning', 'midday', 'evening'],
    // Operational release checks (Phase 6, provisional DD-65): each must be ticked by the named verifier; none is a food-safety threshold.
    checklist: ['Looks as expected', 'Tasted by the verifier', 'Packed and labelled correctly'] },
  payments: { orderMinutes: 15, currency: 'INR' },
  guestId: { fixture: { docTypes: ['synthetic-id-card', 'synthetic-voter-card'], purpose: 'guest_registration', retentionDays: 30, mandatoryAtCheckIn: false } },
  accounts: { accounts: { cashOnHand: 'HSP-1100', settlementReceivable: 'HSP-1300', bank: 'HSP-1200', accommodationIncome: 'HSP-4100', prasadaIncome: 'HSP-4200',
    refundsPayable: 'HSP-2100', depositsHeld: 'HSP-2200', gatewayFees: 'HSP-5100', suspense: 'HSP-2900' } },
  permissions: {
    configure: 'slot.configure', stock: 'meal.stock.record', rates: { propose: 'tariff.propose', approve: 'tariff.approve' },
    booking: { read: ['room.booking.read', 'room.booking.write', 'room.checkin', 'room.checkout'], write: 'room.booking.write', checkIn: 'room.checkin', checkOut: 'room.checkout', blockApprove: 'room.block.approve' },
    coupon: { issue: ['meal.fulfil', 'ticket.issue'], fulfil: 'meal.fulfil', cancel: ['meal.fulfil', 'ticket.issue'] },
    housekeeping: { read: ['room.task.read', 'room.task.assign', 'room.ready.release', 'room.booking.read', 'slot.configure'], work: 'room.task.complete', supervise: 'room.task.assign', release: 'room.ready.release',
      // The front desk runs the stay from the booking page (Shashi, 2026-12-15): it sends a named person to clean or repair a room, sends a
      // vacated room to cleaning, and checks a cleaned room and puts it back for the next guest (never a room it cleaned itself).
      dispatch: 'room.checkin' },
    kitchen: { read: ['meal.shift.read', 'meal.stock.record', 'slot.configure'], stock: 'meal.stock.record', plan: ['meal.stock.record', 'slot.configure'], wastage: 'meal.hygiene.record', quality: ['meal.hygiene.record', 'slot.configure'] },
    accounts: { read: ['finance.reconcile', 'adjustment.approve', 'audit.read', 'verify.refunds', 'refund.approve'], record: 'finance.reconcile', approve: 'adjustment.approve' },
    guestId: { capture: 'room.checkin', reveal: 'room.guest.id.reveal' },
    slips: { booking: ['room.booking.write', 'room.checkin'], coupon: ['meal.fulfil', 'ticket.issue'], approveBooking: 'room.block.approve', approveCoupon: 'ticket.reprint.approve' },
    rules: { propose: 'registry.propose', review: 'registry.approve', decide: 'registry.approve' },
  },
};

// Engineering defaults awaiting departmental confirmation (shown on the Ministry oversight page; none is claimed as approved).
export const hospitalityPending: { id: string; rule: string }[] = [
  { id: 'HX-1', rule: 'Stay limits: at most 7 nights per booking, bookable up to 90 days ahead, at most 4 rooms per booking.' },
  { id: 'HX-2', rule: 'Cancellation: full refund before the IST arrival date; none on or after it (no-show). Early departure releases nights without a partial refund.' },
  { id: 'HX-3', rule: 'Guest identity: name and phone are always captured. An identity document is captured only under a departmentally approved version of this rule that names the allowed document types, mandatory fields, purpose and retention; until then live capture is off (synthetic fixture policy in development only).' },
  { id: 'HX-4', rule: 'Who configures: the executive officer (slot.configure) sets up facilities, room types, offerings and service slots; the kitchen lead records stock (meal.stock.record).' },
  { id: 'HX-5', rule: 'Rates follow the tariff convention: proposed by tariff.propose, approved by a different tariff.approve holder with a current authority instrument, effective from one IST date.' },
  { id: 'HX-6', rule: 'Prasada coupons: at most 20 per coupon (and the offering limit), issued up to 30 days ahead, fulfilled on the service date only; cancelling refunds the unfulfilled quantity before the window ends.' },
  { id: 'HX-7', rule: 'Payments: recorded offline at the counter (cash, UPI or card reference) or online through the payment provider seam (local test provider only until a live provider configuration and credentials are approved). Postings use pilot account codes until the departmental chart of accounts (FX-1) and destination are supplied.' },
  { id: 'HX-8', rule: 'Room blocks (maintenance or reserved use) need an independent room.block.approve decision; release is by the approver or the configurer.' },
];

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
  // Which permissions do what (pilot mapping of the role blueprint's room.* and meal.* duties; configuration reuses the slot and tariff powers).
  permissions: {
    configure: string; stock: string; rates: { propose: string; approve: string };
    booking: { read: string[]; write: string; checkIn: string; checkOut: string; blockApprove: string };
    coupon: { issue: string[]; fulfil: string; cancel: string[] };
  };
};

export const hospitalityPolicy: HospitalityPolicy = {
  version: hospitalityPolicyVersion, source: 'pilot-default',
  accommodation: { maxNights: 7, advanceDays: 90, maxRoomsPerBooking: 4, refundBeforeArrival: 'full', refundFromArrival: 'none', earlyDepartureRefund: 'none', paymentModes: ['cash', 'upi', 'card'] },
  prasada: { advanceDays: 30, maxPerCoupon: 20, fulfilOnServiceDateOnly: true, refundUnfulfilled: 'before_window_end', paymentModes: ['cash', 'upi', 'card'] },
  permissions: {
    configure: 'slot.configure', stock: 'meal.stock.record', rates: { propose: 'tariff.propose', approve: 'tariff.approve' },
    booking: { read: ['room.booking.read', 'room.booking.write', 'room.checkin', 'room.checkout'], write: 'room.booking.write', checkIn: 'room.checkin', checkOut: 'room.checkout', blockApprove: 'room.block.approve' },
    coupon: { issue: ['meal.fulfil', 'ticket.issue'], fulfil: 'meal.fulfil', cancel: ['meal.fulfil', 'ticket.issue'] },
  },
};

// Engineering defaults awaiting departmental confirmation (shown on the Ministry oversight page; none is claimed as approved).
export const hospitalityPending: { id: string; rule: string }[] = [
  { id: 'HX-1', rule: 'Stay limits: at most 7 nights per booking, bookable up to 90 days ahead, at most 4 rooms per booking.' },
  { id: 'HX-2', rule: 'Cancellation: full refund before the IST arrival date; none on or after it (no-show). Early departure releases nights without a partial refund.' },
  { id: 'HX-3', rule: 'Guest identity: name and phone only. No identity document is captured or stored; any ID-check rule is a departmental decision.' },
  { id: 'HX-4', rule: 'Who configures: the executive officer (slot.configure) sets up facilities, room types, offerings and service slots; the kitchen lead records stock (meal.stock.record).' },
  { id: 'HX-5', rule: 'Rates follow the tariff convention: proposed by tariff.propose, approved by a different tariff.approve holder with a current authority instrument, effective from one IST date.' },
  { id: 'HX-6', rule: 'Prasada coupons: at most 20 per coupon (and the offering limit), issued up to 30 days ahead, fulfilled on the service date only; cancelling refunds the unfulfilled quantity before the window ends.' },
  { id: 'HX-7', rule: 'Payments are recorded offline at the counter (cash, UPI or card reference). Online payment and posting to the departmental accounts (FX-1) are not built.' },
  { id: 'HX-8', rule: 'Room blocks (maintenance or reserved use) need an independent room.block.approve decision; release is by the approver or the configurer.' },
];

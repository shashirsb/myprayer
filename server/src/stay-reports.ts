// Accommodation reports (Red Team Phase 5): the reports a temple office, the Executive Officer and the district office ask for, each built read-only from the booking, room,
// housekeeping and block records. Same shape as the donation reports (src/fund-reports.ts) so one page, one CSV and one A4 print serve them all. Guest names and phones are
// masked in every report; amounts use Indian grouping; money that went back (refund due) is its own column.
import type { HousekeepingTask, Room, RoomBlock, RoomBooking, RoomType } from './hospitality-store.ts';

export const stayReportKinds = [
  ['availability', 'Rooms available, by day'], ['arrivals', 'Arrivals'], ['departures', 'Departures'], ['occupancy', 'Occupancy by kind of room'], ['register', 'Booking register'],
  ['guests', 'Guest register'], ['housekeeping', 'Housekeeping'], ['maintenance', 'Maintenance and closed rooms'], ['collections', 'Collections'], ['methods', 'By payment method'],
  ['outstanding', 'Unpaid and refunds due'], ['refunds', 'Cancellations and refunds'], ['complimentary', 'Free and concession stays'], ['exceptions', 'Exceptions'], ['deposits', 'Guest deposits'], ['ministry', 'Ministry summary'],
] as const;
export type StayReportKind = typeof stayReportKinds[number][0];
export const isStayReportKind = (k: string | null): k is StayReportKind => stayReportKinds.some(x => x[0] === k);

export type StayReportData = {
  temple: { name: string; registryCode: string }; from: string; to: string; generatedAt: string; today: string;
  bookings: RoomBooking[]; roomTypes: RoomType[]; rooms: Room[]; tasks: HousekeepingTask[]; blocks: RoomBlock[]; names: (id: string) => string; truncated?: boolean;
};
export type StayReport = { kind: StayReportKind; title: string; lead: string; columns: { label: string; num?: boolean }[]; rows: string[][]; total?: string[]; note: string; empty: string; links?: (string | undefined)[] };

const inr = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (label: string) => ({ label, num: true });
const txt = (label: string) => ({ label });
const sum = <T>(l: T[], f: (x: T) => number) => l.reduce((s, x) => s + f(x), 0);
const dayOf = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const addDay = (d: string) => new Date(Date.parse(d + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
const days = (from: string, to: string) => { const out: string[] = []; for (let d = from; d <= to && out.length < 400; d = addDay(d)) out.push(d); return out; };
const live = (b: RoomBooking) => b.status !== 'cancelled' && b.status !== 'expired' && b.status !== 'awaiting_payment';
// A hold that expired or is still waiting for payment has an amount asked for, not money taken.
const taken = (b: RoomBooking) => b.status !== 'expired' && b.status !== 'awaiting_payment' && !(b.payment?.mode === 'online' && !b.payment.capturedAt);
const paid = (b: RoomBooking) => !taken(b) ? 0 : (b.payment?.amountMinor ?? 0) + sum(b.extensions ?? [], x => x.payment?.amountMinor ?? 0);
const refundDue = (b: RoomBooking) => b.cancelled?.refundDueMinor ?? 0;
const statusWords = (b: RoomBooking) => b.status === 'cancelled' ? ({ cancelled: 'Cancelled', no_show: 'No-show', temple: 'Cancelled by the temple', interrupted: 'Ended early by the temple' }[b.cancelled?.kind ?? 'cancelled'])
  : ({ awaiting_payment: 'Waiting for payment', confirmed: 'Confirmed', checked_in: 'Staying', checked_out: 'Checked out', expired: 'Expired, not paid' } as Record<string, string>)[b.status];
const mask = (b: RoomBooking) => b.guestDisplay.split(' · ')[0];
const modeWords: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', online: 'Online' };
const inPeriod = (d: StayReportData, day: string) => day >= d.from && day <= d.to;

export function buildStayReport(kind: StayReportKind, d: StayReportData): StayReport {
  const title = stayReportKinds.find(k => k[0] === kind)![1];
  const base = { kind, title, note: 'Guest names and phone numbers are masked. Amounts are in rupees.', empty: 'Nothing to show for this period.' };
  const link = (b: RoomBooking) => '/temple/accommodation/bookings/' + b.id;
  const types = d.roomTypes.filter(t => t.status === 'active');
  if (kind === 'availability') {
    const rows = days(d.from, d.to).flatMap(day => types.map(t => {
      const booked = d.bookings.filter(b => b.roomTypeId === t.id && b.nights.includes(day) && (live(b) || b.status === 'awaiting_payment')).reduce((s, b) => s + b.rooms, 0);
      const blocked = d.blocks.filter(x => x.roomTypeId === t.id && x.status === 'active' && x.nights.includes(day)).reduce((s, x) => s + x.units, 0);
      return [day, t.name, String(t.units), String(booked), String(blocked), String(Math.max(0, t.units - booked - blocked))]; }));
    return { ...base, lead: 'For each day and kind of room: how many rooms there are, how many are booked, how many are closed, and how many are free.', columns: [txt('Day'), txt('Kind of room'), num('Rooms'), num('Booked'), num('Closed'), num('Free')], rows };
  }
  if (kind === 'arrivals' || kind === 'departures') {
    const arr = kind === 'arrivals', list = d.bookings.filter(b => inPeriod(d, arr ? b.checkIn : b.checkOut) && b.status !== 'expired').sort((a, b) => (arr ? a.checkIn : a.checkOut).localeCompare(arr ? b.checkIn : b.checkOut));
    return { ...base, lead: arr ? 'Guests due to arrive in the period, with what happened to each booking.' : 'Guests due to leave in the period.', columns: [txt(arr ? 'Arrival day' : 'Leaving day'), txt('Booking'), txt('Guest'), txt('Kind of room'), num('Guests'), txt('Status')],
      rows: list.map(b => [arr ? b.checkIn : b.checkOut, b.number, mask(b), b.roomTypeName, String(b.guests), statusWords(b)]), links: list.map(link) };
  }
  if (kind === 'occupancy') {
    const rows = types.map(t => { const nights = sum(d.bookings.filter(b => b.roomTypeId === t.id && live(b)), b => b.nights.filter(n => inPeriod(d, n)).length * b.rooms);
      const cap = t.units * days(d.from, d.to).length; return [t.name, String(cap), String(nights), cap ? Math.round(nights * 100 / cap) + '%' : '0%']; });
    return { ...base, lead: 'Room-nights sold against room-nights available, by kind of room.', columns: [txt('Kind of room'), num('Room-nights available'), num('Room-nights sold'), num('Occupancy')], rows,
      total: ['Total', String(sum(rows, r => Number(r[1]))), String(sum(rows, r => Number(r[2]))), (sum(rows, r => Number(r[1])) ? Math.round(sum(rows, r => Number(r[2])) * 100 / sum(rows, r => Number(r[1]))) : 0) + '%'] };
  }
  if (kind === 'register') {
    const list = d.bookings.filter(b => inPeriod(d, b.businessDay)).sort((a, b) => a.number.localeCompare(b.number));
    return { ...base, lead: 'Every booking made in the period, in number order, including cancelled ones. Nothing is left out.', columns: [txt('Booking'), txt('Made on'), txt('Guest'), txt('Kind of room'), txt('Stay'), num('Amount'), txt('Status')],
      rows: list.map(b => [b.number, b.businessDay, mask(b), b.roomTypeName, `${b.checkIn} to ${b.checkOut}`, inr(b.amountMinor), statusWords(b)]), links: list.map(link) };
  }
  if (kind === 'guests') {
    const list = d.bookings.filter(b => live(b) && b.checkedIn && inPeriod(d, dayOf(b.checkedIn.at)));
    return { ...base, lead: 'Guests who checked in during the period, with the room given. ID numbers are never shown here.', columns: [txt('Checked in'), txt('Guest'), txt('Booking'), txt('Room'), num('Guests'), txt('Checked out')],
      rows: list.map(b => [dayOf(b.checkedIn!.at), mask(b), b.number, b.checkedIn!.roomLabels.join(', ') || b.roomTypeName, String(b.guests), b.checkedOut ? dayOf(b.checkedOut.at) : 'Still staying']), links: list.map(link) };
  }
  if (kind === 'housekeeping') {
    const list = d.tasks.filter(t => inPeriod(d, dayOf(t.createdAt))).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const kindWords = { turnover: 'Cleaning after a guest', service: 'Cleaning asked by a guest', maintenance: 'Repair' } as const;
    return { ...base, lead: 'Cleaning and repair jobs raised in the period, who did them and where they stand.', columns: [txt('Day'), txt('Room'), txt('Job'), txt('Done by'), txt('Where it stands')],
      rows: list.map(t => [dayOf(t.createdAt), t.roomLabel, kindWords[t.kind], t.cleanedBy || t.assignedTo ? d.names(t.cleanedBy ?? t.assignedTo!) : 'Not given to anyone', t.status.replace(/_/g, ' ')]) };
  }
  if (kind === 'maintenance') {
    const rows = [...d.rooms.filter(r => r.outOfService || r.fault).map(r => [r.label, r.roomTypeName, r.outOfService ? `Out of service ${r.outOfService.from} to ${r.outOfService.to}: ${r.outOfService.reason}` : `Fault: ${r.fault!.note}`]),
      ...d.blocks.filter(x => x.status === 'active' && x.from <= d.to && x.to >= d.from).map(x => ['All ' + x.roomTypeName, x.roomTypeName, `Closed ${x.from} to ${x.to}, ${x.units} room(s): ${x.reason}`])];
    return { ...base, lead: 'Rooms with a fault or out of service now, and closed dates that touch the period.', columns: [txt('Room'), txt('Kind of room'), txt('What is wrong')], rows };
  }
  if (kind === 'collections') {
    const rows = days(d.from, d.to).map(day => { const l = d.bookings.filter(b => b.businessDay === day && paid(b) > 0); const ext = d.bookings.flatMap(b => (b.extensions ?? []).filter(x => dayOf(x.at) === day && x.payment ));
      const got = sum(l, b => b.payment?.amountMinor ?? 0) + sum(ext, x => x.payment?.amountMinor ?? 0), back = sum(d.bookings.filter(b => b.cancelled && dayOf(b.cancelled.at) === day), refundDue);
      return [day, String(l.length), inr(got), inr(back), inr(got - back)]; }).filter(r => r[1] !== '0' || r[2] !== inr(0) || r[3] !== inr(0));
    const got = sum(rows, r => Math.round(parseFloat(r[2].replace(/[₹,]/g, '')) * 100)), back = sum(rows, r => Math.round(parseFloat(r[3].replace(/[₹,]/g, '')) * 100));
    return { ...base, lead: 'Money taken for rooms each day, money owed back, and the net.', columns: [txt('Day'), num('Paid bookings'), num('Collected'), num('Refund due'), num('Net')], rows, total: ['Total', String(sum(rows, r => Number(r[1]))), inr(got), inr(back), inr(got - back)] };
  }
  if (kind === 'methods') {
    const m = new Map<string, { n: number; minor: number }>();
    for (const b of d.bookings.filter(b => inPeriod(d, b.businessDay) && b.payment && taken(b))) { const k = modeWords[b.payment!.mode] ?? b.payment!.mode; const c = m.get(k) ?? { n: 0, minor: 0 }; c.n++; c.minor += b.payment!.amountMinor; m.set(k, c); }
    // Money taken for a longer stay is paid with its own method on the day of the extension, and counts in that period.
    for (const b of d.bookings) for (const x of b.extensions ?? []) if (x.payment && inPeriod(d, dayOf(x.at))) { const k = modeWords[x.payment.mode] ?? x.payment.mode; const c = m.get(k) ?? { n: 0, minor: 0 }; c.minor += x.payment.amountMinor; m.set(k, c); }
    const rows = [...m.entries()].sort().map(([k, v]) => [k, String(v.n), inr(v.minor)]);
    return { ...base, lead: 'What guests paid with, by cash, UPI, card and online.', columns: [txt('Paid with'), num('Bookings'), num('Collected')], rows, total: ['Total', String(sum([...m.values()], v => v.n)), inr(sum([...m.values()], v => v.minor))] };
  }
  if (kind === 'outstanding') {
    const list = d.bookings.filter(b => b.status === 'awaiting_payment' || (b.cancelled && refundDue(b) > 0)).sort((a, b) => a.number.localeCompare(b.number));
    return { ...base, lead: 'Bookings still waiting for payment, and cancelled bookings where money is owed back to the guest.', columns: [txt('Booking'), txt('Guest'), txt('Status'), num('Waiting to be paid'), num('Owed back')],
      rows: list.map(b => [b.number, mask(b), statusWords(b), inr(b.status === 'awaiting_payment' ? b.amountMinor : 0), inr(refundDue(b))]), links: list.map(link),
      total: ['Total', '', '', inr(sum(list, b => b.status === 'awaiting_payment' ? b.amountMinor : 0)), inr(sum(list, refundDue))] };
  }
  if (kind === 'refunds') {
    const list = d.bookings.filter(b => b.cancelled && inPeriod(d, dayOf(b.cancelled.at)));
    return { ...base, lead: 'Cancellations, no-shows and temple cancellations in the period, the rule applied and what is owed back.', columns: [txt('Day'), txt('Booking'), txt('What happened'), txt('Rules version'), num('Paid'), num('Owed back'), txt('Why')],
      rows: list.map(b => [dayOf(b.cancelled!.at), b.number, statusWords(b), b.cancelled!.policyVersion ? 'Version ' + b.cancelled!.policyVersion : 'Starting rules', inr(paid(b)), inr(refundDue(b)), b.cancelled!.reason]), links: list.map(link),
      total: ['Total', '', '', '', inr(sum(list, paid)), inr(sum(list, refundDue)), ''] };
  }
  if (kind === 'complimentary') {
    const list = d.bookings.filter(b => b.complimentary && inPeriod(d, b.businessDay));
    return { ...base, lead: 'Stays given free or at a concession: nights, the value given up, and the approval used. Nothing was collected for the value.', columns: [txt('Booking'), txt('Made on'), txt('Kind'), num('Nights'), num('Value given'), num('Collected')],
      rows: list.map(b => [b.number, b.businessDay, b.complimentary!.kind === 'free' ? 'Free' : 'Concession', String(b.nights.length), inr(b.complimentary!.valueMinor), inr(paid(b))]), links: list.map(link),
      total: ['Total', '', '', String(sum(list, b => b.nights.length)), inr(sum(list, b => b.complimentary!.valueMinor)), inr(sum(list, paid))] };
  }
  if (kind === 'deposits') {
    const list = d.bookings.filter(b => b.deposit && inPeriod(d, dayOf(b.deposit.collectedAt)));
    const held = (b: RoomBooking) => b.deposit!.status === 'returned' ? 0 : b.deposit!.amountMinor - b.deposit!.deductedMinor;
    return { ...base, lead: 'Deposits taken, the part kept for damage with the Executive Officer\'s approval, what went back, and what is still held. Deposits are never counted as income until a deduction is approved.',
      columns: [txt('Day'), txt('Booking'), num('Deposit'), num('Kept'), num('Returned'), num('Held now'), txt('Status')],
      rows: list.map(b => [dayOf(b.deposit!.collectedAt), b.number, inr(b.deposit!.amountMinor), inr(b.deposit!.deductedMinor), inr(b.deposit!.returnedMinor), inr(held(b)),
        b.deposit!.status === 'returned' ? 'Returned' : b.deposit!.status === 'disputed' ? 'Disputed' : 'Held']), links: list.map(link),
      total: ['Total', '', inr(sum(list, b => b.deposit!.amountMinor)), inr(sum(list, b => b.deposit!.deductedMinor)), inr(sum(list, b => b.deposit!.returnedMinor)), inr(sum(list, held)), ''] };
  }
  if (kind === 'exceptions') {
    const rows: string[][] = [];
    for (const b of d.bookings) {
      if (b.cancelled && inPeriod(d, dayOf(b.cancelled.at)) && b.cancelled.kind !== 'cancelled') rows.push([dayOf(b.cancelled.at), b.number, statusWords(b)!, b.cancelled.reason]);
      for (const m of b.roomMoves ?? []) if (inPeriod(d, dayOf(m.at))) rows.push([dayOf(m.at), b.number, 'Room changed', `${m.from} to ${m.to}: ${m.reason}`]);
      for (const x of b.extensions ?? []) if (inPeriod(d, dayOf(x.at))) rows.push([dayOf(x.at), b.number, 'Stay made longer', `${x.from} to ${x.to}`]);
      if (b.status === 'confirmed' && b.checkIn < d.today && inPeriod(d, b.checkIn)) rows.push([b.checkIn, b.number, 'Guest did not arrive and is not marked a no-show', b.guestDisplay.split(' · ')[0]]);
      if (b.checkedOut?.late && inPeriod(d, dayOf(b.checkedOut.at))) rows.push([dayOf(b.checkedOut.at), b.number, 'Left late', '']);
    }
    rows.sort((a, b) => a[0].localeCompare(b[0]));
    return { ...base, lead: 'Things the Executive Officer should look at: no-shows, temple cancellations, early endings, room changes, longer stays, late departures.', columns: [txt('Day'), txt('Booking'), txt('What'), txt('Detail')], rows };
  }
  const b = d.bookings.filter(x => inPeriod(d, x.businessDay));
  const rows = [['Bookings made', String(b.length)], ['Confirmed or staying or completed', String(b.filter(live).length)], ['Cancelled, expired or no-show', String(b.filter(x => x.status === 'cancelled' || x.status === 'expired').length)],
    ['Room-nights sold', String(sum(b.filter(live), x => x.nights.length * x.rooms))], ['Collected', inr(sum(b, paid))], ['Owed back to guests', inr(sum(b, refundDue))], ['Net', inr(sum(b, paid) - sum(b, refundDue))],
    ['Free or concession stays', String(b.filter(x => x.complimentary).length)], ['Value given free', inr(sum(b.filter(x => x.complimentary), x => x.complimentary!.valueMinor))]];
  return { ...base, lead: 'The figures the district office reads for this temple.', columns: [txt('Measure'), num('Value')], rows };
}

export function stayReportCsv(r: StayReport, d: Pick<StayReportData, 'temple' | 'from' | 'to'>) {
  const q = (v: string) => '"' + (/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replaceAll('"', '""') + '"';
  const lines = [[r.title, d.temple.name, d.temple.registryCode, d.from + ' to ' + d.to], r.columns.map(c => c.label), ...r.rows, ...(r.total ? [r.total] : [])];
  return '\ufeff' + lines.map(l => l.map(q).join(',')).join('\r\n') + '\r\n';
}

// ---------------- Dashboards (Phase 5 round 2): what the EO of a temple, and the DC over several temples, must look at today. Every exception names who acts and what they do. ----------------
export type DashException = { kind: string; text: string; who: string; next: string; link?: string };
export type DashTemple = { id: string; name: string; units: number; occupied: number; occupancyPercent: number; arrivalsToday: number; departuresToday: number; overdueDepartures: number;
  collectedTodayMinor: number; collectedMonthMinor: number; outstandingMinor: number; owedBackMinor: number; freeStaysMonth: number; freeValueMonthMinor: number;
  waitingEo: number; waitingDc: number; closuresOpen: number; closureCasesOpen: number; exceptions: DashException[] };
export type DashSource = { temple: { id: string; name: string }; today: string; bookings: RoomBooking[]; roomTypes: RoomType[]; tasks: HousekeepingTask[]; changes: { kind: string; status: string; payload: Record<string, unknown> }[] };
const openTask = (t: HousekeepingTask) => !['passed', 'resolved', 'cancelled'].includes(t.status);
export function buildDashTemple(d: DashSource): DashTemple {
  const monthFrom = d.today.slice(0, 8) + '01';
  const active = d.roomTypes.filter(r => r.status === 'active');
  const units = sum(active, r => r.units);
  const stayingNow = d.bookings.filter(b => (b.status === 'checked_in' || b.status === 'confirmed') && b.nights.includes(d.today));
  const occupied = sum(stayingNow, b => b.rooms);
  const arrivals = d.bookings.filter(b => b.status === 'confirmed' && b.checkIn === d.today);
  const departures = d.bookings.filter(b => b.status === 'checked_in' && b.checkOut === d.today);
  const overdue = d.bookings.filter(b => b.status === 'checked_in' && b.checkOut < d.today);
  const mine = (b: RoomBooking) => d.bookings.includes(b);
  const collectedOn = (from: string, to: string) => sum(d.bookings.filter(b => b.payment && b.businessDay >= from && b.businessDay <= to), paid);
  const outstanding = sum(d.bookings.filter(b => b.status === 'awaiting_payment'), b => b.amountMinor);
  const owed = sum(d.bookings.filter(b => b.cancelled && b.cancelled.refundDueMinor > 0 && dayOf(b.cancelled.at) >= monthFrom), refundDue);
  const free = d.bookings.filter(b => b.complimentary && b.businessDay >= monthFrom);
  const waitingEo = d.changes.filter(c => c.status === 'proposed').length, waitingDc = d.changes.filter(c => c.status === 'eo_approved').length;
  const closures = d.changes.filter(c => c.kind === 'closure' && c.status === 'approved' && !c.payload.reopened);
  const caseRows = closures.flatMap(c => { const ids = c.payload.roomTypes as string[], from = String(c.payload.from), to = String(c.payload.to);
    return d.bookings.filter(b => ids.includes(b.roomTypeId) && ['awaiting_payment', 'confirmed', 'checked_in'].includes(b.status) && b.checkIn < to && b.checkOut > from); });
  const exceptions: DashException[] = [];
  const hrs = (iso: string) => (Date.parse(d.today + 'T12:00:00Z') - Date.parse(iso)) / 3600e3;
  for (const b of overdue) exceptions.push({ kind: 'overdue_departure', text: `${b.number} should have left on ${b.checkOut}`, who: 'Front desk', next: 'Check the guest out, or make the stay longer', link: `/temple/accommodation/bookings/${b.id}` });
  for (const t of d.tasks.filter(openTask).filter(t => t.kind !== 'maintenance' && hrs(t.createdAt) > 24)) exceptions.push({ kind: 'overdue_housekeeping', text: `Room ${t.roomLabel} has waited for cleaning more than a day`, who: 'Housekeeper', next: 'Clean the room and mark it done' });
  for (const t of d.tasks.filter(openTask).filter(t => t.kind === 'maintenance' && hrs(t.createdAt) > 72)) exceptions.push({ kind: 'maintenance', text: `Repair in room ${t.roomLabel} has been open more than 3 days`, who: 'Maintenance worker', next: 'Finish the repair or tell the Executive Officer why not' });
  for (const b of d.bookings.filter(b => b.status === 'confirmed' && b.checkIn < d.today)) exceptions.push({ kind: 'no_show_open', text: `${b.number}: guest did not arrive on ${b.checkIn}`, who: 'Front desk', next: 'Mark it a no-show so the room is counted correctly', link: `/temple/accommodation/bookings/${b.id}` });
  for (const b of d.bookings.filter(b => b.status === 'awaiting_payment' && b.paymentExpiresAt && b.paymentExpiresAt < new Date().toISOString())) exceptions.push({ kind: 'unpaid_hold', text: `${b.number}: payment not received`, who: 'System', next: 'The hold will be released; check the payment provider if the guest says they paid' });
  if (waitingEo) exceptions.push({ kind: 'waiting_eo', text: `${waitingEo} ask(s) wait for your decision`, who: 'Executive Officer', next: 'Open Online rooms and rules and decide', link: '/temple/accommodation/governance' });
  if (waitingDc) exceptions.push({ kind: 'waiting_dc', text: `${waitingDc} ask(s) wait for the District Commissioner`, who: 'District Commissioner', next: 'Decide on the Ministry page', link: '/temple/accommodation/governance' });
  if (caseRows.length) exceptions.push({ kind: 'closure_cases', text: `${caseRows.length} stay(s) still affected by a closure`, who: 'Executive Officer', next: 'Move, cancel or end each stay', link: '/temple/accommodation/closures' });
  void mine;
  return { id: d.temple.id, name: d.temple.name, units, occupied, occupancyPercent: units ? Math.round(occupied * 100 / units) : 0, arrivalsToday: sum(arrivals, b => b.rooms), departuresToday: sum(departures, b => b.rooms), overdueDepartures: overdue.length,
    collectedTodayMinor: collectedOn(d.today, d.today), collectedMonthMinor: collectedOn(monthFrom, d.today), outstandingMinor: outstanding, owedBackMinor: owed, freeStaysMonth: free.length, freeValueMonthMinor: sum(free, b => b.complimentary!.valueMinor),
    waitingEo, waitingDc, closuresOpen: closures.length, closureCasesOpen: caseRows.length, exceptions };
}

// ---------------- Kannada (Phase 5 round 2): titles, column heads and the words that fill them, for the page, the A4 print and the PDF. Words not listed stay in English; names, numbers and amounts are unchanged. ----------------
export const stayReportKn: Record<string, string> = {
  'Rooms available, by day': 'ದಿನವಾರು ಲಭ್ಯ ಕೊಠಡಿಗಳು', 'Arrivals': 'ಆಗಮನಗಳು', 'Departures': 'ನಿರ್ಗಮನಗಳು', 'Occupancy by kind of room': 'ಕೊಠಡಿ ಪ್ರಕಾರದ ಪ್ರಕಾರ ಭರ್ತಿ', 'Booking register': 'ಕಾಯ್ದಿರಿಸುವಿಕೆ ನೋಂದಣಿ',
  'Guest register': 'ಅತಿಥಿ ನೋಂದಣಿ', 'Housekeeping': 'ಸ್ವಚ್ಛತಾ ಕೆಲಸ', 'Maintenance and closed rooms': 'ದುರಸ್ತಿ ಮತ್ತು ಮುಚ್ಚಿದ ಕೊಠಡಿಗಳು', 'Collections': 'ಸಂಗ್ರಹಗಳು', 'By payment method': 'ಪಾವತಿ ವಿಧಾನದ ಪ್ರಕಾರ',
  'Unpaid and refunds due': 'ಪಾವತಿಯಾಗದ ಮತ್ತು ಮರುಪಾವತಿ ಬಾಕಿ', 'Cancellations and refunds': 'ರದ್ದತಿಗಳು ಮತ್ತು ಮರುಪಾವತಿಗಳು', 'Free and concession stays': 'ಉಚಿತ ಮತ್ತು ರಿಯಾಯಿತಿ ವಾಸ್ತವ್ಯಗಳು', 'Exceptions': 'ವಿನಾಯಿತಿಗಳು', 'Ministry summary': 'ಸಚಿವಾಲಯ ಸಾರಾಂಶ',
  'Amount': 'ಮೊತ್ತ', 'Booked': 'ಕಾಯ್ದಿರಿಸಿದ್ದು', 'Booking': 'ಕಾಯ್ದಿರಿಸುವಿಕೆ', 'Bookings': 'ಕಾಯ್ದಿರಿಸುವಿಕೆಗಳು', 'Checked in': 'ಒಳಬಂದಿದ್ದಾರೆ', 'Checked out': 'ಹೊರಹೋಗಿದ್ದಾರೆ', 'Closed': 'ಮುಚ್ಚಲಾಗಿದೆ', 'Collected': 'ಸಂಗ್ರಹ',
  'Day': 'ದಿನ', 'Detail': 'ವಿವರ', 'Done by': 'ಮಾಡಿದವರು', 'Free': 'ಉಚಿತ', 'Guest': 'ಅತಿಥಿ', 'Guests': 'ಅತಿಥಿಗಳು', 'Job': 'ಕೆಲಸ', 'Kind': 'ಪ್ರಕಾರ', 'Kind of room': 'ಕೊಠಡಿ ಪ್ರಕಾರ', 'Made on': 'ಮಾಡಿದ ದಿನ', 'Measure': 'ಅಳತೆ',
  'Net': 'ನಿವ್ವಳ', 'Nights': 'ರಾತ್ರಿಗಳು', 'Occupancy': 'ಭರ್ತಿ', 'Owed back': 'ಮರುಪಾವತಿ ಬಾಕಿ', 'Paid': 'ಪಾವತಿಸಿದ್ದು', 'Paid bookings': 'ಪಾವತಿಸಿದ ಕಾಯ್ದಿರಿಸುವಿಕೆಗಳು', 'Paid with': 'ಪಾವತಿ ವಿಧಾನ', 'Refund due': 'ಮರುಪಾವತಿ ಬಾಕಿ',
  'Room': 'ಕೊಠಡಿ', 'Room-nights available': 'ಲಭ್ಯ ಕೊಠಡಿ-ರಾತ್ರಿಗಳು', 'Room-nights sold': 'ಮಾರಾಟವಾದ ಕೊಠಡಿ-ರಾತ್ರಿಗಳು', 'Rooms': 'ಕೊಠಡಿಗಳು', 'Rules version': 'ನಿಯಮಗಳ ಆವೃತ್ತಿ', 'Status': 'ಸ್ಥಿತಿ', 'Stay': 'ವಾಸ್ತವ್ಯ',
  'Value': 'ಮೌಲ್ಯ', 'Guest deposits': 'ಅತಿಥಿ ಠೇವಣಿಗಳು', 'Deposit': 'ಠೇವಣಿ', 'Kept': 'ಉಳಿಸಿಕೊಂಡಿದ್ದು', 'Returned': 'ಹಿಂದಿರುಗಿಸಿದ್ದು', 'Held now': 'ಈಗ ಹಿಡಿದಿರುವುದು', 'Held': 'ಹಿಡಿದಿದೆ', 'Disputed': 'ವಿವಾದ', 'Value given': 'ನೀಡಿದ ಮೌಲ್ಯ', 'Waiting to be paid': 'ಪಾವತಿಗಾಗಿ ಕಾಯುತ್ತಿದೆ', 'What': 'ಏನು', 'What happened': 'ಏನಾಯಿತು', 'What is wrong': 'ಏನು ತೊಂದರೆ', 'Where it stands': 'ಈಗಿನ ಸ್ಥಿತಿ', 'Why': 'ಕಾರಣ', 'Total': 'ಒಟ್ಟು',
  'Cash': 'ನಗದು', 'UPI': 'ಯುಪಿಐ', 'Card': 'ಕಾರ್ಡ್', 'Online': 'ಆನ್‌ಲೈನ್', 'Cancelled': 'ರದ್ದುಮಾಡಲಾಗಿದೆ', 'No-show': 'ಬರಲಿಲ್ಲ', 'Cancelled by the temple': 'ದೇವಾಲಯ ರದ್ದುಮಾಡಿದೆ', 'Ended early by the temple': 'ದೇವಾಲಯ ಬೇಗ ಕೊನೆಗೊಳಿಸಿದೆ',
  'Waiting for payment': 'ಪಾವತಿಗಾಗಿ ಕಾಯುತ್ತಿದೆ', 'Confirmed': 'ದೃಢಪಟ್ಟಿದೆ', 'Staying': 'ಉಳಿದಿದ್ದಾರೆ', 'Expired, not paid': 'ಅವಧಿ ಮುಗಿದಿದೆ, ಪಾವತಿಯಾಗಿಲ್ಲ', 'Concession': 'ರಿಯಾಯಿತಿ', 'Starting rules': 'ಆರಂಭಿಕ ನಿಯಮಗಳು',
  'Bookings made': 'ಮಾಡಿದ ಕಾಯ್ದಿರಿಸುವಿಕೆಗಳು', 'Owed back to guests': 'ಅತಿಥಿಗಳಿಗೆ ಮರುಪಾವತಿ ಬಾಕಿ', 'Free or concession stays': 'ಉಚಿತ ಅಥವಾ ರಿಯಾಯಿತಿ ವಾಸ್ತವ್ಯಗಳು', 'Value given free': 'ಉಚಿತವಾಗಿ ನೀಡಿದ ಮೌಲ್ಯ',
  'Room changed': 'ಕೊಠಡಿ ಬದಲಾಯಿತು', 'Stay made longer': 'ವಾಸ್ತವ್ಯ ವಿಸ್ತರಿಸಲಾಗಿದೆ', 'Left late': 'ತಡವಾಗಿ ಹೊರಟರು',
};
const knOf = (s: string) => stayReportKn[s] ?? s;
export function translateStayReport(r: StayReport): StayReport {
  const rows = r.rows.map(row => row.map(cell => stayReportKn[cell] ?? cell));
  return { ...r, title: knOf(r.title), columns: r.columns.map(c => ({ ...c, label: knOf(c.label) })), rows, ...(r.total ? { total: r.total.map(knOf) } : {}),
    lead: 'ಈ ವರದಿಯು ದೇವಾಲಯದ ದಾಖಲೆಗಳಿಂದ ಮಾತ್ರ ತಯಾರಾಗಿದೆ. ಅತಿಥಿಗಳ ಹೆಸರು ಮತ್ತು ಫೋನ್ ಮರೆಮಾಡಲಾಗಿದೆ.', note: 'ಮೊತ್ತಗಳು ಭಾರತೀಯ ಪದ್ಧತಿಯಲ್ಲಿವೆ (₹). ದೇವಾಲಯದ ದಾಖಲೆಗಳಿಂದ ನೇರವಾಗಿ ಲೆಕ್ಕಿಸಲಾಗಿದೆ.', empty: 'ಈ ಅವಧಿಯಲ್ಲಿ ಯಾವುದೂ ಇಲ್ಲ.' };
}

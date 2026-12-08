// Shared world for the module 12 operations tests (contractor crews and payouts, consumables, sensors, SMS): the sanitation world plus crew, accounts
// and finance personas, the local SMS and payout providers, and helpers. Clock: Sunday 2027-01-10 10:00 IST (moves forward with minutes()).
import { crewEngagementCode, crewVendorRef, demoCrewOne, demoCrewOutsider, demoCrewTwo, demoFinanceApprover, demoLogin, demoSanitationAccountant, outsiderEngagementCode } from '../dev/demo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { sanitationWorld } from './sanitation-world.ts';

export async function opsWorld() {
  const x = await sanitationWorld();
  const { w, h, ok } = x;
  const demo = h as unknown as { smsProvider: import('../src/sanitation-simulators.ts').SmsProvider; payoutProvider: import('../src/sanitation-simulators.ts').PayoutProvider;
    hospitality: { sweep(): Promise<unknown>; rituals: { deliver(): Promise<{ sent: number; failed: number; retried: number }>; receipt(ref: string, status: string, code?: string): Promise<unknown> }; sanitationContracts: { sweep(now?: Date): Promise<{ attempted: number; paid: number }> } } };
  const sms = demo.smsProvider, payout = demo.payoutProvider;
  const crew = { a: await h.signIn(demoCrewOne, 'works-contractor@temple-a'), b: await h.signIn(demoCrewOne, 'works-contractor@temple-b') };
  const crew2 = { a: await h.signIn(demoCrewTwo, 'works-contractor@temple-a') };
  const outsider = { a: await h.signIn(demoCrewOutsider, 'works-contractor@temple-a') };
  w.minute();
  const accountant = { a: await h.signIn(demoSanitationAccountant, 'accountant@temple-a'), b: await h.signIn(demoSanitationAccountant, 'accountant@temple-b') };
  const financeApprover = { a: await h.signIn(demoFinanceApprover, 'finance-approver@temple-a'), b: await h.signIn(demoFinanceApprover, 'finance-approver@temple-b') };
  const superFinance = await h.signIn(demoLogin, 'finance-approver@temple-a');          // the same person as the executive officer and the super-user accountant
  const superAccountant = await h.signIn(demoLogin, 'accountant@temple-a');
  w.minute();
  const storekeeper = { a: x.clerk, b: await h.signIn('demo-asset-custodian', 'asset-custodian@temple-b') };
  const today = w.today;

  // An engagement drafted by the officer and approved by the appointed administrator (a different person).
  const engagement = async (t: 'a' | 'b' = 'a', areas: string[], fields: Record<string, unknown> = {}) => {
    const c = (await ok(h.request('/v1/sanitation/contracts', x.officer[t], { requestKey: w.next('ctr'), code: crewEngagementCode, vendorName: 'Synthetic Cleaning Services', vendorRef: crewVendorRef,
      areas, ratePerRoundMinor: 25000, validFrom: addDays(today, -1), validTo: addDays(today, 60), reason: 'Synthetic engagement for local verification', ...fields }), 201)).contract;
    return (await ok(h.request('/v1/sanitation/contracts/decide', x.approver[t], { contract: c.id, decision: 'approve', note: 'Synthetic approval' }), 200)).contract;
  };
  const crewPick = async (person = demoCrewOne, who = x.supervisor.a) => {
    const c = (await x.choices(who)).crew.find(y => y.personId === person)!;
    return c.personId + '|' + c.assignmentId;
  };
  // A crew round recorded, inspected and closed (all items pass).
  // The next quarter-hour (IST) after now; the clock then moves past it so the round has started.
  const nextSlot = () => {
    const ms = h.clock().getTime() + 5 * 60_000;
    const slot = Math.ceil((ms + 19_800_000) / 900_000) * 900_000;
    return { times: new Date(slot).toISOString().slice(11, 16), wait: Math.ceil((slot - 19_800_000 - h.clock().getTime()) / 60_000) + 1 };
  };
  const closedCrewRound = async (areaId: string, who = crew.a, person = demoCrewOne) => {
    const slot = nextSlot();
    const r = await x.once(areaId, { assignee: await crewPick(person), times: slot.times });
    x.minutes(slot.wait);
    const recorded = await x.record(r, who);
    const inspected = await ok(x.inspect(recorded), 200);
    return inspected.round as { id: string; number: string; status: string };
  };
  const invoice = (contract: string, amountMinor: number, ref: string, who = accountant.a, extra: Record<string, unknown> = {}) =>
    h.request('/v1/sanitation/invoices', who, { requestKey: w.next('inv'), contract, vendorInvoiceRef: ref, amountMinor, ...extra });
  const decideInvoice = (id: string, decision = 'approve', who = financeApprover.a) => h.request('/v1/sanitation/invoices/decide', who, { invoice: id, decision, note: 'Synthetic decision' });
  const release = (id: string, who = accountant.a) => h.request('/v1/sanitation/payouts', who, { invoice: id });
  const contracts = async (who = accountant.a) => ok(h.request('/v1/sanitation/contracts', who), 200);
  const reading = (sensorKey: string, body: Record<string, unknown>) => h.post('/v1/sanitation/sensors/readings', JSON.stringify(body), { authorization: 'Bearer ' + sensorKey });
  return { ...x, demo, sms, payout, crew, crew2, outsider, accountant, financeApprover, superFinance, superAccountant, storekeeper, today, engagement, crewPick, closedCrewRound, invoice, decideInvoice,
    release, contracts, reading, crewEngagementCode, outsiderEngagementCode, crewVendorRef };
}
export type OpsWorld = Awaited<ReturnType<typeof opsWorld>>;

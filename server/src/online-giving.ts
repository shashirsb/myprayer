// M05-01 (pre-GCP batch 6): online giving (e-hundi and designated funds), pledges, endowments and sponsorship (DS-7).
//
// Devotees give on the temple's public page to the general fund or a designated fund of the temple's fund policy, between DS-7 givingMin
// and givingMax rupees, named (name masked on every list) or anonymous. Each gift is a payment request paid through the local payment
// simulator (development only; no money moves); a captured payment issues the fund-collection donation receipt (same numbering, ledger
// posting and donor-detail separation as the counter; paymentSource 'simulated'; src/funds.ts issueSystemDonation). A failed or expired
// request issues nothing. Pledges: a total in up to DS-7 pledgeMaxInstalments monthly parts; the devotee pays each part with the pledge
// number and mobile number; each part has its own receipt; the pledge completes with the last part. Endowments: the executive officer
// (policy.propose) records a corpus at or above DS-7 endowmentMinRupees and its obligation (yearly or monthly); a second person
// (policy.approve, never the recorder) accepts or rejects; an accepted endowment is funded by a payment and every performance of the
// obligation is recorded. Sponsorships: one devotee per DS-7 kind per date, confirmed when paid; an unpaid sponsorship lapses with its
// request and frees the date. The fund for each sponsorship kind is a provisional mapping (FC-1 fund heads are a departmental decision).
import { createHash, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import { PUBLIC_ACTOR, devoteeCore, phonePattern } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import { sponsorshipKindLabels } from './devotee-services-policy.ts';
import type { Endowment, GivingIntent, GivingPledge, Sponsorship } from './devotee-store.ts';
import type { EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import type { FundAccess } from './fund-core.ts';
import { maskName } from './fund-core.ts';
import type { DonationReceipt } from './funds-store.ts';
import { Refusal, Retry, addDays, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx } from './hospitality-store.ts';
import type { TempleRecord } from './registry.ts';
import { istDay } from './settlement.ts';

export type GivingLink = {
  // Only funds approved for online giving and not stopped (src/fund-online.ts).
  funds(institution: string): Promise<{ id: string; name: string; kind: 'general' | 'designated' }[]>;
  moduleActive(institution: string): Promise<boolean>;
  issue(input: { institution: string; fund: string; amountMinor: number; reference: string; source?: 'simulated' | 'gateway'; donorKind: 'named' | 'anonymous'; name?: string; phone?: string; by: string; requestKey: string; synthetic?: boolean },
    evidence: (receipt: DonationReceipt) => EvidenceInput): Promise<{ receipt: DonationReceipt; replayed: boolean } | { error: string }>;
};
export type GivingOptions = DevoteeOptions & { giving?: GivingLink; simulator?: boolean;
  // UPI on the temple's own merchant (src/upi-collect.ts): the devotee pays a QR for the request; the paid QR settles it.
  upi?: () => import('./upi-collect.ts').UpiCollect | undefined };
// Provisional sponsorship-kind → fund mapping (FC-1): a kind whose fund the temple does not have goes to the general fund.
export const sponsorshipFund: Record<string, string> = { annadana: 'annadana', seva: 'general', goshala: 'goshala', lamp: 'general' };
const fingerprint = (v: object) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const rupees = (v: unknown) => typeof v === 'number' && Number.isInteger(v) ? v : typeof v === 'string' && /^\d{1,9}$/.test(v) ? Number(v) : null;
const INTENT_MINUTES = 30;
const PROPOSE = 'policy.propose', ACCEPT = 'policy.approve';

export function makeOnlineGiving(store: HospitalityStore, access: FundAccess, options: GivingOptions) {
  const dc = devoteeCore(store, access, options);
  const link = () => { if (!options.giving) throw new AccessError(404, 'not_found'); return options.giving; };
  type Op = Awaited<ReturnType<typeof dc.operation>>;

  async function templeOf(code: string, action: string) {
    const temple = await dc.byCode(code);
    if (!temple) return dc.publicRefuse(action, 'temple_not_found', 404, null, undefined, { code: code.slice(0, 40) });
    return temple;
  }
  const donorOf = (body: Record<string, unknown>) => {
    const anonymous = body.anonymous === true || body.anonymous === 'yes' || body.anonymous === 'true';
    const name = anonymous ? null : text(body.name, 2, 80);
    return { donorKind: anonymous ? 'anonymous' as const : 'named' as const, name };
  };
  const view = (g: GivingIntent) => ({ intent: g.id, number: g.number, status: g.status, purpose: g.purpose, fund: g.fund, amountMinor: g.amountMinor, expiresAt: g.expiresAt,
    ...(g.receiptNumber ? { receipt: g.receiptNumber } : {}), ...(g.instalment ? { instalment: g.instalment } : {}), ...(g.error ? { reason: g.error } : {}) });

  // A payment request inside the caller's transaction.
  async function newIntent(tx: HospitalityTx, temple: TempleRecord, f: { purpose: GivingIntent['purpose']; fund: string; amountMinor: number; donorKind: 'named' | 'anonymous'; name?: string | null;
    digest?: string; requestKey: string; by: string; policy: GivingIntent['policy']; pledgeId?: string; instalment?: number; endowmentId?: string; sponsorshipId?: string }) {
    const at = tx.now().toISOString();
    const seq = await tx.nextNumber(temple.id, 'GIV');
    const g: GivingIntent = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, registryCode: temple.registryCode, number: `${temple.registryCode}/GIV/${String(seq).padStart(6, '0')}`, seq,
      requestKey: f.requestKey, fingerprint: fingerprint({ ...f, at: undefined, by: undefined }), purpose: f.purpose, fund: f.fund, amountMinor: f.amountMinor, donorKind: f.donorKind,
      ...(f.name ? { donorName: f.name } : {}), donorMasked: f.donorKind === 'named' && f.name ? maskName(f.name) : 'Anonymous', ...(f.digest ? { contactDigest: f.digest } : {}),
      status: 'awaiting_payment', live: true, expiresAt: new Date(tx.now().getTime() + INTENT_MINUTES * 60_000).toISOString(),
      ...(f.pledgeId ? { pledgeId: f.pledgeId, instalment: f.instalment } : {}), ...(f.endowmentId ? { endowmentId: f.endowmentId } : {}), ...(f.sponsorshipId ? { sponsorshipId: f.sponsorshipId } : {}),
      createdBy: f.by, createdAt: at, version: 1, history: [entry(f.by, at, 'requested')], policy: f.policy, ...(temple.id.startsWith('syn-') ? { synthetic: true } : {}) };
    if (await tx.insert('givingIntents', g) === 'duplicate') throw new Retry();
    return g;
  }
  async function precheck(temple: TempleRecord, action: string) {
    const s = await dc.templeSettings(temple.id);
    if (options.production && !s.productionReady) return dc.publicRefuse(action, 'devotee_rules_pending', 409, temple);
    if (!s.settings.eHundi) return dc.publicRefuse(action, 'online_giving_closed', 409, temple);
    if (!await link().moduleActive(temple.id)) return dc.publicRefuse(action, 'funds_module_not_active', 409, temple);
    return s;
  }

  // Settle a paid intent: issue the receipt, then mark the intent and its pledge, endowment or sponsorship. Idempotent (request key).
  async function settle(g: GivingIntent, upiReference?: string) {
    const place = { id: g.institution, jurisdiction: g.jurisdiction };
    const r = await link().issue({ institution: g.institution, fund: g.fund, amountMinor: g.amountMinor, reference: upiReference ?? g.number, ...(upiReference ? { source: 'gateway' as const } : {}), donorKind: g.donorKind, ...(g.donorName ? { name: g.donorName } : {}),
      by: g.createdBy, requestKey: 'giv-' + g.id.replaceAll('-', '').slice(0, 40), ...(g.synthetic ? { synthetic: true } : {}) },
      receipt => ({ ...dc.publicEvent('funds.donation.online', 'allowed', place, receipt.id, { number: receipt.number, fund: receipt.fund.id, amountMinor: receipt.amountMinor, mode: 'upi',
        paymentSource: upiReference ? 'gateway' : 'simulated', paymentReference: upiReference ?? g.number, purpose: g.purpose, donorKind: receipt.donorKind, admission: 'none' }), ...(g.createdBy !== PUBLIC_ACTOR ? { actor: g.createdBy, actorType: 'person' } : {}) }) as EvidenceInput);
    const at = dc.clock().toISOString();
    return store.transact(async tx => {
      const cur = (await tx.get('givingIntents', g.id))!;
      if (cur.status !== 'awaiting_payment') return cur;
      if ('error' in r) {
        if (!await tx.update('givingIntents', g.id, { version: cur.version }, { status: 'failed', error: r.error, version: cur.version + 1, history: [...cur.history, entry('system:giving', at, 'failed', { reason: r.error })] }, ['live', 'donorName'])) throw new Retry();
        await tx.append({ ...dc.publicEvent('giving.payment.settle', 'denied', place, g.id, { number: g.number }), reason: r.error, actor: 'system:giving', actorType: 'service' });
        return { ...cur, status: 'failed' as const, error: r.error };
      }
      if (!await tx.update('givingIntents', g.id, { version: cur.version }, { status: 'paid', paidAt: at, receiptId: r.receipt.id, receiptNumber: r.receipt.number, version: cur.version + 1,
        history: [...cur.history, entry('system:giving', at, 'paid', { receipt: r.receipt.number })] }, ['live', 'donorName'])) throw new Retry();
      if (g.pledgeId) {
        const p = (await tx.get('givingPledges', g.pledgeId))!;
        const schedule = p.schedule.map(x => x.n === g.instalment ? { ...x, status: 'paid' as const, receiptNumber: r.receipt.number, intentId: g.id } : x);
        const done = schedule.every(x => x.status === 'paid');
        if (!await tx.update('givingPledges', p.id, { version: p.version }, { schedule, ...(done ? { status: 'completed' as const } : {}), version: p.version + 1, history: [...p.history, entry('system:giving', at, 'instalment_paid', { n: g.instalment!, receipt: r.receipt.number })] })) throw new Retry();
      }
      if (g.endowmentId) {
        const e = (await tx.get('endowments', g.endowmentId))!;
        if (!await tx.update('endowments', e.id, { version: e.version, status: 'accepted' }, { status: 'funded', receiptNumber: r.receipt.number, version: e.version + 1, history: [...e.history, entry('system:giving', at, 'funded', { receipt: r.receipt.number })] }, ['donorName'])) throw new Retry();
      }
      if (g.sponsorshipId) {
        const sp = (await tx.get('sponsorships', g.sponsorshipId))!;
        if (!await tx.update('sponsorships', sp.id, { version: sp.version }, { status: 'confirmed', receiptNumber: r.receipt.number, version: sp.version + 1, history: [...sp.history, entry('system:giving', at, 'confirmed', { receipt: r.receipt.number })] })) throw new Retry();
      }
      await tx.append({ ...dc.publicEvent('giving.payment.settle', 'allowed', place, g.id, { number: g.number, receiptNumber: r.receipt.number, purpose: g.purpose }), actor: 'system:giving', actorType: 'service' });
      return { ...cur, status: 'paid' as const, receiptNumber: r.receipt.number };
    });
  }
  // An intent past its time expires (its sponsorship lapses and frees the date).
  async function expire(g: GivingIntent) {
    const at = dc.clock().toISOString();
    if (g.status !== 'awaiting_payment' || g.expiresAt > at) return g;
    return store.transact(async tx => {
      const cur = (await tx.get('givingIntents', g.id))!;
      if (cur.status !== 'awaiting_payment') return cur;
      if (!await tx.update('givingIntents', g.id, { version: cur.version }, { status: 'expired', version: cur.version + 1, history: [...cur.history, entry('system:giving', at, 'expired')] }, ['live', 'donorName'])) throw new Retry();
      if (g.sponsorshipId) {
        const sp = (await tx.get('sponsorships', g.sponsorshipId))!;
        if (sp.status === 'awaiting_payment' && !await tx.update('sponsorships', sp.id, { version: sp.version }, { status: 'lapsed', version: sp.version + 1, history: [...sp.history, entry('system:giving', at, 'lapsed')] }, ['live'])) throw new Retry();
      }
      await tx.append({ ...dc.publicEvent('giving.payment.expire', 'allowed', { id: g.institution, jurisdiction: g.jurisdiction }, g.id, { number: g.number }), actor: 'system:giving', actorType: 'service' });
      return { ...cur, status: 'expired' as const };
    });
  }
  const intentOf = async (temple: TempleRecord, id: unknown, action: string) => {
    const g = typeof id === 'string' && uuidPattern.test(id) ? await store.get('givingIntents', id) : null;
    if (!g || g.institution !== temple.id) return dc.publicRefuse(action, 'intent_not_found', 404, temple);
    return g;
  };
  const upiShown = (code: string, intent: string) => ({
    upi: 'Scan the QR with any UPI app and pay. Then select Refresh status. The money goes to the temple\'s own bank account.',
    qrSvg: `<img src="/public/temples/${encodeURIComponent(code)}/giving/upi-qr/${intent}" alt="UPI QR code for this payment" width="240" height="240">` });
  const amountIn = (s: Awaited<ReturnType<typeof dc.templeSettings>>['settings'], minor: number) => minor >= s.givingMinRupees * 100 && minor <= s.givingMaxRupees * 100;

  return {
    // ---- Public reads ----
    async publicInfo(code: string) {
      const temple = await dc.byCode(code);
      if (!temple || !options.giving) return null;
      const s = await dc.templeSettings(temple.id);
      const taken = (await store.find('sponsorships', { institution: temple.id, live: true }, 2000)).map(x => ({ kind: x.kind, on: x.on }));
      return { temple: { registryCode: temple.registryCode, name: temple.name }, open: s.settings.eHundi && await link().moduleActive(temple.id) && (!options.production || s.productionReady),
        funds: await link().funds(temple.id), rules: { minRupees: s.settings.givingMinRupees, maxRupees: s.settings.givingMaxRupees, pledgeMaxInstalments: s.settings.pledgeMaxInstalments, policy: s.policy.source },
        sponsorshipKinds: sponsorshipKindLabels.filter(([k]) => s.settings.sponsorshipKinds.includes(k)).map(([k, label]) => ({ kind: k, label })), taken, simulator: !!options.simulator && !options.production,
        upiPay: !options.production && !!(await options.upi?.()?.ready({ personId: PUBLIC_ACTOR, institution: temple.id }))?.available };
    },
    // ---- Public: e-hundi / designated giving ----
    async give(code: string, body: Record<string, unknown>) {
      const action = 'giving.online.give';
      const temple = await templeOf(code, action);
      const s = await precheck(temple, action);
      const fund = (await link().funds(temple.id)).find(f => f.id === body.fund);
      const amount = rupees(body.amount);
      const { donorKind, name } = donorOf(body);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const invalid = !requestKey ? 'request_key_required' : !fund ? 'invalid_fund' : amount === null || !amountIn(s.settings, amount * 100) ? 'amount_out_of_range' : donorKind === 'named' && !name ? 'donor_name_required' : null;
      if (invalid) return dc.publicRefuse(action, invalid, 400, temple);
      const [earlier] = await store.find('givingIntents', { institution: temple.id, requestKey }, 1);
      if (earlier) return { ...view(earlier), replayed: true };
      const g = await dc.publicGuarded(action, temple, undefined, async tx => {
        const g = await newIntent(tx, temple, { purpose: 'ehundi', fund: fund!.id, amountMinor: amount! * 100, donorKind, name, requestKey: requestKey!, by: PUBLIC_ACTOR, policy: s.policy });
        await tx.append(dc.publicEvent(action, 'allowed', temple, g.id, { number: g.number, fund: fund!.id, fundKind: fund!.kind, amountMinor: g.amountMinor, donorKind }));
        return g;
      });
      return { ...view(g), replayed: false };
    },
    // Development only: the local payment simulator (the intent id is the bearer).
    async pay(code: string, body: Record<string, unknown>) {
      const action = 'giving.online.pay';
      const temple = await templeOf(code, action);
      const g0 = await intentOf(temple, body.intent, action);
      if (!options.simulator || options.production) return dc.publicRefuse(action, 'simulator_not_available', 404, temple, g0.id);
      const g = await expire(g0);
      if (g.status !== 'awaiting_payment') return { ...view(g), paid: false };
      if (body.outcome === 'failed') {
        const failed = await store.transact(async tx => {
          const at = tx.now().toISOString();
          if (!await tx.update('givingIntents', g.id, { version: g.version, status: 'awaiting_payment' }, { status: 'failed', error: 'payment_failed', version: g.version + 1, history: [...g.history, entry(PUBLIC_ACTOR, at, 'failed')] }, ['live', 'donorName'])) throw new Retry();
          await tx.append({ ...dc.publicEvent(action, 'denied', temple, g.id, { number: g.number }), reason: 'payment_failed' });
          return { ...g, status: 'failed' as const, error: 'payment_failed' };
        });
        return { ...view(failed), paid: false };
      }
      await store.record(dc.publicEvent(action, 'allowed', temple, g.id, { number: g.number, outcome: 'captured', simulated: true }));
      const settled = await settle(g);
      return { ...view(settled), paid: settled.status === 'paid' };
    },
    async status(code: string, body: Record<string, unknown>) {
      const action = 'giving.online.status';
      const temple = await templeOf(code, action);
      const g0 = await intentOf(temple, body.intent, action);
      // A UPI QR still open for this request: ask the gateway first (a paid QR settles the request through onPaid).
      const upi = options.production ? undefined : options.upi?.();
      const c = upi && g0.status === 'awaiting_payment' ? await upi.forTarget(g0.id) : null;
      const g = await expire((await store.get('givingIntents', g0.id))!);
      return { ...view(g), ...(c?.status === 'open' && g.status === 'awaiting_payment' ? upiShown(code, g.id) : {}) };
    },
    // UPI: a QR on the temple's own merchant for exactly this request (the intent id is the bearer, as for the simulator).
    async upi(code: string, body: Record<string, unknown>) {
      const action = 'giving.online.upi';
      const temple = await templeOf(code, action);
      const g = await expire(await intentOf(temple, body.intent, action));
      const upi = options.production ? undefined : options.upi?.();
      if (!upi) return dc.publicRefuse(action, 'upi_not_available', 404, temple, g.id);
      if (g.status !== 'awaiting_payment') return view(g);
      try {
        await upi.startFor({ institution: g.institution, jurisdiction: g.jurisdiction, purpose: 'online-donation', target: g.id, amountMinor: g.amountMinor, expiresAt: g.expiresAt, by: PUBLIC_ACTOR,
          ...(g.synthetic ? { synthetic: true } : {}) });
      } catch (error) { return dc.publicRefuse(action, error instanceof Error && error.message === 'upi_not_set_up' ? 'upi_not_set_up' : 'upi_not_available', 409, temple, g.id); }
      await store.record(dc.publicEvent(action, 'allowed', temple, g.id, { number: g.number, amountMinor: g.amountMinor }));
      return { ...view(g), ...upiShown(code, g.id) };
    },
    // The gateway confirmed the devotee's UPI payment for a request: settle it with the gateway reference.
    async settleUpi(intentId: string, reference: string) {
      const g = await store.get('givingIntents', intentId);
      if (g && g.status === 'awaiting_payment') await settle(g, reference);
    },
    async upiAvailable(institution: string) { return !options.production && !!(await options.upi?.()?.ready({ personId: PUBLIC_ACTOR, institution }))?.available; },
    async upiImage(code: string, intentId: string) {
      const upi = options.production ? undefined : options.upi?.();
      const temple = upi && uuidPattern.test(intentId) ? await dc.byCode(code) : null;
      const g = temple ? await store.get('givingIntents', intentId) : null;
      return g && g.institution === temple!.id ? upi!.targetImage(intentId) : null;
    },

    // ---- Public: pledges ----
    async pledge(code: string, body: Record<string, unknown>) {
      const action = 'giving.pledge.create';
      const temple = await templeOf(code, action);
      const s = await precheck(temple, action);
      const fund = (await link().funds(temple.id)).find(f => f.id === body.fund);
      const total = rupees(body.total), parts = rupees(body.instalments);
      const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '') : '';
      const { donorKind, name } = donorOf(body);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const invalid = !requestKey ? 'request_key_required' : !fund ? 'invalid_fund' : !parts || parts < 2 || parts > s.settings.pledgeMaxInstalments ? 'invalid_instalments'
        : total === null || !amountIn(s.settings, total * 100) || Math.floor(total * 100 / parts) < s.settings.givingMinRupees * 100 ? 'amount_out_of_range'
        : !phonePattern.test(phone) ? 'phone_required' : donorKind === 'named' && !name ? 'donor_name_required' : null;
      if (invalid) return dc.publicRefuse(action, invalid, 400, temple);
      const print = fingerprint({ fund: fund!.id, total, parts, phone: dc.digest('giving-phone', phone), donorKind, name });
      const [earlier] = await store.find('givingPledges', { institution: temple.id, requestKey }, 1);
      if (earlier) { if (earlier.fingerprint !== print) return dc.publicRefuse(action, 'request_key_reused', 409, temple); return { pledge: earlier.id, number: earlier.number, schedule: earlier.schedule, replayed: true }; }
      const today = istDay(dc.clock());
      const totalMinor = total! * 100, part = Math.floor(totalMinor / parts!);
      const schedule = Array.from({ length: parts! }, (_, i) => ({ n: i + 1, amountMinor: i === parts! - 1 ? totalMinor - part * (parts! - 1) : part, dueOn: addDays(today, 30 * i), status: 'due' as const }));
      const p = await dc.publicGuarded(action, temple, undefined, async tx => {
        const at = tx.now().toISOString();
        const seq = await tx.nextNumber(temple.id, 'PLG');
        const p: GivingPledge = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: `${temple.registryCode}/PLG/${String(seq).padStart(6, '0')}`, requestKey: requestKey!, fingerprint: print,
          fund: fund!.id, totalMinor, donorMasked: donorKind === 'named' ? maskName(name!) : 'Anonymous', donorKind, contactDigest: dc.digest('giving-phone', phone), schedule, status: 'active',
          createdBy: PUBLIC_ACTOR, createdAt: at, version: 1, history: [entry(PUBLIC_ACTOR, at, 'pledged')], policy: s.policy, ...(temple.id.startsWith('syn-') ? { synthetic: true } : {}) };
        await tx.insert('givingPledges', p);
        await tx.append(dc.publicEvent(action, 'allowed', temple, p.id, { number: p.number, fund: fund!.id, totalMinor, instalments: parts!, donorKind }));
        return p;
      });
      return { pledge: p.id, number: p.number, schedule: p.schedule, replayed: false };
    },
    // Pay the next due part: pledge number + the same mobile number. The donor name is asked again (it is not kept on the pledge).
    async pledgePay(code: string, body: Record<string, unknown>) {
      const action = 'giving.pledge.pay';
      const temple = await templeOf(code, action);
      const s = await precheck(temple, action);
      const number = typeof body.number === 'string' ? body.number.trim().toUpperCase() : '';
      const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '') : '';
      const [p] = number ? await store.find('givingPledges', { institution: temple.id, number }, 1) : [];
      if (!p || p.contactDigest !== dc.digest('giving-phone', phone)) return dc.publicRefuse(action, 'pledge_not_found', 404, temple);
      if (p.status !== 'active') return dc.publicRefuse(action, 'pledge_not_active', 409, temple, p.id);
      const { name } = donorOf(body);
      if (p.donorKind === 'named' && !name) return dc.publicRefuse(action, 'donor_name_required', 400, temple, p.id);
      const live = (await store.find('givingIntents', { pledgeId: p.id, live: true }, 10));
      for (const x of live) await expire(x);
      const open = (await store.find('givingIntents', { pledgeId: p.id, live: true }, 10))[0];
      if (open) return { ...view(open), pledge: p.number, replayed: true };
      const next = p.schedule.find(x => x.status === 'due')!;
      const g = await dc.publicGuarded(action, temple, p.id, async tx => {
        const g = await newIntent(tx, temple, { purpose: 'pledge', fund: p.fund, amountMinor: next.amountMinor, donorKind: p.donorKind, name, digest: p.contactDigest, requestKey: 'plg-' + p.id.slice(0, 8) + '-' + next.n + '-' + randomUUID().slice(0, 8),
          by: PUBLIC_ACTOR, policy: s.policy, pledgeId: p.id, instalment: next.n });
        await tx.append(dc.publicEvent(action, 'allowed', temple, g.id, { number: g.number, pledge: p.number, instalment: next.n, amountMinor: next.amountMinor }));
        return g;
      });
      return { ...view(g), pledge: p.number, replayed: false };
    },

    // ---- Public: sponsorship ----
    async sponsor(code: string, body: Record<string, unknown>) {
      const action = 'giving.sponsorship.book';
      const temple = await templeOf(code, action);
      const s = await precheck(temple, action);
      const kind = typeof body.kind === 'string' && s.settings.sponsorshipKinds.includes(body.kind) ? body.kind : null;
      const on = typeof body.on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.on) ? body.on : null;
      const amount = rupees(body.amount);
      const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s-]/g, '') : '';
      const { donorKind, name } = donorOf(body);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const today = istDay(dc.clock());
      const funds = await link().funds(temple.id);
      const fund = kind ? (funds.find(f => f.id === sponsorshipFund[kind]) ?? funds.find(f => f.kind === 'general'))! : null;
      const invalid = !requestKey ? 'request_key_required' : !kind ? 'invalid_kind' : !on || on <= today || on > addDays(today, 366) ? 'invalid_date'
        : amount === null || !amountIn(s.settings, amount * 100) ? 'amount_out_of_range'
        : kind === 'annadana' && amount < s.settings.mealSponsorMinRupees ? 'below_meal_sponsorship_minimum' : !phonePattern.test(phone) ? 'phone_required' : donorKind === 'named' && !name ? 'donor_name_required' : null;
      if (invalid) return dc.publicRefuse(action, invalid, 400, temple);
      // Free the date of an unpaid sponsorship whose request expired.
      for (const x of await store.find('sponsorships', { institution: temple.id, kind, on, live: true }, 5)) { const g = await store.get('givingIntents', x.intentId); if (g) await expire(g); }
      const [earlier] = await store.find('sponsorships', { institution: temple.id, requestKey }, 1);
      if (earlier) { const g = (await store.get('givingIntents', earlier.intentId))!; return { ...view(g), sponsorship: earlier.number, replayed: true }; }
      const r = await dc.publicGuarded(action, temple, undefined, async tx => {
        const at = tx.now().toISOString();
        const seq = await tx.nextNumber(temple.id, 'SPN');
        const id = randomUUID();
        const g = await newIntent(tx, temple, { purpose: 'sponsorship', fund: fund!.id, amountMinor: amount! * 100, donorKind, name, digest: dc.digest('giving-phone', phone), requestKey: 'spn-' + id.replaceAll('-', '').slice(0, 32),
          by: PUBLIC_ACTOR, policy: s.policy, sponsorshipId: id });
        const sp: Sponsorship = { id, institution: temple.id, jurisdiction: temple.jurisdiction, number: `${temple.registryCode}/SPN/${String(seq).padStart(6, '0')}`, requestKey: requestKey!,
          fingerprint: fingerprint({ kind, on, amount, phone: dc.digest('giving-phone', phone) }), kind: kind!, on: on!, fund: fund!.id, amountMinor: amount! * 100, donorMasked: g.donorMasked,
          contactDigest: dc.digest('giving-phone', phone), status: 'awaiting_payment', live: true, intentId: g.id, createdBy: PUBLIC_ACTOR, createdAt: at, version: 1,
          history: [entry(PUBLIC_ACTOR, at, 'booked')], policy: s.policy, ...(temple.id.startsWith('syn-') ? { synthetic: true } : {}) };
        if (await tx.insert('sponsorships', sp) === 'duplicate') throw new Refusal('sponsorship_date_taken', 409);
        await tx.append(dc.publicEvent(action, 'allowed', temple, sp.id, { number: sp.number, kind: kind!, on: on!, amountMinor: sp.amountMinor, intent: g.number }));
        return { g, sp };
      });
      return { ...view(r.g), sponsorship: r.sp.number, replayed: false };
    },

    // ---- Staff: endowments ----
    async proposeEndowment(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'giving.endowment.propose');
      const { temple, place } = await dc.ownTemple(op, [PROPOSE]);
      await dc.require(op, [PROPOSE], place);
      const s = await dc.templeSettings(temple.id);
      const fund = (await link().funds(temple.id)).find(f => f.id === body.fund);
      const corpus = rupees(body.corpus);
      const name = text(body.donorName, 2, 80);
      const obligationText = text(body.obligation, 5, 200);
      const every = body.every === 'month' ? 'month' as const : body.every === 'year' ? 'year' as const : null;
      const day = rupees(body.day), month = rupees(body.month);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const invalid = !requestKey ? 'request_key_required' : !fund ? 'invalid_fund' : corpus === null || corpus < s.settings.endowmentMinRupees ? 'corpus_below_minimum' : !name ? 'donor_name_required'
        : !obligationText ? 'obligation_required' : !every || !day || day < 1 || day > 28 || (every === 'year' && (!month || month < 1 || month > 12)) ? 'invalid_obligation_date' : null;
      if (invalid) return dc.refuse(op, invalid, 400, place, undefined, { field: invalid });
      return dc.guarded(op, place, undefined, async tx => {
        dc.gate(s);
        const [earlier] = await tx.find('endowments', { institution: temple.id, requestKey });
        if (earlier) return { endowment: earlier, replayed: true };
        const at = tx.now().toISOString();
        const seq = await tx.nextNumber(temple.id, 'END');
        const e: Endowment = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: `${temple.registryCode}/END/${String(seq).padStart(6, '0')}`, requestKey: requestKey!,
          fingerprint: fingerprint({ fund: fund!.id, corpus, name, obligationText, every, day, month }), fund: fund!.id, corpusMinor: corpus! * 100, donorMasked: maskName(name!), donorName: name!,
          obligation: { text: obligationText!, every: every!, day: day!, ...(every === 'year' ? { month: month! } : {}) }, status: 'proposed', proposedBy: op.actor.personId, proposedAt: at,
          performances: [], version: 1, history: [entry(op.actor.personId, at, 'proposed')], policy: s.policy, ...dc.synthetic(op) };
        await tx.insert('endowments', e);
        await tx.append(dc.event(op, 'allowed', place, e.id, { number: e.number, fund: fund!.id, corpusMinor: e.corpusMinor, every: every!, obligation: redactText(obligationText!) }));
        return { endowment: e, replayed: false };
      });
    },
    async decideEndowment(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'giving.endowment.decide');
      const e = typeof body.endowment === 'string' && uuidPattern.test(body.endowment) ? await store.get('endowments', body.endowment) : null;
      const place = e ? { id: e.institution, jurisdiction: e.jurisdiction } : null;
      await dc.require(op, [ACCEPT], place, typeof body.endowment === 'string' ? body.endowment.slice(0, 40) : undefined, { initiatorPersonId: e?.proposedBy ?? 'x', amountMinor: 0 });
      if (e!.proposedBy === op.actor.personId) return dc.refuse(op, 'self_review_refused', 403, place!, e!.id);
      const decision = body.decision === 'accept' ? 'accepted' as const : body.decision === 'reject' ? 'rejected' as const : null;
      const reason = text(body.reason, 5, 250);
      if (!decision || !reason) return dc.refuse(op, 'invalid_decision', 400, place!, e!.id);
      if (e!.status !== 'proposed') return dc.refuse(op, 'endowment_already_decided', 409, place!, e!.id);
      const temple = (await options.registry.temple(e!.institution))!;
      const s = await dc.templeSettings(temple.id);
      return dc.guarded(op, place!, e!.id, async tx => {
        const at = tx.now().toISOString();
        let intent: GivingIntent | undefined;
        if (decision === 'accepted') intent = await newIntent(tx, temple, { purpose: 'endowment', fund: e!.fund, amountMinor: e!.corpusMinor, donorKind: 'named', name: e!.donorName,
          requestKey: 'end-' + e!.id.replaceAll('-', '').slice(0, 32), by: op.actor.personId, policy: s.policy, endowmentId: e!.id });
        if (intent) await tx.update('givingIntents', intent.id, { version: 1 }, { expiresAt: addDays(istDay(tx.now()), 30) + 'T18:29:59.000Z' });
        if (!await tx.update('endowments', e!.id, { version: e!.version, status: 'proposed' }, { status: decision, decidedBy: op.actor.personId, decidedAt: at, decisionReason: reason!, version: e!.version + 1,
          ...(intent ? { intentId: intent.id } : {}), history: [...e!.history, entry(op.actor.personId, at, decision)] }, decision === 'rejected' ? ['donorName'] : [])) throw new Retry();
        await tx.append(dc.event(op, 'allowed', place!, e!.id, { number: e!.number, decision, proposedBy: e!.proposedBy, reason: redactText(reason!), ...(intent ? { intent: intent.number } : {}) }));
        return { endowment: { ...e!, status: decision }, ...(intent ? { intent: intent.id, intentNumber: intent.number } : {}) };
      });
    },
    async recordPerformance(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'giving.endowment.perform');
      const e = typeof body.endowment === 'string' && uuidPattern.test(body.endowment) ? await store.get('endowments', body.endowment) : null;
      const place = e ? { id: e.institution, jurisdiction: e.jurisdiction } : null;
      await dc.require(op, [PROPOSE], place, typeof body.endowment === 'string' ? body.endowment.slice(0, 40) : undefined);
      const on = typeof body.on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.on) ? body.on : null;
      const note = text(body.note, 5, 200);
      if (!on || on > istDay(op.at) || !note) return dc.refuse(op, 'invalid_performance', 400, place!, e!.id);
      if (e!.status !== 'funded') return dc.refuse(op, 'endowment_not_funded', 409, place!, e!.id);
      if (e!.performances.some(p => p.on === on)) return dc.refuse(op, 'performance_already_recorded', 409, place!, e!.id);
      return dc.guarded(op, place!, e!.id, async tx => {
        const at = tx.now().toISOString();
        if (!await tx.update('endowments', e!.id, { version: e!.version }, { performances: [...e!.performances, { on, by: op.actor.personId, note: note!, at }], version: e!.version + 1 })) throw new Retry();
        await tx.append(dc.event(op, 'allowed', place!, e!.id, { number: e!.number, on, note: redactText(note!) }));
        return { endowment: { ...e!, performances: [...e!.performances, { on, by: op.actor.personId, note: note!, at }] } };
      });
    },
    // Staff: settle an accepted endowment's corpus through the simulator on the donor's behalf (development only).
    async payEndowment(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'giving.endowment.pay');
      const e = typeof body.endowment === 'string' && uuidPattern.test(body.endowment) ? await store.get('endowments', body.endowment) : null;
      const place = e ? { id: e.institution, jurisdiction: e.jurisdiction } : null;
      await dc.require(op, [PROPOSE, ACCEPT], place, undefined, { initiatorPersonId: 'endowment:' + (e?.id ?? ''), amountMinor: 0 });
      if (!options.simulator || options.production) return dc.refuse(op, 'simulator_not_available', 404, place!, e!.id);
      if (e!.status !== 'accepted' || !e!.intentId) return dc.refuse(op, 'endowment_not_accepted', 409, place!, e!.id);
      const g = (await store.get('givingIntents', e!.intentId))!;
      await store.record(dc.event(op, 'allowed', place!, e!.id, { number: e!.number, intent: g.number, simulated: true }));
      const settled = await settle(await expire(g));
      return { ...view(settled), endowment: e!.number };
    },
    // Staff view of the temple's online giving.
    async templeView(session: string) {
      const op = await dc.operation(session, 'giving.read');
      const { temple, place } = await dc.ownTemple(op, ['donation.receipt.issue', 'finance.reconcile', PROPOSE, ACCEPT, 'temple.operations.read'], true);
      const [intents, pledges, endowments, sponsorships] = await Promise.all([store.find('givingIntents', { institution: temple.id }, 2000), store.find('givingPledges', { institution: temple.id }, 1000),
        store.find('endowments', { institution: temple.id }, 500), store.find('sponsorships', { institution: temple.id }, 1000)]);
      const s = await dc.templeSettings(temple.id);
      await store.record(dc.event(op, 'allowed', place, undefined, { intents: intents.length, pledges: pledges.length, endowments: endowments.length }));
      const today = istDay(op.at);
      return { personId: op.actor.personId, canPropose: dc.can(op, PROPOSE, place), canAccept: dc.can(op, ACCEPT, place, { initiatorPersonId: 'endowment:view', amountMinor: 0 }), funds: options.giving ? await link().funds(temple.id) : [],
        sources: s.sources, settings: s.settings, simulator: !!options.simulator && !options.production,
        intents: intents.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200).map(({ donorName: _n, contactDigest: _c, ...g }) => g),
        pledges: pledges.map(({ contactDigest: _c, ...p }) => ({ ...p, overdue: p.status === 'active' && p.schedule.some(x => x.status === 'due' && x.dueOn < today) })),
        endowments: endowments.map(({ donorName: _n, ...e }) => e), sponsorships: sponsorships.map(({ contactDigest: _c, ...x }) => x) };
    },
    async sweep() {
      let expired = 0;
      const at = dc.clock().toISOString();
      for (const g of (await store.find('givingIntents', { live: true }, 2000)).filter(x => x.expiresAt <= at)) if ((await expire(g)).status === 'expired') expired++;
      return { expired };
    },
  };
}
export type OnlineGiving = ReturnType<typeof makeOnlineGiving>;

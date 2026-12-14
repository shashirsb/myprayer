// UPI payment set-up, one temple at a time (shared UPI layer, step 2). Each temple is its own merchant at the gateway and is paid into its own
// bank account (owner's decision, 2026-12-14: collection cannot be centralized; the gateway partner/sub-merchant model is not approved). The
// temple opens its own Razorpay account and completes KYC itself; MyPrayer never sees or stores bank details. Here the temple records only the
// keys MyPrayer needs to draw QR codes on that account and to verify its payment notifications:
//
//   Executive Officer (policy.propose) ─► enters key ID, key secret, webhook secret ─► secrets go to the secret vault, never the database;
//        the record keeps the key ID masked for display and vault references ─► "proposed"
//   another person with approval power (policy.approve, independent of the proposer) ─► approve or reject with a reason
//        approve: this set-up becomes the temple's active one; an earlier active one is "replaced"
//   either of them ─► Test connection: creates a 1-rupee single-use QR on the account and closes it at once (test mode, no money)
//   Ministry (oversight.state.read / oversight.jurisdiction.read) ─► which temples in scope are ready; never keys or secrets
//
// Development and test builds accept only Razorpay TEST keys (rzp_test_). Production refuses every write (upi_not_activated) until the UPI
// rules are decided by the department and a production secret store is configured. Every allowed and refused action is evidenced, without
// secrets.
import { randomUUID } from 'node:crypto';
import type { Db } from 'mongodb';
import type { EvidenceInput } from './evidence.ts';
import { fundCore } from './fund-core.ts';
import { grantedPermissions } from './roles.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import type { FundStore } from './funds-store.ts';
import { GatewayError } from './upi-gateway.ts';
import type { UpiGateway, UpiMerchant } from './upi-gateway.ts';
import type { UpiMerchants } from './upi-payments.ts';

export type UpiSetting = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; provider: 'razorpay'; mode: 'test';
  keyId: string; keyIdMasked: string; keySecretRef: string; webhookSecretRef: string;
  status: 'proposed' | 'active' | 'rejected' | 'replaced'; proposedBy: string; proposedAt: string;
  decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; reason: string };
  replacedAt?: string; test?: { at: string; by: string; ok: boolean; detail?: string }; version: number; synthetic?: boolean;
};
export interface UpiSettingStore {
  forTemple(institution: string): Promise<UpiSetting[]>;
  get(id: string): Promise<UpiSetting | null>;
  insert(s: UpiSetting): Promise<'saved' | 'pending_exists'>;
  update(id: string, expect: { version: number; status: UpiSetting['status'] }, set: Partial<UpiSetting>): Promise<boolean>;
}
// Where secrets live. Development keeps them in process memory; production needs the deployment's secret manager (not configured yet).
export interface SecretVault { put(ref: string, value: string): Promise<void>; get(ref: string): Promise<string | null> }
export function memoryVault(): SecretVault & { size(): number } {
  const m = new Map<string, string>();
  return { async put(r, v) { m.set(r, v); }, async get(r) { return m.get(r) ?? null; }, size: () => m.size };
}
export function memoryUpiSettings(): UpiSettingStore & { all: Map<string, UpiSetting> } {
  const all = new Map<string, UpiSetting>();
  return {
    all,
    async forTemple(i) { return [...all.values()].filter(s => s.institution === i).sort((a, b) => b.proposedAt.localeCompare(a.proposedAt)).map(s => ({ ...s })); },
    async get(id) { const s = all.get(id); return s ? { ...s } : null; },
    async insert(s) { if ([...all.values()].some(x => x.institution === s.institution && x.status === 'proposed')) return 'pending_exists'; all.set(s.id, { ...s }); return 'saved'; },
    async update(id, expect, set) {
      const s = all.get(id);
      if (!s || s.version !== expect.version || s.status !== expect.status) return false;
      all.set(id, { ...s, ...set }); return true;
    },
  };
}
export async function mongoUpiSettings(db: Db): Promise<UpiSettingStore> {
  const c = db.collection<UpiSetting>('upi_settings');
  await Promise.all([c.createIndex({ id: 1 }, { unique: true }), c.createIndex({ institution: 1 }, { unique: true, name: 'one_pending_per_temple', partialFilterExpression: { status: 'proposed' } })]);
  const hidden = { projection: { _id: 0 } };
  return {
    forTemple: i => c.find({ institution: i }, hidden).sort({ proposedAt: -1 }).toArray(),
    get: id => c.findOne({ id }, hidden),
    async insert(s) { try { await c.insertOne({ ...s }, { forceServerObjectId: true }); return 'saved'; } catch (e) { if ((e as { code?: number }).code === 11000) return 'pending_exists'; throw e; } },
    async update(id, expect, set) { return (await c.updateOne({ id, version: expect.version, status: expect.status }, { $set: set })).modifiedCount === 1; },
  };
}

type Temple = { id: string; name: string; registryCode: string; jurisdiction?: string; stateScope?: string };
const PROPOSE = 'policy.propose', APPROVE = 'policy.approve', MINISTRY = ['oversight.state.read', 'oversight.jurisdiction.read'];
export const upiSetupUrl = '/temple/upi-setup';
export const upiReadinessUrl = '/ministry/upi-readiness';
const keyIdPattern = /^rzp_test_[A-Za-z0-9]{8,32}$/, secretPattern = /^[A-Za-z0-9]{12,64}$/, webhookSecretPattern = /^[\x21-\x7e]{12,128}$/;
export const maskKeyId = (k: string) => k.slice(0, 9) + '••••' + k.slice(-4);
const text = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max ? v.trim() : null;

export function makeUpiSetup(o: { store: UpiSettingStore; vault: SecretVault; access: FundAccess; gateway: UpiGateway; record(e: EvidenceInput): Promise<void>;
  registry: { temple(id: string): Promise<Temple | null>; temples(): Promise<Temple[]> }; clock?: () => Date; production?: boolean; webhookBase: string }) {
  const stub = { record: o.record, transact: async () => { throw new Error('no transactions'); } } as unknown as FundStore;
  const core = fundCore(stub, o.access, { clock: o.clock, registry: o.registry as never });
  const { operation, event, refuse, can, require } = core;
  const clock = o.clock ?? (() => new Date());
  const webhookUrl = (code: string) => o.webhookBase.replace(/\/$/, '') + '/v1/upi/razorpay/webhook/' + code;
  const facts = (s: UpiSetting) => ({ keyId: s.keyIdMasked, status: s.status, provider: s.provider, mode: s.mode });

  async function ownTemple(op: Operation, permissions: string[]) {
    const id = op.actor.assignment?.institution;
    const temple = id ? await o.registry.temple(id) : null;
    if (!temple) return refuse(op, op.actor.assignment ? 'permission_denied' : 'assignment_required', 403);
    const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
    return { temple, place, granted: await require(op, permissions, place, temple.id, permissions.includes(APPROVE) ? core.readAs(op) : undefined) };
  }
  // The temple's active set-up as a merchant for the UPI layer (secrets read from the vault at use).
  async function merchantOf(s: UpiSetting | undefined): Promise<UpiMerchant | null> {
    if (!s) return null;
    const [keySecret, webhookSecret] = await Promise.all([o.vault.get(s.keySecretRef), o.vault.get(s.webhookSecretRef)]);
    return keySecret && webhookSecret ? { institution: s.institution, registryCode: s.registryCode, provider: s.provider, keyId: s.keyId, keySecret, webhookSecret } : null;
  }
  const active = async (institution: string) => (await o.store.forTemple(institution)).find(s => s.status === 'active');

  const merchants: UpiMerchants = {
    async forTemple(institution) { return o.production ? null : merchantOf(await active(institution)); },
    async byCode(code) {
      if (o.production) return null;
      const temple = (await o.registry.temples()).find(t => t.registryCode === code);
      return temple ? merchantOf(await active(temple.id)) : null;
    },
  };

  return {
    merchants,
    async view(session: string) {
      const op = await operation(session, 'upi.setup.read');
      const { temple, place } = await ownTemple(op, [PROPOSE, APPROVE, 'temple.operations.read', 'finance.reconcile']);
      const list = await o.store.forTemple(temple.id);
      await o.record(event(op, 'allowed', place, temple.id, { settings: list.length }));
      const me = op.actor.personId;
      const strip = (s: UpiSetting) => { const { keyId: _k, keySecretRef: _a, webhookSecretRef: _b, ...rest } = s; return rest; };
      return { temple: { id: temple.id, name: temple.name, registryCode: temple.registryCode }, me, production: !!o.production, webhookUrl: webhookUrl(temple.registryCode),
        active: list.find(s => s.status === 'active') ? strip(list.find(s => s.status === 'active')!) : null,
        pending: list.find(s => s.status === 'proposed') ? strip(list.find(s => s.status === 'proposed')!) : null,
        history: list.filter(s => s.status === 'rejected' || s.status === 'replaced').slice(0, 10).map(strip),
        can: { propose: can(op, PROPOSE, place), approve: can(op, APPROVE, place, core.readAs(op)) } };
    },
    async propose(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'upi.setup.propose');
      const { temple, place } = await ownTemple(op, [PROPOSE]);
      if (o.production) return refuse(op, 'upi_not_activated', 409, place, temple.id);
      const keyId = text(body.keyId, 1, 64), keySecret = text(body.keySecret, 1, 128), webhookSecret = text(body.webhookSecret, 1, 128);
      const invalid = !keyId ? 'key_id_required' : keyId.startsWith('rzp_live_') ? 'live_keys_not_allowed' : !keyIdPattern.test(keyId) ? 'invalid_key_id'
        : !keySecret || !secretPattern.test(keySecret) ? 'invalid_key_secret' : !webhookSecret || !webhookSecretPattern.test(webhookSecret) ? 'invalid_webhook_secret'
        : webhookSecret === keySecret ? 'webhook_secret_must_differ' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id);
      const id = randomUUID(), at = clock().toISOString();
      const s: UpiSetting = { id, institution: temple.id, ...(temple.jurisdiction ? { jurisdiction: temple.jurisdiction } : {}), registryCode: temple.registryCode, provider: 'razorpay', mode: 'test',
        keyId: keyId!, keyIdMasked: maskKeyId(keyId!), keySecretRef: `upi/${temple.id}/${id}/key-secret`, webhookSecretRef: `upi/${temple.id}/${id}/webhook-secret`,
        status: 'proposed', proposedBy: op.actor.personId, proposedAt: at, version: 1, ...(op.actor.synthetic ? { synthetic: true } : {}) };
      if ((await o.store.forTemple(temple.id)).some(x => x.status === 'proposed')) return refuse(op, 'setup_pending', 409, place, temple.id);
      await o.vault.put(s.keySecretRef, keySecret!);
      await o.vault.put(s.webhookSecretRef, webhookSecret!);
      if (await o.store.insert(s) === 'pending_exists') return refuse(op, 'setup_pending', 409, place, temple.id);
      await o.record(event(op, 'allowed', place, id, facts(s)));
      return { setting: { id, status: s.status, keyIdMasked: s.keyIdMasked } };
    },
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'upi.setup.decide');
      const s = typeof body.setting === 'string' ? await o.store.get(body.setting) : null;
      const place = s ? { id: s.institution, jurisdiction: s.jurisdiction } : null;
      await require(op, [APPROVE], place, typeof body.setting === 'string' ? body.setting.slice(0, 64) : undefined, s ? { initiatorPersonId: s.proposedBy, amountMinor: 0 } : undefined);
      if (s!.proposedBy === op.actor.personId) return refuse(op, 'self_approval_refused', 403, place!, s!.id);
      if (s!.status !== 'proposed') return refuse(op, 'setup_not_pending', 409, place!, s!.id);
      const decision = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null;
      const reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place!, s!.id);
      const at = clock().toISOString();
      if (decision === 'approved') for (const old of (await o.store.forTemple(s!.institution)).filter(x => x.status === 'active'))
        await o.store.update(old.id, { version: old.version, status: 'active' }, { status: 'replaced', replacedAt: at, version: old.version + 1 });
      const ok = await o.store.update(s!.id, { version: s!.version, status: 'proposed' }, { status: decision === 'approved' ? 'active' : 'rejected',
        decision: { by: op.actor.personId, at, outcome: decision, reason }, version: s!.version + 1 });
      if (!ok) return refuse(op, 'concurrent_change_retry', 409, place!, s!.id);
      await o.record(event(op, 'allowed', place!, s!.id, { ...facts(s!), outcome: decision }));
      return { setting: { id: s!.id, status: decision === 'approved' ? 'active' : 'rejected' } };
    },
    // Creates a 1-rupee single-use QR on the temple's own account and closes it at once (test mode; nobody pays it).
    async test(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'upi.setup.test');
      const s = typeof body.setting === 'string' ? await o.store.get(body.setting) : null;
      const place = s ? { id: s.institution, jurisdiction: s.jurisdiction } : null;
      await require(op, [PROPOSE, APPROVE], place, typeof body.setting === 'string' ? body.setting.slice(0, 64) : undefined, s ? core.readAs(op) : undefined);
      if (o.production) return refuse(op, 'upi_not_activated', 409, place!, s!.id);
      if (s!.status !== 'proposed' && s!.status !== 'active') return refuse(op, 'setup_not_current', 409, place!, s!.id);
      const m = await merchantOf(s!);
      if (!m) return refuse(op, 'secret_missing', 409, place!, s!.id);
      let ok = true, detail: string | undefined;
      try {
        const qr = await o.gateway.createQr(m, { amountMinor: 100, closeBy: new Date(clock().getTime() + 10 * 60_000), description: 'MyPrayer connection test',
          notes: { mp_order: '00000000-0000-4000-8000-000000000000', mp_kind: 'ticketing', mp_temple: s!.registryCode } });
        await o.gateway.closeQr(m, qr.qrId);
      } catch (error) {
        ok = false;
        detail = error instanceof GatewayError ? error.code + (error.status ? ' (HTTP ' + error.status + ')' : '') + (error.detail ? ': ' + error.detail.slice(0, 160) : '') : 'gateway_error';
      }
      const test = { at: clock().toISOString(), by: op.actor.personId, ok, ...(detail ? { detail } : {}) };
      await o.store.update(s!.id, { version: s!.version, status: s!.status }, { test, version: s!.version + 1 });
      await o.record({ ...event(op, ok ? 'allowed' : 'denied', place!, s!.id, { ...facts(s!), ok }), ...(ok ? {} : { reason: 'connection_test_failed' }) });
      return { test };
    },
    // Ministry: which temples in the caller's scope can take UPI. No keys, no secrets.
    async readiness(session: string) {
      const op = await operation(session, 'upi.setup.readiness');
      if (!op.actor.assignment || !MINISTRY.some(p => grantedPermissions(op.actor.assignment!).includes(p))) return refuse(op, op.actor.assignment ? 'permission_denied' : 'assignment_required', 403);
      const rows = [];
      for (const t of await o.registry.temples()) {
        // State-wide readers hold their grant on the state scope; district readers on the temple's jurisdiction.
        const inScope = (t.stateScope ? can(op, 'oversight.state.read', { id: t.stateScope }) : false) || can(op, 'oversight.jurisdiction.read', { id: t.id, jurisdiction: t.jurisdiction });
        if (!inScope) continue;
        const list = await o.store.forTemple(t.id);
        const act = list.find(s => s.status === 'active'), pend = list.find(s => s.status === 'proposed');
        const state = act ? (act.test?.ok ? 'ready' : 'approved_not_tested') : pend ? 'awaiting_approval' : 'not_set_up';
        rows.push({ temple: t.name, registryCode: t.registryCode, state, ...(act?.test ? { lastTest: { at: act.test.at, ok: act.test.ok } } : {}) });
      }
      await o.record(event(op, 'allowed', undefined, undefined, { temples: rows.length }));
      return { rows, production: !!o.production };
    },
  };
}
export type UpiSetup = ReturnType<typeof makeUpiSetup>;

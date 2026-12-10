// Devotee service SMS with consent and unsubscribe (SH-03, pre-GCP batch 2). Shared by any module that texts a devotee (first user: pilgrim
// amenity vehicle-service refunds). Rules:
// - A devotee SMS is sent only on the devotee's explicit consent, recorded at the counter with the purposes it covers. No consent, a withdrawn
//   consent or a purpose not consented to: the notice is suppressed (not queued).
// - Consent is keyed by temple and a keyed hash of the number (contactRef); the number is stored only while consent stands and is erased on withdrawal.
// - Every SMS carries a personal unsubscribe link. The token is temple|contactRef plus a MAC under the server key: it names no number, cannot be
//   forged or moved to another temple, and using it twice is harmless. Withdrawal cancels the devotee's pending notices in the same transaction,
//   and delivery (src/rituals.ts deliver) checks consent again just before sending, so nothing is sent after a withdrawal.
// - Notices go through the shared notification store (unique dedupe key: one notice per change) and its delivery adapter (lease, retries, backoff).
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { EvidenceInput } from './evidence.ts';
import { Retry } from './hospitality-core.ts';
import type { HistoryEntry, HospitalityStore, HospitalityTx, NoticeConsent, RitualNotification } from './hospitality-store.ts';
import { policyVersion } from './roles.ts';

// 'festival-updates' (pre-GCP batch 9, FV-1): published festival notices texted to devotees who consented at a temple counter.
export const noticePurposes = ['service-updates', 'festival-updates'] as const;
export type NoticePurpose = typeof noticePurposes[number];
const systemActor = 'system:devotee-notices';
class ChangedMeanwhile extends Error {}
const b64 = (s: string) => Buffer.from(s).toString('base64url');
const maskPhone = (phone: string) => phone.slice(0, 2) + '••••••' + phone.slice(-2);
export const devoteePhone = (v: unknown) => typeof v === 'string' && /^[6-9]\d{9}$/.test(v.trim()) ? v.trim() : null;

export function makeDevoteeNotices(store: HospitalityStore, serverKey: Buffer | undefined, clock: () => Date) {
  // Without a configured key (development only) a random per-process key is used: links then stop working after a restart, never the reverse.
  const key = serverKey ? createHmac('sha256', serverKey).update('myprayer-devotee-notices').digest() : randomBytes(32);
  const contactRef = (institution: string, phone: string) => createHmac('sha256', key).update('contact|' + institution + '|' + phone).digest('base64url').slice(0, 24);
  const consentKeyOf = (institution: string, phone: string) => institution + '|' + contactRef(institution, phone);
  const mac = (consentKey: string) => createHmac('sha256', key).update('unsubscribe|' + consentKey).digest('base64url').slice(0, 22);
  const unsubscribeToken = (consentKey: string) => b64(consentKey) + '.' + mac(consentKey);
  const unsubscribePath = (consentKey: string) => '/unsubscribe#' + unsubscribeToken(consentKey);
  const event = (action: string, institution: string, jurisdiction: string | undefined, record: string, detail: EvidenceInput['detail'], outcome: 'allowed' | 'denied' = 'allowed'): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome, institution, jurisdiction, record, correlation: randomUUID(), at: clock(), policyVersion, detail } as EvidenceInput);
  const hist = (by: string, at: string, action: string): HistoryEntry => ({ by, at, action } as HistoryEntry);

  // Records (or renews) the devotee's consent inside the caller's transaction. Returns the consent key the caller stores on its record.
  async function recordConsent(tx: HospitalityTx, c: { institution: string; jurisdiction?: string; phone: string; purposes: NoticePurpose[]; by: string; at: string; source: string; synthetic?: boolean }) {
    const k = consentKeyOf(c.institution, c.phone);
    const cur = await tx.get('noticeConsents', k);
    if (cur?.status === 'granted' && c.purposes.every(p => cur.purposes.includes(p))) return k;
    const purposes = [...new Set([...(cur?.status === 'granted' ? cur.purposes : []), ...c.purposes])].sort();
    if (!cur) {
      const doc: NoticeConsent = { key: k, institution: c.institution, ...(c.jurisdiction ? { jurisdiction: c.jurisdiction } : {}), contactRef: k.split('|')[1], phone: c.phone, phoneMasked: maskPhone(c.phone),
        purposes, status: 'granted', grantedAt: c.at, grantedBy: c.by, source: c.source, version: 1, history: [hist(c.by, c.at, 'consent granted')], ...(c.synthetic ? { synthetic: true } : {}) };
      if (await tx.insert('noticeConsents', doc) === 'duplicate') throw new Retry();
    } else if (!await tx.update('noticeConsents', k, { version: cur.version }, { phone: c.phone, phoneMasked: maskPhone(c.phone), purposes, status: 'granted', grantedAt: c.at, grantedBy: c.by, source: c.source,
      version: cur.version + 1, history: [...cur.history, hist(c.by, c.at, cur.status === 'withdrawn' ? 'consent granted again' : 'consent extended')] }, ['withdrawnAt', 'withdrawnVia'])) throw new Retry();
    await tx.append(event('devotee.notice.consent', c.institution, c.jurisdiction, 'consent:' + k.split('|')[1], { contact: maskPhone(c.phone), purposes: purposes.join(','), source: c.source }));
    return k;
  }

  // The same, in a transaction of its own (for a caller whose record lives in another store, such as a seva order). Idempotent.
  async function recordConsentNow(c: Parameters<typeof recordConsent>[1]) {
    for (let attempt = 0; attempt < 5; attempt++) {
      try { return await store.transact(tx => recordConsent(tx, c)); } catch (error) { if (!(error instanceof Retry) || attempt === 4) throw error; }
    }
    throw new Retry();
  }

  // Queues one SMS for a consented purpose inside the caller's transaction; suppressed (not queued) without standing consent.
  async function queue(tx: HospitalityTx, n: { consentKey: string; purpose: NoticePurpose; module: NonNullable<RitualNotification['module']>; kind: string; tag: string; title: string; body: string;
    subject?: { id: string; number: string }; maxAttempts?: number; backoffSeconds?: number; synthetic?: boolean }) {
    const c = await tx.get('noticeConsents', n.consentKey);
    if (!c || c.status !== 'granted' || !c.phone || !c.purposes.includes(n.purpose)) return 'suppressed' as const;
    const at = tx.now().toISOString();
    const doc: RitualNotification = { id: randomUUID(), dedupeKey: [n.module, n.kind, n.tag, c.contactRef, 'sms'].join(':'), institution: c.institution, ...(c.jurisdiction ? { jurisdiction: c.jurisdiction } : {}),
      recipient: c.phone, kind: n.kind, channel: 'sms', module: n.module, consentKey: c.key, ...(n.subject ? { subjectId: n.subject.id, subjectNumber: n.subject.number } : {}),
      title: n.title, body: n.body + ' To stop these messages: ' + unsubscribePath(c.key), status: 'pending', attempts: 0, nextAttemptAt: at, createdAt: at,
      maxAttempts: n.maxAttempts ?? 5, backoffSeconds: n.backoffSeconds ?? 60, ...(n.synthetic ? { synthetic: true } : {}) };
    return await tx.insert('ritualNotifications', doc) === 'saved' ? 'queued' as const : 'duplicate' as const;
  }

  // Public and anonymous: withdraws the consent the token names, erases the number and cancels the devotee's pending notices. Idempotent.
  async function unsubscribe(token: unknown) {
    const t = typeof token === 'string' && token.length < 200 ? token.trim() : '';
    const [enc, sig] = t.split('.');
    let k = '';
    try { k = enc ? Buffer.from(enc, 'base64url').toString() : ''; } catch { k = ''; }
    const want = k ? Buffer.from(mac(k)) : Buffer.alloc(0), got = Buffer.from(sig ?? '');
    if (!k || !/^[^|]{1,80}\|[A-Za-z0-9_-]{24}$/.test(k) || want.length !== got.length || !timingSafeEqual(want, got)) return { withdrawn: false as const, reason: 'invalid_link' };
    for (let attempt = 0; attempt < 5; attempt++) {
      let result;
      try { result = await store.transact(async tx => {
        const c = await tx.get('noticeConsents', k);
        if (!c) return { withdrawn: false as const, reason: 'invalid_link' };
        if (c.status === 'withdrawn') return { withdrawn: true as const, replayed: true as const, cancelled: 0 };
        const at = tx.now().toISOString();
        if (!await tx.update('noticeConsents', k, { version: c.version, status: 'granted' }, { status: 'withdrawn', withdrawnAt: at, withdrawnVia: 'unsubscribe_link', purposes: [], version: c.version + 1,
          history: [...c.history, hist('devotee', at, 'consent withdrawn (unsubscribe link)')] }, ['phone'])) return null;
        let cancelled = 0;
        // Pending notices are cancelled; every notice of this consent keeps only the masked number from now on.
        for (const n of await tx.find('ritualNotifications', { consentKey: k })) {
          if (n.status === 'pending') { if (await tx.update('ritualNotifications', n.id, { status: 'pending', attempts: n.attempts }, { status: 'failed', lastError: 'unsubscribed', recipient: c.phoneMasked }, ['leaseUntil'])) cancelled++; else throw new ChangedMeanwhile(); }
          else if (n.recipient !== c.phoneMasked && !await tx.update('ritualNotifications', n.id, { status: n.status, attempts: n.attempts }, { recipient: c.phoneMasked })) throw new ChangedMeanwhile();
        }
        await tx.append(event('devotee.notice.unsubscribe', c.institution, c.jurisdiction, 'consent:' + c.contactRef, { contact: c.phoneMasked, cancelled }));
        return { withdrawn: true as const, replayed: false as const, cancelled };
      }); } catch (error) { if (error instanceof ChangedMeanwhile) continue; throw error; }
      if (result) return result;
    }
    return { withdrawn: false as const, reason: 'concurrent_change_retry' };
  }

  return { consentKeyOf, recordConsent, recordConsentNow, queue, unsubscribe, unsubscribeToken };
}
export type DevoteeNotices = ReturnType<typeof makeDevoteeNotices>;

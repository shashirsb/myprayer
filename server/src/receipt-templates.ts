// M04-01 (pre-GCP batch 6): receipt and slip templates with version approval and digital previews (DS-6).
//
// The executive officer (policy.propose) drafts a version of the header and footer lines of one kind of printed slip (darshan and seva
// tickets, donation receipts, room slips, prasada coupons) in one of the DS-6 languages, at most DS-6 templateMaxLines lines each, printable
// ASCII only (the thermal font prints Latin capitals; Kannada artwork is pilot integration item 9). Anyone who may draft or approve sees a
// digital preview: the exact ESC/POS bytes of a synthetic slip with the template, decoded into an image (src/escpos-preview.ts), and an
// HTML rendering. A different person (policy.approve; DS-6 templateIndependentApproval) approves or rejects with a reason. The approved
// version becomes current for its kind and supersedes the earlier one; later prints of that kind carry its lines and name the version
// (ticket prints through src/printing.ts, room and coupon slips through src/hospitality-slips.ts, donation receipts through
// src/donation-print.ts). Prints already made keep what they printed.
import { createHash, randomUUID } from 'node:crypto';
import { devoteeCore } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import { templateKindLabels } from './devotee-services-policy.ts';
import type { ReceiptTemplate } from './devotee-store.ts';
import { ticketBytes } from './escpos.ts';
import type { TicketFace } from './escpos.ts';
import { escposPreviewSvg } from './escpos-preview.ts';
import { redactText } from './evidence.ts';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityStore } from './hospitality-store.ts';

const DRAFT = 'policy.propose', APPROVE = 'policy.approve';
type Kind = ReceiptTemplate['kind'];
const kindOf = (v: unknown): Kind | null => templateKindLabels.some(([k]) => k === v) ? v as Kind : null;
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const linePattern = /^[\x20-\x7e]{1,40}$/;
const linesOf = (v: unknown) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\r?\n/) : []).map(x => typeof x === 'string' ? x.trim() : '').filter(Boolean);

// A synthetic slip of each kind, for previews (never a real booking or donor).
export function sampleFace(kind: Kind, temple: { name: string; registryCode: string }): TicketFace {
  const base = { templeName: temple.name, registryCode: temple.registryCode, date: '2026-12-31', start: '06:00', end: '07:00', index: 1, of: 1, copy: 1, issuedAt: '2026-12-31T00:30:00.000Z' };
  if (kind === 'ticket') return { ...base, offeringName: 'SAMPLE DARSHAN', kind: 'darshan', number: temple.registryCode + '/TKT-SAMPLE/000001', qr: 'SAMPLE-PREVIEW-NOT-VALID', amountMinor: 3000 };
  if (kind === 'donation') return { ...base, offeringName: 'GENERAL FUND', kind: 'donation', label: 'DONATION RECEIPT', detail: 'SAMPLE DONOR', number: temple.registryCode + '/DON-SAMPLE/000001', qr: 'SAMPLE-PREVIEW-NOT-VALID', amountMinor: 50100, footer: 'THANK YOU' };
  if (kind === 'room') return { ...base, offeringName: 'SAMPLE ROOM TYPE', kind: 'accommodation', label: 'ROOM SLIP', detail: '1 ROOM(S) 1 NIGHT(S)', number: temple.registryCode + '/RB-SAMPLE/000001', qr: 'SAMPLE-PREVIEW-NOT-VALID', amountMinor: 50000, start: '12:00', end: '11:00', footer: 'CHECK-OUT 2027-01-01 11:00 IST' };
  return { ...base, offeringName: 'SAMPLE PRASADA', kind: 'prasada', label: 'PRASADA COUPON', detail: 'QTY 2 PLATES', number: temple.registryCode + '/CPN-SAMPLE/000001', qr: 'SAMPLE-PREVIEW-NOT-VALID', amountMinor: 4000, footer: 'VALID ONLY ON 2026-12-31' };
}

export function makeReceiptTemplates(store: HospitalityStore, access: FundAccess, options: DevoteeOptions) {
  const dc = devoteeCore(store, access, options);
  type Op = Awaited<ReturnType<typeof dc.operation>>;
  const approverExtra = (initiator: string) => ({ initiatorPersonId: initiator, amountMinor: 0 });
  async function load(op: Op, body: Record<string, unknown>, permissions: string[]) {
    const t = typeof body.template === 'string' && uuidPattern.test(body.template) ? await store.get('receiptTemplates', body.template) : null;
    const place = t ? { id: t.institution, jurisdiction: t.jurisdiction } : null;
    await dc.require(op, permissions, place, typeof body.template === 'string' ? body.template.slice(0, 40) : undefined, approverExtra('template:' + (t?.id ?? '')));
    return { t: t!, place: place! };
  }
  // Preview bytes and image of a template version (or of the built-in wording when none).
  function render(kind: Kind, temple: { name: string; registryCode: string }, t?: Pick<ReceiptTemplate, 'header' | 'footer' | 'label'>) {
    const face = { ...sampleFace(kind, temple), ...(t ? { headerLines: t.header, footerLines: t.footer, template: t.label } : {}) };
    const bytes = ticketBytes([face]);
    return { face, bytes, sha256: createHash('sha256').update(bytes).digest('hex'), svg: escposPreviewSvg(bytes, `Preview of the ${kind} slip`) };
  }

  return {
    async draft(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'receipt.template.draft');
      const { temple, place } = await dc.ownTemple(op, [DRAFT]);
      await dc.require(op, [DRAFT], place);
      const s = await dc.templeSettings(temple.id);
      const kind = kindOf(body.kind);
      const language = typeof body.language === 'string' && s.settings.templateLanguages.includes(body.language) ? body.language : null;
      const header = linesOf(body.header), footer = linesOf(body.footer);
      const reason = text(body.reason, 5, 250);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const invalid = !requestKey ? 'request_key_required' : !kind ? 'invalid_kind' : !language ? 'language_not_offered' : !reason ? 'reason_required'
        : !header.length && !footer.length ? 'template_empty' : header.length > s.settings.templateMaxLines || footer.length > s.settings.templateMaxLines ? 'too_many_lines'
        : [...header, ...footer].some(l => !linePattern.test(l)) ? 'invalid_line' : null;
      if (invalid) return dc.refuse(op, invalid, 400, place, undefined, { field: invalid });
      return dc.guarded(op, place, undefined, async tx => {
        dc.gate(s);
        const [earlier] = await tx.find('receiptTemplates', { institution: temple.id, requestKey });
        if (earlier) return { template: earlier, replayed: true };
        const all = await tx.find('receiptTemplates', { institution: temple.id, kind });
        const version = all.reduce((m, x) => Math.max(m, x.version), 0) + 1;
        const at = tx.now().toISOString();
        const t: ReceiptTemplate = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, registryCode: temple.registryCode, kind: kind!, version,
          label: `${temple.registryCode}/TPL/${kind}/v${version}`, requestKey: requestKey!, language: language!, header, footer, reason: reason!, status: 'submitted', open: true,
          draftedBy: op.actor.personId, draftedAt: at, rev: 1, history: [entry(op.actor.personId, at, 'submitted')], policy: s.policy, ...dc.synthetic(op) };
        if (await tx.insert('receiptTemplates', t) === 'duplicate') throw new Refusal('template_already_open', 409);
        await tx.append(dc.event(op, 'allowed', place, t.id, { label: t.label, kind: kind!, language: language!, lines: header.length + footer.length, reason: redactText(reason!) }));
        return { template: t, replayed: false };
      });
    },
    async decide(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'receipt.template.decide');
      const { t, place } = await load(op, body, [APPROVE]);
      const s = await dc.templeSettings(t.institution);
      if (s.settings.templateIndependentApproval && t.draftedBy === op.actor.personId) return dc.refuse(op, 'self_review_refused', 403, place, t.id);
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null;
      const reason = text(body.reason, 5, 250);
      if (!outcome || !reason) return dc.refuse(op, 'invalid_decision', 400, place, t.id);
      if (t.status !== 'submitted') return dc.refuse(op, 'template_already_decided', 409, place, t.id, { status: t.status });
      // An approval is decided only on a version the approver has previewed (the preview is evidenced).
      if (outcome === 'approved' && !(t.previewedBy ?? []).includes(op.actor.personId)) return dc.refuse(op, 'preview_required', 409, place, t.id);
      return dc.guarded(op, place, t.id, async tx => {
        const at = tx.now().toISOString();
        const decision = { outcome, by: op.actor.personId, at, reason: reason! };
        if (outcome === 'approved') {
          const [cur] = await tx.find('receiptTemplates', { institution: t.institution, kind: t.kind, current: true });
          if (cur && !await tx.update('receiptTemplates', cur.id, { rev: cur.rev }, { status: 'superseded', rev: cur.rev + 1, history: [...cur.history, entry(op.actor.personId, at, 'superseded', { by: t.label })] }, ['current'])) throw new Retry();
        }
        if (!await tx.update('receiptTemplates', t.id, { rev: t.rev, status: 'submitted' }, { status: outcome, decision, ...(outcome === 'approved' ? { current: true as const } : {}), rev: t.rev + 1,
          history: [...t.history, entry(op.actor.personId, at, outcome)] }, ['open'])) throw new Retry();
        await tx.append(dc.event(op, 'allowed', place, t.id, { label: t.label, outcome, draftedBy: t.draftedBy, reason: redactText(reason!) }));
        return { template: { ...t, status: outcome, decision } };
      });
    },
    async withdraw(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'receipt.template.withdraw');
      const { t, place } = await load(op, body, [DRAFT]);
      if (t.status !== 'submitted') return dc.refuse(op, 'template_already_decided', 409, place, t.id);
      return dc.guarded(op, place, t.id, async tx => {
        const at = tx.now().toISOString();
        if (!await tx.update('receiptTemplates', t.id, { rev: t.rev, status: 'submitted' }, { status: 'withdrawn', rev: t.rev + 1, history: [...t.history, entry(op.actor.personId, at, 'withdrawn')] }, ['open'])) throw new Retry();
        await tx.append(dc.event(op, 'allowed', place, t.id, { label: t.label }));
        return { template: { ...t, status: 'withdrawn' as const } };
      });
    },
    // Digital preview of one version (evidenced; an approver must preview before approving).
    async preview(session: string, id: string) {
      const op = await dc.operation(session, 'receipt.template.preview');
      const { t, place } = await load(op, { template: id }, [DRAFT, APPROVE]);
      const temple = (await options.registry.temple(t.institution))!;
      const r = render(t.kind, temple, t);
      const builtIn = render(t.kind, temple);
      if (!(t.previewedBy ?? []).includes(op.actor.personId)) {
        await store.transact(async tx => {
          const cur = (await tx.get('receiptTemplates', t.id))!;
          await tx.update('receiptTemplates', t.id, { rev: cur.rev }, { previewedBy: [...(cur.previewedBy ?? []), op.actor.personId], rev: cur.rev + 1 });
        });
      }
      await store.record(dc.event(op, 'allowed', place, t.id, { label: t.label, bytes: r.bytes.length, sha256: r.sha256.slice(0, 32) }));
      return { template: t, svg: r.svg, bytes: r.bytes.length, sha256: r.sha256, builtInSvg: builtIn.svg, face: r.face };
    },
    async templeView(session: string) {
      const op = await dc.operation(session, 'receipt.template.read');
      const { temple, place } = await dc.ownTemple(op, [DRAFT, APPROVE], true);
      const list = (await store.find('receiptTemplates', { institution: temple.id }, 500)).sort((a, b) => a.kind.localeCompare(b.kind) || b.version - a.version);
      const s = await dc.templeSettings(temple.id);
      await store.record(dc.event(op, 'allowed', place, undefined, { versions: list.length }));
      return { personId: op.actor.personId, canDraft: dc.can(op, DRAFT, place), canApprove: dc.can(op, APPROVE, place, approverExtra('template:view')), templates: list, settings: s.settings, sources: s.sources };
    },
    // The current approved version of a kind at a temple (for printing), or null for the built-in wording.
    async active(institution: string, kind: Kind) {
      const [t] = await store.find('receiptTemplates', { institution, kind, current: true }, 1);
      return t ? { header: t.header, footer: t.footer, label: t.label } : null;
    },
  };
}
export type ReceiptTemplates = ReturnType<typeof makeReceiptTemplates>;

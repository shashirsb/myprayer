// M05-03 (pre-GCP batch 6): donation receipts printed at a counter printer through the same printer adapters as tickets and slips: the
// local test printer (development: keeps what it printed, can be scripted to jam, go offline or lose its response) or an enrolled ESC/POS
// print agent. The slip is the 80 mm ESC/POS layout of src/escpos.ts with no QR (a donation receipt admits nobody), the donor shown masked,
// and the temple's approved donation template (M04-01) when there is one. The exact bytes are hashed on the print record and can be
// previewed (src/escpos-preview.ts), so the local stand-in shows what paper would carry.
// Rules: a donation counter worker (donation.receipt.issue) at their own counter, on that counter's active printer. Copy 1 is the original;
// any later copy is a duplicate with a reason and a DUPLICATE banner. A failure before paper (jam, offline) may be retried as the same
// copy; an unknown outcome (no response) is never retried automatically: the next print is a duplicate. Voided receipts are not printed.
import { createHash, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { DeviceStore } from './devices.ts';
import { devoteeCore } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import type { DonationPrint } from './devotee-store.ts';
import { ticketBytes } from './escpos.ts';
import type { TicketFace } from './escpos.ts';
import { escposPreviewSvg } from './escpos-preview.ts';
import { redactText } from './evidence.ts';
import type { FundStore, DonationReceipt } from './funds-store.ts';
import { Refusal, Retry, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityStore } from './hospitality-store.ts';
import type { PrinterAdapter } from './printer-adapter.ts';
import type { FundAccess } from './fund-core.ts';

export type DonationPrintOptions = DevoteeOptions & { funds?: Pick<FundStore, 'get'>; devices?: DeviceStore; adapter?: PrinterAdapter;
  printVerification?: (session: string, station: string) => Promise<unknown>;
  templates?: { active(institution: string, kind: 'donation'): Promise<{ header: string[]; footer: string[]; label: string } | null> } };
const devicePattern = /^[A-Za-z0-9_-]{1,64}$/;
const ISSUE = 'donation.receipt.issue';

export function donationFace(r: DonationReceipt, copy: number): TicketFace {
  const [y, m, d] = r.businessDay.split('-');
  return { templeName: r.templeName, registryCode: r.registryCode, offeringName: r.fund.name, kind: 'donation', label: 'DONATION RECEIPT', detail: (r.donorKind === 'named' ? r.donorDisplay.replace(/•/g, '.') : 'ANONYMOUS') + '  ' + r.mode.toUpperCase(),
    date: `${y}-${m}-${d}`, start: r.issuedAt.slice(11, 16), end: r.issuedAt.slice(11, 16), number: r.number, index: 1, of: 1, copy, qr: 'none', noQr: true, amountMinor: r.amountMinor, issuedAt: r.issuedAt,
    footer: 'NO ADMISSION. THANK YOU' };
}

export function makeDonationPrints(store: HospitalityStore, access: FundAccess, options: DonationPrintOptions) {
  const dc = devoteeCore(store, access, options);
  type Op = Awaited<ReturnType<typeof dc.operation>>;
  const funds = () => { if (!options.funds) throw new AccessError(404, 'not_found'); return options.funds; };

  async function receiptOf(op: Op, id: unknown) {
    const r = typeof id === 'string' && uuidPattern.test(id) ? await funds().get('donations', id) : null;
    const place = r ? { id: r.institution, jurisdiction: r.jurisdiction } : null;
    await dc.require(op, [ISSUE], place, typeof id === 'string' ? id.slice(0, 40) : undefined);
    return { receipt: r!, place: place! };
  }
  async function counterAndPrinter(session: string, op: Op, place: { id: string; jurisdiction?: string }, body: Record<string, unknown>, record: string) {
    if (!options.devices || !options.adapter) return dc.refuse(op, 'printer_unavailable', 503, place, record);
    const station = op.actor.assignment?.station;
    const named = typeof body.counter === 'string' && devicePattern.test(body.counter) ? body.counter : '';
    if (station && named && named !== station) return dc.refuse(op, 'counter_mismatch', 403, place, record, { counter: station, requested: named });
    const counterId = station ?? named;
    const counter = counterId ? await options.devices.counter(place.id, counterId) : null;
    if (!counter || counter.status !== 'active') return dc.refuse(op, 'counter_not_assigned', 403, place, record);
    const printerId = typeof body.printer === 'string' && devicePattern.test(body.printer) ? body.printer : '';
    const printer = printerId ? await options.devices.printer(place.id, printerId) : null;
    if (!printer || printer.counterId !== counter.id || printer.status !== 'active') return dc.refuse(op, 'printer_not_assigned', 403, place, record, { counter: counter.id });
    if (station && options.printVerification) {
      try { await options.printVerification(session, station); } catch (error) {
        if (error instanceof AccessError) return dc.refuse(op, error.message, error.status, place, record);
        throw error;
      }
    }
    return { counter, printer };
  }

  return {
    async print(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'funds.donation.print');
      const { receipt, place } = await receiptOf(op, body.receipt);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      if (!requestKey) return dc.refuse(op, 'request_key_required', 400, place, receipt.id);
      if (receipt.status !== 'issued') return dc.refuse(op, 'receipt_voided', 409, place, receipt.id);
      const [earlier] = await store.find('donationPrints', { institution: receipt.institution, requestKey }, 1);
      if (earlier && earlier.status !== 'failed_no_paper') return { print: earlier, replayed: true };
      const { counter, printer } = await counterAndPrinter(session, op, place, body, receipt.id);
      const reason = text(body.reason, 5, 200);
      // Claim the copy (or the retry of a copy that failed before paper) in a transaction.
      const job = await dc.guarded(op, place, receipt.id, async tx => {
        const at = tx.now().toISOString();
        if (earlier) {
          const cur = (await tx.get('donationPrints', earlier.id))!;
          if (cur.status !== 'failed_no_paper') throw new Refusal('print_in_progress', 409);
          const n = cur.attempts.length + 1;
          if (!await tx.update('donationPrints', cur.id, { version: cur.version, status: 'failed_no_paper' }, { status: 'sending', attempts: [...cur.attempts, { n, outcome: 'sent', at }], updatedAt: at, version: cur.version + 1 })) throw new Retry();
          await tx.append(dc.event(op, 'allowed', place, cur.id, { receiptNumber: receipt.number, copy: cur.copy, attempt: n, retry: true }));
          return { ...cur, status: 'sending' as const, attempts: [...cur.attempts, { n, outcome: 'sent', at }], version: cur.version + 1 };
        }
        const prior = await tx.find('donationPrints', { receiptId: receipt.id });
        const copy = prior.length + 1;
        if (copy > 1 && !reason) throw new Refusal('duplicate_reason_required', 400);
        if (prior.some(p => p.status === 'sending')) throw new Refusal('print_in_progress', 409);
        const p: DonationPrint = { id: randomUUID(), institution: receipt.institution, jurisdiction: receipt.jurisdiction, receiptId: receipt.id, receiptNumber: receipt.number, copy, requestKey: requestKey!,
          ...(copy > 1 ? { reason: reason! } : {}), counterId: counter.id, printerId: printer.id, status: 'sending', attempts: [{ n: 1, outcome: 'sent', at }], createdBy: op.actor.personId, createdAt: at, updatedAt: at,
          version: 1, ...dc.synthetic(op) };
        if (await tx.insert('donationPrints', p) === 'duplicate') throw new Retry();
        await tx.append(dc.event(op, 'allowed', place, p.id, { receiptNumber: receipt.number, copy, counter: counter.id, printer: printer.id, ...(reason && copy > 1 ? { reason: redactText(reason) } : {}) }));
        return p;
      });
      // Send outside the transaction; record the outcome.
      const template = await options.templates?.active(receipt.institution, 'donation').catch(() => null) ?? null;
      const face = { ...donationFace(receipt, job.copy), ...(template ? { headerLines: template.header, footerLines: template.footer, template: template.label } : {}) };
      const bytes = ticketBytes([face], { dots: printer.dots ?? 576 });
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const n = job.attempts.length;
      let result: Awaited<ReturnType<PrinterAdapter['send']>>;
      try {
        result = await options.adapter!.send({ jobId: job.id, attempt: n, printerId: printer.id, institution: job.institution, numbers: [receipt.number], copies: [job.copy], adapter: printer.adapter,
          ...(printer.dots ? { dots: printer.dots } : {}), tickets: [face],
          document: `<!doctype html><title>${receipt.number}</title><pre data-donation-slip>${[face.templeName, face.registryCode, ...(face.headerLines ?? []), face.label, face.offeringName, face.detail, 'RS ' + (receipt.amountMinor / 100).toFixed(2), receipt.number, face.footer, ...(face.footerLines ?? [])].join('\n').replace(/[<&]/g, '')}</pre>` });
      } catch { result = { outcome: 'unknown', error: 'adapter_error' }; }
      const status: DonationPrint['status'] = result.outcome === 'printed' ? 'printed' : result.outcome === 'failed' ? 'failed_no_paper' : 'uncertain';
      const error = result.outcome === 'printed' ? undefined : result.error;
      const done = await store.transact(async tx => {
        const cur = (await tx.get('donationPrints', job.id))!;
        const at = tx.now().toISOString();
        const attempts = cur.attempts.map(a => a.n === n ? { ...a, outcome: status, at, ...(error ? { error } : {}) } : a);
        if (!await tx.update('donationPrints', job.id, { version: cur.version, status: 'sending' }, { status, attempts, bytes: bytes.length, sha256, ...(template ? { layoutVersion: template.label } : {}), updatedAt: at, version: cur.version + 1 })) throw new Error('donation_print_state');
        await tx.append({ ...dc.event(op, status === 'printed' ? 'allowed' : 'denied', place, job.id, { receiptNumber: receipt.number, copy: job.copy, attempt: n, printer: printer.id, status, bytes: bytes.length,
          ...(template ? { layoutVersion: template.label } : {}) }), action: 'funds.donation.print.dispatch', ...(error ? { reason: status === 'uncertain' ? 'printer_outcome_unknown' : 'printer_failed_before_paper' } : {}) });
        return { ...cur, status, attempts, bytes: bytes.length, sha256, ...(template ? { layoutVersion: template.label } : {}) } as DonationPrint;
      });
      return { print: done, replayed: false };
    },
    // Prints of one receipt, with a preview of what copy 1 carries now (staff of the receipt's temple).
    async view(session: string, receiptId: string) {
      const op = await dc.operation(session, 'funds.donation.print.read');
      const { receipt, place } = await receiptOf(op, receiptId);
      const prints = (await store.find('donationPrints', { receiptId: receipt.id }, 100)).sort((a, b) => a.copy - b.copy);
      const template = await options.templates?.active(receipt.institution, 'donation').catch(() => null) ?? null;
      const face = { ...donationFace(receipt, prints.length + 1), ...(template ? { headerLines: template.header, footerLines: template.footer, template: template.label } : {}) };
      const bytes = ticketBytes([face]);
      await store.record(dc.event(op, 'allowed', place, receipt.id, { receiptNumber: receipt.number, prints: prints.length }));
      return { receipt: { id: receipt.id, number: receipt.number, fund: receipt.fund.name, amountMinor: receipt.amountMinor, donor: receipt.donorDisplay, status: receipt.status, issuedAt: receipt.issuedAt },
        prints, next: { copy: prints.length + 1, svg: escposPreviewSvg(bytes, 'Preview of receipt ' + receipt.number), bytes: bytes.length } };
    },
  };
}
export type DonationPrints = ReturnType<typeof makeDonationPrints>;

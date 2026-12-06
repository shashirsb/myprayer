// Printer adapters. The local test printer never reaches a device; ESC/POS printers are reached through an enrolled print agent
// (src/print-agent.ts), selected per printer by `routingAdapter`. The local test printer: It keeps what it "printed" in memory (and
// optionally a spool directory) and can be told to fail, so recovery paths are testable with synthetic data.
//
// Outcomes: 'printed' (paper produced); 'failed' with paperProduced false (safe to retry the same job: no paper exists);
// 'unknown' (the printer may or may not have produced paper: never retried automatically; a replacement needs a reprint).
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { TicketFace } from './escpos.ts';
export type PrintRequest = { jobId: string; attempt: number; printerId: string; institution: string; document: string; numbers: string[]; copies: number[];
  // The printer's adapter and head width, and each ticket's printed face (ESC/POS printers render from these, not from `document`).
  adapter?: 'local-test' | 'escpos-agent'; dots?: number; tickets?: TicketFace[] };
export type PrintResult = { outcome: 'printed' } | { outcome: 'failed'; paperProduced: false; error: string } | { outcome: 'unknown'; error: string };
export interface PrinterAdapter { send(request: PrintRequest): Promise<PrintResult> }

export type ScriptedOutcome = 'printed' | 'jam_before_paper' | 'offline' | 'no_response';
export function localTestPrinter(options: { spool?: string } = {}) {
  const output = new Map<string, PrintRequest & { at: string }>();   // key: jobId#attempt
  const next = new Map<string, ScriptedOutcome[]>();
  const adapter: PrinterAdapter & {
    output: typeof output; script(printerId: string, outcome: ScriptedOutcome): void; latest(jobId: string): (PrintRequest & { at: string }) | undefined;
  } = {
    output,
    script(printerId, outcome) { next.set(printerId, [...(next.get(printerId) ?? []), outcome]); },
    latest(jobId) { return [...output.values()].filter(o => o.jobId === jobId).sort((a, b) => b.attempt - a.attempt)[0]; },
    async send(request) {
      const queue = next.get(request.printerId) ?? [];
      const outcome = queue.shift() ?? 'printed';
      next.set(request.printerId, queue);
      if (outcome === 'jam_before_paper') return { outcome: 'failed', paperProduced: false, error: 'paper_jam_before_feed' };
      if (outcome === 'offline') return { outcome: 'failed', paperProduced: false, error: 'printer_offline' };
      if (outcome === 'no_response') return { outcome: 'unknown', error: 'no_response_after_send' };
      output.set(request.jobId + '#' + request.attempt, { ...request, at: new Date().toISOString() });
      if (options.spool) {
        await mkdir(options.spool, { recursive: true });
        await writeFile(join(options.spool, `${request.jobId}-${request.attempt}.html`), request.document);
      }
      return { outcome: 'printed' };
    },
  };
  return adapter;
}

// One adapter per printer kind: the request names the printer's adapter. An adapter that is not configured fails before any paper.
export function routingAdapter(adapters: Partial<Record<'local-test' | 'escpos-agent', PrinterAdapter>>): PrinterAdapter {
  return {
    async send(request) {
      const adapter = adapters[request.adapter ?? 'local-test'];
      return adapter ? adapter.send(request) : { outcome: 'failed', paperProduced: false, error: 'adapter_not_configured' };
    },
  };
}

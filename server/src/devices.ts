// Counters and printers of a temple. A cashier's assignment names its counter (`station`); a printer is assigned to one counter of the
// same temple. Printing is allowed only on an active printer assigned to the cashier's own active counter (docs/modules/printing.md).
type Admin = { version?: number; registeredBy?: string; updatedAt?: string; disabledReason?: string };
// CR-1 (Shashi 2026-12-19): a removed counter stays stored as disabled, so printing and selling keep refusing it, and its ID can never be
// registered again; it leaves every list. Receipts and history keep its name.
type Removal = { removedAt?: string; removedBy?: string; removedReason?: string };
export type Counter = Admin & Removal & { offeringIds?: string[] | null; institution: string; id: string; name: string; status: 'active' | 'disabled' };
// counterId is absent for a printer registered but not yet assigned to a counter.
// Adapters: 'local-test' (in-process test printer, never a device) and 'escpos-agent' (an enrolled print agent leases ESC/POS jobs and
// writes them to an 80 mm thermal printer over RAW TCP; src/print-agent.ts). `dots`: the head width of an ESC/POS printer (512 or 576).
export type Printer = Admin & Removal & { institution: string; id: string; counterId?: string; name: string; status: 'active' | 'disabled'; adapter: 'local-test' | 'escpos-agent'; dots?: number };
export interface DeviceStore {
  counter(institution: string, id: string): Promise<Counter | null>;
  printer(institution: string, id: string): Promise<Printer | null>;
  printersFor(institution: string, counterId: string): Promise<Printer[]>;
}

// Missing lists preserve all tickets for existing stations. An empty selection deliberately pauses sales.
export function sellsAt(counter: Counter | null, itemId: string) {
  return counter?.status !== 'disabled' && (counter?.offeringIds == null || counter.offeringIds.includes(itemId));
}

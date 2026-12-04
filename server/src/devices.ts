// Counters and printers of a temple. A cashier's assignment names its counter (`station`); a printer is assigned to one counter of the
// same temple. Printing is allowed only on an active printer assigned to the cashier's own active counter (docs/modules/printing.md).
type Admin = { version?: number; registeredBy?: string; updatedAt?: string; disabledReason?: string };
export type Counter = Admin & { institution: string; id: string; name: string; status: 'active' | 'disabled' };
// counterId is absent for a printer registered but not yet assigned to a counter.
export type Printer = Admin & { institution: string; id: string; counterId?: string; name: string; status: 'active' | 'disabled'; adapter: 'local-test' };
export interface DeviceStore {
  counter(institution: string, id: string): Promise<Counter | null>;
  printer(institution: string, id: string): Promise<Printer | null>;
  printersFor(institution: string, counterId: string): Promise<Printer[]>;
}

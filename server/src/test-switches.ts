// Shortcuts for automated tests only. They are armed by a function call that only test code makes (test/demo-harness.ts), never by an environment
// variable or a setting, so no running server (production, staging or the Red Team stack) can switch them on. Unarmed, everything is the real rule.
let onlineOpen = false;
let extraAreas: readonly string[] = [];
let fundGate = false;
let stayGate = false;
/** Test code only. `onlineOpen` treats the temple switch and every offering as approved for online; `areas` lists public areas that skip the item-tick closure. */
/** `fundGate` keeps the per-fund online approval real (src/fund-online.ts) even while `onlineOpen` is armed. */
export function armTestSwitches(options: { onlineOpen?: boolean; areas?: readonly string[]; fundGate?: boolean; stayGate?: boolean }) { onlineOpen = !!options.onlineOpen; extraAreas = options.areas ?? []; fundGate = !!options.fundGate; stayGate = !!options.stayGate; }
/** `stayGate` keeps the per-room-kind online approval real (src/stay-governance.ts) even while `onlineOpen` is armed. */
export const testStayGate = () => stayGate;
export const testFundGate = () => fundGate;
export const testOnlineOpen = () => onlineOpen;
export const testOnlineAreas = () => extraAreas;

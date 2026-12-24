// Shared helpers for the Red Team Phase 5 (Accommodation) browser journeys. Same helpers as Phase 3, evidence in red-team/phase5/.
import { mkdirSync } from 'node:fs';
export * from '../phase3/lib3.mjs';
import { shot as shot3 } from '../phase3/lib3.mjs';
export const OUT5 = process.env.OUT ?? new URL('../../../../red-team/phase5/shots/', import.meta.url).pathname; mkdirSync(OUT5, { recursive: true });
export const shot = (p, n) => p.screenshot({ path: OUT5 + n + '.png' });
export const istDay = d => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);

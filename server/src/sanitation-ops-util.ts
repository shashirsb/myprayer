// Small helpers shared by the sanitation operations services (contracts and payments, consumables, sensors; module 12, SN-13 … SN-16).
import { createHash } from 'node:crypto';

export const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
export const codePattern = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
export const upperCode = (v: unknown) => typeof v === 'string' && codePattern.test(v.trim().toUpperCase()) ? v.trim().toUpperCase() : null;
export const intIn = (v: unknown, min: number, max: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d{1,9}$/.test(v.trim()) ? Number(v.trim()) : NaN;
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
};
export const list = (v: unknown) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : []).map(x => String(x).trim()).filter(Boolean);
// Paise as rupees for display ("12,345.67"), without floating point.
export const rupees = (minor: number) => `${minor < 0 ? '-' : ''}${Math.trunc(Math.abs(minor) / 100).toLocaleString('en-IN')}.${String(Math.abs(minor) % 100).padStart(2, '0')}`;

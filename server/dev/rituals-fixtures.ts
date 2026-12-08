// Synthetic calendar source fixtures for the calendar and ritual fulfilment module (module 11), local tests and the local demo only.
//
// NOT ASTRONOMICAL. The tithi sequence below is a plain 30-day cycle anchored on a fixed date so that tests are repeatable; it is not a
// panchanga computation and must never be offered as one. Real editions come from an approved publisher and are entered by the Ministry
// (registry operator) and decided by a different registry approver (rule CR-11); this file only stands in for such an edition locally.
import { addDays } from '../src/hospitality-core.ts';

export const syntheticPanchangaLabel = 'Synthetic panchanga fixture (not astronomical, local tests only)';
const shukla = ['prathama', 'dwitiya', 'tritiya', 'chaturthi', 'panchami', 'shashthi', 'saptami', 'ashtami', 'navami', 'dashami', 'ekadashi', 'dwadashi', 'trayodashi', 'chaturdashi', 'purnima'];
const krishna = [...shukla.slice(0, 14), 'amavasya'];
const anchor = Date.parse('2026-01-01T00:00:00Z');

// One entry per day from `from` for `days` days: tithi and paksha from the 30-day synthetic cycle; festivals on the cycle's purnima
// ("Purnima utsava (synthetic)") and krishna chaturdashi ("Masa Shivaratri (synthetic)").
export function syntheticPanchanga(from: string, days: number) {
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(from, i);
    const n = (((Math.round((Date.parse(day + 'T00:00:00Z') - anchor) / 86_400_000)) % 30) + 30) % 30;
    const paksha = n < 15 ? 'shukla' : 'krishna';
    const tithi = n < 15 ? shukla[n] : krishna[n - 15];
    const festival = n === 14 ? 'Purnima utsava (synthetic)' : n === 28 ? 'Masa Shivaratri (synthetic)' : undefined;
    return { day, tithi, paksha, ...(festival ? { festival } : {}) };
  });
}
// A temple utsava calendar: a three-day Brahmotsava (synthetic) starting `offset` days after `from`, and a Rathotsava (synthetic) on its last day.
export function syntheticUtsava(from: string, offset = 5) {
  const start = addDays(from, offset);
  return [0, 1, 2].map(i => ({ day: addDays(start, i), festival: 'Brahmotsava (synthetic)' })).concat([{ day: addDays(start, 2), festival: 'Rathotsava (synthetic)' }]);
}
// The proposal bodies (sources are proposed with validity covering the entries).
export function panchangaProposal(from: string, days: number, requestKey: string) {
  return { requestKey, title: syntheticPanchangaLabel, publisher: 'Synthetic fixture publisher (not a real publisher)', edition: 'SYN-' + from.slice(0, 4) + '-1',
    validFrom: from, validTo: addDays(from, days - 1), entries: syntheticPanchanga(from, days), reason: 'Synthetic fixture for local verification only' };
}
export function utsavaProposal(from: string, requestKey: string, offset = 5) {
  return { requestKey, title: 'Temple utsava calendar (synthetic fixture)', publisher: 'Temple office (synthetic)', edition: 'SYN-UTS-' + from.slice(0, 4),
    validFrom: from, validTo: addDays(from, 120), entries: syntheticUtsava(from, offset), reason: 'Synthetic utsava fixture for local verification only' };
}

// Sankalpa details (Red Team Phase 3, ChatGPT-approved 2026-12-23). A seva or darshan can ask the devotee for the details the priest
// says aloud in the sankalpa: the name of the person, gothra, nakshatra and rashi, whether it is booked for someone else, and the
// family members who join. Each offering has its own setting (off by default). The setting changes only through the offering approval
// chain (administrator asks, the Executive Officer approves, then the District Commissioner), and a booking keeps the setting and the
// details it was made with, whatever is changed later.
//
// One sankalpa belongs to one booking (one sale): a group or family booking says it once and lists the family members.
// Privacy: the details are religious and personal. They are shown on the seva ticket the devotee holds and on the priest's list; the
// gate scan, the Ministry reports and the public ticket check never carry them.

export type FieldMode = 'off' | 'optional' | 'mandatory';
export type SankalpaConfig = { name: FieldMode; gothra: FieldMode; nakshatra: FieldMode; rashi: FieldMode; onBehalf: boolean; family: boolean };
export type SankalpaEntry = {
  name?: string; gothra?: string; nakshatra?: string; rashi?: string;
  // Fields the devotee said they do not know (they are not guessed or left silently blank).
  unknown?: ('gothra' | 'nakshatra' | 'rashi')[];
  onBehalf?: boolean; family?: string[];
};
export const sankalpaFields = ['name', 'gothra', 'nakshatra', 'rashi'] as const;
export type SankalpaField = typeof sankalpaFields[number];
// Gothra, nakshatra and rashi may be "not known"; a name may not.
export const mayBeUnknown = (f: SankalpaField): f is 'gothra' | 'nakshatra' | 'rashi' => f !== 'name';
export const fieldLabels: Record<SankalpaField, { en: string; kn: string }> = {
  name: { en: 'Name of the person for the sankalpa', kn: 'ಸಂಕಲ್ಪ ಮಾಡುವವರ ಹೆಸರು' },
  gothra: { en: 'Gothra', kn: 'ಗೋತ್ರ' },
  nakshatra: { en: 'Nakshatra', kn: 'ನಕ್ಷತ್ರ' },
  rashi: { en: 'Rashi', kn: 'ರಾಶಿ' },
};
export const modes: FieldMode[] = ['off', 'optional', 'mandatory'];
export const modeLabel: Record<FieldMode, string> = { off: 'Not asked', optional: 'Optional', mandatory: 'Required' };
export const noSankalpa: SankalpaConfig = { name: 'off', gothra: 'off', nakshatra: 'off', rashi: 'off', onBehalf: false, family: false };

export const isActive = (c?: SankalpaConfig | null): c is SankalpaConfig => !!c && (sankalpaFields.some(f => c[f] !== 'off') || c.onBehalf || c.family);
const mode = (v: unknown): FieldMode | null => v === undefined || v === '' ? 'off' : typeof v === 'string' && (modes as string[]).includes(v) ? v as FieldMode : null;
const on = (v: unknown) => v === true || v === 'yes' || v === 'true' || v === 'on' || v === 'enabled';
// An administrator's proposal: four modes and two switches.
export function readConfig(body: Record<string, unknown>): SankalpaConfig | null {
  const out: SankalpaConfig = { ...noSankalpa };
  for (const f of sankalpaFields) { const m = mode(body[f]); if (!m) return null; out[f] = m; }
  out.onBehalf = on(body.onBehalf); out.family = on(body.family);
  return out;
}
export const sameConfig = (a?: SankalpaConfig | null, b?: SankalpaConfig | null) => JSON.stringify({ ...noSankalpa, ...(a ?? {}) }) === JSON.stringify({ ...noSankalpa, ...(b ?? {}) });

// Letters of any script (Kannada, Devanagari, Latin), marks, digits and a few punctuation marks. No markup.
const textPattern = /^[\p{L}\p{M}\p{N} .,'’()/-]{2,80}$/u;
const oneLine = (v: unknown) => typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
const flat = (body: Record<string, unknown>) => {
  const nested = body.sankalpa && typeof body.sankalpa === 'object' && !Array.isArray(body.sankalpa) ? body.sankalpa as Record<string, unknown> : null;
  if (nested) return nested;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) if (k.startsWith('sk_')) out[k.slice(3)] = v;
  return out;
};
// What the devotee or cashier typed, checked against the setting in force. Nothing is stored for an offering that does not ask.
export function readEntry(config: SankalpaConfig | undefined | null, body: Record<string, unknown>): { entry?: SankalpaEntry; invalid?: string } {
  if (!isActive(config)) return {};
  const input = flat(body);
  const entry: SankalpaEntry = {};
  const unknown: NonNullable<SankalpaEntry['unknown']> = [];
  for (const f of sankalpaFields) {
    if (config[f] === 'off') continue;
    const dontKnow = mayBeUnknown(f) && on(input[f + '_unknown']);
    const value = oneLine(input[f]);
    if (dontKnow) { unknown.push(f as 'gothra'); continue; }
    if (!value) { if (config[f] === 'mandatory') return { invalid: 'sankalpa_' + f + '_required' }; continue; }
    if (!textPattern.test(value)) return { invalid: 'sankalpa_' + f + '_invalid' };
    entry[f] = value;
  }
  if (unknown.length) entry.unknown = unknown;
  if (config.onBehalf && on(input.behalf)) entry.onBehalf = true;
  if (config.family) {
    const raw = Array.isArray(input.family) ? input.family.map(oneLine) : oneLine(typeof input.family === 'string' ? input.family.replace(/[\n;]/g, ',') : '').split(',').map(oneLine);
    const names = raw.filter(Boolean);
    if (names.length > 10) return { invalid: 'sankalpa_family_too_many' };
    if (names.some(n => !textPattern.test(n))) return { invalid: 'sankalpa_family_invalid' };
    if (names.length) entry.family = names;
  }
  // Nothing given for an optional set of fields: nothing is stored.
  return Object.keys(entry).length ? { entry } : {};
}
// Plain text of one entry for a ticket or list (English labels; the Kannada page shows the same values).
export function describe(entry: SankalpaEntry | undefined): string[] {
  if (!entry) return [];
  const rows: string[] = [];
  if (entry.name) rows.push('Name: ' + entry.name);
  for (const f of ['gothra', 'nakshatra', 'rashi'] as const) {
    if (entry[f]) rows.push(fieldLabels[f].en + ': ' + entry[f]);
    else if (entry.unknown?.includes(f)) rows.push(fieldLabels[f].en + ': not known');
  }
  if (entry.onBehalf) rows.push('Booked on behalf of this person');
  if (entry.family?.length) rows.push('With: ' + entry.family.join(', '));
  return rows;
}
// Status words for the offering page.
export const configLine = (c?: SankalpaConfig | null) => !isActive(c) ? 'Not asked'
  : [...sankalpaFields.filter(f => c[f] !== 'off').map(f => fieldLabels[f].en.split(' ')[0] + (c[f] === 'mandatory' ? ' (required)' : '')), ...(c.onBehalf ? ['on behalf of another'] : []), ...(c.family ? ['family members'] : [])].join(', ');

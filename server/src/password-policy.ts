// Password policy (Red Team Phase 2, IA-G3/G4). Provisional My Temple defaults, benchmarked against NIST SP 800-63B-4 and OWASP guidance (not a
// statutory certification; the department confirms the values, see red-team/DEPARTMENTAL-DECISIONS.md PW-1..PW-3):
//   - 15 to 256 characters, no composition rules, passphrases and paste allowed;
//   - refuse passwords that are common, on the local blocklist, built from the person's own sign-in name or name, or trivially repetitive/sequential;
//   - the check is local: no password or hash ever leaves this process.
import { readFileSync } from 'node:fs';
export const passwordMin = 15, passwordMax = 256;
export type PasswordRefusal = 'password_length' | 'password_common' | 'password_contains_identity' | 'password_repetitive' | 'password_unchanged';

// A maintained local list. Entries are compared in a normalised form (lower case, letters and digits only, common digit-for-letter swaps kept).
const common = [
  'password', 'passw0rd', 'qwerty', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'letmein', 'welcome', 'iloveyou', 'admin', 'administrator', 'changeme', 'changeit',
  'trustno1', 'monkey', 'dragon', 'football', 'baseball', 'abc123', '123456', '12345678', '123456789', '1234567890', '111111', '000000', 'sunshine',
  'princess', 'master', 'login', 'default', 'secret', 'temporary', 'temppassword', 'newpassword', 'password1', 'password123', 'p@ssw0rd', 'india', 'india123',
  'bangalore', 'bengaluru', 'mysore', 'mysuru', 'karnataka', 'namaste', 'ganesha', 'krishna', 'govinda', 'omnamahshivaya', 'hanuman', 'venkatesh',
  // Product and context words: the name of the system, its roles and the temple a person serves are what an attacker tries first.
  'mytemple', 'myprayer', 'temple', 'templeadmin', 'executiveofficer', 'commissioner', 'deputycommissioner', 'cashier', 'staffpassword', 'staffmember',
  'hundi', 'darshan', 'prasada', 'prasadam',
];
// Unicode aware: letters and digits of any script are kept (a Kannada passphrase must not collapse to nothing), case and width folded.
const squash = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const blocked = common.map(squash);
// The 10,000 most common passwords (SecLists, MIT), compared whole, after folding, and with digits and punctuation removed.
const top10k = new Set(readFileSync(new URL('../data/common-passwords.txt', import.meta.url), 'utf8').split(/\r?\n/).map(squash).filter(Boolean));

export function checkPassword(password: string, context: { login?: string; name?: string; previous?: string[] } = {}): PasswordRefusal | null {
  if (typeof password !== 'string' || password.length < passwordMin || password.length > passwordMax) return 'password_length';
  const flat = squash(password);
  // Whole-password match or a blocklisted word padded with digits/punctuation only (e.g. "Password!!!!!!!!!!!!" or "mytemple20262026").
  const stripped = flat.replace(/\p{N}+/gu, '');
  if (top10k.has(flat) || (stripped.length >= 4 && top10k.has(stripped))) return 'password_common';
  for (const word of blocked) if (flat === word || stripped === word || (stripped.length > 0 && word.length >= 6 && stripped.replace(new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '') === '')) return 'password_common';
  // Repetition (one character, or one short block repeated) and runs (abcdef..., 123456...).
  if (/^(.{1,4}?)\1+$/.test(flat) || new Set(flat).size <= 4) return 'password_repetitive';
  if (flat.length >= 12) {
    let run = 1, longest = 1;
    for (let i = 1; i < flat.length; i++) { run = Math.abs(flat.charCodeAt(i) - flat.charCodeAt(i - 1)) === 1 ? run + 1 : 1; longest = Math.max(longest, run); }
    if (longest >= Math.ceil(flat.length * 0.7)) return 'password_repetitive';
  }
  for (const part of [context.login, ...(context.name ?? '').split(/\s+/)]) {
    const p = squash(part ?? '');
    if (p.length >= 4 && flat.includes(p)) return 'password_contains_identity';
  }
  if (context.previous?.some(old => old === password)) return 'password_unchanged';
  return null;
}
// Plain words for the person (no jargon), used on the change and reset forms.
export const passwordGuidance: Record<PasswordRefusal, string> = {
  password_length: `Use ${passwordMin} to ${passwordMax} characters. A sentence of several words is easiest to remember.`,
  password_common: 'That password is too common or easy to guess. Choose a sentence that only you would use.',
  password_contains_identity: 'The password must not contain your sign-in name or your name.',
  password_repetitive: 'The password repeats itself or runs in a simple pattern. Choose several unrelated words.',
  password_unchanged: 'Choose a password you have not used before for this account.',
};

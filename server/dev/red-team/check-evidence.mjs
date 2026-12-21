// Evidence sanitisation check: scans the committed Red Team evidence for secrets that must never be committed (recovery codes, live-looking
// tokens, private keys, the DC's local password) and for the Phase 2 screenshot of unmasked recovery codes. Exits 1 on a finding.
// Usage: node dev/red-team/check-evidence.mjs
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const root = new URL('../../../red-team/', import.meta.url).pathname;
const dcPassword = existsSync(root + '.local/login-password') ? readFileSync(root + '.local/login-password', 'utf8').trim() : '';
const patterns = [
  ['recovery code', /\b[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}\b(?![-\w])/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['access key id', /\bAKIA[0-9A-Z]{16}\b/],
  ['bearer token', /\bBearer [A-Za-z0-9._-]{30,}/],
];
const skipDirs = new Set(['.local', 'node_modules']);
const findings = [];
const walk = dir => { for (const name of readdirSync(dir)) { if (skipDirs.has(name)) continue; const path = join(dir, name), st = statSync(path);
  if (st.isDirectory()) { walk(path); continue; }
  if (/unmasked|recovery-codes\.png$/.test(name)) findings.push(['unmasked recovery-code screenshot', path]);
  if (!/\.(md|json|log|txt|mjs|sh)$/.test(name)) continue; const text = readFileSync(path, 'utf8');
  if (dcPassword.length > 12 && text.includes(dcPassword)) findings.push(['DC local password', path]);
  for (const [label, re] of patterns) if (re.test(text) && !/DEPARTMENTAL|README|check-evidence/.test(name)) findings.push([label, path]); } };
walk(root);
if (findings.length) { for (const [label, path] of findings) console.error('FOUND', label, path.replace(root, 'red-team/')); process.exit(1); }
console.log('evidence clean: no recovery codes, keys, tokens or the DC password in red-team/');

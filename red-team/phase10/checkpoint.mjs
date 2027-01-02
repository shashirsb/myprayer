// Records (mode "save") or verifies (mode "verify") the checkpoint between replay segments (ChatGPT, 2027-01-02): application commit, row counts of every Mongo collection, and the audit event count in ClickHouse.
// Usage: node red-team/phase10/checkpoint.mjs save|verify   (run from the repository root, stack running)
import { MongoClient } from '../../server/node_modules/mongodb/lib/index.js';
import { execSync } from 'node:child_process'; import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname; mkdirSync(here + 'evidence', { recursive: true }); const file = here + 'evidence/checkpoint-after-phase7.json';
const c = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const d = c.db('myprayer_local_redteam');
const counts = {}; for (const { name } of await d.listCollections().toArray()) counts[name] = await d.collection(name).countDocuments();
const audit = Number((await (await fetch('http://127.0.0.1:8223/?query=SELECT%20count()%20FROM%20myprayer_audit_events')).text()).trim());
const now = { at: new Date().toISOString(), commit: execSync('git rev-parse HEAD', { cwd: here }).toString().trim(), auditEvents: audit, counts }; await c.close();
if (process.argv[2] === 'save') { writeFileSync(file, JSON.stringify(now, null, 1)); console.log('checkpoint saved', now.commit, 'audit', audit, 'collections', Object.keys(counts).length); process.exit(0); }
const was = JSON.parse(readFileSync(file)); const diffs = []; if (was.commit !== now.commit) diffs.push('commit ' + was.commit + ' -> ' + now.commit); if (was.auditEvents !== now.auditEvents) diffs.push(`audit events ${was.auditEvents} -> ${now.auditEvents}`);
for (const k of new Set([...Object.keys(was.counts), ...Object.keys(now.counts)])) if ((was.counts[k] ?? 0) !== (now.counts[k] ?? 0)) diffs.push(`${k} ${was.counts[k] ?? 0} -> ${now.counts[k] ?? 0}`);
console.log(diffs.length ? 'CHECKPOINT MISMATCH: ' + diffs.join('; ') : `checkpoint verified: commit ${now.commit}, ${audit} audit events, ${Object.keys(counts).length} collections unchanged`); process.exit(diffs.length ? 1 : 0);

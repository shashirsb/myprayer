// Proves a restart changes nothing: `snapshot` records the Golden DC account, credential, authority instruments, every other person and
// temple, and the evidence chain; `compare` (after stop.sh + start.sh) requires all of it to be unchanged and the chain to only have grown.
// Usage: node dev/red-team/restart-check.mjs snapshot|compare   (snapshot file: red-team/.local/restart-snapshot.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';
const file = new URL('../../../red-team/.local/restart-snapshot.json', import.meta.url);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true');
const db = client.db('myprayer_local_redteam');
const dump = async (name, key) => Object.fromEntries((await db.collection(name).find({}, { projection: { _id: 0 } }).toArray()).map(d => [String(d[key]), JSON.stringify(d)]));
const now = {
  accounts: await dump('staff_accounts', 'id'), credentials: await dump('staff_credentials', 'login'), temples: await dump('temple_registry', 'id'),
  evidence: (await db.collection('staff_evidence').find({}, { projection: { seq: 1, hash: 1, action: 1, _id: 0 } }).sort({ seq: 1 }).toArray()).map(e => e.seq + ':' + e.hash + ':' + e.action),
};
await client.close();
if (process.argv[2] === 'snapshot') { writeFileSync(file, JSON.stringify(now)); console.log(JSON.stringify({ snapshot: true, accounts: Object.keys(now.accounts).length, temples: Object.keys(now.temples).length, evidence: now.evidence.length })); process.exit(0); }
const before = JSON.parse(readFileSync(file, 'utf8'));
const problems = [];
for (const kind of ['accounts', 'credentials', 'temples']) {
  for (const [k, v] of Object.entries(before[kind])) if (now[kind][k] !== v) problems.push(kind + ' ' + k + (now[kind][k] === undefined ? ' disappeared' : ' changed'));
  for (const k of Object.keys(now[kind])) if (!(k in before[kind])) problems.push(kind + ' ' + k + ' appeared');
}
before.evidence.forEach((e, i) => { if (now.evidence[i] !== e) problems.push('evidence #' + (i + 1) + ' changed or missing'); });
const seeds = now.evidence.filter(e => e.endsWith(':redteam.golden_dc.seeded')).length;
if (seeds !== 1) problems.push('seed audit event count is ' + seeds);
console.log(JSON.stringify({ ok: !problems.length, problems, accounts: Object.keys(now.accounts).length, temples: Object.keys(now.temples).length, evidenceBefore: before.evidence.length, evidenceAfter: now.evidence.length }));
process.exitCode = problems.length ? 1 : 0;

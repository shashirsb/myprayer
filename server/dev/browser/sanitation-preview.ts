// Local preview of every Cleanliness and sanitation screen (no Docker, no Mongo): the role contract's world (test/sanitation-contract-world.ts) served on a
// port, with each role's session cookie written to a JSON file for dev/browser/sanitation-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8091 node dev/browser/sanitation-preview.ts /tmp/sanitation-sessions.json
import { writeFileSync } from 'node:fs';
import { sanitationContractWorld } from '../../test/sanitation-contract-world.ts';

const port = Number(process.env.PORT ?? 8091);
const world = await sanitationContractWorld();
const out = process.argv[2] ?? '/tmp/sanitation-sessions.json';
const ids = Object.fromEntries(Object.entries(world.records).map(([k, v]) => [k, (v as { id?: string })?.id ?? null]));
writeFileSync(out, JSON.stringify({ port, code: world.code, temple: world.temple, today: world.today, sessions: world.sessions, ids }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('Sanitation preview on http://localhost:' + port));

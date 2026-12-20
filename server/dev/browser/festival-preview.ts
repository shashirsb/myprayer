// Local preview of every Festival Control screen (no Docker, no Mongo): the role contract's world (test/festival-contract-world.ts) served on a port,
// with each role's session cookie written to a JSON file for dev/browser/festival-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8092 node dev/browser/festival-preview.ts /tmp/festival-sessions.json
import { writeFileSync } from 'node:fs';
import { festivalContractWorld } from '../../test/festival-contract-world.ts';

const port = Number(process.env.PORT ?? 8092);
const world = await festivalContractWorld();
const out = process.argv[2] ?? '/tmp/festival-sessions.json';
const ids = Object.fromEntries(Object.entries(world.records).map(([k, v]) => [k, (v as { id?: string })?.id ?? null]));
writeFileSync(out, JSON.stringify({ port, temple: world.temple, today: world.today, sessions: world.sessions, ids }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('Festival preview on http://localhost:' + port));

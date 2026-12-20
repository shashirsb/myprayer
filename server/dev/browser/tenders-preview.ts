// Local preview of every Tenders, Contracts & Works screen (no Docker, no Mongo): the role contract's world (test/tenders-contract-world.ts) served on a
// port, with each role's session cookie written to a JSON file for dev/browser/tenders-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8092 node dev/browser/tenders-preview.ts /tmp/tenders-sessions.json
import { writeFileSync } from 'node:fs';
import { tendersContractWorld } from '../../test/tenders-contract-world.ts';

const port = Number(process.env.PORT ?? 8092);
const world = await tendersContractWorld();
const out = process.argv[2] ?? '/tmp/tenders-sessions.json';
const ids = Object.fromEntries(Object.entries(world.records).map(([k, v]) => [k, (v as { id?: string })?.id ?? null]));
writeFileSync(out, JSON.stringify({ port, code: world.code, temple: world.temple, today: world.today, sessions: world.sessions, ids }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('Tenders preview on http://localhost:' + port));

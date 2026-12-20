// Local preview of every Temple institutions screen (no Docker, no Mongo): the role contract's world (test/institutions-contract-world.ts) served on a port,
// with each role's session cookie written to a JSON file for dev/browser/institutions-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8093 node dev/browser/institutions-preview.ts /tmp/institutions-sessions.json
import { writeFileSync } from 'node:fs';
import { institutionsContractWorld } from '../../test/institutions-contract-world.ts';

const port = Number(process.env.PORT ?? 8093);
const world = await institutionsContractWorld();
const out = process.argv[2] ?? '/tmp/institutions-sessions.json';
const ids = Object.fromEntries(Object.entries(world.records).map(([k, v]) => [k, (v as { id?: string })?.id ?? null]));
writeFileSync(out, JSON.stringify({ port, temple: world.temple, code: world.code, today: world.today, sessions: world.sessions, ids }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('Institutions preview on http://localhost:' + port));

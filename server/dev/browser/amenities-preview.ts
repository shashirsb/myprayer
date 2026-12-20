// Local preview of every Pilgrim Amenities screen (no Docker, no Mongo): the role contract's world (test/amenities-contract-world.ts) served on a
// port, with each role's session cookie written to a JSON file for dev/browser/amenities-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8091 node dev/browser/amenities-preview.ts /tmp/amenities-sessions.json
import { writeFileSync } from 'node:fs';
import { amenitiesContractWorld } from '../../test/amenities-contract-world.ts';

const port = Number(process.env.PORT ?? 8091);
const world = await amenitiesContractWorld();
const out = process.argv[2] ?? '/tmp/amenities-sessions.json';
const ids = Object.fromEntries(Object.entries(world.records).map(([k, v]) => [k, (v as { id?: string })?.id ?? null]));
writeFileSync(out, JSON.stringify({ port, code: world.code, temple: world.temple, today: world.today, sessions: world.sessions, ids }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('Amenities preview on http://localhost:' + port));

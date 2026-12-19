// Local preview of every Prasada and meals screen (no Docker, no Mongo): the role contract's world (test/prasada-world.ts) served on a port,
// with each role's session cookie written to a JSON file for dev/browser/prasada-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8090 node dev/browser/prasada-preview.ts /tmp/prasada-sessions.json
import { writeFileSync } from 'node:fs';
import { prasadaWorld } from '../../test/prasada-world.ts';

const port = Number(process.env.PORT ?? 8090);
const world = await prasadaWorld();
const out = process.argv[2] ?? '/tmp/prasada-sessions.json';
const ids = Object.fromEntries(Object.entries(world.records).map(([k, v]) => [k, (v as { id?: string })?.id ?? null]));
writeFileSync(out, JSON.stringify({ port, code: world.code, today: world.today, tomorrow: world.day(1), sessions: world.sessions, ids }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('Prasada preview on http://localhost:' + port));

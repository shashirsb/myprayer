// Local preview of every Assets and maintenance screen (no Docker, no Mongo): the role contract's world (test/assets-world.ts) served on a
// port, with each role's session cookie written to a JSON file for dev/browser/assets-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8090 node dev/browser/assets-preview.ts /tmp/assets-sessions.json
import { writeFileSync } from 'node:fs';
import { assetsWorld } from '../../test/assets-world.ts';

const port = Number(process.env.PORT ?? 8090);
const world = await assetsWorld();
const out = process.argv[2] ?? '/tmp/assets-sessions.json';
const ids = Object.fromEntries(Object.entries(world.records).map(([k, v]) => [k, (v as { id?: string })?.id ?? null]));
writeFileSync(out, JSON.stringify({ port, code: world.code, temple: world.temple, today: world.today, sessions: world.sessions, ids }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('Assets preview on http://localhost:' + port));

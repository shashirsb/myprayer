// Local preview of every Jewellery & Heritage screen (no Docker, no Mongo): the role contract's world (test/heritage-contract-world.ts) served on a
// port, with each role's session cookie written to a JSON file for dev/browser/heritage-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8092 node dev/browser/amenities-preview.ts /tmp/heritage-sessions.json
import { writeFileSync } from 'node:fs';
import { heritageContractWorld } from '../../test/heritage-contract-world.ts';

const port = Number(process.env.PORT ?? 8092);
const world = await heritageContractWorld();
const out = process.argv[2] ?? '/tmp/heritage-sessions.json';
const ids = Object.fromEntries(Object.entries(world.records).map(([k, v]) => [k, (v as { id?: string })?.id ?? null]));
writeFileSync(out, JSON.stringify({ port, code: world.code, temple: world.temple, today: sessions: world.sessions, ids }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('Heritage preview on http://localhost:' + port));

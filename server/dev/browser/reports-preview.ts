// Local preview of every Reports and analytics screen (no Docker, no Mongo): the role contract's world (test/reports-contract-world.ts) served on a port, with each
// role's session cookie written to a JSON file for dev/browser/reports-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8093 node dev/browser/reports-preview.ts /tmp/reports-sessions.json
import { writeFileSync } from 'node:fs';
import { reportsContractWorld } from '../../test/reports-contract-world.ts';

const port = Number(process.env.PORT ?? 8093);
const world = await reportsContractWorld();
const out = process.argv[2] ?? '/tmp/reports-sessions.json';
writeFileSync(out, JSON.stringify({ port, today: world.today, sessions: world.sessions }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('Reports preview on http://localhost:' + port));

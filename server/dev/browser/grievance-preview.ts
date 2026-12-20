// Local preview of every Devotee support and grievances screen (no Docker, no Mongo): the role contract's world (test/grievance-contract-world.ts) served on a
// port, with each role's session cookie written to a JSON file for dev/browser/grievance-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8093 node dev/browser/sanitation-preview.ts /tmp/grievance-sessions.json
import { writeFileSync } from 'node:fs';
import { grievanceContractWorld } from '../../test/grievance-contract-world.ts';

const port = Number(process.env.PORT ?? 8093);
const world = await grievanceContractWorld();
const out = process.argv[2] ?? '/tmp/grievance-sessions.json';
const ids = Object.fromEntries(Object.entries(world.records).map(([k, v]) => [k, (v as { id?: string })?.id ?? null]));
writeFileSync(out, JSON.stringify({ port, code: world.code, temple: world.temple, today: world.today, sessions: world.sessions, ids }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('Grievances preview on http://localhost:' + port));

// Local preview of every Property and leases screen (no Docker, no Mongo): the role contract's world (test/estate-ui-world.ts) served on a
// port, with each role's session cookie written to a JSON file for dev/browser/estate-preview-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8091 node dev/browser/estate-preview.ts /tmp/estate-sessions.json
import { writeFileSync } from 'node:fs';
import { estateUiWorld } from '../../test/estate-ui-world.ts';

const port = Number(process.env.PORT ?? 8091);
const world = await estateUiWorld();
const out = process.argv[2] ?? '/tmp/estate-sessions.json';
const ids: Record<string, string | null> = {};
const walk = (k: string, v: unknown) => { if (v && typeof v === 'object') { const id = (v as { id?: string }).id; if (id) ids[k] = id; else for (const [a, b] of Object.entries(v)) if (b && typeof b === 'object') walk(k + '.' + a, b); } };
for (const [k, v] of Object.entries(world.records)) walk(k, v);
writeFileSync(out, JSON.stringify({ port, code: world.code, temple: world.temple, sessions: world.sessions, ids }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('Estate preview on http://localhost:' + port));

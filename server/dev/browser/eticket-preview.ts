// Local preview of every E-ticket screen (no Docker, no Mongo): the role contract's world (test/eticket-world.ts) served on a port, with each
// role's session cookie written to a JSON file for dev/browser/eticket-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8096 node dev/browser/eticket-preview.ts /tmp/eticket-sessions.json
import { writeFileSync } from 'node:fs';
import { eticketWorld } from '../../test/eticket-world.ts';

const port = Number(process.env.PORT ?? 8096);
const world = await eticketWorld();
const out = process.argv[2] ?? '/tmp/eticket-sessions.json';
writeFileSync(out, JSON.stringify({ port, code: world.code, sessions: world.sessions,
  ids: { item: world.w.item.a, slot: world.w.slot.a, ...Object.fromEntries(Object.entries(world.records).map(([k, v]) => [k, typeof v === 'string' ? v : (v as { id?: string })?.id ?? null])) } }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('E-ticket preview on http://localhost:' + port));

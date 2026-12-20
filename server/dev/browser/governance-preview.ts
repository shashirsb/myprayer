// Local preview of every Staff & Governance screen (no Docker, no Mongo): the role contract's world (test/governance-world.ts) served on a port,
// with each role's session cookie and the record ids written to a JSON file for dev/browser/governance-shots.mjs. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8091 node dev/browser/governance-preview.ts /tmp/governance-sessions.json
import { writeFileSync } from 'node:fs';
import { governanceWorld } from '../../test/governance-world.ts';

const port = Number(process.env.PORT ?? 8091);
const world = await governanceWorld();
const out = process.argv[2] ?? '/tmp/governance-sessions.json';
const flat = (v: unknown): string | null => (v as { id?: string })?.id ?? null;
const ids: Record<string, unknown> = {};
for (const [k, v] of Object.entries(world.records)) {
  const o = v as Record<string, unknown>;
  ids[k] = flat(v);
  if (o?.order) { ids[k + 'Order'] = flat(o.order); ids[k + 'Direction'] = flat((o.directions as unknown[])?.[0]); }
}
writeFileSync(out, JSON.stringify({ port, temple: world.temple, today: world.today, sessions: world.sessions, ids }, null, 1));
(world.h as unknown as { server: import('node:http').Server }).server.listen(port, () => console.log('Governance preview on http://localhost:' + port));

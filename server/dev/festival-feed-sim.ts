// Gate-counter feed simulator for the Festival Control extensions (pre-GCP batch 9, FV-4). Development only: posts synthetic entry/exit readings to a
// local server with the device key shown once when the feed was registered on /temple/festival-extensions/<festival>.
//   FEED_KEY=fvf_... node dev/festival-feed-sim.ts [--base http://localhost:8131] [--batches 3] [--size 4] [--start-seq 1] [--skip 0]
// --skip N leaves N sequence numbers out after the first batch, so the page shows a gap. Never points at a non-local host.
if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');
const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ''), process.argv[i + 1] ?? '');
const base = args.get('base') ?? process.env.BASE ?? 'http://localhost:8131';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw new Error('local servers only');
const key = process.env.FEED_KEY ?? '';
if (!/^fvf_[A-Za-z0-9_-]{32}$/.test(key)) throw new Error('FEED_KEY (fvf_…) required: the device key shown when the feed was registered');
const batches = Number(args.get('batches') ?? 3), size = Number(args.get('size') ?? 4), skip = Number(args.get('skip') ?? 0);
let seq = Number(args.get('start-seq') ?? 1);
for (let b = 0; b < batches; b++) {
  if (b === 1 && skip > 0) seq += skip;
  const now = Date.now();
  const readings = Array.from({ length: size }, (_, i) => ({ seq: seq + i, at: new Date(now - (size - i) * 15_000).toISOString(), entries: 20 + Math.floor(Math.random() * 40), exits: Math.floor(Math.random() * 15) }));
  seq += size;
  const r = await fetch(base + '/v1/festival/feed/readings', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ readings }) });
  console.log(JSON.stringify({ batch: b + 1, status: r.status, body: await r.json().catch(() => null) }));
}
